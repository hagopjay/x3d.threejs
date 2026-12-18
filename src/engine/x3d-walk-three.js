// Extracted from x3d.loom/x3d.export/src/walk-three.js
/* x3d.export walker for three.js: a THREE scene graph -> writer IR. It reads engine state only (matrices, BufferGeometry,
   materials, lights, the camera, scene.background, scene.fog). It never reads userData, so a scene whose tags were
   stripped exports the same as one with tags (tools/roundtrip.js checks it). What the engine holds that X3D 4.0 cannot,
   or what X3D needed that the engine dropped, goes in `losses`, one line each, never silently.

   Conventions (opts.convention): how the scene encodes X3D numbers. Each pair is decode-here / encode-there, and the
   encode side is named so a change on one side names the other (docs/IO_SYNC.md rule 3 of x3d-blender-io).
     'bridge'   the x3d.loom three.js bridge body (src/body-three.js): lights x PI with attenuation packed in `decay`
                (buildLight/refreshLight), Phong shininess x 128 x 4 (refreshPhong, opts.shininessScale), FogExp2.density
                = visibilityRange (makeFog), the X3D ambient folded into one AmbientLight (refreshAmbient), the sky as a
                vertex-coloured sphere (nodes/Background.js backdrop.sphere), light names = DEF + '-light', shape groups
                'shape-' + (DEF or id), group names = DEF or the X3D type
     'physical' any other three.js scene (GLTFLoader, hand-built): physical light units (x PI), decay as an exponent,
                shininess x 128, fog as three defines it
   opts.onMaterial(threeMaterial, irMaterial): called once per material written, so a caller can give it a DEF (the glTF -> X3D
   behaviour reader names materials that ROUTEs target) */
(function (G) {
  function walkThree(o) {
    const T = o.THREE || G.THREE, CAT = G.X3DCAT;
    const conv = o.convention || 'physical', BR = conv === 'bridge', losses = [], L = (m) => { if (!losses.includes(m)) losses.push(m); };
    const PI = Math.PI, SHIN = BR ? 128 * (o.shininessScale || 4) : 128;
    const isType = (s) => !!(CAT && CAT.nodes[s]);
    const skip = new Set(o.skip || []); if (o.headlight) { skip.add(o.headlight); if (o.headlight.target) skip.add(o.headlight.target); }
    const targets = new Set(); (o.root || o.scene).traverse((x) => { if (x.isLight && x.target) targets.add(x.target); });
    const ambients = o.ambient ? [].concat(o.ambient) : [];
    const r3 = (c) => [c.r, c.g, c.b];
    const near = (a, b, e = 1e-6) => a.every((x, i) => Math.abs(x - b[i]) <= e);

    /* names: undo the body's decorations where they were made (IO_SYNC rule 2); a name that is an X3D type name was a default, not a DEF */
    function defOf(x, kind) {
      let n = x.name || ''; if (!n) return null;
      if (BR && kind === 'light') n = n.replace(/-light$/, '');
      if (BR && kind === 'shape') { if (!n.startsWith('shape-')) return null; n = n.slice(6); if (/^\d+$/.test(n)) return null; }
      if (n === 'x3d-root' || isType(n)) return null;
      return n;
    }
    function axisAngle(q) {
      q = q.clone().normalize(); if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      const s = Math.sqrt(Math.max(0, 1 - q.w * q.w)), a = 2 * Math.acos(Math.min(1, q.w));
      return s < 1e-9 || a < 1e-9 ? [0, 0, 1, 0] : [q.x / s, q.y / s, q.z / s, a];
    }
    /* float32 residue (x3d-blender-io batch 12): a translation component more than a million times smaller than the largest of
       its vector, or under 1e-6 when all are, is the remainder of a parent's inverse, not a placement; a rotation under 1e-6 rad and a
       scale within 1e-6 of 1 likewise. Without this each round trip wraps the shape in one more Transform (FM 613). */
    const clean = (f) => { const t = f.translation, big = Math.max(...t.map(Math.abs)); f.translation = t.map((v) => (Math.abs(v) < Math.max(1e-6, big * 1e-6) ? 0 : v));
      if (Math.abs(f.rotation[3]) < 1e-6) f.rotation = [0, 0, 1, 0]; f.scale = f.scale.map((v) => (Math.abs(v - 1) < 1e-6 ? 1 : v));
      return f.translation.every((v) => v === 0) && f.rotation[3] === 0 && f.scale.every((v) => v === 1); };
    function localMatrix(x) { if (x.matrixAutoUpdate) x.updateMatrix(); return x.matrix; }
    function transformFields(m, what) {
      const t = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3(); m.decompose(t, q, s);
      const back = new T.Matrix4().compose(t, q, s), e = m.elements, b = back.elements; let d = 0; for (let i = 0; i < 16; i++) d = Math.max(d, Math.abs(e[i] - b[i]));
      if (d > 1e-5 * Math.max(1, ...e.map(Math.abs))) L('Transform: shear in ' + what + ' dropped (TRS decomposition; X3D needs scaleOrientation, not yet solved)');
      const f = { translation: [t.x, t.y, t.z], rotation: axisAngle(q), scale: [s.x, s.y, s.z] }; clean(f); return f;
    }
    const isIdentity = (m) => { if (m.equals(new T.Matrix4())) return true; const t = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3(); m.decompose(t, q, s); return clean({ translation: [t.x, t.y, t.z], rotation: axisAngle(q), scale: [s.x, s.y, s.z] }); };
    (o.root || o.scene).updateMatrixWorld(true);

    /* ------------------------------------------------------------ geometry */
    const arr = (attr, n) => { const out = new Array(attr.count * n); for (let i = 0; i < attr.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = attr.getComponent(i, k); return out; };
    function primitive(g) {
      const p = g.parameters; if (!p) return null;
      if (g.type === 'BoxGeometry') return { type: 'Box', f: { size: [p.width, p.height, p.depth] } };
      if (g.type === 'SphereGeometry' && p.phiLength >= 2 * PI - 1e-6 && p.thetaLength >= PI - 1e-6) return { type: 'Sphere', f: { radius: p.radius } };
      if (g.type === 'CylinderGeometry' && p.thetaLength >= 2 * PI - 1e-6) {
        if (Math.abs(p.radiusTop - p.radiusBottom) < 1e-9) return { type: 'Cylinder', f: { radius: p.radiusTop, height: p.height, top: !p.openEnded, bottom: !p.openEnded } };
        if (p.radiusTop === 0) return { type: 'Cone', f: { bottomRadius: p.radiusBottom, height: p.height, bottom: !p.openEnded } };
      }
      if (g.type === 'ConeGeometry') return { type: 'Cone', f: { bottomRadius: p.radius, height: p.height, bottom: !p.openEnded } };
      return null;
    }
    function colorNode(g, m) {
      const c = g.attributes.color; if (!c || !(m && m.vertexColors)) return null;
      return c.itemSize === 4 ? { type: 'ColorRGBA', f: { color: arr(c, 4) } } : { type: 'Color', f: { color: arr(c, 3) } };
    }
    function triGeometry(g, mat, range) {
      const prim = !range && primitive(g); if (prim) { prim.f.solid = mat && mat.side === T.FrontSide; return prim; }
      const pos = g.attributes.position; if (!pos) return null;
      const f = { coord: { type: 'Coordinate', f: { point: arr(pos, 3) } } };
      if (g.attributes.normal) f.normal = { type: 'Normal', f: { vector: arr(g.attributes.normal, 3) } };
      if (g.attributes.uv) f.texCoord = { type: 'TextureCoordinate', f: { point: arr(g.attributes.uv, 2) } };
      const col = colorNode(g, mat); if (col) f.color = col;
      if (g.morphAttributes && Object.keys(g.morphAttributes).length) L('BufferGeometry: morph targets not written (L2: CoordinateInterpolator)');
      if (g.attributes.uv1 || g.attributes.uv2) L('BufferGeometry: second UV set not written (L2: MultiTextureCoordinate)');
      const side = mat ? mat.side : T.FrontSide;
      f.solid = side !== T.DoubleSide; f.ccw = side !== T.BackSide;
      if (g.index) { let idx = Array.from(g.index.array); if (range) idx = idx.slice(range.start, range.start + range.count); return { type: 'IndexedTriangleSet', f: Object.assign(f, { index: idx }) }; }
      if (range) L('BufferGeometry: a draw group on non-indexed geometry written whole');
      return { type: 'TriangleSet', f };
    }
    function lineGeometry(g, x, mat) {
      const pos = g.attributes.position; if (!pos) return null;
      const n = pos.count, ix = g.index ? Array.from(g.index.array) : [...Array(n).keys()], segs = [];
      if (x.isLineSegments) for (let i = 0; i + 1 < ix.length; i += 2) segs.push([ix[i], ix[i + 1]]);
      else { for (let i = 0; i + 1 < ix.length; i++) segs.push([ix[i], ix[i + 1]]); if (x.isLineLoop && ix.length > 2) segs.push([ix[ix.length - 1], ix[0]]); }
      const ci = []; let last = null;   // join a segment that starts where the previous ended into one polyline
      for (const [a, b] of segs) { if (last !== null && a === last) ci.push(b); else { if (ci.length) ci.push(-1); ci.push(a, b); } last = b; }
      const f = { coord: { type: 'Coordinate', f: { point: arr(pos, 3) } }, coordIndex: ci };
      const col = colorNode(g, mat); if (col) f.color = col;
      return { type: 'IndexedLineSet', f };
    }
    /* a line wider than a pixel, as the bridge draws it (wideLines): not a THREE line but a mesh of one quad per segment, widened by its
       shader. Read as triangles the quads have no area. A segment runs from vertex 4i to vertex 4i+2, so its ends are the even vertices. */
    const isWide = (g, m) => BR && !!(m && m.isShaderMaterial && m.uniforms.width && m.uniforms.diffuse && g.attributes.other && g.attributes.side);
    function wideGeometry(g, mat) {
      const ends = new T.BufferGeometry();
      for (const name of ['position', 'color']) { const a = g.attributes[name]; if (!a) continue; const out = [];
        for (let v = 0; v < a.count; v += 2) for (let k = 0; k < a.itemSize; k++) out.push(a.getComponent(v, k)); ends.setAttribute(name, new T.Float32BufferAttribute(out, a.itemSize)); }
      return lineGeometry(ends, { isLineSegments: true }, mat);
    }
    function pointGeometry(g, mat) {
      const pos = g.attributes.position; if (!pos) return null;
      const f = { coord: { type: 'Coordinate', f: { point: arr(pos, 3) } } }, col = colorNode(g, mat); if (col) f.color = col;
      return { type: 'PointSet', f };
    }

    /* ------------------------------------------------------------ appearance */
    const texMemo = new Map();
    function texture(t) {
      if (!t) return null; if (texMemo.has(t)) return texMemo.get(t);
      let n = null;
      if (t.isCubeTexture) L('CubeTexture on a material: not written (L2: ComposedCubeMapTexture)');
      else if (t.isDataTexture && t.image && t.image.data) {
        const { width: w, height: h, data } = t.image, bpp = data.length / (w * h), comps = bpp >= 4 ? 4 : bpp >= 3 ? 3 : bpp, px = [w, h, comps];
        for (let i = 0; i < w * h; i++) { let v = 0; for (let k = 0; k < comps; k++) v = v * 256 + Math.round(data[i * bpp + k] * (data instanceof Float32Array ? 255 : 1)); px.push(v); }
        n = { type: 'PixelTexture', f: { image: px } };
      } else if (t.image) {
        const im = t.image, src = (im.currentSrc || im.src || '');
        if (src && !src.startsWith('blob:')) n = { type: 'ImageTexture', f: { url: [o.relativeUrl ? o.relativeUrl(src) : src] } };
        else if (typeof document !== 'undefined' && (im.width || im.videoWidth)) {
          const c = document.createElement('canvas'); c.width = im.width || im.videoWidth; c.height = im.height || im.videoHeight;
          try { c.getContext('2d').drawImage(im, 0, 0); n = { type: 'ImageTexture', f: { url: [c.toDataURL('image/png')] } }; } catch (e) { L('texture: image could not be read back (' + String(e).slice(0, 60) + ')'); }
        } else L('texture: no image source to write');
        if (im.videoWidth) L('VideoTexture written as one frame (L2: MovieTexture)');
      }
      if (n && t.wrapS !== undefined) { n.f.repeatS = t.wrapS === T.RepeatWrapping; n.f.repeatT = t.wrapT === T.RepeatWrapping; if (t.wrapS === T.MirroredRepeatWrapping) L('texture: mirrored repeat written as repeat'); }
      if (n && t.flipY === false && n.type === 'ImageTexture') L('texture: flipY false (glTF convention) written as an X3D image, which is read bottom-up');
      texMemo.set(t, n); return n;
    }
    /* inverse of the bridge's texFor (and of three's own offset/repeat/rotation): the uv matrix is -C S R C T with C free, so C = 0 and
       M = S R T: scale from the row lengths of the linear part, rotation from its normalised rows, translation = (S R)^-1 t. A shear has no X3D form. */
    function textureTransform(t) {
      if (!t) return null; if (t.matrixAutoUpdate) t.updateMatrix(); const e = t.matrix.elements;
      const a = e[0], b = e[3], c = e[1], d = e[4], tx = e[6], ty = e[7];
      if (Math.abs(a - 1) + Math.abs(b) + Math.abs(c) + Math.abs(d - 1) + Math.abs(tx) + Math.abs(ty) < 1e-9) return null;
      const det = a * d - b * c, sx = Math.hypot(a, b), sy = Math.sign(det || 1) * Math.hypot(c, d);
      if (Math.abs((a * c + b * d) / (sx * sy || 1)) > 1e-5) L('texture transform: shear dropped');
      const rot = Math.atan2(c / sy, a / sx), ux = (d * tx - b * ty) / det, uy = (-c * tx + a * ty) / det;
      return { type: 'TextureTransform', f: { scale: [sx, sy], rotation: rot, translation: [ux, uy] } };
    }
    const matMemo = new Map();
    function appearance(m, x) {
      if (!m) return null; if (Array.isArray(m)) m = m[0];
      if (matMemo.has(m)) return matMemo.get(m);
      const wide = isWide(x.geometry, m), opacity = wide ? m.uniforms.opacity.value : m.opacity, tr = m.transparent || opacity < 1 ? 1 - opacity : 0, a = { type: 'Appearance', f: {} };
      if (!wide && (m.isShaderMaterial || m.isRawShaderMaterial)) { L('ShaderMaterial: compiled GLSL is not a ComposedShader (L3: carry the source)'); matMemo.set(m, null); return null; }
      if (wide || m.isLineBasicMaterial || m.isPointsMaterial) {
        const width = wide ? m.uniforms.width.value : m.isLineBasicMaterial && m.linewidth;
        a.f.material = { type: 'UnlitMaterial', f: { emissiveColor: m.vertexColors ? [1, 1, 1] : r3(wide ? m.uniforms.diffuse.value : m.color), transparency: tr } };
        if (width && width !== 1) a.f.lineProperties = { type: 'LineProperties', f: { linewidthScaleFactor: width } };
        if (m.isPointsMaterial && m.size && m.size !== 1 && !m.sizeAttenuation) a.f.pointProperties = { type: 'PointProperties', f: { pointSizeScaleFactor: m.size } };
      } else if (m.isMeshBasicMaterial) {
        a.f.material = { type: 'UnlitMaterial', f: { emissiveColor: r3(m.color), transparency: tr, emissiveTexture: texture(m.map) } };
      } else if (m.isMeshPhongMaterial || m.isMeshLambertMaterial) {
        const mat = { type: 'Material', f: { diffuseColor: r3(m.color), emissiveColor: r3(m.emissive), transparency: tr } };
        if (m.isMeshPhongMaterial) { mat.f.specularColor = r3(m.specular); mat.f.shininess = Math.min(1, Math.max(0, m.shininess / SHIN)); }
        else mat.f.specularColor = [0, 0, 0];
        a.f.material = mat; if (m.map) a.f.texture = texture(m.map);
        if (m.normalMap) mat.f.normalTexture = texture(m.normalMap);
      } else if (m.isMeshStandardMaterial) {
        const mat = { type: 'PhysicalMaterial', f: { baseColor: r3(m.color), metallic: m.metalness, roughness: m.roughness, emissiveColor: r3(m.emissive).map((c) => c * (m.emissiveIntensity ?? 1)), transparency: tr,
          baseTexture: texture(m.map), emissiveTexture: texture(m.emissiveMap), normalTexture: texture(m.normalMap), occlusionTexture: texture(m.aoMap) } };
        if (m.metalnessMap || m.roughnessMap) { mat.f.metallicRoughnessTexture = texture(m.roughnessMap || m.metalnessMap); if (m.metalnessMap && m.roughnessMap && m.metalnessMap !== m.roughnessMap) L('PhysicalMaterial: separate metalness and roughness maps; X3D packs them in one (roughness map written)'); }
        if (m.normalMap && m.normalScale) mat.f.normalScale = m.normalScale.x;
        if (m.aoMap) mat.f.occlusionStrength = m.aoMapIntensity;
        if (m.isMeshPhysicalMaterial && (m.clearcoat || m.transmission || m.sheen || m.iridescence || m.anisotropy || m.dispersion)) L('MeshPhysicalMaterial: clearcoat, transmission, sheen, iridescence, anisotropy or dispersion not in X3D 4.0 (X_ITE has material extensions)');
        a.f.material = mat;
      } else { L(m.type + ': no X3D material for it; written without a material (unlit white)'); }
      if (m.alphaTest > 0 && a.f.material) { a.f.alphaMode = 'MASK'; a.f.alphaCutoff = m.alphaTest; }
      const tt = textureTransform(m.map); if (tt) a.f.textureTransform = tt;
      if (a.f.material && o.onMaterial) o.onMaterial(m, a.f.material);   // e.g. glTF -> X3D behaviour: name the Material a ROUTE will target
      matMemo.set(m, a); return a;
    }

    /* ------------------------------------------------------------ nodes */
    const shapeMemo = new Map();
    function shapes(x) {   // one mesh -> one Shape, or one per draw group
      const g = x.geometry, mats = x.material;
      const geo = (mat, range) => x.isPoints ? pointGeometry(g, mat) : isWide(g, mat) ? wideGeometry(g, mat) : x.isLine ? lineGeometry(g, x, mat) : triGeometry(g, mat, range);
      if (Array.isArray(mats) && g.groups && g.groups.length) return g.groups.map((gr) => ({ type: 'Shape', f: { appearance: appearance(mats[gr.materialIndex], x), geometry: geo(mats[gr.materialIndex], gr) } }));
      const key = g.uuid + '|' + (Array.isArray(mats) ? mats[0] : mats).uuid;   // the same geometry and material drawn twice: one Shape, then USE (DEF/USE from sharing, as the add-on does)
      if (shapeMemo.has(key)) return [shapeMemo.get(key)];
      const s = { type: 'Shape', f: { appearance: appearance(mats, x), geometry: geo(Array.isArray(mats) ? mats[0] : mats) } };
      if (!s.f.geometry) { L('mesh with no position attribute skipped'); return []; }
      shapeMemo.set(key, s); return [s];
    }
    function light(x) {
      const c = r3(x.color), f = { color: c, on: x.visible !== false };
      const p = x.parent, tw = (v) => p ? p.worldToLocal(v.clone()) : v;
      const lp = tw(x.getWorldPosition(new T.Vector3())), tp = x.target ? tw(x.target.getWorldPosition(new T.Vector3())) : null;
      const dir = tp ? tp.clone().sub(lp).normalize() : new T.Vector3(0, 0, -1);
      if (x.isAmbientLight) { ambients.push(x); return null; }
      if (x.isHemisphereLight || x.isRectAreaLight) { L(x.type + ': no X3D light for it'); return null; }
      if (x.isDirectionalLight) return { type: 'DirectionalLight', def: defOf(x, 'light'), f: Object.assign(f, { intensity: x.intensity / PI, direction: [dir.x, dir.y, dir.z], global: true }) };
      f.location = [lp.x, lp.y, lp.z]; f.global = true;
      if (x.distance > 0) f.radius = x.distance; else { f.radius = 1e6; L(x.type + ': infinite range written as radius 1e6'); }
      if (BR) { const a2 = Math.floor(x.decay / 4096), a1 = x.decay - a2 * 4096; f.attenuation = [1, a1 / 1000, a2 / 1000]; f.intensity = x.intensity / PI; }   // inverse of refreshLight's packing
      else { f.attenuation = x.decay === 0 ? [1, 0, 0] : x.decay === 1 ? [0, 1, 0] : [0, 0, 1]; f.intensity = x.intensity / PI; if (x.decay !== 0 && x.decay !== 1 && x.decay !== 2) L(x.type + ': decay ' + x.decay + ' written as inverse square'); }
      if (x.isSpotLight) { f.cutOffAngle = x.angle; f.beamWidth = x.angle * (1 - x.penumbra); f.direction = [dir.x, dir.y, dir.z]; return { type: 'SpotLight', def: defOf(x, 'light'), f }; }
      return { type: 'PointLight', def: defOf(x, 'light'), f };
    }
    function node(x) {
      if (skip.has(x) || targets.has(x) || x.isCamera) return [];
      if (x.isLight) { const l = light(x); return l ? [l] : []; }
      const m = localMatrix(x), hasT = !isIdentity(m);
      let inner;
      if (x.isMesh || x.isLine || x.isPoints) {
        if (x.isInstancedMesh) L('InstancedMesh: written as one Shape (L2: one Transform per instance or InstancedShape)');
        if (x.isSkinnedMesh) L('SkinnedMesh: written in its bind pose (L3: HAnim)');
        inner = shapes(x); if (x.children.length) for (const c of x.children) inner.push(...node(c));
        const cps = [].concat(x.material || []).flatMap((m) => (m && m.clippingPlanes) || []);
        if (cps.length) {   // three keeps clipping planes in world space on the material; X3D ClipPlane clips its parent's children in local space
          const inv = x.parent ? new T.Matrix4().copy(x.parent.matrixWorld).invert() : new T.Matrix4();
          const clips = cps.map((pl) => { const q = pl.clone().applyMatrix4(inv); return { type: 'ClipPlane', f: { plane: [q.normal.x, q.normal.y, q.normal.z, q.constant] } }; });
          inner = [{ type: 'Group', f: { children: [...clips, ...inner] } }];
        }
        if (x.visible === false) for (const s of inner) if (s.type === 'Shape') s.f.visible = false;
        if (!hasT && !defOf(x)) return inner;
        return [{ type: hasT ? 'Transform' : 'Group', def: defOf(x), f: Object.assign(hasT ? transformFields(m, x.name || x.type) : {}, { children: inner, visible: x.visible !== false }) }];
      }
      const back = BR && x.name && x.name.startsWith('shape-');   // the body's Shape group
      const ms = x.children.filter((c) => c.isMesh);
      if (ms.length === 2 && ms[0].geometry === ms[1].geometry && [].concat(ms[1].material)[0].side === T.BackSide) {   // front and back meshes on one geometry (TwoSidedMaterial in the bridge): one Shape with Appearance.backMaterial
        const [fr] = shapes(ms[0]), bk = appearance(ms[1].material, ms[1]);
        if (fr) { fr.f.appearance = { type: 'Appearance', f: Object.assign({}, fr.f.appearance && fr.f.appearance.f, { backMaterial: bk && bk.f.material }) }; fr.f.geometry = Object.assign({}, fr.f.geometry, { f: Object.assign({}, fr.f.geometry.f, { solid: false }) }); }
        inner = fr ? [fr] : []; for (const c of x.children) if (!ms.includes(c)) inner.push(...node(c));
      } else { inner = []; for (const c of x.children) inner.push(...node(c)); }
      const def = defOf(x, back ? 'shape' : 'group');
      if (back && inner.length === 1 && inner[0].type === 'Shape') { if (def) inner[0].def = def; if (x.visible === false) inner[0].f.visible = false; if (!hasT) return inner; }
      if (!hasT && !def && x.visible !== false) return inner;   // an anonymous identity group adds nothing: its children join the parent (a Group DEF is kept)
      return [{ type: hasT ? 'Transform' : 'Group', def, f: Object.assign(hasT ? transformFields(m, x.name || 'group') : {}, { children: inner, visible: x.visible !== false }) }];
    }

    /* ------------------------------------------------------------ world */
    const kids = [];
    if (o.camera) {
      const c = o.camera; c.updateMatrixWorld(); const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3(); c.matrixWorld.decompose(p, q, s);
      if (c.isOrthographicCamera) kids.push({ type: 'OrthoViewpoint', f: { position: [p.x, p.y, p.z], orientation: axisAngle(q), fieldOfView: [c.left / c.zoom, c.bottom / c.zoom, c.right / c.zoom, c.top / c.zoom] } });
      else { const v = T.MathUtils.degToRad(c.fov) / (c.zoom || 1), a = c.aspect || 1; kids.push({ type: 'Viewpoint', f: { position: [p.x, p.y, p.z], orientation: axisAngle(q), fieldOfView: a >= 1 ? v : 2 * Math.atan(Math.tan(v / 2) * a) } }); }
    } else L('no camera given: no Viewpoint written');
    kids.push({ type: 'NavigationInfo', f: { headlight: !!(o.headlight && o.headlight.visible) } });
    const sc = o.scene, bg = background(sc, o.backdrop); if (bg) { if (bg.f.__faces) { delete bg.f.__faces; L('Background: face images not written (L2)'); } kids.push(bg); }
    if (sc && sc.fog) {
      const fg = sc.fog;
      if (fg.isFogExp2) kids.push({ type: 'Fog', f: { color: r3(fg.color), fogType: 'EXPONENTIAL', visibilityRange: BR ? fg.density : 3 / Math.max(fg.density, 1e-9) } }), BR || L('FogExp2: density written as visibilityRange 3/density (approximate)');
      else { kids.push({ type: 'Fog', f: { color: r3(fg.color), fogType: 'LINEAR', visibilityRange: fg.far } }); if (fg.near > 0) L('Fog: near ' + fg.near + ' dropped (X3D linear fog starts at the eye)'); }
    }
    if (sc && sc.environment) L('scene.environment: not written (EnvironmentLight is X3D 4.1; L2)');
    const tree = []; for (const c of (o.root || sc).children) tree.push(...node(c));
    if (ambients.length) {   // the body folds every light's ambientIntensity * colour into one AmbientLight (refreshAmbient); give it back to the lights
      const sum = [0, 0, 0]; for (const a of ambients) if (a.visible !== false) { const k = BR ? a.intensity / (0.2 * PI) : a.intensity / PI; sum[0] += a.color.r * k; sum[1] += a.color.g * k; sum[2] += a.color.b * k; }
      const ls = []; const find = (arr) => { for (const n of arr) { if (/Light$/.test(n.type)) ls.push(n); if (n.f && n.f.children) find(n.f.children); } }; find(tree);
      if (sum.some((v) => v > 1e-6)) {
        if (ls.length === 1 && ls[0].f.color.every((c) => c > 1e-6)) { const k = sum.map((v, i) => v / ls[0].f.color[i]); ls[0].f.ambientIntensity = k.reduce((a, b) => a + b) / 3; if (!near(k, [k[0], k[0], k[0]], 1e-4)) L('ambient colour differs from the light colour; averaged'); }
        else if (ls.length) { ls[0].f.ambientIntensity = Math.max(...sum); L('ambient light of ' + ls.length + ' lights given to the first'); }
        else L('AmbientLight with no light to carry it (X3D has no ambient light node)');
      }
    }
    kids.push(...tree);
    return { ir: { type: 'Scene', f: { children: kids }, routes: [] }, losses };
  }

  /* Background: scene.background as a colour, or (bridge) the backdrop group's sky and ground spheres read back into angles and colours */
  function background(sc, backdrop) {
    const T = G.THREE, out = { type: 'Background', f: {} };
    if (backdrop) {
      const spheres = backdrop.children.filter((m) => m.isMesh && m.geometry.attributes.color);
      const read = (m) => { const p = m.geometry.attributes.position, c = m.geometry.attributes.color, rings = []; for (let i = 0; i < p.count; i += 49) rings.push([Math.acos(Math.max(-1, Math.min(1, p.getY(i)))), [c.getX(i), c.getY(i), c.getZ(i)]]); return rings; };
      const simplify = (rings) => {   // keep the rings where the colour stops changing linearly: those are the authored stops
        const keep = [rings[0]];
        for (let i = 1; i + 1 < rings.length; i++) { const [a0, c0] = keep[keep.length - 1], [a1, c1] = rings[i], [a2, c2] = rings[i + 1]; const u = (a1 - a0) / ((a2 - a0) || 1);
          if (c1.some((v, k) => Math.abs(c0[k] + (c2[k] - c0[k]) * u - v) > 1e-4)) keep.push(rings[i]); }
        keep.push(rings[rings.length - 1]);
        const out = [keep[0]]; for (let i = 1; i < keep.length; i++) if (keep[i][1].some((v, k) => Math.abs(v - out[out.length - 1][1][k]) > 1e-6) || i === keep.length - 1) out.push(keep[i]);
        while (out.length > 1 && out[out.length - 1][1].every((v, k) => Math.abs(v - out[out.length - 2][1][k]) < 1e-6)) out.pop();   // the last colour holds to the nadir: no stop needed
        return out;
      };
      if (spheres[0]) { const s = simplify(read(spheres[0])); out.f.skyColor = s.map((r) => r[1]); out.f.skyAngle = s.slice(1).map((r) => r[0]); out.f.transparency = 1 - spheres[0].material.opacity; }
      if (spheres[1]) { const s = simplify(read(spheres[1]).reverse().map(([a, c]) => [Math.PI - a, c])); out.f.groundColor = s.map((r) => r[1]); out.f.groundAngle = s.slice(1).map((r) => r[0]); }
      if (backdrop.children.some((m) => m.isMesh && !m.geometry.attributes.color)) out.f.__faces = true;
      return out;
    }
    const b = sc && sc.background; if (!b) return null;
    if (b.isColor) return (b.r || b.g || b.b) ? { type: 'Background', f: { skyColor: [[b.r, b.g, b.b]] } } : null;
    return null;
  }
  const API = { walkThree };
  G.X3DWalkThree = API;
})(typeof window !== 'undefined' ? window : globalThis);
