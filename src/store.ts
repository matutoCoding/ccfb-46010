// ---------- 会话内当前项目 + 常用 DOM 工具 ----------
import type { Project } from './types';
import { dbGet, dbPut } from './db';

let current: Project | null = null;
const LAST_KEY = 'neon-studio:last-project';

export function setCurrent(p: Project | null) {
  current = p;
  if (p) localStorage.setItem(LAST_KEY, p.id);
}

export function getCurrent(): Project | null {
  return current;
}

export async function loadCurrent(id: string): Promise<Project | null> {
  const p = await dbGet(id);
  setCurrent(p ?? null);
  return p ?? null;
}

export async function loadLast(): Promise<Project | null> {
  const id = localStorage.getItem(LAST_KEY);
  if (!id) return null;
  return loadCurrent(id);
}

export async function saveCurrent(): Promise<void> {
  if (current) await dbPut(current);
}

// ---------- DOM ----------

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, cls?: string, text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function fmt(n: number, digits = 1): string {
  return n.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** 文件 → dataURL */
export function fileToDataURL(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}
