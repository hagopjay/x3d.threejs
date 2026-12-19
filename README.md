# x3d.threejs

**A standalone X3D 4.0 / 4.1 viewer and studio on three.js.** Drop in an `.x3d` (or a glTF, OBJ, STL, PLY, FBX, 3MF, USDZ, X3D JSON file, a folder or a `.zip`), look at it with a physically based raster pipeline or a progressive GPU path tracer, poke at every node, and take it back out as X3D, glTF, USDZ, STL, a 4x poster or a turntable video.

![First Light sample](docs/first-light.jpg)

The engine is the **x3d.loom three.js bridge**: the shared X3D reader the Babylon bridge also uses, plus a three.js body checked node by node against X_ITE (232 of 260 X3DUOM 4.0 nodes with a receipt), the X3DUOM 4.1 catalogue (267 nodes) and the x3d.export writer and `walkThree` walker. This repo wraps it in a studio and a hardened loading layer; it does not fork it (`npm run sync-loom` re-extracts it).

## Run it

```bash
npm ci
npm run dev            # http://127.0.0.1:5175
npm run build          # dist/: a static site (GitHub Pages, any host)
npm run build:single   # dist-single/x3d-threejs.html: one 3.5 MB file that opens from disk, Node Zoo included
```

Link to a scene: `?url=https://…/scene.x3d`, `?sample=cornell-gi`, `?zoo=Extrusion.x3d`. The server must allow CORS.

## What it opens

| input | how |
|---|---|
| `.x3d`, `.xml` | X3D XML encoding, 4.0 and 4.1 |
| `.x3dz`, `.gz` | gzip, streamed with a 1 GB cap |
| `.x3dj`, `.json` | X3D JSON encoding, converted to XML (round-trip tested on all 247 zoo scenes) |
| `.gltf`, `.glb` | GLTFLoader (meshopt too) → `walkThree` → X3D; animations are listed as losses |
| `.obj` (+`.mtl`), `.stl`, `.ply`, `.fbx`, `.3mf`, `.usdz` | three.js loaders → X3D, with a loss list |
| `.zip`, a folder, several files | the scene is picked, every relative texture, Inline, `.bin` and `.mtl` is served from the bundle |
| `.x3dv`, `.wrl`, `.x3dvz`, `.wrz` | ClassicVRML (X3D classic encoding and VRML97) rewritten to XML: DEF/USE, ROUTE, PROTO/IS, EXTERNPROTO, Script fields, IMPORT/EXPORT; Inlines may be `.wrl` too |

## What it does

- **Look**: tone mapping (Neutral, ACES, Reinhard), exposure, procedural PMREM studio lighting, shadows fitted to the scene, bloom, **GTAO ambient occlusion**, **depth of field**, **selection outline**, FXAA or **SMAA**, vignette, grain, sharpen, chromatic aberration; clay, wireframe, bounding boxes, grid.
- **Path tracer**: three-gpu-pathtracer with BVH, X3D lights and materials converted (`Path Trace` button).
- **Move**: examine, fly (WASD QE), turntable, ortho toggle, fit, axis snaps, double-click to orbit a point, viewpoint dock, **viewpoint tour**, captured viewpoints, eased transitions, **WebXR VR/AR** (experimental).
- **Edit**: scene tree with DEF search, field inspector for every node, transform gizmo, DEF rename, XML source editor with re-apply, play/pause of time.
- **Export**: Save writes the original file byte for byte until you edit; then the edited graph. Also X3D from the live three.js scene, X3D JSON, GLB, glTF, USDZ, OBJ, STL, PLY, PNG at 1x/2x/4x, WebM recordings.
- **Node Zoo** (`Z`): 247 one-node worlds from the x3d.loom fixtures, filterable by component, each with the bridge's status (drawn / events / reader / partial).
- **Notes**: what the reader skipped, what the body did not draw, and the bridge's fidelity preflight for the node types in the file.

![Post-FX and path tracer](docs/studio-fx.jpg)

Shortcuts: press `?`.

## Safety

Scene scripts are off for files you open until you press **Run scripts**; entity-expanding XML, oversized and bomb-shaped inputs are refused. Details in [SECURITY.md](SECURITY.md).

## Layout

| path | what |
|---|---|
| `src/engine/x3d-three-core.js`, `x3d-catalogue.js`, `x3d-writer.js`, `x3d-walk-three.js` | extracted from x3d.loom by `tools/extract-x3d-three-engine.mjs`; do not edit here |
| `src/engine/x3d-three-extensions.js` | studio extensions: 4.1 schema hydration, splat renderer, post-FX, IBL, gizmos, camera modes, path tracer |
| `src/engine/x3d-three-hardening.js` | frame guard, disposal, bounds-aware shadows, GTAO/outline/DOF/SMAA, capture, model export, WebXR, tour |
| `src/bridge/runtime.ts` | the React-free runtime: load any input, trust, lifecycle, context loss, export, telemetry |
| `src/bridge/formats.ts`, `assets.ts`, `zoo.ts` | sniffing, limits, X3D JSON both ways, model import, bundles and URL resolution, the zoo |
| `src/components/` | the studio UI |
| `public/zoo/` | built by `tools/build-zoo.mjs` from x3d.loom |
| `tests/unit`, `tests/e2e` | vitest (reader, writer, JSON, formats, bundles) and Playwright (samples, inputs, errors, scripts, exports, zoo, context loss, frame faults) |

## Tests

```bash
npm test                                   # 24 unit tests: every sample and zoo scene through parse -> write -> parse, event model, bind stacks, ClassicVRML, EXTERNPROTO, size limits
CHROME_PATH=/usr/bin/google-chrome npm run test:e2e   # 16 browser tests on SwiftShader (or: npx playwright install chromium)
npm run baseline                           # baseline.json: commit, versions, engine and catalogue hashes, test inventory
```

Two outside reviews were checked against the code; what was fixed and what was declined is in [docs/rfc-review.md](docs/rfc-review.md).

## Syncing with x3d.loom

```bash
git clone https://github.com/hagopjay/x3d.loom ../x3d.loom
npm run sync-loom      # re-extracts the engine and rebuilds the Node Zoo
npm test && npm run test:e2e
```

## Known limits

Measured on SwiftShader (no GPU in the test rig), so no real-GPU timing is claimed. WebXR has not been tried on a headset. These are application tests, not a conformance claim: the per-node status in the fidelity catalogue (260 nodes, X3DUOM 4.0 inventory) is evidence for its fixture only. Relative urls inside an EXTERNPROTO body are read against the main file. Bridge-level gaps (MultiTexture stages, PointProperties sprites, MovieTexture, layer-local bindables and others) are listed per node in the Node Zoo and in the x3d.loom bridge README. Sound and event-only zoo scenes draw nothing on purpose.

MIT licensed (see LICENSE). Engine files come from x3d.loom.

## Demos

Open the **Demos** menu, or use `?demo=fusion`, `?demo=giza`, `?demo=holiday`. Every control in the panel can also be set in the URL by its id. Fusion physics and generators come from x3d.scivis; Giza is inspired by the PolyXandria Giza page.

## Embed it: `<x3d-three>`

```html
<script type="module" src="x3d-three.js"></script>
<x3d-three src="scenes/demo.x3d" controls bloom tone="aces" env="studio" style="height:420px"></x3d-three>
```

Inline scenes work too: put `<script type="application/x3d+xml">…</script>` inside the element.
Attributes: `src, tone, exposure, bloom, shadows, ao, smaa, env, autorotate, controls, trusted, loading=lazy, viewpoint`.
Methods: `load(url)`, `loadXml(xml, name)`, `bindViewpoint(i)`, `screenshot(scale)`, `fit()`. Events: `load`, `error`, `viewpointchange`.
Build with `npm run build:embed`; output and a demo page are in `dist-embed/` (also published at `/embed/` on Pages).

## Desktop app (Windows, macOS, Linux)

An Electron wrapper loads the single-file build, with native File menu, Ctrl/Cmd+O, double-click and "open with" for `.x3d .x3dz .x3dj .glb .gltf .stl .ply .obj`.

```
npm run desktop        # run it locally
npm run dist:linux     # AppImage + deb  (build on Linux)
npm run dist:win       # NSIS installer + portable (build on Windows)
npm run dist:mac       # universal dmg (build on macOS)
```

Installers for all three are built by `.github/workflows/desktop.yml` on native runners: run it manually or push a tag such as `v1.0.0` and they attach to the release.
Builds are unsigned unless you add `CSC_LINK`/`CSC_KEY_PASSWORD` (and Apple notarization secrets). Expect a SmartScreen warning on Windows and, on macOS, right-click then Open the first time.
Limit: a double-clicked `.x3d` is passed in as bytes, so relative Inline/texture files beside it are not resolved; drop the folder or a zip instead.
