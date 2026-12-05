import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readMkvSubtitles, toSrt } from '../src/server/subtitles/mkv.js';
import { parseSubtitle } from '../src/server/subtitles/parse.js';
import { setExtractDir, loadCues } from '../src/server/subtitles/index.js';

let hasFfmpeg = true;
try { execFileSync('ffmpeg', ['-version']); execFileSync('ffprobe', ['-version']); } catch { hasFfmpeg = false; }
const skip = !hasFfmpeg && 'ffmpeg ausente';

let dir, cacheDir;

const SRT = '1\n00:00:00,500 --> 00:00:01,250\nOlá, mundo\n\n2\n00:00:02,000 --> 00:00:03,000\n<i>Segunda</i>\nlinha\n\n3\n00:00:04,000 --> 00:00:04,800\nTerceira\n';
const ASS = `[Script Info]
ScriptType: v4.00+

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,Um, dois{\\i1}, três{\\i0}\\Nquatro
`;

test.before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mkv-'));
  cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mkv-cache-'));
  setExtractDir(cacheDir);
  await fs.writeFile(path.join(dir, 'a.srt'), SRT);
  await fs.writeFile(path.join(dir, 'b.ass'), ASS);
});

function makeVideo(out, extra = []) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=64x64:d=6',
    '-i', path.join(dir, 'a.srt'), '-i', path.join(dir, 'b.ass'),
    '-map', '0:v', '-map', '1:s', '-map', '2:s', '-c:v', 'libx264', '-c:s:0', 'srt', '-c:s:1', 'ass', ...extra, out]);
}

test('lê as falas pelo índice do MKV, iguais às do ffmpeg', { skip }, async () => {
  const v = path.join(dir, 'Filme.mkv');
  makeVideo(v);
  const out = await readMkvSubtitles(v, [1, 2]);
  assert.ok(out, 'leitura rápida funcionou');
  const srt = parseSubtitle(toSrt(out.get(1)), 'srt');
  assert.deepEqual(srt, parseSubtitle(SRT, 'srt'));
  const ass = parseSubtitle(toSrt(out.get(2)), 'srt');
  assert.deepEqual(ass, [{ start: 1, end: 2.5, text: 'Um, dois, três\nquatro' }]);
});

test('faixa que não é legenda de texto: devolve null', { skip }, async () => {
  const v = path.join(dir, 'Filme.mkv');
  assert.equal(await readMkvSubtitles(v, [0]), null); // é o vídeo
  assert.equal(await readMkvSubtitles(v, [9]), null); // não existe
});

test('MKV sem índice cai no ffmpeg e a legenda sai do mesmo jeito', { skip }, async () => {
  const v = path.join(dir, 'Sem indice.mkv');
  // Gravado por um pipe, o MKV fica sem Cues (o ffmpeg não consegue voltar para escrever o índice).
  const tmp = path.join(dir, 'pipe.mkv');
  execFileSync('sh', ['-c', `ffmpeg -v error -y -f lavfi -i color=black:s=64x64:d=6 -i "${path.join(dir, 'a.srt')}" -map 0:v -map 1:s -c:v libx264 -c:s srt -f matroska - > "${tmp}"`]);
  await fs.rename(tmp, v);
  assert.equal(await readMkvSubtitles(v, [1]), null);
  const cues = await loadCues(v, 'emb:1');
  assert.deepEqual(cues, parseSubtitle(SRT, 'srt'));
});

test('não é MKV: devolve null', async () => {
  const f = path.join(dir, 'texto.mkv');
  await fs.writeFile(f, 'isto não é um vídeo');
  assert.equal(await readMkvSubtitles(f, [1]), null);
  assert.equal(await readMkvSubtitles(path.join(dir, 'nao-existe.mkv'), [1]), null);
});

test('índice com menos falas do que o arquivo diz ter: devolve null (o ffmpeg lê tudo)', { skip }, async () => {
  const v = path.join(dir, 'Filme.mkv');
  assert.ok(await readMkvSubtitles(v, [1], new Map([[1, 3]])), 'com a contagem certa funciona');
  assert.equal(await readMkvSubtitles(v, [1], new Map([[1, 4]])), null);
});
