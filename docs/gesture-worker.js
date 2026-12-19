// Classic dedicated worker: the pinned MediaPipe WASM loader uses importScripts.
let recognizer, api, vision, delegate
const mediaRoot = new URL('mediapipe/', self.location.href).href
async function initialize(device) {
  delegate = device
  return api.GestureRecognizer.createFromOptions(vision, {
    baseOptions: { delegate, modelAssetPath: mediaRoot + 'models/gesture_recognizer.task' },
    runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .3,
    minHandPresenceConfidence: .3, minTrackingConfidence: .3,
    cannedGesturesClassifierOptions: { scoreThreshold: .25 },
  })
}
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      api = await import(data.bundle)
      vision = await api.FilesetResolver.forVisionTasks(mediaRoot + 'wasm')
      // On the target laptop CPU inference leaves the graphics adapter free for Bloom and Three.js.
      try { recognizer = await initialize('CPU') }
      catch { recognizer = await initialize('GPU') }
      self.postMessage({ type: 'ready', delegate })
      return
    }
    const start = performance.now()
    let result
    try { result = recognizer.recognizeForVideo(data.frame, data.time) }
    catch (error) {
      if (delegate !== 'GPU') throw error
      recognizer.close()
      recognizer = await initialize('CPU')
      result = recognizer.recognizeForVideo(data.frame, data.time)
    }
    const category = result.gestures[0]?.[0]
    self.postMessage({ type: 'sample', time: data.time, ms: performance.now() - start, delegate,
      points: result.landmarks[0] ?? [], world: result.worldLandmarks[0] ?? [],
      name: category?.categoryName ?? '', score: category?.score ?? 0 })
  } catch (error) { self.postMessage({ type: 'error', message: String(error) }) }
  finally { data.frame?.close() }
}
