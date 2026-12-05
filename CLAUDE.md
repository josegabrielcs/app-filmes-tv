# app-filmes-tv

Player leve para assistir, numa TV Samsung (BE32T-B, Tizen, navegador), os filmes do notebook Linux, com controle pelo celular e pelo controle da TV.

- Converse com o usuário em **português do Brasil**.
- Design aprovado: `docs/superpowers/specs/2026-11-30-player-filmes-tv-design.md`
- Capas de filme (feito em 2026-12-04): design `docs/superpowers/specs/2026-12-04-capas-design.md`, plano `docs/superpowers/plans/2026-12-04-capas.md`.
- Navegação pelo controle (feito em 2026-12-05): `docs/superpowers/specs/2026-12-05-navegacao-design.md` (mapa das teclas).
- Ideias de evolução ainda não decididas: `docs/ideias-futuras.md`.
- Plano de implementação: `docs/superpowers/plans/2026-11-30-player-filmes-tv.md`. Execução **nativa**: implemente as tarefas em ordem nesta sessão, marcando os checkboxes do plano, e peça uma revisão independente do branch inteiro no final.
- Commits terminam com a linha `Co-Authored-By` do Claude.

## Onde paramos (2026-12-05)

- O app roda **neste notebook Linux** (IP 10.0.0.5). A TV é Tizen 5.5, Samsung Browser 3.0 (Chrome 94).
- Player (plano de 2026-11-30) e capas (plano de 2026-12-04) implementados, revisados e testados na TV e no celular pelo usuário.
- Capas: grade (5 colunas na TV, 3 no celular), popup com Assistir/Continuar/Começar do início/Fechar (amarelo fecha), visual "Sala de projeção" (fundo #23282e, texto #f2f4f5, foco #62a0ea, fonte Big Shoulders). Capa do TMDB no **idioma original** do filme; sem achar, capa desenhada. A chave `tmdbKey` está no `config.json` (não versionado; nunca ler nem repetir a chave). Cache em `~/.local/share/filmes-tv/`.
- Na TV, o OK conta como tecla: o destaque azul usa só `:hover`/`:focus-visible` e o foco sai depois de cada clique, senão a borda fica presa.
- Celular com o filme tocando: visual "pôster de fundo" (capa no topo, Parar com bolinha amarela, pausar azul, legenda e atraso num painel por baixo); sem capa, o topo fica compacto com o nome no meio.
- Teclas que chegam à página (teste de 2026-12-04): as 4 coloridas, Info e ⏹ (keydown); ⏪ ▶ ⏸ ⏩ só no keyup (um toque por vez; no filme ficam com o navegador). Mapa: lista ⏪⏩ andam, verde/▶ abre, vermelho atualiza, Info vai ao último visto; popup verde assiste/continua, vermelho começa do início, amarelo/⏹ fecha; filme verde play/pause, vermelho abre o quadro de legendas, amarelo/⏹ sai, Info mostra o tempo. Grade em ordem alfabética (o usuário não quis o último visto primeiro).
- Filme na TV: sem controles nativos do vídeo; pausado aparece a faixa de baixo (nome, barra clicável, tempo, teclas); a página esconde a seta 3 s depois de parada com o filme rodando.
- O toggle monta pendrives já plugados mas desmontados (depois de reiniciar o notebook).
- O serviço `systemd --user` `filmes-tv` está instalado mas **não** liga com o notebook (o usuário não quer). Ele liga e desliga pelo ícone "Filmes na TV" (`deploy/filmes-tv-toggle.sh`), criado por `deploy/install-service.sh`. O node vem do nvm.
- Decisões do spike (`docs/spike-results.md`): `.avi` fica fora da lista; setas, OK e Voltar não chegam à página, então a TV usa o cursor do navegador, e no filme o amarelo sai (o mapa atual das teclas está acima). O azul liga e desliga a tela cheia (testado: filme iniciado pelo celular não entra em tela cheia sozinho, porque o navegador exige um gesto na TV).
- Os filmes ficam num pendrive montado em `/media/jose/3060-4B33/` (hoje também MKVs com legendas embutidas: La bola negra, Primetime).
- Legendas embutidas (MKV): primeiro a leitura rápida (`subtitles/mkv.js`): o índice (Cues) dos MKVs aponta cada fala, então o servidor pula direto para elas (4 a 8 s no pendrive USB 2, que o usuário usa de propósito nos testes). Sem índice ou com algo inesperado, cai no ffmpeg, que lê o arquivo inteiro (1 a 3 min). No ffmpeg, todas as faixas saem numa leitura só, aos poucos, guardadas em `~/.local/share/filmes-tv/legendas/`; a extração começa sozinha quando o app acha um filme novo (leitura antecipada, `subtitles/prefetch.js`: um por vez, só sem filme aberto na TV; um filme aberto corta a leitura de outro, que recomeça depois) e também quando a lista de legendas é pedida (popup). A TV pede de novo a cada 3 s enquanto vier pela metade e mostra "Carregando a legenda…" na parte ainda não lida. Faixas que acabam muito antes das outras são "(poucas falas)".
- Quadro de legendas na TV (em dois passos, opção D do desenho de 2026-12-05): o vermelho pausa e abre. Com legenda escolhida, abre curto (legenda em uso e atraso; Trocar a legenda, Acertar pela fala, Ajuste fino); sem legenda, abre direto na lista. Vermelho move o destaque, verde escolhe, amarelo volta/cancela. Só a lista rola; título e teclas ficam fixos.
- Acertar o tempo da legenda (ramificação `legendas-sincronizar`, testada pelo usuário e juntada ao `main` em 2026-12-05): acertar o tempo da legenda pela fala (principal) e ajuste fino, na TV e no celular; atraso em décimos (±600 s); toques de ajuste usam `nudgeOffset` (o servidor soma). Cada legenda de cada filme guarda o seu atraso (`offsets` no progresso; trocar de legenda traz o dela); a 1ª tela do quadro tem "Zerar o atraso" quando há atraso. Desconto de reação 0,3 s (`SYNC_REACTION` em `shared/cues.js`), a calibrar. Lista da TV: título e teclas fixos no alto; ⏩ no último volta ao primeiro.
- Endereço (2026-12-05): ao ligar, a notificação tem o botão "Ver endereço" (opcional; o usuário não quer a página abrindo sozinha), que abre `/endereco.html` (endereço grande para a TV e QR do controle); o ícone "Endereço para a TV" (`deploy/filmes-tv-endereco.sh`) abre de novo; no celular, o botão de TV ao lado da busca mostra o mesmo. API `/api/address` e `/api/address/qr.svg` (`src/server/address.js`, QR do `qrcode-terminal`).
- Depois de mudar código do servidor: `systemctl --user restart filmes-tv`.
