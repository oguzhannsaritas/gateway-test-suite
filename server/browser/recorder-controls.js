import { fileURLToPath } from 'node:url';

const controlUrl = 'https://recorder.invalid/';
const assets = new Map([
  ['/tokens.css', new URL('../../tokens.css', import.meta.url)],
  ['/Inter-Regular.woff2', new URL('../../public/fonts/Inter-Regular.woff2', import.meta.url)],
  ['/Inter-SemiBold.woff2', new URL('../../public/fonts/Inter-SemiBold.woff2', import.meta.url)],
]);

const messages = {
  tr: {
    title: 'Kayıt kontrolü', active: 'Kayıt sürüyor', paused: 'Kayıt duraklatıldı',
    pause: 'Duraklat', resume: 'Devam et', stop: 'Kaydı bitir',
    stopping: 'Kayıt bitiriliyor…', error: 'Kayıt komutu uygulanamadı. Tekrar dene.',
  },
  en: {
    title: 'Recording controls', active: 'Recording in progress', paused: 'Recording paused',
    pause: 'Pause', resume: 'Resume', stop: 'Stop recording',
    stopping: 'Stopping recording…', error: 'The recording command failed. Try again.',
  },
};

const styles = `
  @font-face { font-family: Inter; src: url('/Inter-Regular.woff2') format('woff2'); font-weight: 400; font-display: swap; }
  @font-face { font-family: Inter; src: url('/Inter-SemiBold.woff2') format('woff2'); font-weight: 600; font-display: swap; }
  * { box-sizing: border-box; }
  html, body { margin: 0; overflow-x: clip; }
  body {
    display: grid; min-height: 100vh; place-items: center; padding: var(--space-sm);
    color: var(--color-ink); background: var(--color-shell);
    font: 400 var(--text-sm)/1.5 var(--font-body); font-synthesis: none;
  }
  :root[data-theme="dark"] { color-scheme: dark; }
  main {
    width: min(100%, 28rem); padding: var(--space-md); background: var(--color-surface);
    border: var(--rule-hair) solid var(--color-rule); border-radius: var(--radius-panel);
  }
  h1 { margin: 0; font-size: var(--text-lg); line-height: 1.25; font-weight: 600; }
  [role="status"] { display: flex; align-items: center; gap: var(--space-2xs); margin: var(--space-2xs) 0 var(--space-md); color: var(--color-error-ink); }
  [role="status"]::before { content: ""; width: var(--space-2xs); height: var(--space-2xs); border-radius: var(--radius-pill); background: currentColor; }
  [role="status"][data-paused="true"] { color: var(--color-warning-ink); }
  .actions { display: flex; flex-wrap: wrap; gap: var(--space-2xs); }
  button {
    min-height: 2.75rem; padding: var(--space-2xs) var(--space-sm); white-space: nowrap;
    color: var(--color-primary-text); background: var(--color-primary); border: var(--rule-hair) solid transparent;
    border-radius: var(--radius-input); font: 600 var(--text-sm)/1.25 var(--font-body); cursor: pointer;
  }
  button:hover:not(:disabled) { background: var(--color-primary-hover); }
  #stop { color: var(--color-error-ink); background: var(--color-error-soft); }
  #stop:hover:not(:disabled) { border-color: var(--color-error-ink); }
  button:active:not(:disabled) { opacity: 0.8; }
  button:focus-visible { outline: var(--rule-fine) solid var(--color-focus); outline-offset: var(--rule-fine); }
  button:disabled, #stop:disabled { color: var(--color-muted); background: var(--color-form-disabled); cursor: default; }
  [role="alert"] { margin: var(--space-xs) 0 0; color: var(--color-error-ink); }
  [role="alert"]:empty { display: none; }
`;

function installControls(copy) {
  const status = document.querySelector('[role="status"]');
  const error = document.querySelector('[role="alert"]');
  const toggle = document.getElementById('toggle');
  const stop = document.getElementById('stop');
  let paused = false;

  function render(state) {
    paused = state.paused;
    status.dataset.paused = String(paused);
    status.textContent = paused ? copy.paused : copy.active;
    toggle.textContent = paused ? copy.resume : copy.pause;
  }

  window.updateRecordingControls = render;
  void window.recordingControl('status').then((state) => {
    render(state);
    toggle.disabled = stop.disabled = false;
  }).catch(() => { error.textContent = copy.error; });

  async function command(action) {
    error.textContent = '';
    toggle.disabled = stop.disabled = true;
    if (action === 'stop') status.textContent = copy.stopping;
    try {
      const state = await window.recordingControl(action);
      if (action === 'stop') return;
      render(state);
    } catch {
      render({ paused });
      error.textContent = copy.error;
    }
    toggle.disabled = stop.disabled = false;
  }

  toggle.addEventListener('click', () => { void command(paused ? 'resume' : 'pause'); });
  stop.addEventListener('click', () => { void command('stop'); });
}

/** The control window has its own context and can call only this recorder's controls. */
export async function openRecorderControls({ browser, targetPage, language = 'tr', theme = 'light', control }) {
  const copy = messages[language === 'en' ? 'en' : 'tr'];
  const controlContext = await browser.newContext({ viewport: null, serviceWorkers: 'block' });
  try {
    const page = await controlContext.newPage();
    const document = `<!doctype html><html lang="${language === 'en' ? 'en' : 'tr'}" data-theme="${theme === 'dark' ? 'dark' : 'light'}">
      <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
      <title>${copy.title}</title><link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/controls.css">
      <main><h1>${copy.title}</h1><p role="status">${copy.active}</p><div class="actions">
        <button id="toggle" type="button" disabled>${copy.pause}</button>
        <button id="stop" type="button" disabled>${copy.stop}</button>
      </div><p role="alert"></p></main><script src="/controls.js"></script></html>`;

    await controlContext.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(controlUrl).origin) return route.abort();
      if (url.href === controlUrl) return route.fulfill({
        contentType: 'text/html; charset=utf-8', body: document,
        headers: { 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'" },
      });
      if (url.pathname === '/controls.css') return route.fulfill({ contentType: 'text/css', body: styles });
      if (url.pathname === '/controls.js') return route.fulfill({
        contentType: 'text/javascript', body: `(${installControls})(${JSON.stringify(copy)});`,
      });
      const asset = assets.get(url.pathname);
      return asset ? route.fulfill({ path: fileURLToPath(asset) }) : route.abort();
    });
    await page.exposeBinding('recordingControl', ({ frame }, action) => {
      if (frame !== page.mainFrame() || frame.url() !== controlUrl) throw new Error('Recording controls are unavailable on this page.');
      return control(action);
    });

    // Each context starts in its own window. Bound the controls to the current
    // recorder window's top-right corner where the desktop supports sizing.
    const resize = async () => {
      const target = await targetPage.context().newCDPSession(targetPage);
      const controls = await controlContext.newCDPSession(page);
      try {
        const { bounds } = await target.send('Browser.getWindowForTarget');
        const { windowId, bounds: current } = await controls.send('Browser.getWindowForTarget');
        if (current.windowState !== 'normal') {
          await controls.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
        }
        await controls.send('Browser.setWindowBounds', {
          windowId,
          bounds: { width: 500, height: 375, left: (bounds.left ?? 0) + Math.max(0, (bounds.width ?? 500) - 516), top: (bounds.top ?? 0) + 16 },
        });
      } finally {
        await Promise.allSettled([target.detach(), controls.detach()]);
      }
    };
    await resize().catch(() => {}); // Window managers may choose their own bounds.
    await page.goto(controlUrl);
    await page.bringToFront();
    return (state) => page.evaluate((next) => window.updateRecordingControls?.(next), state).catch(() => {});
  } catch (error) {
    await controlContext.close().catch(() => {});
    throw error;
  }
}
