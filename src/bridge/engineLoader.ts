import type * as THREE_NS from 'three';
import './registerGlobals';
import '../engine/x3d-catalogue.js';
import '../engine/x3d-writer.js';
import '../engine/x3d-walk-three.js';
import '../engine/x3d-three-core.js';
import '../engine/x3d-three-extensions.js';
import '../engine/x3d-three-hardening.js';

const G = globalThis as any;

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
