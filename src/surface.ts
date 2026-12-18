import { Matrix4, Mesh, Object3D, Vector3 as V } from 'three'

// Keep triangles in package coordinates so turning or zooming the gift can't change the fit.
export function triangles(...objects: Object3D[]) {
  const points: V[] = []
  function visit(obj: Object3D, parent: Matrix4) {
    obj.updateMatrix()
    const matrix = parent.clone().multiply(obj.matrix)
    if (obj instanceof Mesh) {
      const { index, attributes } = obj.geometry
      const vertices = Array.from({ length: attributes.position.count }, (_, i) =>
        new V().fromBufferAttribute(attributes.position, i).applyMatrix4(matrix),
      )
      if (index) {
        for (let i = 0; i < index.count; i++) points.push(vertices[index.getX(i)])
      } else points.push(...vertices)
    }
    for (const child of obj.children) visit(child, matrix)
  }
  for (const obj of objects) visit(obj, new Matrix4())
  return points
}

// A taut strip bridges creases. Bound each cross-section by tangent lines
// through the outermost intersections of the mesh edges with the slice.
export function bandSurface(mesh: V[], axis: V, halfWidth: number) {
  const u = new V().crossVectors(axis, Math.abs(axis.y) > 0.9 ? new V(0, 0, 1) : new V(0, 1, 0)).normalize()
  const v = new V().crossVectors(axis, u)
  const normals = Array.from({ length: 96 }, (_, i) => {
    const angle = (i * Math.PI) / 48
    return u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle))
  })
  const slices = Array.from({ length: 7 }, (_, i) => {
    const offset = ((i - 3) / 3) * halfWidth
    const cuts: V[] = []
    for (let i = 0; i < mesh.length; i += 3) {
      let a = mesh[i + 2],
        da = a.dot(axis) - offset
      for (let j = i; j < i + 3; j++) {
        const b = mesh[j],
          db = b.dot(axis) - offset
        if (da >= 0 !== db >= 0) cuts.push(a.clone().lerp(b, da / (da - db)))
        a = b
        da = db
      }
    }
    const distances = normals.map((n) => {
      let d = 0
      for (const p of cuts) d = Math.max(d, n.dot(p))
      return d + 0.008
    })
    return { offset, distances }
  })
  return (direction: V) =>
    slices.map(({ offset, distances }) => {
      let scale = Infinity
      for (let i = 0; i < normals.length; i++) {
        const dot = direction.dot(normals[i])
        if (dot > 0) scale = Math.min(scale, distances[i] / dot)
      }
      return direction.clone().multiplyScalar(scale).addScaledVector(axis, offset)
    })
}

export const cardSize = new V(1, 0.45, 0.045)

// Find a shallow tilt that lets both ends rest on uneven wrapping. Prefer
// the original face when tipping the card wouldn't lower its center.
export function cardNormal(mesh: V[], point: V, face: V, view: V, up: V) {
  const u = new V().crossVectors(up, face).normalize()
  const v = new V().crossVectors(face, u)
  const nearby: V[] = []
  for (const p of mesh) {
    if (p.distanceToSquared(point) > 0.5) continue
    const delta = p.clone().sub(point)
    const projected = delta.clone().addScaledVector(view, -delta.dot(face) / view.dot(face))
    if (Math.abs(projected.dot(u)) <= cardSize.x / 2 && Math.abs(projected.dot(v)) <= cardSize.y / 2)
      nearby.push(delta)
  }
  const height = (n: V) => {
    let high = 0
    for (const p of nearby) high = Math.max(high, n.dot(p))
    return high + 0.12 * (1 - n.dot(face))
  }
  let normal = face,
    best = height(face)
  for (const step of [0.16, 0.08, 0.04, 0.02]) {
    const start = normal
    for (const axis of [u, v]) {
      for (const sign of [-1, 1]) {
        const n = start
          .clone()
          .addScaledVector(axis, sign * step)
          .normalize()
        if (n.dot(view) < 0.35) continue
        const h = height(n)
        if (h < best) {
          best = h
          normal = n
        }
      }
    }
  }
  return normal
}

// Clip the package to the footprint swept by the card along the pick ray.
// In these coordinates z is the required travel, and x/y are along the card.
export function cardPosition(mesh: V[], point: V, normal: V, right: V, view: V) {
  const up = new V().crossVectors(normal, right)
  const back = point.clone().addScaledVector(normal, -cardSize.z / 2)
  const facing = normal.dot(view)
  const project = (p: V) => {
    const delta = p.clone().sub(back)
    const travel = delta.dot(normal) / facing
    delta.addScaledVector(view, -travel)
    return delta.set(delta.dot(right), delta.dot(up), travel)
  }
  let lift = -Infinity
  for (let i = 0; i < mesh.length; i += 3) {
    let polygon = [project(mesh[i]), project(mesh[i + 1]), project(mesh[i + 2])]
    if (polygon.every((p) => p.z <= lift)) continue
    for (const coord of ['x', 'y'] as const) {
      for (const sign of [-1, 1]) {
        if (!polygon.length) break
        const half = cardSize[coord] / 2
        const clipped: V[] = []
        let a = polygon[polygon.length - 1]
        for (const b of polygon) {
          const da = sign * a[coord] - half,
            db = sign * b[coord] - half
          if (da > 0 !== db > 0) clipped.push(a.clone().lerp(b, da / (da - db)))
          if (db <= 0) clipped.push(b)
          a = b
        }
        polygon = clipped
      }
    }
    for (const p of polygon) lift = Math.max(lift, p.z)
  }
  return point.clone().addScaledVector(view, Number.isFinite(lift) ? lift + 0.002 / facing : 0)
}
