type Point = { x: number; y: number; z?: number }
type SpatialPoint = { x: number; y: number; z: number }
export const pinchContact = .29
const pinchRelease = .36

// An index bending toward the thumb and at least two free fingers distinguish
// a photo pinch from a closed fist or finger heart.
export function precisionGrip(p?: SpatialPoint[]) {
  if (p?.length !== 21) return false
  const length = (a: SpatialPoint, b: SpatialPoint) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
  const base = p[5], joint = p[6], tip = p[8]
  const dot = (joint.x-base.x)*(tip.x-joint.x) + (joint.y-base.y)*(tip.y-joint.y) + (joint.z-base.z)*(tip.z-joint.z)
  const cosine = dot / Math.max(.000001,length(joint,base)*length(tip,joint))
  return cosine < .93 && cosine > -.55 && length(tip,p[0]) > length(base,p[0]) &&
    [12,16,20].filter(i => length(p[i],p[0]) > 1.18 * length(p[i-3],p[0])).length >= 2
}
export function pinchRatio(points: Point[], aspect: number, world?: Point[]) {
  const distance = (a: Point, b: Point) => Math.hypot((a.x - b.x) * aspect, a.y - b.y)
  const projected = distance(points[4], points[8]) / Math.max(0.001, distance(points[0], points[9]))
  if (world?.length !== 21) return projected
  const span = (a: Point, b: Point) => Math.hypot(a.x-b.x, a.y-b.y, (a.z ?? 0)-(b.z ?? 0))
  const spatial = span(world[4],world[8]) / Math.max(.001,span(world[0],world[9]))
  // Allow modest depth-estimation error while keeping clearly separated fingertips apart.
  return Math.max(projected, spatial * .80)
}

type Phase = 'idle' | 'arming' | 'held' | 'lost'
export function createPinchLatch() {
  let phase: Phase = 'idle', since = 0, lastSeen = -Infinity
  let separated = false
  return (ratio: number | null, now: number, allowEntry = true, clearContact = false, inhibit = false) => {
    if (inhibit) {
      phase = 'idle'
      separated = false
      lastSeen = now
      return false
    }
    if (now - lastSeen >= 650) { phase = 'idle'; separated = false }
    if (ratio === null) {
      if (phase === 'arming' && now - lastSeen > 120) phase = 'idle'
      if (phase === 'held') phase = 'lost'
      return phase === 'lost'
    }
    lastSeen = now
    if (ratio > pinchRelease) separated = true
    const touching = separated && allowEntry && ratio < (clearContact ? pinchContact : .24)
    if (phase === 'lost') phase = 'held'
    if (phase === 'idle') {
      if (touching) { phase = 'arming'; since = now }
    } else if (phase === 'arming') {
      if (!touching) phase = 'idle'
      else if (now - since > 240) since = now
      else if (now > since) phase = 'held'
    } else if (phase === 'held') {
      if (ratio > pinchRelease) phase = 'idle'
    }
    return phase === 'held'
  }
}
