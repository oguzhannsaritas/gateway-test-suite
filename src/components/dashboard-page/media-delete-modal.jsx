/* Hallmark · component: confirmation dialog · genre: editorial workspace · system: Season
 * states: default · hover · focus · active · disabled · loading · error · success
 */
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Film, Image, Trash2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "../ui/button";

export default function MediaDeleteModal({ items = [], loading, onClose, onConfirm }) {
  const item = items[0];
  const many = items.length > 1;
  const videos = items.filter((entry) => entry.kind === "video").length;
  const images = items.length - videos;
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const reduceMotion = useReducedMotion();
  const open = Boolean(item);
  const video = item?.kind === "video";
  const MediaIcon = video ? Film : Image;

  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    const timer = window.setTimeout(() => cancelRef.current?.focus(), 30);
    const onKey = (event) => {
      if (event.key === "Escape" && !loading) { event.preventDefault(); onClose(); return; }
      if (event.key !== "Tab") return;
      const focusable = [...dialogRef.current?.querySelectorAll('button:not([disabled]), [tabindex]:not([tabindex="-1"])') || []];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.clearTimeout(timer); window.removeEventListener("keydown", onKey); opener?.focus?.(); };
  }, [open, loading, onClose]);

  return <AnimatePresence>{open ? <motion.div className="modal-backdrop clear-steps-backdrop" role="presentation" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => event.target === event.currentTarget && !loading && onClose()}>
    <motion.section ref={dialogRef} className="clear-steps-dialog media-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="media-delete-title" aria-describedby="media-delete-description" initial={{ opacity: 0, y: 8, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 5, scale: .985 }} transition={reduceMotion ? { duration: 0 } : { duration: .18, ease: [0.22, 1, .36, 1] }}>
      <button type="button" className="clear-steps-dialog__close" aria-label="Modalı kapat" disabled={loading} onClick={onClose}><X aria-hidden="true" size={16} /></button>
      <div className="clear-steps-dialog__icon"><MediaIcon aria-hidden="true" size={20} /></div>
      <span className="mini-label">Kalıcı medya silme</span>
      <h2 id="media-delete-title">{many ? `${items.length} kanıt silinsin mi?` : video ? "Ekran kaydı silinsin mi?" : "Ekran görüntüsü silinsin mi?"}</h2>
      <p id="media-delete-description">{many ? <>Seçtiğin <strong>{[[images, "ekran görüntüsü"], [videos, "video"]].filter(([count]) => count).map(([count, label]) => `${count} ${label}`).join(" ve ")}</strong> kalıcı olarak silinecek. Bu işlem geri alınamaz.</> : <><strong>{item.title}</strong> testinin <b>{item.stepLabel.toLocaleLowerCase("tr")}</b> kaydı silinecek. Bu işlem geri alınamaz.</>}</p>
      <div className="clear-steps-dialog__actions">
        <Button ref={cancelRef} variant="ghost" size="sm" disabled={loading} onClick={onClose}>Hayır</Button>
        <Button variant="danger" size="sm" loading={loading} onClick={onConfirm}><Trash2 size={14} /> Evet, sil</Button>
      </div>
    </motion.section>
  </motion.div> : null}</AnimatePresence>;
}
