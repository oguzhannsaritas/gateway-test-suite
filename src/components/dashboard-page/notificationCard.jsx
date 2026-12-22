import { useUiPreferences } from "../ui/ui-preferences";
import { Bell, CheckCircle2, CircleAlert, Info, Trash2 } from "lucide-react";

const icons = { success: CheckCircle2, error: CircleAlert, warning: CircleAlert, info: Info };

export default function NotificationCard({ note, onDelete }) {
  const { date } = useUiPreferences();
  const level = note.level || note.type || "info";
  const Icon = icons[level] || Bell;
  return (
    <article className={`notification-card is-${level}`}>
      <span className="notification-card__icon"><Icon aria-hidden="true" size={15} /></span>
      <div><strong>{note.title || "Bildirim"}</strong><p>{note.message}</p><time>{date(note.createdAt)}</time></div>
      {onDelete ? <button type="button" aria-label="Bildirimi sil" onClick={() => onDelete(note.id)}><Trash2 aria-hidden="true" size={14} /></button> : null}
    </article>
  );
}
