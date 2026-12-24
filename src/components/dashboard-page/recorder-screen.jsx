import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CircleDashed, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { openRecorderScreen, sendRecorderInput } from "../../lib/api";
import { getErrorMessage } from "../../lib/utils";
import { createInputSender, followRecorder, recorderKey } from "../../lib/recorder-screen";

const BUTTONS = ["left", "middle", "right"];
const RETRY_MS = 1_000;

function OptionPicker({ picker, onChoose }) {
  const listRef = useRef(null);
  useEffect(() => {
    const list = listRef.current;
    (list.querySelector("[aria-selected=true]") || list.querySelector("button"))?.focus();
  }, [picker.id]);
  const onKeyDown = (event) => {
    if (event.key === "Escape") { event.preventDefault(); onChoose(null); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const items = [...listRef.current.querySelectorAll("button:not(:disabled)")];
    items[Math.min(items.length - 1, Math.max(0, items.indexOf(document.activeElement) + step))]?.focus();
  };
  return (
    <div className="recorder-screen__picker" role="listbox" aria-label="Seçenekler" ref={listRef} onKeyDown={onKeyDown}
      style={{ left: `${Math.min(picker.x, 0.7) * 100}%`, top: `${Math.min(picker.y, 0.6) * 100}%` }}>
      {picker.options.map((option) => (
        <button key={option.index} type="button" role="option" aria-selected={option.selected} disabled={option.disabled} translate="no"
          onClick={() => onChoose(option.index)}>{option.label || "—"}</button>
      ))}
    </div>
  );
}

/** The recorder browser, shown and used inside the panel. */
export default function RecorderScreen({ onChanged }) {
  const [screen, setScreen] = useState(null);
  const [ready, setReady] = useState(false);
  const [address, setAddress] = useState(null);
  const canvasRef = useRef(null);
  const keyboardRef = useRef(null);
  const changedRef = useRef(onChanged);
  changedRef.current = onChanged;
  const [push] = useState(() => createInputSender({
    send: sendRecorderInput,
    // 409: the browser has just closed, which the screen already shows.
    onError: (error) => { if (error?.response?.status !== 409) toast.error(getErrorMessage(error, "İşlem kayıt tarayıcısına iletilemedi.")); },
  }));

  useEffect(() => {
    const abort = new AbortController();
    let drawing = false;
    let next = null;
    async function draw(blob) {
      next = blob;
      if (drawing) return;
      drawing = true;
      while (next && !abort.signal.aborted) {
        const current = next;
        next = null;
        try {
          const image = await createImageBitmap(current);
          const canvas = canvasRef.current;
          if (canvas) {
            if (canvas.width !== image.width || canvas.height !== image.height) Object.assign(canvas, { width: image.width, height: image.height });
            canvas.getContext("2d").drawImage(image, 0, 0);
            setReady(true);
          }
          image.close();
        } catch { /* a damaged picture is replaced by the next one */ }
      }
      drawing = false;
    }
    let ended = false;
    const onEvent = (event) => {
      if (event.type === "screen") setScreen(event.screen);
      if (event.type === "notice") toast.error(`Sayfa açılamadı: ${event.message}`);
      if (event.type === "end") ended = true;
      if (event.type === "changed" || event.type === "end") changedRef.current?.();
    };
    (async () => {
      while (!abort.signal.aborted && !ended) {
        try { await followRecorder({ open: () => openRecorderScreen(abort.signal), onFrame: draw, onEvent }); }
        catch (error) { if (error?.response && error.response.status < 500) { changedRef.current?.(); return; } }
        if (!abort.signal.aborted && !ended) await new Promise((resolve) => { setTimeout(resolve, RETRY_MS); });
      }
    })();
    return () => abort.abort();
  }, []);

  const position = (event) => {
    const box = canvasRef.current.getBoundingClientRect();
    const inside = (value) => Math.min(1, Math.max(0, value));
    return { x: inside((event.clientX - box.left) / box.width), y: inside((event.clientY - box.top) / box.height) };
  };

  // React listens to wheel passively, and the panel itself must not scroll here.
  useEffect(() => {
    const canvas = canvasRef.current;
    const onWheel = (event) => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : 1;
      push({ type: "wheel", ...position(event), dx: event.deltaX * unit, dy: event.deltaY * unit });
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [push]);

  const onMouseDown = (event) => {
    event.preventDefault();
    keyboardRef.current.focus({ preventScroll: true });
    const button = BUTTONS[event.button];
    if (!button) return;
    push({ type: "down", ...position(event), button, clicks: Math.min(3, event.detail || 1) });
    // The button can be released outside the picture, for example while selecting text.
    window.addEventListener("mouseup", (up) => push({ type: "up", ...position(up), button, clicks: Math.min(3, up.detail || 1) }), { once: true });
  };

  const onKeyDown = (event) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && event.shiftKey) { event.preventDefault(); event.currentTarget.blur(); return; }
    const key = recorderKey(event);
    if (!key) return;
    event.preventDefault();
    push({ type: "key", key });
  };
  // Letters are read from the field, so every keyboard layout, accents and paste work.
  const sendTyped = (field, pasted) => {
    const text = field.value;
    field.value = "";
    if (text) push({ type: pasted || text.length > 200 ? "paste" : "text", text: text.slice(0, 20_000) });
  };

  const choose = (index) => {
    push({ type: "choose", id: screen.picker.id, index });
    setScreen((current) => ({ ...current, picker: null }));
    keyboardRef.current.focus({ preventScroll: true });
  };
  const open = (event) => {
    event.preventDefault();
    const typed = (address ?? screen?.url ?? "").trim();
    if (typed) push({ type: "goto", url: /^[a-z][a-z\d+.-]*:\/\//iu.test(typed) ? typed : `https://${typed}` });
    setAddress(null);
    keyboardRef.current.focus({ preventScroll: true });
  };

  return (
    <section className="recorder-screen" aria-label="Kayıt tarayıcısı">
      <div className="recorder-screen__bar">
        <Button size="icon" variant="ghost" aria-label="Önceki sayfa" onClick={() => push({ type: "back" })}><ArrowLeft aria-hidden="true" size={16} /></Button>
        <Button size="icon" variant="ghost" aria-label="Sayfayı yenile" onClick={() => push({ type: "reload" })}><RotateCw aria-hidden="true" size={15} /></Button>
        <form onSubmit={open}>
          <input aria-label="Tarayıcıdaki adres" spellCheck={false} autoCapitalize="none" autoComplete="off" value={address ?? screen?.url ?? ""}
            onFocus={(event) => event.target.select()} onChange={(event) => setAddress(event.target.value)} onBlur={() => setAddress(null)} />
        </form>
      </div>
      {screen?.tabs?.length > 1 ? (
        <div className="recorder-screen__tabs" aria-label="Açık sekmeler">
          {screen.tabs.map((tab) => <button key={tab.id} type="button" aria-pressed={tab.active} translate="no" onClick={() => push({ type: "tab", id: tab.id })}>{tab.title}</button>)}
        </div>
      ) : null}
      <div className="recorder-screen__view">
        <canvas ref={canvasRef} width={1280} height={800} aria-hidden="true" onMouseDown={onMouseDown}
          onMouseMove={(event) => push({ type: "move", ...position(event) })} onContextMenu={(event) => event.preventDefault()} />
        <textarea ref={keyboardRef} className="recorder-screen__keyboard" aria-label="Kayıt tarayıcısına yaz" autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false}
          onKeyDown={onKeyDown}
          onInput={(event) => { if (!event.nativeEvent.isComposing) sendTyped(event.currentTarget, event.nativeEvent.inputType === "insertFromPaste"); }}
          onCompositionEnd={(event) => sendTyped(event.currentTarget)} />
        {ready ? null : <p className="recorder-screen__loading" role="status"><CircleDashed aria-hidden="true" className="spin" size={16} /> <span>Tarayıcı açılıyor</span></p>}
        {screen?.picker ? <OptionPicker picker={screen.picker} onChoose={choose} /> : null}
      </div>
      <p className="recorder-screen__hint">Sayfaya tıkla ve normal bir tarayıcı gibi kullan. Klavyeyi panele geri almak için Shift + Esc.</p>
    </section>
  );
}
