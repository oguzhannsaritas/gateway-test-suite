import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatDate } from "../../lib/utils";
import { panelTranslations } from "./panel-translations";

const PreferencesContext = createContext(null);

const TRANSLATIONS = new Map([
  ["İçeriğe geç", "Skip to content"], ["Genel", "General"], ["Oluştur", "Create"],
  ["Çalıştır ve incele", "Run and review"], ["Kaynaklar", "Resources"],
  ["Kontrol odası", "Control room"], ["Kalite özeti", "Quality overview"],
  ["Manuel test", "Manual test"], ["Adımları tasarla", "Design steps"],
  ["Testi düzenle", "Edit test"], ["Kayıtlı rotayı aç", "Open saved flow"],
  ["Tarayıcı kaydı", "Browser recorder"], ["Etkileşimi yakala", "Capture interactions"], ["Komutla rota kur", "Build flow by command"],
  ["Testi çalıştır", "Run test"], ["Canlı yürütme", "Live execution"],
  ["Sonuç arşivi", "Results archive"], ["Build ve kanıtlar", "Builds and evidence"],
  ["Test Görüntü Arşivi", "Test Media Archive"], ["Ekran görüntüsü ve videolar", "Screenshots and videos"],
  ["Koşu kanıtları", "Run evidence"], ["Testlerin bıraktığı görsel izi incele.", "Review the visual trail left by your tests."],
  ["Görsel", "Image"], ["Video", "Video"], ["Arşivde ara", "Search archive"], ["Test veya dosya adı ara", "Search test or file name"],
  ["Kanıt türü", "Evidence type"], ["Görseller", "Images"], ["Videolar", "Videos"], ["Kanıtlar taranıyor", "Scanning evidence"],
  ["Son test koşularındaki medya dosyaları hazırlanıyor.", "Preparing media files from recent test runs."],
  ["Kaydı oynat", "Play recording"], ["Görseli aç", "Open image"], ["Önizleme hazırlanıyor", "Preparing preview"],
  ["Ekran görüntüsü", "Screenshot"], ["Koşu", "Run"], ["Filtreyle eşleşen kanıt yok", "No evidence matches the filter"],
  ["Arşiv henüz boş", "The archive is empty"], ["Arama metnini veya kanıt türünü değiştir.", "Change the search text or evidence type."],
  ["Ekran görüntüsü veya video üreten ilk test koşusu burada görünecek.", "The first test run that produces a screenshot or video will appear here."],
  ["Son 500 koşu taranır", "Scans the latest 500 runs"],
  ["Test oturumu kaydı", "Test session recording"], ["Koşu ekran görüntüsü", "Run screenshot"],
  ["Kalıcı medya silme", "Permanent media deletion"], ["Ekran kaydı silinsin mi?", "Delete screen recording?"],
  ["Ekran görüntüsü silinsin mi?", "Delete screenshot?"], ["Hayır", "No"], ["Evet, sil", "Yes, delete"],
  ["Ekran kaydı silindi.", "Screen recording deleted."], ["Ekran görüntüsü silindi.", "Screenshot deleted."],
  ["Medya silinemedi.", "Media could not be deleted."], ["Arşiv", "Archive"],
  ["Ekran kaydını sil", "Delete screen recording"], ["Ekran görüntüsünü sil", "Delete screenshot"],
  ["Tüm testler", "All tests"], ["Kayıtlı test", "Saved test"], ["Sonuç", "Result"],
  ["Koşu sonucu", "Run result"], ["Tüm sonuçlar", "All results"],
  ["Saha rehberi", "Field guide"], ["Kurulum ve kullanım", "Setup and usage"],
  ["Çalışma motoru", "Execution engine"], ["Bağlı ve hazır", "Connected and ready"],
  ["Bağlantı bekleniyor", "Waiting for connection"], ["Motor bağlı", "Engine connected"],
  ["Motor çevrimdışı", "Engine offline"], ["Menüyü aç", "Open menu"],
  ["Menüyü kapat", "Close menu"], ["Kenar çubuğunu daralt", "Collapse sidebar"],
  ["Kenar çubuğunu genişlet", "Expand sidebar"], ["Sistem notları", "System notes"],
  ["Bildirimler", "Notifications"], ["Gelen kutusu temiz", "Inbox is clear"],
  ["Yeni koşu olayları burada görünecek.", "New run events will appear here."],
  ["Kalite hattı inceleme istiyor", "Quality pipeline needs review"],
  ["Kalite hattı stabil", "Quality pipeline is stable"],
  ["Kırılmayı kullanıcıdan önce gör.", "Catch failures before your users do."],
  ["Senaryoları kur, gerçek tarayıcıda yürüt ve her adımın kanıtını aynı operasyon yüzeyinde tut.", "Build scenarios, run them in a real browser, and keep evidence for every step in one workspace."],
  ["Günlük kalite özeti", "Daily quality summary"], ["Bugünkü başarı", "Today’s success"],
  ["İnceleme bekleyen", "Awaiting review"], ["Yeni senaryo kur", "Create scenario"],
  ["Koşuları izle", "View runs"], ["Test yürütme aşamaları", "Test execution stages"],
  ["Yerel motor", "Local runner"], ["Son 14 günün koşuları", "Runs in the last 14 days"],
  ["Son 14 günün başarılı ve başarısız koşuları", "Passed and failed runs in the last 14 days"],
  ["Başarısız koşuları sonuç arşivinden inceleyebilirsin.", "Review failed runs in the results archive."],
  ["Bugün başarısız koşu kaydı yok.", "No failed runs today."],
  ["Backend testleri", "Backend tests"], ["Tetikleyici", "Trigger"], ["İşlemler", "Actions"],
  ["Yürütme rotası", "Execution flow"], ["Senaryo bekliyor", "Scenario waiting"],
  ["Runner bekliyor", "Runner waiting"], ["Koşu bekliyor", "Run waiting"],
  ["Koşu sonrası oluşur", "Created after the run"], ["hazır", "ready"], ["aktif", "active"],
  ["Bugün tetiklenen", "Triggered today"], ["Geçen", "Passed"], ["Kalan hata", "Failures"],
  ["Çalışıyor", "Running"], ["tüm istasyonlar", "all stations"], ["inceleme bekliyor", "awaiting review"],
  ["canlı yürütme", "live execution"], ["14 günlük build güvenilirliği", "14-day build reliability"],
  ["Bugünün sağlığı", "Today’s health"], ["Hat dikkat istiyor.", "Pipeline needs attention."],
  ["Hat stabil.", "Pipeline is stable."], ["Son test koşuları", "Recent test runs"],
  ["Arşivi aç", "Open archive"], ["En çok koşan senaryolar", "Most-run scenarios"],
  ["Tarayıcıyı kullan. Akışı biz izleyelim.", "Use the browser. We’ll capture the flow."],
  ["Gerçek Chromium penceresinde yaptığın goto, click ve fill aksiyonları XPath’leriyle birlikte canlı hatta düşer.", "Your goto, click, and fill actions in a real Chromium window are captured live with their locators."],
  ["Başlangıç adresi", "Start URL"], ["Kaydı başlat", "Start recording"], ["Kaydı duraklat", "Pause recording"],
  ["Kayda devam et", "Resume recording"], ["Kaydı bitir", "Stop recording"], ["Örnek yükle", "Load example"],
  ["Kayıt bekliyor", "Waiting to record"], ["Recorder motoru çevrimdışı", "Recorder engine is offline"],
  ["Kayıt duraklatıldı", "Recording paused"], ["Kayıt sürüyor", "Recording in progress"],
  ["Tarayıcı açık. Adımları düzenleyebilirsin.", "The browser is open. You can edit the steps."],
  ["Yeni adımlar anlık olarak ekleniyor.", "New steps are added live."],
  ["Chromium’da yaptığın gezinme, tıklama ve form doldurma işlemleri test adımlarına eklenir.", "Browsing, clicking, and filling forms in Chromium are captured as test steps."],
  ["Yeni adımlar anlık olarak hatta aktarılıyor", "New steps are streamed to the flow live"],
  ["Kayıt arası düzenleme", "Edit during recording"], ["Manuel adım ekle", "Add manual step"],
  ["Yakalanan adımlar", "Captured steps"], ["Kaydı başlat veya manuel adım ekle.", "Start recording or add a manual step."],
  ["Tümünü sil", "Clear all"], ["Senaryo hattı", "Scenario flow"],
  ["Adımlar çalışma sırasına göre yürütülür.", "Steps run in the displayed order."],
  ["Hat henüz boş", "The flow is empty"], ["Soldan bir aksiyon seçip ilk adımı ekle.", "Choose an action on the left to add the first step."],
  ["Bekliyor", "Pending"], ["Geçti", "Passed"], ["Kaldı", "Failed"], ["Değer", "Value"],
  ["Hedef", "Target"], ["Parametre", "Parameter"], ["Aksiyon türü", "Action type"],
  ["Test türü", "Test type"], ["Git", "Navigate"], ["Tıkla", "Click"], ["Doldur", "Fill"],
  ["Metin", "Text"], ["Bekle", "Wait"], ["Yüklenme", "Load state"], ["Kaydır", "Scroll"],
  ["Görünür", "Visible"], ["Doğrula", "Assert"], ["Hedef URL", "Target URL"],
  ["XPath / selector", "XPath / selector"], ["Kaydırma yönü", "Scroll direction"], ["Yön seç", "Select direction"],
  ["Aşağı", "Down"], ["Yukarı", "Up"], ["Durum seç", "Select status"],
  ["Yüklenme durumu", "Load state"], ["Yazılacak değer", "Value to enter"], ["Beklenen metin", "Expected text"],
  ["Adımı hatta ekle", "Add step to flow"], ["Eklenen adım canlı kaydın kaldığı sıraya yerleşir.", "The step is inserted where the live recording paused."],
  ["Ne test edeceğini anlat. Operatör rotayı kursun.", "Describe what to test. Let the operator build the flow."],
  ["Canlı operatör", "Live operator"], ["Toplu senaryo", "Bulk scenario"], ["Komut kanalı", "Command channel"], ["Testi bitir", "End test"], ["Oturum aç", "Start session"],
  ["Operatör sayfayı inceliyor", "Operator is inspecting the page"], ["Enter ile gönder", "Press Enter to send"],
  ["Komutu gönder", "Send command"], ["Tek prompt / tüm rota", "One prompt / complete flow"],
  ["Akışın tamamını tarif et", "Describe the complete flow"], ["Test tarifi", "Test description"],
  ["Adımları üret", "Generate steps"],
  ["Üretilen adımları sırala, düzenle ve kaydet.", "Reorder, edit, and save the generated steps."],
  ["Senaryo adı", "Scenario name"], ["Senaryoyu kaydet", "Save scenario"],
  ["Test sonuçları", "Test results"], ["Jenkins build arşivi", "Jenkins build archive"],
  ["Her koşunun izini tek tabloda sür.", "Track every run in one table."],
  ["Build durumunu, süresini, zamanını ve konsol adımlarını filtreleyerek incele.", "Filter builds by status, duration, time, and console steps."],
  ["Toplam", "Total"], ["Başarılı", "Passed"], ["Başarısız", "Failed"],
  ["Genel filtre", "Global filter"], ["Başlangıç tarih ve saat", "Start date and time"],
  ["Bitiş tarih ve saat", "End date and time"], ["Başlangıç seç", "Select start"], ["Bitiş seç", "Select end"],
  ["Durum", "Status"], ["Tümü", "All"], ["Temizle", "Clear"], ["Yenile", "Refresh"],
  ["Test senaryosu", "Test scenario"], ["Başlangıç", "Started"], ["Bitiş", "Finished"],
  ["Tarih seç", "Select date"],
  ["Süre", "Duration"], ["Kaynak", "Source"], ["Ayrıntı", "Details"],
  ["Saha rehberi · Rev. 01", "Field guide · Rev. 01"], ["Test hattını dört net hareketle yönet.", "Manage the test pipeline in four clear moves."],
  ["Manuel kur", "Build manually"], ["Builder’ı aç", "Open builder"], ["Tarayıcıdan kaydet", "Record from browser"],
  ["Recorder’ı aç", "Open recorder"],
  ["Çalıştır ve kanıtla", "Run and prove"], ["Run ekranını aç", "Open run screen"], ["İzle", "Watch"],
  ["Fon müziği ve arayüz sesleri içerir.", "Includes background music and interface sounds."], ["ile kapat", "to close"],
  ["Aksiyon seçiminden sıralanmış senaryo hattına uzanan kısa kullanım filmi.", "A short walkthrough from action selection to an ordered scenario flow."],
  ["Tarayıcı hareketlerinin test adımlarına nasıl dönüştüğünü izle.", "See how browser interactions become executable test steps."],
  ["Test niyetini doğal dille anlatıp yürütülebilir bir rotaya dönüştür.", "Describe the test intent in natural language and turn it into an executable flow."],
  ["Senaryo seçiminden başarı sinyaline ve görsel kanıta kadar tüm koşuyu gör.", "Follow the run from scenario selection to the success signal and visual evidence."],
  ["Tanıtım videosunu kapat", "Close introduction video"],
  ["Tarayıcın video oynatmayı desteklemiyor.", "Your browser does not support video playback."],
  ["Seç", "Select"], ["Kapat", "Close"], ["Kaydet", "Save"], ["Sil", "Delete"], ["İptal", "Cancel"],
  ["Genel / Kalite özeti", "General / Quality overview"], ["Oluştur / Manuel", "Create / Manual"],
  ["Oluştur / Düzenle", "Create / Edit"], ["Oluştur / Kayıt", "Create / Recorder"], ["Çalıştır / Canlı", "Run / Live"], ["İncele / Arşiv", "Review / Archive"],
  ["İncele / Görsel kanıt", "Review / Visual evidence"],
  ["Kaynaklar / Rehber", "Resources / Guide"], ["Yürüt", "Execute"], ["Kanıt", "Evidence"],
  ["%0 başarı", "0% success"], ["başarı", "success"], ["adım", "step"], ["build gösteriliyor", "builds shown"],
  ["Trend, ilk test koşusundan sonra burada oluşacak.", "The trend will appear after the first test run."],
  ["İnceleme bekleyen başarısız adım yok.", "There are no failed steps awaiting review."],
  ["Jenkins’te henüz build bulunmuyor.", "No Jenkins builds yet."], ["Henüz tekrarlanan bir senaryo yok.", "No repeated scenarios yet."],
  ["Başlangıç rotası", "Getting started"], ["Kontrolü devral", "Take control"], ["Bir test yolu seç", "Choose a test path"],
  ["İlk senaryoyu kaydet", "Save your first scenario"], ["Adımları gözden geçir", "Review the steps"],
  ["Jenkins ile çalıştır", "Run with Jenkins"], ["Kanıtları ve logları izle", "Review evidence and logs"],
  ["Saha rehberini aç", "Open field guide"], ["Test niyetini çalıştırılabilir", "Turn test intent into an executable"],
  ["dönüştür.", "flow."], ["Türü seç, eşikleri tanımla ve her adımı sağdaki canlı yürütme rayında sırala.", "Choose a type, define thresholds, and order each step in the live execution rail."],
  ["Tarayıcı akışı", "Browser flow"], ["Tarayıcı trafiği", "Browser traffic"], ["Yük altında", "Under load"],
  ["Tarayıcıdaki mevcut isteği izle", "Observe the existing browser request"], ["Tarayıcı trafiğini gözlemle", "Observe browser traffic"],
  ["Bu adım yeni istek atmaz; önceki UI aksiyonunun oluşturduğu ağ trafiğini okur.", "This step sends no request; it reads the traffic created by the previous UI action."],
  ["Yeni istek gönderilmez; kayıttaki gerçek request okunur.", "No new request is sent; the real request in the recording is observed."],
  ["HTTP metodu", "HTTP method"], ["Logda göster", "Show in logs"], ["Payload · giden veri", "Payload · outgoing data"], ["Response · gelen veri", "Response · incoming data"],
  ["Bu gözlemi, isteği tetikleyen tıklama veya form gönderme adımından sonra ekle.", "Add this observation after the click or form submission that triggers the request."],
  ["Gözlem adımını, isteği tetikleyen tarayıcı adımından sonra ekle.", "Add the observation after the browser step that triggers the request."],
  ["Önce isteği tetikleyen bir tarayıcı adımı ekle.", "First add a browser step that triggers the request."],
  ["Gözlemi hatta ekle", "Add observation to flow"], ["Payload verisini yakala", "Capture payload data"], ["Response verisini yakala", "Capture response data"],
  ["Seçilen veri çalıştırma logunda gösterilir.", "The selected data appears in the execution log."],
  ["Yapılandırma konsolu", "Configuration console"], ["Alan + değer", "Field + value"], ["Görünür metin", "Visible text"],
  ["Yukarı / aşağı", "Up / down"], ["Locator kontrolü", "Locator check"], ["XPath için", "For XPath"],
  ["biçimini kullanabilirsin.", "format is supported."], ["Soldan bir aksiyon veya profil ekleyerek ortak senaryo hattını oluştur.", "Build the scenario flow by adding an action or profile from the left."],
  ["Kayıtlı senaryoyu aç,", "Open a saved scenario,"], ["rotayı yeniden işle.", "and refine the flow."],
  ["Bir testi seç; adımlarını çıkar, yenilerini ekle veya farklı bir adla yeni senaryoya dönüştür.", "Select a test, remove or add steps, or save it as a new scenario."],
  ["Kayıtlı test", "Saved test"], ["Düzenlemek için bir test seç", "Select a test to edit"], ["8 kayıt bulundu", "8 records found"],
  ["Değişiklikleri kaydet", "Save changes"], ["Tarayıcıyı kullan.", "Use the browser."], ["Akışı biz", "We’ll capture the"],
  ["Alanı doldur", "Fill field"], ["Kaydı kaydet", "Save recording"], ["Ne test edeceğini anlat.", "Describe what to test."],
  ["Operatör rotayı kursun.", "Let the operator build the flow."], ["Oturum kapalı", "Session closed"],
  ["Hazırım. Canlı oturumu aç; ne yapmak istediğini düz Türkçe ile söyle.", "Ready. Start a live session and describe what you want to do."],
  ["Operatör henüz bir rota çizmedi", "The operator has not created a flow yet"], ["Canlı komut gönder veya toplu senaryo üret.", "Send a live command or generate a bulk scenario."],
  ["Test yürütme", "Test execution"], ["Kayıtlı senaryoyu", "Run a saved scenario"],
  ["Jenkins veya yerel motoru tetikle, Playwright sonucunu ve kanıtları tek yüzeyde incele.", "Trigger Jenkins or the local engine and review Playwright results and evidence in one place."],
  ["Senaryo seç", "Select scenario"], ["Test seçimi bekleniyor", "Waiting for test selection"],
  ["Kayıtlı bir senaryo seçtiğinde adımları burada göreceksin.", "Select a saved scenario to view its steps here."],
  ["Run hattı boş", "Run flow is empty"], ["Üstteki listeden kayıtlı bir test seç.", "Select a saved test from the list above."],
  ["Çalıştırma öncesi", "Preflight"], ["Yürütme sonucu yalnızca backend motorunun döndürdüğü nihai duruma göre gösterilir.", "Execution status reflects only the final result returned by the backend engine."],
  ["Kronolojik kayıt", "Chronological log"], ["Koşu günlüğü", "Run log"],
  ["Kaydedilen plan sırası", "Saved plan order"], ["Adım sonuçları", "Step results"],
  ["Loglarda ara", "Search logs"], ["Mesaj veya adım ara", "Search message or step"],
  ["Log seviyesi", "Log level"], ["Tüm seviyeler", "All levels"], ["Bilgi", "Info"],
  ["Sıra", "Order"], ["Zaman", "Time"], ["Seviye", "Level"], ["Bağlam", "Context"], ["Mesaj", "Message"],
  ["Filtreyle eşleşen kayıt yok", "No log entries match the filter"], ["Yürütme kaydı yok", "No execution logs"],
  ["Arama metnini veya log seviyesini değiştir.", "Change the search text or log level."],
  ["Motor bir log döndürdüğünde kaynak sırasıyla burada görünür.", "Logs appear here in source order when the engine returns them."],
  ["Payload verisini göster", "Show payload data"], ["Payload verisini gizle", "Hide payload data"],
  ["Response verisini göster", "Show response data"], ["Response verisini gizle", "Hide response data"],
  ["Giden veri", "Outgoing data"], ["Gelen veri", "Incoming data"], ["Yakalanan veri", "Captured data"],
  ["Metot", "Method"], ["URL", "URL"], ["İçerik türü", "Content type"], ["Kısaltıldı", "Truncated"],
  ["Bu kayıtta veri gövdesi yok.", "This log has no data body."], ["Boş veri gövdesi", "Empty data body"],
  ["Adım sırasına bağlı", "Bound to step order"], ["Kanıt manifesti", "Evidence manifest"],
  ["Artifact", "Artifact"], ["Hazırlanıyor", "Preparing"], ["Önizleme yok", "Preview unavailable"],
  ["Ek ekran görüntüsü", "Additional screenshot"], ["Koşu kanıtı", "Run evidence"],
  ["Bu koşu medya kanıtı üretmedi.", "This run produced no media evidence."], ["Sonucu kapat", "Dismiss result"],
  ["Kanıtı yeni sekmede aç", "Open evidence in a new tab"], ["Önceki kanıt", "Previous evidence"], ["Sonraki kanıt", "Next evidence"],
  ["Adım kanıtı", "Step evidence"], ["Test videosu", "Test video"], ["Kanıt inceleyici", "Evidence viewer"], ["gezin", "navigate"],
  ["Her koşunun izini", "Track every run"], ["sür.", "in one table."], ["Test hattını dört", "Manage the test pipeline in four"],
  ["yönet.", "clear moves."], ["Aksiyonları seç, XPath ve değerleri gir, sırayı yürütme rayında belirle.", "Choose actions, enter XPath and values, and arrange the execution order."],
  ["Chromium’da doğal akışı uygula; goto, click ve fill hareketlerini canlı yakala.", "Perform the natural flow in Chromium and capture goto, click, and fill actions live."],
  ["Doğal dil komutunu canlı sayfada çalıştır ve aynı anda test adımına dönüştür.", "Run a natural-language command on the live page and convert it into test steps."],
  ["Jenkins build’ini tetikle; step sonuçlarını, logları ve görsel kanıtları incele.", "Trigger a Jenkins build and review step results, logs, and visual evidence."],
  ["Operasyon notları", "Operational notes"], ["Başlamadan önce", "Before you begin"], ["Backend ve port bağlantısı", "Backend and port connection"],
  ["Frontend varsayılan olarak", "The frontend connects to"], ["adresine bağlanır. Farklı bir sunucu için", "by default. For another server, define"],
  ["tanımla.", "."], [", kullanıcı ve API token değerleri yalnızca backend", ", user credentials, and API tokens must remain only in the backend"],
  ["dosyasında tutulmalı.", "file."], ["XPath seçici stratejisi", "XPath selector strategy"], ["Önce", "Prefer"],
  ["kullan. Pozisyonel XPath’ler DOM sırası değiştiğinde kolay kırılır.", ". Positional XPath selectors break easily when DOM order changes."],
  ["Backend yokken güvenli taslak modu", "Safe draft mode without a backend"],
  ["Hızlı bağlantı haritası", "Quick endpoint map"], ["Kritik uçlar", "Critical endpoints"], ["Recorder’ı dinle", "Poll recorder"],
  ["Seçili runner’ı tetikle", "Trigger selected runner"], ["Kanıtları al", "Fetch evidence"],
  ["Profil", "Profile"], ["Bağlantılar", "Connections"], ["Hesap", "Account"], ["Şifre, ekip ve yetkiler", "Password, team and roles"],
  ["Slack ve Jenkins", "Slack and Jenkins"], ["Koşular ve kanıtlar", "Runs and evidence"], ["Çıkış yap", "Sign out"],
  ["Çalışma alanı", "Workspace"], ["Sahip", "Owner"], ["Yönetici", "Admin"], ["Ziyaretçi", "Visitor"],
  ["Yalnızca görüntüleme", "View only"], ["Giriş yap", "Sign in"], ["Kayıt ol", "Sign up"], ["Hesabı oluştur", "Create account"],
  ["Tekrar hoş geldin", "Welcome back"], ["Hesabını oluştur", "Create your account"], ["Kullanıcı adı", "Username"],
  ["Şifre", "Password"], ["Şifre tekrar", "Repeat password"], ["Görünen ad", "Display name"], ["isteğe bağlı", "optional"], ["boşluksuz", "no spaces"],
  ["Hesabın yok mu?", "No account yet?"], ["Zaten hesabın var mı?", "Already have an account?"],
  ["Panele girmek için kullanıcı bilgilerini yaz.", "Enter your credentials to open the panel."],
  ["Birkaç saniyede kendi test alanını aç.", "Open your own test workspace in seconds."],
  ["Oturumun bu tarayıcıda 30 gün açık kalır.", "Your session stays signed in on this browser for 30 days."],
  ["Şifre değiştir", "Change password"], ["Mevcut şifre", "Current password"], ["Yeni şifre", "New password"],
  ["Yeni şifre tekrar", "Repeat new password"], ["Şifreyi güncelle", "Update password"], ["Profili kaydet", "Save profile"],
  ["Ekip ve yetkiler", "Team and roles"], ["Davet et", "Invite"], ["Yetki", "Role"], ["Bekleyen davetler", "Pending invites"],
  ["Bekleyen davetlerin", "Your pending invitations"], ["Kabul et", "Accept"], ["Reddet", "Decline"],
  ["Bağlantıyı kopyala", "Copy link"], ["Etkin çalışma alanı", "Active workspace"], ["Bu alandaki yetkin", "Your role here"],
  ["Yönetici · tam yetki", "Admin · full access"], ["Ziyaretçi · yalnızca görüntüleme", "Visitor · view only"],
  ["Bağlı", "Connected"], ["Bağlı değil", "Not connected"], ["Kanal kimliği", "Channel ID"], ["Otomatik bildirim", "Automatic notification"],
  ["Slack'i bağla", "Connect Slack"], ["Değişiklikleri kaydet", "Save changes"], ["Test mesajı gönder", "Send test message"],
  ["Bağlantıyı kaldır", "Disconnect"], ["Slack uygulaması oluştur", "Create a Slack app"],
  ["Kapalı · yalnızca ben gönderince", "Off · only when I send"], ["Yalnızca başarısız koşularda", "Only for failed runs"],
  ["Her koşudan sonra", "After every run"], ["Slack'e gönder", "Send to Slack"], ["Slack’e gönder", "Send to Slack"],
  ["Gönderilecek içerik", "Content to send"], ["Sonuç özeti", "Result summary"], ["Loglar", "Logs"],
  ["Ekran görüntüleri", "Screenshots"], ["Gönder", "Send"], ["Vazgeç", "Cancel"], ["Not", "Note"],
  ["Seçilenleri sil", "Delete selected"], ["Seçimi kaldır", "Clear selection"], ["Temizle", "Clear"],
  ["Silmek için kartları işaretle", "Tick cards to delete them"], ["Tuşa bas", "Press key"], ["Tuş", "Key"],
  ["Koşu arşivi", "Run archive"], ["Koşu özeti", "Run summary"], ["Başlatan", "Started by"], ["Çalıştırıcı", "Runner"], ["Yerel", "Local"],
  ...panelTranslations,
]);

const dynamicTranslations = [
  [/^(\d+) bildirim$/u, "$1 notifications"], [/^(\d+) adım$/u, "$1 steps"],
  [/^(\d+) log$/u, "$1 logs"], [/^(\d+) build gösteriliyor$/u, "$1 builds shown"],
  [/^(\d+)\/(\d+) kayıt gösteriliyor$/u, "$1/$2 entries shown"],
  [/^(\d+)\/(\d+) geçti$/u, "$1/$2 passed"], [/^Adım (\d+)$/u, "Step $1"],
  [/^(Payload|Response) ayrıntısı$/u, "$1 details"],
  [/^(\d+) görsel · (\d+) video$/u, "$1 images · $2 videos"],
  [/^Kanıt inceleyici · (\d+)\/(\d+)$/u, "Evidence viewer · $1/$2"],
  [/^(\d+)\. adımı yukarı taşı$/u, "Move step $1 up"], [/^(\d+)\. adımı aşağı taşı$/u, "Move step $1 down"],
  [/^(\d+)\. adımı sil$/u, "Delete step $1"],
  [/^(.+) çalışma alanı$/u, "$1 workspace"],
  [/^(\d+) senaryo kayıtlı$/u, "$1 saved scenarios"],
  [/^Bugün (\d+) koşu$/u, "$1 runs today"],
  [/^Son koşuda (\d+) kanıt$/u, "$1 evidence items in the last run"],
  [/^(\d+) başarısız koşu inceleme bekliyor\.$/u, "$1 failed runs awaiting review."],
  [/^başarı yüzde (.+)$/u, "$1 percent passed"],
  [/^(.+) çalıştırma yoğunluğu$/u, "Run frequency for $1"],
  [/^(.+) başarısız oldu$/u, "$1 failed"],
  [/^(.+) başarıyla tamamlandı$/u, "$1 passed"],
  [/^Sayfa açılamadı: (.+)$/u, "Could not open the page: $1"],
  [/^(\d+) kayıt bulundu$/u, "$1 entries found"],
  [/^#(.*?) build ayrıntısını aç$/u, "Open build #$1 details"],
  [/^(\d+) saatte bir$/u, "Every $1 hours"],
  [/^Kayıtlı: (\d+) saatte bir$/u, "Saved: every $1 hours"],
  [/^Deneme geçmişi \((\d+)\)$/u, "Attempt history ($1)"],
  [/^Ekran görüntüsü alınamadı: (.+)$/u, "Screenshot could not be captured: $1"],
  [/^Script · (\d+) test$/u, "Script · $1 tests"],
  [/^İstek zinciri · (\d+) istek · (\d+) doğrulama$/u, "Request chain · $1 requests · $2 assertions"],
  [/^(.+) · canlı$/u, "$1 · production"],
  [/^(.+) ortamı$/u, "$1 environment"],
  [/^(.+) satırını sil$/u, "Delete $1 row"],
  [/^(.+) koşusunun kanıtlarını sil$/u, "Delete evidence for $1"],
  [/^Doğrulamalar \((\d+)\)$/u, "Assertions ($1)"],
  [/^Başlıklar \((\d+)\)$/u, "Headers ($1)"],
  [/^Sorgu \((\d+)\)$/u, "Query ($1)"],
  [/^Değişken çıkar \((\d+)\)$/u, "Extract variables ($1)"],
  [/^Değişkenler \((\d+)\)$/u, "Variables ($1)"],
  [/^OpenAPI adresi HTTP (\d+) döndü\. Bu ortamda döküm kapalı olabilir\.$/u, "The OpenAPI URL returned HTTP $1. Documentation may be disabled in this environment."],
  [/^Tanımsız değişken: (\{\{.+?\}\})\. Ortamda, testin değişkenlerinde ya da önceki bir isteğin çıkardığı değerlerde bulunamadı\.$/u, "Undefined variable: $1. It was not found in the environment, test variables or values extracted by earlier requests."],
  [/^beklenen (.+?), gelen (.+)$/u, "expected $1, received $2"],
  [/^HTTP durumu = (.+)$/u, "HTTP status = $1"],
  [/^(\d+) öğenin (\d+) tanesinde alan yok$/u, "$2 of $1 items are missing the field"],
  [/^([\d.]+) sn$/u, "$1 s"],
  [/^(.+) hakkında bilgi$/u, (_, title) => `About ${translateUi(title, "en")}`],
  [/^(.+?): (Başlangıç seç|Bitiş seç)$/u, (_, label, placeholder) => `${translateUi(label, "en")}: ${translateUi(placeholder, "en")}`],
  [/^Son koşu: (.+)$/u, "Last run: $1"],
  [/^"(.+)" canlı ortamda \((.+)\) çalışacak\. Bu test gerçek veriyi değiştirmiyor ve mesaj göndermiyorsa devam et\.$/u, '"$1" will run in production ($2). Continue only if the test does not change real data or send messages.'],
  [/^Bu deneme canlı ortamda \((.+)\) çalışacak\. Test gerçek veriyi değiştirmiyor ve mesaj göndermiyorsa devam et\.$/u, "This trial will run in production ($1). Continue only if the test does not change real data or send messages."],
  [/^"(.+)" testi silinsin mi\? Geçmiş koşuları arşivde kalır\.$/u, 'Delete the "$1" test? Previous runs stay in the archive.'],
  [/^"(.+)" ortamı silinsin mi\? Bu işlem geri alınamaz\.$/u, 'Delete the "$1" environment? This cannot be undone.'],
  [/^“(.+)” testini silmek istiyor musun\?$/u, 'Delete the "$1" test?'],
  [/^(.+) geçti\.$/u, "$1 passed."],
  [/^(.+) başarısız\.$/u, "$1 failed."],
  [/^(.+) ortamı kaydedildi\.$/u, "Environment $1 saved."],
  [/^(.+) yüklendi\.$/u, "$1 loaded."],
  [/^(.+) için otomatik çalıştırma kapatıldı\.$/u, "Automatic runs disabled for $1."],
  [/^(.+), (.+) güncellendiğinde kendiliğinden çalışacak\.$/u, "$1 will run automatically when $2 changes."],
  [/^Yeni test olarak kaydedildi: (.+)$/u, "Saved as a new test: $1"],
  [/^(\d+) uç içinde ara · (.+)$/u, "Search $1 endpoints · $2"],
  [/^(\d+) istek$/u, "$1 requests"],
  [/^(\d+) doğrulama$/u, "$1 assertions"],
  [/^(.+) tarihinde katıldı$/u, "Joined $1"],
  [/^(.+) tarihine kadar geçerli$/u, "Expires $1"],
  [/^HTTP (.+) bekleniyordu, gelen (\d+)(.*)$/u, "Expected HTTP $1, received $2$3"],
  [/^Çok fazla hatalı deneme\. (\d+) saniye sonra tekrar dene\.$/u, "Too many failed attempts. Try again in $1 seconds."],
  [/^Bu davet "(.+)" kullanıcı adı için oluşturulmuş\.$/u, 'This invitation was created for the username "$1".'],
  [/^Bu ortamı (\d+) test kullanıyor \((.+)\)\. Önce o testlerde başka bir ortam seç\.$/u, "This environment is used by $1 tests ($2). Choose a different environment for those tests first."],
  [/^(\d+) \/ (Kaynak|Motor|Yürüt|Kanıt)$/u, (_, index, label) => `${index} / ${translateUi(label, "en")}`],
];

export function translateUi(value, language = "tr") {
  if (language !== "en" || typeof value !== "string") return value;
  const leading = value.match(/^\s*/u)?.[0] || "";
  const trailing = value.match(/\s*$/u)?.[0] || "";
  const text = value.trim();
  if (!text) return value;
  const exact = TRANSLATIONS.get(text);
  if (exact) return `${leading}${exact}${trailing}`;
  for (const [pattern, replacement] of dynamicTranslations) {
    if (pattern.test(text)) return `${leading}${text.replace(pattern, replacement)}${trailing}`;
  }
  return value;
}

const localizedAttributes = ["placeholder", "aria-label", "title", "alt"];
const attributeSelector = localizedAttributes.map((name) => `[${name}]`).join(", ");
const excludedText = 'pre, code, textarea, script, style, [contenteditable], [translate="no"]';

function localizeValue(records, key, current, language, write) {
  const previous = records.get(key);
  // A language switch changes the target, while a React update can change the source.
  const source = previous?.rendered === current ? previous.source : current;
  const rendered = translateUi(source, language);
  records.set(key, { source, rendered });
  if (rendered !== current) write(rendered);
}

function localizeText(node, language, originals) {
  if (node.parentElement?.closest(excludedText)) return;
  localizeValue(originals.text, node, node.nodeValue, language, (value) => { node.nodeValue = value; });
}

function localizeAttribute(element, name, language, originals) {
  if (element.closest('[translate="no"], pre, code')) return;
  let records = originals.attributes.get(element);
  if (!records) {
    records = new Map();
    originals.attributes.set(element, records);
  }
  const current = element.getAttribute(name);
  if (current === null) records.delete(name);
  else localizeValue(records, name, current, language, (value) => element.setAttribute(name, value));
}

function localizeTree(root, language, originals) {
  if (root.nodeType === Node.TEXT_NODE) {
    localizeText(root, language, originals);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) localizeText(walker.currentNode, language, originals);
  for (const element of [root, ...root.querySelectorAll(attributeSelector)]) {
    for (const name of localizedAttributes) {
      if (element.hasAttribute(name)) localizeAttribute(element, name, language, originals);
    }
  }
}

export function UiPreferencesProvider({ children }) {
  const [language, setLanguage] = useState(() => window.localStorage.getItem("e2e-language") === "en" ? "en" : "tr");
  const [theme, setTheme] = useState(() => window.localStorage.getItem("e2e-theme") || "system");
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const originalsRef = useRef({ text: new WeakMap(), attributes: new WeakMap() });
  const resolvedTheme = theme === "system" ? (systemDark ? "dark" : "light") : theme;

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = (event) => setSystemDark(event.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    window.localStorage.setItem("e2e-theme", theme);
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.style.colorScheme = resolvedTheme;
  }, [resolvedTheme, theme]);

  useLayoutEffect(() => {
    window.localStorage.setItem("e2e-language", language);
    document.documentElement.lang = language;
    const originals = originalsRef.current;
    localizeTree(document.body, language, originals);
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        if (change.type === "characterData" && change.target.isConnected) {
          localizeText(change.target, language, originals);
        } else if (change.type === "attributes" && change.target.isConnected) {
          localizeAttribute(change.target, change.attributeName, language, originals);
        } else if (change.type === "childList") {
          for (const node of change.addedNodes) if (node.isConnected) localizeTree(node, language, originals);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: localizedAttributes });
    return () => observer.disconnect();
  }, [language]);

  const value = useMemo(() => ({
    language,
    setLanguage,
    theme,
    setTheme,
    resolvedTheme,
    t: (text) => translateUi(text, language),
    date: (value, options) => formatDate(value, options, language),
  }), [language, resolvedTheme, theme]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function useUiPreferences() {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error("useUiPreferences must be used inside UiPreferencesProvider");
  return value;
}
