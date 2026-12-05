#!/usr/bin/env bash
# Abre a página com o endereço para digitar na TV (letras grandes) e o QR do controle no celular.
set -u

notify() {
  if command -v notify-send >/dev/null; then notify-send -i video-display "Filmes na TV" "$1"; else echo "$1"; fi
}

if ! systemctl --user is-active --quiet filmes-tv; then
  notify "O app está desligado. Ligue pelo ícone \"Filmes na TV\"."
  exit 0
fi

port="$(sed -n 's/.*"port"[^0-9]*\([0-9]*\).*/\1/p' "$(dirname "$0")/../config.json" | head -1)"
xdg-open "http://localhost:${port:-8080}/endereco.html" >/dev/null 2>&1 &
