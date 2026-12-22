# Gateway-TestSuite tasarım sistemi

Açık tema, Connexease Gateway Web Panel’in Inter tipografisini, lacivert birincil eylemlerini, mavi seçim durumlarını ve açık veri yüzeylerini kullanır. E2E Tester’ın koyu teması aynı rolleri lacivert zemin ve açık metinle uygular. Açık, Koyu ve Sistem seçimi her ekran için geçerlidir.

- Renk, yazı, boşluk, köşe, gölge ve hareket tokenları [tokens.css](tokens.css) içinde tanımlanır.
- Uygulama kabuğu, tablolar, menüler, grafikler ve giriş düzenine ait ortak kurallar [gateway-theme.css](src/gateway-theme.css) içinde yer alır.
- Inter dosyaları ve lisansı [public/fonts](public/fonts) altında tutulur. Teknik değerler ve loglar monospace ölçeğini kullanır.

## Yüzeyler ve kontroller

- Açık temada navigasyon arka planı `#FAFAFC`, kart ve form yüzeyleri beyazdır. İnce çerçeveler içerik alanlarını ayırır. Açılır panellerde gölge, aktif veya seçili kontrollerde mavi vurgu kullanılır.
- Birincil eylem `#0A0D36`, mavi vurgu `#3860EE`, seçim zemini `#E1E7FD` üzerinden tanımlanır. Başarı, hata ve uyarı renkleri durum bildiren etiketlerde kullanılır.
- Buton, giriş ve tetikleyicilerin köşeleri 6 px, standart kartların 8 px, metrik kartlarının 12 px’dir. Masaüstünde küçük butonlar 32 px, standart butonlar 40 px ve giriş eylemi 48 px’dir. Dokunmatik kontrollerde daha geniş hedef alanı kullanılır.
- Dropdown ve tarih seçicinin odak, aktif ve seçili durumları ayrı görünür. Mevcut yön tuşları, Escape, dışarı tıklama ve arama davranışları aynı bileşenler tarafından yönetilir.

## Tablolar ve grafikler

- Sonuç arşivinde tablo başlığı, en az 52 px satır yüksekliği, yatay ve dikey ayraçlar ile beyaz ve `#F9F9F9` zeminli alternatif satırlar kullanılır. Dar ekranlarda hücreler kendi etiketiyle satır kartına dönüşür.
- Kayıtlı testler ve backend testleri masaüstünde hizalı sütunlar kullanır. Sütun genişliği azaldığında seçim ve işlem kontrolleri satır içinde yeniden dizilir.
- Koşu trendi 2 px düz çizgiler, kesikli ızgara ve değerleri gösteren açılır bilgi kutusundan oluşur. Başarı grafiği merkezde oranı, çevresinde koşu varsa başarı payını gösterir. Sayılar kayıtlı koşulardan gelir.

## Sayfa düzenleri

Sol navigasyon ve üst çubuk tüm çalışma ekranlarında ortaktır. Dashboard özet kartlarını, grafikleri ve son koşuları tek akışta sunar. Oluşturucular, arşivler ve yönetim ekranları kendi işlerine uygun içerik düzenini kullanır. Giriş ve kayıt geniş ekranda sol tanıtım alanı ve sağ form olarak, mobilde tek kolon olarak açılır.

Kaynak tasarım Connexease Gateway Web Panel.
