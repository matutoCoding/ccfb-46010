// ---------- 字形导入：SVG 导入 / 手绘路径 → 单线管路 ----------
import type { Cubic, Tube } from '../types';
import { newTube } from '../types';
import { getCurrent, saveCurrent, el, fmt } from '../store';
import { importSvg, placeGlyph, type ImportedGlyph } from '../geom/svg';
import { smoothStroke, lineToCubic, type Pt } from '../geom/fit';
import { cubicLength } from '../geom/bezier';
import { TubePath } from '../geom/path';
import { drawSign, fitView, toWorld, type ViewTransform } from './draw2d';

export function renderGlyphs(root: HTMLElement): (() => void) | void {
  const project = getCurrent();
  if (!project) return;
  const page = el('div', 'page wide');
  root.append(page);
  page.append(el('h2', '', '字形导入'));

  const tabs = el('div', 'tabs');
  const tabSvg = el('button', 'active', 'SVG 字形导入');
  const tabDraw = el('button', '', '手绘路径');
  tabs.append(tabSvg, tabDraw);
  page.append(tabs);

  const body = el('div');
  page.append(body);

  // ---------- 公共：把新管加入项目 ----------
  const addTubes = async (tubes: Tube[]) => {
    project.tubes.push(...tubes);
    await saveCurrent();
    location.hash = '#/path';
  };

  // ================= SVG 导入 =================
  const renderSvgTab = () => {
    body.innerHTML = '';
    const grid = el('div', 'grid cols2');
    body.append(grid);

    const left = el('div', 'card');
    left.append(el('h3', '', '1. 选择 SVG 文件或粘贴源码'));
    const fileInput = el('input') as HTMLInputElement;
    fileInput.type = 'file'; fileInput.accept = '.svg,image/svg+xml';
    const ta = el('textarea') as HTMLTextAreaElement;
    ta.rows = 8;
    ta.placeholder = '<svg ...><path d="M ..."/></svg>';
    ta.style.width = '100%';
    const parseBtn = el('button', 'primary', '解析 SVG');
    left.append(fileInput, ta, el('div', '', ''), parseBtn);
    const msg = el('div', 'hint');
    left.append(msg);

    const right = el('div', 'card');
    right.append(el('h3', '', '2. 预览与放置'));
    const canvas = el('canvas', 'stage') as HTMLCanvasElement;
    canvas.height = 420;
    right.append(canvas);
    const optRow = el('div', 'row');
    optRow.style.marginTop = '10px';
    const mkNum = (label: string, v: number) => {
      const f = el('label', 'field', label);
      const i = el('input') as HTMLInputElement;
      i.type = 'number'; i.value = String(v);
      f.append(i);
      return i;
    };
    const hInput = mkNum('目标字高 (mm)', Math.round(project.signH * 0.7));
    const xInput = mkNum('左上角 X (mm)', 100);
    const yInput = mkNum('左上角 Y (mm)', Math.round(project.signH * 0.15));
    const mergeSel = el('select') as HTMLSelectElement;
    mergeSel.innerHTML = '<option value="merge">合并为一根管（笔画间自动遮黑）</option><option value="split">每条子路径一根管</option>';
    const mergeF = el('label', 'field', '管路组织');
    mergeF.append(mergeSel);
    optRow.append(hInput, xInput, yInput, mergeF);
    const addBtn = el('button', 'primary', '添加为管路');
    addBtn.disabled = true;
    const info = el('span', 'hint');
    optRow.append(addBtn, info);
    right.append(optRow);
    grid.append(left, right);

    let imported: ImportedGlyph | null = null;
    let wallImg: HTMLImageElement | null = null;
    if (project.wallPhoto) {
      wallImg = new Image();
      wallImg.src = project.wallPhoto;
      wallImg.onload = () => redraw();
    }

    const ctx = canvas.getContext('2d')!;
    const redraw = () => {
      const cw = canvas.clientWidth || 500;
      canvas.width = cw * devicePixelRatio;
      canvas.height = 420 * devicePixelRatio;
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      const v = fitView(project.signW, project.signH, cw, 420);
      drawSign(ctx, project, v, wallImg, { dimOthers: '' });
      if (imported) {
        const placed = placeGlyph(imported.subpaths, imported.viewBox, +hInput.value || 600, +xInput.value || 0, +yInput.value || 0);
        ctx.strokeStyle = '#3fa9ff';
        ctx.lineWidth = 2;
        for (const sp of placed) {
          ctx.beginPath();
          sp.forEach((c, i) => {
            const x0 = v.ox + c.x0 * v.scale, y0 = v.oy + c.y0 * v.scale;
            if (i === 0) ctx.moveTo(x0, y0);
            ctx.bezierCurveTo(
              v.ox + c.x1 * v.scale, v.oy + c.y1 * v.scale,
              v.ox + c.x2 * v.scale, v.oy + c.y2 * v.scale,
              v.ox + c.x3 * v.scale, v.oy + c.y3 * v.scale,
            );
          });
          ctx.stroke();
        }
      }
    };
    [hInput, xInput, yInput].forEach(i => i.addEventListener('input', redraw));

    const doParse = (text: string) => {
      try {
        imported = importSvg(text);
        const nSeg = imported.subpaths.reduce((a, s) => a + s.length, 0);
        msg.textContent = `解析成功：${imported.subpaths.length} 条子路径，${nSeg} 段曲线。` +
          (imported.isStrokeBased ? '描边型 SVG，可直接作为单线管路。' : '填充轮廓型 SVG：建议字高合适后导入，或用「手绘路径」沿轮廓描中线。');
        addBtn.disabled = false;
        redraw();
      } catch (e) {
        imported = null;
        addBtn.disabled = true;
        msg.textContent = '解析失败：' + (e as Error).message;
      }
    };
    fileInput.onchange = () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      f.text().then(t => { ta.value = t; doParse(t); });
    };
    parseBtn.onclick = () => doParse(ta.value);

    addBtn.onclick = async () => {
      if (!imported) return;
      const placed = placeGlyph(imported.subpaths, imported.viewBox, +hInput.value || 600, +xInput.value || 0, +yInput.value || 0);
      const tubes: Tube[] = [];
      if (mergeSel.value === 'merge') {
        tubes.push(joinSubpaths('导入字形', placed));
      } else {
        placed.forEach((sp, i) => tubes.push(newTube(`导入字形 ${i + 1}`, sp)));
      }
      await addTubes(tubes);
    };
    requestAnimationFrame(redraw);
  };

  // ================= 手绘路径 =================
  const renderDrawTab = () => {
    body.innerHTML = '';
    const card = el('div', 'card');
    body.append(card);
    card.append(el('h3', '', '在招牌上直接绘制（按住拖动），逐笔生成单线路径'));
    const canvas = el('canvas', 'stage') as HTMLCanvasElement;
    canvas.height = 520;
    card.append(canvas);
    const row = el('div', 'row');
    row.style.marginTop = '10px';
    const undoBtn = el('button', '', '撤销一笔');
    const clearBtn = el('button', '', '清空');
    const mergeSel = el('select') as HTMLSelectElement;
    mergeSel.innerHTML = '<option value="merge">合并为一根管（笔画间自动遮黑）</option><option value="split">每笔一根管</option>';
    const addBtn = el('button', 'primary', '生成管路');
    const info = el('span', 'hint');
    row.append(undoBtn, clearBtn, mergeSel, addBtn, info);
    card.append(row);

    const strokes: Pt[][] = [];
    let current: Pt[] = [];
    let drawing = false;
    let wallImg: HTMLImageElement | null = null;
    if (project.wallPhoto) {
      wallImg = new Image();
      wallImg.src = project.wallPhoto;
      wallImg.onload = () => redraw();
    }
    const ctx = canvas.getContext('2d')!;
    let v: ViewTransform = fitView(project.signW, project.signH, 800, 520);

    const redraw = () => {
      const cw = canvas.clientWidth || 800;
      canvas.width = cw * devicePixelRatio;
      canvas.height = 520 * devicePixelRatio;
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      v = fitView(project.signW, project.signH, cw, 520);
      drawSign(ctx, project, v, wallImg, { dimOthers: '' });
      ctx.strokeStyle = '#3fa9ff';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      for (const st of [...strokes, current]) {
        if (st.length < 2) continue;
        ctx.beginPath();
        st.forEach((p, i) => {
          const [sx, sy] = [v.ox + p[0] * v.scale, v.oy + p[1] * v.scale];
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.stroke();
      }
      info.textContent = `已画 ${strokes.length} 笔`;
    };

    const posOf = (e: PointerEvent): Pt => {
      const r = canvas.getBoundingClientRect();
      return toWorld(v, e.clientX - r.left, e.clientY - r.top);
    };
    canvas.addEventListener('pointerdown', e => {
      drawing = true;
      current = [posOf(e)];
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!drawing) return;
      current.push(posOf(e));
      redraw();
    });
    canvas.addEventListener('pointerup', () => {
      if (!drawing) return;
      drawing = false;
      if (current.length > 1) strokes.push(current);
      current = [];
      redraw();
    });

    undoBtn.onclick = () => { strokes.pop(); redraw(); };
    clearBtn.onclick = () => { strokes.length = 0; redraw(); };
    addBtn.onclick = async () => {
      if (!strokes.length) return;
      const paths = strokes.map(st => smoothStroke(st, 1.5)).filter(p => p.length);
      if (!paths.length) return;
      const tubes: Tube[] = mergeSel.value === 'merge'
        ? [joinSubpaths('手绘字形', paths)]
        : paths.map((p, i) => newTube(`手绘 ${i + 1}`, p));
      await addTubes(tubes);
    };
    requestAnimationFrame(redraw);
  };

  tabSvg.onclick = () => { tabSvg.classList.add('active'); tabDraw.classList.remove('active'); renderSvgTab(); };
  tabDraw.onclick = () => { tabDraw.classList.add('active'); tabSvg.classList.remove('active'); renderDrawTab(); };
  renderSvgTab();
}

/** 多条子路径连成一根管，连接跳线自动记为遮黑段 */
function joinSubpaths(name: string, subs: Cubic[][]): Tube {
  const segs: Cubic[] = [];
  const isJump: boolean[] = [];
  let cursor: Pt | null = null;
  for (const sp of subs) {
    if (!sp.length) continue;
    const start: Pt = [sp[0].x0, sp[0].y0];
    if (cursor) {
      segs.push(lineToCubic(cursor, start));
      isJump.push(true);
    }
    for (const c of sp) { segs.push(c); isJump.push(false); }
    const last = sp[sp.length - 1];
    cursor = [last.x3, last.y3];
  }
  const tube = newTube(name, segs);
  const lens = segs.map(s => cubicLength(s));
  const total = lens.reduce((a, b) => a + b, 0);
  let acc = 0, runStart = -1;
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

// 供其它页使用的测量辅助
export function tubeLengthMm(t: Tube): number {
  return new TubePath(t.segs).length;
}
export { fmt };
