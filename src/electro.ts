// ---------- 拆段、电极与变压器分配 ----------
import type { Tube, Project } from './types';
import { TubePath, countBends } from './geom/path';
import { gasById } from './types';

export interface Piece {
  index: number;       // 段号（1 起）
  s0: number; s1: number; // 弧长区间 mm
  length: number;      // 展开长度 mm
  bends: number;       // 弯头数
}

/** 由拆段点（比例）得到各段弧长区间 */
export function computePieces(tube: Tube): Piece[] {
  const path = new TubePath(tube.segs);
  const L = path.length;
  const cuts = [0, ...tube.splits.slice().sort((a, b) => a - b), 1];
  const pieces: Piece[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const s0 = cuts[i] * L, s1 = cuts[i + 1] * L;
    pieces.push({
      index: i + 1, s0, s1,
      length: s1 - s0,
      bends: countBends(path, s0, s1),
    });
  }
  return pieces;
}

/**
 * 自动拆段：保证每段 ≤ maxLen。
 * 优先在遮黑段内部下刀（跳线本来就要遮黑，断开不露光），
 * 其次选曲率最小（最接近直线）的位置，避开弯头。
 */
export function autoSplit(tube: Tube, maxLen: number): number[] {
  const path = new TubePath(tube.segs);
  const L = path.length;
  // 候选点：遮黑段中点（比例）
  const blackoutMids = tube.blackouts.map(b => (b.a + b.b) / 2).sort((a, b) => a - b);
  const splits: number[] = [];

  const pieceLen = (a: number, b: number) => (b - a) * L;

  let guard = 0;
  while (guard++ < 200) {
    const cuts = [0, ...splits, 1];
    let worst = -1, worstLen = maxLen;
    for (let i = 0; i < cuts.length - 1; i++) {
      const len = pieceLen(cuts[i], cuts[i + 1]);
      if (len > worstLen) { worstLen = len; worst = i; }
    }
    if (worst < 0) break;
    const a = cuts[worst], b = cuts[worst + 1];
    const ideal = a + (maxLen * 0.92) / L; // 从段首起 ~92% 处下刀
    // 1) 遮黑中点候选：落在 (a, b) 内且使两段都不超长
    let best: number | null = null;
    let bestCost = Infinity;
    for (const m of blackoutMids) {
      if (m <= a + 0.005 || m >= b - 0.005) continue;
      if (pieceLen(a, m) > maxLen || pieceLen(m, b) > maxLen) continue;
      const cost = Math.abs(m - ideal);
      if (cost < bestCost) { bestCost = cost; best = m; }
    }
    // 2) 退而求其次：在理想位置附近找曲率最小点
    if (best === null) {
      const lo = a + 0.02, hi = Math.min(b - 0.02, a + maxLen / L * 0.999);
      if (hi <= lo) break;
      let bestS = ideal, bestR = -1;
      const n = 60;
      for (let i = 0; i <= n; i++) {
        const f = lo + ((hi - lo) * i) / n;
        const r = path.radiusAt(f * L);
        if (r > bestR) { bestR = r; bestS = f; }
      }
      best = bestS;
    }
    splits.push(best);
    splits.sort((x, y) => x - y);
  }
  return splits;
}

export interface TransformerGroup {
  index: number;
  tubeName: string;
  pieces: Piece[];
  totalLen: number;
  electrodeCount: number;
}

/** 电极：每段两端各一支 */
export function electrodeCount(pieces: Piece[]): number {
  return pieces.length * 2;
}

/** 变压器分组：按容量贪心装箱（同一根管的段优先共用） */
export function assignTransformers(project: Project): TransformerGroup[] {
  const groups: TransformerGroup[] = [];
  let cur: TransformerGroup | null = null;
  for (const tube of project.tubes) {
    const pieces = computePieces(tube);
    for (const p of pieces) {
      if (!cur || cur.totalLen + p.length > project.transformerCapacity) {
        cur = { index: groups.length + 1, tubeName: tube.name, pieces: [], totalLen: 0, electrodeCount: 0 };
        groups.push(cur);
      }
      cur.pieces.push(p);
      cur.totalLen += p.length;
      cur.electrodeCount += 2;
    }
  }
  return groups;
}

export interface CutRow {
  tubeName: string;
  piece: number;
  diameter: number;
  gasLabel: string;
  length: number;   // 展开长度 mm
  bends: number;
  electrodes: number;
  transformer: number;
}

/** 下料清单行 */
export function buildCutList(project: Project): CutRow[] {
  const rows: CutRow[] = [];
  const groups = assignTransformers(project);
  // 段 → 变压器编号映射
  const trafoOf = new Map<string, number>();
  for (const g of groups) {
    for (const p of g.pieces) trafoOf.set(`${g.tubeName}#${p.index}`, g.index);
  }
  for (const tube of project.tubes) {
    const gas = gasById(tube.gas);
    for (const p of computePieces(tube)) {
      rows.push({
        tubeName: tube.name,
        piece: p.index,
        diameter: tube.diameter,
        gasLabel: gas.label,
        length: p.length,
        bends: p.bends,
        electrodes: 2,
        transformer: trafoOf.get(`${tube.name}#${p.index}`) ?? 0,
      });
    }
  }
  return rows;
}
