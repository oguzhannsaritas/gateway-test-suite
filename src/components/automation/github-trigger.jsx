import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { GitBranch } from "lucide-react";
import InfoTip from "../ui/info-tip";
import { Select } from "../ui/select";
import { getGitHubWorkflows } from "../../lib/api";
import { getErrorMessage } from "../../lib/utils";

export const EMPTY_AUTOMATION = { branches: [], trigger: "push", workflow: null };

export const automationDraft = (automation) => ({
  branches: automation?.branches || [],
  trigger: automation?.trigger || "push",
  workflow: automation?.workflow || null,
});

/** Why the draft cannot be saved yet, or "" when it can. */
export const automationProblem = (draft) => (draft.branches.length && draft.trigger === "actions" && !draft.workflow
  ? "GitHub Actions iş akışını seç." : "");

export function automationSavedMessage(name, draft) {
  if (!draft.branches.length) return `${name} için otomatik çalıştırma kapatıldı.`;
  const branches = draft.branches.join(", ");
  return draft.trigger === "actions"
    ? `${name}, ${branches} dalında "${draft.workflow.name}" başarıyla bitince kendiliğinden çalışacak.`
    : `${name}, ${branches} güncellendiğinde kendiliğinden çalışacak.`;
}

const TRIGGERS = [
  { value: "push", label: "Dala yeni commit gelince" },
  { value: "actions", label: "GitHub Actions başarıyla bitince" },
];

/** What on GitHub starts this one test: a commit, or a finished Actions workflow. */
export function GitHubTrigger({ value, onChange, github, branches, canWrite }) {
  const [workflows, setWorkflows] = useState(null);
  const [error, setError] = useState("");
  const wantsWorkflows = Boolean(github?.connected) && value.trigger === "actions";
  useEffect(() => {
    if (!wantsWorkflows) return undefined;
    let active = true;
    setError("");
    getGitHubWorkflows()
      .then((result) => { if (active) setWorkflows(result.workflows); })
      .catch((failure) => { if (active) { setWorkflows([]); setError(getErrorMessage(failure, "GitHub Actions iş akışları okunamadı.")); } });
    return () => { active = false; };
  }, [wantsWorkflows]);

  // Choices saved earlier stay selectable even if GitHub no longer lists them.
  const branchOptions = [...new Set([...branches, ...value.branches])];
  const known = workflows || [];
  const listed = value.workflow && !known.some((item) => item.id === value.workflow.id) ? [value.workflow, ...known] : known;
  const toggleBranch = (branch) => onChange({
    ...value, branches: value.branches.includes(branch) ? value.branches.filter((item) => item !== branch) : [...value.branches, branch],
  });

  return (
    <fieldset>
      <legend><GitBranch aria-hidden="true" size={14} /> GitHub ile otomatik çalıştır <InfoTip title="Ne zaman çalışır?"><span><b>Commit gelince:</b> seçtiğin dal güncellenir güncellenmez koşar; dağıtımın bitmesini beklemez.</span><span><b>GitHub Actions bitince:</b> seçtiğin iş akışı (ör. deploy) o dalda başarıyla tamamlanınca koşar, yani yeni sürümü test eder.</span><span>Yalnızca burada dal seçtiğin testler çalışır. Depo yaklaşık dakikada bir kontrol edilir.</span></InfoTip></legend>
      {github?.connected ? (
        <>
          <div className="trigger-fields">
            <Select value={value.trigger} onValueChange={(trigger) => onChange({ ...value, trigger })} options={TRIGGERS} disabled={!canWrite} ariaLabel="Testi ne başlatsın?" />
            {value.trigger === "actions" ? (
              <Select value={value.workflow ? String(value.workflow.id) : ""} disabled={!canWrite || !listed.length}
                onValueChange={(id) => { const chosen = listed.find((item) => String(item.id) === id); onChange({ ...value, workflow: chosen ? { id: chosen.id, name: chosen.name } : null }); }}
                options={listed.map((item) => ({ value: String(item.id), label: item.name, translate: false }))}
                placeholder={workflows === null ? "İş akışları yükleniyor" : listed.length ? "İş akışı seç" : "İş akışı yok"} ariaLabel="GitHub Actions iş akışı" />
            ) : null}
          </div>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          {!error && value.trigger === "actions" && workflows && !listed.length ? <p className="account-hint">Bu depoda etkin GitHub Actions iş akışı yok.</p> : null}
          {branchOptions.length ? (
            <div className="tests-options">
              {branchOptions.map((branch) => <label key={branch}><input type="checkbox" disabled={!canWrite} checked={value.branches.includes(branch)} onChange={() => toggleBranch(branch)} /><span translate="no">{branch}</span></label>)}
            </div>
          ) : <p className="account-hint">Depoda dal bulunamadı.</p>}
          <p className="account-hint">İzlenen depo: <b translate="no">{github.repository}</b></p>
        </>
      ) : <p className="account-hint">Dalları seçebilmek için önce <Link className="text-link" to="/connections">Bağlantılar</Link> sekmesinden GitHub deponu bağla.</p>}
    </fieldset>
  );
}
