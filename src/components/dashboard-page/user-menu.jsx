import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, LogOut, Plug, UserRound } from "lucide-react";
import { toast } from "sonner";
import { switchWorkspace } from "../../lib/api";
import { BASE_PATH } from "../../lib/base-path";
import { getErrorMessage } from "../../lib/utils";
import { useAuth } from "../account/auth-context";

const ROLE_LABELS = { owner: "Sahip", admin: "Yönetici", visitor: "Ziyaretçi" };

export default function UserMenu() {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => !ref.current?.contains(event.target) && setOpen(false);
    const escape = (event) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  const change = async (workspace) => {
    if (workspace.id === auth.workspace.id) return;
    try {
      auth.adopt(await switchWorkspace(workspace.id));
      setOpen(false);
      // Every page caches its own workspace data; reload so nothing leaks across.
      window.location.assign(`${BASE_PATH}/`);
    } catch (error) { toast.error(getErrorMessage(error, "Çalışma alanı değiştirilemedi.")); }
  };

  return (
    <div className="user-menu" ref={ref}>
      <button type="button" className="user-menu__trigger" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <span className="account-avatar" aria-hidden="true">{auth.user.displayName.slice(0, 2).toUpperCase()}</span>
        <span className="user-menu__name"><strong>{auth.user.displayName}</strong><small>{auth.systemAdmin ? "Sistem yöneticisi" : ROLE_LABELS[auth.workspace?.role]}</small></span>
        <ChevronDown aria-hidden="true" size={14} />
      </button>
      {open ? (
        <div className="user-menu__popover" role="menu">
          <header><strong>{auth.user.displayName}</strong><small>@{auth.user.username}</small></header>
          {auth.workspaces.length > 1 ? (
            <div className="user-menu__group">
              <span>Çalışma alanı</span>
              {auth.workspaces.map((workspace) => (
                <button type="button" role="menuitemradio" aria-checked={workspace.id === auth.workspace.id} key={workspace.id} onClick={() => change(workspace)}>
                  <span><b>{workspace.name}</b><small>{ROLE_LABELS[workspace.role]}</small></span>
                  {workspace.id === auth.workspace.id ? <Check aria-hidden="true" size={14} /> : null}
                </button>
              ))}
            </div>
          ) : null}
          <div className="user-menu__group">
            {!auth.systemAdmin ? <>
              <Link role="menuitem" to="/profile" onClick={() => setOpen(false)}><UserRound aria-hidden="true" size={15} /> Profil</Link>
              <Link role="menuitem" to="/connections" onClick={() => setOpen(false)}><Plug aria-hidden="true" size={15} /> Bağlantılar</Link>
            </> : null}
            <button type="button" role="menuitem" className="is-danger" onClick={() => auth.logout()}><LogOut aria-hidden="true" size={15} /> Çıkış yap</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
