import type { DemoDef, DemoHost, DemoLive, Params } from './types';
import { makeSprites, ramp, rng, type RGB } from './fx';

/** Khufu, laid stone by stone: the Great Pyramid as up to ~970,000 lit stone splats, one cluster per masonry block, on a relightable
 *  X3D Giza plateau (terrain, Khafre, Menkaure, the queens' pyramids, mastabas, a sphinx). Inspired by the PolyXandria Giza page. */

const f = (n: number) => +n.toFixed(2);
const v3 = (a: number[]) => a.map(f).join(' ');
const B = 230.34, H = 146.6;           // Khufu: base and height in metres
const MAXSPLATS = 970_654;

// ---------------------------------------------------------------------------------------------------------------- sun and sky
const SUN_COL: Array<[number, RGB]> = [[-4, [1, .3, .1]], [3, [1, .5, .22]], [10, [1, .72, .42]], [25, [1, .9, .74]], [60, [1, .96, .9]]];
const HOR: Array<[number, RGB]> = [[-12, [.03, .04, .09]], [-3, [.34, .2, .27]], [3, [1, .55, .3]], [14, [.97, .78, .6]], [40, [.76, .84, .94]], [80, [.7, .8, .95]]];
const ZEN: Array<[number, RGB]> = [[-12, [.005, .008, .03]], [-3, [.05, .07, .2]], [6, [.2, .3, .6]], [25, [.16, .34, .78]], [80, [.12, .3, .82]]];
function byElev(stops: Array<[number, RGB]>, e: number): RGB {
  if (e <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) if (e <= stops[i][0]) { const [e0, c0] = stops[i - 1], [e1, c1] = stops[i], k = (e - e0) / (e1 - e0); return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k]; }
  return stops[stops.length - 1][1];
}
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const SKY_V = `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position.z = gl_Position.w; }`;
const SKY_F = `varying vec3 vD; uniform vec3 uZen, uHor, uSun, uSunCol; uniform float uStars, uT, uHaze;
float h31(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
void main(){ vec3 d = normalize(vD); float e = d.y; vec3 s = normalize(uSun);
  vec3 c = mix(uHor, uZen, pow(smoothstep(-.05, .8, e), .6));
  c = mix(c, uHor*.7, smoothstep(0., -.3, e));
  float sd = max(dot(d, s), 0.);
  c += uSunCol * (pow(sd, 6.)*.25 + pow(sd, 60.)*.5 + smoothstep(.99982, .99994, sd)*14.) * (1.+uHaze*.5);
  vec3 q = d*210.; vec3 id = floor(q); float r = h31(id); float st = step(.972, r) * smoothstep(.36, .0, length(fract(q)-.5)) * (.6+.4*sin(uT*(1.+r*4.)+r*30.)) * uStars * smoothstep(0.,.15,e);
  c += vec3(.8,.88,1.) * st * 2.2;
  vec3 md = -s; c += vec3(.8,.85,1.) * (smoothstep(.9996, .9998, dot(d, md))*3.) * uStars * step(0., md.y);
  gl_FragColor = vec4(c, 1.); }`;

const SPLAT_V = `attribute vec4 aN; attribute vec4 aU; attribute vec3 aC;
uniform float uPx, uSize, uProg, uRelief, uVar, uHaze, uFlashOn, uFlashCos, uSandFade, uTime, uNC;
uniform vec3 uSun, uSunCol, uSky, uGround, uTint, uHazeCol, uFlashPos, uFlashDir, uFlashCol;
varying vec3 vCol; varying float vVis;
void main(){
  float vis = step(aU.w, uProg + .0005);
  vec3 n0 = normalize(aN.xyz); float u = aU.x, v = aU.y;
  float edge = min(min(u, 1.-u), 1.) ; float eu = 1.-smoothstep(0., .14, edge); float tv = smoothstep(.72, 1., v), bv = 1.-smoothstep(0., .1, v);
  float inset = (tv*.2 + eu*.1 + bv*.05) * uRelief * aN.w;
  vec3 p = position - n0*inset;
  vec3 N = normalize(n0 + vec3(0.,1.,0.)*(tv*1.1*uRelief*aN.w) - vec3(0.,1.,0.)*bv*.5*uRelief*aN.w);
  float ao = 1. - (eu*.35 + tv*.15 + bv*.3)*uRelief*aN.w;
  float ndl = max(dot(N, uSun), 0.);
  vec3 base = pow(aC, vec3(2.2)) * uTint * (1. + (aU.z-.5)*uVar);
  vec3 amb = mix(uGround, uSky, N.y*.5+.5);
  vec3 lit = base * (uSunCol*ndl + amb) * ao;
  vec4 mv = modelViewMatrix * vec4(p, 1.); float dist = -mv.z;
  vec3 wp = (modelMatrix * vec4(p,1.)).xyz; vec3 toP = wp - uFlashPos; float fd = length(toP); vec3 fdir = toP/max(fd,.001);
  float cone = smoothstep(uFlashCos, uFlashCos+.05, dot(fdir, uFlashDir));
  lit += base * uFlashCol * cone * max(dot(N, -fdir), 0.) * uFlashOn * (1./(1.+fd*fd*.00012)) * 6.;
  float fog = 1. - exp(-dist * uHaze * .0007);
  vCol = mix(lit, uHazeCol, clamp(fog, 0., .92));
  vVis = vis;
  gl_Position = projectionMatrix * mv;
  float sz = uSize * mix(1., .16, aN.w < .5 ? 1. : 0.);
  gl_PointSize = vis * clamp(sz * uPx / max(dist, .1), 1.6, 70.);
  if (aN.w < .5) gl_PointSize *= smoothstep(uSandFade, uSandFade*.5, dist) ;
}`;
const SPLAT_F = `varying vec3 vCol; varying float vVis; void main(){ if (vVis < .5) discard; vec2 d = gl_PointCoord-.5; float r = dot(d,d)*4.; if (r > 1.) discard; gl_FragColor = vec4(vCol * (1. - .18*r), 1.); }`;

// ---------------------------------------------------------------------------------------------------------------- splat generation
interface SplatData { n: number; pos: Float32Array; col: Uint8Array; nor: Int8Array; uv: Uint8Array; courses: number; groundStart: number }

function genSplats(seed: number): SplatData {
  const rand = rng(seed * 104729 + 3);
  const faces = [0, 1, 2, 3].map((i) => { const a = i * Math.PI / 2; return { c: Math.cos(a), s: Math.sin(a) }; });
  // course heights: thick at the base, thin at the top
  const ys: number[] = [0];
  while (ys[ys.length - 1] < H) { const y = ys[ys.length - 1]; ys.push(Math.min(H, y + (1.15 - .62 * (y / H)) * (.92 + rand() * .16))); }
  const NC = ys.length - 1;
  const half = (y: number) => (B / 2) * (1 - y / H);
  const nF = [0, (B / 2) / H, -1], nl = Math.hypot(nF[1], nF[2]), n0 = [0, nF[1] / nl, nF[2] / nl];
  // pass 1: count blocks to size the arrays
  const GROUND = 150_000, dens = MAXSPLATS / (2 * B * Math.hypot(H, B / 2));
  const total = MAXSPLATS + GROUND;
  const pos = new Float32Array(total * 3), col = new Uint8Array(total * 4), nor = new Int8Array(total * 4), uv = new Uint8Array(total * 4);
  const perm = new Uint32Array(MAXSPLATS); for (let i = 0; i < MAXSPLATS; i++) perm[i] = i;
  for (let i = MAXSPLATS - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  let k = 0;
  const put = (slot: number, p: number[], c: RGB, nn: number[], u: number, v: number, r: number, cs: number, w: number) => {
    pos[slot * 3] = p[0]; pos[slot * 3 + 1] = p[1]; pos[slot * 3 + 2] = p[2];
    col[slot * 4] = Math.max(0, Math.min(255, c[0] * 255)); col[slot * 4 + 1] = Math.max(0, Math.min(255, c[1] * 255)); col[slot * 4 + 2] = Math.max(0, Math.min(255, c[2] * 255));
    nor[slot * 4] = nn[0] * 127; nor[slot * 4 + 1] = nn[1] * 127; nor[slot * 4 + 2] = nn[2] * 127; nor[slot * 4 + 3] = w * 127;
    uv[slot * 4] = u * 255; uv[slot * 4 + 1] = v * 255; uv[slot * 4 + 2] = r * 255; uv[slot * 4 + 3] = cs * 255;
  };
  for (let ci = 0; ci < NC && k < MAXSPLATS; ci++) {
    const y0 = ys[ci], y1 = ys[ci + 1], hh = (y1 - y0) * Math.hypot(1, (B / 2) / H);
    const cst = ci / NC;
    for (let fi = 0; fi < 4; fi++) {
      const { c: ca, s: sa } = faces[fi];
      const wMid = half((y0 + y1) / 2);
      let x = -wMid, firstBlock = ci % 2 === 1;      // odd courses start with a half block: staggered joints
      while (x < wMid && k < MAXSPLATS) {
        const bw = firstBlock ? .35 + rand() * .8 : 1.1 + rand() * 1.1, xe = Math.min(wMid, x + bw);
        firstBlock = false;
        if (xe - x < .25) { x = xe; continue; }
        // block colour: warm limestone with a few paler and darker stones, dust at the foot, a sun-bleached upper third
        const t = rand(), bl = ramp([[.66, .54, .36], [.78, .66, .46], [.86, .77, .58]], t * t * .6 + t * .4 + (rand() - .5) * .1);
        const foot = Math.max(0, 1 - y0 / 14), bleach = smooth(.5, 1, y0 / H) * .06;
        const mean: RGB = [bl[0] * (1 - foot * .25) + foot * .16 + bleach, bl[1] * (1 - foot * .25) + foot * .1 + bleach, bl[2] * (1 - foot * .25) + foot * .02 + bleach];
        const cnt = Math.max(1, Math.round((xe - x) * hh * dens * (.7 + rand() * .6)));
        for (let s = 0; s < cnt && k < MAXSPLATS; s++, k++) {
          const u = (s % Math.ceil(Math.sqrt(cnt)) + rand()) / Math.ceil(Math.sqrt(cnt)), v = (Math.floor(s / Math.ceil(Math.sqrt(cnt))) + rand()) / Math.ceil(Math.sqrt(cnt));
          const uu = Math.min(.999, u), vv = Math.min(.999, v);
          const py = y0 + (y1 - y0) * vv, hp = half(py), px = Math.max(-hp, Math.min(hp, x + (xe - x) * uu)), pz = -hp;
          // rotate around Y by the face
          const wx = px * ca + pz * sa, wz = -px * sa + pz * ca;
          const nx = n0[0] * ca + n0[2] * sa, nz = -n0[0] * sa + n0[2] * ca;
          const jit = (rand() - .5) * .08;
          put(perm[k], [wx + jit, py, wz + jit], [mean[0] * (.92 + rand() * .16), mean[1] * (.92 + rand() * .16), mean[2] * (.92 + rand() * .16)], [nx, n0[1], nz], uu, vv, rand(), cst, 1);
        }
        x = xe;
      }
    }
  }
  // slots the block layout did not reach repeat earlier splats so the buffer has no stray points
  for (let q = k; q < MAXSPLATS && k > 0; q++) { const src = perm[Math.floor(rand() * k)], dst = perm[q]; for (let c = 0; c < 3; c++) pos[dst * 3 + c] = pos[src * 3 + c]; for (let c = 0; c < 4; c++) { col[dst * 4 + c] = col[src * 4 + c]; nor[dst * 4 + c] = nor[src * 4 + c]; uv[dst * 4 + c] = uv[src * 4 + c]; } }
  const nMain = k;
  // sand around the plateau: small points fading with distance
  const g0 = MAXSPLATS;
  for (let i = 0; i < GROUND; i++) {
    const a = rand() * 6.2832, r = 118 + Math.pow(rand(), 1.7) * 900, px = Math.cos(a) * r, pz = Math.sin(a) * r;
    const t = rand(), c = ramp([[.72, .58, .38], [.84, .7, .48], [.9, .8, .6]], t);
    put(g0 + i, [px, .02 + rand() * .2, pz], [c[0], c[1], c[2]], [0, 1, 0], rand(), .5, rand(), 0, 0);
  }
  void nMain;
  return { n: total, pos, col, nor, uv, courses: NC, groundStart: g0 };
}

// ---------------------------------------------------------------------------------------------------------------- X3D scene
const noise2 = (x: number, y: number) => { const h = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }; const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy); return (h(ix, iy) * (1 - ux) + h(ix + 1, iy) * ux) * (1 - uy) + (h(ix, iy + 1) * (1 - ux) + h(ix + 1, iy + 1) * ux) * uy; };

function buildX3D(p: Params) {
  const rand = rng(Math.floor(p.seed) * 31 + 7);
  const ap = (c: RGB, r = .9, m = 0, e?: RGB) => `<Appearance><PhysicalMaterial baseColor='${v3(c)}' roughness='${r}' metallic='${m}'${e ? ` emissiveColor='${v3(e)}'` : ''}/></Appearance>`;
  const out: string[] = [];
  // terrain: a flat plateau with dunes outside it
  const N = 181, SP = 20, CX = 450, CZ = 450, half = (N - 1) / 2 * SP;
  const hts: number[] = [], cols: number[] = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = CX - half + i * SP, z = CZ - half + j * SP, d = Math.hypot(x - CX, z - CZ), m = smooth(1150, 1750, d);
    const dune = Math.pow(noise2(x * .0035 + 3, z * .0035) * .7 + noise2(x * .009, z * .009 + 9) * .3, 1.6) * 70 - 10;
    const ripple = noise2(x * .06, z * .06) * .4;
    hts.push(f(m * dune + (1 - m) * (ripple * .3 - .15) - (d < 1750 ? 0 : 0)));
    const t = noise2(x * .02, z * .02), c = ramp([[.66, .53, .35], [.82, .68, .46], [.9, .8, .6]], t * .8 + (1 - m) * .1);
    cols.push(f(c[0]), f(c[1]), f(c[2]));
  }
  out.push(`<Transform translation='${v3([CX - half, 0, CZ - half])}'><Shape DEF='terrain'><Appearance><PhysicalMaterial baseColor='1 1 1' roughness='1'/></Appearance><ElevationGrid xDimension='${N}' zDimension='${N}' xSpacing='${SP}' zSpacing='${SP}' creaseAngle='1.2' colorPerVertex='true' height='${hts.join(' ')}'><Color color='${cols.join(' ')}'/></ElevationGrid></Shape></Transform>`);

  const pyramid = (x: number, z: number, b: number, h: number, c: RGB, capFrac = 0, name = '') => {
    const hb = b / 2;
    const body = `<Shape${name ? ` DEF='${name}'` : ''}>${ap(c, .85)}<IndexedFaceSet solid='false' creaseAngle='0' coordIndex='0 1 4 -1 1 2 4 -1 2 3 4 -1 3 0 4 -1'><Coordinate point='${v3([-hb, 0, -hb, hb, 0, -hb, hb, 0, hb, -hb, 0, hb, 0, h, 0])}'/></IndexedFaceSet></Shape>`;
    let cap = '';
    if (capFrac > 0) { const ch = h * capFrac, cb = hb * capFrac; cap = `<Shape>${ap([.92, .9, .84], .5)}<IndexedFaceSet solid='false' creaseAngle='0' coordIndex='0 1 4 -1 1 2 4 -1 2 3 4 -1 3 0 4 -1'><Coordinate point='${v3([-cb * 1.003, h - ch, -cb * 1.003, cb * 1.003, h - ch, -cb * 1.003, cb * 1.003, h - ch, cb * 1.003, -cb * 1.003, h - ch, cb * 1.003, 0, h + .3, 0])}'/></IndexedFaceSet></Shape>`; }
    return `<Transform translation='${v3([x, 0, z])}'>${body}${cap}</Transform>`;
  };
  out.push(pyramid(500, 470, 215.3, 143.5, [.78, .67, .5], .22, 'khafre'));
  out.push(pyramid(930, 990, 102.2, 65.5, [.7, .52, .4], 0, 'menkaure'));
  [[-62, 0], [0, 0], [62, 0]].forEach(([dz], i) => out.push(pyramid(185 + 6, dz + 20, 49, i === 1 ? 30 : 28, [.8, .68, .5])));
  [[-.7, 1000], [.7, 1000], [0, 1180]].forEach(([dx, dz]) => out.push(pyramid(930 + dx * 90, 990 + (dz - 1000) * 0.5 + 60, 30, 20, [.74, .6, .44])));
  // mastabas west of Khufu
  for (let i = 0; i < 5; i++) for (let j = 0; j < 12; j++) {
    const x = -230 - i * 36 + (rand() - .5) * 6, z = -170 + j * 30 + (rand() - .5) * 6, w = 12 + rand() * 8, d = 7 + rand() * 6, hh = 3 + rand() * 3;
    out.push(`<Transform translation='${v3([x, hh / 2, z])}'><Shape>${ap([.8, .68, .48], .95)}<Box size='${v3([w, hh, d])}'/></Shape></Transform>`);
  }
  // a low-poly sphinx lying along +z, facing -z
  const sph = (pos: number[], s: number[], c: RGB, d?: string) => `<Transform translation='${v3(pos)}'><Shape${d ? ` DEF='${d}'` : ''}>${ap(c, .9)}<Box size='${v3(s)}'/></Shape></Transform>`;
  const sc: RGB = [.82, .7, .5];
  out.push(`<Transform translation='300 0 250'>${sph([0, 4, 0], [19, 8, 40], sc)}${sph([0, 9, 4], [17, 9, 32], sc)}${sph([-6.5, 2.2, -27], [4.5, 4.4, 20], sc)}${sph([6.5, 2.2, -27], [4.5, 4.4, 20], sc)}${sph([0, 14.5, -17], [8.4, 10, 8], [.78, .66, .46])}${sph([0, 21, -17], [11, 3.2, 9], [.2, .35, .62])}</Transform>`);
  // sun and a soft fill
  out.push(`<DirectionalLight DEF='sun' direction='-.4 -.5 .75' color='1 .9 .75' intensity='1.2' shadows='true'/>`);
  out.push(`<DirectionalLight DEF='skyfill' direction='.3 -.4 -.8' color='.5 .6 .9' intensity='.18'/>`);

  const views: Array<[string, number[], number[]]> = [
    ['Approach down the axis', [0, 11, -760], [0, 62, 0]],
    ['Corner', [330, 34, -330], [0, 72, 0]],
    ['Foot of the wall', [95, 3.2, -138], [10, 46, -115]],
    ['Three pyramids', [-760, 190, 560], [420, 50, 520]],
    ['Bird’s-eye', [260, 470, -560], [0, 10, 40]],
    ['Sphinx and Khufu', [420, 22, 150], [110, 50, -20]],
  ];
  const vp = views.map(([n, e, t]) => {
    const dx = t[0] - e[0], dy = t[1] - e[1], dz = t[2] - e[2], yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
    const q = [cy * sp, sy * cp, -sy * sp, cy * cp], ang = 2 * Math.acos(Math.min(1, q[3])), s = Math.sqrt(1 - q[3] * q[3]) || 1;
    return `<Viewpoint description='${n}' position='${v3(e)}' centerOfRotation='${v3(t)}' orientation='${f(q[0] / s)} ${f(q[1] / s)} ${f(q[2] / s)} ${f(ang)}' fieldOfView='.75'/>`;
  }).join('');
  return `<?xml version='1.0' encoding='UTF-8'?>\n<X3D profile='Full' version='4.1'><head><meta name='title' content='Khufu, laid stone by stone'/></head><Scene><WorldInfo title='Khufu, laid stone by stone' info='"Procedural Giza plateau generated by x3d.threejs. Dimensions after survey values: base 230.34 m, height 146.6 m."'/><NavigationInfo headlight='false' type='"EXAMINE" "ANY"' speed='40'/><Background skyColor='.5 .65 .9'/>${vp}${out.join('')}</Scene></X3D>`;
}

// ---------------------------------------------------------------------------------------------------------------- live layer
const TINTS: Record<string, RGB> = { limestone: [1, 1, 1], granite: [1.0, .62, .6], lapis: [.5, .65, 1.6], gold: [1.7, 1.25, .35], ghost: [1.4, 1.45, 1.6], jade: [.6, 1.25, .8] };

function makeLive(splats: SplatData) {
  return (host: DemoHost, p: Params): DemoLive => {
    const { THREE, body } = host, cam = body.cam;
    const st = { ...p } as Params;
    const sun = new THREE.Vector3();
    // sky
    const skyMat = new THREE.ShaderMaterial({ vertexShader: SKY_V, fragmentShader: SKY_F, side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: { uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uStars: { value: 0 }, uT: { value: 0 }, uHaze: { value: 1 } } });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), skyMat); sky.renderOrder = -100; sky.frustumCulled = false; host.add(sky);

    // splat cloud
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(splats.pos, 3));
    g.setAttribute('aC', new THREE.BufferAttribute(new Uint8Array(splats.n * 3).map((_, i) => splats.col[Math.floor(i / 3) * 4 + (i % 3)]), 3, true));
    g.setAttribute('aN', new THREE.BufferAttribute(splats.nor, 4, true));
    g.setAttribute('aU', new THREE.BufferAttribute(splats.uv, 4, true));
    g.setDrawRange(0, 0);
    const U = (v: any) => ({ value: v });
    const mat = new THREE.ShaderMaterial({ vertexShader: SPLAT_V, fragmentShader: SPLAT_F, uniforms: {
      uPx: U(600), uSize: U(1), uProg: U(1), uRelief: U(1), uVar: U(.6), uHaze: U(1), uFlashOn: U(0), uFlashCos: U(.97), uSandFade: U(700), uTime: U(0), uNC: U(splats.courses),
      uSun: U(new THREE.Vector3(0, 1, 0)), uSunCol: U(new THREE.Color()), uSky: U(new THREE.Color()), uGround: U(new THREE.Color()), uTint: U(new THREE.Color(1, 1, 1)), uHazeCol: U(new THREE.Color()),
      uFlashPos: U(new THREE.Vector3()), uFlashDir: U(new THREE.Vector3(0, 0, 1)), uFlashCol: U(new THREE.Color(1, .82, .55)),
    } });
    const cloud = new THREE.Points(g, mat); cloud.frustumCulled = false; host.add(cloud);
    // the ground sand shares the buffers: a second Points object drawing the tail of the arrays
    const gg = new THREE.BufferGeometry(); for (const k of Object.keys(g.attributes)) gg.setAttribute(k, (g.attributes as any)[k]); gg.setDrawRange(splats.groundStart, splats.n - splats.groundStart);
    const sand = new THREE.Points(gg, mat); sand.frustumCulled = false; host.add(sand);

    // stepped core under the splats (shadow caster; draws up to `progress`)
    const core = (() => {
      const ys: number[] = [0]; const NC = splats.courses; for (let i = 1; i <= NC; i++) ys.push(H * i / NC);
      const pos: number[] = [], idx: number[] = [], sc = .985;
      const hw = (y: number) => (B / 2) * (1 - y / H) * sc;
      let vi = 0;
      for (let c = 0; c < NC; c++) {
        const a = ys[c], b = ys[c + 1], wa = hw(a), wb = hw(b);
        const ring = [[-wa, a, -wa], [wa, a, -wa], [wa, a, wa], [-wa, a, wa], [-wb, b, -wb], [wb, b, -wb], [wb, b, wb], [-wb, b, wb]];
        for (const r of ring) pos.push(...r);
        const o = vi; vi += 8;
        for (let s = 0; s < 4; s++) { const s1 = (s + 1) % 4; idx.push(o + s, o + s1, o + 4 + s1, o + s, o + 4 + s1, o + 4 + s); }
        idx.push(o + 4, o + 5, o + 6, o + 4, o + 6, o + 7);
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: new THREE.Color(.42, .34, .22), roughness: 1, side: THREE.DoubleSide }));
      mesh.castShadow = true; mesh.receiveShadow = true;
      return { mesh, per: 30, NC };
    })();
    host.add(core.mesh);
    // electrum capstone
    const capMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(1, .78, .3), metalness: 1, roughness: .18, emissive: new THREE.Color(1, .6, .15), emissiveIntensity: .8 });
    const cap = new THREE.Mesh(new THREE.ConeGeometry(4.2, 5.8, 4), capMat); cap.rotation.y = Math.PI / 4; cap.position.set(0, H - 2.9 + .3, 0); cap.castShadow = true;
    host.add(cap);
    const glint = makeSprites(THREE, 2, { soft: 1.2 }); host.add(glint.pts);

    // dust drifting over the sand
    const ND = 2200, dust = makeSprites(THREE, ND, { soft: 1.2, blending: 'normal' }); host.add(dust.pts);
    const rand = rng(11), dp = new Float32Array(ND * 3), dph = new Float32Array(ND);
    for (let i = 0; i < ND; i++) { const a = rand() * 6.2832, r = 20 + rand() * 900; dp[i * 3] = Math.cos(a) * r; dp[i * 3 + 1] = rand() * 30; dp[i * 3 + 2] = Math.sin(a) * r; dph[i] = rand() * 6.28; }

    // torch ("lights out")
    const torch = new THREE.SpotLight(0xffd9a0, 0, 2500, .3, .7, 1.2); torch.castShadow = false; host.add(torch); host.add(torch.target);
    const ray = { x: 0, y: 0 }, canvas: HTMLCanvasElement = body.canvas;
    const onMove = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); ray.x = ((e.clientX - r.left) / r.width) * 2 - 1; ray.y = -(((e.clientY - r.top) / r.height) * 2 - 1); };
    canvas.addEventListener('pointermove', onMove);

    let building = 0;
    const apply = () => {
      const e = st.sunEl, az = st.sunAz * Math.PI / 180, ce = Math.cos(e * Math.PI / 180);
      sun.set(Math.sin(az) * ce, Math.sin(e * Math.PI / 180), Math.cos(az) * ce).normalize();
      const sunCol = byElev(SUN_COL, e), hor = byElev(HOR, e), zen = byElev(ZEN, e);
      const up = smooth(-5, 4, e);
      const u = skyMat.uniforms;
      u.uZen.value.setRGB(...zen); u.uHor.value.setRGB(...hor); u.uSun.value.copy(sun); u.uSunCol.value.setRGB(...sunCol);
      u.uStars.value = st.stars * (1 - smooth(-12, 2, e)); u.uHaze.value = st.haze;
      const mu = mat.uniforms;
      const day = e > -3, nightK = Math.max(0, Math.min(1, -e / 12 + .5));
      const lightDir = day ? sun.clone() : sun.clone().negate();
      mu.uSun.value.copy(lightDir);
      if (day) mu.uSunCol.value.setRGB(sunCol[0], sunCol[1], sunCol[2]).multiplyScalar(2.6 * Math.max(.04, up));
      else mu.uSunCol.value.setRGB(.55, .66, 1).multiplyScalar(.3 * nightK);
      mu.uSky.value.setRGB(zen[0] * .9 + hor[0] * .25, zen[1] * .9 + hor[1] * .25, zen[2] * .9 + hor[2] * .25).multiplyScalar(.75);
      mu.uGround.value.setRGB(hor[0] * .55, hor[1] * .45, hor[2] * .35).multiplyScalar(.7);
      mu.uHazeCol.value.setRGB(hor[0], hor[1], hor[2]);
      mu.uHaze.value = st.haze;
      host.setField('sun', 'direction', [-lightDir.x, -lightDir.y, -lightDir.z]);
      host.setField('sun', 'color', day ? sunCol : [.55, .66, 1]);
      host.setField('sun', 'intensity', day ? 0.2 + 1.2 * up : .25 * nightK + .05);
      host.setField('skyfill', 'intensity', .1 + .12 * up);
      // core colour follows the splat tint
      (core.mesh.material as any).color.setRGB(.42, .34, .22).multiply(mu.uTint.value);
      glint.pts.visible = e > -2 && st.progress > .995;
    };
    const applyStatic = () => {
      const mu = mat.uniforms, t = TINTS[st.tint] || TINTS.limestone;
      mu.uTint.value.setRGB(...t); mu.uSize.value = st.splat; mu.uRelief.value = st.relief; mu.uVar.value = st.variance; mu.uProg.value = st.progress;
      g.setDrawRange(0, Math.floor(MAXSPLATS * st.detail));
      core.mesh.geometry.setDrawRange(0, Math.max(0, Math.min(core.NC, Math.ceil(st.progress * core.NC))) * core.per);
      cap.visible = st.capstone && st.progress > .995; capMat.emissiveIntensity = .5 + .6 * Math.max(0, Math.sin(st.sunEl * Math.PI / 180));
      sand.visible = !!st.sand;
      torch.intensity = st.torch ? 900 * st.torchPower : 0; mu.uFlashOn.value = st.torch ? st.torchPower : 0;
      host.applyLook({ bloomWeight: st.bloom, exposure: st.exposure, bloom: true });
      body.autoOrbit = st.spin > 0;
      apply();
    };
    applyStatic();

    const v = new THREE.Vector3(), d = new THREE.Vector3(), tmp = new THREE.Vector3();
    return {
      set(id, val) {
        st[id] = val;
        if (id === 'build') { building = val ? 1 : 0; if (val && st.progress > .99) { st.progress = 0; } }
        applyStatic();
      },
      update(t, dt) {
        const mu = mat.uniforms;
        sky.position.copy(cam.position); skyMat.uniforms.uT.value = t; mu.uTime.value = t;
        const h = (body.canvas?.clientHeight || 600) * (body.renderer?.getPixelRatio?.() || 1), fov = cam.isPerspectiveCamera ? cam.fov * Math.PI / 180 : .8;
        mu.uPx.value = h / (2 * Math.tan(fov / 2));
        dust.sync(body); glint.sync(body);
        if (st.build) {
          st.progress = Math.min(1, st.progress + dt * st.buildSpeed * .02);
          if (st.progress >= 1) { st.progress = 1; if (st.loop) st.progress = 0; else st.build = false; }
          mu.uProg.value = st.progress;
          core.mesh.geometry.setDrawRange(0, Math.max(0, Math.min(core.NC, Math.ceil(st.progress * core.NC))) * core.per);
          cap.visible = st.capstone && st.progress > .995; glint.pts.visible = cap.visible;
        }
        // flashlight follows the pointer
        if (st.torch) {
          v.set(ray.x, ray.y, .5).unproject(cam); d.copy(v).sub(cam.position).normalize();
          mu.uFlashPos.value.copy(cam.position); mu.uFlashDir.value.copy(d);
          mu.uFlashCos.value = Math.cos(.3 * (.6 + .4 * st.torchPower));
          torch.position.copy(cam.position); torch.target.position.copy(cam.position).addScaledVector(d, 400); torch.target.updateMatrixWorld();
        }
        // dust
        let n = 0;
        if (st.dust > 0) {
          const nd = Math.floor(ND * st.dust), sk = byElev(HOR, st.sunEl), vis = smooth(-6, 6, st.sunEl) * .5 + .15;
          for (let i = 0; i < nd; i++) {
            dp[i * 3] += (st.wind * 5 + Math.sin(t * .3 + dph[i]) * .8) * dt; dp[i * 3 + 2] += st.wind * 2 * dt;
            if (dp[i * 3] > 920) dp[i * 3] -= 1840; if (dp[i * 3] < -920) dp[i * 3] += 1840;
            dust.pos[i * 3] = dp[i * 3]; dust.pos[i * 3 + 1] = .8 + (dp[i * 3 + 1] % 30); dust.pos[i * 3 + 2] = dp[i * 3 + 2];
            dust.col[i * 3] = sk[0] * .9; dust.col[i * 3 + 1] = sk[1] * .8; dust.col[i * 3 + 2] = sk[2] * .65;
            dust.size[i] = 3 + (i % 7); dust.alpha[i] = .07 * vis * st.dust; n++;
          }
        }
        dust.commit(n);
        // capstone glint
        tmp.set(0, H + .2, 0);
        glint.pos.set([0, H + .6, 0], 0); const gl = 8 + 5 * Math.sin(t * 2.4); glint.col.set([5, 3.4, 1.4], 0); glint.size[0] = gl; glint.alpha[0] = Math.max(0, Math.sin(st.sunEl * Math.PI / 180)) * .8;
        glint.commit(glint.pts.visible ? 1 : 0);
      },
      dispose() { canvas.removeEventListener('pointermove', onMove); body.autoOrbit = false; },
    };
  };
}

let cache: { seed: number; data: SplatData } | null = null;

export const gizaDemo: DemoDef = {
  id: 'giza',
  title: 'Khufu, stone by stone',
  tagline: 'The Great Pyramid as ~970,000 lit stone splats on a relightable Giza',
  glyph: '▲',
  accent: '#e9cf8a',
  about: 'Every masonry course of the Great Pyramid (230.34 m base, 146.6 m high) is laid as a cluster of tens of thousands of Gaussian-style stone splats with block-by-block colour, bevelled joints and per-course relief, drawn with a custom WebGL shader and relit live by the sun. Around it the plateau is a real X3D scene: terrain, Khafre, Menkaure, the queens’ pyramids, a mastaba field and a sphinx, with a shadow-casting sun. Drag the sun across the sky, build the pyramid course by course, re-tint the stone, or turn the lights out and explore by torchlight.',
  credit: 'Inspired by the PolyXandria Giza demo (hagopjay.github.io/x3d.poc/giza.html). Splats here are generated procedurally, not photographed.',
  look: { tone: 'aces', exposure: 1.0, bloom: true, bloomThreshold: 0.95, bloomWeight: 0.22, bloomKernel: 55, vignette: true, vignetteWeight: 1.0, grain: true, grainIntensity: 2, smaa: true, envPreset: 'studio', envIntensity: 0.25, shadows: true, shadowResolution: 4096, ao: false, outline: false },
  controls: [
    { id: 'sunEl', label: 'Sun height', type: 'range', min: -12, max: 75, step: 0.5, value: 18, group: 'Sun & sky', hint: 'Negative values put the sun below the horizon: stars and moonlight' },
    { id: 'sunAz', label: 'Sun direction', type: 'range', min: 0, max: 360, step: 1, value: 225, group: 'Sun & sky' },
    { id: 'haze', label: 'Desert haze', type: 'range', min: 0, max: 3, step: 0.05, value: 1, group: 'Sun & sky' },
    { id: 'stars', label: 'Stars', type: 'range', min: 0, max: 1.5, step: 0.05, value: 1, group: 'Sun & sky' },
    { id: 'progress', label: 'Courses laid', type: 'range', min: 0, max: 1, step: 0.005, value: 1, group: 'Construction' },
    { id: 'build', label: 'Build it', type: 'toggle', value: false, group: 'Construction', hint: 'Lay the courses one after another' },
    { id: 'buildSpeed', label: 'Build speed', type: 'range', min: 0.2, max: 6, step: 0.1, value: 1.5, group: 'Construction' },
    { id: 'loop', label: 'Loop', type: 'toggle', value: true, group: 'Construction' },
    { id: 'capstone', label: 'Gilded capstone', type: 'toggle', value: true, group: 'Construction' },
    { id: 'detail', label: 'Splat count', type: 'range', min: 0.05, max: 1, step: 0.01, value: 0.55, group: 'Stone', hint: 'Fraction of the 970,654 splats drawn' },
    { id: 'splat', label: 'Splat size', type: 'range', min: 0.4, max: 2.4, step: 0.05, value: 1, group: 'Stone' },
    { id: 'relief', label: 'Block relief', type: 'range', min: 0, max: 2.5, step: 0.05, value: 1, group: 'Stone' },
    { id: 'variance', label: 'Stone variation', type: 'range', min: 0, max: 1.6, step: 0.05, value: 0.6, group: 'Stone' },
    { id: 'tint', label: 'Material', type: 'select', value: 'limestone', group: 'Stone', options: [{ value: 'limestone', label: 'Tura limestone' }, { value: 'granite', label: 'Aswan granite' }, { value: 'lapis', label: 'Lapis lazuli' }, { value: 'gold', label: 'Gold leaf' }, { value: 'jade', label: 'Jade' }, { value: 'ghost', label: 'Ghost white' }] },
    { id: 'sand', label: 'Sand grains', type: 'toggle', value: true, group: 'Stone' },
    { id: 'dust', label: 'Blowing dust', type: 'range', min: 0, max: 1, step: 0.05, value: 0.5, group: 'Atmosphere' },
    { id: 'wind', label: 'Wind', type: 'range', min: 0, max: 6, step: 0.1, value: 1.5, group: 'Atmosphere' },
    { id: 'torch', label: 'Lights out (torch)', type: 'toggle', value: false, group: 'Torch', hint: 'A flashlight follows your pointer; best with the sun below the horizon' },
    { id: 'torchPower', label: 'Torch power', type: 'range', min: 0.3, max: 3, step: 0.05, value: 1.2, group: 'Torch' },
    { id: 'bloom', label: 'Bloom', type: 'range', min: 0, max: 1.2, step: 0.05, value: 0.22, group: 'Look' },
    { id: 'exposure', label: 'Exposure', type: 'range', min: 0.4, max: 2.2, step: 0.05, value: 1, group: 'Look' },
    { id: 'spin', label: 'Slow orbit', type: 'toggle', value: false, group: 'Look' },
    { id: 'seed', label: 'Seed', type: 'range', min: 1, max: 99, step: 1, value: 7, group: 'Generator', rebuild: true, hint: 'Re-rolls every stone and the dunes' },
  ],
  presets: [
    { name: 'Golden hour', values: { sunEl: 9, sunAz: 235, haze: 1.2, tint: 'limestone', torch: false } },
    { name: 'High noon', values: { sunEl: 62, sunAz: 180, haze: 0.5, tint: 'limestone', torch: false } },
    { name: 'Blue hour', values: { sunEl: -3, sunAz: 245, haze: 1.2, torch: false } },
    { name: 'Moonlit', values: { sunEl: -30, sunAz: 100, stars: 1.3, haze: 0.4, torch: false, exposure: 1.5 } },
    { name: 'Torchlight', values: { sunEl: -30, sunAz: 100, stars: 1.2, torch: true, torchPower: 1.6, exposure: 1.3 } },
    { name: 'Construction', values: { progress: 0, build: true, buildSpeed: 2, loop: true, sunEl: 28, sunAz: 215 } },
    { name: 'Gold pyramid', values: { tint: 'gold', sunEl: 12, sunAz: 235, bloom: 0.5, relief: 1.4 } },
    { name: 'Million splats', values: { detail: 1, splat: 0.8 } },
  ],
  async build(p) {
    const seed = Math.floor(p.seed);
    if (!cache || cache.seed !== seed) cache = { seed, data: genSplats(seed) };
    await new Promise((r) => setTimeout(r, 0));
    return { xml: buildX3D(p), name: 'Khufu, stone by stone', note: `${cache.data.courses} courses`, live: makeLive(cache.data) };
  },
};
