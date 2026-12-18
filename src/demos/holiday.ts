import type { DemoDef, DemoHost, DemoLive, Params } from './types';
import { hexToRgb, makeSprites, ramp, rng, type RGB } from './fx';

/** Winter Village: a procedurally built holiday square (X3D scene) plus native three.js weather, sky, aurora and twinkling lights. */

const f = (n: number) => +n.toFixed(3);
const v3 = (a: number[]) => a.map(f).join(' ');

// ---------------------------------------------------------------------------------------------------------------- sky palette
interface Sky { top: RGB; mid: RGB; hor: RGB; glow: RGB; stars: number; moon: number; sun: number }
const SKIES: Sky[] = [
  { top: [.004, .009, .04], mid: [.02, .04, .12], hor: [.06, .09, .2], glow: [.1, .15, .3], stars: 1, moon: 1, sun: 0 },      // deep night
  { top: [.03, .05, .2], mid: [.2, .2, .45], hor: [.85, .45, .5], glow: [1, .5, .35], stars: .55, moon: .7, sun: .6 },         // blue hour
  { top: [.12, .17, .42], mid: [.65, .42, .55], hor: [1, .66, .36], glow: [1, .62, .25], stars: .05, moon: .15, sun: 1 },      // golden dusk
];
function skyAt(t: number): Sky {
  const x = Math.max(0, Math.min(1, t)) * 2, i = Math.min(1, Math.floor(x)), k = x - i, a = SKIES[i], b = SKIES[i + 1];
  const mix = (p: RGB, q: RGB): RGB => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
  return { top: mix(a.top, b.top), mid: mix(a.mid, b.mid), hor: mix(a.hor, b.hor), glow: mix(a.glow, b.glow), stars: a.stars + (b.stars - a.stars) * k, moon: a.moon + (b.moon - a.moon) * k, sun: a.sun + (b.sun - a.sun) * k };
}

const LIGHT_MODES: Record<string, RGB[] | 'rainbow'> = {
  warm: [[1, .68, .3], [1, .8, .5], [1, .6, .22]],
  classic: [[1, .15, .12], [1, .75, .15], [.2, .9, .3], [.25, .5, 1], [1, .3, .8]],
  candy: [[1, .1, .15], [1, .95, .95]],
  icy: [[.5, .8, 1], [.85, .95, 1], [1, 1, 1], [.4, .6, 1]],
  rainbow: 'rainbow',
};

const WALLS: RGB[] = [[.93, .85, .7], [.82, .5, .45], [.86, .68, .38], [.58, .68, .58], [.52, .6, .76], [.78, .42, .3], [.9, .78, .78], [.6, .5, .62]];

// ---------------------------------------------------------------------------------------------------------------- X3D generator
function buildX3D(p: Params) {
  const rand = rng(Math.floor(p.seed) * 7919 + 13);
  const used = new Set<string>();
  const A = (name: string, spec: { c: RGB; r?: number; m?: number; e?: RGB; t?: number }) => {
    if (used.has(name)) return `<Appearance USE='${name}'/>`;
    used.add(name);
    return `<Appearance DEF='${name}'><PhysicalMaterial baseColor='${v3(spec.c)}' roughness='${spec.r ?? .8}' metallic='${spec.m ?? 0}'${spec.e ? ` emissiveColor='${v3(spec.e)}'` : ''}${spec.t ? ` transparency='${spec.t}'` : ''}/></Appearance>`;
  };
  const box = (ap: string, s: number[]) => `<Shape>${ap}<Box size='${v3(s)}'/></Shape>`;
  const T = (t: number[], inner: string, ry = 0, sc?: number[], rot?: string) => `<Transform translation='${v3(t)}'${ry ? ` rotation='0 1 0 ${f(ry)}'` : ''}${rot ? ` rotation='${rot}'` : ''}${sc ? ` scale='${v3(sc)}'` : ''}>${inner}</Transform>`;

  const SNOW = A('snow', { c: [.9, .93, 1], r: .9 });
  const SNOW2 = A('snowCap', { c: [.97, .98, 1], r: .85 });
  const WOOD = A('wood', { c: [.28, .17, .1], r: .85 });
  const DARK = A('dark', { c: [.07, .07, .09], r: .7, m: .5 });
  const GLASS = A('win', { c: [.2, .15, .1], r: .4, e: [1, .72, .34] });
  const FIR = A('fir', { c: [.05, .24, .13], r: .9 });
  const IRON = A('iron', { c: [.1, .1, .12], r: .45, m: .8 });

  const out: string[] = [];
  const bulbs: Array<{ p: number[] }> = [];      // lamp tops for strings
  const eaves: Array<{ a: number[]; b: number[] }> = [];
  const chimneys: number[][] = [];
  const winGlows: number[][] = [];

  // --- ground
  out.push(T([0, -.25, 0], `<Shape>${A('ground', { c: [.82, .87, .98], r: .95 })}<Cylinder radius='150' height='.5'/></Shape>`));
  out.push(T([0, .02, 0], `<Shape>${A('plaza', { c: [.62, .66, .78], r: .75 })}<Cylinder radius='17.5' height='.14'/></Shape>`));
  out.push(T([0, .1, 0], `<Shape>${A('plazaIn', { c: [.74, .78, .9], r: .85 })}<Cylinder radius='6.4' height='.12'/></Shape>`));
  // ice rink
  out.push(T([-10.5, .12, 5.5], `<Shape DEF='rink'>${A('ice', { c: [.55, .75, .95], r: .04, m: .15 })}<Cylinder radius='4.6' height='.06'/></Shape>`));
  out.push(T([-10.5, .15, 5.5], `<Shape DEF='rinkEdge'>${A('rinkEdge', { c: [.45, .25, .15], r: .8 })}<Extrusion creaseAngle='1' crossSection='-.12 -.12 .12 -.12 .12 .22 -.12 .22 -.12 -.12' spine='${Array.from({ length: 49 }, (_, i) => v3([4.75 * Math.cos(i / 48 * 6.2832), 0, 4.75 * Math.sin(i / 48 * 6.2832)])).join(' ')}'/></Shape>`));

  // --- fir tree prefab
  const firPrefab = () => {
    let s = T([0, .9, 0], `<Shape>${WOOD}<Cylinder radius='.32' height='1.8'/></Shape>`);
    const tiers = [[1.7, 2.4, 1.6], [1.35, 2.1, 3.0], [1.0, 1.9, 4.3], [.62, 1.6, 5.5]];
    for (const [r, h, y] of tiers) {
      s += T([0, y, 0], `<Shape>${FIR}<Cone bottomRadius='${r}' height='${h}'/></Shape>`);
      s += T([0, y + h * .18, 0], `<Shape>${SNOW2}<Cone bottomRadius='${f(r * .84)}' height='${f(h * .62)}'/></Shape>`);
    }
    return s;
  };
  let firDefined = false;
  const fir = (pos: number[], sc: number, ry: number) => {
    const body = firDefined ? `<Group USE='FIR'/>` : (firDefined = true, `<Group DEF='FIR'>${firPrefab()}</Group>`);
    return T(pos, body, ry, [sc, sc * (.9 + rand() * .3), sc]);
  };

  // --- central tree
  const tiers: Array<{ r: number; h: number; y: number }> = [];
  const TIERS = 7;
  for (let i = 0; i < TIERS; i++) tiers.push({ r: 4.6 - i * .6, h: 3.4, y: 2.9 + i * 1.75 });
  let tree = T([0, 1.3, 0], `<Shape>${WOOD}<Cylinder radius='.7' height='2.6'/></Shape>`);
  tiers.forEach((t, i) => {
    tree += T([0, t.y, 0], `<Shape DEF='treeT${i}'>${A('tree', { c: [.04, .22, .12], r: .92 })}<Cone bottomRadius='${f(t.r)}' height='${f(t.h)}'/></Shape>`);
    tree += T([0, t.y + t.h * .2, 0], `<Shape>${SNOW2}<Cone bottomRadius='${f(t.r * .8)}' height='${f(t.h * .5)}'/></Shape>`);
  });
  tree += T([0, 1.9, 0], `<Shape>${A('treeBase', { c: [.55, .1, .1], r: .7 })}<Cylinder radius='1.5' height='.9'/></Shape>`);
  out.push(T([0, .1, 0], tree));
  const treeTop = tiers[TIERS - 1].y + tiers[TIERS - 1].h / 2 + .1;
  out.push(`<PointLight DEF='treeLight' location='0 4.5 0' color='1 .72 .42' intensity='1.5' radius='26' attenuation='1 0 .01'/>`);
  out.push(`<PointLight DEF='treeLight2' location='0 10 0' color='1 .85 .55' intensity='.7' radius='20' attenuation='1 0 .02'/>`);

  // gifts under the tree
  const giftCols: RGB[] = [[.8, .1, .15], [.1, .5, .25], [.9, .75, .2], [.2, .35, .8], [.7, .25, .7], [.95, .95, .95]];
  for (let i = 0; i < 16; i++) {
    const a = rand() * 6.283, r = 3.4 + rand() * 3.2, s = [.7 + rand() * .9, .5 + rand() * .8, .7 + rand() * .9];
    const c = giftCols[Math.floor(rand() * giftCols.length)], rb: RGB = giftCols[(Math.floor(rand() * giftCols.length) + 2) % giftCols.length];
    out.push(T([Math.cos(a) * r, .17 + s[1] / 2, Math.sin(a) * r],
      box(A('g' + giftCols.indexOf(c), { c, r: .45, m: .1 }), s) + box(A('r' + giftCols.indexOf(rb), { c: rb, r: .35, m: .3 }), [s[0] + .04, s[1] + .04, .14]) + box(A('r' + giftCols.indexOf(rb), { c: rb, r: .35, m: .3 }), [.14, s[1] + .05, s[2] + .04]),
      rand() * 3));
  }

  // --- houses
  const N = Math.max(4, Math.min(16, Math.round(p.houses)));
  for (let i = 0; i < N; i++) {
    const a = (i + .5 + (rand() - .5) * .3) / N * 6.2832, R = 24 + rand() * 3.5;
    const w = 5.4 + rand() * 3, d = 5.2 + rand() * 2.4, stories = rand() < .45 ? 2 : 1, wh = stories * 2.9 + (stories === 1 ? .6 : .2), rh = 2 + rand() * 1.8;
    const yaw = Math.atan2(-Math.cos(a), -Math.sin(a)), pos = [Math.cos(a) * R, 0, Math.sin(a) * R];
    const wallC = WALLS[Math.floor(rand() * WALLS.length)];
    const wallA = A('wall' + WALLS.indexOf(wallC), { c: wallC, r: .85 });
    let h = box(wallA, [w, wh, d]).replace('<Shape>', '<Shape DEF="wallH' + i + '">').replace(/DEF="/, "DEF='").replace(/">/, "'>");
    h = T([0, wh / 2, 0], h);
    // timber frame
    if (rand() < .65) {
      for (const x of [-w / 2, w / 2, 0]) h += T([x, wh / 2, d / 2 + .02], box(WOOD, [.28, wh, .1]));
      for (let s = 0; s <= stories; s++) h += T([0, s * (wh / (stories + .2)) + .1, d / 2 + .02], box(WOOD, [w + .1, .26, .1]));
    }
    // roof: gable prism (ridge along x)
    const gable = (W: number, D: number, H: number, ap: string, y: number, name?: string) => {
      const pts = [[-W / 2, 0, D / 2], [W / 2, 0, D / 2], [W / 2, 0, -D / 2], [-W / 2, 0, -D / 2], [-W / 2, H, 0], [W / 2, H, 0]];
      return T([0, y, 0], `<Shape${name ? ` DEF='${name}'` : ''}>${ap}<IndexedFaceSet solid='false' creaseAngle='0' coordIndex='0 1 5 4 -1 3 4 5 2 -1 0 4 3 -1 1 2 5 -1 0 3 2 1 -1'><Coordinate point='${pts.map(v3).join(' ')}'/></IndexedFaceSet></Shape>`);
    };
    h += gable(w + 1.3, d + 1.1, rh, A('roof', { c: [.22, .13, .1], r: .8 }), wh);
    h += gable(w + 1.0, d + .7, rh + .15, SNOW2, wh + .12);
    // chimney
    const cx = (rand() - .5) * w * .5, cz = -d * .2;
    h += T([cx, wh + rh * .5, cz], box(A('brick', { c: [.5, .22, .18], r: .9 }), [.9, rh + 1.4, .9]));
    h += T([cx, wh + rh * 1.1 + .75, cz], box(SNOW2, [1.0, .22, 1.0]));
    // windows + door
    const cols = Math.max(2, Math.floor(w / 2.3)), doorCol = Math.floor(cols / 2);
    for (let s = 0; s < stories; s++) for (let c = 0; c < cols; c++) {
      const x = (c - (cols - 1) / 2) * (w / cols), y = s * 2.9 + (s ? 1.7 : 1.9);
      if (s === 0 && c === doorCol) continue;
      const lit = rand() < .8;
      h += T([x, y, d / 2 + .05], box(A('winF', { c: [.15, .1, .07], r: .8 }), [1.1, 1.5, .1]));
      h += `<Transform translation='${v3([x, y, d / 2 + .11])}'><Shape DEF='win${i}_${s}_${c}'>${lit ? GLASS : A('winDark', { c: [.05, .08, .14], r: .2, m: .3 })}<Box size='.9 1.3 .06'/></Shape></Transform>`;
      h += T([x, y - .8, d / 2 + .2], box(SNOW2, [1.25, .14, .35]));
      if (lit) winGlows.push([x, y, d / 2]);
    }
    const dx = (doorCol - (cols - 1) / 2) * (w / cols);
    h += T([dx, 1.15, d / 2 + .06], box(A('door', { c: [.38, .1, .1], r: .7 }), [1.3, 2.3, .12]));
    h += T([dx, 1.65, d / 2 + .16], `<Shape>${A('wreath', { c: [.05, .35, .15], r: .9 })}<Extrusion creaseAngle='3' crossSection='${Array.from({ length: 9 }, (_, k) => v3([.09 * Math.cos(k / 8 * 6.2832), .09 * Math.sin(k / 8 * 6.2832)])).join(' ')}' spine='${Array.from({ length: 25 }, (_, k) => v3([.34 * Math.cos(k / 24 * 6.2832), .34 * Math.sin(k / 24 * 6.2832), 0])).join(' ')}'/></Shape>` + T([0, -.34, .08], box(A('bow', { c: [.85, .05, .08], r: .5 }), [.2, .16, .06])));
    h += T([dx, .1, d / 2 + 1.0], box(SNOW2, [1.8, .12, 1.6]));
    // snow drift at the foot
    h += T([0, .12, d / 2 + .7], `<Shape>${SNOW}<Sphere radius='1'/></Shape>`, 0, [w * .55, .32, .55]);
    out.push(T(pos, h, yaw));

    // collect world coordinates for strings/smoke/glows
    const ry = (x: number, y: number, z: number): number[] => [pos[0] + x * Math.cos(yaw) + z * Math.sin(yaw), y, pos[2] - x * Math.sin(yaw) + z * Math.cos(yaw)];
    eaves.push({ a: ry(-w / 2 - .5, wh - .1, d / 2 + .55), b: ry(w / 2 + .5, wh - .1, d / 2 + .55) });
    chimneys.push(ry(cx, wh + rh * 1.1 + .95, cz));
  }

  // --- lamp posts
  const LAMPS = 8, lampTops: number[][] = [];
  for (let i = 0; i < LAMPS; i++) {
    const a = i / LAMPS * 6.2832 + .39, x = Math.cos(a) * 12.5, z = Math.sin(a) * 12.5;
    out.push(T([x, 0, z],
      T([0, 1.9, 0], `<Shape>${IRON}<Cylinder radius='.09' height='3.8'/></Shape>`) +
      T([0, .35, 0], `<Shape>${IRON}<Cylinder radius='.22' height='.7'/></Shape>`) +
      T([0, 4.0, 0], `<Shape DEF='lampG${i}'>${A('lamp', { c: [.3, .2, .1], r: .3, e: [1, .72, .32] })}<Box size='.46 .62 .46'/></Shape>`) +
      T([0, 4.42, 0], `<Shape>${IRON}<Cone bottomRadius='.38' height='.4'/></Shape>`) +
      T([0, 4.62, 0], `<Shape>${SNOW2}<Cone bottomRadius='.3' height='.2'/></Shape>`)));
    lampTops.push([x, 4.0, z]);
    if (i % 2 === 0) out.push(`<PointLight DEF='lampL${i}' location='${v3([x, 4.1, z])}' color='1 .75 .4' intensity='1.0' radius='15' attenuation='1 0 .03'/>`);
  }

  // --- benches
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * 6.2832 + .1, x = Math.cos(a) * 15.6, z = Math.sin(a) * 15.6;
    out.push(T([x, 0, z], T([0, .5, 0], box(WOOD, [1.9, .1, .55])) + T([0, .9, -.26], box(WOOD, [1.9, .5, .08])) + T([-.8, .25, 0], box(IRON, [.1, .5, .5])) + T([.8, .25, 0], box(IRON, [.1, .5, .5])) + T([0, .58, 0], box(SNOW2, [1.9, .08, .45])), Math.atan2(-Math.cos(a), -Math.sin(a))));
  }

  // --- market stalls
  for (let i = 0; i < 4; i++) {
    const a = (i + .5) / 4 * 6.2832 + .78, x = Math.cos(a) * 17.5 * .93, z = Math.sin(a) * 17.5 * .93;
    const c1: RGB = i % 2 ? [.82, .1, .12] : [.1, .45, .25];
    let s = T([0, .55, 0], box(WOOD, [2.6, 1.1, 1.2]));
    for (const sx of [-1.25, 1.25]) s += T([sx, 1.4, -.5], box(WOOD, [.12, 2.8, .12])) + T([sx, 1.4, .5], box(WOOD, [.12, 2.2, .12]));
    for (let k = 0; k < 6; k++) s += T([-1.45 + k * .58, 2.55, 0], box(A('awn' + i + (k % 2), { c: k % 2 ? [.96, .95, .92] : c1, r: .7 }), [.58, .08, 1.7]), 0, undefined, '1 0 0 -.22');
    s += T([0, 2.82, -.2], box(SNOW2, [3.1, .14, 1.2]), 0, undefined, '1 0 0 -.22');
    for (let k = 0; k < 5; k++) s += T([-1 + k * .5, 1.25, 0], `<Shape>${A('item' + k, { c: giftCols[k % giftCols.length], r: .4, e: k % 2 ? [.5, .3, .1] : undefined })}<Sphere radius='.14'/></Shape>`);
    out.push(T([x, 0, z], s, Math.atan2(-Math.cos(a), -Math.sin(a))));
    eaves.push({ a: [x - Math.sin(a) * 0 - 1.4, 2.7, z], b: [x + 1.4, 2.7, z] });
  }

  // --- snowmen
  for (const [x, z, sc, ry] of [[-6.6, 8.6, 1, .6], [7.7, -8.8, 1.2, -2.2], [-13.5, 3.2, .8, 1.2]] as number[][]) {
    const s = (y: number, r: number) => T([0, y, 0], `<Shape>${SNOW2}<Sphere radius='${r}'/></Shape>`);
    out.push(T([x, 0, z], s(.5, .62) + s(1.35, .45) + s(2.0, .33)
      + T([0, 2.0, .3], `<Shape>${A('carrot', { c: [1, .45, .05], r: .6 })}<Cone bottomRadius='.06' height='.4'/></Shape>`, 0, undefined, '1 0 0 1.5708')
      + T([-.12, 2.1, .28], `<Shape>${DARK}<Sphere radius='.04'/></Shape>`) + T([.12, 2.1, .28], `<Shape>${DARK}<Sphere radius='.04'/></Shape>`)
      + T([0, 1.78, 0], `<Shape>${A('scarf', { c: [.8, .1, .12], r: .7 })}<Cylinder radius='.4' height='.12'/></Shape>`)
      + T([0, 2.38, 0], `<Shape>${DARK}<Cylinder radius='.22' height='.3'/></Shape>`) + T([0, 2.22, 0], `<Shape>${DARK}<Cylinder radius='.36' height='.04'/></Shape>`)
      + T([-.7, 1.45, 0], box(WOOD, [.9, .05, .05]), 0, undefined, '0 0 1 .5') + T([.7, 1.45, 0], box(WOOD, [.9, .05, .05]), 0, undefined, '0 0 1 -.5'),
      ry, [sc, sc, sc]));
  }

  // --- forest ring, back drops and drifts
  const FIRS = Math.round(p.firs);
  for (let i = 0; i < FIRS; i++) {
    const a = rand() * 6.2832, R = 36 + Math.pow(rand(), .8) * 60;
    out.push(fir([Math.cos(a) * R, 0, Math.sin(a) * R], 1.3 + rand() * 1.7, rand() * 6));
  }
  for (let i = 0; i < 14; i++) { const a = i / 14 * 6.2832 + rand() * .3, R = 31 + rand() * 3; out.push(fir([Math.cos(a) * R, 0, Math.sin(a) * R], .8 + rand() * .7, rand() * 6)); }
  for (let i = 0; i < 28; i++) {
    const a = rand() * 6.2832, R = 20 + rand() * 20;
    out.push(T([Math.cos(a) * R, .05, Math.sin(a) * R], `<Shape>${SNOW}<Sphere radius='1'/></Shape>`, rand() * 3, [2 + rand() * 4, .3 + rand() * .5, 1.4 + rand() * 2]));
  }

  // --- lights (key moon light + soft hemisphere)
  out.push(`<DirectionalLight DEF='moon' direction='-.45 -.8 -.4' color='.55 .66 1' intensity='.9' shadows='true'/>`);
  out.push(`<DirectionalLight DEF='fill' direction='.5 -.3 .6' color='.35 .4 .7' intensity='.25'/>`);

  const views = [
    ['Plaza', [-3, 5.2, 19], [0, 6.8, -2]], ['Tree', [7, 3.2, 13], [0, 8, 0]], ['Market', [-5, 3, 21], [8, 2.2, 12]],
    ['Rooftops', [30, 22, 30], [0, 4, 0]], ['Aerial', [0.1, 62, 34], [0, 0, 0]], ['Ice rink', [-18, 2.4, 14], [-10, 1, 5]],
  ] as Array<[string, number[], number[]]>;
  const vp = views.map(([n, e, t]) => {
    const dx = t[0] - e[0], dy = t[1] - e[1], dz = t[2] - e[2], yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    // orientation as yaw (Y) then pitch (X): quaternion -> axis-angle
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
    const q = [cy * sp, sy * cp, -sy * sp, cy * cp], ang = 2 * Math.acos(Math.min(1, q[3])), s = Math.sqrt(1 - q[3] * q[3]) || 1;
    return `<Viewpoint description='${n}' position='${v3(e)}' centerOfRotation='${v3(t)}' orientation='${f(q[0] / s)} ${f(q[1] / s)} ${f(q[2] / s)} ${f(ang)}' fieldOfView='.8'/>`;
  }).join('');

  const xml = `<?xml version='1.0' encoding='UTF-8'?>\n<X3D profile='Full' version='4.1'><head><meta name='title' content='Winter Village'/></head><Scene>`
    + `<WorldInfo title='Winter Village' info='"Procedural holiday square generated by x3d.threejs" "Seed ${p.seed}"'/>`
    + `<NavigationInfo headlight='false' type='"EXAMINE" "ANY"' speed='4'/><Background skyColor='.02 .03 .09'/>`
    + vp + out.join('') + `</Scene></X3D>`;

  return { xml, eaves, chimneys, lampTops, winGlows, tiers, treeTop };
}

// ---------------------------------------------------------------------------------------------------------------- three.js extras
const SKY_V = `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position.z = gl_Position.w; }`;
const SKY_F = `varying vec3 vD; uniform vec3 uTop, uMid, uHor, uGlow, uMoon, uSun; uniform float uT, uStars, uMoonK, uSunK;
float h31(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float n3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
void main(){ vec3 d = normalize(vD); float e = d.y;
  vec3 c = mix(uHor, uMid, smoothstep(0., .22, e)); c = mix(c, uTop, smoothstep(.12, .75, e));
  c = mix(c, uHor*.5, smoothstep(0., -.25, e));
  vec3 sd = normalize(uSun); float sg = max(dot(d, sd), 0.); c += uGlow * (pow(sg, 5.)*.55 + pow(sg, 40.)*.6) * uSunK * smoothstep(-.3, .1, e+.2);
  // stars
  vec3 q = d*230.; vec3 id = floor(q); float r = h31(id); vec3 fc = fract(q)-.5; float dd = length(fc);
  float tw = .6 + .4*sin(uT*(1.+r*5.) + r*40.); float st = step(.965, r) * smoothstep(.34, .0, dd) * tw * uStars * smoothstep(.0, .12, e);
  vec3 q2 = d*90.; float r2 = h31(floor(q2)+7.); float st2 = step(.985, r2) * smoothstep(.4, .0, length(fract(q2)-.5)) * uStars * smoothstep(.0, .12, e);
  c += vec3(.85,.9,1.)*(st*1.8 + st2*3.) * (.6+.8*h31(id+3.));
  // milky way
  float mw = exp(-pow(dot(d, normalize(vec3(.35,.6,-.7)))*4.5, 2.)); c += vec3(.35,.4,.7) * mw * (.25 + .5*n3(d*14.)) * .22 * uStars * smoothstep(.0,.2,e);
  // moon
  vec3 md = normalize(vec3(-.45,.52,.48)); float m = dot(d, md);
  c += uMoon * uMoonK * (smoothstep(.99935, .9996, m)*4.5 + pow(max(m,0.), 120.)*.9 + pow(max(m,0.), 12.)*.10);
  gl_FragColor = vec4(c, 1.); }`;
const AURORA_V = `varying vec2 vUv; uniform float uT; void main(){ vUv = uv; float a = (uv.x-.5)*2.3; float R = 720.; float wob = sin(uv.x*9.+uT*.25)*26. + sin(uv.x*23.-uT*.4)*9.;
  vec3 p = vec3(sin(a)*R, 120. + uv.y*330. + wob*(uv.y), -cos(a)*R); gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.); }`;
const AURORA_F = `varying vec2 vUv; uniform float uT, uI; uniform vec3 uA, uB, uC;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
void main(){ float x=vUv.x, y=vUv.y;
  float rays = n(vec2(x*70.+uT*.18, uT*.25))*.55 + n(vec2(x*190.-uT*.1, 3.))*.45;
  float band = smoothstep(.15, .85, n(vec2(x*4.2+uT*.04, uT*.03+2.)) + .2) * smoothstep(0., .1, x)*smoothstep(1., .9, x);
  float fall = pow(1.-y, 1.5) * smoothstep(0., .06, y);
  float a = fall * (.25+rays) * band * uI;
  vec3 c = mix(uA, uB, smoothstep(.15,.65,y)); c = mix(c, uC, smoothstep(.65,1.,y)*.7);
  gl_FragColor = vec4(c*a*2.2, 1.); }`;
const SNOW_V = `attribute vec4 aR; uniform float uT, uH, uW, uPx, uSize, uFrac; uniform vec2 uWind; uniform vec3 uCam; varying float vA;
void main(){ float vis = step(aR.x, uFrac); vec3 b = position;
  float fall = uT * (.6 + aR.y*.9);
  float y = fract(b.y - fall/uH) * uH;
  vec2 drift = uWind*uT/uW + vec2(sin(uT*.5+aR.x*40.), cos(uT*.43+aR.y*40.))*aR.w*.9/uW;
  vec2 q = fract(b.xz + drift - uCam.xz/uW) - .5;
  vec3 p = vec3(uCam.x + q.x*uW, y, uCam.z + q.y*uW);
  vec4 mv = viewMatrix * vec4(p,1.); gl_Position = projectionMatrix * mv;
  float s = (.045 + aR.z*.07) * uSize; gl_PointSize = clamp(s*uPx/max(-mv.z,.05), 1.2, 36.) * vis;
  vA = (.45 + .55*aR.z) * smoothstep(0., 2., y) * smoothstep(1., 12., -mv.z + 6.); }`;
const SNOW_F = `varying float vA; uniform vec3 uCol; void main(){ vec2 d = gl_PointCoord-.5; float r = dot(d,d)*4.; if (r>1.) discard; float k = smoothstep(1.,.15,r); gl_FragColor = vec4(uCol, k*vA*.9); }`;

function makeLive(data: ReturnType<typeof buildX3D>) {
  return (host: DemoHost, p: Params): DemoLive => {
    const { THREE, body } = host, rand = rng(Math.floor(p.seed) + 5);
    const st = { ...p } as Params;
    const upd: Array<(t: number, dt: number) => void> = [];
    const cam = body.cam;

    // ---------- sky dome
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_V, fragmentShader: SKY_F, side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: {
        uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
        uMoon: { value: new THREE.Color(1, .97, .88) }, uSun: { value: new THREE.Vector3(.8, .02, -.3) }, uT: { value: 0 }, uStars: { value: 1 }, uMoonK: { value: 1 }, uSunK: { value: 0 },
      },
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), skyMat);
    sky.renderOrder = -100; sky.frustumCulled = false;
    host.add(sky);

    // ---------- aurora
    const aMat = new THREE.ShaderMaterial({
      vertexShader: AURORA_V, fragmentShader: AURORA_F, side: THREE.DoubleSide, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uI: { value: 1 }, uA: { value: new THREE.Color(.1, 1, .5) }, uB: { value: new THREE.Color(.1, .7, 1) }, uC: { value: new THREE.Color(.7, .25, 1) } },
    });
    const aur = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 160, 1), aMat);
    aur.renderOrder = -90; aur.frustumCulled = false;
    host.add(aur);

    // ---------- snow (GPU animated)
    const NS = 26000, sg = new THREE.BufferGeometry(), sp = new Float32Array(NS * 3), sr = new Float32Array(NS * 4);
    for (let i = 0; i < NS; i++) { sp[i * 3] = rand(); sp[i * 3 + 1] = rand(); sp[i * 3 + 2] = rand(); sr[i * 4] = i / NS; sr[i * 4 + 1] = rand(); sr[i * 4 + 2] = rand(); sr[i * 4 + 3] = rand(); }
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('aR', new THREE.BufferAttribute(sr, 4));
    const snowMat = new THREE.ShaderMaterial({
      vertexShader: SNOW_V, fragmentShader: SNOW_F, transparent: true, depthWrite: false,
      uniforms: { uT: { value: 0 }, uH: { value: 50 }, uW: { value: 80 }, uPx: { value: 600 }, uSize: { value: 1 }, uFrac: { value: 1 }, uWind: { value: new THREE.Vector2() }, uCam: { value: new THREE.Vector3() }, uCol: { value: new THREE.Color(.85, .92, 1) } },
    });
    const snow = new THREE.Points(sg, snowMat); snow.frustumCulled = false; snow.renderOrder = 20;
    host.add(snow);

    // ---------- tree: ornaments, lights, star
    const orn = new THREE.InstancedMesh(new THREE.SphereGeometry(.2, 14, 10), new THREE.MeshStandardMaterial({ metalness: .85, roughness: .18 }), 140);
    const ornCols: RGB[] = [[.9, .1, .15], [.95, .75, .2], [.2, .45, 1], [.85, .85, .9], [.15, .8, .4], [.8, .2, .8]];
    const m4 = new THREE.Matrix4(), cc = new THREE.Color();
    const tiers = data.tiers;
    for (let i = 0; i < 140; i++) {
      const ti = Math.floor(rand() * tiers.length), t = tiers[ti], fr = .08 + rand() * .55, th = rand() * 6.283, r = t.r * (1 - fr) * 1.01;
      const sc = .7 + rand() * .7;
      m4.compose(new THREE.Vector3(Math.cos(th) * r, .1 + t.y - t.h / 2 + fr * t.h, Math.sin(th) * r), new THREE.Quaternion(), new THREE.Vector3(sc, sc, sc));
      orn.setMatrixAt(i, m4); const c = ornCols[Math.floor(rand() * ornCols.length)]; orn.setColorAt(i, cc.setRGB(c[0], c[1], c[2]));
    }
    orn.instanceMatrix.needsUpdate = true; if (orn.instanceColor) orn.instanceColor.needsUpdate = true;
    host.add(orn);
    const starShape = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? .38 : .9; i ? starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
    const star = new THREE.Mesh(new THREE.ExtrudeGeometry(starShape, { depth: .22, bevelEnabled: true, bevelSize: .05, bevelThickness: .05, bevelSegments: 2 }), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.4, .8), toneMapped: false }));
    star.position.set(0, data.treeTop + .85, 0);
    host.add(star);

    // ---------- string lights
    type Bulb = { x: number; y: number; z: number; ph: number; k: number };
    const bulbs: Bulb[] = [];
    const strand = (a: number[], b: number[], n: number, sag: number) => {
      for (let i = 0; i <= n; i++) { const t = i / n; bulbs.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), z: a[2] + (b[2] - a[2]) * t, ph: rand() * 6.283, k: bulbs.length }); }
    };
    const wires: number[] = [];
    const wire = (a: number[], b: number[], n: number, sag: number) => {
      let prev = a;
      for (let i = 1; i <= n; i++) { const t = i / n, q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]; wires.push(...prev, ...q); prev = q; }
    };
    data.eaves.forEach((e) => { strand(e.a, e.b, 16, .5); wire(e.a, e.b, 16, .5); });
    for (let i = 0; i < data.eaves.length; i++) { const a = data.eaves[i].b, b = data.eaves[(i + 1) % data.eaves.length].a; if (Math.hypot(a[0] - b[0], a[2] - b[2]) < 16) { strand(a, b, 12, 1.2); wire(a, b, 12, 1.2); } }
    const top = [0, data.treeTop + .3, 0];
    data.lampTops.forEach((l, i) => { const a = [l[0], l[1] + .6, l[2]]; strand(top, a, 34, 2.4); wire(top, a, 34, 2.4); void i; });
    // spiral on the tree
    for (let i = 0; i < 190; i++) { const t = i / 189, y = 3.2 + t * (data.treeTop - 3.4), R = 4.9 * (1 - t) + .25, a = t * 6.283 * 9; bulbs.push({ x: Math.cos(a) * R * 1.0, y, z: Math.sin(a) * R, ph: rand() * 6.283, k: bulbs.length }); }
    const NB = bulbs.length;
    const lights = makeSprites(THREE, NB + 40, { soft: 2.8 });
    host.add(lights.pts);
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(wires), 3));
    host.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x151012 })));
    // lamp glows and window halos
    const halos = makeSprites(THREE, data.lampTops.length + data.winGlows.length + 8, { soft: 1.6 });
    host.add(halos.pts);

    // ---------- chimney smoke
    const PER = 14, smoke = makeSprites(THREE, data.chimneys.length * PER, { soft: 1.4, blending: 'normal' });
    host.add(smoke.pts);
    const sAge = Array.from({ length: data.chimneys.length * PER }, (_, i) => (i % PER) / PER);

    // ---------- sparkles on the tree, shooting star
    let shoot = { t: -1, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
    const shootS = makeSprites(THREE, 14, { soft: 2 });
    host.add(shootS.pts);

    // ---------- applying parameters
    const moon = host.objects(/^moon$/)[0], fill = host.objects(/^fill$/)[0];
    const treeLs = host.objects(/^treeLight/), lampLs = host.objects(/^lampL/), winMats: any[] = [], lampMats: any[] = [];
    host.objects(/^win\d/).forEach((o: any) => o.traverse?.((c: any) => c.material && 'emissiveIntensity' in c.material && c.material.emissive?.r > .3 && winMats.push(c.material)));
    host.objects(/^lampG/).forEach((o: any) => o.traverse?.((c: any) => c.material && lampMats.push(c.material)));
    const rinkObjs = host.objects(/^rink/);
    const fogCol = new THREE.Color();
    const applyTime = () => {
      const S = skyAt(st.time), u = skyMat.uniforms;
      u.uTop.value.setRGB(...S.top); u.uMid.value.setRGB(...S.mid); u.uHor.value.setRGB(...S.hor); u.uGlow.value.setRGB(...S.glow);
      u.uStars.value = S.stars * st.stars; u.uMoonK.value = S.moon; u.uSunK.value = S.sun;
      const night = 1 - S.sun * .7;
      if (moon) { moon.intensity = .35 + .75 * night + .3 * S.sun; moon.color.setRGB(.55 + .45 * S.sun, .66 + .1 * S.sun, 1 - .35 * S.sun); }
      if (fill) fill.intensity = .15 + .2 * S.sun;
      const glowK = .35 + .65 * night;
      winMats.forEach((m) => { m.emissiveIntensity = st.windows * (.5 + night); });
      lampMats.forEach((m) => { m.emissiveIntensity = st.windows * (.6 + night * 1.2); });
      lampLs.forEach((l: any) => { l.intensity = st.windows * glowK * 1.1; });
      treeLs.forEach((l: any) => { l.intensity = (l.userData.base ??= l.intensity) * (st.glow * (.5 + night)); });
      fogCol.setRGB(S.hor[0] * .6 + S.mid[0] * .2, S.hor[1] * .6 + S.mid[1] * .2, S.hor[2] * .6 + S.mid[2] * .2);
      host.scene.fog = st.fog > 0 ? new THREE.Fog(fogCol.clone(), 26, 60 + 520 / Math.max(st.fog, .05)) : null;
      snowMat.uniforms.uCol.value.setRGB(.55 + .45 * S.sun + .3, .62 + .3 * S.sun + .3, .8 + .2);
      u.uSun.value.set(.8, -.12 + S.sun * .16, -.3);
    };
    const applyAll = () => {
      applyTime();
      aur.visible = st.aurora > 0.01; aMat.uniforms.uI.value = st.aurora * (1 - skyAt(st.time).sun * .85);
      snowMat.uniforms.uFrac.value = st.snow; snowMat.uniforms.uSize.value = st.flake;
      const ang = st.windDir * Math.PI / 180; snowMat.uniforms.uWind.value.set(Math.cos(ang) * st.wind * 2.4, Math.sin(ang) * st.wind * 2.4);
      orn.visible = !!st.ornaments; star.visible = !!st.ornaments;
      rinkObjs.forEach((o: any) => { o.visible = !!st.rink; });
      host.body.autoOrbit = st.spin > 0;
      host.applyLook({ bloomWeight: st.bloom, exposure: st.exposure, bloom: true });
    };
    // aurora quad scaled to the arc
    aur.scale.set(1, 1, 1);
    applyAll();

    const tmpC = new THREE.Color();
    upd.push((t, dt) => {
      const S = skyAt(st.time);
      sky.position.copy(cam.position);
      skyMat.uniforms.uT.value = t; aMat.uniforms.uT.value = t * st.auroraSpeed;
      snowMat.uniforms.uT.value = t * st.fall; snowMat.uniforms.uCam.value.copy(cam.position);
      const h = (body.canvas?.clientHeight || 600) * (body.renderer?.getPixelRatio?.() || 1), fov = cam.isPerspectiveCamera ? cam.fov * Math.PI / 180 : .8;
      snowMat.uniforms.uPx.value = h / (2 * Math.tan(fov / 2));
      lights.sync(body); halos.sync(body); smoke.sync(body); shootS.sync(body);
      // lights
      const mode = LIGHT_MODES[st.lightMode], night = 1 - S.sun * .6;
      let n = 0;
      for (let i = 0; i < NB; i++) {
        const b = bulbs[i];
        const c: RGB = mode === 'rainbow' ? (tmpC.setHSL((t * .08 + b.k * .021) % 1, .9, .55), [tmpC.r, tmpC.g, tmpC.b]) : (mode as RGB[])[b.k % (mode as RGB[]).length];
        const tw = st.twinkle <= 0 ? 1 : st.chase ? Math.pow(.5 + .5 * Math.sin(t * st.twinkle * 3 - b.k * .35), 2) : .55 + .45 * Math.sin(t * st.twinkle * 2 + b.ph);
        const k = (1.5 + 2.6 * tw) * st.lightGlow * (.5 + .5 * night);
        lights.pos[n * 3] = b.x; lights.pos[n * 3 + 1] = b.y; lights.pos[n * 3 + 2] = b.z;
        lights.col[n * 3] = c[0] * k; lights.col[n * 3 + 1] = c[1] * k; lights.col[n * 3 + 2] = c[2] * k;
        lights.size[n] = .2 * (.8 + .4 * tw) * st.lightSize; lights.alpha[n] = 1; n++;
      }
      lights.commit(st.lightsOn ? n : 0);
      // halos around lamps and glowing windows
      let m = 0; const nn = 1 - S.sun * .5;
      data.lampTops.forEach((l) => { halos.pos.set([l[0], l[1] + .05, l[2]], m * 3); halos.col.set([1.4, .85, .4], m * 3); halos.size[m] = 1.6; halos.alpha[m] = .55 * st.windows * nn; m++; });
      data.winGlows.forEach(() => 0);
      halos.commit(m);
      // smoke
      let sn = 0;
      if (st.smoke) data.chimneys.forEach((c, ci) => {
        for (let j = 0; j < PER; j++) {
          const idx = ci * PER + j; sAge[idx] += dt * .09; if (sAge[idx] > 1) sAge[idx] -= 1;
          const a = sAge[idx], w = st.wind * 2.4;
          smoke.pos[sn * 3] = c[0] + Math.cos(st.windDir * .01745) * w * a * 5 + Math.sin(idx * 3.1 + t * .4) * .3 * a * 3;
          smoke.pos[sn * 3 + 1] = c[1] + a * 7;
          smoke.pos[sn * 3 + 2] = c[2] + Math.sin(st.windDir * .01745) * w * a * 5 + Math.cos(idx * 1.7 + t * .3) * .3 * a * 3;
          const g = .4 + .2 * S.sun; smoke.col[sn * 3] = g + .15; smoke.col[sn * 3 + 1] = g + .12; smoke.col[sn * 3 + 2] = g + .12;
          smoke.size[sn] = .5 + a * 2.4; smoke.alpha[sn] = Math.sin(a * Math.PI) * .32; sn++;
        }
      });
      smoke.commit(sn);
      // shooting star
      if (st.meteors && shoot.t < 0 && Math.random() < dt * .12 && S.stars > .3) {
        const a = Math.random() * 6.283; shoot = { t: 0, x: Math.cos(a) * 500, y: 300 + Math.random() * 120, z: Math.sin(a) * 500, dx: -Math.sin(a) * 400, dy: -90, dz: Math.cos(a) * 400 };
      }
      let sc = 0;
      if (shoot.t >= 0) {
        shoot.t += dt; const k = shoot.t / 1.1;
        for (let j = 0; j < 12; j++) { const tt = Math.max(0, k - j * .02); shootS.pos.set([cam.position.x + shoot.x + shoot.dx * tt, cam.position.y + shoot.y + shoot.dy * tt, cam.position.z + shoot.z + shoot.dz * tt], j * 3); const b = (1 - j / 12) * 4; shootS.col.set([b, b, b * 1.1], j * 3); shootS.size[j] = 4.5 * (1 - j / 14); shootS.alpha[j] = Math.sin(Math.min(1, k) * Math.PI); sc++; }
        if (k > 1) shoot.t = -1;
      }
      shootS.commit(sc);
      star.rotation.y = t * .6; star.scale.setScalar(1 + .06 * Math.sin(t * 3));
    });

    return {
      set(id, v) {
        st[id] = v;
        if (id === 'lightMode' || id === 'twinkle' || id === 'chase' || id === 'lightsOn' || id === 'lightGlow' || id === 'lightSize' || id === 'meteors' || id === 'smoke' || id === 'auroraSpeed' || id === 'fall' || id === 'stars' && false) return;
        applyAll();
      },
      update(t, dt) { for (const f of upd) f(t, dt); },
      dispose() { host.scene.fog = null; host.body.autoOrbit = false; },
    };
  };
}

export const holidayDemo: DemoDef = {
  id: 'holiday',
  title: 'Winter Village',
  tagline: 'A procedural holiday square with snow, aurora and twinkling lights',
  glyph: '❄',
  accent: '#7ed6ff',
  about: 'Every house, fir, lamp, stall and gift is generated from a seed into a real X3D 4.1 scene (PhysicalMaterial, Extrusion, IndexedFaceSet, lights). The sky, aurora, GPU snowfall, string lights, chimney smoke and shooting stars are native three.js shaders layered on top. Use the controls to change the hour, weather, light colours and layout; Randomize re-rolls the whole village. The file menu can also open the original village scene.x3d.',
  credit: 'Procedural scene by x3d.threejs. The original village scene (Demos menu) is CC BY 4.0; its music is not covered by that license.',
  look: { tone: 'aces', exposure: 1.05, bloom: true, bloomThreshold: 0.85, bloomWeight: 0.5, bloomKernel: 65, vignette: true, vignetteWeight: 1.15, grain: true, grainIntensity: 3, smaa: true, envPreset: 'observatory', envIntensity: 0.22, shadows: true, shadowResolution: 2048, ao: false, outline: false },
  controls: [
    { id: 'time', label: 'Hour', type: 'range', min: 0, max: 1, step: 0.01, value: 0.2, group: 'Sky', hint: 'Deep night, blue hour, golden dusk' },
    { id: 'aurora', label: 'Aurora', type: 'range', min: 0, max: 2, step: 0.05, value: 1, group: 'Sky' },
    { id: 'auroraSpeed', label: 'Aurora speed', type: 'range', min: 0, max: 3, step: 0.05, value: 1, group: 'Sky' },
    { id: 'stars', label: 'Stars', type: 'range', min: 0, max: 1.5, step: 0.05, value: 1, group: 'Sky' },
    { id: 'meteors', label: 'Shooting stars', type: 'toggle', value: true, group: 'Sky' },
    { id: 'snow', label: 'Snowfall', type: 'range', min: 0, max: 1, step: 0.02, value: 0.6, group: 'Weather' },
    { id: 'flake', label: 'Flake size', type: 'range', min: 0.3, max: 3, step: 0.05, value: 1, group: 'Weather' },
    { id: 'fall', label: 'Fall speed', type: 'range', min: 0, max: 3, step: 0.05, value: 1, group: 'Weather' },
    { id: 'wind', label: 'Wind', type: 'range', min: 0, max: 4, step: 0.05, value: 0.6, group: 'Weather' },
    { id: 'windDir', label: 'Wind direction', type: 'range', min: 0, max: 360, step: 5, value: 40, group: 'Weather' },
    { id: 'fog', label: 'Fog', type: 'range', min: 0, max: 3, step: 0.05, value: 0.8, group: 'Weather' },
    { id: 'smoke', label: 'Chimney smoke', type: 'toggle', value: true, group: 'Weather' },
    { id: 'lightsOn', label: 'String lights', type: 'toggle', value: true, group: 'Lights' },
    { id: 'lightMode', label: 'Colours', type: 'select', value: 'warm', group: 'Lights', options: [{ value: 'warm', label: 'Warm white' }, { value: 'classic', label: 'Classic multicolour' }, { value: 'candy', label: 'Candy cane' }, { value: 'icy', label: 'Icy blue' }, { value: 'rainbow', label: 'Rainbow cycle' }] },
    { id: 'twinkle', label: 'Twinkle', type: 'range', min: 0, max: 4, step: 0.1, value: 1.2, group: 'Lights' },
    { id: 'chase', label: 'Chase pattern', type: 'toggle', value: false, group: 'Lights' },
    { id: 'lightGlow', label: 'Light glow', type: 'range', min: 0.2, max: 2.5, step: 0.05, value: 1, group: 'Lights' },
    { id: 'lightSize', label: 'Bulb size', type: 'range', min: 0.4, max: 3, step: 0.05, value: 1.2, group: 'Lights' },
    { id: 'windows', label: 'Window & lamp glow', type: 'range', min: 0, max: 2, step: 0.05, value: 1, group: 'Lights' },
    { id: 'glow', label: 'Tree light', type: 'range', min: 0, max: 2.5, step: 0.05, value: 1, group: 'Lights' },
    { id: 'ornaments', label: 'Ornaments & star', type: 'toggle', value: true, group: 'Tree' },
    { id: 'rink', label: 'Ice rink', type: 'toggle', value: true, group: 'Village' },
    { id: 'seed', label: 'Seed', type: 'range', min: 1, max: 99, step: 1, value: 12, group: 'Village', rebuild: true },
    { id: 'houses', label: 'Houses', type: 'range', min: 5, max: 16, step: 1, value: 11, group: 'Village', rebuild: true },
    { id: 'firs', label: 'Forest density', type: 'range', min: 0, max: 220, step: 5, value: 110, group: 'Village', rebuild: true },
    { id: 'bloom', label: 'Bloom', type: 'range', min: 0, max: 1.5, step: 0.05, value: 0.5, group: 'Look' },
    { id: 'exposure', label: 'Exposure', type: 'range', min: 0.5, max: 2, step: 0.05, value: 1.05, group: 'Look' },
    { id: 'spin', label: 'Slow orbit', type: 'toggle', value: false, group: 'Look' },
  ],
  presets: [
    { name: 'Silent night', values: { time: 0.05, aurora: 0.4, snow: 0.45, wind: 0.2, lightMode: 'warm', fog: 0.8, twinkle: 0.8 } },
    { name: 'Blue hour', values: { time: 0.5, aurora: 0.2, snow: 0.5, lightMode: 'warm', fog: 1.2, stars: 0.6 } },
    { name: 'Golden dusk', values: { time: 0.95, aurora: 0, snow: 0.4, lightMode: 'warm', fog: 0.6 } },
    { name: 'Aurora Christmas', values: { time: 0.08, aurora: 1.7, auroraSpeed: 1.4, snow: 0.35, lightMode: 'classic', wind: 0.3 } },
    { name: 'Blizzard', values: { time: 0.2, snow: 1, wind: 3.2, windDir: 20, fall: 1.8, fog: 2.2, aurora: 0.2, flake: 1.2 } },
    { name: 'Candy town', values: { time: 0.3, lightMode: 'candy', chase: true, twinkle: 2.4, lightGlow: 1.6, lightSize: 1.8, snow: 0.5 } },
    { name: 'Rainbow disco', values: { lightMode: 'rainbow', twinkle: 3, chase: true, lightGlow: 2, bloom: 1, snow: 0.3 } },
  ],
  async build(p) {
    const d = buildX3D(p);
    return { xml: d.xml, name: `Winter Village (seed ${p.seed})`, note: `${p.houses} houses`, live: makeLive(d) };
  },
};
