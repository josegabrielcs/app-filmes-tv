# Página da TV em navegadores antigos: desenho

Data: 2026-12-18 · Tamanho: mudança pequena (desenho curto)

## Por quê

O app deve rodar em qualquer TV, não só na do usuário. Numa segunda TV, mais nova, a página abriu, mas os filmes não apareceram. A página `/tv/diag.html` mostrou que o navegador é Opera para TVs (OMI 4.8, motor **Chrome 49**, tela 1280x720). Ele não entende `<script type="module">`, `async/await`, `{...obj}`, `?.`/`??`, CSS grid, variáveis CSS, `position: sticky` e `NodeList.forEach`. O programa da TV nem começa. Essa TV toca MP4 (H.264) e MKV (H.265) e tem tela cheia.

## Objetivos

- A página da TV funciona num navegador com motor Chrome 49, com a lista, as capas, o destaque, o popup, o filme e as legendas.
- Na TV do usuário (Chrome 94) nada muda: ela continua recebendo exatamente os arquivos de hoje.
- O código continua escrito como hoje (moderno, ES2017 com módulos). Ninguém mantém uma segunda versão à mão.

## Não-objetivos

- Navegadores mais antigos que o Chrome 49, como Tizen 2.x/3.0 de 2015–2017. Se aparecer uma TV assim, é outro passo.
- A página do celular.
- Visual idêntico ao da TV moderna. Basta ficar parecido e usável.

## Caminhos considerados

- **A) O servidor converte ao ligar (escolhido pelo usuário).** O esbuild junta `tv.js` com `shared/*.js` num arquivo só, no padrão antigo (`target: chrome49`). O CSS ganha uma cópia convertida. Um código só, e a TV moderna não muda.
- **B) Reescrever a TV à mão no estilo antigo.** Sem dependência nova, mas o código fica mais difícil de manter e se afasta do celular.
- **C) Uma segunda página para TVs antigas.** Seriam duas telas para manter em paralelo.

O usuário perguntou do peso. A conversão roda ao ligar, leva décimos de segundo e só roda de novo quando o código muda. Com o app rodando, o custo é zero. O esbuild ocupa uns 10 MB em disco.

## Como fica

**Programa (JS)**

- `index.html` continua com `<script type="module" src="/tv/tv.js">` e ganha `<script nomodule src="/tv/tv.legacy.js">`. A TV moderna ignora `nomodule`. A antiga não conhece `type="module"`, então roda só a versão convertida.
- `tv.legacy.js` é gerado pelo servidor com o esbuild (`bundle`, formato `iife`, `target: chrome49`). No começo do arquivo entram complementos para o que falta no Chrome 49 e o código usa: `String.prototype.padStart` e `NodeList.prototype.forEach`.

**Visual (CSS)**

- Um `<script>` curto no `<head>`, em ES5, só para navegadores sem módulo (`!('noModule' in HTMLScriptElement.prototype)`), escreve `<link rel="stylesheet" href="/tv/legacy.css">` depois dos CSS de hoje. A TV moderna não baixa esse arquivo.
- `legacy.css` é gerado pelo servidor a partir de `shared/theme.css` + `tv/tv.css`:
  - cada `var(--x)` é trocado pelo valor definido no `:root` de `theme.css`;
  - `:focus-visible` vira `:focus` (seletor desconhecido derruba a regra inteira, e o destaque azul sumiria). Na TV, o foco já sai depois de cada clique, então `:focus` se comporta igual;
  - `inset: 0` vira `top/right/bottom/left: 0`.
- No fim entra um CSS escrito à mão, `tv/legacy-extra.css`, com o que não dá para converter por regra: a grade de capas em flexbox com quebra de linha (5 por linha), `gap` trocado por margens e o topo fixo sem `sticky`.

**Servidor**

- Ao ligar, gera os dois arquivos e guarda em `~/.local/share/filmes-tv/legacy/`, com um resumo (hash) dos arquivos de origem. Se o código não mudou, reaproveita o que já está lá.
- Se a geração falhar, registra no log e serve um 404 para esses arquivos. A TV moderna continua funcionando.
- `esbuild` entra como dependência.

**Diagnóstico**

- `/tv/diag.html` fica no app para testar TVs novas: recursos, formatos de vídeo e códigos das teclas.

## Testes

- Teste da conversão de CSS: variáveis trocadas, `:focus-visible` → `:focus`, `inset`.
- Teste de que `/tv/tv.legacy.js` sai sem `async`, `await`, `import`, `?.` e `{...`. O esbuild com `target: chrome49` já falha se sobrar sintaxe que não sabe converter.
- Teste de que a TV moderna continua recebendo os mesmos arquivos.
- Teste manual nas duas TVs.

## Fica para quem implementar

- Detalhes do `legacy-extra.css`, como as margens e a altura do topo fixo.
- `scrollIntoView({ block: 'nearest' })`: no Chrome 49 o argumento vira `true` (alinha ao topo). Ajustar se ficar ruim no teste.
- Teclas: resolvido pelo teste de 2026-12-18. Na TV nova chegam as coloridas 403–406, ⏪ 412, ▶ 415 e ⏩ 417, com os mesmos códigos da TV do usuário e também no keydown. Chegam ainda ⏮ 424 e ⏭ 425, que o app não usa. O controle não tem Info, e ⏹/⏸ não chegaram. O amarelo já sai do filme, então o mapa de teclas não muda. Os pulos ⏪⏩ dentro do filme, que na TV do usuário o navegador faz sozinho no `<video>`, só se conferem no teste manual. Se não funcionarem, é outro passo.

## Acréscimo de 2026-12-19: Chrome 25

Apareceu uma TV Samsung de 2013 (Chrome 25). Os filmes MP4 tocam nela (`/tv/diag.html`), então a mesma conversão foi estendida em vez de criar outra página:

- JS: depois do esbuild, o TypeScript leva o resultado a ES5. Promise, fetch e `Element.closest` entram em `legacy-polyfills.js`.
- CSS: vh vira rem (antes do Chrome 34 o vh não vale em bordas, sombras e `calc()`); flex, `calc()` e gradiente ganham a forma com `-webkit-`.
- Classe `antiga` (sem flex sem prefixo): a página inteira rola, porque ⏪ ⏩ do controle só rolam a página, e as dicas de teclas saem, porque as teclas não chegam.
