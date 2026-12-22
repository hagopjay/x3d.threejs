# Two outside reviews, checked against the code

Two sets of AI-written reviews of x3d.threejs were collected from a model-comparison site (December 2026).
The first (three models) said plainly that it had not seen the code. The second (six models) read the
public project records, and one of them read this repository's source. This page lists what each review
got right, what was already handled, what was fixed, and what was declined. Every "fixed" line has a test.

## Review 1: X3D-on-three.js spec checklist (generic, no code read)

Most of its "traps" were already handled by the engine. They are now pinned by tests so that they stay handled.

| claim | finding in our code | action |
|---|---|---|
| Transform needs `T·C·R·SR·S·SR⁻¹·C⁻¹` | already implemented, center and scaleOrientation included | none |
| `fieldOfView` is radians and the smaller of the two view angles | already right (`aspect < 1` branch in the camera) | none |
| ROUTE loops: break per ROUTE and per output per timestamp, not per node | already exactly this (`events.firedRoutes`, `events.firedOut`) | **unit tests**: loop, fan-out |
| ColorInterpolator interpolates in HSV, the short way round | already right | **unit test**: red→blue passes magenta |
| OrientationInterpolator slerps | already right | **unit test** |
| creaseAngle groups by coordIndex, not by position | already right (`BR.ifsExtras`) | none |
| Light attenuation `1/max(a0+a1·d+a2·d², 1)` with radius cut-off, not three.js's physical decay | already right (packed polynomial in a shader patch) | none |
| texture `repeatS/T` default true, sRGB colour maps | already right | none |
| `.x3dz` through `DecompressionStream` | already right | none |
| Event utilities (BooleanFilter, Sequencer, Toggle, Trigger, IntegerSequencer, TimeTrigger) | present | none |
| Bind stacks: no duplicates, isBound/bindTime cascade, unbind rebinds the one below | **real gap.** Background and Fog had a correct stack. Viewpoint had none: `set_bind FALSE` cleared isBound and nothing else (the camera stayed put, nothing below was rebound, no isBound FALSE event), and bindTime was never sent. NavigationInfo was always the first in the file. | **fixed** (now in x3d.loom: `nodes/Bind.js` and `bindViewpoint`): one stack per world for viewpoints and one for NavigationInfo. A Viewpoint's `navigationInfo` field is bound with it. Browser test plus unit test. |
| IndexedFaceSet: fan triangulation breaks concave faces | **real bug.** Every face was fan-triangulated and its normal taken from its first three corners, so concave faces drew outside the polygon and faces with three collinear first corners got a zero normal. | **fixed** (hardening §11): Newell normals and ear-clipping in the face's plane. Corner and triangle counts stay the same, so crease, colour and HAnim code read the data unchanged. Browser test with a negative control. |
| ClassicVRML (.wrl/.x3dv) unlocks legacy content | **real gap**: such files were refused | **fixed**: `src/bridge/vrml.ts` (VRML97 and the X3D classic encoding: PROTO/IS, EXTERNPROTO, Script fields, ROUTE inside node bodies, IMPORT/EXPORT, header statements, VRML97 renames). Inline `.wrl` files work too. Syntax errors name the line. |
| EXTERNPROTO | **real gap**: dropped with a warning | **fixed**: `src/bridge/externproto.ts` loads `url#Name` before the parse, also inside Inlines, and follows nested EXTERNPROTOs up to 4 levels |
| `<x3d-canvas>` web component, IntersectionObserver pause | the component already existed (`<x3d-three>`). It did not pause. | **fixed**: pauses while out of view (`keep-running` opts out) |
| zero-allocation number scanner | **measured, not a bottleneck**: 300k floats take 37 ms in `PARSE.MFVec3f`; most of the 204 ms parse is the XML DOM | declined |
| DAG-to-tree proxy layer, instancing USE | DEF/USE already shares nodes. Instancing needs profiling first, plus the export walker would have to decompose it. | **test added**: a shared Material changed at run time reaches both uses. Instancing declined until measured. |
| TSL/NodeMaterial rewrite, QuickJS Script sandbox, Float64 relative-to-eye | large re-architecture. Scripts are off by default (see Review 2). | declined for now, noted |
| Web Audio, LayerSet, ClipPlane, Billboard axis, PROTO scoping, Text, wide lines | present in the engine; per-node limits are listed in the fidelity catalogue | none |

## Review 2: methodology critique (read the project records, one model read the source)

This one was more valuable. It argued against over-claiming, and it found a real security bug.

**Taken up and done**

- **Trust boundary (real bug).** `fetchSource` marked any same-origin URL as trusted, and trusted files run `<Script>` with the page's rights. On a shared origin like `name.github.io`, every project's files count as "same origin". Fetched URLs are now never trusted. Scripts run only after the user presses *Run scripts*, or for the built-in samples, zoo and demos. Browser test: a same-origin scene with a Script does not run it.
- **Limits checked after reading (real).** URL fetches trusted Content-Length and then read the whole body. Downloads now stream and stop at the limit. The gzip fallback (fflate `gunzipSync`) allocated the full output before checking it; it now inflates in 64 kB steps and stops at the limit. Unit tests cover both paths, with `DecompressionStream` removed for the fallback.
- **Test the tester.** The concave-face test now also checks that the old fan triangulation fails the same assertion. Its first version did not, because that L shape happened to be star-shaped from corner 0. The negative control caught the weak test and the fixture was changed. This is the review's point exactly.
- **Repeated load and dispose.** A browser test reloads an animated, textured world 6 times and checks that `renderer.info.memory` geometries and textures do not grow.
- **DEF/USE mutation semantics.** Browser test (above).
- **Event semantics by assertion, not by screenshot.** The new unit tests assert field values and event counts headless.
- **Reproducible baseline.** `npm run baseline` writes `baseline.json`. It records the commit, working-tree state, dependency versions, X3DUOM catalogue hash, engine file hashes, fidelity-catalogue counts and the test inventory.
- **Honest wording.** The README now says the test counts are application tests, not conformance. It also says the fidelity catalogue's 260 rows come from the X3DUOM 4.0 inventory while the reader's catalogue is 4.1 (267 nodes), and that a row is evidence for its fixture only.

**Agreed, but out of scope for this repository**

These belong to the x3d.loom bridge program, which owns the fixtures and receipts:

- requirement-level ledgers for 4.0 and the 4.1 draft;
- full fixture re-runs rather than changed-path subsets;
- ConformanceNist as a classified regression corpus (web3d.org is not reachable from the build machine here);
- per-receipt hashes;
- a real-GPU runner (lavapipe is software, as the review itself corrects).

**Measured candidates, not done yet**

- `regeo` rebuilds the whole BufferGeometry on every coordinate change. A CoordinateInterpolator therefore allocates GPU buffers every frame. An in-place attribute update is the obvious fix, but the stock body disposes the old geometry first, so it needs a change in the core body, not a wrapper. Profile it first.
- Instancing and shader-variant caching wait for a profile.

**Declined**

- Week-by-week plans and percentage coverage tables. The review itself withdrew them as unsupported.
- Copying the oracle's behaviour as proof of conformance. Rows that match X_ITE's limits, such as DIS, are "parity with the oracle", and the fidelity catalogue's notes already say so.

## What was not verified here

Everything was run on Chromium with SwiftShader (software WebGL). Nothing was run on a real GPU, a headset, Firefox or Safari.
