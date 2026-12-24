#!/bin/bash
# Backs up the database, the settings and Jenkins into /backups.
#   backup               every night at 03:00, and at once when the last one is over a day old
#   backup now           right away
#   backup list          the names of the backups, newest last
#   backup restore NAME  puts a backup back; ./kur.sh stops the panel and Jenkins first
set -euo pipefail
umask 077

connection() { printf 'uri: "mongodb://gts-db-admin:%s@mongo:27017/?authSource=admin"\n' "$MONGO_ADMIN_PASSWORD"; }
# Only folders this script made, whatever else is kept next to them.
backups() { find /backups -mindepth 1 -maxdepth 1 -type d -regextype posix-extended -regex '/backups/[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{6}' "$@" | sort; }

case "${1:-nightly}" in
  now)
    exec 9> /backups/.lock
    flock 9
    name=$(date +%Y-%m-%d_%H%M%S)
    work=/backups/.unfinished
    rm -rf /backups/.unfinished
    mkdir "$work"
    mongodump --config <(connection) --db gateway_testsuite --archive="$work/mongodb.archive.gz" --gzip --quiet
    cp /settings/.env "$work/ayarlar.env"
    if [ -f /jenkins/config.xml ]; then
      # Without build history and work files. tar ends with 1 when Jenkins
      # changes a file meanwhile, which is not an error.
      tar -czf "$work/jenkins.tar.gz" -C /jenkins --exclude='./workspace' --exclude='./caches' --exclude='./logs' \
        --exclude='./war' --exclude='./jobs/*/builds' --exclude='./plugins/*/*' . || [ $? -eq 1 ]
    fi
    mv "$work" "/backups/$name"
    # By number, not by age: an old backup copied to a new machine has to survive until it is restored.
    backups | head -n -"${BACKUP_KEEP:-14}" | while read -r old; do rm -rf "$old"; done
    echo "Yedek hazır: $name ($(du -sh "/backups/$name" | cut -f1))"
    ;;
  list)
    backups -printf '%f\n'
    ;;
  restore)
    source=/backups/$2
    mongorestore --config <(connection) --archive="$source/mongodb.archive.gz" --gzip --nsInclude 'gateway_testsuite.*' --drop --quiet
    if [ -f "$source/jenkins.tar.gz" ]; then tar -xzpf "$source/jenkins.tar.gz" -C /jenkins --numeric-owner; fi
    ;;
  nightly)
    if [ -z "$(backups -mmin -1440)" ]; then
      "$0" now || echo 'Yedek alınamadı.' >&2
    fi
    while true; do
      next=$(date -d 03:00 +%s)
      if [ "$next" -le "$(date +%s)" ]; then next=$(date -d 'tomorrow 03:00' +%s); fi
      sleep $((next - $(date +%s)))
      until "$0" now; do
        echo 'Yedek alınamadı, bir saat sonra yeniden denenecek.' >&2
        sleep 3600
      done
    done
    ;;
  healthy)
    # No backup in the last 26 hours means something is wrong.
    [ -n "$(backups -mmin -1560)" ]
    ;;
esac
