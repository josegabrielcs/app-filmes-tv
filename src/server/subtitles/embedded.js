import { execFile } from 'node:child_process';

/** @typedef {import('./sidecar.js').SubtitleOption} SubtitleOption */

// Só legendas de texto; as de imagem (PGS/VobSub) ficam de fora.
export const TEXT_CODECS = new Set(['subrip', 'ass', 'ssa', 'mov_text', 'webvtt']);

const ffprobeBin = () => process.env.FFPROBE_PATH || 'ffprobe';
const ffmpegBin = () => process.env.FFMPEG_PATH || 'ffmpeg';

function run(bin, args) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { maxBuffer: 50 * 1024 * 1024, encoding: 'buffer' }, (err, stdout) => {
      if (err) reject(err); else resolve(stdout);
    });
  });
}

/** @returns {Promise<SubtitleOption[]>} */
export async function listEmbeddedSubtitles(videoPath) {
  let out;
  try {
    out = await run(ffprobeBin(), ['-v', 'error', '-select_streams', 's',
      '-show_entries', 'stream=index,codec_name:stream_tags=language,title', '-of', 'json', videoPath]);
  } catch {
    return [];
  }
  let streams;
  try {
    streams = JSON.parse(out.toString('utf8')).streams || [];
  } catch {
    return [];
  }
  return streams
    .filter(s => TEXT_CODECS.has(s.codec_name))
    .map(s => {
      const tags = s.tags || {};
      const option = {
        id: 'emb:' + s.index,
        label: (tags.title || tags.language || 'Faixa ' + s.index) + ' (embutida)',
        kind: 'embedded',
        streamIndex: s.index,
        suggested: false,
      };
      if (tags.language) option.language = tags.language;
      return option;
    });
}

/** Extrai a faixa como srt e devolve o texto em UTF-8. */
export async function extractEmbeddedSubtitle(videoPath, streamIndex) {
  const out = await run(ffmpegBin(), ['-v', 'error', '-i', videoPath, '-map', '0:' + streamIndex, '-f', 'srt', '-']);
  return out.toString('utf8');
}
