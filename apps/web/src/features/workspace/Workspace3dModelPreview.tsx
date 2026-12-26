import { useEffect, useRef, useState } from 'react';
import { Box, Grid3x3, Loader2, RotateCcw } from 'lucide-react';
import { useI18n } from '../../i18n';

interface Workspace3dModelPreviewProps {
  url: string;
  relativePath: string;
  revision?: number;
}

const MAX_CACHED_MODEL_BUFFERS = 2;
const inFlightModelFetches = new Map<string, Promise<ArrayBuffer>>();
const recentModelBuffers = new Map<string, ArrayBuffer>();

function fetchModelBufferShared(url: string): Promise<ArrayBuffer> {
  const cached = recentModelBuffers.get(url);
  if (cached) {
    recentModelBuffers.delete(url);
    recentModelBuffers.set(url, cached);
    return Promise.resolve(cached);
  }
  const existing = inFlightModelFetches.get(url);
  if (existing) return existing;

  const req = fetch(url)
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      recentModelBuffers.set(url, buf);
      while (recentModelBuffers.size > MAX_CACHED_MODEL_BUFFERS) {
        const oldestKey = recentModelBuffers.keys().next().value;
        if (oldestKey === undefined) break;
        recentModelBuffers.delete(oldestKey);
      }
      return buf;
    })
    .finally(() => {
      inFlightModelFetches.delete(url);
    });
  inFlightModelFetches.set(url, req);
  return req;
}

export function Workspace3dModelPreview({
  url,
  relativePath,
  revision = 0,
}: Workspace3dModelPreviewProps) {
  const { t } = useI18n();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const resetViewRef = useRef<(() => void) | null>(null);
  const gridRef = useRef<{ visible: boolean } | null>(null);
  const wireframeRef = useRef<((enabled: boolean) => void) | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [wireframe, setWireframe] = useState(false);

  useEffect(() => {
    if (gridRef.current) gridRef.current.visible = showGrid;
  }, [showGrid]);

  useEffect(() => {
    wireframeRef.current?.(wireframe);
  }, [wireframe]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let frameId = 0;
    let cleanupFns: Array<() => void> = [];

    setLoading(true);
    setError(null);

    const run = async () => {
      try {
        const [THREE, { OrbitControls }, { GLTFLoader }, { OBJLoader }] = await Promise.all([
          import('three'),
          import('three/examples/jsm/controls/OrbitControls.js'),
          import('three/examples/jsm/loaders/GLTFLoader.js'),
          import('three/examples/jsm/loaders/OBJLoader.js'),
        ]);
        if (disposed || !mountRef.current) return;

        const width = Math.max(container.clientWidth, 240);
        const height = Math.max(container.clientHeight, 300);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x16181d);

        const camera = new THREE.PerspectiveCamera(45, width / height, 0.01, 5000);
        camera.position.set(4, 3, 5);

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;

        // Studio lighting
        scene.add(new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.1));
        const keyLight = new THREE.DirectionalLight(0xffffff, 1.8);
        keyLight.position.set(8, 14, 10);
        scene.add(keyLight);
        const fillLight = new THREE.DirectionalLight(0xcbd5e1, 0.7);
        fillLight.position.set(-8, 6, -6);
        scene.add(fillLight);

        const grid = new THREE.GridHelper(12, 12, 0x475569, 0x262b36);
        grid.visible = showGrid;
        scene.add(grid);
        gridRef.current = grid;

        let loadedRoot: import('three').Object3D | null = null;
        let fitDistance = 6;
        let fitCenter = new THREE.Vector3(0, 0, 0);

        const applyReset = () => {
          const aspectAdjust = camera.aspect < 1 ? 1 / Math.max(camera.aspect, 0.52) : 1;
          const dist = fitDistance * aspectAdjust;
          camera.position.set(
            fitCenter.x + dist * 0.78,
            fitCenter.y + dist * 0.52,
            fitCenter.z + dist * 0.92,
          );
          camera.near = Math.max(dist / 500, 0.01);
          camera.far = Math.max(dist * 40, 200);
          camera.updateProjectionMatrix();
          controls.target.copy(fitCenter);
          controls.update();
        };
        resetViewRef.current = applyReset;

        const applyWireframe = (enabled: boolean) => {
          if (!loadedRoot) return;
          loadedRoot.traverse((child) => {
            const mesh = child as import('three').Mesh;
            if (!mesh.isMesh || !mesh.material) return;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const mat of mats) {
              if ('wireframe' in mat) {
                (mat as import('three').MeshStandardMaterial).wireframe = enabled;
                mat.needsUpdate = true;
              }
            }
          });
        };
        wireframeRef.current = applyWireframe;

        const onObjectLoaded = (obj: import('three').Object3D) => {
          if (disposed) return;
          const box = new THREE.Box3().setFromObject(obj);
          if (!box.isEmpty()) {
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z, 0.001);
            const scale = 4 / maxDim;
            obj.scale.setScalar(scale);
            obj.position.set(
              -center.x * scale,
              -box.min.y * scale,
              -center.z * scale,
            );
            const scaledBox = new THREE.Box3().setFromObject(obj);
            fitCenter = scaledBox.getCenter(new THREE.Vector3());
            const scaledSize = scaledBox.getSize(new THREE.Vector3());
            fitDistance = Math.max(scaledSize.x, scaledSize.y, scaledSize.z, 2) * 1.45;
          }
          loadedRoot = obj;
          scene.add(obj);
          applyWireframe(wireframe);
          applyReset();
          setLoading(false);
        };

        const lower = relativePath.toLowerCase();
        const buffer = await fetchModelBufferShared(url);
        if (disposed) return;

        if (lower.endsWith('.obj')) {
          const loader = new OBJLoader();
          const obj = loader.parse(new TextDecoder().decode(buffer));
          onObjectLoaded(obj);
        } else {
          const loader = new GLTFLoader();
          const basePath = url.slice(0, url.lastIndexOf('/') + 1);
          loader.parse(
            buffer.slice(0),
            basePath,
            (gltf) => onObjectLoaded(gltf.scene),
            (err) => {
              if (!disposed) {
                setError(err instanceof Error ? err.message : String(err));
                setLoading(false);
              }
            },
          );
        }

        const resizeObserver = new ResizeObserver(() => {
          if (disposed || !mountRef.current) return;
          const w = Math.max(mountRef.current.clientWidth, 160);
          const h = Math.max(mountRef.current.clientHeight, 220);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        });
        resizeObserver.observe(container);

        const animate = () => {
          if (disposed) return;
          frameId = requestAnimationFrame(animate);
          controls.update();
          renderer.render(scene, camera);
        };
        animate();

        cleanupFns = [
          () => resizeObserver.disconnect(),
          () => controls.dispose(),
          () => {
            scene.traverse((child) => {
              const mesh = child as import('three').Mesh;
              if (mesh.geometry) mesh.geometry.dispose();
              if (mesh.material) {
                const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                for (const m of mats) m.dispose();
              }
            });
          },
          () => renderer.dispose(),
          () => {
            if (renderer.domElement.parentNode === container) {
              container.removeChild(renderer.domElement);
            }
          },
        ];
      } catch (err) {
        if (!disposed) {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      }
    };

    void run();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      gridRef.current = null;
      resetViewRef.current = null;
      wireframeRef.current = null;
      for (const fn of cleanupFns) {
        try {
          fn();
        } catch {
          // ignore disposal errors
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, relativePath, revision]);

  return (
    <div className="relative flex h-full min-h-[340px] w-full flex-col overflow-hidden rounded-md bg-[#16181d]">
      <div className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-lg border border-white/15 bg-black/50 p-1 backdrop-blur-md">
        <button
          type="button"
          onClick={() => setShowGrid((v) => !v)}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-medium text-white/90 hover:bg-white/15"
          title={t('inspector.toggleGrid')}
          aria-pressed={showGrid}
        >
          <Grid3x3 className="h-3 w-3" />
          <span>{t('inspector.grid')}</span>
        </button>
        <button
          type="button"
          onClick={() => setWireframe((v) => !v)}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-medium text-white/90 hover:bg-white/15"
          title={t('inspector.toggleWireframe')}
          aria-pressed={wireframe}
        >
          <Box className="h-3 w-3" />
          <span>{t('inspector.wireframe')}</span>
        </button>
        <button
          type="button"
          onClick={() => resetViewRef.current?.()}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-medium text-white/90 hover:bg-white/15"
          title={t('inspector.resetCamera')}
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      </div>

      <div ref={mountRef} className="min-h-[340px] flex-1 w-full" data-testid="inspector-3d-canvas" />

      {loading && !error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#16181d]/80 text-xs text-white/80">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          <span>{t('inspector.loading3d')}</span>
        </div>
      )}

      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#16181d] px-4 text-center text-xs text-red-300">
          <div>{t('inspector.load3dFailed')}</div>
          <div className="max-w-full truncate font-mono text-[10px] text-white/60">{error}</div>
        </div>
      )}
    </div>
  );
}
