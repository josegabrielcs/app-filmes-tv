import { execFile } from 'node:child_process';

const ffprobeBin = () => process.env.FFPROBE_PATH || 'ffprobe';

/**
 * Duração do vídeo em segundos (arredondada), lida pelo ffprobe.
 * Qualquer falha (ffprobe ausente, arquivo ilegível, saída estranha) devolve null.
 * @param {string} videoPath
 * @returns {Promise<number|null>}
 */
export function probeDuration(videoPath) {
  return new Promise(resolve => {
    execFile(ffprobeBin(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath],
      { timeout: 30000 }, (err, stdout) => {
        if (err) return resolve(null);
        const seconds = Number(String(stdout).trim());
        resolve(Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : null);
      });
  });
}
