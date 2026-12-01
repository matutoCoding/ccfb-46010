// ---------- 管路级几何：弧长参数化、采样、曲率/弯曲半径扫描、弯头统计 ----------
import type { Cubic } from '../types';
import {
  cubicPoint, cubicDeriv, cubicCurvature, cubicLength, cubicLengthTable, cubicTAtLength,
} from './bezier';

export interface Sample {
  x: number; y: number;   // 位置
  tx: number; ty: number; // 单位切向
  s: number;              // 弧长
  radius: number;         // 弯曲半径（直线为 Infinity）
}

export class TubePath {
  segs: Cubic[];
  private tables: { t: number; s: number }[][];
  private cum: number[];   // 每段起点累计弧长
  readonly length: number;

  constructor(segs: Cubic[]) {
    this.segs = segs;
    this.tables = segs.map(sg => cubicLengthTable(sg, 64));
    this.cum = [0];
    for (let i = 0; i < segs.length; i++) {
      const tb = this.tables[i];
      this.cum.push(this.cum[i] + tb[tb.length - 1].s);
    }
    this.length = this.cum[this.cum.length - 1];
  }

  /** 展开长度（mm），自适应积分，误差 << 1mm */
  static measure(segs: Cubic[]): number {
    let L = 0;
    for (const sg of segs) L += cubicLength(sg);
    return L;
  }

  private locate(s: number): { seg: number; local: number } {
    const target = Math.max(0, Math.min(this.length, s));
    let lo = 0, hi = this.segs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cum[mid] <= target) lo = mid; else hi = mid - 1;
    }
    return { seg: lo, local: target - this.cum[lo] };
  }

  pointAt(s: number): [number, number] {
    const { seg, local } = this.locate(s);
    const t = cubicTAtLength(this.segs[seg], this.tables[seg], local);
    return cubicPoint(this.segs[seg], t);
  }

  tangentAt(s: number): [number, number] {
    const { seg, local } = this.locate(s);
    const t = cubicTAtLength(this.segs[seg], this.tables[seg], local);
    const [dx, dy] = cubicDeriv(this.segs[seg], t);
    const m = Math.hypot(dx, dy) || 1;
    return [dx / m, dy / m];
  }

  radiusAt(s: number): number {
    const { seg, local } = this.locate(s);
    const t = cubicTAtLength(this.segs[seg], this.tables[seg], local);
    const k = cubicCurvature(this.segs[seg], t);
    return k < 1e-9 ? Infinity : 1 / k;
  }

  sampleAt(s: number): Sample {
    const [x, y] = this.pointAt(s);
    const [tx, ty] = this.tangentAt(s);
    return { x, y, tx, ty, s, radius: this.radiusAt(s) };
  }

  /** 按弧长等步采样 */
  sample(step: number): Sample[] {
    const n = Math.max(2, Math.ceil(this.length / step) + 1);
    const out: Sample[] = [];
    for (let i = 0; i < n; i++) out.push(this.sampleAt((i / (n - 1)) * this.length));
    return out;
  }

  /** 离点 (px,py) 最近的弧长 s（粗采样 + 局部精修） */
  nearestS(px: number, py: number): number {
    const n = Math.max(64, Math.ceil(this.length / 5));
    let best = 0, bestD = Infinity;
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * this.length;
      const [x, y] = this.pointAt(s);
      const d = (x - px) ** 2 + (y - py) ** 2;
      if (d < bestD) { bestD = d; best = s; }
    }
    // 黄金分割精修
    let a = Math.max(0, best - this.length / n);
    let b = Math.min(this.length, best + this.length / n);
    const gr = 0.6180339887498949;
    let c = b - gr * (b - a), d = a + gr * (b - a);
    const f = (s: number) => {
      const [x, y] = this.pointAt(s);
      return (x - px) ** 2 + (y - py) ** 2;
    };
    let fc = f(c), fd = f(d);
    for (let i = 0; i < 40; i++) {
      if (fc < fd) { b = d; d = c; fd = fc; c = b - gr * (b - a); fc = f(c); }
      else { a = c; c = d; fc = fd; d = a + gr * (b - a); fd = f(d); }
    }
    return (a + b) / 2;
  }
}

export interface BendViolation { s0: number; s1: number; minRadius: number }

/** 扫描弯曲半径小于 minR 的区间（标红用） */
export function findViolations(path: TubePath, minR: number, step = 1.5): BendViolation[] {
  const out: BendViolation[] = [];
  let cur: BendViolation | null = null;
  const n = Math.max(2, Math.ceil(path.length / step));
  for (let i = 0; i <= n; i++) {
    const s = (i / n) * path.length;
    const r = path.radiusAt(s);
    if (r < minR) {
      if (!cur) cur = { s0: s, s1: s, minRadius: r };
      else { cur.s1 = s; cur.minRadius = Math.min(cur.minRadius, r); }
    } else if (cur) {
      if (cur.s1 - cur.s0 > 0.5) out.push(cur);
      cur = null;
    }
  }
  if (cur && cur.s1 - cur.s0 > 0.5) out.push(cur);
  return out;
}

/**
 * 弯头数：曲率持续超过阈值（半径 < bendR）的连通区段数，
 * 相邻区间间隔小于 mergeGap 时合并为一个弯头。
 */
export function countBends(path: TubePath, s0: number, s1: number, bendR = 120, mergeGap = 10): number {
  const step = 1.5;
  const n = Math.max(2, Math.ceil((s1 - s0) / step));
  let count = 0, inBend = false, lastEnd = -Infinity;
  for (let i = 0; i <= n; i++) {
    const s = s0 + ((s1 - s0) * i) / n;
    const r = path.radiusAt(s);
    if (r < bendR) {
      if (!inBend) {
        if (s - lastEnd > mergeGap) count++;
        inBend = true;
      }
    } else if (inBend) {
      inBend = false;
      lastEnd = s;
    }
  }
  return count;
}

/** 平移整组路径 */
export function translateSegs(segs: Cubic[], dx: number, dy: number): Cubic[] {
  return segs.map(c => ({
    x0: c.x0 + dx, y0: c.y0 + dy, x1: c.x1 + dx, y1: c.y1 + dy,
    x2: c.x2 + dx, y2: c.y2 + dy, x3: c.x3 + dx, y3: c.y3 + dy,
  }));
}

/** 缩放整组路径（绕原点） */
export function scaleSegs(segs: Cubic[], k: number): Cubic[] {
  return segs.map(c => ({
    x0: c.x0 * k, y0: c.y0 * k, x1: c.x1 * k, y1: c.y1 * k,
    x2: c.x2 * k, y2: c.y2 * k, x3: c.x3 * k, y3: c.y3 * k,
  }));
}
