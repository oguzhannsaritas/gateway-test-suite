import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, CheckCheck, Inbox } from "lucide-react";
import { deleteNotification, getNotifications } from "../../lib/api";
import NotificationCard from "./notificationCard";
import { useAuth } from "../account/auth-context";

export default function NotificationDropdown() {
  const { canWrite } = useAuth();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState([]);
  const ref = useRef(null);

  const load = useCallback(() => getNotifications().then(setNotes).catch(() => setNotes([])), []);
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 20_000);
    return () => window.clearInterval(timer);
  }, [load]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => !ref.current?.contains(event.target) && setOpen(false);
    const key = (event) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", key); };
  }, [open]);

  const remove = async (id) => {
    setNotes((current) => current.filter((note) => note.id !== id));
    try { await deleteNotification(id); } catch { /* Optimistic local removal is enough. */ }
  };

  return (
    <div className="notification-dropdown" ref={ref}>
      <button className="icon-button notification-trigger" aria-label={`${notes.length} bildirim`} aria-expanded={open} aria-controls="notification-popover" onClick={() => { setOpen((value) => !value); if (!open) load(); }}>
        <Bell aria-hidden="true" size={18} />{notes.length ? <span>{notes.length > 9 ? "9+" : notes.length}</span> : null}
      </button>
      {open ? (
        <section id="notification-popover" className="notification-popover" role="dialog" aria-labelledby="notification-title">
          <header><div><span className="mini-label">Sistem notları</span><h2 id="notification-title">Bildirimler</h2></div><CheckCheck aria-hidden="true" size={18} /></header>
          <div className="notification-popover__list">{notes.length ? notes.map((note) => <NotificationCard key={note.id} note={note} onDelete={canWrite ? remove : undefined} />) : <div className="notification-empty"><Inbox aria-hidden="true" size={24} /><strong>Gelen kutusu temiz</strong><p>Yeni koşu olayları burada görünecek.</p></div>}</div>
        </section>
      ) : null}
    </div>
  );
}
