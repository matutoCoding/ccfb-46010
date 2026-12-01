// ---------- 夜景预览引擎：HDR 灯管 + 墙面光照 + 辉光合成 ----------
import type { Project } from '../types';
import { gasById } from '../types';
import { compileProgram, FS_VERT, createFbo, deleteFbo, kelvinToWB, type Fbo } from './glutil';
import { Bloom } from './bloom';
import { buildTubeMesh, TUBE_VERT, TUBE_FRAG, type TubeMesh } from './tubes';
import { segmentBrightness } from '../anim';

const WALL_VERT = `#version 300 es
layout(location=0) in vec2 aClip;
layout(location=1) in vec2 aUV;
out vec2 vUV;
void main() { vUV = aUV; gl_Position = vec4(aClip, 0.0, 1.0); }`;

const WALL_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uWall;
uniform sampler2D uGlow;
uniform vec3 uAmbient;
uniform float uReflect;
out vec4 frag;
void main() {
  vec3 albedo = texture(uWall, vUV).rgb;
  vec3 glow = texture(uGlow, vUV).rgb;
  vec3 c = albedo * (uAmbient + glow * uReflect * 2.2);
  float d = distance(vUV, vec2(0.5, 0.45));
  c *= 1.0 - 0.4 * smoothstep(0.35, 0.9, d);
  frag = vec4(c, 1.0);
}`;

const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomStrength;
uniform float uExposure;
uniform vec3 uWB;
out vec4 frag;
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec3 c = texture(uScene, vUV).rgb + texture(uBloom, vUV).rgb * uBloomStrength;
  c *= uWB;
  c = aces(c * uExposure);
  c = pow(c, vec3(1.0 / 2.2));
  frag = vec4(c, 1.0);
}`;

export interface PreviewParams {
  exposure: number;
  bloomStrength: number;
  cct: number;          // 全局色温 K
  reflectivity: number; // 墙面反光
  ambient: number;
  playing: boolean;
  timeScale: number;
}

/** 程序化砖墙纹理（无照片时的默认墙面） */
function makeBrickCanvas(baseColor: string): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 1024, 512);
  const bw = 86, bh = 36;
  let row = 0;
  for (let y = 0; y < 512 + bh; y += bh, row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let x = -bw; x < 1024 + bw; x += bw) {
      const v = 0.82 + Math.random() * 0.36;
      ctx.fillStyle = `rgba(${(v * 96) | 0},${(v * 62) | 0},${(v * 52) | 0},0.55)`;
      ctx.fillRect(x + off + 2, y + 2, bw - 4, bh - 4);
    }
  }
  // 污渍噪点
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`;
    ctx.fillRect(Math.random() * 1024, Math.random() * 512, 2, 2);
  }
  return cv;
}

export class PreviewEngine {
  private gl: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private project: Project;
  private hdr: boolean;
  private lights!: Fbo;
  private scene!: Fbo;
  private bloom!: Bloom;
  private tubeProg: WebGLProgram;
  private wallProg: WebGLProgram;
  private compProg: WebGLProgram;
  private meshes: TubeMesh[] = [];
  private wallTex: WebGLTexture | null = null;
  private wallBuf: WebGLBuffer;
  private blackTex: WebGLTexture;
  private raf = 0;
  private simTime = 0;
  private lastTs = 0;
  private fpsEma = 60;
  params: PreviewParams = {
    exposure: 1.0, bloomStrength: 0.9, cct: 6500,
    reflectivity: 0.35, ambient: 0.05, playing: true, timeScale: 1,
  };
  onFps: ((fps: number) => void) | null = null;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, project: Project) {
    this.canvas = canvas;
    this.project = project;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) throw new Error('当前浏览器不支持 WebGL2');
    this.gl = gl;
    this.hdr = !!gl.getExtension('EXT_color_buffer_float');
    this.tubeProg = compileProgram(gl, TUBE_VERT, TUBE_FRAG);
    this.wallProg = compileProgram(gl, WALL_VERT, WALL_FRAG);
    this.compProg = compileProgram(gl, FS_VERT, COMPOSITE_FRAG);
    this.wallBuf = gl.createBuffer()!;
    this.blackTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.blackTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    this.rebuildGeometry();
    this.rebuildWall();
    this.resize();
  }

  /** 路径/遮黑/分段变更后重建灯管网格 */
  rebuildGeometry() {
    const gl = this.gl;
    for (const m of this.meshes) {
      gl.deleteBuffer(m.vbo);
      gl.deleteVertexArray(m.vao);
    }
    this.meshes = this.project.tubes.map(t => buildTubeMesh(gl, t, null));
  }

  /** 墙面照片/颜色变更后重建墙纹理 */
  rebuildWall() {
    const gl = this.gl;
    if (this.wallTex) gl.deleteTexture(this.wallTex);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const uploadCanvas = (cv: HTMLCanvasElement) => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    };
    if (this.project.wallPhoto) {
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = Math.min(2048, img.naturalWidth);
        cv.height = Math.round((cv.width / img.naturalWidth) * img.naturalHeight);
        cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height);
        if (!this.disposed) uploadCanvas(cv);
      };
      img.src = this.project.wallPhoto;
      uploadCanvas(makeBrickCanvas(this.project.wallColor)); // 加载完成前先用程序墙
    } else {
      uploadCanvas(makeBrickCanvas(this.project.wallColor));
    }
    this.wallTex = tex;
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(2, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(2, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width === w && this.canvas.height === h && this.lights) return;
    this.canvas.width = w;
    this.canvas.height = h;
    const gl = this.gl;
    if (this.lights) { deleteFbo(gl, this.lights); deleteFbo(gl, this.scene); }
    this.lights = createFbo(gl, w, h, this.hdr);
    this.scene = createFbo(gl, w, h, this.hdr);
    if (this.bloom) this.bloom.dispose();
    this.bloom = new Bloom(gl, w, h, this.hdr, 6);
  }

  /** 相机：墙面矩形适配画布，留 6% 边距 */
  private camera() {
    const p = this.project;
    const wx0 = (p.signW - p.wallW) / 2, wy0 = (p.signH - p.wallH) / 2;
    const margin = 1.06;
    const vw = p.wallW * margin, vh = p.wallH * margin;
    const cx = wx0 + p.wallW / 2, cy = wy0 + p.wallH / 2;
    const aspect = this.canvas.width / this.canvas.height;
    let halfW = vw / 2, halfH = vh / 2;
    if (halfW / halfH < aspect) halfW = halfH * aspect;
    else halfH = halfW / aspect;
    return {
      scale: [1 / halfW, -1 / halfH] as const,
      offset: [-cx / halfW, cy / halfH] as const,
      wall: { x0: wx0, y0: wy0, w: p.wallW, h: p.wallH },
    };
  }

  start() {
    const loop = (ts: number) => {
      if (this.disposed) return;
      const dt = this.lastTs ? (ts - this.lastTs) / 1000 : 1 / 60;
      this.lastTs = ts;
      if (dt > 0) {
        this.fpsEma = this.fpsEma * 0.95 + (1 / Math.max(dt, 1e-4)) * 0.05;
        if (this.onFps) this.onFps(this.fpsEma);
      }
      if (this.params.playing) this.simTime += dt * this.params.timeScale;
      this.render();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private render() {
    const gl = this.gl;
    const cam = this.camera();
    const pr = this.params;
    this.resize();

    // ---- Pass 1: 灯管 → lights FBO ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.lights.fbo);
    gl.viewport(0, 0, this.lights.w, this.lights.h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.drawTubes(cam, 0);

    // ---- Pass 2: 辉光链 ----
    this.bloom.threshold = 0.55;
    this.bloom.apply(this.lights.tex);
    const glowTex = this.bloom.texture;

    // ---- Pass 3: 墙面 + 灯管 → scene FBO ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
    gl.viewport(0, 0, this.scene.w, this.scene.h);
    gl.clearColor(0.004, 0.005, 0.009, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // 墙面
    const w = cam.wall;
    const x0 = (w.x0) * cam.scale[0] + cam.offset[0];
    const x1 = (w.x0 + w.w) * cam.scale[0] + cam.offset[0];
    const y0 = (w.y0) * cam.scale[1] + cam.offset[1];
    const y1 = (w.y0 + w.h) * cam.scale[1] + cam.offset[1];
    gl.useProgram(this.wallProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.wallBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      x0, y0, 0, 0,  x1, y0, 1, 0,  x0, y1, 0, 1,  x1, y1, 1, 1,
    ]), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.wallTex);
    gl.uniform1i(gl.getUniformLocation(this.wallProg, 'uWall'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, glowTex);
    gl.uniform1i(gl.getUniformLocation(this.wallProg, 'uGlow'), 1);
    gl.uniform3f(gl.getUniformLocation(this.wallProg, 'uAmbient'), pr.ambient * 0.7, pr.ambient * 0.8, pr.ambient * 1.1);
    gl.uniform1f(gl.getUniformLocation(this.wallProg, 'uReflect'), pr.reflectivity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // 灯管（带邻管照亮）
    this.drawTubes(cam, 0.22);

    // ---- Pass 4: 合成到屏幕 ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.compProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
    gl.uniform1i(gl.getUniformLocation(this.compProg, 'uScene'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, glowTex);
    gl.uniform1i(gl.getUniformLocation(this.compProg, 'uBloom'), 1);
    gl.uniform1f(gl.getUniformLocation(this.compProg, 'uBloomStrength'), pr.bloomStrength);
    gl.uniform1f(gl.getUniformLocation(this.compProg, 'uExposure'), pr.exposure);
    const wb = kelvinToWB(pr.cct);
    gl.uniform3f(gl.getUniformLocation(this.compProg, 'uWB'), wb[0], wb[1], wb[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private drawTubes(cam: ReturnType<PreviewEngine['camera']>, neighbor: number) {
    const gl = this.gl;
    const p = this.project;
    gl.useProgram(this.tubeProg);
    gl.uniform2f(gl.getUniformLocation(this.tubeProg, 'uScale'), cam.scale[0], cam.scale[1]);
    gl.uniform2f(gl.getUniformLocation(this.tubeProg, 'uOffset'), cam.offset[0], cam.offset[1]);
    gl.uniform2f(gl.getUniformLocation(this.tubeProg, 'uGlowScale'), 1 / cam.wall.w, 1 / cam.wall.h);
    gl.uniform2f(gl.getUniformLocation(this.tubeProg, 'uGlowOffset'), -cam.wall.x0 / cam.wall.w, -cam.wall.y0 / cam.wall.h);
    gl.uniform1f(gl.getUniformLocation(this.tubeProg, 'uNeighbor'), neighbor);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, neighbor > 0 ? this.bloom.texture : this.blackTex);
    gl.uniform1i(gl.getUniformLocation(this.tubeProg, 'uGlow'), 0);
    const segBrightLoc = gl.getUniformLocation(this.tubeProg, 'uSegBright[0]') ?? gl.getUniformLocation(this.tubeProg, 'uSegBright');
    const t = this.simTime;
    for (let i = 0; i < p.tubes.length; i++) {
      const tube = p.tubes[i];
      const mesh = this.meshes[i];
      if (!mesh) continue;
      const gas = gasById(tube.gas);
      gl.uniform3f(gl.getUniformLocation(this.tubeProg, 'uColor'), gas.color[0], gas.color[1], gas.color[2]);
      gl.uniform1f(gl.getUniformLocation(this.tubeProg, 'uIntensity'), 2.6);
      const sb = new Float32Array(32).fill(1);
      for (let s = 0; s < Math.min(mesh.segCount, 32); s++) {
        sb[s] = segmentBrightness(tube.anim, s, i * 13 + 1, t);
      }
      gl.uniform1fv(segBrightLoc, sb);
      gl.bindVertexArray(mesh.vao);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }
    gl.bindVertexArray(null);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    const gl = this.gl;
    for (const m of this.meshes) {
      gl.deleteBuffer(m.vbo);
      gl.deleteVertexArray(m.vao);
    }
    if (this.lights) deleteFbo(gl, this.lights);
    if (this.scene) deleteFbo(gl, this.scene);
    if (this.bloom) this.bloom.dispose();
    if (this.wallTex) gl.deleteTexture(this.wallTex);
  }
}
