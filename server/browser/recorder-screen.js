/**
 * Shows the recorder browser inside the panel instead of in a window of its
 * own: sends what the page looks like, applies what the viewer does.
 */
export const SCREEN_SIZE = Object.freeze({ width: 1280, height: 800 });

const MAX_OPTIONS = 500;
const cut = (value, length) => String(value ?? '').slice(0, length);

/** Quick while the viewer is working, slow for pages that animate on their own. */
export function frameGap(idleMs) {
  if (idleMs < 3_000) return 120;
  return idleMs < 60_000 ? 1_000 : 5_000;
}

/**
 * The option list of a <select> is drawn by the operating system, so it is not
 * part of the page image. Hand the options to the panel instead of opening it.
 */
export function installSelectPicker() {
  if (window.__e2eSelectPickerInstalled) return;
  window.__e2eSelectPickerInstalled = true;
  let current = null;

  const open = (event) => {
    const target = event.composedPath()[0];
    const select = target instanceof Element ? target.closest('select') : null;
    if (!select || select.disabled || select.multiple || select.size > 1) return;
    event.preventDefault();
    select.focus();
    current = select;
    window.__e2eOpenSelect(Array.from(select.options, (option, index) => ({
      index,
      label: option.label || option.text,
      selected: option.selected,
      disabled: option.disabled || Boolean(option.closest('optgroup')?.disabled),
    })));
  };
  document.addEventListener('mousedown', (event) => { if (event.button === 0) open(event); }, true);
  document.addEventListener('keydown', (event) => {
    if ([' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) open(event);
  }, true);

  window.__e2eChooseOption = (index) => {
    const select = current;
    current = null;
    if (!select?.isConnected || !select.options[index] || select.selectedIndex === index) return;
    select.selectedIndex = index;
    select.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
}

export async function createRecorderScreen({ context, send, recordAction, validateUrl }) {
  let page = null;
  let cdp = null;
  let latest = null;
  let timer = null;
  let sentAt = 0;
  let inputAt = Date.now();
  let pointer = { x: 0, y: 0 };
  let picker = null;
  let pickerId = 0;
  let queue = Promise.resolve();
  const tabIds = new WeakMap();
  let nextTabId = 1;

  const tabId = (target) => {
    if (!tabIds.has(target)) tabIds.set(target, nextTabId++);
    return tabIds.get(target);
  };
  const openPages = () => context.pages().filter((target) => !target.isClosed());

  function flush() {
    timer = null;
    if (!latest) return;
    send({ type: 'recorder:frame', data: latest });
    latest = null;
    sentAt = Date.now();
  }
  function schedule() {
    if (timer || !latest) return;
    timer = setTimeout(flush, Math.max(0, sentAt + frameGap(Date.now() - inputAt) - Date.now()));
  }

  async function report() {
    if (!page || page.isClosed()) return;
    const shown = page;
    const tabs = await Promise.all(openPages().map(async (target) => ({
      id: tabId(target),
      title: cut(await target.title().catch(() => '') || target.url(), 80),
      active: target === shown,
    })));
    if (shown !== page) return;
    send({
      type: 'recorder:screen',
      screen: {
        url: cut(shown.url(), 2_048),
        tabs,
        picker: picker && { id: picker.id, x: picker.x, y: picker.y, options: picker.options },
      },
    });
  }

  function closePicker() {
    if (!picker) return;
    picker = null;
    void report();
  }

  async function show(target) {
    if (page === target || target.isClosed()) return;
    page = target;
    picker = null;
    const previous = cdp;
    cdp = null;
    await previous?.detach().catch(() => {});
    const session = await context.newCDPSession(target).catch(() => null);
    if (!session) return;
    if (page !== target) { await session.detach().catch(() => {}); return; }
    cdp = session;
    session.on('Page.screencastFrame', ({ data, sessionId }) => {
      // Always acknowledge: Chromium drops frames it is still waiting on, and
      // the dropped one could be the last change on the page.
      session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      if (session !== cdp) return;
      latest = data;
      schedule();
    });
    await target.bringToFront().catch(() => {});
    await session.send('Page.startScreencast', {
      format: 'jpeg', quality: 60, maxWidth: SCREEN_SIZE.width, maxHeight: SCREEN_SIZE.height,
    }).catch(() => {});
    await report();
  }

  function observe(target) {
    target.on('framenavigated', (frame) => {
      if (frame !== target.mainFrame()) return;
      if (target === page) picker = null;
      void report();
    });
    target.on('load', () => { void report(); });
    target.on('close', () => {
      const remaining = openPages();
      if (target === page && remaining.length) void show(remaining.at(-1));
      else void report();
    });
  }

  async function navigate(action, { onlyIfMoved = false } = {}) {
    const before = page.url();
    try {
      await action();
      const url = page.url();
      if (onlyIfMoved && url === before) return;
      // The panel's own address bar and back button are steps the replay needs.
      if (/^https?:/u.test(url)) recordAction({ type: 'goto', url, navigationMode: 'navigate', timestamp: performance.now() });
    } catch (error) {
      send({ type: 'recorder:notice', message: cut(String(error?.message || error).split('\n')[0], 200) });
    }
  }

  const at = (event) => {
    pointer = { x: event.x, y: event.y };
    return [event.x * SCREEN_SIZE.width, event.y * SCREEN_SIZE.height];
  };
  const handlers = {
    move: (event) => page.mouse.move(...at(event)),
    async down(event) {
      closePicker();
      await page.mouse.move(...at(event));
      await page.mouse.down({ button: event.button, clickCount: event.clicks });
    },
    async up(event) {
      await page.mouse.move(...at(event));
      await page.mouse.up({ button: event.button, clickCount: event.clicks });
    },
    async wheel(event) {
      closePicker();
      await page.mouse.move(...at(event));
      await page.mouse.wheel(event.dx, event.dy);
    },
    text: (event) => page.keyboard.type(event.text),
    paste: (event) => page.keyboard.insertText(event.text),
    key: (event) => page.keyboard.press(event.key),
    goto: (event) => navigate(() => page.goto(validateUrl(event.url), { waitUntil: 'commit', timeout: 15_000 })),
    back: () => navigate(() => page.goBack({ waitUntil: 'commit', timeout: 15_000 }), { onlyIfMoved: true }),
    reload: () => page.reload({ waitUntil: 'commit', timeout: 15_000 }),
    async tab(event) {
      const target = openPages().find((candidate) => tabId(candidate) === event.id);
      if (target) await show(target);
    },
    async choose(event) {
      if (picker?.id !== event.id) return;
      const { frame } = picker;
      closePicker();
      if (event.index !== null) await frame.evaluate((index) => window.__e2eChooseOption(index), event.index);
    },
  };

  function input(events) {
    inputAt = Date.now();
    // A slow frame may already be waiting its turn; the viewer is back, so send sooner.
    clearTimeout(timer);
    timer = null;
    schedule();
    for (const event of events) {
      queue = queue.then(() => (page?.isClosed() ? undefined : handlers[event.type]?.(event))).catch(() => {});
    }
    return queue;
  }

  await context.exposeBinding('__e2eOpenSelect', ({ frame, page: source }, options) => {
    if (source !== page || !Array.isArray(options)) return;
    pickerId += 1;
    picker = {
      id: pickerId,
      frame,
      ...pointer,
      options: options.slice(0, MAX_OPTIONS).map((option, index) => ({
        index, label: cut(option?.label, 200), selected: Boolean(option?.selected), disabled: Boolean(option?.disabled),
      })),
    };
    void report();
  });
  await context.addInitScript(installSelectPicker);
  context.on('page', (target) => { observe(target); void show(target); });

  return { input, close: () => clearTimeout(timer) };
}
