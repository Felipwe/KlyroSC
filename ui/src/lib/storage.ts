export function load(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(`xmr:${key}`) ?? 'null')
  } catch {
    return null
  }
}

export function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(`xmr:${key}`, JSON.stringify(value))
  } catch {
    // Storage full or blocked: the session goes on without persistence.
  }
}

/** The library can outgrow localStorage, so it lives in IndexedDB. */
const database = new Promise<IDBDatabase>((resolve, reject) => {
  if (typeof indexedDB === 'undefined') return
  const open = indexedDB.open('xmrsc', 1)
  open.onupgradeneeded = () => open.result.createObjectStore('kv')
  open.onsuccess = () => resolve(open.result)
  open.onerror = () => reject(open.error)
})
database.catch(() => {})

export async function loadLarge(key: string): Promise<unknown> {
  const db = await database
  return new Promise((resolve, reject) => {
    const read = db.transaction('kv').objectStore('kv').get(key)
    read.onsuccess = () => resolve(read.result)
    read.onerror = () => reject(read.error)
  })
}

export async function saveLarge(key: string, value: unknown): Promise<void> {
  const db = await database
  return new Promise((resolve, reject) => {
    const write = db.transaction('kv', 'readwrite')
    write.objectStore('kv').put(value, key)
    write.oncomplete = () => resolve()
    write.onerror = () => reject(write.error)
  })
}
