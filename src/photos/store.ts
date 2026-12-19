export type Photo = { id: string; name: string; type: string; blob: Blob; preview?: Blob }
type Meta = { order: string[] }
const empty = (): Meta => ({ order: [] })

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('christmas-tree', 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('photos', { keyPath: 'id' })
      req.result.createObjectStore('meta')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function loadAlbum(): Promise<Photo[]> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['photos', 'meta'])
    const records = tx.objectStore('photos').getAll()
    const config = tx.objectStore('meta').get('config')
    tx.oncomplete = () => {
      db.close()
      const meta: Meta = config.result ?? empty()
      const remaining = new Map<string, Photo>((records.result as Photo[]).map(p => [p.id, p]))
      const photos: Photo[] = []
      for (const id of meta.order ?? []) {
        const photo = remaining.get(id)
        if (photo) { photos.push(photo); remaining.delete(id) }
      }
      photos.push(...remaining.values())
      resolve(photos)
    }
    tx.onabort = () => { db.close(); reject(tx.error) }
  })
}

type Change = { add: Photo[] } | { remove: string } | { clear: true }
export async function changeAlbum(change: Change): Promise<void> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['photos', 'meta'], 'readwrite')
    const photos = tx.objectStore('photos')
    const metaStore = tx.objectStore('meta')
    const req = metaStore.get('config')
    const keys = photos.getAllKeys()
    keys.onsuccess = () => {
      const meta: Meta = req.result ?? empty()
      const ids = new Set(keys.result.map(String))
      meta.order = Array.from(new Set([...(meta.order ?? []).filter(id => ids.has(id)), ...ids]))
      if ('add' in change) {
        for (const photo of change.add) { photos.add(photo); meta.order.push(photo.id) }
      } else if ('remove' in change) {
        photos.delete(change.remove)
        meta.order = meta.order.filter(id => id !== change.remove)
      } else if ('clear' in change) {
        photos.clear()
        meta.order = []
      }
      metaStore.put(meta, 'config')
    }
    tx.oncomplete = () => { db.close(); resolve() }
    tx.onabort = () => { db.close(); reject(tx.error) }
  })
}

export async function thumbnail(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('无法创建照片预览')
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(value => value ? resolve(value) : reject(Error('无法生成预览')), 'image/webp', 0.9))
  } finally { bitmap.close() }
}

