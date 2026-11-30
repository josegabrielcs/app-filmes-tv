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
notify "Ligado.
TV: http://$ip:$port/tv
Celular: http://$ip:$port/
Clique no ícone de novo para desligar."
