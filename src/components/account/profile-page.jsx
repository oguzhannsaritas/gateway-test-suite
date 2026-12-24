import { useUiPreferences } from "../ui/ui-preferences";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, Copy, KeyRound, MailPlus, ShieldCheck, Trash2, TriangleAlert, UserRound, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import InfoTip from "../ui/info-tip";
import * as api from "../../lib/api";
import { BASE_PATH } from "../../lib/base-path";
import { copyText, getErrorMessage } from "../../lib/utils";
import { useAuth } from "./auth-context";

const ROLE_LABELS = { owner: "Sahip", admin: "Yönetici", visitor: "Ziyaretçi" };
const ROLE_OPTIONS = [
  { value: "admin", label: "Yönetici · tam yetki" },
  { value: "visitor", label: "Ziyaretçi · yalnızca görüntüleme" },
];
const inviteLink = (code) => `${window.location.origin}${BASE_PATH}/register?invite=${encodeURIComponent(code)}`;
/** Accept a bare code or a whole invite link. */
function inviteCodeFrom(input) {
  const raw = String(input || "").trim();
  try { return new URL(raw).searchParams.get("invite") || raw; } catch { return raw; }
}

async function copy(text, message) {
  try {
    await copyText(text);
    toast.success(message);
  } catch { toast.error("Panoya kopyalanamadı."); }
}

export default function ProfilePage() {
  const { date, t } = useUiPreferences();
  const auth = useAuth();
  const [displayName, setDisplayName] = useState(auth.user.displayName);
  const [savingProfile, setSavingProfile] = useState(false);
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [savingPassword, setSavingPassword] = useState(false);
  const [members, setMembers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [inviteDraft, setInviteDraft] = useState({ username: "", role: "visitor" });
  const [inviting, setInviting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [params] = useSearchParams();
  const linkCode = params.get("invite") || "";
  const [codeDraft, setCodeDraft] = useState(linkCode);
  const [codeInvite, setCodeInvite] = useState(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!linkCode) return;
    setCodeDraft(linkCode);
    api.previewInvite(linkCode).then(setCodeInvite).catch((error) => toast.error(getErrorMessage(error, "Davet bağlantısı geçersiz.")));
  }, [linkCode]);

  const load = useCallback(async () => {
    try {
      const [nextMembers, nextInvitations, nextInvites] = await Promise.all([
        api.getMembers(),
        api.getInvitations(),
        auth.canManage ? api.getInvites() : Promise.resolve([]),
      ]);
      setMembers(nextMembers);
      setInvitations(nextInvitations);
      setInvites(nextInvites);
    } catch (error) { toast.error(getErrorMessage(error, "Hesap bilgileri yüklenemedi.")); }
  }, [auth.canManage]);

  useEffect(() => { void load(); }, [load, auth.workspace?.id]);

  const run = async (action, success, fallback) => {
    try {
      const result = await action();
      if (success) toast.success(success);
      return result;
    } catch (error) {
      toast.error(getErrorMessage(error, fallback));
      return null;
    }
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    setSavingProfile(true);
    const next = await run(() => api.updateProfile({ displayName }), "Profil güncellendi.", "Profil güncellenemedi.");
    if (next) auth.adopt(next);
    setSavingProfile(false);
  };

  const savePassword = async (event) => {
    event.preventDefault();
    if (passwords.newPassword !== passwords.confirm) return toast.error("Yeni şifreler birbiriyle aynı değil.");
    setSavingPassword(true);
    const done = await run(() => api.changePassword(passwords), "Şifren değişti. Diğer cihazlardaki oturumlar kapatıldı.", "Şifre değiştirilemedi.");
    if (done) setPasswords({ currentPassword: "", newPassword: "", confirm: "" });
    setSavingPassword(false);
  };

  const invite = async (event) => {
    event.preventDefault();
    setInviting(true);
    const created = await run(
      () => api.createInvite({ role: inviteDraft.role, ...(inviteDraft.username ? { username: inviteDraft.username } : {}) }),
      null,
      "Davet oluşturulamadı.",
    );
    if (created) {
      setInviteDraft((current) => ({ ...current, username: "" }));
      await copy(inviteLink(created.code), "Davet oluşturuldu, bağlantısı panoya kopyalandı.");
      await load();
    }
    setInviting(false);
  };

  const changeRole = async (member, role) => {
    const next = await run(() => api.updateMemberRole(member.id, role), `${member.displayName} artık ${ROLE_LABELS[role].toLowerCase()}.`, "Yetki değiştirilemedi.");
    if (next) setMembers(next);
  };
  const remove = async (member) => {
    const next = await run(() => api.removeMember(member.id), `${member.displayName} çalışma alanından çıkarıldı.`, "Üye çıkarılamadı.");
    if (next) setMembers(next);
  };
  const revoke = async (item) => {
    const next = await run(() => api.revokeInvite(item.id), "Davet iptal edildi.", "Davet iptal edilemedi.");
    if (next) setInvites(next);
  };
  // Joining switches the active workspace. Like the workspace menu, reload so
  // no page keeps data (or unsaved steps) of the previous workspace.
  const enterWorkspace = (session) => {
    auth.adopt(session);
    window.location.assign(`${BASE_PATH}/`);
  };
  const accept = async (item) => {
    const next = await run(() => api.acceptInvitation({ id: item.id }), `${item.workspaceName} alanına katıldın.`, "Davet kabul edilemedi.");
    if (next) enterWorkspace(next);
  };
  const joinWithCode = async (event) => {
    event.preventDefault();
    const code = inviteCodeFrom(codeDraft);
    if (!code) return;
    setJoining(true);
    const next = await run(() => api.acceptInvitation({ code }), "Çalışma alanına katıldın.", "Davet kabul edilemedi.");
    setJoining(false);
    if (next) enterWorkspace(next);
  };
  const decline = async (item) => {
    const next = await run(() => api.declineInvitation(item.id), "Davet reddedildi.", "Davet reddedilemedi.");
    if (next) setInvitations(next);
  };

  // The oldest admin inherits the workspace; without one, its data is erased.
  const heir = auth.workspace.id === auth.user.id
    ? members.filter((member) => member.role === "admin").sort((a, b) => String(a.joinedAt).localeCompare(String(b.joinedAt)))[0]
    : null;
  const closeDelete = () => { if (!deleting) { setDeleteOpen(false); setDeletePassword(""); } };
  const deleteAccount = async (event) => {
    event.preventDefault();
    setDeleting(true);
    try {
      const result = await api.deleteAccount(deletePassword);
      toast.success(result.transferredTo ? `Hesabın silindi; çalışma alanın @${result.transferredTo} kullanıcısına devredildi.` : "Hesabın ve tüm verilerin silindi.");
      await auth.logout();
    } catch (error) {
      toast.error(getErrorMessage(error, "Hesap silinemedi."));
      setDeleting(false);
    }
  };

  return (
    <div className="account-page">
      <header className="page-heading"><h2>Profil</h2></header>
      {invitations.length ? (
        <section className="account-card account-card--notice">
          <header><MailPlus aria-hidden="true" size={18} /><div><h2>Bekleyen davetlerin</h2><p>Kabul ettiğinde o çalışma alanına geçersin; kendi alanın yerinde durur.</p></div></header>
          <ul className="account-list">
            {invitations.map((item) => (
              <li key={item.id}>
                <div><strong translate="no">{item.workspaceName}</strong><small>{item.invitedBy || "Bir üye"} seni {ROLE_LABELS[item.role].toLowerCase()} olarak davet etti</small></div>
                <div className="account-list__actions">
                  <Button size="sm" onClick={() => accept(item)}><Check size={14} /> Kabul et</Button>
                  <Button size="sm" variant="ghost" onClick={() => decline(item)}><X size={14} /> Reddet</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {auth.systemAdmin ? null : (
        <form className={`account-card${linkCode ? " account-card--notice" : ""}`} onSubmit={joinWithCode}>
          <header><MailPlus aria-hidden="true" size={18} /><div><h2>Davet koduyla katıl</h2><p>{codeInvite ? `${codeInvite.workspaceName} alanına ${ROLE_LABELS[codeInvite.role]?.toLowerCase() || "üye"} olarak davet edildin.` : "Sana iletilen davet bağlantısını ya da kodunu yapıştır."}</p></div></header>
          <label className="field"><span>Davet kodu ya da bağlantısı</span><input value={codeDraft} onChange={(event) => setCodeDraft(event.target.value)} placeholder="https://…/register?invite=…" autoComplete="off" /></label>
          <Button type="submit" loading={joining} disabled={!codeDraft.trim()}><Check size={14} /> Katıl</Button>
        </form>
      )}

      <div className="account-grid">
        <form className="account-card" onSubmit={saveProfile}>
          <header><UserRound aria-hidden="true" size={18} /><div><h3>Profil bilgileri</h3><p>Ekip üyelerinin göreceği bilgiler.</p></div></header>
          <label className="field"><span>Kullanıcı adı</span><input value={auth.user.username} disabled /></label>
          <label className="field"><span>Görünen ad</span><input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={60} required /></label>
          <dl className="account-facts">
            <div><dt>Etkin çalışma alanı</dt><dd>{auth.workspace.name}</dd></div>
            <div><dt>Bu alandaki yetkin</dt><dd><span className={`role-badge is-${auth.workspace.role}`}>{ROLE_LABELS[auth.workspace.role]}</span></dd></div>
          </dl>
          <Button type="submit" loading={savingProfile} disabled={displayName.trim() === auth.user.displayName}>Profili kaydet</Button>
        </form>

        <form className="account-card" onSubmit={savePassword}>
          <header><KeyRound aria-hidden="true" size={18} /><div><h2>Şifre değiştir</h2><p>Değişiklikten sonra diğer cihazlardaki oturumların kapanır.</p></div></header>
          <label className="field"><span>Mevcut şifre</span><input type="password" autoComplete="current-password" value={passwords.currentPassword} onChange={(event) => setPasswords((current) => ({ ...current, currentPassword: event.target.value }))} required /></label>
          <label className="field"><span>Yeni şifre</span><input type="password" autoComplete="new-password" minLength={8} placeholder="En az 8 karakter" value={passwords.newPassword} onChange={(event) => setPasswords((current) => ({ ...current, newPassword: event.target.value }))} required /></label>
          <label className="field"><span>Yeni şifre tekrar</span><input type="password" autoComplete="new-password" value={passwords.confirm} onChange={(event) => setPasswords((current) => ({ ...current, confirm: event.target.value }))} required /></label>
          <Button type="submit" loading={savingPassword}>Şifreyi güncelle</Button>
        </form>
      </div>

      <section className="account-card">
        <header>
          <Users aria-hidden="true" size={18} />
          <div>
            <h2>Ekip ve yetkiler <InfoTip title="Yetki seviyeleri"><span><b>Yönetici</b> test oluşturur, düzenler, çalıştırır, siler ve üyeleri yönetir. <b>Ziyaretçi</b> testleri, sonuçları ve görselleri yalnızca görüntüler.</span></InfoTip></h2>
            <p>{auth.workspace.name} içindeki testleri ve sonuçları görebilen kişiler.</p>
          </div>
        </header>

        {auth.canManage ? (
          <form className="invite-form" onSubmit={invite}>
            <label className="field"><span>Kullanıcı adı <small>isteğe bağlı</small></span><input value={inviteDraft.username} onChange={(event) => setInviteDraft((current) => ({ ...current, username: event.target.value.replace(/\s+/gu, "") }))} placeholder="Boş bırakırsan bağlantıyı alan herkes katılabilir" autoCapitalize="none" spellCheck="false" /></label>
            <label className="field"><span>Yetki</span><Select value={inviteDraft.role} onValueChange={(role) => setInviteDraft((current) => ({ ...current, role }))} options={ROLE_OPTIONS} ariaLabel="Davet yetkisi" /></label>
            <Button type="submit" loading={inviting}><MailPlus size={15} /> Davet et</Button>
          </form>
        ) : <p className="account-hint"><ShieldCheck aria-hidden="true" size={15} /> Bu alanda ziyaretçisin; üyeleri yalnızca yöneticiler davet edebilir.</p>}

        <ul className="account-list">
          {members.map((member) => (
            <li key={member.id}>
              <span className="account-avatar" aria-hidden="true">{member.displayName.slice(0, 2).toUpperCase()}</span>
              <div><strong><span translate="no">{member.displayName}</span>{member.isSelf ? " (sen)" : ""}</strong><small>@{member.username} · {t(`${date(member.joinedAt, { year: "numeric" })} tarihinde katıldı`)}</small></div>
              <div className="account-list__actions">
                {auth.canManage && member.role !== "owner" && !member.isSelf ? (
                  <>
                    <Select value={member.role} onValueChange={(role) => changeRole(member, role)} options={ROLE_OPTIONS} ariaLabel={`${member.displayName} yetkisi`} />
                    <button type="button" className="icon-button" aria-label={`${member.displayName} üyesini çıkar`} onClick={() => remove(member)}><Trash2 aria-hidden="true" size={15} /></button>
                  </>
                ) : <span className={`role-badge is-${member.role}`}>{ROLE_LABELS[member.role]}</span>}
              </div>
            </li>
          ))}
        </ul>

        {invites.length ? (
          <>
            <h3 className="account-subtitle">Bekleyen davetler</h3>
            <ul className="account-list">
              {invites.map((item) => (
                <li key={item.id}>
                  <span className="account-avatar is-pending" aria-hidden="true"><MailPlus size={15} /></span>
                  <div><strong>{item.username ? `@${item.username}` : "Bağlantıyla davet"}</strong><small>{ROLE_LABELS[item.role]} · {t(`${date(item.expiresAt, { year: "numeric" })} tarihine kadar geçerli`)}</small></div>
                  <div className="account-list__actions">
                    <Button size="sm" variant="soft" onClick={() => copy(inviteLink(item.code), "Davet bağlantısı kopyalandı.")}><Copy size={14} /> Bağlantıyı kopyala</Button>
                    <button type="button" className="icon-button" aria-label="Daveti iptal et" onClick={() => revoke(item)}><Trash2 aria-hidden="true" size={15} /></button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>
      <section className="account-card account-card--danger">
        <header><TriangleAlert aria-hidden="true" size={18} /><div><h2>Hesabı sil</h2><p>Hesabın kalıcı olarak silinir. Kendi çalışma alanında bir yönetici varsa testler ve sonuçlar ona devredilir; yoksa tüm test senaryoları, sonuçlar, loglar, ekran görüntüleri ve videolar silinir. Ziyaretçilerin kendi hesapları yerinde kalır.</p></div></header>
        <Button variant="danger" onClick={() => setDeleteOpen(true)}><Trash2 size={15} /> Hesabımı sil</Button>
      </section>

      {deleteOpen ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && closeDelete()}>
          <form className="share-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-account-title" onSubmit={deleteAccount}>
            <button type="button" className="share-dialog__close icon-button" aria-label="Kapat" disabled={deleting} onClick={closeDelete}><X aria-hidden="true" size={16} /></button>
            <header><span className="connection-logo is-danger"><TriangleAlert aria-hidden="true" size={18} /></span><div><h2 id="delete-account-title">Hesabın silinsin mi?</h2><p>Bu işlem geri alınamaz.</p></div></header>
            <p className="delete-account__note">{auth.workspace.id !== auth.user.id
              // Members of the workspace on screen are not the ones who decide
              // what happens to the user's own workspace, so don't guess here.
              ? <>Şu an başka bir çalışma alanındasın; bu alandaki veriler silinmez, yalnızca buradan çıkarılırsın. <b>Kendi çalışma alanın</b> oradaki en eski yöneticiye devredilir; yöneticisi yoksa içindeki tüm testler, sonuçlar ve görseller kalıcı olarak silinir.</>
              : heir
                ? <>Çalışma alanındaki tüm testler, sonuçlar ve görseller <b>{heir.displayName}</b> (@{heir.username}) kullanıcısına devredilecek.</>
                : <>Çalışma alanındaki <b>tüm test senaryoları, sonuçlar, loglar, ekran görüntüleri ve videolar kalıcı olarak silinecek.</b></>}</p>
            <label className="field"><span>Onaylamak için şifreni yaz</span><input type="password" autoComplete="current-password" autoFocus required value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} /></label>
            <div className="share-dialog__actions">
              <Button variant="ghost" size="sm" disabled={deleting} onClick={closeDelete}>Vazgeç</Button>
              <Button type="submit" variant="danger" size="sm" loading={deleting} disabled={!deletePassword}><Trash2 size={14} /> Evet, hesabımı sil</Button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
