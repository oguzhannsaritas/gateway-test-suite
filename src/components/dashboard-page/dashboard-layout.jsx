import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Eye, Menu, Wifi, WifiOff } from "lucide-react";
import { motion } from "framer-motion";
import Sidebar from "./sidebar";
import NotificationDropdown from "./NotificationDropdown";
import PreferencesDropdown from "./preferences-dropdown";
import UserMenu from "./user-menu";
import InfoTip from "../ui/info-tip";
import { useUiPreferences } from "../ui/ui-preferences";
import { getHealth } from "../../lib/api";
import { useAuth } from "../account/auth-context";
const AdminAccountSelect = lazy(() => import("../account/admin-dashboard").then(
  (module) => ({ default: module.AdminAccountSelect }),
));

const PAGE_META = {
  "/admin": { eyebrow: "Yönetim / Hesaplar", title: "Hesap yönetimi", info: "Hesapların kayıtlı testlerini, koşularını ve çalışma alanlarını incele." },
  "/": { eyebrow: "Genel / Kalite özeti", title: "Kontrol odası", info: "Çalışma alanının günlük özeti: bugünkü koşular, başarı oranı, 14 günlük eğilim ve en çok çalışan testler. Bir karta tıklayarak ilgili ekrana geçebilirsin." },
  "/manuel": { eyebrow: "Oluştur / Manuel", title: "Manuel test", info: "Önce test türünü seç, soldaki konsoldan adım ekle; adımlar sağdaki hatta sıralanır. Sürükleyerek sırayı değiştir, senaryoya ad verip kaydet." },
  "/edit-test": { eyebrow: "Oluştur / Düzenle", title: "Testi düzenle", info: "Kayıtlı bir testi listeden seç; adımlarını sil, yeniden sırala veya yenilerini ekle. Aynı adla kaydedersen test güncellenir, farklı ad verirsen yeni bir test oluşur." },
  "/record": { eyebrow: "Oluştur / Kayıt", title: "Tarayıcı kaydı", info: "Başlangıç adresini yazıp kaydı başlat; açılan tarayıcıda yaptığın tıklama, yazma ve seçimler anında adım olarak listelenir. Duraklatıp devam edebilir, istemediğin adımı silebilir, kaydı bitirince test olarak kaydedebilirsin." },
  "/tests": { eyebrow: "Çalıştır / Otomasyon", title: "Testler", info: "Kayıtlı testlerin listesi. Bir testi açıp hangi GitHub dalı güncellendiğinde kendiliğinden çalışacağını ve bitince Slack'e ekran görüntüsü, video ve logdan hangilerinin gönderileceğini seç." },
  "/run": { eyebrow: "Çalıştır / Canlı", title: "Test yürütme", info: "Kayıtlı bir testi seç ve çalıştır. Adımlar canlı olarak işaretlenir; koşu bitince loglar, ekran görüntüleri ve video burada açılır. Sonucu Slack'e gönderebilirsin." },
  "/all-results": { eyebrow: "İncele / Arşiv", title: "Test sonuçları", info: "Bu çalışma alanındaki tüm koşuların listesi. Ada, tarihe ve duruma göre filtrele; bir satırı açarak adım loglarını gör ve sonucu Slack'e gönder." },
  "/test-media": { eyebrow: "İncele / Görsel kanıt", title: "Test Görüntü Arşivi", info: "Koşuların ürettiği ekran görüntüleri ve videolar. Karta tıklayınca büyür; kartları işaretleyip seçtiklerini tek seferde silebilir, filtreyle eşleşenlerin tümünü seçebilirsin." },
  "/backend": { eyebrow: "Backend / API testleri", title: "API testleri", info: "Backend ekibinin alanı. Kayıtlı API testlerini seçtiğin ortamda çalıştır, hangi dal güncellenince kendiliğinden koşacağını seç ve sonucu Slack’e gönder." },
  "/backend/edit": { eyebrow: "Backend / Editör", title: "API testi", info: "JavaScript, Python veya Go ile script yazabilir ya da istek zinciri kurabilirsin. “Dene” testi çalıştırır ve sonucu gösterir." },
  "/backend/environments": { eyebrow: "Backend / Ortamlar", title: "Ortamlar", info: "Staging ve production gibi ortamların adreslerini ve anahtarlarını tanımla. Gizli olarak işaretlenen değerler şifrelenerek saklanır ve bir daha arayüze gönderilmez." },
  "/guide": { eyebrow: "Kaynaklar / Rehber", title: "Saha rehberi", info: "Test oluşturma, çalıştırma, otomasyon ve sonuçları inceleme adımları." },
  "/profile": { eyebrow: "Hesap / Profil", title: "Profil", info: "Görünen adını ve şifreni değiştir, ekip üyelerini yönetici veya ziyaretçi olarak davet et, yetkilerini düzenle." },
  "/connections": { eyebrow: "Hesap / Bağlantılar", title: "Bağlantılar", info: "Slack kanalını bağlayarak sonuçları ekibine gönder; GitHub deponu bağlayarak dal güncellendiğinde testleri otomatik çalıştır." },
};

export default function DashboardLayout() {
  const location = useLocation();
  const { t } = useUiPreferences();
  const { canWrite, systemAdmin, adminWorkspace } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => window.localStorage.getItem("gts-sidebar-collapsed") === "true");
  const [connected, setConnected] = useState(null);
  const meta = PAGE_META[location.pathname] || PAGE_META["/"];

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.title = `${t(meta.title)} · Gateway-TestSuite`;
  }, [meta.title, t]);

  useEffect(() => {
    window.localStorage.setItem("gts-sidebar-collapsed", String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        await getHealth();
        if (active) setConnected(true);
      } catch {
        if (active) setConnected(false);
      }
    };
    check();
    const timer = window.setInterval(check, 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  if (systemAdmin && location.pathname !== "/admin"
      && (!adminWorkspace || ["/profile", "/connections", "/record"].includes(location.pathname))) {
    return <Navigate to="/admin" replace />;
  }

  return (
    <div className={`app-shell${sidebarCollapsed ? " sidebar-is-collapsed" : ""}`}>
      <a href="#main-content" className="skip-link">İçeriğe geç</a>
      <Sidebar
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        connected={connected}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((value) => !value)}
      />
      <div className="app-shell__body">
        <header className={`topbar${systemAdmin ? " topbar--admin" : ""}`}>
          <div className="topbar__identity">
            <button className="icon-button topbar__menu" aria-label="Menüyü aç" onClick={() => setMobileOpen(true)}>
              <Menu aria-hidden="true" size={20} />
            </button>
            <div>
              <p className="eyebrow"><span>{meta.eyebrow}</span><code>{location.pathname}</code></p>
              <div className="topbar__title"><h1>{meta.title}</h1><InfoTip title={meta.title}><span>{meta.info}</span></InfoTip></div>
            </div>
          </div>
          <div className="topbar__actions">
            {canWrite || systemAdmin ? null : <div className="connection-chip is-readonly" title="Bu çalışma alanında ziyaretçisin: test oluşturamaz, çalıştıramaz ve silemezsin."><Eye aria-hidden="true" size={14} /><span>Yalnızca görüntüleme</span></div>}
            <div className={`connection-chip ${connected ? "is-online" : "is-offline"}`}>
              {connected ? <Wifi aria-hidden="true" size={14} /> : <WifiOff aria-hidden="true" size={14} />}
              <span>{connected ? "Motor bağlı" : "Motor çevrimdışı"}</span>
            </div>
            {systemAdmin ? <Suspense fallback={null}><AdminAccountSelect /></Suspense> : null}
            <PreferencesDropdown />
            {!systemAdmin || adminWorkspace ? <NotificationDropdown /> : null}
            <UserMenu />
          </div>
        </header>
        <motion.main
          id="main-content"
          className="page-content"
          key={location.pathname}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        >
          <Suspense fallback={<p role="status">{t("Yükleniyor…")}</p>}>
            <Outlet />
          </Suspense>
        </motion.main>
      </div>
    </div>
  );
}
