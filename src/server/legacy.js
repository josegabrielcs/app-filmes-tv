// Versão da página da TV para navegadores antigos: do Chrome 25 (TV Samsung de 2013) ao Chrome 49
// (Opera das TVs). O programa sai em ES5 e o CSS sem var(), calc() de vh nem flex sem prefixo.
// A TV moderna não usa nada daqui: ela continua com tv.js (módulo), theme.css e tv.css.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

// A tabela do esbuild só dá o Chrome 49 como capaz do que ele faz por completo; geradores,
// desestruturação e for...of rodam no Chrome 49 da TV (testados em /tv/diag.html em 2026-12-18).
// Com os geradores liberados, o esbuild converte async/await para eles. Depois o TypeScript leva
// o resultado a ES5 (geradores, classes, let/const, setas), que o esbuild não sabe fazer.
const CHROME49_TESTED = { generator: true, destructuring: true, 'for-of': true };

/** Variáveis do primeiro `:root { ... }` do tema: { '--bg': '#23282e', ... }. */
function rootVars(themeCss) {
  const vars = {};
  const root = /:root\s*\{([^}]*)\}/.exec(themeCss);
  if (!root) return vars;
  const decl = /(--[\w-]+)\s*:\s*([^;]+);/g;
  let m;
  while ((m = decl.exec(root[1]))) vars[m[1]] = m[2].trim();
  return vars;
}

/**
 * CSS para o navegador antigo: tema + tv + extra (escrito à mão), com cada var() trocado pelo
 * valor do :root, :focus-visible virando :focus (seletor desconhecido derruba a regra inteira)
 * e a propriedade `inset` virando top/right/bottom/left. Para o Chrome 25:
 * - vh vira rem (1vh = .1rem, com html { font-size: 10vh }): antes do Chrome 34 o vh não vale em
 *   bordas, sombras e calc();
 * - calc(número * vh) vira o valor pronto, e os outros calc() ganham a cópia -webkit-calc();
 * - flex e linear-gradient(180deg) ganham a cópia com -webkit-.
 */
export function buildLegacyCss(themeCss, tvCss, extraCss) {
  const vars = rootVars(themeCss);
  let css = themeCss + '\n' + tvCss + '\n' + extraCss;
  for (let round = 0; css.includes('var('); round++) {
    if (round >= 10) throw new Error('variável CSS sem valor: laço entre variáveis');
    css = css.replace(/var\(\s*(--[\w-]+)\s*\)/g, (_, name) => {
      if (!(name in vars)) throw new Error('variável CSS sem valor: ' + name);
      return vars[name];
    });
  }
  return 'html { font-size: 10vh; }\n' + css
    .replace(/:focus-visible/g, ':focus')
    // Só `inset` de valor único (o CSS da TV só usa `inset: 0`); `box-shadow: inset ...` não casa.
    .replace(/(^|[{;\s])inset:\s*([^;}\s]+)\s*;/g, (_, before, v) => `${before}top: ${v}; right: ${v}; bottom: ${v}; left: ${v};`)
    .replace(/calc\(\s*(-?[\d.]+)\s*\*\s*([\d.]+)vh\s*\)/g, (_, a, b) => round4(a * b) + 'vh')
    .replace(/(-?(?:\d+\.?\d*|\.\d+))vh\b/g, (_, n) => round4(n / 10) + 'rem')
    .replace(DECLARATION, (decl, before, prop, value) => {
      const old = oldDeclaration(prop, value);
      return old ? `${before}${old}; ${prop}: ${value}` : decl;
    });
}

const round4 = n => Math.round(n * 1e4) / 1e4;
const DECLARATION = /([{;]\s*|\*\/\s*)([a-z-]+):\s*([^;{}]+)(?=[;}])/g;
const FLEX_PROPS = /^(flex|flex-(direction|wrap|flow|grow|shrink|basis)|order|justify-content|align-(items|self|content))$/;

/** A mesma declaração escrita para o Chrome 25, ou null se ela já serve como está. */
function oldDeclaration(prop, value) {
  if (prop === 'display' && value.trim() === 'flex') return 'display: -webkit-flex';
  if (FLEX_PROPS.test(prop)) return `-webkit-${prop}: ${value}`;
  if (value.includes('linear-gradient(180deg,')) return `${prop}: ${value.replace('linear-gradient(180deg,', '-webkit-linear-gradient(top,')}`;
  if (/(^|[^-])calc\(/.test(value)) return `${prop}: ${value.replace(/calc\(/g, '-webkit-calc(')}`;
  return null;
}

/**
 * tv.js com os imports de /shared num arquivo só (IIFE) em ES5, com os complementos
 * (tv/legacy-polyfills.js) na frente. Rejeita se o esbuild não conseguir converter algo ou avisar.
 */
export async function buildLegacyJs(webRoot) {
  const polyfills = await fs.readFile(path.join(webRoot, 'tv', 'legacy-polyfills.js'), 'utf8');
  const result = await esbuild.build({
    entryPoints: [path.join(webRoot, 'tv', 'tv.js')],
    bundle: true,
    format: 'iife',
    target: 'chrome49',
    supported: CHROME49_TESTED,
    write: false,
    logLevel: 'silent',
    plugins: [{
      // Os imports usam o caminho da web (/shared/cues.js); no disco ficam em webRoot/shared.
      name: 'web-shared',
      setup(build) {
        build.onResolve({ filter: /^\/shared\// }, args => ({ path: path.join(webRoot, args.path) }));
      },
    }],
  });
  // Aviso do esbuild para este alvo é algo que "pode quebrar ao rodar" na TV antiga: vale como erro.
  if (result.warnings.length) throw new Error(result.warnings.map(w => w.text).join('; '));
  // Só carregado aqui: com o cache valendo, o servidor não paga por ele.
  const { default: ts } = await import('typescript');
  const { outputText } = ts.transpileModule(result.outputFiles[0].text, {
    compilerOptions: { target: ts.ScriptTarget.ES5, module: ts.ModuleKind.None, downlevelIteration: true },
  });
  return polyfills + '\n' + outputText;
}

/** Arquivos de que a versão antiga depende (o hash deles decide se o cache ainda vale). */
async function sourceFiles(webRoot) {
  const files = [path.join('shared', 'theme.css'), path.join('tv', 'tv.css'), path.join('tv', 'legacy-extra.css')];
  for (const dir of ['tv', 'shared']) {
    for (const name of (await fs.readdir(path.join(webRoot, dir))).sort()) {
      if (name.endsWith('.js')) files.push(path.join(dir, name)); // inclui tv/legacy-polyfills.js
    }
  }
  return files;
}

// O próprio conversor (este arquivo) também entra no hash: mudar uma regra daqui gera de novo.
const THIS_FILE = fileURLToPath(import.meta.url);

async function sourceHash(webRoot, converterFile) {
  const hash = crypto.createHash('sha256').update('esbuild ' + esbuild.version);
  hash.update('\0conversor\0').update(await fs.readFile(converterFile));
  for (const rel of await sourceFiles(webRoot)) {
    hash.update('\0' + rel + '\0').update(await fs.readFile(path.join(webRoot, rel)));
  }
  return hash.digest('hex');
}

/**
 * Versão da TV antiga pronta para servir: { js, css }. Usa o que está em cacheDir se o código
 * não mudou (nem o conversor, converterFile); senão gera e guarda. Em erro, avisa no log e devolve null
 * (a TV moderna não depende disto).
 */
export async function prepareLegacy({ webRoot, cacheDir, converterFile = THIS_FILE }) {
  try {
    const hash = await sourceHash(webRoot, converterFile);
    const jsFile = path.join(cacheDir, 'tv.legacy.js');
    const cssFile = path.join(cacheDir, 'legacy.css');
    const hashFile = path.join(cacheDir, 'hash.txt');
    try {
      if ((await fs.readFile(hashFile, 'utf8')).trim() === hash) {
        return { js: await fs.readFile(jsFile, 'utf8'), css: await fs.readFile(cssFile, 'utf8') };
      }
    } catch {
      // sem cache ainda (ou incompleto): gera
    }
    const read = rel => fs.readFile(path.join(webRoot, rel), 'utf8');
    const css = buildLegacyCss(await read('shared/theme.css'), await read('tv/tv.css'), await read('tv/legacy-extra.css'));
    const js = await buildLegacyJs(webRoot);
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(jsFile, js);
    await fs.writeFile(cssFile, css);
    await fs.writeFile(hashFile, hash + '\n'); // por último: cache só vale com os dois arquivos escritos
    return { js, css };
  } catch (err) {
    console.error('Versão para TVs antigas falhou:', err.message);
    return null;
  }
}
