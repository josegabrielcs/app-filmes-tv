#!/usr/bin/env bash
# Instala e liga o serviço systemd --user, com o node e a pasta do projeto desta máquina.
set -euo pipefail

project="$(cd "$(dirname "$0")/.." && pwd)"
node_bin="$(command -v node || true)"
if [ -z "$node_bin" ]; then
  echo "Não achei o node. Instale o Node.js 20 ou mais novo." >&2
  exit 1
fi
if [ ! -f "$project/config.json" ]; then
  echo "Falta o $project/config.json. Copie o config.example.json e ajuste as pastas." >&2
  exit 1
fi

unit_dir="$HOME/.config/systemd/user"
mkdir -p "$unit_dir"
sed -e "s|^WorkingDirectory=.*|WorkingDirectory=$project|" \
    -e "s|^ExecStart=.*|ExecStart=$node_bin $project/src/server/index.js $project/config.json|" \
    "$project/deploy/filmes-tv.service" > "$unit_dir/filmes-tv.service"

systemctl --user daemon-reload
systemctl --user enable --now filmes-tv
systemctl --user restart filmes-tv
echo "Serviço instalado: $unit_dir/filmes-tv.service"
echo "Para ligar junto com o notebook, mesmo sem fazer login, rode: sudo loginctl enable-linger $USER"
