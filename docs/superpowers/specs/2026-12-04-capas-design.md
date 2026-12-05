# Capas de filme: design

**Data:** 2026-12-04 · **Status:** aprovado pelo usuário em 2026-12-04

## Objetivo

Trocar a lista de nomes da TV e do celular por uma **grade de capas**, com o nome, o ano e a duração de cada filme, sem deixar o app mais pesado. As capas vêm do TMDB e o visual segue a direção "Cinema de rua · Sala de projeção", escolhida nos protótipos.

Protótipo de referência (visual final): https://claude.ai/artifact/JAVioRib3zk9N2A5q5hAv8, opção "1. Nos botões".

## Decisões tomadas com o usuário

- **Só grade de capas**; a lista em linhas foi descartada.
- **Sem sinopse e sem gênero.** Cada filme mostra apenas capa, nome, ano e duração.
- **Nome mostrado = nome do arquivo limpo** (ex.: `A.Fistful.Of.Dollars.1964.1080p.BluRay.x264-[YTS.AM].mp4` → "A Fistful Of Dollars"), não o título do TMDB.
- **Popup ao clicar na capa.** Passar o cursor só acende o foco; nada muda ao passar por cima de outras capas (no navegador da TV o cursor atravessa a grade).
- **Filme não achado ou achado errado:** mostra uma **capa desenhada** com o nome. Não há tela de correção; para corrigir, o usuário renomeia o arquivo incluindo o ano.
- **Celular** ganha a mesma grade (3 colunas) e o mesmo popup, que sobe de baixo.
- **Nova identidade visual só na tela de escolher filme** (TV e celular). A tela do filme tocando e o controle do filme no celular não mudam.
- **Atalhos dentro dos botões:** o botão "Tela cheia" do cabeçalho leva a bolinha azul e o "Fechar" do popup leva a bolinha amarela.

## Como funciona

### Servidor

**1. Nome e ano a partir do arquivo** (`src/server/names.js`, novo)
- Tira a extensão e troca `.` e `_` por espaço.
- O primeiro ano plausível (1900 até o ano que vem) que **não** está no começo do nome marca o fim do título. Ex.: "A Fistful Of Dollars 1964 1080p..." → título "A Fistful Of Dollars", ano 1964.
- Sem ano: corta no primeiro `[`, `(` ou marcador de qualidade (`1080p`, `720p`, `2160p`, `4k`, `bluray`, `webrip`, `web-dl`, `hdrip`, `dvdrip`, `x264`, `x265`, `h264`, `hevc`, `aac`...).
- Tira espaços e hífens sobrando nas pontas. Se a limpeza deixar o nome vazio, usa o nome original do arquivo.
- Função pura, com testes de tabela usando nomes reais (YTS, nomes com ano no começo como "2001 A Space Odyssey", nomes sem ano).

**2. Duração** pelo `ffprobe` (`format=duration`), que o app já usa para legendas. Mostrada como "1h39" ou "48min".

**3. Capa pelo TMDB** (`src/server/posters.js`, novo)
- Precisa de uma chave da API do TMDB em `config.json` (`"tmdbKey"`). **Sem a chave, o app funciona normalmente**, só que todas as capas são desenhadas.
- Busca `search/movie` com o nome limpo e o ano (`language=pt-BR`) e usa o primeiro resultado. Se nada vier com o ano, tenta uma vez sem ele.
- Capa: a **capa principal do filme, no idioma original** (`movie/{id}?language=<original_language>`), seja inglês, coreano, italiano etc. Sem ela, usa o pôster da busca. *(Decisão do usuário no teste: antes era o pôster em português.)* Capas feitas por uma regra anterior são refeitas sozinhas, e o arquivo antigo é apagado.
- Baixa no tamanho `w342` e reduz com o **ffmpeg** para 300 px de largura em JPEG (cerca de 20 a 30 KB).
- **Tudo é feito uma vez e guardado em disco**, em `~/.local/share/filmes-tv/` (onde já fica o `progress.json`):
  - `posters/<chave>.jpg` com as imagens;
  - `metadata.json` com ano, duração, id do TMDB e situação (`ok`, `nao-achado`, `erro`) para cada filme.
- A **chave** de cada filme é o nome limpo + ano, e não o caminho do arquivo. Assim, se o pendrive montar em outro lugar ou o arquivo mudar de pasta, a capa continua valendo, e renomear o arquivo faz uma nova busca.
- `nao-achado` não é buscado de novo. Filmes vistos **sem chave** ficam como `sem-chave` e são buscados assim que a chave for configurada. `erro` (sem internet, TMDB fora do ar) é tentado de novo numa varredura **pelo menos 10 minutos depois**.
- **Em segundo plano e em fila:** um filme por vez, sem segurar a resposta da lista. A TV nunca acessa a internet.
- Ao terminar um filme, o servidor avisa os aparelhos conectados pelo WebSocket que já existe (`{type:'library'}`), e a TV e o celular recarregam a lista sozinhos.

**4. API**
- `GET /api/movies` passa a mandar, por filme: `title` (nome limpo), `year`, `duration` (segundos), `poster` (URL ou `null`) e `progress` (como hoje).
- `GET /posters/<chave>.jpg` serve a imagem com cache longo (`Cache-Control: max-age` de 30 dias). O nome do arquivo muda se a capa mudar.
- Na API, a chave do TMDB nunca sai do servidor.

### Tela da TV (lista)

- **Cabeçalho:** "Filmes" à esquerda. À direita, "Atualizar lista" e o botão **"● Tela cheia"**, com a bolinha azul (substitui o texto "Azul: tela cheia" de hoje).
- **Grade de 5 colunas.** Cada item tem a capa (2:3), o nome (até 2 linhas) e, embaixo, o ano à esquerda e a duração à direita.
- **Foco do cursor:** moldura azul `#62a0ea` em volta da capa e o nome em azul. Sem aumento nem animação.
- **Filme começado:** barrinha azul na base da capa, proporcional ao quanto foi visto.
- **Capa desenhada:** placa no tom do painel, com o nome em Big Shoulders e o ano embaixo, com um fio azul por dentro da borda.
- **Popup ao clicar:** capa grande, nome, ano e duração, e os botões:
  - filme novo: **Assistir**;
  - filme começado: **Continuar de 1:12:30** e **Começar do início**;
  - sempre: **● Fechar**, com a bolinha amarela.
- Fecha por "Fechar", com clique fora ou com o **amarelo** do controle. O **azul** continua ligando e desligando a tela cheia em qualquer momento.
- **Imagens com `loading="lazy"`**: a TV só carrega as capas perto da tela.
- Estados vazios com orientação: "Nenhum filme encontrado. Confira se o pendrive está conectado e clique em Atualizar lista."

### Celular (lista)

- Mesma identidade, mesma grade em **3 colunas** e a mesma busca por nome de hoje.
- O painel que já sobe de baixo ao tocar num filme vira o popup novo (capa, nome, ano, duração e botões).
- O controle do filme em andamento no celular não muda.

### Identidade visual

| Token | Valor | Uso |
|---|---|---|
| Fundo | `#23282e` | tela inteira |
| Painel | `#323a43` (claro `#3a434d`) | popup, capa desenhada |
| Letras | `#f2f4f5` | nomes, títulos, botões |
| Secundário | `#9aa5b0` | ano, duração, "Fechar" |
| Foco | `#62a0ea` | moldura, nome focado, barra de progresso |
| Teclas | azul `#3b7bf0`, amarelo `#f5c400` | bolinhas dos atalhos |

- **Fonte:** Big Shoulders Display (nomes e títulos, 700/800) e Big Shoulders Text (o resto, 500/700). Os arquivos da fonte (`.ttf` variáveis, com cache de 1 ano) ficam **dentro do app** (`src/web/shared/fonts/`, com a licença OFL), sem depender da internet.
- **Compatível com o navegador da TV (Chrome 94):** sem `color-mix`, sem `:has()` e sem recursos de CSS mais novos que isso. O protótipo final já segue essa regra.
- Tamanhos em `vh` na TV, como hoje, para escalar com a tela.

## Fora do escopo

- Sinopse, gênero, elenco, nota.
- Corrigir pelo app a capa de um filme achado errado.
- Mudar a tela do filme tocando.
- Séries (temporadas e episódios).

## Riscos e como testar

- **Peso na TV:** testar na TV com a lista real e observar o cursor e a rolagem. Se pesar, primeiro reduzir a largura das capas para 240 px.
- **TMDB achar o filme errado** com nomes curtos ou comuns: o ano no nome resolve a maioria dos casos. Testes com os três filmes reais.
- **Sem internet ou sem chave:** o app deve abrir na hora com capas desenhadas. Haverá um teste automatizado para isso.
- **Testes automatizados:** limpeza de nomes (tabela), formatação da duração, fila e cache de capas (com o TMDB e o ffmpeg simulados) e a API `/api/movies` com os campos novos.
