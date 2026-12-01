// ---------- 辉光后处理：阈值 → 逐级降采样 → 帐篷滤波逐级叠加（mip 链 bloom） ----------
import { compileProgram, FS_VERT, createFbo, deleteFbo, type Fbo } from './glutil';

const THRESHOLD_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
uniform float uThreshold;
uniform float uKnee;
out vec4 frag;
void main() {
  vec3 c = texture(uTex, vUV).rgb;
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float w = max(soft, br - uThreshold) / max(br, 1e-4);
  frag = vec4(c * w, 1.0);
}`;

const DOWN_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uTexel;
out vec4 frag;
void main() {
  vec3 c = texture(uTex, vUV + uTexel * vec2(-1.0, -1.0)).rgb
         + texture(uTex, vUV + uTexel * vec2( 1.0, -1.0)).rgb
         + texture(uTex, vUV + uTexel * vec2(-1.0,  1.0)).rgb
         + texture(uTex, vUV + uTexel * vec2( 1.0,  1.0)).rgb;
  frag = vec4(c * 0.25, 1.0);
}`;

const UP_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uTexel;
out vec4 frag;
void main() {
  // 3x3 帐篷滤波（4 次双线性采样实现）
  vec3 c = texture(uTex, vUV + uTexel * vec2(-1.0, -1.0)).rgb
         + texture(uTex, vUV + uTexel * vec2( 1.0, -1.0)).rgb
         + texture(uTex, vUV + uTexel * vec2(-1.0,  1.0)).rgb
         + texture(uTex, vUV + uTexel * vec2( 1.0,  1.0)).rgb;
  frag = vec4(c * 0.25, 1.0);
}`;

export class Bloom {
  private gl: WebGL2RenderingContext;
  private mips: Fbo[] = [];
  private thresholdProg: WebGLProgram;
  private downProg: WebGLProgram;
  private upProg: WebGLProgram;
  private hdr: boolean;
  levels: number;
  threshold = 1.0;
  knee = 0.6;

  constructor(gl: WebGL2RenderingContext, w: number, h: number, hdr: boolean, levels = 6) {
    this.gl = gl;
    this.hdr = hdr;
    this.levels = levels;
    this.thresholdProg = compileProgram(gl, FS_VERT, THRESHOLD_FRAG);
    this.downProg = compileProgram(gl, FS_VERT, DOWN_FRAG);
    this.upProg = compileProgram(gl, FS_VERT, UP_FRAG);
    this.resize(w, h);
  }

  resize(w: number, h: number) {
    for (const m of this.mips) deleteFbo(this.gl, m);
    this.mips = [];
    let mw = Math.max(1, w >> 1), mh = Math.max(1, h >> 1);
    for (let i = 0; i < this.levels; i++) {
      this.mips.push(createFbo(this.gl, mw, mh, this.hdr));
      mw = Math.max(1, mw >> 1);
      mh = Math.max(1, mh >> 1);
    }
  }

  get texture(): WebGLTexture {
    return this.mips[0].tex;
  }

  private blit(prog: WebGLProgram, src: WebGLTexture, dst: Fbo, setup?: (gl: WebGL2RenderingContext) => void) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.viewport(0, 0, dst.w, dst.h);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0);
    if (setup) setup(gl);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** 从 HDR 场景纹理提取并生成辉光，结果在 this.texture */
  apply(src: WebGLTexture) {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    // 阈值 → mip0
    this.blit(this.thresholdProg, src, this.mips[0], g => {
      g.uniform1f(g.getUniformLocation(this.thresholdProg, 'uThreshold'), this.threshold);
      g.uniform1f(g.getUniformLocation(this.thresholdProg, 'uKnee'), this.knee);
    });
    // 降采样链
    for (let i = 1; i < this.mips.length; i++) {
      const srcMip = this.mips[i - 1];
      this.blit(this.downProg, srcMip.tex, this.mips[i], g => {
        g.uniform2f(g.getUniformLocation(this.downProg, 'uTexel'), 1 / srcMip.w, 1 / srcMip.h);
      });
    }
    // 上采样叠加（加法混合）
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.mips.length - 2; i >= 0; i--) {
      const srcMip = this.mips[i + 1];
      this.blit(this.upProg, srcMip.tex, this.mips[i], g => {
        g.uniform2f(g.getUniformLocation(this.upProg, 'uTexel'), 1 / srcMip.w, 1 / srcMip.h);
      });
    }
    gl.disable(gl.BLEND);
  }

  dispose() {
    for (const m of this.mips) deleteFbo(this.gl, m);
    this.mips = [];
  }
}
