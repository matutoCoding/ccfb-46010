// ---------- 灯管网格：沿弧长采样生成三角带，含遮黑/分段/电极暗端属性 ----------
import type { Tube } from '../types';
import { TubePath } from '../geom/path';

export const TUBE_VERT = `#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in float aSide;
layout(location=2) in float aLit;
layout(location=3) in float aSeg;
uniform vec2 uScale;
uniform vec2 uOffset;
uniform float uSegBright[32];
out vec2 vWorld;
out float vSide;
out float vLit;
void main() {
  vWorld = aPos;
  vSide = aSide;
  vLit = aLit * uSegBright[int(aSeg + 0.5)];
  gl_Position = vec4(aPos * uScale + uOffset, 0.0, 1.0);
}`;

export const TUBE_FRAG = `#version 300 es
precision highp float;
in vec2 vWorld;
in float vSide;
in float vLit;
uniform vec3 uColor;
uniform float uIntensity;
uniform sampler2D uGlow;
uniform vec2 uGlowScale;
uniform vec2 uGlowOffset;
uniform float uNeighbor;
out vec4 frag;
void main() {
  float across = cos(vSide * 1.5707963);
  float core = pow(max(across, 0.0), 0.55);
  vec3 neighbor = texture(uGlow, vWorld * uGlowScale + uGlowOffset).rgb;
  // 未点亮处是暗玻璃，只被旁边的管微微照亮
  vec3 glass = uColor * 0.012 + neighbor * uNeighbor;
  vec3 c = glass + uColor * core * vLit * uIntensity;
  frag = vec4(c, 1.0);
}`;

export interface TubeMesh {
  vbo: WebGLBuffer;
  vao: WebGLVertexArrayObject;
  count: number;
  segCount: number; // 分段数
}

const BLACKOUT_DIM = 0.04;   // 遮黑处剩余微光
const FEATHER = 5;           // 遮黑边缘过渡 mm
const ELEC_LEN = 14;         // 电极暗端长度 mm
const ELEC_DIM = 0.35;

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** 生成一根管的三角形网格（交错顶点：x, y, side, lit, seg） */
export function buildTubeMesh(
  gl: WebGL2RenderingContext, tube: Tube, vao: WebGLVertexArrayObject | null,
): TubeMesh {
  const path = new TubePath(tube.segs);
  const L = path.length;
  const step = Math.max(1.2, tube.diameter / 8);
  const samples = path.sample(step);
  const r = tube.diameter / 2;
  const splits = tube.splits.slice().sort((a, b) => a - b);

  const litAt = (s: number): number => {
    let lit = 1;
    for (const bo of tube.blackouts) {
      const a = bo.a * L, b = bo.b * L;
      if (s > a - FEATHER && s < b + FEATHER) {
        const edge = Math.min(
          smoothstep(a - FEATHER, a + FEATHER, s),
          1 - smoothstep(b - FEATHER, b + FEATHER, s),
        );
        lit = Math.min(lit, 1 - (1 - BLACKOUT_DIM) * Math.max(0, edge));
      }
    }
    // 电极暗端
    let prev = 0;
    for (const sp of [...splits, 1]) {
      const end = sp * L;
      if (s <= end) {
        const dEnd = Math.min(s - prev, end - s);
        lit *= ELEC_DIM + (1 - ELEC_DIM) * smoothstep(0, ELEC_LEN, Math.max(0, dEnd));
        break;
      }
      prev = end;
    }
    return lit;
  };

  const segAt = (s: number): number => {
    const f = s / L;
    let k = 0;
    while (k < splits.length && f > splits[k]) k++;
    return Math.min(k, 31);
  };

  const verts: number[] = [];
  const push = (x: number, y: number, side: number, lit: number, seg: number) => {
    verts.push(x + tube.offsetX, y + tube.offsetY, side, lit, seg);
  };

  // 管身三角带 → 三角形列表
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i], b = samples[i + 1];
    const la = litAt(a.s), lb = litAt(b.s);
    const sa = segAt(a.s), sb = segAt(b.s);
    const anx = -a.ty * r, any_ = a.tx * r;
    const bnx = -b.ty * r, bny = b.tx * r;
    const ax1 = a.x + anx, ay1 = a.y + any_, ax2 = a.x - anx, ay2 = a.y - any_;
    const bx1 = b.x + bnx, by1 = b.y + bny, bx2 = b.x - bnx, by2 = b.y - bny;
    push(ax1, ay1, 1, la, sa); push(ax2, ay2, -1, la, sa); push(bx1, by1, 1, lb, sb);
    push(bx1, by1, 1, lb, sb); push(ax2, ay2, -1, la, sa); push(bx2, by2, -1, lb, sb);
  }
  // 圆头端帽
  const cap = (cx: number, cy: number, tx: number, ty: number, s: number, sign: 1 | -1) => {
    const lit = litAt(s), sg = segAt(s);
    const N = 10;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI - Math.PI / 2;
      const a1 = ((i + 1) / N) * Math.PI - Math.PI / 2;
      const dir = (ang: number): [number, number] => {
        const ca = Math.cos(ang) * sign, sa2 = Math.sin(ang);
        return [cx + (tx * ca + -ty * sa2) * r, cy + (ty * ca + tx * sa2) * r];
      };
      const [x0, y0] = dir(a0);
      const [x1, y1] = dir(a1);
      push(cx, cy, 0, lit, sg);
      push(x0, y0, Math.sin(a0), lit, sg);
      push(x1, y1, Math.sin(a1), lit, sg);
    }
  };
  const first = samples[0], last = samples[samples.length - 1];
  cap(first.x, first.y, first.tx, first.ty, first.s, -1);
  cap(last.x, last.y, last.tx, last.ty, last.s, 1);

  const data = new Float32Array(verts);
  const vbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);

  if (!vao) vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  const stride = 5 * 4;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 1, gl.FLOAT, false, stride, 8);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 12);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 16);
  gl.bindVertexArray(null);

  return { vbo, vao, count: verts.length / 5, segCount: splits.length + 1 };
}
