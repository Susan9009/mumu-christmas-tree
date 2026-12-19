import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
export function Snow({ count }: { count: number }) {
  const material = useRef<THREE.ShaderMaterial>(null)
  const positions = useMemo(() => {
    const array = new Float32Array(1500 * 3)
    for (let i = 0; i < array.length; i += 3) {
      array[i] = (Math.random() - .5) * 100; array[i + 1] = Math.random() * 60
      array[i + 2] = (Math.random() - .5) * 100
    }
    return array
  }, [])
  const uniforms = useMemo(() => ({ time: { value: 0 }, pixelRatio: { value: 1 } }), [])
  useFrame(({ clock, gl }) => {
    uniforms.time.value = clock.elapsedTime; uniforms.pixelRatio.value = gl.getPixelRatio()
  })
  return <points frustumCulled={false}>
    <bufferGeometry drawRange-start={0} drawRange-count={count}>
      <bufferAttribute attach="attributes-position" args={[positions, 3]} />
    </bufferGeometry>
    <shaderMaterial ref={material} uniforms={uniforms} transparent depthWrite={false}
      vertexShader={`uniform float time, pixelRatio; varying float glow;
        void main(){vec3 p=position; float seed=fract(abs(p.x*.247+p.z*.313));
          p.y=mod(p.y-time*(.6+seed*1.5),60.)-20.; p.x+=sin(time*.45+seed*24.)*.42;
          vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
          gl_PointSize=pixelRatio*clamp(78./max(2.,-mv.z),1.,5.);glow=.24+seed*.55;}`}
      fragmentShader={`varying float glow; void main(){float r=length(gl_PointCoord-.5)*2.;
        gl_FragColor=vec4(vec3(.88,.91,1.), glow*(1.-smoothstep(.16,1.,r)));}`} />
  </points>
}
