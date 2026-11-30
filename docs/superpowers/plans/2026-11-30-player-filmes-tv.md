# Player de filmes para a TV: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um servidor Node no notebook Linux que lista filmes, serve vídeo e legendas e coordena uma página leve na TV Samsung com um controle pelo celular, lembrando onde cada filme parou.

**Architecture:** Um único processo Node (`src/server/`) serve três coisas: a API HTTP (`/api/...`), o vídeo com suporte a Range (`/media/:id`) e as páginas estáticas da TV (`/tv`) e do celular (`/`). Um hub WebSocket (`/ws`) mantém um estado de sessão único. O celular e a TV mandam comandos, o servidor repassa para a TV e transmite o estado para todos. As legendas são convertidas no servidor para uma lista de falas em JSON (`Cue[]`), e a página da TV as desenha por cima do vídeo.

**Tech Stack:** Node.js ≥ 20 (ESM, `node:http`, `node:test`), `ws@^8.18.0`, `qrcode-terminal@^0.12.0`, `ffprobe`/`ffmpeg` (sistema), HTML/CSS/JS puro nas páginas (sem framework, sem build).

**Spec:** `docs/superpowers/specs/2026-11-30-player-filmes-tv-design.md`

## Global Constraints

- O servidor roda no **notebook Linux**. O desenvolvimento pode acontecer no Windows, então nada de dependências ou caminhos exclusivos de um sistema: use sempre `node:path`.
- Sem conversão/transcodificação de vídeo: a TV recebe o arquivo original. Só a faixa de áudio padrão.
- Páginas da TV sem framework, sem capas, sem animações. Texto grande, legível de longe.
- Legendas: qualquer nome na mesma pasta do filme; `.srt`, `.vtt`, `.ass`, `.ssa`; embutidas apenas se forem de texto (`subrip`, `ass`, `ssa`, `mov_text`, `webvtt`), nunca as de imagem (PGS/VobSub).
- Toda legenda é entregue em UTF-8. Entradas que não sejam UTF-8 válido são decodificadas como `windows-1252`.
- Ajuste de atraso da legenda em passos de **±0,5 s**.
- Progresso: um filme conta como assistido (posição apagada) quando `position / duration >= 0.95`. A posição, a legenda escolhida e o atraso são lembrados por filme.
- Textos da interface em **português do Brasil**.
- Extensões de vídeo (sem diferenciar maiúsculas/minúsculas): `.mp4 .mkv .m4v .webm .mov`. O `.avi` fica de fora: o XviD não toca na TV (spike, Task 1), e o usuário decidiu esconder da lista.

## Review Focus

1. **Nomes com espaços, acentos e colchetes** (`Cidade de Deus [2002] Ação.mkv`): a listagem, o `/media/:id` e as legendas funcionam. Teste nas Tasks 2 e 8.
2. **Pasta ausente ou pendrive removido:** a varredura ignora a pasta sem quebrar, e pedir um arquivo que sumiu devolve 404 em vez de derrubar o servidor. Teste nas Tasks 2 e 8.
3. **Legenda malformada** (sem número de bloco, linhas em branco extras, sem quebra de linha no fim, BOM, CRLF): o parser aproveita o que for válido e não lança erro. Teste na Task 3.
4. **A TV recarrega ou cai do Wi-Fi no meio do filme:** ao reconectar, ela recebe o estado atual e retoma o filme na posição conhecida. Teste nas Tasks 7 e 8.
5. **O celular manda comando sem a TV conectada:** o estado indica `tvConnected: false` e o celular mostra "TV não conectada". Ao conectar, a TV recebe o filme pendente. Teste nas Tasks 7 e 8.

## File Structure

```
package.json
config.example.json                # { "folders": [...], "port": 8080, "dataFile": "..." }
spike/spike-server.mjs              # Task 1 — descartável
spike/tv-test.html                 # Task 1 — descartável
docs/spike-results.md              # Task 1 — resultados medidos na TV
src/server/config.js               # loadConfig
src/server/library.js              # scanLibrary, movieId
src/server/subtitles/decode.js     # decodeSubtitleBuffer
src/server/subtitles/parse.js      # parseSubtitle (srt/vtt/ass)
src/server/subtitles/sidecar.js    # listSidecarSubtitles, rankSubtitles
src/server/subtitles/embedded.js   # listEmbeddedSubtitles, extractEmbeddedSubtitle
src/server/subtitles/index.js      # listSubtitles, loadCues
src/server/progress.js             # ProgressStore
src/server/session.js              # initialState, applyCommand, applyStatus
src/server/app.js                  # createApp (HTTP + WS)
src/server/index.js                # entrada: carrega config, sobe app, imprime endereço + QR
src/web/shared/cues.js             # findCue, formatTime (ESM, usado por TV, celular e testes)
src/web/tv/index.html, tv.js, tv.css
src/web/remote/index.html, remote.js, remote.css
deploy/filmes-tv.service           # systemd --user
README.md                          # instalação no Linux, firewall, IP fixo
tests/...                          # espelha src/server
tests/fixtures/...                 # legendas de exemplo
```

Tipos compartilhados (JSDoc):

```js
/** @typedef {{ id: string, title: string, path: string, folder: string }} Movie */
/** @typedef {{ id: string, label: string, kind: 'file'|'embedded', path?: string, streamIndex?: number, language?: string, suggested: boolean }} SubtitleOption */
/** @typedef {{ start: number, end: number, text: string }} Cue */            // segundos; text com '\n'
/** @typedef {{ position: number, duration: number, subtitleId: string|null, offset: number, updatedAt: number }} Progress */
/** @typedef {{ movieId: string|null, title: string|null, position: number, duration: number, paused: boolean, subtitleId: string|null, offset: number, tvConnected: boolean }} SessionState */
```

---

### Task 1: Teste de riscos na TV (spike descartável)

Objetivo: responder aos 4 riscos do spec **antes** de construir o resto. Sem testes automatizados; o código fica em `spike/` e não é reaproveitado.

**Files:**
- Create: `spike/spike-server.mjs`, `spike/tv-test.html`, `docs/spike-results.md`

- [x] **Step 1: Escrever `spike/spike-server.mjs`.** Uso: `node spike/spike-server.mjs <pasta-com-videos> [porta=8080]`. Ele serve `tv-test.html` em `/`, lista os vídeos da pasta em `/list` (JSON com nomes), serve `/v/<nome>` com suporte a `Range` (206 + `Content-Range`, `Content-Type` por extensão: mp4→`video/mp4`, mkv→`video/x-matroska`, webm→`video/webm`, avi→`video/x-msvideo`, mov→`video/quicktime`, m4v→`video/mp4`) e recebe `POST /log` imprimindo o corpo no terminal. Ao iniciar, imprime os IPs locais (`os.networkInterfaces()`, IPv4 não interno).
- [x] **Step 2: Escrever `spike/tv-test.html`.** Uma lista de botões, um por vídeo; ao clicar, toca no `<video>`. Um botão "Tela cheia" que chama `requestFullscreen()`/`webkitRequestFullscreen()`. Um painel que mostra cada `keydown` (`key`, `keyCode`) e o envia para `/log`. Os eventos `error`/`playing` do vídeo também vão para `/log`. Também chama `tizen.tvinputdevice` se existir (registrar `MediaPlayPause`) e loga se existe ou não.
- [x] **Step 3: Rodar no notebook Linux** com uma pasta contendo pelo menos um `.mp4`, um `.mkv` e, se houver, um `.avi`. Abrir `http://<ip>:8080` no navegador da TV.
  Expected: a página abre na TV, e o terminal recebe as linhas de `/log`.
- [x] **Step 4: Checkpoint com o usuário.** Testar na TV: (a) tocam `.mp4`/`.mkv`/`.avi`? (b) quais teclas chegam (setas, OK, Voltar, ▶/⏸, ⏩/⏪, números) e com que `keyCode`? (c) a tela cheia funciona? (d) o celular abre a página (ou seja, o firewall libera)? Se precisar, liberar com `sudo ufw allow 8080/tcp`.
- [x] **Step 5: Registrar em `docs/spike-results.md`** uma tabela formato→toca?, uma tabela tecla→keyCode e o resultado de tela cheia e firewall.
- [x] **Step 6: Gate de decisão.** Se `.mkv` **não** tocar, parar e levar a decisão ao usuário: aceitar a limitação ou trazer o remux (`ffmpeg -c copy` para mp4) para o escopo. Se a tecla Voltar não chegar à página, usar outra tecla (registrada no resultado) para "sair do filme" na Task 9.
- [x] **Step 7: Commit**
```bash
git add spike docs/spike-results.md
git commit -m "spike: testa formatos, teclas e tela cheia na TV"
```

---

### Task 2: Projeto, configuração e biblioteca de filmes

**Files:**
- Create: `package.json`, `config.example.json`, `.gitignore`, `src/server/config.js`, `src/server/library.js`
- Test: `tests/config.test.js`, `tests/library.test.js`

**Interfaces:**
- Produces:
  - `loadConfig(filePath: string): { folders: string[], port: number, dataFile: string }`. Padrões: `port` 8080; `dataFile` `~/.local/share/filmes-tv/progress.json` (via `os.homedir()`). `~` em `folders` é expandido.
  - `movieId(absPath: string): string`: os 12 primeiros hex do `sha1(absPath)`.
  - `scanLibrary(folders: string[]): Promise<Movie[]>`: recursivo, ordenado por `title` com `localeCompare(..., 'pt-BR')`, ignora pastas inexistentes/inacessíveis e arquivos ocultos (que começam com `.`). `title` é o nome do arquivo sem extensão.

- [x] **Step 1: Criar `package.json`** (`"type": "module"`, `"engines": {"node": ">=20"}`, scripts `"test": "node --test tests/"` e `"start": "node src/server/index.js"`, dependências `ws@^8.18.0`, `qrcode-terminal@^0.12.0`), um `.gitignore` com `node_modules/` e `config.json`, e `config.example.json` com `{"folders": ["~/Vídeos", "/media/SEU_USUARIO"], "port": 8080}`. Rodar `npm install`.
- [x] **Step 2: Escrever os testes que falham**
```js
// tests/library.test.js — cria uma árvore temporária com fs.mkdtemp
test('lista vídeos recursivamente, ignora não-vídeos e ocultos', ...)
  // arquivos: 'Cidade de Deus [2002] Ação.mkv', 'sub/Outro.MP4', 'leia.txt', '.oculto.mp4'
  // assert.deepEqual(titles, ['Cidade de Deus [2002] Ação', 'Outro'])
test('pasta inexistente é ignorada sem erro', ...)
  // scanLibrary([tmp, path.join(tmp,'nao-existe')]) resolve normalmente
test('movieId é estável e tem 12 hex', ...)
  // assert.match(movieId(p), /^[0-9a-f]{12}$/); assert.equal(movieId(p), movieId(p))
// tests/config.test.js
test('aplica padrões e expande ~', ...)
  // config {"folders":["~/Filmes"]} → folders[0] === path.join(os.homedir(),'Filmes'), port === 8080
```
- [x] **Step 3: Rodar** `npm test`. Expected: FAIL (módulos inexistentes).
- [x] **Step 4: Implementar `config.js` e `library.js`** com as assinaturas acima (`fs.promises.readdir` com `withFileTypes`, recursão manual).
- [x] **Step 5: Rodar** `npm test`. Expected: PASS.
- [x] **Step 6: Commit** `feat: configuração e varredura da biblioteca`

---

### Task 3: Decodificação e leitura de legendas

**Files:**
- Create: `src/server/subtitles/decode.js`, `src/server/subtitles/parse.js`
- Test: `tests/subtitles-parse.test.js`, `tests/fixtures/` (gerados nos próprios testes via `Buffer`)

**Interfaces:**
- Produces:
  - `decodeSubtitleBuffer(buf: Buffer): string`. Remove o BOM UTF-8. Tenta `new TextDecoder('utf-8', {fatal: true})` e, se falhar, usa `new TextDecoder('windows-1252')`. Normaliza `\r\n`/`\r` para `\n`.
  - `parseSubtitle(text: string, format: 'srt'|'vtt'|'ass'|'ssa'): Cue[]`, ordenado por `start`. Blocos inválidos são descartados, sem lançar erro.

- [x] **Step 1: Escrever os testes que falham**
```js
test('utf-8 com BOM', ...)          // Buffer [EF BB BF] + 'é' → 'é'
test('windows-1252', ...)           // Buffer.from([0x4E,0xE3,0x6F,0x20,0xE9]) → 'Não é'
test('srt básico com CRLF', ...)    // '1\r\n00:00:01,500 --> 00:00:03,000\r\nOlá\r\nmundo\r\n' → [{start:1.5,end:3,text:'Olá\nmundo'}]
test('srt tolerante', ...)          // sem número de bloco, linhas em branco duplas, sem \n final, um bloco com tempo inválido → só os blocos válidos
test('srt remove tags <i> e {\\an8}', ...)  // '<i>Oi</i>' → 'Oi'
test('vtt', ...)                    // 'WEBVTT\n\n00:01.000 --> 00:02.000\nOi' → [{start:1,end:2,text:'Oi'}]
test('ass', ...)                    // [Events] Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
                                    // 'Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,{\\i1}Oi, tudo\\Nbem' → text 'Oi, tudo\nbem'
```
- [x] **Step 2: Rodar** `npm test`. Expected: FAIL.
- [x] **Step 3: Implementar.** No `ass`, ler a linha `Format:` de `[Events]` para achar o índice de `Start`/`End`/`Text`; `Text` é o restante após a N-ésima vírgula. Remover `{...}` e trocar `\N`/`\n` por quebra de linha. No `srt`/`vtt`, separar por linhas em branco e achar a linha com `-->`.
- [x] **Step 4: Rodar** `npm test`. Expected: PASS.
- [x] **Step 5: Commit** `feat: leitura de legendas srt/vtt/ass com detecção de codificação`

---

### Task 4: Legendas na pasta do filme e sugestão automática

**Files:**
- Create: `src/server/subtitles/sidecar.js`
- Test: `tests/subtitles-sidecar.test.js`

**Interfaces:**
- Produces:
  - `listSidecarSubtitles(videoPath: string): Promise<SubtitleOption[]>`: arquivos `.srt .vtt .ass .ssa` (sem diferenciar maiúsculas) na **mesma pasta**, com `id = 'file:' + nomeDoArquivo`, `label = nomeDoArquivo`, `kind 'file'`, `path` e `suggested: false`.
  - `rankSubtitles(videoPath: string, options: SubtitleOption[]): SubtitleOption[]`: devolve as opções ordenadas por pontuação (decrescente), com `suggested: true` em no máximo uma.

Algoritmo de pontuação (o teste não o determina sozinho):
```
norm(s) = minúsculas, sem extensão, sem acentos (NFD + remover \p{M}), [._\-\[\]()] → espaço, tokens únicos
score(file)     = |tokens(video) ∩ tokens(sub)| / |tokens(video) ∪ tokens(sub)|
                + 0.5 se norm(sub) começa com norm(video)
                + 0.2 se tokens(sub) contém algum de {pt, ptbr, br, por, portugues, portuguese}
score(embedded) = 0.3 se language ∈ {por, pt, pt-BR}, senão 0
sugerida: a de maior score se score > 0.2; se houver exatamente 1 opção 'file', ela é sugerida; senão nenhuma
```

- [x] **Step 1: Escrever os testes que falham**
```js
test('acha legendas com qualquer nome na pasta', ...)      // Filme.mkv + 'legenda qualquer.SRT' + 'nota.txt' → 1 opção
test('única legenda da pasta é sugerida', ...)              // suggested === true mesmo com nome diferente
test('pasta com vários filmes sugere a do filme certo', ...) // 'Matrix.1999.mkv','Alien.1979.mkv','Matrix.1999.pt-BR.srt','Alien.1979.srt' → para Matrix sugere 'Matrix.1999.pt-BR.srt'
test('prefere português quando os nomes empatam', ...)      // 'Filme.en.srt' vs 'Filme.pt-BR.srt' → pt-BR sugerida
test('nomes com acento e colchetes', ...)                   // 'Ação [2002].mkv' + 'Acao 2002.srt' → sugerida
```
- [x] **Step 2: Rodar** `npm test`. Expected: FAIL.
- [x] **Step 3: Implementar** conforme as assinaturas e o algoritmo acima.
- [x] **Step 4: Rodar** `npm test`. Expected: PASS.
- [x] **Step 5: Commit** `feat: legendas com qualquer nome e sugestão automática`

---

### Task 5: Legendas embutidas e ponto de entrada das legendas

**Files:**
- Create: `src/server/subtitles/embedded.js`, `src/server/subtitles/index.js`
- Test: `tests/subtitles-embedded.test.js`

**Interfaces:**
- Consumes: `parseSubtitle`, `decodeSubtitleBuffer` (Task 3); `listSidecarSubtitles`, `rankSubtitles` (Task 4).
- Produces:
  - `listEmbeddedSubtitles(videoPath): Promise<SubtitleOption[]>`: `ffprobe -v error -select_streams s -show_entries stream=index,codec_name:stream_tags=language,title -of json`. Só os codecs de texto da lista em Global Constraints. `id = 'emb:' + index`, `label = title || language || 'Faixa ' + index` (+ ' (embutida)'). Se o `ffprobe` não existir ou falhar, devolve `[]`.
  - `extractEmbeddedSubtitle(videoPath, streamIndex): Promise<string>`: `ffmpeg -v error -i <video> -map 0:<index> -f srt -` e devolve o stdout em UTF-8.
  - `listSubtitles(videoPath): Promise<SubtitleOption[]>` = `rankSubtitles(video, [...sidecar, ...embedded])`.
  - `loadCues(videoPath, subtitleId): Promise<Cue[]>`: `file:` → lê, decodifica e faz o parse pela extensão; `emb:` → extrai e faz o parse como srt. Usa um cache em memória por `videoPath+subtitleId` (até 20 entradas). Lança `Error('SUBTITLE_NOT_FOUND')` se o id não existir ou se `file:` contiver separador de caminho.

- [x] **Step 1: Escrever os testes que falham.** No `before`, gerar uma fixture com ffmpeg (pular a suíte com `{ skip }` se `ffmpeg -version` falhar): um vídeo de 3 s (`-f lavfi -i color=black:s=64x64:d=3`) com uma faixa de legenda srt embutida (`language=por`), em `.mkv`.
```js
test('lista faixa embutida de texto', ...)        // [{id:'emb:1', kind:'embedded', language:'por'}]
test('loadCues de faixa embutida', ...)           // cues[0].text === 'Olá'
test('loadCues de arquivo da pasta', ...)         // usa um .srt Windows-1252 → texto acentuado correto
test('id inválido ou com ../ lança SUBTITLE_NOT_FOUND', ...)
test('sem ffprobe não quebra', ...)               // ffprobe inexistente (simulado) → []
```
  Para simular o ffprobe ausente, `embedded.js` lê os binários de `process.env.FFPROBE_PATH ?? 'ffprobe'` e `process.env.FFMPEG_PATH ?? 'ffmpeg'`.
- [x] **Step 2: Rodar** `npm test`. Expected: FAIL.
- [x] **Step 3: Implementar** com `child_process.execFile` (`maxBuffer` 50 MB).
- [x] **Step 4: Rodar** `npm test`. Expected: PASS.
- [x] **Step 5: Commit** `feat: legendas embutidas via ffmpeg`

---

### Task 6: Lembrar onde parou

**Files:**
- Create: `src/server/progress.js`
- Test: `tests/progress.test.js`

**Interfaces:**
- Produces: `class ProgressStore`
  - `static async open(dataFile: string): Promise<ProgressStore>`: cria a pasta se precisar; arquivo ausente ou JSON corrompido = vazio.
  - `get(movieId): Progress | null`
  - `update(movieId, { position, duration, subtitleId, offset }): void`: se `duration > 0 && position / duration >= 0.95`, **mantém** `subtitleId`/`offset` mas zera `position` (filme assistido). Ignora `position < 10`, exceto para gravar `subtitleId`/`offset`.
  - `async flush(): Promise<void>`: grava atomicamente (arquivo `.tmp` + `rename`).
  - `all(): Record<string, Progress>`

- [x] **Step 1: Escrever os testes que falham**
```js
test('grava e relê do disco', ...)             // update(id,{position:600,duration:6000,subtitleId:'file:a.srt',offset:0.5}); flush; open de novo → get(id).position === 600
test('95% conta como assistido', ...)          // position:5700,duration:6000 → get(id).position === 0, subtitleId preservado
test('json corrompido vira vazio', ...)        // escreve '{' no arquivo → open não lança, all() === {}
test('posição < 10s não sobrescreve', ...)     // position:5 → position continua 0
```
- [x] **Step 2: Rodar** `npm test`. Expected: FAIL.
- [x] **Step 3: Implementar.**
- [x] **Step 4: Rodar** `npm test`. Expected: PASS.
- [x] **Step 5: Commit** `feat: progresso por filme`

---

### Task 7: Estado da sessão (lógica pura)

**Files:**
- Create: `src/server/session.js`
- Test: `tests/session.test.js`

**Interfaces:**
- Produces:
  - `initialState(): SessionState`: tudo nulo/zero, `paused: true`, `tvConnected: false`.
  - `applyCommand(state, cmd): { state: SessionState, toTv: object|null }`. Comandos (vindos do celular ou das teclas da TV):
    - `{type:'play', movieId, title, subtitleId, offset, startAt}` → define o filme, `position = startAt`, `paused:false`, `toTv = {type:'load', movieId, subtitleId, offset, startAt}`
    - `{type:'toggle'}` → inverte `paused`, `toTv = {type: paused ? 'pause' : 'resume'}`
    - `{type:'seek', to}` → `position = clamp(to, 0, duration)`, `toTv = {type:'seek', to}`
    - `{type:'seekBy', delta}` → equivale a um `seek` com `position + delta`
    - `{type:'setSubtitle', subtitleId}` → `toTv = {type:'subtitle', subtitleId}`
    - `{type:'setOffset', offset}` → arredonda para múltiplo de 0.5, `toTv = {type:'offset', offset}`
    - `{type:'stop'}` → `movieId:null`, `toTv = {type:'stop'}`
    - sem filme carregado, `toggle/seek/seekBy/setSubtitle/setOffset` não fazem nada (`toTv: null`)
    - tipo desconhecido → estado inalterado, `toTv: null`
  - `applyStatus(state, {position, duration, paused}): SessionState`: o que a TV relata vira a verdade.
  - `withTvConnected(state, connected: boolean): SessionState`
  - `loadCommandFor(state): object|null`: se há filme, devolve o `{type:'load', ..., startAt: state.position}` para retomar uma TV que (re)conectou.

- [x] **Step 1: Escrever os testes que falham**, um por regra acima, incluindo:
```js
test('setOffset arredonda para 0.5', ...)                    // 0.7 → 0.5; -1.3 → -1.5
test('seekBy não passa do fim nem do começo', ...)
test('TV que reconecta recebe load na posição atual', ...)   // play → applyStatus position 1234 → loadCommandFor().startAt === 1234
test('comando sem TV ainda muda o estado', ...)              // tvConnected false, play → state.movieId definido
```
- [x] **Step 2: Rodar** `npm test`. Expected: FAIL.
- [x] **Step 3: Implementar** como funções puras (sem I/O).
- [x] **Step 4: Rodar** `npm test`. Expected: PASS.
- [x] **Step 5: Commit** `feat: estado da sessão`

---

### Task 8: Servidor HTTP + WebSocket

**Files:**
- Create: `src/server/app.js`, `src/server/index.js`
- Test: `tests/app.test.js`

**Interfaces:**
- Consumes: `scanLibrary`, `movieId` (Task 2); `listSubtitles`, `loadCues` (Task 5); `ProgressStore` (Task 6); `session.js` (Task 7).
- Produces: `createApp({ folders, progress: ProgressStore, webRoot: string }): Promise<{ server: http.Server, rescan(): Promise<void> }>`. O chamador faz `server.listen(port)`.

Rotas:
| Rota | Resposta |
|---|---|
| `GET /api/movies` | `[{id, title, progress: Progress\|null}]` (refaz a varredura se a última tiver mais de 30 s) |
| `POST /api/rescan` | 204 |
| `GET /api/movies/:id/subtitles` | `SubtitleOption[]` sem `path` |
| `GET /api/movies/:id/subtitles/:subId/cues` | `Cue[]` (`subId` codificado com `encodeURIComponent`) |
| `GET /media/:id` | vídeo com Range (200 sem Range; 206 com Range; 416 fora do intervalo), `Content-Type` por extensão (mesmo mapa da Task 1), `Accept-Ranges: bytes` |
| `GET /tv`, `/tv/*` | `src/web/tv/` |
| `GET /`, `/*` | `src/web/remote/`; `/shared/*` → `src/web/shared/` |
| id desconhecido ou arquivo sumido | 404 JSON `{error}` sem derrubar o processo |

WebSocket em `/ws` (`ws` com `noServer`, no evento `upgrade`):
- O cliente envia `{type:'hello', role:'tv'|'remote'}`. O servidor mantém um conjunto de TVs e de controles.
- Uma TV entrando → `withTvConnected(true)`. Se `loadCommandFor` não for nulo, envia para ela `{type:'command', command}`.
- Mensagens do celular **e** da TV: `{type:'command', command}` → `applyCommand`; se houver `toTv`, envia para as TVs.
- Mensagens da TV: `{type:'status', position, duration, paused}` → `applyStatus` + `progress.update` (com o `subtitleId`/`offset` atuais) e `flush` no máximo a cada 10 s, ou na hora em pausa/stop.
- `setSubtitle`/`setOffset` também chamam `progress.update` + `flush`.
- Após qualquer mudança: broadcast `{type:'state', state}` para todos.
- Os `play` sem `title` recebem o `title` da biblioteca.

`index.js`: `loadConfig(process.argv[2] ?? 'config.json')`, abre o `ProgressStore`, chama `createApp`, faz `listen` e imprime `TV: http://<ip>:<port>/tv` e `Celular: http://<ip>:<port>/`, com o QR do endereço do celular (`qrcode-terminal`, `{small:true}`).

- [x] **Step 1: Escrever os testes que falham.** Cada teste sobe `createApp` com uma pasta temporária (vídeo de bytes falsos `0..999`, nome `'Ação [2002].mp4'`) e `listen(0)`, e usa `fetch` e o cliente `ws`.
```js
test('lista filmes com progresso', ...)
test('Range devolve 206 com os bytes certos', ...)    // Range: bytes=10-19 → 206, Content-Range 'bytes 10-19/1000', corpo = bytes 10..19
test('Range fora do intervalo → 416', ...)
test('arquivo removido depois da varredura → 404 e servidor segue vivo', ...)
test('cues de legenda da pasta', ...)
test('remote sem TV: state.tvConnected false', ...)
test('TV que conecta depois recebe load do filme pendente', ...)
test('status da TV atualiza o progresso', ...)          // envia status position 600 duration 6000 → GET /api/movies mostra progress.position 600
```
- [x] **Step 2: Rodar** `npm test`. Expected: FAIL.
- [x] **Step 3: Implementar `app.js` e `index.js`.** Para servir estáticos: `fs.createReadStream` com um mapa de MIME (html, js, css). Rejeitar caminhos que, depois de `path.resolve`, saiam de `webRoot`.
- [x] **Step 4: Rodar** `npm test`. Expected: PASS.
- [x] **Step 5: Teste manual:** `cp config.example.json config.json`, ajustar as pastas, `npm start`. Abrir `http://localhost:8080/api/movies`. Expected: JSON com os filmes.
- [x] **Step 6: Commit** `feat: servidor HTTP e WebSocket`

---

### Task 9: Tela da TV

**Files:**
- Create: `src/web/shared/cues.js`, `src/web/tv/index.html`, `src/web/tv/tv.js`, `src/web/tv/tv.css`
- Test: `tests/cues.test.js`

**Interfaces:**
- Consumes: as rotas e mensagens da Task 8; os keyCodes de `docs/spike-results.md` (Task 1).
- Produces (`src/web/shared/cues.js`, ESM sem dependências):
  - `findCue(cues: Cue[], time: number, offset: number): Cue|null`: busca binária em `time - offset`.
  - `formatTime(seconds: number): string`: `'1:02:03'` ou `'2:03'`.

Comportamento da TV (`tv.js`):
- **Tela de lista:** títulos em texto grande, como botões grandes e espaçados. O navegador da TV não entrega setas/OK à página (spike): o usuário move o cursor do navegador com as setas e clica com OK, então cada opção é um alvo de clique grande. Um filme com progresso mostra `"Continuar de 1:12:30"` e `"Começar do início"` como duas opções. Ao abrir, envia `{type:'command', command:{type:'play', movieId, subtitleId, offset, startAt}}`, com a legenda lembrada no progresso ou, senão, a `suggested` da API.
- **Tela de filme:** recebe `load` → `video.src = '/media/'+id`, `currentTime = startAt`, `play()`, busca as cues e tenta tela cheia. A legenda é uma `<div>` sobreposta, atualizada em `timeupdate` e também por um `requestAnimationFrame` limitado a 4 Hz, para ficar fluida. Texto branco com contorno preto, ~4,5vh.
- **Teclas no filme** (ver `docs/spike-results.md`): ▶ ⏸ ⏪ ⏩ já agem sozinhas sobre o `<video>` pelo navegador (só chega `keyup`), então a página **não** as trata: só observa os eventos do vídeo e manda `status`. **Amarelo (`keyCode` 405)** = stop e volta para a lista. **Verde (`keyCode` 404)** abre a lista de legendas (opções + "Sem legenda") como botões grandes, escolhidos com o cursor e OK; verde de novo fecha. Essas ações viram um `command` enviado ao servidor; o efeito vem de volta como mensagem para a TV. Uma linha discreta ao pausar lembra: "Verde: legendas · Amarelo: sair".
- Envia `status` a cada 5 s, em `pause`/`play`/`seeked` e em `ended` (com `position = duration`).
- Reconexão automática do WebSocket a cada 2 s, reenviando `hello`.
- Mostra "Pausado" e `formatTime(posição) / formatTime(duração)` discretamente ao pausar.

- [x] **Step 1: Escrever os testes que falham** para `cues.js`:
```js
test('findCue acha a fala certa', ...)          // cues [{1,2,'a'},{3,4,'b'}], t=3.5 → 'b'; t=2.5 → null
test('findCue aplica atraso', ...)              // t=3.5, offset=+1 → procura 2.5 → null; offset=-0.5 → procura 4.0 → 'b'
test('formatTime', ...)                         // 59 → '0:59'; 3723 → '1:02:03'
```
- [x] **Step 2: Rodar** `npm test`. Expected: FAIL.
- [x] **Step 3: Implementar `cues.js`**, depois `index.html`/`tv.css`/`tv.js` conforme o comportamento acima. JS compatível com o navegador da TV (Tizen ~2020: ES2017; nada de `?.`/`??` nas páginas da TV).
- [x] **Step 4: Rodar** `npm test`. Expected: PASS.
- [x] **Step 5: Verificação manual na TV:** escolher um filme só pelo controle, testar a legenda, pausar, avançar, trocar de legenda, sair. Recarregar a página no meio do filme. Expected: tudo responde rápido e, depois de recarregar, o filme volta na mesma posição.
- [x] **Step 6: Commit** `feat: tela da TV`

---

### Task 10: Controle pelo celular

**Files:**
- Create: `src/web/remote/index.html`, `src/web/remote/remote.js`, `src/web/remote/remote.css`

**Interfaces:**
- Consumes: as rotas e mensagens da Task 8; `findCue`/`formatTime` de `/shared/cues.js`.

Comportamento:
- **Topo:** um aviso "TV não conectada" quando `state.tvConnected === false`.
- **Lista:** campo de busca (filtro sem diferenciar maiúsculas nem acentos) e títulos. Filme com progresso mostra "Continuar de X". Tocar num filme abre uma folha com as opções de legenda (a sugerida/lembrada já marcada, "Sem legenda", e as embutidas com " (embutida)"), mais os botões "Continuar de X" e "Começar do início" (ou só "Assistir").
- **Tocando:** título; botões grandes ⏪10 / ⏯ / 10⏩; uma barra de progresso arrastável (envia `seek` ao soltar) atualizada pelo `state`; o seletor de legenda (`setSubtitle`); o atraso da legenda com `−0,5 s` / valor / `+0,5 s` (`setOffset`); e o botão "Parar" (`stop`).
- Reconexão automática igual à da TV. Botão "Atualizar lista" → `POST /api/rescan` e recarrega.
- Layout para tela de celular, com alvos de toque de no mínimo 48 px.

- [x] **Step 1: Implementar** conforme o comportamento acima.
- [x] **Step 2: Verificação manual** com a TV e o celular juntos: escolher o filme no celular e ver a TV tocar; pausar no controle da TV e ver o celular mostrar pausado; ajustar o atraso +0,5 s e ver a legenda mudar; parar, reabrir e ver "Continuar de …" com a mesma legenda e o mesmo atraso. Desligar a TV antes e ver o aviso "TV não conectada".
- [x] **Step 3: Commit** `feat: controle pelo celular`

---

### Task 11: Instalação no notebook Linux

**Files:**
- Create: `README.md`, `deploy/filmes-tv.service`

- [x] **Step 1: Escrever o `README.md`** (pt-BR): instalar o Node ≥ 20 e o ffmpeg (`sudo apt install nodejs ffmpeg`, com nota sobre o NodeSource se a versão da distro for antiga), `npm install`, criar o `config.json`, `npm start`, liberar o firewall (`sudo ufw allow 8080/tcp` se o `ufw` estiver ativo), como reservar um IP fixo para o notebook no roteador (reserva DHCP pelo MAC; o MAC aparece em `ip link`), salvar `http://<ip>:8080/tv` como favorito na TV, abrir o QR no celular e "adicionar à tela inicial". Também como manter o notebook acordado com a tampa fechada (`HandleLidSwitch=ignore`, opcional).
- [x] **Step 2: Escrever `deploy/filmes-tv.service`** (systemd `--user`: `ExecStart=/usr/bin/env node %h/app-filmes-tv/src/server/index.js %h/app-filmes-tv/config.json`, `Restart=on-failure`, `WantedBy=default.target`), com as instruções no README (`systemctl --user enable --now filmes-tv`, `loginctl enable-linger`).
- [x] **Step 3: Verificação no notebook Linux:** (alterado a pedido do usuário: o app liga pelo ícone "Filmes na TV", não no boot) seguir o README do zero num clone limpo. Expected: depois de reiniciar o notebook, `http://<ip>:8080/tv` abre na TV sem rodar nada manualmente.
- [x] **Step 4: Commit** `docs: instalação no Linux e serviço systemd`
