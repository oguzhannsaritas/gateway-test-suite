/* Hallmark · component: post-run log table · genre: modern-minimal · theme: Season Workspace
 * states: default · hover · focus · active · disabled · loading · error · success
 * pre-emit critique: P5 H5 E5 S5 R5 V5 · contrast: pass (40–41)
 */
import { Fragment, useMemo, useState } from "react";
import { Braces, CheckCircle2, ChevronDown, CircleAlert, Info, Search, TerminalSquare } from "lucide-react";
import { buildLogRows, formatObservationData } from "../../lib/run-presentation";
import { cleanLogMessage } from "../../lib/utils";
import { Select } from "../ui/select";
import { useUiPreferences } from "../ui/ui-preferences";

const levelMeta = {
  success: { label: "Başarılı", Icon: CheckCircle2 },
  error: { label: "Hata", Icon: CircleAlert },
  warning: { label: "Uyarı", Icon: CircleAlert },
  info: { label: "Bilgi", Icon: Info },
};

const captureMeta = {
  payload: { label: "Payload", description: "Giden veri" },
  response: { label: "Response", description: "Gelen veri" },
};

function detailsSearchValue(details) {
  try {
    return JSON.stringify(details || "");
  } catch {
    return "";
  }
}

export default function WebConsole({ logs = [], steps = [] }) {
  const { t, date } = useUiPreferences();
  const [level, setLevel] = useState("all");
  const [query, setQuery] = useState("");
  const [expandedRows, setExpandedRows] = useState(() => new Set());
  const rows = useMemo(() => buildLogRows(logs, steps), [logs, steps]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr");
    return rows.filter((row) => (level === "all" || row.level === level)
      && (!needle || [row.message, row.stepLabel, row.stepNumber ? `adım ${row.stepNumber}` : "koşu", detailsSearchValue(row.details)]
        .join(" ").toLocaleLowerCase("tr").includes(needle)));
  }, [rows, level, query]);

  const toggleDetails = (rowId) => {
    setExpandedRows((current) => {
      const next = new Set(current);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  return (
    <section className="execution-log" aria-labelledby="execution-log-title">
      <header className="execution-log__head">
        <div className="execution-log__title"><TerminalSquare aria-hidden="true" size={18} /><div><span className="mini-label">Kronolojik kayıt</span><h2 id="execution-log-title">Koşu günlüğü</h2></div><i aria-label={`${filtered.length} kayıt gösteriliyor`}>{filtered.length}/{rows.length}</i></div>
        <div className="console-filters">
          <label><Search aria-hidden="true" size={14} /><input aria-label="Loglarda ara" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Mesaj veya adım ara" /></label>
          <Select ariaLabel="Log seviyesi" value={level} onValueChange={setLevel} options={[{ value: "all", label: "Tüm seviyeler" }, { value: "success", label: "Başarılı" }, { value: "info", label: "Bilgi" }, { value: "error", label: "Hata" }, { value: "warning", label: "Uyarı" }]} />
        </div>
      </header>
      <div className="execution-log__body">
        {filtered.length ? (
          <table className="execution-log__table">
            <caption className="sr-only">Test koşusunun kaynak sırasındaki log kayıtları</caption>
            <colgroup><col className="is-sequence" /><col className="is-time" /><col className="is-level" /><col className="is-step" /><col /></colgroup>
            <thead><tr><th scope="col">Sıra</th><th scope="col">Zaman</th><th scope="col">Seviye</th><th scope="col">Bağlam</th><th scope="col">Mesaj</th></tr></thead>
            <tbody>
              {filtered.map((row) => {
                const meta = levelMeta[row.level] || levelMeta.info;
                const Icon = meta.Icon;
                const observation = row.details?.kind === "api-observation" ? row.details : null;
                const capture = captureMeta[observation?.capture] || { label: "Veri", description: "Yakalanan veri" };
                const detailId = `execution-log-detail-${row.sequence}`;
                const isExpanded = expandedRows.has(row.id);
                return (
                  <Fragment key={row.id}>
                    <tr className={`is-${row.level}${isExpanded ? " is-expanded" : ""}`}>
                      <td data-label={t("Sıra")}><span className="execution-log__sequence">#{String(row.sequence).padStart(2, "0")}</span></td>
                      <td data-label={t("Zaman")}><time>{date(row.timestamp, { second: "2-digit" })}</time></td>
                      <td data-label={t("Seviye")}><span className={`execution-log__level is-${row.level}`}><Icon aria-hidden="true" size={13} /> {meta.label}</span></td>
                      <td data-label={t("Bağlam")}><span className="execution-log__context"><strong>{row.stepNumber ? `Adım ${String(row.stepNumber).padStart(2, "0")}` : "Koşu"}</strong>{row.stepNumber ? <small>{row.stepLabel}</small> : null}</span></td>
                      <td className="execution-log__message-cell" data-label={t("Mesaj")}>
                        <span className="execution-log__message">{cleanLogMessage(row.message) || "—"}</span>
                        {observation ? (
                          <button
                            className="execution-log__detail-toggle"
                            type="button"
                            aria-expanded={isExpanded}
                            aria-controls={detailId}
                            onClick={() => toggleDetails(row.id)}
                          >
                            <Braces aria-hidden="true" size={14} />
                            <span>{isExpanded ? `${capture.label} verisini gizle` : `${capture.label} verisini göster`}</span>
                            <ChevronDown aria-hidden="true" size={14} />
                          </button>
                        ) : null}
                      </td>
                    </tr>
                    {observation && isExpanded ? (
                      <tr className="execution-log__detail-row">
                        <td colSpan="5">
                          <section id={detailId} className="execution-log__detail" aria-label={`${capture.label} ayrıntısı`}>
                            <header>
                              <div><Braces aria-hidden="true" size={16} /><span>{capture.description}</span></div>
                              {observation.truncated ? <strong>Kısaltıldı</strong> : null}
                            </header>
                            <dl>
                              <div><dt>Metot</dt><dd>{observation.method || "—"}</dd></div>
                              <div><dt>URL</dt><dd><code>{observation.url || "—"}</code></dd></div>
                              {observation.capture === "response" ? <div><dt>Durum</dt><dd>{observation.status ? `${observation.status}${observation.statusText ? ` · ${observation.statusText}` : ""}` : "—"}</dd></div> : null}
                              {observation.contentType ? <div><dt>İçerik türü</dt><dd>{observation.contentType}</dd></div> : null}
                            </dl>
                            <pre tabIndex="0"><code>{formatObservationData(observation.data)}</code></pre>
                          </section>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        ) : <div className="execution-log__empty"><TerminalSquare aria-hidden="true" size={22} /><strong>{rows.length ? "Filtreyle eşleşen kayıt yok" : "Yürütme kaydı yok"}</strong><span>{rows.length ? "Arama metnini veya log seviyesini değiştir." : "Motor bir log döndürdüğünde kaynak sırasıyla burada görünür."}</span></div>}
      </div>
    </section>
  );
}
