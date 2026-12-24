import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, Film, LockKeyhole, UserRound, Users, Workflow } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import BrandLogo from "../ui/brand-logo";
import { getConfig, previewInvite } from "../../lib/api";
import { getErrorMessage } from "../../lib/utils";
import { useAuth } from "./auth-context";
import PreferencesDropdown from "../dashboard-page/preferences-dropdown";
import { useUiPreferences } from "../ui/ui-preferences";

const HIGHLIGHTS = [
  { icon: Workflow, title: "Kodsuz senaryolar", text: "Adımları elle kur ya da tarayıcıdan kaydet; E2E, API, hız, sistem ve yük testleri tek hatta." },
  { icon: Film, title: "Görsel kanıt", text: "Her adımın ekran görüntüsü ve yüksek çözünürlüklü oturum videosu arşivde." },
  { icon: Users, title: "Sana özel alan", text: "Testlerin ve sonuçların yalnızca senin; ekibini yönetici ya da ziyaretçi olarak davet et." },
];
const ROLE_LABEL = { admin: "yönetici", visitor: "ziyaretçi" };

export default function AuthPage({ mode }) {
  const auth = useAuth();
  const { language, t } = useUiPreferences();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const inviteCode = params.get("invite") || "";
  const registering = mode === "register";
  const [form, setForm] = useState({ username: "", displayName: "", password: "", confirm: "" });
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [invite, setInvite] = useState(null);
  const [registrationOpen, setRegistrationOpen] = useState(true);

  useEffect(() => {
    document.title = `${t(registering ? "Kayıt ol" : "Giriş yap")} · Gateway-TestSuite`;
  }, [registering, t]);

  useEffect(() => {
    setError("");
  }, [registering]);

  useEffect(() => {
    getConfig().then((config) => setRegistrationOpen(config.registrationOpen !== false)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!inviteCode) return;
    previewInvite(inviteCode)
      .then((preview) => {
        setInvite(preview);
        if (preview.username) setForm((current) => ({ ...current, username: preview.username }));
      })
      .catch((reason) => setError(getErrorMessage(reason, "Davet bağlantısı geçersiz.")));
  }, [inviteCode]);

  // Someone who already has an account joins through the profile page, which
  // accepts the code for the signed-in user.
  const afterSignIn = inviteCode ? `/profile?invite=${encodeURIComponent(inviteCode)}` : "/";
  if (auth.status === "signed-in") return <Navigate to={afterSignIn} replace />;

  const field = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  // Usernames have no spaces, so a typed or pasted one never reaches the field.
  const usernameField = (event) => setForm((current) => ({ ...current, username: event.target.value.replace(/\s+/gu, "") }));
  const canRegister = registrationOpen || Boolean(inviteCode);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (registering && form.password !== form.confirm) return setError("Şifreler birbiriyle aynı değil.");
    setSubmitting(true);
    try {
      if (registering) {
        await auth.register({
          username: form.username,
          password: form.password,
          displayName: form.displayName,
          ...(inviteCode ? { inviteCode } : {}),
        });
        toast.success("Hesabın hazır. Hoş geldin!");
      } else {
        await auth.login({ username: form.username, password: form.password });
      }
      navigate(registering ? "/" : afterSignIn, { replace: true });
    } catch (reason) {
      setError(getErrorMessage(reason, registering ? "Kayıt tamamlanamadı." : "Giriş yapılamadı."));
    } finally { setSubmitting(false); }
  };

  const switchTo = (target) => navigate(`/${target}${inviteCode ? `?invite=${encodeURIComponent(inviteCode)}` : ""}`);

  return (
    <div className="auth-page">
      <aside className="auth-showcase" aria-hidden="true">
        <div className="auth-brand"><BrandLogo size={44} /><strong>Gateway-TestSuite</strong></div>
        <div className="auth-showcase__copy">
          <h1>Test kontrol odası</h1>
          <p>Senaryolarını kur, çalıştır ve her adımın kanıtını tek panelden takip et.</p>
        </div>
        <ul className="auth-highlights">
          {HIGHLIGHTS.map(({ icon: Icon, title, text }) => (
            <li key={title}><span><Icon size={17} /></span><div><strong>{title}</strong><p>{text}</p></div></li>
          ))}
        </ul>
      </aside>

      <main className="auth-panel">
        <form className="auth-card" onSubmit={submit} noValidate>
          <div className="auth-brand auth-brand--compact"><BrandLogo size={40} /><strong>Gateway-TestSuite</strong></div>
          <header>
            <div className="auth-card__heading">
              <h2>{registering ? "Hesabını oluştur" : "Tekrar hoş geldin"}</h2>
              <PreferencesDropdown />
            </div>
            <p>{registering ? "Birkaç saniyede kendi test alanını aç." : "Panele girmek için kullanıcı bilgilerini yaz."}</p>
          </header>

          {invite ? (
            <div className="auth-invite">
              <Users aria-hidden="true" size={16} />
              {language === "en" ? (
                <span><b translate="no">{invite.invitedBy || "A teammate"}</b> invited you to <b translate="no">{invite.workspaceName}</b> as {invite.role === "admin" ? "an" : "a"} <b>{t(ROLE_LABEL[invite.role]) || invite.role}</b>.</span>
              ) : (
                <span><b translate="no">{invite.invitedBy || "Bir ekip üyesi"}</b> seni <b translate="no">{invite.workspaceName}</b> alanına <b>{ROLE_LABEL[invite.role] || invite.role}</b> olarak davet etti.</span>
              )}
            </div>
          ) : null}
          {registering && !canRegister ? (
            <div className="auth-error" role="alert">Yeni kayıtlar kapalı. Kayıt olmak için bir davet bağlantısına ihtiyacın var.</div>
          ) : null}

          <label className="auth-field">
            <span>Kullanıcı adı {registering ? <small>boşluksuz</small> : null}</span>
            <div><UserRound aria-hidden="true" size={16} /><input value={form.username} onChange={usernameField} autoComplete="username" autoCapitalize="none" spellCheck="false" placeholder="ornek.kullanici" required autoFocus disabled={Boolean(invite?.username) && registering} /></div>
          </label>
          {registering ? (
            <label className="auth-field">
              <span>Görünen ad <small>isteğe bağlı</small></span>
              <div><Users aria-hidden="true" size={16} /><input value={form.displayName} onChange={field("displayName")} autoComplete="name" placeholder="Adın Soyadın" maxLength={60} /></div>
            </label>
          ) : null}
          <label className="auth-field">
            <span>Şifre</span>
            <div>
              <LockKeyhole aria-hidden="true" size={16} />
              <input type={showPassword ? "text" : "password"} value={form.password} onChange={field("password")} autoComplete={registering ? "new-password" : "current-password"} placeholder={registering ? "En az 8 karakter" : "Şifren"} required minLength={registering ? 8 : undefined} />
              <button type="button" className="auth-field__toggle" aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            </div>
          </label>
          {registering ? (
            <label className="auth-field">
              <span>Şifre tekrar</span>
              <div><LockKeyhole aria-hidden="true" size={16} /><input type={showPassword ? "text" : "password"} value={form.confirm} onChange={field("confirm")} autoComplete="new-password" placeholder="Şifreni tekrar yaz" required /></div>
            </label>
          ) : null}

          {error ? <div className="auth-error" role="alert">{error}</div> : null}

          <Button type="submit" loading={submitting} disabled={registering && !canRegister} className="auth-submit">
            {registering ? "Hesabı oluştur" : "Giriş yap"} <ArrowRight size={16} />
          </Button>

          <p className="auth-switch">
            {registering ? "Zaten hesabın var mı?" : "Hesabın yok mu?"}{" "}
            <button type="button" onClick={() => switchTo(registering ? "login" : "register")}>{registering ? "Giriş yap" : "Kayıt ol"}</button>
          </p>
        </form>
        <p className="auth-footnote">Oturumun bu tarayıcıda 30 gün açık kalır.</p>
      </main>
    </div>
  );
}
