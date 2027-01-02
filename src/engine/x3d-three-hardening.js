// x3d.threejs hardening + extras layer. Loaded after x3d-three-extensions.js.
// Nothing in the extracted x3d.loom files (x3d-three-core.js, x3d-catalogue.js, x3d-writer.js, x3d-walk-three.js) is edited:
// every change here wraps a Body method, so a re-extraction from x3d.loom keeps working.
//
// 1. Frame-loop guard: an exception inside one frame no longer kills requestAnimationFrame for good (it did: the core loop is
//    `frame(); requestAnimationFrame(loop)`, so one throw froze the viewer). Errors are counted, reported once per message.
// 2. Disposal: a disposed Body ignores ResizeObserver fits and frames; the WebGL context is released.
// 3. Path-tracer frames drain the event queue they open (begin() without drain() let events pile up).
// 4. Shadow cameras and the ground grid follow the scene's bounds instead of a fixed 18 m box / 24 m grid.
// 5. Extra post-FX: ground-truth ambient occlusion (GTAO), selection outline, depth of field (Bokeh), SMAA.
// 6. Capture: high-resolution PNG, WebM turntable/live recording.
// 7. Export of the drawn scene: GLB, glTF, OBJ, STL, PLY, USDZ (AR Quick Look).
// 8. WebXR (immersive-vr / immersive-ar) through renderer.setAnimationLoop, with the bound Viewpoint as the XR origin.
// 9. Cinematic camera moves: orbit turntable path, "fly-through" across every Viewpoint.
// 10. viewpointStack() (the bind stacks themselves are the engine's).
// 11. IndexedFaceSet: Newell face normals, ear-clipping of concave faces.
// 12. Pause (embedded viewers off screen).
// 13. Found by "proved equal, drawn differently" (two files that mean the same scene, drawn by this engine, compared):
//     a. A lamp with global FALSE lit the whole world. It now lights only the shapes under its parent group (19775-1 17.2.1).
//     b. Cylinder drew its side with side FALSE.
// 14. UNIT statements for angles, which the reader reported and did not apply.

(function (G) {
  const THREE = G.THREE;
  const JSM = G.THREE_JSM || {};
  const Body = G.Body;
  const R = G.__R;
  if (!THREE || !Body || !R) throw new Error('x3d-three-hardening: load after x3d-three-core.js and x3d-three-extensions.js');

  const isAid = (o) => { for (let p = o; p; p = p.parent) { if (p.userData && (p.userData.aid || p.userData.sky)) return true; } return false; };

  // ---------------------------------------------------------------------------
  // 1. Frame-loop guard
  // ---------------------------------------------------------------------------

  // Frame hooks: demos and plug-ins register `fn(timeSeconds, dtSeconds)`; a hook that throws is dropped, the viewer carries on.
  Body.prototype.addFrameHook = function (fn) {
    if (!this._hooks) this._hooks = new Set();
    this._hooks.add(fn);
    return () => { this._hooks && this._hooks.delete(fn); };
  };
  Body.prototype.clearFrameHooks = function () { if (this._hooks) this._hooks.clear(); };
  Body.prototype._runFrameHooks = function () {
    const now = performance.now() / 1000, dt = this._hookT ? Math.min(0.1, now - this._hookT) : 0.016;
    this._hookT = now;
    for (const fn of [...this._hooks]) {
      try { fn(now, dt); } catch (e) { this._hooks.delete(fn); console.warn('[x3d.threejs] a frame hook failed and was removed:', e); }
    }
  };

  const frame0 = Body.prototype.frame;
  Body.prototype.frame = function () {
    if (this._disposed) return;
    if (this._xrActive && !this._inXRFrame) return;   // the XR session drives frames through setAnimationLoop
    try {
      frame0.call(this);
      this._frameErrStreak = 0;
      if (this._hooks && this._hooks.size) this._runFrameHooks();
    } catch (e) {
      this._frameErrors = (this._frameErrors || 0) + 1;
      this._frameErrStreak = (this._frameErrStreak || 0) + 1;
      const msg = 'frame error: ' + String((e && e.message) || e).slice(0, 240);
      if (!this._frameErrSeen) this._frameErrSeen = new Set();
      if (!this._frameErrSeen.has(msg)) {
        this._frameErrSeen.add(msg);
        console.error('[x3d.threejs]', e);
        this.note(msg);
        this.opts.onFrameError && this.opts.onFrameError(e, this._frameErrors);
      }
      // A scene that throws every frame is cut off from the event cascade after 120 consecutive failures, the drawing goes on.
      if (this._frameErrStreak === 120) {
        this.note('the scene threw in 120 frames in a row; its TimeSensors were paused so the view stays usable');
        for (const ts of this.timeSensors || []) ts.f.enabled = false;
      }
      try { R.events.drain(); } catch { /* the queue is left as is */ }
    }
  };

  // ---------------------------------------------------------------------------
  // 2. Disposal
  // ---------------------------------------------------------------------------
  const fit0 = Body.prototype.fit;
  Body.prototype.fit = function () { if (this._disposed || !this.renderer) return; fit0.call(this); };
  const dispose0 = Body.prototype.dispose;
  Body.prototype.dispose = function () {
    if (this._disposed) return;
    this._disposed = true;
    try { this.endXR && this.endXR(); } catch { /* ignore */ }
    try { this.stopRecording && this.stopRecording(); } catch { /* ignore */ }
    for (const p of Object.values(this._extraPasses || {})) { try { p && p.dispose && p.dispose(); } catch { /* ignore */ } }
    dispose0.call(this);
    try { this.renderer && this.renderer.forceContextLoss(); } catch { /* ignore */ }
    this.renderer = null;
  };

  // applyNavigation reads this.world: with no world loaded (start-up, after a failed load) the headlight is simply on.
  const applyNavigation0 = Body.prototype.applyNavigation;
  Body.prototype.applyNavigation = function () {
    if (!this.world) { if (this.headlight) this.headlight.visible = true; return; }
    applyNavigation0.call(this);
  };

  // ---------------------------------------------------------------------------
  // 3. Path-tracer frame: drain what it begins
  // ---------------------------------------------------------------------------
  const frame1 = Body.prototype.frame;
  Body.prototype.frame = function () {
    frame1.call(this);
    if (this._ptActive && this.world) { try { R.events.drain(); } catch { /* ignore */ } }
  };

  // ---------------------------------------------------------------------------
  // 4. Bounds-aware shadows and grid
  // ---------------------------------------------------------------------------
  Body.prototype.sceneBounds = function () {
    const box = this.computeSceneBox ? this.computeSceneBox() : new THREE.Box3();
    if (box.isEmpty() || !isFinite(box.min.x) || !isFinite(box.max.x)) return null;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    return { box, sphere };
  };
  const applyAcc0 = Body.prototype.applyAccoutrements;
  Body.prototype.applyAccoutrements = function (acc) {
    applyAcc0.call(this, acc);
    if (!this.renderer) return;
    const b = this.sceneBounds();
    if (b) {
      const r = Math.min(Math.max(b.sphere.radius, 0.5), 5000), c = b.sphere.center;
      for (const l of this.lights || []) {
        if (!l || !l.castShadow || !l.shadow) continue;
        if (l.isDirectionalLight) {
          const sc = l.shadow.camera;
          sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r;
          const lp = l.getWorldPosition(new THREE.Vector3()), dist = lp.distanceTo(c);
          sc.near = Math.max(0.05, dist - r * 1.5); sc.far = dist + r * 1.5;
          sc.updateProjectionMatrix();
          l.shadow.bias = -0.0004; l.shadow.normalBias = r * 0.002;
        } else if (l.isSpotLight) {
          l.shadow.camera.far = Math.max(l.shadow.camera.far, r * 4); l.shadow.camera.updateProjectionMatrix();
        }
      }
      if (acc.showGrid && this._gridHelper) {
        const size = Math.pow(10, Math.ceil(Math.log10(Math.max(r * 2.4, 1))));
        if (this._gridHelper.userData.size !== size) {
          this._gridHelper.removeFromParent(); this._gridHelper.geometry.dispose(); [].concat(this._gridHelper.material).forEach((m) => m.dispose());
          const g = new THREE.GridHelper(size, 20, 0x3b82f6, 0x1e293b); g.name = '__studio-grid'; g.userData.aid = true; g.userData.size = size;
          g.traverse((o) => { o.userData.aid = true; });
          this.scene.add(g); this._gridHelper = g;
        }
        this._gridHelper.position.set(0, b.box.min.y - r * 0.0005, 0);
        this._gridHelper.visible = true;
      }
    }
    this._applyExtraPasses(acc);
  };

  // ---------------------------------------------------------------------------
  // 5. Extra post-FX passes
  // ---------------------------------------------------------------------------
  Body.prototype._ensureExtraPasses = function () {
    if (this._extraPasses || !this.composer) return this._extraPasses;
    const c = this.composer, w = this.canvas.clientWidth || 640, h = this.canvas.clientHeight || 480, P = this._passes;
    const xp = {};
    const idx = (p) => c.passes.indexOf(p);
    if (JSM.GTAOPass) {
      xp.gtao = new JSM.GTAOPass(this.scene, this.cam, w, h);
      xp.gtao.enabled = false;
      c.insertPass(xp.gtao, idx(P.renderPass) + 1);
    }
    if (JSM.OutlinePass) {
      xp.outline = new JSM.OutlinePass(new THREE.Vector2(w, h), this.scene, this.cam, []);
      xp.outline.edgeStrength = 4; xp.outline.edgeThickness = 1.2; xp.outline.edgeGlow = 0.4; xp.outline.pulsePeriod = 0;
      xp.outline.visibleEdgeColor.set(0x38bdf8); xp.outline.hiddenEdgeColor.set(0x1e3a5f);
      xp.outline.enabled = false;
      c.insertPass(xp.outline, idx(P.gradePass || P.outputPass));
    }
    if (JSM.BokehPass) {
      xp.bokeh = new JSM.BokehPass(this.scene, this.cam, { focus: 10, aperture: 0.002, maxblur: 0.008 });
      xp.bokeh.enabled = false;
      c.insertPass(xp.bokeh, idx(P.outputPass));
    }
    if (JSM.SMAAPass) {
      xp.smaa = new JSM.SMAAPass();
      xp.smaa.enabled = false;
      c.addPass(xp.smaa);
    }
    this._extraPasses = xp;
    this.fit();
    return xp;
  };
  Body.prototype._applyExtraPasses = function (acc) {
    const xp = this._ensureExtraPasses();
    if (!xp) return;
    if (xp.gtao) { xp.gtao.enabled = !!acc.ao; if (acc.ao) xp.gtao.blendIntensity = acc.aoIntensity ?? 1; }
    if (xp.outline) xp.outline.enabled = !!acc.outline && xp.outline.selectedObjects.length > 0;
    if (xp.bokeh) {
      xp.bokeh.enabled = !!acc.dof;
      const u = xp.bokeh.uniforms;
      if (u) { u.aperture.value = (acc.dofAperture ?? 2) * 0.001; u.maxblur.value = 0.01; }
      this._dofAuto = acc.dofFocus == null || acc.dofFocus <= 0;
      if (!this._dofAuto && u) u.focus.value = acc.dofFocus;
    }
    if (xp.smaa) {
      xp.smaa.enabled = !!acc.smaa;
      if (acc.smaa && this._passes && this._passes.fxaaPass) this._passes.fxaaPass.enabled = false;
    }
  };
  Body.prototype.setOutlineTargets = function (objs) {
    const xp = this._ensureExtraPasses();
    if (!xp || !xp.outline) return;
    xp.outline.selectedObjects = (objs || []).filter(Boolean);
    xp.outline.enabled = !!(this._acc && this._acc.outline) && xp.outline.selectedObjects.length > 0;
  };
  Body.prototype.objectsOfNode = function (node) {
    if (!node) return [];
    const recs = (this.recs && this.recs.get(node.id)) || (this.rec.get(node.id) ? [this.rec.get(node.id)] : []);
    return recs.map((r) => r && r.tn).filter((o) => o && o.isObject3D && o !== this.root);
  };
  const fit2 = Body.prototype.fit;
  Body.prototype.fit = function () {
    fit2.call(this);
    if (!this._extraPasses || !this.renderer) return;
    const w = this.canvas.clientWidth || 640, h = this.canvas.clientHeight || 480, pr = this.renderer.getPixelRatio();
    for (const p of Object.values(this._extraPasses)) if (p && p.setSize) p.setSize(w * pr, h * pr);
  };
  const applyCamera0 = Body.prototype.applyCamera;
  Body.prototype.applyCamera = function () {
    applyCamera0.call(this);
    const xp = this._extraPasses;
    if (!xp) return;
    if (xp.gtao && xp.gtao.camera !== this.cam) {
      xp.gtao.camera = this.cam;
      xp.gtao.gtaoMaterial.defines.PERSPECTIVE_CAMERA = this.cam.isPerspectiveCamera ? 1 : 0; xp.gtao.gtaoMaterial.needsUpdate = true;
      if (xp.gtao.pdMaterial) { xp.gtao.pdMaterial.defines.PERSPECTIVE_CAMERA = this.cam.isPerspectiveCamera ? 1 : 0; xp.gtao.pdMaterial.needsUpdate = true; }
      xp.gtao.depthRenderMaterial.defines.PERSPECTIVE_CAMERA = this.cam.isPerspectiveCamera ? 1 : 0; xp.gtao.depthRenderMaterial.needsUpdate = true;
    }
    if (xp.outline) xp.outline.renderCamera = this.cam;
    if (xp.bokeh) xp.bokeh.camera = this.cam;
  };
  const renderAll0 = Body.prototype.renderAll;
  Body.prototype.renderAll = function () {
    const xp = this._extraPasses;
    if (xp && xp.bokeh && xp.bokeh.enabled && this.pose && xp.bokeh.uniforms) {
      const u = xp.bokeh.uniforms;
      u.nearClip.value = this.cam.near; u.farClip.value = this.cam.far;
      if (this._dofAuto) { const p = this.pose.pos, c = this.pose.center; u.focus.value = Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]); }
    }
    if (xp && xp.gtao && xp.gtao.enabled && this.cam) { xp.gtao.camera = this.cam; }
    renderAll0.call(this);
  };

  // ---------------------------------------------------------------------------
  // 6. Capture
  // ---------------------------------------------------------------------------
  // Renders one frame at `scale` x the canvas size (capped at 8192 px) with the current pipeline and returns a PNG Blob.
  Body.prototype.screenshot = async function (scale = 1, opts = {}) {
    const r = this.renderer;
    if (!r) throw new Error('renderer is gone');
    const size = r.getSize(new THREE.Vector2()), pr0 = r.getPixelRatio();
    const maxSide = r.capabilities.maxTextureSize || 8192;
    const want = Math.min(scale * pr0, Math.max(1, Math.floor(Math.min(8192, maxSide) / Math.max(size.x, size.y))));
    const changed = Math.abs(want - pr0) > 1e-6 && !this._ptActive;
    if (changed) { r.setPixelRatio(want); this.fit(); }
    try {
      if (!this._ptActive) { this.updateView(); this.renderAll(); }
      const blob = await new Promise((res, rej) => this.canvas.toBlob((b) => (b ? res(b) : rej(new Error('canvas.toBlob returned nothing'))), opts.type || 'image/png', opts.quality));
      return blob;
    } finally {
      if (changed) { r.setPixelRatio(pr0); this.fit(); }
    }
  };
  // WebM recording of the canvas. Returns a Promise that resolves with the Blob when stopRecording() is called or `seconds` pass.
  Body.prototype.startRecording = function (opts = {}) {
    if (this._rec) throw new Error('already recording');
    if (typeof MediaRecorder === 'undefined' || !this.canvas.captureStream) throw new Error('this browser cannot record a canvas');
    const fps = opts.fps || 60, stream = this.canvas.captureStream(fps);
    const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
    const mimeType = types.find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
    const rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: opts.bitrate || 12e6 } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const done = new Promise((res) => { rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); res(new Blob(chunks, { type: mimeType || 'video/webm' })); }; });
    rec.start(250);
    this._rec = { rec, done, mimeType };
    if (opts.seconds) this._recTimer = setTimeout(() => this.stopRecording(), opts.seconds * 1000);
    if (opts.turntable) { this._recOrbitWas = this.autoOrbit; this.autoOrbit = true; }
    return done;
  };
  Body.prototype.stopRecording = function () {
    if (!this._rec) return null;
    clearTimeout(this._recTimer);
    const { rec, done } = this._rec;
    this._rec = null;
    if (this._recOrbitWas !== undefined) { this.autoOrbit = this._recOrbitWas; this._recOrbitWas = undefined; }
    if (rec.state !== 'inactive') rec.stop();
    return done;
  };
  Body.prototype.isRecording = function () { return !!this._rec; };

  // ---------------------------------------------------------------------------
  // 7. Export of the drawn scene (engine state, studio aids left out)
  // ---------------------------------------------------------------------------
  // A clean copy of the X3D root: aids, the sky sphere and screen-space helpers removed, clay overrides undone, matrices baked.
  Body.prototype.exportableRoot = function () {
    if (!this.root) throw new Error('no scene is loaded');
    const restore = [];
    for (const [o, m] of (this._claySaved || new Map()).entries()) { restore.push([o, o.material]); o.material = m; }
    try {
      this.scene.updateMatrixWorld(true);
      const out = new THREE.Group(); out.name = (this.world && this.world.title) || 'x3d-scene';
      this.root.traverse((o) => {
        if (o === this.root || !(o.isMesh || o.isLine || o.isPoints) || isAid(o)) return;
        if (o.userData && (o.userData.isGaussianSplat || o.userData.wide || o.userData.hatchOf)) return;
        let vis = true; for (let p = o; p; p = p.parent) if (!p.visible) { vis = false; break; }
        if (!vis || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
        const c = o.clone(false); c.matrixAutoUpdate = false; c.matrix.copy(o.matrixWorld); c.matrix.decompose(c.position, c.quaternion, c.scale); c.matrixAutoUpdate = true;
        if (o.material && !Array.isArray(o.material) && (o.material.isShaderMaterial || o.material.isRawShaderMaterial)) c.material = new THREE.MeshStandardMaterial({ color: 0xcccccc });
        c.name = o.name || (o.userData && o.userData.shape && o.userData.shape.def) || o.type;
        out.add(c);
      });
      return out;
    } finally {
      for (const [o, m] of restore) o.material = m;
    }
  };
  Body.prototype.exportAs = async function (format) {
    const root = this.exportableRoot();
    const f = String(format).toLowerCase();
    if (f === 'glb' || f === 'gltf') {
      if (!JSM.GLTFExporter) throw new Error('GLTFExporter not loaded');
      const res = await new JSM.GLTFExporter().parseAsync(root, { binary: f === 'glb', onlyVisible: true, maxTextureSize: 4096 });
      return f === 'glb' ? new Blob([res], { type: 'model/gltf-binary' }) : new Blob([JSON.stringify(res, null, 1)], { type: 'model/gltf+json' });
    }
    if (f === 'obj') return new Blob([new JSM.OBJExporter().parse(root)], { type: 'text/plain' });
    if (f === 'stl') return new Blob([new JSM.STLExporter().parse(root, { binary: true })], { type: 'model/stl' });
    if (f === 'ply') {
      const data = await new Promise((res) => new JSM.PLYExporter().parse(root, res, { binary: true }));
      return new Blob([data], { type: 'application/octet-stream' });
    }
    if (f === 'usdz') {
      // USDZExporter wants MeshStandardMaterial; Phong/Lambert/Basic are converted for the copy
      root.traverse((o) => {
        if (!o.isMesh) { if (o.parent && (o.isLine || o.isPoints)) o.visible = false; return; }
        const m = o.material; if (!m || m.isMeshStandardMaterial) return;
        o.material = new THREE.MeshStandardMaterial({ color: m.color ? m.color.clone() : new THREE.Color(1, 1, 1), map: m.map || null, emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0, 0, 0), roughness: 0.6, metalness: 0, transparent: !!m.transparent, opacity: m.opacity ?? 1, side: m.side });
      });
      const data = await new JSM.USDZExporter().parseAsync(root);
      return new Blob([data], { type: 'model/vnd.usdz+zip' });
    }
    throw new Error('unknown export format ' + format);
  };

  // ---------------------------------------------------------------------------
  // 8. WebXR
  // ---------------------------------------------------------------------------
  Body.prototype.xrSupport = async function () {
    const xr = typeof navigator !== 'undefined' && navigator.xr;
    if (!xr || !xr.isSessionSupported) return { vr: false, ar: false };
    const [vr, ar] = await Promise.all([xr.isSessionSupported('immersive-vr').catch(() => false), xr.isSessionSupported('immersive-ar').catch(() => false)]);
    return { vr, ar };
  };
  Body.prototype.enterXR = async function (mode = 'immersive-vr') {
    if (!navigator.xr) throw new Error('WebXR is not available in this browser');
    if (this._ptActive) this.setPathTracer(false);
    const r = this.renderer;
    const session = await navigator.xr.requestSession(mode, { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking', 'layers'] });
    r.xr.enabled = true;
    r.xr.setReferenceSpaceType('local-floor');
    // The bound viewpoint is the XR origin: the camera sits in a rig placed at the viewpoint's position and heading (yaw only, so the floor stays level).
    const p = this.pose, q = new THREE.Quaternion(p.q[0], p.q[1], p.q[2], p.q[3]);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q); const yaw = Math.atan2(-fwd.x, -fwd.z);
    const rig = new THREE.Group(); rig.name = '__xr-rig'; rig.userData.aid = true;
    rig.position.set(p.pos[0], p.pos[1] - 1.6, p.pos[2]); rig.rotation.set(0, yaw, 0);
    this.scene.add(rig);
    this._xrCamParent = this.cam.parent; rig.add(this.cam);
    this._xrRig = rig; this._xrActive = true;
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
    await r.xr.setSession(session);
    r.setAnimationLoop(() => { this._inXRFrame = true; try { this.frame(); } finally { this._inXRFrame = false; } });
    session.addEventListener('end', () => this.endXR(true));
    return session;
  };
  Body.prototype.endXR = function (fromEvent) {
    if (!this._xrActive) return;
    const r = this.renderer;
    this._xrActive = false;
    if (r) {
      r.setAnimationLoop(null);
      if (!fromEvent && r.xr.getSession()) r.xr.getSession().end().catch(() => {});
      r.xr.enabled = false;
    }
    if (this._xrRig) { (this._xrCamParent || this.scene).add(this.cam); this._xrRig.removeFromParent(); this._xrRig = null; }
    this.applyCamera();
    if (!this._disposed) { const loop = () => { this.frame(); this._raf = requestAnimationFrame(loop); }; loop(); }
  };
  // In XR the composer cannot draw per-eye: the renderer draws straight.
  const renderAll1 = Body.prototype.renderAll;
  Body.prototype.renderAll = function () {
    if (this._xrActive && this.renderer && !this._ptActive) { this.renderer.render(this.scene, this.cam); return; }
    renderAll1.call(this);
  };

  // ---------------------------------------------------------------------------
  // 9. Cinematic tour: visit every viewpoint in turn, dwelling `dwell` seconds on each.
  // ---------------------------------------------------------------------------
  Body.prototype.startTour = function (viewpoints, dwell = 3.5) {
    this.stopTour();
    const list = (viewpoints || []).filter(Boolean);
    if (list.length < 2) return false;
    let i = Math.max(0, list.indexOf(this.bound));
    const step = () => { i = (i + 1) % list.length; this.bindViewpoint(list[i], true); this._tourTimer = setTimeout(step, dwell * 1000); };
    this._tourTimer = setTimeout(step, 400);
    return true;
  };
  Body.prototype.stopTour = function () { if (this._tourTimer) { clearTimeout(this._tourTimer); this._tourTimer = 0; return true; } return false; };
  Body.prototype.touring = function () { return !!this._tourTimer; };

  // 10. Bind stacks (19775-1 7.2.2) are the engine's own since x3d.loom took them over (nodes/Bind.js and Body.bindViewpoint).
  Body.prototype.viewpointStack = function () { return this._vpWorld === this.world && this.vpStack ? this.vpStack.slice() : []; };

  // ---------------------------------------------------------------------------
  // 11. IndexedFaceSet faces. The stock reader fan-triangulates every face and takes its flat normal from the first
  //     three corners. A concave face (convex FALSE, or a face that simply is concave) came out with triangles outside
  //     the polygon, and a face whose first three corners are in a line got a zero normal. Here each face of 4 or
  //     more corners gets its Newell normal (exact for any planar polygon, the best fit otherwise); a concave one is
  //     ear-clipped in its own plane (three.js ShapeUtils). Corner order, vertex count and triangle count stay the same,
  //     so creaseAngle, Normal and colour handling (BR.ifsExtras) and HAnim skinning read the data as before.
  // ---------------------------------------------------------------------------
  const gd0 = Body.prototype.geometryData;
  const fixFaces = (g, d) => {
    const ci = g.f.coordIndex, pos = d.pos, idx = d.idx, nrm = d.nrm;
    if (!ci || !pos || !idx || !nrm) return;
    const flip = g.f.ccw === false;
    let corners = 0;
    for (let i = 0, k = 0; i <= ci.length; i++) { if (i === ci.length || ci[i] < 0) { if (k >= 3) corners += k; k = 0; } else k++; }
    if (corners * 3 !== pos.length) return;    // not the layout this code knows: leave it
    let base = 0, tri = 0, fixed = 0;
    const P = (c, j) => pos[(base + c) * 3 + j];
    for (let i = 0, k = 0; i <= ci.length; i++) {
      if (!(i === ci.length || ci[i] < 0)) { k++; continue; }
      if (k >= 3) {
        if (k >= 4) {
          let nx = 0, ny = 0, nz = 0;
          for (let c = 0; c < k; c++) {
            const e = (c + 1) % k;
            nx += (P(c, 1) - P(e, 1)) * (P(c, 2) + P(e, 2));
            ny += (P(c, 2) - P(e, 2)) * (P(c, 0) + P(e, 0));
            nz += (P(c, 0) - P(e, 0)) * (P(c, 1) + P(e, 1));
          }
          const l = Math.hypot(nx, ny, nz);
          if (l > 1e-20) {
            nx /= l; ny /= l; nz /= l;
            const sx = flip ? -nx : nx, sy = flip ? -ny : ny, sz = flip ? -nz : nz;
            for (let c = 0; c < k; c++) { nrm[(base + c) * 3] = sx; nrm[(base + c) * 3 + 1] = sy; nrm[(base + c) * 3 + 2] = sz; }
            // concave: some corner turns the other way round the normal
            let concave = false;
            for (let c = 0; c < k && !concave; c++) {
              const a = (c + k - 1) % k, b = (c + 1) % k;
              const ux = P(c, 0) - P(a, 0), uy = P(c, 1) - P(a, 1), uz = P(c, 2) - P(a, 2);
              const vx = P(b, 0) - P(c, 0), vy = P(b, 1) - P(c, 1), vz = P(b, 2) - P(c, 2);
              const t = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
              if (t < -1e-12 * (Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz) + 1e-30)) concave = true;
            }
            if (concave) {
              // project onto the plane: drop the largest normal component
              const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
              const [p, q] = az >= ax && az >= ay ? [0, 1] : ax >= ay ? [1, 2] : [2, 0];
              const contour = [];
              for (let c = 0; c < k; c++) contour.push(new THREE.Vector2(P(c, p), P(c, q)));
              let tris = null;
              try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { tris = null; }
              if (tris && tris.length === k - 2) {
                for (let t = 0; t < tris.length; t++) {
                  let [a, b, c] = tris[t];
                  // wind each triangle with the face normal (or against it for ccw FALSE)
                  const ux = P(b, 0) - P(a, 0), uy = P(b, 1) - P(a, 1), uz = P(b, 2) - P(a, 2);
                  const vx = P(c, 0) - P(a, 0), vy = P(c, 1) - P(a, 1), vz = P(c, 2) - P(a, 2);
                  const dot = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
                  if ((dot < 0) !== flip) { const s0 = b; b = c; c = s0; }
                  idx[(tri + t) * 3] = base + a; idx[(tri + t) * 3 + 1] = base + b; idx[(tri + t) * 3 + 2] = base + c;
                }
                fixed++;
              }
            }
          }
        }
        base += k; tri += k - 2;
      }
      k = 0;
    }
    if (fixed) d.concaveFaces = fixed;
  };
  Body.prototype.geometryData = function (g) {
    const d = gd0.call(this, g);
    if (d && g && g.type === 'IndexedFaceSet' && !d._facesChecked) {
      try { fixFaces(g, d); } catch (e) { console.warn('[x3d.threejs] IndexedFaceSet face check', e); }
      d._facesChecked = true;
    }
    return d;
  };

  // ---------------------------------------------------------------------------
  // 12. Pause: a paused body draws nothing and runs no events (an embedded viewer that is scrolled out of view, or a
  //     hidden tab). TimeSensors run on the wall clock, so a looping animation carries on from "now" when it resumes.
  // ---------------------------------------------------------------------------
  const framePause = Body.prototype.frame;
  Body.prototype.frame = function () { if (this._paused) return; return framePause.call(this); };
  Body.prototype.setPaused = function (on) { this._paused = !!on; return this._paused; };
  Body.prototype.isPaused = function () { return !!this._paused; };

  // ---------------------------------------------------------------------------
  // 13. Laws of the standard that this engine broke (see the header)
  // ---------------------------------------------------------------------------
  // a. three.js lights every mesh with every light. While the scene has a lamp with global FALSE, each lit material gets one
  //    bit per light, and each mesh sets the bits of the lights that reach it. A scene without such a lamp is left alone.
  const KIND = [['isPointLight', 'x3dLampP', 'getPointLightInfo( pointLight, geometryPosition, directLight );'], ['isSpotLight', 'x3dLampS', 'getSpotLightInfo( spotLight, geometryPosition, directLight );'],
    ['isDirectionalLight', 'x3dLampD', 'getDirectionalLightInfo( directionalLight, directLight );']];
  const LAMPS = { x3dLampP: { value: -1 }, x3dLampS: { value: -1 }, x3dLampD: { value: -1 } };
  const isLit = (m) => m && (m.isMeshStandardMaterial || m.isMeshPhongMaterial || m.isMeshLambertMaterial || m.isMeshToonMaterial);
  const patchLamps = (sh) => {
    Object.assign(sh.uniforms, LAMPS);
    let begin = THREE.ShaderChunk.lights_fragment_begin;
    for (const [, name, call] of KIND) begin = begin.replace(call, `${call}\n\t\tif ( ( ( ${name} >> UNROLLED_LOOP_INDEX ) & 1 ) == 0 ) { directLight.color = vec3( 0.0 ); directLight.visible = false; }`);
    sh.fragmentShader = 'uniform int x3dLampP; uniform int x3dLampS; uniform int x3dLampD;\n' + sh.fragmentShader.replace('#include <lights_fragment_begin>', begin);
  };
  let lastDrawn = null;
  const lampHook = (o) => {
    const prev = o.onBeforeRender;
    o.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
      const bits = this.userData.x3dLamps;
      if (bits && isLit(material)) {
        KIND.forEach(([, name], i) => { LAMPS[name].value = bits[i]; });
        if (lastDrawn === material) {   // three.js uploads uniforms when the material changes, not when only the mesh does
          const p = renderer.properties.get(material).currentProgram, u = p && p.getUniforms().map, gl = renderer.getContext();
          if (u) for (const [, name] of KIND) if (u[name]) u[name].setValue(gl, LAMPS[name].value);
        }
      }
      lastDrawn = material;
      if (prev) prev.call(this, renderer, scene, camera, geometry, material, group);
    };
  };
  const scopeLamps = (body) => {
    const scoped = (body.lights || []).some((l) => l.parent && l.visible && l.userData.node && l.userData.node.f.global === false);
    if (!scoped && !body._lampScope) return;
    body._lampScope = scoped; lastDrawn = null;
    // the order in which three.js numbers its lights: as they stand in the tree, those that cast shadows or carry a map first
    const lamps = KIND.map(([is]) => { const l = []; body.scene.traverseVisible((o) => { if (o[is]) l.push(o); }); return l.sort((a, b) => (b.castShadow ? 2 : 0) - (a.castShadow ? 2 : 0) + (b.map ? 1 : 0) - (a.map ? 1 : 0)); });
    const inside = (o, group) => { for (let a = o; a; a = a.parent) if (a === group) return true; return false; };
    body.scene.traverse((o) => {
      if (!o.material || !(o.isMesh || o.isLine || o.isPoints)) return;
      if (!o.userData.x3dLampHook) { o.userData.x3dLampHook = true; lampHook(o); }
      o.userData.x3dLamps = lamps.map((list) => { let bits = -1; list.slice(0, 32).forEach((l, i) => { const n = l.userData.node; if (scoped && n && n.f.global === false && !inside(o, l.parent)) bits &= ~(1 << i); }); return bits; });
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (isLit(m) && !(m.userData.keys || []).includes('lamps')) { body.patchMaterial(m, 'lamps', patchLamps); m.needsUpdate = true; }
    });
  };
  const frameLamps = Body.prototype.frame;
  Body.prototype.frame = function () { if (!this._disposed && !this._paused && this.scene) scopeLamps(this); return frameLamps.call(this); };

  // b. Group 0 of a CylinderGeometry is its side: cut it from the index, the caps stay as they are.
  const cylinder = Body.prototype.threeGeometry0;
  Body.prototype.threeGeometry0 = function (g) {
    const geo = cylinder.call(this, g);
    if (g.type !== 'Cylinder' || g.f.side !== false || !geo || !geo.index) return geo;
    const keep = [], groups = [];
    for (const gr of geo.groups) if (gr.materialIndex !== 0) { groups.push([keep.length, gr.count, gr.materialIndex]); for (let i = gr.start; i < gr.start + gr.count; i++) keep.push(geo.index.getX(i)); }
    geo.setIndex(keep); geo.clearGroups(); for (const gr of groups) geo.addGroup(...gr);
    return geo;
  };

  // ---------------------------------------------------------------------------
  // 14. UNIT category='angle' (19775-1 4.3.6): the file is read with its angles in radians
  // ---------------------------------------------------------------------------
  {
    const ANGLES = new Set(['creaseAngle', 'beamWidth', 'cutOffAngle', 'startAngle', 'endAngle', 'minAngle', 'maxAngle', 'axis1Angle', 'axis2Angle', 'axis3Angle', 'diskAngle', 'skyAngle', 'groundAngle', 'coneInnerAngle', 'coneOuterAngle']);
    const kind = (node, field) => {   // 'all' numbers are angles, every 'fourth' one is, or none
      const d = R.DEFS[node] && R.DEFS[node][field], t = d && d[0];
      if (t === 'SFRotation' || t === 'MFRotation') return 'fourth';
      if (ANGLES.has(field) || (field === 'fieldOfView' && !/^Ortho|^TextureProjectorParallel$/.test(node)) || (field === 'rotation' && node === 'TextureTransform')
        || (field === 'offset' && node === 'CylinderSensor') || (field === 'angle' && node === 'ConeEmitter')) return 'all';
      return null;
    };
    const toRadians = (text) => {
      if (typeof text !== 'string' || !/<unit\b/.test(text)) return text;
      const doc = new DOMParser().parseFromString(text, 'application/xml'); if (doc.getElementsByTagName('parsererror').length) return text;
      const unit = [...doc.getElementsByTagName('unit')].find((u) => u.getAttribute('category') === 'angle'), k = unit ? Number(unit.getAttribute('conversionFactor')) : 1;
      if (!(k > 0) || k === 1) return text;
      const scale = (e, name, how) => {
        const v = e.getAttribute(name); if (!how || !v || !v.trim()) return;
        e.setAttribute(name, v.trim().split(/[\s,]+/).map((x, i) => (how === 'all' || i % 4 === 3 ? String(Number(x) * k) : x)).join(' '));
      };
      const rotations = new Set();   // "prototype field" pairs that hold rotations
      for (const p of doc.querySelectorAll('ProtoDeclare > ProtoInterface > field, ExternProtoDeclare > field')) {
        if (!/^[SM]FRotation$/.test(p.getAttribute('type'))) continue;
        const proto = p.closest('ProtoDeclare, ExternProtoDeclare'); rotations.add(proto.getAttribute('name') + ' ' + p.getAttribute('name')); scale(p, 'value', 'fourth');
      }
      for (const v of doc.getElementsByTagName('fieldValue')) if (v.parentElement && rotations.has(v.parentElement.getAttribute('name') + ' ' + v.getAttribute('name'))) scale(v, 'value', 'fourth');
      for (const e of doc.getElementsByTagName('*')) if (R.DEFS[e.nodeName]) for (const a of [...e.attributes]) scale(e, a.name, kind(e.nodeName, a.name));
      unit.setAttribute('conversionFactor', '1');
      return new XMLSerializer().serializeToString(doc);
    };
    const parse = R.parseX3D;
    R.parseX3D = Object.assign(function (text) { return parse.call(this, toRadians(text)); }, parse);
  }
})(typeof window !== 'undefined' ? window : globalThis);
