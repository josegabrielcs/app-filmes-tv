# Player de filmes para a TV — Design

Data: 2026-11-30
Status: aprovado (2026-11-30)

## Intenção e o porquê

O usuário tem filmes baixados no notebook (Windows) e às vezes num pendrive. Hoje não consegue assistir de forma confortável na TV:

- **Notebook → TV:** não tem cabo HDMI e, mesmo que tivesse, não daria para pausar da cama.
- **Pendrive → TV:** o player da TV tem menus lentos e travados, e as legendas são problemáticas. O arquivo `.srt` precisa ter exatamente o mesmo nome do filme.

O objetivo é **assistir da cama aos filmes do notebook/pendrive, com legenda, controlando pelo celular ou pelo controle da TV, através de algo leve**. O usuário quer construir a própria solução, porque os apps prontos (ex.: Plex) ficam lentos nessa TV. O que trava são os **menus e a navegação**. A reprodução do vídeo em si roda bem na TV (alguns arquivos engasgam um pouco, mas isso não incomoda).

## Contexto e restrições

- **TV:** Samsung BE32T-B (linha "Business TV", Tizen, provavelmente modelo 2020; o ano não foi confirmado). Tem Wi-Fi, menu de apps e navegador. Não há nenhum aparelho ligado a ela.
- **Notebook:** **Linux**. Guarda os filmes. O servidor roda nele, e o pendrive aparece montado em `/media/<usuário>/...` (ou similar, dependendo da distro). O pendrive é plugado **no notebook**; a TV não lê o pendrive nesta solução.
- **Celular:** usado como controle remoto, pelo navegador e sem instalar nada.
- Tudo funciona **na rede Wi-Fi de casa**, sem internet e sem contas.
- O notebook precisa estar ligado e acordado enquanto o filme toca.

## Objetivos

1. Listar os filmes de pastas configuradas no notebook (incluindo o pendrive quando plugado) e tocá-los na TV.
2. Tela da TV **mínima e rápida**: sem capas, sinopses, animações ou carregamentos pesados.
3. Controle pelo **celular**: escolher o filme, escolher a legenda, play/pause, avançar/voltar e uma barra de progresso.
4. Controle pelo **controle da TV**: pelo menos play/pause e avançar/voltar durante o filme, mais uma lista simples navegável pelas setas e pelo OK para escolher o filme (decisão minha, ver abaixo).
5. **Legendas:**
   - Arquivos de legenda **na mesma pasta do filme, com qualquer nome**. O app lista todos e sugere automaticamente o mais provável (pelo nome mais parecido ou pelo único da pasta).
   - Legendas **embutidas** no arquivo de vídeo (ex.: faixas de texto dentro de `.mkv`) também aparecem como opção.
   - Acentuação correta: legendas em português costumam estar em Windows-1252/Latin-1 e não em UTF-8, e o app precisa detectar isso.
6. **Lembrar onde o filme parou:** o servidor guarda a posição de cada filme. Ao escolher um filme já começado (pela TV ou pelo celular), aparece "Continuar de 1:12:30" ou "Começar do início". Perto do fim (ex.: depois de 95% ou nos créditos), o filme conta como assistido e a posição é apagada. A legenda escolhida e o atraso ajustado também são lembrados por filme (decisão minha).
7. Projetado para **evoluir para um app Tizen instalado na TV** (caminho B) reaproveitando quase tudo.

## Não-objetivos (primeira versão)

- Converter ou transcodificar vídeo. A TV toca o arquivo original.
- Capas, sinopses e metadados da internet.
- Contas, senhas e acesso fora de casa.
- Várias TVs ao mesmo tempo.
- Legendas embutidas **em formato de imagem** (PGS/VobSub, comuns em rips de Blu-ray). Só entram as de texto.
- Escolher faixa de áudio. O usuário sempre usa o áudio padrão do arquivo, então a TV toca a faixa padrão.

## Anti-objetivos (seria fracasso mesmo funcionando)

- A tela da TV ficar lenta ou travada como os apps prontos.
- Exigir que o `.srt` tenha o mesmo nome do filme.
- Legenda com acentos quebrados (`Ã©` no lugar de `é`).
- Ter que configurar coisas toda vez que for assistir.

## Abordagens consideradas

| | Como funciona | Prós | Contras |
|---|---|---|---|
| **A) Página no navegador da TV** | O notebook serve uma página mínima, a TV abre pelo favorito e o celular abre outra página como controle. | Nada para instalar na TV/celular; rápido para testar e evoluir. | O navegador da TV demora para abrir; talvez as teclas de mídia do controle não cheguem à página. |
| **B) App Tizen instalado na TV** | Mesma ideia, mas a tela da TV é um app na lista de apps. | Abre direto; acesso completo aos botões do controle. | Exige modo desenvolvedor (que a linha Business talvez bloqueie) e certificado que precisa ser renovado; mais trabalho. |
| **C) Enviar para o player da TV (DLNA)** | O notebook manda o vídeo para o player nativo. | Nenhuma tela nossa; o mais leve. | Depende do suporte da TV; pouco controle; legendas `.srt` costumam falhar. |

**Escolha do usuário:** construir **A agora** para validar na prática, **evoluindo para B** depois. O C foi descartado porque as legendas são essenciais.

**Por que A evolui bem para B:** apps Tizen são feitos em HTML/JS. A tela da TV do caminho A vira o app do caminho B praticamente sem reescrita. O servidor do notebook e o controle do celular não mudam.

## Como funciona (decidido)

Três partes:

### 1. Servidor no notebook (Node.js)
- Varre as pastas configuradas e lista os vídeos (`.mp4`, `.mkv`, `.m4v`, `.webm`, `.mov`; o `.avi` ficou de fora porque não toca na TV, ver `docs/spike-results.md`).
- Serve o vídeo por HTTP com suporte a **Range** (necessário para avançar/voltar).
- Para cada filme, lista as legendas da mesma pasta (`.srt`, `.vtt`, e possivelmente `.ass`/`.ssa`) e as faixas de legenda de texto embutidas (via `ffprobe`/`ffmpeg`).
- Converte a legenda escolhida para um formato único (WebVTT ou JSON de falas) em UTF-8, detectando a codificação original.
- Guarda o progresso de cada filme (posição, legenda escolhida, atraso) num arquivo local simples (ex.: JSON), salvando periodicamente durante a reprodução e ao pausar/sair.
- Mantém o "estado da sessão" (o que está tocando, se está pausado, a posição atual e a legenda) e repassa os comandos entre celular e TV em tempo real (WebSocket).
- O pendrive aparece ao ser plugado, com nova varredura ao abrir a lista ou por um botão "atualizar".

### 2. Tela da TV (página leve)
- Estado inicial: uma lista simples de filmes em texto, navegável pelas setas e pelo OK.
- Ao tocar: vídeo em tela cheia com a legenda sugerida já aplicada, e **legenda desenhada pela própria página** (sobreposição), sem depender do suporte de legendas do navegador da TV. Assim o tamanho, a posição e o comportamento ficam previsíveis e iguais no caminho B.
- Obedece aos comandos vindos do celular e reporta sua posição/estado ao servidor.
- Teclas do controle: OK = play/pause; setas esquerda/direita = voltar/avançar alguns segundos; voltar = sair do filme para a lista. As teclas de mídia (▶ ⏸) entram se a página as receber.
- Tudo em HTML/CSS/JS simples, sem framework pesado, para ser leve no navegador da TV.

### 3. Controle no celular (página)
- Lista de filmes com busca por nome.
- Ao escolher: seleção de legenda (com a sugerida já marcada, opção "sem legenda" e as embutidas).
- Controles: play/pause, ±10 s, barra de progresso arrastável.
- Ajuste de **atraso da legenda** (±0,5 s), comum em legenda baixada. É decisão minha, ver abaixo.

## Decisões tomadas por mim (o usuário pode corrigir)

- Node.js no notebook Linux (instalação única via gerenciador de pacotes) e `ffmpeg`/`ffprobe` para ler as legendas embutidas.
- Lista navegável na TV além do celular, interpretando "quero usar os dois" como "dá para assistir só com o controle da TV também".
- Legenda renderizada pela própria página em vez do recurso nativo do navegador.
- Ajuste de atraso de legenda incluído na primeira versão.
- As pastas de filmes ficam num arquivo de configuração simples no notebook.
- **Endereço fixo:** ao iniciar, o servidor mostra no notebook o endereço (e um QR code para o celular). O plano inclui um passo guiado para reservar um IP fixo do notebook no roteador (reserva DHCP), assim o favorito da TV não quebra. Se o roteador não permitir, o fallback é o QR/endereço exibido. Isso é ainda mais importante para o caminho B.
- **Legenda só com o controle da TV:** ao escolher um filme pela TV, a legenda sugerida é aplicada automaticamente. Durante o filme, uma tecla abre uma listinha simples de legendas (incluindo "sem legenda"). O ajuste de atraso fica só no celular.
- **Quem constrói:** o Claude escreve o código, explicando as etapas de instalação (Node, ffmpeg, firewall) passo a passo para o usuário. O desenvolvimento pode acontecer em outra máquina (a atual é Windows), mas o código precisa rodar no notebook Linux. Nada de dependências exclusivas de Windows.
- **Iniciar o servidor:** por um comando simples. Opcionalmente, como serviço `systemd` de usuário para subir junto com o notebook.

## Riscos a verificar logo no início

Estes pontos devem ser testados **antes** de construir o resto, como primeira etapa do plano:

1. Quais formatos o navegador da TV toca (`.mp4` H.264 é quase certo; `.mkv` e `.avi` são incertos). Se o `.mkv` não tocar, isso vira uma decisão do usuário: aceitar a limitação ou trazer o remux/transcodificação para o escopo.
2. Quais teclas do controle chegam à página (setas/OK/voltar/mídia).
3. Se o vídeo entra em tela cheia de verdade no navegador da TV.
4. Se o firewall do Linux (ex.: `ufw`, se ativo) libera o acesso da TV e do celular ao notebook.

## Deixado para quem for construir

- Estrutura de pastas do código, bibliotecas específicas e protocolo exato das mensagens.
- Regra exata de "legenda mais provável".
- Visual das páginas (desde que mínimo e legível de longe na TV).
- Como iniciar o servidor no notebook (atalho, script, iniciar com o Windows).
