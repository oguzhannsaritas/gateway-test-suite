import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { actionNeedsTarget, actionNeedsValue } from "../../lib/actions";
import { Braces, CirclePlus, FilePenLine, Info, LoaderCircle, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import { getTests, getTestScenario, saveTest } from "../../lib/api";
import { createId, getErrorMessage } from "../../lib/utils";
import { isSensitiveFillStep } from "../../lib/sensitive-fields";
import TestTypesButton, { TEST_TYPES } from "./testTypesButton";
import TestStepsButtons from "./testStepsButtons";
import TestPanel from "./testPanel";
import { useSteps } from "./stepsContext";

const emptyDraft = { selectedStep: "", value: "" };
const emptySpeed = { url: "", runs: 5, loadMs: 3000, ttfbMs: 800, fcpMs: 1800 };
const emptyStress = { url: "", concurrency: 50, durationSec: 60, rampUpSec: 10, errorRatePct: 1, p95Ms: 1200 };

function scenarioAsFlow(scenario) {
  if (scenario?.type === "mixed") return Array.isArray(scenario.flow) ? scenario.flow : [];
  if (scenario?.type === "api") return (scenario.apiConfig?.requests || []).map((request) => ({ id: request.id, kind: "api", request }));
  if (scenario?.type === "system") return (scenario.systemConfig?.checks || []).map((check) => ({ id: check.id, kind: "system", check }));
  if (scenario?.type === "speed" && scenario.speedConfig) return [{ id: "speed-profile", kind: "speed", config: scenario.speedConfig }];
  if (scenario?.type === "stress" && scenario.stressConfig) return [{ id: "stress-profile", kind: "stress", config: scenario.stressConfig }];
  return (scenario?.steps || []).map((step) => ({ id: step.id, kind: "e2e", step }));
}

export default function ManuelTest({ editMode = false }) {
  const [params, setParams] = useSearchParams();
  const selectedTest = editMode ? params.get("name") || "" : "";
  const [type, setType] = useState("e2e");
  const [action, setAction] = useState("Goto URL");
  const [draft, setDraft] = useState(emptyDraft);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [apiRequests, setApiRequests] = useState([]);
  const [apiDraft, setApiDraft] = useState({ method: "GET", url: "", capture: "response" });
  const [speed, setSpeed] = useState(emptySpeed);
  const [systemChecks, setSystemChecks] = useState([]);
  const [systemDraft, setSystemDraft] = useState({ name: "", url: "", expectStatus: 200 });
  const [stress, setStress] = useState(emptyStress);
  const { steps, addStep, removeStep, updateStep, replaceSteps, clearSteps } = useSteps();
  // Browser steps live in the shared context and survive leaving this page;
  // keep them in the plan when the page opens again instead of hiding them
  // (hidden steps were also left out of the saved scenario).
  const [planOrder, setPlanOrder] = useState(() => (editMode ? [] : steps.map((step) => step.id)));
  const [availableTests, setAvailableTests] = useState([]);
  const [loadingTests, setLoadingTests] = useState(editMode);
  const [scenarioLoad, setScenarioLoad] = useState(null);
  const loadingScenario = Boolean(selectedTest && scenarioLoad?.name !== selectedTest);
  const scenarioError = scenarioLoad?.name === selectedTest && scenarioLoad.error;

  // An edited test's steps belong to that test; don't carry them into a new one.
  useEffect(() => (editMode ? () => replaceSteps([]) : undefined), [editMode, replaceSteps]);

  const needsValue = actionNeedsValue(action);
  const needsTarget = actionNeedsTarget(action);

  const selectTest = (test, replace = false) => {
    const next = new URLSearchParams(params);
    if (test) next.set("name", test);
    else next.delete("name");
    setParams(next, { replace });
  };

  useEffect(() => {
    if (!editMode) return undefined;
    let active = true;
    setLoadingTests(true);
    getTests()
      .then((tests) => {
        if (active) setAvailableTests(tests.filter((test) => test?.name));
      })
      .catch((error) => toast.error(getErrorMessage(error, "Kayıtlı testler yüklenemedi.")))
      .finally(() => { if (active) setLoadingTests(false); });
    return () => { active = false; };
  }, [editMode]);

  useEffect(() => {
    if (!editMode) return undefined;
    setScenarioLoad(null);
    replaceSteps([]);
    setApiRequests([]);
    setSystemChecks([]);
    setSpeed(emptySpeed);
    setStress(emptyStress);
    setPlanOrder([]);
    setName("");
    if (!selectedTest) return undefined;
    let active = true;
    getTestScenario(selectedTest)
      .then((scenario) => {
        if (!active) return;
        const flow = scenarioAsFlow(scenario);
        const nextSteps = [];
        const nextRequests = [];
        const nextChecks = [];
        const nextOrder = [];
        let nextSpeed = emptySpeed;
        let nextStress = emptyStress;

        flow.forEach((item) => {
          const id = item.id || item.step?.id || item.request?.id || item.check?.id || createId(item.kind);
          if (item.kind === "e2e" && item.step) nextSteps.push({ ...item.step, id });
          if (item.kind === "api" && item.request) nextRequests.push({ ...item.request, id, __flowKind: "api" });
          if (item.kind === "api-observe" && item.observation) nextRequests.push({ ...item.observation, id, __flowKind: "api-observe" });
          if (item.kind === "system" && item.check) nextChecks.push({ ...item.check, id });
          if (item.kind === "speed" && item.config) {
            const thresholds = item.config.thresholds || {};
            nextSpeed = { ...emptySpeed, ...item.config, ...thresholds, url: item.config.url || "" };
          }
          if (item.kind === "stress" && item.config) {
            const thresholds = item.config.thresholds || {};
            nextStress = { ...emptyStress, ...item.config, ...thresholds, url: item.config.url || "" };
          }
          nextOrder.push(item.kind === "speed" ? "speed-profile" : item.kind === "stress" ? "stress-profile" : id);
        });

        replaceSteps(nextSteps);
        setApiRequests(nextRequests);
        setSystemChecks(nextChecks);
        setSpeed(nextSpeed);
        setStress(nextStress);
        setPlanOrder(nextOrder);
        setName(scenario.name || selectedTest);
        setScenarioLoad({ name: selectedTest });
        const firstKind = flow[0]?.kind;
        if (["e2e", "api", "api-observe", "speed", "system", "stress"].includes(firstKind)) setType(firstKind === "api-observe" ? "api" : firstKind);
      })
      .catch((error) => {
        if (active) setScenarioLoad({ name: selectedTest, error: getErrorMessage(error, "Test senaryosu yüklenemedi.") });
      });
    return () => { active = false; };
  }, [editMode, selectedTest, replaceSteps]);

  const previewSteps = useMemo(() => {
    const candidates = new Map();
    steps.forEach((step) => candidates.set(step.id, { ...step, editable: true, planKind: "e2e" }));
    apiRequests.forEach((request) => {
      const passive = request.__flowKind === "api-observe";
      candidates.set(request.id, {
        id: request.id,
        testButton: passive ? `${request.method} API trafiğini gözlemle` : `${request.method} Request`,
        selectedStep: request.url,
        value: passive ? (request.capture === "payload" ? "Payload verisini yakala" : "Response verisini yakala") : `${request.assertions?.status ?? "—"} bekleniyor`,
        status: "pending",
        editable: false,
        planKind: passive ? "api-observe" : "api",
      });
    });
    systemChecks.forEach((check) => candidates.set(check.id, {
      id: check.id,
      testButton: "Health Check",
      selectedStep: check.url,
      value: `${check.expectStatus} bekleniyor`,
      status: "pending",
      editable: false,
      planKind: "system",
    }));
    if (speed.url.trim()) candidates.set("speed-profile", {
      id: "speed-profile", testButton: "Speed Measurement", selectedStep: speed.url,
      value: `${speed.runs} ölçüm`, status: "pending", editable: false, planKind: "speed",
    });
    if (stress.url.trim()) candidates.set("stress-profile", {
      id: "stress-profile", testButton: "Stress Load", selectedStep: stress.url,
      value: `${stress.concurrency} eşzamanlı / ${stress.durationSec} sn`, status: "pending", editable: false, planKind: "stress",
    });
    return planOrder.map((id) => candidates.get(id)).filter(Boolean);
  }, [planOrder, steps, apiRequests, systemChecks, speed, stress]);

  const addE2EStep = (event) => {
    event.preventDefault();
    if (needsTarget && !draft.selectedStep.trim()) return toast.error("Bu adım için hedef girilmeli.");
    if (needsValue && !String(draft.value).trim()) return toast.error("Bu adım için değer girilmeli.");
    const id = createId("step");
    addStep({ id, testButton: action, selectedStep: draft.selectedStep.trim(), value: String(draft.value).trim() });
    setPlanOrder((current) => [...current, id]);
    setDraft(emptyDraft);
  };

  const addApiRequest = (event) => {
    event.preventDefault();
    if (!planOrder.some((id) => steps.some((step) => step.id === id))) return toast.error("Önce isteği tetikleyen bir tarayıcı adımı ekle.");
    if (!apiDraft.url.trim()) return toast.error("Gözlemlenecek request URL'sini gir.");
    const id = createId("api-observe");
    setApiRequests((current) => [...current, {
      id,
      method: apiDraft.method,
      url: apiDraft.url.trim(),
      capture: apiDraft.capture,
      timeoutMs: 10_000,
      lookbackMs: 30_000,
      __flowKind: "api-observe",
    }]);
    setPlanOrder((current) => [...current, id]);
    setApiDraft((current) => ({ ...current, url: "" }));
  };

  const addSystemCheck = (event) => {
    event.preventDefault();
    if (!systemDraft.name.trim() || !systemDraft.url.trim()) return toast.error("Kontrol adı ve URL gerekli.");
    const id = createId("check");
    setSystemChecks((current) => [...current, { id, ...systemDraft, expectStatus: Number(systemDraft.expectStatus) }]);
    setPlanOrder((current) => [...current, id]);
    setSystemDraft({ name: "", url: "", expectStatus: 200 });
  };

  const addStressRequest = (event) => {
    event.preventDefault();
    if (!stress.url.trim()) return toast.error("Stress testi için hedef URL gerekli.");
    if (planOrder.includes("stress-profile")) return toast.error("Stress isteği zaten senaryo hattında.");
    setPlanOrder((current) => [...current, "stress-profile"]);
  };

  const addSpeedRequest = (event) => {
    event.preventDefault();
    if (!speed.url.trim()) return toast.error("Speed ölçümü için hedef URL gerekli.");
    if (planOrder.includes("speed-profile")) return toast.error("Speed isteği zaten senaryo hattında.");
    setPlanOrder((current) => [...current, "speed-profile"]);
  };

  const payloadForPlan = () => {
    const byId = new Map([
      ...steps.map((step) => [step.id, { id: step.id, kind: "e2e", step }]),
      ...apiRequests.map((request) => {
        const { __flowKind, ...config } = request;
        return [request.id, __flowKind === "api-observe"
          ? { id: request.id, kind: "api-observe", observation: config }
          : { id: request.id, kind: "api", request: config }];
      }),
      ...systemChecks.map((check) => [check.id, { id: check.id, kind: "system", check }]),
      ["speed-profile", { id: "speed-profile", kind: "speed", config: { url: speed.url, runs: Number(speed.runs), thresholds: { loadMs: Number(speed.loadMs), ttfbMs: Number(speed.ttfbMs), fcpMs: Number(speed.fcpMs) } } }],
      ["stress-profile", { id: "stress-profile", kind: "stress", config: { url: stress.url, concurrency: Number(stress.concurrency), durationSec: Number(stress.durationSec), rampUpSec: Number(stress.rampUpSec), thresholds: { errorRatePct: Number(stress.errorRatePct), p95Ms: Number(stress.p95Ms) } } }],
    ]);
    return { name: name.trim(), type: "mixed", createdBy: "manual", flow: planOrder.map((id) => byId.get(id)).filter(Boolean) };
  };

  const removePlanItem = (id) => {
    removeStep(id);
    setApiRequests((current) => current.filter((item) => item.id !== id));
    setSystemChecks((current) => current.filter((item) => item.id !== id));
    if (id === "speed-profile") setSpeed((current) => ({ ...current, url: "" }));
    if (id === "stress-profile") setStress((current) => ({ ...current, url: "" }));
    setPlanOrder((current) => current.filter((itemId) => itemId !== id));
  };

  const movePlanItem = (from, to) => {
    setPlanOrder((current) => {
      if (from === to || from < 0 || to < 0 || from >= current.length || to >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  const resetPlan = () => {
    clearSteps();
    setApiRequests([]);
    setSystemChecks([]);
    setSpeed((current) => ({ ...current, url: "" }));
    setStress((current) => ({ ...current, url: "" }));
    setPlanOrder([]);
  };

  const clearPreviewSteps = () => {
    resetPlan();
  };

  const save = async () => {
    if (!name.trim()) return toast.error("Senaryoya ayırt edici bir ad ver.");
    if (!previewSteps.length) return toast.error("Kaydetmeden önce en az bir test adımı ekle.");
    setSaving(true);
    try {
      await saveTest(payloadForPlan());
      const savedName = name.trim();
      toast.success(editMode && savedName === selectedTest ? "Test senaryosu güncellendi." : "Test senaryosu kaydedildi.");
      if (editMode) {
        setAvailableTests((current) => [
          { name: savedName, type: "mixed" },
          ...current.filter((test) => test.name !== savedName),
        ]);
        if (savedName !== selectedTest) selectTest(savedName, true);
      } else {
        setName("");
        resetPlan();
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "Senaryo kaydedilemedi."));
    } finally { setSaving(false); }
  };

  return (
    <div className="builder-page">
      <section className="builder-intro page-heading">
        <h2>{editMode ? "Testi düzenle" : "Manuel test"}</h2>
        <p>{editMode ? "Bir testi seç; adımlarını çıkar, yenilerini ekle veya farklı bir adla yeni senaryoya dönüştür." : "Türü seç, eşikleri tanımla ve her adımı sağdaki canlı yürütme rayında sırala."}</p>
      </section>

      {editMode ? (
        <section className="edit-test-picker" aria-label="Düzenlenecek testi seç">
          <div className="edit-test-picker__mark"><FilePenLine aria-hidden="true" size={20} /></div>
          <label>
            <span>Kayıtlı test</span>
            <Select
              value={selectedTest}
              onValueChange={(test) => selectTest(test)}
              options={[
                { value: "", label: loadingTests ? "Testler yükleniyor…" : "Düzenlemek için bir test seç" },
                ...availableTests.map((test) => ({ value: test.name, label: test.name, translate: false })),
              ]}
              placeholder={loadingTests ? "Testler yükleniyor…" : "Düzenlemek için bir test seç"}
              ariaLabel="Kayıtlı test"
              disabled={loadingTests || loadingScenario}
            />
          </label>
          <div className="edit-test-picker__state">
            {loadingScenario ? <><LoaderCircle aria-hidden="true" className="spin" size={15} /> Senaryo açılıyor</> : scenarioError ? <span className="be-error" role="alert">{scenarioError}</span> : selectedTest ? <><i /> Düzenlemeye hazır</> : <span>{availableTests.length ? `${availableTests.length} kayıt bulundu` : "Henüz kayıtlı test yok"}</span>}
          </div>
        </section>
      ) : null}

      <TestTypesButton value={type} onChange={setType} />

      <div className="builder-workspace">
        <section className="builder-console">
          <header className="console-heading"><div><span className="console-index">01</span><div><span className="mini-label">Yapılandırma konsolu</span><h2>{type === "e2e" ? "Yeni aksiyon" : `${TEST_TYPES.find((item) => item.id === type)?.label || type} profili`}</h2></div></div><ShieldCheck aria-hidden="true" size={20} /></header>
          {type === "e2e" ? (
            <>
              <TestStepsButtons value={action} onChange={(next) => { setAction(next); setDraft(emptyDraft); }} />
              <form className="control-form" onSubmit={addE2EStep}>
                <ActionFields action={action} draft={draft} setDraft={setDraft} needsTarget={needsTarget} needsValue={needsValue} />
                <div className="form-hint"><Info aria-hidden="true" size={14} /><span>XPath için <code>//button[@id='login']</code> biçimini kullanabilirsin.</span></div>
                <Button type="submit"><CirclePlus size={16} /> Adımı hatta ekle</Button>
              </form>
            </>
          ) : null}
          {type === "api" ? <ApiBuilder draft={apiDraft} setDraft={setApiDraft} onAdd={addApiRequest} requests={apiRequests} canObserve={planOrder.some((id) => steps.some((step) => step.id === id))} onRemove={(id) => setApiRequests((current) => current.filter((item) => item.id !== id))} /> : null}
          {type === "speed" ? <MetricBuilder kind="speed" value={speed} setValue={setSpeed} onAdd={addSpeedRequest} /> : null}
          {type === "system" ? <SystemBuilder draft={systemDraft} setDraft={setSystemDraft} checks={systemChecks} onAdd={addSystemCheck} onRemove={(id) => setSystemChecks((current) => current.filter((item) => item.id !== id))} /> : null}
          {type === "stress" ? <MetricBuilder kind="stress" value={stress} setValue={setStress} onAdd={addStressRequest} /> : null}
        </section>

        <TestPanel
          steps={previewSteps}
          onRemove={removePlanItem}
          onMove={movePlanItem}
          onUpdate={updateStep}
          onClear={clearPreviewSteps}
          draggable
          emptyText="Soldan bir aksiyon veya profil ekleyerek ortak senaryo hattını oluştur."
          footer={
            <div className="save-strip">
              <label><span>Senaryo adı</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder="örn. checkout-kritik-yol" /></label>
              <Button onClick={save} loading={saving} disabled={loadingScenario}><Save size={16} /> {editMode ? "Değişiklikleri kaydet" : "Testi kaydet"}</Button>
            </div>
          }
        />
      </div>
    </div>
  );
}

function ActionFields({ action, draft, setDraft, needsTarget, needsValue }) {
  const target = action === "Goto URL" ? "Hedef URL" : action === "Text Button" ? "Görünür metin" : action === "Scroll" ? "Yön" : action.includes("Assert") ? "Doğrulanacak locator" : "XPath / selector";
  const targetPlaceholder = action === "Goto URL" ? "https://uygulama.test" : action === "Text Button" ? "Giriş yap" : action === "Scroll" ? "aşağı" : "#id, .class, [data-testid=login], text=Giriş, //button";
  const valueLabel = action === "Press Key" ? "Basılacak tuş" : action === "Fill Button" ? "Yazılacak değer" : action === "Wait For Timeout" ? "Bekleme süresi (ms)" : action === "Wait For Load State" ? "Yüklenme durumu" : "Beklenen metin";
  return (
    <div className="form-grid">
      {needsTarget ? <label className="field"><span>{target}</span><input value={draft.selectedStep} onChange={(event) => setDraft((current) => ({ ...current, selectedStep: event.target.value }))} placeholder={targetPlaceholder} /></label> : null}
      {needsValue ? (
        <label className="field"><span>{valueLabel}</span>
          {action === "Wait For Load State" ? (
            <Select
              value={draft.value}
              onValueChange={(value) => setDraft((current) => ({ ...current, value }))}
              options={[
                { value: "", label: "Durum seç" },
                { value: "load", label: "load" },
                { value: "domcontentloaded", label: "domcontentloaded" },
                { value: "networkidle", label: "networkidle" },
              ]}
              placeholder="Durum seç"
              ariaLabel="Yüklenme durumu"
            />
          ) : <input type={isSensitiveFillStep({ testButton: action, selectedStep: draft.selectedStep }) ? "password" : action === "Wait For Timeout" ? "number" : "text"} autoComplete={isSensitiveFillStep({ testButton: action, selectedStep: draft.selectedStep }) ? "new-password" : undefined} value={draft.value} onChange={(event) => setDraft((current) => ({ ...current, value: event.target.value }))} placeholder={action === "Wait For Timeout" ? "3000" : action === "Press Key" ? "Enter" : "Değer"} />}
        </label>
      ) : null}
    </div>
  );
}

function ApiBuilder({ draft, setDraft, onAdd, requests, canObserve }) {
  const field = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  return (
    <form className="control-form api-observer-form" onSubmit={onAdd}>
      <div className="api-observer-form__intro">
        <Braces aria-hidden="true" size={17} />
        <div><strong>Tarayıcıdaki mevcut isteği izle</strong><span>Bu adım yeni istek atmaz; önceki UI aksiyonunun oluşturduğu ağ trafiğini okur.</span></div>
      </div>
      <div className="api-observer-grid">
        <label className="field"><span>HTTP metodu</span><Select value={draft.method} onValueChange={(value) => field("method", value)} options={["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]} placeholder="HTTP metodu seç" ariaLabel="HTTP metodu" /></label>
        <label className="field api-observer-grid__url"><span>İstek adresi</span><input value={draft.url} onChange={(e) => field("url", e.target.value)} placeholder="https://api.site.com/login" /></label>
        <label className="field"><span>Logda göster</span><Select value={draft.capture} onValueChange={(value) => field("capture", value)} options={[{ value: "payload", label: "Payload · giden veri" }, { value: "response", label: "Response · gelen veri" }]} placeholder="Veri yönünü seç" ariaLabel="Logda gösterilecek veri" /></label>
      </div>
      <div className="form-hint"><Info aria-hidden="true" size={14} /><span>{canObserve ? "Bu gözlemi, isteği tetikleyen tıklama veya form gönderme adımından sonra ekle." : "Önce isteği tetikleyen bir tarayıcı adımı ekle."}</span></div>
      <Button type="submit" disabled={!canObserve}><CirclePlus size={16} /> Gözlemi hatta ekle</Button>
      {requests.length ? <div className="inline-count"><Braces aria-hidden="true" size={14} /> {requests.length} API adımı senaryo hattına bağlı.</div> : null}
    </form>
  );
}

function MetricBuilder({ kind, value, setValue, onAdd }) {
  const field = (key, next) => setValue((current) => ({ ...current, [key]: next }));
  const speed = kind === "speed";
  const fields = speed ? [
    ["runs", "Ölçüm sayısı", 1], ["loadMs", "Load eşiği (ms)", 100], ["ttfbMs", "TTFB eşiği (ms)", 50], ["fcpMs", "FCP eşiği (ms)", 50],
  ] : [
    ["concurrency", "Eşzamanlı istek", 1], ["durationSec", "Süre (sn)", 1], ["rampUpSec", "Ramp-up (sn)", 1], ["errorRatePct", "Hata eşiği (%)", 0.1], ["p95Ms", "p95 eşiği (ms)", 10],
  ];
  const Wrapper = onAdd ? "form" : "div";
  return (
    <Wrapper className="control-form" onSubmit={onAdd}>
      <label className="field"><span>Hedef URL</span><input value={value.url} onChange={(e) => field("url", e.target.value)} placeholder="https://uygulama.test" /></label>
      <div className="threshold-grid">
        {fields.map(([key, label, step]) => <label className="field" key={key}><span>{label}</span><input type="number" min="0" step={step} value={value[key]} onChange={(e) => field(key, e.target.value)} /></label>)}
      </div>
      <div className="threshold-note"><i /><span>{speed ? "Eşiklerden biri aşılırsa ölçüm başarısız sayılır." : "p95 ve hata oranı birlikte kalite kapısını belirler."}</span></div>
      {onAdd ? <Button type="submit"><CirclePlus size={16} /> İsteği ekle</Button> : null}
    </Wrapper>
  );
}

function SystemBuilder({ draft, setDraft, checks, onAdd }) {
  const field = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  return (
    <form className="control-form" onSubmit={onAdd}>
      <div className="form-grid form-grid--2">
        <label className="field"><span>Kontrol adı</span><input value={draft.name} onChange={(e) => field("name", e.target.value)} placeholder="homepage" /></label>
        <label className="field"><span>Beklenen durum kodu</span><input type="number" value={draft.expectStatus} onChange={(e) => field("expectStatus", e.target.value)} /></label>
        <label className="field field--wide"><span>Sağlık kontrolü adresi</span><input value={draft.url} onChange={(e) => field("url", e.target.value)} placeholder="https://site.com/health" /></label>
      </div>
      <Button type="submit"><CirclePlus size={16} /> İsteği ekle</Button>
      {checks.length ? <div className="inline-count">{checks.length} sistem kontrolü hazır.</div> : null}
    </form>
  );
}
