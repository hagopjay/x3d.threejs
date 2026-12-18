// Small three.js effect helpers shared by the demos: soft additive sprite clouds, mulberry32 RNG, colour ramps.
export const rng = (seed: number) => {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};

export type RGB = [number, number, number];
export const ramp = (stops: RGB[], t: number): RGB => {
  t = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t)), f = t - i, a = stops[i], b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
};
export const hexToRgb = (h: string): RGB => {
  const n = parseInt(h.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/** Additive round sprites with per-point size, colour and alpha. Sizes are in world units (perspective-correct). */
export function makeSprites(THREE: any, max: number, opts: { soft?: number; depthTest?: boolean; blending?: 'add' | 'normal' } = {}) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(max * 3), col = new Float32Array(max * 3), size = new Float32Array(max), alpha = new Float32Array(max);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  g.setDrawRange(0, 0);
  const m = new THREE.ShaderMaterial({
    uniforms: { uPx: { value: 600 }, uGain: { value: 1 }, uSoft: { value: opts.soft ?? 2.2 } },
    vertexShader: `attribute float aSize; attribute float aAlpha; varying vec3 vC; varying float vA; uniform float uPx;
      void main(){ vC = color; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * uPx / max(-mv.z, 0.01), 0., 96.); }`,
    fragmentShader: `varying vec3 vC; varying float vA; uniform float uGain; uniform float uSoft;
      void main(){ vec2 d = gl_PointCoord - .5; float r = dot(d,d)*4.; if (r > 1.) discard; float k = exp(-r*uSoft); ${opts.blending === 'normal' ? 'gl_FragColor = vec4(vC * uGain, k * vA);' : 'gl_FragColor = vec4(vC * uGain * k * vA, 1.);'} }`,
    transparent: true, depthWrite: false, depthTest: opts.depthTest ?? true, vertexColors: true,
    blending: opts.blending === 'normal' ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = 10;
  return {
    pts, pos, col, size, alpha, material: m,
    commit(n: number) {
      g.setDrawRange(0, n);
      for (const k of ['position', 'color', 'aSize', 'aAlpha']) (g.attributes as any)[k].needsUpdate = true;
    },
    /** keep the pixel scale in step with the camera */
    sync(body: any) {
      const cam = body.cam, h = (body.canvas?.clientHeight || 600) * (body.renderer?.getPixelRatio?.() || 1);
      const fov = cam?.isPerspectiveCamera ? cam.fov * Math.PI / 180 : 0.7;
      m.uniforms.uPx.value = h / (2 * Math.tan(fov / 2));
    },
  };
}
