import { useEffect, useRef, useState } from 'react'
import { Texture, TextureLoader, SRGBColorSpace } from 'three'
import type { AlbumPhoto } from './useAlbum'

export function useTextures(photos: AlbumPhoto[]) {
  const cache = useRef(new Map<string, Texture>())
  const [, redraw] = useState(0)
  useEffect(() => {
    const retained = new Set(photos.map(p => p.thumb))
    for (const [url, texture] of cache.current) if (!retained.has(url)) {
      texture.dispose(); cache.current.delete(url)
    }
    const loader = new TextureLoader()
    for (const { thumb } of photos) if (thumb && !cache.current.has(thumb)) {
      const texture = loader.load(thumb, loaded => {
        if (cache.current.get(thumb) === loaded) redraw(n => n + 1)
      })
      texture.colorSpace = SRGBColorSpace
      cache.current.set(thumb, texture)
    }
    redraw(n => n + 1)
  }, [photos])
  useEffect(() => {
    const textures = cache.current
    return () => { textures.forEach(t => t.dispose()); textures.clear() }
  }, [])
  return cache.current
}

export function imageScale(texture?: Texture): [number, number, number] {
  const image = texture?.image
  const ratio = image?.width && image?.height ? image.width / image.height : 1
  return [Math.min(1, ratio), Math.min(1, 1 / ratio), 1]
}
