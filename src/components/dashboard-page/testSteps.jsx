import { ArrowDown, ArrowUp, GripVertical, Trash2 } from "lucide-react";
import { actionNeedsTarget, actionNeedsValue } from "../../lib/actions";
import { motion } from "framer-motion";
import { humanizeAction } from "../../lib/utils";
import { isSensitiveFillStep } from "../../lib/sensitive-fields";
import { Select } from "../ui/select";

export default function TestSteps({ step, index, total, onRemove, onMove, onUpdate, draggable = true }) {
  const status = step.status || "pending";
  const canUpdate = Boolean(onUpdate) && step.editable !== false;
  const selectorLabel = step.testButton === "Goto URL" ? "URL" : step.testButton?.includes("Wait") ? "Parametre" : "Hedef";
  const selectorIsParameterless = !actionNeedsTarget(step.testButton);
  const valueIsSensitive = isSensitiveFillStep(step);

  const handleDrop = (event) => {
    event.preventDefault();
    const from = Number(event.dataTransfer.getData("text/plain"));
    if (Number.isFinite(from)) onMove?.(from, index);
  };

  return (
    <motion.article
      layout
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -12 }}
      className={`test-step is-${status}`}
      draggable={draggable}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", String(index));
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
    >
      <div className="test-step__rail" aria-hidden="true">
        <span className="test-step__number">{String(index + 1).padStart(2, "0")}</span>
        <i />
      </div>
      <div className="test-step__body">
        <header>
          <div className="test-step__title">
            {draggable ? <GripVertical size={16} aria-hidden="true" /> : null}
            <span>{humanizeAction(step.testButton)}</span>
            <em>{status === "pending" ? "Bekliyor" : status === "running" ? "Çalışıyor" : status === "passed" ? "Geçti" : status === "skipped" ? "Atlandı" : "Kaldı"}</em>
          </div>
          <div className="test-step__controls">
            {draggable && onMove ? (
              <>
                <button type="button" aria-label={`${index + 1}. adımı yukarı taşı`} disabled={index === 0} onClick={() => onMove(index, index - 1)}><ArrowUp aria-hidden="true" size={14} /></button>
                <button type="button" aria-label={`${index + 1}. adımı aşağı taşı`} disabled={index === total - 1} onClick={() => onMove(index, index + 1)}><ArrowDown aria-hidden="true" size={14} /></button>
              </>
            ) : null}
            {onRemove ? <button type="button" className="is-danger" aria-label={`${index + 1}. adımı sil`} onClick={() => onRemove(step.id)}><Trash2 aria-hidden="true" size={14} /></button> : null}
          </div>
        </header>
        <div className="test-step__fields">
          {step.selectedStep || (canUpdate && !selectorIsParameterless) ? (
            <label><span>{selectorLabel}</span>{canUpdate && step.testButton === "Scroll" ? <Select value={step.selectedStep || "down"} onValueChange={(value) => onUpdate(step.id, { selectedStep: value })} ariaLabel="Kaydırma yönü" options={[{ value: "down", label: "Aşağı" }, { value: "up", label: "Yukarı" }]} /> : <input value={step.selectedStep || ""} readOnly={!canUpdate} onChange={(event) => canUpdate && onUpdate(step.id, { selectedStep: event.target.value })} />}</label>
          ) : null}
          {step.value || (canUpdate && actionNeedsValue(step.testButton)) ? (
            <label><span>Değer</span>{canUpdate && step.testButton === "Wait For Load State" ? <Select value={step.value || "load"} onValueChange={(value) => onUpdate(step.id, { value })} ariaLabel="Yüklenme durumu" options={["load", "domcontentloaded", "networkidle"]} /> : <input type={valueIsSensitive ? "password" : "text"} autoComplete={valueIsSensitive ? "new-password" : undefined} value={step.value || ""} readOnly={!canUpdate} onChange={(event) => canUpdate && onUpdate(step.id, { value: event.target.value })} />}</label>
          ) : null}
        </div>
        {step.error ? <p className="test-step__error">{step.error}</p> : null}
        {step.durationMs !== undefined ? <span className="test-step__duration">{step.durationMs} ms</span> : null}
      </div>
    </motion.article>
  );
}
