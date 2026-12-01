// ---------- 演示招牌：中文三字「夜上海」+ 英文花体「Cheers」 ----------
import type { Project, Tube } from './types';
import { newProject, newTube } from './types';
import { catmullRomToCubics, lineToCubic, type Pt } from './geom/fit';
import { cubicLength } from './geom/bezier';
import { autoSplit } from './electro';
import { dbList, dbPut } from './db';

type Stroke = Pt[];

// 每个字在 100×100 网格内手写笔画（霓虹单线风格）
const YE: Stroke[] = [
  [[46, 4], [52, 7], [55, 13]],                 // 点
  [[14, 17], [50, 15], [88, 17]],               // 横
  [[36, 26], [29, 40], [21, 54]],               // 撇
  [[28, 38], [27, 62], [28, 88]],               // 竖
  [[54, 24], [48, 33], [41, 43]],               // 撇
  [[43, 35], [62, 33], [57, 44], [48, 53]],     // 横撇
  [[58, 45], [63, 51]],                         // 点
  [[50, 55], [62, 67], [80, 81]],               // 捺
];

const SHANG: Stroke[] = [
  [[50, 18], [50, 50], [50, 74]],               // 竖
  [[50, 46], [66, 45], [80, 46]],               // 短横
  [[16, 80], [50, 79], [86, 81]],               // 长横
];

const HAI: Stroke[] = [
  [[16, 16], [20, 22], [24, 28]],               // 氵点
  [[14, 38], [18, 44], [23, 50]],               // 氵点
  [[12, 62], [18, 74], [26, 86]],               // 氵提
  [[52, 6], [46, 15], [39, 24]],                // 撇
  [[35, 21], [58, 19], [84, 22]],               // 横
  [[42, 27], [41, 52], [42, 76], [56, 79]],     // 竖折
  [[42, 27], [66, 25], [74, 28], [72, 52], [70, 76], [61, 80]], // 横折钩
  [[50, 38], [54, 44]],                         // 点
  [[38, 54], [56, 53], [72, 54]],               // 横
  [[50, 62], [54, 68]],                         // 点
];

/** 把多字笔画连成一根管，笔画间跳线自动记为遮黑段 */
function buildJoinedTube(name: string, chars: Stroke[][], charX: number[], charY: number, charSize: number): Tube {
  const segs: import('./types').Cubic[] = [];
  const isJump: boolean[] = [];
  const k = charSize / 100;
  let cursor: Pt | null = null;
  chars.forEach((strokes, ci) => {
    const ox = charX[ci], oy = charY;
    for (const stroke of strokes) {
      const pts: Pt[] = stroke.map(p => [ox + p[0] * k, oy + p[1] * k]);
      if (cursor) {
        segs.push(lineToCubic(cursor, pts[0]));
        isJump.push(true);
      }
      for (const c of catmullRomToCubics(pts)) {
        segs.push(c);
        isJump.push(false);
      }
      cursor = pts[pts.length - 1];
    }
  });
  const tube = newTube(name, segs);
  // 跳线段 → 遮黑（前后各留 2% 余量）
  const lens = segs.map(s => cubicLength(s));
  const total = lens.reduce((a, b) => a + b, 0);
  let acc = 0;
  let runStart = -1;
  const flush = (endAcc: number) => {
    if (runStart >= 0) {
      tube.blackouts.push({ a: Math.max(0, runStart / total - 0.002), b: Math.min(1, endAcc / total + 0.002) });
      runStart = -1;
    }
  };
  for (let i = 0; i < segs.length; i++) {
    if (isJump[i] && runStart < 0) runStart = acc;
    if (!isJump[i]) flush(acc);
    acc += lens[i];
  }
  flush(acc);
  return tube;
}

function makeChineseSign(): Project {
  const p = newProject('夜上海 · 中文三字招牌');
  p.signW = 3000; p.signH = 1000;
  p.wallW = 5200; p.wallH = 2400;
  p.wallColor = '#33262a';
  p.reflectivity = 0.4;
  const tube = buildJoinedTube('主笔管（夜上海）', [YE, SHANG, HAI], [180, 1140, 2100], 140, 720);
  tube.diameter = 12;
  tube.gas = 'neon-red';
  tube.anim = { mode: 'sequence', delay: 0.3, speed: 1 };
  tube.splits = autoSplit(tube, p.maxTubeLen);
  p.tubes.push(tube);
  return p;
}

// 英文花体 Cheers：一根管连写 + 回笔下划线
const CHEERS: Pt[] = [
  [560, 240], [340, 260], [220, 380], [230, 500], [330, 580], [520, 570],   // C
  [580, 540],
  [620, 320], [650, 180], [680, 320], [700, 480], [730, 560],               // h 升部
  [790, 500], [830, 420], [860, 500], [870, 555],                           // h 拱
  [920, 540], [980, 480], [950, 440], [890, 470], [880, 530], [920, 570], [990, 560], // e
  [1040, 540], [1100, 480], [1070, 440], [1010, 470], [1000, 530], [1040, 570], [1110, 560], // e
  [1150, 555], [1180, 460], [1190, 420], [1210, 500], [1260, 440], [1310, 430], // r
  [1380, 400], [1440, 390], [1460, 430], [1400, 480], [1350, 520], [1360, 555], [1430, 565], [1490, 550], // s
  [1560, 590], [1300, 680], [800, 700], [400, 680], [220, 620],             // 回笔下划
];

function makeEnglishSign(): Project {
  const p = newProject('Cheers · 英文花体招牌');
  p.signW = 2600; p.signH = 900;
  p.wallW = 4600; p.wallH = 2200;
  p.wallColor = '#232b33';
  p.reflectivity = 0.32;
  const tube = newTube('Cheers 连写管', catmullRomToCubics(CHEERS));
  tube.diameter = 10;
  tube.gas = 'phos-warm';
  tube.anim = { mode: 'flicker', delay: 0, speed: 1 };
  tube.splits = autoSplit(tube, p.maxTubeLen);
  p.tubes.push(tube);
  return p;
}

/** 首次启动时写入演示项目 */
export async function seedIfEmpty(): Promise<void> {
  const list = await dbList();
  if (list.length > 0) return;
  await dbPut(makeChineseSign());
  await dbPut(makeEnglishSign());
}
