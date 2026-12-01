// ---------- SVG 导入：解析 <path d>，全部归一化为三次贝塞尔子路径 ----------
import type { Cubic } from '../types';
import { lineToCubic } from './fit';

export interface ImportedGlyph {
  subpaths: Cubic[][];
  viewBox: { x: number; y: number; w: number; h: number };
  /** 是否为描边型（stroke）SVG：描边即单线，可直接当管路 */
  isStrokeBased: boolean;
}

function q2c(x0: number, y0: number, cx: number, cy: number, x1: number, y1: number): Cubic {
  return {
    x0, y0,
    x1: x0 + (2 / 3) * (cx - x0), y1: y0 + (2 / 3) * (cy - y0),
    x2: x1 + (2 / 3) * (cx - x1), y2: y1 + (2 / 3) * (cy - y1),
    x3: x1, y3: y1,
  };
}

/** 椭圆弧 → 贝塞尔（SVG 1.1 F.6.5 端点参数化转中心参数化） */
function arcToCubics(
  x0: number, y0: number, rx: number, ry: number, phiDeg: number,
  largeArc: number, sweep: number, x1: number, y1: number,
): Cubic[] {
  if (rx === 0 || ry === 0) return [lineToCubic([x0, y0], [x1, y1])];
  const phi = (phiDeg * Math.PI) / 180;
  const cosP = Math.cos(phi), sinP = Math.sin(phi);
  const dx = (x0 - x1) / 2, dy = (y0 - y1) / 2;
  const x1p = cosP * dx + sinP * dy;
  const y1p = -sinP * dx + cosP * dy;
  let rxs = rx * rx, rys = ry * ry;
  const x1ps = x1p * x1p, y1ps = y1p * y1p;
  const lam = x1ps / rxs + y1ps / rys;
  if (lam > 1) {
    const s = Math.sqrt(lam);
    rx *= s; ry *= s; rxs = rx * rx; rys = ry * ry;
  }
  let num = rxs * rys - rxs * y1ps - rys * x1ps;
  num = Math.max(0, num);
  const den = rxs * y1ps + rys * x1ps;
  let co = Math.sqrt(num / den);
  if (largeArc === sweep) co = -co;
  const cxp = (co * rx * y1p) / ry;
  const cyp = (-co * ry * x1p) / rx;
  const cx = cosP * cxp - sinP * cyp + (x0 + x1) / 2;
  const cy = sinP * cxp + cosP * cyp + (y0 + y1) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const d = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    let a = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / d)));
    if (ux * vy - uy * vx < 0) a = -a;
    return a;
  };
  const th1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dth = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dth > 0) dth -= 2 * Math.PI;
  if (sweep && dth < 0) dth += 2 * Math.PI;
  const nSeg = Math.max(1, Math.ceil(Math.abs(dth) / (Math.PI / 2)));
  const delta = dth / nSeg;
  const out: Cubic[] = [];
  let px = x0, py = y0;
  for (let i = 1; i <= nSeg; i++) {
    const thA = th1 + (i - 1) * delta;
    const thB = th1 + i * delta;
    const alpha = (4 / 3) * Math.tan((thB - thA) / 4);
    const pt = (th: number): [number, number] => {
      const c = Math.cos(th), s = Math.sin(th);
      return [cx + rx * c * cosP - ry * s * sinP, cy + rx * c * sinP + ry * s * cosP];
    };
    const dpt = (th: number): [number, number] => {
      const c = Math.cos(th), s = Math.sin(th);
      return [-rx * s * cosP - ry * c * sinP, -rx * s * sinP + ry * c * cosP];
    };
    const [ax, ay] = pt(thA);
    const [bx, by] = pt(thB);
    const [dax, day] = dpt(thA);
    const [dbx, dby] = dpt(thB);
    out.push({
      x0: px, y0: py,
      x1: ax + alpha * dax, y1: ay + alpha * day,
      x2: bx - alpha * dbx, y2: by - alpha * dby,
      x3: bx, y3: by,
    });
    px = bx; py = by;
  }
  return out;
}

const CMD_RE = /([MmLlHhVvCcSsQqTtAaZz])([^MmLlHhVvCcSsQqTtAaZz]*)/g;

/** 解析 path d 属性 → 子路径数组（每条子路径为贝塞尔序列） */
export function parsePathD(d: string): Cubic[][] {
  const subs: Cubic[][] = [];
  let cur: Cubic[] = [];
  let x = 0, y = 0, sx = 0, sy = 0;
  let lastC2: [number, number] | null = null; // S 反射控制点
  let lastQ: [number, number] | null = null;  // T 反射控制点
  let m: RegExpExecArray | null;
  CMD_RE.lastIndex = 0;
  const nums = (s: string) => (s.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  while ((m = CMD_RE.exec(d))) {
    const cmd = m[1];
    const v = nums(m[2]);
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    let i = 0;
    const close = () => {
      if (cur.length) {
        // 闭合：补回起点
        const lastSeg = cur[cur.length - 1];
        if (Math.hypot(lastSeg.x3 - sx, lastSeg.y3 - sy) > 1e-6) {
          cur.push(lineToCubic([lastSeg.x3, lastSeg.y3], [sx, sy]));
        }
        subs.push(cur);
      }
      cur = [];
      x = sx; y = sy;
    };
    switch (C) {
      case 'M': {
        if (cur.length) subs.push(cur);
        cur = [];
        x = v[0] + (rel ? x : 0); y = v[1] + (rel ? y : 0);
        sx = x; sy = y; i = 2;
        // 后续坐标对视为 L
        while (i + 1 < v.length) {
          const nx = v[i] + (rel ? x : 0), ny = v[i + 1] + (rel ? y : 0);
          cur.push(lineToCubic([x, y], [nx, ny]));
          x = nx; y = ny; i += 2;
        }
        break;
      }
      case 'L':
        while (i + 1 < v.length) {
          const nx = v[i] + (rel ? x : 0), ny = v[i + 1] + (rel ? y : 0);
          cur.push(lineToCubic([x, y], [nx, ny]));
          x = nx; y = ny; i += 2;
        }
        break;
      case 'H':
        while (i < v.length) {
          const nx = v[i] + (rel ? x : 0);
          cur.push(lineToCubic([x, y], [nx, y]));
          x = nx; i += 1;
        }
        break;
      case 'V':
        while (i < v.length) {
          const ny = v[i] + (rel ? y : 0);
          cur.push(lineToCubic([x, y], [x, ny]));
          y = ny; i += 1;
        }
        break;
      case 'C':
        while (i + 5 < v.length) {
          const c: Cubic = rel
            ? { x0: x, y0: y, x1: x + v[i], y1: y + v[i + 1], x2: x + v[i + 2], y2: y + v[i + 3], x3: x + v[i + 4], y3: y + v[i + 5] }
            : { x0: x, y0: y, x1: v[i], y1: v[i + 1], x2: v[i + 2], y2: v[i + 3], x3: v[i + 4], y3: v[i + 5] };
          cur.push(c);
          lastC2 = [c.x2, c.y2];
          x = c.x3; y = c.y3; i += 6;
        }
        break;
      case 'S':
        while (i + 3 < v.length) {
          const r1x = lastC2 ? 2 * x - lastC2[0] : x;
          const r1y = lastC2 ? 2 * y - lastC2[1] : y;
          const c: Cubic = rel
            ? { x0: x, y0: y, x1: r1x, y1: r1y, x2: x + v[i], y2: y + v[i + 1], x3: x + v[i + 2], y3: y + v[i + 3] }
            : { x0: x, y0: y, x1: r1x, y1: r1y, x2: v[i], y2: v[i + 1], x3: v[i + 2], y3: v[i + 3] };
          cur.push(c);
          lastC2 = [c.x2, c.y2];
          x = c.x3; y = c.y3; i += 4;
        }
        break;
      case 'Q':
        while (i + 3 < v.length) {
          const qx = v[i] + (rel ? x : 0), qy = v[i + 1] + (rel ? y : 0);
          const nx = v[i + 2] + (rel ? x : 0), ny = v[i + 3] + (rel ? y : 0);
          cur.push(q2c(x, y, qx, qy, nx, ny));
          lastQ = [qx, qy];
          x = nx; y = ny; i += 4;
        }
        break;
      case 'T':
        while (i + 1 < v.length) {
          const qx: number = lastQ ? 2 * x - lastQ[0] : x;
          const qy: number = lastQ ? 2 * y - lastQ[1] : y;
          const nx = v[i] + (rel ? x : 0), ny = v[i + 1] + (rel ? y : 0);
          cur.push(q2c(x, y, qx, qy, nx, ny));
          lastQ = [qx, qy];
          x = nx; y = ny; i += 2;
        }
        break;
      case 'A':
        while (i + 6 < v.length) {
          const nx = v[i + 5] + (rel ? x : 0), ny = v[i + 6] + (rel ? y : 0);
          cur.push(...arcToCubics(x, y, v[i], v[i + 1], v[i + 2], v[i + 3], v[i + 4], nx, ny));
          x = nx; y = ny; i += 7;
        }
        break;
      case 'Z':
        close();
        break;
    }
    if (C !== 'S' && C !== 'C') lastC2 = null;
    if (C !== 'T' && C !== 'Q') lastQ = null;
  }
  if (cur.length) subs.push(cur);
  return subs;
}

/** 解析整份 SVG 文档 */
export function importSvg(svgText: string): ImportedGlyph {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');
  if (!svgEl) throw new Error('不是有效的 SVG 文件');
  let vb = { x: 0, y: 0, w: 100, h: 100 };
  const vbAttr = svgEl.getAttribute('viewBox');
  if (vbAttr) {
    const p = vbAttr.trim().split(/[\s,]+/).map(Number);
    if (p.length === 4 && p.every(n => isFinite(n))) vb = { x: p[0], y: p[1], w: p[2], h: p[3] };
  } else {
    const w = parseFloat(svgEl.getAttribute('width') ?? '100');
    const h = parseFloat(svgEl.getAttribute('height') ?? '100');
    if (isFinite(w) && isFinite(h)) vb = { x: 0, y: 0, w, h };
  }
  const subpaths: Cubic[][] = [];
  let isStrokeBased = false;
  doc.querySelectorAll('path').forEach(p => {
    const d = p.getAttribute('d');
    if (!d) return;
    const stroke = p.getAttribute('stroke');
    const fill = p.getAttribute('fill');
    if (stroke && stroke !== 'none') isStrokeBased = true;
    if (fill === 'none' && !stroke) return;
    subpaths.push(...parsePathD(d));
  });
  // polyline / polygon / line / rect / circle 简单支持
  doc.querySelectorAll('line').forEach(l => {
    const a: [number, number] = [parseFloat(l.getAttribute('x1') ?? '0'), parseFloat(l.getAttribute('y1') ?? '0')];
    const b: [number, number] = [parseFloat(l.getAttribute('x2') ?? '0'), parseFloat(l.getAttribute('y2') ?? '0')];
    subpaths.push([lineToCubic(a, b)]);
    isStrokeBased = true;
  });
  doc.querySelectorAll('polyline, polygon').forEach(pl => {
    const pts = (pl.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
    const cubics: Cubic[] = [];
    for (let i = 0; i + 3 < pts.length; i += 2) {
      cubics.push(lineToCubic([pts[i], pts[i + 1]], [pts[i + 2], pts[i + 3]]));
    }
    if (pl.tagName.toLowerCase() === 'polygon' && pts.length >= 4) {
      cubics.push(lineToCubic([pts[pts.length - 2], pts[pts.length - 1]], [pts[0], pts[1]]));
    }
    if (cubics.length) { subpaths.push(cubics); isStrokeBased = true; }
  });
  if (!subpaths.length) throw new Error('SVG 中没有可导入的路径');
  return { subpaths, viewBox: vb, isStrokeBased };
}

/** 把导入的子路径组平移缩放到招牌坐标系（目标高度 mm，左上角落点） */
export function placeGlyph(
  subpaths: Cubic[][], vb: { x: number; y: number; w: number; h: number },
  targetH: number, atX: number, atY: number,
): Cubic[][] {
  const k = targetH / vb.h;
  return subpaths.map(sp =>
    sp.map(c => ({
      x0: (c.x0 - vb.x) * k + atX, y0: (c.y0 - vb.y) * k + atY,
      x1: (c.x1 - vb.x) * k + atX, y1: (c.y1 - vb.y) * k + atY,
      x2: (c.x2 - vb.x) * k + atX, y2: (c.y2 - vb.y) * k + atY,
      x3: (c.x3 - vb.x) * k + atX, y3: (c.y3 - vb.y) * k + atY,
    })),
  );
}
