import BackendSchedule from "./backend-schedule";
import { scriptLanguage } from "../../../shared/script-languages.js";
import { useUiPreferences } from "../ui/ui-preferences";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, CircleDashed, FilePenLine, GitBranch, Play, Plus, Save, Search, ServerCog, Slack, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import InfoTip from "../ui/info-tip";
import * as api from "../../lib/api";
import { formatDuration, getErrorMessage } from "../../lib/utils";
import { useAuth } from "../account/auth-context";
import ShareSlackModal from "../account/share-slack-modal";
import { ResultList, StatusPill } from "./request-result";

const EMPTY_AUTOMATION = { branches: [], slack: { enabled: false, logs: false, screenshots: false, videos: false } };

/** The backend team's saved API tests: run them and automate them. */
export default function BackendTestsPage() {
  const { date, t } = useUiPreferences();
  const { canWrite } = useAuth();
  const [tests, setTests] = useState([]);
  const [environments, setEnvironments] = useState([]);
  const [connections, setConnections] = useState(null);
  const [branches, setBranches] = useState([]);
  const [lastRuns, setLastRuns] = useState({});
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [openName, setOpenName] = useState(null);
  const [automation, setAutomation] = useState(EMPTY_AUTOMATION);
  // "loading" | "ready" | "error": saving is only allowed once this test's own settings arrived.
  const [automationStatus, setAutomationStatus] = useState("loading");
  const automationRequest = useRef(0);
  const [envChoice, setEnvChoice] = useState({});
  const [running, setRunning] = useState({});
  const [liveRuns, setLiveRuns] = useState({});
  const [results, setResults] = useState({});
  const [saving, setSaving] = useState(false);
  const [shareRun, setShareRun] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, environmentList, nextConnections, runs] = await Promise.all([
        api.getBackendTests(), api.getEnvironments(), api.getConnections(), api.getLastTests(500),
      ]);
      setTests(list);
      setEnvironments(environmentList);
      setConnections(nextConnections);
      const latest = {};
      for (const run of runs) if (run.type === "backend" && !latest[run.scenario]) latest[run.scenario] = run;
      setLastRuns(latest);
      if (nextConnections.github?.connected) api.getGitHubBranches().then((result) => setBranches(result.branches)).catch(() => {});
    } catch (error) { toast.error(getErrorMessage(error, "Backend testleri yüklenemedi.")); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    let active = true;
    let timer;
    const observed = new Map();
    const poll = async () => {
      try {
        const rows = await api.getActiveBackendRuns();
        if (!active) return;
        const current = Object.fromEntries(rows.map((row) => [row.name, row]));
        for (const row of rows) observed.set(row.runId, row.name);
        setLiveRuns(current);
        for (const [id, name] of observed) {
          if (current[name]?.runId === id) continue;
          try {
            const finished = await api.getRun(id);
            if (!active) return;
            setLastRuns((last) => last[name]?.startedAt > finished.startedAt ? last : { ...last, [name]: finished });
            setResults((last) => last[name]?.startedAt > finished.startedAt ? last : { ...last, [name]: finished });
          } catch (error) {
            if (error.response?.status !== 404) throw error;
            const snapshot = await api.getActiveRun(name);
            if (!active) return;
            if (snapshot.runId === id && snapshot.error) toast.error(snapshot.error);
          }
          observed.delete(id);
        }
      } catch { /* Keep following after a temporary API outage. */ }
      if (active) timer = window.setTimeout(poll, 1000);
    };
    void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, []);

  const environmentOptions = useMemo(() => [{ value: "", label: "Ortam yok" }, ...environments.map((item) => ({ value: item.id, label: item.production ? `${item.name} · ${t("canlı")}` : item.name, translate: false }))], [environments, t]);
  const needle = query.trim().toLocaleLowerCase("tr");
  const filteredTests = tests.filter((test) => !needle || [test.name, test.description].join(" ").toLocaleLowerCase("tr").includes(needle));

  // Each panel shows the settings of its own test; a late answer for a test
  // that is no longer open is dropped, so Save can never write them elsewhere.
  const loadAutomation = async (name) => {
    const ticket = ++automationRequest.current;
    setAutomation(EMPTY_AUTOMATION);
    setAutomationStatus("loading");
    try {
      const scenario = await api.getTestScenario(name);
      if (ticket !== automationRequest.current) return;
      setAutomation({ branches: scenario.automation?.branches || [], slack: { ...EMPTY_AUTOMATION.slack, ...(scenario.automation?.slack || {}) } });
      setAutomationStatus("ready");
    } catch (error) {
      if (ticket !== automationRequest.current) return;
      setAutomationStatus("error");
      toast.error(getErrorMessage(error, "Test ayarları okunamadı."));
    }
  };

  const toggle = async (name) => {
    if (openName === name) {
      automationRequest.current += 1;
      return setOpenName(null);
    }
    setOpenName(name);
    await loadAutomation(name);
    return undefined;
  };

  const run = async (test) => {
    // No choice yet means the test's saved default; "Ortam yok" ("") means none.
    const choice = envChoice[test.name];
    const effective = choice === undefined ? test.environment : choice;
    const target = effective ? environments.find((item) => item.id === effective) : null;
    if (target?.production && !window.confirm(t(`"${test.name}" canlı ortamda (${target.name}) çalışacak. Bu test gerçek veriyi değiştirmiyor ve mesaj göndermiyorsa devam et.`))) return;
    setRunning((current) => ({ ...current, [test.name]: true }));
    if (openName !== test.name) {
      setOpenName(test.name);
      void loadAutomation(test.name);
    }
    try {
      const result = await api.runBackendTest(test.name, choice);
      setResults((current) => ({ ...current, [test.name]: result }));
      setLastRuns((current) => ({ ...current, [test.name]: result }));
      if (result.status === "passed") toast.success(`${test.name} geçti.`);
      else toast.error(`${test.name} başarısız.`);
    } catch (error) { toast.error(getErrorMessage(error, "Test çalıştırılamadı.")); }
    finally { setRunning((current) => ({ ...current, [test.name]: false })); }
  };

  const remove = async (test) => {
    if (!window.confirm(t(`"${test.name}" testi silinsin mi? Geçmiş koşuları arşivde kalır.`))) return;
    try {
      await api.deleteTest(test.name);
      setTests((current) => current.filter((item) => item.name !== test.name));
      toast.success("Test silindi.");
    } catch (error) { toast.error(getErrorMessage(error, "Test silinemedi.")); }
  };

  const saveAutomation = async (name) => {
    setSaving(true);
    try {
      await api.saveTestAutomation(name, automation);
      setTests((current) => current.map((test) => (test.name === name ? { ...test, automated: automation.branches.length > 0 } : test)));
      toast.success(automation.branches.length ? `${name}, ${automation.branches.join(", ")} güncellendiğinde kendiliğinden çalışacak.` : `${name} için otomatik çalıştırma kapatıldı.`);
    } catch (error) { toast.error(getErrorMessage(error, "Otomasyon ayarı kaydedilemedi.")); }
    finally { setSaving(false); }
  };

  const github = connections?.github;
  const slack = connections?.slack;
  const branchOptions = [...new Set([...branches, ...automation.branches])];

  return (
    <div className="be-page">
      <section className="tests-intro page-heading">
        <h2>Backend testleri</h2>
        <p>Kendi endpoint’in için testi kodla yaz ya da istek zinciriyle kur; develop güncellendiğinde kendiliğinden koşsun. Tarayıcı gerekmez; her koşu sonuç arşivine ve istersen Slack’e düşer.</p>
      </section>

      <section className="tests-card">
        <header className="tests-toolbar">
          <label className="media-archive-search"><Search aria-hidden="true" size={16} /><span className="sr-only">Ara</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ad ya da açıklama ara" /></label>
          <Link className="button button--ghost button--sm" to="/backend/environments"><span><ServerCog aria-hidden="true" size={14} /> Ortamlar</span></Link>
          {canWrite ? <Link className="button button--primary button--sm" to="/backend/edit"><span><Plus aria-hidden="true" size={14} /> Yeni test</span></Link> : null}
        </header>

        {loading ? <div className="media-archive-empty"><CircleDashed className="spin" aria-hidden="true" size={26} /><strong>Yükleniyor</strong></div> : null}

        {!loading ? (
          <>
            {!filteredTests.length ? (
              <div className="media-archive-empty">
                <ServerCog aria-hidden="true" size={28} />
                <strong>{tests.length ? "Aramayla eşleşen test yok" : "Henüz backend testi yok"}</strong>
                <span>{tests.length ? "Arama metnini değiştir." : "Yeni test ile başla: script yaz ya da istek zinciri kur."}</span>
              </div>
            ) : null}
            {filteredTests.length ? <div className="tests-columns tests-columns--backend" aria-hidden="true"><span>Test</span><span>Son koşu</span><span>Ortam</span><span>İşlemler</span></div> : null}
            <ul className="tests-list tests-list--backend">
              {filteredTests.map((test) => {
                const open = openName === test.name;
                const last = lastRuns[test.name];
                const result = results[test.name];
                const live = liveRuns[test.name];
                const busy = Boolean(running[test.name] || live);
                const step = live?.stepStatuses.indexOf("running") ?? -1;
                return (
                  <li key={test.name} className={open ? "is-open" : ""}>
                    <div className="tests-row be-row">
                      <button type="button" className="tests-row__main" aria-expanded={open} onClick={() => toggle(test.name)}>
                        <ChevronDown aria-hidden="true" size={16} />
                        <span>
                          <strong translate="no">{test.name}</strong>
                          <small>{test.mode === "script" ? `Script · ${scriptLanguage(test.language)?.label || "JavaScript"}` : `İstek zinciri · ${test.requestCount} istek · ${test.assertionCount} doğrulama`}{test.updatedByUser ? ` · @${test.updatedByUser}` : ""}</small>
                          {test.schedule?.enabled ? <small className="tests-row__automation">{test.schedule.intervalHours} saatte bir</small> : null}
                          {test.automated ? <small className="tests-row__automation"><GitBranch aria-hidden="true" size={12} /> Otomatik</small> : null}
                        </span>
                      </button>
                      {busy ? <span><StatusPill status="running" /> {live?.phase === "queued" ? t("Sırada") : step >= 0 ? `${step + 1}/${live.stepStatuses.length}` : ""}</span> : last ? <span className="be-last" title={`Son koşu: ${date(last.startedAt)}`}><StatusPill status={last.status} /></span> : <span className="be-muted">Koşmadı</span>}
                      <div className="be-row__env" title="Bu koşunun hangi ortamda çalışacağını seç. Testin kayıtlı varsayılanını değiştirmez."><Select value={envChoice[test.name] ?? test.environment ?? ""} onValueChange={(value) => setEnvChoice((current) => ({ ...current, [test.name]: value }))} options={environmentOptions} ariaLabel={`${test.name} ortamı`} /></div>
                      <div className="tests-row__actions">
                        <Link className="button button--ghost button--sm" to={`/backend/edit?name=${encodeURIComponent(test.name)}`}><span><FilePenLine aria-hidden="true" size={14} /> Düzenle</span></Link>
                        {canWrite ? <Button size="sm" variant="soft" loading={busy} onClick={() => run(test)}><Play size={14} /> Çalıştır</Button> : null}
                      </div>
                    </div>

                    {open ? (
                      <div className="tests-settings be-detail">
                        {test.description ? <p className="be-description" translate="no">{test.description}</p> : null}

                        {busy ? <p className="be-muted"><CircleDashed aria-hidden="true" className="spin" size={14} /> {live?.phase === "queued" ? t("Sırada bekliyor") : step >= 0 ? `${step + 1} / ${live.stepStatuses.length} · ${t("Çalışıyor")}` : t("Runner yanıtı bekleniyor")}</p> : null}
                        {!busy && (result || last) ? (
                          <div className="be-run">
                            <div className="be-section-head">
                              <strong>{result ? "Bu koşu" : "Son koşu"} <small>{date((result || last).startedAt, { second: "2-digit" })} · {formatDuration(new Date((result || last).finishedAt) - new Date((result || last).startedAt))}{(result || last).environment?.name ? ` · ${(result || last).environment.name}` : ""}{(result || last).trigger?.type === "schedule" ? ` · Schedule · ${(result || last).trigger.intervalHours} saatte bir` : ""}{(result || last).trigger?.type === "github" ? ` · ${(result || last).trigger.branch}@${String((result || last).trigger.sha).slice(0, 7)}` : ""}</small></strong>
                              <Button size="sm" variant="ghost" onClick={() => setShareRun(result || last)}><Slack size={14} /> Slack’e gönder</Button>
                            </div>
                            <ResultList steps={(result || last).steps} />
                          </div>
                        ) : null}

                        <BackendSchedule key={test.name} test={test} canWrite={canWrite} onSaved={(schedule) => setTests((current) => current.map((item) => item.name === test.name ? { ...item, schedule } : item))} />

                        <fieldset>
                          <legend><GitBranch aria-hidden="true" size={14} /> Otomatik çalıştırma · tetikleyici dallar <InfoTip title="Ne zaman çalışır?"><span>Seçtiğin dala yeni commit geldiğinde (ör. PR <b>develop</b>’a merge edildiğinde) bu test kendiliğinden koşar. Depo yaklaşık dakikada bir yoklanır. Tetikleyici dalın güncellenmesidir, dağıtımın bitmesi değil: dağıtım uzun sürüyorsa ilk isteğe sağlık kontrolü koyup <b>deneme sayısını</b> artırarak yeni sürümü bekletebilirsin.</span></InfoTip></legend>
                          {github?.connected ? (
                            branchOptions.length ? (
                              <div className="tests-options">
                                {branchOptions.map((branch) => <label key={branch}><input type="checkbox" disabled={!canWrite} checked={automation.branches.includes(branch)} onChange={() => setAutomation((current) => ({ ...current, branches: current.branches.includes(branch) ? current.branches.filter((item) => item !== branch) : [...current.branches, branch] }))} /><span>{branch}</span></label>)}
                              </div>
                            ) : <p className="account-hint">Depoda dal bulunamadı.</p>
                          ) : <p className="account-hint">Dalları seçebilmek için <Link className="text-link" to="/connections">Bağlantılar</Link> sekmesinden backend deposunu (ör. <code>connexease/connexease-gateway-core-service</code>) bağla.</p>}
                          {github?.connected ? <p className="account-hint">İzlenen depo: <b>{github.repository}</b></p> : null}
                        </fieldset>

                        <fieldset>
                          <legend><Slack aria-hidden="true" size={14} /> Slack · otomatik koşu bitince <InfoTip title="Slack bildirimi"><span>Dal güncellenip test kendiliğinden koştuğunda sonucu bağlı Slack kanalına gönderir. Özet her zaman gider; log seçilirse doğrulama satırları dosya olarak eklenir. Elle çalıştırdığın koşuyu “Slack’e gönder” düğmesiyle paylaşırsın.</span></InfoTip></legend>
                          {slack?.connected ? (
                            <>
                              <label className="tests-switch"><input type="checkbox" disabled={!canWrite} checked={automation.slack.enabled} onChange={(event) => setAutomation((current) => ({ ...current, slack: { ...current.slack, enabled: event.target.checked } }))} /><span>Sonucu Slack’e gönder</span></label>
                              <div className={`tests-options${automation.slack.enabled ? "" : " is-disabled"}`}>
                                <label><input type="checkbox" disabled={!canWrite || !automation.slack.enabled} checked={automation.slack.logs} onChange={(event) => setAutomation((current) => ({ ...current, slack: { ...current.slack, logs: event.target.checked } }))} /><span>Doğrulama logunu ekle</span></label>
                              </div>
                            </>
                          ) : <p className="account-hint">Slack’e göndermek için <Link className="text-link" to="/connections">Bağlantılar</Link> sekmesinden kanalını bağla.</p>}
                        </fieldset>

                        {canWrite ? (
                          <div className="be-actions">
                            <Button loading={saving} disabled={automationStatus !== "ready"} title={automationStatus === "error" ? "Bu testin ayarları okunamadı; sayfayı yenileyip tekrar dene." : undefined} onClick={() => saveAutomation(test.name)}><Save size={15} /> Otomasyonu kaydet</Button>
                            <Button variant="ghost" onClick={() => remove(test)}><Trash2 size={14} /> Testi sil</Button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}

      </section>
      <ShareSlackModal run={shareRun} onClose={() => setShareRun(null)} />
    </div>
  );
}
