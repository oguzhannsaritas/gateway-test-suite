import { useUiPreferences } from "../ui/ui-preferences";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, ChevronDown, CircleDashed, FilePenLine, Github, ListChecks, PlayCircle, Save, Search, Slack } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { getConnections, getGitHubBranches, getTestScenario, getTests, saveTestAutomation } from "../../lib/api";
import { getErrorMessage } from "../../lib/utils";
import { useAuth } from "../account/auth-context";
import { EMPTY_AUTOMATION, GitHubTrigger, automationDraft, automationProblem, automationSavedMessage } from "../automation/github-trigger";
import { NotifyButton, NotifySettings } from "../automation/notify-settings";

/** Saved tests with their automation: which branches re-run them and what goes to Slack. */
export default function TestsPage() {
  const { date } = useUiPreferences();
  const { canWrite } = useAuth();
  const [tests, setTests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [connections, setConnections] = useState(null);
  const [branches, setBranches] = useState([]);
  const [openName, setOpenName] = useState(null);
  const [draft, setDraft] = useState(EMPTY_AUTOMATION);
  const [draftStatus, setDraftStatus] = useState("loading");
  const draftRequest = useRef(0);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, nextConnections] = await Promise.all([getTests(), getConnections()]);
      setTests(list);
      setConnections(nextConnections);
      if (nextConnections.github.connected) {
        getGitHubBranches().then((result) => setBranches(result.branches)).catch((error) => toast.error(getErrorMessage(error, "GitHub dalları okunamadı.")));
      }
    } catch (error) { toast.error(getErrorMessage(error, "Testler yüklenemedi.")); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr");
    return tests.filter((test) => !needle || test.name.toLocaleLowerCase("tr").includes(needle));
  }, [tests, query]);

  const toggle = async (name) => {
    // A late answer for a test that is no longer open is dropped, so Save can
    // never write one test's settings onto another.
    const ticket = ++draftRequest.current;
    if (openName === name) return setOpenName(null);
    setOpenName(name);
    setDraft(EMPTY_AUTOMATION);
    setDraftStatus("loading");
    try {
      const scenario = await getTestScenario(name);
      if (ticket !== draftRequest.current) return undefined;
      setDraft(automationDraft(scenario.automation));
      setDraftStatus("ready");
    } catch (error) {
      if (ticket !== draftRequest.current) return undefined;
      setDraftStatus("error");
      toast.error(getErrorMessage(error, "Test ayarları okunamadı."));
    }
    return undefined;
  };

  const save = async (name) => {
    const problem = automationProblem(draft);
    if (problem) return toast.error(problem);
    setSaving(true);
    try {
      await saveTestAutomation(name, draft);
      setTests((current) => current.map((test) => test.name === name ? { ...test, automated: draft.branches.length > 0 } : test));
      toast.success(automationSavedMessage(name, draft));
    } catch (error) { toast.error(getErrorMessage(error, "Otomasyon ayarı kaydedilemedi.")); }
    finally { setSaving(false); }
    return undefined;
  };
  const saveNotify = (name, notify) => setTests((current) => current.map((test) => (test.name === name ? { ...test, notify } : test)));

  const github = connections?.github;
  const slack = connections?.slack;

  return (
    <div className="tests-page">
      <section className="tests-intro page-heading">
        <h2>Kayıtlı testler</h2>
        <p>Her test için GitHub’da ne olunca kendiliğinden çalışacağını ve sonucun kime haber verileceğini seç.</p>
      </section>

      <section className="tests-card">
        <header className="tests-toolbar">
          <label className="media-archive-search"><Search aria-hidden="true" size={16} /><span className="sr-only">Test ara</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Test adı ara" /></label>
          <span className={`connection-state${github?.connected ? " is-on" : ""}`}><Github aria-hidden="true" size={14} /> {github?.connected ? github.repository : "GitHub bağlı değil"}</span>
          <span className={`connection-state${slack?.connected ? " is-on" : ""}`}><Slack aria-hidden="true" size={14} /> {slack?.connected ? (slack.channelName ? `#${slack.channelName}` : slack.channelId) : "Slack bağlı değil"}</span>
        </header>

        {loading ? <div className="media-archive-empty"><CircleDashed className="spin" aria-hidden="true" size={26} /><strong>Testler yükleniyor</strong></div> : null}
        {!loading && !filtered.length ? <div className="media-archive-empty"><ListChecks aria-hidden="true" size={28} /><strong>{tests.length ? "Aramayla eşleşen test yok" : "Henüz kayıtlı test yok"}</strong><span>{tests.length ? "Arama metnini değiştir." : "Manuel test ya da tarayıcı kaydıyla ilk testini oluştur."}</span></div> : null}

        {filtered.length ? <div className="tests-columns tests-columns--scenarios" aria-hidden="true"><span>Test</span><span>Tetikleyici</span><span>İşlemler</span></div> : null}
        <ul className="tests-list tests-list--scenarios">
          {filtered.map((test) => {
            const open = openName === test.name;
            return (
              <li key={test.name} className={open ? "is-open" : ""}>
                <div className="tests-row">
                  <button type="button" className="tests-row__main" aria-expanded={open} onClick={() => toggle(test.name)}>
                    <ChevronDown aria-hidden="true" size={16} />
                    <span><strong translate="no">{test.name}</strong><small>{test.createdBy === "recorder" ? "Tarayıcı kaydı" : "Manuel"} · {date(test.updatedAt, { year: "numeric" })}</small></span>
                  </button>
                  <span className={`role-badge${test.automated ? " is-admin" : ""}`}><CalendarClock aria-hidden="true" size={12} /> {test.automated ? "Otomatik" : "Elle çalıştırılır"}</span>
                  <div className="tests-row__actions">
                    <Link className="button button--ghost button--sm" to={`/edit-test?name=${encodeURIComponent(test.name)}`}><span><FilePenLine aria-hidden="true" size={14} /> Düzenle</span></Link>
                    <NotifyButton test={test} slackConnected={Boolean(slack?.connected)} canWrite={canWrite} onSaved={(notify) => saveNotify(test.name, notify)} />
                    <Link className="button button--soft button--sm" to="/run"><span><PlayCircle aria-hidden="true" size={14} /> Çalıştır</span></Link>
                  </div>
                </div>

                {open ? (
                  <div className="tests-settings">
                    <GitHubTrigger value={draft} onChange={setDraft} github={github} branches={branches} canWrite={canWrite && draftStatus === "ready"} />
                    {canWrite ? <Button size="sm" variant="soft" loading={saving} disabled={draftStatus !== "ready" || !github?.connected} onClick={() => save(test.name)}><Save size={14} /> Tetikleyiciyi kaydet</Button> : <p className="account-hint">Bu çalışma alanında ziyaretçisin; ayarları yalnızca görüntüleyebilirsin.</p>}
                    <NotifySettings test={test} slack={slack} canWrite={canWrite} onSaved={(notify) => saveNotify(test.name, notify)} browser />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
