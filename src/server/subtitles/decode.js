/**
 * Converte o conteúdo de um arquivo de legenda para texto.
 * Tenta UTF-8 (sem o BOM) e, se não for UTF-8 válido, usa windows-1252.
 * As quebras de linha ficam sempre como '\n'.
 */
export function decodeSubtitleBuffer(buf) {
  let bytes = buf;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bytes = bytes.subarray(3);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.replace(/\r\n?/g, '\n');
}
