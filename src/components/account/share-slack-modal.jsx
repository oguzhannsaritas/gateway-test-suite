import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Send, Slack, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { getConnections, shareRunToSlack } from "../../lib/api";
import { getErrorMessage } from "../../lib/utils";

const CONTENT = [
  { key: "summary", label: "Sonuç özeti", detail: "Durum, süre, adım sayısı ve varsa başarısız adım" },
  { key: "logs", label: "Loglar", detail: "Tüm koşu logu metin dosyası olarak" },
  { key: "screenshots", label: "Ekran görüntüleri", detail: "Her adımın görüntüsü" },
  { key: "videos", label: "Video", detail: "Test oturumu kaydı" },
];

/** Lets the user pick which parts of a finished run go to their Slack channel. */
export default function ShareSlackModal({ run, onClose }) {
  const [include, setInclude] = useState({ summary: true, logs: false, screenshots: false, videos: false });
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [slack, setSlack] = useState(null);
  const open = Boolean(run);

  // Parents pass a new onClose on every render (run polling re-renders often);
  // read the latest one through refs so the connection is loaded once per open.
  const latest = useRef({ sending, onClose });
  latest.current = { sending, onClose };

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setSlack(null);
    getConnections()
      .then((connections) => { if (active) setSlack(connections.slack); })
      .catch(() => { if (active) setSlack({ connected: false }); });
    const onKey = (event) => { if (event.key === "Escape" && !latest.current.sending) latest.current.onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { active = false; window.removeEventListener("keydown", onKey); };
  }, [open]);

  const counts = {
    logs: run?.logs?.length || 0,
    screenshots: new Set([...(run?.artifacts?.screenshots || []), ...(run?.steps || []).map((step) => step.screenshot).filter(Boolean)]).size,
    videos: run?.artifacts?.videos?.length || 0,
  };

  const send = async () => {
    setSending(true);
    try {
      const result = await shareRunToSlack(run.runId, { include, note: note.trim() || undefined });
      toast.success(`Slack'e gönderildi${result.channelName ? ` · #${result.channelName}` : ""}${result.files ? ` · ${result.files} dosya` : ""}`);
      onClose();
    } catch (error) {
      toast.error(getErrorMessage(error, "Slack'e gönderilemedi."));
    } finally { setSending(false); }
  };

  return (
    <AnimatePresence>
      {open ? (
        <motion.div className="modal-backdrop" role="presentation" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => event.target === event.currentTarget && !sending && onClose()}>
          <motion.section className="share-dialog" role="dialog" aria-modal="true" aria-labelledby="share-slack-title" initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 5 }} transition={{ duration: 0.18 }}>
            <button type="button" className="share-dialog__close icon-button" aria-label="Kapat" disabled={sending} onClick={onClose}><X aria-hidden="true" size={16} /></button>
            <header><span className="connection-logo is-slack"><Slack aria-hidden="true" size={18} /></span><div><h2 id="share-slack-title">Slack'e gönder</h2><p>{run.scenario || run.name}{slack?.connected ? ` → ${slack.channelName ? `#${slack.channelName}` : slack.channelId}` : ""}</p></div></header>

            {slack && !slack.connected ? (
              <div className="share-dialog__empty"><p>Henüz bir Slack bağlantın yok. Önce kanalını bağla, sonra sonuçları buradan gönder.</p><Link className="button button--primary button--sm" to="/connections" onClick={onClose}><span>Bağlantılar'a git</span></Link></div>
            ) : (
              <>
                <fieldset className="share-options">
                  <legend>Gönderilecek içerik</legend>
                  {CONTENT.map(({ key, label, detail }) => {
                    const available = key === "summary" || counts[key] > 0;
                    return (
                      <label key={key} className={available ? "" : "is-disabled"}>
                        <input type="checkbox" checked={include[key] && available} disabled={!available} onChange={(event) => setInclude((current) => ({ ...current, [key]: event.target.checked }))} />
                        <span><strong>{label}{key !== "summary" ? <em>{counts[key]}</em> : null}</strong><small>{available ? detail : "Bu koşuda yok"}</small></span>
                      </label>
                    );
                  })}
                </fieldset>
                <label className="field"><span>Not <small>isteğe bağlı</small></span><textarea rows={2} maxLength={1500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ekibe iletmek istediğin kısa not" /></label>
                <div className="share-dialog__actions">
                  <Button variant="ghost" size="sm" disabled={sending} onClick={onClose}>Vazgeç</Button>
                  <Button size="sm" loading={sending} disabled={!slack || !Object.entries(include).some(([key, value]) => value && (key === "summary" || counts[key] > 0))} onClick={send}><Send size={14} /> Gönder</Button>
                </div>
              </>
            )}
          </motion.section>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
