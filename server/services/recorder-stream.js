import { ValidationError, validateUrl } from '../utils/validation.js';

/** Message types on the wire: one byte type, four bytes length, then the payload. */
const TYPES = Object.freeze({ alive: 0, frame: 1, event: 2 });
const ALIVE_MS = 15_000;
const MAX_EVENTS = 200;
const BUTTONS = new Set(['left', 'middle', 'right']);
const KEY = /^(?:(?:Shift|Alt|ControlOrMeta)\+)*(?:Enter|Tab|Backspace|Delete|Escape|Home|End|PageUp|PageDown|Arrow(?:Up|Down|Left|Right)|[az])$/u;

function pack(type, payload = Buffer.alloc(0)) {
  const header = Buffer.alloc(5);
  header.writeUInt8(type, 0);
  header.writeUInt32BE(payload.length, 1);
  return Buffer.concat([header, payload]);
}

/**
 * Keep one response open and write the recorder browser's picture into it.
 * On a slow connection only the newest picture waits; older ones are dropped.
 */
export function streamRecorder(response, watch) {
  let waiting = null;
  let unwatch = () => {};
  const listener = (event) => {
    if (event.type === 'frame') {
      if (response.writableNeedDrain) waiting = event.frame;
      else response.write(pack(TYPES.frame, event.frame));
      return;
    }
    response.write(pack(TYPES.event, Buffer.from(JSON.stringify(event))));
    if (event.type === 'end') response.end();
  };
  // Throws before anything is sent when there is no browser to follow.
  const early = [];
  let ready = false;
  unwatch = watch((event) => { if (ready) listener(event); else early.push(event); });

  response.status(200).set({
    'Content-Type': 'application/octet-stream',
    'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no',
  });
  response.flushHeaders();
  ready = true;
  early.forEach(listener);

  response.on('drain', () => {
    if (!waiting) return;
    const frame = waiting;
    waiting = null;
    response.write(pack(TYPES.frame, frame));
  });
  const alive = setInterval(() => response.write(pack(TYPES.alive)), ALIVE_MS);
  response.on('close', () => { clearInterval(alive); unwatch(); });
}

const number = (value, min, max) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new ValidationError('Kayıt tarayıcısına gönderilen konum geçersiz.');
  return Math.min(max, Math.max(min, parsed));
};
const point = (event) => ({ x: number(event.x, 0, 1), y: number(event.y, 0, 1) });
const press = (event) => {
  if (!BUTTONS.has(event.button)) throw new ValidationError('Fare düğmesi geçersiz.');
  return { ...point(event), button: event.button, clicks: Math.round(number(event.clicks ?? 1, 1, 3)) };
};
const text = (limit) => (event) => {
  const value = String(event.text ?? '');
  if (value.length > limit) throw new ValidationError(`Tek seferde en fazla ${limit} karakter gönderilebilir.`);
  return { text: value };
};

const READERS = {
  move: point,
  down: press,
  up: press,
  wheel: (event) => ({ ...point(event), dx: number(event.dx, -5_000, 5_000), dy: number(event.dy, -5_000, 5_000) }),
  text: text(200),
  paste: text(20_000),
  key(event) {
    if (!KEY.test(String(event.key))) throw new ValidationError('Bu tuş kayıt tarayıcısına gönderilemez.');
    return { key: String(event.key) };
  },
  goto: (event) => ({ url: validateUrl(event.url) }),
  back: () => ({}),
  reload: () => ({}),
  tab: (event) => ({ id: number(event.id, 1, Number.MAX_SAFE_INTEGER) }),
  choose: (event) => ({
    id: number(event.id, 1, Number.MAX_SAFE_INTEGER),
    index: event.index === null ? null : number(event.index, 0, 10_000),
  }),
};

/** Reduce what the viewer sent to the few actions the recorder browser accepts. */
export function readRecorderInput(body) {
  const events = body?.events;
  if (!Array.isArray(events) || events.length > MAX_EVENTS) throw new ValidationError('Kayıt tarayıcısına gönderilen işlem geçersiz.');
  return events.map((event) => {
    const type = String(event?.type);
    if (!Object.hasOwn(READERS, type)) throw new ValidationError('Kayıt tarayıcısı bu işlemi tanımıyor.');
    return { type, ...READERS[type](event) };
  });
}
