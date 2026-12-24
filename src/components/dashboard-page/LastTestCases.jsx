import { useUiPreferences } from "../ui/ui-preferences";
import { AnimatePresence, motion } from "framer-motion";
import { Ban, Check, ChevronDown, CircleDashed, Clock3, ExternalLink, TerminalSquare, X } from "lucide-react";
import { useState } from "react";
import { formatDuration, getErrorMessage, cleanLogMessage } from "../../lib/utils";

const statusMap = {
  passed: { label: "Geçti", icon: Check },
  failed: { label: "Kaldı", icon: X },
  error: { label: "Çalıştırılamadı", icon: Ban },
  running: { label: "Çalışıyor", icon: CircleDashed },
};

function buildIdFor(test) {
  if (Number.isInteger(Number(test.jenkinsBuildId))) return Number(test.jenkinsBuildId);
  const match = String(test.runId || "").match(/^jenkins-(\d+)$/u);
  return match ? Number(match[1]) : null;
}

function consoleTextUrlFor(test, detail) {
  const candidate = detail?.consoleUrl || detail?.jenkinsBuildUrl || test.jenkinsBuildUrl;
  if (!candidate) return null;
  return `${String(candidate).replace(/\/(?:console|consoleText)\/?$/u, "").replace(/\/?$/u, "/")}consoleText`;
}

export default function LastTestCases({ tests = [] }) {
  const { date } = useUiPreferences();
  const [openId, setOpenId] = useState(null);
  const [details, setDetails] = useState({});
  const [loadingId, setLoadingId] = useState(null);
  const [errors, setErrors] = useState({});

  const toggle = async (test) => {
    const buildId = buildIdFor(test);
    const itemId = buildId ?? test.runId ?? test.name;
    if (openId === itemId) {
      setOpenId(null);
      return;
    }
    setOpenId(itemId);
    // Stored runs already carry their logs and steps.
    setDetails((current) => ({ ...current, [itemId]: test }));
  };

  return (
    <div className="run-list">
      {tests.length ? tests.map((test, index) => {
        const status = statusMap[test.status] || statusMap.running;
        const Icon = status.icon;
        const buildId = buildIdFor(test);
        const itemId = buildId ?? test.runId ?? `${test.name}-${index}`;
        const expanded = openId === itemId;
        const detail = details[itemId];
        const logs = detail?.logs || [];
        const consoleTextUrl = consoleTextUrlFor(test, detail);
        return (
          <article className={`run-list__item${expanded ? " is-expanded" : ""}`} key={itemId}>
            <button
              type="button"
              className="run-list__trigger"
              aria-expanded={expanded}
              aria-controls={`build-detail-${itemId}`}
              onClick={() => toggle(test)}
            >
              <span className={`run-list__status is-${test.status || "running"}`}><Icon aria-hidden="true" size={14} /></span>
              <span className="run-list__main"><strong translate="no">{test.name}</strong><span>{date(test.startedAt)} · {formatDuration(test.durationMs)}</span></span>
              <span className={`status-word is-${test.status || "running"}`}>{status.label}</span>
              <ChevronDown className="run-list__chevron" size={15} aria-hidden="true" />
            </button>
            <AnimatePresence initial={false}>
              {expanded ? (
                <motion.div
                  id={`build-detail-${itemId}`}
                  className="run-detail"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                >
                  <div className="run-detail__inner">
                    <div className="run-detail__metrics">
                      <span><Clock3 aria-hidden="true" size={13} /><small>Toplam süre</small><strong>{formatDuration(detail?.durationMs ?? test.durationMs)}</strong></span>
                      <span><TerminalSquare aria-hidden="true" size={13} /><small>Build</small><strong>#{buildId ?? "—"}</strong></span>
                      {consoleTextUrl ? <a href={consoleTextUrl} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" size={13} /><small>Jenkins</small><strong>Build’i aç</strong></a> : null}
                    </div>
                    <div className="run-detail__log-head"><span>Test adımları</span><em>{logs.length} log</em></div>
                    {loadingId === itemId ? <div className="run-detail__state"><CircleDashed aria-hidden="true" size={15} /> Jenkins logları alınıyor…</div> : null}
                    {errors[itemId] ? <div className="run-detail__state is-error"><X aria-hidden="true" size={15} /> {errors[itemId]}</div> : null}
                    {!loadingId && !errors[itemId] && logs.length ? (
                      <div className="run-detail__logs">
                        {logs.map((log, logIndex) => <div className={`is-${log.level || "info"}`} key={`${log.timestamp}-${logIndex}`}><span>{String(logIndex + 1).padStart(2, "0")}</span><time>{date(log.timestamp, { second: "2-digit" })}</time><code>{cleanLogMessage(log.message)}</code></div>)}
                      </div>
                    ) : null}
                    {!loadingId && !errors[itemId] && detail && !logs.length ? <div className="run-detail__state">Bu eski build’de ayrıntılı adım logu bulunmuyor.</div> : null}
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </article>
        );
      }) : <div className="empty-compact">Jenkins’te henüz build bulunmuyor.</div>}
    </div>
  );
}
