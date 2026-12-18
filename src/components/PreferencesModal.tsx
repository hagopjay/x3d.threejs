import React, { useState } from 'react';
import { Cpu, Sliders, Wrench, X } from 'lucide-react';
import type { PathMode, SceneTelemetry, StudioPreferences, TransitionCurve } from '../bridge/types';

interface PreferencesModalProps {
  open: boolean;
  prefs: StudioPreferences;
  telemetry: SceneTelemetry;
  onUpdatePrefs: (patch: Partial<StudioPreferences>) => void;
  onResetDefaults: () => void;
  onClose: () => void;
}

export const PreferencesModal: React.FC<PreferencesModalProps> = ({
  open,
  prefs,
  telemetry,
  onUpdatePrefs,
  onResetDefaults,
  onClose,
}) => {
  const [tab, setTab] = useState<'engine' | 'camera' | 'diag'>('engine');
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 'min(640px, 94vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-hdr">
          <strong style={{ fontSize: 13 }}>Preferences &amp; Engine Diagnostics</strong>
          <button className="tool-chip" onClick={onClose} style={{ padding: '0 6px' }}>
            <X size={13} />
          </button>
        </div>

        <div className="panel-tabs" style={{ padding: '0 12px' }}>
          <button className={`panel-tab ${tab === 'engine' ? 'active' : ''}`} onClick={() => setTab('engine')}>
            <Cpu size={12} /> Renderer &amp; Path Tracer
          </button>
          <button className={`panel-tab ${tab === 'camera' ? 'active' : ''}`} onClick={() => setTab('camera')}>
            <Sliders size={12} /> Camera &amp; Controls
          </button>
          <button className={`panel-tab ${tab === 'diag' ? 'active' : ''}`} onClick={() => setTab('diag')}>
            <Wrench size={12} /> Diagnostics
          </button>
        </div>

        <div className="modal-scroll">
          {tab === 'engine' && (
            <>
              <div className="section-card">
                <div className="section-hdr"><span>Three.js WebGL2 &amp; BVH Acceleration</span></div>
                <div className="ctrl-row">
                  <span className="ctrl-label">Active Backend</span>
                  <span style={{ fontFamily: 'var(--font-mono)', color: telemetry.backend === 'PathTracer' ? 'var(--emerald)' : 'var(--accent)' }}>
                    {telemetry.backend}
                  </span>
                </div>
                <div className="ctrl-row">
                  <span className="ctrl-label">Adapter / Renderer</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'var(--text-muted)', textAlign: 'right', maxWidth: 320 }}>
                    {telemetry.gpuDescription}
                  </span>
                </div>
                <div className="ctrl-row">
                  <span className="ctrl-label">BVH Raycast Picking (three-mesh-bvh)</span>
                  <input
                    type="checkbox"
                    checked={prefs.bvhPicking}
                    onChange={(e) => onUpdatePrefs({ bvhPicking: e.target.checked })}
                  />
                </div>
                <div className="ctrl-row">
                  <span className="ctrl-label">Hardware Resolution Scale ({prefs.hardwareScale.toFixed(2)}x)</span>
                  <input
                    type="range"
                    min={0.5}
                    max={2}
                    step={0.25}
                    value={prefs.hardwareScale}
                    className="ctrl-slider"
                    onChange={(e) => onUpdatePrefs({ hardwareScale: parseFloat(e.target.value) })}
                  />
                </div>
              </div>

              <div className="section-card">
                <div className="section-hdr"><span>GPU Path Tracer (three-gpu-pathtracer)</span></div>
                <div className="ctrl-row">
                  <span className="ctrl-label">Max Light Bounces ({prefs.ptBounces})</span>
                  <input
                    type="range"
                    min={2}
                    max={10}
                    step={1}
                    value={prefs.ptBounces}
                    className="ctrl-slider"
                    onChange={(e) => onUpdatePrefs({ ptBounces: parseInt(e.target.value, 10) })}
                  />
                </div>
                <div className="ctrl-row">
                  <span className="ctrl-label">Target Samples ({prefs.ptTargetSamples} spp)</span>
                  <input
                    type="range"
                    min={16}
                    max={512}
                    step={16}
                    value={prefs.ptTargetSamples}
                    className="ctrl-slider"
                    onChange={(e) => onUpdatePrefs({ ptTargetSamples: parseInt(e.target.value, 10) })}
                  />
                </div>
                <div className="ctrl-row">
                  <span className="ctrl-label">Progressive Tile Grid</span>
                  <select
                    className="ctrl-select"
                    value={prefs.ptTiles}
                    onChange={(e) => onUpdatePrefs({ ptTiles: parseInt(e.target.value, 10) })}
                  >
                    <option value={1}>1 x 1 (Full Frame)</option>
                    <option value={2}>2 x 2 (Interactive)</option>
                    <option value={3}>3 x 3 (Low Latency)</option>
                    <option value={4}>4 x 4 (Lightweight)</option>
                  </select>
                </div>
              </div>
            </>
          )}

          {tab === 'camera' && (
            <div className="section-card">
              <div className="section-hdr"><span>Viewpoint Interpolation &amp; Navigation</span></div>
              <div className="ctrl-row">
                <span className="ctrl-label">Transition Curve</span>
                <select
                  className="ctrl-select"
                  value={prefs.camera.curve}
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, curve: e.target.value as TransitionCurve } })
                  }
                >
                  <option value="auto">Auto (NavigationInfo)</option>
                  <option value="smoothstep">Smoothstep</option>
                  <option value="cubic">Cubic Ease-In-Out</option>
                  <option value="quintic">Quintic Ease-In-Out</option>
                  <option value="exponential">Exponential Out</option>
                  <option value="linear">Linear</option>
                  <option value="teleport">Teleport</option>
                </select>
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Path Mode</span>
                <select
                  className="ctrl-select"
                  value={prefs.camera.pathMode}
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, pathMode: e.target.value as PathMode } })
                  }
                >
                  <option value="spherical">Spherical Arc</option>
                  <option value="cartesian">Cartesian Linear</option>
                </select>
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Transition Duration ({prefs.camera.duration.toFixed(2)}s)</span>
                <input
                  type="range"
                  min={0.1}
                  max={2.5}
                  step={0.05}
                  value={prefs.camera.duration}
                  className="ctrl-slider"
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, duration: parseFloat(e.target.value) } })
                  }
                />
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Orbit Sensitivity ({prefs.camera.orbitSensitivity.toFixed(2)}x)</span>
                <input
                  type="range"
                  min={0.3}
                  max={2.5}
                  step={0.1}
                  value={prefs.camera.orbitSensitivity}
                  className="ctrl-slider"
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, orbitSensitivity: parseFloat(e.target.value) } })
                  }
                />
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Fly Speed ({prefs.camera.flySpeed.toFixed(2)}x)</span>
                <input
                  type="range"
                  min={0.25}
                  max={4}
                  step={0.25}
                  value={prefs.camera.flySpeed}
                  className="ctrl-slider"
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, flySpeed: parseFloat(e.target.value) } })
                  }
                />
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Auto-Orbit Speed ({prefs.camera.autoOrbitSpeed.toFixed(2)} rad/s)</span>
                <input
                  type="range"
                  min={0.05}
                  max={1.5}
                  step={0.05}
                  value={prefs.camera.autoOrbitSpeed}
                  className="ctrl-slider"
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, autoOrbitSpeed: parseFloat(e.target.value) } })
                  }
                />
              </div>
              <div className="ctrl-row">
                <span className="ctrl-label">Invert Y Orbit</span>
                <input
                  type="checkbox"
                  checked={prefs.camera.invertY}
                  onChange={(e) =>
                    onUpdatePrefs({ camera: { ...prefs.camera, invertY: e.target.checked } })
                  }
                />
              </div>
            </div>
          )}

          {tab === 'diag' && (
            <>
              <div className="section-card">
                <div className="section-hdr"><span>Runtime Telemetry</span></div>
                <div className="ctrl-row"><span className="ctrl-label">Three.js Revision</span><span style={{ fontFamily: 'var(--font-mono)' }}>r187 (0.187.0)</span></div>
                <div className="ctrl-row"><span className="ctrl-label">X3DUOM 4.1 Schema Nodes</span><span style={{ fontFamily: 'var(--font-mono)', color: 'var(--emerald)' }}>{telemetry.catalogueNodes} / 267</span></div>
                <div className="ctrl-row"><span className="ctrl-label">Bridged Three Specs</span><span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent)' }}>{telemetry.bridgedSpecs}</span></div>
                <div className="ctrl-row"><span className="ctrl-label">Active Scene Nodes / Routes</span><span style={{ fontFamily: 'var(--font-mono)' }}>{telemetry.nodeCount} nodes · {telemetry.routeCount} routes</span></div>
              </div>
              <div className="section-card">
                <div className="section-hdr"><span>Scene Warnings &amp; Bridge Notes ({telemetry.warnings.length})</span></div>
                {telemetry.warnings.length === 0 ? (
                  <div style={{ color: 'var(--emerald)', fontSize: 11 }}>Zero warnings or unhandled nodes in active scene.</div>
                ) : (
                  telemetry.warnings.map((w, i) => (
                    <div key={i} style={{ fontSize: 11, color: '#fca5a5', marginBottom: 4 }}>• {w}</div>
                  ))
                )}
              </div>
            </>
          )}
        </div>

        <div className="modal-ftr">
          <button className="btn-secondary" onClick={onResetDefaults}>Reset Defaults</button>
          <button className="btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
};
