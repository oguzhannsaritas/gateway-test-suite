// Turkish UI copy and its English equivalent. Code and API payloads stay in their original form.
const entries = `
İlk denemede geçmedi; yeniden denemeyle geçti.|Failed initially; passed after retry.
Özel doğrulama yok; varsayılan HTTP 2xx kontrolü uygulandı.|No custom assertions; the default HTTP 2xx check was applied.
Tekrar gönderme izni verilmediği için bu istek yalnızca bir kez denendi.|This request was attempted once because permission to resend was not granted.
Bu isteğin tekrar gönderilmesine izin ver (aynı işlemi birden fazla kez oluşturabilir).|Allow this request to be resent (it may create the same operation more than once).

Schedule · zamanlanmış çalıştırma|Schedule · recurring runs
Zamanlamayı etkinleştir|Enable schedule
Çalıştırma aralığı|Run interval
Zamanlamayı kaydet|Save schedule
Zamanlama kaydedildi.|Schedule saved.
Zamanlama kaydedilemedi.|Could not save schedule.
Kayıtlı zamanlama kapalı.|Saved schedule is off.
Testin tamamı kayıtlı ortamıyla çalışır. İlk koşu kaydettikten sonra seçilen aralık dolunca başlar. Sunucu açık olmalıdır; GitHub bağlantısı gerekmez.|The whole test runs using its saved environment. The first run starts after the selected interval. The server must be running; no GitHub connection is required.

Test kontrol odası|Test control room
Her sürümü|Every release
kanıtla|verify
yayınla.|ship it.
Senaryolarını kur, çalıştır ve her adımın kanıtını tek panelden takip et.|Build and run your scenarios, then review evidence for every step in one panel.
Kodsuz senaryolar|No-code scenarios
Adımları elle kur ya da tarayıcıdan kaydet; E2E, API, hız, sistem ve yük testleri tek hatta.|Build steps manually or record them in the browser. Run E2E, API, performance, system and load tests in one place.
Görsel kanıt|Visual evidence
Her adımın ekran görüntüsü ve yüksek çözünürlüklü oturum videosu arşivde.|Find screenshots for each step and high-resolution session videos in the archive.
Sana özel alan|Your own workspace
Testlerin ve sonuçların yalnızca senin; ekibini yönetici ya da ziyaretçi olarak davet et.|Keep your tests and results private, or invite teammates as admins or visitors.
URL'ye git|Go to URL
Metni doğrula|Assert text
Şifren|Your password
Şifreyi göster|Show password
Şifreyi gizle|Hide password
Adın Soyadın|Full name
Şifreni tekrar yaz|Repeat your password
En az 8 karakter|At least 8 characters
ornek.kullanici|example.user
Çalıştır ve otomatikleştir|Run and automate
Çalışma alanının günlük özeti: bugünkü koşular, başarı oranı, 14 günlük eğilim ve en çok çalışan testler. Bir karta tıklayarak ilgili ekrana geçebilirsin.|Daily workspace overview with today's runs, pass rate, 14-day trend and most-run tests. Select a card to open its page.
koşu|run
koşu · %|runs · %
Yerel motor hazır|Local runner ready
14 günlük koşu güvenilirliği|14-day run reliability
Manuel kurulum veya tarayıcı kaydı|Manual setup or browser recording
Ana menü|Main menu
Bugünün test istatistikleri|Today's test statistics
Son on dört gün geçen ve kalan Jenkins build trendi|Pass and fail trend for Jenkins builds over the last 14 days
Bildirimi sil|Dismiss notification
Test başarısız|Test failed
Test başarılı|Test passed
Test tamamlandı|Test completed
senaryo /|scenario /
Motor|Runner
YEREL MOTOR|LOCAL RUNNER
KANIT|EVIDENCE
Kalan|Failed
Manuel senaryo|Manual scenario
Önce test türünü seç, soldaki konsoldan adım ekle; adımlar sağdaki hatta sıralanır. Sürükleyerek sırayı değiştir, senaryoya ad verip kaydet.|Choose a test type, then add steps from the console on the left. Drag to reorder steps on the right, then name and save the scenario.
Gerçek bir tarayıcıda kullanıcı akışını yürütür: sayfaya git, tıkla, alan doldur, bekle ve doğrula.|Run a user flow in a real browser: navigate, click, fill fields, wait and assert.
Nasıl çalıştırılır?|How to run it
Aksiyonu seç, hedefi (URL, XPath veya görünür metin) ve gerekiyorsa değeri gir, 'Adımı hatta ekle'ye bas. Her adımın ekran görüntüsü ve oturum videosu kaydedilir.|Choose an action, enter the target (URL, XPath or visible text) and any required value, then select Add step to flow. Screenshots and session video are recorded.
Tarayıcı adımlarının tetiklediği ağ isteğini izler ve giden veriyi (payload) ya da gelen yanıtı (response) loga yazar. Yeni istek göndermez.|Watch a request triggered by a browser step and log its payload or response. This does not send a new request.
Önce isteği tetikleyen bir E2E adımı ekle (ör. Giriş butonuna tıkla). Sonra HTTP metodunu ve isteğin tam URL'sini yazıp gözlemi hatta ekle.|Add an E2E step that triggers the request, such as clicking Sign in. Then enter the HTTP method and full URL and add the observation to the flow.
Sayfayı belirlediğin sayıda açar; yüklenme süresi (Load), ilk bayt (TTFB) ve ilk içerik boyaması (FCP) değerlerini ölçer.|Open a page repeatedly and measure load time, time to first byte (TTFB) and first contentful paint (FCP).
Hedef URL'yi, ölçüm sayısını ve milisaniye cinsinden eşikleri gir. Bir ölçüm eşiği aşarsa o ölçüm başarısız sayılır.|Enter the target URL, number of samples and thresholds in milliseconds. A sample fails if it exceeds a threshold.
Servislerin ayakta olduğunu doğrular: verilen adrese istek atar ve beklenen HTTP durum kodunu kontrol eder.|Check that a service is up by sending a request and verifying the expected HTTP status.
Kontrole bir ad ver, health URL'sini ve beklenen durum kodunu (genelde 200) gir. Birden fazla kontrol ekleyebilirsin.|Name the check and enter the health URL and expected status (usually 200). You can add multiple checks.
Hedef adrese eşzamanlı istekler göndererek yük altındaki davranışı ölçer; hata oranını ve p95 yanıt süresini raporlar.|Send concurrent requests to measure behavior under load, including error rate and p95 response time.
URL'yi, eşzamanlı istek sayısını, süreyi ve ramp-up süresini gir. Hata oranı veya p95 eşiği aşılırsa test başarısız olur. Yalnızca kendi sistemlerinde kullan.|Enter the URL, concurrency, duration and ramp-up time. The test fails if the error rate or p95 exceeds its threshold. Use only on systems you own.
örn. checkout-kritik-yol|e.g. checkout-critical-path
Logda gösterilecek veri|Data to show in logs
Ölçüm sayısı|Sample count
Load eşiği (ms)|Load threshold (ms)
TTFB eşiği (ms)|TTFB threshold (ms)
FCP eşiği (ms)|FCP threshold (ms)
Eşiklerden biri aşılırsa ölçüm başarısız sayılır.|A sample fails if it exceeds any threshold.
İsteği ekle|Add request
Kontrol adı|Check name
Eşzamanlı istek|Concurrent requests
Süre (sn)|Duration (s)
Hata eşiği (%)|Error threshold (%)
p95 eşiği (ms)|p95 threshold (ms)
p95 ve hata oranı birlikte kalite kapısını belirler.|Both p95 and the error rate must meet their thresholds.
Stress testi için hedef URL gerekli.|A target URL is required for the load test.
Senaryoya ayırt edici bir ad ver.|Give the scenario a distinct name.
Yeni aksiyon|New action
Milisaniye|Milliseconds
Sayfa durumu|Page state
Locator + metin|Locator + text
Testi kaydet|Save test
API profili|API profile
Speed profili|Performance profile
System profili|System profile
Stress profili|Load profile
Ramp-up (sn)|Ramp-up (s)
Senaryo revizyonu|Scenario revision
Kayıtlı bir testi listeden seç; adımlarını sil, yeniden sırala veya yenilerini ekle. Aynı adla kaydedersen test güncellenir, farklı ad verirsen yeni bir test oluşur.|Select a saved test to remove, reorder or add steps. Save with the same name to update it, or use a new name to create a copy.
Düzenlenecek testi seç|Select a test to edit
Test ara|Search tests
izleyelim.|follow the flow.
Başlangıç adresini yazıp kaydı başlat; açılan tarayıcıda yaptığın tıklama, yazma ve seçimler anında adım olarak listelenir. Duraklatıp devam edebilir, istemediğin adımı silebilir, kaydı bitirince test olarak kaydedebilirsin.|Enter a start URL and begin recording. Clicks, typing and selections appear as steps as you use the browser. Pause, resume or remove steps before saving the recording as a test.
Kayıt kanalı sessiz|No recorder activity
Kaydı başlatınca ilk navigasyon burada görünecek.|The first navigation will appear here when you start recording.
örn. kayit-login-akisi|e.g. recorded-sign-in-flow
Çalıştır / Otomasyon|Run / Automation
Kayıtlı testlerin listesi. Bir testi açıp hangi GitHub dalı güncellendiğinde kendiliğinden çalışacağını ve bitince Slack'e ekran görüntüsü, video ve logdan hangilerinin gönderileceğini seç.|Open a saved test to choose which GitHub branch triggers it and which screenshots, videos or logs to send to Slack when it finishes.
Kayıtlı testler|Saved tests
Depo güncellenince|When the repository changes
testler kendiliğinden|tests run
koşsun.|automatically.
Her test için hangi dal güncellendiğinde çalışacağını ve sonucun Slack’e hangi içerikle gideceğini seç.|Choose which branch triggers each test and what to include in its Slack report.
GitHub bağlı değil|GitHub disconnected
Slack bağlı değil|Slack disconnected
Elle çalıştırılır|Runs manually
Düzenle|Edit
Çalıştır|Run
Test adı ara|Search by test name
Schedule nasıl çalışır?|How does scheduling work?
Schedule ve Slack|Scheduling and Slack
Schedule · tetikleyici dallar|Schedule · trigger branches
Seçtiğin dala yeni bir commit geldiğinde (ör. deploy için|This test runs when a new commit reaches a selected branch (for example,
ya da staging için|for a release or
güncellendiğinde) bu test kendiliğinden çalışır. İki dalı birden seçebilirsin. Depo yaklaşık dakikada bir kontrol edilir.|for staging). You can choose both branches. The repository is checked about once a minute.
Dalları seçebilmek için önce|Before choosing branches, open
sekmesinden GitHub deponu bağla.|and connect your GitHub repository.
Slack · test bitince gönder|Slack · send when the test finishes
Slack’e göndermek için önce|To send to Slack, open
sekmesinden Slack kanalını bağla.|and connect your Slack channel.
Ayarları kaydet|Save settings
Motor durumu|Runner status
Jenkins / yerel motor|Jenkins / local runner
Chromium projesi|Chromium project
Kayıtlı bir testi seç ve çalıştır. Adımlar canlı olarak işaretlenir; koşu bitince loglar, ekran görüntüleri ve video burada açılır. Sonucu Slack'e gönderebilirsin.|Choose a saved test and run it. Follow step statuses live, then review logs, screenshots and video or send the result to Slack.
Test listesini yenile|Refresh test list
Kayıtlı test seç|Select a saved test
Bu çalışma alanındaki tüm koşuların listesi. Ada, tarihe ve duruma göre filtrele; bir satırı açarak adım loglarını gör ve sonucu Slack'e gönder.|Filter workspace runs by name, date or status. Open a run to review step logs and send the result to Slack.
Koşunun durumunu, süresini, zamanını ve adım loglarını filtreleyerek incele; sonucu Slack’e gönder.|Review run status, duration, date and step logs, then share the result in Slack.
koşu gösteriliyor|runs shown
En fazla 500 sonuç|Up to 500 results
Test adı, build veya kullanıcı ara|Search by test name, build or user
Sonuç durumu|Result status
Adım logu|Step log
Toplam log|Total logs
Run kimliği|Run ID
Test ve yaşam döngüsü logları|Test and lifecycle logs
kayıt|entries
Koşuların ürettiği ekran görüntüleri ve videolar. Karta tıklayınca büyür; kartları işaretleyip seçtiklerini tek seferde silebilir, filtreyle eşleşenlerin tümünü seçebilirsin.|Review screenshots and videos from test runs. Open a card to enlarge it, or select cards and delete them together.
Testlerin bıraktığı|Review the visual trail
görsel izi incele.|left by your tests.
Tüm kanıtlar|All evidence
Görseli olanlar|With screenshots
Videosu olanlar|With videos
Sıralama|Sort
En yeni önce|Newest first
En eski önce|Oldest first
Test adına göre (A-Z)|By test name (A–Z)
Filtreleri temizle|Clear filters
koşu gösteriliyor ·|runs shown ·
kanıt|evidence items
Arşiv özeti|Archive summary
Panelin nasıl kullanılacağını adım adım anlatan rehber ve kısa videolar.|A step-by-step guide and short videos on using the panel.
İlk senaryodan Slack’e giden kanıta kadar Gateway-TestSuite’in operasyon rotası.|Follow the workflow from your first scenario to sharing evidence in Slack.
Test türünü seç, aksiyonları ve değerleri gir, adımları senaryo hattında sırala ve kaydet.|Choose the test type, configure actions and values, then order and save the steps.
Manuel testi aç|Open manual testing
Açılan Chromium’da akışı uygula; gezinme, tıklama, yazma, seçim ve Enter adımları canlı yakalanır.|Use the opened Chromium window to capture navigation, clicks, typing, selections and Enter presses.
Tarayıcı kaydını aç|Open browser recorder
Testi çalıştır; adımları canlı izle, logları, ekran görüntülerini ve videoyu incele, sonucu Slack’e gönder.|Run the test, follow steps live, review logs, screenshots and video, and share the result in Slack.
Çalıştırma ekranını aç|Open the run page
Hesaplar ve çalışma alanları|Accounts and workspaces
Her hesabın kendi çalışma alanı vardır; testler, sonuçlar, görseller ve kayıtlar yalnızca o alanda görünür. Profil sekmesinden ekip üyelerini|Each account has a workspace for its tests, results, images and recordings. In Profile, invite teammates as an
yönetici|admin
veya|or
ziyaretçi|visitor
olarak davet edebilirsin.|to your workspace.
Jenkins kimlik bilgileri|Jenkins credentials
, sonra sabit|, then the default
dosyasında tutulur. Tek servis hesabı herkesin testini çalıştırır; her koşu başlatan kişinin alanına kaydedilir.|file. One service account runs tests for everyone. Each run is stored in the workspace that started it.
Slack’e sonuç gönderme|Sharing results in Slack
Bağlantılar sekmesinden bot token’ını ve kanalını bağla. Sonuç arşivindeki ve çalıştırma ekranındaki|Connect your bot token and channel in Connections. In the results archive or run page, use
düğmesiyle özet, log, ekran görüntüsü ve videodan istediklerini seçip gönder.|to share a summary, logs, screenshots or video.
Hesap / Profil|Account / Profile
Görünen adını ve şifreni değiştir, ekip üyelerini yönetici veya ziyaretçi olarak davet et, yetkilerini düzenle.|Change your display name and password, invite teammates as admins or visitors, and manage access.
Ekip üyelerinin göreceği bilgiler.|Information visible to your teammates.
Değişiklikten sonra diğer cihazlardaki oturumların kapanır.|Other devices will be signed out after this change.
Yetki seviyeleri|Access levels
test oluşturur, düzenler, çalıştırır, siler ve üyeleri yönetir.|can create, edit, run and delete tests and manage members.
testleri, sonuçları ve görselleri yalnızca görüntüler.|can view tests, results and media.
içindeki testleri ve sonuçları görebilen kişiler.|members who can view its tests and results.
(sen)|(you)
Bağlantıyla davet|Invite link
Hesabı sil|Delete account
Hesabın kalıcı olarak silinir. Kendi çalışma alanında bir yönetici varsa testler ve sonuçlar ona devredilir; yoksa tüm test senaryoları, sonuçlar, loglar, ekran görüntüleri ve videolar silinir. Ziyaretçilerin kendi hesapları yerinde kalır.|Your account will be permanently deleted. If another admin is in your workspace, tests and results are transferred to them. Otherwise all test scenarios, results, logs, screenshots and videos are deleted. Visitor accounts are unaffected.
Hesabımı sil|Delete my account
Davet yetkisi|Invite role
Daveti iptal et|Revoke invitation
Boş bırakırsan bağlantıyı alan herkes katılabilir|Leave blank to allow anyone with the link to join
Hesap / Bağlantılar|Account / Connections
Slack kanalını bağlayarak sonuçları ekibine gönder; GitHub deponu bağlayarak dal güncellendiğinde testleri otomatik çalıştır.|Connect a Slack channel to share results and a GitHub repository to run tests automatically when a branch changes.
Slack bağlantısı nasıl kurulur?|How do I connect Slack?
1) api.slack.com/apps adresinde bir uygulama oluştur. 2)|1) Create an app at api.slack.com/apps. 2) Under
altında bot için|grant the bot
izinlerini ekle, uygulamayı çalışma alanına kur. 3)|permissions and install the app in your workspace. 3) Paste the
(xoxb-…) değerini buraya yapıştır. 4) Kanalda|(xoxb-…) here. 4) In the channel, enter
yaz ve kanal kimliğini (kanal ayrıntılarının en altında, C… ile başlar) gir.|then enter the channel ID (starting with C, at the bottom of the channel details).
Test sonuçlarını, logları, ekran görüntülerini ve videoları seçtiğin Slack kanalına gönder.|Send test results, logs, screenshots and videos to the Slack channel you choose.
Token şifrelenerek saklanır ve hiçbir zaman arayüze geri gönderilmez. Sonuç göndermek için Sonuç arşivi veya Testi çalıştır ekranındaki|The token is stored encrypted and is never sent back to the browser. To send a result, open Results archive or Run test and use
düğmesini kullan.|to share it.
GitHub bağlantısı nasıl kurulur?|How do I connect GitHub?
1) GitHub’da|1) On GitHub, open
ile bir token oluştur. 2) Yalnızca izlemek istediğin depoyu seç ve|and create a token. 2) Select the repository you want to watch and grant
biçiminde buraya yaz. Sonra|format here. Then go to
sekmesinden hangi testin hangi dalda çalışacağını seç.|to choose which branch triggers each test.
Depondaki bir dal güncellendiğinde (ör. develop ya da master) seçtiğin testler kendiliğinden çalışır.|Selected tests run automatically when a branch in your repository changes (for example, develop or master).
GitHub'ı bağla|Connect GitHub
Token oluştur|Create token
Depo|Repository
sahip/depo-adi|owner/repository
Token şifrelenerek saklanır ve yalnızca dalın son commit’ini okumak için kullanılır; depoya hiçbir şey yazılmaz.|The token is stored encrypted and is only used to read the latest commit on the branch. The repository is never changed.
Testleri çalıştıran sunucu. Yöneticin tarafından sunucu ayarlarından yapılandırılır ve tüm kullanıcılar için ortaktır; her koşu yine yalnızca başlatan kişinin alanına kaydedilir.|The test server is configured by your administrator and shared by all users. Each run is stored in the workspace that started it.
Yapılandırılmamış · yerel motor kullanılır|Unconfigured · using the local runner
Testler|Tests
API testleri|API tests
Yeni API testi|New API test
Script ya da istek zinciri|Script or request chain
Ortamlar|Environments
Adresler ve anahtarlar|URLs and credentials
Backend / API testleri|Backend / API tests
Backend · API testleri|Backend · API tests
Backend ekibinin alanı. Kayıtlı API testlerini seçtiğin ortamda çalıştır, hangi dal güncellenince kendiliğinden koşacağını seç ve sonucu Slack’e gönder.|Run saved API tests in your chosen environment, pick a branch to trigger them automatically, and share results in Slack.
Endpoint’i yaz,|Write the endpoint test,
sözleşmesini|and lock down
sabitle.|its contract.
Kendi endpoint’in için testi kodla yaz ya da istek zinciriyle kur; develop güncellendiğinde kendiliğinden koşsun. Tarayıcı gerekmez; her koşu sonuç arşivine ve istersen Slack’e düşer.|Write a script or build a request chain for your endpoint. Run it automatically when develop changes. Results go to the archive and optionally to Slack.
Ara|Search
Diğer|Other
Yeni test|New test
Ortam yok|No environment
Ad ya da açıklama ara|Search name or description
Bu koşunun hangi ortamda çalışacağını seç. Testin kayıtlı varsayılanını değiştirmez.|Choose the environment for this run. The test's saved default stays the same.
Son koşu|Last run
Bu koşu|This run
Koşmadı|Not run
doğrulama|assertions
istek|requests
denemede sonuçlandı.|attempts used.
Yanıt|Response
Yanıt başlıkları|Response headers
Gönderilen istek|Sent request
Token, şifre ve gizli ortam değişkenleri kayıtlarda|Tokens, passwords and secret environment variables are
olarak maskelenir.|in logs.
Otomatik çalıştırma · tetikleyici dallar|Automatic runs · trigger branches
Ne zaman çalışır?|When does it run?
Seçtiğin dala yeni commit geldiğinde (ör. PR|A new commit on a selected branch triggers this test (for example, when a PR is merged into
’a merge edildiğinde) bu test kendiliğinden koşar. Depo yaklaşık dakikada bir yoklanır. Tetikleyici dalın güncellenmesidir, dağıtımın bitmesi değil: dağıtım uzun sürüyorsa ilk isteğe sağlık kontrolü koyup|). The repository is checked about once a minute. A branch update can trigger a run before deployment finishes. For a slow deployment, start with a health check and increase the
deneme sayısını|attempt count
artırarak yeni sürümü bekletebilirsin.|to give the new release time to become available.
Dalları seçebilmek için|To choose branches, open
sekmesinden backend deposunu (ör.|and connect the backend repository (e.g.
) bağla.|).
Slack · otomatik koşu bitince|Slack · after an automatic run
Dal güncellenip test kendiliğinden koştuğunda sonucu bağlı Slack kanalına gönderir. Özet her zaman gider; log seçilirse doğrulama satırları dosya olarak eklenir. Elle çalıştırdığın koşuyu “Slack’e gönder” düğmesiyle paylaşırsın.|Automatic runs post a summary to the connected Slack channel. Include logs to attach assertions as a file. To share a manual run, select Send to Slack.
Slack’e göndermek için|To send to Slack, open
sekmesinden kanalını bağla.|and connect your channel.
Slack bildirimi|Slack notification
Otomasyonu kaydet|Save automation
Testi sil|Delete test
Çıkarılan değişkenler|Extracted variables
Açıklama|Description
Hazırlık|Setup
Atlandı|Skipped
Bu test istek atmadı.|This test sent no requests.
Backend / Ortamlar|Backend / Environments
Staging ve production gibi ortamların adreslerini ve anahtarlarını tanımla. Gizli olarak işaretlenen değerler şifrelenerek saklanır ve bir daha arayüze gönderilmez.|Configure URLs and credentials for environments such as staging and production. Secret values are stored encrypted and are never sent back to the browser.
Adresleri ve anahtarları bir kez tanımla; testlerde|Define URLs and keys once and reference them in tests with
gibi değişkenlerle kullan. Aynı testi staging’de de production’da da ortamı değiştirerek çalıştırırsın.|. Switch environments to run the same test in staging or production.
Her ortam bir değişken kümesidir. Aynı test, ortam değiştirilerek farklı adreslere karşı koşar. Ortamlar çalışma alanındaki herkesle ortaktır.|An environment is a set of variables. Switch environments to run the same test against different URLs. Environments are shared across the workspace.
canlı|production
Yeni|New
değişken ·|variables ·
Ortam adı|Environment name
Testlerde ve çalıştırma listesinde görünen ad: Staging, Production, Local gibi.|Name shown in tests and run lists, such as Staging, Production or Local.
Bu ortamın neresi olduğunu ekibe anlatan kısa not; ör. hangi dalın yayınlandığı.|A short note for teammates, such as which branch is deployed here.
Ortam açıklaması|Environment description
Değişkenler|Variables
Gizli değişkenler|Secret variables
Gizli değişkenin adını burada tanımla. Jenkins, değerini ortamın Secret text kaydındaki JSON nesnesinden okur.|Define the secret variable name here. Jenkins reads its value from the environment's Secret text JSON.
Jenkins kimlik bilgisi|Jenkins credential ID
Kilit simgesini açtığın değişkenin değeri şifrelenerek saklanır, bir daha arayüze gönderilmez ve koşu kayıtlarında|Locked variables are stored encrypted, never sent back to the browser and displayed in logs as
olarak maskelenir. Şifre, secret key ve API anahtarlarını gizli olarak tanımla. Kayıtlı gizli değeri değiştirmek için yenisini yazman yeterli; boş bırakırsan eskisi korunur.|. Mark passwords, secret keys and API keys as secret. Enter a new value to replace a saved secret, or leave it blank to keep the current one.
Değişken ekle|Add variable
Değişken adı|Variable name
Gizli değişken|Secret variable
Gizli olarak işaretle|Mark as secret
Sık kullanılan adlar|Common variable names
Önerilen adlar|Suggested names
Zorunlu değildir; ekipçe aynı adları kullanmak testleri ortamlar arasında taşınabilir yapar. Tıklayınca boş bir satır eklenir, değerini sen girersin.|Optional names to make tests portable between environments. Choose one to add an empty row, then enter its value.
Ortamı sil|Delete environment
Panel test hesabının e-postası|Panel test account email
Panel test hesabının şifresi|Panel test account password
Edge uygulama API anahtarı|Edge application API key
Testlerde kullanılacak uygulama kimliği|Application ID to use in tests
Panel API taban adresi. All Apps için /applications yolunu ekle.|Panel API base URL. Append /applications for All Apps.
Public API taban adresi. Test edeceğin endpoint yolunu sonuna ekle.|Public API base URL. Append the endpoint path you want to test.
Edge adresi (sonunda /v1 olmadan)|Edge base URL (without /v1)
Public API secret key|Public API secret key
Hazır adreslerle başla|Start with preset URLs
Hazır adresler|URL presets
Seçtiğin ortamın taban adreslerini doldurur. Hesap ve anahtarları sen girersin. All Apps kartları için|Fills in the base URLs for the selected environment. Enter your own credentials. For All Apps cards, use
kullan. Staging’de Public API testi yazacaksan|to load the list. For Public API tests in staging, add the
değişkenini ekle.|variable.
Bu ortamda değişken yok.|There are no variables in this environment.
Ortamı oluştur|Create environment
Backend / Editör|Backend / Editor
API testi|API test
JavaScript, Python veya Go ile script yazabilir ya da istek zinciri kurabilirsin. “Dene” testi çalıştırır ve sonucu gösterir.|Write a script in JavaScript, Python or Go, or build a request chain. Try runs the test and shows the result.
Test adı|Test name
Testin listede ve sonuç arşivinde görünen adı. Harf, rakam, nokta, alt çizgi ve tire kullanılabilir; boşluklar tireye çevrilir. Kayıtlı bir testi farklı adla kaydedersen kopyası oluşur.|Name shown in the list and results archive. Use letters, digits, periods, underscores and hyphens. Spaces become hyphens. Save under a different name to create a copy.
Biçim|Format
Test biçimi|Test format
Script mi, istek zinciri mi?|Script or request chain?
JavaScript, Python veya Go ile test yazarsın. Dili editörün üstünden seç.|Write a test in JavaScript, Python or Go. Choose the language at the top of the editor.
İstek zinciri:|Request chain:
kod yazmadan, formdan istek ve doğrulama eklersin. İkisi ayrı tutulur; kaydederken seçili olan biçim çalışır.|use a form to add requests and assertions without code. Each format has its own configuration. The selected format runs when you save.
İstek zinciri|Request chain
Ortam|Environment
Testin varsayılan olarak koşacağı ortam (ör. Staging). Adresler ve anahtarlar buradan okunur: script’te|The default environment for this test, such as Staging. Its URLs and keys are available in a script as
, istek zincirinde|, and in a request chain as
. Listeden çalıştırırken başka bir ortam seçebilirsin.|. You can choose a different environment when running the test from the list.
Ayarlar|Settings
Dene|Try
Süre sınırı|Time limit
ile değişir.|.
Test değişkenleri|Test variables
Test değişkeni ekle|Add test variable
Kullanılabilir değişkenler|Available variables
bu teste özel değişken ekler ve seçili ortamda kullanabileceğin adları listeler.|adds variables for this test and lists the names available in the selected environment.
Değişkenler ve ortak başlıklar|Variables and shared headers
Test değişkenleri ve ortak başlıklar|Test variables and shared headers
, sayfa boyutu). İsteklerde|, page size). In requests they are available as
Başlık ekle|Add header
Tamam|OK
Yok|None
Yalnızca bu teste özel, gizli olmayan değerler (ör.|Non-secret values specific to this test (e.g.
, sayfa boyutu). Script’te|, page size). In scripts they are available as
olarak okunur. Aynı adda bir ortam değişkeni varsa buradaki değer geçerli olur. Şifre ve anahtarları buraya değil, ortama gizli olarak yaz.|. These values override environment variables with the same name. Store passwords and keys as environment secrets.
Satır ekle|Add row
Script nasıl çalışır?|How does a script work?
Düz JavaScript. Dosya yukarıdan aşağı bir kez çalışır: en üstte giriş gibi hazırlıkları yap (|A plain JavaScript file runs once from top to bottom. Put setup like sign-in at the top (
kullanılabilir), sonra her doğrulamayı bir|is supported), then put each check inside a
içine yaz. Her|. Each
sonuçta ayrı satırdır; biri başarısız olsa da diğerleri koşar. Hazırlık hata verirse testler çalışmaz. Script yalıtılmış çalışır: dosyalara ve sunucuya erişemez.|has its own result row. A failed test does not stop the others. A setup failure prevents tests from running. The script runs in isolation from server files.
JavaScript · üst düzeyde await|JavaScript · top-level await
Dosyadan aç|Open file
.js indir|Download .js
Test scripti|Test script
Script dili|Script language
Testler Jenkins agent üzerinde çalışır. Standart kütüphaneyi kullanarak tek dosyada test yaz.|Tests run on a Jenkins agent. Write a single test file using the standard library.
Dosyayı seçili dilde açar ve editör içeriğini değiştirir.|Opens a file in the selected language and replaces the editor contents.
indir|download
Dosyanın sonuna bir test ekler. Örnek değerleri kendi uçlarına göre değiştir.|Adds a test to the end of the file. Replace the example values for your endpoints.
cURL komutunu yapıştır. Seçili dilde bir test eklenir. Kimlik doğrulama başlıkları ortam değişkenlerine bağlanır.|Paste a cURL command to add a test in the selected language. Authentication headers reference environment variables.
Yetkili istek|Authenticated request
HTTP isteğinin metodunu, gövdesini ve başlıklarını tanımlar.|Defines the HTTP method, body and headers.
İsteği gönderir. 4xx ve 5xx yanıtları HTTPError üzerinden okunur.|Sends the request. Read 4xx and 5xx responses through HTTPError.
Yanıt gövdesini JSON olarak okur.|Reads the response body as JSON.
Sonucu beklenen değerle karşılaştırır.|Compares the result with the expected value.
İsteği gönderir ve yanıt gövdesini iş bitince kapatır.|Sends the request and closes the response body when done.
Doğrulama başarısızsa testi durdurur.|Stops the test when an assertion fails.
Her test metodu sonuçta ayrı görünür.|Each test is shown separately in the results.
Seçili ortamın ve testin değişkenleri.|Variables for the selected environment and test.
Ortam değişkenlerini içeren JSON dosyasının yolu.|Path to the JSON file containing the environment variables.
Yardımcı panel|Helper panel
Uçlar:|Endpoints:
servisin yayındaki OpenAPI dökümünden uç seçip test iskeleti ekler.|insert a test skeleton from the service's OpenAPI spec.
Parçacıklar:|Snippets:
sık kullanılan kalıpları imlecin olduğu yere ekler.|insert common patterns at the cursor.
Değişkenler:|Variables:
Araçlar:|Tools:
script’te kullanabileceğin fonksiyonların listesi.|see functions you can use in a script.
kopyaladığın bir isteği teste çevirir.|turn a copied request into a test.
Uçlar|Endpoints
Parçacıklar|Snippets
Araçlar|Tools
Servisin yayındaki OpenAPI dökümünden uç seç; yolu, zorunlu parametreleri ve gövde alanlarıyla bir test iskeleti eklenir. Döküm her açılışta yeniden okunur, yani yeni eklenen uçlar burada görünür.|Choose an endpoint from the live OpenAPI spec to insert a test skeleton with its path, required parameters and body fields. The spec is refreshed each time you open it.
İpucu: ortama|Tip: add a variable named
adında bir değişken eklersen döküm kendiliğinden yüklenir.|to the environment to load the spec automatically.
Adsız istek|Untitled request
İstek ekle|Add request
İstek adı|Request name
Sonuçta bu isteğin satırında görünür. Neyi doğruladığını yaz: “Geçersiz sayfa boyutu 422 döner” gibi.|Shown on the request's result row. Describe the check, for example “Invalid page size returns 422”.
Ör. Uygulama listesini getir|E.g. Fetch the application list
Tanımsız değişken:|Undefined variable:
. Ortama, test değişkenlerine ya da önceki bir isteğin “Değişken çıkar” sekmesine ekle.|. Add it to the environment, test variables or an earlier request's Extract variables tab.
Başlıklar|Headers
Gövde|Body
Sorgu|Query
Değişken çıkar|Extract variables
Doğrulamalar|Assertions
Yanıtın sağlaması gereken koşullar. JSON yolu örnekleri:|Conditions the response must meet. Example JSON paths:
(her öğe),|(every item),
. Beklenen değerde|. In the expected value you can use
kullanabilirsin.|.
HTTP durumu|HTTP status
JSON alanı|JSON field
Yanıt başlığı|Response header
Ham gövde|Raw body
Yanıt süresi (ms)|Response time (ms)
eşittir|equals
eşit değildir|does not equal
şunlardan biri (a,b,c)|one of (a,b,c)
büyük ya da eşit|greater than or equal
küçüktür|less than
küçük ya da eşit|less than or equal
büyüktür|greater than
içerir|contains
içermez|does not contain
var|exists
yok|does not exist
Doğrulama ekle|Add assertion
Testi çalıştırır ve sonucu aşağıda gösterir; sonuç arşivine yazılmaz.|Runs the test and shows the result below without adding it to the archive.
Bilgisayarındaki bir .js dosyasını editöre yükler; mevcut içeriğin yerine geçer.|Open a local .js file to replace the current editor content.
Script’i dosya olarak indirir; deponda saklayıp npm run api-test ile terminalden çalıştırabilirsin.|Download the script to keep in your repository or run with npm run api-test.
Dökümü yükle|Load spec
Dökümü yeniden oku|Reload spec
OpenAPI adresi|OpenAPI URL
Yukarı taşı|Move up
Aşağı taşı|Move down
İsteği kopyala|Duplicate request
İsteği sil|Delete request
Doğrulama hedefi|Assertion target
Operatör|Operator
beklenen değer|expected value
Beklenen değer|Expected value
Doğrulamayı sil|Delete assertion
İmlecin olduğu yere ekler. Yollar ve alan adları yer tutucudur; kendi endpoint’ine göre değiştir.|Inserts at the cursor. Replace the example paths and field names with your endpoint's values.
Giriş + istemci|Sign-in and client
Secret key istemcisi|Secret key client
POST + gövde|POST with body
Hata zarfı|Error envelope
Sayfalama|Pagination
Her öğeyi doğrula|Assert every item
Sonucu bekle (retry)|Wait for result (retry)
İki ucu karşılaştır|Compare endpoints
Dosya yükleme|File upload
İmzalı webhook|Signed webhook
Tarih aralığı|Date range
Seçili ortamın ve testin değişkenleri. Tıklayınca|Variables from the selected environment and test. Select one to insert
olarak eklenir.|at the cursor.
Bir test tanımlar; her test sonuçta ayrı satırdır. test.skip ve test.only da var.|Defines a test. Each test gets its own result row. test.skip and test.only are supported.
İstek atar. Dönen değer: status, ok, headers, json, text, durationMs.|Sends a request and returns status, ok, headers, json, text and durationMs.
Taban adresi ve ortak başlıkları olan istemci. .client() ile türetilebilir.|A client with a base URL and shared headers. Derive another client with .client().
Yanıta özel doğrulamalar. Durum için dizi de verilebilir: [200, 201].|Response assertions. Status can be an array, such as [200, 201].
Seçili ortamın ve testin değişkenleri (salt okunur).|Read-only variables from the selected environment and test.
Değeri kayıtlarda maskeler; token gibi çalışma anında üretilenler için.|Redacts a value from logs, for example a token created at runtime.
İmza ve özet üretir; ör. webhook için X-Hub-Signature-256.|Generates signatures and digests, for example X-Hub-Signature-256 for webhooks.
Yükleme uçları için örnek dosya. FormData’ya ekleyip body olarak gönder.|Provides a sample file for upload endpoints. Add it to FormData and send it as the body.
Sonradan oluşan sonucu bekleme, bekleme ve sonuca not düşme.|Retry until an eventual result, wait, or add a note to the result.
Tarayıcının Network sekmesindeki|In your browser's Network tab, copy
çıktısını yapıştır; bir|and paste it to create an
bloğuna dönüşür. Sonra adresi|block. Then replace the URL with
, token’ı değişkenle değiştir.|and the token with a variable.
Teste dönüştür|Convert to test
değer|value
Satırı sil|Delete row
Son deneme|Last trial
Deneme sonucu|Trial result
Her satır bir|Each row represents a
. Satırı açınca gönderilen istek ve gelen yanıt görünür. Denemeler arşive yazılmaz; kayıtlı koşu için testi kaydedip API testleri sayfasından çalıştır.|. Expand a row to see the request and response. To archive a run, save the test and run it from API tests.
Denemeler sonuç arşivine yazılmaz. Kayıtlı bir koşu için testi kaydedip|Trials are not archived. To keep a run, save the test and run it from
sayfasından çalıştır.|.
Başarısız doğrulamalar var; ayrıntı aşağıda.|Some assertions failed. See details below.
Gövde •|Body •
Ortak başlıklar|Shared headers
Testteki her isteğe eklenir; ör.|Added to every request, for example
. Değişkeni henüz üretilmemiş bir başlık (giriş isteğinden önceki token gibi) o istekte atlanır. İstek kendi başlığını tanımlarsa o geçerli olur.|. A header is skipped if its variable is unavailable, such as a token before sign-in. A request header overrides the shared header.
Satırı gönder|Send row
İşaret kaldırılırsa bu satır gönderilmez|Uncheck to omit this row
Gövde yok|No body
Düz metin|Plain text
Gövde türü|Body type
İstek gövdesi|Request body
Yanıttan bir değer al ve sonraki isteklerde|Extract a response value and reference it in later requests as
olarak kullan (ör. giriş yanıtındaki token, listedeki ilk kaydın kimliği). Adında token, secret, key ya da password geçen değişkenler kendiliğinden gizli sayılır.|, for example a sign-in token or the first item's ID. Variables named with token, secret, key or password are treated as secret automatically.
Değişkeni sil|Delete variable
Gizli|Secret
Yol|Path
Zaman aşımı (ms)|Timeout (ms)
Zaman aşımı|Timeout
İstek bu sürede yanıt vermezse başarısız sayılır. Varsayılan 30.000 ms.|A request fails if there is no response within this limit. The default is 30,000 ms.
Yeniden deneme|Retry
Deneme sayısı|Attempts
Doğrulamalar geçene kadar isteği tekrarlar. Sonucu sonradan oluşan işlemler için kullan (ör. mesaj gönderildikten sonra durumunun “delivered” olmasını beklemek).|Repeats the request until assertions pass. Use for results that appear later, such as waiting for a message to reach “delivered”.
Bekleme (ms)|Delay (ms)
Denemeler arası bekleme|Delay between attempts
Bir deneme başarısız olduğunda sonrakinden önce beklenecek süre.|How long to wait before retrying after a failed attempt.
Kritik istek: başarısız olursa zincirin kalanı atlanır (giriş gibi, sonrakilerin bağlı olduğu adımlar için)|Critical request: skip the rest of the chain if it fails, for example when later requests depend on sign-in.
İsteğin kabul kriteri, bilinen kısıtı ya da bağlamı. Editörde isteğin altında görünür; çalışmayı etkilemez.|Document acceptance criteria, known limits or context. The note appears below the request and does not affect execution.
Bu isteğin kabul kriteri, bilinen kısıtı ya da bağlamı|Acceptance criteria, known limits or context
cURL içe aktar|Import cURL
çıktısını ya da dokümandaki örneği yapıştır; metot, adres, başlıklar ve gövde yeni bir isteğe dönüşür.|output or an example from the docs to create a request with its method, URL, headers and body.
İpucu: içe aktardıktan sonra adresteki sunucu kısmını|Tip: after importing, replace the host with
, token’ı|and the token with
gibi değişkenlerle değiştir; gerçek anahtarlar testin içinde kalmasın.|to keep real credentials out of the test.
Zincirin son denemesi|Last chain trial
Oturum doğrulanıyor…|Checking session…
Yeni kayıtlar kapalı. Kayıt olmak için bir davet bağlantısına ihtiyacın var.|Registration is closed. You need an invitation link to sign up.
Bir ekip üyesi|A teammate
Şifreler birbiriyle aynı değil.|The passwords do not match.
Davet bağlantısı geçersiz.|The invitation link is invalid.
Hesabın hazır. Hoş geldin!|Your account is ready. Welcome!
Kayıt tamamlanamadı.|Could not sign up.
Giriş yapılamadı.|Could not sign in.
Kanal|Channel
Varsayılan dal|Default branch
Hazır|Ready
Kabul ettiğinde o çalışma alanına geçersin; kendi alanın yerinde durur.|Accept to switch to that workspace. You will keep your own workspace.
olarak davet etti|invited you
Bu alanda ziyaretçisin; üyeleri yalnızca yöneticiler davet edebilir.|You are a visitor in this workspace. Only admins can invite members.
Hesabın silinsin mi?|Delete your account?
Bu işlem geri alınamaz.|This cannot be undone.
Çalışma alanındaki tüm testler, sonuçlar ve görseller|All tests, results and media in this workspace will transfer to
) kullanıcısına devredilecek.|).
Çalışma alanındaki|This workspace's
tüm test senaryoları, sonuçlar, loglar, ekran görüntüleri ve videolar kalıcı olarak silinecek.|test scenarios, results, logs, screenshots and videos will be permanently deleted.
Onaylamak için şifreni yaz|Enter your password to confirm
Evet, hesabımı sil|Yes, delete my account
Henüz bir Slack bağlantın yok. Önce kanalını bağla, sonra sonuçları buradan gönder.|Connect a Slack channel before sending results.
Bağlantılar'a git|Go to Connections
Ekibe iletmek istediğin kısa not|A short note for your team
Ad|Name
Test açılıyor|Opening test
ornek: applications-list|e.g. applications-list
Henüz ortam tanımlı değil.|No environment has been set up yet.
sayfasında adresleri ve anahtarları tanımlarsan testlerde|to define URLs and keys, then reference them in tests with
gibi değişkenleri kullanabilirsin.|.
Bu istek gövde göndermiyor.|This request sends no body.
Yükleniyor|Loading
Otomatik|Automatic
İstekler sırayla gönderiliyor…|Sending requests in sequence…
Depoda dal bulunamadı.|No branches found in the repository.
İzlenen depo:|Watched repository:
Sonucu Slack’e gönder|Send result to Slack
Doğrulama logunu ekle|Include assertion log
Yükleniyor…|Loading…
Henüz ortam yok. Sağdaki formla ilkini oluştur.|No environments yet. Use the form on the right to create one.
Bu çalışma alanında ziyaretçisin; ortamları yalnızca görüntüleyebilirsin.|You are a visitor in this workspace. You can view environments.
Başlık yok.|No headers.
hata|error
Uç ara|Search endpoints
uç daha var; aramayı daralt.|more endpoints. Narrow your search.
Aramayla eşleşen uç yok.|No endpoints match the search.
Seçili ortamda değişken yok. Üstten bir ortam seç ya da Ortamlar sayfasında tanımla.|The selected environment has no variables. Choose another environment above or add variables in Environments.
Toplam süre|Total duration
Build’i aç|Open build
Test adımları|Test steps
Jenkins logları alınıyor…|Loading Jenkins logs…
Bu eski build’de ayrıntılı adım logu bulunmuyor.|Detailed step logs are unavailable for this older build.
Seçili testi sil|Delete selected test
Filtreyle eşleşen koşu yok|No runs match the filters
Tarih aralığını veya durum filtresini değiştir.|Change the date range or status filter.
Koşular yükleniyor|Loading runs
Build logları alınıyor…|Loading build logs…
Bu koşu için ayrıntı bulunamadı.|No details found for this run.
ConsoleText’i aç|Open ConsoleText
Ayrıntılı adım logu bulunmuyor.|No detailed step log is available.
Modalı kapat|Close dialog
Toplu adım silme|Delete steps
Tüm adımlar silinsin mi?|Delete all steps?
mevcut çalışma alanından kaldırılacak. Bu işlem geri alınamaz.|will be removed from this workspace. This cannot be undone.
Bu çalışma alanında ziyaretçisin: test oluşturamaz, çalıştıramaz ve silemezsin.|Your visitor role in this workspace gives you read-only access to tests.
Senaryo açılıyor|Opening scenario
Düzenlemeye hazır|Ready to edit
HTTP metodu seç|Select HTTP method
Veri yönünü seç|Select data direction
API adımı senaryo hattına bağlı.|The API step is linked to the scenario flow.
sistem kontrolü hazır.|system checks ready.
Seçtiğin|The selected
kalıcı olarak silinecek. Bu işlem geri alınamaz.|will be permanently deleted. This cannot be undone.
Manuel düzenleme için kaydı duraklat|Pause the recording to edit
Kayıt işlemine devam et|Resume recording
örn. login-kritik-yol|e.g. sign-in-critical-path
Koşu tamamlandı ·|Run completed ·
Jenkins’te aç|Open in Jenkins
Senaryo düzenleme|Edit scenario
Yeni adım hattın sonuna eklenir.|The new step is added to the end of the flow.
Aksiyon|Action
Adımı ekle|Add step
görsel ·|screenshots ·
Seçim işlemleri|Selection actions
Kanıt inceleyici ·|Evidence viewer ·
← → gezin|← → Navigate
geçti|passed
Testler yükleniyor|Loading tests
Otomatik koşu bitince sonucu Slack’e gönder|Send results to Slack after an automatic run
Sonuç özeti her zaman gönderilir; işaretlediklerin mesajın altına eklenir.|A result summary is always sent. Selected items are attached to the message.
Bu çalışma alanında ziyaretçisin; ayarları yalnızca görüntüleyebilirsin.|You are a visitor in this workspace. You can view settings.
Test koşusunun kaynak sırasındaki log kayıtları|Test run logs in source order
Önceki ay|Previous month
Sonraki ay|Next month
Saat|Hour
Dakika|Minute
Bugün|Today
Uygula|Apply
Seçenek bulunamadı|No options found
Tarih ve saat seç|Select date and time
Bildirimi kapat|Dismiss notification
Geçerli bir OpenAPI adresi gir (ör. https://…/openapi.json).|Enter a valid OpenAPI URL, such as https://…/openapi.json.
Yanıt gövdesi boş.|The response body is empty.
Yanıt alınamadı.|No response received.
… (yanıtın devamı kısaltıldı)|… (response truncated)
Alanı doldur|Fill field
İşaretle|Check
İşareti kaldır|Uncheck
Seçenek seç|Select option
Metni bul|Find text
Süre bekle|Wait for duration
Yüklenmeyi bekle|Wait for page load
Görünür mü?|Assert visible
Sistem kontrolü|System check
Hız ölçümü|Performance measurement
Yük testi|Load test
API payload'ını gözlemle|Observe API payload
API yanıtını gözlemle|Observe API response
İstek adresi|Request URL
Sağlık kontrolü adresi|Health check URL
Beklenen durum kodu|Expected status code
Performans|Performance
Web performansı|Web vitals
Sistem|System
Sağlık kontrolü|Health check
Yük|Load
Backend testleri yüklenemedi.|Could not load backend tests.
Test ayarları okunamadı.|Could not read test settings.
Test çalıştırılamadı.|Could not run the test.
Test silindi.|Test deleted.
Test silinemedi.|Could not delete the test.
Otomasyon ayarı kaydedilemedi.|Could not save automation settings.
Test açılamadı.|Could not open the test.
Testte en az bir istek olmalı.|Add at least one request to the test.
İstek ve doğrulamaları geçti.|The request and its assertions passed.
Tüm istekler geçti.|All requests passed.
Deneme çalıştırılamadı.|Could not run the trial.
Teste bir ad ver.|Enter a test name.
Test kaydedildi.|Test saved.
Test kaydedilemedi.|Could not save the test.
Ortamlar yüklenemedi.|Could not load environments.
Ortam kaydedilemedi.|Could not save the environment.
Ortam silindi.|Environment deleted.
Ortam silinemedi.|Could not delete the environment.
Ortam bulunamadı.|Environment not found.
Ortam adı gerekli.|Enter an environment name.
Testin bağlı olduğu ortam silinmiş. Testi açıp bir ortam seç.|The test's environment has been deleted. Open the test and select an environment.
OpenAPI dökümü okunamadı.|Could not read the OpenAPI spec.
cURL teste dönüştürüldü.|cURL converted to a test.
Dosya çok büyük (en fazla 200 KB).|The file exceeds the 200 KB limit.
Bir üye|A member
Devam et|Continue
Adsız test|Untitled test
İnceleme bekleyen başarısız koşu yok.|No failed runs awaiting review.
Henüz kayıtlı test yok|No saved tests yet
Aramayla eşleşen test yok|No tests match the search
Arama metnini değiştir.|Change your search.
Manuel test ya da tarayıcı kaydıyla ilk testini oluştur.|Build your first test manually or record it in the browser.
Kayıtlı senaryo yok|No saved scenarios
Manuel, Record veya AI alanından ilk senaryonu kaydet.|Save your first scenario using Manual test, Browser recorder or AI.
Çalıştırma hattı, ilk senaryo kaydedildiğinde burada görünecek.|The execution flow appears here after you save your first scenario.
Kullanıcı adı veya şifre hatalı.|Incorrect username or password.
Kullanıcı adı 3-32 karakter olmalı; harf, rakam, nokta, alt çizgi ve tire içerebilir, boşluk içeremez.|Use 3–32 characters for your username. Letters, digits, periods, underscores and hyphens are allowed; spaces are not.
Bu kullanıcı adı zaten kullanılıyor.|This username is already taken.
Şifre en az 8 karakter olmalı.|Use at least 8 characters for your password.
Şifre en fazla 200 karakter olabilir.|Use no more than 200 characters for your password.
Şifre hatalı.|Incorrect password.
Mevcut şifre hatalı.|Incorrect current password.
Yeni şifre mevcut şifreden farklı olmalı.|Choose a password different from your current one.
Yeni kayıtlar kapalı. Bir davet bağlantısıyla kayıt olabilirsin.|Registration is closed. You can sign up with an invitation link.
Davet bağlantısı geçersiz veya süresi dolmuş.|The invitation link is invalid or has expired.
Davet geçersiz veya süresi dolmuş.|The invitation is invalid or has expired.
Bu davet başka bir kullanıcı adına oluşturulmuş.|This invitation was created for a different user.
Bu çalışma alanına erişimin yok.|You do not have access to this workspace.
Bu kullanıcı zaten çalışma alanının üyesi.|This user is already a workspace member.
Üye bulunamadı.|Member not found.
Davet bulunamadı.|Invitation not found.
Hesap bilgileri yüklenemedi.|Could not load account details.
Hesap silinemedi.|Could not delete the account.
Bağlantılar yüklenemedi.|Could not load connections.
Slack'e gönderilemedi.|Could not send to Slack.
Kayıt duraklatılamadı.|Could not pause the recording.
Kayıt devam ettirilemedi.|Could not resume the recording.
Kayıt kaydedilemedi.|Could not save the recording.
Recorder başlatılamadı. Backend ve Playwright motorunu kontrol et.|Could not start the recorder. Check the backend and Playwright runner.
Recorder durdurma sinyali alınamadı.|The recorder did not acknowledge the stop request.
Görsel arşiv yüklenemedi.|Could not load the media archive.
Test sonuçları yüklenemedi.|Could not load test results.
Çalışma alanı değiştirilemedi.|Could not switch workspace.
Test listesi alınamadı.|Could not load the test list.
Test adımları yüklenemedi.|Could not load test steps.
Test yürütülemedi.|Could not execute the test.
Test senaryosu kaydedilemedi.|Could not save the test scenario.
GitHub dalları okunamadı.|Could not read GitHub branches.
Testler yüklenemedi.|Could not load tests.
Kayıtlı testler yüklenemedi.|Could not load saved tests.
Test senaryosu yüklenemedi.|Could not load the test scenario.
Senaryo kaydedilemedi.|Could not save the scenario.
Motor bekleniyor|Waiting for the runner
Jenkins hazır|Jenkins ready
Hesap yönetimi|Account administration
Yönetim / Hesaplar|Administration / Accounts
Hesapların kayıtlı testlerini, koşularını ve çalışma alanlarını incele.|Review saved tests, runs and workspaces across accounts.
Kullanıcılar, testler ve koşular|Users, tests and runs
Sistem yöneticisi|System administrator
Tüm hesaplar|All Accounts
Kullanıcılar|Users
Kullanıcılar yüklenemedi.|Could not load users.
Yönetim görünümü|Administration view
Alanındaki test|Tests in workspace
Başlattığı koşu|Runs started
Toplam koşu|Total runs
Çalışma alanını aç|Open workspace
Henüz kayıtlı kullanıcı yok.|No registered users yet.
Hesap bilgileri yükleniyor…|Loading account information…
Kayıtlar yükleniyor…|Loading records…
Kayıtlar yüklenemedi.|Could not load records.
Kayıt bulunamadı.|No records found.
Koşu logları|Run logs
Testi çalıştır?|Run this test?
Test silinsin mi? Geçmiş koşular arşivde kalır.|Delete this test? Previous runs remain in the archive.
Profil bilgileri|Profile details
Test oluşturma, çalıştırma, otomasyon ve sonuçları inceleme adımları.|Create, run and automate tests, then review the results.
Test akışları|Test workflows
Manuel test oluştur|Create a manual test
Test türünü seç, adımları ekle ve senaryoyu kaydet. Daha sonra Kayıtlı testler listesinden Düzenle ile doğrudan açabilirsin.|Choose the test type, add steps and save the scenario. You can open it directly using Edit in the saved tests list.
Başlangıç adresini gir ve kaydı başlat. Açılan Chromium’da akışı uygula, yakalanan adımları kontrol et ve kaydı senaryo olarak kaydet.|Enter the start URL and start recording. Complete the flow in Chromium, review the captured steps and save the recording as a scenario.
API testi oluştur|Create an API test
API editörünü aç|Open the API editor
İstek zinciri kur veya JavaScript, Python ya da Go ile script yaz. Ortamı seçip Dene ile sonucu kontrol et. Testi kaydettikten sonra API testleri listesinden çalıştır.|Build a request chain or write a script in JavaScript, Python or Go. Select an environment and use Try to review the result. Save the test and run it from the API tests list.
Testi çalıştır ve sonucu incele|Run a test and review the result
Kayıtlı senaryoyu seçip çalıştır. Adımları ve sonucu burada izle. Geçmiş koşulara Sonuç arşivinden, ekran görüntüsü ve videolara Test Görüntü Arşivinden ulaş.|Select and run a saved scenario. Follow the steps and result on the run screen. Open the Results archive for previous runs or the Test Media Archive for screenshots and videos.
Otomatik çalıştırma ayarla|Set up automatic runs
Bağlantıları aç|Open connections
Bağlantılar bölümünden GitHub deposunu bağla. Kayıtlı test veya API testi satırını açıp tetikleyici dalları seç. Slack bağlıysa otomatik koşunun sonucunu kanala gönderebilirsin.|Connect your GitHub repository in Connections. Expand a saved test or API test and select the branches that trigger it. Connect Slack to send automatic run results to your channel.
Sık sorulanlar|Frequently asked questions
Testler, koşular ve kayıtlar çalışma alanına bağlıdır. Profil bölümünden ekibini yönetici veya ziyaretçi olarak davet et. Ziyaretçiler görüntüleme yetkisine sahiptir.|Tests, runs and recordings belong to a workspace. Invite your team as admins or visitors in Profile. Visitors have read-only access.
API ortamları ve yardımcı panel|API environments and helper panel
ekranında servis adreslerini ve gizli değerleri tanımla. Script editöründeki Uçlar sekmesine seçili ortama ait OpenAPI adresini gir. Diğer sekmeler seçili dile uygun parçacıklar, ortam değişkenleri, araçlar ve cURL dönüşümü sunar.|lets you define service URLs and secrets. In the script editor, enter the OpenAPI URL for the selected environment in the Endpoints tab. The other tabs offer language-specific snippets, environment variables, tools and cURL conversion.
Jenkins ve yerel motor|Jenkins and the local runner
Çalıştırma motoru sunucu yapılandırmasıyla belirlenir. Panelde Python ve Go scriptleri için Jenkins agent üzerinde ilgili dilin kurulu olması gerekir. Yeni makineye kurulum adımları proje deposundaki|The server configuration selects the runner. Python and Go scripts require the corresponding runtime on the Jenkins agent. For setup on a new machine, see
dosyasındadır.|in the project repository.
Bildirimler ne gösterir?|What do notifications show?
Üst çubuktaki zil, çalışma alanında elle başlatılan ve GitHub’dan tetiklenen koşuların başarı veya hata bildirimlerini gösterir. Sayaç listede duran bildirimleri sayar. Bildirimi silmek test sonucunu silmez.|The bell shows success or failure notifications for manual and GitHub-triggered runs in the workspace. The badge counts notifications still in the list. Deleting a notification keeps the test result.
Bağlantılar bölümünden Slack kanalını bağla. Sonuç arşivinde veya çalıştırma ekranında|Connect your Slack channel in Connections. In the Results archive or on the run page, use
ile özeti ve varsa log, ekran görüntüsü veya videoyu paylaşabilirsin.|to share the summary and any available logs, screenshots or video.
Tarayıcıda dayanıklı seçiciler|Stable browser selectors
Test adımlarında sabit|Use stable
kullan. Sıra numarasına dayanan XPath’ler, sayfa düzeni değiştiğinde yanlış öğeyi seçebilir.|in test steps. Position-based XPath selectors can match a different element after a layout change.
Panelin API uçları|Panel API endpoints
Bu işlemler aktif çalışma alanında ve oturum yetkileriyle çalışır.|These operations apply to the active workspace and use the signed-in account’s permissions.
Kayıtlı testi çalıştır|Run a saved test
Geçmiş sonuçları listele|List previous results
Ekran görüntüsü ve videoları listele|List screenshots and videos
Koşu bildirimlerini listele|List run notifications
Çalıştırılamadı|Could not run
Test çalıştırılamadı|Test could not run
Jenkins kaydını aç|Open the Jenkins build
Haber ver|Notify
Otomatik haber ver|Automatic notifications
Otomatik haber verme açık|Automatic notifications on
Otomatik haber verme kapalı|Automatic notifications off
Otomatik haber verme açıldı.|Automatic notifications turned on.
Otomatik haber verme kapatıldı.|Automatic notifications turned off.
Otomatik haber verme açıldı. Test kendiliğinden çalışmaya başlayınca haber verilecek.|Automatic notifications turned on. You will hear about this test once it starts running automatically.
Haber verme ayarı kaydedilemedi.|The notification setting could not be saved.
Otomatik koşularda haber veriliyor. Kapatmak için tıkla.|Automatic runs are reported. Click to turn off.
Otomatik koşularda haber verilmiyor. Açmak için tıkla.|Automatic runs are not reported. Click to turn on.
Ne zaman haber verilir?|When are you notified?
Ne zaman haber verilsin?|When should you be notified?
Bu test zamanlamayla ya da GitHub üzerinden kendiliğinden koştuğunda sonucu bildirir. Test|Reports the result when this test runs on its own, by schedule or from GitHub. You also hear about it, with the reason, when the test
çalıştırılamazsa|could not run
da nedeniyle birlikte haber gelir. Elle başlattığın koşuları etkilemez. Seçimlerin hemen kaydedilir.|. Runs you start yourself are not affected. Your choices are saved immediately.
Bu test kendiliğinden koşunca haber ver|Notify when this test runs on its own
Her otomatik koşudan sonra|After every automatic run
Yalnızca sorun olduğunda|Only when there is a problem
Slack’e de gönder|Also send to Slack
Haber panelde bildirim olarak görünür. Slack’e de göndermek için|You get a notification in the panel. To also send it to Slack, connect your channel in
GitHub ile otomatik çalıştır|Run automatically from GitHub
Testi ne başlatsın?|What should start the test?
Dala yeni commit gelince|When the branch gets a new commit
GitHub Actions başarıyla bitince|When GitHub Actions succeeds
GitHub Actions iş akışı|GitHub Actions workflow
GitHub Actions iş akışını seç.|Select the GitHub Actions workflow.
GitHub Actions iş akışları okunamadı.|GitHub Actions workflows could not be loaded.
İş akışları yükleniyor|Loading workflows
İş akışı seç|Select a workflow
İş akışı yok|No workflows
Bu depoda etkin GitHub Actions iş akışı yok.|This repository has no active GitHub Actions workflow.
Commit gelince:|On a commit:
seçtiğin dal güncellenir güncellenmez koşar; dağıtımın bitmesini beklemez.|runs as soon as the selected branch is updated, without waiting for the deployment to finish.
GitHub Actions bitince:|After GitHub Actions:
seçtiğin iş akışı (ör. deploy) o dalda başarıyla tamamlanınca koşar, yani yeni sürümü test eder.|runs once the selected workflow (such as deploy) succeeds on that branch, so it tests the new version.
Yalnızca burada dal seçtiğin testler çalışır. Depo yaklaşık dakikada bir kontrol edilir.|Only tests with a branch selected here run. The repository is checked about once a minute.
Tetikleyiciyi kaydet|Save trigger
Her test için GitHub’da ne olunca kendiliğinden çalışacağını ve sonucun kime haber verileceğini seç.|Choose what on GitHub starts each test and who hears about the result.
Elle başlattığın koşularda bildirim|Notify for runs you start
Yalnızca sorun olan koşularda|Only for runs with a problem
Önceki koşularla karşılaştırma|Comparison with previous runs
Karşılaştırılıyor|Comparing
Karşılaştırma yüklenemedi.|The comparison could not be loaded.
Bu koşu hiç başlayamadığı için karşılaştırılacak sonucu yok.|This run never started, so it has no result to compare.
Karşılaştırmak için aynı ortamda daha önce tamamlanmış bir koşu gerekiyor. Testi bir kez daha çalıştırınca burası dolar.|A comparison needs an earlier completed run in the same environment. Run the test once more to see it here.
Son koşuların süresi|Duration of recent runs
Ortalama|Average
Fark|Change
Önceki sonuç|Previous result
Yeni bozuldu|Newly broken
Düzeldi|Fixed
Yeni adım|New step
Kötüleşti|Worse
İyileşti|Better
Aynı|Same
Sayfa yüklenmesi|Page load
İlk yanıt (TTFB)|First response (TTFB)
İlk içerik (FCP)|First content (FCP)
p50 yanıt süresi|p50 response time
p95 yanıt süresi|p95 response time
p99 yanıt süresi|p99 response time
Hata oranı|Error rate
Saniyedeki istek|Requests per second
Önceki koşuda olup bu koşuda olmayan adımlar:|Steps in the previous run that this run does not have:
Ortalama, aynı ortamdaki son 10 koşunun başarılı adımlarından hesaplanır. Küçük farklar kötüleşme sayılmaz.|The average uses the passed steps of the last 10 runs in the same environment. Small differences are not counted as worse.
Zamanlanmış test başarılı|Scheduled test passed
Zamanlanmış test başarısız|Scheduled test failed
Zamanlanmış test çalıştırılamadı|Scheduled test could not run
Otomatik test başarılı|Automatic test passed
Otomatik test başarısız|Automatic test failed
Otomatik test çalıştırılamadı|Automatic test could not run
Slack mesajı gönderilemedi|Slack message could not be sent
Adım|Step
GitHub Actions okunamadı. Token’ın bu depo için "Actions: Read-only" izni olduğunu kontrol et.|GitHub Actions could not be read. Check that the token has "Actions: Read-only" access to this repository.
izni ver; testi GitHub Actions’a bağlayacaksan|access; to connect a test to GitHub Actions, also add
iznini de ekle. 3) Token’ı ve depoyu|access. 3) Enter the token and repository in
Kayıt tarayıcısı|Recording browser
Tarayıcı açılıyor|Opening the browser
Önceki sayfa|Previous page
Sayfayı yenile|Reload the page
Tarayıcıdaki adres|Address in the browser
Açık sekmeler|Open tabs
Seçenekler|Options
Kayıt tarayıcısına yaz|Type into the recording browser
Sayfaya tıkla ve normal bir tarayıcı gibi kullan. Klavyeyi panele geri almak için Shift + Esc.|Click the page and use it like a normal browser. Press Shift + Esc to give the keyboard back to the panel.
İşlem kayıt tarayıcısına iletilemedi.|Your action could not be sent to the recording browser.
Panele başka bir bilgisayardan bağlısın. Buradan kayıt yapabilmen için sistem yöneticisinin Hesap yönetimi sayfasında sana “Uzaktan kayıt” izni vermesi gerekiyor.|You are connected to the panel from another computer. To record from here, the system administrator has to give you the “Remote recording” permission on the Administration page.
Başka bir bilgisayardan tarayıcı kaydı için sistem yöneticisinin sana izin vermesi gerekiyor.|The system administrator has to allow you to use the browser recorder from another computer.
Uzaktan kayıt|Remote recording
Panele başka bir bilgisayardan bağlanınca tarayıcı kaydı yapabilir. Kayıt tarayıcısı sunucunun ağından gezinir.|Can use the browser recorder when connected to the panel from another computer. The recording browser uses the server's network.
Uzaktan kayıt izni verildi.|Remote recording allowed.
Uzaktan kayıt izni kaldırıldı.|Remote recording no longer allowed.
İzin kaydedilemedi.|The permission could not be saved.
Koşu videosu|Run video
Uyarı|Warning
`;

export const panelTranslations = entries.trim().split("\n").map((line) => line.split("|"));
