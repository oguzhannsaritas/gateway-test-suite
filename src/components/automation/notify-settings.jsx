import { useState } from "react";
import { Link } from "react-router-dom";
import { Bell, BellRing } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import InfoTip from "../ui/info-tip";
import { Select } from "../ui/select";
import { saveTestNotify } from "../../lib/api";
import { getErrorMessage } from "../../lib/utils";

const WHEN = [
  { value: "all", label: "Her otomatik koşudan sonra" },
  { value: "problem", label: "Yalnızca sorun olduğunda" },
];
const SLACK_CONTENT = [
  { key: "logs", label: "Log" },
  { key: "screenshots", label: "Ekran görüntüsü" },
  { key: "videos", label: "Video kaydı" },
];

/** Every control here saves at once, so the row button and the panel can never disagree. */
function useNotify({ test, slackConnected, onSaved }) {
  const [saving, setSaving] = useState(false);
  const save = async (changes) => {
    setSaving(true);
    try {
      const { enabled, when, slack } = { ...test.notify, ...changes };
      const result = await saveTestNotify(test.name, { enabled, when, slack });
      onSaved(result.notify);
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, "Haber verme ayarı kaydedilemedi."));
      return false;
    } finally { setSaving(false); }
  };
  const toggle = async () => {
    const enabled = !test.notify.enabled;
    // First time on: send to the connected channel as well, which is what "tell me" means.
    const firstTime = enabled && !test.notify.userId && slackConnected;
    if (!await save({ enabled, ...(firstTime ? { slack: { ...test.notify.slack, enabled: true } } : {}) })) return;
    if (!enabled) toast.success("Otomatik haber verme kapatıldı.");
    else if (test.automated || test.schedule?.enabled) toast.success("Otomatik haber verme açıldı.");
    else toast.success("Otomatik haber verme açıldı. Test kendiliğinden çalışmaya başlayınca haber verilecek.");
  };
  return { saving, save, toggle };
}

/** One-click switch in the test list. */
export function NotifyButton({ test, slackConnected, canWrite, onSaved }) {
  const { saving, toggle } = useNotify({ test, slackConnected, onSaved });
  // An API server started before this setting existed doesn't send it: leave the control out, don't break the page.
  if (!test.notify) return null;
  const on = test.notify.enabled;
  return (
    <Button size="sm" variant="ghost" className={`notify-button${on ? " is-on" : ""}`} aria-pressed={on} disabled={!canWrite || saving}
      aria-label={on ? "Otomatik haber verme açık" : "Otomatik haber verme kapalı"}
      title={on ? "Otomatik koşularda haber veriliyor. Kapatmak için tıkla." : "Otomatik koşularda haber verilmiyor. Açmak için tıkla."}
      onClick={toggle}>
      {on ? <BellRing aria-hidden="true" size={14} /> : <Bell aria-hidden="true" size={14} />} Haber ver
    </Button>
  );
}

/** When this test's automatic runs are reported, and what goes to Slack. */
export function NotifySettings({ test, slack, canWrite, onSaved, browser = false }) {
  const { saving, save, toggle } = useNotify({ test, slackConnected: Boolean(slack?.connected), onSaved });
  const { notify } = test;
  if (!notify) return null;
  const locked = !canWrite || saving;
  const setSlack = (key, value) => save({ slack: { ...notify.slack, [key]: value } });
  return (
    <fieldset>
      <legend><Bell aria-hidden="true" size={14} /> Otomatik haber ver <InfoTip title="Ne zaman haber verilir?"><span>Bu test zamanlamayla ya da GitHub üzerinden kendiliğinden koştuğunda sonucu bildirir. Test <b>çalıştırılamazsa</b> da nedeniyle birlikte haber gelir. Elle başlattığın koşuları etkilemez. Seçimlerin hemen kaydedilir.</span></InfoTip></legend>
      <label className="tests-switch"><input type="checkbox" disabled={locked} checked={notify.enabled} onChange={toggle} /><span>Bu test kendiliğinden koşunca haber ver</span></label>
      {notify.enabled ? (
        <>
          <div className="notify-when"><Select value={notify.when} onValueChange={(when) => save({ when })} options={WHEN} disabled={locked} ariaLabel="Ne zaman haber verilsin?" /></div>
          {slack?.connected ? (
            <div className="tests-options">
              <label><input type="checkbox" disabled={locked} checked={notify.slack.enabled} onChange={(event) => setSlack("enabled", event.target.checked)} /><span>Slack’e de gönder</span></label>
              {notify.slack.enabled ? SLACK_CONTENT.filter(({ key }) => browser || key === "logs").map(({ key, label }) => (
                <label key={key}><input type="checkbox" disabled={locked} checked={notify.slack[key]} onChange={(event) => setSlack(key, event.target.checked)} /><span>{label}</span></label>
              )) : null}
            </div>
          ) : <p className="account-hint">Haber panelde bildirim olarak görünür. Slack’e de göndermek için <Link className="text-link" to="/connections">Bağlantılar</Link> sekmesinden kanalını bağla.</p>}
        </>
      ) : null}
    </fieldset>
  );
}
