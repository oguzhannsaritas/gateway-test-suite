import { Check, Clock3, Eye, Image, X } from "lucide-react";
import { formatDuration, humanizeAction } from "../../lib/utils";

export default function TestResultManuel({ steps = [], onEvidence }) {
  const passed = steps.filter((step) => step.status === "passed").length;
  const failed = steps.filter((step) => step.status === "failed").length;
  return (
    <section className="result-rail">
      <header><div><span className="mini-label">Kaydedilen plan sırası</span><h2>Adım sonuçları</h2></div><span className={failed ? "is-failed" : ""}>{passed}/{steps.length} geçti</span></header>
      <div className="result-rail__list">
        {steps.map((step, index) => {
          const status = step.status || "pending";
          const detail = [step.selectedStep, step.value].filter(Boolean).join(" · ") || "—";
          const duration = Number(step.durationMs) > 0 ? formatDuration(step.durationMs) : "—";
          return (
            <article className={`result-step is-${status}`} key={step.stepId || step.id || index}>
              <div className="result-step__rail" aria-hidden="true"><span>{status === "passed" ? <Check aria-hidden="true" size={14} /> : status === "failed" ? <X aria-hidden="true" size={14} /> : <Clock3 aria-hidden="true" size={13} />}</span><i /></div>
              <div className="result-step__content">
                <div className="result-step__meta"><span>{String(index + 1).padStart(2, "0")} / {humanizeAction(step.testButton)}</span><em>{duration}</em></div>
                <code>{detail}</code>
                {step.error ? <p>{step.error}</p> : null}
                {step.screenshotStatus === "failed" ? <p className="evidence-warning">Ekran görüntüsü alınamadı: {step.screenshotError || "Kanıt dosyası yok."}</p> : null}
              </div>
              {step.screenshot ? <button type="button" className="evidence-button" onClick={() => onEvidence?.(step.screenshot, `${index + 1}. adım kanıtı`)}><Image aria-hidden="true" size={14} /><span>Kanıt</span><Eye aria-hidden="true" size={13} /></button> : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
