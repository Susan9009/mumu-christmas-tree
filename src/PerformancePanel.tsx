import { useEffect, useState } from 'react'
import { stats } from './performance'
export function PerformancePanel() {
  const [value, setValue] = useState({ ...stats })
  useEffect(() => {
    const timer = setInterval(() => setValue({ ...stats }), 500)
    return () => clearInterval(timer)
  }, [])
  return <aside className="perf-panel" aria-label="实时性能">
    <strong>{value.fps.toFixed(0)} FPS · {value.quality}</strong>
    <span>绘制 {value.width} × {value.height} · DPR {value.dpr.toFixed(2)}</span>
    <span>渲染提交 {value.renderMs.toFixed(1)} ms</span>
    <span>手势 {value.gesture} · {value.delegate}</span>
    <span>识别 {value.recognitionHz.toFixed(1)} Hz · 推理 {value.inferenceMs.toFixed(1)} ms</span>
    <span>取帧到结果 {value.resultMs.toFixed(1)} ms</span>
  </aside>
}
