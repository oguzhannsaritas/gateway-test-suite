import { useUiPreferences } from "../ui/ui-preferences";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Ban, Check, ChevronDown, CircleDashed, ExternalLink, FilterX, RefreshCw, Search, TableProperties, TerminalSquare, X, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { DateTimePicker } from "../ui/date-time-picker";
import { Select } from "../ui/select";
import { getLastTests } from "../../lib/api";
import ShareSlackModal from "../account/share-slack-modal";
import RunComparison from "../automation/run-comparison";
import { formatDuration, getErrorMessage, cleanLogMessage, endOfMinute } from "../../lib/utils";

const statusMeta = {
  passed: { label: "Başarılı", icon: Check },
  failed: { label: "Başarısız", icon: X },
  error: { label: "Çalıştırılamadı", icon: Ban },
  running: { label: "Çalışıyor", icon: CircleDashed },
};

function buildIdFor(run) {
  const direct = Number(run?.jenkinsBuildId);
  if (Number.isInteger(direct)) return direct;
  const match = String(run?.runId || "").match(/^jenkins-(\d+)$/u);
  return match ? Number(match[1]) : null;
}

function rowIdFor(run) {
  return buildIdFor(run) ?? run?.runId ?? `${run?.name || "test"}-${run?.startedAt || "unknown"}`;
}

function consoleTextUrl(run, detail) {
  const source = detail?.consoleUrl || detail?.jenkinsBuildUrl || run?.jenkinsBuildUrl;
  if (!source) return null;
  return `${String(source).replace(/\/(?:console|consoleText)\/?$/u, "").replace(/\/?$/u, "/")}consoleText`;
}

function inDateRange(run, from, to) {
  const timestamp = new Date(run.startedAt).getTime();
  if (!Number.isFinite(timestamp)) return !from && !to;
  if (from && timestamp < new Date(from).getTime()) return false;
  if (to && timestamp > endOfMinute(to)) return false;
  return true;
}

export default function AllTestResults() {
  const { date } = useUiPreferences();
  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [openId, setOpenId] = useState(null);
  const [details, setDetails] = useState({});
  const [detailLoading, setDetailLoading] = useState(null);

  const load = async () => {
    setLoading(true);
    try { setRuns(await getLastTests(500)); }
    catch (error) { toast.error(getErrorMessage(error, "Test sonuçları yüklenemedi.")); }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr");
    return runs.filter((run) => {
      const buildId = buildIdFor(run);
      const haystack = [run.name, run.scenario, run.startedBy, run.executor, run.runId, buildId].join(" ").toLocaleLowerCase("tr");
      return (!needle || haystack.includes(needle))
        && (status === "all" || run.status === status)
        && inDateRange(run, from, to);
    });
  }, [runs, query, status, from, to]);

  const counts = useMemo(() => ({
    all: runs.length,
    passed: runs.filter((run) => run.status === "passed").length,
    failed: runs.filter((run) => run.status === "failed").length,
    error: runs.filter((run) => run.status === "error").length,
    running: runs.filter((run) => run.status === "running").length,
  }), [runs]);

  const toggle = async (run) => {
    const id = rowIdFor(run);
    if (openId === id) return setOpenId(null);
    setOpenId(id);
    // Stored runs already carry their logs and steps.
    setDetails((current) => ({ ...current, [id]: run }));
  };

  const [shareRun, setShareRun] = useState(null);
  const resetFilters = () => { setQuery(""); setStatus("all"); setFrom(""); setTo(""); };

  return (
    <div className="all-results-page">
      <section className="results-archive-hero page-heading">
        <h2>Sonuç arşivi</h2>
        <p>Koşunun durumunu, süresini, zamanını ve adım loglarını filtreleyerek incele; sonucu Slack’e gönder.</p>
      </section>

      <section className="results-archive-summary" aria-label="Sonuç özeti">
        {[['all', 'Toplam'], ['passed', 'Başarılı'], ['failed', 'Başarısız'], ['error', 'Çalıştırılamadı'], ['running', 'Çalışıyor']].map(([key, label]) => <button type="button" aria-pressed={status === key} className={`is-${key}${status === key ? " is-active" : ""}`} key={key} onClick={() => setStatus(key)}><span>{label}</span><strong>{counts[key]}</strong></button>)}
      </section>

      <section className="results-archive-card">
        <header className="results-filter-bar">
          <label className="results-search"><Search aria-hidden="true" size={16} /><span>Genel filtre</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Test adı, build veya kullanıcı ara" /></label>
          <label className="results-filter-date results-filter-date--start"><span>Başlangıç</span><DateTimePicker value={from} onValueChange={setFrom} max={to || undefined} ariaLabel="Başlangıç tarih ve saat" placeholder="Tarih seç" /></label>
          <label className="results-filter-date"><span>Bitiş</span><DateTimePicker value={to} onValueChange={setTo} min={from || undefined} ariaLabel="Bitiş tarih ve saat" placeholder="Tarih seç" /></label>
          <label><span>Durum</span><Select value={status} onValueChange={setStatus} ariaLabel="Sonuç durumu" options={[{ value: "all", label: "Tümü" }, { value: "passed", label: "Başarılı" }, { value: "failed", label: "Başarısız" }, { value: "error", label: "Çalıştırılamadı" }, { value: "running", label: "Çalışıyor" }]} /></label>
          <Button variant="ghost" size="sm" onClick={resetFilters}><FilterX size={14} /> Temizle</Button>
          <Button variant="soft" size="sm" onClick={load} loading={loading}><RefreshCw size={14} /> Yenile</Button>
        </header>

        <div className="results-table-wrap">
          <table className="results-table">
            <thead><tr><th>Build</th><th>Test senaryosu</th><th>Durum</th><th>Başlangıç</th><th>Bitiş</th><th>Süre</th><th>Kaynak</th><th><span className="sr-only">Ayrıntı</span></th></tr></thead>
            <tbody>
              {filtered.map((run, index) => {
                const buildId = buildIdFor(run);
                const id = rowIdFor(run);
                const expanded = openId === id;
                const meta = statusMeta[run.status] || statusMeta.running;
                const StatusIcon = meta.icon;
                const detail = details[id];
                const consoleUrl = consoleTextUrl(run, detail);
                return [
                  <tr className={`results-table__row is-${run.status || "running"}${index % 2 ? " is-striped" : ""}`} key={`row-${id}`}>
                    <td>{buildId === null ? <span className="build-number is-empty">—</span> : <span className="build-number">#{buildId}</span>}</td>
                    <td><strong translate={run.name || run.scenario ? "no" : undefined}>{run.name || run.scenario || "Adsız test"}</strong><small>{run.startedBy ? `@${run.startedBy}` : run.runId || "Koşu"}</small></td>
                    <td><span className={`result-status is-${run.status || "running"}`}><StatusIcon aria-hidden="true" size={13} /> {meta.label}</span></td>
                    <td><time>{date(run.startedAt, { year: "numeric", second: "2-digit" })}</time></td>
                    <td><time>{run.finishedAt ? date(run.finishedAt, { year: "numeric", second: "2-digit" }) : "—"}</time></td>
                    <td><span className="duration-value">{formatDuration(run.durationMs)}</span></td>
                    <td><code>{run.executor === "jenkins" ? "Jenkins" : run.executor === "local" ? "Yerel" : run.executor || "—"}</code></td>
                    <td><button type="button" className="result-expand" aria-expanded={expanded} aria-label={`#${buildId ?? ""} build ayrıntısını aç`} onClick={() => toggle(run)}><ChevronDown aria-hidden="true" size={17} /></button></td>
                  </tr>,
                  <tr className="results-table__detail-row" key={`detail-${id}`}><td colSpan="8"><AnimatePresence initial={false}>{expanded ? <motion.div className="build-detail-card" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .16 }}><BuildDetail run={run} detail={detail} onShare={setShareRun} loading={detailLoading === id} consoleUrl={consoleUrl} /></motion.div> : null}</AnimatePresence></td></tr>,
                ];
              })}
            </tbody>
          </table>
          {!loading && !filtered.length ? <div className="results-table-empty"><TableProperties aria-hidden="true" size={28} /><strong>Filtreyle eşleşen koşu yok</strong><span>Tarih aralığını veya durum filtresini değiştir.</span></div> : null}
          {loading ? <div className="results-table-empty"><CircleDashed aria-hidden="true" className="spin" size={28} /><strong>Koşular yükleniyor</strong></div> : null}
        </div>
        <footer className="results-table-footer"><span>{filtered.length} / {runs.length} koşu gösteriliyor</span><span>En fazla 500 sonuç</span></footer>
      </section>
      <ShareSlackModal run={shareRun} onClose={() => setShareRun(null)} />
    </div>
  );
}

function BuildDetail({ run, detail, loading, consoleUrl, onShare }) {
  const { date } = useUiPreferences();
  if (loading) return <div className="build-detail-state"><CircleDashed aria-hidden="true" className="spin" size={17} /> Build logları alınıyor…</div>;
  if (!detail) return <div className="build-detail-state">Bu koşu için ayrıntı bulunamadı.</div>;
  const logs = detail.logs || [];
  return <><div className="build-detail-grid"><div className="build-detail-meta"><span className="mini-label">Koşu özeti</span><dl><div><dt>Sonuç</dt><dd>{statusMeta[detail.status]?.label || "—"}</dd></div><div><dt>Adım logu</dt><dd>{detail.steps?.length || 0}</dd></div><div><dt>Toplam log</dt><dd>{logs.length}</dd></div><div><dt>Başlatan</dt><dd>{detail.startedBy ? `@${detail.startedBy}` : "—"}</dd></div><div><dt>Run kimliği</dt><dd><code>{run.runId || "—"}</code></dd></div></dl><button type="button" className="button button--primary button--sm" onClick={() => onShare(detail)}><span><Send aria-hidden="true" size={14} /> Slack’e gönder</span></button>{consoleUrl ? <a className="button button--soft button--sm" href={consoleUrl} target="_blank" rel="noreferrer"><span><TerminalSquare aria-hidden="true" size={14} /> ConsoleText’i aç <ExternalLink aria-hidden="true" size={13} /></span></a> : null}</div><div className="build-detail-logs"><div><span className="mini-label">Test ve yaşam döngüsü logları</span><strong>{logs.length} kayıt</strong></div>{logs.length ? logs.map((log, index) => <div className={`build-log-line is-${log.level || "info"}`} key={`${log.timestamp}-${index}`}><span>{String(index + 1).padStart(2, "0")}</span><time>{date(log.timestamp, { second: "2-digit" })}</time><code>{cleanLogMessage(log.message)}</code></div>) : <p>Ayrıntılı adım logu bulunmuyor.</p>}</div></div>{run?.runId ? <div className="build-detail-compare"><RunComparison runId={run.runId} /></div> : null}</>;
}
