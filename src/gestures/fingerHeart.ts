type Point = { x: number; y: number; z?: number }

export function isFingerHeart(points: Point[], aspect: number, world?: Point[]) {
  if (points.length !== 21) return false
  const hand = world?.length === 21 ? world : points
  const distance = (a: Point,b: Point) => Math.hypot(a.x-b.x,a.y-b.y,(a.z ?? 0)-(b.z ?? 0))
  const palm = distance(hand[0],hand[9])
  if (palm < .001) return false
  const curled = [9,13,17].filter(base =>
    distance(hand[base+3],hand[0]) < distance(hand[base+1],hand[0]) * 1.06 &&
    distance(hand[base],hand[base+1]) > palm * .10
  ).length
  if (curled < 2) return false

  const screenDistance = (a: Point,b: Point) => Math.hypot((a.x-b.x)*aspect,a.y-b.y)
  // A normal pinch brings the tips together, even if the projected joints cross.
  if (screenDistance(points[4],points[8]) < screenDistance(points[0],points[9]) * .12) return false

  // Both tips must protrude beyond the knuckle line. A tucked thumb can cross
  // the index in the image when making a fist, but it stays inside the palm.
  const wrist = points[0], knuckle = points[9]
  const axisX = (knuckle.x-wrist.x)*aspect, axisY = knuckle.y-wrist.y
  const axisLengthSquared = axisX*axisX + axisY*axisY
  if (axisLengthSquared < .000001) return false
  const alongPalm = (p: Point) => (((p.x-wrist.x)*aspect)*axisX + (p.y-wrist.y)*axisY) / axisLengthSquared
  const knuckleLine = (alongPalm(points[9]) + alongPalm(points[13]) + alongPalm(points[17])) / 3
  if (alongPalm(points[4]) < knuckleLine + .12 || alongPalm(points[8]) < knuckleLine + .12) return false

  const zAt = (start: number, end: number, t: number) => (hand[start].z ?? 0)*(1-t) + (hand[end].z ?? 0)*t
  // Depending on camera angle, contact can project onto either side of the distal joint.
  for (const [a,b] of [[3,4],[2,3]]) {
    for (const [c,d] of [[7,8],[6,7]]) {
      const ax = (points[b].x-points[a].x)*aspect, ay = points[b].y-points[a].y
      const bx = (points[d].x-points[c].x)*aspect, by = points[d].y-points[c].y
      const determinant = ax*by-ay*bx
      if (!determinant || Math.abs(determinant) < .20*Math.hypot(ax,ay)*Math.hypot(bx,by)) continue
      const dx = (points[c].x-points[a].x)*aspect, dy = points[c].y-points[a].y
      const thumb = (dx*by-dy*bx)/determinant, index = (dx*ay-dy*ax)/determinant
      if (thumb < -.04 || thumb > (b === 4 ? .94 : 1.04) || index < -.04 || index > (d === 8 ? .94 : 1.04)) continue
      if (world?.length !== 21 || Math.abs(zAt(a,b,thumb)-zAt(c,d,index)) <= palm*.49) return true
    }
  }
  return false
}
