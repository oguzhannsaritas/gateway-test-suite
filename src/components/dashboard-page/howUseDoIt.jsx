import { ArrowUpRight, Braces, ListChecks, PlayCircle, RadioTower, Route } from "lucide-react";
import { Link } from "react-router-dom";

const routes = [
  {
    icon: Route, title: "Manuel test oluştur", to: "/manuel", action: "Manuel testi aç",
    text: "Test türünü seç, adımları ekle ve senaryoyu kaydet. Daha sonra Kayıtlı testler listesinden Düzenle ile doğrudan açabilirsin.",
  },
  {
    icon: RadioTower, title: "Tarayıcıdan kaydet", to: "/record", action: "Tarayıcı kaydını aç",
    text: "Başlangıç adresini gir ve kaydı başlat. Açılan Chromium’da akışı uygula, yakalanan adımları kontrol et ve kaydı senaryo olarak kaydet.",
  },
  {
    icon: Braces, title: "API testi oluştur", to: "/backend/edit", action: "API editörünü aç",
    text: "İstek zinciri kur veya JavaScript, Python ya da Go ile script yaz. Ortamı seçip Dene ile sonucu kontrol et. Testi kaydettikten sonra API testleri listesinden çalıştır.",
  },
  {
    icon: PlayCircle, title: "Testi çalıştır ve sonucu incele", to: "/run", action: "Çalıştırma ekranını aç",
    text: "Kayıtlı senaryoyu seçip çalıştır. Adımları ve sonucu burada izle. Geçmiş koşulara Sonuç arşivinden, ekran görüntüsü ve videolara Test Görüntü Arşivinden ulaş.",
  },
  {
    icon: ListChecks, title: "Otomatik çalıştırma ayarla", to: "/connections", action: "Bağlantıları aç",
    text: "Bağlantılar bölümünden GitHub deposunu bağla. Kayıtlı test veya API testi satırını açıp tetikleyici dalları seç. Slack bağlıysa otomatik koşunun sonucunu kanala gönderebilirsin.",
  },
];

export default function HowUseDoIt() {
  return (
    <section className="guide-route-grid" aria-labelledby="guide-workflows-title">
      <header className="guide-route-grid__heading"><h2 id="guide-workflows-title">Test akışları</h2></header>
      {routes.map(({ icon: Icon, title, text, to, action }) => (
        <article className="guide-route" key={to}>
          <div className="guide-route__top"><Icon aria-hidden="true" size={18} /></div>
          <div className="guide-route__copy"><h3>{title}</h3><p>{text}</p></div>
          <Link className="button button--ghost guide-route__link" to={to}><span>{action}<ArrowUpRight aria-hidden="true" size={14} /></span></Link>
        </article>
      ))}
    </section>
  );
}
