# app-filmes-tv

Player leve para assistir, numa TV Samsung (BE32T-B, Tizen, navegador), os filmes do notebook Linux, com controle pelo celular e pelo controle da TV.

- Converse com o usuário em **português do Brasil**.
- Design aprovado: `docs/superpowers/specs/2026-11-30-player-filmes-tv-design.md`
- Plano de implementação: `docs/superpowers/plans/2026-11-30-player-filmes-tv.md`. Execução **nativa**: implemente as tarefas em ordem nesta sessão, marcando os checkboxes do plano, e peça uma revisão independente do branch inteiro no final.
- Commits terminam com a linha `Co-Authored-By` do Claude.

## Onde paramos (2026-11-30)

- O desenvolvimento passou do computador Windows para **este notebook Linux**, onde o app vai rodar de verdade.
- **Task 1 (spike) em andamento:** `spike/spike-server.mjs` e `spike/tv-test.html` estão prontos e testados localmente. Falta rodar no notebook (`node spike/spike-server.mjs <pasta-de-filmes>`), abrir na TV e registrar os resultados em `docs/spike-results.md`: formatos que tocam, keyCodes do controle, tela cheia e firewall. Depois aplicar o gate de decisão do plano (Task 1, Step 6).
- Tasks 2 a 11: não iniciadas.
