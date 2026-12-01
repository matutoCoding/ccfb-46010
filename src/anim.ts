// ---------- 开灯动画：常亮 / 闪烁 / 逐段点亮 / 呼吸 ----------
import type { AnimTrack } from './types';

/** 确定性伪随机（同一帧同一段结果一致） */
function hash(n: number): number {
  let x = (n | 0) * 2654435761;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519);
  x ^= x >>> 13;
  return ((x >>> 0) % 10000) / 10000;
}

/**
 * 某根管第 seg 段在时刻 t（秒）的亮度 0..1。
 * seed 用管序号，避免各管同步闪。
 */
export function segmentBrightness(anim: AnimTrack, seg: number, seed: number, t: number): number {
  const sp = anim.speed || 1;
  switch (anim.mode) {
    case 'steady':
      return 1;
    case 'flicker': {
      // 随机通断 + 偶发半亮，模拟老灯管启动
      const cell = Math.floor(t * 9 * sp);
      const r = hash(cell * 131 + seg * 17 + seed * 7919);
      if (r < 0.12) return 0.04;
      if (r < 0.2) return 0.45;
      return 1;
    }
    case 'sequence': {
      const local = t - anim.delay - seg * 0.4 / sp;
      if (local < 0) return 0;
      if (local < 0.7) {
        // 点亮瞬间的几次挣扎闪烁
        const r = hash(Math.floor(local * 22) * 31 + seg * 7 + seed);
        return r < 0.45 ? 0.05 : 0.6 + 0.4 * (local / 0.7);
      }
      return 1;
    }
    case 'breathe': {
      const ph = t * 1.1 * sp + seg * 0.6 + seed * 0.37;
      return 0.55 + 0.45 * Math.sin(ph);
    }
  }
}
