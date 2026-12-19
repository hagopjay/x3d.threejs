import { classicVrmlToXml } from './vrml';
import { expandExternProtos } from './externproto';
import { ensureEngineLoaded, getEngineGlobals } from './engineLoader';
import { AssetBundle } from './assets';
import {
  decodeText,
  fmtBytes,
  guardXml,
  gunzipLimited,
  importModelAsX3D,
  InputError,
  LIMITS,
  MODEL_KINDS,
  sniffKind,
  x3dJsonToXml,
  type InputKind,
} from './formats';
import type {
  FidelityReport,
  NavMode,
  RenderBackend,
  SceneTelemetry,
  StudioPreferences,
  ThreeAccoutrements,
  ViewpointInfo,
  X3DNodeRecord,
  X3DWorld,
} from './types';

export interface LoadResult {
  world: X3DWorld;
  sourceXml: string;
  title: string;
  viewpoints: ViewpointInfo[];
  warnings: string[];
  /** Script nodes left switched off because the source is not trusted. */
  scriptsBlocked: number;
  /** What the source was before it became X3D (a glTF, an X3D JSON file ...). */
  importedFrom?: InputKind;
  fidelity?: FidelityReport | null;
}

export interface SourceDescriptor {
  name: string;
  /** X3D XML text, ready to parse. */
  xml?: string;
  /** Raw bytes of any supported format. */
  bytes?: Uint8Array;
  /** Where relative URLs in the file resolve (a web URL, or the bundle's pseudo origin). */
  baseUrl?: string;
  bundle?: AssetBundle | null;
  /** Shipped samples and the user's own explicit "Run scripts" are trusted. */
  trusted?: boolean;
  sampleId?: string;
}

export interface RuntimeCallbacks {
  onViewpointChange?: () => void;
  onNodePicked?: (node: X3DNodeRecord) => void;
  onNote?: (msg: string) => void;
  onFrameError?: (err: unknown, count: number) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

const VIEWPOINT_TYPES = new Set(['Viewpoint', 'OrthoViewpoint', 'GeoViewpoint']);

export class X3DThreeStudioRuntime {
  public body: any = null;
  public world: X3DWorld | null = null;
  public sourceXml = '';
  public sourceName = 'First Light';
  public dirty = false;
  public current: SourceDescriptor | null = null;
  private host: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private prefs: StudioPreferences | null = null;
  private acc: ThreeAccoutrements | null = null;
  private renderBackend: RenderBackend = 'raster';
  private callbacks: RuntimeCallbacks = {};
  private timeSensorEnabledCache = new Map<number, boolean>();
  private notesList: string[] = [];
  private bundle: AssetBundle | null = null;
  private statsCache: { key: string; meshes: number; triangles: number; splats: number } | null = null;
  private selected: X3DNodeRecord | null = null;
  private loadSeq = 0;

  /** Creates the canvas inside `host`. The runtime owns the canvas: dispose() removes it with every listener the engine put on it. */
  public async init(host: HTMLElement, prefs: StudioPreferences, acc: ThreeAccoutrements, callbacks?: RuntimeCallbacks): Promise<void> {
    this.host = host;
    this.prefs = prefs;
    this.acc = acc;
    if (callbacks) this.callbacks = callbacks;
    await ensureEngineLoaded();
    await this.createBody();
  }

  private async createBody(): Promise<void> {
    const { Body, X3DSAI } = getEngineGlobals();
    this.disposeBody();
    const canvas = document.createElement('canvas');
    canvas.className = 'render-canvas';
    canvas.setAttribute('aria-label', 'X3D scene');
    canvas.tabIndex = 0;
    this.host!.appendChild(canvas);
    this.canvas = canvas;
    const probe = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!probe) {
      canvas.remove();
      throw new InputError('WebGL2 is not available in this browser, so the scene cannot be drawn.', 'Enable hardware acceleration, or try a current Chrome, Edge, Firefox or Safari.');
    }
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.callbacks.onContextLost?.();
    }, false);
    canvas.addEventListener('webglcontextrestored', () => {
      // three.js re-uploads most state, but render targets, PMREM and the path tracer do not survive: rebuild the body and reload the scene.
      void this.recover();
    }, false);
    const body = new Body(canvas, {
      tone: this.acc?.tone,
      onViewpointBind: () => this.callbacks.onViewpointChange?.(),
      onCanvasPickNode: (node: X3DNodeRecord) => this.callbacks.onNodePicked?.(node),
      onNote: (msg: string) => {
        if (!this.notesList.includes(msg)) this.notesList.push(msg);
        this.callbacks.onNote?.(msg);
      },
      onFrameError: (e: unknown, n: number) => this.callbacks.onFrameError?.(e, n),
      onAnchor: (a: { url: string }) => this.callbacks.onNote?.('Anchor link: ' + a.url),
    });
    await body.init();
    body.bvhOn = this.prefs?.bvhPicking ?? true;
    body.camPrefs = Object.assign({}, this.prefs?.camera);
    body._flyKeys = new Set<string>();
    X3DSAI.setBody(body);
    this.body = body;
  }

  private async recover(): Promise<void> {
    const cur = this.current;
    try {
      await this.createBody();
      if (cur) await this.open({ ...cur, bundle: this.bundle });
      this.callbacks.onContextRestored?.();
    } catch (e) {
      this.callbacks.onNote?.('Could not recover from the lost WebGL context: ' + String((e as Error)?.message || e));
    }
  }

  public disposeBody(): void {
    if (this.body) {
      try { this.releaseWorld(); } catch { /* ignore */ }
      try { this.body.dispose(); } catch { /* ignore */ }
      this.body = null;
    }
    if (this.canvas) { this.canvas.remove(); this.canvas = null; }
  }

  public dispose(): void {
    this.disposeBody();
    this.bundle?.dispose();
    this.bundle = null;
  }

  get canvasEl(): HTMLCanvasElement | null { return this.canvas; }

  public applyPreferences(prefs: StudioPreferences): void {
    this.prefs = prefs;
    if (!this.body) return;
    this.body.bvhOn = prefs.bvhPicking;
    this.body.camPrefs = Object.assign({}, prefs.camera);
    if (this.body._pt && this.body._ptActive) {
      this.body.configurePathTracer?.({ bounces: prefs.ptBounces, samples: prefs.ptTargetSamples, tiles: prefs.ptTiles });
      this.body.resetPathTracerSamples?.();
    }
    if (this.acc) this.applyAccoutrements(this.acc);
  }

  public applyAccoutrements(acc: ThreeAccoutrements): void {
    this.acc = acc;
    if (!this.body || !this.body.applyAccoutrements) return;
    this.body.applyAccoutrements(Object.assign({}, acc, { hardwareScale: this.prefs?.hardwareScale ?? 1 }));
    this.refreshOutline();
  }

  public setRenderBackend(mode: RenderBackend): void {
    this.renderBackend = mode;
    if (!this.body || !this.body.setPathTracer) return;
    if (mode === 'pathtrace') {
      this.body.setPathTracer(true, {
        bounces: this.prefs?.ptBounces ?? 5,
        samples: this.prefs?.ptTargetSamples ?? 128,
        tiles: this.prefs?.ptTiles ?? 2,
      });
    } else {
      this.body.setPathTracer(false);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Loading
  // ------------------------------------------------------------------------------------------

  /** Any supported source -> X3D XML (models and X3D JSON are converted on the way). */
  public async toXml(src: SourceDescriptor): Promise<{ xml: string; kind: InputKind; losses: string[] }> {
    if (src.xml !== undefined) return { xml: src.xml, kind: 'x3d', losses: [] };
    let bytes = src.bytes;
    if (!bytes) throw new InputError('Nothing to open.');
    if (bytes.length > LIMITS.maxInputBytes) throw new InputError(`The file is ${fmtBytes(bytes.length)}; the limit is ${fmtBytes(LIMITS.maxInputBytes)}.`);
    let kind = sniffKind(src.name, bytes.subarray(0, 4096));
    if (kind === 'x3dz') {
      bytes = await gunzipLimited(bytes);
      kind = sniffKind(src.name.replace(/\.(x3dz|gz)$/i, '.x3d'), bytes.subarray(0, 4096));
      if (kind === 'x3dz') throw new InputError('The file is gzip inside gzip; not opened.');
    }
    switch (kind) {
      case 'x3d': return { xml: decodeText(bytes), kind, losses: [] };
      case 'x3dj': return { xml: x3dJsonToXml(decodeText(bytes)), kind, losses: [] };
      case 'vrml': {
        if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await gunzipLimited(bytes);
        const { CAT } = getEngineGlobals();
        try {
          return { xml: classicVrmlToXml(decodeText(bytes), CAT), kind, losses: [] };
        } catch (e: any) {
          throw new InputError(String(e?.message || e), 'The ClassicVRML reader follows ISO/IEC 19776-2 and VRML97; check the line named, or convert the file to .x3d with X3D-Edit.');
        }
      }
      case 'zip': {
        const bundle = await AssetBundle.fromZip(bytes);
        const main = bundle.pickMain();
        if (!main) { bundle.dispose(); throw new InputError('The .zip holds no X3D, glTF, OBJ, STL, PLY, FBX or 3MF file.'); }
        src.bundle?.dispose();
        src.bundle = bundle;
        src.baseUrl = bundle.origin + main.path;
        src.name = main.path.split('/').pop() || main.path;
        return this.toXml({ ...src, bytes: await bundle.bytesOf(main.path) });
      }
      default:
        if (MODEL_KINDS.includes(kind)) {
          const resolve = src.bundle ? src.bundle.resolver(src.baseUrl?.replace(src.bundle.origin, '') || src.name) : (u: string) => (src.baseUrl ? new URL(u, src.baseUrl).href : u);
          const res = await importModelAsX3D(kind, bytes, src.name, resolve);
          return { xml: res.xml, kind, losses: res.losses };
        }
        throw new InputError(`"${src.name}" is not a format x3d.threejs reads.`, 'Open .x3d, .x3dz, .x3dj/.json (X3D JSON), .gltf/.glb, .obj, .stl, .ply, .fbx, .3mf, .usdz or a .zip of them.');
    }
  }

  /** Open any source. Throws InputError with a readable message on failure; the previous scene stays up if parsing fails. */
  public async open(src: SourceDescriptor): Promise<LoadResult> {
    if (!this.body) throw new Error('Runtime not initialized');
    const seq = ++this.loadSeq;
    const conv = await this.toXml(src);
    if (seq !== this.loadSeq) throw new InputError('superseded by a newer load');
    let protoNotes: string[] = [];
    if (conv.xml.includes('<ExternProtoDeclare')) {
      const { CAT } = getEngineGlobals();
      const base = src.baseUrl || (src.bundle ? src.bundle.origin + src.name : window.location.href);
      const resolve = src.bundle ? src.bundle.resolver(base.startsWith(src.bundle.origin) ? base.slice(src.bundle.origin.length) : src.name) : (u: string, b?: string) => new URL(u, b || base).href;
      const ex = await expandExternProtos(conv.xml, base, resolve, fetchSceneText, CAT);
      conv.xml = ex.xml;
      protoNotes = ex.notes;
      if (seq !== this.loadSeq) throw new InputError('superseded by a newer load');
    }
    const res = this.loadXml(conv.xml, src.name, {
      trusted: !!src.trusted,
      baseUrl: src.baseUrl,
      bundle: src.bundle || null,
    });
    if (protoNotes.length) res.warnings = [...protoNotes, ...res.warnings];
    this.current = { name: src.name, xml: conv.xml, baseUrl: src.baseUrl, trusted: src.trusted, sampleId: src.sampleId };
    if (conv.kind !== 'x3d') {
      res.importedFrom = conv.kind;
      res.warnings = [...conv.losses.map((l) => 'import: ' + l), ...res.warnings];
      this.fitScene([0.45, -0.35, -0.82]);
    }
    return res;
  }

  public loadXml(xml: string, name: string, opts: { trusted?: boolean; baseUrl?: string; bundle?: AssetBundle | null } = {}): LoadResult {
    const { R, BR } = getEngineGlobals();
    if (!this.body) throw new Error('Runtime not initialized');
    guardXml(xml);
    // Scripts are compiled at parse time, so the switch is set before parsing.
    BR.allowScripts = !!opts.trusted;
    R.bridge.allowScripts = !!opts.trusted;
    let world: X3DWorld;
    try {
      world = R.parseX3D(xml);
    } catch (e: any) {
      throw new InputError(String(e?.message || e).replace(/^Error:\s*/, ''), 'Check the file in the XML source view (Ctrl+U) or validate it with x3d_mcp.');
    }
    if (this.renderBackend === 'pathtrace') {
      this.renderBackend = 'raster';
      this.body.setPathTracer?.(false);
    }
    this.body.stopTour?.();
    const previousWorld = this.world;
    const previousBundle = this.bundle;
    this.notesList = [];
    this.selected = null;
    this.statsCache = null;
    this.world = world;
    this.sourceXml = xml;
    this.sourceName = name;
    this.dirty = false;
    this.bundle = opts.bundle || null;

    this.timeSensorEnabledCache.clear();
    this.body.timeSensors = world.nodes.filter((n) => n.type === 'TimeSensor');
    for (const ts of this.body.timeSensors) this.timeSensorEnabledCache.set(ts.id, ts.f.enabled !== false);

    const baseUrl = opts.baseUrl || window.location.href;
    const resolve = this.bundle
      ? this.bundle.resolver(baseUrl.startsWith(this.bundle.origin) ? baseUrl.slice(this.bundle.origin.length) : name)
      : (u: string, base?: string) => { try { return new URL(u, base || baseUrl).href; } catch { return u; } };
    BR.body = this.body;
    this.body.started = false;
    this.body.setWorld(world, this.bundle ? this.bundle.origin + (baseUrl.startsWith(this.bundle.origin) ? baseUrl.slice(this.bundle.origin.length) : name) : baseUrl, resolve);

    // The old world's event graph, tickers and sounds are released only after the new one is live (disposeWorld refuses the active world).
    if (previousWorld && previousWorld !== world) {
      try { BR.disposeWorld(previousWorld); } catch (e) { console.warn('[x3d.threejs] world cleanup', e); }
    }
    if (previousBundle && previousBundle !== this.bundle) previousBundle.dispose();

    if (!this.body.bound) {
      const firstVp = world.nodes.find((n) => VIEWPOINT_TYPES.has(n.type));
      if (firstVp) {
        this.body.bindViewpoint(firstVp, true);
      } else {
        this.body.pose = { pos: [0, 2, 10], q: [0, 0, 0, 1], center: [0, 0, 0], fov: 0.7854 };
        this.body.started = true;
        this.body.fitScene([0.35, -0.35, -0.86]);
      }
    }
    if (this.acc) this.applyAccoutrements(this.acc);

    const scriptsBlocked = opts.trusted ? 0 : world.nodes.filter((n) => n.type === 'Script').length;
    const wi = world.nodes.find((n) => n.type === 'WorldInfo');
    const title = (wi && wi.f.title) || name;
    return {
      world,
      sourceXml: xml,
      title,
      viewpoints: this.getViewpoints(),
      warnings: [...(world.warnings || []), ...this.notesList],
      scriptsBlocked,
      fidelity: (world as any).fidelity || null,
    };
  }

  private releaseWorld(): void {
    const { BR } = getEngineGlobals();
    const w = this.world;
    if (!w || !this.body) return;
    try { this.body.clearWorld(); } catch { /* ignore */ }
    this.body.world = null;
    try { BR.disposeWorld(w); } catch { /* ignore */ }
    this.world = null;
  }

  /** Fetch a scene by URL (CORS permitting). Relative URLs inside it resolve against it. */
  public async fetchSource(url: string): Promise<SourceDescriptor> {
    let abs: URL;
    try { abs = new URL(url, window.location.href); } catch { throw new InputError('Not a URL: ' + url); }
    if (!/^https?:$|^blob:$|^data:$/.test(abs.protocol)) throw new InputError('Only http(s), blob and data URLs can be opened.');
    let res: Response;
    try {
      res = await fetch(abs.href, { mode: 'cors', credentials: 'omit' });
    } catch (e: any) {
      throw new InputError(`Could not fetch ${abs.href}: ${e?.message || e}`, 'The server must allow cross-origin requests (CORS), or download the file and drop it here.');
    }
    if (!res.ok) throw new InputError(`${abs.href} answered ${res.status} ${res.statusText}`);
    const len = Number(res.headers.get('content-length') || 0);
    if (len > LIMITS.maxInputBytes) throw new InputError(`The file is ${fmtBytes(len)}; the limit is ${fmtBytes(LIMITS.maxInputBytes)}.`);
    // read in chunks and stop at the limit: Content-Length can be missing or wrong
    const bytes = await readLimited(res, LIMITS.maxInputBytes);
    const name = decodeURIComponent(abs.pathname.split('/').pop() || 'scene.x3d');
    // A fetched URL is never trusted, same origin included: a site (github.io hosts many projects on one origin) may
    // serve files other people wrote. Scripts in it stay off until the user presses "Run scripts".
    return { name, bytes, baseUrl: abs.href, trusted: false };
  }

  public async openFiles(files: Array<{ file: File; path?: string }>, trusted = false): Promise<LoadResult> {
    if (!files.length) throw new InputError('No file.');
    const total = files.reduce((a, f) => a + f.file.size, 0);
    if (total > LIMITS.maxInputBytes) throw new InputError(`The files add up to ${fmtBytes(total)}; the limit is ${fmtBytes(LIMITS.maxInputBytes)}.`);
    if (files.length === 1 && !/\.(gltf|obj)$/i.test(files[0].file.name)) {
      const f = files[0].file;
      return this.open({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), trusted });
    }
    const bundle = await AssetBundle.fromFiles(files);
    const main = bundle.pickMain();
    if (!main) { bundle.dispose(); throw new InputError('None of the dropped files is a scene or model x3d.threejs reads.'); }
    return this.open({ name: main.path.split('/').pop()!, bytes: await bundle.bytesOf(main.path), bundle, baseUrl: bundle.origin + main.path, trusted });
  }

  // ------------------------------------------------------------------------------------------
  // Export & capture
  // ------------------------------------------------------------------------------------------
  public exportX3D(mode: 'source' | 'ir' | 'walk' = 'ir'): { xml: string; version: string; nodeTypes: string[]; losses: string[] } {
    const { THREE, X3DWriter, X3DWalkThree } = getEngineGlobals();
    if (!this.world) return { xml: this.sourceXml, version: '4.1', nodeTypes: [], losses: [] };
    if (mode === 'source') return { xml: this.sourceXml, version: '', nodeTypes: [], losses: [] };
    if (mode === 'walk' && this.body?.scene && this.body?.root) {
      const walked = X3DWalkThree.walkThree({
        THREE,
        scene: this.body.scene,
        root: this.body.root,
        camera: this.body.cam,
        headlight: this.body.headlight,
        backdrop: this.body.bgGroup,
        convention: 'bridge',
      });
      const out = X3DWriter.write(walked.ir, { generator: 'x3d.threejs (walkThree)' });
      return { ...out, losses: [...(walked.losses || []), ...(out.losses || [])] };
    }
    return X3DWriter.write({ type: 'Scene', f: { children: this.world.children }, routes: this.world.routes }, { generator: 'x3d.threejs' });
  }

  /** Save: the original text while nothing was edited (lossless), the edited scene graph once it was. */
  public saveX3D(): { xml: string; losses: string[]; mode: 'source' | 'ir' } {
    if (!this.dirty) return { xml: this.sourceXml, losses: [], mode: 'source' };
    const out = this.exportX3D('ir');
    return { xml: out.xml, losses: out.losses, mode: 'ir' };
  }

  public async exportModel(format: 'glb' | 'gltf' | 'obj' | 'stl' | 'ply' | 'usdz'): Promise<Blob> {
    if (!this.body?.exportAs) throw new Error('Export is not available');
    return this.body.exportAs(format);
  }

  public async screenshot(scale = 1): Promise<Blob> {
    if (!this.body?.screenshot) throw new Error('Screenshot is not available');
    return this.body.screenshot(scale);
  }

  public startRecording(opts: { seconds?: number; turntable?: boolean } = {}): Promise<Blob> {
    return this.body.startRecording(opts);
  }

  public stopRecording(): Promise<Blob> | null { return this.body?.stopRecording() ?? null; }
  public isRecording(): boolean { return !!this.body?.isRecording?.(); }

  public async xrSupport(): Promise<{ vr: boolean; ar: boolean }> { return this.body?.xrSupport ? this.body.xrSupport() : { vr: false, ar: false }; }
  public async enterXR(mode: 'immersive-vr' | 'immersive-ar'): Promise<void> { await this.body.enterXR(mode); }

  public startTour(dwell = 3.5): boolean { return !!this.body?.startTour(this.getViewpoints().map((v) => v.node), dwell); }
  public stopTour(): boolean { return !!this.body?.stopTour(); }
  public touring(): boolean { return !!this.body?.touring?.(); }

  // ------------------------------------------------------------------------------------------
  // Viewpoints & navigation
  // ------------------------------------------------------------------------------------------
  public getViewpoints(): ViewpointInfo[] {
    if (!this.world) return [];
    const list: ViewpointInfo[] = [];
    const seen = new Set<X3DNodeRecord>();
    const walk = (arr: X3DNodeRecord[], groupName: string | undefined, depth: number) => {
      if (depth > 400) return;
      for (const n of arr) {
        if (!n || seen.has(n)) continue;
        if (VIEWPOINT_TYPES.has(n.type)) {
          seen.add(n);
          list.push({ node: n, label: n.f.description || n.def || `${n.type} #${n.id}`, kind: n.type as ViewpointInfo['kind'], groupName, isBound: this.body?.bound === n || !!n.f.isBound });
        } else if (n.type === 'ViewpointGroup') {
          if (n.f.displayed !== false) walk(n.f.children || [], n.f.description || n.def || 'Group', depth + 1);
        } else if (n.f && Array.isArray(n.f.children)) {
          walk(n.f.children, groupName, depth + 1);
        }
      }
    };
    walk(this.world.children, undefined, 0);
    for (const n of this.world.nodes) {
      if (VIEWPOINT_TYPES.has(n.type) && !seen.has(n)) {
        list.push({ node: n, label: n.f.description || n.def || `${n.type} #${n.id}`, kind: n.type as ViewpointInfo['kind'], isBound: this.body?.bound === n || !!n.f.isBound });
      }
    }
    return list;
  }

  public bindViewpoint(node: X3DNodeRecord): void { this.body?.bindViewpoint(node, true); }

  public cycleViewpoint(delta: number): ViewpointInfo | null {
    const vps = this.getViewpoints();
    if (!vps.length) return null;
    const idx = Math.max(0, vps.findIndex((v) => v.isBound));
    const next = vps[(idx + delta + vps.length) % vps.length];
    this.bindViewpoint(next.node);
    return next;
  }

  public captureCurrentViewpoint(label?: string): ViewpointInfo | null {
    const { R } = getEngineGlobals();
    if (!this.body || !this.world || !this.body.pose) return null;
    const p = this.body.pose;
    const aa = R.quat.toAxisAngle(p.q || [0, 0, 0, 1]);
    const vps = this.getViewpoints();
    const desc = label || `Captured View ${vps.length + 1}`;
    let k = vps.length + 1;
    while (this.world.defs.has(`CapturedView_${k}`)) k++;
    const defName = `CapturedView_${k}`;
    const nextId = Math.max(1000, ...this.world.nodes.map((n) => n.id || 0)) + 1;
    const vpNode: X3DNodeRecord = {
      id: nextId,
      type: p.ortho ? 'OrthoViewpoint' : 'Viewpoint',
      def: defName,
      f: {
        description: desc,
        position: [+p.pos[0].toFixed(4), +p.pos[1].toFixed(4), +p.pos[2].toFixed(4)],
        orientation: aa.map((x: number) => +x.toFixed(5)),
        centerOfRotation: [+p.center[0].toFixed(4), +p.center[1].toFixed(4), +p.center[2].toFixed(4)],
        fieldOfView: p.ortho ? p.ortho.f.slice() : +Number(p.fov || 0.7854).toFixed(4),
        jump: true,
        isBound: false,
      },
    };
    this.world.children.unshift(vpNode);
    this.world.nodes.push(vpNode);
    this.world.defs.set(defName, vpNode);
    this.dirty = true;
    this.body.bindViewpoint(vpNode, true);
    return { node: vpNode, label: desc, kind: vpNode.type as ViewpointInfo['kind'], isBound: true };
  }

  public setNavMode(mode: NavMode): void {
    if (!this.body) return;
    this.body.navMode = mode;
    if (mode !== 'fly' && this.body._flyKeys) this.body._flyKeys.clear();
  }

  public setAutoOrbit(on: boolean): void { if (this.body) this.body.autoOrbit = on; }
  public setOrthoMode(on: boolean): void { this.body?.setOrthoMode?.(on); }
  public fitScene(dir?: [number, number, number]): void { this.body?.fitScene?.(dir); }

  // ------------------------------------------------------------------------------------------
  // Editing
  // ------------------------------------------------------------------------------------------
  public toggleNodeVisibility(node: X3DNodeRecord): void {
    if (!this.body) return;
    node.f.visible = node.f.visible === false;
    for (const o of this.body.objectsOfNode?.(node) || []) o.visible = node.f.visible;
    this.statsCache = null;
    this.dirty = true;
  }

  public selectNode(node: X3DNodeRecord | null, onGizmoSync?: (n: X3DNodeRecord) => void): void {
    this.selected = node;
    if (this.body?.attachGizmoToX3DNode) {
      this.body.attachGizmoToX3DNode(node, (n: X3DNodeRecord) => { this.dirty = true; onGizmoSync?.(n); });
    }
    this.refreshOutline();
  }

  private refreshOutline(): void {
    if (!this.body?.setOutlineTargets) return;
    this.body.setOutlineTargets(this.selected ? this.body.objectsOfNode(this.selected) : []);
  }

  public updateNodeField(node: X3DNodeRecord, fieldName: string, value: unknown): void {
    const { R } = getEngineGlobals();
    node.f[fieldName] = value;
    node.version = (node.version || 0) + 1;
    this.dirty = true;
    this.statsCache = null;
    try { R.receive(node, fieldName, value); } catch (e) { console.warn('[x3d.threejs] receive', e); }
    try { this.body?.changed(node, fieldName); } catch (e) { console.warn('[x3d.threejs] changed', e); }
  }

  public toggleTimeSensors(running: boolean): void {
    if (!this.body || !this.body.timeSensors) return;
    for (const ts of this.body.timeSensors) {
      if (!running) {
        if (!this.timeSensorEnabledCache.has(ts.id)) this.timeSensorEnabledCache.set(ts.id, ts.f.enabled !== false);
        ts.f.enabled = false;
      } else {
        ts.f.enabled = this.timeSensorEnabledCache.get(ts.id) ?? true;
      }
    }
  }

  public handleKeyDown(e: KeyboardEvent): void { this.body?._flyKeys?.add(e.code); }
  public handleKeyUp(e: KeyboardEvent): void { this.body?._flyKeys?.delete(e.code); }
  public clearKeys(): void { this.body?._flyKeys?.clear(); }

  // ------------------------------------------------------------------------------------------
  // Telemetry
  // ------------------------------------------------------------------------------------------
  private sceneStats(): { meshes: number; triangles: number; splats: number } {
    const b = this.body;
    const sc = b?.root;
    // Re-count only when the drawn tree changes size (a traversal of a big scene every 250 ms was the studio's main idle cost).
    let objs = 0;
    if (sc) objs = sc.children.length;
    const key = `${this.world ? this.world.nodes.length : 0}|${objs}|${b?.rec?.size || 0}|${b?._splatRecords?.length || 0}`;
    if (this.statsCache && this.statsCache.key === key) return this.statsCache;
    let triangles = 0, meshes = 0, splats = 0;
    if (sc) {
      sc.traverse((o: any) => {
        if (o.userData?.aid || o.userData?.sky || o.userData?.isGaussianSplat) return;
        let vis = true;
        for (let p = o; p; p = p.parent) if (!p.visible) { vis = false; break; }
        if (!vis) return;
        if (o.isMesh || o.isLine || o.isPoints) {
          meshes++;
          if (o.isMesh && o.geometry) {
            const g = o.geometry;
            triangles += g.index ? Math.floor(g.index.count / 3) : g.attributes?.position ? Math.floor(g.attributes.position.count / 3) : 0;
          }
        }
      });
    }
    for (const sr of b?._splatRecords || []) splats += sr.count || 0;
    this.statsCache = { key, meshes, triangles, splats };
    return this.statsCache;
  }

  public getTelemetry(): SceneTelemetry {
    const { CAT, BR } = getEngineGlobals();
    const b = this.body;
    const st = this.sceneStats();
    const p = b?.pose || { pos: [0, 0, 10], center: [0, 0, 0], fov: 0.7854, ortho: false };
    return {
      backend: b?._ptActive ? 'PathTracer' : 'WebGL2',
      gpuDescription: b?.adapterInfo?.renderer || 'Initializing...',
      fps: b?.fps ? Math.round(b.fps()) : 0,
      ptSamples: b?._pt?.samples ? Math.floor(b._pt.samples) : 0,
      ptTargetSamples: b?._ptTargetSamples || 128,
      meshes: st.meshes,
      triangles: st.triangles,
      splats: st.splats,
      nodeCount: this.world?.nodes.length || 0,
      routeCount: this.world?.routes.length || 0,
      camPos: [p.pos[0], p.pos[1], p.pos[2]],
      camCenter: [p.center[0], p.center[1], p.center[2]],
      camFov: p.fov || 0.7854,
      isOrtho: !!p.ortho,
      catalogueNodes: CAT ? Object.keys(CAT.nodes).length : 267,
      bridgedSpecs: BR?.specs ? BR.specs.size : 0,
      warnings: [...(this.world?.warnings || []), ...this.notesList],
      frameErrors: b?._frameErrors || 0,
      recording: !!b?.isRecording?.(),
      touring: !!b?.touring?.(),
      dirty: this.dirty,
    };
  }
}

/** Text of a scene file at a fetchable URL (gzip is unpacked); used for EXTERNPROTO files. */
async function fetchSceneText(url: string): Promise<string> {
  const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  let bytes: Uint8Array = await readLimited(r, 32e6);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await gunzipLimited(bytes);
  return decodeText(bytes);
}

/** The body of a response, read chunk by chunk; throws once more than `max` bytes have arrived. */
export async function readLimited(res: Response, max: number): Promise<Uint8Array> {
  if (!res.body) {
    const b = new Uint8Array(await res.arrayBuffer());
    if (b.length > max) throw new InputError(`The file is larger than ${fmtBytes(max)}; not opened.`);
    return b;
  }
  const reader = res.body.getReader(), parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) { await reader.cancel(); throw new InputError(`The file is larger than ${fmtBytes(max)}; not opened.`); }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
