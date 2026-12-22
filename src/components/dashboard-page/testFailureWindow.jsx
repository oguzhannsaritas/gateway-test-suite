import { ChevronLeft, ChevronRight, Download, Film, ImageOff, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import apiClient, { evidenceRequest } from "../../lib/api";

function artifactValue(value) {
  if (!value) return "";
  return String(typeof value === "string" ? value : value.url || value.path || value.screenshot || "");
}

function artifactKind(entry) {
  if (entry?.kind) return entry.kind;
  return /\.(?:webm|mp4|mov)(?:$|[?#])/iu.test(artifactValue(entry?.item ?? entry)) ? "video" : "image";
}

export default function TestFailureWindow({ items = [], index = 0, onNavigate, onClose, onDelete, hideMetadata = false, adminWorkspace }) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const [src, setSrc] = useState("");
  const current = items[index] || null;
  const artifact = current?.item ?? current;
  const raw = artifactValue(artifact);
  const kind = artifactKind(current);
  const title = current?.title || (kind === "video" ? "Test videosu" : "Adım kanıtı");
  const canPrevious = index > 0;
  const canNext = index < items.length - 1;

  useEffect(() => {
    setSrc("");
    const source = evidenceRequest(raw);
    if (!source) return undefined;
    if (source.direct) {
      setSrc(source.direct);
      return undefined;
    }

    let active = true;
    let objectUrl = "";
    apiClient.get(source.path, {
      responseType: "blob", timeout: 30_000,
      ...(adminWorkspace ? { headers: { "X-Admin-Workspace": adminWorkspace } } : {}),
    })
      .then((response) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(response.data);
        setSrc(objectUrl);
      })
      .catch(() => { if (active) setSrc(""); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [raw, adminWorkspace]);

  useEffect(() => {
    if (!current) return undefined;
    const opener = document.activeElement;
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 30);
    return () => {
      window.clearTimeout(focusTimer);
      if (opener instanceof HTMLElement && document.contains(opener)) opener.focus();
    };
  }, [Boolean(current)]);

  useEffect(() => {
    if (!current) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "ArrowLeft" && canPrevious) {
        event.preventDefault();
        onNavigate?.(index - 1);
        return;
      }
      if (event.key === "ArrowRight" && canNext) {
        event.preventDefault();
        onNavigate?.(index + 1);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...dialogRef.current?.querySelectorAll(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) || []];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [current, index, canPrevious, canNext, onNavigate, onClose]);

  if (!current) return null;
  return (
    <div className="modal-backdrop modal-backdrop--dark" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section ref={dialogRef} className="evidence-modal" role="dialog" aria-modal="true" aria-labelledby="evidence-title">
        <header><div>{!hideMetadata ? <span className="mini-label">Kanıt inceleyici · {String(index + 1).padStart(2, "0")}/{String(items.length).padStart(2, "0")}</span> : null}<h2 id="evidence-title">{title}</h2></div><div className="evidence-modal__actions">{onDelete && current?.archiveItem ? <button type="button" className="icon-button evidence-modal__delete" aria-label={kind === "video" ? "Ekran kaydını sil" : "Ekran görüntüsünü sil"} onClick={() => onDelete(current.archiveItem)}><Trash2 aria-hidden="true" size={16} /></button> : null}{src ? <a className="icon-button" href={src} target="_blank" rel="noreferrer" aria-label="Kanıtı yeni sekmede aç"><Download aria-hidden="true" size={17} /></a> : null}<button ref={closeRef} className="icon-button" aria-label="Kapat" onClick={onClose}><X aria-hidden="true" size={18} /></button></div></header>
        <div className={`evidence-modal__canvas is-${kind}`}>
          {items.length > 1 ? <button type="button" className="evidence-modal__nav is-previous" disabled={!canPrevious} aria-label="Önceki kanıt" onClick={() => onNavigate?.(index - 1)}><ChevronLeft aria-hidden="true" size={24} /></button> : null}
          {src && kind === "video" ? <video src={src} controls playsInline preload="metadata">Tarayıcın video oynatmayı desteklemiyor.</video> : null}
          {src && kind === "image" ? <img src={src} alt={title} /> : null}
          {!src ? <div>{kind === "video" ? <Film aria-hidden="true" size={34} /> : <ImageOff aria-hidden="true" size={34} />}<p>{kind === "video" ? "Video kanıtı yüklenemedi." : "Ekran görüntüsü bulunamadı."}</p></div> : null}
          {items.length > 1 ? <button type="button" className="evidence-modal__nav is-next" disabled={!canNext} aria-label="Sonraki kanıt" onClick={() => onNavigate?.(index + 1)}><ChevronRight aria-hidden="true" size={24} /></button> : null}
        </div>
        {!hideMetadata ? <footer><span>{kind === "video" ? "VIDEO / WEBM" : "SCREENSHOT / IMAGE"}</span><kbd>← → gezin</kbd></footer> : null}
      </section>
    </div>
  );
}
