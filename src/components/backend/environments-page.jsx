import { useUiPreferences } from "../ui/ui-preferences";
import { useCallback, useEffect, useState } from "react";
import { CircleDashed, KeyRound, Lock, Plus, Save, ServerCog, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import InfoTip from "../ui/info-tip";
import * as api from "../../lib/api";
import { createId, getErrorMessage } from "../../lib/utils";
import { useAuth } from "../account/auth-context";

const SUGGESTED = [
  ["core_url", "Panel API taban adresi. All Apps için /applications yolunu ekle.", false],
  ["public_url", "Public API taban adresi. Test edeceğin endpoint yolunu sonuna ekle.", false],
  ["edge_url", "Edge adresi (sonunda /v1 olmadan)", false],
  ["panel_email", "Panel test hesabının e-postası", false],
  ["panel_password", "Panel test hesabının şifresi", true],
  ["public_secret_key", "Public API secret key", true],
  ["edge_api_key", "Edge uygulama API anahtarı", true],
  ["app_id", "Testlerde kullanılacak uygulama kimliği", false],
];

const toRows = (variables) => (variables || []).map((variable) => ({ ...variable, id: createId("env") }));
const blank = () => ({ id: null, name: "", description: "", production: false, variables: [] });
const stagingCoreUrl = "https://staging-gateway.connexease.com/api/v1";

/** Addresses of the Gateway environments, read from the backend repositories and verified live. Values only; keys stay with you. */
const PRESETS = [
  {
    label: "Gateway · Staging",
    name: "Staging",
    description: "develop dalı · staging-gateway.connexease.com",
    production: false,
    variables: [
      ["core_url", stagingCoreUrl],
      ["edge_url", "https://staging-gateway.connexease.com/edge"],
      ["openapi_url", "https://staging-gateway.connexease.com/openapi.json"],
    ],
  },
  {
    label: "Gateway · Production",
    name: "Production",
    description: "master dalı · canlı müşteri verisi",
    production: true,
    variables: [
      ["core_url", "https://api-gateway.connexease.com/api/v1"],
      ["public_url", "https://public-api.gateway.connexease.com/api/v1"],
      ["edge_url", "https://api.gateway.connexease.com"],
    ],
  },
  {
    label: "Yerel",
    name: "Local",
    description: "Kendi makinende çalışan servisler",
    production: false,
    variables: [
      ["core_url", "http://localhost:8000/api/v1"],
      ["public_url", "http://localhost:8001/api/v1"],
      ["edge_url", "http://localhost:8080"],
      ["openapi_url", "http://localhost:8000/openapi.json"],
      ["public_openapi_url", "http://localhost:8001/openapi.json"],
    ],
  },
];
const CREDENTIALS = [["panel_email", false], ["panel_password", true], ["public_secret_key", true], ["edge_api_key", true], ["app_id", false]];

/** Named variable sets (staging, production…) that backend tests read as {{name}}. */
export default function EnvironmentsPage() {
  const { date, t } = useUiPreferences();
  const { canWrite } = useAuth();
  const [environments, setEnvironments] = useState([]);
  const [localRunner, setLocalRunner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async (selectId) => {
    try {
      const [list, config] = await Promise.all([api.getEnvironments(), api.getConfig()]);
      setLocalRunner(config.runnerMode === "local");
      setEnvironments(list);
      const selected = list.find((item) => item.id === selectId) || list[0];
      setDraft(selected ? { ...selected, variables: toRows(selected.variables) } : blank());
    } catch (error) { toast.error(getErrorMessage(error, "Ortamlar yüklenemedi.")); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const select = (environment) => setDraft({ ...environment, variables: toRows(environment.variables) });
  const setRow = (id, changes) => setDraft((current) => ({ ...current, variables: current.variables.map((row) => (row.id === id ? { ...row, ...changes } : row)) }));
  const addRow = (key = "", secret = false) => setDraft((current) => ({ ...current, variables: [...current.variables, { id: createId("env"), key, value: "", secret, hasValue: false }] }));
  const removeRow = (id) => setDraft((current) => ({ ...current, variables: current.variables.filter((row) => row.id !== id) }));

  const save = async (event) => {
    event.preventDefault();
    setBusy("save");
    try {
      const payload = {
        name: draft.name,
        description: draft.description,
        production: Boolean(draft.production),
        variables: draft.variables.filter((row) => row.key.trim()).map(({ key, value, secret }) => ({ key: key.trim(), value, secret: Boolean(secret) })),
      };
      const saved = draft.id ? await api.updateEnvironment(draft.id, payload) : await api.createEnvironment(payload);
      toast.success(`${saved.name} ortamı kaydedildi.`);
      await load(saved.id);
    } catch (error) { toast.error(getErrorMessage(error, "Ortam kaydedilemedi.")); }
    finally { setBusy(""); }
  };

  const remove = async () => {
    if (!draft?.id || !window.confirm(t(`"${draft.name}" ortamı silinsin mi? Bu işlem geri alınamaz.`))) return;
    setBusy("remove");
    try {
      await api.deleteEnvironment(draft.id);
      toast.success("Ortam silindi.");
      await load();
    } catch (error) { toast.error(getErrorMessage(error, "Ortam silinemedi.")); }
    finally { setBusy(""); }
  };

  const applyPreset = (preset) => setDraft({
    id: null,
    name: preset.name,
    description: preset.description,
    production: preset.production,
    variables: [
      ...preset.variables.map(([key, value]) => ({ id: createId("env"), key, value, secret: false })),
      ...CREDENTIALS.map(([key, secret]) => ({ id: createId("env"), key, value: "", secret, hasValue: false })),
    ],
  });

  const usedKeys = new Set((draft?.variables || []).map((row) => row.key.trim()));
  const isStaging = draft?.variables.some(({ key, value }) => key === "core_url" && value.trim().replace(/\/+$/, "") === stagingCoreUrl);
  const suggestions = SUGGESTED.filter(([key]) => !usedKeys.has(key) && !(isStaging && key === "public_url"));

  return (
    <div className="be-page">
      <section className="tests-intro page-heading">
        <h2>Ortamlar</h2>
        <p>Adresleri ve anahtarları bir kez tanımla; testlerde <code>{"{{core_url}}"}</code> gibi değişkenlerle kullan. Aynı testi staging’de de production’da da ortamı değiştirerek çalıştırırsın.</p>
      </section>

      <div className="be-env">
        <aside className="be-env__list tests-card">
          <header><strong>Ortamlar <InfoTip title="Ortamlar"><span>Her ortam bir değişken kümesidir. Aynı test, ortam değiştirilerek farklı adreslere karşı koşar. Ortamlar çalışma alanındaki herkesle ortaktır.</span></InfoTip></strong>{canWrite ? <Button size="sm" variant="soft" onClick={() => setDraft(blank())}><Plus size={14} /> Yeni</Button> : null}</header>
          {loading ? <p className="be-muted"><CircleDashed aria-hidden="true" className="spin" size={14} /> Yükleniyor…</p> : null}
          {!loading && !environments.length ? <p className="be-muted">Henüz ortam yok. Sağdaki formla ilkini oluştur.</p> : null}
          <ul>
            {environments.map((environment) => (
              <li key={environment.id}>
                <button type="button" className={draft?.id === environment.id ? "is-active" : ""} onClick={() => select(environment)}>
                  <ServerCog aria-hidden="true" size={15} />
                  <span><strong><span translate="no">{environment.name}</span>{environment.production ? <em className="be-live">canlı</em> : null}</strong><small>{environment.variables.length} değişken · {date(environment.updatedAt)}</small></span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        {draft ? (
          <form className="be-env__form tests-card" onSubmit={save}>
            <div className="be-grid-2">
              <label className="field"><span>Ortam adı <InfoTip title="Ortam adı" as="span"><span>Testlerde ve çalıştırma listesinde görünen ad: Staging, Production, Local gibi.</span></InfoTip></span><input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Ortam adı" required maxLength={80} disabled={!canWrite} /></label>
              <label className="field"><span>Açıklama <InfoTip title="Açıklama" as="span"><span>Bu ortamın neresi olduğunu ekibe anlatan kısa not; ör. hangi dalın yayınlandığı.</span></InfoTip></span><input value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} placeholder="Ortam açıklaması" disabled={!canWrite} /></label>
            </div>

            {!draft.id && canWrite ? (
              <div className="be-suggest">
                <span className="mini-label">Hazır adreslerle başla <InfoTip title="Hazır adresler" as="span">
                  <span>Seçtiğin ortamın taban adreslerini doldurur. Hesap ve anahtarları sen girersin. All Apps kartları için <code>{"{{core_url}}/applications"}</code> kullan. Staging’de Public API testi yazacaksan <code>public_url</code> değişkenini ekle.</span>
                </InfoTip></span>
                <div>{PRESETS.map((preset) => <button type="button" key={preset.label} onClick={() => applyPreset(preset)}><Plus aria-hidden="true" size={12} /> {preset.label}</button>)}</div>
              </div>
            ) : null}

            <div className="be-section-head">
              <strong>Değişkenler <InfoTip title="Gizli değişkenler">{localRunner
                ? <span>Kilit simgesini açtığın değişkenin değeri şifrelenerek saklanır, bir daha arayüze gönderilmez ve koşu kayıtlarında <b>[REDACTED]</b> olarak maskelenir. Şifre, secret key ve API anahtarlarını gizli olarak tanımla. Kayıtlı gizli değeri değiştirmek için yenisini yazman yeterli; boş bırakırsan eskisi korunur.</span>
                : <span>Gizli değişkenin adını burada tanımla. Jenkins, değerini ortamın Secret text kaydındaki JSON nesnesinden okur.</span>}
              </InfoTip></strong>
              {canWrite ? <Button size="sm" variant="ghost" onClick={() => addRow()}><Plus size={14} /> Değişken ekle</Button> : null}
            </div>

            {draft.variables.length ? (
              <ul className="be-kv">
                {draft.variables.map((row) => (
                  <li key={row.id} className="be-kv__row be-kv__row--env">
                    <input aria-label="Değişken adı" value={row.key} onChange={(event) => setRow(row.id, { key: event.target.value })} placeholder="core_url" spellCheck="false" disabled={!canWrite} />
                    <input aria-label="Değer" type={row.secret ? "password" : "text"} autoComplete="off" value={row.value} onChange={(event) => setRow(row.id, { value: event.target.value })} placeholder={row.secret && !localRunner ? "Jenkins Credentials" : row.secret && row.hasValue ? "Kayıtlı değer korunuyor · değiştirmek için yaz" : "Değer"} spellCheck="false" disabled={!canWrite || (row.secret && !localRunner)} />
                    <button type="button" className={`be-icon-toggle${row.secret ? " is-on" : ""}`} aria-pressed={Boolean(row.secret)} title={row.secret ? "Gizli değişken" : "Gizli olarak işaretle"} aria-label="Gizli değişken" onClick={() => setRow(row.id, { secret: !row.secret, value: "" })} disabled={!canWrite}>{row.secret ? <Lock aria-hidden="true" size={15} /> : <KeyRound aria-hidden="true" size={15} />}</button>
                    <button type="button" className="be-icon-toggle" aria-label={`${row.key || "Değişken"} satırını sil`} onClick={() => removeRow(row.id)} disabled={!canWrite}><Trash2 aria-hidden="true" size={15} /></button>
                  </li>
                ))}
              </ul>
            ) : <p className="be-muted">Bu ortamda değişken yok.</p>}

            {!localRunner && draft.id && draft.variables.some((row) => row.secret) ? (
              <p className="be-muted">Jenkins kimlik bilgisi <code style={{ overflowWrap: "anywhere" }}>gts-backend-{draft.id}</code></p>
            ) : null}

            {canWrite && suggestions.length ? (
              <div className="be-suggest">
                <span className="mini-label">Sık kullanılan adlar <InfoTip title="Önerilen adlar" as="span"><span>Zorunlu değildir; ekipçe aynı adları kullanmak testleri ortamlar arasında taşınabilir yapar. Tıklayınca boş bir satır eklenir, değerini sen girersin.</span></InfoTip></span>
                <div>{suggestions.map(([key, hint, secret]) => <button type="button" key={key} title={hint} onClick={() => addRow(key, secret)}><Plus aria-hidden="true" size={12} /> {key}</button>)}</div>
              </div>
            ) : null}

            {canWrite ? (
              <div className="be-actions">
                <Button type="submit" loading={busy === "save"}><Save size={15} /> {draft.id ? "Değişiklikleri kaydet" : "Ortamı oluştur"}</Button>
                {draft.id ? <Button variant="ghost" loading={busy === "remove"} onClick={remove}><Trash2 size={14} /> Ortamı sil</Button> : null}
              </div>
            ) : <p className="account-hint">Bu çalışma alanında ziyaretçisin; ortamları yalnızca görüntüleyebilirsin.</p>}
          </form>
        ) : null}
      </div>
    </div>
  );
}
