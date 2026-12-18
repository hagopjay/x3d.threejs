import { ensureEngineLoaded, getEngineGlobals } from './engineLoader';
import type {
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
}

export class X3DThreeStudioRuntime {
  public body: any = null;
  public world: X3DWorld | null = null;
  public sourceXml = '';
  public sourceName = 'First Light';
  private canvas: HTMLCanvasElement | null = null;
  private prefs: StudioPreferences | null = null;
  private acc: ThreeAccoutrements | null = null;
  private renderBackend: RenderBackend = 'raster';
  private callbacks: {
    onViewpointChange?: () => void;
    onNodePicked?: (node: X3DNodeRecord) => void;
    onNote?: (msg: string) => void;
  } = {};
  private timeSensorEnabledCache = new Map<number, boolean>();
  private notesList: string[] = [];

  public async init(
    canvas: HTMLCanvasElement,
    prefs: StudioPreferences,
    acc: ThreeAccoutrements,
    callbacks?: {
      onViewpointChange?: () => void;
      onNodePicked?: (node: X3DNodeRecord) => void;
      onNote?: (msg: string) => void;
    },
  ): Promise<void> {
    this.canvas = canvas;
    this.prefs = prefs;
    this.acc = acc;
    if (callbacks) this.callbacks = callbacks;

    await ensureEngineLoaded();
    const { Body, X3DSAI } = getEngineGlobals();

    if (this.body) {
      this.disposeBody();
    }

    const body = new Body(canvas, {
      tone: acc.tone,
      onViewpointBind: () => this.callbacks.onViewpointChange?.(),
      onCanvasPickNode: (node: X3DNodeRecord) => this.callbacks.onNodePicked?.(node),
      onNote: (msg: string) => {
        if (!this.notesList.includes(msg)) this.notesList.push(msg);
        this.callbacks.onNote?.(msg);
      },
    });
    await body.init();
    body.bvhOn = prefs.bvhPicking;
    body.camPrefs = Object.assign({}, prefs.camera);
    body._flyKeys = new Set<string>();
    X3DSAI.setBody(body);
    this.body = body;
  }

  public disposeBody(): void {
    if (!this.body) return;
    try { this.body.dispose(); } catch { /* ignore */ }
    this.body = null;
  }

  public applyPreferences(prefs: StudioPreferences): void {
    this.prefs = prefs;
    if (!this.body) return;
    this.body.bvhOn = prefs.bvhPicking;
    this.body.camPrefs = Object.assign({}, prefs.camera);
    if (this.body._pt && this.body._ptActive) {
      this.body.configurePathTracer?.({
        bounces: prefs.ptBounces,
        samples: prefs.ptTargetSamples,
        tiles: prefs.ptTiles,
      });
      this.body.resetPathTracerSamples?.();
    }
    if (this.acc) this.applyAccoutrements(this.acc);
  }

  public applyAccoutrements(acc: ThreeAccoutrements): void {
    this.acc = acc;
    if (!this.body || !this.body.applyAccoutrements) return;
    this.body.applyAccoutrements(Object.assign({}, acc, { hardwareScale: this.prefs?.hardwareScale ?? 1 }));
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

  public loadXml(xml: string, name: string): LoadResult {
    const { R, BR } = getEngineGlobals();
    if (!this.body) throw new Error('Runtime not initialized');
    if (this.renderBackend === 'pathtrace') {
      this.renderBackend = 'raster';
      this.body.setPathTracer?.(false);
    }
    this.notesList = [];
    const world: X3DWorld = R.parseX3D(xml);
    this.world = world;
    this.sourceXml = xml;
    this.sourceName = name;

    this.timeSensorEnabledCache.clear();
    this.body.timeSensors = world.nodes.filter((n) => n.type === 'TimeSensor');
    for (const ts of this.body.timeSensors) {
      this.timeSensorEnabledCache.set(ts.id, ts.f.enabled !== false);
    }

    BR.body = this.body;
    this.body.started = false;
    this.body.setWorld(world, window.location.href, (u: string) => u);

    if (!this.body.bound) {
      const firstVp = world.nodes.find((n) => n.type === 'Viewpoint' || n.type === 'OrthoViewpoint' || n.type === 'GeoViewpoint');
      if (firstVp) {
        this.body.bindViewpoint(firstVp, true);
      } else {
        this.body.pose = { pos: [0, 2, 10], q: [0, 0, 0, 1], center: [0, 0, 0], fov: 0.7854 };
        this.body.started = true;
        this.body.fitScene([0.35, -0.35, -0.86]);
      }
    }

    if (this.acc) this.applyAccoutrements(this.acc);

    const wi = world.nodes.find((n) => n.type === 'WorldInfo');
    const title = (wi && wi.f.title) || name;
    const viewpoints = this.getViewpoints();
    return {
      world,
      sourceXml: xml,
      title,
      viewpoints,
      warnings: [...(world.warnings || []), ...this.notesList],
    };
  }

  public async openFile(file: File): Promise<LoadResult> {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const isGzip = file.name.toLowerCase().endsWith('.x3dz') || (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b);
    let xmlText = '';
    if (isGzip) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('Browser does not support DecompressionStream("gzip") for .x3dz decompression');
      }
      const ds = new DecompressionStream('gzip');
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      xmlText = await new Response(stream).text();
    } else {
      xmlText = new TextDecoder().decode(bytes);
    }
    return this.loadXml(xmlText, file.name);
  }

  public exportX3D(mode: 'ir' | 'walk' = 'ir'): { xml: string; version: string; nodeTypes: string[]; losses: string[] } {
    const { THREE, X3DWriter, X3DWalkThree } = getEngineGlobals();
    if (!this.world) return { xml: this.sourceXml, version: '4.1', nodeTypes: [], losses: [] };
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
      const out = X3DWriter.write(walked.ir, { generator: 'X3D-Three 4.1 Studio (walkThree)' });
      return { ...out, losses: [...(walked.losses || []), ...(out.losses || [])] };
    }
    return X3DWriter.write(
      { type: 'Scene', f: { children: this.world.children }, routes: this.world.routes },
      { generator: 'X3D-Three 4.1 Studio' },
    );
  }

  public getViewpoints(): ViewpointInfo[] {
    if (!this.world) return [];
    const list: ViewpointInfo[] = [];
    const walk = (arr: X3DNodeRecord[], groupName?: string) => {
      for (const n of arr) {
        if (!n) continue;
        if (n.type === 'Viewpoint' || n.type === 'OrthoViewpoint' || n.type === 'GeoViewpoint') {
          list.push({
            node: n,
            label: n.f.description || n.def || `${n.type} #${n.id}`,
            kind: n.type,
            groupName,
            isBound: this.body?.bound === n || !!n.f.isBound,
          });
        } else if (n.type === 'ViewpointGroup' && n.f.displayed !== false) {
          walk(n.f.children || [], n.f.description || n.def || 'Group');
        } else if (n.f && Array.isArray(n.f.children)) {
          walk(n.f.children, groupName);
        }
      }
    };
    walk(this.world.children);
    for (const n of this.world.nodes) {
      if ((n.type === 'Viewpoint' || n.type === 'OrthoViewpoint' || n.type === 'GeoViewpoint') && !list.some((x) => x.node === n)) {
        list.push({
          node: n,
          label: n.f.description || n.def || `${n.type} #${n.id}`,
          kind: n.type,
          isBound: this.body?.bound === n || !!n.f.isBound,
        });
      }
    }
    return list;
  }

  public bindViewpoint(node: X3DNodeRecord): void {
    if (!this.body) return;
    this.body.bindViewpoint(node, true);
  }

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
    const defName = `CapturedView_${vps.length + 1}`;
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
    this.world.defs[defName] = vpNode;
    this.body.bindViewpoint(vpNode, true);
    return { node: vpNode, label: desc, kind: vpNode.type as any, isBound: true };
  }

  public setNavMode(mode: NavMode): void {
    if (!this.body) return;
    this.body.navMode = mode;
    if (mode !== 'fly' && this.body._flyKeys) this.body._flyKeys.clear();
  }

  public setAutoOrbit(on: boolean): void {
    if (this.body) this.body.autoOrbit = on;
  }

  public setOrthoMode(on: boolean): void {
    if (this.body && this.body.setOrthoMode) this.body.setOrthoMode(on);
  }

  public fitScene(dir?: [number, number, number]): void {
    if (this.body && this.body.fitScene) this.body.fitScene(dir);
  }

  public toggleNodeVisibility(node: X3DNodeRecord): void {
    if (!this.body) return;
    const cur = node.f.visible !== false;
    node.f.visible = !cur;
    const recs = this.body.recs?.get(node.id) || (this.body.rec.get(node.id) ? [this.body.rec.get(node.id)] : []);
    for (const r of recs) {
      if (r && r.tn) r.tn.visible = node.f.visible;
    }
  }

  public selectNode(node: X3DNodeRecord | null, onGizmoSync?: (n: X3DNodeRecord) => void): void {
    if (!this.body || !this.body.attachGizmoToX3DNode) return;
    this.body.attachGizmoToX3DNode(node, onGizmoSync);
  }

  public updateNodeField(node: X3DNodeRecord, fieldName: string, value: any): void {
    const { R } = getEngineGlobals();
    node.f[fieldName] = value;
    node.version = (node.version || 0) + 1;
    try {
      R.receive(node, fieldName, value);
    } catch { /* ignore */ }
    if (this.body) {
      try {
        this.body.changed(node, fieldName);
      } catch { /* ignore */ }
    }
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

  public handleKeyDown(e: KeyboardEvent): void {
    if (!this.body || !this.body._flyKeys) return;
    this.body._flyKeys.add(e.code);
  }

  public handleKeyUp(e: KeyboardEvent): void {
    if (!this.body || !this.body._flyKeys) return;
    this.body._flyKeys.delete(e.code);
  }

  public getTelemetry(): SceneTelemetry {
    const { CAT, BR } = getEngineGlobals();
    const b = this.body;
    const sc = b?.root;
    let triangles = 0;
    let meshes = 0;
    let splats = 0;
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
            triangles += g.index ? Math.floor(g.index.count / 3) : (g.attributes?.position ? Math.floor(g.attributes.position.count / 3) : 0);
          }
        }
      });
    }
    if (b?._splatRecords) {
      for (const sr of b._splatRecords) splats += sr.count || 0;
    }
    const p = b?.pose || { pos: [0, 0, 10], center: [0, 0, 0], fov: 0.7854, ortho: false };
    return {
      backend: b?._ptActive ? 'PathTracer' : 'WebGL2',
      gpuDescription: b?.adapterInfo?.renderer || 'Initializing...',
      fps: b?.fps ? Math.round(b.fps()) : 0,
      ptSamples: b?._pt?.samples ? Math.floor(b._pt.samples) : 0,
      ptTargetSamples: b?._ptTargetSamples || 128,
      meshes,
      triangles,
      splats,
      nodeCount: this.world?.nodes.length || 0,
      routeCount: this.world?.routes.length || 0,
      camPos: [p.pos[0], p.pos[1], p.pos[2]],
      camCenter: [p.center[0], p.center[1], p.center[2]],
      camFov: p.fov || 0.7854,
      isOrtho: !!p.ortho,
      catalogueNodes: CAT ? Object.keys(CAT.nodes).length : 267,
      bridgedSpecs: BR?.specs ? BR.specs.size : 0,
      warnings: [...(this.world?.warnings || []), ...this.notesList],
    };
  }
}
