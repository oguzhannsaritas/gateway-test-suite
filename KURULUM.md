# Gateway-TestSuite kurulum rehberi

Kurulum tek komuttur: `./kur.sh`. Makinede yoksa Docker'ı kurar, MongoDB'yi, paneli ve Jenkins'i hazırlayıp başlatır, parolaları üretir ve her gece yedek alır.

1. [Gerekenler](#1-gerekenler)
2. [Kur](#2-kur)
3. [Adresi aç: Nginx ve HTTPS](#3-adresi-aç-nginx-ve-https)
4. [İlk hesap ve ekip](#4-ilk-hesap-ve-ekip)
5. [Jenkins](#5-jenkins)
6. [Veriler nerede saklanır](#6-veriler-nerede-saklanır)
7. [Yedek, geri yükleme ve taşıma](#7-yedek-geri-yükleme-ve-taşıma)
8. [Günlük işler](#8-günlük-işler)
9. [Sorun giderme](#9-sorun-giderme)
10. [Son kontrol](#10-son-kontrol)

Docker kullanmadan, her parçayı elle kurmak istersen [KURULUM-DOCKERSIZ.md](KURULUM-DOCKERSIZ.md) dosyasına bak. Panelin özellikleri ve test yazma [README](README.md) içinde.

## 1. Gerekenler

- Ubuntu Server 24.04 LTS ve `sudo` yetkisi olan bir kullanıcı. Docker'ın desteklediği başka bir Linux da olur.
- En az 4 çekirdek, 8 GB bellek ve 60 GB SSD. Rahat kullanım için 8 çekirdek, 16 GB bellek ve 100 GB SSD. Çalışan her tarayıcı testi yaklaşık 2 GB bellek ister.
- x86 işlemcide AVX desteği. Sanal makinede işlemci tipini `host` yap, MongoDB bunsuz açılmaz.
- Makine test edilecek adreslere erişebilmeli (staging, VPN arkasındaki servisler). Bu adresler yalnızca izinli IP'leri kabul ediyorsa makinenin sabit bir çıkış IP'si olmalı.
- Panelin adresi. Kendi alan adı (`https://test.sirket.com`) da olur, var olan bir sitenin alt yolu (`https://sirket.com/test-suite`) da.

İnternete çıkış kısıtlıysa şu adreslere izin ver: `github.com`, `get.docker.com`, `*.docker.com`, `*.docker.io`, `deb.debian.org`, `registry.npmjs.org`, `cdn.playwright.dev`, `playwright.download.prss.microsoft.com`, `updates.jenkins.io`, `get.jenkins.io` ve yönlendirdiği yansılar. Panel çalışırken `api.github.com`, `slack.com`, `files.slack.com` ve test edilen siteler de gerekir.

## 2. Kur

```bash
git clone https://github.com/oguzhannsaritas/gateway-test-suite.git
```

```bash
cd gateway-test-suite && ./kur.sh
```

Başka bir bilgisayardaki `.env` dosyasını kopyalama. Bütün parolalar ve anahtarlar bu makinede üretilir ve `docker/.env` dosyasına yazılır.

Betik üç şey sorar:

| Soru | Cevap |
| --- | --- |
| Panel hangi adreste açılacak? | Kullanıcıların tarayıcıya yazacağı tam adres. Alt yol kullanacaksan onu da yaz: `https://sirket.com/test-suite` |
| Testleri Jenkins çalıştırsın mı? | `E`, önerilen seçim. `h` dersen testler panelin içinde çalışır, Python ve Go API testleri çalışmaz. |
| AdminGateway hesabının parolası | En az 12 karakter. Boş bırakırsan üretilir ve kurulumun sonunda bir kez gösterilir. |

İlk kurulum internet hızına göre 5–15 dakika sürer. Bittiğinde panelin adresini, Jenkins'in adresini ve Nginx ayarını yazar. 5003 ya da 8080 portu doluysa sıradaki boş portu seçer.

Soru sormadan kurmak için:

```bash
PANEL_URL=https://sirket.com/test-suite JENKINS=evet ./kur.sh
```

**Depo özelse (private)** `git clone` kullanıcı adı ve parola sorar. Kullanıcı adına `oguzhannsaritas` yaz, parola yerine de depo sahibinin oluşturduğu token'ı gir. Token, GitHub'da **Settings → Developer settings → Personal access tokens → Fine-grained tokens** sayfasında oluşturulur: yalnızca bu depo seçilir ve yalnızca **Contents: Read-only** izni verilir. Güncellemede yeniden sorulmasın istersen klonlamadan önce `git config --global credential.helper store` çalıştır.

## 3. Adresi aç: Nginx ve HTTPS

Panel yalnızca makinenin içinden erişilen bir portta dinler (`127.0.0.1:5003`). Dışarıya Nginx ile açılır.

**Adres bu makinedeki Nginx'te zaten varsa** (örneğin `https://sirket.com/test-suite`), betiğin yazdığı `location` bloğunu o sitenin `server` bloğuna ekle. Bloğu yeniden görmek için:

```bash
./kur.sh nginx
```

```bash
sudo nginx -t && sudo systemctl reload nginx
```

**Yeni bir alan adı için** DNS'te makinenin IP adresini gösteren bir A kaydı aç ve 80 ile 443 portlarına izin ver. Sonra `test.sirket.com` yerine kendi adresini, `5003` yerine betiğin yazdığı portu koyarak şunları çalıştır. Son komut ücretsiz sertifikayı alır, HTTPS'i açar ve sertifikayı kendiliğinden yeniler.

```bash
sudo apt-get install -y nginx certbot python3-certbot-nginx
```

```bash
sudo tee /etc/nginx/sites-available/gateway-testsuite > /dev/null <<'NGINX'
server {
    listen 80;
    listen [::]:80;
    server_name test.sirket.com;

    location / {
        proxy_pass http://127.0.0.1:5003;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 2m;
        proxy_read_timeout 7h;
    }
}
NGINX
sudo ln -sf /etc/nginx/sites-available/gateway-testsuite /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

```bash
sudo certbot --nginx --redirect -d test.sirket.com
```

**Nginx başka bir yerdeyse:**

- Başka bir makinedeyse `docker/.env` içindeki `PANEL_LISTEN` satırına bu makinenin iç IP adresini yaz (`10.0.0.5:5003` gibi) ve `./kur.sh` çalıştır. O porta yalnızca Nginx'in makinesi erişebilsin. `ufw` bunu engellemez, Docker'ın açtığı portlar onun kurallarını atlar. Kuralı ağ güvenlik duvarında tanımla.
- Aynı makinede ama bir konteynerin içindeyse onu `gateway-testsuite_runner` ağına ekle ve `proxy_pass http://panel:5003;` kullan.

`proxy_read_timeout 7h` satırını silme. Panel, test bitene kadar isteği açık tutar.

## 4. İlk hesap ve ekip

1. Panel adresinin sonuna `/register` ekleyip kendi hesabını aç.
2. `docker/.env` içinde `ALLOW_REGISTRATION=false` yap ve `./kur.sh` çalıştır. Bundan sonra yalnızca davet edilenler hesap açabilir.
3. Ekibi davet et: **Profil → Ekip ve yetkiler** bölümünde yetkiyi seçip **Davet et** düğmesine bas ve bağlantıyı gönder. Bağlantı 7 gün geçerlidir.
4. Tarayıcı kaydı yapacak kişilere izin ver: **AdminGateway** ile giriş yap, **Hesap yönetimi → Kullanıcılar** listesinde kişinin **Uzaktan kayıt** kutusunu işaretle. Kayıt tarayıcısı sunucuda çalışır ve sunucunun ağından gezinir, bu yüzden izni yalnızca güvendiğin kişilere ver.

Hazır gelen tek hesap, sistem yöneticisi **AdminGateway**'dir. Diğer hesaplar, testler ve sonuçlar bu makinede sıfırdan oluşur. Slack ve GitHub'ı herkes kendi **Bağlantılar** sayfasından kurar, adımlar README'de: [Slack](README.md#slack), [GitHub](README.md#github-ile-otomatik-çalıştırma). Test edilen site Cloudflare arkasındaysa [README'deki adımlara](README.md#cloudflare-arkasındaki-siteler) bak.

Hesabı olan herkes kendi alanında test yazıp çalıştırabilir, API testleri de bu makinede kod çalıştırır. Bu yüzden yalnızca güvendiğin kişileri davet et. Ekipteki **Ziyaretçi** yetkisi senin alanını yalnızca görüntüler, kişinin kendi alanını kısıtlamaz.

## 5. Jenkins

Jenkins'te elle kurulacak bir şey yok. Yönetici hesabını, test işini, iki agent'ı ve panelin bağlantısını `./kur.sh` hazırlar. Jenkins dışarıya kapalıdır: kimse kendi kendine hesap açamaz, giriş yapmayan hiçbir sayfayı göremez ve testler Jenkins'in kendi kullanıcısıyla değil ayrı agent'larda çalışır.

### Jenkins'i aç

Kendi bilgisayarında SSH tüneli aç. Betik 8080 yerine başka bir port yazdıysa ikisini de onunla değiştir.

```bash
ssh -L 8080:127.0.0.1:8080 kullanici@SUNUCU
```

Tünel açıkken Chrome ya da Firefox'ta `http://jenkins.localhost:8080` adresine git. Kullanıcı adı `admin`, parolası sunucuda:

```bash
grep JENKINS_ADMIN_PASSWORD docker/.env
```

Paroladan emin değilsen ya da değiştirmek istersen o satırı değiştirip `./kur.sh` çalıştır.

### Aynı anda kaç tarayıcı testi çalışsın

**Manage Jenkins → Nodes → gateway-browser → Configure** sayfasındaki **Number of executors** değeri. Her biri için yaklaşık 2 GB boş bellek gerekir.

### API testlerinin gizli değerleri

Panelde gizli işaretlenen ortam değişkenlerinin değerleri Jenkins'ten okunur. Gizli değişkeni olan her ortam için bir kez:

1. Panelde **Backend → Ortamlar** sayfasında ortamı aç ve `gts-backend-` ile başlayan kimliği kopyala.
2. Jenkins'te **Manage Jenkins → Credentials → System → Global** sayfasında **Add Credentials** düğmesine bas, **Secret text** seç ve **Next** de.
3. **ID** alanına kopyaladığın kimliği yaz. **Secret** alanına değişken adlarını ve değerlerini JSON olarak yaz, örneğin `{"api_key":"…","password":"…"}`. **Create** ile kaydet.

### Başka birine Jenkins hesabı

Testler panelden çalıştırılır, sonuçlar da orada görünür. Jenkins hesabı yalnızca Jenkins'i yönetecek ya da build kayıtlarına bakacak kişiye gerekir.

1. **Manage Jenkins → Users → Create User** ile hesabı aç.
2. **Manage Jenkins → Security → Authorization** altında **Add user** ile ekle. Kayıtlara bakacak kişiye **Overall / Read** ve **Job / Read**, yönetecek kişiye **Overall / Administer** ver.

**Job / Read herkesin testini gösterir:** test kodunu, adımlara elle yazılmış parolaları, ekran görüntülerini ve videoları. **Administer** yetkisi olan kişi gizli değerleri de okuyabilir. İkisini de az kişiye ver. Kişi ayrılınca hem hesabını hem **Authorization** listesindeki satırını sil.

Jenkins ve eklentileri `./kur.sh guncelle` ile güncellenir. **Manage Jenkins** sayfasının üstünde kırmızı bir güvenlik uyarısı görürsen bekletmeden çalıştır.

## 6. Veriler nerede saklanır

| Veri | Yeri | Yedekte mi |
| --- | --- | --- |
| Hesaplar, ekipler, testler, API ortamları, zamanlamalar, sonuçlar, ekran görüntüleri, videolar, Slack ve GitHub bağlantıları (şifreli) | MongoDB, `gateway-testsuite_mongo-data` diski | Evet |
| Jenkins hesapları, test işi, API testlerinin gizli değerleri | `gateway-testsuite_jenkins-home` diski | Evet |
| Panelin ayarları, parolalar, şifreleme anahtarı | `docker/.env` | Evet |
| Jenkins build kayıtları (son 200) ve dosyaları (son 50) | `gateway-testsuite_jenkins-home` diski | Hayır, sonuçlar panelde de durur |
| Yedekler | `yedekler/` | Makinenin dışına sen kopyalarsın |

Diskler Docker'ın kendi klasöründe, `/var/lib/docker/volumes` altındadır. Kodu güncellemek, konteynerleri silmek ya da makineyi yeniden başlatmak onlara dokunmaz. **`docker compose down -v` komutu ise bütün veriyi kalıcı olarak siler**, `-v` ekleme.

Görüntülü ve videolu 1000 koşu yaklaşık 2–2,5 GB tutar. Panel eski sonuçları kendiliğinden silmez, **Test Görüntü Arşivi** sayfasında seçip silebilirsin.

## 7. Yedek, geri yükleme ve taşıma

Her gece 03.00'te `yedekler/` altına yeni bir klasör açılır ve son 14 yedek saklanır. Klasörü ve sayıyı `docker/.env` içindeki `BACKUP_DIR` ve `BACKUP_KEEP` belirler. Hemen yedek almak için:

```bash
./kur.sh yedek
```

Yedekler aynı makinede durduğu için makine bozulursa onlar da gider. Düzenli olarak başka bir yere kopyala. İçlerinde parolalar olduğundan klasörü yalnızca root okuyabilir:

```bash
sudo rsync -a yedekler/ kullanici@YEDEK-SUNUCU:/yedek/gateway-testsuite/
```

Geri yüklemek için aşağıdaki komutu çalıştır, listeden bir ad yaz ve `evet` diyerek onayla. Paneldeki verinin yerine yedek geçer. Betik önce o anki hâlin de yedeğini alır.

```bash
./kur.sh geri-yukle
```

**Başka bir makineye taşımak için** yeni makinede `./kur.sh` ile kur, eski makinedeki yedek klasörünü yeni makinenin `yedekler/` klasörüne kopyala ve `./kur.sh geri-yukle` çalıştır. Hesaplar, testler, bağlantılar ve Jenkins'teki gizli değerler gelir. AdminGateway ve Jenkins yöneticisinin parolaları yeni makinedeki gibi kalır.

## 8. Günlük işler

| İş | Komut |
| --- | --- |
| Ayar değiştir | `docker/.env` dosyasını düzenle, sonra `./kur.sh` |
| Yeni sürüme geç | `./kur.sh guncelle` |
| AdminGateway parolasını değiştir | `./kur.sh parola` |
| Bütün komutlar | `./kur.sh yardim` |

Bunlar `docker` klasöründen çalışır (`cd docker`):

| İş | Komut |
| --- | --- |
| Parçaların durumu | `sudo docker compose ps` |
| Panelin logu, canlı | `sudo docker compose logs -f --tail 100 panel` |
| Jenkins'in logu | `sudo docker compose logs --tail 100 jenkins` |
| Paneli yeniden başlat | `sudo docker compose restart panel` |
| Hepsini durdur | `sudo docker compose stop` |
| Yeniden başlat | `sudo docker compose start` |

Güncelleme önce yedek alır, sonra GitHub'daki `main` dalını çeker, Jenkins ve MongoDB'nin yeni sürümlerini de indirir. Güncellemek, yeniden başlatmak ve ayar değiştirmek çalışan testleri ve açık kayıtları keser, bunları kimse test çalıştırmıyorken yap. Makine yeniden başlarsa hepsi kendiliğinden açılır.

Yeni sürüm sorun çıkarırsa `git log --oneline -5` ile önceki sürümün kısa kodunu bul, `git checkout KOD` ve `./kur.sh` çalıştır. Sonraki güncellemeden önce `git checkout main` ile geri dön.

README'deki [`MAX_RUNS_PER_USER`, `STEP_TIMEOUT_MS`](README.md#yapılandırma-env) gibi sınırları da `docker/.env` dosyasına satır olarak ekleyebilirsin.

## 9. Sorun giderme

Betik bir parça açılmazsa son log satırlarını kendisi yazar. Jenkins'te başlayan bir testin ayrıntısı, build'in **Console Output** sayfasındadır.

| Belirti | Sebep ve çözüm |
| --- | --- |
| Panel boş sayfa açılıyor ya da "404" yazıyor | `docker/.env` içindeki `PANEL_URL` ile tarayıcıdaki adres aynı değil. Düzeltip `./kur.sh` çalıştır. Arayüz bu adrese göre derlenir. |
| "502 Bad Gateway" | Panel çalışmıyor ya da Nginx'teki port yanlış. `./kur.sh nginx` doğru portu yazar. |
| Uzun bir test sürerken "504 Gateway Time-out" | Nginx'te `proxy_read_timeout 7h` satırı eksik ya da öndeki başka bir proxy bağlantıyı erken kesiyor. |
| "Yeni kayıtlar kapalı. Bir davet bağlantısıyla kayıt olabilirsin." | `ALLOW_REGISTRATION=false` iken beklenen davranış. Kişiyi [davet et](#4-ilk-hesap-ve-ekip). |
| Tarayıcı kaydı izin istiyor | Sistem yöneticisi **Uzaktan kayıt** iznini vermemiş, [4. bölüme](#4-ilk-hesap-ve-ekip) bak. |
| "Python ve Go testleri Jenkins agent üzerinde çalışır." | Jenkins kapalı kurulmuş. `docker/.env` içinde `COMPOSE_PROFILES=jenkins` yapıp `./kur.sh` çalıştır. |
| "Jenkins bu koşuya ait geçerli bir Backend sonucu döndürmedi." | Console Output'ta `Could not find credentials entry with ID 'gts-backend-…'` varsa o ortamın [gizli değerleri](#api-testlerinin-gizli-değerleri) Jenkins'te yok. |
| Testler "Sırada" bekliyor | Çalışan testler agent'ı doldurmuş ya da agent kapalı: `sudo docker compose ps`. |
| "Bu makinede önceki kurulumun verisi duruyor ama docker/.env yok." | Ayar dosyası silinmiş. Son yedekteki `ayarlar.env` dosyasını `docker/.env` adıyla geri koy. |
| `git pull` "Authentication failed" ya da "Repository not found" yazıyor | Depo özel ve token eksik, süresi dolmuş ya da bu depoya yetkisiz. |
| Testler yavaşlıyor ya da ortasında kesiliyor | Bellek yetmiyor olabilir (`free -h`). `gateway-browser` executor sayısını azalt. |
| Disk doluyor | `sudo docker system df` nerede yer tutulduğunu gösterir. Eski derlemelerden kalanları `sudo docker builder prune` siler, veriye dokunmaz. |

## 10. Son kontrol

- [ ] Panel adresi HTTPS ile açılıyor, kendi hesabınla giriş yapabildin.
- [ ] `ALLOW_REGISTRATION=false`.
- [ ] Panelden başlatılan bir tarayıcı testi ve bir API testi geçti.
- [ ] **AdminGateway** ile giriş yapılabiliyor ve izin verilen biri tarayıcı kaydı yapabildi.
- [ ] `yedekler/` klasöründe bugünün yedeği var ve düzenli olarak başka bir yere kopyalanıyor.
- [ ] Makine `sudo reboot` ile yeniden başlatıldı ve panel kendiliğinden açıldı.
- [ ] AdminGateway parolası ve `docker/.env` dosyasının bir kopyası parola kasasında.
