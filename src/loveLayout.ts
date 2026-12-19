import { Vector3 } from 'three'

// Rasterize the lettering once per layout, then reuse the same targets for
// particles, instanced ornaments and lights. No canvas is drawn on screen.
export function createLoveLayout(compact: boolean, count: number) {
  const lines = compact ? ['I LOVE', 'YOU'] : ['I LOVE YOU']
  const canvas = document.createElement('canvas')
  canvas.width = 1600
  canvas.height = lines.length * 200
  const ctx = canvas.getContext('2d')!
  ctx.font = 'bold 160px Georgia, "Times New Roman", serif'
  ctx.lineWidth = 2.5
  ctx.lineJoin = 'round'
  lines.forEach((line, row) => {
    const advances = Array.from(line, char => ctx.measureText(char).width + 10)
    let x = (canvas.width - advances.reduce((a,b) => a+b, 0) + 10) / 2
    const loveStart = line.indexOf('LOVE')
    for (let i = 0; i < line.length; i++) {
      const rose = loveStart >= 0 && i >= loveStart && i < loveStart + 4
      ctx.fillStyle = ctx.strokeStyle = rose ? '#f00' : '#fff'
      ctx.strokeText(line[i], x, row * 200 + 155)
      ctx.fillText(line[i], x, row * 200 + 155)
      x += advances[i]
    }
  })

  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  const ink: number[] = []
  let left = canvas.width, right = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i+3] < 128) continue
    const x = (i / 4) % canvas.width
    left = Math.min(left, x)
    right = Math.max(right, x)
    ink.push(i / 4)
  }
  const width = right - left + 1
  const centerY = (Math.floor(ink[0] / canvas.width) + Math.floor(ink[ink.length-1] / canvas.width)) / 2
  const targets = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    // Stratified samples keep even the thin serifs continuous.
    const p = ink[Math.floor((i + Math.random()) * ink.length / count)]
    targets[i*4] = (p % canvas.width - (left + right) / 2) / width
    targets[i*4+1] = (centerY - Math.floor(p / canvas.width)) / width
    targets[i*4+2] = (Math.random() - .5) * .018
    targets[i*4+3] = pixels[p*4+1] < 128 ? 1 : 0
  }
  const scratch = new Vector3()
  return {
    targets,
    width: 0,
    // Golden-ratio stride distributes even small batches across every word.
    point(index: number) {
      const offset = Math.floor((index * .61803398875 % 1) * count) * 4
      scratch.fromArray(targets, offset).multiplyScalar(this.width)
      scratch.y += 6 // compensate for the tree group's vertical offset
      return scratch
    }
  }
}

export type LoveLayout = ReturnType<typeof createLoveLayout>
