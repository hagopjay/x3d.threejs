import type * as THREE_NS from 'three';
import './registerGlobals';
import '../engine/x3d-catalogue.js';
import '../engine/x3d-writer.js';
import '../engine/x3d-walk-three.js';
import '../engine/x3d-three-core.js';
import '../engine/x3d-three-extensions.js';
import '../engine/x3d-three-hardening.js';
import { classicVrmlToXml, isClassicVrml } from './vrml';
import { expandExternProtos } from './externproto';

const G = globalThis as any;

// ClassicVRML anywhere the engine parses (the main file, Inline, SAI createX3DFromString): rewritten to XML first.
if (G.__R && !G.__R.parseX3D.__vrml) {
  const parse0 = G.__R.parseX3D;
  const parse = (text: string) => parse0(isClassicVrml(text) ? classicVrmlToXml(text, G.X3DCAT) : text);
  (parse as any).__vrml = true;
  G.__R.parseX3D = parse;
}

// EXTERNPROTO inside an Inline file: the Inline goes through SAI createX3DFromString, which is async, so its
// ExternProtoDeclares are loaded there, against the Inline's own url.
if (G.X3DSAI?.B?.createX3DFromString && !G.X3DSAI.B.createX3DFromString.__ext) {
  const B = G.X3DSAI.B, c0 = B.createX3DFromString.bind(B);
  const wrapped = async (xml: string, baseUrl?: string) => {
    if (typeof xml === 'string' && /ExternProtoDeclare|EXTERNPROTO/.test(xml) && typeof DOMParser !== 'undefined') {
      try {
        const text = isClassicVrml(xml) ? classicVrmlToXml(xml, G.X3DCAT) : xml;
        const body = G.__bridge?.body;
        const resolve = (u: string, b?: string) => (body?.resolve ? body.resolve(u, b) : new URL(u, b).href);
        const fetchText = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); };
        xml = (await expandExternProtos(text, baseUrl || location.href, resolve, fetchText, G.X3DCAT)).xml;
      } catch (e) { console.warn('[x3d.threejs] EXTERNPROTO in Inline', e); }
    }
    return c0(xml, baseUrl);
  };
  (wrapped as any).__ext = true;
  B.createX3DFromString = wrapped;
}

export function ensureEngineLoaded(): Promise<void> {
  const missing = ['Body', '__R', 'X3DWriter', 'X3DCAT', 'X3DWalkThree', 'X3DSAI'].filter((k) => !G[k]);
  if (missing.length) return Promise.reject(new Error('X3D engine globals missing: ' + missing.join(', ')));
  return Promise.resolve();
}

export function getEngineGlobals() {
  return {
    THREE: G.THREE as typeof THREE_NS,
    R: G.__R as any,
    BR: G.__bridge as any,
    Body: G.Body as any,
    CAT: G.X3DCAT as any,
    X3DWriter: G.X3DWriter as any,
    X3DWalkThree: G.X3DWalkThree as any,
    X3DSAI: G.X3DSAI as any,
  };
}
