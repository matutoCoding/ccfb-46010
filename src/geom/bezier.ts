// ---------- 三次贝塞尔：求值、自适应弧长积分（Gauss-Legendre）、曲率 ----------
import type { Cubic } from '../types';

export function cubicPoint(c: Cubic, t: number): [number, number] {
  const u = 1 - t, uu = u * u, tt = t * t;
  const a = uu * u, b = 3 * uu * t, d = 3 * u * tt, e = tt * t;
  return [
    a * c.x0 + b * c.x1 + d * c.x2 + e * c.x3,
    a * c.y0 + b * c.y1 + d * c.y2 + e * c.y3,
  ];
}

export function cubicDeriv(c: Cubic, t: number): [number, number] {
  const u = 1 - t;
  return [
    3 * u * u * (c.x1 - c.x0) + 6 * u * t * (c.x2 - c.x1) + 3 * t * t * (c.x3 - c.x2),
    3 * u * u * (c.y1 - c.y0) + 6 * u * t * (c.y2 - c.y1) + 3 * t * t * (c.y3 - c.y2),
  ];
}

export function cubicDeriv2(c: Cubic, t: number): [number, number] {
  const u = 1 - t;
  return [
    6 * u * (c.x2 - 2 * c.x1 + c.x0) + 6 * t * (c.x3 - 2 * c.x2 + c.x1),
    6 * u * (c.y2 - 2 * c.y1 + c.y0) + 6 * t * (c.y3 - 2 * c.y2 + c.y1),
  ];
}

/** 曲率 κ = |x'y'' − y'x''| / (x'²+y'²)^1.5，弯曲半径 = 1/κ */
export function cubicCurvature(c: Cubic, t: number): number {
  const [dx, dy] = cubicDeriv(c, t);
  const [ddx, ddy] = cubicDeriv2(c, t);
  const num = Math.abs(dx * ddy - dy * ddx);
  const den = Math.pow(dx * dx + dy * dy, 1.5);
  return den < 1e-12 ? 0 : num / den;
}

// Gauss-Legendre 5 点（[-1,1]）
const GL_X = [0, -0.5384693101056831, 0.5384693101056831, -0.906179845938664, 0.906179845938664];
const GL_W = [0.5688888888888889, 0.4786286704993665, 0.4786286704993665, 0.2369268850561891, 0.2369268850561891];

function speed(c: Cubic, t: number): number {
  const [dx, dy] = cubicDeriv(c, t);
  return Math.hypot(dx, dy);
}

function glIntegrate(c: Cubic, ta: number, tb: number): number {
  const mid = (ta + tb) / 2, half = (tb - ta) / 2;
  let s = 0;
  for (let i = 0; i < 5; i++) s += GL_W[i] * speed(c, mid + half * GL_X[i]);
  return s * half;
}

/**
 * 自适应弧长：递归二分 + Richardson 外推，绝对容差 tol（mm）。
 * 默认 tol=1e-4 mm，远严于 1mm 的验收要求。
 */
export function cubicLength(c: Cubic, tol = 1e-4): number {
  return adapt(c, 0, 1, glIntegrate(c, 0, 1), tol, 0);
}

function adapt(c: Cubic, ta: number, tb: number, whole: number, tol: number, depth: number): number {
  const mid = (ta + tb) / 2;
  const left = glIntegrate(c, ta, mid);
  const right = glIntegrate(c, mid, tb);
  const refined = left + right;
  if (depth >= 24 || Math.abs(refined - whole) <= 15 * tol) {
    return refined + (refined - whole) / 15;
  }
  return adapt(c, ta, mid, left, tol / 2, depth + 1) + adapt(c, mid, tb, right, tol / 2, depth + 1);
}

/** 细分成长度表：返回 n+1 个 {t, s}，s 为从段首起算的弧长 */
export function cubicLengthTable(c: Cubic, n = 64): { t: number; s: number }[] {
  const out: { t: number; s: number }[] = [{ t: 0, s: 0 }];
  let acc = 0;
  for (let i = 1; i <= n; i++) {
    const t0 = (i - 1) / n, t1 = i / n;
    acc += adapt(c, t0, t1, glIntegrate(c, t0, t1), 1e-6, 0);
    out.push({ t: t1, s: acc });
  }
  return out;
}

/** 已知段内弧长 s（0..len），反求参数 t（二分 + Newton 精修） */
export function cubicTAtLength(c: Cubic, table: { t: number; s: number }[], s: number): number {
  const total = table[table.length - 1].s;
  const target = Math.max(0, Math.min(total, s));
  let lo = 0, hi = table.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (table[mid].s <= target) lo = mid; else hi = mid;
  }
  const a = table[lo], b = table[hi];
  const f = b.s > a.s ? (target - a.s) / (b.s - a.s) : 0;
  let t = a.t + (b.t - a.t) * f;
  // Newton 精修 2 次
  for (let i = 0; i < 2; i++) {
    const sNow = a.s + adapt(c, a.t, t, glIntegrate(c, a.t, t), 1e-6, 0);
    const sp = speed(c, t);
    if (sp < 1e-9) break;
    t += (target - sNow) / sp;
    t = Math.max(a.t, Math.min(b.t, t));
  }
  return t;
}
