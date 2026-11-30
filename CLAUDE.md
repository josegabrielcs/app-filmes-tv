# app-filmes-tv

Player leve para assistir, numa TV Samsung (BE32T-B, Tizen, navegador), os filmes do notebook Linux, com controle pelo celular e pelo controle da TV.

- Converse com o usuário em **português do Brasil**.
- Design aprovado: `docs/superpowers/specs/2026-11-30-player-filmes-tv-design.md`
- Plano de implementação: `docs/superpowers/plans/2026-11-30-player-filmes-tv.md`. Execução **nativa**: implemente as tarefas em ordem nesta sessão, marcando os checkboxes do plano, e peça uma revisão independente do branch inteiro no final.
- Commits terminam com a linha `Co-Authored-By` do Claude.

## Onde paramos (2026-11-30)

- O app roda **neste notebook Linux** (IP 10.0.0.5). A TV é Tizen 5.5, Samsung Browser 3.0 (Chrome 94).
- **Task 1 (spike) concluída:** resultados em `docs/spike-results.md`. O `.avi` não toca e fica escondido da lista. Setas, OK e Voltar não chegam à página, então a TV usa o cursor do navegador com botões grandes, e no filme o verde abre as legendas e o amarelo sai. A Task 9 já foi ajustada no plano.
- Filme real para teste: `~/Desktop/filmes/A Fistful Of Dollars (1964) [BluRay] [1080p] [YTS.AM]/` (mp4 + srt).
- Próximo: Task 2.
