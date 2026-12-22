import { useUiPreferences } from "../ui/ui-preferences";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, ChevronDown, CircleDashed, FilePenLine, GitBranch, Github, ListChecks, PlayCircle, Save, Search, Slack } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import InfoTip from "../ui/info-tip";
import { getConnections, getGitHubBranches, getTestScenario, getTests, saveTestAutomation } from "../../lib/api";
import { getErrorMessage } from "../../lib/utils";
import { useAuth } from "../account/auth-context";

const SLACK_CONTENT = [
  { key: "screenshots", label: "Ekran görüntüsü" },
  { key: "videos", label: "Video kaydı" },
  { key: "logs", label: "Log" },
];
const EMPTY = { branches: [], slack: { enabled: false, logs: false, screenshots: false, videos: false } };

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
  const [draft, setDraft] = useState(EMPTY);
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
    setDraft(EMPTY);
    setDraftStatus("loading");
    try {
      const scenario = await getTestScenario(name);
      if (ticket !== draftRequest.current) return undefined;
      setDraft({ branches: scenario.automation?.branches || [], slack: { ...EMPTY.slack, ...(scenario.automation?.slack || {}) } });
      setDraftStatus("ready");
    } catch (error) {
      if (ticket !== draftRequest.current) return undefined;
      setDraftStatus("error");
      toast.error(getErrorMessage(error, "Test ayarları okunamadı."));
    }
    return undefined;
  };

  const toggleBranch = (branch) => setDraft((current) => ({
    ...current,
    branches: current.branches.includes(branch) ? current.branches.filter((item) => item !== branch) : [...current.branches, branch],
  }));
  const setSlack = (key, value) => setDraft((current) => ({ ...current, slack: { ...current.slack, [key]: value } }));

  const save = async (name) => {
    setSaving(true);
    try {
      await saveTestAutomation(name, draft);
      setTests((current) => current.map((test) => test.name === name ? { ...test, automated: draft.branches.length > 0 } : test));
      toast.success(draft.branches.length ? `${name} artık ${draft.branches.join(", ")} güncellendiğinde otomatik çalışacak.` : `${name} için otomatik çalıştırma kapatıldı.`);
    } catch (error) { toast.error(getErrorMessage(error, "Otomasyon ayarı kaydedilemedi.")); }
    finally { setSaving(false); }
  };

  const github = connections?.github;
  const slack = connections?.slack;
  // Branches saved earlier stay selectable even if they no longer exist in the repository.
  const branchOptions = [...new Set([...branches, ...draft.branches])];

  return (
    <div className="tests-page">
      <section className="tests-intro page-heading">
        <h2>Kayıtlı testler</h2>
        <p>Her test için hangi dal güncellendiğinde çalışacağını ve sonucun Slack’e hangi içerikle gideceğini seç.</p>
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
                    <Link className="button button--soft button--sm" to="/run"><span><PlayCircle aria-hidden="true" size={14} /> Çalıştır</span></Link>
                  </div>
                </div>

                {open ? (
                  <div className="tests-settings">
                    <fieldset>
                      <legend><GitBranch aria-hidden="true" size={14} /> Schedule · tetikleyici dallar <InfoTip title="Schedule nasıl çalışır?"><span>Seçtiğin dala yeni bir commit geldiğinde (ör. deploy için <b>master</b> ya da staging için <b>develop</b> güncellendiğinde) bu test kendiliğinden çalışır. İki dalı birden seçebilirsin. Depo yaklaşık dakikada bir kontrol edilir.</span></InfoTip></legend>
                      {github?.connected ? (
                        branchOptions.length ? (
                          <div className="tests-options">
                            {branchOptions.map((branch) => (
                              <label key={branch}><input type="checkbox" disabled={!canWrite} checked={draft.branches.includes(branch)} onChange={() => toggleBranch(branch)} /><span>{branch}</span></label>
                            ))}
                          </div>
                        ) : <p className="account-hint">Depoda dal bulunamadı.</p>
                      ) : <p className="account-hint">Dalları seçebilmek için önce <Link className="text-link" to="/connections">Bağlantılar</Link> sekmesinden GitHub deponu bağla.</p>}
                    </fieldset>

                    <fieldset>
                      <legend><Slack aria-hidden="true" size={14} /> Slack · test bitince gönder</legend>
                      {slack?.connected ? (
                        <>
                          <label className="tests-switch"><input type="checkbox" disabled={!canWrite} checked={draft.slack.enabled} onChange={(event) => setSlack("enabled", event.target.checked)} /><span>Otomatik koşu bitince sonucu Slack’e gönder</span></label>
                          <div className={`tests-options${draft.slack.enabled ? "" : " is-disabled"}`}>
                            {SLACK_CONTENT.map(({ key, label }) => (
                              <label key={key}><input type="checkbox" disabled={!canWrite || !draft.slack.enabled} checked={draft.slack[key]} onChange={(event) => setSlack(key, event.target.checked)} /><span>{label}</span></label>
                            ))}
                          </div>
                          <p className="account-hint">Sonuç özeti her zaman gönderilir; işaretlediklerin mesajın altına eklenir.</p>
                        </>
                      ) : <p className="account-hint">Slack’e göndermek için önce <Link className="text-link" to="/connections">Bağlantılar</Link> sekmesinden Slack kanalını bağla.</p>}
                    </fieldset>

                    {canWrite ? <Button loading={saving} disabled={draftStatus !== "ready"} onClick={() => save(test.name)}><Save size={15} /> Ayarları kaydet</Button> : <p className="account-hint">Bu çalışma alanında ziyaretçisin; ayarları yalnızca görüntüleyebilirsin.</p>}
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
