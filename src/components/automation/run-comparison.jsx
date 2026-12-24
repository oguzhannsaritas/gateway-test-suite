import { useEffect, useState } from "react";
import { Ban, Check, CircleDashed, TrendingDown, TrendingUp, X } from "lucide-react";
import { useUiPreferences } from "../ui/ui-preferences";
import { getRunComparison } from "../../lib/api";
import { formatDuration, getErrorMessage } from "../../lib/utils";

const STATUS = {
  passed: { label: "Başarılı", icon: Check },
  failed: { label: "Başarısız", icon: X },
  error: { label: "Çalıştırılamadı", icon: Ban },
};
const CHANGE = {
  broken: { label: "Yeni bozuldu", tone: "bad" },
  fixed: { label: "Düzeldi", tone: "good" },
  new: { label: "Yeni adım", tone: "plain" },
};

const percentText = (value, language) => (language === "en" ? `${value}%` : `%${value}`);

const amount = (value, unit = "ms", language = "tr") => {
  if (value === null || value === undefined) return "—";
  if (unit === "ms") return formatDuration(Math.round(value));
  return unit === "%" ? percentText(value, language) : `${value} ${unit}`;
};

function Difference({ item }) {
  const { language } = useUiPreferences();
  const change = CHANGE[item.change];
  if (change) return <span className={`compare-tag is-${change.tone}`}>{change.label}</span>;
  if (!item.trend) return <span className="compare-none">—</span>;
  const percent = item.changePct === null ? "" : `${item.changePct > 0 ? "+" : "−"}${percentText(Math.abs(Math.round(item.changePct)), language)}`;
  if (item.trend === "same") return <span className="compare-none">{percent || "Aynı"}</span>;
  // The arrow shows which way the number moved; the colour and word say whether that is good.
  const Icon = item.changePct !== null && item.changePct < 0 ? TrendingDown : TrendingUp;
  return <span className={`compare-tag is-${item.trend === "worse" ? "bad" : "good"}`}><Icon aria-hidden="true" size={12} /> <span>{item.trend === "worse" ? "Kötüleşti" : "İyileşti"}</span> {percent}</span>;
}

/** Duration of the last runs; every bar also carries its verdict as an icon. */
function HistoryStrip({ history, currentId }) {
  const { date } = useUiPreferences();
  const longest = Math.max(...history.map((run) => run.durationMs || 0), 1);
  return (
    <ol className="compare-strip" aria-label="Son koşuların süresi">
      {history.map((run) => {
        const { label, icon: Icon } = STATUS[run.status] || STATUS.failed;
        const text = `${date(run.startedAt)} · ${label} · ${formatDuration(run.durationMs)}`;
        return (
          <li key={run.runId} className={`is-${run.status}${run.runId === currentId ? " is-current" : ""}`} tabIndex={0} aria-label={text}>
            <span className="compare-strip__plot"><i style={{ blockSize: `${Math.max(4, ((run.durationMs || 0) / longest) * 100)}%` }} /></span>
            <Icon aria-hidden="true" size={11} />
            <span className="compare-strip__tip" role="presentation"><b>{formatDuration(run.durationMs)}</b><span>{label}</span><span>{date(run.startedAt)}</span></span>
          </li>
        );
      })}
    </ol>
  );
}

/** How one run differs from the same test's earlier runs in the same environment. */
export default function RunComparison({ runId }) {
  const { language } = useUiPreferences();
  const [state, setState] = useState({ runId: null });
  useEffect(() => {
    let active = true;
    getRunComparison(runId)
      .then((data) => { if (active) setState({ runId, data }); })
      .catch((error) => { if (active) setState({ runId, error: getErrorMessage(error, "Karşılaştırma yüklenemedi.") }); });
    return () => { active = false; };
  }, [runId]);

  const { data, error } = state.runId === runId ? state : {};
  let body;
  if (error) body = <p className="form-error" role="alert">{error}</p>;
  else if (!data) body = <p className="be-muted"><CircleDashed aria-hidden="true" className="spin" size={14} /> <span>Karşılaştırılıyor</span></p>;
  else if (data.run.status === "error") body = <p className="account-hint">Bu koşu hiç başlayamadığı için karşılaştırılacak sonucu yok.</p>;
  else if (!data.previous) body = <p className="account-hint">Karşılaştırmak için aynı ortamda daha önce tamamlanmış bir koşu gerekiyor. Testi bir kez daha çalıştırınca burası dolar.</p>;
  else {
    body = (
      <>
        <div className="compare-overview">
          <HistoryStrip history={data.history} currentId={data.run.runId} />
          <dl>
            <div><dt>Bu koşu</dt><dd>{amount(data.duration.value)}</dd></div>
            <div><dt>Ortalama</dt><dd>{amount(data.duration.average)}</dd></div>
            <div><dt>Fark</dt><dd><Difference item={data.duration} /></dd></div>
          </dl>
        </div>
        <div className="compare-table-wrap">
          <table className="compare-table">
            <thead><tr><th>Adım</th><th>Önceki sonuç</th><th>Bu koşu</th><th>Ortalama</th><th>Fark</th></tr></thead>
            <tbody>
              {data.metrics.map((metric) => <tr key={metric.key} className="is-metric"><td>{metric.label}</td><td><span className="compare-none">—</span></td><td>{amount(metric.value, metric.unit, language)}</td><td>{amount(metric.average, metric.unit, language)}</td><td><Difference item={metric} /></td></tr>)}
              {data.steps.map((step) => <tr key={step.key}><td translate="no">{step.name}{step.occurrence ? ` (${step.occurrence})` : ""}</td><td>{STATUS[step.previousStatus]?.label || "—"}</td><td>{amount(step.durationMs)}</td><td>{amount(step.averageMs)}</td><td><Difference item={step} /></td></tr>)}
            </tbody>
          </table>
        </div>
        {data.removed.length ? <p className="account-hint"><span>Önceki koşuda olup bu koşuda olmayan adımlar:</span> <span translate="no">{data.removed.join(", ")}</span></p> : null}
        <p className="account-hint">Ortalama, aynı ortamdaki son 10 koşunun başarılı adımlarından hesaplanır. Küçük farklar kötüleşme sayılmaz.</p>
      </>
    );
  }
  return <section className="run-compare"><strong className="run-compare__title">Önceki koşularla karşılaştırma</strong>{body}</section>;
}
