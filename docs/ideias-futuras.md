# Ideias para o futuro

Registro da conversa de 2026-12-04 sobre evoluções do app. **Nada aqui está decidido**: é material para escolher depois.

## O problema principal: assistir sem o notebook

Hoje o app depende do notebook ligado na mesma rede da TV. O usuário quer poder assistir em **qualquer TV** sem o notebook, de forma rápida e **sem instalar nada na TV**.

Fatos que limitam as opções:

- O player nativo da TV (Fonte → USB) está fora: a interface dele é travada, e foi por isso que o app foi criado.
- A TV não compartilha pela rede o pendrive espetado nela, e a página aberta no navegador da TV não consegue ler o USB. Por isso "pendrive na TV + servidor no celular" não funciona pelo navegador.
- Um app instalado na TV (Tizen) leria o USB, mas foi **descartado**: teria que ser instalado em cada TV nova. Além disso, a BE32T-B é "Business TV" e talvez nem aceite o modo de desenvolvedor.

### Opção preferida: o celular no lugar do notebook

- O pendrive vai no **celular** (adaptador OTG), que roda o mesmo servidor Node.js pelo app **Termux** (Android).
- Na TV nada muda: abre o navegador e digita o endereço. O controle pelo celular, as legendas e o "continuar de onde parou" continuam iguais.
- **Hotspot do celular:** a TV se conecta ao Wi-Fi do próprio celular. Funciona em qualquer lugar, mesmo sem a senha do Wi-Fi da casa, sem internet ou em redes que bloqueiam a comunicação entre aparelhos. O vídeo não gasta dados móveis.
- O mesmo código continua servindo o notebook.
- Cuidados: o celular trabalha durante o filme e deve ficar carregando. TVs de outras marcas podem não tocar algum formato ou ignorar os botões coloridos (o celular cobre o controle).
- Pendências antes do design: confirmar que o celular é Android (modelo e versão) e fazer um *spike* do Termux lendo o pendrive OTG e servindo vídeo para a TV.

### Outras opções consideradas

- **Aparelho fixo como servidor** (Raspberry Pi ou TV box Android) com o pendrive espetado: tudo igual ao de hoje, mas exige comprar e configurar o aparelho, e ele fica preso a uma TV.
- **Botão "Preparar pendrive para a TV"**: copiar a legenda escolhida para o lado do vídeo, com o mesmo nome e em UTF-8, para o player nativo achá-la. Barato, mas perdeu o sentido porque o player nativo é travado.

## Outras evoluções levantadas

| Ideia | Esforço | Observação |
|---|---|---|
| Capas e sinopses (TMDB) | baixo a médio | **Feito em 2026-12-04** (capas, ano e duração; sem sinopse, por escolha). |
| Seções "Continuar assistindo" e "Assistidos" | baixo | Usa a posição que o app já guarda. Em 2026-12-05 o usuário guardou a ideia para o celular: uma faixa "Continuar assistindo" que rola para o lado, no topo da grade, com os filmes começados e a barra de progresso (opção A do quadro "Tela inicial do celular — opções de design"). A grade continua em ordem alfabética embaixo. |
| Ligar sozinho ao conectar o pendrive | baixo | Hoje liga pelo ícone. |
| Séries: temporadas e "próximo episódio" | médio | Só vale se forem assistidas séries. |
| Enviar filmes pelo celular | médio | Para o pendrive ou para uma pasta do notebook. |
| Escolher a faixa de áudio | médio | Precisa de teste no navegador da TV. Guardada de novo em 2026-12-05: para filmes com mais de um idioma (dublado e original), trocar o áudio no mesmo painel da legenda, na TV e no celular. Primeiro um teste para ver se o navegador da TV deixa trocar a faixa. |
| Converter na hora o que a TV não toca (`.avi` etc.) | alto | ffmpeg, pesa no processador. |
| Legendas em imagem (PGS) | alto | Exige converter a imagem em texto ou desenhar por cima do vídeo. |
| Ler antes as legendas embutidas (MKV) | baixo | **Feito em 2026-12-05.** Ao achar um MKV novo, ler as legendas em segundo plano (um filme por vez, sem filme tocando): na hora de assistir, aparecem na hora. Conversa de 2026-12-05. |
| Legendas embutidas "como o VLC" | alto | **Resolvido de outro jeito em 2026-12-05:** o índice do MKV aponta cada fala, e o servidor lê só elas (segundos). |
| Pulos de 10 s sem travar | médio | Em 2026-12-05 o usuário sentiu travadas (como um pause) ao pular com ⏪⏩ do controle no La bola negra: x265 com imagem completa só a cada 10 s, a TV decodifica até 10 s a cada pulo. Ideia: o servidor manda as posições das imagens completas (Cues do MKV) e o pulo cai numa delas. Esperando o usuário ver se continua acontecendo. Dúvida: as teclas ⏪⏩ no filme são do navegador. Guardada de novo em 2026-12-05 (vale também para os botões de 10 s do celular). |
| Funcionar com a tampa fechada | baixo | Conversa de 2026-12-06: hoje o XFCE suspende o notebook ao fechar a tampa na bateria (`lid-action-on-battery` = 1); na tomada não há valor gravado (vale o padrão do XFCE, a confirmar fechando a tampa com um filme tocando). Suspenso, o servidor para e o filme trava. Ideia preferida: o ícone "Filmes na TV" troca a ação da tampa para "desligar a tela" ao ligar o app e devolve a anterior ao desligar (`xfconf-query -c xfce4-power-manager`, em `deploy/filmes-tv-toggle.sh`). A outra opção, mudar de vez nas configurações de energia, vale também fora do app. Para discutir depois. |
| (ideia original) Legendas "como o VLC" | alto | Tirar as falas dos mesmos pedaços do MKV que o notebook já manda para a TV, sem ler o arquivo de novo. Exige ler o formato MKV no servidor. |

## Escolher melhor a tela de cada TV (guardada em 2026-12-19)

**Como é hoje:** o navegador escolhe sozinho ao abrir a página. Se conhece `<script type="module">`, recebe a página original; se não, a versão convertida (`tv.legacy.js` e `legacy.css`). Dentro da convertida, sem `flex` sem prefixo, o `<html>` ganha a classe `antiga` (a página inteira rola e as dicas de teclas somem).

**O problema:** a escolha adivinha uma coisa a partir de outra. Não ter `flex` não diz se as teclas coloridas chegam à página, nem como ela deve rolar. E uma TV com módulos, mas sem algum recurso que a página usa, recebe a original e pode falhar sem aviso.

**Caminhos possíveis** (dá para combinar):

1. **Separar as decisões:** uma marca para cada coisa (teclas, rolagem, visual), em vez de uma só, `antiga`.
2. **Teclas pelo uso:** começar sem as dicas e mostrá-las quando a primeira tecla colorida chegar, guardando isso na TV.
3. **Testar os recursos que a página usa**, e não só módulos, para decidir entre a original e a convertida.
4. **Escolha manual:** uma opção na TV ("a tela está estranha?") para trocar de versão, guardada naquela TV.
5. **Perfil por TV no servidor:** reconhecer a TV pelo navegador (user agent) e guardar o que funciona nela, a partir do `/tv/diag.html`. É o mais completo e o que dá mais manutenção.

Sugestão do Claude para começar: 1 e 2, que resolvem o ponto fraco já conhecido com pouco esforço. A 4 serviria de saída para TVs desconhecidas.

## Notas de rede (dúvidas já respondidas)

- O IP é dado pelo roteador, não pela TV. Na mesma casa ele quase nunca muda. Se mudar, a notificação do ícone mostra o atual, pois ela lê o IP na hora.
- Para fixar o IP, o melhor é a reserva de DHCP no roteador (`10.0.0.1`). A outra forma é IP manual só na conexão LB16 pelo `nmcli`. Nenhuma das duas foi aplicada.
