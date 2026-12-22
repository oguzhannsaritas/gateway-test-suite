import { CloudCog, Cpu, FlaskConical, Route } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { humanizeAction } from "../../lib/utils";

export default function ExecutionBus({ scenario, stepCount = 0, steps = [], queue = null }) {
  const reduceMotion = useReducedMotion();
  const currentIndex = steps.findIndex((step) => step.status === "running");
  const currentStep = currentIndex >= 0 ? steps[currentIndex] : null;
  const completed = steps.filter((step) => ["passed", "failed", "skipped"].includes(step.status)).length;
  const progress = currentIndex >= 0 ? currentIndex + 1 : completed;
  const activity = currentStep ? `${String(progress).padStart(2, "0")} / ${String(stepCount).padStart(2, "0")} çalışıyor`
    : completed ? `${completed} / ${stepCount} adım tamamlandı` : "Runner yanıtı bekleniyor";
  const stages = [
    { icon: Route, no: "01", label: "Kaynak", title: scenario || "Senaryo hazırlanıyor", state: "done" },
    { icon: Cpu, no: "02", label: "Motor", title: currentStep ? "Runner adımları yürütüyor" : queue ? (queue.position ? `Sırada · önünde ${queue.position} koşu var` : "Sırada · sıradaki koşu sensin") : "Runner yanıtı bekleniyor", state: currentStep ? "done" : "active" },
    { icon: FlaskConical, no: "03", label: "Yürüt", title: currentStep ? `${String(progress).padStart(2, "0")}. adım · ${humanizeAction(currentStep.testButton)}` : `${stepCount} adım koşuya alındı`, state: currentStep ? "active" : "queued" },
    { icon: CloudCog, no: "04", label: "Kanıt", title: "Koşu sonunda oluşturulacak", state: "queued" },
  ];

  return (
    <motion.section
      className="execution-bus"
      aria-live="polite"
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="execution-bus__orbit" aria-hidden="true" />
      <header><span>{queue && !currentStep ? "Sırada bekliyor" : "Canlı yürütme"}</span><strong>{queue && !currentStep ? (queue.position ? `Önünde ${queue.position} koşu var` : "Sıradaki koşu sensin") : activity}</strong></header>
      <div className="execution-bus__stages">
        {stages.map(({ icon: Icon, ...stage }, index) => (
          <div className={`execution-bus__stage is-${stage.state}`} key={stage.no}>
            <div className="execution-bus__rail" aria-hidden="true"><i />{index < stages.length - 1 ? <span /> : null}</div>
            <div className="execution-bus__icon"><Icon aria-hidden="true" size={21} /></div>
            <div className="execution-bus__copy"><span>{stage.no} / {stage.label}</span><strong>{stage.title}</strong></div>
          </div>
        ))}
      </div>
    </motion.section>
  );
}
