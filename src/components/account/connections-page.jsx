import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Github, Send, Slack, Unplug, Workflow } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import InfoTip from "../ui/info-tip";
import * as api from "../../lib/api";
import { getErrorMessage } from "../../lib/utils";

const NOTIFY_OPTIONS = [
  { value: "off", label: "Kapalı · yalnızca ben gönderince" },
  { value: "failed", label: "Yalnızca sorun olan koşularda" },
  { value: "all", label: "Her koşudan sonra" },
];

export default function ConnectionsPage() {
  const [connections, setConnections] = useState(null);
  const [form, setForm] = useState({ botToken: "", channelId: "", autoNotify: "off" });
  const [busy, setBusy] = useState("");
  const [repo, setRepo] = useState({ token: "", repository: "" });

  const adopt = (next) => {
    setConnections(next);
    setForm({ botToken: "", channelId: next.slack.channelId || "", autoNotify: next.slack.autoNotify || "off" });
    setRepo({ token: "", repository: next.github?.repository || "" });
  };

  useEffect(() => {
    api.getConnections().then(adopt).catch((error) => toast.error(getErrorMessage(error, "Bağlantılar yüklenemedi.")));
  }, []);

  const act = async (name, action, success, fallback) => {
    setBusy(name);
    try {
      const result = await action();
      toast.success(success);
      return result;
    } catch (error) {
      toast.error(getErrorMessage(error, fallback));
      return null;
    } finally { setBusy(""); }
  };

  const save = async (event) => {
    event.preventDefault();
    const next = await act("save", () => api.saveSlackConnection({
      channelId: form.channelId.trim(),
      autoNotify: form.autoNotify,
      ...(form.botToken.trim() ? { botToken: form.botToken.trim() } : {}),
    }), "Slack bağlantısı kaydedildi.", "Slack bağlantısı kurulamadı.");
    if (next) adopt(next);
  };
  const test = () => act("test", api.testSlackConnection, "Test mesajı kanala gönderildi.", "Test mesajı gönderilemedi.");
  const disconnect = async () => {
    const next = await act("remove", api.removeSlackConnection, "Slack bağlantısı kaldırıldı.", "Bağlantı kaldırılamadı.");
    if (next) adopt(next);
  };

  const saveGitHub = async (event) => {
    event.preventDefault();
    const next = await act("github", () => api.saveGitHubConnection({
      repository: repo.repository.trim(),
      ...(repo.token.trim() ? { token: repo.token.trim() } : {}),
    }), "GitHub deposu bağlandı.", "GitHub bağlantısı kurulamadı.");
    if (next) adopt(next);
  };
  const disconnectGitHub = async () => {
    const next = await act("github-remove", api.removeGitHubConnection, "GitHub bağlantısı kaldırıldı.", "Bağlantı kaldırılamadı.");
    if (next) adopt(next);
  };

  const slack = connections?.slack;
  const github = connections?.github;
  return (
    <div className="account-page">
      <header className="page-heading"><h2>Bağlantılar</h2></header>
      <section className="account-card">
        <header>
          <span className="connection-logo is-slack"><Slack aria-hidden="true" size={20} /></span>
          <div>
            <h2>Slack <InfoTip title="Slack bağlantısı nasıl kurulur?"><span>1) api.slack.com/apps adresinde bir uygulama oluştur. 2) <b>OAuth &amp; Permissions</b> altında bot için <code>chat:write</code> ve <code>files:write</code> izinlerini ekle, uygulamayı çalışma alanına kur. 3) <b>Bot User OAuth Token</b> (xoxb-…) değerini buraya yapıştır. 4) Kanalda <code>/invite @bot-adı</code> yaz ve kanal kimliğini (kanal ayrıntılarının en altında, C… ile başlar) gir.</span></InfoTip></h2>
            <p>Test sonuçlarını, logları, ekran görüntülerini ve videoları seçtiğin Slack kanalına gönder.</p>
          </div>
          {slack?.connected ? <span className="connection-state is-on"><CheckCircle2 aria-hidden="true" size={14} /> Bağlı</span> : <span className="connection-state">Bağlı değil</span>}
        </header>

        {slack?.connected ? (
          <dl className="account-facts account-facts--row">
            <div><dt>Çalışma alanı</dt><dd>{slack.teamName || "—"}</dd></div>
            <div><dt>Kanal</dt><dd>{slack.channelName ? `#${slack.channelName}` : slack.channelId}</dd></div>
            <div><dt>Bot</dt><dd>{slack.botName || "—"}</dd></div>
          </dl>
        ) : null}

        <form className="connection-form" onSubmit={save}>
          <label className="field field--wide"><span>Bot User OAuth Token</span><input type="password" autoComplete="off" value={form.botToken} onChange={(event) => setForm((current) => ({ ...current, botToken: event.target.value }))} placeholder={slack?.connected ? "Kayıtlı token korunuyor · değiştirmek için yenisini yapıştır" : "xoxb-…"} required={!slack?.connected} /></label>
          <label className="field"><span>Kanal kimliği</span><input value={form.channelId} onChange={(event) => setForm((current) => ({ ...current, channelId: event.target.value }))} placeholder="C0123ABCD" required spellCheck="false" /></label>
          <label className="field"><span>Elle başlattığın koşularda bildirim</span><Select value={form.autoNotify} onValueChange={(autoNotify) => setForm((current) => ({ ...current, autoNotify }))} options={NOTIFY_OPTIONS} ariaLabel="Elle başlattığın koşularda bildirim" /></label>
          <div className="connection-form__actions">
            <Button type="submit" loading={busy === "save"}>{slack?.connected ? "Değişiklikleri kaydet" : "Slack'i bağla"}</Button>
            {slack?.connected ? (
              <>
                <Button variant="soft" loading={busy === "test"} onClick={test}><Send size={14} /> Test mesajı gönder</Button>
                <Button variant="ghost" loading={busy === "remove"} onClick={disconnect}><Unplug size={14} /> Bağlantıyı kaldır</Button>
              </>
            ) : null}
            <a className="text-link" href="https://api.slack.com/apps" target="_blank" rel="noreferrer">Slack uygulaması oluştur <ExternalLink aria-hidden="true" size={13} /></a>
          </div>
        </form>
        <p className="account-hint">Token şifrelenerek saklanır ve hiçbir zaman arayüze geri gönderilmez. Sonuç göndermek için Sonuç arşivi veya Testi çalıştır ekranındaki <b>Slack'e gönder</b> düğmesini kullan.</p>
      </section>

      <section className="account-card">
        <header>
          <span className="connection-logo is-github"><Github aria-hidden="true" size={20} /></span>
          <div>
            <h2>GitHub <InfoTip title="GitHub bağlantısı nasıl kurulur?"><span>1) GitHub’da <b>Settings → Developer settings → Personal access tokens → Fine-grained tokens</b> ile bir token oluştur. 2) Yalnızca izlemek istediğin depoyu seç ve <b>Contents: Read-only</b> izni ver; testi GitHub Actions’a bağlayacaksan <b>Actions: Read-only</b> iznini de ekle. 3) Token’ı ve depoyu <code>sahip/depo-adi</code> biçiminde buraya yaz. Sonra <b>Testler</b> sekmesinden hangi testin hangi dalda çalışacağını seç.</span></InfoTip></h2>
            <p>Depondaki bir dal güncellendiğinde (ör. develop ya da master) seçtiğin testler kendiliğinden çalışır.</p>
          </div>
          {github?.connected ? <span className="connection-state is-on"><CheckCircle2 aria-hidden="true" size={14} /> Bağlı</span> : <span className="connection-state">Bağlı değil</span>}
        </header>
        {github?.connected ? (
          <dl className="account-facts account-facts--row">
            <div><dt>Depo</dt><dd>{github.repository}</dd></div>
            <div><dt>Varsayılan dal</dt><dd>{github.defaultBranch || "—"}</dd></div>
            <div><dt>Hesap</dt><dd>{github.login ? `@${github.login}` : "—"}</dd></div>
          </dl>
        ) : null}
        <form className="connection-form" onSubmit={saveGitHub}>
          <label className="field"><span>Personal access token</span><input type="password" autoComplete="off" value={repo.token} onChange={(event) => setRepo((current) => ({ ...current, token: event.target.value }))} placeholder={github?.connected ? "Kayıtlı token korunuyor" : "github_pat_…"} required={!github?.connected} /></label>
          <label className="field"><span>Depo</span><input value={repo.repository} onChange={(event) => setRepo((current) => ({ ...current, repository: event.target.value }))} placeholder="sahip/depo-adi" required spellCheck="false" /></label>
          <div className="connection-form__actions">
            <Button type="submit" loading={busy === "github"}>{github?.connected ? "Değişiklikleri kaydet" : "GitHub'ı bağla"}</Button>
            {github?.connected ? <Button variant="ghost" loading={busy === "github-remove"} onClick={disconnectGitHub}><Unplug size={14} /> Bağlantıyı kaldır</Button> : null}
            <a className="text-link" href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noreferrer">Token oluştur <ExternalLink aria-hidden="true" size={13} /></a>
          </div>
        </form>
        <p className="account-hint">Token şifrelenerek saklanır ve yalnızca dalın son commit’ini okumak için kullanılır; depoya hiçbir şey yazılmaz.</p>
      </section>

      <section className="account-card">
        <header>
          <span className="connection-logo"><Workflow aria-hidden="true" size={20} /></span>
          <div><h2>Jenkins</h2><p>Testleri çalıştıran sunucu. Yöneticin tarafından sunucu ayarlarından yapılandırılır ve tüm kullanıcılar için ortaktır; her koşu yine yalnızca başlatan kişinin alanına kaydedilir.</p></div>
          {connections?.jenkins.configured ? <span className="connection-state is-on"><CheckCircle2 aria-hidden="true" size={14} /> Hazır</span> : <span className="connection-state">Yapılandırılmamış · yerel motor kullanılır</span>}
        </header>
      </section>
    </div>
  );
}
