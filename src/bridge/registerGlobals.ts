import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as MeshBVHLib from 'three-mesh-bvh';
import { WebGLPathTracer } from 'three-gpu-pathtracer';

const G = globalThis as any;
G.THREE = THREE;
G.THREE_JSM = {
  EffectComposer,
  RenderPass,
  UnrealBloomPass,
  OutputPass,
  ShaderPass,
  FXAAShader,
  TransformControls,
  RoomEnvironment,
};
G.MeshBVHLib = MeshBVHLib;
G.THREE_PT = { WebGLPathTracer };
