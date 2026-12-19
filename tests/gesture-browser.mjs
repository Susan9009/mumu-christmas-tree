import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import assert from 'node:assert/strict'

// Serve a private test instance. Only the landmark producer is replaced in the
// test tab. The real camera-element lifecycle, sampling, latch, R3F and viewer run.
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'] })
  const page = await browser.newPage({ viewport:{width:1000,height:700}, permissions:['camera'] })
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  await page.addInitScript(() => {
    // Block full-size PNG decoding on demand; the WebP tree previews remain available.
    window.originals = new Set()
    const createURL=URL.createObjectURL.bind(URL)
    URL.createObjectURL=blob=>{
      const url=createURL(blob)
      if(blob.type==='image/png')window.originals.add(url)
      return url
    }
    const decode=HTMLImageElement.prototype.decode
    HTMLImageElement.prototype.decode=async function(){
      if(window.decodeGate && window.originals.has(this.src))await window.decodeGate
      return decode.call(this)
    }
    window.__THREE_DEVTOOLS__ = new EventTarget()
    window.testScenes = []
    window.__THREE_DEVTOOLS__.addEventListener('observe', e => { if(e.detail.isScene) window.testScenes.push(e.detail) })
  })
  await page.addInitScript(() => {
    // Test only the worker boundary; the capture scheduler and gesture controller remain real.
    const OriginalWorker = window.Worker
    window.Worker = class {
      constructor(url,options) {
        if (!String(url).includes('gesture-worker.js')) return new OriginalWorker(url,options)
      }
      postMessage(message) {
        if (message.type === 'init') {
          queueMicrotask(()=>this.onmessage({data:{type:'ready',delegate:'REPLAY'}}));return
        }
        const sample = window.hand
        const points = sample ? Array.from({length:21},()=>({x:sample.x ?? .5,y:sample.y ?? .5})) : []
        if (sample) {
          points[9].y += .16
          points[8].x += .16 * sample.ratio * (message.frame.displayHeight ?? message.frame.height) / (message.frame.displayWidth ?? message.frame.width)
        }
        const crossed = sample?.name==='FingerHeart' || sample?.name==='FistCrossing'
        if(crossed){
          for(const p of points){p.x=.48;p.y=.66}
          points[3]={x:.44,y:.44};points[4]={x:.55,y:.36}
          points[5]={x:.49,y:.55};points[6]={x:.49,y:.48}
          points[7]={x:.49,y:.39};points[8]={x:.49,y:.34}
          for(const i of [9,13,17]){
            points[i].y=.52;points[i+1].y=.46;points[i+3].y=.55
          }
        }
        message.frame.close()
        const world = points.map(p=>({x:p.x,y:p.y,z:0}))
        const victory = sample?.name==='Victory' || sample?.name==='UnlabelledV'
        if(victory){
          world[0]={x:0,y:0,z:0}; world[4]={x:.02,y:.07,z:0}
          for (const base of [5,9,13,17]) {
            const x=(base-9)*.005
            world[base]={x,y:.08,z:0}
            world[base+1]={x,y:.11,z:0}
            world[base+3]={x,y:.065,z:0}
          }
          world[8]={x:-.042,y:.154,z:0}; world[12]={x:.023,y:.165,z:0}
        }
        if(sample?.curled){
          world[0]={x:0,y:0,z:0}; world[9]={x:0,y:.08,z:0}
          world[12]={x:0,y:.17,z:0}
          world[13]={x:.02,y:.08,z:0};world[16]={x:.02,y:sample.folded?.075:.16,z:0}
          world[5]={x:.03,y:.07,z:0}; world[6]={x:.03,y:.11,z:0}
          world[8]={x:.03,y:.118,z:.026}; world[4]={x:.03+(sample.worldRatio ?? sample.ratio)*.08,y:.118,z:.026}
        }
        const name=sample?.name==='FingerHeart'?'None':sample?.name==='FistCrossing'?'Closed_Fist':sample?.name || ''
        queueMicrotask(()=>this.onmessage({data:{type:'sample',time:message.time,ms:0,delegate:'REPLAY',points,world:sample?.curled || crossed || victory ? world : [],name:name==='UnlabelledV'?'None':name,score:.96}}))
      }
      terminate(){}
    }
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.getByRole('heading',{name:'Merry Christmas'}).waitFor()
  await page.keyboard.press('h')
  const btn = name => page.getByRole('button',{name,exact:true})
  const viewer = page.getByRole('dialog',{name:'照片查看器'})
  await btn('我的相册').click()
  const image = await page.evaluate(() => {
    const c=document.createElement('canvas'); c.width=240; c.height=120
    return c.toDataURL().split(',')[1]
  })
  const names=['a.png','b.png','c.png']
  await page.locator('input[type=file]').setInputFiles(names.map(name=>({name,mimeType:'image/png',buffer:Buffer.from(image,'base64')})))
  await btn('查看 c.png').waitFor()
  await btn('关闭相册').click(); await btn('开启手势').click()
  await page.getByRole('status').filter({hasText:'手势已开启'}).waitFor()
  await page.keyboard.press('h')
  await btn('我的相册').waitFor({state:'hidden'})
  const hand = (name,ratio,x=.5,y=.5,curled=false) => page.evaluate(sample=>{window.hand=sample},{name,ratio,x,y,curled})
  const treeAngle = (axis='y') => page.evaluate(axis => {
    const s = window.testScenes.find(s=>s.children.some(c=>c.isPerspectiveCamera))
    return s.children.find(c=>c.isGroup && c.position.y===-6).rotation[axis]
  },axis)
  const spinOver = async ms => {
    const start = await treeAngle()
    await page.waitForTimeout(ms)
    const end = await treeAngle()
    return ((end-start+Math.PI*3)%(Math.PI*2))-Math.PI
  }
  if (process.env.TREE_LATENCY) {
    // From changing the simulated hand to the first rendered frames crossing
    // 10% and 90% of each particle morph. Excludes camera and model latency.
    await page.waitForTimeout(1100)
    const rows = await page.evaluate(async () => {
      let material
      for (const scene of window.testScenes) scene.traverse(o=>{
        if(o.material?.uniforms?.uLove)material=o.material
      })
      const u=material.uniforms
      const amount=name=>{
        const p=u.uProgress.value, h=u.uHeart.value, l=u.uLove.value
        return {Open_Palm:1-p-l,Closed_Fist:p-h,FingerHeart:h,Victory:l}[name]
      }
      const results={}
      for (let i=0;i<5;i++){
        for (const name of ['Open_Palm','FingerHeart','Victory','Closed_Fist']){
          const start=performance.now()
          window.hand={name,ratio:name==='Closed_Fist'?.18:.85,x:.5,y:.5}
          let onset
          while(true){
            await new Promise(requestAnimationFrame)
            const ms=Math.round(performance.now()-start)
            if(ms>2500)throw Error('Morph timeout: '+name)
            if(amount(name)>=.10)onset??=ms
            if(amount(name)>=.90){
              (results[name]??=[]).push([onset,ms])
              break
            }
          }
          await new Promise(r=>setTimeout(r,125+i*13))
        }
      }
      return Object.entries(results).map(([name,pairs])=>({
        name,median10:pairs.map(p=>p[0]).sort((a,b)=>a-b)[2],
        median90:pairs.map(p=>p[1]).sort((a,b)=>a-b)[2],samples:JSON.stringify(pairs)
      }))
    })
    console.table(rows)
    assert.equal(await viewer.isVisible(),false)
  }
  const seen=[]
  for (const [name,button] of [['Open_Palm','聚合圣诞树'],['Closed_Fist','散开圣诞树']]) {
    await hand(name, name==='Closed_Fist' ? .25 : .85)
    if (name==='Open_Palm') {
      await page.waitForTimeout(450)
      assert.ok(await spinOver(500)>.10,'gesture starts automatic spin with controls hidden')
      await page.keyboard.press('h')
    }
    await btn(button).waitFor()
    if (name==='Open_Palm') {
      assert.ok(await spinOver(500)>.10,'stationary open palm starts automatic spin')
      await hand('Open_Palm',.85,.78,.73)
      assert.ok(await spinOver(500)>.12 && Math.abs(await treeAngle('x'))<.01,'hand position does not steer the scattered tree')
      await page.evaluate(()=>{window.hand=null})
      assert.ok(await spinOver(500)>.12,'automatic spin survives tracking loss')
    } else {
      await page.waitForTimeout(360)
      assert.ok(await page.evaluate(()=>window.testScenes.some(scene=>{
        let formed=false; scene.traverse(o=>{if(o.material?.uniforms?.uProgress?.value>.93)formed=true});return formed
      })), 'fist rapidly gathers the foliage')
    }
    await hand('None',.35); await page.waitForTimeout(220)
    assert.equal(await viewer.isVisible(),false,'nearby fingertips or classified poses must not open a photo')
    await hand(name==='Open_Palm'?'Open_Palm':'None',.85); await page.waitForTimeout(180)
    const latency = await page.evaluate(async palm=>{
      const start=performance.now()
      window.hand={name:palm?'Open_Palm':'None',ratio:.12,x:.5,curled:true}
      let dialogMs, visibleMs
      while(performance.now()-start<2500){
        await new Promise(requestAnimationFrame)
        const now=Math.round(performance.now()-start)
        const el=document.querySelector('.viewer[open] img:not(.outgoing)')
        if(!el) continue
        dialogMs ??= now
        if(!el.naturalWidth || getComputedStyle(el).visibility==='hidden') continue
        visibleMs ??= now
        if(el.getBoundingClientRect().width>innerWidth*.40)return {dialogMs,visibleMs,readableMs:now}
      }
      throw Error('photo did not become readable within 2.5 seconds')
    },name==='Open_Palm')
    console.log(name,'replay latency',latency)
    assert.ok(latency.readableMs < 350, 'confirmed contact should show an enlarged photo without waiting for the palm label')
    await viewer.waitFor()
    await page.waitForTimeout(700)
    const picture=viewer.locator('img:not(.outgoing)')
    seen.push(await picture.getAttribute('alt'))
    const box = await picture.boundingBox()
    assert.ok(box.width>420 && Math.abs(box.x+box.width/2-500)<2)
    assert.equal(await viewer.getByRole('button',{name:'关闭照片'}).count(),0)
    assert.equal(await viewer.evaluate(dialog => getComputedStyle(dialog).outlineStyle),'none')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    assert.equal(await viewer.isVisible(),false,'held pinch must not reopen after close')
    await hand('None',.8); await page.waitForTimeout(470)
    await hand('None',.12,.5,.5,true); await viewer.waitFor()
    seen.push(await picture.getAttribute('alt'))
    await page.evaluate(()=>{window.hand=null}); await page.waitForTimeout(180)
    assert.equal(await viewer.isVisible(),true,'brief tracking loss keeps the photo open')
    await hand('None',.12,.5,.5,true); await page.waitForTimeout(160)
    await hand('None',.85)
    await page.locator('.viewer.returning').waitFor({timeout:1500})
    await viewer.waitFor({state:'hidden',timeout:1500})

  }
  assert.deepEqual(seen,[...names,names[0]])
  await hand('Open_Palm',.85); await btn('聚合圣诞树').waitFor()
  await page.evaluate(()=>{
    window.decodeGate=new Promise(resolve=>{window.releaseDecode=resolve})
    window.hand={name:'Open_Palm',ratio:.12,x:.5,curled:true}
  })
  await viewer.waitFor({timeout:1500})
  await page.waitForFunction(()=>{
    const el=document.querySelector('.viewer img:not(.outgoing)')
    return el?.naturalWidth && getComputedStyle(el).visibility==='visible' && !window.originals.has(el.src)
  })
  await page.waitForTimeout(420)
  assert.equal(await viewer.isVisible(),true,'held contact survives a stale palm label')
  await page.evaluate(()=>{window.releaseDecode();window.decodeGate=null})
  await page.waitForFunction(()=>window.originals.has(document.querySelector('.viewer img:not(.outgoing)')?.src))
  const duringPhoto = await spinOver(600)
  assert.ok(duringPhoto>.02 && duringPhoto<.12,'background keeps turning slowly while the photo is held')
  await hand('Open_Palm',.85)
  await viewer.waitFor({state:'hidden'})
  await page.waitForTimeout(250)
  assert.ok(await spinOver(600) > duringPhoto * 2,'spin speeds up again after returning the photo')
  const rapid = await page.evaluate(async()=>{
    const waitFor=async condition=>{
      const start=performance.now()
      while (!condition()){
        if(performance.now()-start>1500)throw Error('rapid pinch transition timed out')
        await new Promise(requestAnimationFrame)
      }
    }
    const next=()=>{window.hand={name:'Pointing_Up',ratio:.22,worldRatio:.34,x:.5,curled:true}}
    const picture=()=>document.querySelector('.viewer[open] img:not(.outgoing)')
    next()
    await waitFor(picture)
    const result=[picture().alt]
    for(let i=0;i<4;i++){
      window.hand={name:'None',ratio:.38,x:.5}
      await waitFor(()=>document.querySelector('.viewer.returning'))
      const start=performance.now()
      next()
      await waitFor(()=>{
        if(!picture())throw Error('previous photo closed before the next pinch took over')
        return picture().alt!==result.at(-1)
      })
      result.push(picture().alt)
      if(performance.now()-start>=280)throw Error('next pinch waited for the return animation')
    }
    return result
  })
  assert.deepEqual(rapid,['c.png','a.png','b.png','c.png','a.png'])
  await hand('Closed_Fist',.12)
  await viewer.waitFor({state:'hidden',timeout:1500})
  await btn('散开圣诞树').waitFor({timeout:1500})
  await hand('Open_Palm',.85)
  await btn('聚合圣诞树').waitFor({timeout:1500})
  const heartMix = async visible => page.waitForFunction(visible=>{
    let heart
    for(const scene of window.testScenes)scene.traverse(o=>{
      if(o.material?.uniforms?.uHeart)heart=o.material.uniforms.uHeart.value
    })
    return visible ? heart>.95 : heart<.05
  },visible)
  await hand('FingerHeart',0)
  await heartMix(true)
  assert.equal(await viewer.isVisible(),false,'crossed fingers form the heart without opening a photo')
  const depth = await page.evaluate(()=>{
    let heart
    for(const scene of window.testScenes)scene.traverse(o=>{
      const attribute=o.geometry?.getAttribute('aHeartPos')
      if(attribute)heart=attribute
    })
    let min=Infinity,max=-Infinity
    for(let i=0;i<heart.count;i++){
      const z=heart.getZ(i)
      min=Math.min(min,z)
      max=Math.max(max,z)
    }
    return max-min
  })
  assert.ok(depth > 12,'heart has rounded volume through its depth')
  const heartSpin = await spinOver(650)
  assert.ok(Math.abs(heartSpin - .65 * Math.PI / 5) < .16,'whole heart spins at about one turn per ten seconds')
  const loveMix = visible => page.waitForFunction(visible=>{
    let love
    for(const scene of window.testScenes)scene.traverse(o=>{
      if(o.material?.uniforms?.uLove)love=o.material.uniforms.uLove.value
    })
    return visible ? love>.995 : love<.005
  },visible,{timeout:3500})
  await hand('Victory',.85)
  await loveMix(true)
  await page.evaluate(()=>{window.hand=null})
  await page.waitForTimeout(400)
  await loveMix(true)
  assert.ok(Math.abs(await treeAngle())<.015,'letters face forward after the spinning heart')
  assert.equal(await viewer.isVisible(),false,'victory does not grab a photo')
  if(process.env.TREE_LOVE_SHOT){
    await page.keyboard.press('h')
    for(const [width,height] of [[1440,810],[390,844],[1000,700]]){
      await page.setViewportSize({width,height})
      await page.waitForTimeout(900)
      await page.screenshot({path:process.env.TREE_LOVE_SHOT + width + '.png'})
    }
    await page.keyboard.press('h')
  }
  await hand('Open_Palm',.85)
  await loveMix(false)
  assert.ok(await spinOver(500)>.10,'palm scatters the letters')
  await hand('UnlabelledV',.85)
  await loveMix(true)
  assert.ok(Math.abs(await treeAngle())<.015,'landmarks alone form letters after scatter')
  await hand('Closed_Fist',.12)
  await loveMix(false)
  await btn('散开圣诞树').waitFor({timeout:1500})
  assert.equal(await viewer.isVisible(),false,'fist exits the lettering without a photo')
  await hand('FingerHeart',0)
  await heartMix(true)
  if(process.env.TREE_HEART_SHOT){
    await page.keyboard.press('h')
    await page.screenshot({path:process.env.TREE_HEART_SHOT})
  }
  await hand('FistCrossing',.12)
  await heartMix(false)
  assert.equal(await viewer.isVisible(),false,'a classified fist wins over overlapping finger segments')
  await hand('FingerHeart',0)
  await heartMix(true)
  await hand('None',.12,.5,.5,true)
  await page.waitForTimeout(260)
  assert.equal(await viewer.isVisible(),false,'ending a heart with close fingertips requires a fresh release')
  await hand('Open_Palm',.85)
  await page.waitForTimeout(200)
  await page.evaluate(()=>{window.hand={name:'None',ratio:.12,x:.5,curled:true,folded:true}})
  await page.waitForTimeout(260)
  assert.equal(await viewer.isVisible(),false,'folded spare fingers inhibit accidental grab')
  await hand('None',.12,.5,.5,true)
  await viewer.waitFor({timeout:1500})
  // Interrupt the photo and each morph with a new pose well before settling.
  await page.evaluate(async()=>{
    let u
    for(const scene of window.testScenes)scene.traverse(o=>{
      if(o.material?.uniforms?.uLove)u=o.material.uniforms
    })
    for(const name of ['Victory','FingerHeart','Closed_Fist','Open_Palm','Victory','Closed_Fist']){
      window.hand={name,ratio:name==='Closed_Fist'?.12:.85,x:.5,y:.5}
      const start=performance.now()
      for(;;){
        await new Promise(requestAnimationFrame)
        const p=u.uProgress.value,h=u.uHeart.value,l=u.uLove.value
        const weights={Open_Palm:1-p-l,Closed_Fist:p-h,FingerHeart:h,Victory:l}
        if(Math.min(...Object.values(weights))<-.0001)throw Error('Invalid morph weights')
        if(weights[name]>.55)break
        if(performance.now()-start>500)throw Error('Stuck switching to '+name)
      }
    }
  })
  await viewer.waitFor({state:'hidden',timeout:900})
  await btn('散开圣诞树').waitFor({timeout:900})
  assert.deepEqual(errors,[])
  console.log('PASS gesture replay, animated return, and rapid successive pinches without closing between photos.')
} finally { await browser?.close(); await server.close() }
