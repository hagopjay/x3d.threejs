# Changelog

## Unreleased

### Fixed
- What a scene does over time, found by playing two scenes that must play the same (`tests/unit/behaviour.test.ts`, `tests/e2e/behaviour.spec.ts`). The repairs are made in x3d.loom and extracted here:
  - `TimeSensor`: an input is answered in the same timestamp; `cycleTime` is the moment the cycle began; a new `cycleInterval` keeps the place in the cycle; `loop` FALSE ends with the current cycle (8.2.4, 8.4.1).
  - The same `ROUTE` written twice is one (4.4.8.2).
  - `IntegerSequencer` has `next` and `previous`; a damper with `tau` 0 passes the value on at once; a list of vectors can enter any field of its type.
  - `ProximitySensor` works.
  - A `Transform`, `Switch` or group used twice changes in every place (4.4.3).
- Two departures from ISO/IEC 19775-1, found by drawing two files that mean the same scene and comparing the pictures (hardening section 13, `tests/e2e/laws.spec.ts`):
  - A lamp with `global` FALSE lit the whole world. It now lights only the shapes under its parent group (17.2.1).
  - `Cylinder` drew its side with `side` FALSE (13.3.3).
- A `UNIT` statement for angles is applied: rotations, fields of view and other angles are read in the declared unit (4.3.6). Other units are still only reported.

### Changed
- A full extraction from x3d.loom passes again. Viewpoint and NavigationInfo bind stacks are now x3d.loom's; the viewer keeps only its camera moves (`Body.moveTo`). Four new Node Zoo scenes.

### Added
- `Inline` reads `.glb` / `.gltf` (x3d.loom three.js bridge).
- A looping `AudioClip` with no `startTime` starts at load, and audio resumes on the first click, tap or key.

## 1.0.0 (18 Dec 2026): x3d.threejs

First release as a standalone repository, from the X3D-Three 4.1 Studio bundle of 9 Dec 2026. Engine: x3d.loom `8d7079c` (three.js bridge body, shared reader, X3DUOM 4.1 catalogue, x3d.export writer and walkThree), three.js r187.

### Fixed
- **Catalogue hydration typed every X3D 4.1 field as an SFString** (it read `fspec.type` from `[type, access, default]` arrays, and used access codes the reader does not use). Nodes the 4.0 reader lacked, and 4.1 fields such as `TriangleSet.tangent`, now carry their real types and defaults. Found by the new write/re-parse census test (the sample's `Tangent` was dropped).
- **One exception in a frame froze the viewer for good** (the core loop is `frame(); requestAnimationFrame(loop)`). Frames are now guarded, errors reported once, and a scene that throws 120 frames running has its TimeSensors paused.
- **Replaced worlds were never released**: their ROUTE graph, tickers and sounds stayed alive after each load. `BR.disposeWorld` now runs once the new world is live.
- **DEF table treated as an object** (it is a `Map`): captured viewpoints and renamed DEFs were invisible to ROUTEs and the SAI.
- Disposing the body left canvas listeners, the ResizeObserver and the WebGL context behind (React StrictMode doubled them). The runtime now owns its canvas and removes it.
- Relative URLs ignored the file's base (resolver was `(u) => u`).
- `applyNavigation` crashed with no world loaded; the path tracer frame opened an event cascade without draining it.
- Shadow cameras (fixed 18 m box) and the grid (fixed 24 m) now follow the scene bounds.
- A failed parse no longer tears down the scene on screen.

### Added
- Open X3D JSON (`.x3dj`/`.json`), glTF/GLB (meshopt), OBJ+MTL, STL, PLY, FBX, 3MF, USDZ (converted to X3D through walkThree + X3DWriter, with a loss list), `.zip` bundles, folders and multi-file drops with relative textures/Inlines resolved, `?url=`, `?sample=`, `?zoo=`, paste a URL or X3D text.
- Save writes the original bytes until the scene is edited; export X3D from the three.js scene, X3D JSON, GLB, glTF, OBJ, STL, PLY, USDZ; PNG at 1x/2x/4x; WebM recording and an 8 s turntable.
- GTAO ambient occlusion, selection outline, depth of field, SMAA; viewpoint tour; WebXR VR/AR (experimental, not tried on a headset).
- Node Zoo: 247 one-node scenes from the x3d.loom bridge fixtures with their three.js status.
- Scene notes and the bridge's fidelity preflight in one dialog; keyboard shortcut sheet; error boundaries; startup and context-loss screens; persisted look settings.
- Script trust banner, XML entity guard, size limits (see SECURITY.md).
- Unit tests (vitest), browser tests (Playwright on SwiftShader), CI, GitHub Pages deploy, single-file build.

## Demos

- New **Demos** menu and `?demo=<id>` links (`fusion`, `giza`, `holiday`, plus any control id as a parameter, e.g. `?demo=fusion&machine=heliotron`).
- **Fusion Field Lab**: tokamak, heliotron and quasi-helical stellarator from x3d.scivis, with ion comets on the exact field lines, plasma dust and a physics self-check panel.
- **Khufu, stone by stone**: ~970k procedural stone splats on a relightable X3D Giza, with sun, construction, materials and a torch.
- **Winter Village**: procedural X3D village with GPU snow, aurora, string lights, smoke and shooting stars. The original `scene.x3d` is under Demos (CC BY 4.0; its `assets/` folder and music must be dropped alongside).
- Engine: `Body.addFrameHook` for plug-in per-frame updates.

## Unreleased
- `<x3d-three>` custom element, `build:embed`, demo page `examples/embed.html`.
- Electron desktop app with installers for Windows, macOS and Linux (CI matrix).
- ClassicVRML reader (.x3dv, .wrl, gzipped too), also for Inline files.
- EXTERNPROTO: external ProtoDeclares are loaded (url#Name, nested up to 4 levels, ClassicVRML files too).
- Bind stacks for Viewpoint/OrthoViewpoint/GeoViewpoint and NavigationInfo: set_bind FALSE rebinds the node underneath, isBound and bindTime are sent; a Viewpoint's navigationInfo is bound with it.
- IndexedFaceSet: concave faces are ear-clipped (they were fan-triangulated), face normals use Newell's method (a face whose first corners were in a line had a zero normal).
- Security: a fetched URL is never trusted (same-origin URLs ran Script nodes); downloads and the gzip fallback stop at the size limit while reading.
- `<x3d-three>` pauses while scrolled out of view (`keep-running` opts out); fixed the garbled usage snippet on the demo page.
- Tests: 12 new unit and 9 new browser tests, with a negative control; `npm run baseline`.
