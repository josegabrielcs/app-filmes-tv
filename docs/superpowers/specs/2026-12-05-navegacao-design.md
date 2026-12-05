# Navegação pelo controle da TV

Aprovado pelo usuário em 2026-12-05. Contexto: segurar as setas para levar o cursor até as capas e os botões é a pior parte do uso. O teste de teclas (`docs/spike-results.md`, 2026-12-04) mostrou o que chega à página: as quatro coloridas, Info e ⏹ (`keydown`), e ⏪ ▶ ⏸ ⏩ (só `keyup`, um toque por vez).

## Teclas

| Onde | Tecla | Faz |
|---|---|---|
| Lista | ⏪ / ⏩ | capa anterior / próxima (destaque azul; a página rola sozinha) |
| Lista | ▶ | abre o popup da capa destacada (sem destaque: destaca a primeira) |
| Lista | Info | destaca o último filme que estava sendo visto |
| Lista | Vermelho | atualiza a lista |
| Lista | Azul | tela cheia (como antes) |
| Popup | ▶ | Assistir, ou Continuar de onde parou |
| Popup | Verde | Começar do início |
| Popup | Amarelo ou ⏹ | fecha |
| Filme | Amarelo ou ⏹ | sai do filme |
| Filme | Info | mostra por alguns segundos o nome, o tempo e quanto falta |
| Filme | Verde / Azul | legendas / tela cheia (como antes) |

No filme, ⏪ ▶ ⏸ ⏩ continuam com o navegador, que já age sozinho no vídeo.

## Junto

- **Popup embaixo do cursor:** aberto por clique, o popup se desloca para o botão principal ficar onde o cursor está (OK, OK começa o filme), sem sair da tela. Aberto pelo ▶, fica no centro.
- **Último filme visto primeiro:** o filme com progresso mais recente vai para o início da grade (TV e celular).
- **Um destaque só:** usando as teclas, o destaque do cursor some; mexer o cursor apaga o destaque das teclas.
- Legenda das teclas: bolinha vermelha em "Atualizar lista", ▶ / bolinha verde / bolinha amarela nos botões do popup, e uma linha discreta com ⏪ ⏩ ▶ Info no topo da lista.
