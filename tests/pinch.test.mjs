import test from 'node:test'
import assert from 'node:assert/strict'
import { createPinchLatch, pinchRatio, precisionGrip } from '../src/gestures/pinch.ts'
import { createPoseConfirmation, createSamplePacer, isVictory, poseFromLandmarks } from '../src/gestures/treePose.ts'
import { isFingerHeart } from '../src/gestures/fingerHeart.ts'

test('sampling speeds up only during changes and yields to a slow renderer', () => {
  const next = createSamplePacer()
  const interval = (time,pose,gap,fps=60) => Math.round(next(time,pose,gap,fps)-time)
  assert.equal(interval(1000,null,null),56)
  assert.equal(interval(1050,'CHAOS',.9),33)
  assert.equal(interval(1300,'CHAOS',.88),56)
  assert.equal(interval(1350,'CHAOS',.56),33)
  assert.equal(interval(1390,'PINCH',.15,30),56)
  assert.equal(interval(1450,'HEART',.26),33)
  assert.equal(interval(1700,'HEART',.27),56)
})

test('victory requires two spread fingers and two folded fingers on either hand', () => {
  const hand = Array.from({length:21},()=>({x:0,y:0,z:0}))
  for (const base of [5,9,13,17]) {
    const x = (base - 9) * .005
    hand[base] = {x,y:.08,z:0}
    hand[base+1] = {x,y:.11,z:0}
    hand[base+3] = {x,y:.066,z:0}
  }
  hand[4].y=.07
  hand[8]={x:-.042,y:.153,z:0}
  hand[12]={x:.023,y:.165,z:0}
  assert.equal(isVictory(hand,false),true)
  assert.equal(isVictory(hand.map(p=>({x:p.y,y:p.x,z:p.z})),true),true)
  assert.equal(isVictory([],true),false)
  hand[16].y=.16
  assert.equal(isVictory(hand,true),false)
  hand[16].y=.065
  hand[8].x=-.008
  assert.equal(isVictory(hand,true),true)
  assert.equal(isVictory(hand,false),false)
  hand[8].x=.016
  assert.equal(isVictory(hand,true),false)
  hand[8]={x:-.02,y:.07,z:0}
  assert.equal(isVictory(hand,true),false)
})

test('finger heart requires a crossing beyond both tips and folded spare fingers', () => {
  const p=Array.from({length:21},()=>({x:.48,y:.66,z:0}))
  p[3]={x:.44,y:.44,z:0}; p[4]={x:.55,y:.36,z:0}
  p[7]={x:.46,y:.36,z:0}; p[8]={x:.54,y:.47,z:0}
  for (const base of [9,13,17]) {
    p[base].y=.52; p[base+1].y=.46; p[base+3].y=.55
  }
  assert.equal(isFingerHeart(p,4/3,p),true)
  assert.equal(isFingerHeart(p.map(point=>({...point,x:1-point.x})),4/3),true)
  const tilted = p.map(point=>({...point}))
  tilted[6]={x:.46,y:.36,z:.025}; tilted[7]={x:.49,y:.416,z:.025}
  tilted[8].z=.025
  assert.equal(isFingerHeart(tilted,4/3,tilted),true)
  const tucked = tilted.map(point=>({...point}))
  for (const i of [2,3,4,6,7,8]) tucked[i].y += .13
  assert.equal(isFingerHeart(tucked,4/3,tucked),false)
  p[8]={...p[8],z:.10}; p[7]={...p[7],z:.10}
  assert.equal(isFingerHeart(p,4/3,p),false)
  p[8]={...p[4]}; p[7].z=0
  assert.equal(isFingerHeart(p,4/3,p),false)
})

test('tree poses survive a brief missing frame but stale evidence expires', () => {
  const confirm = createPoseConfirmation()
  const seen = []
  const accept = pose => { seen.push(pose); return true }
  confirm('CHAOS', 2, 0, accept)
  confirm(null, 0, 60, accept)
  confirm('CHAOS', 2, 120, accept)
  confirm('CHAOS', 2, 180, accept)
  confirm('FORMED', 2, 240, accept)
  confirm('FORMED', 2, 500, accept)
  assert.deepEqual(seen,['CHAOS'])
  confirm('FORMED', 3, 560, accept)
  assert.deepEqual(seen,['CHAOS','FORMED'])
})

test('world geometry distinguishes fully extended and fully curled fingers', () => {
  const hand = Array.from({length:21},()=>({x:0,y:0,z:0}))
  for (const base of [5,9,13,17]) {
    const x = (base - 9) * .005
    hand[base] = {x,y:.07,z:0}
    hand[base+1] = {x,y:.10,z:0}
    hand[base+3] = {x,y:.15,z:0}
  }
  assert.equal(poseFromLandmarks(hand),'CHAOS')
  for (const tip of [8,12,16]) hand[tip].y = .076
  assert.equal(poseFromLandmarks(hand),null)
  hand[20].y = .076
  assert.equal(poseFromLandmarks(hand),'FORMED')
})

test('contact needs two frames, and a competing pose requires fresh separation', () => {
  const step = createPinchLatch()
  assert.equal(step(.18,0,true,true),false)
  assert.equal(step(.62,60),false)
  assert.equal(step(.21,120,false,true),false)
  assert.equal(step(.21,180,true,true),false)
  assert.equal(step(.21,235,true,true,true),false)
  assert.equal(step(.21,290,true,true),false)
  assert.equal(step(.21,345,true,true),false)
  assert.equal(step(.62,400),false)
  assert.equal(step(.21,455,true,true),false)
  assert.equal(step(.21,510,true,true),true)
})

test('photo pinch needs a bent index outside the palm and two extended fingers', () => {
  const p=Array.from({length:21},()=>({x:0,y:0,z:0}))
  p[5].y=.07; p[6].y=.11; p[8].y=.14; p[9].y=.08; p[12].y=.17
  p[13].y=.08; p[16].y=.16
  assert.equal(precisionGrip(p),false)
  p[8].y=.119; p[8].z=.025
  assert.equal(precisionGrip(p),true)
  p[12].y=.065
  assert.equal(precisionGrip(p),false)
})

test('debounced press, hold, and immediate rearm on release', () => {
  const step = createPinchLatch()
  const cases = [[.12,0,false],[.12,100,false],[.8,155,false],[.32,210,false],[.32,315,false],
    [.14,370,false],[.15,425,true],[.13,480,true],[.3,535,true],
    [.8,590,false],[.15,645,false],[.15,700,true],[.8,755,false]]
  for (const [ratio,time,held] of cases) assert.equal(step(ratio,time),held)
})
test('short landmark loss preserves held photo, prolonged loss releases and rearms', () => {
  const step = createPinchLatch()
  step(.8,0); step(.12,55); assert.equal(step(.12,155),true)
  assert.equal(step(null,260),true); assert.equal(step(.33,400),true)
  assert.equal(step(null,1049),true); assert.equal(step(null,1050),false)
  assert.equal(step(.12,1100),false); step(.8,1155); step(.12,1210); assert.equal(step(.12,1310),true)
})
test('depth-separated fingertips do not register contact when they overlap in the image', () => {
  const hand = Array.from({length:21},()=>({x:0,y:0,z:0}))
  hand[9].y=.09; hand[8].z=.05
  const step = createPinchLatch()
  step(.8,0)
  assert.equal(step(pinchRatio(hand,1,hand),55,true,true),false)
})
test('a brief gap during confirmation preserves contact and a small release rearms', () => {
  const step = createPinchLatch()
  step(.38,0)
  assert.equal(step(.22,55),false)
  assert.equal(step(null,105),false)
  assert.equal(step(.22,155),true)
  assert.equal(step(.38,210),false)
  assert.equal(step(.27,265,true,true),false)
  assert.equal(step(.27,320,true,true),true)
})
test('distance is comparable at different camera distances and aspect ratios', () => {
  for (const aspect of [1, 4/3, 16/9]) {
    for (const size of [.06,.12,.24]) {
      const hand = Array.from({length:21}, () => ({x:.4,y:.4}))
      hand[9] = {x:.4,y:.4+size}
      hand[8] = {x:.4+size*.35/aspect,y:.4}
      assert.ok(Math.abs(pinchRatio(hand,aspect)-.35)<1e-8)
    }
  }
})
