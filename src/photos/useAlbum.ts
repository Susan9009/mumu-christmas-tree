import { useCallback, useEffect, useRef, useState } from 'react'
import { changeAlbum, loadAlbum, thumbnail, type Photo } from './store'

export type AlbumPhoto = { id: string; name: string; full: string; thumb: string }
export function useAlbum() {
  const [photos, setPhotos] = useState<AlbumPhoto[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const urls = useRef(new Map<string, AlbumPhoto>())
  const generation = useRef(0)
  const locked = useRef(false)
  const refresh = useCallback(async () => {
    const version = ++generation.current
    const album = await loadAlbum()
    const result: AlbumPhoto[] = []
    for (const photo of album) {
      let item = urls.current.get(photo.id)
      if (!item) {
        // Older albums contain originals only. Generate their small texture on demand.
        const small = photo.preview ?? await thumbnail(photo.blob).catch(() => null)
        if (version !== generation.current) return
        item = { id: photo.id, name: photo.name, full: URL.createObjectURL(photo.blob), thumb: small ? URL.createObjectURL(small) : '' }
        urls.current.set(photo.id, item)
      }
      result.push(item)
    }
    if (version !== generation.current) return
    const present = new Set(result.map(p => p.id))
    for (const [id, old] of urls.current) if (!present.has(id)) {
      URL.revokeObjectURL(old.full); URL.revokeObjectURL(old.thumb); urls.current.delete(id)
    }
    setPhotos(result)
  }, [])
  useEffect(() => {
    const epoch = generation
    const cache = urls.current
    void refresh().catch(() => setError('无法读取本机相册，请检查浏览器存储权限。'))
    return () => {
      epoch.current++
      for (const p of cache.values()) { URL.revokeObjectURL(p.full); URL.revokeObjectURL(p.thumb) }
      cache.clear()
    }
  }, [refresh])
  async function run(update: () => Promise<void>) {
    if (locked.current) return
    locked.current = true; setBusy(true); setError('')
    try { await update(); await refresh() }
    catch (err) { setError(err instanceof Error ? err.message : '保存失败，请检查存储空间后重试。') }
    finally { locked.current = false; setBusy(false) }
  }
  const add = (files: File[]) => run(async () => {
    const records: Photo[] = []
    const failed: string[] = []
    for (const file of files) {
      try {
        const preview = await thumbnail(file)
        records.push({ id: crypto.randomUUID(), name: file.name, type: file.type, blob: file, preview })
      } catch { failed.push(file.name) }
    }
    if (records.length) await changeAlbum({ add: records })
    if (failed.length) setError('无法读取以下图片：' + failed.join('、'))
  })
  return { photos, busy, error, add, update: (change: Parameters<typeof changeAlbum>[0]) => run(() => changeAlbum(change)) }
}

