# Página da TV em navegadores antigos: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** fazer a página da TV funcionar num navegador com motor Chrome 49 (Opera TV/OMI 4.8) sem mudar nada do que a TV moderna (Chrome 94) recebe.

**Architecture:** um módulo novo do servidor, `src/server/legacy.js`, gera ao ligar duas coisas. A primeira é `tv.legacy.js`: o esbuild junta `tv/tv.js` com `shared/*.js` num IIFE com `target: chrome49` e põe complementos (polyfills) na frente. A segunda é `legacy.css`: `theme.css` e `tv.css` com as variáveis trocadas pelos valores, `:focus-visible` virando `:focus` e `inset` virando `top/right/bottom/left`, mais um CSS escrito à mão. O resultado fica guardado em `~/.local/share/filmes-tv/legacy/`, junto com o hash dos arquivos de origem, e o app serve os dois a partir da memória. A página carrega o JS com `nomodule` e o CSS por um `document.write` que só roda sem suporte a módulo.

**Tech Stack:** Node ≥20 (ESM), `node:test`, esbuild 0.28.x (dependência nova).

**Spec:** `docs/superpowers/specs/2026-12-18-tvs-antigas-design.md`

## Global Constraints

- Alvo: motor Chrome 49 (`target: 'chrome49'` no esbuild). Ele tem `=>`, `let/const`, `class`, geradores, desestruturação, parâmetro padrão, template strings, `for...of`, `fetch`, `Promise`, `WebSocket`, flexbox e `Element.closest`.
- No Chrome 49 faltam: módulo, `async/await`, `{...o}`, `?.`/`??`, grid, variáveis CSS, `sticky`, `NodeList.forEach`, `String.prototype.padStart` e `:focus-visible`.
- A TV moderna recebe os mesmos `tv.js`, `theme.css` e `tv.css` de hoje. Ela não baixa `tv.legacy.js` nem `legacy.css`.
- Se a geração falhar, o servidor registra no log e serve 404 em `/tv/tv.legacy.js` e `/tv/legacy.css`. O servidor sobe do mesmo jeito.
- Mensagens de log e comentários em português do Brasil. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` e cada commit vai para o GitHub (`git push`).
- Trabalho na ramificação `tvs-antigas`, criada a partir do `main`. Não apagar a ramificação depois de juntar.

## Review Focus

- **Variável CSS sem definição no `:root`:** um `var(--x)` sem valor não pode virar texto quebrado em silêncio. `buildLegacyCss` falha com o nome da variável, e a geração cai no caminho "falhou, 404". Teste na Tarefa 1.
- **Código que o esbuild não consegue converter para chrome49:** a geração falha com erro no log, em vez de servir um JS que a TV antiga não roda. Teste na Tarefa 2.
- **Cache velho depois de mexer no código:** mudar qualquer arquivo de origem, inclusive `legacy-extra.css`, gera de novo. Teste na Tarefa 3.
- **`box-shadow: inset …` não pode virar `top/left`:** só a propriedade `inset:` é trocada. Teste na Tarefa 1.
- **TV moderna:** `/tv/` continua com `<script type="module" src="/tv/tv.js">`, e a carga do `legacy.css` fica atrás do teste de `noModule`. Teste na Tarefa 3.

---

### Task 1: conversão do CSS

**Files:**
- Create: `src/server/legacy.js`
- Create: `src/web/tv/legacy-extra.css`
- Test: `tests/legacy.test.js`

**Interfaces:**
- Produces: `buildLegacyCss(themeCss: string, tvCss: string, extraCss: string): string`. Lança `Error('variável CSS sem valor: --nome')` se aparecer um `var(--nome)` que o `:root` de `themeCss` não define.

- [x] **Step 1: escrever os testes que falham** em `tests/legacy.test.js`:
  - `buildLegacyCss troca var() pelos valores do :root`: com `:root { --bg: #23282e; --u: 1vh; }` e `.a { color: var(--bg); gap: calc(2 * var(--u)); }`, a saída contém `color: #23282e` e `calc(2 * 1vh)` e não contém `var(`.
  - `buildLegacyCss resolve variável que usa outra`: `--a: var(--b); --b: red;` com `.x{color:var(--a)}` → contém `color:red`.
  - `buildLegacyCss falha com variável sem valor`: `.x{color:var(--nada)}` → `assert.throws(..., /--nada/)`.
  - `buildLegacyCss troca :focus-visible por :focus`: `.p:hover, .p:focus-visible { … }` → contém `.p:hover, .p:focus {` e não contém `focus-visible`.
  - `buildLegacyCss troca inset: 0 e preserva box-shadow inset`: `#m { position: fixed; inset: 0; }` → contém `top: 0; right: 0; bottom: 0; left: 0;`. `box-shadow: inset 0 0 0 .3vh red;` continua igual.
  - `buildLegacyCss junta na ordem tema, tv, extra`: as marcas `/*T*/`, `/*V*/` e `/*E*/` aparecem nessa ordem.
  - `os CSS de verdade convertem sem sobrar var()`: lê `src/web/shared/theme.css`, `src/web/tv/tv.css` e `src/web/tv/legacy-extra.css`. A saída não contém `var(` nem `focus-visible`.

- [x] **Step 2: rodar** `node --test tests/legacy.test.js`. Esperado: falha (módulo não existe).

- [x] **Step 3: implementar `buildLegacyCss`** em `src/server/legacy.js`. As variáveis vêm de todos os `--nome: valor;` dentro de `:root { … }` em `themeCss`. A troca se repete até não sobrar `var(`, e para depois de 10 voltas lançando o erro (isso evita um laço de variáveis). `inset` só é trocado como propriedade, com um valor só: `/(^|[{;\s])inset:\s*([^;}]+);/`. Junta `themeCss + '\n' + tvCss + '\n' + extraCss` antes de converter.

- [x] **Step 4: escrever `src/web/tv/legacy-extra.css`**, com um comentário no topo explicando que só a TV antiga carrega este arquivo. Valores com `--u` = `1vh`:
  - grade: `.grid { display: flex; flex-wrap: wrap; margin-right: -2.2vh; }` e `.grid > li { width: calc(20% - 2.2vh); margin: 0 2.2vh 4.5vh 0; }`. Com a margem negativa, a grade fica 2.2vh mais larga, e cinco itens de `20% − 2.2vh` mais a margem de cada um somam exatamente essa largura, então cabem 5 por linha e a última coluna encosta na borda;
  - popup: `.box { display: flex; }`, `.box > * + * { margin-left: 5vh; }` e `.box > :last-child { flex: 1; min-width: 0; }`;
  - `gap` das linhas flex trocado por margem entre irmãos (`> * + *`): `.theme-actions` 1.6vh à esquerda, `.theme-keys` 3vh à esquerda, `.box .meta` 4vh à esquerda, `.acts` 1.8vh acima, `.pbar-in` 2vh acima, `.pbar-state` 1.2vh à esquerda, `.pbar-keys` 1.6vh à esquerda, `.sub-hint` 3vh à esquerda e `.tune-keys > *` com `margin: 0 .8vh 1.6vh`;
  - topo: `.list-top { position: static; }` (decisão: na TV antiga o título rola junto com a grade, porque sem `sticky` e com `scrollIntoView(true)` não há como ele cobrir a capa destacada).

- [x] **Step 5: rodar** `node --test tests/legacy.test.js`. Esperado: tudo passa.

- [x] **Step 6: commit** `feat: conversão do CSS da TV para navegadores antigos` (os 3 arquivos) e `git push`. Antes, crie a ramificação: `git switch -c tvs-antigas`, e no primeiro push use `git push -u origin tvs-antigas`.

### Task 2: conversão do JS

**Files:**
- Modify: `package.json` e `package-lock.json` (`npm install esbuild@^0.28.2`)
- Modify: `src/server/legacy.js`
- Create: `src/web/tv/legacy-polyfills.js`
- Test: `tests/legacy.test.js`

**Interfaces:**
- Consumes: nada da Tarefa 1.
- Produces: `buildLegacyJs(webRoot: string): Promise<string>`. Retorna o JS pronto, com os polyfills na frente. Rejeita se o esbuild falhar.

- [x] **Step 1: escrever os testes que falham:**
  - `buildLegacyJs junta tv.js com os imports de /shared`: num `webRoot` temporário com `tv/tv.js` = `import { x } from '/shared/a.js'; const o = {...{a:1}}; async function f(){ await 1; return o?.a ?? x; } f();` e `shared/a.js` = `export const x = 2;`. A saída não contém `import `, `export `, `async `, `await `, `?.`, `??` nem `...{`, e começa pelo conteúdo de `legacy-polyfills.js` (lido do `webRoot`).
  - `buildLegacyJs roda: o resultado executa em node:vm` com `tv.js` = `import { x } from '/shared/a.js'; globalThis.saida = x + 1;`. Executado com `vm.runInNewContext(js, ctx)` (com `ctx` tendo `String`, `NodeList: function(){}` e `globalThis`), `ctx.saida === 3`.
  - `buildLegacyJs falha em sintaxe que não converte para chrome49`: `tv.js` com `const big = 10n;` (BigInt). `assert.rejects`.
  - `o tv.js de verdade converte`: `buildLegacyJs` com o `src/web` real resolve sem erro e não contém `async ` nem `?.`.

- [x] **Step 2: rodar** `node --test tests/legacy.test.js`. Esperado: os novos falham.

- [x] **Step 3: instalar o esbuild** (`npm install esbuild@^0.28.2`) e implementar `buildLegacyJs` com `esbuild.build({ entryPoints: [webRoot/tv/tv.js], bundle: true, format: 'iife', target: 'chrome49', write: false, banner: { js: polyfills } })`. Os imports usam caminhos absolutos da web (`/shared/cues.js`), então entra um plugin `onResolve({ filter: /^\/shared\// })` que aponta para `path.join(webRoot, 'shared', …)`. Os polyfills vêm de `webRoot/tv/legacy-polyfills.js`.

- [x] **Step 4: escrever `src/web/tv/legacy-polyfills.js`** em ES5, cada um só se faltar: `String.prototype.padStart` e `NodeList.prototype.forEach = Array.prototype.forEach`. Comentário no topo: "Só para a TV antiga (Chrome 49); entra na frente de tv.legacy.js".

- [x] **Step 5: rodar** `npm test`. Esperado: tudo passa.

- [x] **Step 6: commit** `feat: conversão do JS da TV para Chrome 49 (esbuild)` e `git push`.

### Task 3: gerar ao ligar, servir e carregar na página

**Files:**
- Modify: `src/server/legacy.js`
- Modify: `src/server/app.js` (rotas, perto da linha 349, antes do `sendStatic` de `/tv`)
- Modify: `src/server/index.js`
- Modify: `src/web/tv/index.html`
- Test: `tests/legacy.test.js`, `tests/app.test.js`

**Interfaces:**
- Consumes: `buildLegacyCss` (Tarefa 1) e `buildLegacyJs` (Tarefa 2).
- Produces: `prepareLegacy({ webRoot: string, cacheDir: string }): Promise<{ js: string, css: string } | null>`. Usa o cache se o hash bater. Retorna `null` e registra `console.error('Versão para TVs antigas falhou:', err.message)` em caso de erro. `createApp` ganha a opção `legacy = null`.

- [x] **Step 1: escrever os testes que falham:**
  - `prepareLegacy gera e guarda no cacheDir`: com o `src/web` real e um `cacheDir` temporário, o resultado tem `js` e `css`, e `cacheDir` passa a ter `tv.legacy.js`, `legacy.css` e `hash.txt`.
  - `prepareLegacy reaproveita o cache quando nada mudou`: depois da 1ª chamada, escreva `/*marca*/` no fim do `legacy.css` do cache. A 2ª chamada devolve um `css` com `/*marca*/`.
  - `prepareLegacy gera de novo quando a origem muda`: copie `src/web` para uma pasta temporária, chame, mude `tv/legacy-extra.css` e chame de novo. O novo `css` tem a mudança.
  - `prepareLegacy devolve null quando falha`: `webRoot` com `tv/tv.js` contendo `const big = 10n;` → `null`.
  - Em `tests/app.test.js`, `TV antiga: serve tv.legacy.js e legacy.css da memória`: `setup` com `legacy: { js: 'J', css: 'C' }` (estender `setup(opts)` para repassar `opts.legacy` ao `createApp`). `GET /tv/tv.legacy.js` → 200, `text/javascript`, corpo `J`. `GET /tv/legacy.css` → 200, `text/css`, corpo `C`.
  - `TV antiga: sem versão gerada, 404`: `setup()` sem `legacy` → as duas rotas dão 404.
  - `a página da TV carrega as duas versões`: lê `src/web/tv/index.html` e confere que tem `<script type="module" src="/tv/tv.js">`, `<script nomodule src="/tv/tv.legacy.js">` e o teste `'noModule' in` que escreve o link de `/tv/legacy.css`, depois de `/tv/tv.css`.

- [x] **Step 2: rodar** `npm test`. Esperado: os novos falham.

- [x] **Step 3: implementar `prepareLegacy`.** O hash é sha256 do conteúdo de `shared/theme.css`, `tv/tv.css`, `tv/legacy-extra.css`, `tv/legacy-polyfills.js`, todo `*.js` de `tv/` e `shared/` (em ordem de nome) e de `esbuild.version`. Ele vai em `hash.txt`. Com o hash igual, lê os dois arquivos do cache. Senão, gera, escreve e cria a pasta com `recursive: true`.

- [x] **Step 4: rotas em `app.js`.** `GET /tv/tv.legacy.js` e `GET /tv/legacy.css` saem de `legacy.js`/`legacy.css` com `Cache-Control: no-cache` e o MIME de `STATIC_MIME`. Sem `legacy`, 404. Elas entram antes do `sendStatic` de `/tv`.

- [x] **Step 5: `index.js`.** Antes de `createApp`: `const legacy = await prepareLegacy({ webRoot, cacheDir: path.join(config.dataDir, 'legacy') });`, que é repassado ao `createApp`. No `listen`, se `legacy` vier `null`, imprime `TVs antigas: sem a versão convertida (veja o erro acima).`

- [x] **Step 6: `index.html`.** Logo depois do `<link>` de `/tv/tv.css`, entra `<script>if (!('noModule' in document.createElement('script'))) document.write('<link rel="stylesheet" href="/tv/legacy.css">');</script>`. Depois do script de módulo, entra `<script nomodule src="/tv/tv.legacy.js"></script>`, com um comentário de uma linha explicando a regra das duas versões.

- [x] **Step 7: rodar** `npm test`. Esperado: tudo passa. Depois `systemctl --user restart filmes-tv` e `journalctl --user -u filmes-tv -n 5`, que não deve mostrar a linha "TVs antigas: sem a versão convertida". Por fim, `curl -s localhost:8080/tv/tv.legacy.js | head -c 200` responde com o JS.

- [x] **Step 8: commit** `feat: TV antiga recebe a versão convertida da página` e `git push`.

### Task 4: teste nas duas TVs e documentação

**Files:**
- Modify: `src/web/tv/legacy-extra.css` (só se o teste pedir)
- Modify: `CLAUDE.md` ("Onde paramos") e `README.md` (se ele falar de navegadores)

- [x] **Step 1: teste manual na TV nova (o usuário).** Feito em 2026-12-18: funciona; pedidos do teste (título fixo, ⏪⏩/▶ no filme, faixa de 5 s ao começar) feitos e testados. Lista com capas, 5 por linha, e destaque azul pelo cursor e por ⏪/⏩. O popup abre com verde e ▶, e o amarelo fecha. O filme toca (um MP4 e o La bola negra). Vermelho abre o quadro de legendas e a legenda aparece. O azul liga a tela cheia. O amarelo sai do filme. Ver também como ficam ⏪/⏩ dentro do filme. O que não funcionar vira ajuste no `legacy-extra.css` ou anotação para outro passo.
- [ ] **Step 2: teste manual na TV do usuário.** Tudo igual a antes, com o topo fixo e o destaque.
- [x] **Step 3: atualizar `CLAUDE.md`.** Uma linha sobre as TVs antigas (versão gerada ao ligar, cache em `~/.local/share/filmes-tv/legacy/`, `/tv/diag.html` para TVs novas) e o resultado do teste. Commit `docs: …` e `git push`.
- [ ] **Step 4: revisão independente do branch inteiro** (fresh reviewer), depois juntar ao `main` com a aprovação do usuário.
