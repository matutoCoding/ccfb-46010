import './style.css';
import { seedIfEmpty } from './seed';
import { getCurrent, loadLast, el } from './store';
import { renderProjects } from './pages/projects';
import { renderGlyphs } from './pages/glyphs';
import { renderPathEditor } from './pages/pathEditor';
import { renderElectrodes } from './pages/electrodes';
import { renderPreview } from './pages/previewPage';
import { renderCutlist } from './pages/cutlist';

type PageFn = (root: HTMLElement, param: string | null) => void | (() => void);

const ROUTES: { path: string; label: string; fn: PageFn; needProject: boolean }[] = [
  { path: 'projects', label: '招牌项目', fn: renderProjects, needProject: false },
  { path: 'glyphs', label: '字形导入', fn: renderGlyphs, needProject: true },
  { path: 'path', label: '弯管路径', fn: renderPathEditor, needProject: true },
  { path: 'electrodes', label: '电极分段', fn: renderElectrodes, needProject: true },
  { path: 'preview', label: '夜景预览', fn: renderPreview, needProject: true },
  { path: 'cutlist', label: '下料清单', fn: renderCutlist, needProject: true },
];

let cleanup: (() => void) | null = null;

function parseHash(): { page: string; param: string | null } {
  const h = location.hash.replace(/^#\/?/, '');
  const [page, param] = h.split('/');
  return { page: page || 'projects', param: param || null };
}

async function route() {
  const app = document.getElementById('app')!;
  if (cleanup) { cleanup(); cleanup = null; }
  let { page, param } = parseHash();
  let r = ROUTES.find(x => x.path === page) ?? ROUTES[0];

  if (r.needProject && !getCurrent()) {
    await loadLast();
    if (!getCurrent()) r = ROUTES[0];
  }
  if (r.needProject && param && (!getCurrent() || getCurrent()!.id !== param)) {
    await loadLast();
  }

  app.innerHTML = '';
  const header = el('header', 'topbar');
  header.append(el('span', 'logo', '霓虹弯管设计台'));
  for (const rt of ROUTES) {
    const a = el('a', rt.path === r.path ? 'active' : '', rt.label) as HTMLAnchorElement;
    a.href = `#/${rt.path}`;
    header.append(a);
  }
  const cur = getCurrent();
  header.append(el('span', 'proj-name', cur ? `当前项目：${cur.name}` : '未选择项目'));
  app.append(header);

  const main = el('main');
  app.append(main);
  const result = r.fn(main, param);
  if (typeof result === 'function') cleanup = result;
}

window.addEventListener('hashchange', route);

seedIfEmpty().then(route).catch(err => {
  document.getElementById('app')!.textContent = '初始化失败：' + err;
});
