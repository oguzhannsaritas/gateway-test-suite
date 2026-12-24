import { useUiPreferences } from "../ui/ui-preferences";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { actionNeedsTarget, actionNeedsValue } from "../../lib/actions";
import { Activity, CheckCircle2, CirclePlus, ExternalLink, Gauge, Play, Save, Send, Server, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import { deleteTest, getActiveRun, getRun, getTests, getTestScenario, startTrackedTest, saveTest, scenarioToPreflightSteps } from "../../lib/api";
import { artifactValue, buildEvidenceItems, mergeRunSteps } from "../../lib/run-presentation";
import { createId, formatDuration, getErrorMessage } from "../../lib/utils";
import { isSensitiveFillStep } from "../../lib/sensitive-fields";
import RecordedTestsDropdown from "./RecordedTestsDropdown";
import TestPanel from "./testPanel";
import { ACTIONS } from "./testStepsButtons";
import TestResultManuel from "./testResultManuel";
import TestFailureWindow from "./testFailureWindow";
import WebConsole from "./webConsole";
import ExecutionBus from "./executionBus";
import RunEvidencePanel from "./runEvidencePanel";
import ShareSlackModal from "../account/share-slack-modal";

import { useAuth } from "../account/auth-context";
import { applyStepPatch } from "../../lib/step-editing";

const emptyStepDraft = (action = "Goto URL") => ({
  selectedStep: action === "Scroll" ? "down" : "",
  value: action === "Wait For Load State" ? "networkidle" : "",
});

function editableScenarioSteps(scenario) {
  const scenarioType = String(scenario?.type || "e2e").toLowerCase();
  if (scenarioType === "mixed") {
    return (scenario.flow || []).flatMap((item, index) => {
      if (item.kind === "e2e" && item.step) {
        return [{ ...item.step, id: item.id || item.step.id || `step-${index}`, status: "pending", planKind: "e2e" }];
      }
      const preview = scenarioToPreflightSteps({
        type: item.kind,
        ...(item.kind === "api" ? { apiConfig: { requests: [item.request] } } : {}),
        ...(item.kind === "api-observe" ? { observation: item.observation } : {}),
        ...(item.kind === "system" ? { systemConfig: { checks: [item.check] } } : {}),
        ...(item.kind === "speed" ? { speedConfig: item.config } : {}),
        ...(item.kind === "stress" ? { stressConfig: item.config } : {}),
      });
      return preview.map((step) => ({ ...step, id: item.id || step.id, status: "pending", editable: false, planKind: item.kind, sourceItem: item }));
    });
  }
  if (scenarioType === "e2e") {
    return (scenario.steps || []).map((step, index) => ({ ...step, id: step.id || `step-${index}`, status: "pending", planKind: "e2e" }));
  }
  const sourceItems = scenarioType === "api"
    ? (scenario.apiConfig?.requests || []).map((request, index) => ({ id: request.id || `api-${index}`, kind: "api", request }))
    : scenarioType === "system"
      ? (scenario.systemConfig?.checks || []).map((check, index) => ({ id: check.id || `system-${index}`, kind: "system", check }))
      : scenarioType === "speed"
        ? [{ id: "speed-profile", kind: "speed", config: scenario.speedConfig }]
        : scenarioType === "stress"
          ? [{ id: "stress-profile", kind: "stress", config: scenario.stressConfig }]
          : [];
  return scenarioToPreflightSteps(scenario).map((step, index) => ({
    ...step,
    id: sourceItems[index]?.id || step.id || `profile-${index}`,
    status: "pending",
    editable: false,
    planKind: sourceItems[index]?.kind,
    sourceItem: sourceItems[index],
  }));
}

function cleanE2EStep(step) {
  const { editable, planKind, sourceItem, status, error, durationMs, screenshot, stepId, ...clean } = step;
  return clean;
}

function scenarioPayload(name, steps, original) {
  const flow = steps.flatMap((step) => {
    if (step.planKind === "e2e" || !step.planKind) {
      const clean = cleanE2EStep(step);
      return [{ id: clean.id, kind: "e2e", step: clean }];
    }
    return step.sourceItem ? [step.sourceItem] : [];
  });
  const onlyE2E = flow.every((item) => item.kind === "e2e");
  return {
    name,
    type: onlyE2E ? "e2e" : "mixed",
    createdBy: original?.createdBy || "manual",
    ...(original?.baseUrl ? { baseUrl: original.baseUrl } : {}),
    ...(onlyE2E ? { steps: flow.map((item) => item.step) } : { flow }),
  };
}

export default function RunTestPage() {
  const { user, workspace, adminWorkspace } = useAuth();
  const storageKey = JSON.stringify(["gts-run", user?.id, adminWorkspace || workspace?.id]);
  return <RunView key={storageKey} storageKey={storageKey} />;
}

function RunView({ storageKey }) {
  const { date, t } = useUiPreferences();
  const [tests, setTests] = useState([]);
  const [selected, setSelected] = useState("");
  const [steps, setSteps] = useState([]);
  const [result, setResult] = useState(null);
  const [screenshots, setScreenshots] = useState([]);
  const [videos, setVideos] = useState([]);
  const [evidence, setEvidence] = useState(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [follow, setFollow] = useState(null);
  const remember = useCallback((value) => {
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
    } catch { /* Tracking in the current document still works. */ }
  }, [storageKey]);
  const [queue, setQueue] = useState(null);
  const [liveLogs, setLiveLogs] = useState([]);
  const [scenario, setScenario] = useState(null);
  const [draftName, setDraftName] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [action, setAction] = useState("Goto URL");
  const [stepDraft, setStepDraft] = useState(() => emptyStepDraft());
  // The test on screen right now. A result or a late load for another test
  // must never be drawn onto this one's steps.
  const selectedRef = useRef("");
  const selectRequest = useRef(0);
  const loadTests = useCallback(async () => {
    setLoading(true);
    try {
      const list = await getTests();
      setTests(list);
    } catch (error) { toast.error(getErrorMessage(error, "Test listesi alınamadı.")); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadTests(); }, [loadTests]);

  /** Show a finished run, whether it came from our own request or a re-attached one. */
  const applyResult = useCallback((normalized) => {
    setResult(normalized);
    setLiveLogs(normalized.logs || []);
    setSteps((current) => mergeRunSteps(
      current.map((step) => ({ ...step, status: "pending", error: undefined, durationMs: undefined, screenshot: undefined })),
      normalized.steps,
      normalized.status,
      normalized.error,
    ));
    setScreenshots(normalized.artifacts?.screenshots || []);
    setVideos(normalized.artifacts?.videos || []);
    setQueue(null);
    setRunning(false);
    if (normalized.status === "error") toast.error(normalized.error || "Test çalıştırılamadı.");
    else if (normalized.status !== "passed") toast.error("Test tamamlandı; başarısız adımlar var.");
  }, []);

  useEffect(() => {
    if (!follow) return;
    let active = true;
    let timer;
    const refresh = async () => {
      try {
        const progress = await getActiveRun(follow.name);
        if (!active) return;
        if (!progress.active || progress.runId !== follow.runId) {
          let stored = progress.runId === follow.runId ? progress.unsavedResult : null;
          if (!stored) {
            try { stored = await getRun(follow.runId); }
            catch (error) {
              if (error.response?.status !== 404) throw error;
            }
          }
          if (!active) return;
          if (stored) applyResult(stored);
          else {
            setRunning(false); setQueue(null);
            toast.error((progress.runId === follow.runId && progress.error) || "Koşu sonucu bulunamadı.");
            remember(null);
          }
          setFollow(null);
          return;
        }
        setQueue(progress.phase === "queued" ? { position: progress.queuePosition ?? 0 } : null);
        setLiveLogs(progress.logs || []);
        setSteps((current) => current.map((step, index) => ({
          ...step, status: progress.stepStatuses?.[index] || "pending",
        })));
      } catch { /* Keep the last confirmed state during temporary API failures. */ }
      if (active) timer = window.setTimeout(refresh, 750);
    };
    void refresh();
    return () => { active = false; window.clearTimeout(timer); };
  }, [follow, applyResult, remember]);

  const select = useCallback(async (name, saved = null) => {
    const ticket = ++selectRequest.current;
    selectedRef.current = name;
    setFollow(null);
    if (!saved) remember(null);
    setSelected(name); setResult(null); setScreenshots([]); setVideos([]); setEvidence(null);
    setDirty(false); setRunning(false); setQueue(null); setLiveLogs([]);
    if (!name) { setScenario(null); setDraftName(""); return setSteps([]); }
    setLoading(true);
    try {
      let progress;
      try { progress = await getActiveRun(name, true); }
      catch (error) { if (!saved?.runId) throw error; }
      if (ticket !== selectRequest.current) return;
      const matching = progress?.runId && (!saved?.runId || saved.runId === progress.runId);
      const loaded = (matching && (progress.active || saved) ? progress.scenario : null)
        || await getTestScenario(name).catch((error) => {
          if (saved?.runId && error.response?.status === 404) return { name, steps: [] };
          throw error;
        });
      if (ticket !== selectRequest.current) return;
      setScenario(loaded);
      setDraftName(loaded.name || name);
      setSteps(editableScenarioSteps(loaded));
      const receipt = saved?.runId ? saved : progress?.active ? { name, runId: progress.runId } : null;
      if (receipt) {
        remember(receipt); setRunning(true); setFollow(receipt);
      }
    } catch (error) {
      if (ticket === selectRequest.current) toast.error(getErrorMessage(error, "Test adımları yüklenemedi."));
    } finally {
      if (ticket === selectRequest.current) setLoading(false);
    }
    return undefined;
  }, [remember]);

  useEffect(() => {
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(storageKey)); } catch { /* Empty or unavailable storage. */ }
    if (saved?.name) void select(saved.name, saved);
    return () => { selectRequest.current++; };
  }, [select, storageKey]);

  const remove = async (name) => {
    if (!window.confirm(t(`“${name}” testini silmek istiyor musun?`))) return;
    try { await deleteTest(name); remember(null); selectedRef.current = ""; setSelected(""); setSteps([]); await loadTests(); }
    catch (error) { toast.error(getErrorMessage(error, "Test silinemedi.")); }
  };

  const run = async () => {
    if (!selected) return toast.error("Çalıştırmak için bir senaryo seç.");
    if (dirty) return toast.error("Çalıştırmadan önce senaryo değişikliklerini kaydet.");
    setRunning(true); setResult(null); setLiveLogs([]); setQueue(null);
    setSteps((current) => current.map((step) => ({ ...step, status: "pending", error: undefined, durationMs: undefined, screenshot: undefined })));
    toast.info("Test yürütmesi başlatıldı; motorun nihai sonucu bekleniyor.");
    const target = selected;
    remember({ name: target });
    try {
      const receipt = await startTrackedTest(target);
      if (selectedRef.current !== target) return;
      remember(receipt); setFollow(receipt);
    } catch (error) {
      if (selectedRef.current !== target) return;
      // The server may have accepted the build before the receipt reached us.
      if (!error?.response) {
        await select(target, { name: target });
        return;
      }
      remember(null);
      setSteps((current) => current.map((step) => step.status === "running" ? { ...step, status: "pending" } : step));
      setQueue(null);
      setRunning(false);
      toast.error(getErrorMessage(error, "Test yürütülemedi."));
    }
  };

  const updateStep = (id, patch) => {
    setSteps((current) => current.map((step) => {
      if (step.id !== id) return step;
      return applyStepPatch(step, patch);
    }));
    setDirty(true);
  };

  const removeStep = (id) => {
    setSteps((current) => current.filter((step) => step.id !== id));
    setDirty(true);
  };

  const moveStep = (from, to) => {
    setSteps((current) => {
      if (from === to || from < 0 || to < 0 || from >= current.length || to >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setDirty(true);
  };

  const addManualStep = (event) => {
    event.preventDefault();
    const needsTarget = actionNeedsTarget(action);
    const needsValue = actionNeedsValue(action);
    if (needsTarget && !stepDraft.selectedStep.trim()) return toast.error("Bu adım için hedef girilmeli.");
    if (needsValue && !String(stepDraft.value).trim()) return toast.error("Bu adım için değer girilmeli.");
    const id = createId("step");
    setSteps((current) => [...current, {
      id,
      testButton: action,
      selectedStep: stepDraft.selectedStep.trim(),
      value: String(stepDraft.value).trim(),
      status: "pending",
      planKind: "e2e",
    }]);
    setStepDraft(emptyStepDraft(action));
    setDirty(true);
  };

  const saveScenario = async () => {
    const name = draftName.trim();
    if (!name) return toast.error("Test adını gir.");
    if (!steps.length) return toast.error("En az bir test adımı gerekli.");
    setSaving(true);
    try {
      const sameName = name === selected;
      await saveTest(scenarioPayload(name, steps, scenario));
      await loadTests();
      await select(name);
      toast.success(sameName ? "Test senaryosu güncellendi." : `“${name}” adıyla yeni test oluşturuldu.`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Test senaryosu kaydedilemedi."));
    } finally { setSaving(false); }
  };

  const resultSteps = result ? steps : [];
  const logs = result?.logs || result?.console || [];
  const [shareRun, setShareRun] = useState(null);
  const galleryItems = useMemo(
    () => buildEvidenceItems(resultSteps, screenshots, videos),
    [resultSteps, screenshots, videos],
  );
  const showEvidence = (item, title) => {
    const source = artifactValue(item);
    const galleryIndex = galleryItems.findIndex((entry) => artifactValue(entry.item) === source);
    setEvidence(galleryIndex >= 0
      ? { items: galleryItems, index: galleryIndex }
      : { items: [{ item, kind: "image", title }], index: 0 });
  };

  return (
    <div className="run-page">
      <header className="page-heading">
        <h2>Testi çalıştır</h2>
        <p>Jenkins veya yerel motoru tetikle, Playwright sonucunu ve kanıtları tek yüzeyde incele.</p>
      </header>
      <section className="run-command-bar">
        <div className="run-command-bar__controls">
          <RecordedTestsDropdown tests={tests} value={selected} onChange={select} onRefresh={loadTests} onDelete={remove} loading={loading} disabled={running} />
          <Button onClick={run} loading={running} disabled={!selected || loading || dirty}><Play size={16} fill="currentColor" /> Testi çalıştır</Button>
        </div>
      </section>

      {!result ? (
        <div className="run-preflight">
          <TestPanel
            steps={steps}
            title={selected ? "Yürütme planı" : tests.length ? "Test seçimi bekleniyor" : "Kayıtlı senaryo yok"}
            subtitle={selected ? "Seçili runner bu adımları yukarıdan aşağı yürütür." : tests.length ? "Kayıtlı bir senaryo seçtiğinde adımları burada göreceksin." : "Manuel, Record veya AI alanından ilk senaryonu kaydet."}
            onRemove={selected && !running ? removeStep : undefined}
            onMove={selected && !running ? moveStep : undefined}
            onUpdate={selected && !running ? updateStep : undefined}
            onClear={selected && !running ? () => { setSteps([]); setDirty(true); } : undefined}
            draggable={Boolean(selected) && !running}
            emptyTitle="Run hattı boş"
            emptyText={tests.length ? "Üstteki listeden kayıtlı bir test seç." : "Çalıştırma hattı, ilk senaryo kaydedildiğinde burada görünecek."}
            footer={selected && !running ? <div className="save-strip"><label><span>Test adı</span><input value={draftName} onChange={(event) => { setDraftName(event.target.value); setDirty(true); }} placeholder="örn. login-kritik-yol" /></label><Button onClick={saveScenario} loading={saving} disabled={!dirty}><Save size={16} /> Testi kaydet</Button></div> : null}
          />
          {running ? null : selected ? <ScenarioStepEditor action={action} setAction={setAction} draft={stepDraft} setDraft={setStepDraft} onAdd={addManualStep} dirty={dirty} /> : <aside className="preflight-panel">
            <span className="mini-label">Çalıştırma öncesi</span><h2>Motor durumu</h2>
            {[[Server, "Runner", "Jenkins / yerel motor"], [Activity, "Playwright", "Chromium projesi"], [Gauge, "Kanıt", "Screenshot + video"]].map(([Icon, title, text]) => <div className="preflight-row" key={title}><span><Icon aria-hidden="true" size={16} /></span><div><strong>{title}</strong><small>{text}</small></div><i aria-hidden="true" /></div>)}
            <div className="preflight-note">Yürütme sonucu yalnızca backend motorunun döndürdüğü nihai duruma göre gösterilir.</div>
          </aside>}
        </div>
      ) : (
        <div className="results-dashboard">
          <section className={`result-summary is-${result.status || "passed"}`}>
            <div className="result-summary__mark" aria-hidden="true">{result.status !== "passed" ? <XCircle aria-hidden="true" size={28} /> : <CheckCircle2 aria-hidden="true" size={28} />}</div>
            <div><span className="mini-label">Koşu tamamlandı · {result.runId?.slice?.(0, 12) || "son sonuç"}</span><h2>{result.status === "error" ? "Test çalıştırılamadı" : result.status === "failed" ? "Kalite kapısı geçilemedi" : "Tüm kritik adımlar geçti"}</h2>{result.status === "error" && result.error ? <p>{result.error}</p> : null}<p>{result.scenario || selected} · {date(result.finishedAt)}</p></div>
            <dl><div><dt>Süre</dt><dd>{formatDuration(new Date(result.finishedAt) - new Date(result.startedAt))}</dd></div><div><dt>Çalıştırıcı</dt><dd>{result.jenkinsBuildId ? `Jenkins #${result.jenkinsBuildId}` : "Yerel"}</dd></div><div><dt>Kanıt</dt><dd>{galleryItems.length || resultSteps.filter((item) => item.screenshot).length}</dd></div></dl>
            <div className="result-summary__actions"><Button size="sm" onClick={() => setShareRun(result)}><Send size={14} /> Slack’e gönder</Button>{result.jenkinsBuildUrl ? <a href={result.jenkinsBuildUrl} target="_blank" rel="noreferrer">Jenkins’te aç <ExternalLink aria-hidden="true" size={14} /></a> : null}</div>
          </section>
          <div className="results-columns"><TestResultManuel steps={resultSteps} onEvidence={showEvidence} /><RunEvidencePanel items={galleryItems} onOpen={(index) => setEvidence({ items: galleryItems, index })} onDismiss={() => { remember(null); setResult(null); setScreenshots([]); setVideos([]); setEvidence(null); setSteps((current) => current.map((step) => ({ ...step, status: "pending", error: undefined, durationMs: undefined, screenshot: undefined }))); }} /></div>
          <WebConsole logs={logs} steps={resultSteps} />
        </div>
      )}
      {running && !result ? <ExecutionBus scenario={selected} stepCount={steps.length} steps={steps} queue={queue} /> : null}
      {running && liveLogs.length > 0 ? <WebConsole logs={liveLogs} steps={steps} /> : null}
      <TestFailureWindow items={evidence?.items} index={evidence?.index || 0} onNavigate={(index) => setEvidence((current) => current ? { ...current, index } : current)} onClose={() => setEvidence(null)} />
      <ShareSlackModal run={shareRun} onClose={() => setShareRun(null)} />
    </div>
  );
}

function ScenarioStepEditor({ action, setAction, draft, setDraft, onAdd, dirty }) {
  const needsTarget = actionNeedsTarget(action);
  const needsValue = actionNeedsValue(action);
  const targetLabel = action === "Goto URL" ? "Hedef URL" : action === "Scroll" ? "Yön" : "Hedef / selector";
  return <aside className="scenario-edit-panel">
    <header><span className="mini-label">Senaryo düzenleme</span><h2>Manuel adım ekle</h2><p>Yeni adım hattın sonuna eklenir.</p></header>
    <form onSubmit={onAdd}>
      <label><span>Aksiyon</span><Select value={action} onValueChange={(next) => { setAction(next); setDraft(emptyStepDraft(next)); }} ariaLabel="Test aksiyonu" options={ACTIONS.map((item) => ({ value: item.id, label: `${item.label} — ${item.hint}` }))} /></label>
      {needsTarget ? <label><span>{targetLabel}</span>{action === "Scroll" ? <Select value={draft.selectedStep} onValueChange={(value) => setDraft((current) => ({ ...current, selectedStep: value }))} ariaLabel="Kaydırma yönü" options={[{ value: "down", label: "Aşağı" }, { value: "up", label: "Yukarı" }]} /> : <input value={draft.selectedStep} onChange={(event) => setDraft((current) => ({ ...current, selectedStep: event.target.value }))} placeholder={action === "Goto URL" ? "https://uygulama.test" : "#id, .class, [data-testid=login], text=Giriş, //button"} />}</label> : null}
      {needsValue ? <label><span>{action === "Wait For Timeout" ? "Süre (ms)" : action === "Wait For Load State" ? "Yüklenme durumu" : "Değer"}</span>{action === "Wait For Load State" ? <Select value={draft.value} onValueChange={(value) => setDraft((current) => ({ ...current, value }))} ariaLabel="Yüklenme durumu" options={["load", "domcontentloaded", "networkidle"]} /> : <input type={action === "Wait For Timeout" ? "number" : isSensitiveFillStep({ testButton: action, selectedStep: draft.selectedStep }) ? "password" : "text"} autoComplete={isSensitiveFillStep({ testButton: action, selectedStep: draft.selectedStep }) ? "new-password" : undefined} min={action === "Wait For Timeout" ? "0" : undefined} value={draft.value} onChange={(event) => setDraft((current) => ({ ...current, value: event.target.value }))} />}</label> : null}
      <Button type="submit" size="sm"><CirclePlus size={15} /> Adımı ekle</Button>
    </form>
    <div className={`scenario-edit-panel__state ${dirty ? "is-dirty" : ""}`}><i />{dirty ? "Kaydedilmemiş değişiklik var" : "Senaryo güncel"}</div>
  </aside>;
}
