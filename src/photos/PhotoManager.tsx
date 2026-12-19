import { useLayoutEffect, useRef, useState } from 'react'
import { useAlbum } from './useAlbum'
import type { Selection } from './selection'

export function PhotoManager({ album, close, open }: { album: ReturnType<typeof useAlbum>; close: () => void; open: (s: Selection) => void }) {
  const modal = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [confirm, setConfirm] = useState(false)
  useLayoutEffect(() => {
    const el = modal.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog className="manager" ref={modal} onCancel={e => { e.preventDefault(); close() }} aria-labelledby="album-title"
    onClick={e => { if (e.target === modal.current && !e.currentTarget.querySelector('section')?.contains(e.target as Node)) {
      const box = modal.current.getBoundingClientRect()
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) close()
    } }}>
    <section><header><div><h2 id="album-title">我的圣诞相册</h2><p>保存在当前浏览器 · {album.photos.length} 张照片</p></div>
      <button onClick={close} aria-label="关闭相册">✕</button></header>
      <input ref={input} type="file" multiple accept="image/*" hidden onChange={e => {
        const files = Array.from(e.target.files ?? []); e.target.value = ''; if (files.length) void album.add(files)
      }} />
      <div className="album-toolbar"><button className="gold" disabled={album.busy} onClick={() => input.current?.click()}>{album.busy ? '正在保存…' : '添加照片'}</button>
        {!!album.photos.length && <button disabled={album.busy} onClick={() => setConfirm(true)}>清空相册</button>}</div>
      {confirm && <div className="confirm">清空本机相册中的全部照片？
        <button onClick={() => setConfirm(false)}>保留</button><button onClick={() => { setConfirm(false); void album.update({ clear: true }) }}>确认清空</button></div>}
      {album.error && <p role="alert">{album.error}</p>}
      {!album.photos.length && <p className="empty">选择一张或多张照片，把回忆挂上圣诞树。</p>}
      <div className="album-grid">{album.photos.map(p => <article key={p.id}>
        <button className="thumb" aria-label={'查看 ' + p.name} onClick={e => {
          const r = e.currentTarget.getBoundingClientRect()
          open({ source: 'album', id: p.id, origin: { x: r.x + r.width / 2, y: r.y + r.height / 2, size: r.width } })
        }}><img alt={p.name} src={p.thumb || p.full} loading="lazy" /></button>
        <strong title={p.name}>{p.name}</strong><div className="card-buttons">
          <button disabled={album.busy} onClick={() => album.update({ remove: p.id })}>移除</button>
        </div></article>)}</div>
    </section>
  </dialog>
}
