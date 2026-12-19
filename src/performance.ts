// Hot-loop samples live outside React. Only an open diagnostics panel polls them.
export const stats = {
  fps: 0, renderMs: 0, width: 0, height: 0, dpr: 1, quality: '标准',
  gesture: '关闭', delegate: '—', inferenceMs: 0, resultMs: 0, recognitionHz: 0,
}

// Bound full-screen render targets on high-DPI screens as well as slow devices.
export const profiles = [
  { name: '精简', ratio: .72, pixels: 850000, snow: 420, stars: 1500 },
  { name: '均衡', ratio: .9, pixels: 1350000, snow: 840, stars: 2600 },
  { name: '精致', ratio: 1.25, pixels: 2100000, snow: 1500, stars: 4400 },
]
