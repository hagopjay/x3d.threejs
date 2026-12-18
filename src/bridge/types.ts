export type RenderBackend = 'raster' | 'pathtrace';
export type TransitionCurve = 'auto' | 'smoothstep' | 'cubic' | 'quintic' | 'exponential' | 'linear' | 'teleport';
export type PathMode = 'spherical' | 'cartesian';
export type NavMode = 'examine' | 'fly' | 'turntable';
export type GizmoMode = 'none' | 'position' | 'rotation' | 'scale';
export type ToneMode = 'neutral' | 'aces' | 'standard' | 'none';
export type EnvPreset = 'studio' | 'observatory' | 'warm-hall' | 'neutral-grey' | 'authored' | 'none';

export interface CameraPrefs {
  curve: TransitionCurve;
  pathMode: PathMode;
  duration: number;
  orbitSensitivity: number;
  invertY: boolean;
  flySpeed: number;
  autoOrbitSpeed: number;
}

export interface StudioPreferences {
  hardwareScale: number;
  bvhPicking: boolean;
  ptBounces: number;
  ptTargetSamples: number;
  ptTiles: number;
  camera: CameraPrefs;
}

export interface ThreeAccoutrements {
  tone: ToneMode;
  exposure: number;
  contrast: number;
  msaaSamples: number;
  fxaa: boolean;
  bloom: boolean;
  bloomThreshold: number;
  bloomWeight: number;
  bloomKernel: number;
  vignette: boolean;
  vignetteWeight: number;
  grain: boolean;
  grainIntensity: number;
  sharpen: boolean;
  chromaticAberration: boolean;
  envPreset: EnvPreset;
  envIntensity: number;
  headlight: 'auto' | 'on' | 'off';
  headlightIntensity: number;
  shadows: boolean;
  shadowResolution: number;
  shadowFilter: 'pcf' | 'poisson';
  showGrid: boolean;
  wireframe: boolean;
  clayMode: boolean;
  boundingBoxes: boolean;
  gizmoMode: GizmoMode;
  /** Ground-truth ambient occlusion (GTAOPass). */
  ao: boolean;
  aoIntensity: number;
  /** Outline of the selected node (OutlinePass). */
  outline: boolean;
  /** Depth of field (BokehPass); focus 0 = follow the orbit centre. */
  dof: boolean;
  dofAperture: number;
  dofFocus: number;
  /** SMAA anti-aliasing (replaces FXAA when on). */
  smaa: boolean;
}

export interface X3DNodeRecord {
  id: number;
  type: string;
  def: string | null;
  f: Record<string, any>;
  version?: number;
  out?: Record<string, any[]>;
}

export interface X3DRouteRecord {
  from: X3DNodeRecord;
  fromField: string;
  to: X3DNodeRecord;
  toField: string;
  label?: string;
  discrete?: boolean;
}

export interface X3DWorld {
  children: X3DNodeRecord[];
  nodes: X3DNodeRecord[];
  defs: Map<string, X3DNodeRecord>;
  routes: X3DRouteRecord[];
  warnings: string[];
}

export interface ViewpointInfo {
  node: X3DNodeRecord;
  label: string;
  kind: 'Viewpoint' | 'OrthoViewpoint' | 'GeoViewpoint';
  groupName?: string;
  isBound: boolean;
}

export interface SceneTelemetry {
  backend: 'WebGL2' | 'PathTracer';
  gpuDescription: string;
  fps: number;
  ptSamples: number;
  ptTargetSamples: number;
  meshes: number;
  triangles: number;
  splats: number;
  nodeCount: number;
  routeCount: number;
  camPos: [number, number, number];
  camCenter: [number, number, number];
  camFov: number;
  isOrtho: boolean;
  catalogueNodes: number;
  bridgedSpecs: number;
  warnings: string[];
  frameErrors: number;
  recording: boolean;
  touring: boolean;
  dirty: boolean;
}

export interface FidelityDiagnostic {
  code: string;
  type: string;
  message: string;
  [k: string]: unknown;
}

export interface FidelityReport {
  summary: string;
  diagnostics: FidelityDiagnostic[];
  types?: Array<{ type: string; count: number; status?: string }>;
  parserWarnings?: string[];
}

export interface SampleScene {
  id: string;
  title: string;
  subtitle: string;
  x3dVersion: '4.0' | '4.1';
  tags: string[];
  getXml: () => string;
}

export const DEFAULT_PREFS: StudioPreferences = {
  hardwareScale: 1,
  bvhPicking: true,
  ptBounces: 5,
  ptTargetSamples: 128,
  ptTiles: 2,
  camera: {
    curve: 'auto',
    pathMode: 'spherical',
    duration: 0.85,
    orbitSensitivity: 1,
    invertY: false,
    flySpeed: 1,
    autoOrbitSpeed: 0.32,
  },
};

export const DEFAULT_ACCOUTREMENTS: ThreeAccoutrements = {
  tone: 'neutral',
  exposure: 1.0,
  contrast: 1.0,
  msaaSamples: 1,
  fxaa: true,
  bloom: false,
  bloomThreshold: 1.1,
  bloomWeight: 0.18,
  bloomKernel: 48,
  vignette: false,
  vignetteWeight: 1.3,
  grain: false,
  grainIntensity: 5,
  sharpen: false,
  chromaticAberration: false,
  envPreset: 'studio',
  envIntensity: 0.45,
  headlight: 'auto',
  headlightIntensity: 1.0,
  shadows: true,
  shadowResolution: 1024,
  shadowFilter: 'pcf',
  showGrid: false,
  wireframe: false,
  clayMode: false,
  boundingBoxes: false,
  gizmoMode: 'none',
  ao: false,
  aoIntensity: 1,
  outline: true,
  dof: false,
  dofAperture: 2,
  dofFocus: 0,
  smaa: false,
};
