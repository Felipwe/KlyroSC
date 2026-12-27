import { settings } from '../state/settings'

const pt = {
  home: 'Início', search: 'Buscar', library: 'Biblioteca', plugins: 'Plugins', settings: 'Ajustes', jam: 'Jam',
  searchHint: 'Buscar ou colar um link', all: 'Tudo', songs: 'Músicas', albums: 'Álbuns e playlists', artists: 'Artistas',
  charts: 'Mais tocadas · {country}', recent: 'Ouvidas há pouco', continue: 'Continuar', liked: 'Curtidas', playlists: 'Playlists',
  history: 'Histórico', play: 'Tocar', pause: 'Pausar', next: 'Próxima', previous: 'Anterior', shuffle: 'Aleatório', repeat: 'Repetir',
  like: 'Curtir', unlike: 'Descurtir', more: 'Mais opções', volume: 'Volume', mute: 'Silenciar', close: 'Fechar', queue: 'Fila', lyrics: 'Letra',
  progress: 'Progresso', openPlayer: 'Abrir player', playNext: 'Tocar em seguida', addQueue: 'Adicionar à fila', addPlaylist: 'Adicionar à playlist', newPlaylist: 'Nova playlist',
  goArtist: 'Ver artista', radio: 'Tocar parecidas', copyLink: 'Copiar link', openSource: 'Abrir no {source}', remove: 'Remover',
  copied: 'Link copiado', added: 'Adicionada a {name}', queued: 'Adicionada à fila', saved: 'Playlist salva na biblioteca', savePlaylist: 'Salvar na biblioteca',
  songCount: '{n} músicas', oneSong: '1 música', followers: '{n} seguidores', preview: 'Prévia', previewHint: 'A fonte só libera 30 segundos',
  via: 'Tocando por {source}', viaHint: 'A versão original não está liberada; esta é a mesma gravação em outra fonte.',
  needsClick: 'O navegador pediu um clique para tocar', offline: 'Sem conexão com o XmrSC', serviceDown: 'O serviço não respondeu', retry: 'Tentar de novo',
  noVersion: 'Nenhuma versão de “{title}” pôde ser tocada', enableMatching: '“{title}” não está liberada. Ative o plugin Toca Tudo.', hostOnly: 'Só o anfitrião controla esta Jam',
  sourceFailed: '{source} não respondeu, então faltam resultados.', nothing: 'Nada encontrado para “{q}”', nothingHint: 'Tente só o nome da música, ou cole um link do SoundCloud, YouTube ou Spotify.',
  searchEmpty: 'Todas as suas fontes em uma busca', searchEmptyHint: 'Digite uma música, um artista ou cole um link do SoundCloud, YouTube ou Spotify. Playlists inteiras também funcionam.',
  spotifyOff: 'A busca no Spotify precisa de uma chave no servidor', spotifyOffHint: 'Links de músicas, álbuns e playlists do Spotify funcionam sem ela: cole um na busca.',
  noLiked: 'Suas curtidas aparecem aqui', noLikedHint: 'Toque no coração de uma música, ou traga as suas curtidas do SoundCloud colando o link do seu perfil com /likes no final.',
  noPlaylists: 'Nenhuma playlist ainda', noPlaylistsHint: 'Crie uma, ou cole o link de uma playlist na busca para salvar.', noHistory: 'O que você ouvir aparece aqui', emptyPlaylist: 'Playlist vazia', emptyPlaylistHint: 'Use “Adicionar à playlist” no menu de qualquer música.',
  playlistName: 'Nome da playlist', create: 'Criar', rename: 'Renomear', delete: 'Excluir', deleteAsk: 'Excluir “{name}”?', cancel: 'Cancelar', clearHistory: 'Limpar histórico', moveUp: 'Mover para cima', moveDown: 'Mover para baixo',
  noLyrics: 'Sem letra para esta música', emptyQueue: 'Nada na fila', emptyQueueHint: 'As próximas músicas aparecem aqui.', notFound: 'Não encontramos esta página', back: 'Voltar ao início',
  appearance: 'Aparência', auto: 'Sistema', coverAccent: 'Cor da capa', coverAccentHint: 'O destaque acompanha a capa do que está tocando.', newTheme: 'Criar tema', importTheme: 'Importar tema', exportTheme: 'Exportar', themeName: 'Meu tema',
  colorBg: 'Fundo', colorSurface: 'Superfície', colorText: 'Texto', colorAccent: 'Destaque', invalidFile: 'Este arquivo não é válido',
  sound: 'Som', equalizer: 'Equalizador', equalizerHint: 'Funciona nas músicas do SoundCloud. O player do YouTube não permite.', showVideo: 'Mostrar vídeo do YouTube', showVideoHint: 'Um quadro pequeno enquanto a música vem do YouTube.',
  flat: 'Neutro', bass: 'Grave', treble: 'Agudo', vocal: 'Voz', rock: 'Rock', electronic: 'Eletrônica',
  general: 'Geral', language: 'Idioma', country: 'País das paradas', data: 'Seus dados', dataHint: 'Tudo fica neste dispositivo.', export: 'Exportar backup', import: 'Importar backup', importHint: 'Também aceita a biblioteca do KlyroSC (library.json).', imported: 'Backup importado: {n} itens novos',
  pluginsHint: 'Ligue o que quiser. Plugins de terceiros rodam isolados e só acessam o que você permitir.', installFile: 'Instalar arquivo', installUrl: 'Instalar por link', pluginUrl: 'Link https do arquivo .js', install: 'Instalar', installAsk: 'Instalar {name}?', permissions: 'Vai poder: {list}', noPermissions: 'Não pede nenhuma permissão.', external: 'De terceiros', installed: '{name} instalado', pluginError: '{name}: {error}',
  'perm.network': 'acessar a internet', 'perm.player': 'controlar a reprodução', 'perm.notifications': 'mostrar avisos', 'perm.storage': 'guardar dados',
  jamHint: 'Ouça junto, em tempo real, com até 8 pessoas. Sem conta: é só mandar o link.', startJam: 'Criar uma Jam', joinJam: 'Entrar', jamCode: 'Código ou link', yourName: 'Seu nome', connecting: 'Conectando…', invite: 'Copiar convite', leave: 'Sair', host: 'anfitrião', you: 'você', guestsControl: 'Convidados controlam a música', message: 'Mensagem', send: 'Enviar', jamJoined: 'Você está na Jam {code}', jamMissing: 'Esta Jam não existe mais', jamFull: 'Esta Jam está cheia', jamLost: 'A conexão com a Jam caiu', jamAdded: 'Enviada para a fila da Jam', jamServer: 'Servidor da Jam', jamServerHint: 'Deixe vazio para usar o oficial. Só mude se você hospeda o seu próprio XmrSC.',
  hideVideo: 'Ocultar vídeo', dismiss: 'Dispensar', save: 'Salvar', connect: 'Conectar', about: 'Sobre', autoUpdate: 'Atualizar sozinho', autoUpdateHint: 'Baixa a versão nova enquanto você ouve. Ela entra na próxima vez que o app abrir.', checkUpdate: 'Procurar atualização', checkingUpdate: 'Procurando…',
  updateReady: 'XmrSC {v} está pronto', updateManual: 'XmrSC {v} está disponível', upToDate: 'Você já tem a versão mais nova', updateFailed: 'Não foi possível procurar atualizações', pageUpdated: 'O XmrSC foi atualizado', restart: 'Reiniciar', download: 'Baixar', reload: 'Recarregar'
}

type Key = keyof typeof pt

const en: Record<Key, string> = {
  home: 'Home', search: 'Search', library: 'Library', plugins: 'Plugins', settings: 'Settings', jam: 'Jam',
  searchHint: 'Search or paste a link', all: 'All', songs: 'Songs', albums: 'Albums and playlists', artists: 'Artists',
  charts: 'Most played · {country}', recent: 'Recently played', continue: 'Continue', liked: 'Liked', playlists: 'Playlists',
  history: 'History', play: 'Play', pause: 'Pause', next: 'Next', previous: 'Previous', shuffle: 'Shuffle', repeat: 'Repeat',
  like: 'Like', unlike: 'Unlike', more: 'More options', volume: 'Volume', mute: 'Mute', close: 'Close', queue: 'Queue', lyrics: 'Lyrics',
  progress: 'Progress', openPlayer: 'Open player', playNext: 'Play next', addQueue: 'Add to queue', addPlaylist: 'Add to playlist', newPlaylist: 'New playlist',
  goArtist: 'Go to artist', radio: 'Play similar', copyLink: 'Copy link', openSource: 'Open in {source}', remove: 'Remove',
  copied: 'Link copied', added: 'Added to {name}', queued: 'Added to the queue', saved: 'Playlist saved to your library', savePlaylist: 'Save to library',
  songCount: '{n} songs', oneSong: '1 song', followers: '{n} followers', preview: 'Preview', previewHint: 'The source only offers 30 seconds',
  via: 'Playing from {source}', viaHint: 'The original is not available; this is the same recording from another source.',
  needsClick: 'The browser needs a click to play', offline: 'No connection to XmrSC', serviceDown: 'The service did not answer', retry: 'Try again',
  noVersion: 'No version of “{title}” could be played', enableMatching: '“{title}” is not available. Turn on the Play Anything plugin.', hostOnly: 'Only the host controls this Jam',
  sourceFailed: '{source} did not answer, so some results are missing.', nothing: 'Nothing found for “{q}”', nothingHint: 'Try just the song name, or paste a SoundCloud, YouTube or Spotify link.',
  searchEmpty: 'Every source in one search', searchEmptyHint: 'Type a song or an artist, or paste a SoundCloud, YouTube or Spotify link. Whole playlists work too.',
  spotifyOff: 'Spotify search needs a key on the server', spotifyOffHint: 'Links to Spotify songs, albums and playlists work without it: paste one in the search.',
  noLiked: 'Songs you like show up here', noLikedHint: 'Tap the heart on a song, or bring your SoundCloud likes by pasting your profile link ending in /likes.',
  noPlaylists: 'No playlists yet', noPlaylistsHint: 'Create one, or paste a playlist link in the search to save it.', noHistory: 'What you play shows up here', emptyPlaylist: 'Empty playlist', emptyPlaylistHint: 'Use “Add to playlist” in the menu of any song.',
  playlistName: 'Playlist name', create: 'Create', rename: 'Rename', delete: 'Delete', deleteAsk: 'Delete “{name}”?', cancel: 'Cancel', clearHistory: 'Clear history', moveUp: 'Move up', moveDown: 'Move down',
  noLyrics: 'No lyrics for this song', emptyQueue: 'Nothing queued', emptyQueueHint: 'The next songs show up here.', notFound: 'We could not find this page', back: 'Back to home',
  appearance: 'Appearance', auto: 'System', coverAccent: 'Cover colour', coverAccentHint: 'The accent follows the cover of what is playing.', newTheme: 'Create theme', importTheme: 'Import theme', exportTheme: 'Export', themeName: 'My theme',
  colorBg: 'Background', colorSurface: 'Surface', colorText: 'Text', colorAccent: 'Accent', invalidFile: 'This file is not valid',
  sound: 'Sound', equalizer: 'Equalizer', equalizerHint: 'Works on SoundCloud songs. The YouTube player does not allow it.', showVideo: 'Show YouTube video', showVideoHint: 'A small frame while the song comes from YouTube.',
  flat: 'Flat', bass: 'Bass', treble: 'Treble', vocal: 'Vocal', rock: 'Rock', electronic: 'Electronic',
  general: 'General', language: 'Language', country: 'Charts country', data: 'Your data', dataHint: 'Everything stays on this device.', export: 'Export backup', import: 'Import backup', importHint: 'Also reads the KlyroSC library (library.json).', imported: 'Backup imported: {n} new items',
  pluginsHint: 'Turn on what you like. Third-party plugins run isolated and only reach what you allow.', installFile: 'Install file', installUrl: 'Install from link', pluginUrl: 'https link to the .js file', install: 'Install', installAsk: 'Install {name}?', permissions: 'It will be able to: {list}', noPermissions: 'It asks for no permission.', external: 'Third-party', installed: '{name} installed', pluginError: '{name}: {error}',
  'perm.network': 'use the internet', 'perm.player': 'control playback', 'perm.notifications': 'show notices', 'perm.storage': 'store data',
  jamHint: 'Listen together, in real time, with up to 8 people. No account: just send the link.', startJam: 'Start a Jam', joinJam: 'Join', jamCode: 'Code or link', yourName: 'Your name', connecting: 'Connecting…', invite: 'Copy invite', leave: 'Leave', host: 'host', you: 'you', guestsControl: 'Guests control the music', message: 'Message', send: 'Send', jamJoined: 'You are in Jam {code}', jamMissing: 'This Jam no longer exists', jamFull: 'This Jam is full', jamLost: 'Lost the connection to the Jam', jamAdded: 'Sent to the Jam queue', jamServer: 'Jam server', jamServerHint: 'Leave empty to use the official one. Only change it if you host your own XmrSC.',
  hideVideo: 'Hide video', dismiss: 'Dismiss', save: 'Save', connect: 'Connect', about: 'About', autoUpdate: 'Update by itself', autoUpdateHint: 'Downloads the new version while you listen. It starts the next time the app opens.', checkUpdate: 'Check for updates', checkingUpdate: 'Checking…',
  updateReady: 'XmrSC {v} is ready', updateManual: 'XmrSC {v} is available', upToDate: 'You already have the latest version', updateFailed: 'Could not check for updates', pageUpdated: 'XmrSC was updated', restart: 'Restart', download: 'Download', reload: 'Reload'
}

export function t(key: Key, values: Record<string, string | number> = {}): string {
  return (settings.language === 'en' ? en : pt)[key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''))
}

/** Text that ships in both languages, such as the built-in plugins. */
export const tr = (text: { pt: string; en: string }) => text[settings.language]

export const sourceName = { soundcloud: 'SoundCloud', youtube: 'YouTube', spotify: 'Spotify', catalog: 'Apple Music' } as const
export const countSongs = (n: number) => (n === 1 ? t('oneSong') : t('songCount', { n }))
export const compact = (n: number) => new Intl.NumberFormat(settings.language, { notation: 'compact' }).format(n)
export const countryName = (code: string) => new Intl.DisplayNames(settings.language, { type: 'region' }).of(code) ?? code
