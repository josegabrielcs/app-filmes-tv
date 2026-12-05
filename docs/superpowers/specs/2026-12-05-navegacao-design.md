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
| Quadro de legendas (1ª tela, com legenda escolhida) | — | mostra a legenda em uso e o atraso; itens "Trocar a legenda", "Acertar o tempo pela fala", "Ajuste fino do tempo" |
| Quadro de legendas (1ª tela) | Vermelho / Verde (ou OK com a seta) | passa o destaque / escolhe: "Trocar" abre a lista; os ajustes fecham o quadro e o filme continua |
| Quadro de legendas (1ª tela) | Amarelo ou ⏹ | cancela: fecha e o filme continua |
| Quadro de legendas (lista; direto, se não há legenda escolhida) | Vermelho | passa o destaque para a próxima legenda (ainda sem aplicar); a lista rola sozinha, título e teclas fixos |
| Quadro de legendas (lista) | Verde (ou OK com a seta) | aplica a legenda destacada e o filme continua |
| Quadro de legendas (lista) | Amarelo ou ⏹ | "Voltar" à 1ª tela, se veio dela; senão cancela |
| Acertar pela fala | Verde | "ouvi agora": a legenda passa a bater com aquela fala (desconta 0,3 s de reação) |
| Acertar pela fala | Vermelho | outra fala (a seguinte boa para sincronizar) |
| Acertar pela fala | Amarelo ou ⏹ | cancela |
| Ajuste fino | Vermelho / Verde | legenda mais tarde / mais cedo, no passo escolhido |
| Ajuste fino | Info | passo: 0,1 → 0,5 → 1 → 5 s |
| Ajuste fino | Amarelo ou ⏹ | pronto |
| Filme | Azul | tela cheia (como antes) |

No filme, ⏪ ▶ ⏸ ⏩ continuam com o navegador, que já age sozinho no vídeo.

## Junto

- **Popup embaixo do cursor:** aberto por clique, o popup se desloca para o botão principal ficar onde o cursor está (OK, OK começa o filme), sem sair da tela. Aberto pelo ▶, fica no centro.
- A grade fica em ordem alfabética (a ideia de pôr o último filme visto primeiro foi testada e descartada pelo usuário); o Info leva até ele. Ao sair de um filme pelas teclas, o destaque volta nele.
- **Um destaque só:** usando as teclas, o destaque do cursor some; mexer o cursor apaga o destaque das teclas.
- Legenda das teclas: bolinha vermelha em "Atualizar lista", bolinhas verde / vermelha / amarela nos botões do popup, e uma linha discreta com ⏪ ⏩, verde e Info no topo da lista.

## Ajuste de 2026-12-05 (quadro de legendas)

Depois de usar, o usuário achou que passar pelas legendas já aplicando cada uma não dava a sensação de escolher. Agora o quadro pausa o filme, o vermelho só move o destaque e o filme só continua quando uma legenda é escolhida (verde ou clique) ou o quadro é cancelado (amarelo). A legenda em uso aparece marcada como "atual". Se o filme voltar a tocar por fora (celular, ▶), o quadro fecha sem trocar.

## Acertar o tempo da legenda (ramificação `legendas-sincronizar`, 2026-12-05)

Principal: **pela fala**. A TV mostra no topo uma fala que vem depois de 1 s de silêncio e tem pelo menos duas palavras (sem "♪" nem "[risos]"); a pessoa aperta o verde quando ouvir o ator dizê-la, e o atraso sai do instante do toque menos 0,3 s de reação. Se a fala já passou, ⏪ volta o filme. O celular faz o mesmo ("Sincronizar pela fala" → "Ouvi agora"), mas quem calcula é a TV, que sabe o tempo exato do vídeo. Secundário: **ajuste fino** com vermelho/verde e passo no Info. No celular: botões −5, −1, −0,5, −0,1, +0,1, +0,5, +1, +5 e Zerar. Precisão de 0,1 s (limite de ±10 min).
