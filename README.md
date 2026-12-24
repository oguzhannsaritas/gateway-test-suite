# Gateway-TestSuite

Çok kullanıcılı, kodsuz uçtan uca test paneli. Senaryoları elle kurar ya da tarayıcıdan kaydedersin; panel bunları yerel motorda veya Jenkins'te çalıştırır, her adımın ekran görüntüsünü ve oturum videosunu saklar, sonucu Slack'e gönderir.

**Bir sunucuya kuracaksan [KURULUM.md](KURULUM.md) ile başla.** Panel, MongoDB ve Jenkins tek komutla (`./kur.sh`) Docker üzerinde kurulur; HTTPS, yedek ve güncelleme de orada. Aşağıdaki [Kurulum](#kurulum) bölümü kendi bilgisayarın içindir.

## Özellikler

- **Hesaplar ve çalışma alanları:** Kullanıcı adı ve şifreyle kayıt/giriş. Her hesabın kendi çalışma alanı vardır; testler, sonuçlar, görseller, videolar ve kayıtlar yalnızca o alanda görünür.
- **Ekip:** Profil sekmesinden başka kullanıcıları **yönetici** (tam yetki) veya **ziyaretçi** (yalnızca görüntüleme) olarak davet et, yetkileri değiştir, üyeleri çıkar. Hesabı olmayan kişi davet bağlantısıyla kayıt olur; hesabı olan kişi bağlantıyı açıp giriş yapınca ya da kodu **Profil → Davet koduyla katıl** alanına yapıştırınca alana katılır. Çıkarılan ya da ziyaretçiye düşürülen üyenin gönderdiği bekleyen davetler iptal olur.
- **Test türleri:** E2E/UI, API trafiği gözlemi, Speed (Load/TTFB/FCP), System (health check) ve Stress. Hepsi tek senaryo hattında karıştırılabilir.
- **Tarayıcı kaydı:** Gezinme, tıklama, yazma, işaretleme, seçim ve Enter adımlarını canlı yakalar. Her kullanıcının kendi kayıt oturumu vardır.
- **Canlı yürütme:** Adımlar çalışırken anlık işaretlenir; yerel motorda da Jenkins'te de aynı motor kullanılır.
- **Kanıt:** Her adımın tam sayfa ekran görüntüsü ve 1920×1080 oturum videosu. Arşivde kartları seçip toplu silebilirsin.
- **Backend alanı:** Backend ekibinin kendi API testlerini yazdığı ortam. Testler JavaScript, Python veya Go ile (ya da kodsuz istek zinciriyle) yazılır, tarayıcı açmadan koşar; ortamlar (staging/production), gizli değişkenler, cURL'den teste dönüştürme ve terminalden çalıştırma içerir.
- **Slack:** Kullanıcı kendi bot token'ını ve kanalını bağlar; özet, log, ekran görüntüsü ve videodan istediklerini gönderir. Otomatik koşularda hangi testlerin haber vereceğini test başına seçersin.

## Kurulum

Gereksinimler: Node.js 20.19+, MongoDB 4.4+ (sürücü 7.x; ya da dosya tabanlı depolama), isteğe bağlı Jenkins LTS ve ffmpeg.

```bash
npm install
npx playwright install chromium ffmpeg
cp .env.example .env      # değerleri düzenle
npm run start             # API :5003 + arayüz :5173
```

`http://127.0.0.1:5173/register` adresinden ilk hesabı oluştur. **İlk kayıt olan hesap**, hesap sistemi eklenmeden önce veritabanında bulunan testleri, koşuları ve medyayı devralır.

Testler: `npm test` · Derleme: `npm run build` · İkisi birden: `npm run check`

## Yapılandırma (`.env`)

| Değişken | Açıklama |
| --- | --- |
| `PORT`, `HOST` | API adresi. Proxy (ör. Nginx) aynı makinedeyse de `127.0.0.1` kalır. |
| `TRUST_PROXY` | API bir reverse proxy arkasındaysa `true`. Proxy, `X-Forwarded-For` başlığına bağlanan kişinin adresini yazmalıdır. |
| `PANEL_URL` | Panel bir alt yolda açılacaksa tam adresi, örneğin `https://sirket.com/test-suite`. Değişince arayüz yeniden derlenmeli. Alan adının kökünde açılıyorsa gerekmez. |
| `VITE_HOST` | Geliştirme arayüzünün dinlediği adres (varsayılan `127.0.0.1`). |
| `VITE_ALLOWED_HOSTS` | Geliştirme arayüzünü açabilecek ek adresler, virgülle ayrılır (ör. ngrok adresi). |
| `VITE_API_URL` | Arayüzün API adresi. `/` = aynı köken (önerilen). |
| `CORS_ORIGIN` | Yalnızca arayüz API'ye başka bir kökenden ulaşıyorsa gerekir. |
| `ALLOW_REGISTRATION` | `false` yapılırsa yalnızca davet bağlantısıyla kayıt olunur. |
| `SYSTEM_ADMIN_PASSWORD_HASH` | Sistem yöneticisinin (**AdminGateway**) parola özeti. Boşsa bu hesap kapalıdır. Nasıl üretildiği [KURULUM-DOCKERSIZ.md](KURULUM-DOCKERSIZ.md#5-ayarlar) içinde. |
| `APP_SECRET` | Slack ve GitHub token'larını ve gizli ortam değerlerini şifreleyen anahtar. Boşsa `server/data/app-secret.key` içinde üretilir; üretimde uzun rastgele bir değer ver. |
| `MONGODB_URI`, `MONGODB_DATABASE` | MongoDB bağlantısı. |
| `MONGODB_DISABLED` | `true` = her şey `server/data` altındaki JSON dosyalarında tutulur. |
| `RUNNER_MODE` | Varsayılan `jenkins`. `local` geliştirme içindir. `auto` tarayıcı koşularında yerel motora dönebilir. |
| `JENKINS_JOB_URL`, `JENKINS_USER`, `JENKINS_TOKEN` | Jenkins job'u ve servis hesabı. |
| `JENKINS_SOURCE_DIR` | Jenkins'in uygulamayı kopyalayacağı klasör. Satır yoksa ve Jenkins aynı makinedeyse otomatik bu proje olur. Job kodu Git'ten alıyorsa satırı boş değerle bırak. |
| `JENKINS_URL`, `JENKINS_LAST_BUILD_URL` | Nadiren gerekir: `JENKINS_JOB_URL`'den türetilen uçların yerine geçer. Job adresi değişince bunları da kaldır ya da güncelle. |
| `JENKINS_QUEUE_TIMEOUT_MS`, `JENKINS_RUN_TIMEOUT_MS`, `JENKINS_POLL_INTERVAL_MS` | Jenkins kuyruğunda en uzun bekleme (6 saat), en uzun koşu (30 dakika) ve durum sorma aralığı (1,5 sn). |
| `HEADLESS`, `PLAYWRIGHT_HEADLESS` | `false` yapılırsa yerel motor test tarayıcısını ekranda gösterir. İkisi de varsa `PLAYWRIGHT_HEADLESS` geçerlidir. |
| `MAX_LOCAL_RUNS` | Yerel motorun aynı anda çalıştıracağı tarayıcı sayısı (varsayılan 4). Fazlası sıraya girer. |
| `MAX_RUNS_PER_USER` | Kullanıcı başına çalışan ve sırada bekleyen isteklerin toplam sınırı (varsayılan 3). Her kullanıcı için tek test çalışır, diğerleri sırayla başlar. |
| `STEP_TIMEOUT_MS`, `NAVIGATION_TIMEOUT_MS` | Bir tarayıcı adımının (varsayılan 15 sn) ve sayfa yüklemesinin (varsayılan 45 sn) en uzun süresi. |
| `MAX_STRESS_DURATION_SEC`, `MAX_STRESS_REQUESTS` | Bir stress testinin isteyebileceği en uzun süre (300 sn) ve toplam istek (100 000). |
| `JENKINS_REQUEST_TIMEOUT_MS`, `JENKINS_INITIAL_DELAY_MS`, `JENKINS_ARTIFACT_MAX_*` | Jenkins isteklerinin zaman aşımı, ilk kuyruk kontrolünden önceki bekleme ve build'den geri alınan kanıtların sınırları. |
| `JSON_BODY_LIMIT` | API'nin kabul ettiği en büyük JSON gövdesi (varsayılan `2mb`). |
| `STATS_TIME_ZONE` | Kontrol odasındaki "bugün" ve trend grafiklerinin gün sınırı (varsayılan `Europe/Istanbul`). |
| `FFMPEG_PATH` | İsteğe bağlı ffmpeg yolu. Tam ffmpeg varsa video H.264/MP4, yoksa Playwright'ın ffmpeg'iyle yüksek bit hızlı WebM kaydedilir. |

## Üretime alma

Sunucu kurulumu [KURULUM.md](KURULUM.md) içinde anlatılır. Servis kurmadan denemek için `npm run start:prod` arayüzü derler ve API ile aynı porttan (`5003`) sunar.

Jenkins tek bir servis hesabıyla tetiklenir. Koşunun kime ait olduğu panelde tutulur, build açıklamasında da başlatan kullanıcı görünür. Her koşu ayrı bir build ve ayrı bir çalışma klasöründe çalışır.

### Cloudflare arkasındaki siteler

Cloudflare, Playwright tarayıcısını bot sayıp durdurabilir. Panel bu denetimi aşmaz; site sahibinin test makinesine izin vermesi gerekir. İzin hem tarayıcı kaydında hem test koşularında geçerlidir.

1. Makineye sabit bir çıkış IP'si ver. Testler ayrı bir Jenkins agent'ında koşuyorsa onun çıkış IP'si de gerekir.
2. Site sahibi, Cloudflare hesabında bu IP için **Allow** eylemli bir [IP Access kuralı](https://developers.cloudflare.com/waf/tools/ip-access-rules/) ekler. Bu kurallar ücretsiz planda da vardır ve eşleşen istekte [Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/) devreye girmez.
3. Sitede [Super Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/super-bot-fight-mode/) açıksa aynı IP için **Skip** eylemli bir WAF kuralı gerekir.
4. Turnstile kutusu sitenin kendi formundaysa, test ortamında Cloudflare'in [test anahtarları](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) kullanılır.

### Kapasite

Jenkins aynı anda executor sayısı kadar build çalıştırır; fazlası Jenkins kuyruğunda bekler ve panelde "Sırada" olarak görünür. Bekleyen koşu zaman aşımına düşmez (sınır 6 saat), Jenkins sırası gelince çalıştırır ve sonuç panele alınır. Çok sayıda eşzamanlı kullanıcı için Jenkins'e ek agent makineler bağla; her koşu bir Chromium ve bir video kodlayıcı çalıştırır, executor başına yaklaşık 2 GB bellek ayır.

> **Tarayıcı kaydı hakkında:** Kayıt tarayıcısı, API'nin çalıştığı makinede çalışır; panelin içinde gösterilir ve oradan kullanılır. Başka bir bilgisayardan (ngrok, sunucu adresi) kayıt yapabilmek için sistem yöneticisi **Hesap yönetimi → Kullanıcılar** listesinde o kişiye **Uzaktan kayıt** izni vermelidir, çünkü tarayıcı sunucunun ağından gezinir. Dosya seçme ve takvim gibi işletim sistemi pencereleri panelde gösterilmez.

## Jenkins (yerel)

`./kur.sh` Jenkins'i kendisi hazırlar, bu bölüm yalnızca elle kurulan Jenkins içindir. İlk açılış ve yönetici hesabı [KURULUM-DOCKERSIZ.md, 9.2](KURULUM-DOCKERSIZ.md#92-aç-ve-ayarla), başka hesaplar ve güvenlik ayarları [9.8](KURULUM-DOCKERSIZ.md#98-hesaplar-ve-güvenlik) bölümünde.

1. `Gateway-TestSuite` adında bir **Pipeline** job oluştur. Ayar sayfasındaki **Pipeline** bölümünde **Definition** alanı **Pipeline script** olsun, **Script** kutusuna [Jenkinsfile](Jenkinsfile) dosyasının tamamını yapıştır, **Use Groovy Sandbox** işaretli kalsın. Kaydet.
2. **Build Now** düğmesine bir kez bas. Bu ilk çalıştırma `TEST_NAME veya SCENARIO_B64 geçersiz.` yazıp başarısız olur ve job'un parametreleriyle eski build'leri silme ayarını tanımlar. Bunları elle girme.
3. Kullanıcı menüsü → **Security** → **API Token** ile token üret.
4. `.env` içine `JENKINS_JOB_URL`, `JENKINS_USER`, `JENKINS_TOKEN` yaz ve API'yi yeniden başlat. Job'a başka bir ad verdiysen `JENKINS_JOB_URL` o adla bitmeli.

Tarayıcı koşuları için job Playwright senaryosunu çalıştırır. Ekran görüntüleri, video ve sonuç dosyası artifact olarak arşivlenir ve uygulamaya alınır. Backend koşuları için aşağıdaki agent ve Credentials ayarları kullanılır. Betik Jenkins'te kopya olarak durduğu için `Jenkinsfile` değiştiğinde **Script** kutusunu da güncelle. Sunucu kurulumunda buna gerek yoktur, Jenkins betiği depodan okur ([KURULUM-DOCKERSIZ.md, 9.4](KURULUM-DOCKERSIZ.md#94-test-işi)).

Yerel job ayrı bir Backend agent kullanıyorsa, panelin `JENKINS_SOURCE_DIR` değerini ve Jenkins genel ortamındaki (**Manage Jenkins → System → Global properties → Environment variables**) `GTS_LOCAL_SOURCE_DIR` değerini aynı mutlak proje yoluna ayarla. Pipeline Backend için gereken dosyaları agent'a Jenkins üzerinden aktarır. SCM kullanan bir job için bu ayarlara gerek yoktur.

## Slack

1. <https://api.slack.com/apps> adresinde bir uygulama oluştur.
2. **OAuth & Permissions** altında bot'a `chat:write` ve `files:write` izinlerini ekle, uygulamayı çalışma alanına kur.
3. **Bot User OAuth Token** (`xoxb-…`) değerini ve kanal kimliğini (`C…`) panelde **Bağlantılar** sekmesine gir.
4. Kanalda `/invite @bot-adı` yaz.

Sonuç göndermek için Sonuç arşivi veya Testi çalıştır ekranındaki **Slack'e gönder** düğmesini kullan.

## Backend alanı (API testleri)

Kenar çubuğundaki **Backend** grubu backend ekibinin alanıdır. Panel hazır test vermez; ekip kendi endpoint'inin testini kendisi yazar, API değiştiğinde de kendi script'ini günceller. Testler tarayıcı açmadan, doğrudan HTTP ile koşar.

### 1. Ortamı tanımla

**Backend → Ortamlar** sayfasında bir ortam oluştur (ör. `Staging`) ve adresleri, hesapları, anahtarları değişken olarak gir. Şifre ve anahtarları kilit simgesiyle **gizli** işaretle: şifrelenerek saklanır, arayüze geri gönderilmez, koşu kayıtlarında `[REDACTED]` olarak maskelenir. Aynı test, ortam değiştirilerek staging'de de production'da da koşar.

**Gateway · Staging** preset'i Core ve Edge adreslerini doldurur. Paneldeki All Apps kartlarını test etmek için `{{core_url}}/applications` kullan. Staging'de Public API testi yazacaksan `public_url` değişkenine `https://staging.example.com/public/api/v1` biçimindeki kendi staging adresini gir. Editörde uç listesini görmek istersen `public_openapi_url` değişkenine aynı sunucunun `/public/openapi.json` adresini gir. **Gateway · Production** preset'i Public API taban adresini de doldurur.

### 2. Testi yaz

**Yeni API testi** iki biçim sunar:

**JavaScript.** Düz JavaScript; üst düzeyde `await` kullanılabilir. Her `test()` sonuçta ayrı bir satırdır, attığı istekler ve yanıtları altında görünür; başarısız doğrulama script'teki satır numarasıyla raporlanır.

```js
const core = http.client({ baseUrl: env.core_url });
const login = await core.post("/auth/token", { json: { email: env.panel_email, password: env.panel_password } });
expect(login).toHaveStatus(200);
const api = core.client({ headers: { Authorization: "Bearer " + secret(login.json.data.accessToken) } });

test("liste sayfalı döner", async () => {
  const res = await api.get("/applications", { query: { pageNumber: 1, pageSize: 10 } });
  expect(res).toHaveStatus(200);
  expect(res.json.data.length).toBeLessThanOrEqual(10);
});
```

| Araç | İşlevi |
| --- | --- |
| `test(ad, fn)`, `test.skip`, `test.only` | Test tanımlar |
| `http.get/post/put/patch/delete(url, { query, headers, json, form, body, timeoutMs })` | İstek atar; `status`, `headers`, `json`, `text`, `durationMs` döner |
| `http.client({ baseUrl, headers })` | Taban adresli, ortak başlıklı istemci |
| `expect(x)` | `toBe`, `toEqual`, `toBeType`, `toContain`, `toMatch`, `toHaveProperty`, `toHaveLength`, `toBeEmpty`, `toBeOneOf`, `toBeSorted`, sayısal karşılaştırmalar, `toSatisfy`, `.not`; yanıtlar için `toHaveStatus`, `toHaveHeader` |
| `env.ad` | Ortamın ve testin değişkenleri |
| `secret(değer)` | Çalışma anında üretilen değeri (token) kayıtlarda maskeler |
| `retry(fn, { attempts, delayMs })`, `sleep(ms)`, `log(…)` | Sonradan oluşan sonucu bekleme, not düşme |
| `crypto.hmacSha256(anahtar, veri)`, `sha256`, `uuid`, `base64` | İmza ve özet; ör. webhook için `X-Hub-Signature-256` |
| `files.png()`, `files.text(…)`, `files.fromBase64(…)` | Yükleme uçları için dosya; `FormData`'ya ekleyip `body` olarak gönderilir |

İkili yanıtlar (medya indirme) `res.bytes` ve `res.sizeBytes` ile okunur.

**Uçlar sekmesi.** Ortama `openapi_url` (ve istenirse `public_openapi_url`) değişkeni eklenirse editör servisin yayındaki OpenAPI dökümünü okur; listeden bir uç seçildiğinde yolu, zorunlu parametreleri ve gövde alanlarıyla bir test iskeleti eklenir. Döküm her açılışta yeniden okunduğu için yeni eklenen uçlar kendiliğinden görünür.

Editörün yanındaki panel parçacıklar (giriş, sayfalama, hata zarfı, retry…), `env` değişkenleri ve **cURL → test** dönüştürücü sunar. Script `.js` olarak indirilebilir ve dosyadan açılabilir.

**İstek zinciri.** Kod yazmadan: istek ekle, doğrulamaları (HTTP durumu, JSON alanı, başlık, gövde, süre) ve yanıttan çıkarılacak değişkenleri formdan tanımla.

**Python ve Go.** Editörün üstünden dili seç. Python tek bir `.py` dosyasında `unittest.TestCase`, Go tek bir `_test.go` dosyasında `testing` kullanır. Standart kütüphane yeterli. Python ortam değerlerini `env["core_url"]` gibi okur. Go bunları `GTS_TEST_ENV` ile gösterilen JSON dosyasından okur. Sonuçta her testin durumu, çıktısı ve süresi görünür. Uçlar ve cURL, seçili dilde HTTP testleri üretir. Python ve Go'da yeni test dosyanın sonuna eklenir ve Go için gereken import'lar eklenir. cURL ile gelen Authorization, Cookie ve yaygın API anahtarı başlıkları ortam değişkenleriyle doldurulur. Oluşan koddaki değişken adlarını, örnek parametreleri ve beklenen durum kodunu kontrol et. Yapılandırılmış HTTP istek ve yanıt ayrıntıları JavaScript koşularında gösterilir.

### Backend için Jenkins

1. `gateway-backend` etiketli, Backend işlerine ayrılmış bir Jenkins agent oluştur. Agent'ın kullanımını etiketi açıkça isteyen işlerle sınırla. Agent üzerinde güncel Node.js (izin modelini destekleyen bir sürüm), npm, Python 3 ve Go kurulu ve PATH üzerinden erişilebilir olsun. Python ve Go agent üzerinde doğrudan çalışır. Agent'ın staging adreslerine erişebilmesi gerekir.
2. Ortamda gizli olarak işaretlenen satırlar varsa Jenkins job'unun erişebildiği alanda bir **Secret text** oluştur. Kimliğini Ortamlar ekranından kopyala (`gts-backend-<ortam UUID>`). Secret text, değişken adlarını anahtar ve değerlerini metin olarak içeren bir JSON nesnesidir. Örnek biçim `{"password":"…"}`. Panelde gizli satırların adlarını tanımla ve Jenkins'te değerleri yönet. Önceden panelde kaydedilmiş gizli değerleri Jenkins Credentials'da yeniden tanımla.
3. **Dene**, kaydedilmiş koşular ve otomatik tetiklemeler aynı job'u kullanır. Sonuç `test-results/gateway-backend-result.json` olarak arşivlenir ve panele alınır.

TestSuite tek dosyayı standart kütüphaneyle çalıştırır. Core reposundaki pytest ve Edge reposundaki paket testleri kendi repo/CI akışında çalışır.

### 3. Dene, kaydet, çalıştır

**Çalıştır (dene)** testi koşturup yanıtları gösterir; denemeler arşive yazılmaz. **Kaydet**'ten sonra test **API testleri** listesinden seçilen ortamda çalıştırılır (listede **Ortam yok** seçilirse test kayıtlı varsayılan ortama düşmez, ortamsız koşar); koşu Sonuç arşivine düşer ve Slack'e gönderilebilir. Otomatik çalıştırma için **Bağlantılar**'dan backend deposunu bağla ve testin tetikleyici dalını (ör. `develop`) seç.

### Terminalden ve CI'dan

Aynı script'ler panel olmadan da koşar; böylece testler backend deposunda, kodun yanında tutulabilir:

```bash
npm run api-test -- tests/applications.test.js --env-file .env.staging
npm run api-test -- tests/*.test.js --env core_url=http://localhost:8000/api/v1 --timeout 300
```

Başarısız test varsa çıkış kodu 1'dir.

### Kapsam

HTTP üzerinden görünen her şey sınanabilir: panel API'si (JWT), Public API (secret key), Edge mesajlaşma (uygulama anahtarı), imzalı webhook alımı, dosya yükleme, medya indirme, sağlık uçları ve on-prem kurulumun adresleri. Şunlar bu ortamın dışındadır: Redis, NATS, ClickHouse ve Postgres'in iç durumu; tüketici job'ları; Gateway'in müşteri webhook'una yaptığı çağrılar (test bir çağrı alamaz, yalnızca atar); Meta OAuth penceresi gerektiren akışlar. Bunların etkisi bir HTTP ucundan okunabiliyorsa `retry` ile beklenip doğrulanır.

### Güvenlik

JavaScript script'leri ayrı bir Node sürecinde, Node izin modeli ve süre sınırıyla çalışır. Python ve Go script'leri agent'ın işletim sistemi yetkileriyle çalışır. Bu işler için controller'dan ayrı, tek executor'lı ve her koşudan sonra yenilenen agent kullan. Ortam gizli değerleri Jenkins Credentials üzerinden çözülür. Build parametreleri yalnızca gizli alan adlarını, gizli olmayan ortam değişkenlerini ve senaryoyu taşır. Script'e verilen kimlik bilgileri ve ağ erişimi için yalnızca test yetkileri kullan. Panelde test yazma yetkisini güvenilir ekip üyelerine ver.

## GitHub ile otomatik çalıştırma

1. GitHub'da **Settings → Developer settings → Personal access tokens → Fine-grained tokens** ile izlenecek depo için **Contents: Read-only** yetkili bir token oluştur. Testi GitHub Actions'a bağlayacaksan **Actions: Read-only** yetkisini de ver.
2. Panelde **Bağlantılar** sekmesine token'ı ve depoyu (`sahip/depo-adi`) gir.
3. **Testler** veya **API testleri** sekmesinde bir testi aç, neyin başlatacağını seç: **Dala yeni commit gelince** ya da **GitHub Actions başarıyla bitince** (iş akışını da seç). Dalları (ör. `master`, `develop`) işaretleyip **Tetikleyiciyi kaydet**. Yalnızca dal seçtiğin testler kendiliğinden çalışır.

Sunucu bağlı depoların dallarını yaklaşık dakikada bir yoklar (`GITHUB_POLL_INTERVAL_MS`, en az 15 sn). Bir dala yeni commit geldiğinde ya da seçilen iş akışı o dalda başarıyla bittiğinde, bunu seçen testler sırayla çalışır. Webhook kullanılmadığı için sunucunun internetten erişilebilir olması gerekmez. Commit tetikleyicisi dağıtımın bitmesini beklemez; yeni sürümü test etmek istiyorsan dağıtım iş akışını seç. İlk yoklama yalnızca mevcut durumu kaydeder, eski commit ve iş akışları için koşu başlatmaz.

## Otomatik haber verme ve karşılaştırma

Zamanlanmış ve GitHub ile başlayan koşular yalnızca **Haber ver** düğmesi açık olan testlerde bildirilir. Testin ayrıntısında her otomatik koşudan sonra mı, yalnızca sorun olduğunda mı haber verileceğini ve Slack'e gidecek içeriği seçersin. Elle başlattığın koşular için **Bağlantılar** sekmesindeki Slack tercihi geçerlidir.

Jenkins'e ulaşılamaması gibi bir nedenle sonuç üretemeyen koşu arşive **Çalıştırılamadı** durumuyla ve nedeniyle yazılır; başarı oranını etkilemez.

API testlerinin ayrıntısında ve Sonuç arşivi'nde her koşu, aynı testin aynı ortamdaki son 10 tamamlanmış koşusuyla karşılaştırılır: yeni bozulan, düzelen ve yavaşlayan adımlar ile yük ve hız ölçümleri gösterilir.

## Mimari

```
src/                      React arayüzü (Vite)
  lib/api.js              API istemcisi ve oturum token'ı
  components/account/     giriş/kayıt, profil, bağlantılar, Slack'e gönder
  components/dashboard-page/  panel sayfaları
server/
  server.js               uygulamanın kurulumu
  http.js                 oturum ve yetki ara katmanları
  routes/                 auth · account · tests (+recorder) · runs (+media, dashboard)
  storage/collection.js   MongoDB ve JSON dosyası için ortak koleksiyon arayüzü
  services/
    accounts.js           kullanıcılar, oturumlar, üyelikler, davetler
    workspaces.js         çalışma alanına özel depolar
    executor.js           tüm test türlerini çalıştıran tek motor
    runs.js               koşu koordinatörü (yerel/Jenkins, canlı durum, kalıcılık)
    jenkins.js            Jenkins tetikleme, takip ve artifact indirme
    media.js              ekran görüntüsü/video depolama ve sahiplik
    video-recorder.js     yüksek kaliteli oturum videosu
    slack.js              Slack API
  browser/                tarayıcı kayıt süreci
  utils/                  adım normalleştirme, doğrulama, uygulama, gizli veri maskeleme

Backend alanı: `server/runner/script-child.mjs` (script API'si, yalıtılmış süreç), `server/services/script-runner.js`, `api-engine.js` (istek zinciri motoru), `environments.js`, `routes/backend.js`, `bin/api-test.mjs` (terminal koşucusu), `src/components/backend/`.
```

Her veri kaydı bir `workspaceId` taşır ve rotalar depolara yalnızca oturumun çalışma alanına bağlanmış hâliyle ulaşır; bir isteğin başka bir alanın verisine erişmesi mümkün değildir. Şifreler scrypt ile özetlenir, oturum token'larının yalnızca özeti saklanır, Slack token'ları AES-256-GCM ile şifrelenir.

### Backend testlerinde Schedule

Backend testleri listesinden testi genişletip **Schedule · zamanlanmış çalıştırma** alanında 1–24 saat arasından bir aralık seç ve **Zamanlamayı kaydet** düğmesine bas. Testin tamamı, kayıtlı varsayılan ortamı ve değişkenleriyle koşar. İlk koşu kaydetme anından seçilen süre sonra başlar; yeniden kaydetmek başlangıcı yeniler. GitHub bağlantısı gerekmez. Zamanlama durumunu kapatıp kaydederek sonraki koşuları durdurabilirsin; başlamış koşu devam eder.

Sunucu açık olmalıdır. Zamanlamalar yaklaşık 30 saniyede bir kontrol edilir ve mevcut Jenkins/yerel motor üzerinden çalışır; kuyruk koşunun başlamasını geciktirebilir. Sunucu kapalıyken kaçırılan saatler topluca çalıştırılmaz: açılınca bir koşu yapılır, sonra sıradaki aralığa geçilir. Aynı test zaten çalışıyorsa tamamlanması beklenir. Sonuçlar normal arşivde `schedule` tetikleyicisiyle saklanır. Başlatma girişimi önceden kalıcı olarak işaretlenir; belirsiz bir isteğin tekrar gönderilmesini önlemek için çöken/başlatılamayan koşu aynı aralıkta otomatik yeniden gönderilmez. Sonuç, testte **Haber ver** açıksa bildirilir.

### İstek doğrulaması, deneme geçmişi ve kanıt uyarıları

İstek zincirinde doğrulama bırakılmamışsa motor varsayılan HTTP 2xx kontrolü ekler; açıkça tanımlanan 400/401 gibi negatif test beklentileri korunur. Sonuçlarda her tekrar denemenin zamanı, süresi, maskelenmiş istek/yanıtı ve doğrulamaları ayrı görüntülenir. Sonradan geçen istek ilk denemede geçmiş gibi gösterilmez.

GET/HEAD/OPTIONS dışındaki isteklerde birden çok deneme için **Seçenekler → Bu isteğin tekrar gönderilmesine izin ver** seçilmelidir. İzin yoksa motor tek deneme yapar ve uyarı yazar; bu kural eski testlere de uygulanır. İşlem idempotent değilse otomatik tekrar aynı işlemi çoğaltabilir.

E2E ve performans adımının sonucu ekran görüntüsünden bağımsızdır. Görüntü alma veya arşive aktarma hatası `screenshotStatus` / `screenshotError` alanlarıyla ve adım uyarısıyla kaydedilir; gerçek uygulama hatasının üstüne yazılmaz. Uyarılar log filtresinden ayrıca seçilebilir.
