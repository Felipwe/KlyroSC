/* @xmrsc {
  "id": "hello",
  "name": "Olá",
  "version": "1.0.0",
  "description": "Avisa a música que começou e conta quantas você já ouviu.",
  "permissions": ["notifications", "storage"]
} */
xmr.on('track', async (track) => {
  if (!track) return
  const { count = 0 } = (await xmr.storage.get()) ?? {}
  await xmr.storage.set({ count: count + 1 })
  xmr.toast(`${track.title} é a sua música nº ${count + 1}`)
})
