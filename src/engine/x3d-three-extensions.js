// Extensions to x3d-three-core.js:
// 1. Full 267-node X3DUOM 4.1 schema hydration from X3DCAT into R.DEFS / R.CONTAINER / R.PARSE / R.FLAT
// 2. Exact X3D 19775-1 PointLight / SpotLight attenuation fix (a0 == 0 safe, zero blowout)
// 3. Offline anisotropic 3D GaussianSplats WebGL2 EWA splat renderer (no external Spark dependency)
// 4. X3D 4.1 nodes & PBR extensions (PointProperties, PhysicalMaterial maps, Tangent, FontLibrary, InlineGeometry, HAnimPose, RenderedTexture)
// 5. Three.js Studio pipeline: EffectComposer (Bloom, Vignette, Grain, Sharpen, Chromatic Aberration, ToneMapping, FXAA),
//    PMREM procedural IBL presets, PCF shadows, Ground Grid, Wireframe, Clay Matte, Bounding Boxes, TransformControls gizmo,
//    Canvas Raycaster picking, Camera curves / Fly / Turntable / Ortho toggle / Fit, and three-gpu-pathtracer toggle.

(function (G) {
  const THREE = G.THREE;
  const JSM = G.THREE_JSM || {};
  const PT_LIB = G.THREE_PT || {};
  const R = G.__R;
  const BR = G.__bridge;
  const Body = G.Body;
  const CAT = G.X3DCAT;
  if (!THREE || !R || !BR || !Body) {
    throw new Error('x3d-three-extensions: missing THREE, __R, __bridge, or Body globals');
  }
  const T3 = (BR.three = BR.three || { build: {}, geometry: {}, changed: {} });

  // ---------------------------------------------------------------------------
  // 1. Hydrate all 267 X3DUOM 4.1 nodes from X3DCAT
  // ---------------------------------------------------------------------------
  function hydrateSchemaFromCatalogue() {
    if (!CAT || !CAT.nodes) return;
    if (!R.PARSE.MFQuaternion && R.PARSE.MFRotation) {
      R.PARSE.MFQuaternion = R.PARSE.MFRotation;
      R.PARSE.SFQuaternion = R.PARSE.SFRotation;
    }
    const ACCESS = { initializeOnly: 'INIT', inputOnly: 'IN', outputOnly: 'OUT', inputOutput: 'IO' };
    const DEF_CF = {
      Appearance: 'appearance', Box: 'geometry', Sphere: 'geometry', Cone: 'geometry', Cylinder: 'geometry',
      ElevationGrid: 'geometry', Extrusion: 'geometry', IndexedFaceSet: 'geometry', IndexedLineSet: 'geometry',
      IndexedQuadSet: 'geometry', IndexedTriangleFanSet: 'geometry', IndexedTriangleSet: 'geometry',
      IndexedTriangleStripSet: 'geometry', LineSet: 'geometry', PointSet: 'geometry', QuadSet: 'geometry',
      TriangleFanSet: 'geometry', TriangleSet: 'geometry', TriangleStripSet: 'geometry', Text: 'geometry',
      NurbsPatchSurface: 'geometry', NurbsTrimmedSurface: 'geometry', NurbsSweptSurface: 'geometry', NurbsSwungSurface: 'geometry',
      Rectangle2D: 'geometry', TriangleSet2D: 'geometry', Circle2D: 'geometry', Disk2D: 'geometry', Arc2D: 'geometry', ArcClose2D: 'geometry', Polyline2D: 'geometry', Polypoint2D: 'geometry',
      Material: 'material', PhysicalMaterial: 'material', UnlitMaterial: 'material', TwoSidedMaterial: 'material',
      ImageTexture: 'texture', PixelTexture: 'texture', MovieTexture: 'texture', MultiTexture: 'texture',
      ComposedCubeMapTexture: 'texture', GeneratedCubeMapTexture: 'texture', ImageCubeMapTexture: 'texture',
      ImageTexture3D: 'texture', ComposedTexture3D: 'texture', PixelTexture3D: 'texture', RenderedTexture: 'texture',
      TextureTransform: 'textureTransform', MultiTextureTransform: 'textureTransform', TextureTransform3D: 'textureTransform', TextureTransformMatrix3D: 'textureTransform',
      TextureProperties: 'textureProperties', LineProperties: 'lineProperties', FillProperties: 'fillProperties', PointProperties: 'pointProperties',
      Coordinate: 'coord', CoordinateDouble: 'coord', GeoCoordinate: 'coord',
      Color: 'color', ColorRGBA: 'color', Normal: 'normal', Tangent: 'tangent',
      TextureCoordinate: 'texCoord', TextureCoordinate3D: 'texCoord', TextureCoordinate4D: 'texCoord', TextureCoordinateGenerator: 'texCoord', MultiTextureCoordinate: 'texCoord',
      FogCoordinate: 'fogCoord', FontStyle: 'fontStyle', ScreenFontStyle: 'fontStyle',
      ComposedShader: 'shaders', PackagedShader: 'shaders', ProgramShader: 'shaders', ShaderPart: 'parts', ShaderProgram: 'programs',
      HAnimJoint: 'children', HAnimSegment: 'children', HAnimSite: 'children', HAnimDisplacer: 'displacers',
      MetadataBoolean: 'metadata', MetadataDouble: 'metadata', MetadataFloat: 'metadata', MetadataInteger: 'metadata', MetadataSet: 'metadata', MetadataString: 'metadata',
      PointEmitter: 'emitter', ConeEmitter: 'emitter', VolumeEmitter: 'emitter', PolylineEmitter: 'emitter', SurfaceEmitter: 'emitter', ExplosionEmitter: 'emitter',
      ForcePhysicsModel: 'physics', WindPhysicsModel: 'physics', BoundedPhysicsModel: 'physics',
      RigidBody: 'bodies', CollidableShape: 'collider', CollisionSpace: 'colliders',
      Sound: 'children', SpatialSound: 'children', AudioClip: 'source', BufferAudioSource: 'children',
    };
    const parseDefaultVal = (ftype, raw) => {
      if (raw === undefined || raw === null) {
        if (ftype.startsWith('MF')) return [];
        if (ftype === 'SFBool') return false;
        if (ftype === 'SFInt32') return 0;
        if (ftype === 'SFFloat' || ftype === 'SFDouble' || ftype === 'SFTime') return 0;
        if (ftype === 'SFString') return '';
        if (ftype === 'SFNode') return null;
        return [];
      }
      if (Array.isArray(raw)) return raw.slice();
      return raw;
    };
    for (const [nodeName, spec] of Object.entries(CAT.nodes)) {
      if (!R.CONTAINER[nodeName]) {
        R.CONTAINER[nodeName] = spec.cf || spec.defaultContainerField || DEF_CF[nodeName] || 'children';
      }
      if (R.DEFS[nodeName]) continue;
      const defs = {};
      for (const [fn, fspec] of Object.entries(spec.fields || {})) {
        const ft = fspec.type || 'SFString';
        const acc = ACCESS[fspec.accessType] || 'IO';
        defs[fn] = [ft, acc, parseDefaultVal(ft, fspec.default)];
      }
      R.DEFS[nodeName] = defs;
    }
    if (R.FLAT && !R.FLAT['GaussianSplats.positions']) {
      R.FLAT['GaussianSplats.positions'] = Float32Array;
      R.FLAT['GaussianSplats.scales'] = Float32Array;
      R.FLAT['GaussianSplats.orientations'] = Float32Array;
      R.FLAT['GaussianSplats.opacities'] = Float32Array;
      R.FLAT['GaussianSplats.sphericalHarmonicsDegree0Coef0'] = Float32Array;
      R.FLAT['Tangent.vector'] = Float32Array;
    }
  }
  hydrateSchemaFromCatalogue();

  // Register X3D 4.1 metadata / auxiliary / node hooks cleanly so zero nodes warn
  for (const t of ['Tangent', 'FontLibrary', 'InlineGeometry', 'HAnimPose', 'RenderedTexture']) {
    if (!BR.specs.has(t)) BR.node(t, { component: 'X3D4.1', level: 1, container: R.CONTAINER[t] || 'children' });
    if (!T3.build[t]) T3.build[t] = () => null;
  }

  // HAnimHumanoid children fallback: build skeleton + skin + children deduplicated
  const origHumBuild = T3.build.HAnimHumanoid;
  T3.build.HAnimHumanoid = function (body, n, parent, chain) {
    const merged = [];
    const seen = new Set();
    for (const arr of [n.f.skeleton, n.f.skin, n.f.children]) {
      for (const x of arr || []) {
        if (x && !seen.has(x)) { seen.add(x); merged.push(x); }
      }
    }
    const saved = n.f.skin;
    n.f.skeleton = n.f.skeleton || [];
    n.f.skin = merged.filter((x) => !(n.f.skeleton || []).includes(x));
    try {
      return origHumBuild ? origHumBuild(body, n, parent, chain) : null;
    } finally {
      n.f.skin = saved;
    }
  };

  // ---------------------------------------------------------------------------
  // 2. Exact X3D PointLight / SpotLight attenuation patch (a0 == 0 safe)
  // ---------------------------------------------------------------------------
  function patchNegativeDecayShaderChunk() {
    const chunk = THREE.ShaderChunk.lights_pars_begin;
    if (!chunk || chunk.includes('negDecayD')) return;
    const target = 'float a2q = floor( decayExponent / 4096.0 ); float a1q = decayExponent - a2q * 4096.0; float distanceFalloff = decayExponent == 0.0 ? 1.0 : 1.0 / ( 1.0 + 0.001 * ( a1q * lightDistance + a2q * lightDistance * lightDistance ) );';
    const replacement =
      'float distanceFalloff = 1.0;\n' +
      'if ( decayExponent < 0.0 ) {\n' +
      '  float negDecayD = -decayExponent - 1.0;\n' +
      '  float a2q = floor( negDecayD / 4096.0 );\n' +
      '  float a1q = negDecayD - a2q * 4096.0;\n' +
      '  distanceFalloff = 1.0 / max( 0.001 * ( a1q * lightDistance + a2q * lightDistance * lightDistance ), 1.0 );\n' +
      '} else if ( decayExponent > 0.0 ) {\n' +
      '  float a2q = floor( decayExponent / 4096.0 );\n' +
      '  float a1q = decayExponent - a2q * 4096.0;\n' +
      '  distanceFalloff = 1.0 / ( 1.0 + 0.001 * ( a1q * lightDistance + a2q * lightDistance * lightDistance ) );\n' +
      '}';
    if (chunk.includes(target)) {
      THREE.ShaderChunk.lights_pars_begin = chunk.replace(target, replacement);
    }
  }

  const origRefreshLight = Body.prototype.refreshLight;
  Body.prototype.refreshLight = function (l) {
    origRefreshLight.call(this, l);
    const n = l.userData && l.userData.node;
    if (!n || n.type === 'DirectionalLight') return;
    const f = n.f;
    const a = f.attenuation || [1, 0, 0];
    if (a[0] < 1e-3) {
      // Exact X3D 19775-1 17.2.2.4: 1 / max(a0 + a1*d + a2*d^2, 1) with unscaled intensity * PI
      l.intensity = f.intensity * Math.PI;
      const q1 = Math.min(4095, Math.max(0, Math.round((a[1] || 0) * 1000)));
      const q2 = Math.min(4095, Math.max(0, Math.round((a[2] || 0) * 1000)));
      l.decay = -(q1 + 4096 * q2) - 1;
    }
  };

  // ---------------------------------------------------------------------------
  // 3. Offline Self-Contained 3D Gaussian Splatting Renderer (EWA Splatting)
  // ---------------------------------------------------------------------------
  const SH_C0 = 0.28209479177387814;
  function buildAnisotropicSplatMesh(body, P, S, Q, O, C, count) {
    const baseGeo = new THREE.InstancedBufferGeometry();
    const quad = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
    baseGeo.setAttribute('position', new THREE.BufferAttribute(quad, 3));
    baseGeo.setIndex([0, 1, 2, 0, 2, 3]);

    const aPos = new Float32Array(count * 3);
    const aScale = new Float32Array(count * 3);
    const aQuat = new Float32Array(count * 4);
    const aCol = new Float32Array(count * 4);

    for (let i = 0; i < count; i++) {
      aPos[i * 3] = P[i * 3];
      aPos[i * 3 + 1] = P[i * 3 + 1];
      aPos[i * 3 + 2] = P[i * 3 + 2];

      aScale[i * 3] = S.length >= (i + 1) * 3 ? Math.max(1e-4, Math.abs(S[i * 3])) : 0.02;
      aScale[i * 3 + 1] = S.length >= (i + 1) * 3 ? Math.max(1e-4, Math.abs(S[i * 3 + 1])) : 0.02;
      aScale[i * 3 + 2] = S.length >= (i + 1) * 3 ? Math.max(1e-4, Math.abs(S[i * 3 + 2])) : 0.02;

      if (Q.length >= (i + 1) * 4) {
        const qx = Q[i * 4], qy = Q[i * 4 + 1], qz = Q[i * 4 + 2], qw = Q[i * 4 + 3];
        const l = Math.hypot(qx, qy, qz, qw) || 1;
        aQuat[i * 4] = qx / l;
        aQuat[i * 4 + 1] = qy / l;
        aQuat[i * 4 + 2] = qz / l;
        aQuat[i * 4 + 3] = qw / l;
      } else {
        aQuat[i * 4 + 3] = 1;
      }

      if (C.length >= (i + 1) * 3) {
        aCol[i * 4] = Math.min(1, Math.max(0, 0.5 + SH_C0 * C[i * 3]));
        aCol[i * 4 + 1] = Math.min(1, Math.max(0, 0.5 + SH_C0 * C[i * 3 + 1]));
        aCol[i * 4 + 2] = Math.min(1, Math.max(0, 0.5 + SH_C0 * C[i * 3 + 2]));
      } else {
        aCol[i * 4] = aCol[i * 4 + 1] = aCol[i * 4 + 2] = 0.65;
      }
      aCol[i * 4 + 3] = O.length > i ? Math.min(1, Math.max(0, O[i])) : 1.0;
    }

    const bPos = new THREE.InstancedBufferAttribute(aPos.slice(), 3);
    const bScale = new THREE.InstancedBufferAttribute(aScale.slice(), 3);
    const bQuat = new THREE.InstancedBufferAttribute(aQuat.slice(), 4);
    const bCol = new THREE.InstancedBufferAttribute(aCol.slice(), 4);
    bPos.setUsage(THREE.DynamicDrawUsage);
    bScale.setUsage(THREE.DynamicDrawUsage);
    bQuat.setUsage(THREE.DynamicDrawUsage);
    bCol.setUsage(THREE.DynamicDrawUsage);

    baseGeo.setAttribute('aPos', bPos);
    baseGeo.setAttribute('aScale', bScale);
    baseGeo.setAttribute('aQuat', bQuat);
    baseGeo.setAttribute('aCol', bCol);
    baseGeo.instanceCount = count;

    // Bounding sphere from splat positions so fitScene / auto-framing sees accurate bounds
    baseGeo.boundingBox = new THREE.Box3();
    const tmpV = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      tmpV.set(aPos[i * 3], aPos[i * 3 + 1], aPos[i * 3 + 2]);
      baseGeo.boundingBox.expandByPoint(tmpV);
    }
    baseGeo.boundingSphere = new THREE.Sphere();
    baseGeo.boundingBox.getBoundingSphere(baseGeo.boundingSphere);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uRes: body.screenU.res,
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      vertexShader: `
        attribute vec3 aPos;
        attribute vec3 aScale;
        attribute vec4 aQuat;
        attribute vec4 aCol;
        uniform vec2 uRes;
        varying vec4 vCol;
        varying vec2 vUV;

        vec3 qrot(vec4 q, vec3 v) {
          return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
        }

        void main() {
          vec4 viewPos = modelViewMatrix * vec4(aPos, 1.0);
          float isOrtho = projectionMatrix[3][3];
          if (isOrtho == 0.0 && viewPos.z > -0.05) {
            gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
            vCol = vec4(0.0);
            vUV = vec2(0.0);
            return;
          }

          vec4 q = normalize(aQuat);
          mat3 M = mat3(
            qrot(q, vec3(aScale.x, 0.0, 0.0)),
            qrot(q, vec3(0.0, aScale.y, 0.0)),
            qrot(q, vec3(0.0, 0.0, aScale.z))
          );
          mat3 T = mat3(modelViewMatrix) * M;
          mat3 covV = T * transpose(T);

          vec3 t0, t1;
          if (isOrtho != 0.0) {
            t0 = vec3(projectionMatrix[0][0] * uRes.x * 0.5, 0.0, 0.0);
            t1 = vec3(0.0, projectionMatrix[1][1] * uRes.y * 0.5, 0.0);
          } else {
            float fx = projectionMatrix[0][0] * uRes.x * 0.5;
            float fy = projectionMatrix[1][1] * uRes.y * 0.5;
            float invZ = 1.0 / (-viewPos.z);
            float invZ2 = invZ * invZ;
            t0 = vec3(fx * invZ, 0.0, fx * viewPos.x * invZ2);
            t1 = vec3(0.0, fy * invZ, fy * viewPos.y * invZ2);
          }

          float a = dot(t0, covV * t0) + 0.3;
          float b = dot(t0, covV * t1);
          float c = dot(t1, covV * t1) + 0.3;

          float mid = 0.5 * (a + c);
          float det = a * c - b * b;
          float disc = sqrt(max(0.0, mid * mid - det));
          float l1 = mid + disc;
          float l2 = max(0.1, mid - disc);

          vec2 v1 = abs(b) > 1e-6 ? normalize(vec2(b, l1 - a)) : (a >= c ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
          vec2 v2 = vec2(-v1.y, v1.x);

          float maxR = max(uRes.x, uRes.y);
          vec2 offsetPx = position.x * v1 * min(sqrt(2.0 * l1) * 2.6, maxR)
                        + position.y * v2 * min(sqrt(2.0 * l2) * 2.6, maxR);

          vec4 clipPos = projectionMatrix * viewPos;
          vec2 ndcOffset = offsetPx * 2.0 / max(uRes, vec2(1.0));
          gl_Position = vec4(clipPos.xy + ndcOffset * clipPos.w, clipPos.z, clipPos.w);
          vCol = aCol;
          vUV = position.xy * 2.6;
        }
      `,
      fragmentShader: `
        varying vec4 vCol;
        varying vec2 vUV;
        void main() {
          float r2 = dot(vUV, vUV);
          if (r2 > 6.76) discard;
          float alpha = min(0.99, vCol.a * exp(-0.5 * r2));
          if (alpha < 0.015) discard;
          gl_FragColor = vec4(vCol.rgb, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(baseGeo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;

    // Back-to-front depth sorter keyed on local camera view direction
    const order = new Int32Array(count);
    const depths = new Float32Array(count);
    for (let i = 0; i < count; i++) order[i] = i;
    let lastDir = null;
    const invM = new THREE.Matrix4();
    const camPos = new THREE.Vector3();
    const camFwd = new THREE.Vector3();

    mesh.onBeforeRender = function (_rd, _sc, cam) {
      if (!cam) return;
      invM.copy(mesh.matrixWorld).invert();
      cam.getWorldPosition(camPos).applyMatrix4(invM);
      cam.getWorldDirection(camFwd).transformDirection(invM).normalize();
      const key = `${camFwd.x.toFixed(3)},${camFwd.y.toFixed(3)},${camFwd.z.toFixed(3)},${camPos.x.toFixed(2)},${camPos.y.toFixed(2)},${camPos.z.toFixed(2)}`;
      if (lastDir === key) return;
      lastDir = key;

      const fx = camFwd.x, fy = camFwd.y, fz = camFwd.z;
      for (let i = 0; i < count; i++) {
        depths[i] = (aPos[i * 3] - camPos.x) * fx + (aPos[i * 3 + 1] - camPos.y) * fy + (aPos[i * 3 + 2] - camPos.z) * fz;
      }
      order.sort((i, j) => depths[j] - depths[i]); // farthest along view ray first

      const pArr = bPos.array;
      const sArr = bScale.array;
      const qArr = bQuat.array;
      const cArr = bCol.array;
      for (let k = 0; k < count; k++) {
        const src = order[k];
        pArr[k * 3] = aPos[src * 3]; pArr[k * 3 + 1] = aPos[src * 3 + 1]; pArr[k * 3 + 2] = aPos[src * 3 + 2];
        sArr[k * 3] = aScale[src * 3]; sArr[k * 3 + 1] = aScale[src * 3 + 1]; sArr[k * 3 + 2] = aScale[src * 3 + 2];
        qArr[k * 4] = aQuat[src * 4]; qArr[k * 4 + 1] = aQuat[src * 4 + 1]; qArr[k * 4 + 2] = aQuat[src * 4 + 2]; qArr[k * 4 + 3] = aQuat[src * 4 + 3];
        cArr[k * 4] = aCol[src * 4]; cArr[k * 4 + 1] = aCol[src * 4 + 1]; cArr[k * 4 + 2] = aCol[src * 4 + 2]; cArr[k * 4 + 3] = aCol[src * 4 + 3];
      }
      bPos.needsUpdate = true;
      bScale.needsUpdate = true;
      bQuat.needsUpdate = true;
      bCol.needsUpdate = true;
    };

    return mesh;
  }

  T3.build.GaussianSplats = function (body, n, parent, chain) {
    const f = n.f;
    const r = { node: n, chain: [n, ...chain], kids: [] };
    body.rec.set(n.id, r);
    const tn = new THREE.Group();
    tn.name = 'splats-' + (n.def || n.id);
    tn.userData.node = n;
    parent.add(tn);
    r.tn = tn;
    if (f.visible === false) tn.visible = false;

    const P = f.positions || [];
    const S = f.scales || [];
    const Q = f.orientations || [];
    const O = f.opacities || [];
    const C = f.sphericalHarmonicsDegree0Coef0 || [];
    const count = (P.length / 3) | 0;
    r.count = count;
    r.drawer = 'webgl2-anisotropic';
    body._splatRecords = (body._splatRecords || []).filter((x) => x.tn && x.tn.parent);
    body._splatRecords.push(r);
    body.splats = body._splatRecords;

    if (count > 0) {
      const mesh = buildAnisotropicSplatMesh(body, P, S, Q, O, C, count);
      mesh.userData = { splatNode: n, isGaussianSplat: true, chain: r.chain };
      tn.add(mesh);
      r.mesh = mesh;
      r.meshes = [mesh];
    }
    return r;
  };

  T3.changed.GaussianSplats = function (body, n, field) {
    const r = body.rec.get(n.id);
    if (!r) return;
    if (field === 'visible') {
      r.tn.visible = n.f.visible !== false;
      return;
    }
    if (['positions', 'scales', 'orientations', 'opacities', 'sphericalHarmonicsDegree0Coef0'].includes(field)) {
      const parent = r.tn.parent;
      const chain = r.chain.slice(1);
      if (r.mesh) { r.mesh.geometry.dispose(); r.mesh.material.dispose(); }
      r.tn.removeFromParent();
      const nr = T3.build.GaussianSplats(body, n, parent, chain);
      for (const pr of body.rec.values()) {
        if (pr.kids) {
          const idx = pr.kids.indexOf(r);
          if (idx >= 0) pr.kids[idx] = nr;
        }
      }
    }
  };

  // ---------------------------------------------------------------------------
  // 4. PointProperties + PhysicalMaterial PBR Maps + Multi-Occurrence Recs
  // ---------------------------------------------------------------------------
  const origPointLine = Body.prototype.pointLine;
  Body.prototype.pointLine = function (g, app) {
    const res = origPointLine.call(this, g, app);
    if (!res || !res.points) return res;
    const pp = app && app.f && app.f.pointProperties;
    if (!pp) return res;

    const pf = pp.f || {};
    const sf = Math.max(0.5, pf.pointSizeScaleFactor ?? 1);
    const minP = Math.max(1, pf.pointSizeMinValue ?? 1);
    const maxP = Math.max(minP, pf.pointSizeMaxValue ?? 32);
    const att = Array.isArray(pf.pointSizeAttenuation) && pf.pointSizeAttenuation.length >= 3
      ? pf.pointSizeAttenuation : [1, 0, 0];
    const mNode = app && app.f && app.f.material;
    const eCol = (mNode && (mNode.f.emissiveColor || mNode.f.baseColor)) || [1, 1, 1];
    const hasCol = !!res.geo.attributes.color;
    const opacity = mNode ? 1 - (mNode.f.transparency || 0) : 1;

    if (res.mat) res.mat.dispose();
    res.mat = new THREE.ShaderMaterial({
      uniforms: {
        uScale: { value: sf },
        uMin: { value: minP },
        uMax: { value: maxP },
        uAtt: { value: new THREE.Vector3(att[0], att[1], att[2]) },
        uColor: { value: new THREE.Color(hasCol ? 1 : eCol[0], hasCol ? 1 : eCol[1], hasCol ? 1 : eCol[2]) },
        uOpacity: { value: opacity },
      },
      vertexColors: hasCol,
      transparent: true,
      depthWrite: opacity >= 0.999,
      vertexShader: `
        uniform float uScale;
        uniform float uMin;
        uniform float uMax;
        uniform vec3 uAtt;
        varying vec3 vColor;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = length(mv.xyz);
          float denom = max(0.001, uAtt.x + uAtt.y * d + uAtt.z * d * d);
          float sz = uScale / sqrt(denom);
          gl_PointSize = clamp(sz, uMin, uMax);
          #ifdef USE_COLOR
            vColor = color;
          #else
            vColor = vec3(1.0);
          #endif
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vColor;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float r2 = dot(p, p);
          if (r2 > 0.25) discard;
          float edge = smoothstep(0.25, 0.16, r2);
          gl_FragColor = vec4(uColor * vColor, uOpacity * edge);
        }
      `,
    });
    res.mat.userData.isPointProperties = true;
    return res;
  };

  const origMakeMaterial = Body.prototype.makeMaterial;
  Body.prototype.makeMaterial = function (shape, g, app, back) {
    const m = origMakeMaterial.call(this, shape, g, app, back);
    const mat = app && app.f && app.f.material;
    if (mat && mat.type === 'PhysicalMaterial' && m && m.isMeshPhysicalMaterial) {
      const f = mat.f;
      const tt = app && app.f && app.f.textureTransform;
      if (f.normalTexture) {
        m.normalMap = this.texFor(f.normalTexture, tt);
        if (f.normalScale != null) m.normalScale.set(f.normalScale, f.normalScale);
      }
      if (f.metallicRoughnessTexture) {
        const mr = this.texFor(f.metallicRoughnessTexture, tt);
        m.metalnessMap = mr;
        m.roughnessMap = mr;
      }
      if (f.occlusionTexture) {
        m.aoMap = this.texFor(f.occlusionTexture, tt);
        if (f.occlusionStrength != null) m.aoMapIntensity = f.occlusionStrength;
      }
      if (f.emissiveTexture) {
        m.emissiveMap = this.texFor(f.emissiveTexture, tt);
      }
      if (app.f.alphaMode === 'MASK') {
        m.alphaTest = app.f.alphaCutoff ?? 0.5;
        m.transparent = false;
        m.depthWrite = true;
      } else if (app.f.alphaMode === 'OPAQUE') {
        m.transparent = false;
        m.opacity = 1;
        m.depthWrite = true;
      }
      m.needsUpdate = true;
    }
    return m;
  };

  // Record every occurrence of DEF/USE nodes in this.recs + flag castShadow/receiveShadow
  const origBuild = Body.prototype.build;
  Body.prototype.build = function (n, parent, chain) {
    const r = origBuild.call(this, n, parent, chain);
    if (r && n && n.id != null) {
      if (!this.recs) this.recs = new Map();
      const list = this.recs.get(n.id) || [];
      if (!list.includes(r)) list.push(r);
      this.recs.set(n.id, list);
      if (n.type === 'Shape' && r.meshes) {
        const casts = n.f.castShadow !== false;
        for (const m of r.meshes) {
          m.castShadow = casts;
          m.receiveShadow = true;
        }
      }
    }
    return r;
  };

  const origClearWorld = Body.prototype.clearWorld;
  Body.prototype.clearWorld = function () {
    this._clearGizmoSelection?.();
    this._clearBoundingBoxes?.();
    this._exitPathTracer?.();
    if (this._pt) { try { this._pt.dispose(); } catch { /* ignore */ } this._pt = null; }
    this._claySaved?.clear();
    if (this.recs) this.recs.clear();
    this._splatRecords = [];
    this.splats = [];
    origClearWorld.call(this);
  };

  // ---------------------------------------------------------------------------
  // 5. Camera Modes (Examine / Fly / Turntable), Curves, Ortho Toggle, Fit, Pick
  // ---------------------------------------------------------------------------
  const CURVE_FN = {
    linear: (s) => s,
    smoothstep: (s) => s * s * (3 - 2 * s),
    cubic: (s) => (s < 0.5 ? 4 * s * s * s : 1 - Math.pow(-2 * s + 2, 3) / 2),
    quintic: (s) => (s < 0.5 ? 16 * Math.pow(s, 5) : 1 - Math.pow(-2 * s + 2, 5) / 2),
    exponential: (s) => (s === 0 ? 0 : s === 1 ? 1 : s < 0.5 ? Math.pow(2, 20 * s - 10) / 2 : (2 - Math.pow(2, -20 * s + 10)) / 2),
    teleport: () => 1,
  };

  Body.prototype.bindViewpoint = function (vp, on) {
    if (!on) { vp.f.isBound = false; return; }
    const prev = this.bound;
    if (prev && prev !== vp) { prev.f.isBound = false; R.events.emit(prev, 'isBound', false); }
    this.vpKey = null;
    this.bound = vp;
    vp.f.isBound = true;
    R.events.emit(vp, 'isBound', true);
    vp.f.bindTime = (performance.timeOrigin + performance.now()) / 1000;
    const nav = this.world && this.world.nodes.find((n) => n.type === 'NavigationInfo');
    const cp = this.camPrefs || {};
    const tt = cp.curve && cp.curve !== 'auto'
      ? String(cp.curve).toUpperCase()
      : (nav ? String(nav.f.transitionType[0] || 'LINEAR').toUpperCase() : 'LINEAR');
    const dur = cp.duration != null ? Math.max(cp.duration, 0.05) : (nav ? Math.max(nav.f.transitionTime || 1, 0.05) : 0.85);
    const to = this.vpPose(vp);
    if (!prev || tt === 'TELEPORT' || !this.started || to.ortho || this.pose.ortho || to.geo || this.pose.geo) {
      this.pose = to;
      this.tr = null;
      this.started = true;
      this.applyCamera();
      this._notifyPTCamera?.();
      this.opts.onViewpointBind?.(vp);
      return;
    }
    this.tr = {
      from: { pos: this.pose.pos.slice(), q: this.pose.q.slice(), center: this.pose.center.slice(), fov: this.pose.fov },
      to,
      t0: performance.now(),
      dur: dur * 1000,
      curve: cp.curve && cp.curve !== 'auto' ? cp.curve : 'smoothstep',
      pathMode: cp.pathMode || 'spherical',
    };
    this.opts.onViewpointBind?.(vp);
  };

  Body.prototype.stepTransition = function () {
    const t = this.tr;
    if (!t) return;
    const s = Math.min(1, (performance.now() - t.t0) / Math.max(1, t.dur));
    if (s >= 1) {
      this.pose = { pos: t.to.pos.slice(), q: t.to.q.slice(), center: t.to.center.slice(), fov: t.to.fov };
      this.tr = null;
      this.applyCamera();
      this._notifyPTCamera?.();
      return;
    }
    const fn = CURVE_FN[t.curve] || CURVE_FN.smoothstep;
    const e = fn(s);
    const L = (a, b) => a + (b - a) * e;
    const center = [0, 1, 2].map((i) => L(t.from.center[i], t.to.center[i]));
    let pos;
    if (t.pathMode === 'spherical') {
      const fOff = [0, 1, 2].map((i) => t.from.pos[i] - t.from.center[i]);
      const tOff = [0, 1, 2].map((i) => t.to.pos[i] - t.to.center[i]);
      const r0 = Math.hypot(...fOff) || 1e-4;
      const r1 = Math.hypot(...tOff) || 1e-4;
      const r = L(r0, r1);
      const u0 = new THREE.Vector3(fOff[0] / r0, fOff[1] / r0, fOff[2] / r0);
      const u1 = new THREE.Vector3(tOff[0] / r1, tOff[1] / r1, tOff[2] / r1);
      const dot = Math.min(1, Math.max(-1, u0.dot(u1)));
      const dir = new THREE.Vector3();
      if (dot > 0.9995) dir.copy(u0).lerp(u1, e).normalize();
      else {
        const theta = Math.acos(dot) * e;
        const rel = u1.clone().addScaledVector(u0, -dot).normalize();
        dir.copy(u0).multiplyScalar(Math.cos(theta)).addScaledVector(rel, Math.sin(theta));
      }
      pos = [center[0] + dir.x * r, center[1] + dir.y * r, center[2] + dir.z * r];
    } else {
      pos = [0, 1, 2].map((i) => L(t.from.pos[i], t.to.pos[i]));
    }
    this.pose = { pos, center, q: R.quat.slerp(t.from.q, t.to.q, e), fov: L(t.from.fov, t.to.fov) };
    this.applyCamera();
    this._notifyPTCamera?.();
  };

  Body.prototype.orbit = function (dx, dy) {
    if (this._gizmoDragging) return;
    this.tr = null;
    const cp = this.camPrefs || {};
    const sens = (cp.orbitSensitivity ?? 1) * 0.008;
    const ySign = cp.invertY ? -1 : 1;
    const p = this.pose;
    if (this.navMode === 'fly') {
      const q = new THREE.Quaternion(p.q[0], p.q[1], p.q[2], p.q[3]);
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -dx * sens * 0.7);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      const pitch = new THREE.Quaternion().setFromAxisAngle(right, -dy * sens * 0.7 * ySign);
      q.premultiply(yaw).premultiply(pitch).normalize();
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      const dist = Math.max(1, Math.hypot(p.pos[0] - p.center[0], p.pos[1] - p.center[1], p.pos[2] - p.center[2]));
      this.pose = {
        ...p,
        q: [q.x, q.y, q.z, q.w],
        center: [p.pos[0] + fwd.x * dist, p.pos[1] + fwd.y * dist, p.pos[2] + fwd.z * dist],
      };
      this.applyCamera();
      this._notifyPTCamera?.();
      return;
    }
    const c = new THREE.Vector3(...p.center);
    const off = new THREE.Vector3(...p.pos).sub(c);
    const up = new THREE.Vector3(0, 1, 0);
    off.applyAxisAngle(up, -dx * sens);
    if (this.navMode !== 'turntable') {
      const right = new THREE.Vector3().crossVectors(up, off).normalize();
      if (right.lengthSq() > 1e-6) {
        const nextOff = off.clone().applyAxisAngle(right, -dy * sens * ySign);
        const horiz = Math.hypot(nextOff.x, nextOff.z);
        if (horiz > 0.03 * nextOff.length()) off.copy(nextOff);
      }
    } else {
      const right = new THREE.Vector3().crossVectors(up, off).normalize();
      if (right.lengthSq() > 1e-6) {
        const nextOff = off.clone().applyAxisAngle(right, -dy * sens * 0.5 * ySign);
        if (nextOff.y > 0.05 && Math.hypot(nextOff.x, nextOff.z) > 0.1 * nextOff.length()) off.copy(nextOff);
      }
    }
    const pos = c.clone().add(off);
    const m = new THREE.Matrix4().lookAt(pos, c, up);
    const q = new THREE.Quaternion().setFromRotationMatrix(m);
    this.pose = { ...p, pos: [pos.x, pos.y, pos.z], q: [q.x, q.y, q.z, q.w] };
    this.applyCamera();
    this._notifyPTCamera?.();
  };

  Body.prototype.zoom = function (f) {
    this.tr = null;
    const p = this.pose;
    if (p.ortho) {
      p.ortho.scale = Math.min(50, Math.max(0.02, (p.ortho.scale || 1) * f));
      this.applyCamera();
      this._notifyPTCamera?.();
      return;
    }
    const dist = Math.hypot(p.pos[0] - p.center[0], p.pos[1] - p.center[1], p.pos[2] - p.center[2]) || 1;
    const nextDist = Math.max(0.15, Math.min(5000, dist * f));
    const scale = nextDist / dist;
    this.pose = { ...p, pos: [0, 1, 2].map((i) => p.center[i] + (p.pos[i] - p.center[i]) * scale) };
    this.applyCamera();
    this._notifyPTCamera?.();
  };

  Body.prototype.setOrthoMode = function (on) {
    if (!this.pose) return;
    const p = this.pose;
    const isCurrentlyOrtho = !!p.ortho;
    if (!!on === isCurrentlyOrtho) return;
    this.tr = null;
    if (on) {
      const d = Math.max(0.5, Math.hypot(p.pos[0] - p.center[0], p.pos[1] - p.center[1], p.pos[2] - p.center[2]));
      const h = d * Math.tan((p.fov || 0.7854) / 2);
      const aspect = (this.canvas.clientWidth || 1) / Math.max(1, this.canvas.clientHeight || 1);
      const w = h * aspect;
      this.pose = { ...p, ortho: { f: [-w, -h, w, h], near: 0.1, far: 1e4, scale: 1 } };
    } else {
      const next = { ...p };
      delete next.ortho;
      this.pose = next;
    }
    this.applyCamera();
    this._notifyPTCamera?.();
    this.opts.onViewpointBind?.(this.bound);
  };

  Body.prototype.computeSceneBox = function () {
    const box = new THREE.Box3();
    if (!this.root) return box;
    this.root.updateMatrixWorld(true);
    const tmp = new THREE.Box3();
    this.root.traverse((o) => {
      if (!o.isMesh && !o.isPoints && !o.isLine) return;
      if (o.userData && (o.userData.aid || o.userData.sky)) return;
      let vis = true;
      for (let p = o; p; p = p.parent) if (!p.visible) { vis = false; break; }
      if (!vis) return;
      const g = o.geometry;
      if (!g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      if (g.boundingBox && !g.boundingBox.isEmpty()) {
        tmp.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
        if (isFinite(tmp.min.x) && tmp.getSize(new THREE.Vector3()).length() < 5000) {
          box.union(tmp);
        }
      }
    });
    return box;
  };

  Body.prototype.fitScene = function (viewDir) {
    const box = this.computeSceneBox();
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(0.5, size.length() * 0.5);
    const fov = this.pose?.fov || 0.7854;
    const dist = (radius / Math.sin(fov * 0.5)) * 1.15;
    let dir;
    if (viewDir) {
      dir = new THREE.Vector3(-viewDir[0], -viewDir[1], -viewDir[2]).normalize();
    } else {
      const cur = new THREE.Vector3(...(this.pose?.pos || [0, 2, 8])).sub(new THREE.Vector3(...(this.pose?.center || [0, 0, 0])));
      dir = cur.lengthSq() > 1e-4 ? cur.normalize() : new THREE.Vector3(0.28, 0.36, 0.89).normalize();
    }
    const pos = center.clone().addScaledVector(dir, dist);
    const m = new THREE.Matrix4().lookAt(pos, center, new THREE.Vector3(0, 1, 0));
    const q = new THREE.Quaternion().setFromRotationMatrix(m);
    const nextPose = { pos: [pos.x, pos.y, pos.z], center: [center.x, center.y, center.z], q: [q.x, q.y, q.z, q.w], fov };
    if (this.pose?.ortho) {
      const aspect = (this.canvas.clientWidth || 1) / Math.max(1, this.canvas.clientHeight || 1);
      nextPose.ortho = { f: [-radius * aspect, -radius, radius * aspect, radius], near: 0.1, far: 1e4, scale: 1 };
    }
    this.tr = null;
    this.pose = nextPose;
    this.applyCamera();
    this._notifyPTCamera?.();
  };

  // Focus & picking on canvas click / dblclick
  const origSetupInput = Body.prototype.setupInput;
  Body.prototype.setupInput = function () {
    origSetupInput.call(this);
    const cv = this.canvas;
    if (!cv) return;
    let downX = 0, downY = 0;
    cv.addEventListener('pointerdown', (e) => {
      if (this._gizmoDragging) {
        if (this.ptr) this.ptr.down = false;
        return;
      }
      downX = e.clientX;
      downY = e.clientY;
    }, true);
    cv.addEventListener('pointerup', (e) => {
      if (this._gizmoDragging || e.button !== 0) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      const hit = T3.pointer?.pick?.(this, e.clientX, e.clientY);
      if (hit && hit.mesh && hit.mesh.userData) {
        const chain = hit.mesh.userData.chain || [];
        const target = chain.find((x) => x && x.type === 'Transform') || chain.find((x) => x && x.type === 'Shape') || hit.mesh.userData.shape;
        if (target && this.opts.onCanvasPickNode) this.opts.onCanvasPickNode(target);
      }
    });
    cv.addEventListener('dblclick', (e) => {
      const hit = T3.pointer?.pick?.(this, e.clientX, e.clientY);
      if (!hit || !hit.point) return;
      const p = this.pose;
      const off = new THREE.Vector3(...p.pos).sub(new THREE.Vector3(...p.center));
      const newDist = Math.max(0.8, Math.min(off.length() * 0.72, 18));
      off.normalize().multiplyScalar(newDist);
      const nc = [hit.point.x, hit.point.y, hit.point.z];
      const np = [nc[0] + off.x, nc[1] + off.y, nc[2] + off.z];
      const m = new THREE.Matrix4().lookAt(new THREE.Vector3(...np), hit.point, new THREE.Vector3(0, 1, 0));
      const q = new THREE.Quaternion().setFromRotationMatrix(m);
      this.tr = null;
      this.pose = { ...p, pos: np, center: nc, q: [q.x, q.y, q.z, q.w] };
      this.applyCamera();
      this._notifyPTCamera?.();
    });
  };

  // Auto-orbit + Fly WASD/QE stepping inside frame()
  const origFrame = Body.prototype.frame;
  Body.prototype.frame = function () {
    const nowMs = performance.now();
    const dt = Math.min(0.1, (nowMs - (this._extLastT || nowMs)) / 1000);
    this._extLastT = nowMs;

    if (this._ptActive) {
      // Path-tracer drives canvas instead of EffectComposer
      const now = (performance.timeOrigin + nowMs) / 1000;
      if (this.world) { R.events.begin(now); this.stepTransition(); }
      this.updateView();
      if (this._pt && this._ptRunning) {
        const target = this._ptTargetSamples || 128;
        if (this._pt.samples < target) {
          if (this._isSoftwareWebGL) {
            if (this._ptNeedCooldown) {
              this._ptNeedCooldown = false;
              this._ptResumeAt = performance.now() + 250;
            } else if (!this._ptResumeAt || performance.now() >= this._ptResumeAt) {
              this._pt.renderSample();
              this._ptNeedCooldown = true;
            }
          } else {
            this._pt.renderSample();
          }
        }
      }
      this.stats.frames++;
      this.frameTimes.push(nowMs);
      if (this.frameTimes.length > 30) this.frameTimes.shift();
      return;
    }

    if (this.world && !this.tr && !this._gizmoDragging) {
      if (this.autoOrbit && !this.ptr?.down) {
        const speed = this.camPrefs?.autoOrbitSpeed ?? 0.32;
        const dx = (speed * dt) / Math.max(1e-4, (this.camPrefs?.orbitSensitivity ?? 1) * 0.008);
        this.orbit(dx, 0);
      }
      if (this.navMode === 'fly' && this._flyKeys && this._flyKeys.size) {
        const p = this.pose;
        const q = new THREE.Quaternion(p.q[0], p.q[1], p.q[2], p.q[3]);
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
        const up = new THREE.Vector3(0, 1, 0);
        const step = 4.2 * (this.camPrefs?.flySpeed ?? 1) * dt;
        const move = new THREE.Vector3();
        if (this._flyKeys.has('KeyW') || this._flyKeys.has('ArrowUp')) move.addScaledVector(fwd, step);
        if (this._flyKeys.has('KeyS') || this._flyKeys.has('ArrowDown')) move.addScaledVector(fwd, -step);
        if (this._flyKeys.has('KeyD') || this._flyKeys.has('ArrowRight')) move.addScaledVector(right, step);
        if (this._flyKeys.has('KeyA') || this._flyKeys.has('ArrowLeft')) move.addScaledVector(right, -step);
        if (this._flyKeys.has('KeyE') || this._flyKeys.has('Space')) move.addScaledVector(up, step);
        if (this._flyKeys.has('KeyQ') || this._flyKeys.has('ControlLeft')) move.addScaledVector(up, -step);
        if (move.lengthSq() > 0) {
          this.pose = {
            ...p,
            pos: [p.pos[0] + move.x, p.pos[1] + move.y, p.pos[2] + move.z],
            center: [p.center[0] + move.x, p.center[1] + move.y, p.center[2] + move.z],
          };
          this.applyCamera();
        }
      }
    }

    origFrame.call(this);
    if (this._bboxGroup && this._bboxGroup.visible) {
      for (const h of this._bboxHelpers || []) h.update();
    }
  };

  // ---------------------------------------------------------------------------
  // 6. Studio Post-FX Composer, PMREM Procedural IBL, Shadows, Overlays, Gizmos & Path Tracer
  // ---------------------------------------------------------------------------
  const StudioGradeShader = {
    uniforms: {
      tDiffuse: { value: null },
      uContrast: { value: 1.0 },
      uVignette: { value: 0.0 },
      uGrain: { value: 0.0 },
      uSharpen: { value: 0.0 },
      uChromatic: { value: 0.0 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float uContrast;
      uniform float uVignette;
      uniform float uGrain;
      uniform float uSharpen;
      uniform float uChromatic;
      uniform vec2 uRes;
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 texel = 1.0 / max(uRes, vec2(1.0));
        vec3 col;
        if (uChromatic > 0.0001) {
          vec2 off = (vUv - 0.5) * uChromatic;
          col = vec3(
            texture2D(tDiffuse, vUv + off).r,
            texture2D(tDiffuse, vUv).g,
            texture2D(tDiffuse, vUv - off).b
          );
        } else {
          col = texture2D(tDiffuse, vUv).rgb;
        }
        if (uSharpen > 0.001) {
          vec3 blur = 0.25 * (
            texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb +
            texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb +
            texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb +
            texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb
          );
          col = max(vec3(0.0), col + uSharpen * (col - blur));
        }
        if (abs(uContrast - 1.0) > 0.001) {
          col = max(vec3(0.0), (col - 0.5) * uContrast + 0.5);
        }
        if (uVignette > 0.001) {
          float d = length(vUv - 0.5) * 1.414;
          col *= clamp(1.0 - pow(d, 2.2) * (uVignette * 0.45), 0.15, 1.0);
        }
        if (uGrain > 0.001) {
          float rnd = fract(sin(dot(vUv * uRes + uTime, vec2(12.9898, 78.233))) * 43758.5453);
          col += (rnd - 0.5) * (uGrain * 0.005);
        }
        gl_FragColor = vec4(max(vec3(0.0), col), 1.0);
      }
    `,
  };

  function makeProceduralEnv(renderer, preset) {
    if (!renderer || preset === 'none' || preset === 'authored') return null;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();
    const palettes = {
      'observatory': { bg: [0.008, 0.014, 0.032], a: [0.35, 0.62, 1.0], b: [0.12, 0.28, 0.55], c: [0.82, 0.92, 1.0] },
      'warm-hall':   { bg: [0.024, 0.014, 0.008], a: [1.0, 0.68, 0.38],  b: [0.42, 0.22, 0.10], c: [1.0, 0.88, 0.72] },
      'neutral-grey':{ bg: [0.09,  0.095, 0.105], a: [0.95, 0.96, 1.0],  b: [0.38, 0.40, 0.44], c: [0.76, 0.78, 0.82] },
      'studio':      { bg: [0.010, 0.013, 0.022], a: [1.0, 0.96, 0.90],  b: [0.28, 0.48, 0.78], c: [1.0, 0.84, 0.62] },
    };
    const pal = palettes[preset] || palettes.studio;
    envScene.background = new THREE.Color(pal.bg[0], pal.bg[1], pal.bg[2]);
    const boxG = new THREE.BoxGeometry(1, 1, 1);
    const mkPanel = (rgb, int, pos, scale) => {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(rgb[0] * int, rgb[1] * int, rgb[2] * int) });
      const mesh = new THREE.Mesh(boxG, m);
      mesh.position.set(...pos);
      mesh.scale.set(...scale);
      envScene.add(mesh);
    };
    mkPanel(pal.a, 1.45, [0, 9, 2], [7, 0.4, 7]);
    mkPanel(pal.c, 1.15, [9, 4, 5], [0.4, 5, 5]);
    mkPanel(pal.b, 0.90, [-9, 3, -5], [0.4, 5, 6]);
    const tex = pmrem.fromScene(envScene, 0.03).texture;
    envScene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    pmrem.dispose();
    return tex;
  }

  const origInit = Body.prototype.init;
  Body.prototype.init = async function () {
    await origInit.call(this);
    patchNegativeDecayShaderChunk();

    const r = this.renderer;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    try {
      const gl = r.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rStr = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      this.adapterInfo = { renderer: rStr };
      this._isSoftwareWebGL = /swiftshader|llvmpipe|software/i.test(rStr);
    } catch { /* ignore */ }
    this._iblCache = new Map();
    this._claySaved = new Map();
    this._bboxHelpers = [];

    // Setup EffectComposer if JSM passes exist
    if (JSM.EffectComposer && JSM.RenderPass && JSM.OutputPass) {
      const w = this.canvas.clientWidth || this.canvas.width || 640;
      const h = this.canvas.clientHeight || this.canvas.height || 480;
      const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 0 });
      const composer = new JSM.EffectComposer(r, rt);
      composer.setPixelRatio(r.getPixelRatio());
      composer.setSize(w, h);
      const renderPass = new JSM.RenderPass(this.scene, this.cam);
      const bloomPass = JSM.UnrealBloomPass ? new JSM.UnrealBloomPass(new THREE.Vector2(w, h), 0.18, 0.35, 1.1) : null;
      if (bloomPass) bloomPass.enabled = false;
      const gradePass = JSM.ShaderPass ? new JSM.ShaderPass(StudioGradeShader) : null;
      const outputPass = new JSM.OutputPass();
      const fxaaPass = (JSM.ShaderPass && JSM.FXAAShader) ? new JSM.ShaderPass(JSM.FXAAShader) : null;
      if (fxaaPass) {
        fxaaPass.uniforms['resolution'].value.set(1 / Math.max(1, w * r.getPixelRatio()), 1 / Math.max(1, h * r.getPixelRatio()));
      }
      composer.addPass(renderPass);
      if (bloomPass) composer.addPass(bloomPass);
      if (gradePass) composer.addPass(gradePass);
      composer.addPass(outputPass);
      if (fxaaPass) composer.addPass(fxaaPass);
      this.composer = composer;
      this._passes = { renderPass, bloomPass, gradePass, outputPass, fxaaPass };
    }
    return this;
  };

  const origFit = Body.prototype.fit;
  Body.prototype.fit = function () {
    origFit.call(this);
    const r = this.renderer;
    if (!r) return;
    const w = this.canvas.clientWidth || this.canvas.width || 640;
    const h = this.canvas.clientHeight || this.canvas.height || 480;
    const pr = r.getPixelRatio();
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      if (this._passes?.bloomPass) this._passes.bloomPass.setSize(w, h);
      if (this._passes?.gradePass) this._passes.gradePass.uniforms.uRes.value.set(w * pr, h * pr);
      if (this._passes?.fxaaPass) this._passes.fxaaPass.uniforms['resolution'].value.set(1 / Math.max(1, w * pr), 1 / Math.max(1, h * pr));
    }
  };

  const origApplyCamera = Body.prototype.applyCamera;
  Body.prototype.applyCamera = function () {
    origApplyCamera.call(this);
    if (this._passes?.renderPass) this._passes.renderPass.camera = this.cam;
    if (this._gizmo) this._gizmo.camera = this.cam;
    if (this._ptActive && this._pt) {
      const p = this.pose;
      const key = p ? `${p.pos.join(',')}|${p.q.join(',')}|${p.fov}|${!!p.ortho}|${p.ortho ? p.ortho.scale : ''}` : '';
      if (key !== this._ptLastCamKey) {
        this._ptLastCamKey = key;
        this._pt.setCamera(this.cam);
      }
    }
  };

  const origRenderAll = Body.prototype.renderAll;
  Body.prototype.renderAll = function () {
    if (this._ptActive) return;
    if (this.composer && (!this.passes || !this.passes.length)) {
      if (this._passes?.renderPass) this._passes.renderPass.camera = this.cam;
      if (this._passes?.gradePass) this._passes.gradePass.uniforms.uTime.value = performance.now() * 0.001;
      this.composer.render();
      return;
    }
    origRenderAll.call(this);
  };

  Body.prototype._clearBoundingBoxes = function () {
    if (this._bboxGroup) {
      this._bboxGroup.removeFromParent();
      for (const h of this._bboxHelpers || []) h.dispose();
      this._bboxHelpers = [];
      this._bboxGroup = null;
    }
  };

  Body.prototype._clearGizmoSelection = function () {
    if (this._gizmo) {
      this._gizmo.detach();
      this._gizmo.getHelper().visible = false;
    }
    this._gizmoTarget = null;
  };

  Body.prototype.attachGizmoToX3DNode = function (node, onSync) {
    this._gizmoSyncCb = onSync || null;
    if (!JSM.TransformControls || !this.scene || !this.cam) return;
    if (!this._gizmo) {
      const tc = new JSM.TransformControls(this.cam, this.canvas);
      const helper = tc.getHelper();
      helper.traverse((o) => { o.userData.aid = true; });
      helper.name = '__studio-gizmo';
      this.scene.add(helper);
      tc.addEventListener('dragging-changed', (ev) => {
        this._gizmoDragging = !!ev.value;
      });
      tc.addEventListener('objectChange', () => {
        const tgt = this._gizmoTarget;
        if (!tgt || !tgt.node || !tgt.obj) return;
        const o = tgt.obj;
        const n = tgt.node;
        if (n.type === 'Transform' || n.type === 'HAnimJoint' || n.type === 'HAnimSite') {
          const p = o.position, q = o.quaternion, s = o.scale;
          const qn = q.clone().normalize();
          const ang = 2 * Math.acos(Math.min(1, Math.max(-1, qn.w)));
          const sinH = Math.sqrt(Math.max(0, 1 - qn.w * qn.w));
          const axis = sinH < 1e-6 ? [0, 0, 1] : [qn.x / sinH, qn.y / sinH, qn.z / sinH];
          n.f.translation = [+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4)];
          n.f.rotation = [+axis[0].toFixed(5), +axis[1].toFixed(5), +axis[2].toFixed(5), +ang.toFixed(5)];
          n.f.scale = [+s.x.toFixed(4), +s.y.toFixed(4), +s.z.toFixed(4)];
          n.version = (n.version || 0) + 1;
          o.updateMatrix();
          o.matrixWorldNeedsUpdate = true;
        }
        this._gizmoSyncCb?.(n);
      });
      this._gizmo = tc;
    }

    if (!node) {
      this._clearGizmoSelection();
      return;
    }
    const recs = this.recs?.get(node.id) || (this.rec.get(node.id) ? [this.rec.get(node.id)] : []);
    const rec = recs.find((r) => r && r.tn);
    if (!rec || !rec.tn) {
      this._clearGizmoSelection();
      return;
    }
    const o = rec.tn;
    // Decompose matrix if matrixAutoUpdate was false so TransformControls reads accurate TRS
    if (!o.matrixAutoUpdate) {
      o.matrix.decompose(o.position, o.quaternion, o.scale);
      o.matrixAutoUpdate = true;
    }
    this._gizmoTarget = { node, obj: o };
    const mode = this._acc?.gizmoMode || 'none';
    this._gizmo.camera = this.cam;
    if (mode !== 'none') {
      const mapMode = mode === 'position' ? 'translate' : mode === 'rotation' ? 'rotate' : 'scale';
      this._gizmo.setMode(mapMode);
      this._gizmo.attach(o);
      this._gizmo.getHelper().visible = true;
    } else {
      this._gizmo.detach();
      this._gizmo.getHelper().visible = false;
    }
  };

  Body.prototype.applyAccoutrements = function (acc) {
    this._acc = acc;
    const r = this.renderer;
    if (!r) return;

    // 1. Tone Mapping & Exposure
    this.setTone(acc.tone || 'neutral');
    r.toneMappingExposure = acc.exposure ?? 1.0;

    // 2. Hardware Scale / MSAA target
    if (acc.hardwareScale) {
      r.setPixelRatio(Math.min(2, (window.devicePixelRatio || 1) * acc.hardwareScale));
    }
    if (this.composer && this.composer.renderTarget1) {
      const wantSamples = acc.msaaSamples >= 4 ? 4 : acc.msaaSamples >= 2 ? 2 : 0;
      if (this.composer.renderTarget1.samples !== wantSamples) {
        this.composer.renderTarget1.samples = wantSamples;
        this.composer.renderTarget2.samples = wantSamples;
        this.composer.reset();
      }
    }

    // 3. Post-Processing Passes
    if (this._passes?.bloomPass) {
      this._passes.bloomPass.enabled = !!acc.bloom;
      this._passes.bloomPass.threshold = acc.bloomThreshold ?? 1.1;
      this._passes.bloomPass.strength = acc.bloomWeight ?? 0.18;
      this._passes.bloomPass.radius = (acc.bloomKernel ?? 48) / 100;
    }
    if (this._passes?.gradePass) {
      const u = this._passes.gradePass.uniforms;
      u.uContrast.value = acc.contrast ?? 1.0;
      u.uVignette.value = acc.vignette ? (acc.vignetteWeight ?? 1.3) : 0.0;
      u.uGrain.value = acc.grain ? (acc.grainIntensity ?? 5) : 0.0;
      u.uSharpen.value = acc.sharpen ? 0.35 : 0.0;
      u.uChromatic.value = acc.chromaticAberration ? 0.0025 : 0.0;
    }
    if (this._passes?.fxaaPass) {
      this._passes.fxaaPass.enabled = !!acc.fxaa;
    }

    // 4. Procedural IBL Environment (only overrides if no authored EnvironmentLight is active or preset != 'authored')
    const preset = acc.envPreset || 'studio';
    if (!this._ptActive) {
      if (preset === 'authored') {
        this.scene.environment = this.envNode && this.envNode.f.on !== false ? (this.envCube || null) : null;
        this.scene.environmentIntensity = this.envNode ? (this.envNode.f.intensity ?? 1.0) : (acc.envIntensity ?? 0.45);
      } else if (preset === 'none') {
        this.scene.environment = null;
      } else {
        let envTex = this._iblCache.get(preset);
        if (!envTex) {
          envTex = makeProceduralEnv(r, preset);
          if (envTex) this._iblCache.set(preset, envTex);
        }
        this.scene.environment = envTex || null;
        this.scene.environmentIntensity = acc.envIntensity ?? 0.45;
      }
    }

    // 5. Headlight
    if (this.headlight) {
      if (acc.headlight === 'on') this.headlight.visible = true;
      else if (acc.headlight === 'off') this.headlight.visible = false;
      else this.applyNavigation();
      this.headlight.intensity = Math.PI * (acc.headlightIntensity ?? 1.0);
    }

    // 6. Shadows
    const shOn = !!acc.shadows;
    r.shadowMap.enabled = shOn;
    r.shadowMap.type = THREE.PCFShadowMap;
    const shRes = acc.shadowResolution || 1024;
    for (const l of this.lights || []) {
      if (!l) continue;
      if (l.isDirectionalLight || l.isSpotLight) {
        const nodeShadow = l.userData?.node?.f?.shadows !== false;
        l.castShadow = shOn && nodeShadow;
        if (l.castShadow && l.shadow) {
          if (l.shadow.mapSize.width !== shRes) {
            l.shadow.mapSize.set(shRes, shRes);
            if (l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; }
          }
          if (l.isDirectionalLight) {
            const sc = l.shadow.camera;
            sc.left = -9; sc.right = 9; sc.top = 9; sc.bottom = -9;
            sc.near = 0.5; sc.far = 120;
            sc.updateProjectionMatrix();
            l.shadow.bias = -0.0005;
          }
        }
      }
    }

    // 7. Ground Grid
    if (acc.showGrid) {
      if (!this._gridHelper) {
        const g = new THREE.GridHelper(24, 24, 0x3b82f6, 0x1e293b);
        g.name = '__studio-grid';
        g.userData.aid = true;
        g.traverse((o) => { o.userData.aid = true; });
        this.scene.add(g);
        this._gridHelper = g;
      }
      const box = this.computeSceneBox();
      this._gridHelper.position.y = !box.isEmpty() && Math.abs(box.min.y) < 30 ? box.min.y - 0.005 : 0;
      this._gridHelper.visible = true;
    } else if (this._gridHelper) {
      this._gridHelper.visible = false;
    }

    // 8. Wireframe & Clay Matte
    if (this.root) {
      if (acc.clayMode) {
        if (!this._clayMat) {
          this._clayMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.72, metalness: 0.06, side: THREE.DoubleSide });
        }
        this._clayMat.wireframe = !!acc.wireframe;
        this.root.traverse((o) => {
          if (!o.isMesh || o.userData?.aid || o.userData?.isGaussianSplat) return;
          if (!this._claySaved.has(o)) this._claySaved.set(o, o.material);
          o.material = this._clayMat;
        });
      } else {
        for (const [o, origM] of this._claySaved.entries()) {
          o.material = origM;
        }
        this._claySaved.clear();
        this.root.traverse((o) => {
          if (!o.isMesh || o.userData?.aid || o.userData?.isGaussianSplat) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m && 'wireframe' in m) m.wireframe = !!acc.wireframe;
          }
        });
      }
    }

    // 9. Bounding Boxes
    this._clearBoundingBoxes();
    if (acc.boundingBoxes && this.root) {
      const grp = new THREE.Group();
      grp.name = '__studio-bboxes';
      grp.userData.aid = true;
      this.root.traverse((o) => {
        if (!o.isMesh || o.userData?.aid || !o.visible) return;
        const h = new THREE.BoxHelper(o, 0x38bdf8);
        h.userData.aid = true;
        grp.add(h);
        this._bboxHelpers.push(h);
      });
      this.scene.add(grp);
      this._bboxGroup = grp;
    }

    // 10. Gizmo mode update
    if (this._gizmo) {
      const mode = acc.gizmoMode || 'none';
      if (mode === 'none' || !this._gizmoTarget) {
        this._gizmo.detach();
        this._gizmo.getHelper().visible = false;
      } else {
        const mapMode = mode === 'position' ? 'translate' : mode === 'rotation' ? 'rotate' : 'scale';
        this._gizmo.setMode(mapMode);
        this._gizmo.attach(this._gizmoTarget.obj);
        this._gizmo.getHelper().visible = true;
      }
    }
  };

  // ---------------------------------------------------------------------------
  // 7. GPU Path Tracer Integration (three-gpu-pathtracer 0.0.28 + three-mesh-bvh)
  // ---------------------------------------------------------------------------
  Body.prototype._notifyPTCamera = function () {
    if (this._ptActive && this._pt) {
      this._pt.updateCamera();
    }
  };

  Body.prototype._exitPathTracer = function () {
    if (!this._ptActive) return;
    this._ptActive = false;
    this._ptRunning = false;
    this._ptLastCamKey = '';

    const snap = this._ptSnapshot;
    if (snap) {
      for (const [mesh, origMat] of snap.materials.entries()) {
        if (mesh.material && mesh.material !== origMat && mesh.material.dispose) mesh.material.dispose();
        mesh.material = origMat;
      }
      for (const m of snap.hiddenSplats) m.visible = true;
      for (const [light, st] of snap.lights.entries()) {
        light.visible = st.visible;
        light.intensity = st.intensity;
        light.decay = st.decay;
        light.distance = st.distance;
      }
      if (this.ambient) {
        this.ambient.visible = snap.ambVisible;
        this.ambient.intensity = snap.ambIntensity;
      }
      if (snap.bgGroup && !snap.bgGroup.parent) this.scene.add(snap.bgGroup);
      this.scene.background = snap.background;
      this.scene.environment = snap.environment;
      this.scene.environmentIntensity = snap.envIntensity;
      this.scene.fog = snap.fog;
      if (this.renderer && snap.outputColorSpace) {
        this.renderer.outputColorSpace = snap.outputColorSpace;
      }
      this._ptSnapshot = null;
    }
    if (this._acc) this.applyAccoutrements(this._acc);
  };

  Body.prototype.configurePathTracer = function (opts) {
    const cfg = opts || {};
    const isSoftware = !!this._isSoftwareWebGL;
    if (this._pt) {
      this._pt.bounces = isSoftware ? Math.min(cfg.bounces ?? 5, 3) : (cfg.bounces ?? 5);
      const t = isSoftware ? Math.min(Math.max(cfg.tiles ?? 2, 2), 2) : (cfg.tiles ?? 2);
      this._pt.tiles.set(t, t);
      this._pt.renderScale = isSoftware ? Math.min(cfg.renderScale ?? 1, 0.35) : (cfg.renderScale ?? 1);
    }
    this._ptThrottleMs = isSoftware ? 60 : 0;
    this._ptTargetSamples = cfg.samples ?? 128;
  };

  Body.prototype.setPathTracer = function (enabled, opts) {
    const cfg = opts || {};
    if (!enabled) {
      this._exitPathTracer();
      return { active: false, samples: 0 };
    }
    if (!PT_LIB.WebGLPathTracer) {
      throw new Error('WebGLPathTracer module is not loaded');
    }
    if (this._ptActive) return { active: true, samples: this._pt?.samples || 0 };

    // Cleanly detach gizmo & clay/bbox aids so BVH doesn't trace studio overlays
    this._clearBoundingBoxes();
    if (this._gridHelper) this._gridHelper.visible = false;
    if (this._gizmo) { this._gizmo.detach(); this._gizmo.getHelper().visible = false; }

    // Restore clay overrides before snapshotting
    for (const [o, origM] of this._claySaved.entries()) o.material = origM;
    this._claySaved.clear();

    const snap = {
      materials: new Map(),
      hiddenSplats: [],
      lights: new Map(),
      ambVisible: this.ambient ? this.ambient.visible : false,
      ambIntensity: this.ambient ? this.ambient.intensity : 0,
      bgGroup: this.bgGroup || null,
      background: this.scene.background,
      environment: this.scene.environment,
      envIntensity: this.scene.environmentIntensity,
      fog: this.scene.fog,
      outputColorSpace: this.renderer ? this.renderer.outputColorSpace : THREE.LinearSRGBColorSpace,
    };
    this._ptSnapshot = snap;

    const convCache = new Map();
    this.scene.traverse((o) => {
      if (o.isAmbientLight) {
        o.visible = false;
        o.intensity = 0;
      }
      if (o.isPointLight || o.isSpotLight || o.isDirectionalLight) {
        snap.lights.set(o, { visible: o.visible, intensity: o.intensity, decay: o.decay, distance: o.distance });
        if (o.intensity === 0) o.visible = false;
        const n = o.userData && o.userData.node;
        if (n && o.isDirectionalLight) o.intensity = n.f.intensity;
        if (n && (o.isPointLight || o.isSpotLight)) {
          const f = n.f;
          const a = f.attenuation || [1, 0, 0];
          const I = f.intensity;
          if (a[1] === 0 && a[2] === 0) { o.decay = 0; o.intensity = I / Math.max(a[0], 1e-6); }
          else if (a[0] === 0 && a[1] === 0) { o.decay = 2; o.intensity = I / Math.max(a[2], 1e-6); }
          else if (a[0] === 0 && a[2] === 0) { o.decay = 1; o.intensity = I / Math.max(a[1], 1e-6); }
          else { const d = f.radius > 0 ? f.radius * 0.5 : 5; o.decay = 2; o.intensity = I / Math.max(a[0] + a[1] * d + a[2] * d * d, 1e-6) * d * d; }
          o.distance = 0;
        }
      }
      if (!o.isMesh || o.userData?.aid || o.userData?.sky) return;
      if (o.userData?.isGaussianSplat || o.userData?.wide || o.userData?.hatchOf) {
        if (o.visible) { o.visible = false; snap.hiddenSplats.push(o); }
        return;
      }
      const m = o.material;
      if (!m || Array.isArray(m)) return;
      if (m.isShaderMaterial || m.isRawShaderMaterial) {
        if (o.visible) { o.visible = false; snap.hiddenSplats.push(o); }
        return;
      }
      if (m.isMeshPhysicalMaterial || m.isMeshStandardMaterial) {
        // Clone without xiteGamma22 onBeforeCompile so path tracer traces clean linear PBR
        if (!convCache.has(m)) {
          const p = m.clone();
          p.onBeforeCompile = () => {};
          p.customProgramCacheKey = () => 'pt-std';
          convCache.set(m, p);
        }
        snap.materials.set(o, m);
        o.material = convCache.get(m);
      } else if (m.isMeshPhongMaterial || m.isMeshLambertMaterial) {
        if (!convCache.has(m)) {
          const p = new THREE.MeshPhysicalMaterial({
            color: m.color.clone().multiplyScalar(Math.PI),
            emissive: m.emissive.clone(),
            emissiveIntensity: m.emissiveIntensity ?? 1,
            map: m.map,
            side: m.side,
            roughness: 1 - Math.min(0.9, (m.shininess || 30) / 128),
            metalness: 0,
            transparent: m.transparent,
            opacity: m.opacity,
          });
          convCache.set(m, p);
        }
        snap.materials.set(o, m);
        o.material = convCache.get(m);
      } else if (m.isMeshBasicMaterial) {
        if (!convCache.has(m)) {
          const p = new THREE.MeshPhysicalMaterial({
            color: 0x000000,
            emissive: m.color.clone(),
            emissiveIntensity: 1,
            side: m.side,
          });
          convCache.set(m, p);
        }
        snap.materials.set(o, m);
        o.material = convCache.get(m);
      }
    });

    if (this.bgGroup && this.bgGroup.parent) this.bgGroup.removeFromParent();
    const bgn = this.world && this.world.nodes.find((n) => n.type === 'Background');
    const sky = bgn && bgn.f.skyColor && bgn.f.skyColor.length ? bgn.f.skyColor[0] : [0.02, 0.03, 0.05];
    this.scene.background = new THREE.Color(sky[0], sky[1], sky[2]);
    this.scene.environment = (this.envCube && this.envCube.isCubeTexture) ? this.envCube : null;
    this.scene.fog = null;
    this.scene.updateMatrixWorld(true);
    this.cam.updateMatrixWorld(true);

    if (!this._pt) {
      this._pt = new PT_LIB.WebGLPathTracer(this.renderer);
      this._pt.filterGlossyFactor = 0.5;
      this._pt.minSamples = 0;
      this._pt.renderDelay = 0;
      this._pt.fadeDuration = 0;
      this._pt.rasterizeScene = false;
      this._pt.dynamicLowRes = false;
    }
    if (this.renderer) {
      // Path tracer outputs through ClampedInterpolationMaterial using linearToOutputTexel
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    this.configurePathTracer(cfg);
    this._ptLastSampleMs = 0;
    this._ptNeedCooldown = false;
    this._ptResumeAt = 0;
    const p = this.pose;
    this._ptLastCamKey = p ? `${p.pos.join(',')}|${p.q.join(',')}|${p.fov}|${!!p.ortho}|${p.ortho ? p.ortho.scale : ''}` : '';

    this._pt.setScene(this.scene, this.cam);
    this._ptActive = true;
    this._ptRunning = true;
    return { active: true, samples: this._pt.samples || 0 };
  };

  Body.prototype.resetPathTracerSamples = function () {
    if (this._ptActive && this._pt) this._pt.reset();
  };

  Body.prototype.dispose = function () {
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
    try { this.clearWorld(); } catch { /* ignore */ }
    if (this._gizmo) { try { this._gizmo.dispose(); } catch { /* ignore */ } this._gizmo = null; }
    if (this._gridHelper) {
      this._gridHelper.removeFromParent();
      this._gridHelper.geometry?.dispose?.();
      this._gridHelper.material?.dispose?.();
      this._gridHelper = null;
    }
    if (this._clayMat) { this._clayMat.dispose(); this._clayMat = null; }
    if (this._iblCache) {
      for (const tex of this._iblCache.values()) tex?.dispose?.();
      this._iblCache.clear();
    }
    if (this._pt) { try { this._pt.dispose(); } catch { /* ignore */ } this._pt = null; }
    if (this.composer) { try { this.composer.dispose(); } catch { /* ignore */ } this.composer = null; }
    if (this.renderer) { try { this.renderer.dispose(); } catch { /* ignore */ } }
  };
})(typeof window !== 'undefined' ? window : globalThis);
