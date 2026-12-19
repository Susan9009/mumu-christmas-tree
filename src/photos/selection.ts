import { Camera, Object3D, Vector3 } from 'three'
export type Origin = { x: number; y: number; size: number }
export type Selection = { id: string; origin: Origin; source: 'pinch' | 'album' | 'mouse'; returnOrigin?: () => Origin }

export function projection(object: Object3D, camera: Camera, rect: DOMRect) {
  const center = object.getWorldPosition(new Vector3())
  const corner = new Vector3(0.5, 0, 0).applyQuaternion(camera.quaternion)
    .multiplyScalar(object.getWorldScale(new Vector3()).x).add(center).project(camera)
  center.project(camera)
  return {
    visible: Math.abs(center.x) <= 1 && Math.abs(center.y) <= 1 && Math.abs(center.z) <= 1,
    distance: Math.hypot(center.x * rect.width, center.y * rect.height),
    origin: { x: rect.left + (center.x + 1) * rect.width / 2, y: rect.top + (1 - center.y) * rect.height / 2,
      size: Math.max(4, Math.abs(corner.x - center.x) * rect.width) }
  }
}
