import { FileCode2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { Select } from "../ui/select";

export default function RecordedTestsDropdown({ tests = [], value, onChange, onRefresh, onDelete, loading, disabled = false }) {
  return (
    <div className="recorded-select">
      <Select
        className="recorded-select__picker"
        icon={FileCode2}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        ariaLabel="Kayıtlı test seç"
        placeholder="Senaryo seç"
        options={[
          { value: "", label: "Senaryo seç" },
          ...tests.map((test) => {
            const name = typeof test === "string" ? test : test.name;
            return { value: name, label: name, translate: false };
          }),
        ]}
      />
      <Button variant="ghost" size="icon" aria-label="Test listesini yenile" onClick={onRefresh} loading={loading}><RefreshCw size={16} /></Button>
      {value && onDelete ? <Button variant="danger-soft" size="icon" aria-label="Seçili testi sil" disabled={disabled} onClick={() => onDelete(value)}><Trash2 size={15} /></Button> : null}
    </div>
  );
}
