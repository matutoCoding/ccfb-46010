// ---------- 下料清单：展开长度、弯头数、气体颜色、电极、变压器 ----------
import { getCurrent, el, fmt } from '../store';
import { buildCutList, assignTransformers } from '../electro';
import { TubePath } from '../geom/path';

export function renderCutlist(root: HTMLElement): void {
  const project = getCurrent();
  if (!project) return;
  const page = el('div', 'page');
  root.append(page);

  const head = el('div', 'row');
  head.append(el('h2', '', `下料清单 · ${project.name}`));
  const csvBtn = el('button', '', '导出 CSV');
  head.append(csvBtn);
  page.append(head);

  const rows = buildCutList(project);
  const groups = assignTransformers(project);

  if (!rows.length) {
    page.append(el('div', 'card empty', '还没有管路，请先在「字形导入」中添加'));
    return;
  }

  const card = el('div', 'card');
  const table = el('table', 'list');
  table.innerHTML = `<thead><tr>
    <th>管路</th><th class="num">段号</th><th class="num">管径 mm</th>
    <th>气体 / 颜色</th><th class="num">展开长度 mm</th>
    <th class="num">弯头数</th><th class="num">电极</th><th class="num">变压器</th>
  </tr></thead>`;
  const tbody = el('tbody');
  let totalLen = 0, totalBends = 0, totalElec = 0;
  for (const r of rows) {
    totalLen += r.length;
    totalBends += r.bends;
    totalElec += r.electrodes;
    const tr = el('tr');
    tr.append(el('td', '', r.tubeName));
    tr.append(el('td', 'num', `${r.piece}`));
    tr.append(el('td', 'num', fmt(r.diameter, 0)));
    tr.append(el('td', '', r.gasLabel));
    const lenTd = el('td', 'num', fmt(r.length, 2));
    lenTd.style.fontWeight = '600';
    tr.append(lenTd);
    tr.append(el('td', 'num', String(r.bends)));
    tr.append(el('td', 'num', String(r.electrodes)));
    tr.append(el('td', 'num', `#${r.transformer}`));
    tbody.append(tr);
  }
  table.append(tbody);
  const tfoot = el('tfoot');
  const ftr = el('tr');
  ftr.style.fontWeight = '700';
  ftr.append(el('td', '', '合计'));
  ftr.append(el('td', 'num', `${rows.length} 段`));
  ftr.append(el('td'));
  ftr.append(el('td'));
  ftr.append(el('td', 'num', `${fmt(totalLen, 2)} mm（${fmt(totalLen / 1000, 3)} m）`));
  ftr.append(el('td', 'num', String(totalBends)));
  ftr.append(el('td', 'num', String(totalElec)));
  ftr.append(el('td', 'num', `${groups.length} 台`));
  tfoot.append(ftr);
  table.append(tfoot);
  card.append(table);
  page.append(card);

  // 长度校验信息
  const checkCard = el('div', 'card');
  checkCard.append(el('h3', '', '展开长度校验'));
  const kv = el('dl', 'kv');
  for (const t of project.tubes) {
    const L = new TubePath(t.segs).length;
    kv.append(el('dt', '', t.name), el('dd', '', `${fmt(L, 3)} mm（自适应 Gauss-Legendre 积分，容差 1e-4 mm）`));
  }
  checkCard.append(kv);
  page.append(checkCard);

  csvBtn.onclick = () => {
    const head = '管路,段号,管径mm,气体颜色,展开长度mm,弯头数,电极数,变压器\n';
    const body = rows.map(r =>
      [r.tubeName, r.piece, r.diameter, r.gasLabel, r.length.toFixed(2), r.bends, r.electrodes, r.transformer].join(','),
    ).join('\n');
    const total = `\n合计,,,,${totalLen.toFixed(2)},${totalBends},${totalElec},${groups.length}台`;
    const blob = new Blob(['﻿' + head + body + total], { type: 'text/csv;charset=utf-8' });
    const a = el('a') as HTMLAnchorElement;
    a.href = URL.createObjectURL(blob);
    a.download = `${project.name}-下料清单.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
}
