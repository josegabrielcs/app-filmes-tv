import test from 'node:test';
import assert from 'node:assert/strict';
import { lanAddresses, addressInfo, qrSvg } from '../src/server/address.js';

const ifaces = {
  lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }],
  docker0: [{ family: 'IPv4', internal: false, address: '172.17.0.1' }],
  wlp2s0: [{ family: 'IPv6', internal: false, address: 'fe80::1' }, { family: 'IPv4', internal: false, address: '192.168.0.12' }],
};

test('endereço da rede de verdade vem antes do Docker; sem localhost nem IPv6', () => {
  assert.deepEqual(lanAddresses(ifaces), ['192.168.0.12', '172.17.0.1']);
});

test('endereços para a TV e o celular', () => {
  assert.deepEqual(addressInfo(8080, ifaces), {
    ip: '192.168.0.12', ips: ['192.168.0.12', '172.17.0.1'], tv: '192.168.0.12:8080/tv', phone: 'http://192.168.0.12:8080/',
  });
  assert.equal(addressInfo(8080, {}).ip, null);
});

test('QR code em SVG', () => {
  const svg = qrSvg('http://192.168.0.12:8080/');
  assert.match(svg, /^<svg [^>]*viewBox="0 0 \d+ \d+"/);
  assert.match(svg, /<path d="M\d/);
});
