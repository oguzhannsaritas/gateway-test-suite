# Docker kullanmadan kurulum

**Kolay yol [KURULUM.md](KURULUM.md):** Docker ile tek komut. Bu rehber aynı şeyi Docker kullanmadan, her parçayı elle kurarak yapar.

Projeyi boş bir Linux makinesine baştan sona kurar: panel, veritabanı, Jenkins, HTTPS, yedek ve güncelleme. Komutlar **Ubuntu 24.04 LTS** içindir ve yazıldığı sırayla çalıştırılır. Panelin özellikleri ve test yazma [README](README.md) içinde anlatılır.

1. [Başlamadan önce](#1-başlamadan-önce)
2. [Makineyi hazırla](#2-makineyi-hazırla)
3. [MongoDB](#3-mongodb)
4. [Proje](#4-proje)
5. [Ayarlar](#5-ayarlar)
6. [Paneli başlat](#6-paneli-başlat)
7. [Kurulumu dene](#7-kurulumu-dene)
8. [Alan adı ve HTTPS](#8-alan-adı-ve-https)
9. [Jenkins](#9-jenkins): kurulum, hesaplar, test işi, agent'lar, güvenlik
10. [Ekibi ekle](#10-ekibi-ekle)
11. [Veriler nerede saklanır](#11-veriler-nerede-saklanır)
12. [Yedek ve geri yükleme](#12-yedek-ve-geri-yükleme)
13. [Günlük kullanım](#13-günlük-kullanım)
14. [Güncelleme](#14-güncelleme)
15. [Sorun giderme](#15-sorun-giderme)
16. [Son kontrol](#16-son-kontrol)
17. [Başka kurulumlar](#17-başka-kurulumlar)

## 1. Başlamadan önce

### Ne kuruluyor

```text
Kullanıcı ──HTTPS──▶ Nginx :443 ──▶ Panel :5003 ──▶ MongoDB :27017
                                        │
                                        └──▶ Jenkins :8080 ──▶ gateway-browser   tarayıcı testleri
                                                           └──▶ gateway-backend   API testleri
```

| Parça | Görevi | Dışarıya açık mı |
| --- | --- | --- |
| Nginx, 80 ve 443 | HTTPS adresini sunar, istekleri panele iletir | Evet |
| Panel, 5003 | Arayüz, API, zamanlanmış testler ve tarayıcı kaydı | Hayır |
| MongoDB, 27017 | Bütün kalıcı veri | Hayır |
| Jenkins, 8080 | Testleri sıraya koyar, agent'lara dağıtır | Hayır, SSH tüneliyle açılır |
| İki Jenkins agent'ı | Testleri çalıştırır | Hayır |

Hepsi tek makinede çalışır.

Panel boş kurulur. Hazır gelen tek hesap, sistem yöneticisi **AdminGateway**'dir. Diğer hesaplar, testler ve sonuçlar bu makinede sıfırdan oluşur.

### Makine

- Ubuntu Server 24.04 LTS, SSH erişimi ve `sudo` yetkisi. Ubuntu 26.04 için MongoDB 8.0 sunucu paketi henüz yok.
- En az 4 çekirdek, 8 GB bellek ve 60 GB SSD. Rahat kullanım için 8 çekirdek, 16 GB bellek ve 100 GB SSD. Çalışan her tarayıcı testi yaklaşık 2 GB bellek ister.
- x86 işlemcide AVX desteği. MongoDB bunsuz açılmaz.
- Makine, test edilecek adreslere erişebilmeli (staging, VPN arkasındaki servisler). Bu adresler yalnızca izinli IP'leri kabul ediyorsa makinenin sabit bir çıkış IP'si olmalı.

Makinenin internete çıkışı kısıtlıysa şu adreslere izin ver:

| Ne için | Adresler |
| --- | --- |
| Kurulum ve güncelleme | `github.com`, `registry.npmjs.org`, `cdn.playwright.dev`, `playwright.download.prss.microsoft.com`, `deb.nodesource.com`, `repo.mongodb.org`, `pgp.mongodb.com`, `pkg.jenkins.io`, `updates.jenkins.io`, `get.jenkins.io` ve yönlendirdiği yansılar, `acme-v02.api.letsencrypt.org`, Ubuntu depoları |
| Çalışırken | `github.com`, `registry.npmjs.org`, `api.github.com`, `slack.com`, `files.slack.com` ve test edilen siteler |

### Önceden netleştir

| Karar | Etkisi |
| --- | --- |
| Panelin adresi ne olacak? | Rehberde `test.sirket.com` geçer. Bu ad için DNS kaydı açabilmelisin. |
| Jenkins kurulacak mı? | Kurulmazsa 9. bölümü atla. Farkı [17. bölümde](#17-başka-kurulumlar) yazıyor. |
| GitHub deposu özel (private) mi? | Özelse depo sahibinden bir GitHub token'ı iste. Nasıl oluşturulacağı [4. bölümde](#4-proje) yazıyor. |

`test.sirket.com` ve `kullanici@SUNUCU` örnektir, kendi değerlerinle değiştir. Rehber boyunca üretilen parolaları bir parola kasasına kaydet.

## 2. Makineyi hazırla

Sunucuya her bağlandığında ve uzun aralardan sonra önce `sudo -v` çalıştırıp parolanı gir. Böylece yapıştırdığın bloklar ortasında parola sormaz.

```bash
sudo apt-get update
sudo apt-get -y upgrade
```

```bash
sudo timedatectl set-timezone Europe/Istanbul
sudo apt-get install -y ca-certificates curl gnupg git openssl nano ufw nginx ffmpeg
```

Güvenlik duvarında yalnızca SSH ve web açık kalsın. SSH 22 dışında bir porttaysa önce o portu aç (`sudo ufw allow PORT/tcp`), yoksa bağlantın kesilir.

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw --force enable
```

Bulut sunucusunda sağlayıcının kendi güvenlik duvarında da yalnızca 22, 80 ve 443 açık olsun.

Node.js 26 LTS'yi NodeSource deposundan kur:

```bash
curl -fsSL https://deb.nodesource.com/setup_26.x -o /tmp/nodesource_setup.sh
sudo bash /tmp/nodesource_setup.sh
sudo apt-get install -y nodejs
node --version
```

Son komut `v26` ile başlayan bir sürüm yazmalı.

## 3. MongoDB

x86 makinede önce AVX desteğine bak. Komut hiçbir şey yazmıyorsa sanal makinenin işlemci tipini `host` yap ya da başka bir makine seç. ARM makinede bu kontrolü atla, işlemcinin en az ARMv8.2-A olması yeterli.

```bash
grep -o -m1 avx /proc/cpuinfo | head -1
```

```bash
curl -fsSL https://pgp.mongodb.com/server-8.0.asc \
  | sudo gpg --dearmor -o /usr/share/keyrings/mongodb-server-8.0.gpg
echo 'deb [arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-8.0.gpg] https://repo.mongodb.org/apt/ubuntu noble/mongodb-org/8.0 multiverse' \
  | sudo tee /etc/apt/sources.list.d/mongodb-org-8.0.list
sudo apt-get update
sudo apt-get install -y mongodb-org
sudo systemctl enable --now mongod
```

MongoDB yalnızca makinenin içinden erişilir. Yine de parola koy, çünkü ekibin yazdığı API testleri de bu makinede çalışır. İki parola üret: birincisi veritabanı yöneticisi `gts-db-admin`, ikincisi panelin kullanacağı `gts-panel` için.

```bash
openssl rand -hex 24
openssl rand -hex 24
```

`mongosh` aç ve aşağıdaki satırları **tek tek** gir. `createUser` satırları parolayı ayrıca sorar.

```bash
mongosh
```

```js
use admin
db.createUser({ user: "gts-db-admin", pwd: passwordPrompt(), roles: ["root"] })
use gateway_testsuite
db.createUser({ user: "gts-panel", pwd: passwordPrompt(), roles: ["readWrite"] })
exit
```

Parola zorunluluğunu aç:

```bash
printf '\nsecurity:\n  authorization: enabled\n' | sudo tee -a /etc/mongod.conf
sudo systemctl restart mongod
```

Panel kullanıcısıyla bağlanmayı dene. Parolayı sorduktan sonra `{ ok: 1 }` yazmalı.

```bash
mongosh --quiet --username gts-panel --authenticationDatabase gateway_testsuite \
  gateway_testsuite --eval 'db.runCommand({ ping: 1 })'
```

## 4. Proje

Depo özelse (private) indirmek için yalnızca okuma yetkisi olan bir GitHub token'ı gerekir. Token'ı **depo sahibi** kendi GitHub hesabında oluşturur, başka bir hesabın token'ı bu depoda çalışmaz:

1. **Settings → Developer settings → Personal access tokens → Fine-grained tokens** sayfasında **Generate new token** düğmesine bas.
2. **Expiration** için **No expiration** seç. Süreli bir token dolduğu gün güncelleme ve Jenkins testleri durur.
3. **Repository access** için **Only select repositories** seç ve bu depoyu işaretle.
4. **Permissions** altında yalnızca **Contents** izni ver, **Read-only** olarak kalsın.
5. Token'ı oluştur ve kopyala, bir daha gösterilmez. Parola kasasına kaydet, [9.4](#94-test-işi) adımında yeniden gerekecek.

Panel, yetkisi sınırlı `gts` kullanıcısıyla çalışır ve `/srv/gateway-testsuite` klasöründe durur.

```bash
sudo useradd --system --create-home --home-dir /var/lib/gts --shell /bin/bash gts
sudo install -d -o gts -g gts /srv/gateway-testsuite
sudo -H -u gts bash -c 'cd /srv/gateway-testsuite && git config --global credential.helper store && git clone https://github.com/oguzhannsaritas/gateway-test-suite.git .'
```

Depo özelse son komut kullanıcı adı ve parola sorar. Kullanıcı adına `oguzhannsaritas`, parolaya token'ı yaz. Parola yazılırken ekranda görünmez. Git bunları `/var/lib/gts/.git-credentials` dosyasında saklar, güncellemelerde yeniden sormaz.

Paketleri kur, kayıt tarayıcısının kullanacağı Chromium'u indir ve arayüzü derle. `NODE_ENV=production` ya da `--omit=dev` kullanma, derleme araçları da gerekir.

```bash
sudo -H -u gts bash -c 'cd /srv/gateway-testsuite && npm ci && npx playwright install chromium ffmpeg && npm run build'
```

Chromium'un istediği sistem kitaplıklarını kur:

```bash
sudo node /srv/gateway-testsuite/node_modules/playwright/cli.js install-deps chromium
```

## 5. Ayarlar

Bütün ayarlar `/srv/gateway-testsuite/.env` dosyasındadır. Önce `gts` kullanıcısına geç:

```bash
sudo -iu gts
```

Dosyayı oluştur. Komut, `gts-panel` için ürettiğin veritabanı parolasını sorar; yazarken görünmez. `APP_SECRET` kendiliğinden üretilir.

```bash
cd /srv/gateway-testsuite
{
umask 077
read -rsp 'gts-panel veritabanı parolası: ' DB_PAROLA; echo
cat > .env <<EOF
HOST=127.0.0.1
PORT=5003
TRUST_PROXY=true
ALLOW_REGISTRATION=true
APP_SECRET=$(openssl rand -hex 32)
SYSTEM_ADMIN_PASSWORD_HASH=

MONGODB_URI=mongodb://gts-panel:$DB_PAROLA@127.0.0.1:27017/gateway_testsuite?authSource=gateway_testsuite
MONGODB_DATABASE=gateway_testsuite

RUNNER_MODE=local
JENKINS_JOB_URL=http://127.0.0.1:8080/job/Gateway-TestSuite
JENKINS_USER=gateway-panel
JENKINS_TOKEN=
JENKINS_SOURCE_DIR=
EOF
unset DB_PAROLA
}
```

**AdminGateway** hesabının parolasını belirle. Bu hesap kalıcıdır: veritabanında değil burada tanımlanır, panelden silinemez, adını başkası alamaz. Bütün kullanıcıları görür ve kimin tarayıcı kaydı yapabileceğine karar verir. Dosyaya parolanın kendisi değil, özeti yazılır.

```bash
{
read -rsp 'AdminGateway parolası (en az 12 karakter): ' PAROLA; echo
OZET=$(printf %s "$PAROLA" | node --input-type=module -e '
  import { hashPassword } from "./server/services/security.js";
  import { text } from "node:stream/consumers";
  const parola = await text(process.stdin);
  if (parola.length < 12) { console.error("Parola çok kısa, kaydedilmedi."); process.exit(1); }
  console.log(await hashPassword(parola));
') && sed -i "s|^SYSTEM_ADMIN_PASSWORD_HASH=.*|SYSTEM_ADMIN_PASSWORD_HASH=$OZET|" .env && echo 'Parola kaydedildi.'
unset PAROLA OZET
}
```

```bash
exit
```

AdminGateway parolasını sonradan değiştirmek için yine `sudo -iu gts` ile geç, `cd /srv/gateway-testsuite` ile klasöre gir, yukarıdaki parola bloğunu yeniden çalıştır ve paneli yeniden başlat. Eski parolayla açılmış oturumlar kapanır.

| Ayar | Anlamı |
| --- | --- |
| `HOST`, `PORT` | Panelin dinlediği adres. Nginx aynı makinede olduğu için `127.0.0.1` kalır. |
| `TRUST_PROXY` | Nginx'in ilettiği kullanıcı adresine güvenir. Panel bir proxy arkasında değilse `false` olmalı. |
| `ALLOW_REGISTRATION` | `true` iken adresi bilen herkes hesap açabilir. İlk hesaptan sonra kapatılır. |
| `APP_SECRET` | Slack ve GitHub token'larını ve gizli ortam değerlerini şifreler. Değişirse ya da kaybolursa bunlar okunamaz, yeniden girilmeleri gerekir. |
| `SYSTEM_ADMIN_PASSWORD_HASH` | AdminGateway'in parola özeti. Boşsa bu hesap kapalıdır. |
| `MONGODB_URI`, `MONGODB_DATABASE` | Veritabanı bağlantısı. |
| `RUNNER_MODE` | `local`: testleri panel çalıştırır. `jenkins`: Jenkins çalıştırır. 9. bölümde `jenkins` olacak. |
| `JENKINS_JOB_URL`, `JENKINS_USER`, `JENKINS_TOKEN` | Jenkins işinin adresi ve panelin oradaki hesabı. |
| `JENKINS_SOURCE_DIR` | Boş kalmalı ama satır silinmemeli. Satır hiç yoksa panel kendi klasörünü Jenkins'e göndermeye çalışır. |

Süre ve kapasite sınırları gibi diğer ayarlar [README'deki tabloda](README.md#yapılandırma-env). Bir ayarı değiştirdikten sonra paneli yeniden başlat: `sudo systemctl restart gateway-testsuite`.

## 6. Paneli başlat

Paneli bir systemd servisi yap. Makine açılınca kendiliğinden başlar, çökerse yeniden açılır.

```bash
sudo tee /etc/systemd/system/gateway-testsuite.service > /dev/null <<'EOF'
[Unit]
Description=Gateway-TestSuite paneli
After=network-online.target mongod.service
Wants=network-online.target

[Service]
User=gts
Group=gts
WorkingDirectory=/srv/gateway-testsuite
Environment=NODE_ENV=production
ExecStart=/usr/bin/node server/server.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now gateway-testsuite
```

Çalıştığını kontrol et:

```bash
systemctl status gateway-testsuite --no-pager
curl -s http://127.0.0.1:5003/api/config
```

İlk komut `active (running)`, ikincisi `"storage":"mongodb"` ve `"runnerMode":"local"` yazmalı.

## 7. Kurulumu dene

Panel henüz dışarıya kapalı. **Kendi bilgisayarında** bir SSH tüneli aç ve pencereyi açık bırak:

```bash
ssh -L 5003:127.0.0.1:5003 kullanici@SUNUCU
```

1. Tarayıcıda `http://127.0.0.1:5003` adresini aç ve **AdminGateway** ile giriş yap. **Hesap yönetimi** sayfasında "Henüz kayıtlı kullanıcı yok." yazmalı. Sağ üstteki menüden **Çıkış yap**.
2. `http://127.0.0.1:5003/register` adresinde kendi hesabını oluştur. AdminGateway'in kendi test alanı yoktur, testleri normal hesaplar yazar. Kullanıcı adında boşluk olamaz.
3. **Manuel test** sayfasında **Git** aksiyonunu seç, **Hedef URL** alanına `https://example.com` yaz ve **Adımı hatta ekle** düğmesine bas. Senaryoya bir ad verip **Testi kaydet**.
4. **Testi çalıştır** sayfasında bu testi seçip başlat. Test başarılı bitmeli, ekran görüntüsü ve videosu açılmalı.

Sonra herkese açık kaydı kapat. Bundan sonra yalnızca davet edilen kişiler hesap açabilir.

```bash
sudo -u gts sed -i 's/^ALLOW_REGISTRATION=.*/ALLOW_REGISTRATION=false/' /srv/gateway-testsuite/.env
sudo systemctl restart gateway-testsuite
```

## 8. Alan adı ve HTTPS

DNS'te `test.sirket.com` için makinenin IP adresini gösteren bir A kaydı aç. Sonra Let's Encrypt sertifikası al. Bunun için 80 portuna internetten erişilebilmeli.

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot certonly --nginx -d test.sirket.com --deploy-hook 'systemctl reload nginx'
```

Makine yalnızca şirket ağındaysa bu adımı atla. Şirketinin verdiği sertifikayı ve anahtarını makineye koy, aşağıdaki iki `ssl_certificate` satırına onların yolunu yaz.

```bash
sudo tee /etc/nginx/sites-available/gateway-testsuite > /dev/null <<'EOF'
server {
    listen 80;
    listen [::]:80;
    server_name test.sirket.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name test.sirket.com;

    ssl_certificate     /etc/letsencrypt/live/test.sirket.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/test.sirket.com/privkey.pem;

    client_max_body_size 2m;        # JSON_BODY_LIMIT ile aynı

    location / {
        proxy_pass http://127.0.0.1:5003;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 7h;      # istek, test bitene kadar açık kalır
    }
}
EOF
```

`ADRESIN` yerine kendi adresini yazıp dosyadaki örnek adresleri değiştir:

```bash
sudo sed -i 's/test\.sirket\.com/ADRESIN/g' /etc/nginx/sites-available/gateway-testsuite
```

```bash
sudo ln -s /etc/nginx/sites-available/gateway-testsuite /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

**Panel var olan bir sitenin alt yolunda açılacaksa** (örneğin `https://sirket.com/test-suite`) `.env` dosyasına `PANEL_URL=https://sirket.com/test-suite` satırını ekle, 4. bölümdeki `npm run build` adımını yinele ve paneli yeniden başlat. Yeni bir site açma, yukarıdaki `location` bloğunu `location /test-suite/` olarak o sitenin `server` bloğuna ekle.

Panel artık `https://test.sirket.com` adresinde açılır. Sertifika kendiliğinden yenilenir, `sudo certbot renew --dry-run` ile deneyebilirsin.

## 9. Jenkins

Jenkins testleri sıraya koyar ve iki agent'a dağıtır: `gateway-browser` tarayıcı testlerini, `gateway-backend` API testlerini çalıştırır. İkisi de bu makinede, ayrı ve yetkisi sınırlı kullanıcılarla çalışır.

Bölümün sırası: [kurulum](#91-kur), [ilk açılış ve yönetici hesabı](#92-aç-ve-ayarla), [panelin hesabı](#93-panelin-jenkins-hesabı), [test işi](#94-test-işi), [agent'lar](#95-agentlar), [panele bağlama](#96-paneli-jenkinse-bağla), [gizli değerler](#97-api-testlerinin-gizli-değerleri), [hesaplar ve güvenlik](#98-hesaplar-ve-güvenlik).

### 9.1. Kur

İlk blok Jenkins'in yalnızca makinenin içinden dinlemesini sağlar, bu yüzden kurulumdan önce gelir.

```bash
sudo mkdir -p /etc/systemd/system/jenkins.service.d
sudo tee /etc/systemd/system/jenkins.service.d/override.conf > /dev/null <<'EOF'
[Service]
Environment="JENKINS_LISTEN_ADDRESS=127.0.0.1"
EOF
```

```bash
sudo apt-get install -y openjdk-21-jre fontconfig python3 golang-go
sudo install -d -m 755 /etc/apt/keyrings
sudo curl -fsSL https://pkg.jenkins.io/debian-stable/jenkins.io-2026.key \
  -o /etc/apt/keyrings/jenkins-keyring.asc
echo 'deb [signed-by=/etc/apt/keyrings/jenkins-keyring.asc] https://pkg.jenkins.io/debian-stable binary/' \
  | sudo tee /etc/apt/sources.list.d/jenkins.list
sudo apt-get update
sudo apt-get install -y jenkins
```

Jenkins kendiliğinden başlar. `systemctl is-active jenkins` çıktısı `active` olmalı. Değilse sebebini `sudo journalctl -u jenkins -n 50 --no-pager` gösterir.

### 9.2. Aç ve ayarla

**Kendi bilgisayarında** tünel aç. İki port da 8080 olmalı. Bilgisayarında bu portu başka bir program kullanıyorsa (örneğin yerel bir Jenkins) önce onu durdur.

```bash
ssh -L 8080:127.0.0.1:8080 kullanici@SUNUCU
```

Tarayıcıda `http://127.0.0.1:8080` adresini aç. İstediği ilk parolayı sunucuda oku:

```bash
sudo cat /var/lib/jenkins/secrets/initialAdminPassword
```

Jenkins, tarayıcının dilini kullanır. Tarayıcın Türkçeyse bu rehberdeki adların bir kısmını şöyle görürsün:

| Rehberde | Türkçe arayüzde |
| --- | --- |
| Install suggested plugins | Önerilen eklentileri yükle |
| Manage Jenkins | Jenkins'i Yönet |
| Nodes, New Node | Sunucular ve Bulutlar, Yeni Sunucu |
| Number of executors (Built-In Node) | Yapılandırma işlemleri sayısı |
| Users, Create User | Kullanıcılar, Kullanıcı Oluştur |
| Security, Security Realm, Authorization | Güvenlik, Güvenlik Alanı, Yetkilendirme |
| Matrix-based security | Matris-temelli Güvenlik |
| Overall, Job (yetki grupları) | Tüm Hepsi, İş |
| Anonymous | Bilinmeyen |
| New Item | Yeni Öğe |
| Configure | Yapılandır |
| Build Now | Şimdi Yapılandır |
| Plugins, Updates | Eklentiler, Güncellemeler |
| Save, Delete, Sign in | Kaydet, Sil, Oturum aç |

Sırayla:

1. **Install suggested plugins** seç ve bitmesini bekle. Başka eklenti gerekmez.
2. Kendi yönetici hesabını oluştur ve parolasını parola kasasına kaydet. E-posta alanı boş bırakılamaz. **Skip and continue as admin** seçme, o zaman yönetici `admin` adıyla ve ilk parolayla kalır.
3. **Jenkins URL** ekranında tam olarak `http://127.0.0.1:8080/` yazsın. `.env` içindeki `JENKINS_JOB_URL` de aynı şekilde başlar. Biri `localhost`, diğeri `127.0.0.1` olursa panel sonuçları alamaz.
4. **Manage Jenkins → Nodes → Built-In Node → Configure** sayfasında **Number of executors** değerini `0` yap. Böylece testler Jenkins'in kendi kullanıcısıyla çalışmaz.

### 9.3. Panelin Jenkins hesabı

1. **Manage Jenkins → Users → Create User** ile `gateway-panel` kullanıcısını oluştur. Parolası uzun ve rastgele olsun. E-posta alanına ekibin bir adresini yaz, boş bırakılamaz.
2. **Manage Jenkins → Security → Authorization** altında **Matrix-based security** seç ve yetkileri ver:
   - **Add user** düğmesine bas, önce **kendi** kullanıcı adını yaz. Açılan listede **Overall** altındaki **Administer** yetkisine tıkla. Bunu atlarsan Jenkins'e bir daha giremezsin.
   - **Add user** ile `gateway-panel` ekle ve yalnızca şu üçüne tıkla: **Overall / Read**, **Job / Read**, **Job / Build**.
   - Seçtiğin yetki maviye döner. **Anonymous** ve **Authenticated Users** satırlarına yetki verme. Kaydet.
3. Tarayıcının gizli penceresinde `gateway-panel` ile giriş yap. Kullanıcı menüsünden **Security → API Token → Add new token** seç ve ad olarak `panel` yaz. Süre için **No Expiration** seç, süreli bir token dolduğu gün testler durur. **Generate** düğmesine bas ve token'ı kopyala, bir daha gösterilmez.

### 9.4. Test işi

1. Depo özelse önce token'ı Jenkins'e ekle: **Manage Jenkins → Credentials → System → Global** sayfasında **Add Credentials** düğmesine bas, **Username with password** seç ve **Next** de. **Username** alanına `oguzhannsaritas`, **Password** alanına [4. bölümdeki](#4-proje) token'ı yazıp kaydet.
2. **New Item** seç, ad olarak `Gateway-TestSuite` yaz, **Pipeline** türünü seç ve **OK**'e bas.
3. Açılan ayar sayfasında yalnızca **Pipeline** bölümünü doldur ve kaydet:

   | Alan | Değer |
   | --- | --- |
   | Definition | Pipeline script from SCM |
   | SCM | Git |
   | Repository URL | `https://github.com/oguzhannsaritas/gateway-test-suite.git` |
   | Credentials | Depo özelse ilk adımda eklediğin kayıt, değilse boş |
   | Branch Specifier | `*/main` |
   | Script Path | `Jenkinsfile` |

   Betik yapıştırman gerekmez. Jenkins betiği her testte depodaki [Jenkinsfile](Jenkinsfile) dosyasından okur, panelin kodunu da aynı depodan alır. Bu yüzden **Pipeline script** seçeneğini kullanma, o seçenekle testler hata verir.

4. **Build Now** düğmesine bir kez bas. Bu ilk çalıştırma `TEST_NAME veya SCENARIO_B64 geçersiz.` yazıp **başarısız olur, bu beklenen sonuçtur**: işin kalan ayarlarını tanımlar.
5. İşin **Configure** sayfasını aç ve şunların kendiliğinden geldiğini gör. Hiçbirini elle girme:
   - **This project is parameterized** (Bu projeyi parametrik hale getir) işaretli ve altında yedi parametre var: `TEST_NAME`, `SCENARIO_B64`, `RUN_ID`, `RUN_OWNER`, `SOURCE_DIR`, `RUN_KIND`, `BACKEND_CREDENTIAL_ID`. Değerlerini her testte panel gönderir.
   - **Discard old builds** (Eski yapılandırmalardan kurtul) işaretli. Jenkins son 200 build'in kaydını ve son 50 build'in dosyalarını tutar.

   **Triggers** bölümü boş kalır, testleri panel başlatır.

### 9.5. Agent'lar

**Manage Jenkins → Nodes → New Node** ile iki **Permanent Agent** oluştur:

| Alan | Birinci agent | İkinci agent |
| --- | --- | --- |
| Node name | `gateway-browser` | `gateway-backend` |
| Number of executors | `2` | `1` |
| Remote root directory | `/var/lib/gateway-browser` | `/var/lib/gateway-backend` |
| Labels | `gateway-browser` | `gateway-backend` |
| Usage | Use this node as much as possible | Only build jobs with label expressions matching this node |
| Launch method | Launch agent by connecting it to the controller | Launch agent by connecting it to the controller |

`gateway-browser` için yazdığın executor sayısı, aynı anda koşacak tarayıcı testi sayısıdır. Makinede 8 GB bellek varsa `1` yaz.

Kaydedince her agent'ın sayfası bir bağlantı komutu gösterir. Komuttaki `-secret` değerini (64 karakter) aşağıda soracak.

```bash
for AGENT in gateway-browser gateway-backend; do
  sudo useradd --system --create-home --home-dir /var/lib/$AGENT --shell /usr/sbin/nologin $AGENT
done
sudo install -d -m 755 /opt/gateway-agent /etc/gateway-agent
sudo curl -fsSL http://127.0.0.1:8080/jnlpJars/agent.jar -o /opt/gateway-agent/agent.jar
```

```bash
for AGENT in gateway-browser gateway-backend; do
  read -rsp "$AGENT için -secret değeri: " ANAHTAR; echo
  printf '%s\n' "$ANAHTAR" | sudo install -m 640 -g $AGENT /dev/stdin /etc/gateway-agent/$AGENT.secret
  unset ANAHTAR
done
```

```bash
sudo tee /etc/systemd/system/gateway-agent@.service > /dev/null <<'EOF'
[Unit]
Description=Gateway-TestSuite Jenkins agent (%i)
After=network-online.target jenkins.service
Wants=network-online.target

[Service]
User=%i
Group=%i
WorkingDirectory=/var/lib/%i
ExecStart=/usr/bin/java -jar /opt/gateway-agent/agent.jar -url http://127.0.0.1:8080/ -name %i -secret @/etc/gateway-agent/%i.secret -webSocket -workDir /var/lib/%i
Restart=always
RestartSec=10
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=strict
ReadWritePaths=/var/lib/%i

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now gateway-agent@gateway-browser gateway-agent@gateway-backend
```

Jenkins'in **Nodes** sayfasında ikisi de bağlı görünmeli. Görünmüyorsa: `sudo journalctl -u 'gateway-agent@*' -n 50 --no-pager`.

### 9.6. Paneli Jenkins'e bağla

`.env` dosyasında `JENKINS_TOKEN=` satırına 9.3'te kopyaladığın token'ı yapıştır ve `RUNNER_MODE=local` satırını `RUNNER_MODE=jenkins` yap.

```bash
sudo nano /srv/gateway-testsuite/.env
```

```bash
sudo systemctl restart gateway-testsuite
```

7. bölümdeki testi panelden yeniden çalıştır. İlk koşu daha uzun sürer, çünkü agent paketleri ve Chromium'u indirir. Test Jenkins'te `gateway-browser` üzerinde görünmeli, sonucu ve videosu panele gelmeli.

Paneldeki Jenkins bağlantıları `127.0.0.1:8080` adresini kullanır ve yalnızca tünel açıkken çalışır. Sonuçlar, ekran görüntüleri ve videolar panelde de görünür, bu yüzden çoğu ekibe bu yeter. Build kayıtlarına tünelsiz bakılacaksa Jenkins'i ayrı bir alan adıyla yayınla ([Jenkins'in Nginx yönergesi](https://www.jenkins.io/doc/book/system-administration/reverse-proxy-configuration-with-jenkins/reverse-proxy-configuration-nginx/)), sonra hem Jenkins URL ayarını (**Manage Jenkins → System**) hem `JENKINS_JOB_URL` değerini o adrese çevir. Bu adresi yalnızca şirket ağına ya da VPN'e aç ve önce [9.8'i](#98-hesaplar-ve-güvenlik) oku.

### 9.7. API testlerinin gizli değerleri

Jenkins kullanılırken, panelde gizli işaretlenen ortam değişkenlerinin değerleri Jenkins'ten okunur. Gizli değişkeni olan her ortam için bir kez:

1. Panelde **Backend → Ortamlar** sayfasında ortamı aç ve `gts-backend-` ile başlayan kimliği kopyala.
2. Jenkins'te **Manage Jenkins → Credentials → System → Global** sayfasında **Add Credentials** düğmesine bas, **Secret text** seç ve **Next** de.
3. **ID** alanına kopyaladığın kimliği yaz. **Secret** alanına değişken adlarını ve değerlerini JSON olarak yaz, örneğin `{"api_key":"…","password":"…"}`. **Create** ile kaydet.

### 9.8. Hesaplar ve güvenlik

Önceki adımlar Jenkins'i dışarıya kapalı kurar: yalnızca makinenin içinden dinler, kendi kullanıcısıyla test çalıştırmaz, agent'lar yetkisi sınırlı kullanıcılarla çalışır. Kurulum bitince **Manage Jenkins → Security** sayfasını aç ve şunları kontrol et:

| Ayar | Olması gereken |
| --- | --- |
| Security Realm | **Jenkins' own user database** seçili, **Allow users to sign up** işaretsiz. Kimse kendi kendine hesap açamaz. |
| Authorization | **Matrix-based security** seçili. **Anonymous** ve **Authenticated Users** satırlarında yetki yok. |
| TCP port for inbound agents | **Disable**. Agent'lar bu port olmadan bağlanır. |
| CSRF Protection | **Default Crumb Issuer** |
| Content Security Policy | **Enforce Content Security Policy** işaretli. Kutu görünmüyorsa **Manage Jenkins** sayfasındaki CSP uyarısında **Learn more**, sonra **Go to configuration** seç, kutuyu işaretle ve kaydet. |

#### Ekipten birine hesap aç

Testler panelden çalıştırılır, sonuçlar da orada görünür. Jenkins hesabı yalnızca Jenkins'i yönetecek ya da build kayıtlarına bakacak kişiye gerekir.

1. **Manage Jenkins → Users → Create User** ile hesabı geçici bir parolayla oluştur. Kişi ilk girişinde parolasını kullanıcı menüsündeki **Security** sayfasından değiştirsin.
2. **Manage Jenkins → Security → Authorization** altında **Add user** ile ekle, yetkisine tıkla ve kaydet:

   | Kişi | Yetki |
   | --- | --- |
   | Build kayıtlarına bakacak | **Overall / Read**, **Job / Read** |
   | Jenkins'i yönetecek | **Overall / Administer** |

3. Kişi Jenkins'e 9.2'deki tünelle ulaşır, bu yüzden sunucuda SSH erişimi de olmalı.

**Job / Read herkesin testini gösterir.** Panelde herkes yalnızca erişimi olan testleri görür. Jenkins'te ise bütün testler aynı işte çalışır: bu yetkiyi alan kişi herkesin test kodunu, adımlara elle yazılmış parolaları, ekran görüntülerini ve videoları okuyabilir. **Administer** yetkisi olan kişi ayrıca 9.7'deki gizli değerleri okuyabilir ve sunucuda komut çalıştırabilir. İkisini de az kişiye ver.

#### Hesap kapat, token yenile

- **Kişi ayrıldığında:** **Manage Jenkins → Users** sayfasında hesabını aç ve **Delete** seç. Sonra **Security → Authorization** listesindeki satırını da çöp kutusu simgesiyle sil ve kaydet. Satır kalırsa aynı adla açılan yeni bir hesap eski yetkileri alır.
- **Panelin token'ı başkasının eline geçtiyse:** `gateway-panel` ile giriş yap, **Security** sayfasında eski token'ı **Revoke** düğmesiyle sil ve 9.3'ün üçüncü adımındaki gibi yenisini oluştur. Yenisini `.env` dosyasındaki `JENKINS_TOKEN=` satırına yaz ve paneli yeniden başlat.

#### Parolanı unutursan ya da dışarıda kalırsan

Bu adımlar bitene kadar Jenkins parola sormaz. Jenkins'i bir alan adıyla yayınladıysan önce o Nginx sitesini kapat.

```bash
sudo systemctl stop gateway-testsuite jenkins
sudo sed -i 's|<useSecurity>true</useSecurity>|<useSecurity>false</useSecurity>|' /var/lib/jenkins/config.xml
sudo systemctl start jenkins
```

1. Tüneli açıp `http://127.0.0.1:8080` adresine gir. **Manage Jenkins → Security → Security Realm** için **Jenkins' own user database** seç ve kaydet.
2. Parolanı unuttuysan **Manage Jenkins → Users** sayfasında hesabını aç, **Security** altında yeni parolayı yaz ve kaydet.
3. Sağ üstteki **Sign in** ile giriş yap ve 9.3'ün ikinci adımını yeniden uygula. Başka hesapların varsa onların yetkilerini de yeniden ver. Kaydedince Jenkins yine parola ister.
4. Gizli pencerede aynı adresi aç. Giriş ekranı geliyorsa paneli başlat: `sudo systemctl start gateway-testsuite`.

Hesaplar, `gateway-panel` token'ı ve test işi bu işlemden etkilenmez.

#### Uyarılar ve güncelleme

Jenkins uyarılarını **Manage Jenkins** sayfasının en üstünde gösterir. Bu sayfaya ayda bir bak.

| Uyarı | Yapılacak |
| --- | --- |
| Warnings have been published… (kırmızı) | Kurulu sürümde bilinen bir güvenlik açığı var. Jenkins'i ya da adı yazan eklentiyi bekletmeden güncelle. |
| New version of Jenkins… | Jenkins'i [14. bölümdeki](#14-güncelleme) gibi güncelle. |
| Java 21 end of life in Jenkins | İlk günden görünür, hemen bir şey yapman gerekmez. Jenkins'in Java 21 desteği Eylül 2027'de bitiyor. O tarihten önce `sudo apt-get install -y openjdk-25-jre` ile Java 25'i kur, `java -version` 25 gösterince Jenkins'i ve agent'ları yeniden başlat. |

Eklentileri çalışan test yokken güncelle: **Manage Jenkins → Plugins → Updates** sayfasında hepsini seç, **Update** düğmesine bas ve açılan sayfada **Restart Jenkins when installation is complete and no jobs are running** kutusunu işaretle.

## 10. Ekibi ekle

- **Davet.** Paneli `https://test.sirket.com` üzerinden aç, çünkü davet bağlantısı o anki adresle oluşur. **Profil → Ekip ve yetkiler** bölümünde yetkiyi seçip **Davet et** düğmesine bas ve bağlantıyı kişiye gönder. Bağlantı 7 gün geçerlidir.
- **Tarayıcı kaydı izni.** **AdminGateway** ile giriş yap. **Hesap yönetimi → Kullanıcılar** listesinde kayıt yapacak kişinin **Uzaktan kayıt** kutusunu işaretle. Bu izin olmadan sunucuda kimse kayıt yapamaz. Kayıt tarayıcısı sunucuda çalışır ve sunucunun ağından gezinir, bu yüzden izni yalnızca güvendiğin kişilere ver.
- **Slack ve GitHub.** Herkes kendi bağlantısını **Bağlantılar** sayfasından kurar. Adımlar README'de: [Slack](README.md#slack), [GitHub](README.md#github-ile-otomatik-çalıştırma).
- **Cloudflare arkasındaki siteler.** Test edilen site tarayıcıyı durduruyorsa [README'deki adımlara](README.md#cloudflare-arkasındaki-siteler) bak.

Hesabı olan herkes kendi alanında test yazıp çalıştırabilir, API testleri de bu makinede kod çalıştırır. Bu yüzden yalnızca güvendiğin kişileri davet et. Ekipteki **Ziyaretçi** yetkisi senin alanını yalnızca görüntüler, kişinin kendi alanını kısıtlamaz.

## 11. Veriler nerede saklanır

| Veri | Yeri | Yedekte mi |
| --- | --- | --- |
| Hesaplar, ekipler, davetler, testler, API ortamları, zamanlamalar, koşu sonuçları, bildirimler, Slack ve GitHub bağlantıları (şifreli) | MongoDB'de `gateway_testsuite` veritabanı. Dosyaları `/var/lib/mongodb` | Evet |
| Ekran görüntüleri ve videolar | Aynı veritabanı (`Test Screen Shots` ve `Test Videos`) | Evet |
| Panel ayarları, veritabanı parolası, Jenkins token'ı, şifreleme anahtarı | `/srv/gateway-testsuite/.env` | Evet |
| Şifreleme anahtarı, `APP_SECRET` boş bırakılırsa | `/srv/gateway-testsuite/server/data/app-secret.key` | Evet |
| Jenkins işi, kullanıcıları, agent kayıtları, API testlerinin gizli değerleri | `/var/lib/jenkins` | Evet |
| Jenkins build kayıtları (son 200) ve dosyaları (son 50) | `/var/lib/jenkins/jobs/Gateway-TestSuite/builds` | Hayır, sonuçlar panelde de durur |
| Panelin kodu ve derlenmiş arayüzü | `/srv/gateway-testsuite` | Hayır, GitHub'dan gelir |
| Agent'ların çalışma klasörleri | `/var/lib/gateway-browser`, `/var/lib/gateway-backend` | Hayır, yeniden oluşur |
| Chromium | Her kullanıcının ev klasöründe `.cache/ms-playwright` | Hayır, yeniden iner |
| Loglar | `journalctl`, `/var/log/mongodb`, `/var/log/nginx` | Hayır |

Görüntülü ve videolu bir koşu ortalama 2,2 MB tuttu, bu hızla 1000 koşu 2–2,5 GB eder. Panel eski sonuçları ve videoları kendiliğinden silmez. Yer açmak için **Test Görüntü Arşivi** sayfasında kayıtları seçip **Seçilenleri sil** düğmesini kullan. Silinen alan yeni kayıtlar için kullanılır, `/var/lib/mongodb` klasörü küçülmez.

```bash
df -h /
sudo du -sh /var/lib/mongodb /var/lib/jenkins /var/lib/gateway-* /var/backups/gateway-testsuite
```

## 12. Yedek ve geri yükleme

### Her gece yedek al

Yedek betiğini oluştur ve bir kez elle çalıştır:

```bash
sudo tee /usr/local/sbin/gts-yedek > /dev/null <<'EOF'
#!/bin/bash
# Gateway-TestSuite yedeği: veritabanı, panel ayarları, şifreleme anahtarı, Jenkins ayarları.
set -euo pipefail
umask 077

PANEL=${PANEL:-/srv/gateway-testsuite}
JENKINS=${JENKINS:-/var/lib/jenkins}
HEDEF=${HEDEF:-/var/backups/gateway-testsuite}
SAKLA=${SAKLA:-14}   # kaç günlük yedek kalsın

ayar() { sed -n "s/^$1=//p" "$PANEL/.env" | tail -n 1; }
KLASOR="$HEDEF/$(date +%Y-%m-%d_%H%M%S)"
mkdir -p "$KLASOR.yarim"

# 1) MongoDB: hesaplar, testler, ortamlar, sonuçlar, ekran görüntüleri, videolar
mongodump --config <(printf 'uri: "%s"\n' "$(ayar MONGODB_URI)") --db "$(ayar MONGODB_DATABASE)" \
  --archive="$KLASOR.yarim/mongodb.archive.gz" --gzip --quiet

# 2) Panelin ayarları ve (APP_SECRET boşsa) şifreleme anahtarı
DOSYALAR=(.env)
if [ -d "$PANEL/server/data" ]; then DOSYALAR+=(server/data); fi
tar -czf "$KLASOR.yarim/panel.tar.gz" -C "$PANEL" "${DOSYALAR[@]}"

# 3) Jenkins: iş, gizli değerler, kullanıcılar, eklentiler. Build geçmişi ve çalışma klasörleri hariç.
#    Jenkins açıkken bir dosya değişirse tar 1 ile biter, bu bir hata değildir.
if [ -d "$JENKINS" ]; then
  tar -czf "$KLASOR.yarim/jenkins.tar.gz" -C "$JENKINS" --exclude='./workspace' --exclude='./caches' \
    --exclude='./logs' --exclude='./war' --exclude='./jobs/*/builds' --exclude='./plugins/*/*' . || [ $? -eq 1 ]
fi

mv "$KLASOR.yarim" "$KLASOR"
find "$HEDEF" -mindepth 1 -maxdepth 1 -type d -name '20*' -mtime +"$SAKLA" -exec rm -rf {} +
echo "Yedek hazır: $KLASOR ($(du -sh "$KLASOR" | cut -f1))"
EOF
sudo chmod 755 /usr/local/sbin/gts-yedek
sudo gts-yedek
```

Her gece 03.00'te kendiliğinden çalışsın:

```bash
sudo tee /etc/systemd/system/gts-yedek.service > /dev/null <<'EOF'
[Unit]
Description=Gateway-TestSuite yedeği

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/gts-yedek
EOF
sudo tee /etc/systemd/system/gts-yedek.timer > /dev/null <<'EOF'
[Unit]
Description=Her gece Gateway-TestSuite yedeği

[Timer]
OnCalendar=*-*-* 03:00:00
Persistent=true

[Install]
WantedBy=timers.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now gts-yedek.timer
systemctl list-timers gts-yedek.timer --no-pager
```

Yedekler `/var/backups/gateway-testsuite` altında tarihli klasörlerde durur, 14 günden eskiler silinir. **Bu klasörü düzenli olarak başka bir makineye ya da şirketin yedek sistemine de kopyala**, yoksa disk bozulursa yedek de gider. İçinde parolalar ve anahtarlar var, kopyaladığın yerde de erişimi kısıtla.

### Geri yükle

Geri yükleme, paneldeki bütün verinin yerine yedektekini koyar. Yeni bir makineye geri yüklüyorsan önce 2–6. bölümleri uygula ve yedek klasörünü aynı yere kopyala.

Root kabuğuna geç ve yedeği seç:

```bash
sudo -i
```

```bash
cd /srv/gateway-testsuite
ls /var/backups/gateway-testsuite
```

`TARİH` yerine listedeki klasörün adını yaz:

```bash
YEDEK=/var/backups/gateway-testsuite/TARİH
```

**Yalnızca yeni makinede:** şifreleme anahtarını yedektekiyle değiştir.

```bash
ANAHTAR=$(tar -xzOf "$YEDEK/panel.tar.gz" .env | sed -n 's/^APP_SECRET=//p')
sed -i "s|^APP_SECRET=.*|APP_SECRET=$ANAHTAR|" .env
```

Veritabanını geri yükle:

```bash
systemctl stop gateway-testsuite
mongorestore --config <(printf 'uri: "%s"\n' "$(sed -n 's/^MONGODB_URI=//p' .env)") \
  --archive="$YEDEK/mongodb.archive.gz" --gzip --nsInclude 'gateway_testsuite.*' --drop
systemctl start gateway-testsuite
```

Jenkins'i de geri yüklemek için (yeni makinede 9.1'den sonra):

```bash
systemctl stop jenkins
tar -xzf "$YEDEK/jenkins.tar.gz" -C /var/lib/jenkins
chown -R jenkins:jenkins /var/lib/jenkins
systemctl start jenkins
```

İş, kullanıcılar, token'lar, agent kayıtları ve gizli değerler aynen döner. İşin bitince `exit` ile root kabuğundan çık. Yeni makinede agent'ları 9.5'teki komutlarla yeniden kur ve `JENKINS_TOKEN` ile `RUNNER_MODE` değerlerini yedekteki `.env` dosyasından al.

## 13. Günlük kullanım

| İş | Komut |
| --- | --- |
| Panelin durumu | `systemctl status gateway-testsuite` |
| Panelin logu, canlı | `sudo journalctl -u gateway-testsuite -f` |
| Yeniden başlat | `sudo systemctl restart gateway-testsuite` |
| Durdur, başlat | `sudo systemctl stop gateway-testsuite`, `sudo systemctl start gateway-testsuite` |
| Bütün parçaların durumu | `systemctl status mongod nginx jenkins 'gateway-agent@*' gateway-testsuite --no-pager` |
| Jenkins logu | `sudo journalctl -u jenkins -f` |
| Son yedek | `sudo journalctl -u gts-yedek -n 5 --no-pager` |

Paneli yeniden başlatmak çalışan testleri ve açık tarayıcı kayıtlarını keser, bunu kimse test çalıştırmıyorken yap. Makine yeniden başlarsa bütün servisler kendiliğinden açılır.

Aynı veritabanına ikinci bir panel bağlama. Zamanlanmış testler ve GitHub tetiklemeleri iki kez çalışır.

## 14. Güncelleme

Yeni sürüm GitHub'da `main` dalına geldiğinde, çalışan test yokken:

```bash
sudo gts-yedek
sudo -H -u gts bash -c 'cd /srv/gateway-testsuite && git pull --ff-only && npm ci && npx playwright install chromium ffmpeg && npm run build'
sudo node /srv/gateway-testsuite/node_modules/playwright/cli.js install-deps chromium
sudo systemctl restart gateway-testsuite
```

Jenkins işi de `main` dalını kullanır ve sonraki testte yeni sürüme geçer. Bu yüzden `main` güncellenince paneli de bekletmeden güncelle.

Yeni sürüm sorun çıkarırsa önceki sürümü `git log` ile bulup ona dön. `SÜRÜM` yerine oradaki kısa kodu yaz.

```bash
sudo -H -u gts git -C /srv/gateway-testsuite log --oneline -5
```

```bash
sudo -H -u gts bash -c 'cd /srv/gateway-testsuite && git checkout SÜRÜM && npm ci && npx playwright install chromium ffmpeg && npm run build'
sudo systemctl restart gateway-testsuite
```

Jenkins işi `main` dalında kalır, bu yüzden sorunlu değişikliği GitHub'da da geri al. Sonraki güncellemeden önce `sudo -H -u gts git -C /srv/gateway-testsuite checkout main` ile ana dala geri dön.

Sistem paketlerini (Node, MongoDB, Jenkins, Nginx) düzenli olarak `sudo apt-get update && sudo apt-get upgrade` ile güncelle. Jenkins eklentileri ayrıca, [9.8'deki](#98-hesaplar-ve-güvenlik) gibi güncellenir. Jenkins güncellenince agent dosyasını da yenile:

```bash
sudo curl -fsSL http://127.0.0.1:8080/jnlpJars/agent.jar -o /opt/gateway-agent/agent.jar
sudo systemctl restart 'gateway-agent@*'
```

## 15. Sorun giderme

Önce panelin loguna bak: `sudo journalctl -u gateway-testsuite -n 100 --no-pager`. Jenkins'te başlayan bir testin ayrıntısı, build'in **Console Output** sayfasındadır.

| Belirti | Sebep ve çözüm |
| --- | --- |
| Panel açılıyor ama girişte "Sunucuda beklenmeyen bir hata oluştu." yazıyor | Panel veritabanına bağlanamıyor. Logda `Authentication failed` varsa `.env` içindeki veritabanı parolası yanlıştır. `ECONNREFUSED` varsa MongoDB kapalıdır: `sudo systemctl status mongod`. |
| MongoDB açılmıyor, durumunda `status=4/ILL` yazıyor | İşlemci AVX desteklemiyor. [3. bölüme](#3-mongodb) bak. |
| MongoDB açılmıyor, logunda `Linux kernel versions 6.19…` yazıyor | MongoDB 8 bu çekirdekte hızlı bellek ayarıyla çalışmaz. `sudo systemctl edit mongod` ile açılan dosyaya `[Service]` ve altına `Environment=GLIBC_TUNABLES=glibc.pthread.rseq=1` yazıp kaydet, sonra `sudo systemctl restart mongod`. |
| Tarayıcıda "502 Bad Gateway" | Panel çalışmıyor. `systemctl status gateway-testsuite` ve loga bak. |
| Uzun bir test sürerken "504 Gateway Time-out" | Nginx'teki `proxy_read_timeout 7h` satırı eksik ya da öndeki başka bir proxy bağlantıyı erken kesiyor. |
| Logda `EADDRINUSE` | 5003 portunu başka bir program kullanıyor: `sudo ss -ltnp 'sport = :5003'`. |
| "Yeni kayıtlar kapalı. Bir davet bağlantısıyla kayıt olabilirsin." | `ALLOW_REGISTRATION=false` iken beklenen davranış. Kişiyi [davet et](#10-ekibi-ekle). |
| Tarayıcı kaydında "Uzaktan kayıt" izni isteniyor | Sistem yöneticisi o kişiye izin vermemiş. [10. bölüme](#10-ekibi-ekle) bak. |
| `Executable doesn't exist` | Chromium inmemiş: `sudo -H -u gts bash -c 'cd /srv/gateway-testsuite && npx playwright install chromium ffmpeg'` |
| `error while loading shared libraries` | Chromium'un sistem kitaplıkları eksik. 4. bölümdeki `install-deps` komutunu çalıştır. |
| "Python ve Go testleri Jenkins agent üzerinde çalışır." | `RUNNER_MODE=local`. Bu diller için Jenkins gerekir. |
| "Jenkins işi başlatılamadı." | Jenkins kapalı, `JENKINS_TOKEN` yanlış ya da süresi dolmuş, işin adı farklı, `gateway-panel` hesabının yetkisi eksik (9.3) ya da ilk **Build Now** atlanmış (9.4). |
| Jenkins parolası unutuldu ya da girişten sonra "Access Denied" yazıyor | "Access Denied" hesabın yetki listesinde olmadığını gösterir, başka bir yönetici 9.3'teki gibi eklesin. Girebilen yönetici kalmadıysa [9.8'deki](#98-hesaplar-ve-güvenlik) geri dönüş adımlarını uygula. |
| Jenkins'te "'checkout scm' is only available when using…" | İşin **Definition** alanında **Pipeline script** seçili. **Pipeline script from SCM** yap (9.4). |
| "Jenkins correlation URL must use the configured Jenkins origin" | Jenkins URL ayarı ile `JENKINS_JOB_URL` aynı adresle başlamıyor (9.2). |
| "Jenkins testi başlatamadan durdu. Build kaydını kontrol et." | Agent paketleri ya da Chromium'u indirememiş veya sistem kitaplıkları eksik. Console Output son satırlarda sebebi yazar. |
| "Jenkins bu koşuya ait geçerli bir Backend sonucu döndürmedi. Build kaydını kontrol et." | Console Output'ta `Could not find credentials entry with ID 'gts-backend-…'` varsa o ortamın gizli değerleri Jenkins'te yok (9.7). |
| `git pull` ya da Jenkins "Authentication failed" veya "Repository not found" yazıyor | Depo özel ve GitHub token'ı eksik, yanlış, süresi dolmuş ya da bu depoya yetkisiz. Yeni token'ı [4. bölümdeki](#4-proje) gibi oluştur. Sunucuda `sudo rm -f /var/lib/gts/.git-credentials` ile eskisini sil, `git pull` yenisini sorar. Jenkins'te 9.4'te eklediğin kaydın parolasını değiştir. |
| Testler "Sırada" bekliyor | Agent bağlı değil ya da executor'ların hepsi dolu. **Nodes** sayfasına bak. |
| Geri yükleme sonrası Slack ya da GitHub bağlantısı çalışmıyor | `APP_SECRET` yedektekiyle aynı değil. [12. bölümdeki](#12-yedek-ve-geri-yükleme) anahtar adımını uygula ya da bağlantıları yeniden kur. |
| Testler yavaşlıyor ya da ortasında kesiliyor | Bellek yetmiyor olabilir (`free -h`). `gateway-browser` executor sayısını azalt. |

## 16. Son kontrol

- [ ] `sudo ss -ltnp | grep -E ':(5003|8080|27017) '` çıktısında üç port da yalnızca `127.0.0.1` üzerinde dinliyor.
- [ ] `https://test.sirket.com` açılıyor, `http://` adresi ona yönleniyor.
- [ ] `ALLOW_REGISTRATION=false`.
- [ ] Panelden başlatılan bir tarayıcı testi ve bir API testi Jenkins'te geçti.
- [ ] Jenkins gizli pencerede giriş ekranı istiyor ve [9.8'deki](#98-hesaplar-ve-güvenlik) ayarlar yerinde.
- [ ] **AdminGateway** ile giriş yapılabiliyor ve izin verilen biri tarayıcı kaydı yapabildi.
- [ ] `sudo gts-yedek` çalışıyor, yedek başka bir yere kopyalanıyor ve geri yükleme bir kez denendi.
- [ ] Makine `sudo reboot` ile yeniden başlatıldı ve panel kendiliğinden açıldı.
- [ ] Parola kasasında şunlar var: `gts-db-admin` ve `gts-panel` veritabanı parolaları, `APP_SECRET`, AdminGateway parolası, Jenkins yönetici hesabı, varsa GitHub token'ı.

## 17. Başka kurulumlar

**Jenkins'siz.** `RUNNER_MODE=local` kalsın ve 9. bölümü atla. Tarayıcı testleri, istek zincirleri ve JavaScript API testleri panelin içinde çalışır, aynı anda en fazla 4 tanesi (`MAX_LOCAL_RUNS`). Python ve Go testleri çalışmaz. Gizli ortam değerleri panelde şifreli saklanır, 9.7 gerekmez.

**Kendi bilgisayarında.** Denemek ya da geliştirmek için [README'deki kurulum](README.md#kurulum) yeter: `npm run start` paneli `http://127.0.0.1:5173` adresinde açar. Homebrew ile kurulan bir Mac'te MongoDB verisi `$(brew --prefix)/var/mongodb`, Jenkins verisi `~/.jenkins` klasöründedir. `npm test` komutunu burada çalıştır, sunucuda değil: sunucunun `.env` ayarları testleri etkiler.

**Windows.** Denenmedi.
