// Copyright (c) 2026 Svara. All Rights Reserved.
// Proprietary software — unauthorized copying, redistribution, or reuse prohibited.
// =========================================================================
// Svara Ferrofluid Chamber (Beta) — Shared Android & Web Acoustic Physics
// Zero-gravity backlit glass chamber + ink-black magnetic ferrofluid driven
// by authentic physics of sound and music:
//   - Neutral buoyancy ALWAYS: never falls down when music is paused/stopped;
//     drifts smoothly along fundamental standing-wave equilibrium
//   - 2D Chladni / cavity acoustic eigenmodes coupled by frequency band
//     (bass -> core (1,1)/(2,1), mid -> satellites (2,2)/(3,1), treble -> (3,3)/(4,2))
//   - Traveling acoustic pressure wavefronts on beat onsets (finite wave speed c_s)
//     so inner core reacts first, outer droplets slightly later
//   - Exact circle-circle wave collision physics & constructive interference
//     where bass wavefronts collide with laptop mouse or phone touch waves
//   - Secondary Bjerknes acoustic coupling between oscillating droplets
//     (in-phase attraction / out-of-phase repulsion) + surface tension cohesion
//   - Stokes viscous drag (a ~ -v / R) & capillary surface wobble harmonics
//   - Interactive touch/pointer magnetic swirl & scroll wave sloshing
//   - Defaults OFF on fresh app start (controlled exclusively from Beta drawer)
// Zero audio alteration, zero extra permissions, 0% CPU when OFF or hidden.
// =========================================================================
(function (root) {
  'use strict';

  const STORAGE_KEY = 'svara_beta_ferrofluid_v2';
  const DEFAULT_STATE = { enabled: false, glass: 65, touchWaves: true }; // OFF on basic start; glass 20..90
  const BLOB_COUNT = 10;    // 4 heavy core + 4 satellite + 2 agile treble droplets
  const SPECK_COUNT = 6;    // 6 fine suspended harmonic micro-droplets
  const MAX_WAVEFRONTS = 8; // Full edge-to-edge expanding bass, mouse, touch & collision wavefronts
  const MAX_COLLISIONS = 4; // Active wave-wave collision splash hotspots
  const SPEED_OF_SOUND = 1.28; // Acoustic wave propagation speed (UV units / sec)

  // Computes exact 2D circle-circle intersection points where two expanding wavefronts collide.
  function findWaveIntersections(a, b) {
    if (!a || !b) return [];
    const r1 = Number(a.r) || 0;
    const r2 = Number(b.r) || 0;
    const a1 = Number(a.amp) || 0;
    const a2 = Number(b.amp) || 0;
    if (r1 <= 0.02 || r2 <= 0.02 || a1 <= 0.05 || a2 <= 0.05) return [];
    const dx = (Number(b.ox) || 0) - (Number(a.ox) || 0);
    const dy = (Number(b.oy) || 0) - (Number(a.oy) || 0);
    const d = Math.hypot(dx, dy);
    if (d < 0.02 || d >= r1 + r2 || d <= Math.abs(r1 - r2)) return [];
    const aDist = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
    const hSq = r1 * r1 - aDist * aDist;
    if (hSq < 0) return [];
    const h = Math.sqrt(hSq);
    const ux = dx / d;
    const uy = dy / d;
    const mx = (Number(a.ox) || 0) + aDist * ux;
    const my = (Number(a.oy) || 0) + aDist * uy;
    const energy = clamp(a1 * a2 * 1.35, 0, 1.4);
    if (h < 0.008) {
      return [{ x: mx, y: my, nx: ux, ny: uy, energy }];
    }
    return [
      { x: mx + h * (-uy), y: my + h * ux, nx: -uy, ny: ux, energy },
      { x: mx - h * (-uy), y: my - h * ux, nx: uy, ny: -ux, energy }
    ];
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function parseRgbString(raw, fallback) {
    try {
      const parts = String(raw || '').split(',').map((s) => Number(s.trim()));
      if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
        return [clamp(parts[0], 0, 255), clamp(parts[1], 0, 255), clamp(parts[2], 0, 255)];
      }
    } catch (_) {}
    return fallback ? fallback.slice() : [230, 155, 126];
  }

  function mixRgb(a, b, t) {
    const k = clamp(Number(t) || 0, 0, 1);
    return [
      a[0] + (b[0] - a[0]) * k,
      a[1] + (b[1] - a[1]) * k,
      a[2] + (b[2] - a[2]) * k
    ];
  }

  function rgbCss(rgb, alpha) {
    const r = Math.round(clamp(rgb[0], 0, 255));
    const g = Math.round(clamp(rgb[1], 0, 255));
    const b = Math.round(clamp(rgb[2], 0, 255));
    return alpha === undefined ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
  }

  function smoothAudioFrame(cur, target, dt) {
    const safeDt = clamp(dt || 0.016, 0.004, 0.08);
    const step = (prev, next, rise, decay) => {
      const rate = next > prev ? rise : decay;
      const factor = 1 - Math.exp(-rate * safeDt);
      return prev + (next - prev) * factor;
    };
    const nextBands = cur.bands.slice();
    const tb = Array.isArray(target.bands) ? target.bands : null;
    for (let i = 0; i < nextBands.length; i++) {
      const tv = tb && Number.isFinite(Number(tb[i])) ? clamp(Number(tb[i]), 0, 1) : (target.rms || 0);
      nextBands[i] = step(nextBands[i], tv, 20, 5.2);
    }
    return {
      bass: step(cur.bass, clamp(Number(target.bass) || 0, 0, 1), 24, 5.0),
      mid: step(cur.mid, clamp(Number(target.mid) || 0, 0, 1), 19, 5.8),
      treble: step(cur.treble, clamp(Number(target.treble) || 0, 0, 1), 28, 7.2),
      rms: step(cur.rms, clamp(Number(target.rms) || 0, 0, 1), 16, 4.4),
      peak: step(cur.peak, clamp(Number(target.peak) || 0, 0, 1), 34, 6.2),
      bands: nextBands
    };
  }

  // Computes the 2D acoustic cavity eigenmode force gradient at (x, y)
  // for modes (m, n) in a normalized glass resonator.
  // Standing wave pressure: p(x,y,t) = cos(m*pi*x) * cos(n*pi*y) * cos(w*t + phi)
  // Gor'kov acoustic radiation force drives particles smoothly along -grad(|p|^2).
  function computeAcousticModePotential(x, y, t, levels, mag) {
    const bass = clamp(Number(levels && levels.bass) || 0, 0, 1);
    const mid = clamp(Number(levels && levels.mid) || 0, 0, 1);
    const treble = clamp(Number(levels && levels.treble) || 0, 0, 1);
    const lx = 1.0;
    const ly = 1.5;

    const a11 = 0.22 + bass * 0.65 * mag;   // Fundamental breathing mode
    const a21 = mid * 0.55 * mag;           // First harmonic dipole mode
    const a32 = treble * 0.42 * mag;        // Higher treble nodal lattice

    const k1x = Math.PI / lx;
    const k1y = Math.PI / ly;
    const k2x = (2 * Math.PI) / lx;
    const k2y = Math.PI / ly;
    const k3x = (3 * Math.PI) / lx;
    const k3y = (2 * Math.PI) / ly;

    const w11 = 1.05;
    const w21 = 2.15;
    const w32 = 3.85;

    // Pressure field & analytical spatial gradient for smooth harmonic motion
    const p11 = Math.cos(k1x * x) * Math.cos(k1y * y) * Math.sin(t * w11);
    const p21 = Math.sin(k2x * x) * Math.cos(k2y * y) * Math.sin(t * w21 + 0.9);
    const p32 = Math.cos(k3x * x) * Math.sin(k3y * y) * Math.sin(t * w32 + 1.7);

    const gx =
      a11 * (-k1x * Math.sin(k1x * x) * Math.cos(k1y * y) * Math.sin(t * w11)) +
      a21 * (k2x * Math.cos(k2x * x) * Math.cos(k2y * y) * Math.sin(t * w21 + 0.9)) +
      a32 * (-k3x * Math.sin(k3x * x) * Math.sin(k3y * y) * Math.sin(t * w32 + 1.7));
    const gy =
      a11 * (-k1y * Math.cos(k1x * x) * Math.sin(k1y * y) * Math.sin(t * w11)) +
      a21 * (-k2y * Math.sin(k2x * x) * Math.sin(k2y * y) * Math.sin(t * w21 + 0.9)) +
      a32 * (k3y * Math.cos(k3x * x) * Math.cos(k3y * y) * Math.sin(t * w32 + 1.7));

    return {
      pressure: a11 * p11 + a21 * p21 + a32 * p32,
      fx: -gx * 0.22,
      fy: -gy * 0.22
    };
  }

  // --- Pure Zero-Gravity Acoustic Ferrofluid Physics Solver (exported for tests) ---
  // Coordinate system matches WebGL UV space: (0,0) center, +y UP, -y DOWN.
  // NO gravity, NO falling down: always neutrally buoyant in the glass resonator.
  function createPhysicsBodies() {
    const blobs = [
      // 0..3: heavy core cluster coupled to low sub-bass eigenmodes (1,1)
      { x: -0.05, y:  0.04, vx: 0, vy: 0, r: 0.135, baseR: 0.135, mass: 2.4, kind: 'core', phase: 0.0, oscFreq: 1.85, oscPhase: 0.0 },
      { x:  0.08, y: -0.02, vx: 0, vy: 0, r: 0.105, baseR: 0.105, mass: 1.8, kind: 'core', phase: 1.6, oscFreq: 2.05, oscPhase: 0.35 },
      { x: -0.14, y: -0.08, vx: 0, vy: 0, r: 0.092, baseR: 0.092, mass: 1.5, kind: 'core', phase: 3.1, oscFreq: 2.25, oscPhase: 0.7 },
      { x:  0.14, y:  0.10, vx: 0, vy: 0, r: 0.080, baseR: 0.080, mass: 1.3, kind: 'core', phase: 4.5, oscFreq: 2.40, oscPhase: 1.1 },
      // 4..7: medium satellite resonators coupled to mid harmonic modes (2,2)/(3,1)
      { x: -0.27, y:  0.03, vx: 0, vy: 0, r: 0.062, baseR: 0.062, mass: 0.90, kind: 'sat', phase: 0.8, oscFreq: 3.6, oscPhase: 0.5 },
      { x:  0.29, y: -0.03, vx: 0, vy: 0, r: 0.056, baseR: 0.056, mass: 0.85, kind: 'sat', phase: 2.3, oscFreq: 3.9, oscPhase: 1.8 },
      { x: -0.19, y:  0.21, vx: 0, vy: 0, r: 0.048, baseR: 0.048, mass: 0.72, kind: 'sat', phase: 3.8, oscFreq: 4.2, oscPhase: 2.9 },
      { x:  0.21, y: -0.19, vx: 0, vy: 0, r: 0.044, baseR: 0.044, mass: 0.68, kind: 'sat', phase: 5.1, oscFreq: 4.5, oscPhase: 3.7 },
      // 8..9: agile droplets coupled to upper treble overtones (3,3)/(4,2)
      { x: -0.08, y:  0.25, vx: 0, vy: 0, r: 0.034, baseR: 0.034, mass: 0.45, kind: 'drop', phase: 1.2, oscFreq: 6.4, oscPhase: 0.9 },
      { x:  0.10, y: -0.25, vx: 0, vy: 0, r: 0.030, baseR: 0.030, mass: 0.42, kind: 'drop', phase: 4.1, oscFreq: 6.9, oscPhase: 2.4 }
    ];
    const specks = [];
    for (let i = 0; i < SPECK_COUNT; i++) {
      const ang = (i / SPECK_COUNT) * Math.PI * 2;
      specks.push({
        x: Math.cos(ang) * (0.28 + (i % 2) * 0.11),
        y: Math.sin(ang) * (0.26 + (i % 3) * 0.07),
        vx: 0,
        vy: 0,
        r: 0.011 + (i % 3) * 0.004,
        phase: i * 1.13
      });
    }
    return {
      blobs,
      specks,
      waveFronts: [], // { r, amp, maxR, ox, oy, kind } expanding at SPEED_OF_SOUND
      collisions: [], // { x, y, r, amp } active bass x mouse/touch collision hotspots
      lastWaveSpawnAt: -10,
      lastMouseWaveAt: -10,
      lastCollisionSpawnAt: -10,
      bassWaveSeq: 0,
      rippleAmp: 0.005,
      bassEnv: 0,
      bassPhase: 0,
      sloshVel: 0,
      slosh: 0,
      prevPeak: 0,
      prevBass: 0,
      activeWaveRadius: 0,
      activeWaveAmp: 0,
      magnetCharge: 0 // Smooth acoustic coupling energy (0 when idle -> pure buoyant drift)
    };
  }

  function stepFluidPhysics(world, dtRaw, opts) {
    const dt = clamp(dtRaw || 0.016, 0.004, 0.04);
    const playing = Boolean(opts && opts.playing);
    const levels = (opts && opts.levels) || { bass: 0, mid: 0, treble: 0, rms: 0, peak: 0 };
    const t = Number(opts && opts.time) || 0;
    const halfW = Number(opts && opts.halfW) || 0.48;
    const minY = Number.isFinite(opts && opts.minY)
      ? opts.minY
      : (Number.isFinite(opts && opts.floorY) ? opts.floorY : -0.82);
    const maxY = Number.isFinite(opts && opts.maxY)
      ? opts.maxY
      : (Number.isFinite(opts && opts.ceilY) ? opts.ceilY : 0.82);
    const pointer = opts && opts.pointer; // { active, x, y, vx, vy }
    const scrollImpulse = Number(opts && opts.scrollImpulse) || 0;

    // Smooth acoustic coupling energy: decays gracefully to calm neutral buoyancy when paused.
    // STRICTLY ZERO GRAVITY — fluid never falls down when music pauses or stops.
    const bass = clamp(Number(levels.bass) || 0, 0, 1);
    const mid = clamp(Number(levels.mid) || 0, 0, 1);
    const treble = clamp(Number(levels.treble) || 0, 0, 1);
    const rms = clamp(Number(levels.rms) || 0, 0, 1);
    const peak = clamp(Number(levels.peak) || 0, 0, 1);

    const energy = clamp(rms * 0.9 + bass * 0.55 + peak * 0.35, 0, 1.25);
    const targetMag = playing ? clamp(0.42 + energy * 0.72, 0.35, 1.0) : 0.0;
    const magRate = targetMag > world.magnetCharge ? 3.8 : 2.1;
    world.magnetCharge += (targetMag - world.magnetCharge) * (1 - Math.exp(-magRate * dt));
    const mag = world.magnetCharge;

    // Dynamic chamber corner distance so waves ALWAYS expand full edge-to-edge on phones AND laptops
    const maxChamberR = Math.hypot(halfW, Math.max(Math.abs(minY), Math.abs(maxY))) + 0.35;

    // Spectral flux / onset detection (separate sharp transients from sustained continuous bass!)
    const peakJump = Math.max(0, peak - world.prevPeak);
    const bassJump = Math.max(0, bass - world.prevBass);
    world.prevPeak = world.prevPeak * 0.72 + peak * 0.28;
    world.prevBass = world.prevBass * 0.76 + bass * 0.24;
    const onsetKick = playing ? clamp(peakJump * 3.0 + bassJump * 2.8, 0, 1.35) : 0;
    const beatKick = playing ? clamp(onsetKick + Math.max(0, bass - 0.38) * 0.35 + Math.max(0, peak - 0.34) * 0.45, 0, 1.35) : 0;

    // Fast-attack, smooth-release bass envelope & bass-driven wave phase for crisp vibration sync
    const bassTarget = playing ? clamp(bass * 1.15 + bassJump * 1.8 + peak * 0.25, 0, 1.25) : 0;
    const bassRate = bassTarget > (world.bassEnv || 0) ? 26.0 : 5.2;
    world.bassEnv = (world.bassEnv || 0) + (bassTarget - (world.bassEnv || 0)) * (1 - Math.exp(-bassRate * dt));
    world.bassPhase = (world.bassPhase || 0) + dt * (playing ? (2.2 + world.bassEnv * 11.5) : 1.0);

    if (!Array.isArray(world.waveFronts)) world.waveFronts = [];
    const sinceLastBass = t - (world.lastWaveSpawnAt || -10);
    // Spawn on genuine beat onset (>= 0.38s apart) OR a steady full-wave cadence (>= 0.85s apart) during sustained continuous bass
    const shouldSpawnOnset = onsetKick > 0.24 && sinceLastBass >= 0.38;
    const shouldSpawnSustained = (bass > 0.42 || rms > 0.50) && sinceLastBass >= 0.85;
    if (playing && (shouldSpawnOnset || shouldSpawnSustained)) {
      world.lastWaveSpawnAt = t;
      world.bassWaveSeq = (world.bassWaveSeq || 0) + 1;
      const coreBlob = world.blobs[world.bassWaveSeq % 4] || { x: 0, y: 0 };
      world.waveFronts.push({
        r: 0.03,
        amp: clamp(0.55 + Math.max(onsetKick, bass * 0.75) * 0.65, 0.55, 1.25),
        maxR: maxChamberR,
        ox: clamp(coreBlob.x * 0.85, -halfW * 0.45, halfW * 0.45),
        oy: clamp(coreBlob.y * 0.85, minY * 0.45, maxY * 0.45),
        kind: 'bass'
      });
      if (world.waveFronts.length > MAX_WAVEFRONTS) {
        const dropIdx = world.waveFronts.findIndex(wf => wf.kind === 'mouse');
        world.waveFronts.splice(dropIdx >= 0 ? dropIdx : 0, 1);
      }
    }

    // Hand touch & laptop mouse wave ring when dragging or moving across the glass (optional toggle)
    const allowTouchWaves = !(opts && opts.touchWaves === false);
    const ptrSpeed = (allowTouchWaves && pointer && pointer.active) ? Math.hypot(pointer.vx || 0, pointer.vy || 0) : 0;
    const isInteractivePtr = Boolean(allowTouchWaves && pointer && pointer.active && (pointer.mode === 'mouse' || pointer.mode === 'touch'));
    if (isInteractivePtr && ptrSpeed > 0.14 && (t - (world.lastMouseWaveAt || -10)) > 0.17) {
      world.lastMouseWaveAt = t;
      world.waveFronts.push({
        r: 0.018,
        amp: clamp(0.34 + ptrSpeed * 0.30, 0.34, 0.92),
        maxR: maxChamberR * 0.85,
        ox: clamp(Number(pointer.x) || 0, -halfW, halfW),
        oy: clamp(Number(pointer.y) || 0, minY, maxY),
        kind: pointer.mode === 'touch' ? 'touch' : 'mouse'
      });
      if (world.waveFronts.length > MAX_WAVEFRONTS) {
        const dropIdx = world.waveFronts.findIndex(wf => wf.kind === 'collision' || wf.kind === 'mouse' || wf.kind === 'touch');
        world.waveFronts.splice(dropIdx >= 0 ? dropIdx : 0, 1);
      }
    }

    // Advance expanding acoustic, mouse/touch & collision wavefronts across the FULL chamber
    let leadWaveR = 0;
    let leadWaveA = 0;
    for (let w = world.waveFronts.length - 1; w >= 0; w--) {
      const wf = world.waveFronts[w];
      const limitR = Number(wf.maxR) || maxChamberR;
      const isPtrWave = wf.kind === 'mouse' || wf.kind === 'touch';
      const waveSpeed = wf.kind === 'collision'
        ? SPEED_OF_SOUND * 0.95
        : (isPtrWave ? SPEED_OF_SOUND * 0.82 : SPEED_OF_SOUND * (0.95 + (world.bassEnv || 0) * 0.25));
      wf.r += waveSpeed * dt;
      // Gentle absorption so bass waves stay visible all the way to the screen edges; fade gracefully in final 30%
      const decayRate = wf.kind === 'collision' ? 2.4 : (isPtrWave ? 1.35 : 0.62);
      wf.amp *= Math.exp(-decayRate * dt);
      const progress = wf.r / Math.max(0.5, limitR);
      if (progress > 0.72) {
        wf.amp *= Math.exp(-4.2 * dt);
      }
      if (wf.amp > leadWaveA) {
        leadWaveA = wf.amp;
        leadWaveR = wf.r;
      }
      if (wf.r > limitR || wf.amp < 0.025) {
        world.waveFronts.splice(w, 1);
      }
    }

    // Exact wave-wave collision physics: bass wavefronts colliding with mouse or hand-touch wavefronts
    if (!Array.isArray(world.collisions)) world.collisions = [];
    for (let c = world.collisions.length - 1; c >= 0; c--) {
      const col = world.collisions[c];
      col.r += SPEED_OF_SOUND * 0.65 * dt;
      col.amp *= Math.exp(-3.4 * dt);
      if (col.amp < 0.03) world.collisions.splice(c, 1);
    }
    const collisionImpulses = [];
    for (let i = 0; i < world.waveFronts.length; i++) {
      const wa = world.waveFronts[i];
      if (wa.kind !== 'bass') continue;
      for (let j = 0; j < world.waveFronts.length; j++) {
        const wb = world.waveFronts[j];
        if (wb.kind !== 'mouse' && wb.kind !== 'touch') continue;
        const pts = findWaveIntersections(wa, wb);
        if (!pts.length) continue;
        // Energy scattering: slight damping as colliding waves exchange momentum
        wa.amp *= Math.exp(-0.28 * dt);
        wb.amp *= Math.exp(-0.36 * dt);
        for (let k = 0; k < pts.length; k++) {
          const pt = pts[k];
          if (pt.energy < 0.09) continue;
          collisionImpulses.push(pt);
          const existing = world.collisions.find(c => Math.hypot(c.x - pt.x, c.y - pt.y) < 0.14);
          if (existing) {
            existing.amp = Math.max(existing.amp, clamp(pt.energy, 0, 1.0));
          } else {
            world.collisions.push({ x: pt.x, y: pt.y, r: 0.018, amp: clamp(pt.energy, 0, 1.0) });
            if (world.collisions.length > MAX_COLLISIONS) world.collisions.shift();
          }
        }
        // Spawn a secondary Huygens collision splash ripple at the primary intersection point
        const leadPt = pts[0];
        if (leadPt && leadPt.energy > 0.18 && (t - (world.lastCollisionSpawnAt || -10)) > 0.28) {
          world.lastCollisionSpawnAt = t;
          world.rippleAmp = clamp(world.rippleAmp + 0.018 * leadPt.energy, 0.004, 0.095);
          world.waveFronts.push({
            r: 0.016,
            amp: clamp(0.32 + leadPt.energy * 0.48, 0.32, 0.90),
            maxR: 0.58,
            ox: clamp(leadPt.x, -halfW, halfW),
            oy: clamp(leadPt.y, minY, maxY),
            kind: 'collision'
          });
          if (world.waveFronts.length > MAX_WAVEFRONTS) {
            const dropIdx = world.waveFronts.findIndex(wf => wf.kind === 'collision');
            world.waveFronts.splice(dropIdx >= 0 ? dropIdx : 0, 1);
          }
        }
      }
    }
    world.activeWaveRadius = leadWaveR;
    world.activeWaveAmp = leadWaveA;

    const wallRestitution = 0.52;
    const blobs = world.blobs;

    // Resonator chamber slosh inertia (from scrolling/swiping)
    world.sloshVel += (scrollImpulse * 2.1 - world.slosh * 11.5 - world.sloshVel * 2.8) * dt;
    world.slosh = clamp(world.slosh + world.sloshVel * dt, -0.32, 0.32);
    world.rippleAmp = clamp(
      Math.max(0.004, world.rippleAmp * Math.exp(-3.4 * dt) + beatKick * 0.034 + (world.bassEnv || 0) * dt * 0.14),
      0.004,
      0.085
    );

    // 1. Acoustic standing-wave forces, traveling wavefront radiation pressure,
    //    neutral buoyancy harmonic anchors, Stokes drag & pointer swirl
    for (let i = 0; i < blobs.length; i++) {
      const b = blobs[i];
      let fx = 0;
      let fy = 0;

      // Advance droplet's resonant oscillation phase (faster when energized by its band)
      const bandLevel = b.kind === 'core' ? bass : (b.kind === 'sat' ? mid : treble);
      b.oscPhase = (b.oscPhase || 0) + dt * (b.oscFreq * (0.45 + mag * 1.15 + bandLevel * 0.8));

      // Volume-responsive harmonic breathing (monopole radial mode synced sharply to bass vibrations)
      const bEnv = world.bassEnv || 0;
      const monopoleAmp = b.kind === 'core'
        ? (bEnv * 0.30 + bass * 0.16 + peak * 0.16)
        : (b.kind === 'sat' ? (mid * 0.22 + bEnv * 0.18) : (treble * 0.26 + bEnv * 0.10));
      const idleBreath = Math.sin(b.oscPhase * 0.45 + b.phase) * 0.025;
      const bassBeatMod = b.kind === 'core' ? (0.78 + 0.22 * Math.sin((world.bassPhase || 0) + b.phase)) : (0.7 + 0.3 * Math.sin(b.oscPhase));
      b.r = b.baseR * (1 + idleBreath + monopoleAmp * mag * bassBeatMod);

      // Standing-wave eigenmode potential (Chladni / cavity acoustics)
      const mode = computeAcousticModePotential(b.x, b.y, t, levels, mag);
      const modeCoupling = b.kind === 'core' ? 0.55 : (b.kind === 'sat' ? 0.95 : 1.35);
      fx += mode.fx * modeCoupling * b.mass;
      fy += mode.fy * modeCoupling * b.mass;

      // Neutral-buoyancy equilibrium springs (always centered around chamber mid-plane; zero gravity!)
      const driftScale = 0.58 + mag * 0.82;
      const anchorX = b.kind === 'core'
        ? Math.sin(t * (0.34 + mag * 0.28) + b.phase) * (0.065 + mid * 0.14) * driftScale
        : (b.kind === 'sat'
            ? (i % 2 === 0 ? -1 : 1) * (0.23 + bass * 0.14 * mag) + Math.sin(t * (0.42 + mag * 0.44) + b.phase) * 0.08 * driftScale
            : Math.cos(t * (0.56 + mag * 0.82) + b.phase) * (0.27 + treble * 0.16 * mag));

      const anchorY = b.kind === 'core'
        ? Math.cos(t * (0.31 + mag * 0.32) + b.phase) * (0.075 + bass * 0.11) * driftScale
        : (b.kind === 'sat'
            ? Math.sin(t * (0.39 + mag * 0.42) + b.phase) * (0.15 + mid * 0.15) * driftScale
            : Math.sin(t * (0.54 + mag * 0.78) + b.phase) * (0.24 + treble * 0.17 * mag));

      const kBuoyant = (b.kind === 'core' ? 3.8 : (b.kind === 'sat' ? 2.9 : 2.3)) * (0.70 + mag * 0.95);
      fx += (anchorX - b.x) * kBuoyant * b.mass;
      fy += (anchorY - b.y + world.slosh * 0.25) * kBuoyant * b.mass;

      // Gentle rotational acoustic streaming (Eckart streaming vortex in fluid cavity)
      const streamStrength = (0.18 + mag * 0.40) * b.mass;
      fx += (-b.y) * streamStrength;
      fy += (b.x) * streamStrength;

      // Traveling acoustic / mouse wavefront radiation pressure (finite wave speed from wave origin!)
      for (let w = 0; w < world.waveFronts.length; w++) {
        const wf = world.waveFronts[w];
        const wdx = b.x - (Number(wf.ox) || 0);
        const wdy = b.y - (Number(wf.oy) || 0);
        const distC = Math.sqrt(wdx * wdx + wdy * wdy) || 0.04;
        const dr = distC - wf.r;
        const bandWidth = wf.kind === 'mouse' ? 0.10 : 0.095;
        const pulse = Math.exp(-(dr * dr) / (2 * bandWidth * bandWidth));
        if (pulse > 0.04) {
          const atten = wf.amp / (1 + 1.85 * distC);
          const kindScale = wf.kind === 'mouse'
            ? 2.6
            : (b.kind === 'drop' ? 5.2 : (b.kind === 'sat' ? 3.5 : 2.3));
          const radialForce = pulse * atten * kindScale * b.mass;
          fx += (wdx / distC) * radialForce;
          fy += (wdy / distC) * radialForce;
        }
      }

      // Transfer splash impulse to ferrofluid blobs near bass x mouse/touch wave collisions
      for (let c = 0; c < collisionImpulses.length; c++) {
        const col = collisionImpulses[c];
        const cdx = b.x - col.x;
        const cdy = b.y - col.y;
        const cDist = Math.sqrt(cdx * cdx + cdy * cdy) || 0.04;
        if (cDist < 0.36) {
          const cFalloff = 1 - cDist / 0.36;
          const splash = col.energy * cFalloff * 3.8 * b.mass;
          fx += ((cdx / cDist) * 0.7 + col.nx * 0.3) * splash;
          fy += ((cdy / cDist) * 0.7 + col.ny * 0.3) * splash;
        }
      }

      // Interactive pointer/touch magnetic dipole swirl (laptop mouse & hand touch sculpt waves smoothly)
      if (pointer && pointer.active) {
        const dx = b.x - pointer.x;
        const dy = b.y - pointer.y;
        const distSq = dx * dx + dy * dy;
        const maxRange = (pointer.mode === 'mouse' || pointer.mode === 'touch') ? 0.46 : 0.28;
        if (distSq < maxRange && distSq > 0.0004) {
          const dist = Math.sqrt(distSq);
          const maxR = Math.sqrt(maxRange);
          const influence = 1 - dist / maxR;
          const pStrength = pointer.strength !== undefined ? clamp(Number(pointer.strength) || 0, 0, 1) : 1;
          const radialSign = pointer.mode === 'mouse' ? -0.95 : 0.65;
          const swirlGain = pointer.mode === 'mouse' ? 2.45 : 2.15;
          fx += (pointer.vx * swirlGain + (dx / dist) * radialSign * pStrength) * influence * b.mass;
          fy += (pointer.vy * swirlGain + (dy / dist) * radialSign * pStrength) * influence * b.mass;
        }
      }

      // Stokes viscous drag: smaller droplets dissipate momentum faster (~ 1 / R)
      const stokesGamma = (0.21 / Math.max(0.03, b.baseR)) * (playing ? 0.68 : 0.78);
      const damp = Math.exp(-clamp(stokesGamma, 1.3, 4.2) * dt);
      b.vx = (b.vx + (fx / b.mass) * dt) * damp;
      b.vy = (b.vy + (fy / b.mass) * dt) * damp;
    }

    // 2. Pairwise Secondary Bjerknes acoustic coupling + surface tension & soft pressure repulsion
    for (let i = 0; i < blobs.length; i++) {
      for (let j = i + 1; j < blobs.length; j++) {
        const a = blobs[i];
        const b = blobs[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.0001;
        const nx = dx / dist;
        const ny = dy / dist;
        const minDist = (a.r + b.r) * 0.84;
        const pullDist = (a.r + b.r) * 2.55;
        const invSum = 1 / (a.mass + b.mass);

        if (dist < minDist) {
          // Soft incompressible fluid core push-out
          const overlap = minDist - dist;
          const push = overlap * 27.0 * dt;
          a.vx -= nx * push * b.mass * invSum;
          a.vy -= ny * push * b.mass * invSum;
          b.vx += nx * push * a.mass * invSum;
          b.vy += ny * push * a.mass * invSum;
        } else {
          // Secondary Bjerknes force: in-phase oscillation attracts, out-of-phase repels
          const cosDelta = Math.cos((a.oscPhase || 0) - (b.oscPhase || 0));
          const bjerknesMag = clamp(
            ((a.r * b.r * 1.9) * cosDelta * (0.25 + mag * 0.95)) / (dist * dist + 0.06),
            -0.55,
            0.55
          ) * dt;
          // Capillary surface-tension cohesion when near merge range
          const capillary = dist < pullDist
            ? (1 - (dist - minDist) / (pullDist - minDist)) * (playing ? 0.56 : 0.44) * dt
            : 0;
          const netPull = bjerknesMag + capillary;
          a.vx += nx * netPull * b.mass * invSum;
          a.vy += ny * netPull * b.mass * invSum;
          b.vx -= nx * netPull * a.mass * invSum;
          b.vy -= ny * netPull * a.mass * invSum;
        }
      }
    }

    // 3. Semi-implicit Euler integration + elastic acoustic chamber reflections
    for (let i = 0; i < blobs.length; i++) {
      const b = blobs[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      const xLim = Math.max(0.24, halfW - b.r * 0.55);
      if (b.x < -xLim) { b.x = -xLim; b.vx = Math.abs(b.vx) * wallRestitution; }
      else if (b.x > xLim) { b.x = xLim; b.vx = -Math.abs(b.vx) * wallRestitution; }

      if (b.y > maxY - b.r) { b.y = maxY - b.r; b.vy = -Math.abs(b.vy) * wallRestitution; }
      if (b.y < minY + b.r) { b.y = minY + b.r; b.vy = Math.abs(b.vy) * wallRestitution; }
    }

    // 4. Harmonic floating micro-specks tracking upper-order standing waves
    for (let i = 0; i < world.specks.length; i++) {
      const s = world.specks[i];
      const ang = s.phase + t * (0.42 + mag * 0.72);
      const rad = 0.25 + (i % 3) * 0.08 + treble * 0.16 * mag;
      const tx = Math.cos(ang) * rad;
      const ty = Math.sin(ang * 0.86) * rad * 0.90;
      const mode = computeAcousticModePotential(s.x, s.y, t, levels, mag);
      let sx = (tx - s.x) * (2.6 + mag * 3.0) + mode.fx * 1.4;
      let sy = (ty - s.y) * (2.6 + mag * 3.0) + mode.fy * 1.4;
      for (let w = 0; w < world.waveFronts.length; w++) {
        const wf = world.waveFronts[w];
        const wdx = s.x - (Number(wf.ox) || 0);
        const wdy = s.y - (Number(wf.oy) || 0);
        const distS = Math.sqrt(wdx * wdx + wdy * wdy) || 0.04;
        const dr = distS - wf.r;
        const pulse = Math.exp(-(dr * dr) / (2 * 0.085 * 0.085));
        if (pulse > 0.05) {
          sx += (wdx / distS) * pulse * wf.amp * 2.8;
          sy += (wdy / distS) * pulse * wf.amp * 2.8;
        }
      }
      if (pointer && pointer.active && pointer.mode === 'mouse') {
        const pdx = s.x - pointer.x;
        const pdy = s.y - pointer.y;
        const pDist = Math.sqrt(pdx * pdx + pdy * pdy) || 0.05;
        if (pDist < 0.55) {
          const pinf = (1 - pDist / 0.55) * (pointer.strength !== undefined ? clamp(Number(pointer.strength) || 0, 0, 1) : 1);
          sx += (pointer.vx * 1.8 - (pdx / pDist) * 0.8) * pinf;
          sy += (pointer.vy * 1.8 - (pdy / pDist) * 0.8) * pinf;
        }
      }
      const damp = Math.exp(-2.1 * dt);
      s.vx = (s.vx + sx * dt) * damp;
      s.vy = (s.vy + sy * dt) * damp;
      s.x += s.vx * dt;
      s.y += s.vy * dt;

      const xLim = Math.max(0.24, halfW - 0.04);
      if (s.x < -xLim) { s.x = -xLim; s.vx = Math.abs(s.vx) * 0.5; }
      if (s.x > xLim) { s.x = xLim; s.vx = -Math.abs(s.vx) * 0.5; }
      if (s.y > maxY - 0.04) { s.y = maxY - 0.04; s.vy = -Math.abs(s.vy) * 0.5; }
      if (s.y < minY + 0.04) { s.y = minY + 0.04; s.vy = Math.abs(s.vy) * 0.5; }
    }

    return world;
  }

  function loadState() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_STATE };
      const parsed = JSON.parse(raw);
      return {
        enabled: Boolean(parsed && parsed.enabled === true),
        glass: clamp(Number(parsed && parsed.glass) || DEFAULT_STATE.glass, 20, 90),
        touchWaves: parsed && parsed.touchWaves === false ? false : true
      };
    } catch (_) {
      return { ...DEFAULT_STATE };
    }
  }

  function saveState(st) {
    try {
      if (root.localStorage) {
        root.localStorage.setItem(STORAGE_KEY, JSON.stringify({
          enabled: Boolean(st.enabled),
          glass: clamp(Math.round(Number(st.glass) || DEFAULT_STATE.glass), 20, 90),
          touchWaves: st.touchWaves !== false
        }));
      }
    } catch (_) {}
  }

  // --- GLSL Backlit Acoustic Resonator Glass + Zero-Gravity Ferrofluid ---
  const VERT_SRC = `
    attribute vec2 aPos;
    void main() {
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const FRAG_SRC = `
    precision highp float;
    uniform vec2 uRes;
    uniform float uTime;
    uniform float uBass;
    uniform float uBassPhase;
    uniform float uRms;
    uniform float uPeak;
    uniform vec3 uPrimary;
    uniform vec3 uSecondary;
    uniform vec3 uPeakAccent;
    uniform float uIsDark;
    uniform float uGlass;
    uniform float uRipple;
    uniform float uSlosh;
    uniform float uMag;
    uniform float uWaveR;
    uniform float uWaveA;
    uniform vec2 uPointer;
    uniform float uPointerStrength;
    uniform vec4 uWaves[${MAX_WAVEFRONTS}];       // x = radius, y = amp, zw = origin xy
    uniform float uWaveKinds[${MAX_WAVEFRONTS}];  // 0 = bass, 1 = mouse/touch, 2 = collision
    uniform vec4 uCollisions[${MAX_COLLISIONS}];  // xy = pos, z = radius, w = amp
    uniform vec4 uBlobs[${BLOB_COUNT}];           // xy = pos, z = radius, w = stretchY
    uniform vec3 uSpecks[${SPECK_COUNT}];         // xy = pos, z = radius

    float smin(float a, float b, float k) {
      float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
      return mix(b, a, h) - k * h * (1.0 - h);
    }

    float fluidField(vec2 p, out float speckField) {
      // Zero-gravity floating metaball field with viscous smin bridges & bass-synced capillary harmonics
      float blendBase = mix(0.090, 0.072, uMag) + uPeak * 0.036 + uBass * 0.020;
      float bassOsc = uBass * uMag;
      float d = 10.0;
      for (int i = 0; i < ${BLOB_COUNT}; i++) {
        vec4 b = uBlobs[i];
        vec2 dp = p - b.xy;
        dp.y /= max(0.74, min(1.38, b.w));
        float ang = atan(dp.y, dp.x);
        float harmonic3 = sin(ang * 3.0 + uBassPhase * (0.95 + float(i) * 0.14) + uTime * 0.9);
        float harmonic5 = cos(ang * 5.0 - uBassPhase * (1.35 + float(i) * 0.11));
        float capAmp = 0.002 + uRipple * 0.34 * uMag + bassOsc * (i < 4 ? 0.015 : 0.010);
        float capWave = (harmonic3 * 0.68 + harmonic5 * 0.32) * capAmp;
        float bi = length(dp) - (b.z + capWave);
        d = i == 0 ? bi : smin(d, bi, i < 4 ? blendBase : blendBase * 0.72);
      }

      // Subtle magnetic meniscus bulge under moving laptop mouse cursor or touch finger
      if (uPointerStrength > 0.02) {
        float pDist = length(p - uPointer);
        float pull = exp(-(pDist * pDist) / 0.060) * uPointerStrength * 0.022;
        d -= pull;
      }

      // Localized meniscus ripple dimple where bass wave & mouse/touch wave collide
      for (int c = 0; c < ${MAX_COLLISIONS}; c++) {
        vec4 col = uCollisions[c];
        if (col.w > 0.02) {
          float cd = length(p - col.xy);
          d -= sin((cd - col.z) * 42.0) * exp(-(cd * cd) / 0.025) * col.w * 0.008;
        }
      }

      float sd = 10.0;
      for (int i = 0; i < ${SPECK_COUNT}; i++) {
        vec3 sp = uSpecks[i];
        sd = min(sd, length(p - sp.xy) - sp.z);
      }
      speckField = sd;
      return d;
    }

    void main() {
      vec2 uv = (gl_FragCoord.xy - 0.5 * uRes.xy) / min(uRes.x, uRes.y);
      vec2 p = uv;

      // Soft backlit resonator glass gradient synced to active Svara theme
      float gradY = clamp((p.y + 0.85) / 1.7, 0.0, 1.0);
      vec3 warmHigh = mix(uPrimary, vec3(1.0, 0.96, 0.88), uIsDark > 0.5 ? 0.28 : 0.48);
      vec3 deepLow = mix(uSecondary, uPrimary, 0.42);
      vec3 chamberCol = mix(warmHigh, deepLow, smoothstep(0.0, 1.0, gradY));

      float rDist = length(p - vec2(0.0, uSlosh * 0.08));
      float backlight = exp(-rDist * rDist * 1.15) * (0.76 + uRms * 0.20 + uBass * 0.14 + uPeak * 0.10);
      float glassSheen = smoothstep(0.45, -0.25, p.x * 0.65 - p.y * 0.85 + sin(uTime * 0.16) * 0.06);

      // Wave superposition + constructive interference where bass waves collide with mouse/touch waves
      float bassField = 0.0;
      float ptrField = 0.0;
      float colField = 0.0;
      for (int w = 0; w < ${MAX_WAVEFRONTS}; w++) {
        vec4 wf = uWaves[w];
        if (wf.y > 0.01) {
          float wd = abs(length(p - wf.zw) - wf.x);
          float ring = exp(-(wd * wd) / 0.0055) * wf.y;
          float kind = uWaveKinds[w];
          if (kind < 0.5) bassField += ring;
          else if (kind < 1.5) ptrField += ring;
          else colField += ring * 1.15;
        }
      }
      // Caustic flash rings at exact circle-circle collision hotspots
      float splashFlash = 0.0;
      for (int c = 0; c < ${MAX_COLLISIONS}; c++) {
        vec4 col = uCollisions[c];
        if (col.w > 0.02) {
          float cd = length(p - col.xy);
          float coreGlow = exp(-(cd * cd) / 0.016) * col.w;
          float ringDistC = abs(cd - col.z);
          float splashRing = exp(-(ringDistC * ringDistC) / 0.0022) * col.w;
          splashFlash += (coreGlow * 0.38 + splashRing * 0.62);
        }
      }
      float interference = min(1.5, bassField * ptrField * 2.2);
      float acousticRing = (bassField * 0.28) + (ptrField * 0.26) + (colField * 0.32) + (interference * 0.55) + (splashFlash * 0.42);
      // Gentle traveling bass wave across the whole glass chamber (no harsh center pulsing)
      float bassWave = (0.5 + 0.5 * sin(rDist * 10.5 - uBassPhase * 1.4)) * exp(-rDist * 0.45) * uBass * uMag * 0.085;
      float cursorGlow = exp(-dot(p - uPointer, p - uPointer) / 0.09) * uPointerStrength * 0.18;

      chamberCol += vec3(1.0) * glassSheen * (uIsDark > 0.5 ? 0.08 : 0.15);
      chamberCol += mix(uPrimary, vec3(1.0), 0.45) * (acousticRing + bassWave + cursorGlow);
      chamberCol += vec3(1.0, 0.98, 0.94) * (interference * 0.28 + splashFlash * 0.24);

      float chamberAlpha = clamp(mix(0.74, 0.24, uGlass) * (0.55 + 0.45 * backlight), 0.12, 0.80);

      float specks;
      float df = fluidField(p, specks);

      float aa = 1.05 / min(uRes.x, uRes.y);
      float blobMask = 1.0 - smoothstep(-aa, aa, df);
      float speckMask = 1.0 - smoothstep(-aa, aa, specks);
      float fluidMask = max(blobMask, speckMask);

      // Crisp glossy oil-meniscus highlight rim & defined curved specular glint
      float meniscus = exp(-max(0.0, df) * 44.0) * 0.34;
      float specEdge = smoothstep(-0.014, -0.001, df) * (1.0 - smoothstep(-0.001, 0.0025, df));
      vec3 inkColor = mix(mix(uSecondary * 0.38, vec3(0.05, 0.03, 0.06), 0.35), mix(uSecondary * 0.28, vec3(0.02, 0.012, 0.03), 0.42), uIsDark);
      vec3 edgeSheen = mix(uPrimary, vec3(1.0), 0.24);
      vec3 peakGlowCol = mix(uPrimary, uPeakAccent, clamp(uPeak * 0.9 + acousticRing * 0.85, 0.0, 1.0));

      float gx = 0.0;
      float gy = 0.0;
      if (df < 0.004) {
        float eps = 0.004;
        float sx;
        gx = fluidField(p + vec2(eps, 0.0), sx) - df;
        gy = fluidField(p + vec2(0.0, eps), sx) - df;
      }
      vec2 gradN = normalize(vec2(gx, gy) + vec2(0.0001));
      float liquidShine = pow(max(0.0, dot(gradN, normalize(vec2(-0.55, 0.83)))), 18.0) * smoothstep(-0.06, -0.003, df);
      float rimBounce = pow(max(0.0, dot(gradN, normalize(vec2(0.62, -0.78)))), 10.0) * smoothstep(-0.04, -0.002, df);

      vec3 fluidCol = inkColor
        + peakGlowCol * specEdge * (0.48 + uPeak * 0.36 + acousticRing * 0.55)
        + edgeSheen * liquidShine * (0.62 + uBass * 0.22)
        + uPeakAccent * rimBounce * (0.18 + uPeak * 0.42);

      vec3 bgPremul = (chamberCol + edgeSheen * meniscus * 0.32) * chamberAlpha;
      float fluidAlpha = mix(0.94, 0.76, uGlass * 0.6);
      float outAlpha = mix(chamberAlpha, max(chamberAlpha, fluidAlpha), fluidMask);
      vec3 outCol = mix(bgPremul, fluidCol * fluidAlpha, fluidMask);

      gl_FragColor = vec4(clamp(outCol, 0.0, outAlpha), clamp(outAlpha, 0.0, 0.96));
    }
  `;

  // --- Runtime state ---
  let canvas = null;
  let gl = null;
  let ctx2d = null;
  let useWebGL = false;
  let program = null;
  let uniforms = null;

  let npCanvas = null;
  let npCtx = null;
  let driveCanvas = null;
  let driveCtx = null;
  let webAodCanvas = null;
  let webAodCtx = null;
  let webAodOpen = false;
  let webAodTimer = null;
  let webAodWakeLock = null;

  let rafId = null;
  let cfg = loadState();
  let initialized = false;
  let lastFrameMs = 0;
  let timeSec = 0;
  let lastLevelAtMs = 0;
  let viewW = 360;
  let viewH = 800;

  let targetLevels = { bass: 0, mid: 0, treble: 0, rms: 0, peak: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0] };
  let smoothLevels = { bass: 0, mid: 0, treble: 0, rms: 0, peak: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0] };

  let curPrimaryRgb = [248, 231, 160];
  let curSecRgb = [59, 31, 74];
  let curPeakRgb = [255, 74, 38];
  let curCoreDark = 1;
  let curGlass = cfg.glass / 100;
  let lastNativeAnalysisState = null;
  let cachedThemeTarget = null;

  let world = createPhysicsBodies();
  let pointerState = { active: false, mode: 'mouse', x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0, lastX: 0, lastY: 0, strength: 0, lastMoveMs: 0 };
  let webAodBrightDragging = false;
  let pointerMoveRaf = null;
  let pendingPointerMove = null;
  function clearPointerAttractor(resetImmediate) {
    pendingPointerMove = null;
    if (pointerMoveRaf && typeof root.cancelAnimationFrame === 'function') {
      root.cancelAnimationFrame(pointerMoveRaf);
      pointerMoveRaf = null;
    }
    pointerState.active = false;
    pointerState.vx = 0;
    pointerState.vy = 0;
    pointerState.tx = 0;
    pointerState.ty = 0;
    if (resetImmediate) {
      pointerState.x = 0;
      pointerState.y = 0;
      pointerState.strength = 0;
    }
  }
  let pendingScrollImpulse = 0;
  let lastScrollTop = 0;

  const blobUniformBuf = new Float32Array(BLOB_COUNT * 4);
  const speckUniformBuf = new Float32Array(SPECK_COUNT * 3);
  const waveUniformBuf = new Float32Array(MAX_WAVEFRONTS * 4);
  const waveKindUniformBuf = new Float32Array(MAX_WAVEFRONTS);
  const collisionUniformBuf = new Float32Array(MAX_COLLISIONS * 4);

  function getChamberBounds() {
    const minDim = Math.max(200, Math.min(viewW, viewH));
    const halfW = (viewW * 0.5) / minDim;
    const halfH = (viewH * 0.5) / minDim;
    // Symmetric zero-gravity acoustic chamber bounds
    return {
      halfW,
      minY: -halfH + 0.06,
      maxY: halfH - 0.06
    };
  }

  function prefersReducedMotion() {
    try {
      return Boolean(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_) {
      return false;
    }
  }

  function readThemeTarget() {
    const doc = root.document;
    if (!doc || !doc.documentElement) {
      return { primary: [230, 155, 126], secondary: [70, 51, 44], isDark: true };
    }
    const html = doc.documentElement;
    const isDark = html.classList.contains('dark');
    if (typeof root.getComputedStyle !== 'function') {
      return {
        primary: isDark ? [116, 181, 135] : [62, 107, 75],
        secondary: [46, 79, 66],
        isDark
      };
    }
    const cs = root.getComputedStyle(html);
    const themePri = parseRgbString(cs.getPropertyValue('--theme-ambient-rgb'), isDark ? [248, 231, 160] : [59, 31, 74]);
    const themeSec = parseRgbString(cs.getPropertyValue('--theme-ambient-sec-rgb'), [59, 31, 74]);
    const themePeak = parseRgbString(cs.getPropertyValue('--theme-peak-rgb'), [255, 74, 38]);
    const ambPri = parseRgbString(cs.getPropertyValue('--ambient-rgb'), themePri);
    const matchCover = !(root.SvaraCustomize && typeof root.SvaraCustomize.getPrefs === 'function' && root.SvaraCustomize.getPrefs().matchCoverGlow === false);
    return { primary: matchCover ? mixRgb(themePri, ambPri, 0.35) : themePri, secondary: themeSec, peak: themePeak, isDark };
  }

  function syncNativeAnalysisFlag(shouldAnalyze) {
    const flag = Boolean(shouldAnalyze);
    if (lastNativeAnalysisState === flag) return;
    lastNativeAnalysisState = flag;
    try {
      const np = root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.SvaraPlayback;
      if (np && typeof np.setAudioAnalysisEnabled === 'function') {
        np.setAudioAnalysisEnabled({ enabled: flag }).catch(() => {});
      }
    } catch (_) {}
  }

  function compileShader(context, type, src) {
    const shader = context.createShader(type);
    context.shaderSource(shader, src);
    context.compileShader(shader);
    if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) {
      context.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function initWebGL(targetCanvas) {
    try {
      const context = targetCanvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        powerPreference: 'default'
      }) || targetCanvas.getContext('experimental-webgl', { alpha: true, premultipliedAlpha: true });
      if (!context) return false;
      const vs = compileShader(context, context.VERTEX_SHADER, VERT_SRC);
      const fs = compileShader(context, context.FRAGMENT_SHADER, FRAG_SRC);
      if (!vs || !fs) return false;
      const prog = context.createProgram();
      context.attachShader(prog, vs);
      context.attachShader(prog, fs);
      context.linkProgram(prog);
      if (!context.getProgramParameter(prog, context.LINK_STATUS)) return false;

      context.useProgram(prog);
      const buf = context.createBuffer();
      context.bindBuffer(context.ARRAY_BUFFER, buf);
      context.bufferData(context.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), context.STATIC_DRAW);
      const posLoc = context.getAttribLocation(prog, 'aPos');
      context.enableVertexAttribArray(posLoc);
      context.vertexAttribPointer(posLoc, 2, context.FLOAT, false, 0, 0);

      gl = context;
      program = prog;
      uniforms = {
        uRes: context.getUniformLocation(prog, 'uRes'),
        uTime: context.getUniformLocation(prog, 'uTime'),
        uBass: context.getUniformLocation(prog, 'uBass'),
        uBassPhase: context.getUniformLocation(prog, 'uBassPhase'),
        uRms: context.getUniformLocation(prog, 'uRms'),
        uPeak: context.getUniformLocation(prog, 'uPeak'),
        uPrimary: context.getUniformLocation(prog, 'uPrimary'),
        uSecondary: context.getUniformLocation(prog, 'uSecondary'),
        uPeakAccent: context.getUniformLocation(prog, 'uPeakAccent'),
        uIsDark: context.getUniformLocation(prog, 'uIsDark'),
        uGlass: context.getUniformLocation(prog, 'uGlass'),
        uRipple: context.getUniformLocation(prog, 'uRipple'),
        uSlosh: context.getUniformLocation(prog, 'uSlosh'),
        uMag: context.getUniformLocation(prog, 'uMag'),
        uWaveR: context.getUniformLocation(prog, 'uWaveR'),
        uWaveA: context.getUniformLocation(prog, 'uWaveA'),
        uPointer: context.getUniformLocation(prog, 'uPointer'),
        uPointerStrength: context.getUniformLocation(prog, 'uPointerStrength'),
        uWaves: context.getUniformLocation(prog, 'uWaves'),
        uWaveKinds: context.getUniformLocation(prog, 'uWaveKinds'),
        uCollisions: context.getUniformLocation(prog, 'uCollisions'),
        uBlobs: context.getUniformLocation(prog, 'uBlobs'),
        uSpecks: context.getUniformLocation(prog, 'uSpecks')
      };
      context.enable(context.BLEND);
      context.blendFunc(context.ONE, context.ONE_MINUS_SRC_ALPHA);
      return true;
    } catch (_) {
      return false;
    }
  }

  function resize() {
    if (!canvas) return;
    const doc = root.document;
    const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
    viewW = Math.max(240, Math.round((rect && rect.width) || root.innerWidth || (doc && doc.documentElement.clientWidth) || 360));
    viewH = Math.max(360, Math.round((rect && rect.height) || root.innerHeight || (doc && doc.documentElement.clientHeight) || 800));
    const dpr = Math.min(2, Math.max(1, root.devicePixelRatio || 1));
    if (useWebGL && gl) {
      // Crisp DPR-matched backing buffer (capped at 2x) — eliminates half-res upscaling blur
      canvas.width = Math.max(240, Math.round(viewW * dpr));
      canvas.height = Math.max(360, Math.round(viewH * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
    } else if (ctx2d) {
      canvas.width = Math.round(viewW * dpr);
      canvas.height = Math.round(viewH * dpr);
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    if (npCanvas) {
      const npr = npCanvas.getBoundingClientRect ? npCanvas.getBoundingClientRect() : null;
      const nw = (npr && npr.width > 0) ? npr.width : viewW;
      const nh = (npr && npr.height > 0) ? npr.height : viewH;
      npCanvas.width = Math.max(240, Math.round(nw * dpr));
      npCanvas.height = Math.max(240, Math.round(nh * dpr));
    }
    if (driveCanvas) {
      driveCanvas.width = Math.max(240, Math.round(viewW * dpr));
      driveCanvas.height = Math.max(360, Math.round(viewH * dpr));
    }
    if (webAodCanvas) {
      webAodCanvas.width = Math.max(240, Math.round(viewW * dpr));
      webAodCanvas.height = Math.max(360, Math.round(viewH * dpr));
    }
  }

  function isDriveOverlayOpen() {
    const doc = root.document;
    const el = doc && typeof doc.getElementById === 'function' ? doc.getElementById('svara-drive-modal') : null;
    return Boolean(el && el.classList && el.classList.contains('is-open'));
  }

  function isOverlayFluidNeeded() {
    return webAodOpen || isDriveOverlayOpen();
  }

  function isNonInteractiveOverlay() {
    return isDriveOverlayOpen() && !webAodOpen;
  }

  function ensureCanvas() {
    const doc = root.document;
    if (!doc) return null;
    if (canvas && doc.body.contains(canvas)) return canvas;
    canvas = typeof doc.getElementById === 'function' ? doc.getElementById('svara-ferrofluid-canvas') : null;
    if (!canvas) {
      canvas = doc.createElement('canvas');
      canvas.id = 'svara-ferrofluid-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      doc.body.insertBefore(canvas, doc.body.firstChild);
    }
    useWebGL = initWebGL(canvas);
    if (!useWebGL) ctx2d = canvas.getContext('2d', { alpha: true });
    resize();
    return canvas;
  }

  function ensureNpCanvas() {
    const doc = root.document;
    if (!doc || !cfg.enabled) return null;
    const modal = doc.getElementById('now-playing-modal');
    if (!modal || !modal.classList.contains('is-open')) return null;
    if (npCanvas && modal.contains(npCanvas)) return npCanvas;
    npCanvas = doc.getElementById('svara-ferrofluid-np-canvas');
    if (!npCanvas) {
      npCanvas = doc.createElement('canvas');
      npCanvas.id = 'svara-ferrofluid-np-canvas';
      npCanvas.setAttribute('aria-hidden', 'true');
      const glow = doc.getElementById('np-ambient-glow');
      if (glow && glow.nextSibling) modal.insertBefore(npCanvas, glow.nextSibling);
      else modal.insertBefore(npCanvas, modal.firstChild);
    }
    npCtx = npCanvas.getContext('2d', { alpha: true });
    npCanvas.width = Math.max(200, Math.round(viewW * 0.80));
    npCanvas.height = Math.max(280, Math.round(viewH * 0.80));
    return npCanvas;
  }

  function ensureDriveCanvas() {
    const doc = root.document;
    if (!doc || !isDriveOverlayOpen() || typeof doc.getElementById !== 'function') return null;
    const el = doc.getElementById('drive-ferrofluid-canvas');
    if (!el) return null;
    if (driveCanvas !== el || !driveCtx) {
      driveCanvas = el;
      driveCtx = el.getContext('2d', { alpha: true });
      driveCanvas.width = Math.max(200, Math.round(viewW * 0.65));
      driveCanvas.height = Math.max(280, Math.round(viewH * 0.65));
    }
    return driveCanvas;
  }

  function ensureWebAodCanvas() {
    const doc = root.document;
    if (!doc || !webAodOpen || typeof doc.getElementById !== 'function') return null;
    const el = doc.getElementById('web-aod-ferrofluid-canvas');
    if (!el) return null;
    if (webAodCanvas !== el || !webAodCtx) {
      webAodCanvas = el;
      webAodCtx = el.getContext('2d', { alpha: true });
      webAodCanvas.width = Math.max(200, Math.round(viewW * 0.72));
      webAodCanvas.height = Math.max(280, Math.round(viewH * 0.72));
    }
    return webAodCanvas;
  }

  function isMusicPlaying() {
    try {
      if (root.state && typeof root.state.isPlaying === 'boolean') return root.state.isPlaying;
    } catch (_) {}
    return false;
  }

  function sampleTargetLevels(nowMs, playing) {
    if (!playing) {
      return { bass: 0, mid: 0, treble: 0, rms: 0, peak: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0] };
    }
    if (nowMs - lastLevelAtMs < 650) return targetLevels;
    if (typeof root.__svaraPeekWebAudioLevels === 'function') {
      const wl = root.__svaraPeekWebAudioLevels();
      if (wl) return wl;
    }
    const s = nowMs / 1000;
    const bass = 0.25 + 0.30 * Math.pow(0.5 + 0.5 * Math.sin(s * 2.15), 2.2);
    const mid = 0.20 + 0.24 * (0.5 + 0.5 * Math.sin(s * 3.1 + 1.1));
    const treble = 0.14 + 0.22 * (0.5 + 0.5 * Math.cos(s * 5.2 + 0.4));
    const peak = Math.pow(Math.max(0, Math.sin(s * 2.15)), 6.0) * 0.55;
    return {
      bass, mid, treble, rms: (bass + mid + treble) / 3, peak,
      bands: [bass, bass * 0.85, mid, mid * 0.9, mid * 0.75, treble * 1.1, treble, treble * 0.7]
    };
  }

  function renderFallback2D() {
    if (!ctx2d) return;
    ctx2d.clearRect(0, 0, viewW, viewH);
    const minDim = Math.min(viewW, viewH);
    const alphaChamber = clamp(0.74 - curGlass * 0.46, 0.16, 0.76);
    const grad = ctx2d.createRadialGradient(viewW * 0.5, viewH * 0.5, minDim * 0.08, viewW * 0.5, viewH * 0.5, Math.max(viewW, viewH) * 0.65);
    grad.addColorStop(0, rgbCss(mixRgb(curPrimaryRgb, [255, 244, 224], 0.35), alphaChamber));
    grad.addColorStop(1, rgbCss(curSecRgb, alphaChamber * 0.65));
    ctx2d.fillStyle = grad;
    ctx2d.fillRect(0, 0, viewW, viewH);

    const toPxX = (ux) => viewW * 0.5 + ux * minDim;
    const toPxY = (uy) => viewH * 0.5 - uy * minDim;

    if (Array.isArray(world.waveFronts)) {
      for (let w = 0; w < world.waveFronts.length; w++) {
        const wf = world.waveFronts[w];
        if (wf && wf.amp > 0.04) {
          const isCol = wf.kind === 'collision';
          ctx2d.strokeStyle = rgbCss(mixRgb(curPrimaryRgb, [255, 255, 255], isCol ? 0.8 : 0.4), wf.amp * (isCol ? 0.34 : 0.22));
          ctx2d.lineWidth = isCol ? 2.5 : 2;
          ctx2d.beginPath();
          ctx2d.arc(toPxX(wf.ox || 0), toPxY(wf.oy || 0), wf.r * minDim, 0, Math.PI * 2);
          ctx2d.stroke();
        }
      }
    }
    if (Array.isArray(world.collisions)) {
      for (let c = 0; c < world.collisions.length; c++) {
        const col = world.collisions[c];
        if (col && col.amp > 0.04) {
          ctx2d.strokeStyle = rgbCss([255, 250, 240], col.amp * 0.45);
          ctx2d.lineWidth = 2;
          ctx2d.beginPath();
          ctx2d.arc(toPxX(col.x), toPxY(col.y), col.r * minDim, 0, Math.PI * 2);
          ctx2d.stroke();
        }
      }
    }
    if (pointerState.strength > 0.04) {
      const pg = ctx2d.createRadialGradient(toPxX(pointerState.x), toPxY(pointerState.y), 2, toPxX(pointerState.x), toPxY(pointerState.y), minDim * 0.22);
      pg.addColorStop(0, rgbCss(mixRgb(curPrimaryRgb, [255, 255, 255], 0.35), pointerState.strength * 0.22));
      pg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx2d.fillStyle = pg;
      ctx2d.fillRect(0, 0, viewW, viewH);
    }

    ctx2d.fillStyle = `rgba(10, 12, 14, ${(0.92 - curGlass * 0.2).toFixed(2)})`;
    for (let i = 0; i < world.blobs.length; i++) {
      const b = world.blobs[i];
      ctx2d.beginPath();
      ctx2d.arc(toPxX(b.x), toPxY(b.y), Math.max(3, b.r * minDim), 0, Math.PI * 2);
      ctx2d.fill();
    }
    for (let i = 0; i < world.specks.length; i++) {
      const s = world.specks[i];
      ctx2d.beginPath();
      ctx2d.arc(toPxX(s.x), toPxY(s.y), Math.max(1.5, s.r * minDim), 0, Math.PI * 2);
      ctx2d.fill();
    }
  }

  function renderFrame(dt) {
    if (!canvas) return;
    const nowMs = root.performance ? root.performance.now() : Date.now();
    const playing = isMusicPlaying();
    const driveOnly = isNonInteractiveOverlay();
    const allowInteractive = cfg.touchWaves && !driveOnly;
    smoothLevels = smoothAudioFrame(smoothLevels, sampleTargetLevels(nowMs, playing), dt);

    if (!allowInteractive) {
      pointerState.active = false;
      pointerState.strength = 0;
      pointerState.vx = 0;
      pointerState.vy = 0;
    }

    // Smooth cursor tracking & natural decay back to neutral center on release
    const ptrFollow = 1 - Math.exp(-14.0 * clamp(dt, 0.004, 0.08));
    if (!pointerState.active) {
      pointerState.tx = 0;
      pointerState.ty = 0;
    }
    pointerState.x += (pointerState.tx - pointerState.x) * ptrFollow;
    pointerState.y += (pointerState.ty - pointerState.y) * ptrFollow;
    const idleAgeMs = nowMs - (pointerState.lastMoveMs || 0);
    const targetPtrStr = (allowInteractive && pointerState.active && (pointerState.mode !== 'mouse' ? idleAgeMs < 3500 : idleAgeMs < 1400)) ? 1 : 0;
    const ptrRate = targetPtrStr > pointerState.strength ? 10.0 : 4.2;
    pointerState.strength += (targetPtrStr - pointerState.strength) * (1 - Math.exp(-ptrRate * clamp(dt, 0.004, 0.08)));

    const bounds = getChamberBounds();
    stepFluidPhysics(world, dt, {
      playing,
      levels: smoothLevels,
      time: timeSec,
      halfW: bounds.halfW,
      minY: bounds.minY,
      maxY: bounds.maxY,
      pointer: allowInteractive ? pointerState : null,
      touchWaves: allowInteractive,
      scrollImpulse: driveOnly ? 0 : pendingScrollImpulse
    });
    pendingScrollImpulse = 0;
    const vDecay = Math.exp(-7.5 * clamp(dt, 0.004, 0.08));
    pointerState.vx *= vDecay;
    pointerState.vy *= vDecay;

    const theme = cachedThemeTarget || (cachedThemeTarget = readThemeTarget());
    const cLerp = 1 - Math.exp(-3.6 * clamp(dt, 0.004, 0.08));
    curPrimaryRgb = mixRgb(curPrimaryRgb, theme.primary, cLerp);
    curSecRgb = mixRgb(curSecRgb, theme.secondary, cLerp);
    curPeakRgb = mixRgb(curPeakRgb, theme.peak || [255, 74, 38], cLerp);
    const wantDark = webAodOpen ? 1 : (theme.isDark ? 1 : 0);
    curCoreDark += (wantDark - curCoreDark) * cLerp;
    curGlass += ((webAodOpen ? 0.52 : cfg.glass / 100) - curGlass) * (1 - Math.exp(-9.0 * clamp(dt, 0.004, 0.08)));

    timeSec += dt * (playing ? (0.95 + smoothLevels.rms * 0.9) : 0.45);

    if (useWebGL && gl && program && uniforms) {
      for (let i = 0; i < BLOB_COUNT; i++) {
        const b = world.blobs[i];
        const stretch = clamp(1 + Math.abs(b.vy) * 0.28 - Math.abs(b.vx) * 0.14, 0.78, 1.34);
        blobUniformBuf[i * 4 + 0] = b.x;
        blobUniformBuf[i * 4 + 1] = b.y;
        blobUniformBuf[i * 4 + 2] = b.r;
        blobUniformBuf[i * 4 + 3] = stretch;
      }
      for (let i = 0; i < SPECK_COUNT; i++) {
        const s = world.specks[i];
        speckUniformBuf[i * 3 + 0] = s.x;
        speckUniformBuf[i * 3 + 1] = s.y;
        speckUniformBuf[i * 3 + 2] = s.r;
      }
      waveUniformBuf.fill(0);
      waveKindUniformBuf.fill(0);
      if (Array.isArray(world.waveFronts)) {
        for (let w = 0; w < Math.min(MAX_WAVEFRONTS, world.waveFronts.length); w++) {
          const wf = world.waveFronts[w];
          waveUniformBuf[w * 4 + 0] = wf.r || 0;
          waveUniformBuf[w * 4 + 1] = wf.amp || 0;
          waveUniformBuf[w * 4 + 2] = wf.ox || 0;
          waveUniformBuf[w * 4 + 3] = wf.oy || 0;
          waveKindUniformBuf[w] = wf.kind === 'collision' ? 2 : ((wf.kind === 'mouse' || wf.kind === 'touch') ? 1 : 0);
        }
      }
      collisionUniformBuf.fill(0);
      if (Array.isArray(world.collisions)) {
        for (let c = 0; c < Math.min(MAX_COLLISIONS, world.collisions.length); c++) {
          const col = world.collisions[c];
          collisionUniformBuf[c * 4 + 0] = col.x || 0;
          collisionUniformBuf[c * 4 + 1] = col.y || 0;
          collisionUniformBuf[c * 4 + 2] = col.r || 0;
          collisionUniformBuf[c * 4 + 3] = col.amp || 0;
        }
      }

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.uniform2f(uniforms.uRes, canvas.width, canvas.height);
      gl.uniform1f(uniforms.uTime, timeSec);
      gl.uniform1f(uniforms.uBass, smoothLevels.bass);
      gl.uniform1f(uniforms.uBassPhase, world.bassPhase || 0);
      gl.uniform1f(uniforms.uRms, smoothLevels.rms);
      gl.uniform1f(uniforms.uPeak, smoothLevels.peak);
      gl.uniform3f(uniforms.uPrimary, curPrimaryRgb[0] / 255, curPrimaryRgb[1] / 255, curPrimaryRgb[2] / 255);
      gl.uniform3f(uniforms.uSecondary, curSecRgb[0] / 255, curSecRgb[1] / 255, curSecRgb[2] / 255);
      if (uniforms.uPeakAccent) {
        gl.uniform3f(uniforms.uPeakAccent, curPeakRgb[0] / 255, curPeakRgb[1] / 255, curPeakRgb[2] / 255);
      }
      gl.uniform1f(uniforms.uIsDark, curCoreDark);
      gl.uniform1f(uniforms.uGlass, curGlass);
      gl.uniform1f(uniforms.uRipple, world.rippleAmp);
      gl.uniform1f(uniforms.uSlosh, world.slosh);
      gl.uniform1f(uniforms.uMag, world.magnetCharge);
      gl.uniform1f(uniforms.uWaveR, world.activeWaveRadius || 0);
      gl.uniform1f(uniforms.uWaveA, world.activeWaveAmp || 0);
      gl.uniform2f(uniforms.uPointer, pointerState.x, pointerState.y);
      gl.uniform1f(uniforms.uPointerStrength, pointerState.strength);
      gl.uniform4fv(uniforms.uWaves, waveUniformBuf);
      gl.uniform1fv(uniforms.uWaveKinds, waveKindUniformBuf);
      gl.uniform4fv(uniforms.uCollisions, collisionUniformBuf);
      gl.uniform4fv(uniforms.uBlobs, blobUniformBuf);
      gl.uniform3fv(uniforms.uSpecks, speckUniformBuf);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else {
      renderFallback2D();
    }

    if (ensureNpCanvas() && npCtx) {
      npCtx.clearRect(0, 0, npCanvas.width, npCanvas.height);
      npCtx.drawImage(canvas, 0, 0, npCanvas.width, npCanvas.height);
    }
    if (ensureDriveCanvas() && driveCtx) {
      driveCtx.clearRect(0, 0, driveCanvas.width, driveCanvas.height);
      driveCtx.drawImage(canvas, 0, 0, driveCanvas.width, driveCanvas.height);
    }
    if (ensureWebAodCanvas() && webAodCtx) {
      webAodCtx.clearRect(0, 0, webAodCanvas.width, webAodCanvas.height);
      webAodCtx.drawImage(canvas, 0, 0, webAodCanvas.width, webAodCanvas.height);
    }
    if (webAodOpen && webAodStyle === 'horizon') {
      drawWebAodHorizon();
    }
  }

  function loop(nowMs) {
    if ((!cfg.enabled && !isOverlayFluidNeeded()) || (root.document && root.document.hidden)) {
      rafId = null;
      return;
    }
    const minFrameMs = viewW <= 768 ? 28 : 16;
    if (lastFrameMs && (nowMs - lastFrameMs) < minFrameMs) {
      if (!prefersReducedMotion()) {
        rafId = root.requestAnimationFrame(loop);
      } else {
        rafId = null;
      }
      return;
    }
    const dt = lastFrameMs ? (nowMs - lastFrameMs) / 1000 : 0.016;
    lastFrameMs = nowMs;
    renderFrame(dt);
    if (!prefersReducedMotion()) {
      rafId = root.requestAnimationFrame(loop);
    } else {
      rafId = null;
    }
  }

  function startLoop() {
    if ((!cfg.enabled && !isOverlayFluidNeeded()) || !ensureCanvas()) return;
    cachedThemeTarget = readThemeTarget();
    if (root.document && root.document.hidden) {
      syncNativeAnalysisFlag(false);
      return;
    }
    if (cfg.enabled) {
      canvas.style.display = 'block';
      canvas.style.opacity = '1';
      canvas.style.zIndex = '';
    } else {
      // Keep GL canvas backed invisibly while mirrorring to Driving Mode or Web AOD
      canvas.style.display = 'block';
      canvas.style.opacity = '0';
      canvas.style.zIndex = '-1';
    }
    if (npCanvas) npCanvas.style.display = cfg.enabled ? 'block' : 'none';
    syncNativeAnalysisFlag(true);
    if (prefersReducedMotion()) { renderFrame(0.016); return; }
    if (rafId !== null) return;
    lastFrameMs = 0;
    rafId = root.requestAnimationFrame(loop);
  }

  function stopLoop() {
    if (rafId !== null) {
      root.cancelAnimationFrame(rafId);
      rafId = null;
    }
    syncNativeAnalysisFlag(false);
    if (useWebGL && gl) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    } else if (canvas && ctx2d) {
      ctx2d.clearRect(0, 0, viewW, viewH);
    }
    if (npCanvas && npCtx) {
      npCtx.clearRect(0, 0, npCanvas.width, npCanvas.height);
    }
    if (driveCanvas && driveCtx) {
      driveCtx.clearRect(0, 0, driveCanvas.width, driveCanvas.height);
    }
    if (webAodCanvas && webAodCtx) {
      webAodCtx.clearRect(0, 0, webAodCanvas.width, webAodCanvas.height);
    }
    if (canvas && !cfg.enabled && !isOverlayFluidNeeded()) canvas.style.display = 'none';
    if (npCanvas && !cfg.enabled) npCanvas.style.display = 'none';
  }

  function syncOverlays() {
    if (cfg.enabled || isOverlayFluidNeeded()) {
      startLoop();
    } else {
      stopLoop();
    }
  }

  function syncDomControls() {
    const doc = root.document;
    if (!doc) return;
    doc.documentElement.setAttribute('data-beta-ferrofluid', cfg.enabled ? 'on' : 'off');
    doc.querySelectorAll('.beta-ferro-toggle').forEach((btn) => {
      btn.classList.toggle('is-on', cfg.enabled);
      btn.setAttribute('aria-checked', String(cfg.enabled));
    });
    doc.querySelectorAll('.beta-ferro-glass-wrap').forEach((el) => {
      el.classList.toggle('hidden', !cfg.enabled);
    });
    doc.querySelectorAll('.beta-ferro-glass-val').forEach((el) => {
      el.textContent = `${cfg.glass}%`;
    });
    doc.querySelectorAll('.beta-ferro-glass-slider').forEach((el) => {
      if (String(el.value) !== String(cfg.glass)) el.value = String(cfg.glass);
    });
    doc.querySelectorAll('.beta-ferro-touch-toggle').forEach((btn) => {
      btn.classList.toggle('is-on', Boolean(cfg.touchWaves));
      btn.setAttribute('aria-checked', String(Boolean(cfg.touchWaves)));
    });
  }

  function setTouchWaves(next) {
    cfg.touchWaves = Boolean(next);
    if (!cfg.touchWaves) {
      pointerState.active = false;
      pointerState.strength = 0;
      pointerState.vx = 0;
      pointerState.vy = 0;
      if (Array.isArray(world.waveFronts)) {
        world.waveFronts = world.waveFronts.filter(wf => wf && wf.kind === 'bass');
      }
      world.collisions = [];
    }
    saveState(cfg);
    syncDomControls();
    if (cfg.enabled && prefersReducedMotion()) renderFrame(0.016);
    if (typeof root.svaraHaptic === 'function') root.svaraHaptic(6);
  }

  function toggleTouchWaves() {
    setTouchWaves(!cfg.touchWaves);
  }

  function setEnabled(next) {
    cfg.enabled = Boolean(next);
    saveState(cfg);
    syncDomControls();
    if (cfg.enabled) {
      world = createPhysicsBodies();
      startLoop();
    } else if (isOverlayFluidNeeded()) {
      syncOverlays();
    } else {
      stopLoop();
    }
    if (typeof root.svaraHaptic === 'function') root.svaraHaptic(6);
  }

  function toggle() {
    setEnabled(!cfg.enabled);
  }

  function formatAodDateTime() {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    const mons = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return {
      time: `${hh}:${mm}`,
      date: `${days[d.getDay()]}, ${mons[d.getMonth()]} ${d.getDate()} • SVARA`
    };
  }

  const AOD_BRIGHT_KEY = 'svara_web_aod_brightness';
  const AOD_STYLE_KEY = 'svara_aod_style_v2';
  const AOD_STYLES = ['fluid', 'orbital', 'editorial', 'horizon'];
  let webAodStyle = 'fluid';
  let webAodHudTimer = null;
  let webAodLastLyric = '';
  let webAodBrightness = 0.78;
  let webAodVolDragging = false;
  try {
    const savedB = root.localStorage && Number(root.localStorage.getItem(AOD_BRIGHT_KEY));
    if (Number.isFinite(savedB) && savedB >= 0.12 && savedB <= 1.0) webAodBrightness = savedB;
    const savedS = root.localStorage && root.localStorage.getItem(AOD_STYLE_KEY);
    if (savedS && AOD_STYLES.includes(savedS)) webAodStyle = savedS;
  } catch (_) {}

  function getWebAodVolumePct() {
    try {
      if (root.state && Number.isFinite(Number(root.state.volume))) {
        return root.state.isMuted ? 0 : clamp(Math.round(Number(root.state.volume)), 0, 100);
      }
      const sl = root.document && root.document.getElementById('volume-slider');
      if (sl) return clamp(Math.round(Number(sl.value) || 0), 0, 100);
    } catch (_) {}
    return 65;
  }

  function applyWebAodVolume(pct) {
    const v = clamp(Math.round(Number(pct) || 0), 0, 100);
    const doc = root.document;
    if (!doc) return v;
    const sl = doc.getElementById('volume-slider');
    if (sl) {
      sl.value = String(v);
      sl.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (root.state) {
      root.state.volume = v;
      root.state.isMuted = v === 0;
    }
    const fill = doc.getElementById('web-aod-vol-fill');
    const lbl = doc.getElementById('web-aod-vol-pct');
    if (fill) fill.style.height = `${v}%`;
    if (lbl) lbl.textContent = `${v}%`;
    return v;
  }

  function setWebAodStyle(style) {
    webAodStyle = AOD_STYLES.includes(style) ? style : 'fluid';
    try { if (root.localStorage) root.localStorage.setItem(AOD_STYLE_KEY, webAodStyle); } catch (_) {}
    const doc = root.document;
    const el = doc && doc.getElementById('svara-web-aod');
    if (el) {
      el.setAttribute('data-aod-style', webAodStyle);
      el.querySelectorAll('.web-aod-style-btn').forEach(btn => {
        btn.classList.toggle('is-active', btn.getAttribute('data-style') === webAodStyle);
      });
    }
    if (webAodStyle === 'horizon') drawWebAodHorizon();
    revealWebAodHud();
  }

  function revealWebAodHud() {
    const doc = root.document;
    const el = doc && doc.getElementById('svara-web-aod');
    if (!el || !webAodOpen) return;
    el.setAttribute('data-hud', 'visible');
    if (webAodHudTimer) root.clearTimeout(webAodHudTimer);
    webAodHudTimer = root.setTimeout(() => {
      if (webAodOpen && !webAodBrightDragging && !webAodVolDragging) {
        el.setAttribute('data-hud', 'hidden');
      }
    }, 4000);
  }

  function readAodSnapshot() {
    if (typeof root.svaraGetAodLiveSnapshot === 'function') {
      try { return root.svaraGetAodLiveSnapshot() || {}; } catch (_) {}
    }
    const track = typeof root.getCurrentTrack === 'function' ? root.getCurrentTrack() : null;
    return {
      title: (track && track.title) || 'Ready to play',
      artist: (track && track.artist) || 'Pick a song in Svara',
      album: (track && track.album) || '',
      playing: isMusicPlaying(),
      curSec: 0,
      durSec: 0,
      lyricText: '',
      radioStatus: track && track.source === 'Radio' && isMusicPlaying() ? 'live' : 'off',
      radioStation: track && track.source === 'Radio' ? (track.title || 'Live Radio') : ''
    };
  }

  function drawWebAodHorizon() {
    const doc = root.document;
    if (!doc) return;
    const hc = doc.getElementById('web-aod-horizon-canvas');
    if (!hc || typeof hc.getContext !== 'function') return;
    const rect = hc.getBoundingClientRect ? hc.getBoundingClientRect() : { width: 320, height: 112 };
    const dpr = Math.min(root.devicePixelRatio || 1, 2);
    const w = Math.max(240, Math.round((rect.width || 320) * dpr));
    const h = Math.max(80, Math.round((rect.height || 112) * dpr));
    if (hc.width !== w || hc.height !== h) {
      hc.width = w;
      hc.height = h;
    }
    const ctx = hc.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    const bands = (smoothLevels && Array.isArray(smoothLevels.bands)) ? smoothLevels.bands : [];
    const count = 48;
    const midY = h * 0.56;
    const gap = w / (count + 1);
    const playing = isMusicPlaying();
    const pri = rgbCss(curPrimaryRgb || [229, 233, 240], 0.52);
    const peak = rgbCss(curPeakRgb || [255, 176, 32], 0.92);
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.5, dpr * 1.8);
    // Razor-thin horizon baseline
    ctx.strokeStyle = 'rgba(229, 233, 240, 0.14)';
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();
    for (let i = 0; i < count; i++) {
      const bIdx = bands.length ? i % bands.length : 0;
      const bandVal = bands.length ? Number(bands[bIdx]) || 0 : 0;
      const env = Math.sin((i / (count - 1)) * Math.PI);
      const x = gap * (i + 1);
      if (!playing) {
        // Calm flat static resting horizon when no song is playing
        const restH = 2.2 * dpr;
        ctx.strokeStyle = 'rgba(229, 233, 240, 0.24)';
        ctx.beginPath();
        ctx.moveTo(x, midY - restH);
        ctx.lineTo(x, midY + restH);
        ctx.stroke();
        continue;
      }
      const amp = clamp((0.10 + bandVal * 0.88) * env, 0.04, 1);
      const barH = Math.max(2 * dpr, amp * h * 0.44);
      ctx.strokeStyle = amp > 0.44 ? peak : pri;
      ctx.beginPath();
      ctx.moveTo(x, midY - barH);
      ctx.lineTo(x, midY + barH * 0.55);
      ctx.stroke();
    }
  }

  function applyWebAodBrightness(level, persist = false) {
    webAodBrightness = clamp(Number(level) || 0.78, 0.12, 1.0);
    if (persist) {
      try { if (root.localStorage) root.localStorage.setItem(AOD_BRIGHT_KEY, webAodBrightness.toFixed(2)); } catch (_) {}
    }
    const doc = root.document;
    if (!doc) return;
    const veil = doc.getElementById('web-aod-dim-veil');
    const fill = doc.getElementById('web-aod-bright-fill');
    const pct = doc.getElementById('web-aod-bright-pct');
    if (veil) veil.style.opacity = String(clamp(1 - webAodBrightness, 0, 0.86).toFixed(3));
    if (fill) fill.style.height = `${Math.round(webAodBrightness * 100)}%`;
    if (pct) pct.textContent = `${Math.round(webAodBrightness * 100)}%`;
  }

  function fmtAodSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function syncWebAodUI() {
    if (!webAodOpen || !root.document) return;
    const doc = root.document;
    const dt = formatAodDateTime();
    const parts = dt.time.split(':');
    const clockHtml = parts.length === 2 ? `${parts[0]}<span class="web-aod-colon">:</span>${parts[1]}` : dt.time;
    const clockEl = doc.getElementById('web-aod-clock');
    const edClockEl = doc.getElementById('web-aod-ed-clock');
    const dateEl = doc.getElementById('web-aod-date');
    if (clockEl) clockEl.innerHTML = clockHtml;
    if (edClockEl) edClockEl.innerHTML = clockHtml;
    if (dateEl) dateEl.textContent = dt.date;

    const snap = readAodSnapshot();
    const titleEl = doc.getElementById('web-aod-title');
    const artistEl = doc.getElementById('web-aod-artist');
    const playIcon = doc.getElementById('web-aod-play-icon');
    const radioBadge = doc.getElementById('web-aod-radio-badge');
    const radioText = doc.getElementById('web-aod-radio-text');
    const arcEl = doc.getElementById('web-aod-orbital-arc');
    const headEl = doc.getElementById('web-aod-orbital-head');
    const timeMeta = doc.getElementById('web-aod-orbital-time');
    const hairFill = doc.getElementById('web-aod-hairline-fill');
    const lyricEl = doc.getElementById('web-aod-lyric-whisper');

    if (titleEl) titleEl.textContent = snap.title || 'Ready to play';
    if (artistEl) artistEl.textContent = snap.artist || 'Pick a song in Svara';
    if (playIcon) {
      playIcon.innerHTML = snap.playing
        ? '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>'
        : '<path d="M8 5v14l11-7z"/>';
    }

    if (radioBadge && radioText) {
      const liveRadio = snap.radioStatus === 'live';
      radioBadge.classList.toggle('hidden', !liveRadio);
      if (liveRadio) radioText.textContent = snap.radioStation ? `ON AIR • ${snap.radioStation}` : 'ON AIR';
    }

    const dur = Number(snap.durSec) || 0;
    const cur = Number(snap.curSec) || 0;
    const pct = dur > 0 ? clamp(cur / dur, 0, 1) : 0;
    const r = 92;
    const circ = 2 * Math.PI * r;
    if (arcEl) {
      arcEl.style.strokeDasharray = String(circ.toFixed(2));
      arcEl.style.strokeDashoffset = String((circ * (1 - pct)).toFixed(2));
    }
    if (headEl) {
      const ang = pct * Math.PI * 2;
      headEl.setAttribute('cx', (104 + r * Math.cos(ang)).toFixed(2));
      headEl.setAttribute('cy', (104 + r * Math.sin(ang)).toFixed(2));
      headEl.style.opacity = dur > 0 ? '1' : '0.35';
    }
    if (timeMeta) {
      timeMeta.textContent = snap.radioStatus === 'live' ? 'LIVE' : (dur > 0 ? `${fmtAodSec(cur)} / ${fmtAodSec(dur)}` : (snap.playing ? 'PLAYING' : 'STANDBY'));
    }
    if (hairFill) {
      hairFill.style.transform = `scaleX(${pct.toFixed(4)})`;
    }

    if (lyricEl) {
      const fallbackWhisper = snap.album ? `${snap.title} — ${snap.album}` : `${snap.title} — ${snap.artist}`;
      const nextWhisper = snap.lyricText || fallbackWhisper;
      if (nextWhisper !== webAodLastLyric) {
        webAodLastLyric = nextWhisper;
        lyricEl.classList.add('is-fading');
        root.setTimeout(() => {
          lyricEl.textContent = nextWhisper;
          lyricEl.classList.remove('is-fading');
        }, 200);
      }
    }
  }

  function ensureWebAodModal() {
    const doc = root.document;
    if (!doc || typeof doc.getElementById !== 'function') return null;
    let el = doc.getElementById('svara-web-aod');
    if (el) return el;
    el = doc.createElement('div');
    el.id = 'svara-web-aod';
    el.setAttribute('data-aod-style', webAodStyle);
    el.setAttribute('data-hud', 'hidden');
    el.innerHTML = `
      <div class="web-aod-backdrop-slot" aria-hidden="true"></div>
      <div class="web-aod-aura" aria-hidden="true"></div>
      <canvas id="web-aod-ferrofluid-canvas" aria-hidden="true"></canvas>
      <div id="web-aod-dim-veil" aria-hidden="true"></div>
      <div id="web-aod-bright-zone" aria-label="Slide left edge up or down to adjust brightness" title="Slide left edge up/down for brightness"></div>
      <div id="web-aod-bright-hud" aria-hidden="true">
        <span class="web-aod-bright-hud-label">Light</span>
        <span id="web-aod-bright-pct">78%</span>
        <div class="web-aod-bright-track"><div id="web-aod-bright-fill"></div></div>
      </div>
      <div id="web-aod-vol-zone" aria-label="Slide right edge up or down to adjust sound" title="Slide right edge up/down for sound"></div>
      <div id="web-aod-vol-hud" aria-hidden="true">
        <span class="web-aod-vol-hud-label">Sound</span>
        <span id="web-aod-vol-pct">${getWebAodVolumePct()}%</span>
        <div class="web-aod-vol-track"><div id="web-aod-vol-fill" style="height:${getWebAodVolumePct()}%"></div></div>
      </div>

      <div class="web-aod-drift-root">
        <div class="web-aod-ui web-aod-top-clock-group pt-1">
          <div id="web-aod-clock" class="web-aod-clock">00<span class="web-aod-colon">:</span>00</div>
          <div id="web-aod-date" class="web-aod-date">SVARA</div>
          <div id="web-aod-radio-badge" class="web-aod-radio-badge hidden"><span class="web-aod-radio-dot"></span><span id="web-aod-radio-text">ON AIR</span></div>
        </div>

        <div class="web-aod-stage">
          <!-- Style 1: Orbital Halo -->
          <div class="web-aod-orbital-wrap">
            <svg class="web-aod-orbital-svg" viewBox="0 0 208 208" aria-hidden="true">
              <circle class="web-aod-orbital-track" cx="104" cy="104" r="92"></circle>
              <circle id="web-aod-orbital-arc" class="web-aod-orbital-arc" cx="104" cy="104" r="92"></circle>
              <circle id="web-aod-orbital-head" class="web-aod-orbital-head" cx="196" cy="104" r="3.8"></circle>
            </svg>
            <div class="web-aod-orbital-core">
              <span id="web-aod-orbital-time" class="web-aod-orbital-time-meta">STANDBY</span>
            </div>
          </div>

          <!-- Style 2: Editorial Clock + Lyric Whisper -->
          <div class="web-aod-editorial-wrap">
            <div id="web-aod-ed-clock" class="web-aod-ed-clock">00<span class="web-aod-colon">:</span>00</div>
            <div class="web-aod-ed-divider" aria-hidden="true"></div>
            <div id="web-aod-lyric-whisper" class="web-aod-lyric-whisper">Pick a song in Svara</div>
            <div class="web-aod-hairline-progress"><div id="web-aod-hairline-fill" class="web-aod-hairline-fill"></div></div>
          </div>

          <!-- Style 3: Acoustic Horizon -->
          <div class="web-aod-horizon-wrap">
            <canvas id="web-aod-horizon-canvas" aria-hidden="true"></canvas>
          </div>

          <div class="web-aod-ui web-aod-track-block space-y-1 px-3">
            <div id="web-aod-title" class="text-lg font-semibold truncate font-display">Ready to play</div>
            <div id="web-aod-artist" class="text-xs truncate">Pick a song in Svara</div>
          </div>
        </div>

        <div class="web-aod-hud" onclick="event.stopPropagation();window.SvaraFerrofluid.revealWebAodHud()">
          <div class="flex items-center justify-center gap-6">
            <button type="button" onclick="typeof playPrev==='function'&&playPrev();window.SvaraFerrofluid.syncWebAodUI()" class="web-aod-ctrl-btn" aria-label="Previous">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>
            </button>
            <button type="button" onclick="typeof togglePlayPause==='function'&&togglePlayPause();setTimeout(()=>window.SvaraFerrofluid.syncWebAodUI(),60)" class="web-aod-play-btn" aria-label="Play or Pause">
              <svg id="web-aod-play-icon" width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
            </button>
            <button type="button" onclick="typeof playNext==='function'&&playNext();window.SvaraFerrofluid.syncWebAodUI()" class="web-aod-ctrl-btn" aria-label="Next">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>
            </button>
          </div>
          <div class="web-aod-secondary-row">
            <div class="web-aod-style-pills" role="tablist" aria-label="AOD visual style">
              <button type="button" data-style="fluid" onclick="window.SvaraFerrofluid.setWebAodStyle('fluid')" class="web-aod-style-btn ${webAodStyle === 'fluid' ? 'is-active' : ''}">Fluid</button>
              <button type="button" data-style="orbital" onclick="window.SvaraFerrofluid.setWebAodStyle('orbital')" class="web-aod-style-btn ${webAodStyle === 'orbital' ? 'is-active' : ''}">Halo</button>
              <button type="button" data-style="editorial" onclick="window.SvaraFerrofluid.setWebAodStyle('editorial')" class="web-aod-style-btn ${webAodStyle === 'editorial' ? 'is-active' : ''}">Editorial</button>
              <button type="button" data-style="horizon" onclick="window.SvaraFerrofluid.setWebAodStyle('horizon')" class="web-aod-style-btn ${webAodStyle === 'horizon' ? 'is-active' : ''}">Horizon</button>
            </div>
            <div class="flex flex-col items-center gap-1">
              <button type="button" onclick="window.SvaraFerrofluid.closeWebAod()" class="web-aod-exit-pill">Open Svara ↗</button>
              <div class="text-[10px] text-white/40 tracking-wide">Left ↕ brightness • Right ↕ sound • Double-tap to exit</div>
            </div>
          </div>
        </div>
      </div>
    `;
    const brightZone = el.querySelector('#web-aod-bright-zone');
    const brightHud = el.querySelector('#web-aod-bright-hud');
    let hudTimer = null;
    let brightDragging = false;
    let brightStartY = 0;
    let brightStartVal = webAodBrightness;
    const showHud = () => {
      if (!brightHud) return;
      brightHud.classList.add('is-visible');
      if (hudTimer) root.clearTimeout(hudTimer);
      hudTimer = root.setTimeout(() => brightHud.classList.remove('is-visible'), 1350);
    };
    if (brightZone) {
      brightZone.addEventListener('pointerdown', (e) => {
        brightDragging = true;
        webAodBrightDragging = true;
        brightStartY = e.clientY;
        brightStartVal = webAodBrightness;
        clearPointerAttractor(false);
        brightZone.classList.add('is-adjusting');
        try { brightZone.setPointerCapture(e.pointerId); } catch (_) {}
        showHud();
        e.stopPropagation();
      });
      brightZone.addEventListener('pointermove', (e) => {
        if (!brightDragging) return;
        clearPointerAttractor(false);
        const h = Math.max(240, el.clientHeight || root.innerHeight || 600);
        const dy = e.clientY - brightStartY;
        const next = clamp(brightStartVal + (-dy / (h * 0.52)), 0.12, 1.0);
        applyWebAodBrightness(next, false);
        showHud();
        e.stopPropagation();
      });
      const finishBright = (e) => {
        webAodBrightDragging = false;
        clearPointerAttractor(false);
        if (!brightDragging) return;
        brightDragging = false;
        brightZone.classList.remove('is-adjusting');
        if (e && e.pointerId !== undefined) {
          try {
            if (brightZone.hasPointerCapture && brightZone.hasPointerCapture(e.pointerId)) {
              brightZone.releasePointerCapture(e.pointerId);
            }
          } catch (_) {}
        }
        applyWebAodBrightness(webAodBrightness, true);
        showHud();
        if (e) e.stopPropagation();
      };
      brightZone.addEventListener('pointerup', finishBright);
      brightZone.addEventListener('pointercancel', finishBright);
      brightZone.addEventListener('lostpointercapture', finishBright);
      brightZone.addEventListener('touchend', finishBright, { passive: true });
      brightZone.addEventListener('touchcancel', finishBright, { passive: true });
    }
    const volZone = el.querySelector('#web-aod-vol-zone');
    const volHud = el.querySelector('#web-aod-vol-hud');
    let volHudTimer = null;
    let volDragging = false;
    let volStartY = 0;
    let volStartVal = getWebAodVolumePct();
    const showVolHud = () => {
      if (!volHud) return;
      volHud.classList.add('is-visible');
      if (volHudTimer) root.clearTimeout(volHudTimer);
      volHudTimer = root.setTimeout(() => volHud.classList.remove('is-visible'), 1350);
    };
    if (volZone) {
      volZone.addEventListener('pointerdown', (e) => {
        volDragging = true;
        webAodVolDragging = true;
        volStartY = e.clientY;
        volStartVal = getWebAodVolumePct();
        clearPointerAttractor(false);
        volZone.classList.add('is-adjusting');
        try { volZone.setPointerCapture(e.pointerId); } catch (_) {}
        showVolHud();
        e.stopPropagation();
      });
      volZone.addEventListener('pointermove', (e) => {
        if (!volDragging) return;
        clearPointerAttractor(false);
        const h = Math.max(240, el.clientHeight || root.innerHeight || 600);
        const dy = e.clientY - volStartY;
        const next = clamp(Math.round(volStartVal + (-dy / (h * 0.52)) * 100), 0, 100);
        applyWebAodVolume(next);
        showVolHud();
        e.stopPropagation();
      });
      const finishVol = (e) => {
        webAodVolDragging = false;
        clearPointerAttractor(false);
        if (!volDragging) return;
        volDragging = false;
        volZone.classList.remove('is-adjusting');
        if (e && e.pointerId !== undefined) {
          try {
            if (volZone.hasPointerCapture && volZone.hasPointerCapture(e.pointerId)) {
              volZone.releasePointerCapture(e.pointerId);
            }
          } catch (_) {}
        }
        showVolHud();
        if (e) e.stopPropagation();
      };
      volZone.addEventListener('pointerup', finishVol);
      volZone.addEventListener('pointercancel', finishVol);
      volZone.addEventListener('lostpointercapture', finishVol);
      volZone.addEventListener('touchend', finishVol, { passive: true });
      volZone.addEventListener('touchcancel', finishVol, { passive: true });
    }
    applyWebAodBrightness(webAodBrightness, false);
    const vInit = getWebAodVolumePct();
    const vFill = el.querySelector('#web-aod-vol-fill');
    const vPct = el.querySelector('#web-aod-vol-pct');
    if (vFill) vFill.style.height = `${vInit}%`;
    if (vPct) vPct.textContent = `${vInit}%`;
    let lastTapAt = 0;
    el.addEventListener('click', (e) => {
      if (e.target && (e.target.id === 'web-aod-bright-zone' || e.target.id === 'web-aod-vol-zone')) return;
      revealWebAodHud();
    });
    el.addEventListener('dblclick', (e) => {
      if (e.target && (e.target.id === 'web-aod-bright-zone' || e.target.id === 'web-aod-vol-zone')) return;
      closeWebAod();
    });
    el.addEventListener('touchend', (e) => {
      if (e.target !== el) return;
      const now = Date.now();
      if (now - lastTapAt < 340) closeWebAod();
      else revealWebAodHud();
      lastTapAt = now;
    }, { passive: true });
    doc.body.appendChild(el);
    return el;
  }

  function openWebAod() {
    const doc = root.document;
    if (!doc) return;
    if (typeof root.closeAiDrawer === 'function') root.closeAiDrawer();
    const el = ensureWebAodModal();
    if (!el) return;
    webAodBrightDragging = false;
    clearPointerAttractor(true);
    webAodOpen = true;
    webAodLastLyric = '';
    el.setAttribute('data-aod-style', webAodStyle);
    syncWebAodUI();
    el.classList.add('is-open');
    revealWebAodHud();
    syncOverlays();
    if (webAodTimer) root.clearInterval(webAodTimer);
    webAodTimer = root.setInterval(syncWebAodUI, 1000);
    try {
      if (root.navigator && root.navigator.wakeLock && typeof root.navigator.wakeLock.request === 'function') {
        root.navigator.wakeLock.request('screen').then((wl) => { webAodWakeLock = wl; }).catch(() => {});
      }
    } catch (_) {}
    try {
      if (el.requestFullscreen && !doc.fullscreenElement) {
        el.requestFullscreen().catch(() => {});
      }
    } catch (_) {}
  }

  function closeWebAod() {
    webAodOpen = false;
    webAodBrightDragging = false;
    webAodVolDragging = false;
    clearPointerAttractor(true);
    const doc = root.document;
    const el = doc && typeof doc.getElementById === 'function' ? doc.getElementById('svara-web-aod') : null;
    if (el) el.classList.remove('is-open');
    if (webAodTimer) {
      root.clearInterval(webAodTimer);
      webAodTimer = null;
    }
    if (webAodHudTimer) {
      root.clearTimeout(webAodHudTimer);
      webAodHudTimer = null;
    }
    if (webAodWakeLock && typeof webAodWakeLock.release === 'function') {
      webAodWakeLock.release().catch(() => {});
      webAodWakeLock = null;
    }
    try {
      if (doc && doc.fullscreenElement && doc.exitFullscreen) {
        doc.exitFullscreen().catch(() => {});
      }
    } catch (_) {}
    syncOverlays();
  }

  function openAod() {
    try {
      const sn = root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.SvaraNative;
      if (sn && typeof sn.openAod === 'function') {
        sn.openAod().catch(() => openWebAod());
        return;
      }
    } catch (_) {}
    openWebAod();
  }

  function setGlass(val) {
    const num = Number(val);
    cfg.glass = clamp(Math.round(Number.isFinite(num) ? num : DEFAULT_STATE.glass), 20, 90);
    saveState(cfg);
    syncDomControls();
    if (cfg.enabled && prefersReducedMotion()) renderFrame(0.016);
  }

  function renderBetaCardHtml() {
    const hasNativeAod = Boolean(
      root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.SvaraNative && typeof root.Capacitor.Plugins.SvaraNative.openAod === 'function'
    );
    return `
      <div class="p-3 rounded-2xl subtle-bg border border-soft space-y-2.5 ai-card-enter">
        <div class="flex items-center justify-between gap-2.5">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5">
              <span class="text-xs font-semibold truncate">Ferrofluid Glass</span>
              <span class="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wide accent-soft-bg">Beta</span>
            </div>
            <p class="text-[11px] text-mut leading-snug mt-0.5">Floating physics fluid • Acoustic waves • Starts off</p>
          </div>
          <button type="button" role="switch" aria-checked="${cfg.enabled}" aria-label="Toggle Ferrofluid Glass" onclick="window.SvaraFerrofluid.toggle()" class="cz-toggle beta-ferro-toggle shrink-0 ${cfg.enabled ? 'is-on' : ''}"></button>
        </div>
        <div class="beta-ferro-glass-wrap space-y-1 pt-1 border-t border-soft ${cfg.enabled ? '' : 'hidden'}">
          <div class="flex items-center justify-between text-[11px]">
            <span class="text-sec font-medium">Glass clearness</span>
            <span class="beta-ferro-glass-val font-semibold tabular-nums text-[var(--accent)]">${cfg.glass}%</span>
          </div>
          <input type="range" min="20" max="90" step="5" value="${cfg.glass}" oninput="window.SvaraFerrofluid.setGlass(this.value)" aria-label="Glass clearness" class="calm-range beta-ferro-glass-slider w-full" />
          <div class="flex justify-between text-[10px] text-mut">
            <span>Tinted glow</span>
            <span>Clear glass</span>
          </div>
          <div class="flex items-center justify-between gap-2.5 pt-2 mt-2 border-t border-soft">
            <div class="min-w-0">
              <div class="text-[11px] font-medium text-sec truncate">Touch &amp; mouse waves</div>
              <div class="text-[10px] text-mut leading-snug">Ripples &amp; bass collisions on tap, drag, or cursor</div>
            </div>
            <button type="button" role="switch" aria-checked="${Boolean(cfg.touchWaves)}" aria-label="Toggle touch and mouse waves" onclick="window.SvaraFerrofluid.toggleTouchWaves()" class="cz-toggle beta-ferro-touch-toggle shrink-0 ${cfg.touchWaves ? 'is-on' : ''}"></button>
          </div>
        </div>
        <button type="button" onclick="window.SvaraFerrofluid.openAod()" class="w-full mt-2 px-3 py-2 rounded-xl border border-soft bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] flex items-center justify-between gap-2 text-left transition-colors">
          <div class="min-w-0">
            <div class="text-[11px] font-semibold truncate">Ferrofluid AOD${hasNativeAod ? ' (Lock Screen)' : ''}</div>
            <div class="text-[10px] text-mut truncate">${hasNativeAod ? 'Always-On fluid clock • Slide right edge ↕ for brightness' : 'Full-screen fluid clock • Slide right edge ↕ for brightness'}</div>
          </div>
          <span class="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase accent-soft-bg shrink-0">Open</span>
        </button>
      </div>
    `;
  }

  function mountBetaCard() {
    const doc = root.document;
    if (!doc) return;
    const slot = doc.getElementById('beta-ferrofluid-slot');
    if (slot) {
      slot.innerHTML = renderBetaCardHtml();
      syncDomControls();
    }
  }

  function pushLevels(payload) {
    if (!payload) return;
    const bands = Array.isArray(payload.bands) && payload.bands.length >= 8
      ? payload.bands.slice(0, 8).map((x) => clamp(Number(x) || 0, 0, 1))
      : targetLevels.bands;
    targetLevels = {
      bass: clamp(Number(payload.bass) || 0, 0, 1),
      mid: clamp(Number(payload.mid) || 0, 0, 1),
      treble: clamp(Number(payload.treble) || 0, 0, 1),
      rms: clamp(Number(payload.rms) || 0, 0, 1),
      peak: clamp(Number(payload.peak) || 0, 0, 1),
      bands
    };
    lastLevelAtMs = root.performance ? root.performance.now() : Date.now();
    root.svaraNativeAudioLevels = targetLevels;
  }

  function syncTheme() {
    cachedThemeTarget = readThemeTarget();
    if (cfg.enabled && prefersReducedMotion()) renderFrame(0.016);
  }

  function setupInteractions() {
    const doc = root.document;
    if (!doc) return;
    const toUv = (clientX, clientY) => {
      const minDim = Math.max(200, Math.min(viewW, viewH));
      return {
        x: (clientX - viewW * 0.5) / minDim,
        y: (viewH * 0.5 - clientY) / minDim
      };
    };
    const spawnTapRipple = (clientX, clientY, isMouse) => {
      if ((!cfg.enabled && !webAodOpen) || isNonInteractiveOverlay() || !cfg.touchWaves || !viewW || !viewH) return;
      const p = toUv(clientX, clientY);
      const bounds = getChamberBounds();
      const maxChamberR = Math.hypot(bounds.halfW, Math.max(Math.abs(bounds.minY), Math.abs(bounds.maxY))) + 0.35;
      if (!Array.isArray(world.waveFronts)) world.waveFronts = [];
      world.waveFronts.push({
        r: 0.02,
        amp: isMouse ? 0.52 : 0.62,
        maxR: maxChamberR * 0.85,
        ox: clamp(p.x, -bounds.halfW, bounds.halfW),
        oy: clamp(p.y, bounds.minY, bounds.maxY),
        kind: isMouse ? 'mouse' : 'touch'
      });
      if (world.waveFronts.length > MAX_WAVEFRONTS) {
        const dropIdx = world.waveFronts.findIndex(wf => wf.kind === 'collision' || wf.kind === 'mouse' || wf.kind === 'touch');
        world.waveFronts.splice(dropIdx >= 0 ? dropIdx : 0, 1);
      }
      world.rippleAmp = clamp(world.rippleAmp + 0.015, 0.004, 0.095);
    };
    const isBrightZoneTarget = (t) => Boolean(t && ((t.id === 'web-aod-bright-zone') || (typeof t.closest === 'function' && t.closest('#web-aod-bright-zone'))));
    doc.addEventListener('pointerdown', (e) => {
      if (webAodBrightDragging || isBrightZoneTarget(e.target)) {
        clearPointerAttractor(false);
        return;
      }
      if ((!cfg.enabled && !webAodOpen) || isNonInteractiveOverlay() || !cfg.touchWaves || !viewW || !viewH) return;
      const nowMs = root.performance ? root.performance.now() : Date.now();
      const p = toUv(e.clientX, e.clientY);
      const isMouse = e.pointerType === 'mouse' || (!e.pointerType && root.matchMedia && root.matchMedia('(pointer: fine)').matches);
      pointerState.active = true;
      pointerState.mode = isMouse ? 'mouse' : 'touch';
      pointerState.x = p.x;
      pointerState.y = p.y;
      pointerState.tx = p.x;
      pointerState.ty = p.y;
      pointerState.lastX = p.x;
      pointerState.lastY = p.y;
      pointerState.lastMoveMs = nowMs;
      spawnTapRipple(e.clientX, e.clientY, isMouse);
    }, { passive: true });
    const flushPointerMove = () => {
      pointerMoveRaf = null;
      const ev = pendingPointerMove;
      pendingPointerMove = null;
      if (webAodBrightDragging || !ev || (!cfg.enabled && !webAodOpen) || isNonInteractiveOverlay() || !cfg.touchWaves || !viewW || !viewH) return;
      const nowMs = root.performance ? root.performance.now() : Date.now();
      const p = toUv(ev.clientX, ev.clientY);
      const isMouse = ev.pointerType === 'mouse' || (!ev.pointerType && root.matchMedia && root.matchMedia('(pointer: fine)').matches);
      if (pointerState.active) {
        pointerState.vx = clamp((p.x - pointerState.lastX) * 20, -2.8, 2.8);
        pointerState.vy = clamp((p.y - pointerState.lastY) * 20, -2.8, 2.8);
      } else {
        pointerState.x = p.x;
        pointerState.y = p.y;
      }
      pointerState.active = true;
      pointerState.mode = isMouse ? 'mouse' : 'touch';
      pointerState.tx = p.x;
      pointerState.ty = p.y;
      pointerState.lastX = p.x;
      pointerState.lastY = p.y;
      pointerState.lastMoveMs = nowMs;
    };
    doc.addEventListener('pointermove', (e) => {
      if (webAodBrightDragging || isBrightZoneTarget(e.target)) return;
      if ((!cfg.enabled && !webAodOpen) || isNonInteractiveOverlay() || !cfg.touchWaves || !viewW || !viewH) return;
      pendingPointerMove = { clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType };
      if (!pointerMoveRaf) {
        pointerMoveRaf = typeof root.requestAnimationFrame === 'function'
          ? root.requestAnimationFrame(flushPointerMove)
          : (flushPointerMove(), null);
      }
    }, { passive: true });
    doc.addEventListener('pointerup', (e) => {
      if (!e || e.pointerType !== 'mouse') clearPointerAttractor(false);
    }, { passive: true });
    doc.addEventListener('pointercancel', () => {
      clearPointerAttractor(false);
    }, { passive: true });
    doc.addEventListener('pointerleave', () => { clearPointerAttractor(false); }, { passive: true });
    doc.addEventListener('mouseout', (e) => {
      if (!e.relatedTarget && !e.toElement) clearPointerAttractor(false);
    }, { passive: true });
    if (root.addEventListener) {
      root.addEventListener('blur', () => {
        webAodBrightDragging = false;
        clearPointerAttractor(false);
      }, { passive: true });
    }

    const scroller = doc.getElementById('main-scroll');
    if (scroller) {
      lastScrollTop = scroller.scrollTop || 0;
      scroller.addEventListener('scroll', () => {
        if (!cfg.enabled) return;
        const nextTop = scroller.scrollTop || 0;
        const delta = nextTop - lastScrollTop;
        lastScrollTop = nextTop;
        pendingScrollImpulse = clamp(pendingScrollImpulse + delta * 0.025, -4.0, 4.0);
        world.rippleAmp = Math.min(0.05, world.rippleAmp + Math.min(0.015, Math.abs(delta) * 0.0004));
      }, { passive: true });
    }
  }

  function init() {
    if (initialized || !root.document) return;
    initialized = true;
    cfg = loadState();
    curGlass = cfg.glass / 100;
    world = createPhysicsBodies();
    mountBetaCard();
    syncDomControls();

    const initial = readThemeTarget();
    cachedThemeTarget = initial;
    curPrimaryRgb = initial.primary;
    curSecRgb = initial.secondary;
    curPeakRgb = initial.peak || [255, 74, 38];
    curCoreDark = initial.isDark ? 1 : 0;

    root.addEventListener('resize', resize, { passive: true });
    if (typeof root.ResizeObserver === 'function' && canvas) {
      try {
        const ro = new root.ResizeObserver(() => resize());
        ro.observe(canvas);
        if (root.document.body) ro.observe(root.document.body);
      } catch (_) {}
    }
    root.document.addEventListener('visibilitychange', () => {
      webAodBrightDragging = false;
      clearPointerAttractor(true);
      if (root.document.hidden) stopLoop();
      else if (cfg.enabled || isOverlayFluidNeeded()) startLoop();
    });
    root.document.addEventListener('keydown', (e) => {
      if (webAodOpen && e && e.key === 'Escape') closeWebAod();
    });
    setupInteractions();

    if (typeof root.MutationObserver !== 'undefined') {
      const mo = new root.MutationObserver(() => syncTheme());
      mo.observe(root.document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'data-icon-theme']
      });
    }

    if (cfg.enabled || isOverlayFluidNeeded()) startLoop();
    else syncNativeAnalysisFlag(false);
  }

  const SvaraFerrofluid = {
    STORAGE_KEY,
    DEFAULT_STATE,
    BLOB_COUNT,
    SPECK_COUNT,
    MAX_WAVEFRONTS,
    MAX_COLLISIONS,
    SPEED_OF_SOUND,
    init,
    toggle,
    openAod,
    openWebAod,
    closeWebAod,
    setWebAodStyle,
    revealWebAodHud,
    syncWebAodUI,
    syncOverlays,
    setEnabled,
    setGlass,
    setTouchWaves,
    toggleTouchWaves,
    isEnabled: () => cfg.enabled,
    isTouchWavesEnabled: () => Boolean(cfg.touchWaves),
    getGlass: () => cfg.glass,
    isWebGLActive: () => useWebGL,
    pushLevels,
    syncTheme,
    renderBetaCardHtml,
    mountBetaCard,
    // Pure helpers exported for deterministic acoustic physics & math tests
    parseRgbString,
    mixRgb,
    smoothAudioFrame,
    computeAcousticModePotential,
    findWaveIntersections,
    createPhysicsBodies,
    stepFluidPhysics
  };

  root.SvaraFerrofluid = SvaraFerrofluid;

  if (root.document) {
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SvaraFerrofluid };
  }
})(typeof window !== 'undefined' ? window : globalThis);
