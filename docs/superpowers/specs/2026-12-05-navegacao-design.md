# Navegação pelo controle da TV

Aprovado pelo usuário em 2026-12-05 e ajustado depois do primeiro teste na TV. Contexto: segurar as setas para levar o cursor até as capas e os botões é a pior parte do uso. O teste de teclas (`docs/spike-results.md`, 2026-12-04) mostrou o que chega à página: as quatro coloridas, Info e ⏹ (`keydown`), e ⏪ ▶ ⏸ ⏩ (só `keyup`, um toque por vez).

## Teclas

| Onde | Tecla | Faz |
|---|---|---|
| Lista | ⏪ / ⏩ | capa anterior / próxima (destaque azul; a página rola sozinha) |
| Lista | Verde ou ▶ | abre o popup da capa destacada (sem destaque: destaca a primeira) |
| Lista | Info | destaca o último filme que estava sendo visto |
| Lista | Vermelho | atualiza a lista |
| Lista | Azul | tela cheia (como antes) |
| Popup | Verde ou ▶ | Assistir, ou Continuar de onde parou |
| Popup | Vermelho | Começar do início |
| Popup | Amarelo ou ⏹ | fecha |
| Filme | Amarelo ou ⏹ | sai do filme |
| Filme | Info | mostra por alguns segundos o nome, o tempo e quanto falta |
| Filme | Verde | toca / pausa |
| Filme | Vermelho | pausa e abre o quadro de legendas |
| Quadro de legendas | Vermelho | passa o destaque para a próxima legenda (ainda sem aplicar) |
| Quadro de legendas | Verde (ou clique numa legenda) | aplica a legenda destacada e o filme continua |
| Quadro de legendas | Amarelo ou ⏹ | cancela: fecha sem trocar e o filme continua |
| Filme | Azul | tela cheia (como antes) |

No filme, ⏪ ▶ ⏸ ⏩ continuam com o navegador, que já age sozinho no vídeo.

## Junto

- **Popup embaixo do cursor:** aberto por clique, o popup se desloca para o botão principal ficar onde o cursor está (OK, OK começa o filme), sem sair da tela. Aberto pelo ▶, fica no centro.
- A grade fica em ordem alfabética (a ideia de pôr o último filme visto primeiro foi testada e descartada pelo usuário); o Info leva até ele. Ao sair de um filme pelas teclas, o destaque volta nele.
- **Um destaque só:** usando as teclas, o destaque do cursor some; mexer o cursor apaga o destaque das teclas.
- Legenda das teclas: bolinha vermelha em "Atualizar lista", bolinhas verde / vermelha / amarela nos botões do popup, e uma linha discreta com ⏪ ⏩, verde e Info no topo da lista.

## Ajuste de 2026-12-05 (quadro de legendas)

Depois de usar, o usuário achou que passar pelas legendas já aplicando cada uma não dava a sensação de escolher. Agora o quadro pausa o filme, o vermelho só move o destaque e o filme só continua quando uma legenda é escolhida (verde ou clique) ou o quadro é cancelado (amarelo). A legenda em uso aparece marcada como "atual". Se o filme voltar a tocar por fora (celular, ▶), o quadro fecha sem trocar.
