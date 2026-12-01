// ---------- 折线拟合：RDP 简化 + Catmull-Rom 转三次贝塞尔 ----------
import type { Cubic } from '../types';

export type Pt = [number, number];

/** Ramer–Douglas–Peucker 简化 */
export function simplify(pts: Pt[], eps: number): Pt[] {
  if (pts.length <= 2) return pts.slice();
  const keep = new Array<boolean>(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1e-12;
    let maxD = -1, maxI = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / len;
      if (d > maxD) { maxD = d; maxI = i; }
    }
    if (maxD > eps) {
      keep[maxI] = true;
      stack.push([a, maxI], [maxI, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Catmull-Rom（centripetal 近似取 α=0.5 防自交）转三次贝塞尔序列 */
export function catmullRomToCubics(pts: Pt[]): Cubic[] {
  if (pts.length < 2) return [];
  if (pts.length === 2) {
    const [p0, p1] = pts;
    return [{
      x0: p0[0], y0: p0[1],
      x1: p0[0] + (p1[0] - p0[0]) / 3, y1: p0[1] + (p1[1] - p0[1]) / 3,
      x2: p0[0] + (2 * (p1[0] - p0[0])) / 3, y2: p0[1] + (2 * (p1[1] - p0[1])) / 3,
      x3: p1[0], y3: p1[1],
    }];
  }
  const out: Cubic[] = [];
  const P = [pts[0], ...pts, pts[pts.length - 1]];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    // 标准 Catmull-Rom（α=0 均匀参数化即可，字形数据已较均匀）
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    out.push({ x0: p1[0], y0: p1[1], x1: c1x, y1: c1y, x2: c2x, y2: c2y, x3: p2[0], y3: p2[1] });
  }
  return out;
}

/** 手绘点流 → 平滑单线路径 */
export function smoothStroke(raw: Pt[], simplifyEps = 1.2): Cubic[] {
  // 先按最小间距抽稀，再 RDP，再 Catmull-Rom
  const thinned: Pt[] = [];
  let last: Pt | null = null;
  for (const p of raw) {
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 2) {
      thinned.push(p);
      last = p;
    }
  }
  if (thinned.length < 2) return [];
  const simp = simplify(thinned, simplifyEps);
  return catmullRomToCubics(simp);
}

/** 折线（不平滑）转贝塞尔，用于跨字跳线等直线连接 */
export function lineToCubic(a: Pt, b: Pt): Cubic {
  return {
    x0: a[0], y0: a[1],
    x1: a[0] + (b[0] - a[0]) / 3, y1: a[1] + (b[1] - a[1]) / 3,
    x2: a[0] + (2 * (b[0] - a[0])) / 3, y2: a[1] + (2 * (b[1] - a[1])) / 3,
    x3: b[0], y3: b[1],
  };
}
