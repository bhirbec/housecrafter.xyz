import * as THREE from "three";
import type { MaterialLook } from "../house/materials";

const loader = new THREE.TextureLoader();
const cache = new Map<string, THREE.Texture>();
let loaded: () => void = () => {};

/** Called whenever a texture finishes loading, so the view can redraw. */
export function onTextureLoad(fn: () => void): void {
  loaded = fn;
}

/** Frees every cached texture; the next material that needs one loads it again. */
export function disposeTextures(): void {
  for (const t of cache.values()) t.dispose();
  cache.clear();
}

// Each map file belongs to one material, so its repeat can live on the cached texture.
function texture(url: string, srgb: boolean, tile: { u: number; v: number }): THREE.Texture {
  let t = cache.get(url);
  if (!t) {
    t = loader.load(url, () => loaded());
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tile.u, 1 / tile.v);
    t.anisotropy = 4;
    cache.set(url, t);
  }
  return t;
}

/** A material for `look`; surfaces must carry UVs in metres (`metreUVs`) for textures to tile at real scale. */
export function surfaceMaterial(look: MaterialLook | undefined, fallback: string, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  if (look?.kind !== "texture") return new THREE.MeshStandardMaterial({ color: look?.color ?? fallback, roughness: 0.85, ...extra });
  const { maps, tileSizeMeters: tile } = look;
  return new THREE.MeshStandardMaterial({
    map: texture(maps.color, true, tile),
    normalMap: texture(maps.normal, false, tile),
    roughnessMap: texture(maps.roughness, false, tile),
    ...(maps.ao ? { aoMap: texture(maps.ao, false, tile) } : {}),
    ...extra,
  });
}

/**
 * Replaces `geometry`'s UVs with planar coordinates in metres on each face's own plane: u runs
 * horizontally, v up the face (or along -Z on level faces). `offset` is the geometry's position in a
 * shared frame, so pieces of one wall continue each other's courses.
 */
export function metreUVs(geometry: THREE.BufferGeometry, offset = new THREE.Vector3()): THREE.BufferGeometry {
  const pos = geometry.getAttribute("position");
  const nrm = geometry.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).add(offset);
    n.fromBufferAttribute(nrm, i).normalize();
    if (Math.abs(n.y) > 0.999) u.set(1, 0, 0);
    else u.crossVectors(up, n).normalize();
    v.crossVectors(n, u);
    uv[2 * i] = p.dot(u);
    uv[2 * i + 1] = p.dot(v);
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geometry;
}
