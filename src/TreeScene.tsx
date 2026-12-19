import { useMemo, useRef, useEffect, Suspense, useState, type ElementRef } from 'react';
import { useFrame, extend, useThree, type ThreeEvent } from '@react-three/fiber';
import {
  OrbitControls,
  Environment,
  PerspectiveCamera,
  shaderMaterial,
  Float,
  Stars,
  Sparkles
} from '@react-three/drei';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { MathUtils } from 'three';
import * as random from 'maath/random';
import type { RefObject } from 'react'
import type { AlbumPhoto } from './photos/useAlbum'
import { useTextures, imageScale } from './photos/useTextures'
import { projection, type Selection } from './photos/selection'
import { Snow } from './Snow'
import { RenderBudget } from './RenderBudget'
import { profiles } from './performance'
import type { OrbitControls as OrbitControl } from 'three-stdlib'
import type { TreePose as TreeState } from './gestures/treePose'
import { createLoveLayout, type LoveLayout } from './loveLayout'

type ShapeProps = { state: TreeState; love: LoveLayout }
const gatherRate = 16
// Exponential easing starts moving on the very first frame. All layers
// approach 90% in ~144 ms when gathering and ~242 ms when scattering.
const motionRate = (state: TreeState) => state === 'CHAOS' ? 9.5 : gatherRate
const heartTurnPeriod = 10
type TextureMap = Map<string, THREE.Texture>
type OpenEvent = (event: ThreeEvent<MouseEvent>) => void
// --- 视觉配置 ---
const CONFIG = {
  colors: {
    emerald: '#004225', // 纯正祖母绿
    gold: '#FFD700',
    silver: '#ECEFF1',
    red: '#D32F2F',
    green: '#2E7D32',
    white: '#FFFFFF',   // 纯白色
    warmLight: '#FFD54F',
    lights: ['#ff533e', '#8cda92', '#85b7ff', '#ffcf75', '#ffe1ae'], // 彩灯
    // 拍立得边框颜色池 (复古柔和色系)
    borders: ['#FFFAF0', '#F0E68C', '#E6E6FA', '#FFB6C1', '#98FB98', '#87CEFA', '#FFDAB9'],
    // 圣诞元素颜色
    giftColors: ['#cc353d', '#edbb59', '#4386a9', '#30815b'],
    candyColors: ['#FF0000', '#FFFFFF']
  },
  counts: {
    foliage: 15000,
    ornaments: 120,   // 拍立得照片数量 (Reduced to avoid clutter)
    elements: 600,    // 圣诞元素数量 (Increased for festivity)
    lights: 400       // 彩灯数量
  },
  tree: { height: 22, radius: 9 }, // 树体尺寸
};

// --- Shader Material (Foliage) ---
const foliageUniforms = { uTime: 0, uColor: new THREE.Color(CONFIG.colors.emerald), uProgress: 0, uHeart: 0, uLove: 0, uWidth: 0, uDot: 0 }
const FoliageMaterial = shaderMaterial(
  foliageUniforms,
  `uniform float uTime, uProgress, uHeart, uLove, uWidth, uDot;
  attribute vec3 aTargetPos, aHeartPos; attribute vec4 aLove; attribute float aRandom;
  varying float vRose;
  varying float vSeed; varying float vMix;
  void main() {
    vSeed = aRandom;
    vec3 noise = vec3(sin(uTime * 1.5 + position.x), cos(uTime + position.y), sin(uTime * 1.5 + position.z)) * 0.15;
    float t = uProgress;
    vRose = aLove.w;
    vec3 letters = aLove.xyz * uWidth + vec3(0.,6.,0.) + noise * (.005*uWidth);
    vec3 finalPos = position * (1. - t - uLove) + aTargetPos * (t - uHeart)
      + aHeartPos * uHeart + noise * t + letters * uLove;
    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
    float size = mix(92., 60., t) * (1.0 + aRandom) / -mvPosition.z;
    gl_PointSize = clamp(mix(size, uDot * (.65 + .95*aRandom), uLove), 1., 7.);
    gl_Position = projectionMatrix * mvPosition;
    vMix = t;
  }`,
  `uniform vec3 uColor; varying float vSeed, vMix, vRose; uniform float uTime, uHeart, uLove;
  void main() {
    float r = distance(gl_PointCoord, vec2(0.5)); if (r > 0.5) discard;
    float core = 1. - smoothstep(.08, .5, r);
    vec3 gold = mix(vec3(.95,.44,.085), vec3(1.,.82,.49), vSeed);
    float glint = (.77 + .36*sin(uTime*(.6+vSeed)+vSeed*79.)) + 1.67*pow(vSeed,6.);
    vec3 rose = mix(vec3(1.35,.055,.23), vec3(2.4,.75,1.14), pow(vSeed,3.));
    vec3 formed = uColor*1.25*(vMix-uHeart) + rose*(.55+.42*glint)*uHeart;
    float shimmer = pow(.5 + .5*sin(uTime*2.5 + vSeed*63.), 9.);
    vec3 lettering = mix(gold, rose, vRose) * (.22 + .29 * glint + .86 * shimmer);
    gl_FragColor = vec4(gold*glint*(1.-vMix-uLove) + formed + lettering*uLove, mix(core,1.,vMix));
  }`
);
extend({ FoliageMaterial });

// --- Helper: Tree Shape ---
const getTreePosition = () => {
  const h = CONFIG.tree.height; const rBase = CONFIG.tree.radius;
  const y = (Math.random() * h) - (h / 2); const normalizedY = (y + (h / 2)) / h;
  const currentRadius = rBase * (1 - normalizedY); const theta = Math.random() * Math.PI * 2;
  const r = Math.random() * currentRadius;
  return [r * Math.cos(theta), y, r * Math.sin(theta)];
};

// --- Component: Foliage ---
function heartPoint(radius = Math.sqrt(Math.random()), angle = Math.random() * Math.PI * 2) {
  const cos = Math.cos(angle)
  const x = 12.8 * Math.sin(angle)**3 * radius
  const y = 5.2 + .79 * (13*cos - 5*Math.cos(2*angle) - 2*Math.cos(3*angle) - Math.cos(4*angle) + 2) * radius
  // A rounded cross-section puts most of the depth in the lobes and keeps a defined outline.
  const halfDepth = .4 + 6.4 * Math.sqrt(Math.max(0, 1 - radius * radius))
  const z = halfDepth * Math.sin((Math.random() - .5) * Math.PI)
  return new THREE.Vector3(x,y,z)
}

const Foliage = ({ state, love }: ShapeProps) => {
  const materialRef = useRef<THREE.ShaderMaterial & typeof foliageUniforms>(null);
  const { positions, targetPositions, heartPositions, randoms } = useMemo(() => {
    const count = CONFIG.counts.foliage;
    const positions = new Float32Array(count * 3); const targetPositions = new Float32Array(count * 3); const randoms = new Float32Array(count);
    const spherePoints = random.inSphere(new Float32Array(count * 3), { radius: 25 }) as Float32Array;
    const heartPositions = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      positions[i * 3] = spherePoints[i * 3]; positions[i * 3 + 1] = spherePoints[i * 3 + 1]; positions[i * 3 + 2] = spherePoints[i * 3 + 2];
      const [tx, ty, tz] = getTreePosition();
      targetPositions[i * 3] = tx; targetPositions[i * 3 + 1] = ty; targetPositions[i * 3 + 2] = tz;
      randoms[i] = Math.random();
      heartPoint(i % 4 === 0 ? .95 + Math.random()*.05 : Math.sqrt(Math.random())).toArray(heartPositions,i * 3)
    }
    return { positions, targetPositions, heartPositions, randoms };
  }, []);
  useFrame((rootState, delta) => {
    if (materialRef.current) {
      materialRef.current.uTime = rootState.clock.elapsedTime;
      // One shared blend step keeps the four weights normalized, even when
      // another gesture interrupts a morph. No detour through an unrelated pose.
      const step = 1 - Math.exp(-motionRate(state) * delta)
      const mat = materialRef.current
      mat.uProgress = MathUtils.lerp(mat.uProgress, Number(state === 'FORMED' || state === 'HEART'), step)
      mat.uHeart = MathUtils.lerp(mat.uHeart, Number(state === 'HEART'), step)
      mat.uLove = MathUtils.lerp(mat.uLove, Number(state === 'LOVE'), step)
      materialRef.current.uWidth = love.width
      materialRef.current.uDot = Math.max(1.2, Math.min(rootState.gl.domElement.width, rootState.gl.domElement.height * 2) * .00235)
    }
  });
  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aTargetPos" args={[targetPositions, 3]} />
        <bufferAttribute attach="attributes-aHeartPos" args={[heartPositions, 3]} />
        <bufferAttribute attach="attributes-aLove" args={[love.targets, 4]} />
        <bufferAttribute attach="attributes-aRandom" args={[randoms, 1]} />
      </bufferGeometry>
      {/* @ts-expect-error R3F registers this shader material through extend(). */}
      <foliageMaterial ref={materialRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
};

function FestiveLights({ formed }: { formed: boolean }) {
  const lights = useRef<THREE.Group>(null)
  const uniforms = useMemo(() => ({ time: { value: 0 }, glow: { value: 0 } }), [])
  const { positions, details } = useMemo(() => {
    const points: number[] = []
    const styles: number[] = []
    const add = (x: number, y: number, z: number, kind: number, phase: number) => {
      points.push(x, y, z)
      styles.push(kind, phase)
    }
    for (let strand = 0; strand < 2; strand++) {
      const count = 440
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1)
        const angle = t * Math.PI * 7.2 + strand * .67
        const radius = CONFIG.tree.radius * (1 - t) + .95 + strand * .18
        add(Math.cos(angle) * radius, (t - .5) * CONFIG.tree.height + .34, Math.sin(angle) * radius,
          i % 23 === 0 ? 2 : strand, t * 12 + strand * .57)
      }
    }
    for (let i = 0; i < 180; i++) {
      const angle = i * Math.PI * 2 / 180
      // Two inclined orbits follow the original star's height.
      add(2.15 * Math.cos(angle), 12.8 + .42 * Math.sin(angle), 2.15 * Math.sin(angle), i % 30 === 0 ? 2 : 3, angle)
      add(2.75 * Math.cos(angle), 12.8 + .7 * Math.cos(angle), 2.75 * Math.sin(angle), 3, -angle)
    }
    for (let i = 0; i < 130; i++) {
      const height = (i * .618034) % 1
      const angle = i * 2.39996
      const radius = CONFIG.tree.radius * (1 - height) + 1.35 + (i % 5) * .42
      add(Math.cos(angle) * radius, height * 24 - 11, Math.sin(angle) * radius, 2, i * 1.71)
    }
    // Compact comet trails wrap individual tiers, all above the lowest branches.
    for (let tier = 0; tier < 5; tier++) {
      const height = .22 + tier * .14
      const radius = CONFIG.tree.radius * (1 - height) + 1.35
      for (let dot = 0; dot < 54; dot++) {
        const tail = dot / 53
        const angle = tier * 2.1 - tail * 1.45
        add(Math.cos(angle) * radius, (height - .5) * CONFIG.tree.height - tail * .9,
          Math.sin(angle) * radius, 4, tail)
      }
    }
    for (let burst = 0; burst < 14; burst++) {
      const height = .19 + ((burst * .381966) % 1) * .72
      const angle = burst * 2.39996
      const radius = CONFIG.tree.radius * (1 - height) + 1.35
      for (let spark = 0; spark < 12; spark++) {
        add(Math.cos(angle) * radius, (height - .5) * CONFIG.tree.height,
          Math.sin(angle) * radius, 5, burst + spark / 16)
      }
    }
    return { positions: new Float32Array(points), details: new Float32Array(styles) }
  }, [])

  useFrame(({ clock }, delta) => {
    uniforms.time.value = clock.elapsedTime
    uniforms.glow.value = MathUtils.damp(uniforms.glow.value, formed ? 1 : 0, gatherRate, delta)
    if (lights.current) lights.current.visible = uniforms.glow.value > .01
  })

  return <group ref={lights} visible={false}>
    <points>
    <bufferGeometry>
      <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      <bufferAttribute attach="attributes-detail" args={[details, 2]} />
    </bufferGeometry>
    <shaderMaterial transparent depthWrite={false} blending={THREE.AdditiveBlending}
      uniforms={uniforms}
      vertexShader={`
        uniform float time;
        attribute vec2 detail;
        varying float pulse;
        varying float kind;
        void main() {
          kind = detail.x;
          float wave = .5 + .5 * sin(detail.y * 2.3 - time * 3.2);
          pulse = .28 + .72 * pow(wave, 3.);
          vec3 p = position;
          if (kind == 2.) p.y += .23 * sin(time * 1.4 + detail.y);
          float size = kind == 2. ? 410. + 640. * pulse : 100. + 130. * pulse;
          if (kind == 4.) {
            float orbit = time * 1.38;
            p.xz = mat2(cos(orbit), sin(orbit), -sin(orbit), cos(orbit)) * p.xz;
            pulse = pow(1. - detail.y, 1.55);
            size = mix(56., 610., pulse * pulse);
          }
          if (kind == 5.) {
            float stage = fract(time * .55 + floor(detail.y) * .618);
            float ray = fract(detail.y) * 16. * 2.39996;
            vec2 tangent = normalize(vec2(-p.z, p.x));
            p.xz += tangent * cos(ray) * stage * 1.65;
            p.y += sin(ray) * stage * 1.55;
            pulse = (1. - smoothstep(.10, .73, stage)) * smoothstep(0., .08, stage);
            size = 130. + 260. * pulse;
          }
          vec4 viewPosition = modelViewMatrix * vec4(p, 1.);
          gl_PointSize = clamp(size / -viewPosition.z, 1.5, 23.);
          gl_Position = projectionMatrix * viewPosition;
        }`}
      fragmentShader={`
        uniform float glow;
        varying float pulse;
        varying float kind;
        void main() {
          vec2 point = abs(gl_PointCoord - .5);
          float radial = 1. - smoothstep(.035, .5, length(point));
          vec3 color = kind == 1. ? vec3(.89, 1.5, 1.24) : vec3(2.6, 1.46, .43);
          float shape = radial;
          if (kind == 2. || kind == 5.) {
            float rays = exp(-min(point.x, point.y) * 52.) * pow(1. - clamp(max(point.x, point.y) * 2., 0., 1.), 2.);
            shape = max(radial * radial * .32, rays) * smoothstep(.32, .94, pulse);
            color = vec3(3.1, 2.24, 1.16);
          }
          if (kind == 4.) color = mix(vec3(2.8, 1.16, .29), vec3(3.6, 2.95, 1.65), pulse);
          gl_FragColor = vec4(color, shape * glow * pulse);
        }`} />
    </points>
  </group>
}

// Use one double-sided plane per ornament. Flip the back UV so text reads correctly.
function PhotoPaper({ texture, border }: { texture?: THREE.Texture; border: string }) {
  const image = texture?.image
  const uniforms = useMemo(() => ({
    picture: { value: texture ?? null },
    paper: { value: new THREE.Color(border).multiplyScalar(.72) },
    extent: { value: new THREE.Vector2(...imageScale(texture).slice(0,2)) },
    ready: { value: image ? 1 : 0 },
  }), [texture, border, image])
  return <shaderMaterial key={image ? texture?.uuid : 'paper'} side={THREE.DoubleSide} uniforms={uniforms}
    vertexShader={`varying vec2 coord;
      void main(){coord=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`}
    fragmentShader={`uniform sampler2D picture; uniform vec3 paper; uniform vec2 extent; uniform float ready;
      varying vec2 coord;
      void main(){
        vec2 local=(coord-.5)*vec2(1.2,1.5)-vec2(0.,.15);
        vec2 uv=local/extent+.5;
        if(!gl_FrontFacing) uv.x=1.-uv.x;
        vec2 inside=step(vec2(0.),uv)*step(uv,vec2(1.));
        vec3 color=texture2D(picture,clamp(uv,0.,1.)).rgb;
        gl_FragColor=vec4(mix(paper,color*.96,ready*inside.x*inside.y),1.);
      }`} />
}

// --- Component: Photo Ornaments (Double-Sided Polaroid) ---
const PhotoOrnaments = ({ state, love, photos, textures, onDoubleClick }: ShapeProps & { photos: AlbumPhoto[]; textures: TextureMap; onDoubleClick: OpenEvent }) => {
  const count = Math.min(CONFIG.counts.ornaments, Math.max(12, photos.length * 4)) * Number(photos.length > 0)
  const groupRef = useRef<THREE.Group>(null)
  const tempVec = useMemo(() => new THREE.Vector3(), [])
  const borderGeometry = useMemo(() => new THREE.PlaneGeometry(1.2, 1.5), []);


  const data = useMemo(() => {
    return new Array(count).fill(0).map((_, i) => {
      const chaosPos = new THREE.Vector3((Math.random() - 0.5) * 70, (Math.random() - 0.5) * 70, (Math.random() - 0.5) * 70);
      const h = CONFIG.tree.height; const y = (Math.random() * h) - (h / 2);
      const rBase = CONFIG.tree.radius;
      const currentRadius = (rBase * (1 - (y + (h / 2)) / h)) + 0.5;
      const theta = Math.random() * Math.PI * 2;
      const targetPos = new THREE.Vector3(currentRadius * Math.cos(theta), y, currentRadius * Math.sin(theta));

      const isBig = Math.random() < 0.2;
      const baseScale = isBig ? 2.2 : 0.8 + Math.random() * 0.6;
      const weight = 0.8 + Math.random() * 1.2;
      const borderColor = CONFIG.colors.borders[Math.floor(Math.random() * CONFIG.colors.borders.length)];

      const rotationSpeed = {
        x: (Math.random() - 0.5) * 1.0,
        y: (Math.random() - 0.5) * 1.0,
        z: (Math.random() - 0.5) * 1.0
      };
      const chaosRotation = new THREE.Euler(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);

      return {
        chaosPos, targetPos, heartPos: heartPoint(.57 + Math.random()*.31, i/count*Math.PI*2), scale: baseScale, weight,
        textureIndex: i % photos.length,
        borderColor,
        currentPos: chaosPos.clone(),
        chaosRotation,
        rotationSpeed,
        wobbleOffset: Math.random() * 10,
        wobbleSpeed: 0.5 + Math.random() * 0.5,
        popScale: 1.0,
      };
    });
  }, [photos.length, count]);

  useFrame((stateObj, delta) => {
    if (!groupRef.current) return;
    const isFormed = state !== 'CHAOS';
    const time = stateObj.clock.elapsedTime;

    // Render loop
    groupRef.current.children.forEach((group, i) => {
      const objData = data[i];
      const target = state === 'LOVE' ? love.point(i + CONFIG.counts.elements + CONFIG.counts.lights) : state === 'HEART' ? objData.heartPos : isFormed ? objData.targetPos : objData.chaosPos;
      const lerpSpeed = motionRate(state) * MathUtils.clamp(objData.weight, .9, 1.15)
      objData.currentPos.lerp(target, 1 - Math.exp(-delta * lerpSpeed));
      group.position.copy(objData.currentPos);
      const scale = state === 'LOVE' ? love.width * .003 : objData.scale
      group.scale.setScalar(MathUtils.damp(group.scale.x, scale, gatherRate, delta))

      // Rotation logic
      if (isFormed) {
        const targetLookPos = state === 'HEART' || state === 'LOVE' ? tempVec.copy(stateObj.camera.position)
          : tempVec.set(group.position.x * 2, group.position.y + 0.5, group.position.z * 2);
        group.lookAt(targetLookPos);
        const wobbleX = Math.sin(time * objData.wobbleSpeed + objData.wobbleOffset) * 0.05;
        const wobbleZ = Math.cos(time * objData.wobbleSpeed * 0.8 + objData.wobbleOffset) * 0.05;
        group.rotation.x += wobbleX;
        group.rotation.z += wobbleZ;
      } else {
        // Chaos rotation (slow drift)
        group.rotation.x += delta * objData.rotationSpeed.x;
        group.rotation.y += delta * objData.rotationSpeed.y;
        group.rotation.z += delta * objData.rotationSpeed.z;

      }
    });
  });

  return (
    <group ref={groupRef}>
      {data.map((obj, i) => (
        <group key={i} userData={{ photoId: photos[obj.textureIndex].id }} onDoubleClick={onDoubleClick} scale={[obj.scale, obj.scale, obj.scale]} rotation={state === 'CHAOS' ? obj.chaosRotation : [0, 0, 0]}>
          <mesh geometry={borderGeometry} position={[0, -.15, 0]}>
            <PhotoPaper texture={textures.get(photos[obj.textureIndex].thumb)} border={obj.borderColor} />
          </mesh>
        </group>
      ))}
    </group>
  );
};

// --- Component: Christmas Elements ---
const ChristmasElements = ({ state, love }: ShapeProps) => {
  const count = CONFIG.counts.elements;
  const meshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const scattered = useMemo(() => ({ value: 0 }), [])
  const enamel = useMemo<THREE.MeshStandardMaterial['onBeforeCompile']>(() => shader => {
    shader.uniforms.scatter = scattered
    shader.fragmentShader = 'uniform float scatter;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n' +
      'float edge = pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.5);\n' +
      'float key = max(dot(normal, normalize(vec3(-.48,.72,.55))), 0.);\n' +
      'totalEmissiveRadiance += scatter * (diffuseColor.rgb * (.30 + 1.02 * key) + vec3(1.,.70,.33) * (.86 * edge + .48 * pow(key, 8.)));'
    )
  }, [scattered])
  const pose = useMemo(() => new THREE.Object3D(), []);
  const ornamentScale = useRef(1)

  const boxGeometry = useMemo(() => new THREE.BoxGeometry(0.8, 0.8, 0.8), []);
  const sphereGeometry = useMemo(() => new THREE.SphereGeometry(0.5, 12, 8), []);
  const caneGeometry = useMemo(() => new THREE.CylinderGeometry(0.15, 0.15, 1.2, 8), []);

  const data = useMemo(() => {
    return new Array(count).fill(0).map((_, index) => {
      const chaosPos = new THREE.Vector3((Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60);
      const h = CONFIG.tree.height;
      const y = (Math.random() * h) - (h / 2);
      const rBase = CONFIG.tree.radius;
      const currentRadius = (rBase * (1 - (y + (h / 2)) / h)) * 0.95;
      const theta = Math.random() * Math.PI * 2;

      const targetPos = new THREE.Vector3(currentRadius * Math.cos(theta), y, currentRadius * Math.sin(theta));

      const type = Math.floor(Math.random() * 3);
      let color; let scale = 1;
      if (type === 0) { color = CONFIG.colors.giftColors[Math.floor(Math.random() * CONFIG.colors.giftColors.length)]; scale = 0.8 + Math.random() * 0.4; }
      else if (type === 1) { color = CONFIG.colors.giftColors[Math.floor(Math.random() * CONFIG.colors.giftColors.length)]; scale = 0.6 + Math.random() * 0.4; }
      else { color = Math.random() > 0.5 ? CONFIG.colors.red : CONFIG.colors.white; scale = 0.7 + Math.random() * 0.3; }

      const rotationSpeed = { x: (Math.random() - 0.5) * 2.0, y: (Math.random() - 0.5) * 2.0, z: (Math.random() - 0.5) * 2.0 };
      return { index, type, chaosPos, targetPos, heartPos: heartPoint(Math.sqrt(Math.random())*.92), color, scale, currentPos: chaosPos.clone(), chaosRotation: new THREE.Euler(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI), rotationSpeed };
    });
  }, [count]);

  // Batch identical materials and geometry while retaining every original ornament.
  const batches = useMemo(() => {
    const groups = new Map<string, typeof data>()
    for (const item of data) {
      const key = item.type + item.color
      const list = groups.get(key) ?? []
      list.push(item); groups.set(key, list)
    }
    return Array.from(groups.values())
  }, [data])
  useFrame((_, delta) => {
    const step = 1 - Math.exp(-motionRate(state) * delta)
    scattered.value = MathUtils.lerp(scattered.value, state === 'CHAOS' || state === 'LOVE' ? 1 : 0, step)
    ornamentScale.current = MathUtils.damp(ornamentScale.current, state === 'LOVE' ? love.width * .004 : 1, gatherRate, delta)
    batches.forEach((items, batch) => {
      const mesh = meshes.current[batch]
      if (!mesh) return
      items.forEach((item, i) => {
        const target = state === 'LOVE' ? love.point(item.index) : state === 'HEART' ? item.heartPos : state === 'FORMED' ? item.targetPos : item.chaosPos
        item.currentPos.lerp(target, step)
        pose.position.copy(item.currentPos)
        item.chaosRotation.x += delta * item.rotationSpeed.x
        item.chaosRotation.y += delta * item.rotationSpeed.y
        item.chaosRotation.z += delta * item.rotationSpeed.z
        pose.rotation.copy(item.chaosRotation); pose.scale.setScalar(item.scale * ornamentScale.current); pose.updateMatrix()
        mesh.setMatrixAt(i, pose.matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
    })
  })
  return <>{batches.map((items, i) => {
    const { type, color } = items[0]
    return <instancedMesh key={type + color} ref={m => { meshes.current[i] = m }} frustumCulled={false}
      args={[[boxGeometry, sphereGeometry, caneGeometry][type], undefined, items.length]}>
      <meshStandardMaterial color={color} roughness={0.26} metalness={0.54} envMapIntensity={1.25} emissive={color} emissiveIntensity={.25} onBeforeCompile={enamel} />
    </instancedMesh>
  })}</>
};

// --- Component: Fairy Lights ---
const FairyLights = ({ state, love }: ShapeProps) => {
  const count = CONFIG.counts.lights;
  const mesh = useRef<THREE.InstancedMesh>(null);
  const pose = useMemo(() => new THREE.Matrix4().makeScale(.15,.15,.15), []);
  const clock = useMemo(() => ({ value: 0 }), []);
  const formed = useMemo(() => ({ value: 0 }), []);
  const geometry = useMemo(() => new THREE.SphereGeometry(0.8, 6, 4), []);

  const data = useMemo(() => {
    return new Array(count).fill(0).map(() => {
      const chaosPos = new THREE.Vector3((Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60);
      const h = CONFIG.tree.height; const y = (Math.random() * h) - (h / 2); const rBase = CONFIG.tree.radius;
      const currentRadius = (rBase * (1 - (y + (h / 2)) / h)) + 0.3; const theta = Math.random() * Math.PI * 2;
      const targetPos = new THREE.Vector3(currentRadius * Math.cos(theta), y, currentRadius * Math.sin(theta));
      const color = CONFIG.colors.lights[Math.floor(Math.random() * CONFIG.colors.lights.length)];
      const speed = 2 + Math.random() * 3;
      return { chaosPos, targetPos, heartPos: heartPoint(.80+Math.random()*.19), color, speed, currentPos: chaosPos.clone(), timeOffset: Math.random() * 100 };
    });
  }, [count]);

  useEffect(() => {
    const lights = mesh.current!
    const pulses = new Float32Array(count * 2)
    data.forEach((item, i) => {
      lights.setColorAt(i, new THREE.Color(item.color))
      pulses[2 * i] = item.speed; pulses[2 * i + 1] = item.timeOffset
    })
    geometry.setAttribute('pulse', new THREE.InstancedBufferAttribute(pulses, 2))
    lights.instanceColor!.needsUpdate = true
  }, [data, geometry, count])

  useFrame((frame, delta) => {
    if (!mesh.current) return
    clock.value = frame.clock.elapsedTime; formed.value = state !== 'CHAOS' ? 1 : 0
    const size = MathUtils.damp(pose.elements[0], state === 'LOVE' ? love.width * .0018 : .15, gatherRate, delta)
    const step = 1 - Math.exp(-motionRate(state) * delta)
    data.forEach((item, i) => {
      const target = state === 'LOVE' ? love.point(i + CONFIG.counts.elements) : state === 'HEART' ? item.heartPos : formed.value ? item.targetPos : item.chaosPos
      item.currentPos.lerp(target, step)
      pose.makeScale(size, size, size).setPosition(item.currentPos)
      mesh.current!.setMatrixAt(i, pose)
    })
    mesh.current.instanceMatrix.needsUpdate = true
  })
  return <instancedMesh ref={mesh} args={[geometry, undefined, count]} frustumCulled={false}>
    <meshStandardMaterial emissive="white" toneMapped={false} onBeforeCompile={shader => {
      shader.uniforms.uLightTime = clock; shader.uniforms.uFormed = formed
      shader.vertexShader = 'attribute vec2 pulse; varying float vGlow; uniform float uLightTime, uFormed;\n' + shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vGlow = mix(5.2, 5.0, uFormed) + 1.35 * sin(uLightTime * pulse.x + pulse.y);')
      shader.fragmentShader = 'varying float vGlow;\n' + shader.fragmentShader
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n #ifdef USE_COLOR\n totalEmissiveRadiance *= vColor.rgb * vGlow;\n #else\n totalEmissiveRadiance = vec3(0.0);\n #endif')
    }} />
  </instancedMesh>
};

const TopStar = ({ state }: { state: TreeState }) => {
  const groupRef = useRef<THREE.Group>(null);


  const starShape = useMemo(() => {
    const shape = new THREE.Shape();
    const outerRadius = 1.3; const innerRadius = 0.7; const points = 5;
    for (let i = 0; i < points * 2; i++) {
      const radius = i % 2 === 0 ? outerRadius : innerRadius;
      const angle = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
      const x = radius * Math.cos(angle), y = radius * Math.sin(angle);
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    return shape;
  }, []);

  const starGeometry = useMemo(() => {
    return new THREE.ExtrudeGeometry(starShape, {
      depth: 0.4, // 增加一点厚度
      bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.1, bevelSegments: 3,
    });
  }, [starShape]);

  // 纯金材质
  const goldMaterial = useMemo(() => new THREE.MeshStandardMaterial({
    color: CONFIG.colors.gold,
    emissive: CONFIG.colors.gold,
    emissiveIntensity: 1.5, // 适中亮度，既发光又有质感
    roughness: 0.1,
    metalness: 1.0,
  }), []);

  useFrame((_, delta) => {
    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 0.5;
      const targetScale = state === 'FORMED' ? 1 : 0;
      groupRef.current.scale.setScalar(MathUtils.damp(groupRef.current.scale.x, targetScale, gatherRate, delta));
    }
  });

  return (
    <group ref={groupRef} position={[0, CONFIG.tree.height / 2 + 1.8, 0]}>
      <Float speed={2} rotationIntensity={0.2} floatIntensity={0.2}>
        <mesh geometry={starGeometry} material={goldMaterial} />
      </Float>
    </group>
  );
};

// --- Main Scene Experience ---
export function Experience({ sceneState, rotation, photos, interaction, blocked, returning, viewingPhoto, onOpen }: {
  sceneState: TreeState; rotation: RefObject<{ x: number; y: number }>; photos: AlbumPhoto[]
  interaction: RefObject<{ isPinch: boolean }>; blocked: boolean; returning: boolean; viewingPhoto: boolean; onOpen: (s: Selection) => void
}) {
  const controlsRef = useRef<OrbitControl>(null)
  const vignette = useRef<ElementRef<typeof Vignette>>(null)
  const tree = useRef<THREE.Group>(null)
  const held = useRef(false)
  const lastPinchId = useRef<string | null>(null)
  const spin = useRef(0)
  const heartAngle = useRef(0)
  const { camera, gl } = useThree()
  const compact = useThree(s => s.size.width < s.size.height * 1.12)
  const love = useMemo(() => createLoveLayout(compact, CONFIG.counts.foliage), [compact])
  useFrame(({ camera, size }, delta) => {
    const height = 2 * camera.position.length() * Math.tan(MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov / 2))
    love.width = height * Math.min(.86 * size.width / size.height, 1.8)
    // Lift the vignette smoothly so the outermost letters stay luminous.
    // The wrapper declares its ref as the constructor, R3F supplies the effect instance.
    const effect = vignette.current as unknown as InstanceType<ElementRef<typeof Vignette>> | null
    if (effect) effect.darkness = MathUtils.damp(effect.darkness, sceneState === 'LOVE' ? .12 : 1.08, gatherRate, delta)
  }, -.5)
  const [level, setLevel] = useState(2)
  const body = useMemo(() => photos.filter(p => p.thumb).slice(0, CONFIG.counts.ornaments), [photos])
  const textures = useTextures(body)
  const doubleClick: OpenEvent = event => {
    let object: THREE.Object3D | null = event.object
    while (object && !object.userData.photoId) object = object.parent
    if (!object || blocked) return
    event.stopPropagation()
    onOpen({ source: 'mouse', id: object.userData.photoId, origin: projection(object, camera, gl.domElement.getBoundingClientRect()).origin })
  }
  useFrame(() => {
    const down = !!interaction.current?.isPinch
    if (down && !held.current && (!blocked || returning) && photos.length) {
      const previous = photos.findIndex(p => p.id === lastPinchId.current)
      const id = photos[(previous + 1) % photos.length].id
      lastPinchId.current = id
      const rect = gl.domElement.getBoundingClientRect()
      let closest = Infinity, selected: Selection | undefined
      tree.current?.traverseVisible(object => {
        if (object.userData.photoId !== id) return
        const point = projection(object, camera, rect)
        if (point.visible && point.distance < closest) {
          closest = point.distance
          selected = { source: 'pinch', id: object.userData.photoId, origin: point.origin, returnOrigin: () => projection(object, camera, gl.domElement.getBoundingClientRect()).origin }
        }
      })
      onOpen(selected ?? { source: 'pinch', id, origin: { x: rect.width / 2, y: rect.height * .75, size: 32 } })
    }
    held.current = down
  })
  // Reset camera when forming tree
  useEffect(() => {
    if (sceneState !== 'CHAOS' && controlsRef.current) {
      // Smoothly or immediately reset? Let's do immediate for responsiveness as requested "face me"
      controlsRef.current.setAzimuthalAngle(0);
      controlsRef.current.setPolarAngle(Math.PI / 2); // Eye level
      controlsRef.current.update();
    }
  }, [sceneState]);

  useFrame((_, delta) => {
    if (tree.current) {
      const dt = Math.min(delta, .05)
      const angles = tree.current.rotation
      if (sceneState !== 'HEART') heartAngle.current = 0
      if (sceneState === 'CHAOS') {
        const targetSpeed = viewingPhoto ? .10 : 1.11
        spin.current = MathUtils.damp(spin.current, targetSpeed, 13, dt)
        angles.y = MathUtils.euclideanModulo(angles.y + spin.current * dt + Math.PI, Math.PI * 2) - Math.PI
      } else if (sceneState === 'HEART') {
        spin.current = 0
        heartAngle.current = (heartAngle.current + dt * Math.PI * 2 / heartTurnPeriod) % (Math.PI * 2)
        const difference = MathUtils.euclideanModulo(heartAngle.current - angles.y + Math.PI, Math.PI * 2) - Math.PI
        angles.y += MathUtils.damp(0, difference, gatherRate, dt)
        angles.y = MathUtils.euclideanModulo(angles.y + Math.PI, Math.PI * 2) - Math.PI
      } else {
        spin.current = 0
        angles.y = MathUtils.damp(angles.y, 0, gatherRate, dt)
      }
    }
    if (controlsRef.current) {
      // X = Azimuth, Y = Polar
      const speed = rotation.current ?? { x: 0, y: 0 }
      const idle = speed.x === 0 && speed.y === 0
      controlsRef.current.autoRotate = !blocked && idle && sceneState === 'FORMED'
      if (blocked || sceneState !== 'FORMED') return
      let dAzimuth = speed.x;
      let dPolar = speed.y;

      // Deadzone / Sensitivity tuning
      if (Math.abs(dAzimuth) < 0.002) dAzimuth = 0;
      if (Math.abs(dPolar) < 0.002) dPolar = 0;

      if (dAzimuth !== 0) {
        controlsRef.current.setAzimuthalAngle(controlsRef.current.getAzimuthalAngle() + dAzimuth);
      }
      if (dPolar !== 0) {
        controlsRef.current.setPolarAngle(controlsRef.current.getPolarAngle() - dPolar); // Invert Y for natural feel (up is up)
      }
    }
  });

  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 8, 60]} fov={45} />
      <OrbitControls ref={controlsRef} dampingFactor={sceneState === 'HEART' || sceneState === 'LOVE' ? .25 : .05}
        enableRotate={sceneState !== 'LOVE'} enablePan={false} enableZoom={true} minDistance={30} maxDistance={120} autoRotateSpeed={0.3} maxPolarAngle={Math.PI / 1.7} />

      <color attach="background" args={['#000300']} />
      <RenderBudget level={level} change={setLevel} />
      <Stars radius={100} depth={50} count={profiles[level].stars} factor={4} saturation={0} fade speed={1} />
      <Environment files={import.meta.env.BASE_URL + 'scene/dikhololo_night_1k.hdr'} background={false} />

      <ambientLight intensity={0.4} color="#003311" />
      <pointLight position={[30, 30, 30]} intensity={100} color={CONFIG.colors.warmLight} />
      <pointLight position={[-30, 10, -30]} intensity={50} color={CONFIG.colors.gold} />
      <pointLight position={[0, -20, 10]} intensity={30} color="#ffffff" />

      <group ref={tree} position={[0, -6, 0]}>
        <Foliage state={sceneState} love={love} />
        <FestiveLights formed={sceneState === 'FORMED'} />
        <Suspense fallback={null}>
          <PhotoOrnaments state={sceneState} love={love} photos={body} textures={textures} onDoubleClick={doubleClick} />
          <ChristmasElements state={sceneState} love={love} />
          <FairyLights state={sceneState} love={love} />
          <TopStar state={sceneState} />
          <Snow count={profiles[level].snow} />
        </Suspense>
        <Sparkles count={600} scale={50} size={8} speed={0.4} opacity={0.4} color={CONFIG.colors.silver} />
      </group>

      <EffectComposer multisampling={0} enableNormalPass={false}>
        <Bloom luminanceThreshold={1.02} luminanceSmoothing={0.14} intensity={1.18} radius={0.5} mipmapBlur />
        <Vignette ref={vignette} eskil={false} offset={0.1} darkness={1.08} />
      </EffectComposer>
    </>
  );
};

