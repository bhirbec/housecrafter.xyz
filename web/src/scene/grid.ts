import * as THREE from "three";

export const MINOR_STEP = 1;
export const MAJOR_EVERY = 5;

const VERTEX = `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

// One-pixel lines at any zoom (fwidth), dropped before they blur into a tint, on a disc that fades out.
const FRAGMENT = `
uniform vec3 uCentre;
uniform float uRadius;
uniform float uStep;
uniform float uMajorEvery;
uniform vec3 uMinor;
uniform vec3 uMajor;
varying vec3 vWorld;
float lines(vec2 p, float size) {
  vec2 cell = p / size;
  vec2 width = fwidth(cell);
  vec2 near = abs(fract(cell - 0.5) - 0.5) / width;
  return (1.0 - min(min(near.x, near.y), 1.0)) * (1.0 - smoothstep(0.25, 0.6, max(width.x, width.y)));
}
void main() {
  float fade = 1.0 - smoothstep(0.3, 1.0, distance(vWorld.xz, uCentre.xz) / uRadius);
  float minor = lines(vWorld.xz, uStep) * 0.55;
  float major = lines(vWorld.xz, uStep * uMajorEvery) * 0.9;
  gl_FragColor = vec4(mix(uMinor, uMajor, step(minor, major)), max(minor, major) * fade);
  #include <colorspace_fragment>
}`;

export interface Grid {
  mesh: THREE.Mesh;
  /** Centres the grid under the orbit target and sizes it to the camera's distance. */
  update(target: THREE.Vector3, distance: number): void;
  setColors(minor: THREE.ColorRepresentation, major: THREE.ColorRepresentation): void;
  dispose(): void;
}

/** A metre grid on the ground (1 m minor, 5 m major lines), fading with distance. */
export function createGrid(minor: THREE.ColorRepresentation = 0x2c3036, major: THREE.ColorRepresentation = 0x434951): Grid {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uCentre: { value: new THREE.Vector3() },
      uRadius: { value: 60 },
      uStep: { value: MINOR_STEP },
      uMajorEvery: { value: MAJOR_EVERY },
      uMinor: { value: new THREE.Color(minor) },
      uMajor: { value: new THREE.Color(major) },
    },
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  // Above the ground plane, below the room floors (+0.02).
  mesh.position.y = 0.005;
  mesh.renderOrder = 1;
  mesh.name = "ground-grid";
  return {
    mesh,
    update(target, distance) {
      const radius = Math.max(40, distance * 3);
      material.uniforms.uRadius.value = radius;
      material.uniforms.uCentre.value.set(target.x, 0, target.z);
      mesh.position.set(target.x, 0.005, target.z);
      mesh.scale.setScalar(radius * 2);
    },
    setColors(minor, major) {
      material.uniforms.uMinor.value.set(minor);
      material.uniforms.uMajor.value.set(major);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
