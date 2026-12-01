// ---------- 电极与分段：超长自动拆段、电极统计、变压器分组 ----------
import { getCurrent, saveCurrent, el, fmt } from '../store';
import { computePieces, autoSplit, assignTransformers, electrodeCount } from '../electro';
import { drawSign, fitView, type ViewTransform } from './draw2d';
import { TubePath } from '../geom/path';

export function renderElectrodes(root: HTMLElement): void {
  const project = getCurrent();
  if (!project) return;
  const page = el('div', 'page wide');
  root.append(page);
  page.append(el('h2', '', '电极与分段'));

  const grid = el('div', 'grid');
  grid.style.gridTemplateColumns = '1fr 360px';
  page.append(grid);

  // 左：画布（显示拆段点）
  const stageCard = el('div', 'card');
  const canvas = el('canvas', 'stage') as HTMLCanvasElement;
  canvas.height = 480;
  stageCard.append(canvas);
  stageCard.append(el('div', 'hint', '橙色圆点 = 拆段位置（电极对所在），每段两端各一支电极'));
  grid.append(stageCard);

  // 右：规则与统计
  const side = el('div');
  grid.append(side);

  const ruleCard = el('div', 'card');
  ruleCard.append(el('h3', '', '拆段规则'));
  const row1 = el('div', 'row');
  const maxLenF = el('label', 'field', '单管最大展开长 (mm)');
  const maxLen = el('input') as HTMLInputElement;
  maxLen.type = 'number'; maxLen.value = String(project.maxTubeLen);
  maxLenF.append(maxLen);
  const capF = el('label', 'field', '变压器容量 (mm 管长)');
  const cap = el('input') as HTMLInputElement;
  cap.type = 'number'; cap.value = String(project.transformerCapacity);
  capF.append(cap);
  row1.append(maxLenF, capF);
  ruleCard.append(row1);
  const autoBtn = el('button', 'primary', '全部自动拆段（超长管）');
  autoBtn.style.marginTop = '10px';
  ruleCard.append(autoBtn);
  ruleCard.append(el('div', 'hint', '优先在遮黑跳线内下刀，其次选接近直线的位置，避开弯头。'));
  side.append(ruleCard);

  const statCard = el('div', 'card');
  side.append(statCard);

  const trafoCard = el('div', 'card');
  side.append(trafoCard);

  const ctx = canvas.getContext('2d')!;
  let v: ViewTransform = fitView(project.signW, project.signH, 800, 480);
  let wallImg: HTMLImageElement | null = null;
  if (project.wallPhoto) {
    wallImg = new Image();
    wallImg.src = project.wallPhoto;
    wallImg.onload = () => redraw();
  }

  const redraw = () => {
    const cw = canvas.clientWidth || 800;
    canvas.width = cw * devicePixelRatio;
    canvas.height = 480 * devicePixelRatio;
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    v = fitView(project.signW, project.signH, cw, 480);
    drawSign(ctx, project, v, wallImg, { showSplits: true, showBlackouts: true });
  };

  const rebuildStats = () => {
    statCard.innerHTML = '';
    statCard.append(el('h3', '', '分段与电极'));
    const table = el('table', 'list');
    table.innerHTML = `<thead><tr><th>管路</th><th class="num">展开长 mm</th><th class="num">段数</th><th class="num">电极</th><th class="num">状态</th></tr></thead>`;
    const tbody = el('tbody');
    let totalElec = 0;
    for (const t of project.tubes) {
      const pieces = computePieces(t);
      const L = new TubePath(t.segs).length;
      const over = pieces.some(p => p.length > project.maxTubeLen);
      totalElec += electrodeCount(pieces);
      const tr = el('tr');
      tr.append(el('td', '', t.name));
      tr.append(el('td', 'num', fmt(L, 1)));
      tr.append(el('td', 'num', String(pieces.length)));
      tr.append(el('td', 'num', String(electrodeCount(pieces))));
      const st = el('td');
      st.append(over ? el('span', 'badge red', '超长') : el('span', 'badge green', '合格'));
      tr.append(st);
      tbody.append(tr);
    }
    table.append(tbody);
    statCard.append(table);
    statCard.append(el('div', 'hint', `电极合计 ${totalElec} 支（每段 2 支）`));

    // 变压器分组
    trafoCard.innerHTML = '';
    trafoCard.append(el('h3', '', '变压器分配'));
    const groups = assignTransformers(project);
    if (!groups.length) {
      trafoCard.append(el('div', 'hint', '暂无管路'));
      return;
    }
    const t2 = el('table', 'list');
    t2.innerHTML = `<thead><tr><th>变压器</th><th class="num">带载段数</th><th class="num">负载 mm</th><th class="num">利用率</th></tr></thead>`;
    const tb2 = el('tbody');
    for (const g of groups) {
      const tr = el('tr');
      tr.append(el('td', '', `#${g.index}`));
      tr.append(el('td', 'num', String(g.pieces.length)));
      tr.append(el('td', 'num', fmt(g.totalLen, 0)));
      const util = g.totalLen / project.transformerCapacity;
      const td = el('td', 'num', `${fmt(util * 100, 0)}%`);
      if (util > 0.9) td.style.color = 'var(--warn)';
      tr.append(td);
      tb2.append(tr);
    }
    t2.append(tb2);
    trafoCard.append(t2);
    trafoCard.append(el('div', 'hint', `共 ${groups.length} 台变压器`));
  };

  const applyRules = async () => {
    project.maxTubeLen = +maxLen.value || project.maxTubeLen;
    project.transformerCapacity = +cap.value || project.transformerCapacity;
    await saveCurrent();
    rebuildStats();
    redraw();
  };
  maxLen.onchange = applyRules;
  cap.onchange = applyRules;

  autoBtn.onclick = async () => {
    for (const t of project.tubes) {
      t.splits = autoSplit(t, project.maxTubeLen);
    }
    await saveCurrent();
    rebuildStats();
    redraw();
  };

  rebuildStats();
  requestAnimationFrame(redraw);
}
