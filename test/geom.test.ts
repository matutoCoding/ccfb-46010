// 弧长精度验证：自适应积分 vs 高密度参考采样，要求误差 << 1mm
import { cubicLength, cubicPoint } from '../src/geom/bezier';
import { TubePath, countBends } from '../src/geom/path';
import { catmullRomToCubics, lineToCubic } from '../src/geom/fit';
import type { Cubic } from '../src/types';

declare const process: { exit(code: number): void };

let failures = 0;
function check(name: string, cond: boolean, detail: string) {
  if (cond) console.log(`  ✓ ${name}  ${detail}`);
  else { console.error(`  ✗ ${name}  ${detail}`); failures++; }
}

/** 参考弧长：20 万步中点法则 */
function referenceLength(c: Cubic, n = 200_000): number {
  let L = 0;
  let [px, py] = cubicPoint(c, 0);
  for (let i = 1; i <= n; i++) {
    const [x, y] = cubicPoint(c, i / n);
    L += Math.hypot(x - px, y - py);
    px = x; py = y;
  }
  return L;
}

// 1) 直线：解析精确
{
  const line = lineToCubic([0, 0], [1234.5, 678.9]);
  const exact = Math.hypot(1234.5, 678.9);
  const got = cubicLength(line);
  check('直线长度', Math.abs(got - exact) < 1e-6, `got=${got.toFixed(6)} exact=${exact.toFixed(6)}`);
}

// 2) 典型弯管曲线（S 形、急弯、环）vs 参考采样
const K = 0.5522847498307936; // 圆近似常数
const curves: [string, Cubic][] = [
  ['S 形弯', { x0: 0, y0: 0, x1: 300, y1: 0, x2: -100, y2: 400, x3: 500, y3: 500 }],
  ['急转弯', { x0: 0, y0: 0, x1: 400, y1: 10, x2: -50, y2: 300, x3: 380, y3: 620 }],
  ['半圆 R500', { x0: 500, y0: 0, x1: 500, y1: 500 * K * 2 / 1.0, x2: -500, y2: 500 * K, x3: -500, y3: 0 }],
  ['小环', { x0: 0, y0: 0, x1: 120, y1: -180, x2: -120, y2: -180, x3: 0, y3: 0 }],
];
for (const [name, c] of curves) {
  const got = cubicLength(c);
  const ref = referenceLength(c);
  const err = Math.abs(got - ref);
  check(`曲线弧长[${name}]`, err < 0.01, `got=${got.toFixed(4)} ref≈${ref.toFixed(4)} err=${err.toExponential(2)}mm`);
}

// 3) 整管路径（模拟花体连写）：总长 + 分段长度一致性
{
  const pts: [number, number][] = [];
  for (let i = 0; i <= 60; i++) {
    pts.push([i * 40, 300 + 200 * Math.sin(i * 0.7) * Math.cos(i * 0.23)]);
  }
  const segs = catmullRomToCubics(pts);
  const path = new TubePath(segs);
  let sum = 0;
  for (const s of segs) sum += cubicLength(s);
  check('TubePath 总长 = 分段和', Math.abs(path.length - sum) < 1e-3, `path=${path.length.toFixed(6)} sum=${sum.toFixed(6)}`);

  // 弧长参数化：相邻 pointAt 距离 ≈ 步长
  let maxDev = 0;
  const step = 10;
  for (let s = 0; s + step <= path.length; s += step) {
    const [x0, y0] = path.pointAt(s);
    const [x1, y1] = path.pointAt(s + step);
    const d = Math.hypot(x1 - x0, y1 - y0);
    maxDev = Math.max(maxDev, Math.abs(d - step));
  }
  check('弧长参数化（弦长≤步长，偏差<0.5mm）', maxDev < 0.5, `maxDev=${maxDev.toFixed(4)}mm`);

  // 1mm 验收：整管展开长度与 50 万步参考之差
  let ref = 0;
  for (const s of segs) ref += referenceLength(s, 50_000);
  const err = Math.abs(path.length - ref);
  check('整管展开长度误差 < 1mm', err < 1, `err=${err.toExponential(2)}mm（实际应远小于此）`);
}

// 4) 弯头计数：明显两个 U 形弯
{
  const segs = catmullRomToCubics([[0, 0], [100, 0], [100, 100], [0, 100], [0, 200], [100, 200], [100, 300]]);
  const path = new TubePath(segs);
  const bends = countBends(path, 0, path.length);
  check('弯头计数（≥2）', bends >= 2, `bends=${bends}`);
}

console.log(failures ? `\n${failures} 项失败` : '\n全部通过');
process.exit(failures ? 1 : 0);
