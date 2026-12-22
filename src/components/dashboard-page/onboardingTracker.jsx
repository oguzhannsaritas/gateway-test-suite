import { Check, Circle, WandSparkles } from "lucide-react";
import { Link } from "react-router-dom";

/** Start-up checklist driven by what the workspace actually contains. */
export default function OnboardingTracker({ hasScenario = false, hasRun = false }) {
  const items = [
    { title: "Bir test yolu seç", detail: "Manuel kurulum veya tarayıcı kaydı", done: hasScenario },
    { title: "İlk senaryoyu kaydet", detail: "Adımları gözden geçir", done: hasScenario },
    { title: "Testi çalıştır", detail: "Kanıtları ve logları izle", done: hasRun },
  ];
  return (
    <section className="onboarding-panel">
      <header>
        <div><span className="mini-label">Başlangıç rotası</span><h2>Kontrolü devral</h2><Link className="text-link text-link--light" to="/guide">Saha rehberini aç <ArrowIcon /></Link></div>
        <span className="onboarding-panel__icon" aria-hidden="true"><WandSparkles aria-hidden="true" size={18} /></span>
      </header>
      <div className="onboarding-panel__track">
        {items.map((item, index) => (
          <div className={`onboarding-step ${item.done ? "is-done" : ""}`} key={item.title}>
            <span className="onboarding-step__mark" aria-hidden="true">{item.done ? <Check aria-hidden="true" size={13} /> : <Circle aria-hidden="true" size={10} />}</span>
            <div><strong>{item.title}</strong><small>{item.detail}</small></div>
            <em>{String(index + 1).padStart(2, "0")}</em>
          </div>
        ))}
      </div>
    </section>
  );
}

function ArrowIcon() {
  return <span aria-hidden="true">↗</span>;
}
