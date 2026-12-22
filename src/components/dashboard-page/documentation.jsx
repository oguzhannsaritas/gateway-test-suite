import { Link } from "react-router-dom";
import { Accordion, AccordionItem } from "../ui/accordion";
import HowUseDoIt from "./howUseDoIt";

const endpoints = [
  ["POST", "/api/tests", "Senaryoyu kaydet"],
  ["POST", "/api/runs", "Kayıtlı testi çalıştır"],
  ["GET", "/api/runs", "Geçmiş sonuçları listele"],
  ["GET", "/api/media", "Ekran görüntüsü ve videoları listele"],
  ["GET", "/api/notifications", "Koşu bildirimlerini listele"],
];

export default function Documentation() {
  return (
    <div className="guide-page">
      <header className="page-heading">
        <h2>Saha rehberi</h2>
        <p>Test oluşturma, çalıştırma, otomasyon ve sonuçları inceleme adımları.</p>
      </header>

      <HowUseDoIt />

      <div className="guide-columns">
        <section className="guide-section">
          <header><h2>Sık sorulanlar</h2></header>
          <Accordion>
            <AccordionItem title="Hesaplar ve çalışma alanları" defaultOpen>
              <p>Testler, koşular ve kayıtlar çalışma alanına bağlıdır. Profil bölümünden ekibini yönetici veya ziyaretçi olarak davet et. Ziyaretçiler görüntüleme yetkisine sahiptir.</p>
            </AccordionItem>
            <AccordionItem title="API ortamları ve yardımcı panel">
              <p><Link className="text-link" to="/backend/environments">Ortamlar</Link> ekranında servis adreslerini ve gizli değerleri tanımla. Script editöründeki Uçlar sekmesine seçili ortama ait OpenAPI adresini gir. Diğer sekmeler seçili dile uygun parçacıklar, ortam değişkenleri, araçlar ve cURL dönüşümü sunar.</p>
            </AccordionItem>
            <AccordionItem title="Jenkins ve yerel motor">
              <p>Çalıştırma motoru sunucu yapılandırmasıyla belirlenir. Panelde Python ve Go scriptleri için Jenkins agent üzerinde ilgili dilin kurulu olması gerekir. Yeni makineye kurulum adımları proje deposundaki <code>docs/KURULUM.md</code> dosyasındadır.</p>
            </AccordionItem>
            <AccordionItem title="Bildirimler ne gösterir?">
              <p>Üst çubuktaki zil, çalışma alanında elle başlatılan ve GitHub’dan tetiklenen koşuların başarı veya hata bildirimlerini gösterir. Sayaç listede duran bildirimleri sayar. Bildirimi silmek test sonucunu silmez.</p>
            </AccordionItem>
            <AccordionItem title="Slack’e sonuç gönderme">
              <p>Bağlantılar bölümünden Slack kanalını bağla. Sonuç arşivinde veya çalıştırma ekranında <b>Slack’e gönder</b> ile özeti ve varsa log, ekran görüntüsü veya videoyu paylaşabilirsin.</p>
            </AccordionItem>
            <AccordionItem title="Tarayıcıda dayanıklı seçiciler">
              <p>Test adımlarında sabit <code>data-testid</code> veya <code>id</code> kullan. Sıra numarasına dayanan XPath’ler, sayfa düzeni değiştiğinde yanlış öğeyi seçebilir.</p>
            </AccordionItem>
          </Accordion>
        </section>

        <aside className="guide-section guide-endpoints">
          <header><h2>Panelin API uçları</h2><p>Bu işlemler aktif çalışma alanında ve oturum yetkileriyle çalışır.</p></header>
          <ul>
            {endpoints.map(([method, endpoint, description]) => (
              <li key={`${method} ${endpoint}`}>
                <div><span className={`method is-${method.toLowerCase()}`}>{method}</span><code>{endpoint}</code></div>
                <span>{description}</span>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
