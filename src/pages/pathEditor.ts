// ---------- 弯管路径：弯曲半径校验标红、遮黑段拖拽、字距微调 ----------
import type { Tube } from '../types';
import { getCurrent, saveCurrent, el, fmt } from '../store';
import { TubePath, findViolations } from '../geom/path';
import { drawSign, fitView, toScreen, toWorld, type ViewTransform } from './draw2d';

export function renderPathEditor(root: HTMLElement): void {
  const project = getCurrent();
  if (!project) return;
  const page = el('div', 'page wide');
  root.append(page);

  const grid = el('div', 'grid');
  grid.style.gridTemplateColumns = '300px 1fr';
  page.append(grid);

  // ---------- 左栏 ----------
  const side = el('div');
  grid.append(side);

  const tubeCard = el('div', 'card');
  tubeCard.append(el('h3', '', '管路'));
  side.append(tubeCard);

  const ruleCard = el('div', 'card');
  side.append(ruleCard);

  const infoCard = el('div', 'card');
  side.append(infoCard);

  // ---------- 画布 ----------
  const stageCard = el('div', 'card');
  const canvas = el('canvas', 'stage') as HTMLCanvasElement;
  canvas.height = 560;
  stageCard.append(canvas);
  const hint = el('div', 'hint', '拖动管体调整字距位置 · 拖动遮黑边缘圆点调整遮黑范围 · 「添加遮黑」后在路径上点一下');
  stageCard.append(hint);
  grid.append(stageCard);

  const ctx = canvas.getContext('2d')!;
  let v: ViewTransform = fitView(project.signW, project.signH, 800, 560);
  let selectedId: string | null = project.tubes[0]?.id ?? null;
  let addBlackoutArmed = false;
  let wallImg: HTMLImageElement | null = null;
  if (project.wallPhoto) {
    wallImg = new Image();
    wallImg.src = project.wallPhoto;
    wallImg.onload = () => redraw();
  }

  const selected = (): Tube | null => project.tubes.find(t => t.id === selectedId) ?? null;

  interface Drag {
    kind: 'edge' | 'tube';
    bo?: { a: number; b: number };
    edge?: 'a' | 'b';
    startX?: number; startY?: number;
    origOX?: number; origOY?: number;
  }
  let drag: Drag | null = null;
  let saveTimer = 0;
  const scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => void saveCurrent(), 400);
  };

  // ---------- 左侧 UI ----------
  const rebuildSide = () => {
    tubeCard.innerHTML = '';
    tubeCard.append(el('h3', '', '管路'));
    if (!project.tubes.length) {
      tubeCard.append(el('div', 'hint', '还没有管路，先去「字形导入」添加'));
    }
    for (const t of project.tubes) {
      const row = el('div', 'row');
      row.style.justifyContent = 'space-between';
      row.style.marginBottom = '6px';
      const btn = el('button', t.id === selectedId ? 'primary' : '', t.name) as HTMLButtonElement;
      btn.style.flex = '1';
      btn.style.textAlign = 'left';
      btn.onclick = () => { selectedId = t.id; rebuildSide(); redraw(); };
      const del = el('button', 'small danger', '删');
      del.onclick = async () => {
        if (!confirm(`删除管路「${t.name}」？`)) return;
        project.tubes = project.tubes.filter(x => x.id !== t.id);
        if (selectedId === t.id) selectedId = project.tubes[0]?.id ?? null;
        await saveCurrent();
        rebuildSide(); redraw();
      };
      row.append(btn, del);
      tubeCard.append(row);
    }

    ruleCard.innerHTML = '';
    ruleCard.append(el('h3', '', '弯曲规则'));
    const rRow = el('div', 'row');
    const rLabel = el('label', 'field', '最小弯曲半径 (mm)');
    const rInput = el('input') as HTMLInputElement;
    rInput.type = 'number'; rInput.value = String(project.minBendRadius);
    rInput.onchange = async () => {
      project.minBendRadius = +rInput.value || project.minBendRadius;
      await saveCurrent();
      rebuildSide(); redraw();
    };
    rLabel.append(rInput);
    rRow.append(rLabel);
    ruleCard.append(rRow);

    infoCard.innerHTML = '';
    infoCard.append(el('h3', '', '选中管路'));
    const t = selected();
    if (!t) {
      infoCard.append(el('div', 'hint', '未选中'));
      return;
    }
    const path = new TubePath(t.segs);
    const viols = findViolations(path, project.minBendRadius);
    const kv = el('dl', 'kv');
    kv.append(el('dt', '', '展开长度'), el('dd', '', `${fmt(path.length, 2)} mm`));
    kv.append(el('dt', '', '管径'), el('dd', '', `${fmt(t.diameter, 0)} mm`));
    const vdd = el('dd');
    vdd.append(viols.length
      ? el('span', 'badge red', `${viols.length} 处过急（最小 R=${fmt(Math.min(...viols.map(x => x.minRadius)), 1)}）`)
      : el('span', 'badge green', '全部合格'));
    kv.append(el('dt', '', '弯曲校验'), vdd);
    infoCard.append(kv);

    // 字距微调
    infoCard.append(el('h3', '', '位置 / 字距微调 (mm)'));
    const posRow = el('div', 'row');
    const mkNudge = (label: string, dx: number, dy: number) => {
      const b = el('button', 'small', label);
      b.onclick = () => {
        t.offsetX += dx; t.offsetY += dy;
        scheduleSave(); rebuildSide(); redraw();
      };
      return b;
    };
    posRow.append(
      mkNudge('← 10', -10, 0), mkNudge('← 1', -1, 0),
      mkNudge('1 →', 1, 0), mkNudge('10 →', 10, 0),
      mkNudge('↑', 0, -5), mkNudge('↓', 0, 5),
    );
    infoCard.append(posRow);
    const posInfo = el('div', 'hint', `当前偏移 X ${fmt(t.offsetX, 0)} / Y ${fmt(t.offsetY, 0)} mm（画布上直接拖动管体也可以）`);
    infoCard.append(posInfo);

    // 遮黑段列表
    const boHead = el('div', 'row');
    boHead.style.justifyContent = 'space-between';
    boHead.append(el('h3', '', `遮黑段（${t.blackouts.length}）`));
    const addBo = el('button', 'small' + (addBlackoutArmed ? ' primary' : ''), addBlackoutArmed ? '在路径上点击…' : '＋ 添加遮黑');
    addBo.onclick = () => { addBlackoutArmed = !addBlackoutArmed; rebuildSide(); };
    boHead.append(addBo);
    infoCard.append(boHead);
    const L = path.length;
    t.blackouts.forEach((bo, i) => {
      const row = el('div', 'row');
      row.style.marginBottom = '4px';
      row.append(el('span', 'hint', `#${i + 1}　${fmt(bo.a * L, 0)} – ${fmt(bo.b * L, 0)} mm（长 ${fmt((bo.b - bo.a) * L, 0)}）`));
      const del = el('button', 'small danger', '删');
      del.onclick = async () => {
        t.blackouts.splice(i, 1);
        await saveCurrent();
        rebuildSide(); redraw();
      };
      row.append(del);
      infoCard.append(row);
    });
  };

  // ---------- 画布 ----------
  const redraw = () => {
    const cw = canvas.clientWidth || 800;
    canvas.width = cw * devicePixelRatio;
    canvas.height = 560 * devicePixelRatio;
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    v = fitView(project.signW, project.signH, cw, 560);
    drawSign(ctx, project, v, wallImg, {
      violationsOf: t => findViolations(new TubePath(t.segs), project.minBendRadius),
      showBlackouts: true,
      dimOthers: selectedId,
    });
    // 选中管的遮黑手柄
    const t = selected();
    if (t) {
      const path = new TubePath(t.segs);
      const L = path.length;
      for (const bo of t.blackouts) {
        for (const f of [bo.a, bo.b]) {
          const [x, y] = path.pointAt(f * L);
          const [sx, sy] = toScreen(v, x + t.offsetX, y + t.offsetY);
          ctx.beginPath();
          ctx.arc(sx, sy, 7, 0, Math.PI * 2);
          ctx.fillStyle = '#ffb02e';
          ctx.fill();
          ctx.strokeStyle = '#0d0f14';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    }
  };

  const worldPos = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return toWorld(v, e.clientX - r.left, e.clientY - r.top);
  };

  canvas.addEventListener('pointerdown', e => {
    const t = selected();
    if (!t) return;
    const [wx, wy] = worldPos(e);
    const path = new TubePath(t.segs);
    const L = path.length;
    // 1) 遮黑手柄命中
    for (const bo of t.blackouts) {
      for (const edge of ['a', 'b'] as const) {
        const [x, y] = path.pointAt(bo[edge] * L);
        const [sx, sy] = toScreen(v, x + t.offsetX, y + t.offsetY);
        const r = canvas.getBoundingClientRect();
        if (Math.hypot(e.clientX - r.left - sx, e.clientY - r.top - sy) < 12) {
          drag = { kind: 'edge', bo, edge };
          canvas.setPointerCapture(e.pointerId);
          return;
        }
      }
    }
    // 2) 添加遮黑模式
    if (addBlackoutArmed) {
      const s = path.nearestS(wx - t.offsetX, wy - t.offsetY);
      const half = 30 / L;
      const f = s / L;
      t.blackouts.push({ a: Math.max(0, f - half), b: Math.min(1, f + half) });
      addBlackoutArmed = false;
      scheduleSave();
      rebuildSide(); redraw();
      return;
    }
    // 3) 靠近管体 → 拖动整管（字距）
    const s = path.nearestS(wx - t.offsetX, wy - t.offsetY);
    const [px, py] = path.pointAt(s);
    if (Math.hypot(px + t.offsetX - wx, py + t.offsetY - wy) * v.scale < 14) {
      drag = { kind: 'tube', startX: wx, startY: wy, origOX: t.offsetX, origOY: t.offsetY };
      canvas.setPointerCapture(e.pointerId);
    }
  });

  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const t = selected();
    if (!t) return;
    const [wx, wy] = worldPos(e);
    const path = new TubePath(t.segs);
    const L = path.length;
    if (drag.kind === 'edge' && drag.bo && drag.edge) {
      const s = path.nearestS(wx - t.offsetX, wy - t.offsetY);
      drag.bo[drag.edge] = Math.max(0, Math.min(1, s / L));
      if (drag.bo.a > drag.bo.b) {
        // 拖过另一端就交换，避免负区间
        const tmp = drag.bo.a; drag.bo.a = drag.bo.b; drag.bo.b = tmp;
        drag.edge = drag.edge === 'a' ? 'b' : 'a';
      }
      redraw();
    } else if (drag.kind === 'tube') {
      t.offsetX = (drag.origOX ?? 0) + (wx - (drag.startX ?? 0));
      t.offsetY = (drag.origOY ?? 0) + (wy - (drag.startY ?? 0));
      redraw();
    }
  });

  canvas.addEventListener('pointerup', () => {
    if (drag) {
      drag = null;
      scheduleSave();
      rebuildSide();
      redraw();
    }
  });

  rebuildSide();
  requestAnimationFrame(redraw);
}
