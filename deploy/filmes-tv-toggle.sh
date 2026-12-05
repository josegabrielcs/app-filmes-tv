#!/usr/bin/env bash
# Liga o app se estiver desligado, desliga se estiver ligado, e avisa por notificação.
set -u

notify() {
  if command -v notify-send >/dev/null; then notify-send -i video-display "Filmes na TV" "$1"; else echo "$1"; fi
}

if systemctl --user is-active --quiet filmes-tv; then
  systemctl --user stop filmes-tv
  notify "Desligado."
  exit 0
fi

# O XFCE só monta pendrives quando são conectados; um pendrive que já estava
# no notebook durante o boot fica desmontado. Monta aqui os que faltarem.
mount_usb_drives() {
  command -v udisksctl >/dev/null || return 0
  local line NAME FSTYPE MOUNTPOINT PKNAME
  lsblk -pnPo NAME,FSTYPE,MOUNTPOINT,PKNAME | while read -r line; do
    NAME='' FSTYPE='' MOUNTPOINT='' PKNAME=''
    eval "$line"
    [ -n "$FSTYPE" ] && [ -z "$MOUNTPOINT" ] || continue
    [ "$(lsblk -dno TRAN "${PKNAME:-$NAME}" 2>/dev/null)" = usb ] || continue
    udisksctl mount --no-user-interaction -b "$NAME" >/dev/null 2>&1 || true
  done
}
mount_usb_drives

if ! systemctl --user start filmes-tv; then
  notify "Não consegui ligar. Veja: journalctl --user -u filmes-tv"
  exit 1
fi

port="$(sed -n 's/.*"port"[^0-9]*\([0-9]*\).*/\1/p' "$(dirname "$0")/../config.json" | head -1)"
port="${port:-8080}"
for _ in $(seq 1 20); do
  curl -s -o /dev/null "http://localhost:$port/api/movies" && break
  sleep 0.5
done
ip="$(hostname -I | awk '{print $1}')"
msg="Ligado.
TV: http://$ip:$port/tv
Celular: http://$ip:$port/
Clique no ícone de novo para desligar."
if command -v notify-send >/dev/null; then
  # Botão opcional na notificação: abre a página com o endereço grande (e o QR do celular).
  # Em segundo plano, para o ícone não ficar esperando o clique.
  (
    choice="$(notify-send -i video-display -A endereco="Ver endereço" "Filmes na TV" "$msg" 2>/dev/null)"
    [ "$choice" = endereco ] && xdg-open "http://localhost:$port/endereco.html" >/dev/null 2>&1
  ) </dev/null >/dev/null 2>&1 &
  disown 2>/dev/null || true
else
  echo "$msg"
fi
