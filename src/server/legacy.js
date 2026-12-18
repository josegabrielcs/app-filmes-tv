// Versão da página da TV para navegadores antigos (motor Chrome 49, como o Opera das TVs).
// A TV moderna não usa nada daqui: ela continua com tv.js (módulo), theme.css e tv.css.
import fs from 'node:fs/promises';
import path from 'node:path';
import * as esbuild from 'esbuild';

// A tabela do esbuild só dá o Chrome 49 como capaz do que ele faz por completo; geradores,
// desestruturação e for...of rodam no Chrome 49 da TV (testados em /tv/diag.html em 2026-12-18).
// Com os geradores liberados, o esbuild converte async/await para eles.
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
 * e a propriedade `inset` virando top/right/bottom/left.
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
  return css
    .replace(/:focus-visible/g, ':focus')
    // Só `inset` de valor único (o CSS da TV só usa `inset: 0`); `box-shadow: inset ...` não casa.
    .replace(/(^|[{;\s])inset:\s*([^;}\s]+)\s*;/g, (_, before, v) => `${before}top: ${v}; right: ${v}; bottom: ${v}; left: ${v};`);
}

/**
 * tv.js com os imports de /shared num arquivo só (IIFE) para o Chrome 49, com os complementos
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
    banner: { js: polyfills },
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
  return result.outputFiles[0].text;
}
