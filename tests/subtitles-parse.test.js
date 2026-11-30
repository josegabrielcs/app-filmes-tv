import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeSubtitleBuffer } from '../src/server/subtitles/decode.js';
import { parseSubtitle } from '../src/server/subtitles/parse.js';

test('utf-8 com BOM', () => {
  assert.equal(decodeSubtitleBuffer(Buffer.from([0xef, 0xbb, 0xbf, ...Buffer.from('é')])), 'é');
});

test('windows-1252', () => {
  assert.equal(decodeSubtitleBuffer(Buffer.from([0x4e, 0xe3, 0x6f, 0x20, 0xe9])), 'Não é');
});

test('normaliza CRLF e CR', () => {
  assert.equal(decodeSubtitleBuffer(Buffer.from('a\r\nb\rc')), 'a\nb\nc');
});

test('srt básico com CRLF', () => {
  const text = decodeSubtitleBuffer(Buffer.from('1\r\n00:00:01,500 --> 00:00:03,000\r\nOlá\r\nmundo\r\n'));
  assert.deepEqual(parseSubtitle(text, 'srt'), [{ start: 1.5, end: 3, text: 'Olá\nmundo' }]);
});

test('srt tolerante', () => {
  const text = [
    '00:00:05,000 --> 00:00:06,000', 'segundo', '', '', '',
    '1', '00:00:01,000 --> 00:00:02,000', 'primeiro', '',
    '3', '00:00:xx,000 --> 00:00:09,000', 'inválido', '',
    '4', '00:00:07,000 --> 00:00:08,000', 'sem quebra no fim',
  ].join('\n');
  assert.deepEqual(parseSubtitle(text, 'srt'), [
    { start: 1, end: 2, text: 'primeiro' },
    { start: 5, end: 6, text: 'segundo' },
    { start: 7, end: 8, text: 'sem quebra no fim' },
  ]);
});

test('srt remove tags <i> e {\\an8}', () => {
  const cues = parseSubtitle('1\n00:00:01,000 --> 00:00:02,000\n{\\an8}<i>Oi</i> <font color="red">você</font>\n', 'srt');
  assert.equal(cues[0].text, 'Oi você');
});

test('srt com horas acima de 99 minutos e ponto decimal', () => {
  const cues = parseSubtitle('1\n01:40:00.250 --> 01:40:01.000\nfim\n', 'srt');
  assert.deepEqual(cues, [{ start: 6000.25, end: 6001, text: 'fim' }]);
});

test('vtt', () => {
  assert.deepEqual(parseSubtitle('WEBVTT\n\n00:01.000 --> 00:02.000\nOi', 'vtt'), [{ start: 1, end: 2, text: 'Oi' }]);
});

test('vtt com configurações de posição e NOTE', () => {
  const text = 'WEBVTT\n\nNOTE comentário\n\nid1\n00:00:01.000 --> 00:00:02.000 align:start line:0\nOi';
  assert.deepEqual(parseSubtitle(text, 'vtt'), [{ start: 1, end: 2, text: 'Oi' }]);
});

test('ass', () => {
  const text = [
    '[Script Info]', 'Title: x', '',
    '[V4+ Styles]', 'Format: Name, Fontname', 'Style: Default,Arial', '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    'Dialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,Depois',
    'Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,{\\i1}Oi, tudo\\Nbem',
    'Comment: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,ignorar',
  ].join('\n');
  assert.deepEqual(parseSubtitle(text, 'ass'), [
    { start: 1, end: 2.5, text: 'Oi, tudo\nbem' },
    { start: 3, end: 4, text: 'Depois' },
  ]);
});

test('entrada vazia ou lixo não lança', () => {
  assert.deepEqual(parseSubtitle('', 'srt'), []);
  assert.deepEqual(parseSubtitle('lixo\n\nmais lixo', 'vtt'), []);
  assert.deepEqual(parseSubtitle('Dialogue: sem format', 'ass'), []);
});
