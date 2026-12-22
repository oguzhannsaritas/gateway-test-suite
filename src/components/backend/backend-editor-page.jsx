import { nativeScript } from "../../lib/native-script";
import { useUiPreferences } from "../ui/ui-preferences";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, CircleDashed, Braces, ClipboardPaste, Copy, ExternalLink, Play, Plus, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import InfoTip from "../ui/info-tip";
import * as api from "../../lib/api";
import { getErrorMessage } from "../../lib/utils";
import { useAuth } from "../account/auth-context";
import { parseCurl } from "../../lib/curl";
import {
  BODY_TYPES, EXTRACT_SOURCES, METHODS, MODES, STARTER_SCRIPT, TARGETS, UNARY,
  blankAssertion, blankExtract, blankRequest, blankRow, knownVariables, operatorsFor, toDraft, toPayload, undefinedVariables,
} from "../../lib/backend";
import { ResultList, StatusPill } from "./request-result";
import ScriptEditor from "./script-editor";
import KeyValueRows from "./key-value-rows";

const METHOD_OPTIONS = METHODS.map((value) => ({ value, label: value }));

function CurlDialog({ onClose, onImport }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const submit = (event) => {
    event.preventDefault();
    try { onImport(parseCurl(text)); } catch (caught) { setError(caught.message); }
  };
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="be-dialog" role="dialog" aria-modal="true" aria-label="cURL içe aktar">
      <button type="button" className="be-dialog__backdrop" aria-label="Kapat" onClick={onClose} />
      <form className="be-dialog__panel" onSubmit={submit}>
        <header><h3>cURL içe aktar</h3><button type="button" className="be-icon-toggle" aria-label="Kapat" onClick={onClose}><X aria-hidden="true" size={16} /></button></header>
        <p className="be-muted">Tarayıcının Network sekmesindeki <b>Copy as cURL</b> çıktısını ya da dokümandaki örneği yapıştır; metot, adres, başlıklar ve gövde yeni bir isteğe dönüşür.</p>
        <textarea autoFocus value={text} onChange={(event) => { setText(event.target.value); setError(""); }} rows={9} spellCheck="false" placeholder={"curl -X POST 'https://…/api/v1/…' \\\n  -H 'Authorization: Bearer …' \\\n  -d '{\"key\":\"value\"}'"} />
        {error ? <p className="be-error">{error}</p> : null}
        <p className="be-muted">İpucu: içe aktardıktan sonra adresteki sunucu kısmını <code>{"{{core_url}}"}</code>, token’ı <code>{"{{token}}"}</code> gibi değişkenlerle değiştir; gerçek anahtarlar testin içinde kalmasın.</p>
        <div className="be-actions"><Button type="submit" disabled={!text.trim()}><ClipboardPaste size={15} /> İsteği ekle</Button><Button variant="ghost" onClick={onClose}>Vazgeç</Button></div>
      </form>
    </div>
  );
}

/** Test-wide values of a request chain: its own variables and the headers sent with every request. */
function ChainValuesDialog({ draft, update, disabled, onClose }) {
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="be-dialog" role="dialog" aria-modal="true" aria-label="Test değişkenleri ve ortak başlıklar">
      <button type="button" className="be-dialog__backdrop" aria-label="Kapat" onClick={onClose} />
      <div className="be-dialog__panel">
        <header><h3>Değişkenler ve ortak başlıklar</h3><button type="button" className="be-icon-toggle" aria-label="Kapat" onClick={onClose}><X aria-hidden="true" size={16} /></button></header>
        <section className="be-group">
          <strong>Test değişkenleri <InfoTip title="Test değişkenleri"><span>Yalnızca bu teste özel, gizli olmayan değerler (ör. <code>app_id</code>, sayfa boyutu). İsteklerde <code>{"{{ad}}"}</code> olarak okunur. Aynı adda bir ortam değişkeni varsa buradaki değer geçerli olur. Şifre ve anahtarları buraya değil, ortama gizli olarak yaz.</span></InfoTip></strong>
          <KeyValueRows rows={draft.variables} onChange={(variables) => update({ variables })} keyPlaceholder="app_id" valuePlaceholder="değer" disabled={disabled} toggle={false} addLabel="Test değişkeni ekle" />
        </section>
        <section className="be-group">
          <strong>Ortak başlıklar <InfoTip title="Ortak başlıklar"><span>Testteki her isteğe eklenir; ör. <code>Authorization: Bearer {"{{token}}"}</code>. Değişkeni henüz üretilmemiş bir başlık (giriş isteğinden önceki token gibi) o istekte atlanır. İstek kendi başlığını tanımlarsa o geçerli olur.</span></InfoTip></strong>
          <KeyValueRows rows={draft.headers} onChange={(headers) => update({ headers })} keyPlaceholder="Authorization" valuePlaceholder="Bearer {{token}}" disabled={disabled} addLabel="Başlık ekle" />
        </section>
        <div className="be-actions"><Button onClick={onClose}>Tamam</Button></div>
      </div>
    </div>
  );
}

/** Build and try a backend test: a chain of HTTP requests with checks. */
export default function BackendEditorPage() {
  const { t } = useUiPreferences();
  const { canWrite } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editingName = params.get("name");

  const [draft, setDraft] = useState(null);
  const [environments, setEnvironments] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [tab, setTab] = useState("assertions");
  const [showChainValues, setShowChainValues] = useState(false);
  const [showCurl, setShowCurl] = useState(false);
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [list, source] = await Promise.all([
          api.getEnvironments(),
          editingName ? api.getTestScenario(editingName) : null,
        ]);
        if (!active) return;
        setEnvironments(list);
        const next = toDraft(source);
        if (!next.environment && list.length) next.environment = list[0].id;
        setDraft(next);
        setSelectedId(next.requests[0].id);
        setDirty(false);
      } catch (error) {
        toast.error(getErrorMessage(error, "Test açılamadı."));
        navigate("/backend", { replace: true });
      }
    })();
    return () => { active = false; };
  }, [editingName, navigate]);

  // Leaving with unsaved work should never be silent.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    // In-app links (sidebar, breadcrumbs) change the route without unloading
    // the page, so beforeunload never fires for them. Ask first; cancelling
    // the click in the capture phase keeps React Router from navigating.
    const guardLinks = (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return;
      if (window.confirm("Kaydedilmemiş değişiklikler var. Sayfadan çıkarsan kaybolacak. Devam edilsin mi?")) return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("click", guardLinks, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", guardLinks, true);
    };
  }, [dirty]);

  const update = useCallback((changes) => { setDraft((current) => ({ ...current, ...(typeof changes === "function" ? changes(current) : changes) })); setDirty(true); }, []);
  const index = draft ? Math.max(0, draft.requests.findIndex((item) => item.id === selectedId)) : 0;
  const request = draft?.requests[index];
  const setRequest = useCallback((changes) => update((current) => ({ requests: current.requests.map((item) => (item.id === selectedId ? { ...item, ...changes } : item)) })), [selectedId, update]);

  const environment = useMemo(() => environments.find((item) => item.id === draft?.environment) || null, [environments, draft?.environment]);
  const missing = useMemo(() => (draft && request ? undefinedVariables(request, knownVariables(draft, environment, index)) : []), [draft, request, environment, index]);
  const stepById = useMemo(() => new Map((result?.steps || []).map((step) => [step.stepId, step])), [result]);

  const scriptMode = draft?.mode === "script";
  const variableNames = useMemo(() => (draft ? [...new Set([...(environment?.variables || []).map((item) => item.key), ...draft.variables.map((item) => item.key?.trim()).filter(Boolean)])] : []), [draft, environment]);

  const heading = <header className="page-heading"><h2>API testi</h2></header>;
  if (!draft || !request) return <div className="be-page be-editor">
    {heading}
    <div className="media-archive-empty" role="status"><CircleDashed className="spin" aria-hidden="true" size={26} /><strong>Test açılıyor</strong></div>
  </div>;

  const addRequest = (overrides) => {
    const next = blankRequest(overrides);
    update((current) => ({ requests: [...current.requests, next] }));
    setSelectedId(next.id);
  };
  const duplicate = () => {
    const copy = blankRequest({ ...structuredClone(request), id: undefined, name: `${request.name || "İstek"} (kopya)` });
    delete copy.id;
    const next = { ...blankRequest(), ...copy };
    update((current) => ({ requests: [...current.requests.slice(0, index + 1), next, ...current.requests.slice(index + 1)] }));
    setSelectedId(next.id);
  };
  const removeRequest = () => {
    if (draft.requests.length === 1) return toast.error("Testte en az bir istek olmalı.");
    const remaining = draft.requests.filter((item) => item.id !== request.id);
    update({ requests: remaining });
    setSelectedId(remaining[Math.max(0, index - 1)].id);
    return undefined;
  };
  const move = (direction) => {
    const target = index + direction;
    if (target < 0 || target >= draft.requests.length) return;
    const list = [...draft.requests];
    [list[index], list[target]] = [list[target], list[index]];
    update({ requests: list });
  };

  const attempt = async (only) => {
    if (environment?.production && !window.confirm(t(`Bu deneme canlı ortamda (${environment.name}) çalışacak. Test gerçek veriyi değiştirmiyor ve mesaj göndermiyorsa devam et.`))) return;
    setBusy(only ? "try-one" : "try-all");
    try {
      const payload = toPayload(draft);
      const outcome = await api.tryBackendDraft({ backendConfig: payload.backendConfig, environment: draft.environment || undefined, ...(only ? { only } : {}) });
      setResult(outcome);
      if (outcome.status === "passed") toast.success(only ? "İstek ve doğrulamaları geçti." : "Tüm istekler geçti.");
      else toast.error("Başarısız doğrulamalar var; ayrıntı aşağıda.");
    } catch (error) { toast.error(getErrorMessage(error, "Deneme çalıştırılamadı.")); }
    finally { setBusy(""); }
  };

  const save = async () => {
    if (!draft.name.trim()) return toast.error("Teste bir ad ver.");
    setBusy("save");
    try {
      const saved = await api.saveTest(toPayload(draft));
      if (editingName && editingName !== saved.scenario.name) toast.success(`Yeni test olarak kaydedildi: ${saved.scenario.name}`);
      else toast.success("Test kaydedildi.");
      setDirty(false);
      navigate(`/backend/edit?name=${encodeURIComponent(saved.scenario.name)}`, { replace: true });
    } catch (error) { toast.error(getErrorMessage(error, "Test kaydedilemedi.")); }
    finally { setBusy(""); }
    return undefined;
  };

  const setAssertion = (id, changes) => setRequest({ assertions: request.assertions.map((item) => (item.id === id ? { ...item, ...changes } : item)) });
  const setExtract = (id, changes) => setRequest({ extract: request.extract.map((item) => (item.id === id ? { ...item, ...changes } : item)) });
  const tabs = [
    ["assertions", `Doğrulamalar${request.assertions.length ? ` (${request.assertions.length})` : ""}`],
    ["query", `Sorgu${request.query.length ? ` (${request.query.length})` : ""}`],
    ["headers", `Başlıklar${request.headers.length ? ` (${request.headers.length})` : ""}`],
    ["body", `Gövde${request.bodyType !== "none" ? " •" : ""}`],
    ["extract", `Değişken çıkar${request.extract.length ? ` (${request.extract.length})` : ""}`],
    ["options", "Ayarlar"],
  ];
  const selectedStep = stepById.get(request.id);

  return (
    <div className="be-page be-editor">
      {heading}
      <header className="be-editor__bar tests-card">
        <Link className="button button--ghost button--sm be-editor__back" to="/backend"><span><ArrowLeft aria-hidden="true" size={14} /> Testler</span></Link>
        <label className="field be-editor__name">
          <span>Test adı <InfoTip title="Test adı" as="span"><span>Testin listede ve sonuç arşivinde görünen adı. Harf, rakam, nokta, alt çizgi ve tire kullanılabilir; boşluklar tireye çevrilir. Kayıtlı bir testi farklı adla kaydedersen kopyası oluşur.</span></InfoTip></span>
          <input value={draft.name} onChange={(event) => update({ name: event.target.value.replace(/\s+/gu, "-") })} placeholder="ornek: applications-list" maxLength={100} spellCheck="false" disabled={!canWrite} />
        </label>
        <div className="field be-editor__mode">
          <span>Biçim <InfoTip title="Script mi, istek zinciri mi?" as="span"><span><b>Script:</b> JavaScript, Python veya Go ile test yazarsın. Dili editörün üstünden seç. <b>İstek zinciri:</b> kod yazmadan, formdan istek ve doğrulama eklersin. İkisi ayrı tutulur; kaydederken seçili olan biçim çalışır.</span></InfoTip></span>
          <div className="be-switch" role="tablist" aria-label="Test biçimi">
            {MODES.map((mode) => <button key={mode.value} type="button" role="tab" aria-selected={draft.mode === mode.value} className={draft.mode === mode.value ? "is-active" : ""} onClick={() => { update({ mode: mode.value }); setResult(null); }} disabled={!canWrite}>{mode.label}</button>)}
          </div>
        </div>
        <div className="field be-editor__env">
          <span>Ortam <InfoTip title="Ortam" as="span"><span>Testin varsayılan olarak koşacağı ortam (ör. Staging). Adresler ve anahtarlar buradan okunur: script’te <code>env.ad</code>, istek zincirinde <code>{"{{ad}}"}</code>. Listeden çalıştırırken başka bir ortam seçebilirsin.</span></InfoTip></span>
          <Select value={draft.environment || ""} onValueChange={(value) => update({ environment: value })} ariaLabel="Ortam" options={[{ value: "", label: "Ortam yok" }, ...environments.map((item) => ({ value: item.id, label: item.production ? `${item.name} · ${t("canlı")}` : item.name, translate: false }))]} />
        </div>
        <div className="be-editor__actions">
          {canWrite ? (
            <>
              <Button variant="soft" size="sm" loading={busy === "try-all"} onClick={() => attempt(null)} title="Testi çalıştırır ve sonucu aşağıda gösterir; sonuç arşivine yazılmaz."><Play size={14} /> Dene</Button>
              <Button size="sm" loading={busy === "save"} onClick={save}><Save size={14} /> Kaydet{dirty ? " •" : ""}</Button>
            </>
          ) : null}
        </div>
      </header>

      {!environments.length ? <p className="be-banner"><AlertTriangle aria-hidden="true" size={15} /> Henüz ortam tanımlı değil. <Link className="text-link" to="/backend/environments">Ortamlar</Link> sayfasında adresleri ve anahtarları tanımlarsan testlerde <code>{"{{core_url}}"}</code> gibi değişkenleri kullanabilirsin.</p> : null}

      {scriptMode ? <ScriptEditor language={draft.language} onLanguageChange={(language) => {
        update((current) => ({
          language,
          script: current.scriptDrafts[language] ?? (nativeScript[language]?.starter || STARTER_SCRIPT),
          scriptDrafts: { ...current.scriptDrafts, [current.language]: current.script },
        }));
        setResult(null);
      }} environmentId={draft.environment} value={draft.script} onChange={(script) => update({ script })} name={draft.name} variableNames={variableNames} variables={environment?.variables || []} testVariables={draft.variables} onTestVariablesChange={(variables) => update({ variables })} disabled={!canWrite} /> : null}

      <div className="be-editor__grid" hidden={scriptMode}>
        <aside className="be-chain tests-card">
          <header><strong>İstek zinciri</strong><span>{draft.requests.length} istek</span></header>
          <ol>
            {draft.requests.map((item, position) => {
              const step = stepById.get(item.id);
              return (
                <li key={item.id}>
                  <button type="button" className={item.id === request.id ? "is-active" : ""} onClick={() => setSelectedId(item.id)}>
                    <i>{position + 1}</i>
                    <span><strong translate={item.name ? "no" : undefined}>{item.name || "Adsız istek"}</strong><small><b className={`be-method is-${item.method.toLowerCase()}`}>{item.method}</b> {item.url.replace(/^\{\{[^}]+\}\}/u, "")}</small></span>
                    {step ? <span className={`be-dot is-${step.status}`} title={step.status} /> : null}
                  </button>
                </li>
              );
            })}
          </ol>
          {canWrite ? (
            <footer>
              <Button size="sm" variant="soft" onClick={() => addRequest()}><Plus size={14} /> İstek ekle</Button>
              <Button size="sm" variant="ghost" onClick={() => setShowCurl(true)}><ClipboardPaste size={14} /> cURL</Button>
            </footer>
          ) : null}
          <button type="button" className="be-chain__values" onClick={() => setShowChainValues(true)}>
            <Braces aria-hidden="true" size={14} />
            <span>Değişkenler ve ortak başlıklar</span>
            <small>{draft.variables.length + draft.headers.length || "Yok"}</small>
          </button>
        </aside>

        <section className="be-request tests-card">
          <div className="be-request__top">
            <label className="field be-request__name"><span>İstek adı <InfoTip title="İstek adı" as="span"><span>Sonuçta bu isteğin satırında görünür. Neyi doğruladığını yaz: “Geçersiz sayfa boyutu 422 döner” gibi.</span></InfoTip></span><input value={request.name} onChange={(event) => setRequest({ name: event.target.value })} placeholder="Ör. Uygulama listesini getir" disabled={!canWrite} /></label>
            {canWrite ? (
              <div className="be-request__tools">
                <button type="button" className="be-icon-toggle" aria-label="Yukarı taşı" onClick={() => move(-1)} disabled={index === 0}><ArrowUp aria-hidden="true" size={15} /></button>
                <button type="button" className="be-icon-toggle" aria-label="Aşağı taşı" onClick={() => move(1)} disabled={index === draft.requests.length - 1}><ArrowDown aria-hidden="true" size={15} /></button>
                <button type="button" className="be-icon-toggle" aria-label="İsteği kopyala" onClick={duplicate}><Copy aria-hidden="true" size={15} /></button>
                <button type="button" className="be-icon-toggle" aria-label="İsteği sil" onClick={removeRequest}><Trash2 aria-hidden="true" size={15} /></button>
              </div>
            ) : null}
          </div>

          <div className="be-urlbar">
            <div className="be-urlbar__method"><Select value={request.method} onValueChange={(method) => setRequest({ method })} options={METHOD_OPTIONS} ariaLabel="HTTP metodu" /></div>
            <input aria-label="URL" value={request.url} onChange={(event) => setRequest({ url: event.target.value })} placeholder="{{core_url}}/yol" spellCheck="false" disabled={!canWrite} />
            {canWrite ? <Button variant="soft" loading={busy === "try-one"} onClick={() => attempt(request.id)}><Play size={14} /> Dene</Button> : null}
          </div>
          {missing.length ? <p className="be-banner is-warning"><AlertTriangle aria-hidden="true" size={15} /> Tanımsız değişken: {missing.map((name) => <code key={name}>{`{{${name}}}`}</code>)}. Ortama, test değişkenlerine ya da önceki bir isteğin “Değişken çıkar” sekmesine ekle.</p> : null}

          <div className="be-tabs" role="tablist">
            {tabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-active" : ""} onClick={() => setTab(key)}>{label}</button>)}
          </div>

          {tab === "assertions" ? (
            <div className="be-pane">
              <p className="be-muted">Yanıtın sağlaması gereken koşullar. JSON yolu örnekleri: <code>data.items[0].name</code>, <code>data.items[*].sent</code> (her öğe), <code>errors.code</code>. Beklenen değerde <code>{"{{değişken}}"}</code> kullanabilirsin.</p>
              <ul className="be-rules">
                {request.assertions.map((item) => (
                  <li key={item.id} className="be-rule">
                    <Select value={item.target} onValueChange={(target) => setAssertion(item.id, { target, op: operatorsFor(target)[0].value, path: "" })} options={TARGETS} ariaLabel="Doğrulama hedefi" />
                    {["json", "header"].includes(item.target)
                      ? <input aria-label={item.target === "json" ? "JSON yolu" : "Başlık adı"} value={item.path} onChange={(event) => setAssertion(item.id, { path: event.target.value })} placeholder={item.target === "json" ? "data.items[*].status" : "x-request-id"} spellCheck="false" disabled={!canWrite} />
                      : <span className="be-rule__gap" />}
                    <Select value={item.op} onValueChange={(op) => setAssertion(item.id, { op })} options={operatorsFor(item.target)} ariaLabel="Operatör" />
                    {UNARY.includes(item.op)
                      ? <span className="be-rule__gap" />
                      : <input aria-label="Beklenen değer" value={item.value} onChange={(event) => setAssertion(item.id, { value: event.target.value })} placeholder={item.op === "type" ? "number" : "beklenen değer"} spellCheck="false" disabled={!canWrite} />}
                    <button type="button" className="be-icon-toggle" aria-label="Doğrulamayı sil" onClick={() => setRequest({ assertions: request.assertions.filter((other) => other.id !== item.id) })} disabled={!canWrite}><Trash2 aria-hidden="true" size={15} /></button>
                  </li>
                ))}
              </ul>
              {canWrite ? (
                <div className="be-actions">
                  <Button size="sm" variant="ghost" onClick={() => setRequest({ assertions: [...request.assertions, blankAssertion()] })}><Plus size={14} /> Doğrulama ekle</Button>
                  <Button size="sm" variant="ghost" onClick={() => setRequest({ assertions: [...request.assertions, blankAssertion({ target: "time", op: "lt", value: "2000" })] })}><Plus size={14} /> Süre sınırı</Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "query" ? <div className="be-pane"><KeyValueRows rows={request.query} onChange={(query) => setRequest({ query })} keyPlaceholder="page" valuePlaceholder="1" disabled={!canWrite} /></div> : null}
          {tab === "headers" ? <div className="be-pane"><KeyValueRows rows={request.headers} onChange={(headers) => setRequest({ headers })} keyPlaceholder="Authorization" valuePlaceholder="Bearer {{token}}" disabled={!canWrite} /></div> : null}

          {tab === "body" ? (
            <div className="be-pane">
              <div className="be-body-type"><Select value={request.bodyType} onValueChange={(bodyType) => setRequest({ bodyType })} options={BODY_TYPES} ariaLabel="Gövde türü" /></div>
              {request.bodyType !== "none" ? <textarea className="be-code-area" aria-label="İstek gövdesi" value={request.body} onChange={(event) => setRequest({ body: event.target.value })} rows={12} spellCheck="false" placeholder={request.bodyType === "json" ? '{\n  "alan": "{{degisken}}"\n}' : "anahtar=deger&diger=deger"} disabled={!canWrite} /> : <p className="be-muted">Bu istek gövde göndermiyor.</p>}
            </div>
          ) : null}

          {tab === "extract" ? (
            <div className="be-pane">
              <p className="be-muted">Yanıttan bir değer al ve sonraki isteklerde <code>{"{{ad}}"}</code> olarak kullan (ör. giriş yanıtındaki token, listedeki ilk kaydın kimliği). Adında token, secret, key ya da password geçen değişkenler kendiliğinden gizli sayılır.</p>
              <ul className="be-rules">
                {request.extract.map((item) => (
                  <li key={item.id} className="be-rule be-rule--extract">
                    <input aria-label="Değişken adı" value={item.name} onChange={(event) => setExtract(item.id, { name: event.target.value })} placeholder="token" spellCheck="false" disabled={!canWrite} />
                    <Select value={item.source} onValueChange={(source) => setExtract(item.id, { source })} options={EXTRACT_SOURCES} ariaLabel="Kaynak" />
                    {item.source === "status" ? <span className="be-rule__gap" /> : <input aria-label="Yol" value={item.path} onChange={(event) => setExtract(item.id, { path: event.target.value })} placeholder={item.source === "json" ? "data.accessToken" : "x-request-id"} spellCheck="false" disabled={!canWrite} />}
                    <label className="be-check"><input type="checkbox" checked={item.secret} onChange={(event) => setExtract(item.id, { secret: event.target.checked })} disabled={!canWrite} /> Gizli</label>
                    <button type="button" className="be-icon-toggle" aria-label="Değişkeni sil" onClick={() => setRequest({ extract: request.extract.filter((other) => other.id !== item.id) })} disabled={!canWrite}><Trash2 aria-hidden="true" size={15} /></button>
                  </li>
                ))}
              </ul>
              {canWrite ? <Button size="sm" variant="ghost" onClick={() => setRequest({ extract: [...request.extract, blankExtract()], critical: true })}><Plus size={14} /> Değişken ekle</Button> : null}
            </div>
          ) : null}

          {tab === "options" ? (
            <div className="be-pane">
              <div className="be-grid-3">
                <label className="field"><span>Zaman aşımı (ms) <InfoTip title="Zaman aşımı" as="span"><span>İstek bu sürede yanıt vermezse başarısız sayılır. Varsayılan 30.000 ms.</span></InfoTip></span><input type="number" min="100" max="300000" value={request.timeoutMs} onChange={(event) => setRequest({ timeoutMs: Number(event.target.value) })} disabled={!canWrite} /></label>
                <label className="field"><span>Deneme sayısı <InfoTip title="Yeniden deneme" as="span"><span>Doğrulamalar geçene kadar isteği tekrarlar. Sonucu sonradan oluşan işlemler için kullan (ör. mesaj gönderildikten sonra durumunun “delivered” olmasını beklemek).</span></InfoTip></span><input type="number" min="1" max="20" value={request.retry.attempts} onChange={(event) => setRequest({ retry: { ...request.retry, attempts: Number(event.target.value) } })} disabled={!canWrite} /></label>
                <label className="field"><span>Bekleme (ms) <InfoTip title="Denemeler arası bekleme" as="span"><span>Bir deneme başarısız olduğunda sonrakinden önce beklenecek süre.</span></InfoTip></span><input type="number" min="0" max="60000" value={request.retry.delayMs} onChange={(event) => setRequest({ retry: { ...request.retry, delayMs: Number(event.target.value) } })} disabled={!canWrite} /></label>
              </div>
              {!["GET", "HEAD", "OPTIONS"].includes(request.method) && request.retry.attempts > 1 ? <label className="be-check"><input type="checkbox" checked={Boolean(request.retry.allowUnsafe)} disabled={!canWrite} onChange={(event) => setRequest({ retry: { ...request.retry, allowUnsafe: event.target.checked } })} /> Bu isteğin tekrar gönderilmesine izin ver (aynı işlemi birden fazla kez oluşturabilir).</label> : null}
              <label className="be-check"><input type="checkbox" checked={request.critical} onChange={(event) => setRequest({ critical: event.target.checked })} disabled={!canWrite} /> Kritik istek: başarısız olursa zincirin kalanı atlanır (giriş gibi, sonrakilerin bağlı olduğu adımlar için)</label>
              <label className="field"><span>Not <InfoTip title="Not" as="span"><span>İsteğin kabul kriteri, bilinen kısıtı ya da bağlamı. Editörde isteğin altında görünür; çalışmayı etkilemez.</span></InfoTip></span><textarea value={request.note || ""} onChange={(event) => setRequest({ note: event.target.value })} rows={3} placeholder="Bu isteğin kabul kriteri, bilinen kısıtı ya da bağlamı" disabled={!canWrite} /></label>
            </div>
          ) : null}

          {request.note && tab !== "options" ? <p className="be-note">{request.note}</p> : null}

          {selectedStep ? (
            <div className="be-request__result">
              <div className="be-section-head"><strong>Son deneme</strong><StatusPill status={selectedStep.status} /></div>
              <ResultList steps={[selectedStep]} openFailed />
            </div>
          ) : null}
        </section>
      </div>

      {result && (scriptMode || result.steps.length > 1) ? (
        <section className="tests-card be-run">
          <div className="be-section-head"><strong>{scriptMode ? "Son deneme" : "Zincirin son denemesi"} <InfoTip title="Deneme sonucu"><span>Her satır bir {scriptMode ? "test()" : "istek"}. Satırı açınca gönderilen istek ve gelen yanıt görünür. Denemeler arşive yazılmaz; kayıtlı koşu için testi kaydedip API testleri sayfasından çalıştır.</span></InfoTip></strong><StatusPill status={result.status} /></div>
          <ResultList steps={result.steps} />
          <p className="be-muted">Denemeler sonuç arşivine yazılmaz. Kayıtlı bir koşu için testi kaydedip <b>API testleri</b> sayfasından çalıştır.</p>
        </section>
      ) : null}

      {showChainValues ? <ChainValuesDialog draft={draft} update={update} disabled={!canWrite} onClose={() => setShowChainValues(false)} /> : null}
      {showCurl ? <CurlDialog onClose={() => setShowCurl(false)} onImport={(parsed) => { addRequest({ ...parsed, headers: parsed.headers.map((row) => ({ ...blankRow(), ...row })), query: parsed.query.map((row) => ({ ...blankRow(), ...row })), name: "" }); setShowCurl(false); setTab("assertions"); toast.success("İstek eklendi."); }} /> : null}
    </div>
  );
}
