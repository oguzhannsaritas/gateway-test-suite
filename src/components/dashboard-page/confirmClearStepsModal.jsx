import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ListX, Trash2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "../ui/button";

export default function ConfirmClearStepsModal({ open, count, onClose, onConfirm }) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    const focusTimer = window.setTimeout(() => cancelRef.current?.focus(), 30);
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...dialogRef.current?.querySelectorAll('button:not([disabled]), [tabindex]:not([tabindex="-1"])') || []];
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
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKey);
      if (opener instanceof HTMLElement && document.contains(opener)) opener.focus();
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="modal-backdrop clear-steps-backdrop"
          role="presentation"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.14 }}
          onMouseDown={(event) => event.target === event.currentTarget && onClose()}
        >
          <motion.section
            ref={dialogRef}
            className="clear-steps-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-steps-title"
            aria-describedby="clear-steps-description"
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 5, scale: 0.985 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <button type="button" className="clear-steps-dialog__close" aria-label="Modalı kapat" onClick={onClose}><X aria-hidden="true" size={16} /></button>
            <div className="clear-steps-dialog__icon"><ListX aria-hidden="true" size={20} /><span>{count}</span></div>
            <span className="mini-label">Toplu adım silme</span>
            <h2 id="clear-steps-title">Tüm adımlar silinsin mi?</h2>
            <p id="clear-steps-description"><strong>{count} adım</strong> mevcut çalışma alanından kaldırılacak. Bu işlem geri alınamaz.</p>
            <div className="clear-steps-dialog__actions">
              <Button ref={cancelRef} variant="ghost" size="sm" onClick={onClose}>Vazgeç</Button>
              <Button variant="danger" size="sm" onClick={() => { onClose(); onConfirm(); }}><Trash2 size={14} /> Tümünü sil</Button>
            </div>
          </motion.section>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
