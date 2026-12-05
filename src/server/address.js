import os from 'node:os';
import { createRequire } from 'node:module';

// O gerador de QR que já vem com o qrcode-terminal (usado no terminal ao ligar).
const require = createRequire(import.meta.url);
const QRCode = require('qrcode-terminal/vendor/QRCode');
const QRErrorCorrectLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');

// Redes virtuais (Docker, máquinas virtuais, VPN) não são a internet da casa.
const VIRTUAL = /^(docker|br-|virbr|veth|vmnet|vboxnet|tun|tap|tailscale|zt|wg)/;

/** IPs do notebook na rede, os da rede de verdade (Wi-Fi, cabo) primeiro. */
export function lanAddresses(interfaces = os.networkInterfaces()) {
  const real = [];
  const other = [];
  for (const [name, list] of Object.entries(interfaces)) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      (VIRTUAL.test(name) ? other : real).push(a.address);
    }
  }
  return real.concat(other);
}

/** Endereços para a TV e para o celular. */
export function addressInfo(port, interfaces) {
  const ips = lanAddresses(interfaces);
  const host = (ips[0] || 'localhost') + ':' + port;
  return { ip: ips[0] || null, ips, tv: host + '/tv', phone: 'http://' + host + '/' };
}

/** QR code do texto, em SVG (preto no branco, com margem). */
export function qrSvg(text) {
  const qr = new QRCode(-1, QRErrorCorrectLevel.M);
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const m = 4; // margem exigida pelos leitores
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += 'M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z';
  }
  const size = n + 2 * m;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">`
    + `<rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
