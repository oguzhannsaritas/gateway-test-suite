import { AnimatePresence } from "framer-motion";
import { ListChecks, Route, Trash2 } from "lucide-react";
import { useState } from "react";
import ConfirmClearStepsModal from "./confirmClearStepsModal";
import TestSteps from "./testSteps";

export default function TestPanel({
  steps = [],
  title = "Senaryo hattı",
  subtitle = "Adımlar çalışma sırasına göre yürütülür.",
  onRemove,
  onMove,
  onUpdate,
  onClear,
  clearDisabled = false,
  emptyTitle = "Hat henüz boş",
  emptyText = "Soldan bir aksiyon seçip ilk adımı ekle.",
  draggable = true,
  footer,
}) {
  const [clearOpen, setClearOpen] = useState(false);

  return (
    <>
      <section className="test-panel">
      <header className="test-panel__header">
        <div><h2>{title}</h2><p>{subtitle}</p></div>
        <div className="test-panel__header-actions">
          <span className="step-counter"><ListChecks aria-hidden="true" size={15} /> {String(steps.length).padStart(2, "0")} adım</span>
          {onClear ? <button type="button" className="test-panel__clear" disabled={!steps.length || clearDisabled} onClick={() => setClearOpen(true)}><Trash2 aria-hidden="true" size={13} /><span>Tümünü sil</span></button> : null}
        </div>
      </header>
      <div className="test-panel__list" role="list" aria-live="polite">
        {steps.length ? (
          <AnimatePresence initial={false}>
            {steps.map((step, index) => (
              <TestSteps
                key={step.id || `${step.testButton}-${index}`}
                step={step}
                index={index}
                total={steps.length}
                onRemove={onRemove}
                onMove={onMove}
                onUpdate={onUpdate}
                draggable={draggable}
              />
            ))}
          </AnimatePresence>
        ) : (
          <div className="test-panel__empty">
            <div><Route aria-hidden="true" size={23} /></div><strong>{emptyTitle}</strong><p>{emptyText}</p>
          </div>
        )}
      </div>
      {footer ? <footer className="test-panel__footer">{footer}</footer> : null}
      </section>
      <ConfirmClearStepsModal open={clearOpen} count={steps.length} onClose={() => setClearOpen(false)} onConfirm={onClear} />
    </>
  );
}
