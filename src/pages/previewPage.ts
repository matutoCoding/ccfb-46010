// ---------- 夜景预览：WebGL2 辉光 + 动画编排 ----------
import { getCurrent, saveCurrent, el } from '../store';
import { PreviewEngine } from '../render/preview';
import type { AnimMode } from '../types';

export function renderPreview(root: HTMLElement): (() => void) | void {
  const project = getCurrent();
  if (!project) return;
  const page = el('div', 'page wide');
  root.append(page);

  const head = el('div', 'row');
  head.append(el('h2', '', '夜景预览'));
  page.append(head);

  const grid = el('div', 'grid');
  grid.style.gridTemplateColumns = '1fr 300px';
  page.append(grid);

  const wrap = el('div', 'preview-wrap');
  const canvas = el('canvas', 'stage') as HTMLCanvasElement;
  canvas.style.height = '62vh';
  wrap.append(canvas);
  const fpsBadge = el('div', 'fps', '— fps');
  wrap.append(fpsBadge);
  grid.append(wrap);

  const side = el('div');
  grid.append(side);

  let engine: PreviewEngine | null = null;
  try {
    engine = new PreviewEngine(canvas, project);
  } catch (e) {
    wrap.append(el('div', 'empty', String((e as Error).message)));
    return;
  }
  engine.params.reflectivity = project.reflectivity;
  engine.onFps = fps => {
    fpsBadge.textContent = `${fps.toFixed(0)} fps`;
    fpsBadge.style.color = fps >= 55 ? 'var(--ok)' : fps >= 30 ? 'var(--warn)' : '#ff6a5a';
  };
  engine.start();

  // ---------- 控制面板 ----------
  const viewCard = el('div', 'card');
  viewCard.append(el('h3', '', '画面'));
  const mkSlider = (label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void) => {
    const f = el('label', 'field', label);
    const i = el('input') as HTMLInputElement;
    i.type = 'range'; i.min = String(min); i.max = String(max); i.step = String(step);
    i.value = String(get());
    i.oninput = () => set(+i.value);
    f.append(i);
    return f;
  };
  viewCard.append(
    mkSlider('曝光', 0.2, 3, 0.05, () => engine!.params.exposure, v => engine!.params.exposure = v),
    mkSlider('辉光强度', 0, 2.5, 0.05, () => engine!.params.bloomStrength, v => engine!.params.bloomStrength = v),
    mkSlider('色温 (K)', 2200, 9000, 100, () => engine!.params.cct, v => engine!.params.cct = v),
    mkSlider('墙面反光', 0, 1, 0.02, () => engine!.params.reflectivity, v => {
      engine!.params.reflectivity = v;
      project.reflectivity = v;
      void saveCurrent();
    }),
    mkSlider('环境光', 0.01, 0.3, 0.005, () => engine!.params.ambient, v => engine!.params.ambient = v),
  );
  side.append(viewCard);

  const animCard = el('div', 'card');
  animCard.append(el('h3', '', '开灯动画'));
  const playRow = el('div', 'row');
  const playBtn = el('button', '', '⏸ 暂停');
  playBtn.onclick = () => {
    engine!.params.playing = !engine!.params.playing;
    playBtn.textContent = engine!.params.playing ? '⏸ 暂停' : '▶ 播放';
  };
  const restartBtn = el('button', '', '↺ 重新点亮');
  playRow.append(playBtn, restartBtn);
  animCard.append(playRow);
  animCard.append(el('h3', '', '各管动画模式'));
  const MODES: { id: AnimMode; label: string }[] = [
    { id: 'steady', label: '常亮' },
    { id: 'flicker', label: '闪烁' },
    { id: 'sequence', label: '逐段点亮' },
    { id: 'breathe', label: '呼吸' },
  ];
  for (const t of project.tubes) {
    const row = el('div', 'row');
    row.style.marginBottom = '6px';
    row.append(el('span', 'hint', t.name));
    const sel = el('select') as HTMLSelectElement;
    for (const m of MODES) {
      const o = el('option', '', m.label) as HTMLOptionElement;
      o.value = m.id;
      if (t.anim.mode === m.id) o.selected = true;
      sel.append(o);
    }
    sel.onchange = () => {
      t.anim.mode = sel.value as AnimMode;
      void saveCurrent();
    };
    row.append(sel);
    animCard.append(row);
  }
  side.append(animCard);

  const hintCard = el('div', 'card');
  hintCard.append(el('div', 'hint',
    '管子之间通过辉光链互相照亮；墙面反光来自灯管的模糊 mip。改管路后回到本页会自动重建网格。'));
  side.append(hintCard);

  // 重新点亮：把时间清零
  restartBtn.onclick = () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (engine as any).simTime = 0;
  };

  const onResize = () => engine.resize();
  window.addEventListener('resize', onResize);

  return () => {
    window.removeEventListener('resize', onResize);
    engine!.dispose();
  };
}
