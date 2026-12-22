import { useState } from "react";
import { actionNeedsTarget, actionNeedsValue } from "../../lib/actions";
import { Braces, CirclePlus, Info, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import { createId } from "../../lib/utils";
import { isSensitiveFillStep } from "../../lib/sensitive-fields";
import TestTypesButton from "./testTypesButton";
import TestStepsButtons from "./testStepsButtons";

const emptyDraft = { selectedStep: "", value: "" };

export default function RecordStepComposer({ disabled = false, hasBrowserStep = false, onAdd }) {
  const [type, setType] = useState("e2e");
  const [action, setAction] = useState("Goto URL");
  const [draft, setDraft] = useState(emptyDraft);
  const [api, setApi] = useState({ method: "GET", url: "", capture: "response" });
  const [system, setSystem] = useState({ name: "", url: "", expectStatus: "200" });
  const [speed, setSpeed] = useState({ url: "", runs: "5", loadMs: "3000", ttfbMs: "800", fcpMs: "1800" });
  const [stress, setStress] = useState({ url: "", concurrency: "50", durationSec: "60", rampUpSec: "10", errorRatePct: "1", p95Ms: "1200" });

  const addE2e = (event) => {
    event.preventDefault();
    const needsValue = actionNeedsValue(action);
    const needsTarget = actionNeedsTarget(action);
    if (needsTarget && !draft.selectedStep.trim()) return toast.error("Bu adım için hedef girilmeli.");
    if (needsValue && !String(draft.value).trim()) return toast.error("Bu adım için değer girilmeli.");
    const id = createId("step");
    onAdd({ id, testButton: action, selectedStep: draft.selectedStep.trim(), value: String(draft.value).trim(), status: "pending", editable: true, planKind: "e2e" });
    setDraft(emptyDraft);
  };

  const addApi = (event) => {
    event.preventDefault();
    if (!hasBrowserStep) return toast.error("Önce isteği tetikleyen bir tarayıcı adımı ekle.");
    if (!api.url.trim()) return toast.error("Gözlemlenecek request URL'sini gir.");
    const id = createId("api-observe");
    const observation = { id, method: api.method, url: api.url.trim(), capture: api.capture, timeoutMs: 10_000, lookbackMs: 30_000 };
    onAdd({ id, testButton: `${api.method} API trafiğini gözlemle`, selectedStep: observation.url, value: api.capture === "payload" ? "Payload verisini yakala" : "Response verisini yakala", status: "pending", editable: false, planKind: "api-observe", observation });
    setApi((current) => ({ ...current, url: "" }));
  };

  const addSystem = (event) => {
    event.preventDefault();
    if (!system.name.trim() || !system.url.trim()) return toast.error("Kontrol adı ve URL gerekli.");
    const id = createId("check");
    const check = { id, name: system.name.trim(), url: system.url.trim(), expectStatus: Number(system.expectStatus) };
    onAdd({ id, testButton: "Health Check", selectedStep: check.url, value: `${check.expectStatus} bekleniyor`, status: "pending", editable: false, planKind: "system", check });
    setSystem({ name: "", url: "", expectStatus: "200" });
  };

  const addMetric = (event, kind) => {
    event.preventDefault();
    const source = kind === "speed" ? speed : stress;
    if (!source.url.trim()) return toast.error("Hedef URL gerekli.");
    const id = createId(kind);
    const config = kind === "speed"
      ? { url: source.url.trim(), runs: Number(source.runs), thresholds: { loadMs: Number(source.loadMs), ttfbMs: Number(source.ttfbMs), fcpMs: Number(source.fcpMs) } }
      : { url: source.url.trim(), concurrency: Number(source.concurrency), durationSec: Number(source.durationSec), rampUpSec: Number(source.rampUpSec), thresholds: { errorRatePct: Number(source.errorRatePct), p95Ms: Number(source.p95Ms) } };
    onAdd({ id, testButton: kind === "speed" ? "Speed Measurement" : "Stress Load", selectedStep: config.url, value: kind === "speed" ? `${config.runs} ölçüm` : `${config.concurrency} eşzamanlı / ${config.durationSec} sn`, status: "pending", editable: false, planKind: kind, config });
    if (kind === "speed") setSpeed((current) => ({ ...current, url: "" }));
    else setStress((current) => ({ ...current, url: "" }));
  };

  return (
    <section className="builder-console record-composer">
      <header className="console-heading"><div><span className="console-index">+</span><div><span className="mini-label">Kayıt arası düzenleme</span><h2>Manuel adım ekle</h2></div></div><ShieldCheck aria-hidden="true" size={20} /></header>
      <TestTypesButton value={type} onChange={setType} />
      <fieldset className="record-composer__fieldset" disabled={disabled}>
        {type === "e2e" ? <E2eForm action={action} setAction={setAction} draft={draft} setDraft={setDraft} onAdd={addE2e} /> : null}
        {type === "api" ? <ApiForm value={api} setValue={setApi} onAdd={addApi} canObserve={hasBrowserStep} /> : null}
        {type === "system" ? <SystemForm value={system} setValue={setSystem} onAdd={addSystem} /> : null}
        {type === "speed" ? <MetricForm kind="speed" value={speed} setValue={setSpeed} onAdd={(event) => addMetric(event, "speed")} /> : null}
        {type === "stress" ? <MetricForm kind="stress" value={stress} setValue={setStress} onAdd={(event) => addMetric(event, "stress")} /> : null}
      </fieldset>
      {disabled ? <div className="record-composer__lock"><span>Manuel düzenleme için kaydı duraklat</span></div> : null}
    </section>
  );
}

function E2eForm({ action, setAction, draft, setDraft, onAdd }) {
  const needsValue = actionNeedsValue(action);
  const needsTarget = (actionNeedsTarget(action) && action !== "Scroll");
  const update = (patch) => setDraft((current) => ({ ...current, ...patch }));
  return <><TestStepsButtons value={action} onChange={(next) => { setAction(next); setDraft(emptyDraft); }} /><form className="control-form" onSubmit={onAdd}><div className="form-grid">
    {needsTarget ? <label className="field"><span>{action === "Goto URL" ? "Hedef URL" : "XPath / selector"}</span><input value={draft.selectedStep} onChange={(event) => update({ selectedStep: event.target.value })} placeholder={action === "Goto URL" ? "https://uygulama.test" : "#id, .class, [data-testid=login], text=Giriş, //button"} /></label> : null}
    {action === "Scroll" ? <label className="field"><span>Kaydırma yönü</span><Select value={draft.selectedStep} onValueChange={(value) => update({ selectedStep: value })} options={[{ value: "", label: "Yön seç" }, { value: "down", label: "Aşağı" }, { value: "up", label: "Yukarı" }]} placeholder="Yön seç" ariaLabel="Kaydırma yönü" /></label> : null}
    {action === "Wait For Load State" ? <label className="field"><span>Yüklenme durumu</span><Select value={draft.value} onValueChange={(value) => update({ value })} options={[{ value: "", label: "Durum seç" }, { value: "load", label: "load" }, { value: "domcontentloaded", label: "domcontentloaded" }, { value: "networkidle", label: "networkidle" }]} placeholder="Durum seç" ariaLabel="Yüklenme durumu" /></label> : null}
    {needsValue && action !== "Wait For Load State" ? <label className="field"><span>{action === "Wait For Timeout" ? "Bekleme süresi (ms)" : action === "Fill Button" ? "Yazılacak değer" : "Beklenen metin"}</span><input type={action === "Wait For Timeout" ? "number" : isSensitiveFillStep({ testButton: action, selectedStep: draft.selectedStep }) ? "password" : "text"} autoComplete={isSensitiveFillStep({ testButton: action, selectedStep: draft.selectedStep }) ? "new-password" : undefined} min={action === "Wait For Timeout" ? "0" : undefined} value={draft.value} onChange={(event) => update({ value: event.target.value })} placeholder={action === "Wait For Timeout" ? "3000" : "Değer"} /></label> : null}
  </div><div className="form-hint"><Info aria-hidden="true" size={14} /><span>Eklenen adım canlı kaydın kaldığı sıraya yerleşir.</span></div><Button type="submit"><CirclePlus size={16} /> Adımı hatta ekle</Button></form></>;
}

function ApiForm({ value, setValue, onAdd, canObserve }) {
  const field = (key, next) => setValue((current) => ({ ...current, [key]: next }));
  return <form className="control-form api-observer-form" onSubmit={onAdd}><div className="api-observer-form__intro"><Braces aria-hidden="true" size={17} /><div><strong>Tarayıcı trafiğini gözlemle</strong><span>Yeni istek gönderilmez; kayıttaki gerçek request okunur.</span></div></div><div className="api-observer-grid"><label className="field"><span>HTTP metodu</span><Select value={value.method} onValueChange={(next) => field("method", next)} options={["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]} placeholder="HTTP metodu seç" ariaLabel="HTTP metodu" /></label><label className="field api-observer-grid__url"><span>İstek adresi</span><input value={value.url} onChange={(event) => field("url", event.target.value)} placeholder="https://api.site.com/login" /></label><label className="field"><span>Logda göster</span><Select value={value.capture} onValueChange={(next) => field("capture", next)} options={[{ value: "payload", label: "Payload · giden veri" }, { value: "response", label: "Response · gelen veri" }]} placeholder="Veri yönünü seç" ariaLabel="Logda gösterilecek veri" /></label></div><div className="form-hint"><Info aria-hidden="true" size={14} /><span>{canObserve ? "Gözlem adımını, isteği tetikleyen tarayıcı adımından sonra ekle." : "Önce isteği tetikleyen bir tarayıcı adımı ekle."}</span></div><Button type="submit" disabled={!canObserve}><CirclePlus size={16} /> Gözlemi hatta ekle</Button><div className="inline-count"><Braces aria-hidden="true" size={14} /> Seçilen veri çalıştırma logunda gösterilir.</div></form>;
}

function SystemForm({ value, setValue, onAdd }) {
  const field = (key, next) => setValue((current) => ({ ...current, [key]: next }));
  return <form className="control-form" onSubmit={onAdd}><div className="form-grid form-grid--2"><label className="field"><span>Kontrol adı</span><input value={value.name} onChange={(event) => field("name", event.target.value)} /></label><label className="field"><span>Beklenen durum kodu</span><input type="number" value={value.expectStatus} onChange={(event) => field("expectStatus", event.target.value)} /></label><label className="field field--wide"><span>Sağlık kontrolü adresi</span><input value={value.url} onChange={(event) => field("url", event.target.value)} /></label></div><Button type="submit"><CirclePlus size={16} /> İsteği ekle</Button></form>;
}

function MetricForm({ kind, value, setValue, onAdd }) {
  const field = (key, next) => setValue((current) => ({ ...current, [key]: next }));
  const fields = kind === "speed" ? [["runs", "Ölçüm sayısı"], ["loadMs", "Load eşiği (ms)"], ["ttfbMs", "TTFB eşiği (ms)"], ["fcpMs", "FCP eşiği (ms)"]] : [["concurrency", "Eşzamanlı istek"], ["durationSec", "Süre (sn)"], ["rampUpSec", "Ramp-up (sn)"], ["errorRatePct", "Hata eşiği (%)"], ["p95Ms", "p95 eşiği (ms)"]];
  return <form className="control-form" onSubmit={onAdd}><label className="field"><span>Hedef URL</span><input value={value.url} onChange={(event) => field("url", event.target.value)} /></label><div className="threshold-grid">{fields.map(([key, label]) => <label className="field" key={key}><span>{label}</span><input type="number" min="0" value={value[key]} onChange={(event) => field(key, event.target.value)} /></label>)}</div><Button type="submit"><CirclePlus size={16} /> İsteği ekle</Button></form>;
}
