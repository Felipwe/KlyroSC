<div align="center">
<img src="assets/icon.png" width="96" alt="" />

# XmrSC

**SoundCloud, YouTube e Spotify em um só player. Leve, limpo e sem conta.**

</div>

O XmrSC é a reescrita completa do KlyroSC: saiu o Electron, entrou Rust. Um único binário serve o app na web e dentro do aplicativo de desktop.

## Baixar

Na [última versão](https://github.com/Felipwe/KlyroSC/releases/latest):

- **Windows:** o `.exe` sem `setup` no nome é portátil, só abrir e usar. O `-setup.exe` instala com atalho.
- **macOS (Apple Silicon):** `.dmg`. **Linux:** `.AppImage` ou `.deb`.

No Windows e no AppImage o app se atualiza sozinho (dá para desligar em Ajustes); no macOS e no `.deb` ele avisa quando sai uma versão nova.

Os arquivos não têm assinatura digital, então o Windows e o macOS mostram um aviso na primeira abertura. Prefere não baixar nada? [Use no navegador](https://xmrsc-production.up.railway.app).

## O que faz

- **Uma busca para tudo.** SoundCloud e YouTube Music juntos; cole links de músicas, álbuns e playlists do Spotify.
- **Toca Tudo.** Música presa no Go+, bloqueada no país ou que falhou? O app encontra a mesma gravação completa em outra fonte e avisa de onde está tocando. Compara título, artista, duração e versão, então um remix não vira a original.
- **Temas.** Sete prontos, editor próprio, importar e exportar, e o destaque que acompanha a cor da capa.
- **Plugins.** Rádio sem fim, timer de sono, Last.fm, notificações, Discord (desktop) e [os seus](docs/PLUGINS.md), rodando isolados.
- **Jam.** Até 8 pessoas ouvindo juntas em tempo real, com chat, só com um link. Funciona entre o app e o navegador.
- **Letras sincronizadas**, equalizador de 10 bandas (nas faixas do SoundCloud), fila, playlists e histórico.
- **Seus dados ficam com você**, no dispositivo, com backup em um arquivo. Lê a biblioteca do KlyroSC (`library.json`).

Atalhos: `espaço` toca/pausa, `←` `→` 5 s, `Shift` + `←` `→` troca de música, `↑` `↓` volume, `M` mudo, `F` tela cheia, `/` busca.

## Rodar

Precisa de [Rust](https://rustup.rs) 1.88+ e Node 22+.

```bash
cd ui && npm ci && npm run build && cd ..
cargo run --release
```

Abra <http://127.0.0.1:8080>. Para mexer na interface, deixe o servidor rodando e use `npm run dev` em `ui/`.

**Desktop** (no Linux, instale antes `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev` e `librsvg2-dev`):

```bash
cd desktop && npx @tauri-apps/cli@2 build
```

**Docker / Railway**: o `Dockerfile` e o `railway.json` já estão prontos.

```bash
docker build -t xmrsc . && docker run -p 8080:8080 xmrsc
```

As chaves opcionais estão em [`.env.example`](.env.example).

## Como é por dentro

| Pasta | O que é |
| --- | --- |
| `crates/core` | Fontes, casamento de gravações, letras e paradas |
| `crates/server` | API HTTP, Jam por WebSocket e a interface embutida |
| `ui` | Interface em Solid + TypeScript |
| `desktop` | Janela, bandeja e Discord, em Tauri |

## Limites

- O áudio do YouTube toca pelo player oficial incorporado: pode ter anúncios, e o celular costuma pausar em segundo plano.
- O Spotify fornece os dados das músicas, não o áudio, que vem das outras fontes. A busca nele pede uma chave grátis; playlists por link trazem até as primeiras 100 músicas.
- O SoundCloud recusa redes de data center. Hospedado na nuvem, ele pode exigir `SOUNDCLOUD_CLIENT_ID`; no desktop, o app usa a sua própria rede.
- Uma música que não existe em nenhuma fonte aberta não toca.

[MIT](LICENSE) · feito por [Felipwe](https://github.com/Felipwe)
