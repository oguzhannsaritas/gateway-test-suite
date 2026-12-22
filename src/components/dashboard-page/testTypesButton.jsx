import { Activity, Braces, Gauge, MonitorCheck, Waves } from "lucide-react";
import { cn } from "../../lib/utils";
import InfoTip from "../ui/info-tip";

export const TEST_TYPES = [
  {
    id: "e2e", label: "E2E / UI", detail: "Tarayıcı akışı", icon: MonitorCheck,
    info: "Gerçek bir tarayıcıda kullanıcı akışını yürütür: sayfaya git, tıkla, alan doldur, bekle ve doğrula.",
    usage: "Aksiyonu seç, hedefi (URL, XPath veya görünür metin) ve gerekiyorsa değeri gir, 'Adımı hatta ekle'ye bas. Her adımın ekran görüntüsü ve oturum videosu kaydedilir.",
  },
  {
    id: "api", label: "API", detail: "Tarayıcı trafiği", icon: Braces,
    info: "Tarayıcı adımlarının tetiklediği ağ isteğini izler ve giden veriyi (payload) ya da gelen yanıtı (response) loga yazar. Yeni istek göndermez.",
    usage: "Önce isteği tetikleyen bir E2E adımı ekle (ör. Giriş butonuna tıkla). Sonra HTTP metodunu ve isteğin tam URL'sini yazıp gözlemi hatta ekle.",
  },
  {
    id: "speed", label: "Performans", detail: "Web performansı", icon: Gauge,
    info: "Sayfayı belirlediğin sayıda açar; yüklenme süresi (Load), ilk bayt (TTFB) ve ilk içerik boyaması (FCP) değerlerini ölçer.",
    usage: "Hedef URL'yi, ölçüm sayısını ve milisaniye cinsinden eşikleri gir. Bir ölçüm eşiği aşarsa o ölçüm başarısız sayılır.",
  },
  {
    id: "system", label: "Sistem", detail: "Sağlık kontrolü", icon: Activity,
    info: "Servislerin ayakta olduğunu doğrular: verilen adrese istek atar ve beklenen HTTP durum kodunu kontrol eder.",
    usage: "Kontrole bir ad ver, health URL'sini ve beklenen durum kodunu (genelde 200) gir. Birden fazla kontrol ekleyebilirsin.",
  },
  {
    id: "stress", label: "Yük", detail: "Yük altında", icon: Waves,
    info: "Hedef adrese eşzamanlı istekler göndererek yük altındaki davranışı ölçer; hata oranını ve p95 yanıt süresini raporlar.",
    usage: "URL'yi, eşzamanlı istek sayısını, süreyi ve ramp-up süresini gir. Hata oranı veya p95 eşiği aşılırsa test başarısız olur. Yalnızca kendi sistemlerinde kullan.",
  },
];

export default function TestTypesButton({ value, onChange }) {
  return (
    <div className="test-type-switch" role="radiogroup" aria-label="Test türü">
      {TEST_TYPES.map(({ id, label, detail, icon: Icon, info, usage }) => (
        <button
          type="button"
          role="radio"
          aria-checked={value === id}
          className={cn("test-type-switch__item", value === id && "is-active")}
          key={id}
          onClick={() => onChange(id)}
        >
          <Icon aria-hidden="true" size={17} />
          <span><strong>{label}</strong><small>{detail}</small></span>
          <InfoTip as="span" title={label}>
            <span>{info}</span>
            <span><b>Nasıl çalıştırılır?</b> {usage}</span>
          </InfoTip>
        </button>
      ))}
    </div>
  );
}
