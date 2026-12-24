import { useState } from "react";
import { Ban, Check, ChevronDown, CircleDashed, SkipForward, X } from "lucide-react";
import { formatDuration } from "../../lib/utils";
import { prettyBody } from "../../lib/backend";
import { useUiPreferences } from "../ui/ui-preferences";

const STATUS = {
  passed: { label: "Başarılı", icon: Check },
  failed: { label: "Başarısız", icon: X },
  skipped: { label: "Atlandı", icon: SkipForward },
  error: { label: "Çalıştırılamadı", icon: Ban },
  running: { label: "Çalışıyor", icon: CircleDashed },
  pending: { label: "Bekliyor", icon: CircleDashed },
};

export function StatusPill({ status }) {
  const meta = STATUS[status] || STATUS.pending;
  const Icon = meta.icon;
  return <span className={`be-status is-${status || "pending"}`}><Icon aria-hidden="true" size={12} className={status === "running" ? "spin" : undefined} /> {meta.label}</span>;
}

function HeaderTable({ headers }) {
  const entries = Object.entries(headers || {});
  if (!entries.length) return <p className="be-muted">Başlık yok.</p>;
  return <dl className="be-headers" translate="no">{entries.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>;
}

function Exchange({ exchange, defaultOpen }) {
  const { t } = useUiPreferences();
  const [open, setOpen] = useState(defaultOpen);
  const [tab, setTab] = useState("body");
  const { request, response } = exchange;
  return (
    <li className={`be-exchange${open ? " is-open" : ""}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <ChevronDown aria-hidden="true" size={14} />
        <b className={`be-method is-${request.method.toLowerCase()}`}>{request.method}</b>
        <span>{request.url}</span>
        {response ? <code className={`be-code-chip is-${String(response.status)[0]}xx`}>{response.status}</code> : <code className="be-code-chip is-5xx">{t("hata")}</code>}
        {response ? <small>{response.durationMs} ms</small> : null}
      </button>
      {open ? (
        <div className="be-exchange__body">
          {exchange.error ? <p className="be-error">{exchange.error}</p> : null}
          <div className="be-tabs" role="tablist">
            {[["body", "Yanıt"], ["response-headers", "Yanıt başlıkları"], ["request", "Gönderilen istek"]].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-active" : ""} onClick={() => setTab(key)}>{label}</button>)}
          </div>
          {tab === "body" ? (response?.body ? <pre className="be-pre">{prettyBody(response.body)}{response.truncated ? t("\n… (yanıtın devamı kısaltıldı)") : ""}</pre> : <p className="be-muted">{response ? "Yanıt gövdesi boş." : "Yanıt alınamadı."}</p>) : null}
          {tab === "response-headers" ? <HeaderTable headers={response?.headers} /> : null}
          {tab === "request" ? <><HeaderTable headers={request.headers} />{request.body ? <pre className="be-pre">{prettyBody(request.body)}</pre> : null}</> : null}
        </div>
      ) : null}
    </li>
  );
}

/** One test() of a script: its verdict, its notes and the HTTP calls it made. */
function ScriptResult({ step, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen);
  const { exchanges = [], logs = [] } = step.script;
  return (
    <li className={`be-result is-${step.status}${open ? " is-open" : ""}`}>
      <button type="button" className="be-result__head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <ChevronDown aria-hidden="true" size={15} />
        <span className="be-result__title"><strong translate="no">{step.name}</strong>{step.error && !open ? <small className="is-error">{step.error}</small> : null}</span>
        {exchanges.length ? <span className="be-count">{exchanges.length} istek</span> : null}
        <span className="be-duration">{step.status === "skipped" ? "—" : formatDuration(step.durationMs)}</span>
        <StatusPill status={step.status} />
      </button>
      {open ? (
        <div className="be-result__body">
          {step.error ? <p className="be-error">{step.error}</p> : null}
          {logs.length ? <pre className="be-pre be-pre--line">{logs.join("\n")}</pre> : null}
          {exchanges.length ? <ul className="be-exchanges">{exchanges.map((exchange, index) => <Exchange key={index} exchange={exchange} defaultOpen={step.status === "failed" && index === exchanges.length - 1} />)}</ul> : null}
          {!step.error && !logs.length && !exchanges.length ? <p className="be-muted">Bu test istek atmadı.</p> : null}
        </div>
      ) : null}
    </li>
  );
}

function AttemptHistory({ attempts = [] }) {
  if (attempts.length < 2) return null;
  return <details className="be-attempt-history">
    <summary>Deneme geçmişi ({attempts.length})</summary>
    <ol>{attempts.map((attempt) => <li key={attempt.number}>
      <details>
        <summary>#{attempt.number} · {attempt.status === 'passed' ? 'Başarılı' : 'Başarısız'} · {formatDuration(attempt.durationMs)}</summary>
        <time>{attempt.startedAt}</time>
        {attempt.error ? <p className="be-error">{attempt.error}</p> : null}
        {attempt.request ? <ul className="be-exchanges"><Exchange exchange={attempt} defaultOpen={false} /></ul> : null}
        {attempt.assertions?.map((assertion) => <p key={assertion.id}>{assertion.passed ? '✓' : '✗'} {assertion.label}{assertion.message ? `: ${assertion.message}` : ''}</p>)}
      </details>
    </li>)}</ol>
  </details>;
}

/** What one request sent, what came back and which checks held. */
export function RequestResult({ step, defaultOpen = false }) {
  if (step.script) return <ScriptResult step={step} defaultOpen={defaultOpen} />;
  return <ChainResult step={step} defaultOpen={defaultOpen} />;
}

function ChainResult({ step, defaultOpen = false }) {
  const { t } = useUiPreferences();
  const [open, setOpen] = useState(defaultOpen);
  const [tab, setTab] = useState("body");
  const http = step.http || {};
  const assertions = http.assertions || [];
  const passed = assertions.filter((item) => item.passed).length;
  const response = http.response;
  const tabs = [
    ["body", "Yanıt"],
    ["response-headers", "Yanıt başlıkları"],
    ["request", "Gönderilen istek"],
  ];

  return (
    <li className={`be-result is-${step.status}${open ? " is-open" : ""}`}>
      <button type="button" className="be-result__head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <ChevronDown aria-hidden="true" size={15} />
        <span className="be-result__title">
          <strong translate={step.name ? "no" : undefined}>{step.name || step.testButton}</strong>
          <small><b className={`be-method is-${String(http.request?.method || step.testButton || "").split(" ")[0].toLowerCase()}`}>{http.request?.method || String(step.testButton || "").split(" ")[0]}</b> {step.selectedStep}</small>
        </span>
        {response ? <code className={`be-code-chip is-${String(response.status)[0]}xx`}>{response.status}</code> : null}
        {assertions.length ? <span className="be-count">{passed}/{assertions.length} doğrulama</span> : null}
        <span className="be-duration">{step.status === "skipped" ? "—" : formatDuration(step.durationMs)}</span>
        <StatusPill status={step.status} />
      </button>

      {open ? (
        <div className="be-result__body">
          {step.error && !assertions.some((item) => !item.passed) ? <p className="be-error">{step.error}</p> : null}
          {http.attempts > 1 ? <p className={http.recovered ? "be-evidence-warning" : "be-muted"}>{http.recovered ? "İlk denemede geçmedi; yeniden denemeyle geçti." : `${http.attempts} denemede sonuçlandı.`}</p> : null}
          {http.usedDefaultStatusCheck ? <p className="be-evidence-warning">Özel doğrulama yok; varsayılan HTTP 2xx kontrolü uygulandı.</p> : null}
          {http.retrySuppressed ? <p className="be-evidence-warning">Tekrar gönderme izni verilmediği için bu istek yalnızca bir kez denendi.</p> : null}
          <AttemptHistory attempts={http.attemptHistory} />

          {assertions.length ? (
            <ul className="be-assertions">
              {assertions.map((item) => (
                <li key={item.id} className={item.passed ? "is-passed" : "is-failed"}>
                  {item.passed ? <Check aria-hidden="true" size={13} /> : <X aria-hidden="true" size={13} />}
                  <span><strong>{item.label}</strong>{item.message ? <em>{item.message}</em> : null}</span>
                </li>
              ))}
            </ul>
          ) : null}

          {http.extracted?.length ? (
            <div className="be-extracted">
              <span className="mini-label">Çıkarılan değişkenler</span>
              {http.extracted.map((item) => <code key={item.name}>{`{{${item.name}}}`} = {item.value}</code>)}
            </div>
          ) : null}

          {response || http.request ? (
            <>
              <div className="be-tabs" role="tablist">
                {tabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-active" : ""} onClick={() => setTab(key)}>{label}</button>)}
                {response ? <span className="be-tabs__meta">{response.durationMs} ms · {response.sizeBytes < 1024 ? `${response.sizeBytes} B` : `${(response.sizeBytes / 1024).toFixed(1)} KB`}</span> : null}
              </div>
              {tab === "body" ? (
                response?.body ? <pre className="be-pre">{prettyBody(response.body)}{response.truncated ? t("\n… (yanıtın devamı kısaltıldı)") : ""}</pre> : <p className="be-muted">{response ? "Yanıt gövdesi boş." : "Yanıt alınamadı."}</p>
              ) : null}
              {tab === "response-headers" ? <HeaderTable headers={response?.headers} /> : null}
              {tab === "request" ? (
                <>
                  <pre className="be-pre be-pre--line">{http.request?.method} {http.request?.url}</pre>
                  <HeaderTable headers={http.request?.headers} />
                  {http.request?.body ? <pre className="be-pre">{prettyBody(http.request.body)}</pre> : null}
                </>
              ) : null}
              <p className="be-muted">Token, şifre ve gizli ortam değişkenleri kayıtlarda <code>[REDACTED]</code> olarak maskelenir.</p>
            </>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function ResultList({ steps, openFailed = true }) {
  if (!steps?.length) return null;
  return <ul className="be-results">{steps.map((step) => <RequestResult key={step.stepId} step={step} defaultOpen={openFailed && step.status === "failed"} />)}</ul>;
}

export default ResultList;
