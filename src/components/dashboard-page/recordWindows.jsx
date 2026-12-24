import { useCallback, useEffect, useRef, useState } from "react";
import { Circle, Pause, Play, RadioTower, Save, Square, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { useUiPreferences } from "../ui/ui-preferences";
import { createId, getErrorMessage } from "../../lib/utils";
import { pauseRecording, removeLiveStep, resumeRecording, saveTest, startRecording, stopRecording, getRecorder } from "../../lib/api";
import TestPanel from "./testPanel";
import RecordStepComposer from "./recordStepComposer";
import RecorderScreen from "./recorder-screen";

import { normalizeLiveStep, recordedE2EStep } from "../../lib/recorded-steps";
import { applyStepPatch, mergeRecordedStep } from "../../lib/step-editing";

export default function RecordWindows() {
  const { language, resolvedTheme } = useUiPreferences();
  const [url, setUrl] = useState("https://example.com");
  const [name, setName] = useState("");
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [inPanel, setInPanel] = useState(false);
  const [allowed, setAllowed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState([]);
  const requestRef = useRef(0);
  const recordingRef = useRef(false);
  const mountedRef = useRef(true);
  const actionsRef = useRef(null);
  const ignoredRecordedIdsRef = useRef(new Set());
  const editedStepsRef = useRef(new Map());

  const applyLiveSteps = useCallback((live = []) => {
    if (!live.length) return;
    const incoming = live.map(normalizeLiveStep).sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
    setSteps((current) => {
      const next = [...current];
      const positions = new Map(next.map((step, index) => [step.id, index]));
      incoming.forEach((step) => {
        if (ignoredRecordedIdsRef.current.has(step.id)) return;
        const position = positions.get(step.id);
        if (position === undefined) {
          positions.set(step.id, next.length);
          next.push(mergeRecordedStep({}, step, editedStepsRef.current.get(step.id)));
        } else if (next[position].planKind === "e2e") {
          next[position] = mergeRecordedStep(next[position], step, editedStepsRef.current.get(step.id));
        }
      });
      return next;
    });
  }, []);

  const poll = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const recorder = await getRecorder();
      if (request !== requestRef.current || !mountedRef.current) return;
      const running = Boolean(recorder.running);
      if (recordingRef.current && !running) toast.info("Kayıt tarayıcısı kapandı; kayıt durduruldu.");
      recordingRef.current = running;
      setRecording(running);
      setPaused(running && Boolean(recorder.paused));
      setInPanel(running && recorder.view === "panel");
      setAllowed(recorder.allowed !== false);
      applyLiveSteps(recorder.steps);
    } catch {
      // A transient poll failure should not clear steps already captured.
    }
  }, [applyLiveSteps]);

  useEffect(() => {
    mountedRef.current = true;
    void poll();
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
      if (recordingRef.current) {
        recordingRef.current = false;
        void stopRecording().catch(() => {});
      }
    };
  }, [poll]);

  useEffect(() => {
    if (!recording || busy) return undefined;
    let active = true;
    // Shown in the panel, the browser itself reports every change; this is only the safety net.
    const pause = inPanel ? 5_000 : 350;
    let timer = window.setTimeout(tick, pause);
    async function tick() {
      await poll();
      if (active) timer = window.setTimeout(tick, pause);
    }
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [recording, busy, inPanel, poll]);

  // The browser opens below the controls: bring it into view and keep pause and stop next to it.
  useEffect(() => {
    if (recording && inPanel) actionsRef.current?.scrollIntoView({ block: "start" });
  }, [recording, inPanel]);

  const start = async () => {
    requestRef.current += 1;
    setBusy(true);
    try {
      const started = await startRecording(url.trim(), { language, theme: resolvedTheme });
      if (!mountedRef.current) {
        void stopRecording().catch(() => {});
        return;
      }
      setSteps((current) => current.filter((step) => !String(step.id).startsWith("recorded-")));
      ignoredRecordedIdsRef.current.clear();
      editedStepsRef.current.clear();
      recordingRef.current = true;
      setRecording(true);
      setInPanel(started.view === "panel");
      setPaused(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Recorder başlatılamadı. Backend ve Playwright motorunu kontrol et."));
    } finally { setBusy(false); }
  };

  const stop = async () => {
    requestRef.current += 1;
    setBusy(true);
    recordingRef.current = false;
    try {
      const result = await stopRecording();
      applyLiveSteps(result.steps);
      setRecording(false);
      setPaused(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Recorder durdurma sinyali alınamadı."));
      await poll();
    } finally { setBusy(false); }
  };

  const pause = async () => {
    requestRef.current += 1;
    setBusy(true);
    try {
      await pauseRecording();
      await poll();
    } catch (error) {
      toast.error(getErrorMessage(error, "Kayıt duraklatılamadı."));
    } finally { setBusy(false); }
  };

  const resume = async () => {
    requestRef.current += 1;
    setBusy(true);
    try {
      await resumeRecording();
      await poll();
    } catch (error) {
      toast.error(getErrorMessage(error, "Kayıt devam ettirilemedi."));
    } finally { setBusy(false); }
  };

  const remove = async (id) => {
    if (recording && !paused) return;
    setSteps((current) => current.filter((step) => step.id !== id));
    if (String(id).startsWith("recorded-")) ignoredRecordedIdsRef.current.add(id);
    if (!String(id).startsWith("recorded-")) return;
    try { await removeLiveStep(id); } catch { toast.info("Adım yalnızca bu görünümden kaldırıldı."); }
  };

  const updateStep = (id, patch) => {
    editedStepsRef.current.set(id, { ...editedStepsRef.current.get(id), ...patch });
    setSteps((current) => current.map((step) => step.id === id ? applyStepPatch(step, patch) : step));
  };

  const move = (from, to) => setSteps((current) => {
    if (to < 0 || to >= current.length) return current;
    const next = [...current];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    return next;
  });

  const clearAll = async () => {
    const recordedIds = steps.map((step) => step.id).filter((id) => String(id).startsWith("recorded-"));
    setSteps([]);
    recordedIds.forEach((id) => ignoredRecordedIdsRef.current.add(id));
    const removals = await Promise.allSettled(recordedIds.map((id) => removeLiveStep(id)));
    if (removals.some((result) => result.status === "rejected")) toast.info("Bazı adımlar yalnızca bu görünümden kaldırıldı.");
  };

  const save = async () => {
    if (!name.trim()) return toast.error("Kaydı adlandırmadan kaydedemezsin.");
    if (!steps.length) return toast.error("Kaydedilecek bir tarayıcı aksiyonu yok.");
    setBusy(true);
    try {
      const flow = steps.map((step) => {
        if (step.planKind === "api") return { id: step.id, kind: "api", request: step.request };
        if (step.planKind === "api-observe") return { id: step.id, kind: "api-observe", observation: step.observation };
        if (step.planKind === "system") return { id: step.id, kind: "system", check: step.check };
        if (step.planKind === "speed" || step.planKind === "stress") return { id: step.id, kind: step.planKind, config: step.config };
        return { id: step.id, kind: "e2e", step: recordedE2EStep(step) };
      });
      await saveTest({ name: name.trim(), type: "mixed", createdBy: "recorder", baseUrl: url, flow });
      toast.success("Tarayıcı kaydı test senaryosuna dönüştürüldü.");
      setName("");
    } catch (error) { toast.error(getErrorMessage(error, "Kayıt kaydedilemedi.")); }
    finally { setBusy(false); }
  };

  const loadDemo = () => {
    setSteps([
      { id: createId(), testButton: "Goto URL", selectedStep: "https://shop.example.com", value: "", status: "pending" },
      { id: createId(), testButton: "Click Button", selectedStep: "//*[@data-testid='account-menu']", value: "", status: "pending" },
      { id: createId(), testButton: "Fill Button", selectedStep: "//*[@id='email']", value: "qa@team.test", status: "pending" },
    ]);
    toast.info("Örnek kayıt çalışma alanına yüklendi.");
  };

  const addManualStep = (step) => {
    setSteps((current) => [...current, step]);
  };

  const canEdit = !recording || paused;

  return (
    <div className="record-page">
      <header className="page-heading">
        <h2>Tarayıcı kaydı</h2>
        <p>Chromium’da yaptığın gezinme, tıklama ve form doldurma işlemleri test adımlarına eklenir.</p>
      </header>
      <section className={`recorder-deck ${recording ? "is-recording" : ""} ${paused ? "is-paused" : ""}`}>
        <div className="recorder-deck__copy">
          <label className="recorder-url"><span>Başlangıç adresi</span><input value={url} onChange={(event) => setUrl(event.target.value)} disabled={recording} /></label>
          <div className="recorder-actions" ref={actionsRef}>
            {!recording ? (
              <Button onClick={start} loading={busy} disabled={!allowed}><Circle size={13} fill="currentColor" /> Kaydı başlat</Button>
            ) : (
              <>
                {paused ? <Button onClick={resume} loading={busy}><Play size={14} fill="currentColor" /> Kayıt işlemine devam et</Button> : <Button variant="ghost-light" onClick={pause} loading={busy}><Pause size={14} fill="currentColor" /> Kaydı duraklat</Button>}
                <Button variant="danger" onClick={stop} loading={busy}><Square size={13} fill="currentColor" /> Kaydı bitir</Button>
              </>
            )}
            <Button variant="ghost-light" onClick={loadDemo} disabled={recording}><Wand2 size={15} /> Örnek yükle</Button>
          </div>
          {allowed ? null : <p className="account-hint" role="status">Panele başka bir bilgisayardan bağlısın. Buradan kayıt yapabilmen için sistem yöneticisinin Hesap yönetimi sayfasında sana “Uzaktan kayıt” izni vermesi gerekiyor.</p>}
        </div>
        <div className="recorder-viewfinder" aria-live="polite">
          <RadioTower aria-hidden="true" size={20} />
          <strong>{paused ? "Kayıt duraklatıldı" : recording ? "Kayıt sürüyor" : "Kayıt bekliyor"}</strong>
          {recording ? <span>{paused ? "Tarayıcı açık. Adımları düzenleyebilirsin." : "Yeni adımlar anlık olarak ekleniyor."}</span> : null}
        </div>
      </section>

      {recording && inPanel ? <RecorderScreen onChanged={poll} /> : null}

      <div className="record-workspace has-composer">
        <RecordStepComposer disabled={!canEdit} hasBrowserStep={steps.some((step) => step.planKind === "e2e")} onAdd={addManualStep} />
        <TestPanel
          steps={steps}
          title={paused ? "Duraklatılmış kayıt hattı" : recording ? "Canlı kayıt hattı" : "Yakalanan adımlar"}
          subtitle={paused ? "Adım ekleyebilir, silebilir veya sıralayabilirsin; devam edince yeni kayıtlar sona eklenir." : recording ? "Tarayıcıdaki yeni aksiyonlar otomatik ekleniyor." : "Kaydı başlat veya manuel adım ekle."}
          onRemove={canEdit ? remove : undefined}
          onMove={canEdit ? move : undefined}
          onUpdate={canEdit ? updateStep : undefined}
          onClear={clearAll}
          clearDisabled={!canEdit}
          draggable={canEdit}
          emptyTitle="Kayıt kanalı sessiz"
          emptyText="Kaydı başlatınca ilk navigasyon burada görünecek."
          footer={<div className="save-strip"><label><span>Senaryo adı</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="örn. kayit-login-akisi" /></label><Button onClick={save} loading={busy} disabled={recording}><Save size={16} /> Kaydı kaydet</Button></div>}
        />
      </div>
    </div>
  );
}
