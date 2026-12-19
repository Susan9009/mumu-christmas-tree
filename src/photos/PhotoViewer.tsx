import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AlbumPhoto } from './useAlbum'
import type { Selection } from './selection'

// Fill the available stage even for small originals, with one uniform scale.
function fitImage(el: HTMLImageElement) {
  if (el.naturalHeight) el.style.width = 'min(var(--photo-max-width), calc(var(--photo-max-height) * ' + (el.naturalWidth / el.naturalHeight) + '))'
}

export function PhotoViewer({ photos, selection, returning, close }: { photos: AlbumPhoto[]; selection: Selection; returning: boolean; close: () => void }) {
  const [index, setIndex] = useState(() => Math.max(0, photos.findIndex(p => p.id === selection.id)))
  const [shown, setShown] = useState(index)
  const [previous, setPrevious] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const direction = useRef(1)
  const first = useRef(true)
  const dialog = useRef<HTMLDialogElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const exitStarted = useRef(false)
  const photo = photos[shown]
  const preview = selection.source === 'pinch' && photo.id === selection.id ? photo.thumb : ''
  function step(offset: number) {
    if (returning) return
    direction.current = offset
    setIndex(i => (i + offset + photos.length) % photos.length)
  }
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  useEffect(() => {
    let active = true
    setError(false)
    if (index === shown) return
    const preload = new Image()
    preload.src = photos[index].full
    preload.decode().then(() => {
      if (!active || shown === index) return
      setPrevious(shown); setShown(index)
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [photos, index, shown])
  useLayoutEffect(() => {
    const el = image.current!
    let alive = true
    let anim: Animation | undefined
    const play = () => {
      if (!alive || exitStarted.current) return
      fitImage(el)
      const box = el.getBoundingClientRect()
      const { x, y, size } = selection.origin
      const gestureEntry = first.current && selection.source === 'pinch'
      const originScale = Math.min(1, size / Math.max(1, box.width, box.height))
      const transform = first.current
        ? 'translate(' + (x - box.x - box.width / 2) + 'px,' + (y - box.y - box.height / 2) + 'px) scale(' + Math.max(gestureEntry ? .38 : 0, originScale) + ')'
        : 'translateX(' + (direction.current * 46) + 'px) scale(.975)'
      const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : gestureEntry ? 140 : first.current ? 590 : 340
      first.current = false
      anim = el.animate([{ transform, opacity: gestureEntry ? .95 : .25 }, { transform: 'none', opacity: 1 }], { duration, easing: 'cubic-bezier(.19,.8,.24,1)' })
      el.style.visibility = 'visible'
      anim.onfinish = () => setPrevious(null)
    }
    el.style.visibility = 'hidden'
    async function reveal() {
      try {
        if (!el.complete || !el.naturalWidth) await el.decode()
        play()
      } catch { if (!preview && alive) setError(true) }
      if (!alive || !preview) return
      const full = new Image()
      full.src = photo.full
      try {
        await full.decode()
        if (!alive || exitStarted.current) return
        el.src = photo.full
        if (el.style.visibility === 'hidden') { await el.decode(); play() }
      } catch { if (alive) setError(true) }
    }
    void reveal()
    return () => { alive = false; anim?.cancel() }
  }, [shown, selection, photo.full, preview])
  useLayoutEffect(() => {
    if (!returning) return
    exitStarted.current = true
    const el = image.current!
    if (!el.naturalWidth) { close(); return }
    const current = getComputedStyle(el).transform
    el.getAnimations().forEach(a => a.cancel())
    const box = el.getBoundingClientRect(), origin = selection.returnOrigin?.() ?? selection.origin
    const scale = Math.min(1, origin.size / Math.max(1, box.width, box.height))
    const target = 'translate(' + (origin.x - box.x - box.width / 2) + 'px,' + (origin.y - box.y - box.height / 2) + 'px) scale(' + scale + ')'
    const anim = el.animate([{ transform: current, opacity: 1 }, { transform: target, opacity: .28 }],
      { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 210, fill: 'forwards', easing: 'cubic-bezier(.28,.16,.48,1)' })
    anim.onfinish = close
    return () => anim.cancel()
  }, [returning, selection, close])
  return <dialog ref={dialog} className={'viewer' + (returning ? ' returning' : '')} aria-label="照片查看器" onCancel={e => { e.preventDefault(); close() }}
    onKeyDown={e => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1) }
    }} onClick={e => { if (e.target === e.currentTarget) close() }}>
    {selection.source !== 'pinch' && <button className="viewer-close" onClick={close} aria-label="关闭照片" autoFocus>✕</button>}
    <div className="viewer-stage" onClick={e => { if (e.target === e.currentTarget || selection.source === 'album') close() }} onDoubleClick={close}>
      {previous !== null && <img className="viewer-photo outgoing" onLoad={e => fitImage(e.currentTarget)} src={photos[previous].full} alt="" />}
      <img key={photo.id} ref={image} className="viewer-photo" src={preview || photo.full} alt={photo.name} />
      {error && <p role="alert">这张图片无法解码，可切换到其他照片。</p>}
    </div>
  </dialog>
}
