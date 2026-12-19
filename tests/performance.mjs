// TREE_HAND points to the official MediaPipe thumb_up.jpg. Uses an isolated profile.
import { chromium } from 'playwright-core'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const output = resolve(process.env.TREE_REPORT || '../tree-performance',process.env.TREE_RUN || 'sample')
await mkdir(output,{recursive:true})
const browser = await chromium.launch({channel:'chrome',args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required']})
try {
 const page = await browser.newPage({viewport:{width:1536,height:864},deviceScaleFactor:1.25,permissions:['camera']})
 const errors=[]
 // Isolate delegate contention with the same rendering workload and hand input.
 if(process.env.TREE_FORCE_GPU==='1'){
   const worker=await readFile('public/gesture-worker.js','utf8')
   await page.route('**/gesture-worker.js',route=>route.fulfill({contentType:'application/javascript',body:worker.replace("try { recognizer = await initialize('CPU') }","try { recognizer = await initialize('GPU') }")}))
 }
 page.on('pageerror',e=>errors.push(String(e)))
 await page.route('**/bench-hand.jpg',r=>r.fulfill({path:resolve(process.env.TREE_HAND || '../thumb-up-mediapipe-benchmark.jpg')}))
 await page.route('**/bench-vision.mjs',r=>r.fulfill({path:resolve('node_modules/@mediapipe/tasks-vision/vision_bundle.mjs'),contentType:'application/javascript'}))
 await page.addInitScript(()=>{
   window.workerSamples=[]
   const NativeWorker=window.Worker
   window.Worker=class extends NativeWorker {
     constructor(...args){
       super(...args)
       this.addEventListener('message',({data})=>{
         if(data.type==='sample')window.workerSamples.push({t:data.time,ms:data.ms,roundtrip:performance.now()-data.time,hand:data.points.length>0})
       })
     }
   }
   window.__THREE_DEVTOOLS__=new EventTarget()
   window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
     if (!r.isWebGLRenderer) return
     window.renderer=r
     window.counters={calls:0,triangles:0,submit:0}
     const render=r.render.bind(r)
     r.render=(...args)=>{
       const before=performance.now(), info=r.info.render
       const c=info.calls,t=info.triangles
       render(...args)
       window.counters.calls+=info.calls-(r.info.autoReset?0:c)
       window.counters.triangles+=info.triangles-(r.info.autoReset?0:t)
       window.counters.submit+=performance.now()-before
     }
   })
   navigator.mediaDevices.getUserMedia=async()=>{
     const img=new Image();img.src='/bench-hand.jpg';await img.decode()
     const c=document.createElement('canvas');c.width=640;c.height=480
     const ctx=c.getContext('2d')
     function draw(){ctx.fillStyle='#333';ctx.fillRect(0,0,640,480);const k=Math.min(640/img.width,480/img.height);ctx.drawImage(img,(640-img.width*k)/2,(480-img.height*k)/2,img.width*k,img.height*k)}
     draw(); const timer=setInterval(draw,1000/30),stream=c.captureStream(30)
     const track=stream.getVideoTracks()[0],stop=track.stop.bind(track);track.stop=()=>{clearInterval(timer);stop()}
     return stream
   }
 })
 await page.goto(process.env.TREE_URL || 'http://127.0.0.1:5188/')
 await page.getByRole('heading',{name:'Merry Christmas'}).waitFor()
 if (!(await page.getByRole('button',{name:'我的相册',exact:true}).count())) await page.keyboard.press('h')
 const btn=name=>page.getByRole('button',{name,exact:true})
 await btn('我的相册').click()
 const data=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=512;c.height=384;const ctx=c.getContext('2d');ctx.fillStyle='#375967';ctx.fillRect(0,0,512,384);ctx.fillStyle='#edcd98';ctx.fillRect(120,80,180,220);return c.toDataURL().split(',')[1]})
 await page.locator('input[type=file]').setInputFiles(Array.from({length:24},(_,i)=>({name:'Photo-'+i+'.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')})))
 await btn('查看 Photo-23.png').waitFor();await btn('关闭相册').click()
 async function sample(name){
   await page.waitForTimeout(4200)
   const m=await page.evaluate(async()=>{
     const percentile=(a,p)=>a.sort((x,y)=>x-y)[Math.floor((a.length-1)*p)]
     const r=window.renderer,gl=r.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info')
     const times=[],calls=[],tri=[],submit=[]
     let last=await new Promise(requestAnimationFrame),old={...window.counters}
     const start=last
     while(last-start<6000){
       const now=await new Promise(requestAnimationFrame),next={...window.counters}
       times.push(now-last);calls.push(next.calls-old.calls);tri.push(next.triangles-old.triangles);submit.push(next.submit-old.submit);last=now;old=next
     }
     return {fps:+(times.length*1000/(last-start)).toFixed(1),p95ms:+percentile(times,.95).toFixed(1),p99ms:+percentile(times,.99).toFixed(1),maxMs:+Math.max(...times).toFixed(1),over50:times.filter(ms=>ms>50).length,calls:percentile(calls,.5),triangles:percentile(tri,.5),submitMs:+percentile(submit,.5).toFixed(2),textures:r.info.memory.textures,geometries:r.info.memory.geometries,dpr:r.getPixelRatio(),buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],renderer:gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)}
   })
   if(name==='camera') {
     const samples=await page.evaluate(()=>window.workerSamples.filter(s=>performance.now()-s.t<6000))
     if(samples.length>2){
       const values=key=>samples.map(s=>s[key]).sort((a,b)=>a-b)
       const p95=key=>+values(key)[Math.floor(samples.length*.95)].toFixed(1)
       Object.assign(m,{inferenceP95ms:p95('ms'),resultP95ms:p95('roundtrip'),handHits:samples.filter(s=>s.hand).length,samples:samples.length,
         measuredHz:+((samples.length-1)*1000/(samples.at(-1).t-samples[0].t)).toFixed(1)})
     }
   }
   console.log(name,m);await page.screenshot({path:output+'/'+name+'.png'});return m
 }
 const metrics={}
 metrics.formed=await sample('formed')
 await btn('散开圣诞树').click();metrics.chaos=await sample('chaos')
 await btn('开启手势').click();await page.getByRole('status').filter({hasText:'手势已开启'}).waitFor({timeout:90000})
 metrics.camera=await sample('camera')
 const panel=btn('性能信息')
 if(await panel.count()){await panel.click();await page.waitForTimeout(750);metrics.debug=await page.locator('.perf-panel').innerText()}
 await btn('关闭手势').click()
 if(process.env.TREE_DELEGATES==='1'){
   metrics.delegates=await page.evaluate(async()=>{
     const {GestureRecognizer,FilesetResolver}=await import('/bench-vision.mjs')
     const img=new Image();img.src='/bench-hand.jpg';await img.decode()
     const c=document.createElement('canvas');c.width=640;c.height=480;const k=Math.min(640/img.width,480/img.height)
     c.getContext('2d').drawImage(img,(640-img.width*k)/2,(480-img.height*k)/2,img.width*k,img.height*k)
     const results={}
     for(const delegate of ['GPU','CPU']){
       const model=await GestureRecognizer.createFromOptions(await FilesetResolver.forVisionTasks('/mediapipe/wasm'),{baseOptions:{delegate,modelAssetPath:'/mediapipe/models/gesture_recognizer.task'},runningMode:'VIDEO',numHands:1})
       const durations=[];let hits=0
       try {for(let i=0;i<45;i++){await new Promise(requestAnimationFrame);const t=performance.now();const r=model.recognizeForVideo(c,t);if(i>=5){durations.push(performance.now()-t);if(r.landmarks.length)hits++}}}
       finally{model.close()}
       durations.sort((a,b)=>a-b);results[delegate]={median:durations[20],p95:durations[37],hits}
     }
     return results
   });console.log(metrics.delegates)
 }
 await writeFile(output+'/metrics.json',JSON.stringify(metrics,null,2));assert.deepEqual(errors,[])
}finally{await browser.close()}
