# Resultados do spike na TV (Task 1)

Medido em 2026-11-30 na TV Samsung BE32T-B.

- Navegador: `Mozilla/5.0 (SMART-TV; Linux; Tizen 5.5) ... SamsungBrowser/3.0 Chrome/94.0.4606.31 TV`
  (Chrome 94: dá para usar ES2020, mas o plano segue com ES2017 por segurança).
- `tizen.tvinputdevice`: **não existe** no navegador (só em apps instalados), então não dá para registrar teclas.

## Formatos

Vídeos de teste gerados com ffmpeg (1280x720, 20 s), mais um filme real.

| Arquivo | Vídeo | Áudio | Toca? |
|---|---|---|---|
| `.mp4` | H.264 | AAC | sim |
| `.mkv` | H.264 | AAC | sim |
| `.mkv` | H.264 | AC3 | sim |
| `.mkv` | HEVC (H.265) | AAC | sim |
| `.avi` | XviD (MPEG-4 Part 2) | MP3 | **não** (`MediaError` código 3, decodificação) |
| `.webm` | VP9 | Opus | sim |
| `.mp4` com acento e colchetes no nome | H.264 | AAC | sim |
| Filme real `.mp4` 1080p (1h40, 1,7 GB) | H.264 High | AAC | sim, inclusive avançar/voltar |

## Teclas do controle

O navegador da TV consome a maior parte das teclas: **as setas movem o cursor do navegador, o OK clica e o Voltar é do navegador**. Nenhum `keydown`, `keyup` ou `popstate` chega à página para elas, nem em tela cheia (do vídeo ou da página).

| Tecla | Chega à página? | `key` | `keyCode` | Observação |
|---|---|---|---|---|
| Setas | não | | | movem o cursor do navegador |
| OK | não | | | clica onde está o cursor |
| Voltar | não | | | nem `popstate` dispara |
| Números | não | | | |
| ▶ (play) | só `keyup` | `XF86AudioPlay` | 415 | o navegador já dá play no `<video>` sozinho |
| ⏸ (pause) | só `keyup` | `XF86AudioPause` | 19 | o navegador já pausa o `<video>` sozinho |
| ⏪ (voltar) | só `keyup` | `XF86AudioRewind` | 412 | o navegador volta ~17 s sozinho |
| ⏩ (avançar) | só `keyup` | `XF86AudioNext` | 417 | o navegador avança ~17 s sozinho |
| Verde | `keydown` + `keyup` | `XF86Green` | 404 | livre para a página usar |
| Amarelo | `keydown` + `keyup` | `XF86Yellow` | 405 | livre para a página usar |
| Azul | `keydown` | | 406 | testado em 2026-12-01: libera a tela cheia (`requestFullscreen`) sem clique |

As teclas de mídia já agem sozinhas sobre o `<video>`. A página **não** deve tratá-las de novo, porque ação dupla desfaz a do navegador. Basta observar os eventos `play`/`pause`/`seeking` do vídeo e mandar o `status`. O vermelho não foi testado (deve ser 403).

## Tela cheia

- `video.requestFullscreen()`: funciona.
- `document.documentElement.requestFullscreen()`: funciona (necessário para desenhar a legenda por cima do vídeo).

## Firewall

O celular (Android, Chrome) abriu `http://10.0.0.5:8080` e tocou vídeo. A TV também. O `ufw` está ativo, mas não bloqueou a porta 8080.

## Gate de decisão (Task 1, Step 6)

- `.mkv` toca: **nada de remux**, o escopo segue como está.
- `.avi` (XviD) não toca: o usuário decidiu **esconder os `.avi` da lista**.
- Voltar/setas/OK não chegam à página: o usuário escolheu **cursor do navegador + teclas coloridas**. Lista com botões grandes clicáveis; no filme, ▶ ⏸ ⏪ ⏩ ficam com o navegador, verde abre as legendas e amarelo sai do filme. Task 9 ajustada.

## Teste de teclas na lista, sem vídeo (2026-12-04)

Página de teste sem `<video>`, controle antigo da TV. Ordem apertada: vermelho, verde, amarelo, azul, ⏪, ▶, ⏸, ⏩, Info, Stop.

| Tecla | Chega à página? | `key` | `keyCode` |
|---|---|---|---|
| Vermelho | `keydown` + `keyup` | `XF86Red` | 403 |
| Verde | `keydown` + `keyup` | `XF86Green` | 404 |
| Amarelo | `keydown` + `keyup` | `XF86Yellow` | 405 |
| Azul | `keydown` + `keyup` | `XF86Blue` | 406 |
| ⏪ | só `keyup` | `XF86AudioRewind` | 412 |
| ▶ | só `keyup` | `XF86AudioPlay` | 415 |
| ⏸ | só `keyup` | `XF86AudioPause` | 19 |
| ⏩ | só `keyup` | `XF86AudioNext` | 417 |
| Info | `keydown` + `keyup` | `XF86Info` | 457 |
| ⏹ Stop | `keydown` + `keyup` | `XF86AudioStop` | 413 |

- As teclas de mídia chegam só no `keyup`: cada toque conta uma vez, e segurar não repete.
- O controle não tem CH+/CH−; números, setas, OK e Voltar continuam com o navegador (teste de 2026-11-30).
- Houve dois pares `blur`/`focus` entre o ⏩ e o Info (alguma tecla abriu algo do navegador por cima); a página voltou a receber teclas depois.
