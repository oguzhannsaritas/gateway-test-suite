import { ArrowUpRight } from "lucide-react";

export default function MostRunTests({ tests = [] }) {
  const max = Math.max(...tests.map((test) => Number(test.runs) || 0), 1);
  return (
    <div className="frequency-list">
      {tests.length ? tests.map((test, index) => (
        <article className="frequency-list__item" key={`${test.name}-${index}`}>
          <span className="frequency-list__rank">{String(index + 1).padStart(2, "0")}</span>
          <div className="frequency-list__body">
            <div><strong translate="no">{test.name}</strong><span>{test.runs} koşu · %{Math.round(Number(test.passRate) || 0)} başarı</span></div>
            <div
              className="meter"
              role="progressbar"
              aria-label={`${test.name} çalıştırma yoğunluğu`}
              aria-valuemin={0}
              aria-valuemax={max}
              aria-valuenow={Number(test.runs) || 0}
            ><i style={{ width: `${(Number(test.runs) / max) * 100}%` }} /></div>
          </div>
          <ArrowUpRight aria-hidden="true" size={16} />
        </article>
      )) : <div className="empty-compact">Henüz tekrarlanan bir senaryo yok.</div>}
    </div>
  );
}
