# app-filmes-tv

Player leve para assistir, numa TV Samsung (BE32T-B, Tizen, navegador), os filmes do notebook Linux, com controle pelo celular e pelo controle da TV.

- Converse com o usuário em **português do Brasil**.
- Design aprovado: `docs/superpowers/specs/2026-11-30-player-filmes-tv-design.md`
- **Em andamento (branch `capas`):** capas de filme. Design `docs/superpowers/specs/2026-12-04-capas-design.md`, plano `docs/superpowers/plans/2026-12-04-capas.md` (execução nativa, marcando os checkboxes; revisão independente do branch no final).
- Ideias de evolução ainda não decididas: `docs/ideias-futuras.md`.
- Plano de implementação: `docs/superpowers/plans/2026-11-30-player-filmes-tv.md`. Execução **nativa**: implemente as tarefas em ordem nesta sessão, marcando os checkboxes do plano, e peça uma revisão independente do branch inteiro no final.
- Commits terminam com a linha `Co-Authored-By` do Claude.

## Onde paramos (2026-11-30)

- O app roda **neste notebook Linux** (IP 10.0.0.5). A TV é Tizen 5.5, Samsung Browser 3.0 (Chrome 94).
- Tasks 1 a 11 implementadas, revisadas e testadas na TV e no celular pelo usuário (tudo funcionou).
- O serviço `systemd --user` `filmes-tv` está instalado mas **não** liga com o notebook (o usuário não quer). Ele liga e desliga pelo ícone "Filmes na TV" (`deploy/filmes-tv-toggle.sh`), criado por `deploy/install-service.sh`. O node vem do nvm.
- Decisões do spike (`docs/spike-results.md`): `.avi` fica fora da lista; setas, OK e Voltar não chegam à página, então a TV usa o cursor do navegador, e no filme o verde abre as legendas e o amarelo sai. O azul liga e desliga a tela cheia (testado: filme iniciado pelo celular não entra em tela cheia sozinho, porque o navegador exige um gesto na TV).
- Os filmes ficam num pendrive montado em `/media/jose/3060-4B33/` (A Fistful Of Dollars, The Mandalorian And Grogu, The Invite). O Mandalorian tem a legenda forçada com o nome do filme e as completas em `Subs/`.
- Depois de mudar código do servidor: `systemctl --user restart filmes-tv`.
