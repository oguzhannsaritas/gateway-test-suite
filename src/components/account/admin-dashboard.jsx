import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { FilePenLine, FlaskConical, Play, RefreshCw, Trash2, UsersRound } from "lucide-react";
import { toast } from "sonner";
import * as api from "../../lib/api";
import { buildEvidenceItems } from "../../lib/run-presentation";
import { formatDuration, getErrorMessage } from "../../lib/utils";
import { useAuth } from "./auth-context";
import { ResultList, StatusPill } from "../backend/request-result";
import TestFailureWindow from "../dashboard-page/testFailureWindow";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import { useUiPreferences } from "../ui/ui-preferences";

function useAdminData(load, fallback) {
  const [state, setState] = useState({ loading: true });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    setState({ loading: true });
    load().then((data) => {
      if (active) setState({ data });
    }).catch((error) => {
      if (active) setState({ error: getErrorMessage(error, fallback) });
    });
    return () => { active = false; };
  }, [load, fallback, version]);
  return { ...state, reload: () => setVersion((value) => value + 1) };
}

export function AdminAccountSelect() {
  const { adminWorkspace } = useAuth();
  const { t } = useUiPreferences();
  const { data, loading, error, reload } = useAdminData(api.getAdminDirectory, "Kullanıcılar yüklenemedi.");
  const options = [
    { value: "", label: "Tüm hesaplar" },
    ...(data?.workspaces || []).map(({ id, name, owner }) => ({ value: id, label: `${name} · @${owner.username}`, translate: false })),
  ];
  if (error) return <Button size="sm" variant="soft" onClick={reload} title={error}><RefreshCw size={14} /> Kullanıcılar</Button>;
  return <Select
    className="admin-account-select"
    ariaLabel={t("Kullanıcılar")}
    icon={UsersRound}
    placeholder="Kullanıcılar"
    value={loading ? null : adminWorkspace}
    options={options}
    disabled={loading}
    onValueChange={(id) => api.openAdminWorkspace(id)}
  />;
}

export default function AdminDashboard() {
  const { systemAdmin, adminWorkspace } = useAuth();
  if (!systemAdmin) return <Navigate to="/" replace />;
  return <AdminOverview workspace={adminWorkspace} />;
}

function AdminOverview({ workspace }) {
  const [view, setView] = useState("users");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const { date, t, language } = useUiPreferences();
  const [accounts, setAccounts] = useState(null);
  const [overview, setOverview] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [selectedRun, setSelectedRun] = useState(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let active = true;
    setError("");
    Promise.all([api.getAdminDirectory(), api.getAdminOverview(workspace)])
      .then(([directory, summary]) => {
        if (active) { setAccounts(directory); setOverview(summary); }
      })
      .catch((reason) => { if (active) setError(getErrorMessage(reason, "Hesap bilgileri yüklenemedi.")); });
    return () => { active = false; };
  }, [workspace, version]);

  useEffect(() => {
    if (view === "users") return undefined;
    let active = true;
    setCatalog(null);
    api.getAdminCatalog(view, workspace, page)
      .then((result) => { if (active) setCatalog(result); })
      .catch((reason) => { if (active) setError(getErrorMessage(reason, "Kayıtlar yüklenemedi.")); });
    return () => { active = false; };
  }, [view, workspace, page, version]);

  const workspaces = new Map((accounts?.workspaces || []).map((space) => [space.id, space]));
  const currentSpace = workspaces.get(workspace);
  const ownerName = (id) => workspaces.get(id)?.name || t("Çalışma alanı");
  const update = () => setVersion((value) => value + 1);
  const changeView = (next) => { setError(""); setPage(1); setView(next); setSelectedRun(null); };
  const editDestination = (item) => `${item.type === "backend" ? "/backend/edit" : "/edit-test"}?name=${encodeURIComponent(item.name)}`;
  const viewRun = async (item) => {
    setBusy(item.runId);
    try { setSelectedRun({ run: await api.getRun(item.runId, item.workspaceId), workspace: item.workspaceId }); }
    catch (reason) { toast.error(getErrorMessage(reason, "Test sonuçları yüklenemedi.")); }
    finally { setBusy(""); }
  };

  const allowRemoteRecorder = async (user, allowed) => {
    setBusy(user.id);
    try {
      const saved = await api.setRemoteRecorder(user.id, allowed);
      setOverview((current) => ({ ...current, users: current.users.map((item) => (item.id === saved.id ? { ...item, ...saved } : item)) }));
      toast.success(allowed ? "Uzaktan kayıt izni verildi." : "Uzaktan kayıt izni kaldırıldı.");
    } catch (reason) { toast.error(getErrorMessage(reason, "İzin kaydedilemedi.")); }
    finally { setBusy(""); }
  };

  const execute = async (item) => {
    if (!window.confirm(`${ownerName(workspace)} · ${item.name} · ${t("Testi çalıştır?")}`)) return;
    setWorking(true);
    setBusy(item.name);
    try {
      const run = await api.runTest(item.name);
      toast[run.status === "passed" ? "success" : "error"](t(run.status === "passed" ? "Test başarılı" : "Test başarısız"));
      changeView("runs");
      setSelectedRun({ run, workspace });
      update();
    } catch (reason) { toast.error(getErrorMessage(reason, "Test yürütülemedi.")); }
    finally { setBusy(""); setWorking(false); }
  };

  const remove = async (item) => {
    if (!window.confirm(`${ownerName(workspace)} · ${item.name} · ${t("Test silinsin mi? Geçmiş koşular arşivde kalır.")}`)) return;
    setWorking(true);
    setBusy(item.name);
    try { await api.deleteTest(item.name); update(); toast.success(t("Test silindi.")); }
    catch (reason) { toast.error(getErrorMessage(reason, "Test silinemedi.")); }
    finally { setBusy(""); setWorking(false); }
  };

  return <div className="admin-dashboard">
    <section className="admin-heading page-heading">
      <div>
        <h2 translate={currentSpace ? "no" : undefined}>{currentSpace?.name || (workspace ? t("Çalışma alanı") : t("Tüm hesaplar"))}</h2>
        {currentSpace ? <p translate="no">@{currentSpace.owner.username}</p> : null}
      </div>
      <Button variant="soft" size="sm" onClick={update}><RefreshCw size={14} /> Yenile</Button>
    </section>
    {error ? <p className="be-error" role="alert">{error}</p> : null}
    {!overview && !error ? <p className="be-muted" role="status">Hesap bilgileri yükleniyor…</p> : null}
    {overview ? <dl className="admin-metrics">
      {[
        ...(!workspace ? [["Kullanıcılar", "users"]] : []),
        ["Kayıtlı testler", "tests"], ["Toplam koşu", "runs"], ["Başarılı", "passed"], ["Başarısız", "failed"], ["Çalışıyor", "running"],
      ].map(([label, key]) => <div key={key}><dt>{label}</dt><dd>{overview.totals[key].toLocaleString(language === "en" ? "en-GB" : "tr-TR")}</dd></div>)}
    </dl> : null}
    <section className="tests-card admin-catalog">
      <div className="admin-tabs" aria-label={t("Yönetim görünümü")}>
        {[["users", "Kullanıcılar"], ["tests", "Testler"], ["runs", "Sonuç arşivi"]].map(([key, label]) => (
          <Button key={key} size="sm" variant={view === key ? "soft" : "ghost"} aria-pressed={view === key} onClick={() => changeView(key)}>{label}</Button>
        ))}
      </div>
      {view === "users" && overview ? <ul className="admin-rows">
        {overview.users.filter((user) => !workspace || user.id === currentSpace?.owner.id || user.runs.total > 0).map((user) => {
          const spaces = accounts?.workspaces.filter(({ owner }) => owner.id === user.id) || [];
          return <li className="admin-row" key={user.id}>
            <div className="admin-row__name" translate="no"><strong>{user.displayName}</strong><small>@{user.username}</small></div>
            <span className="admin-row__meta">{t("Alanındaki test")} <b>{user.savedTests}</b> · {t("Başlattığı koşu")} <b>{user.runs.total}</b> · {t("Başarılı")} <b>{user.runs.passed}</b> · {t("Başarısız")} <b>{user.runs.failed}</b></span>
            <div className="admin-row__actions">
              <label className="tests-switch" title="Panele başka bir bilgisayardan bağlanınca tarayıcı kaydı yapabilir. Kayıt tarayıcısı sunucunun ağından gezinir."><input type="checkbox" checked={Boolean(user.remoteRecorder)} disabled={busy === user.id} onChange={(event) => allowRemoteRecorder(user, event.target.checked)} /><span>Uzaktan kayıt</span></label>
              {!workspace ? spaces.map((space) => <Button key={space.id} size="sm" variant="soft" onClick={() => api.openAdminWorkspace(space.id)}>{spaces.length === 1 ? t("Çalışma alanını aç") : space.name}</Button>) : null}
            </div>
          </li>;
        })}
        {!overview.users.length ? <li className="admin-empty">Henüz kayıtlı kullanıcı yok.</li> : null}
      </ul> : null}
      {view !== "users" && !catalog && !error ? <p className="admin-empty" role="status">Kayıtlar yükleniyor…</p> : null}
      {view !== "users" && catalog ? <>
        <ul className="admin-rows">{catalog.entries.map((item) => {
          const key = item.runId || item.name;
          return <li className="admin-row" key={`${item.workspaceId}:${key}`}>
            <div className="admin-row__name" translate="no">
              <strong>{item.name || item.scenario}</strong><small>{ownerName(item.workspaceId)}{item.startedBy ? ` · @${item.startedBy}` : ""}</small>
            </div>
            <span className="admin-row__meta">{item.status ? <StatusPill status={item.status} /> : <span translate="no">{item.type}</span>}{item.startedAt || item.updatedAt ? <time>{date(item.startedAt || item.updatedAt)}</time> : null}</span>
            <div className="admin-row__actions">
              {view === "runs" ? <Button size="sm" variant="soft" loading={busy === item.runId} disabled={Boolean(busy) || !workspaces.has(item.workspaceId)} onClick={() => viewRun(item)}>Ayrıntı</Button>
                : item.workspaceId === workspace ? <>
                  <Link className="button button--ghost button--sm" to={editDestination(item)}><span><FilePenLine size={14} /> Düzenle</span></Link>
                  <Button size="sm" variant="soft" disabled={working} onClick={() => execute(item)}><Play size={14} /> Çalıştır</Button>
                  <Button size="sm" variant="danger-soft" disabled={working} onClick={() => remove(item)}><Trash2 size={14} /> Sil</Button>
                </> : <Button size="sm" variant="soft" disabled={!workspaces.has(item.workspaceId)} onClick={() => api.openAdminWorkspace(item.workspaceId, editDestination(item))}><FilePenLine size={14} /> Düzenle</Button>}
            </div>
          </li>;
        })}{!catalog.entries.length ? <li className="admin-empty"><FlaskConical size={19} aria-hidden="true" /> Kayıt bulunamadı.</li> : null}</ul>
        {catalog.pages > 1 ? <footer className="admin-pagination">
          <Button size="sm" variant="ghost" disabled={catalog.page === 1} onClick={() => setPage(catalog.page - 1)}>Önceki</Button>
          <span>{catalog.page} / {catalog.pages}</span>
          <Button size="sm" variant="ghost" disabled={catalog.page === catalog.pages} onClick={() => setPage(catalog.page + 1)}>Sonraki</Button>
        </footer> : null}
      </> : null}
    </section>
    {selectedRun ? <RunDetails key={`${selectedRun.workspace}:${selectedRun.run.runId}`} run={selectedRun.run} workspace={selectedRun.workspace} onClose={() => setSelectedRun(null)} /> : null}
  </div>;
}

function RunDetails({ run, workspace, onClose }) {
  const [evidenceIndex, setEvidenceIndex] = useState(null);
  const { t } = useUiPreferences();
  const evidence = buildEvidenceItems(run.steps, run.artifacts?.screenshots, run.artifacts?.videos);
  return <section className="tests-card admin-run-detail">
    <header className="admin-heading">
      <div><h3 translate="no">{run.scenario}</h3><p><StatusPill status={run.status} /> · {formatDuration(run.durationMs ?? new Date(run.finishedAt) - new Date(run.startedAt))}</p></div>
      <Button size="sm" variant="ghost" onClick={onClose}>Kapat</Button>
    </header>
    {run.error ? <p className="be-error">{run.error}</p> : null}
    {run.type === "backend" ? <ResultList steps={run.steps} /> : <ul className="admin-step-list">
      {(run.steps || []).map((step, index) => <li key={step.stepId || index}><StatusPill status={step.status} /><span translate="no">{step.testButton} {step.selectedStep}{step.error ? ` · ${step.error}` : ""}</span></li>)}
    </ul>}
    <details><summary>{t("Koşu logları")} ({run.logs?.length || 0})</summary>
      <pre className="be-pre" translate="no">{run.logs?.map((log) => log.message).join("\n")}</pre>
    </details>
    {evidence.length ? <Button size="sm" variant="soft" onClick={() => setEvidenceIndex(0)}>Ekran görüntüsü ve videolar</Button> : null}
    {evidenceIndex !== null ? <TestFailureWindow items={evidence} index={evidenceIndex} onNavigate={setEvidenceIndex} onClose={() => setEvidenceIndex(null)} adminWorkspace={workspace} /> : null}
  </section>;
}
