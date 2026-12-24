#!/usr/bin/env bash
# Gateway-TestSuite'i bu makineye kurar: Docker, MongoDB, panel ve Jenkins.
#
#   ./kur.sh                     Kurar. docker/.env dosyasını değiştirince de bunu çalıştır.
#   ./kur.sh guncelle            Yedek alır, GitHub'daki yeni sürümü kurar.
#   ./kur.sh yedek               Hemen yedek alır. Her gece 03.00'te kendiliğinden de alınır.
#   ./kur.sh geri-yukle [YEDEK]  Bir yedeği geri yükler.
#   ./kur.sh parola              AdminGateway parolasını değiştirir.
#   ./kur.sh nginx               Nginx'e eklenecek ayarı gösterir.
#
# Soru sormadan kurmak için cevapları önceden ver:
#   PANEL_URL=https://test.sirket.com JENKINS=evet ADMIN_PASSWORD=... ./kur.sh
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

SETTINGS=docker/.env
PROJECT=${COMPOSE_PROJECT_NAME:-gateway-testsuite}
GENERATED_PASSWORD=

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
note() { printf '  %s\n' "$*"; }
fail() { printf '\nHATA: %s\n' "$*" >&2; exit 1; }

# ask QUESTION DEFAULT: without a terminal the default is the answer.
ask() {
  local answer=
  if [ -t 0 ]; then read -rp "$1 [$2]: " answer; fi
  printf '%s' "${answer:-$2}"
}
yes() { case "$1" in [EeYy]*) return 0 ;; *) return 1 ;; esac; }
random() { head -c "$1" /dev/urandom | od -An -vtx1 | tr -d ' \n'; }

# ── Settings file ───────────────────────────────────────────────────────
setting() { sed -n "s/^$1=//p" "$SETTINGS" | tail -n 1 | sed "s/^'\(.*\)'\$/\1/"; }
change_setting() {
  local temporary
  temporary=$(mktemp docker/.env.XXXXXX)
  NAME=$1 VALUE=$2 awk 'index($0, ENVIRON["NAME"] "=") == 1 { $0 = ENVIRON["NAME"] "=" ENVIRON["VALUE"] } { print }' "$SETTINGS" > "$temporary"
  mv "$temporary" "$SETTINGS"
}

# ── Docker ──────────────────────────────────────────────────────────────
prepare_docker() {
  local root= script
  if [ "$(id -u)" != 0 ]; then root=sudo; fi
  if ! command -v docker > /dev/null; then
    [ "$(uname -s)" = Linux ] || fail "Docker kurulu değil. Docker Desktop'ı kurup aç, sonra yeniden dene."
    yes "$(ask 'Docker kurulu değil. Resmî betikle (get.docker.com) kurulsun mu? E/h' E)" || fail 'Docker olmadan kurulamaz.'
    say 'Docker kuruluyor'
    script=$(mktemp)
    curl -fsSL https://get.docker.com -o "$script"
    $root sh "$script"
    rm "$script"
    $root systemctl enable --now docker
  fi
  if docker info > /dev/null 2>&1; then DOCKER='docker'
  elif [ -n "$root" ] && [ "$(uname -s)" = Linux ] && sudo docker info > /dev/null; then DOCKER='sudo docker'
  else fail 'Docker çalışmıyor. Başlatıp yeniden dene.'
  fi
  $DOCKER compose version > /dev/null 2>&1 || fail 'Docker Compose eklentisi yok. docker-compose-plugin paketini kurup yeniden dene.'
}
# Only docker/.env counts, not what the shell happens to export under the same names.
compose() { (unset $(sed -n 's/^\([A-Z_]*\)=.*/\1/p' "$SETTINGS"); cd docker && $DOCKER compose "$@"); }

# ── First installation ──────────────────────────────────────────────────
port_busy() { (exec 3<> "/dev/tcp/127.0.0.1/$1") 2> /dev/null; }
free_port() { local port=$1; while port_busy "$port"; do port=$((port + 1)); done; echo "$port"; }
valid_url() { [[ $1 =~ ^https?://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._~-]+)*/?$ ]]; }

ask_password() {
  local again
  PASSWORD=${ADMIN_PASSWORD:-}
  while [ -z "$PASSWORD" ] && [ -t 0 ]; do
    read -rsp 'AdminGateway hesabının parolası, en az 12 karakter (boş bırakırsan üretilir): ' PASSWORD; echo
    if [ -z "$PASSWORD" ]; then break; fi
    if [ "${#PASSWORD}" -lt 12 ]; then note 'Çok kısa.'; PASSWORD=; continue; fi
    read -rsp 'Bir kez daha: ' again; echo
    if [ "$PASSWORD" != "$again" ]; then note 'İkisi aynı değil.'; PASSWORD=; fi
  done
  if [ -z "$PASSWORD" ]; then PASSWORD=$(random 10); GENERATED_PASSWORD=$PASSWORD; fi
  if [ "${#PASSWORD}" -lt 12 ]; then fail 'AdminGateway parolası en az 12 karakter olmalı.'; fi
}

create_settings() {
  local url jenkins memory panel_port jenkins_port
  panel_port=$(free_port 5003)
  jenkins_port=$(free_port 8080)
  if $DOCKER volume inspect "${PROJECT}_mongo-data" > /dev/null 2>&1; then
    fail "Bu makinede önceki kurulumun verisi duruyor ama $SETTINGS yok. Yedekteki ayarlar.env dosyasını $SETTINGS adıyla geri koy."
  fi
  if [ "$(uname -m)" = x86_64 ] && [ -r /proc/cpuinfo ] && ! grep -qw avx /proc/cpuinfo; then
    fail "İşlemcide AVX yok, MongoDB çalışmaz. Sanal makinenin işlemci tipini 'host' yap."
  fi
  memory=$(($($DOCKER info --format '{{.MemTotal}}') / 1000000000))
  if [ "$memory" -lt 7 ]; then note "Uyarı: Docker'ın kullanabildiği bellek $memory GB. En az 8 GB önerilir."; fi
  if [ -f .env ]; then note "Klasördeki .env bu kurulumda kullanılmaz, ayarlar $SETTINGS dosyasında durur."; fi

  url=${PANEL_URL:-$(ask 'Panel hangi adreste açılacak? Örnek: https://test.sirket.com ya da https://sirket.com/test-suite' "http://localhost:$panel_port")}
  while ! valid_url "$url"; do
    [ -t 0 ] || fail "Geçersiz adres: $url"
    url=$(ask 'Tam adresi yaz, örneğin https://test.sirket.com' "http://localhost:$panel_port")
  done
  jenkins=${JENKINS:-$(ask 'Testleri Jenkins çalıştırsın mı? Python ve Go API testleri için gerekir. E/h' E)}
  if yes "$jenkins"; then jenkins=jenkins; else jenkins=; fi
  ask_password

  (umask 077; cat > "$SETTINGS" <<EOF
# Gateway-TestSuite ayarları. Bir değeri değiştirince ./kur.sh komutunu yeniden çalıştır.
# Parolalar ve şifreleme anahtarı burada. Bu dosyayı paylaşma, bir kopyasını güvenli bir yerde sakla.

# Panelin açıldığı adres. Alt yol da olabilir: https://sirket.com/test-suite
PANEL_URL=${url%/}
# Panelin bu makinede dinlediği yer. Nginx başka bir makinedeyse 127.0.0.1 yerine bu makinenin iç IP adresini yaz.
PANEL_LISTEN=127.0.0.1:$panel_port
# true iken adresi bilen herkes hesap açabilir. İlk hesabını açtıktan sonra false yap.
ALLOW_REGISTRATION=true
# jenkins: testleri Jenkins çalıştırır. Boş: panel çalıştırır, Python ve Go testleri çalışmaz.
COMPOSE_PROFILES=$jenkins
# Aynı anda koşacak tarayıcı testi. Yalnızca ilk kurulumda okunur, sonra Jenkins'te Nodes sayfasından değişir.
BROWSER_EXECUTORS=$(((memory + 2) / 8 > 1 ? (memory + 2) / 8 : 1))
# Jenkins yalnızca bu makineden açılır: http://jenkins.localhost:$jenkins_port
JENKINS_PORT=$jenkins_port
TZ=Europe/Istanbul
# Yedeklerin klasörü ve saklanacak yedek sayısı.
BACKUP_DIR=../yedekler
BACKUP_KEEP=14

# Bunlar kurulumda üretildi. Jenkins yönetici hesabının adı admin, parolasını buradan değiştirebilirsin.
SYSTEM_ADMIN_PASSWORD_HASH=
JENKINS_ADMIN_PASSWORD=$(random 16)
# Bunları değiştirme: veritabanı ve kayıtlı bağlantılar bu değerlerle oluştu.
APP_SECRET=$(random 32)
MONGO_ADMIN_PASSWORD=$(random 24)
MONGO_PANEL_PASSWORD=$(random 24)
JENKINS_TOKEN=11$(random 16)
EOF
  )
}

save_password() {
  local hash
  hash=$(printf %s "$PASSWORD" | compose run --rm -T --no-deps panel node bin/hash-password.mjs)
  change_setting SYSTEM_ADMIN_PASSWORD_HASH "'$hash'"
}

# ── Commands ────────────────────────────────────────────────────────────
start() {
  if [ -z "$(setting COMPOSE_PROFILES)" ]; then
    compose --profile jenkins rm -sf jenkins agent-browser agent-backend > /dev/null 2>&1 || true
  fi
  if ! compose up -d --wait --wait-timeout 420 --remove-orphans; then
    compose ps -a
    compose logs --tail 30
    fail 'Bir parça açılmadı. Sebebi yukarıdaki satırlarda.'
  fi
}

backup_folder() {
  local folder
  folder=$(setting BACKUP_DIR)
  (cd docker && mkdir -p "${folder:-../yedekler}" && cd "${folder:-../yedekler}" && pwd)
}

install() {
  local pull=${PULL:-}
  if [ ! -f "$SETTINGS" ]; then create_settings
  elif [ -n "${PANEL_URL:-}${JENKINS:-}${ADMIN_PASSWORD:-}" ]; then
    note "Kurulum zaten var, komutla verdiğin cevaplar kullanılmadı. Değerleri $SETTINGS dosyasında değiştir."
  fi
  backup_folder > /dev/null
  say 'İmajlar hazırlanıyor (ilk kurulumda birkaç dakika sürer)'
  compose build ${pull:+--pull}
  if [ -z "$(setting SYSTEM_ADMIN_PASSWORD_HASH)" ]; then
    if [ -z "${PASSWORD:-}" ]; then ask_password; fi
    save_password
  fi
  say 'Başlatılıyor'
  start
  # Images of earlier versions of this project only.
  $DOCKER image prune -f --filter "label=com.docker.compose.project=$PROJECT" > /dev/null
  summary
}

summary() {
  local url listen path
  url=$(setting PANEL_URL); listen=$(setting PANEL_LISTEN)
  path=$(printf %s "$url" | sed -E 's#^https?://[^/]+##')
  say 'Gateway-TestSuite çalışıyor.'
  note "Bu makinede    http://$listen$path"
  case "$url" in http://localhost*) ;; *) note "Dışarıdan      $url" ;; esac
  if [ -n "$GENERATED_PASSWORD" ]; then note "AdminGateway   $GENERATED_PASSWORD   (bir daha gösterilmez, kaydet)"; fi
  if [ -n "$(setting COMPOSE_PROFILES)" ]; then
    note "Jenkins        http://jenkins.localhost:$(setting JENKINS_PORT)   (kullanıcı admin, parola $SETTINGS içinde)"
  fi
  note "Ayarlar        $SETTINGS"
  note "Yedekler       $(backup_folder)   (her gece 03.00)"
  case "$url" in
    http://localhost*|http://127.0.0.1*) ;;
    *) nginx ;;
  esac
  if [ "$(setting ALLOW_REGISTRATION)" = true ]; then
    note ''
    note "İlk hesabını $url/register adresinde aç, sonra $SETTINGS içinde ALLOW_REGISTRATION=false yapıp ./kur.sh çalıştır."
  fi
}

nginx() {
  local path
  path=$(setting PANEL_URL | sed -E 's#^https?://[^/]+##')
  cat <<EOF

  Nginx'te bu adresin server bloğuna ekle, sonra: sudo nginx -t && sudo systemctl reload nginx

    location $path/ {
        proxy_pass http://$(setting PANEL_LISTEN);
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        client_max_body_size 2m;
        proxy_read_timeout 7h;
    }
EOF
}

backup() { compose exec -T "$@" backup backup now; }

update() {
  say 'Yedek alınıyor'
  backup
  say 'Yeni sürüm indiriliyor'
  git pull --ff-only
  PULL=1 exec ./kur.sh
}

restore() {
  local name=${1:-} secret
  if [ -z "$name" ]; then
    say 'Yedekler'
    compose exec -T backup backup list
    name=$(ask 'Hangisi geri yüklensin?' -)
  fi
  case "$name" in */*|-|'') fail 'Listedeki adlardan birini yaz.' ;; esac
  compose exec -T backup test -f "/backups/$name/mongodb.archive.gz" || fail "Yedek bulunamadı: $name"
  if [ "${CONFIRM:-}" != evet ]; then
    [ "$(ask "Paneldeki bütün verinin yerine $name yedeği geçecek. Onaylıyorsan evet yaz" hayır)" = evet ] || fail 'Vazgeçildi, hiçbir şey değişmedi.'
  fi
  say 'Önce bugünkü hâlin yedeği alınıyor'
  backup -e BACKUP_KEEP=9999
  say 'Geri yükleniyor'
  compose stop panel
  if [ -n "$(setting COMPOSE_PROFILES)" ]; then compose stop agent-browser agent-backend jenkins; fi
  compose exec -T backup backup restore "$name"
  # The stored connections can only be read with the key they were saved with.
  secret=$(compose exec -T backup sed -n 's/^APP_SECRET=//p' "/backups/$name/ayarlar.env")
  if [ -n "$secret" ]; then change_setting APP_SECRET "$secret"; fi
  start
  say "$name geri yüklendi."
}

main() {
  case "${1:-}" in
    ''|guncelle|yedek|geri-yukle|parola|nginx) ;;
    *) sed -n '2,/^set /p' kur.sh | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
  esac
  prepare_docker
  if [ -n "${1:-}" ] && [ ! -f "$SETTINGS" ]; then fail 'Önce ./kur.sh ile kur.'; fi
  if [ -f "$SETTINGS" ] && [ ! -r "$SETTINGS" ]; then fail "$SETTINGS okunamıyor. Kurulumu yapan kullanıcıyla ya da sudo ile çalıştır."; fi
  case "${1:-}" in
    '') install ;;
    guncelle) update ;;
    yedek) backup ;;
    geri-yukle) restore "${2:-}" ;;
    parola)
      ask_password; save_password; start
      say 'AdminGateway parolası değişti.'
      if [ -n "$GENERATED_PASSWORD" ]; then note "Yeni parola: $GENERATED_PASSWORD   (bir daha gösterilmez, kaydet)"; fi
      ;;
    nginx) nginx ;;
  esac
}
main "$@"
