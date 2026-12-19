import { useEffect, useRef } from 'react'
import bundleUrl from '@mediapipe/tasks-vision?url'
import { createPinchLatch, pinchContact, pinchRatio, precisionGrip } from './pinch'
import { createPoseConfirmation, createSamplePacer, isVictory, poseFromLandmarks, type TreePose } from './treePose'
import { isFingerHeart } from './fingerHeart'
import { stats } from '../performance'

type Point = { x: number; y: number }
type Sample = { type: 'sample'; time: number; ms: number; delegate: string; points: Point[]; world?: (Point & { z: number })[]; name: string; score: number }
type Reply = Sample | { type: 'ready'; delegate: string } | { type: 'error'; message: string }
type Props = {
  onGesture: (state: TreePose) => boolean
  onMove: (speed: Point) => void
  onInteraction: (data: { isPinch: boolean }) => void
  onStatus: (text: string) => void
  debugMode: boolean
}
const fingers = [[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]]
function draw(canvas: HTMLCanvasElement, points: Point[]) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width, height } = canvas
  ctx.clearRect(0, 0, width, height)
  if (!points.length) return
  ctx.strokeStyle = '#f1d996'; ctx.lineWidth = 2; ctx.beginPath()
  for (const chain of fingers) chain.forEach((index,i) => {
    const p = points[index]
    if (i) ctx.lineTo(p.x * width,p.y * height)
    else ctx.moveTo(p.x * width,p.y * height)
  })
  ctx.stroke()
}
export function GestureController({ onGesture, onMove, onInteraction, onStatus, debugMode }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null), overlay = useRef<HTMLCanvasElement>(null)
  const preview = useRef(debugMode)
  useEffect(() => { preview.current = debugMode }, [debugMode])
  useEffect(() => {
    const video = videoRef.current!
    const latch = createPinchLatch()
    const confirmPose = createPoseConfirmation()
    const nextSample = createSamplePacer()
    let stopped = false, busy = false, callback = 0, deadline = 0, watchdog = 0
    let latestFrame = 0, sentFrame = 0, wakeup = 0
    let worker: Worker | undefined, stream: MediaStream | undefined
    let held = false, previousStatus = ''
    let samples = 0, windowStart = 0
    function status(text: string) {
      if (text !== previousStatus) { previousStatus = text; onStatus(text) }
    }
    function stop() {
      stopped = true; clearTimeout(watchdog); clearTimeout(wakeup)
      if (callback) video.cancelVideoFrameCallback(callback)
      worker?.terminate(); stream?.getTracks().forEach(track => track.stop())
      video.srcObject = null
      onMove({ x: 0, y: 0 }); onInteraction({ isPinch: false })
      Object.assign(stats, { gesture: '关闭', delegate: '—', inferenceMs: 0, recognitionHz: 0, resultMs: 0 })
    }
    function fail(message: string) { if (!stopped) { stop(); status(message) } }
    function handleSample(sample: Sample) {
      const { points, name, score, time } = sample
      const aspect = video.videoWidth / video.videoHeight
      const ratio = points.length ? pinchRatio(points, aspect, sample.world) : null
      const classified = score >= .43 ? (name === 'Closed_Fist' ? 'FORMED' : name === 'Open_Palm' ? 'CHAOS' : null) : null
      const geometry = poseFromLandmarks(sample.world)
      // A fist can project overlapping segments. It takes precedence over a crossing.
      const fist = classified === 'FORMED' || (classified === null && geometry === 'FORMED')
      const victory = !fist && isVictory(sample.world, name === 'Victory' && score >= .43)
      const heart = !fist && !victory && classified !== 'CHAOS' && isFingerHeart(points, aspect, sample.world)
      const namedPose = !!name && name !== 'None' && score >= .43
      const inhibitPinch = fist || heart || victory || (name === 'Closed_Fist' && score >= .30)
      const gripShape = !inhibitPinch && precisionGrip(sample.world)
      const clearContact = gripShape && ratio !== null && ratio < pinchContact
      const pose = fist ? 'FORMED' : victory ? 'LOVE' : heart ? 'HEART' : clearContact ? null : classified ?? (namedPose ? null : geometry)
      const down = latch(ratio, time, clearContact, clearContact, inhibitPinch)
      if (down !== held) { held = down; onInteraction({ isPinch: down }) }
      // Victory needs a geometric V even when the model is confident.
      // A crossing or geometry alone still needs two observations.
      const decisive = victory ? name === 'Victory' && score >= .80
        : classified !== null && (score >= .80 || geometry === classified)
      const weight = decisive ? 3 : 2
      confirmPose(down ? null : pose, weight, time, onGesture)
      deadline = nextSample(time, clearContact || down ? 'PINCH' : pose, ratio, stats.fps)
      const dx = points.length && !down ? (.5 - points[0].x) * .15 : 0
      const dy = points.length && !down ? (.5 - points[0].y) * .15 : 0
      onMove({ x: Math.abs(dx) > .01 ? dx : 0, y: Math.abs(dy) > .01 ? dy : 0 })
      stats.gesture = down ? '捏合' : !points.length ? '未见手掌' : pose === 'LOVE' ? '剪刀手' : pose === 'HEART' ? '比心' : pose === 'CHAOS' ? '张掌' : pose === 'FORMED' ? '握拳' : name || '移动'
      stats.inferenceMs = sample.ms; stats.resultMs = performance.now() - time; stats.delegate = sample.delegate + ' Worker'
      samples++
      if (time - windowStart >= 1000) { stats.recognitionHz = samples * 1000 / (time - windowStart); samples = 0; windowStart = time }
      if (preview.current && overlay.current) draw(overlay.current, points)
      status(preview.current && !points.length ? 'AI READY: NO HAND' : 'AI READY: SHOW HAND')
    }
    function tick() {
      if (stopped) return
      callback = video.requestVideoFrameCallback(tick)
      latestFrame++
      sendLatest(performance.now())
    }
    function sendLatest(now: number) {
      if (stopped || busy || document.hidden || sentFrame === latestFrame) return
      clearTimeout(wakeup)
      if (now < deadline) {
        wakeup = window.setTimeout(() => sendLatest(performance.now()), Math.ceil(deadline - now))
        return
      }
      sentFrame = latestFrame
      busy = true
      const time = performance.now()
      // Chrome can transfer a decoder-backed VideoFrame directly across threads.
      // Keep ImageBitmap as a compatibility path for browsers without WebCodecs.
      const capture = async () => typeof VideoFrame === 'function'
        ? new VideoFrame(video, { timestamp: Math.round(time * 1000) })
        : createImageBitmap(video)
      void capture().then(frame => {
        if (stopped) { frame.close(); return }
        worker!.postMessage({ type: 'frame', frame, time }, [frame])
        watchdog = window.setTimeout(() => fail('ERROR: 手势识别超时，请重新开启'), 8000)
      }).catch(() => fail('ERROR: 摄像头画面读取失败'))
    }
    async function setup() {
      if (stopped) return
      status('REQUESTING CAMERA...')
      if (!navigator.mediaDevices?.getUserMedia) { fail('ERROR: CAMERA NOT SUPPORTED'); return }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } } })
        if (stopped) { stream.getTracks().forEach(t => t.stop()); return }
        stream.getVideoTracks()[0].onended = () => fail('ERROR: 摄像头已断开')
        video.srcObject = stream; await video.play()
        if (stopped) return
        if (overlay.current) overlay.current.height = Math.round(320 * video.videoHeight / video.videoWidth)
        status('LOADING AI...')
        worker = new Worker(import.meta.env.BASE_URL + 'gesture-worker.js')
        worker.onerror = e => fail('ERROR: ' + e.message)
        worker.onmessage = ({ data }: MessageEvent<Reply>) => {
          if (stopped) return
          clearTimeout(watchdog)
          if (data.type === 'error') { fail('ERROR: ' + data.message); return }
          if (data.type === 'ready') {
            stats.delegate = data.delegate + ' Worker'; windowStart = performance.now()
            status('AI READY: SHOW HAND'); callback = video.requestVideoFrameCallback(tick)
          } else { busy = false; handleSample(data); sendLatest(performance.now()) }
        }
        watchdog = window.setTimeout(() => fail('ERROR: 模型启动超时'), 45000)
        worker.postMessage({ type: 'init', bundle: new URL(bundleUrl, location.href).href })
      } catch (err) {
        const name = err instanceof Error ? err.name : ''
        fail(name === 'NotAllowedError' ? 'ERROR: CAMERA PERMISSION DENIED' : name === 'NotFoundError' ? 'NO CAMERA FOUND: AI DISABLED' : 'ERROR: ' + name)
      }
    }
    void Promise.resolve().then(setup)
    return stop
  }, [onGesture,onMove,onInteraction,onStatus])
  return <div className="camera-preview" hidden={!debugMode}>
    <video ref={videoRef} playsInline muted autoPlay />
    <canvas ref={overlay} width={320} height={240} />
  </div>
}
