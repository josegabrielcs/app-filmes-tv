# Filmes na TV

Um player leve para assistir, na TV Samsung, os filmes que estão no notebook Linux. O notebook serve uma página para a TV e outra para o celular, que funciona como controle. Os filmes aparecem numa grade de capas, com ano e duração. O app lembra onde cada filme parou, a legenda escolhida e o atraso dela.

- **TV:** `http://<ip-do-notebook>:8080/tv`
- **Celular:** `http://<ip-do-notebook>:8080/`

## O que toca

Medido na TV (veja `docs/spike-results.md`): `.mp4`, `.mkv` (H.264 ou HEVC, com áudio AAC ou AC3), `.webm` e `.mov`. Os `.avi` (XviD) **não tocam** na TV e não aparecem na lista. Para assistir um, converta antes:

```bash
ffmpeg -i filme.avi -c:v libx264 -crf 20 -c:a aac filme.mp4
```

Legendas: qualquer `.srt`, `.vtt`, `.ass` ou `.ssa` na mesma pasta do filme ou numa subpasta `Subs`, `Subtitles` ou `Legendas` dela, e as legendas de texto embutidas no `.mkv`/`.mp4`. O app sugere a mais parecida com o nome do filme, de preferência em português. Legendas com menos de 100 falas (as "forçadas", que só traduzem trechos em outra língua) aparecem como "(poucas falas)" no fim da lista e não são sugeridas.

## Instalação

### 1. Node.js e ffmpeg

É preciso o Node.js 20 ou mais novo e o ffmpeg:

```bash
sudo apt install nodejs npm ffmpeg
node --version
```

Se o `node --version` mostrar uma versão menor que 20, instale uma versão nova pelo [NodeSource](https://github.com/nodesource/distributions) ou pelo [nvm](https://github.com/nvm-sh/nvm).

### 2. Projeto

```bash
cd ~
git clone https://github.com/josegabrielcs/app-filmes-tv.git
cd app-filmes-tv
npm install
cp config.example.json config.json
```

Edite o `config.json` com as pastas onde ficam os filmes. Subpastas entram também, e pastas que não existem (um pendrive desconectado, por exemplo) são ignoradas:

```json
{
  "folders": ["~/Desktop/filmes", "~/Vídeos", "/media/SEU_USUARIO"],
  "port": 8080
}
```

O progresso fica em `~/.local/share/filmes-tv/progress.json`. Para guardar em outro lugar, use a opção `"dataFile"`. As capas e as durações ficam na mesma pasta (`metadata.json` e `posters/`).

#### Capas dos filmes (opcional)

As capas vêm do [TMDB](https://www.themoviedb.org), de graça. Sem a chave, o app mostra capas desenhadas com o nome e o ano.

1. Crie uma conta em themoviedb.org e, em **Configurações → API**, peça uma chave de uso pessoal.
2. Copie a "Chave da API" e coloque no `config.json`, sem esquecer a vírgula na linha anterior:

   ```json
   "tmdbKey": "SUA_CHAVE"
   ```

3. Reinicie o app. As capas são buscadas em segundo plano, uma vez por filme, reduzidas e guardadas no notebook; a TV só baixa as imagens pequenas.

A capa é a principal do filme, no idioma original. O nome mostrado é o do arquivo, limpo (sem `1080p`, `BluRay` etc.). Se a capa vier errada, renomeie o arquivo com o ano, por exemplo `Duna (2021).mkv`, e clique em **Atualizar lista**.

### 3. Rodar

```bash
npm start
```

O terminal mostra os endereços da TV e do celular, e um QR code para o celular.

### 4. Firewall

Se o `ufw` estiver ativo e a TV ou o celular não abrirem a página:

```bash
sudo ufw allow 8080/tcp
```

### 5. IP fixo para o notebook

O endereço muda se o roteador der outro IP para o notebook. Para isso não acontecer, reserve um IP no roteador ("reserva DHCP" ou "DHCP estático"), usando o MAC da placa Wi-Fi do notebook. O MAC aparece em:

```bash
ip link
```

É o número depois de `link/ether`, na placa sem fio (o nome costuma começar com `wl`, como `wlp2s0`).

### 6. Ligar e desligar com um clique

Para não precisar abrir o terminal e rodar `npm start`, instale o serviço e o atalho:

```bash
./deploy/install-service.sh
```

Isso cria o ícone **"Filmes na TV"** na área de trabalho e no menu de aplicativos. Um clique liga o app e mostra uma notificação com os endereços da TV e do celular; outro clique desliga. O app **não** liga sozinho com o notebook.

Se preferir que ele ligue sozinho a cada login, use `./deploy/install-service.sh --auto`. Para ligar já no boot, antes mesmo do login, rode também `sudo loginctl enable-linger $USER`.

O script usa o `node` que estiver no seu PATH (inclusive o do nvm) e a pasta onde o projeto está. Se trocar a versão do Node (no nvm, por exemplo), rode o script de novo. Comandos úteis:

```bash
systemctl --user status filmes-tv     # está rodando?
journalctl --user -u filmes-tv -f     # ver as mensagens (endereços, erros)
systemctl --user restart filmes-tv    # depois de mudar o config.json ou atualizar o código
```

### 7. Notebook com a tampa fechada (opcional)

Por padrão, o notebook suspende ao fechar a tampa, e aí o filme para. Para ele continuar ligado com a tampa fechada, edite `/etc/systemd/logind.conf`:

```ini
HandleLidSwitch=ignore
HandleLidSwitchExternalPower=ignore
```

e rode `sudo systemctl restart systemd-logind` (isso encerra a sessão gráfica; salve o que estiver aberto antes).

## Na TV

1. Abra o navegador da TV e acesse `http://<ip-do-notebook>:8080/tv`.
2. Salve como favorito, para abrir direto da próxima vez.
3. Escolha o filme pelo controle ou pelo cursor (setas e OK).

O navegador da TV fica com as setas, o OK e o Voltar, então o app usa as teclas que chegam até a página:

| Onde | Tecla | Faz |
|---|---|---|
| Lista | ⏪ / ⏩ | capa anterior / próxima |
| Lista | **Verde** (ou ▶) | abre o filme destacado |
| Lista | **Info** | vai para o último filme visto |
| Lista | **Vermelho** | atualiza a lista |
| Quadro do filme | **Verde** (ou ▶) | Assistir, ou Continuar de onde parou |
| Quadro do filme | **Vermelho** | Começar do início |
| Quadro do filme | **Amarelo** ou ⏹ | fecha |
| Filme | **Verde** | play / pause |
| Filme | **Vermelho** | abre as legendas; cada toque passa para a próxima |
| Filme | **Amarelo** ou ⏹ | sai do filme (com as legendas abertas, só fecha o quadro) |
| Filme | **Info** | mostra o nome e o tempo por 5 s |
| Filme | ▶ ⏸ ⏪ ⏩ | tocam, pausam, voltam e avançam (o próprio navegador) |
| Qualquer tela | **Azul** | liga e desliga a tela cheia |

Com o filme pausado aparece embaixo uma faixa com o nome, a barra do filme (clique para pular), o tempo e os botões das teclas, que também dá para clicar com o cursor.

**Tela cheia:** o navegador só liga a tela cheia depois de um clique ou tecla na própria TV, por isso o filme iniciado pelo celular pode começar sem ela. Aperte o **azul**.

## No celular

1. Leia o QR code do terminal (ou acesse `http://<ip-do-notebook>:8080/`).
2. No menu do navegador, use **"Adicionar à tela inicial"** para abrir como um app.

No celular a lista é a mesma grade de capas, com busca pelo nome. Dá para escolher o filme e a legenda, pausar, avançar e voltar 10 s, arrastar a barra de progresso, ajustar o atraso da legenda em passos de 0,5 s e parar o filme.

## Desenvolvimento

```bash
npm test
```

- `src/server/`: servidor (biblioteca, nomes limpos, capas e durações, legendas, progresso, sessão, HTTP + WebSocket).
- `src/web/tv/`, `src/web/remote/`: páginas da TV e do celular, sem framework e sem build.
- `src/web/shared/`: visual e grade de capas usados pelas duas (`theme.css`, `grid.js`) e as fontes Big Shoulders (licença OFL).
- `docs/`: design, plano de implementação e resultados do teste na TV.
