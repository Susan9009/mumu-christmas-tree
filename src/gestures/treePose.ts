type Point = { x: number; y: number; z: number }
export type TreePose = 'CHAOS' | 'FORMED' | 'HEART' | 'LOVE'

// During a transition, use the next fresh camera frame as soon as possible.
// A busy worker still processes only one frame at a time.
export function createSamplePacer() {
  let previous: TreePose | 'PINCH' | null = null
  let previousGap: number | null = null
  let boostUntil = 0
  return (time: number, candidate: typeof previous, gap: number | null, fps: number) => {
    const moving = gap !== null && previousGap !== null && Math.abs(gap - previousGap) > .16
    if (candidate !== previous || moving) boostUntil = time + 220
    previous = candidate
    previousGap = gap
    const underLoad = fps > 0 && fps < 35
    const hz = !underLoad && time < boostUntil ? 30 : 18
    return time + 1000 / hz
  }
}

// Distances in MediaPipe world coordinates work for either hand, even tilted.
const distance = (a: Point, b: Point) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z)

export function isVictory(points: Point[] | undefined, modelVictory: boolean) {
  if (points?.length !== 21) return false
  const wrist = points[0]
  const palm = distance(wrist, points[9])
  if (palm < .01) return false
  for (const i of [5, 9]) {
    const base = points[i], joint = points[i+1], tip = points[i+3]
    if (distance(wrist, tip) < distance(wrist, joint) + palm * .20 ||
        distance(base, tip) < .90 * (distance(base, joint) + distance(joint, tip))) return false
  }
  for (const i of [13, 17]) {
    if (distance(points[i], points[i+1]) < palm * .1 ||
        distance(wrist, points[i+3]) > distance(wrist, points[i+1]) * 1.08) return false
  }
  // Require a wider V when the classifier is uncertain. Parallel fingers
  // and a thumb stretched outward (a different sign) should not trigger it.
  const gap = distance(points[8], points[12])
  return gap > Math.max(palm * (modelVictory ? .32 : .46), distance(points[5], points[9]) * 1.25)
    && distance(points[4], points[9]) < palm * (modelVictory ? 1.1 : .85)
}

export function poseFromLandmarks(points?: Point[]): TreePose | null {
  if (points?.length !== 21) return null
  let straight = 0
  let curled = 0
  const wrist = points[0]
  for (const finger of [5,9,13,17]) {
    const base = points[finger], joint = points[finger + 1], tip = points[finger + 3]
    const length = distance(base,joint)
    const tipLength = distance(tip,joint)
    if (length < .008 || tipLength < .008) continue
    const cosAngle = (length ** 2 + tipLength ** 2 - distance(base,tip) ** 2) / (2 * length * tipLength)
    if (cosAngle < -.82 && distance(tip,wrist) > distance(joint,wrist)) straight++
    if (cosAngle > .2 && distance(tip,wrist) < distance(joint,wrist) * 1.05) curled++
  }
  if (straight === 4) return 'CHAOS'
  if (curled === 4) return 'FORMED'
  return null
}

export function createPoseConfirmation() {
  let candidate: TreePose | null = null
  let lastAt = -Infinity
  let evidence = 0
  let emitted: TreePose | null = null
  return (pose: TreePose | null, weight: number, now: number, accept: (pose: TreePose) => boolean) => {
    if (now - lastAt > 220) { candidate = null; evidence = 0; emitted = null }
    if (!pose) return
    if (candidate !== pose) { candidate = pose; evidence = 0 }
    lastAt = now
    evidence = Math.min(3, evidence + weight)
    if (evidence >= 3 && emitted !== pose && accept(pose)) emitted = pose
  }
}
