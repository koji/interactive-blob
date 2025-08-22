import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
// dat.gui's default export differs by bundler; use the named export and fallback.
import { GUI } from 'dat.gui';

// Simplex-like noise via GLSL-style function translated to JS is overkill here.
// We'll do a CPU deformation using a simple layered noise built from Math.sin/cos for smoothness.

type Controls = {
  color: string;
  size: number;
  speed: number;
};
type AudioReactive = {
  ctx: AudioContext | null;
  analyser: AnalyserNode | null;
  dataArray: Uint8Array | null;
  enabled: boolean;
};

export function BlobCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const guiRef = useRef<GUI | null>(null);
  const animRef = useRef<number | null>(null);
  const dragState = useRef<{ dragging: boolean; lastX: number; lastY: number; inertiaVX: number; inertiaVY: number } | null>(null);
  const audioRef = useRef<AudioReactive>({ ctx: null, analyser: null, dataArray: null, enabled: false });

  useEffect(() => {
    const canvas = canvasRef.current!;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    camera.position.set(0, 0, 9.5);

    const controls: Controls = {
      color: '#6c5ce7',
      size: 1.0,
      speed: 1.0,
    };
    type AudioReactive = {
      ctx: AudioContext | null;
      analyser: AnalyserNode | null;
      dataArray: Uint8Array | null;
      enabled: boolean;
    };

    // Lights - darker scene with colored rim lights for futuristic feel
    const ambient = new THREE.AmbientLight(0x404060, 0.4);
    scene.add(ambient);

    const dir = new THREE.DirectionalLight(0xffffff, 0.6);
    dir.position.set(3, 5, 4);
    scene.add(dir);

    const rim1 = new THREE.PointLight(0x6c5ce7, 1.2, 20);
    rim1.position.set(-4, 2, 3);
    scene.add(rim1);

    const rim2 = new THREE.PointLight(0x20c997, 0.9, 20);
    rim2.position.set(4, -2, 2);
    scene.add(rim2);

    // Geometry and material (3 blobs) - wireframe + points with additive glow
    const baseRadius = 1;
    const widthSegments = 140;
    const heightSegments = 140;

    function makeBlob(color: string, x: number): {
      mesh: THREE.Group;
      surface: THREE.Mesh;
      points: THREE.Points;
      geometry: THREE.SphereGeometry;
      basePositions: Float32Array;
      positionAttr: THREE.BufferAttribute;
    } {
      const geometry = new THREE.SphereGeometry(baseRadius, widthSegments, heightSegments);

      // Wireframe surface
      const surfaceMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(color),
        roughness: 0.15,
        metalness: 0.0,
        wireframe: true,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const surface = new THREE.Mesh(geometry, surfaceMat);

      // Vertex points overlay
      const pointsMat = new THREE.PointsMaterial({
        color: new THREE.Color(color),
        size: 0.012,
        transparent: true,
        opacity: 0.6,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const points = new THREE.Points(geometry, pointsMat);

      // Group to keep them together
      const group = new THREE.Group();
      group.add(surface);
      group.add(points);
      group.position.x = x;
      scene.add(group);

      const positionAttr = geometry.attributes.position as THREE.BufferAttribute;
      const basePositions = new Float32Array(positionAttr.array); // clone
      return { mesh: group, surface, points, geometry, basePositions, positionAttr };
    }

    const palette = ['#7f7cff'];

    // Single centered blob
    const blobs = [
      makeBlob(palette[0], 0),
    ];

    // With a single blob, keep only a gentle idle drift velocity for subtle motion when nudged
    const damping = 0.93;
    const velocities = blobs.map(() => new THREE.Vector3());

    // Deformation helpers
    const vertexCount = (blobs[0].positionAttr.count);

    // Resize handling - make canvas fill the entire viewport
    function resize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    resize();
    window.addEventListener('resize', resize);

    // dat.GUI
    // Some environments may have dat.GUI under default export; handle both just in case
    const GuiCtor = (GUI as unknown as { new (): any }) || ( ( ( ( (window as any).dat )?.gui )?.GUI) );
    const gui = GuiCtor ? new (GuiCtor as any)() : new GUI();
    guiRef.current = gui;
    gui.domElement.style.position = 'absolute';
    gui.domElement.style.top = '10px';
    gui.domElement.style.right = '10px';

    gui.addColor(controls, 'color').name('Blob 1 Color').onChange((v: string) => {
      (blobs[0].surface.material as THREE.MeshStandardMaterial).color.set(v);
      (blobs[0].points.material as THREE.PointsMaterial).color.set(v);
    });
    gui.add(controls, 'size', 0.5, 2.0, 0.01).name('Size (all)');
    gui.add(controls, 'speed', 0.1, 5.0, 0.1).name('Speed');
    // Audio toggle + input
    const audioFolder = gui.addFolder('Audio Reactivity');
    const audioParams = {
      enabled: false,
      useMic: () => void 0
    };
    audioFolder.add(audioParams, 'enabled').name('Enable').onChange(async (v: boolean) => {
      audioRef.current.enabled = v;
      // Lazily create audio context + analyser
      if (v && !audioRef.current.ctx) {
        try {
          const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512; // 256 bins
          analyser.smoothingTimeConstant = 0.85;
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          // Create a silent source initially so analyser is valid, until mic selected
          const dummy = ctx.createOscillator();
          const gain = ctx.createGain();
          gain.gain.value = 0;
          dummy.connect(gain).connect(analyser);
          dummy.start();
          audioRef.current = { ctx, analyser, dataArray, enabled: v };
        } catch (e) {
          console.error('Audio init failed', e);
          audioRef.current.enabled = false;
        }
      }
    });
    audioFolder.add(audioParams, 'useMic').name('Use Microphone').onChange(async () => {
      if (!audioRef.current.enabled) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!audioRef.current.ctx || !audioRef.current.analyser) return;
        const src = audioRef.current.ctx.createMediaStreamSource(stream);
        src.connect(audioRef.current.analyser!);
      } catch (e) {
        console.error('Mic permission denied or unsupported', e);
      }
    });
    audioFolder.open();

    // Simple smooth pseudo-noise using combined sines
    function smoothNoise(x: number, y: number, z: number) {
      return (
        Math.sin(x) * 0.5 +
        Math.sin(y * 0.7 + 1.234) * 0.3 +
        Math.cos(z * 1.3 + 2.345) * 0.2
      );
    }

    let t = 0;

    // Drag/Rotate handling with inertia
    function onPointerDown(e: PointerEvent) {
      dragState.current = { dragging: true, lastX: e.clientX, lastY: e.clientY, inertiaVX: 0, inertiaVY: 0 };
      (e.target as Element).setPointerCapture?.(e.pointerId);
    }
    function onPointerMove(e: PointerEvent) {
      if (!dragState.current?.dragging) return;
      const dx = (e.clientX - dragState.current.lastX);
      const dy = (e.clientY - dragState.current.lastY);
      dragState.current.lastX = e.clientX;
      dragState.current.lastY = e.clientY;

      // Apply rotation delta to all blobs; scale by viewport for consistent feel
      const scaleRot = 0.002;
      blobs.forEach(b => {
        b.mesh.rotation.y += dx * scaleRot;
        b.mesh.rotation.x += dy * scaleRot;
      });

      // Nudge single blob position slightly with drag (feels more "interactive")
      const nudge = 0.002;
      velocities[0].x += dx * nudge;
      velocities[0].y -= dy * nudge;

      dragState.current.inertiaVX = dx * scaleRot;
      dragState.current.inertiaVY = dy * scaleRot;
    }
    function onPointerUp(e: PointerEvent) {
      if (!dragState.current) return;
      dragState.current.dragging = false;
      (e.target as Element).releasePointerCapture?.(e.pointerId);
    }
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    function getAudioEnergy(): number {
      // Returns a normalized 0..1 energy from analyser if enabled; otherwise 0
      const a = audioRef.current;
      if (!a.enabled || !a.analyser || !a.dataArray) return 0;
      a.analyser.getByteFrequencyData(a.dataArray);
      // Focus on low-mid frequencies for chunky deformation
      const start = 2;
      const end = Math.min(32, a.dataArray.length);
      let sum = 0;
      for (let i = start; i < end; i++) sum += a.dataArray[i];
      const avg = sum / (end - start);
      return Math.min(1, avg / 180); // heuristic normalization
    }

    function animate() {
      t += 0.01 * controls.speed;

      // Read audio energy once per frame
      const energy = getAudioEnergy();

      // Deform each blob for "mesh sphere" style with mild glitch ripples
      blobs.forEach((b, bi) => {
        const position = b.positionAttr;
        const basePositions = b.basePositions;

        for (let i = 0; i < vertexCount; i++) {
          const ix = i * 3;
          const x0 = basePositions[ix + 0];
          const y0 = basePositions[ix + 1];
          const z0 = basePositions[ix + 2];

          const len0 = Math.sqrt(x0 * x0 + y0 * y0 + z0 * z0) || 1.0;
          const dx = x0 / len0;
          const dy = y0 / len0;
          const dz = z0 / len0;

          const k = 1 + bi * 0.35;
          const n1 = smoothNoise(dx * 2.2 * k + t, dy * 2.1 * k - t, dz * 2.0 * k + t);
          const n2 = smoothNoise(dx * 5.2 * k - t * 0.8, dy * 4.4 * k + t * 0.6, dz * 4.7 * k - t * 0.4);
          const hf = Math.sin((dx + dy + dz) * 8.0 + t * 1.2) * 0.05; // subtle high-frequency ripple
          const n = n1 * 0.55 + n2 * 0.35 + hf;

          // Map audio energy into deformation amplitude and subtle scale pulse
          const audioBoost = 0.3 * energy;
          const radius = baseRadius * (controls.size + audioBoost * 0.35) * (1.0 + (0.35 + audioBoost) * n);

          position.array[ix + 0] = dx * radius;
          position.array[ix + 1] = dy * radius;
          position.array[ix + 2] = dz * radius;
        }
        position.needsUpdate = true;
      });

      // Inertia decay after drag for smooth feel
      if (dragState.current && !dragState.current.dragging) {
        dragState.current.inertiaVX *= 0.95;
        dragState.current.inertiaVY *= 0.95;
        blobs.forEach(b => {
          b.mesh.rotation.y += dragState.current!.inertiaVX;
          b.mesh.rotation.x += dragState.current!.inertiaVY;
        });
        // Stop when tiny
        if (Math.abs(dragState.current.inertiaVX) < 1e-4 && Math.abs(dragState.current.inertiaVY) < 1e-4) {
          dragState.current.inertiaVX = 0;
          dragState.current.inertiaVY = 0;
        }
      } else {
        // Subtle idle rotation
        blobs.forEach((b, bi) => {
          b.mesh.rotation.y += (0.004 + bi * 0.0015) * controls.speed;
          b.mesh.rotation.x += (0.002 + bi * 0.001) * controls.speed;
        });
      }

      // Single-blob integration and gentle centering
      velocities[0].multiplyScalar(damping);
      blobs[0].mesh.position.add(velocities[0]);

      const centerSpring = 0.002;
      velocities[0].x += -blobs[0].mesh.position.x * centerSpring;
      velocities[0].y += -blobs[0].mesh.position.y * centerSpring;

      // Subtle global bloom-like pulse via lights based on energy
      ambient.intensity = 0.4 + energy * 0.3;
      dir.intensity = 0.6 + energy * 0.4;

      // Slight bloom-like effect via additive layers already; just render
      renderer.render(scene, camera);
      animRef.current = requestAnimationFrame(animate);
    }

    animRef.current = requestAnimationFrame(animate);

    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      window.removeEventListener('resize', resize);
      gui.destroy();
      renderer.dispose();
      // Clean up listeners
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      // Dispose blob resources
      blobs.forEach(b => {
        b.geometry.dispose();
        // Dispose materials on surface and points explicitly (b.mesh is a Group now)
        (b.surface.material as THREE.Material).dispose?.();
        (b.points.material as THREE.Material).dispose?.();
        scene.remove(b.mesh);
      });
      // Close audio context if created
      if (audioRef.current.ctx && audioRef.current.ctx.state !== 'closed') {
        audioRef.current.ctx.close().catch(() => {});
      }
    };
  }, []);

  return (
    <div className="blob-wrap" style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', touchAction: 'none' }}>
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          cursor: 'grab',
          // subtle vignette glow that suits the mesh aesthetic
          background: 'radial-gradient(1200px 800px at 70% -10%, rgba(100,80,200,0.25) 0%, rgba(0,0,0,0) 70%)'
        }}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLCanvasElement).style.cursor = 'grabbing';
        }}
        onPointerUp={(e) => {
          (e.currentTarget as HTMLCanvasElement).style.cursor = 'grab';
        }}
        onPointerCancel={(e) => {
          (e.currentTarget as HTMLCanvasElement).style.cursor = 'grab';
        }}
      />
    </div>
  );
}