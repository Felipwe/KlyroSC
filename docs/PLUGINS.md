# Plugins do XmrSC

Um plugin é **um arquivo `.js`** com um manifesto em JSON no comentário do topo. Instale em **Plugins → Instalar arquivo** (ou por link `https`). Exemplo completo: [`examples/hello.js`](examples/hello.js).

```js
/* @xmrsc { "id": "hello", "name": "Olá", "version": "1.0.0", "description": "…", "permissions": ["notifications"] } */
xmr.on('track', (track) => track && xmr.toast(track.title))
```

`id` usa letras minúsculas, números e hífen. Plugins da API antiga (KlyroSC, com `plugin.json`) precisam ser adaptados.

## API

Todo método devolve uma `Promise`.

| Método | Permissão | O que faz |
| --- | --- | --- |
| `xmr.on('track', fn)` | – | Música atual (`{ id, source, title, artist, artwork, duration, url }`) ou `null` |
| `xmr.on('state', fn)` | – | `{ playing }` |
| `xmr.on('progress', fn)` | – | `{ position, duration }`, uma vez por segundo |
| `xmr.player.state()` | – | `{ track, playing, position }` |
| `xmr.player.play / pause / next / previous()` | `player` | Controla a reprodução |
| `xmr.player.seek(segundos)`, `xmr.player.enqueue(track)` | `player` | Posição e fila |
| `xmr.toast(texto)`, `xmr.notify(título, corpo)` | `notifications` | Aviso no app ou do sistema |
| `xmr.storage.get()`, `xmr.storage.set(valor)` | `storage` | Um valor JSON de até 100 KB |
| `xmr.fetch(url, { method, headers, body })` | `network` | Só `https` externo, sem cookies. Devolve `{ ok, status, text }` |
| `xmr.log(...)` | – | Console do navegador |

O site chamado por `xmr.fetch` precisa aceitar CORS.

## Isolamento

O código roda em um frame sem origem e sem rede: não vê a página, a sua biblioteca, cookies ou outros plugins. Tudo passa pela API acima, que confere a permissão a cada chamada. Depois de 5 erros o plugin é desligado.
