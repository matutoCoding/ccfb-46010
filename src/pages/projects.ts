// ---------- 招牌项目：尺寸、墙面、底图照片 ----------
import { newProject, type Project } from '../types';
import { dbList, dbPut, dbDelete } from '../db';
import { setCurrent, el, fmt, fileToDataURL } from '../store';

export function renderProjects(root: HTMLElement): void {
  const page = el('div', 'page');
  root.append(page);

  const head = el('div', 'row');
  head.append(el('h2', '', '招牌项目'));
  const newBtn = el('button', 'primary', '＋ 新建项目');
  head.append(newBtn);
  page.append(head);

  const listCard = el('div', 'card');
  page.append(listCard);

  // 新建表单
  const formCard = el('div', 'card');
  formCard.style.display = 'none';
  page.append(formCard);

  const buildForm = (p: Project, isNew: boolean, onDone: () => void) => {
    formCard.innerHTML = '';
    formCard.style.display = '';
    formCard.append(el('h3', '', isNew ? '新建招牌项目' : '项目设置'));
    const grid = el('div', 'grid cols2');
    const mk = (label: string, input: HTMLElement) => {
      const f = el('label', 'field', label);
      f.append(input);
      return f;
    };
    const name = el('input') as HTMLInputElement;
    name.type = 'text'; name.value = p.name;
    const signW = num(p.signW), signH = num(p.signH);
    const wallW = num(p.wallW), wallH = num(p.wallH);
    const refl = num(p.reflectivity);
    refl.step = '0.05'; refl.min = '0'; refl.max = '1';
    const color = el('input') as HTMLInputElement;
    color.type = 'color'; color.value = p.wallColor;
    const minR = num(p.minBendRadius), maxLen = num(p.maxTubeLen), cap = num(p.transformerCapacity);
    function num(v: number): HTMLInputElement {
      const i = el('input') as HTMLInputElement;
      i.type = 'number'; i.value = String(v);
      return i;
    }
    grid.append(
      mk('项目名称', name),
      mk('招牌宽 (mm)', signW),
      mk('招牌高 (mm)', signH),
      mk('墙面宽 (mm)', wallW),
      mk('墙面高 (mm)', wallH),
      mk('墙面反光率 0–1', refl),
      mk('墙面颜色', color),
      mk('最小弯曲半径 (mm)', minR),
      mk('单管最大展开长 (mm)', maxLen),
      mk('变压器容量 (mm 管长)', cap),
    );
    formCard.append(grid);

    // 墙面照片
    const photoRow = el('div', 'row');
    photoRow.style.marginTop = '12px';
    const fileBtn = el('button', '', p.wallPhoto ? '更换墙面照片' : '上传墙面照片（作底图）');
    const fileInput = el('input') as HTMLInputElement;
    fileInput.type = 'file'; fileInput.accept = 'image/*'; fileInput.style.display = 'none';
    fileBtn.onclick = () => fileInput.click();
    fileInput.onchange = async () => {
      const f = fileInput.files?.[0];
      if (f) p.wallPhoto = await fileToDataURL(f);
      photoHint.textContent = f ? `已选择：${f.name}` : '';
    };
    const clearBtn = el('button', 'small', '移除照片');
    clearBtn.onclick = () => { p.wallPhoto = null; photoHint.textContent = '已移除照片'; };
    const photoHint = el('span', 'hint', p.wallPhoto ? '已有照片' : '无照片时使用程序化砖墙');
    photoRow.append(fileBtn, clearBtn, photoHint, fileInput);
    formCard.append(photoRow);

    const btns = el('div', 'row');
    btns.style.marginTop = '14px';
    const save = el('button', 'primary', isNew ? '创建' : '保存');
    save.onclick = async () => {
      p.name = name.value.trim() || p.name;
      p.signW = +signW.value || p.signW;
      p.signH = +signH.value || p.signH;
      p.wallW = +wallW.value || p.wallW;
      p.wallH = +wallH.value || p.wallH;
      p.reflectivity = Math.max(0, Math.min(1, +refl.value || 0));
      p.wallColor = color.value;
      p.minBendRadius = +minR.value || p.minBendRadius;
      p.maxTubeLen = +maxLen.value || p.maxTubeLen;
      p.transformerCapacity = +cap.value || p.transformerCapacity;
      await dbPut(p);
      setCurrent(p);
      onDone();
      route_refresh();
    };
    const cancel = el('button', '', '取消');
    cancel.onclick = () => { formCard.style.display = 'none'; };
    btns.append(save, cancel);
    formCard.append(btns);
  };

  const route_refresh = () => {
    listCard.innerHTML = '';
    void dbList().then(list => {
      if (!list.length) {
        listCard.append(el('div', 'empty', '还没有项目，点击「新建项目」开始'));
        return;
      }
      const table = el('table', 'list');
      table.innerHTML = `<thead><tr>
        <th>名称</th><th class="num">招牌尺寸</th><th class="num">墙面</th>
        <th class="num">管数</th><th class="num">更新时间</th><th></th></tr></thead>`;
      const tbody = el('tbody');
      for (const p of list.sort((a, b) => b.updatedAt - a.updatedAt)) {
        const tr = el('tr');
        tr.append(el('td', '', p.name));
        tr.append(el('td', 'num', `${fmt(p.signW, 0)} × ${fmt(p.signH, 0)} mm`));
        tr.append(el('td', 'num', `${fmt(p.wallW, 0)} × ${fmt(p.wallH, 0)} mm${p.wallPhoto ? ' 📷' : ''}`));
        tr.append(el('td', 'num', String(p.tubes.length)));
        tr.append(el('td', 'num', new Date(p.updatedAt).toLocaleString('zh-CN')));
        const ops = el('td');
        const open = el('button', 'small primary', '打开');
        open.onclick = async () => { setCurrent(p); location.hash = '#/path'; };
        const edit = el('button', 'small', '设置');
        edit.onclick = () => buildForm(p, false, () => {});
        const del = el('button', 'small danger', '删除');
        del.onclick = async () => {
          if (confirm(`删除项目「${p.name}」？`)) { await dbDelete(p.id); route_refresh(); }
        };
        ops.append(open, ' ', edit, ' ', del);
        tr.append(ops);
        tbody.append(tr);
      }
      table.append(tbody);
      listCard.append(table);
    });
  };

  newBtn.onclick = () => buildForm(newProject('未命名招牌'), true, () => {});
  route_refresh();
}
