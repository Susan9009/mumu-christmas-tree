import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { stats, profiles } from './performance'

export function RenderBudget({ level, change }: { level: number; change: (n: number) => void }) {
  const sample = useRef({ start: 0, time: 0, cpu: 0, frames: 0, fast: 0, slow: 0 })
  useFrame(() => { sample.current.start = performance.now() }, -100)
  // The original composer renders at priority 1. Measure submission after its final pass.
  useFrame(({ gl, size, setDpr }, delta) => {
    const s = sample.current, profile = profiles[level]
    const dpr = Math.min(devicePixelRatio, profile.ratio, Math.sqrt(profile.pixels / Math.max(1, size.width * size.height)))
    if (Math.abs(gl.getPixelRatio() - dpr) > .012) setDpr(dpr)
    if (document.hidden || delta > 1) { s.time = s.frames = s.cpu = s.fast = s.slow = 0; return }
    s.time += delta; s.frames++; s.cpu += performance.now() - s.start
    if (s.time < 1) return
    stats.fps = s.frames / s.time; stats.renderMs = s.cpu / s.frames
    stats.width = gl.domElement.width; stats.height = gl.domElement.height
    stats.dpr = gl.getPixelRatio(); stats.quality = profile.name
    s.slow = stats.fps < 35 ? s.slow + 1 : 0
    s.fast = stats.fps > 54 ? s.fast + 1 : 0
    if (s.slow >= 2 && level > 0) { change(level - 1); s.fast = s.slow = 0 }
    else if (s.fast >= 12 && level < profiles.length - 1) { change(level + 1); s.fast = s.slow = 0 }
    s.frames = s.time = s.cpu = 0
  }, 2)
  return null
}
