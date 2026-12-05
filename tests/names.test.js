import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, formatDuration } from '../src/server/names.js';

const cases = [
  ['A.Fistful.Of.Dollars.1964.1080p.BluRay.x264-[YTS.AM].mp4', 'A Fistful Of Dollars', 1964],
  ['The.Invite.2026.1080p.WEBRip.x264.AAC5.1-[YTS.GG - YTS.BZ].mp4', 'The Invite', 2026],
  ['The Mandalorian And Grogu (2026) [1080p] [WEBRip] [5.1] [YTS.GG - YTS.BZ].mkv', 'The Mandalorian And Grogu', 2026],
  ['2001.A.Space.Odyssey.1968.1080p.mkv', '2001 A Space Odyssey', 1968],
  ['1917.2019.720p.mp4', '1917', 2019],
  ['Cidade de Deus [2002] Ação.mkv', 'Cidade de Deus', 2002],
  ['Filme Caseiro.mp4', 'Filme Caseiro', null],
  ['Show.1080p.WEB-DL.mkv', 'Show', null],
  ['Meu_Filme_Favorito.webm', 'Meu Filme Favorito', null],
  ['Série - Parte 2 [legendado].mkv', 'Série - Parte 2', null],
  ['1080p.mkv', '1080p', null],
];

for (const [file, title, year] of cases) {
  test(`cleanName: ${file}`, () => {
    assert.deepEqual(cleanName(file), { title, year });
  });
}

test('cleanName usa o último ano quando o título tem um ano', () => {
  assert.deepEqual(cleanName('Wonder.Woman.1984.2020.1080p.mkv'), { title: 'Wonder Woman 1984', year: 2020 });
  assert.deepEqual(cleanName('Blade Runner 2049 (2017).mkv'), { title: 'Blade Runner 2049', year: 2017 });
});

test('cleanName não confunde resolução com ano', () => {
  assert.deepEqual(cleanName('Filme.Qualquer.1920x1080.mkv'), { title: 'Filme Qualquer 1920x1080', year: null });
});

test('cleanName ignora ano no futuro distante', () => {
  assert.deepEqual(cleanName('Viagem 2099.mp4'), { title: 'Viagem 2099', year: null });
});

test('formatDuration', () => {
  assert.equal(formatDuration(5940), '1h39');
  assert.equal(formatDuration(2880), '48min');
  assert.equal(formatDuration(3600), '1h00');
  assert.equal(formatDuration(null), '');
  assert.equal(formatDuration(0), '');
  assert.equal(formatDuration(NaN), '');
});
