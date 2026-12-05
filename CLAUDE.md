# app-filmes-tv

Player leve para assistir, numa TV Samsung (BE32T-B, Tizen, navegador), os filmes do notebook Linux, com controle pelo celular e pelo controle da TV.

- Converse com o usuário em **português do Brasil**.
- Design aprovado: `docs/superpowers/specs/2026-11-30-player-filmes-tv-design.md`
- Capas de filme (feito em 2026-12-04): design `docs/superpowers/specs/2026-12-04-capas-design.md`, plano `docs/superpowers/plans/2026-12-04-capas.md`.
- Ideias de evolução ainda não decididas: `docs/ideias-futuras.md`.
- Plano de implementação: `docs/superpowers/plans/2026-11-30-player-filmes-tv.md`. Execução **nativa**: implemente as tarefas em ordem nesta sessão, marcando os checkboxes do plano, e peça uma revisão independente do branch inteiro no final.
- Commits terminam com a linha `Co-Authored-By` do Claude.

## Onde paramos (2026-12-04)

- O app roda **neste notebook Linux** (IP 10.0.0.5). A TV é Tizen 5.5, Samsung Browser 3.0 (Chrome 94).
- Player (plano de 2026-11-30) e capas (plano de 2026-12-04) implementados, revisados e testados na TV e no celular pelo usuário.
- Capas: grade (5 colunas na TV, 3 no celular), popup com Assistir/Continuar/Começar do início/Fechar (amarelo fecha), visual "Sala de projeção" (fundo #23282e, texto #f2f4f5, foco #62a0ea, fonte Big Shoulders). Capa do TMDB no **idioma original** do filme; sem achar, capa desenhada. A chave `tmdbKey` está no `config.json` (não versionado; nunca ler nem repetir a chave). Cache em `~/.local/share/filmes-tv/`.
- Na TV, o OK conta como tecla: o destaque azul usa só `:hover`/`:focus-visible` e o foco sai depois de cada clique, senão a borda fica presa.
- Celular com o filme tocando: visual "pôster de fundo" (capa no topo, Parar com bolinha amarela, pausar azul, legenda e atraso num painel por baixo); sem capa, o topo fica compacto com o nome no meio.
- O toggle monta pendrives já plugados mas desmontados (depois de reiniciar o notebook).
- O serviço `systemd --user` `filmes-tv` está instalado mas **não** liga com o notebook (o usuário não quer). Ele liga e desliga pelo ícone "Filmes na TV" (`deploy/filmes-tv-toggle.sh`), criado por `deploy/install-service.sh`. O node vem do nvm.
- Decisões do spike (`docs/spike-results.md`): `.avi` fica fora da lista; setas, OK e Voltar não chegam à página, então a TV usa o cursor do navegador, e no filme o verde abre as legendas e o amarelo sai. O azul liga e desliga a tela cheia (testado: filme iniciado pelo celular não entra em tela cheia sozinho, porque o navegador exige um gesto na TV).
- Os filmes ficam num pendrive montado em `/media/jose/3060-4B33/` (hoje: A Fistful Of Dollars e The Invite).
- Depois de mudar código do servidor: `systemctl --user restart filmes-tv`.
