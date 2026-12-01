// ---------- 数据模型（单位统一为毫米 mm，招牌坐标系 y 向下） ----------

export interface Cubic {
  x0: number; y0: number;
  x1: number; y1: number;
  x2: number; y2: number;
  x3: number; y3: number;
}

/** 遮黑段：以整根管弧长的比例存储（0..1），路径编辑后仍大致有效 */
export interface Blackout { a: number; b: number }

export type AnimMode = 'steady' | 'flicker' | 'sequence' | 'breathe';

export interface AnimTrack {
  mode: AnimMode;
  /** 起始延迟 s（sequence 模式下每段再叠加 0.4s） */
  delay: number;
  /** 速度系数 */
  speed: number;
}

export interface Tube {
  id: string;
  name: string;
  segs: Cubic[];          // 弯管路径（贝塞尔段序列，mm）
  diameter: number;       // 管径 mm，常见 8/10/12/15
  gas: string;            // GasPreset id
  blackouts: Blackout[];  // 遮黑段
  splits: number[];       // 拆段点（弧长比例，升序）
  anim: AnimTrack;
  offsetX: number;        // 字距/位置微调 mm
  offsetY: number;
}

export interface Project {
  id: string;
  name: string;
  signW: number;          // 招牌宽 mm
  signH: number;          // 招牌高 mm
  wallW: number;          // 墙面宽 mm
  wallH: number;          // 墙面高 mm
  wallColor: string;
  reflectivity: number;   // 墙面反光率 0..1
  wallPhoto: string | null; // dataURL，可作底图/夜景墙材质
  tubes: Tube[];
  minBendRadius: number;  // 最小弯曲半径 mm
  maxTubeLen: number;     // 单根管最大展开长度 mm（超长自动拆段）
  transformerCapacity: number; // 单台变压器可带长度 mm
  createdAt: number;
  updatedAt: number;
}

export interface GasPreset {
  id: string;
  label: string;
  /** 线性 HDR 发光色 */
  color: [number, number, number];
  /** 相关色温 K（仅白粉管有意义） */
  cct?: number;
  desc: string;
}

export const GAS_PRESETS: GasPreset[] = [
  { id: 'neon-red',    label: '氖气·红橙',   color: [1.0, 0.16, 0.02],  desc: '纯氖，经典红橙' },
  { id: 'argon-blue',  label: '氩汞·蓝',     color: [0.10, 0.35, 1.0],  desc: '氩+汞，亮蓝' },
  { id: 'helium-pink', label: '氦气·粉白',   color: [1.0, 0.55, 0.45], cct: 3200, desc: '氦，暖粉白' },
  { id: 'krypton-violet', label: '氪气·淡紫', color: [0.55, 0.35, 1.0], desc: '氪，淡紫' },
  { id: 'xenon-white', label: '氙气·蓝白',   color: [0.75, 0.85, 1.0], cct: 6500, desc: '氙，冷蓝白' },
  { id: 'phos-green',  label: '粉管·绿',     color: [0.15, 1.0, 0.35],  desc: '绿色荧光粉管' },
  { id: 'phos-yellow', label: '粉管·金黄',   color: [1.0, 0.72, 0.10], cct: 2700, desc: '金黄粉管' },
  { id: 'phos-warm',   label: '粉管·暖白',   color: [1.0, 0.82, 0.60], cct: 3000, desc: '暖白 3000K' },
  { id: 'phos-cool',   label: '粉管·冷白',   color: [0.85, 0.92, 1.0], cct: 6500, desc: '冷白 6500K' },
];

export function gasById(id: string): GasPreset {
  return GAS_PRESETS.find(g => g.id === id) ?? GAS_PRESETS[0];
}

export function newTube(name: string, segs: Cubic[]): Tube {
  return {
    id: 't' + Math.random().toString(36).slice(2, 9),
    name, segs,
    diameter: 12,
    gas: 'neon-red',
    blackouts: [],
    splits: [],
    anim: { mode: 'steady', delay: 0, speed: 1 },
    offsetX: 0, offsetY: 0,
  };
}

export function newProject(name: string): Project {
  const now = Date.now();
  return {
    id: 'p' + Math.random().toString(36).slice(2, 9),
    name,
    signW: 3000, signH: 1000,
    wallW: 6000, wallH: 3000,
    wallColor: '#2a2320',
    reflectivity: 0.35,
    wallPhoto: null,
    tubes: [],
    minBendRadius: 30,
    maxTubeLen: 2400,
    transformerCapacity: 6000,
    createdAt: now, updatedAt: now,
  };
}
