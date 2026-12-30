import { useEffect, useMemo, useRef, useState } from 'react';
import type { MemoryEdge, VaultGraphNode } from '../../lib/localMemoryStore';

interface MemoryGraphCanvasProps {
  nodes: VaultGraphNode[];
  edges: MemoryEdge[];
  seedId?: string | null;
  activeId?: string | null;
  compact?: boolean;
  height?: number;
  onSelectNode?: (id: string) => void;
  onOpenNode?: (id: string) => void;
}

function readThemePalette() {
  const cs = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  return {
    bg: pick('--mo-bg-canvas', '#181817'),
    surface: pick('--mo-bg-surface', '#1f1f1e'),
    border: pick('--mo-border-default', '#323230'),
    fg: pick('--mo-fg-primary', '#ececec'),
    muted: pick('--mo-fg-muted', '#84847f'),
    accent: pick('--mo-accent-primary', '#3b82f6'),
    ssh: '#3b82f6',
    db: '#10b981',
    repo: '#8b5cf6',
    runbook: '#f59e0b',
    incident: '#ef4444',
    note: '#64748b',
  };
}

function nodeColor(entityType: string, palette: ReturnType<typeof readThemePalette>): string {
  switch (entityType) {
    case 'ssh_host':
      return palette.ssh;
    case 'database':
      return palette.db;
    case 'repo_module':
    case 'api_service':
      return palette.repo;
    case 'runbook':
      return palette.runbook;
    case 'incident':
      return palette.incident;
    default:
      return palette.note;
  }
}

export function MemoryGraphCanvas({
  nodes,
  edges,
  seedId,
  activeId,
  compact = false,
  height = 420,
  onSelectNode,
  onOpenNode,
}: MemoryGraphCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitNodesRef = useRef<Array<{ id: string; x: number; y: number; r: number }>>([]);
  const [canvasWidth, setCanvasWidth] = useState<number>(compact ? 260 : 680);

  // Memoize layout geometry separately from PPR seed highlight changes
  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    const cx = canvasWidth / 2;
    const cy = height / 2;
    if (nodes.length === 0) return map;

    if (compact && activeId) {
      const centerNode = nodes.find((n) => n.id === activeId);
      const others = nodes.filter((n) => n.id !== activeId);
      if (centerNode) map.set(centerNode.id, { x: cx, y: cy });
      const radius = Math.min(canvasWidth, height) * 0.34;
      others.forEach((n, idx) => {
        const ang = (idx / Math.max(1, others.length)) * Math.PI * 2 - Math.PI / 2;
        map.set(n.id, {
          x: cx + Math.cos(ang) * radius,
          y: cy + Math.sin(ang) * radius,
        });
      });
    } else {
      const order = ['ssh_host', 'database', 'runbook', 'incident', 'repo_module', 'api_service', 'note'];
      const sorted = [...nodes].sort((a, b) => order.indexOf(a.entityType) - order.indexOf(b.entityType));
      const rx = Math.min(canvasWidth * 0.38, 280);
      const ry = Math.min(height * 0.36, 155);
      sorted.forEach((n, idx) => {
        if (sorted.length === 1) {
          map.set(n.id, { x: cx, y: cy });
        } else {
          const ang = (idx / sorted.length) * Math.PI * 2 - Math.PI / 2;
          const ringScale = idx % 2 === 0 || sorted.length < 7 ? 1 : 0.62;
          map.set(n.id, {
            x: cx + Math.cos(ang) * rx * ringScale,
            y: cy + Math.sin(ang) * ry * ringScale,
          });
        }
      });
    }
    return map;
  }, [nodes, activeId, compact, canvasWidth, height]);

  useEffect(() => {
    const syncWidth = () => {
      const nextW = canvasRef.current?.clientWidth || (compact ? 260 : 680);
      setCanvasWidth((prev) => (Math.abs(prev - nextW) > 1 ? nextW : prev));
    };
    syncWidth();
    let rafId = 0;
    const onResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncWidth);
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [compact]);

  useEffect(() => {
    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const w = canvasWidth;
      const h = height;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const palette = readThemePalette();
      if (nodes.length === 0) {
        ctx.fillStyle = palette.muted;
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('暂无图谱节点，点击「同步 SSH / DB」或添加 [[链接]]', w / 2, h / 2);
        hitNodesRef.current = [];
        return;
      }

      if (!compact) {
        ctx.fillStyle = palette.border;
        ctx.globalAlpha = 0.45;
        for (let gx = 24; gx < w; gx += 28) {
          for (let gy = 24; gy < h; gy += 28) {
            ctx.beginPath();
            ctx.arc(gx, gy, 1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.globalAlpha = 1;
      }

      const nodeMap = new Map(nodes.map((n) => [n.id, n]));

      // Draw edges
      for (const e of edges) {
        const a = positions.get(e.sourceId);
        const b = positions.get(e.targetId);
        if (!a || !b) continue;
        const na = nodeMap.get(e.sourceId);
        const nb = nodeMap.get(e.targetId);
        const highlighted =
          Boolean(seedId) && ((na?.pprScore ?? 0) > 0.25 && (nb?.pprScore ?? 0) > 0.25);

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle =
          e.relation === 'contradicts'
            ? palette.incident
            : highlighted
              ? palette.accent
              : palette.border;
        ctx.globalAlpha = highlighted ? 0.8 : 0.55;
        ctx.lineWidth = highlighted ? 2 : 1.2;
        if (e.relation === 'contradicts' || e.relation === 'supersedes') {
          ctx.setLineDash([4, 4]);
        } else {
          ctx.setLineDash([]);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      // Draw nodes
      const hits: Array<{ id: string; x: number; y: number; r: number }> = [];
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';

      for (const n of nodes) {
        const p = positions.get(n.id);
        if (!p) continue;
        const isFocus = n.id === seedId || n.id === activeId;
        const baseR = compact ? (isFocus ? 10 : 6.5) : isFocus ? 13 : 7 + (n.pprScore || 0) * 5;

        if (!compact && seedId && n.pprScore > 0.2) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, baseR + 5 + n.pprScore * 4, 0, Math.PI * 2);
          ctx.fillStyle = palette.accent;
          ctx.globalAlpha = isFocus ? 0.22 : 0.1 * n.pprScore;
          ctx.fill();
          ctx.globalAlpha = 1;
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, baseR, 0, Math.PI * 2);
        ctx.fillStyle = isFocus ? palette.accent : nodeColor(n.entityType, palette);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = palette.surface;
        ctx.stroke();

        const rawLabel = n.title.split('（')[0].replace('[待确认演化] ', '');
        const label = rawLabel.length > (compact ? 11 : 14) ? `${rawLabel.slice(0, compact ? 11 : 14)}…` : rawLabel;
        ctx.fillStyle = isFocus || !seedId || n.pprScore > 0.2 ? palette.fg : palette.muted;
        ctx.fillText(label, p.x, p.y + baseR + 14);
        hits.push({ id: n.id, x: p.x, y: p.y, r: baseR });
      }

      hitNodesRef.current = hits;
    };

    draw();
    const observer = new MutationObserver(draw);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => {
      observer.disconnect();
    };
  }, [nodes, edges, positions, seedId, activeId, compact, canvasWidth, height]);

  const findHit = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    return hitNodesRef.current.find((h) => Math.hypot(x - h.x, y - h.y) <= h.r + 10);
  };

  return (
    <canvas
      ref={canvasRef}
      data-testid={compact ? 'memory-local-graph' : 'memory-global-graph'}
      className="w-full cursor-pointer rounded-xl border"
      style={{
        height: `${height}px`,
        backgroundColor: 'var(--mo-bg-canvas)',
        borderColor: 'var(--mo-border-default)',
      }}
      onClick={(ev) => {
        const hit = findHit(ev);
        if (hit) onSelectNode?.(hit.id);
      }}
      onDoubleClick={(ev) => {
        const hit = findHit(ev);
        if (hit) onOpenNode?.(hit.id);
      }}
    />
  );
}
