import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { blankRow } from "../../lib/backend";

/** Editable name/value rows; a row added here takes focus so typing can start at once. */
export default function KeyValueRows({ rows, onChange, keyPlaceholder, valuePlaceholder, disabled, toggle = true, addLabel = "Satır ekle" }) {
  const [focusId, setFocusId] = useState(null);
  const set = (id, changes) => onChange(rows.map((row) => (row.id === id ? { ...row, ...changes } : row)));
  const add = () => {
    const row = blankRow();
    setFocusId(row.id);
    onChange([...rows, row]);
  };
  return (
    <>
      {rows.length ? (
        <ul className="be-kv">
          {rows.map((row) => (
            <li key={row.id} className={`be-kv__row${toggle ? "" : " be-kv__row--plain"}`}>
              {toggle ? <input type="checkbox" aria-label="Satırı gönder" title="İşaret kaldırılırsa bu satır gönderilmez" checked={row.enabled !== false} onChange={(event) => set(row.id, { enabled: event.target.checked })} disabled={disabled} /> : null}
              <input aria-label="Ad" value={row.key} onChange={(event) => set(row.id, { key: event.target.value })} placeholder={keyPlaceholder} spellCheck="false" disabled={disabled} autoFocus={row.id === focusId} />
              <input aria-label="Değer" value={row.value} onChange={(event) => set(row.id, { value: event.target.value })} placeholder={valuePlaceholder} spellCheck="false" disabled={disabled} />
              <button type="button" className="be-icon-toggle" aria-label="Satırı sil" onClick={() => onChange(rows.filter((item) => item.id !== row.id))} disabled={disabled}><Trash2 aria-hidden="true" size={15} /></button>
            </li>
          ))}
        </ul>
      ) : null}
      {disabled ? null : <Button size="sm" variant="ghost" onClick={add}><Plus size={14} /> {addLabel}</Button>}
    </>
  );
}
