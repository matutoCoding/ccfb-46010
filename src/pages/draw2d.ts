// ---------- 2D 画布绘制：招牌底图 + 管路（编辑页共用） ----------
import type { Project, Tube } from '../types';
import { gasById } from '../types';
import { TubePath, findViolations } from '../geom/path';
import { cubicPoint } from '../geom/bezier';

export interface ViewTransform {
  scale: number;  // px / mm
  ox: number; oy: number; // px 偏移
}

export function fitView(signW: number, signH: number, cw: number, ch: number, pad = 30): ViewTransform {
  const scale = Math.min((cw - pad * 2) / signW, (ch - pad * 2) / signH);
  return {
    scale,
    ox: (cw - signW * scale) / 2,
    oy: (ch - signH * scale) / 2,
  };
}

export function toScreen(v: ViewTransform, x: number, y: number): [number, number] {
  return [v.ox + x * v.scale, v.oy + y * v.scale];
}

export function toWorld(v: ViewTransform, px: number, py: number): [number, number] {
  return [(px - v.ox) / v.scale, (py - v.oy) / v.scale];
}

export interface DrawOptions {
  violationsOf?: (tube: Tube) => { s0: number; s1: number }[] | null;
  showBlackouts?: boolean;
  showSplits?: boolean;
  dimOthers?: string | null; // 其余管变暗（传入聚焦管 id）
}

export function drawSign(
  ctx: CanvasRenderingContext2D, project: Project, v: ViewTransform,
  wallImg: HTMLImageElement | null, opts: DrawOptions = {},
): void {
  const { signW, signH } = project;
  // 底图 / 背景
  ctx.save();
  const [bx, by] = toScreen(v, 0, 0);
  ctx.beginPath();
  ctx.rect(bx, by, signW * v.scale, signH * v.scale);
  ctx.clip();
  if (wallImg) {
    ctx.globalAlpha = 0.35;
    ctx.drawImage(wallImg, bx, by, signW * v.scale, signH * v.scale);
    ctx.globalAlpha = 1;
  } else {
    ctx.fillStyle = '#101318';
    ctx.fillRect(bx, by, signW * v.scale, signH * v.scale);
  }
  // 招牌边框
  ctx.strokeStyle = '#3a4152';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(bx, by, signW * v.scale, signH * v.scale);

  for (const tube of project.tubes) {
    drawTube(ctx, tube, v, opts);
  }
  ctx.restore();
}

export function drawTube(
  ctx: CanvasRenderingContext2D, tube: Tube, v: ViewTransform, opts: DrawOptions = {},
): void {
  const gas = gasById(tube.gas);
  const dim = opts.dimOthers && opts.dimOthers !== tube.id;
  const col = `rgb(${(gas.color[0] * 255) | 0},${(gas.color[1] * 255) | 0},${(gas.color[2] * 255) | 0})`;
  const path = new TubePath(tube.segs);
  const L = path.length;

  ctx.save();
  if (dim) ctx.globalAlpha = 0.18;

  // 管体
  ctx.strokeStyle = col;
  ctx.lineWidth = Math.max(1.5, tube.diameter * v.scale * 0.6);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  tube.segs.forEach((c, i) => {
    const [x0, y0] = toScreen(v, c.x0 + tube.offsetX, c.y0 + tube.offsetY);
    const [x3, y3] = toScreen(v, c.x3 + tube.offsetX, c.y3 + tube.offsetY);
    const [x1, y1] = toScreen(v, c.x1 + tube.offsetX, c.y1 + tube.offsetY);
    const [x2, y2] = toScreen(v, c.x2 + tube.offsetX, c.y2 + tube.offsetY);
    if (i === 0) ctx.moveTo(x0, y0);
    ctx.bezierCurveTo(x1, y1, x2, y2, x3, y3);
  });
  ctx.stroke();

  // 遮黑段：深色覆盖
  if (opts.showBlackouts !== false) {
    ctx.strokeStyle = 'rgba(10,10,14,0.92)';
    ctx.lineWidth = Math.max(2, tube.diameter * v.scale * 0.75);
    for (const bo of tube.blackouts) {
      strokeRange(ctx, path, v, bo.a * L, bo.b * L, tube);
    }
  }

  // 违规弯曲标红
  const violations = opts.violationsOf ? opts.violationsOf(tube) : null;
  if (violations) {
    ctx.strokeStyle = '#ff3b30';
    ctx.lineWidth = Math.max(2.5, tube.diameter * v.scale * 0.9);
    ctx.globalAlpha = dim ? 0.18 : 0.85;
    for (const viol of violations) {
      strokeRange(ctx, path, v, viol.s0, viol.s1, tube);
    }
    ctx.globalAlpha = dim ? 0.18 : 1;
  }

  // 拆段点
  if (opts.showSplits) {
    ctx.fillStyle = '#ffb02e';
    for (const sp of tube.splits) {
      const [x, y] = path.pointAt(sp * L);
      const [sx, sy] = toScreen(v, x + tube.offsetX, y + tube.offsetY);
      ctx.beginPath();
      ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0d0f14';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function strokeRange(
  ctx: CanvasRenderingContext2D, path: TubePath, v: ViewTransform,
  s0: number, s1: number, tube: Tube,
): void {
  const step = 3;
  const n = Math.max(2, Math.ceil((s1 - s0) / step));
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const [x, y] = path.pointAt(s0 + ((s1 - s0) * i) / n);
    const [sx, sy] = toScreen(v, x + tube.offsetX, y + tube.offsetY);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();
}

/** 违规检测缓存 */
export class ViolationCache {
  private map = new Map<string, { key: string; v: ReturnType<typeof findViolations> }>();
  get(tube: Tube, minR: number): ReturnType<typeof findViolations> {
    let sum = tube.segs.length * 7 + minR * 13;
    for (const c of tube.segs) sum = (sum * 31 + c.x0 + c.y0 * 3 + c.x3 * 7 + c.y3 * 11) % 1e9;
    const key = `${sum}:${tube.diameter}`;
    const hit = this.map.get(tube.id);
    if (hit && hit.key === key) return hit.v;
    const v = findViolations(new TubePath(tube.segs), minR);
    this.map.set(tube.id, { key, v });
    return v;
  }
  invalidate(id?: string) {
    if (id) this.map.delete(id);
    else this.map.clear();
  }
}

export { cubicPoint };
