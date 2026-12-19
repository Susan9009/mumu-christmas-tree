import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const url = process.env.TREE_URL || 'http://127.0.0.1:5188'
const browser = await chromium.launch({ channel: 'chrome', headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] })
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['camera'] })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => { if (/THREE.WebGLProgram: Shader Error/.test(msg.text())) errors.push(msg.text()) })
  const remote = new Set()
  page.on('request', req => { if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== new URL(url).origin) remote.add(req.url()) })
  await page.addInitScript(() => {
    // Observe the production scene using Three.js's own devtools event, only inside this test.
    window.__THREE_DEVTOOLS__ = new EventTarget()
    window.testScenes = []
    window.__THREE_DEVTOOLS__.addEventListener('observe', e => {
      if (e.detail.isScene) window.testScenes.push(e.detail)
      if (e.detail.isWebGLRenderer) window.testRenderer = e.detail
    })
  })
  await page.goto(url)
  await page.getByRole('heading',{name:'Merry Christmas'}).waitFor()
  assert.equal(await page.getByRole('button').count(),0,'scene controls start hidden')
  assert.equal(await page.locator('.album-summary').count(),0)
  await page.keyboard.press('h')
  const button = name => page.getByRole('button', { name, exact: true })
  const manager = page.getByRole('dialog', { name: '我的圣诞相册' })
  const viewer = page.getByRole('dialog', { name: '照片查看器' })
  await page.waitForFunction(() => window.testScenes.some(s => s.children.some(c => c.isPerspectiveCamera)), null, {timeout:60000})
  await page.waitForFunction(() => document.fonts.check('18px "Great Vibes"'))
  await page.evaluate(() => new Promise(r => setTimeout(r,2600)))
  const perf = await page.evaluate(async () => {
    const samples = []
    let prev = await new Promise(requestAnimationFrame)
    for (let i = 0; i < 50; ++i) {
      const now = await new Promise(requestAnimationFrame); samples.push(now-prev); prev = now
    }
    const gl = window.testRenderer.getContext()
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    return { renderer: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
      medianFps: Math.round(1000/samples.sort((a,b)=>a-b)[25]), viewport:[innerWidth,innerHeight], dpr:window.testRenderer.getPixelRatio() }
  })
  console.log('Chrome render sample', perf)
  if (process.env.TREE_SHOTS) {
    await mkdir(process.env.TREE_SHOTS,{recursive:true})
    await page.screenshot({path:process.env.TREE_SHOTS+'/tree.png'})
  }
  await button('我的相册').click()
  const files = []
  for (const [name,w,h,color] of [['横幅',750,330,'#ab4129'],['竖幅',300,700,'#345e54'],['方幅',480,480,'#434d79']]) {
    const data = await page.evaluate(({w,h,color}) => {
      const canvas = document.createElement('canvas'); canvas.width=w; canvas.height=h
      const ctx=canvas.getContext('2d'); ctx.fillStyle=color; ctx.fillRect(0,0,w,h)
      ctx.fillStyle='#ffe6a4'; ctx.beginPath(); ctx.arc(w*.5,h*.5,Math.min(w,h)*.25,0,7); ctx.fill()
      return canvas.toDataURL('image/png').split(',')[1]
    }, {w,h,color})
    files.push({ name:name+'.png',mimeType:'image/png',buffer:Buffer.from(data,'base64') })
  }
  await manager.locator('input[type=file]').setInputFiles([...files,{name:'损坏.png',mimeType:'image/png',buffer:Buffer.from('invalid')}])
  await page.getByText('无法读取以下图片：损坏.png').waitFor()
  assert.equal(await manager.locator('article').count(),3)
  await button('查看 横幅.png').click()
  await viewer.waitFor()
  async function checkPhoto(name,ratio) {
    const el = viewer.getByRole('img',{name,exact:true})
    await el.waitFor(); await el.evaluate(async img => { await img.decode(); await new Promise(requestAnimationFrame); await Promise.all(img.getAnimations().map(a=>a.finished.catch(()=>{}))) })
    const rect = await el.boundingBox()
    assert.ok(Math.abs((rect.width-6)/(rect.height-6)-ratio)<.02)
    assert.ok(Math.abs(rect.x+rect.width/2-640)<2 && Math.abs(rect.y+rect.height/2-400)<2)
    assert.ok(rect.width-6 <= 1280*.72+1 && rect.height-6 <= 800*.6+1)
  }
  await checkPhoto('横幅.png',750/330)
  assert.equal(await viewer.locator('button').count(),1)
  const backdrop = await viewer.evaluate(el => {
    const style = getComputedStyle(el,'::backdrop')
    return [style.backgroundColor,style.backdropFilter]
  })
  assert.deepEqual(backdrop,['rgba(0, 0, 0, 0)','none'])
  assert.match(await viewer.getByRole('img',{name:'横幅.png'}).evaluate(el=>getComputedStyle(el).borderImageSource), /holiday-frame\.svg/)
  const frameAsset = await page.request.get(new URL('scene/holiday-frame.svg',page.url()).href)
  assert.ok(frameAsset.ok() && frameAsset.headers()['content-type']?.includes('image/svg+xml'))
  if (process.env.TREE_SHOTS) await page.screenshot({path:process.env.TREE_SHOTS+'/holiday-photo.png'})
  await page.keyboard.press('ArrowRight'); await checkPhoto('竖幅.png',300/700)
  await page.keyboard.press('ArrowRight'); await checkPhoto('方幅.png',1)
  await page.keyboard.press('ArrowRight'); await checkPhoto('横幅.png',750/330)
  await page.keyboard.press('Escape'); await viewer.waitFor({state:'hidden'})
  assert.equal(await manager.getByRole('button',{name:/树顶/}).count(),0)
  await page.reload()
  await page.getByRole('heading',{name:'Merry Christmas'}).waitFor()
  await page.keyboard.press('h')
  await button('我的相册').click(); await button('查看 竖幅.png').waitFor()
  assert.equal(await manager.locator('article').count(),3)
  await button('关闭相册').click()
  await page.waitForFunction(()=>{
    const ids = new Set()
    let starHasPhoto = false
    for (const scene of window.testScenes) scene.traverse(o=>{
      if (o.isGroup && o.userData.photoId) ids.add(o.userData.photoId)
      if (o.isMesh && o.userData.photoId) starHasPhoto = true
    })
    return ids.size===3 && !starHasPhoto
  })
  // Read the actual rendered photo material, including its uniforms and texture binding.
  // Sample the two-tone image through both faces of the same tree ornament.
  await page.waitForFunction(()=>window.testScenes.some(s=>{
    let ok=false; s.traverse(o=>{if(o.material?.uniforms?.ready?.value===1)ok=true});return ok
  }))
  const contrasts = await page.evaluate(()=>{
    const scene=window.testScenes.find(s=>s.children.some(c=>c.isPerspectiveCamera))
    let paper
    scene.traverse(o=>{if(o.material?.uniforms?.ready?.value===1)paper=o})
    const renderer=window.testRenderer, gl=renderer.getContext()
    const isolated=scene.clone(false), camera=scene.children.find(o=>o.isPerspectiveCamera).clone()
    camera.position.set(0,0,2);camera.lookAt(0,0,0);camera.updateMatrixWorld()
    const mesh=paper.clone(false);mesh.position.set(0,0,0);isolated.add(mesh)
    const extent=mesh.material.uniforms.extent.value
    const center=mesh.position.clone().set(0,.15,0)
    const edge=center.clone();edge.x+=extent.x*.41;edge.y+=extent.y*.38
    const sample=point=>{
      const pos=point.clone().project(camera),color=new Uint8Array(4)
      gl.readPixels(Math.floor((pos.x+1)*gl.drawingBufferWidth/2),Math.floor((pos.y+1)*gl.drawingBufferHeight/2),1,1,gl.RGBA,gl.UNSIGNED_BYTE,color)
      return color
    }
    return [0,Math.PI].map(angle=>{
      mesh.rotation.y=angle;renderer.setRenderTarget(null);renderer.render(isolated,camera)
      const a=sample(center),b=sample(edge)
      return Math.max(...[0,1,2].map(i=>Math.abs(a[i]-b[i])))
    })
  })
  assert.ok(contrasts.every(c=>c>40),'photo pattern must be visible on front and back: '+contrasts)
  // Project a live tree ornament, then dispatch an ordinary OS-style mouse double click at it.
  for (const state of ['散开圣诞树','聚合圣诞树']) {
    await button(state).click()
    await page.waitForTimeout(2300)
    let opened = false
    for (let retry=0;retry<12 && !opened;retry++) {
      const coords = await page.evaluate(retry => {
        const scene = window.testScenes.find(s => s.children.some(c => c.isPerspectiveCamera) && s.children.some(c=>c.isGroup))
        const camera = scene.children.find(c=>c.isPerspectiveCamera)
        const choices=[]
        scene.traverseVisible(o=>{
          if (!o.parent?.userData.photoId || !o.isMesh) return
          const project = (x,y) => o.localToWorld(o.position.clone().set(x,y,0)).project(camera)
          const pos=project(0,.15), a=project(.5,.15), b=project(0,.65)
          const area=Math.abs((a.x-pos.x)*(b.y-pos.y)-(a.y-pos.y)*(b.x-pos.x))
          if(Math.abs(pos.x)<.85 && Math.abs(pos.y)<.72 && Math.abs(pos.z)<1) choices.push({x:(1+pos.x)*innerWidth/2,y:(1-pos.y)*innerHeight/2,area})
        })
        return choices.sort((a,b)=>b.area-a.area)[retry%Math.min(3,choices.length)]
      }, retry)
      if (!coords) continue
      await page.mouse.dblclick(coords.x,coords.y)
      opened=await viewer.isVisible()
    }
    assert.ok(opened,'3D double click in state after '+state)
    if (state === '散开圣诞树') {
      await viewer.locator('img:not(.outgoing)').dblclick()
      await viewer.waitFor({state:'hidden'})
    } else await button('关闭照片').click()
  }
  await button('手势预览').click()
  assert.equal(await page.locator('.camera-preview').count(),0,'preview alone does not start a camera')
  await button('开启手势').click()
  await page.locator('.camera-preview').waitFor({state:'visible',timeout:90000})
  await page.getByRole('status').filter({hasText:'等待手掌进入画面'}).waitFor({timeout:30000})
  const trackId = () => page.locator('.camera-preview video').evaluate(video=>video.srcObject?.getVideoTracks()[0]?.id)
  const started = await trackId()
  assert.ok(started)
  await page.keyboard.press('h')
  await button('手势预览').waitFor({state:'hidden'})
  assert.equal(await page.locator('.camera-preview').isVisible(),true)
  await page.keyboard.press('p')
  await page.locator('.camera-preview').waitFor({state:'hidden'})
  assert.equal(await trackId(),started)
  await page.keyboard.press('h')
  await button('关闭手势').click()
  await button('我的相册').click()
  await manager.locator('article').first().getByRole('button',{name:'移除'}).click()
  await page.waitForFunction(()=>document.querySelectorAll('.album-grid article').length===2)
  await button('清空相册').click(); await button('保留').click()
  assert.equal(await manager.locator('article').count(),2)
  await button('清空相册').click(); await button('确认清空').click()
  await page.getByText('选择一张或多张照片，把回忆挂上圣诞树。').waitFor()
  // The upstream v1 schema stored originals without previews. Exercise its read path.
  await page.evaluate(async b64 => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
    await new Promise((resolve,reject) => {
      const request = indexedDB.open('christmas-tree',1)
      request.onsuccess = () => {
        const db=request.result
        const tx=db.transaction(['photos','meta'],'readwrite')
        tx.objectStore('photos').put({id:'legacy',name:'旧相片.png',type:'image/png',blob:new Blob([bytes],{type:'image/png'})})
        tx.objectStore('meta').put({topId:'legacy',order:['legacy']},'config')
        tx.oncomplete=()=>{db.close();resolve()}; tx.onabort=()=>reject(tx.error)
      }
      request.onerror=()=>reject(request.error)
    })
  },files[0].buffer.toString('base64'))
  await page.reload()
  await page.getByRole('heading',{name:'Merry Christmas'}).waitFor()
  await page.keyboard.press('h')
  await button('我的相册').click()
  await button('查看 旧相片.png').click()
  await checkPhoto('旧相片.png',750/330)
  await viewer.getByRole('img',{name:'旧相片.png'}).click()
  await viewer.waitFor({state:'hidden'})
  await button('关闭相册').click()
  await button('性能信息').click()
  await page.locator('.perf-panel').getByText(/FPS/).waitFor()
  await page.evaluate(()=>{
    // Inject frame pressure only in this disposable tab to exercise adaptive quality.
    window.pressure=true
    function slow(){if(!window.pressure)return;const until=performance.now()+38;while(performance.now()<until){};requestAnimationFrame(slow)}
    requestAnimationFrame(slow)
  })
  await page.waitForFunction(()=>window.testRenderer.getPixelRatio()<=.91,null,{timeout:12000})
  await page.evaluate(()=>{window.pressure=false})
  await page.waitForFunction(()=>window.testRenderer.getPixelRatio()>=.99,null,{timeout:45000})
  await button('隐藏性能').click()
  assert.deepEqual(errors,[])
  assert.deepEqual([...remote],[])
  console.log('PASS album, bare star, ordinary photo ornaments, independent camera preview, and legacy album compatibility.')
} finally { await browser.close() }
