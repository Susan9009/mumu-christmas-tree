import { lazy, useCallback, useEffect, useRef, useState, Suspense } from 'react'
import { Canvas } from '@react-three/fiber'
import { PerformancePanel } from './PerformancePanel'
import { Experience } from './TreeScene'
import { useAlbum } from './photos/useAlbum'
import { PhotoManager } from './photos/PhotoManager'
import { PhotoViewer } from './photos/PhotoViewer'
import type { Selection } from './photos/selection'
import type { TreePose } from './gestures/treePose'

const GestureController = lazy(() => import('./gestures/GestureController').then(m => ({ default: m.GestureController })))

const statusText: Record<string, string> = {
  'LOADING AI...': '正在加载手势模型', 'LOADING AI (CPU FALLBACK)...': '正在加载 CPU 识别',
  'REQUESTING CAMERA...': '等待摄像头授权', 'AI READY: SHOW HAND': '手势已开启',
  'NO CAMERA FOUND: AI DISABLED': '未找到摄像头', 'ERROR: CAMERA PERMISSION DENIED': '摄像头权限未开启',
  'ERROR: CAMERA IN USE': '摄像头正被占用', 'AI READY: NO HAND': '等待手掌进入画面'
}
export default function GrandTreeApp() {
  const album = useAlbum()
  const [scene, setScene] = useState<TreePose>('FORMED')
  const [camera, setCamera] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(() => new URLSearchParams(location.search).get('controls') === '1')
  const [performanceOpen, setPerformanceOpen] = useState(false)
  const [returning, setReturning] = useState(false)
  const [previewVisible, setPreviewVisible] = useState(false)
  const [status, setStatus] = useState('')
  const [manager, showManager] = useState(false)
  const [selection, select] = useState<Selection | null>(null)
  const active = useRef<Selection | null>(null)
  const viewerVersion = useRef(0)
  const open = useCallback((s: Selection) => { viewerVersion.current++; active.current = s; setReturning(false); select(s) }, [])
  const close = useCallback(() => { active.current = null; setReturning(false); select(null) }, [])
  const rotation = useRef({ x: 0, y: 0 })
  const interaction = useRef({ isPinch: false })
  const blocked = manager || !!selection
  const onMove = useCallback((speed: typeof rotation.current) => { rotation.current = speed }, [])
  const onInteraction = useCallback((next: { isPinch: boolean }) => { interaction.current = next; if (!next.isPinch && active.current?.source === 'pinch') setReturning(true) }, [])
  const onGesture = useCallback((g: TreePose) => {
    if (manager || (active.current && (active.current.source !== 'pinch' || interaction.current.isPinch))) return false
    setScene(g)
    return true
  }, [manager])
  // The camera pipeline lives across modal opens and debug toggles.
  const gesture = useRef(onGesture)
  gesture.current = onGesture
  const receiveGesture = useCallback((g: TreePose) => gesture.current(g), [])
  useEffect(() => {
    function toggleControls(event: KeyboardEvent) {
      const key = event.key.toLowerCase()
      if ((key !== 'h' && key !== 'p') || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
      if (event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input, textarea, select, dialog'))) return
      if (key === 'h') setControlsVisible(visible => !visible)
      else setPreviewVisible(visible => !visible)
    }
    window.addEventListener('keydown', toggleControls)
    return () => window.removeEventListener('keydown', toggleControls)
  }, [])
  return <main className="experience">
    <Canvas dpr={[1, 1.25]} gl={{ antialias: false, powerPreference: 'high-performance' }} camera={{ position: [0, 0, 40], fov: 50 }}
      fallback={<p>请在 Chrome 中开启图形加速以显示 3D 圣诞树。</p>}>
      <Suspense fallback={null}><Experience sceneState={scene} rotation={rotation} photos={album.photos}
        interaction={interaction} blocked={blocked} returning={returning} viewingPhoto={!!selection} onOpen={open} /></Suspense>
    </Canvas>
    <h1>Merry Christmas</h1>
    <p className="creator-credit">Created by: Mumu Al</p>
    {controlsVisible && <div className="camera-controls"><button aria-pressed={camera} onClick={() => { setCamera(!camera); setStatus('LOADING AI...') }}>
      <i className={camera ? 'on' : ''} />{camera ? '关闭手势' : '开启手势'}</button>
      <button aria-pressed={previewVisible} onClick={() => setPreviewVisible(visible => !visible)}>手势预览</button>
      <button aria-pressed={performanceOpen} onClick={() => setPerformanceOpen(!performanceOpen)}>{performanceOpen ? '隐藏性能' : '性能信息'}</button>
      {performanceOpen && <PerformancePanel />}
      {camera && <small role="status">{statusText[status] ?? status}</small>}</div>}
    {camera && <Suspense fallback={null}><GestureController onGesture={receiveGesture} onMove={onMove} onInteraction={onInteraction} onStatus={setStatus} debugMode={previewVisible} /></Suspense>}
    {controlsVisible && <div className="controls"><div className="album-summary"><span>Memories</span><strong>{String(album.photos.length).padStart(2, '0')}</strong></div>
      <div className="actions"><button onClick={() => setScene(scene === 'FORMED' ? 'CHAOS' : 'FORMED')}>{scene === 'FORMED' ? '散开圣诞树' : '聚合圣诞树'}</button>
        <button className="gold" onClick={() => showManager(true)}>我的相册</button></div></div>}
    {manager && <PhotoManager album={album} close={() => showManager(false)} open={open} />}
    {selection && <PhotoViewer key={viewerVersion.current} selection={selection} photos={album.photos} returning={returning} close={close} />}
  </main>
}
