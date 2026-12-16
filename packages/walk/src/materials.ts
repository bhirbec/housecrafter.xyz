import * as THREE from 'three';
import { MATERIALS_BY_ID, textureUrl, type TextureMaterial } from '@housecrafter/textures';

/**
 * Builds one `MeshStandardMaterial` per manifest material, its maps repeating once per
 * `tileSizeMeters`. Geometry handed to these materials carries UVs in metres (see `metreBox`).
 */
export class MaterialLibrary {
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly loader = new THREE.TextureLoader(); // no manager of its own: Marble3's loading screen counts these
  readonly extra: THREE.Material[] = [];

  constructor(private readonly baseUrl: string) {}

  get(id: string | undefined, fallback: string): THREE.MeshStandardMaterial {
    const info = (id && MATERIALS_BY_ID.get(id)) || MATERIALS_BY_ID.get(fallback);
    if (!info) throw new Error(`Unknown material ${id ?? fallback}`);
    let m = this.materials.get(info.id);
    if (!m) {
      m = this.build(info);
      this.materials.set(info.id, m);
    }
    return m;
  }

  private build(info: TextureMaterial): THREE.MeshStandardMaterial {
    const load = (path: string, srgb: boolean) => {
      const tex = this.loader.load(textureUrl(this.baseUrl, path));
      if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1 / info.tileSizeMeters.u, 1 / info.tileSizeMeters.v);
      return tex;
    };
    return new THREE.MeshStandardMaterial({
      name: info.id,
      map: load(info.maps.color, true),
      normalMap: load(info.maps.normal, false),
      roughnessMap: load(info.maps.roughness, false),
      ...(info.maps.ao ? { aoMap: load(info.maps.ao, false) } : {}),
      side: THREE.DoubleSide,
    });
  }

  /** A material not from the manifest (glass, metal, ground), disposed with the library. */
  plain(params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial(params);
    this.extra.push(m);
    return m;
  }

  dispose(): void {
    for (const m of [...this.materials.values(), ...this.extra]) {
      for (const t of [(m as THREE.MeshStandardMaterial).map, (m as THREE.MeshStandardMaterial).normalMap, (m as THREE.MeshStandardMaterial).roughnessMap, (m as THREE.MeshStandardMaterial).aoMap]) t?.dispose();
      m.dispose();
    }
    this.materials.clear();
  }
}

/**
 * A `BoxGeometry` whose UVs are in metres, so a material's repeat of 1 / tile size gives the
 * texture its real size on every face. `u0`/`v0` shift the long faces so pieces of one wall line up.
 */
export function metreBox(width: number, height: number, depth: number, u0 = 0, v0 = 0): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(width, height, depth);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // BoxGeometry faces, 4 vertices each: +x, -x, +y, -y, +z, -z; each face's UV spans 0..1.
  const sizes: [number, number, number, number][] = [
    [depth, height, 0, v0],
    [depth, height, 0, v0],
    [width, depth, u0, 0],
    [width, depth, u0, 0],
    [width, height, u0, v0],
    [width, height, -u0 - width, v0],
  ];
  sizes.forEach(([su, sv, ou, ov], face) => {
    for (let i = face * 4; i < face * 4 + 4; i++) uv.setXY(i, ou + uv.getX(i) * su, ov + uv.getY(i) * sv);
  });
  uv.needsUpdate = true;
  return g;
}

/** An upright `CylinderGeometry` whose UVs are in metres: around and up its side, across its caps. */
export function metreCylinder(diameter: number, height: number): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(diameter / 2, diameter / 2, height, 20);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const normal = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const cap = Math.abs(normal.getY(i)) > 0.5;
    uv.setXY(i, uv.getX(i) * (cap ? diameter : Math.PI * diameter), uv.getY(i) * (cap ? diameter : height));
  }
  return g;
}

/** Sets UVs in metres on a non-indexed triangle geometry, projected on the plane its normal faces most. */
export function planarMetreUVs(g: THREE.BufferGeometry): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    const [ax, ay, az] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    for (let k = 0; k < 3; k++) {
      const p = [a, b, c][k]!;
      // A sloped roof face: stretch the downhill axis by the slope so tiles keep their real size.
      const slope = ay > 0.05 ? 1 / ay : 1;
      const [u, v] = ay >= ax && ay >= az ? (ax > az ? [p.z, p.x * slope] : [p.x, p.z * slope]) : ax >= az ? [p.z, p.y] : [p.x, p.y];
      uv[(i + k) * 2] = u;
      uv[(i + k) * 2 + 1] = v;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
