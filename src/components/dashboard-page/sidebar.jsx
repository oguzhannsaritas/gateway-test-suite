import { NavLink, useLocation } from "react-router-dom";
import {
  BookOpenText,
  ChevronDown,
  Gauge,
  FilePenLine,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  RadioTower,
  Route,
  Workflow,
  TableProperties,
  Images,
  Plug,
  ListChecks,
  UserRound,
  ServerCog,
  Braces,
  KeyRound,
  UsersRound,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import BrandLogo from "../ui/brand-logo";
import { useAuth } from "../account/auth-context";

const groups = [
  {
    label: "Genel",
    items: [{ to: "/", label: "Kontrol odası", caption: "Kalite özeti", icon: Gauge, end: true }],
  },
  {
    label: "Oluştur",
    items: [
      { to: "/manuel", label: "Manuel test", caption: "Adımları tasarla", icon: Route },
      { to: "/edit-test", label: "Testi düzenle", caption: "Kayıtlı rotayı aç", icon: FilePenLine },
      { to: "/record", label: "Tarayıcı kaydı", caption: "Etkileşimi yakala", icon: RadioTower },
    ],
  },
  {
    label: "Çalıştır ve incele",
    items: [
      { to: "/tests", label: "Testler", caption: "Schedule ve Slack", icon: ListChecks },
      { to: "/run", label: "Testi çalıştır", caption: "Canlı yürütme", icon: PlayCircle },
      { to: "/all-results", label: "Sonuç arşivi", caption: "Koşular ve kanıtlar", icon: TableProperties },
      { to: "/test-media", label: "Test Görüntü Arşivi", caption: "Ekran görüntüsü ve videolar", icon: Images },
    ],
  },
  {
    label: "Backend",
    items: [
      { to: "/backend", label: "API testleri", caption: "Çalıştır ve otomatikleştir", icon: ServerCog, end: true },
      { to: "/backend/edit", label: "Yeni API testi", caption: "Script ya da istek zinciri", icon: Braces },
      { to: "/backend/environments", label: "Ortamlar", caption: "Adresler ve anahtarlar", icon: KeyRound },
    ],
  },
  {
    label: "Hesap",
    items: [
      { to: "/profile", label: "Profil", caption: "Şifre, ekip ve yetkiler", icon: UserRound },
      { to: "/connections", label: "Bağlantılar", caption: "Slack, GitHub, Jenkins", icon: Plug },
    ],
  },
  {
    label: "Kaynaklar",
    items: [{ to: "/guide", label: "Saha rehberi", caption: "Kurulum ve kullanım", icon: BookOpenText }],
  },
];

// Pages whose whole purpose is writing a test; a visitor could open them but
// every save would be refused.
const WRITE_ONLY = new Set(["/manuel", "/edit-test", "/record", "/backend/edit"]);
const readOnly = (list) => list
  .map((group) => ({ ...group, items: group.items.filter(({ to }) => !WRITE_ONLY.has(to)) }))
  .filter((group) => group.items.length);

function SidebarContent({ onClose, connected, collapsed = false, onToggleCollapsed, mobile = false, groupState, toggleGroup }) {
  const navId = useId();
  const { pathname } = useLocation();
  const { systemAdmin, adminWorkspace, canWrite } = useAuth();
  const visibleGroups = systemAdmin ? [
    { label: "Yönetim", items: [{ to: "/admin", label: "Hesap yönetimi", caption: "Kullanıcılar, testler ve koşular", icon: UsersRound }] },
    ...(adminWorkspace ? groups.filter(({ label }) => label !== "Hesap").map((group) => ({
      ...group, items: group.items.filter(({ to }) => to !== "/record"),
    })) : []),
  ] : canWrite ? groups : readOnly(groups);
  return (
    <>
      <div className="brand-lockup">
        <div className="brand-mark" aria-hidden="true"><BrandLogo size={40} /><span /></div>
        <div className="brand-lockup__name"><strong>Gateway</strong><small>TestSuite</small></div>
        {!mobile ? (
          <button
            className="icon-button sidebar__collapse"
            aria-label={collapsed ? "Kenar çubuğunu genişlet" : "Kenar çubuğunu daralt"}
            aria-expanded={!collapsed}
            onClick={onToggleCollapsed}
          >
            {collapsed ? <PanelLeftOpen aria-hidden="true" size={21} /> : <PanelLeftClose aria-hidden="true" size={21} />}
          </button>
        ) : null}
        <button className="icon-button sidebar__close" aria-label="Menüyü kapat" onClick={onClose}>
          <PanelLeftClose aria-hidden="true" size={19} />
        </button>
      </div>
      <nav className="sidebar__nav" aria-label="Ana menü">
        {visibleGroups.map((group) => {
          const expanded = collapsed || (groupState[group.label] ?? group.items.some((item) => item.to === pathname));
          const panelId = `${navId}-${group.items[0].to.replaceAll("/", "-")}`;
          return (
            <div className="sidebar__group" key={group.label}>
              <button type="button" className="sidebar__section-label" aria-expanded={expanded}
                aria-controls={panelId} onClick={() => toggleGroup(group.label, !expanded)}>
                <span>{group.label}</span><ChevronDown aria-hidden="true" size={15} />
              </button>
              <div id={panelId} className="sidebar__disclosure" data-expanded={expanded} inert={!expanded}>
                <div className="sidebar__links">
                  {group.items.map(({ icon: Icon, ...item }) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      aria-label={collapsed ? item.label : undefined}
                      onClick={onClose}
                      className={({ isActive }) => cn("nav-item", isActive && "is-active")}
                    >
                      <Icon className="nav-item__icon" aria-hidden="true" size={17} />
                      <span><strong>{item.label}</strong><small>{item.caption}</small></span>
                    </NavLink>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </nav>
      <div className={`sidebar__status ${connected ? "is-online" : "is-offline"}`}>
        <div className="sidebar__status-icon" aria-hidden="true"><Workflow aria-hidden="true" size={16} /></div>
        <div><span>Çalışma motoru</span><strong>{connected ? "Bağlı ve hazır" : "Bağlantı bekleniyor"}</strong></div>
        <i aria-hidden="true" />
      </div>
      <p className="sidebar__version">GATEWAY-TESTSUITE / v2.0.0</p>
    </>
  );
}

export default function Sidebar({ open, onClose, connected, collapsed, onToggleCollapsed }) {
  const mobileRef = useRef(null);
  const [groupState, setGroupState] = useState({});
  const toggleGroup = (label, expanded) => setGroupState((previous) => ({ ...previous, [label]: expanded }));

  useEffect(() => {
    if (!open) return undefined;
    const previouslyFocused = document.activeElement;
    const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusableItems = () => [...(mobileRef.current?.querySelectorAll(focusableSelector) || [])]
      .filter((item) => !item.closest("[inert]") && item.getClientRects().length);
    const focusFirst = () => focusableItems()[0]?.focus();
    const frame = window.requestAnimationFrame(focusFirst);

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !mobileRef.current) return;
      const focusable = focusableItems();
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [open, onClose]);

  return (
    <>
      <aside className={`sidebar sidebar--desktop${collapsed ? " is-collapsed" : ""}`}>
        <SidebarContent groupState={groupState} toggleGroup={toggleGroup} onClose={onClose} connected={connected} collapsed={collapsed} onToggleCollapsed={onToggleCollapsed} />
      </aside>
      <AnimatePresence>
        {open ? (
          <>
            <motion.button
              className="sidebar-backdrop"
              aria-label="Menüyü kapat"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={onClose}
            />
            <motion.aside
              ref={mobileRef}
              className="sidebar sidebar--mobile"
              role="dialog"
              aria-modal="true"
              aria-label="Ana menü"
              initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            >
              <SidebarContent groupState={groupState} toggleGroup={toggleGroup} onClose={onClose} connected={connected} mobile />
            </motion.aside>
          </>
        ) : null}
      </AnimatePresence>
    </>
  );
}
