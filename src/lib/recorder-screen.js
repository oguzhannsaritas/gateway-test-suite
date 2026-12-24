const FRAME = 1;
const EVENT = 2;
const NAMED_KEYS = new Set(["Enter", "Tab", "Backspace", "Delete", "Escape", "Home", "End", "PageUp", "PageDown", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/** Split the open response back into messages; a message can arrive in pieces. */
export function createMessageReader(onMessage) {
  let buffer = new Uint8Array(0);
  return (chunk) => {
    const joined = new Uint8Array(buffer.length + chunk.length);
    joined.set(buffer);
    joined.set(chunk, buffer.length);
    buffer = joined;
    while (buffer.length >= 5) {
      const length = new DataView(buffer.buffer, buffer.byteOffset).getUint32(1);
      if (buffer.length < 5 + length) return;
      onMessage(buffer[0], buffer.slice(5, 5 + length));
      buffer = buffer.slice(5 + length);
    }
  };
}

/** Follow the recorder browser (`open` gives its response stream) until it closes. */
export async function followRecorder({ open, onFrame, onEvent }) {
  const stream = await open();
  const reader = stream.getReader();
  const read = createMessageReader((type, payload) => {
    if (type === FRAME) onFrame(new Blob([payload], { type: "image/jpeg" }));
    if (type === EVENT) onEvent(JSON.parse(new TextDecoder().decode(payload)));
  });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    read(value);
  }
}

/**
 * Send what the viewer does, in order and one request at a time. While one is
 * on its way the rest is collected, and movement in between is merged.
 */
export function createInputSender({ send, onError, moveGapMs = 80 }) {
  let queue = [];
  let sending = false;
  let timer = null;

  async function flush() {
    timer = null;
    if (sending || !queue.length) return;
    sending = true;
    const events = queue.splice(0, 200);
    try { await send(events); } catch (error) { onError?.(error); }
    sending = false;
    if (queue.length) plan();
  }
  function plan() {
    if (sending) return;
    const onlyMoves = queue.every((event) => event.type === "move" || event.type === "wheel");
    if (!onlyMoves) {
      clearTimeout(timer);
      void flush();
    } else if (!timer) timer = setTimeout(flush, moveGapMs);
  }
  return function push(event) {
    const last = queue.at(-1);
    if (event.type === "move" && last?.type === "move") queue[queue.length - 1] = event;
    else if (event.type === "wheel" && last?.type === "wheel") queue[queue.length - 1] = { ...event, dx: last.dx + event.dx, dy: last.dy + event.dy };
    else if (event.type === "text" && last?.type === "text" && last.text.length + event.text.length <= 200) queue[queue.length - 1] = { type: "text", text: last.text + event.text };
    else queue.push(event);
    plan();
  };
}

/** Keys the page has to receive as keys. Everything else arrives as typed text. */
export function recorderKey({ key, shiftKey, altKey, ctrlKey, metaKey }) {
  if (ctrlKey || metaKey) return ["a", "z"].includes(String(key).toLowerCase()) ? `ControlOrMeta+${key.toLowerCase()}` : null;
  if (!NAMED_KEYS.has(key)) return null;
  return `${shiftKey ? "Shift+" : ""}${altKey ? "Alt+" : ""}${key}`;
}
