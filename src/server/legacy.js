// Versão da página da TV para navegadores antigos (motor Chrome 49, como o Opera das TVs).
// A TV moderna não usa nada daqui: ela continua com tv.js (módulo), theme.css e tv.css.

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
