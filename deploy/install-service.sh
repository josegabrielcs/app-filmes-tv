#!/usr/bin/env bash
# Instala o serviço systemd --user (sem ligar junto com o notebook) e o atalho "Filmes na TV",
# que liga e desliga o app com um clique.
# Use --auto para o app ligar sozinho sempre que você fizer login.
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

if [ "${1:-}" = "--auto" ]; then
  systemctl --user enable --now filmes-tv
  echo "O app vai ligar sozinho a cada login."
else
  systemctl --user disable filmes-tv 2>/dev/null || true
fi

# Atalho no menu de aplicativos e na área de trabalho.
launcher="[Desktop Entry]
Type=Application
Name=Filmes na TV
Comment=Liga ou desliga o player de filmes para a TV
Exec=$project/deploy/filmes-tv-toggle.sh
Icon=video-display
Terminal=false
Categories=AudioVideo;Video;"
apps="$HOME/.local/share/applications"
mkdir -p "$apps"
printf '%s\n' "$launcher" > "$apps/filmes-tv.desktop"
desktop="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
if [ -d "$desktop" ]; then
  printf '%s\n' "$launcher" > "$desktop/filmes-tv.desktop"
  chmod +x "$desktop/filmes-tv.desktop"
  # XFCE só executa atalhos marcados como confiáveis.
  if command -v gio >/dev/null; then
    gio set "$desktop/filmes-tv.desktop" metadata::xfce-exe-checksum \
      "$(sha256sum "$desktop/filmes-tv.desktop" | cut -d' ' -f1)" 2>/dev/null || true
    gio set "$desktop/filmes-tv.desktop" metadata::trusted true 2>/dev/null || true
  fi
fi
# Segundo atalho: ver de novo o endereço para digitar na TV.
addr_launcher="[Desktop Entry]
Type=Application
Name=Endereço para a TV
Comment=Mostra o endereço para digitar na TV e o QR do controle no celular
Exec=$project/deploy/filmes-tv-endereco.sh
Icon=network-wireless
Terminal=false
Categories=AudioVideo;Video;"
printf '%s\n' "$addr_launcher" > "$apps/filmes-tv-endereco.desktop"
if [ -d "$desktop" ]; then
  printf '%s\n' "$addr_launcher" > "$desktop/filmes-tv-endereco.desktop"
  chmod +x "$desktop/filmes-tv-endereco.desktop"
  if command -v gio >/dev/null; then
    gio set "$desktop/filmes-tv-endereco.desktop" metadata::xfce-exe-checksum \
      "$(sha256sum "$desktop/filmes-tv-endereco.desktop" | cut -d' ' -f1)" 2>/dev/null || true
    gio set "$desktop/filmes-tv-endereco.desktop" metadata::trusted true 2>/dev/null || true
  fi
fi
echo "Pronto. Use o ícone \"Filmes na TV\" (área de trabalho ou menu) para ligar e desligar, e \"Endereço para a TV\" para ver o endereço."
