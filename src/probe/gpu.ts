/**
 * GPU arithmetic signature: a fingerprint that is measured rather than read.
 *
 * The usual GPU fingerprint is the renderer string, which a browser can hide (Safari says "Apple GPU",
 * Firefox rounds to a similar model) and a bot can simply overwrite. This instead makes the GPU do
 * arithmetic and reads back the exact bits. sin(), pow(), 1/sqrt() and friends are only approximated in
 * shaders, and each GPU family and driver rounds them a little differently, so the low bits of the
 * results identify the hardware underneath whatever the browser reports.
 *
 * Measured on one Intel MacBook (Chrome 159 and Firefox 160): all 160 results were bit-identical in both
 * browsers, although their renderer strings differ, and 62 of the 160 changed under Chrome's software
 * renderer (SwiftShader). Not yet checked in Safari or on other GPUs.
 *
 * The inputs are uniforms, not constants, so the shader compiler cannot fold the answers on the CPU.
 */
import { fnv } from './hash'

const VERTEX = `#version 300 es
in vec2 p;
out vec2 v_uv;
void main() {
  v_uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform float u_a;
uniform float u_b;
uniform int u_group;
in vec2 v_uv;
out uvec4 o;
void main() {
  float a = u_a, b = u_b;
  float r[20];
  r[0] = sin(a); r[1] = cos(a); r[2] = tan(a); r[3] = atan(a, b);
  r[4] = exp(b); r[5] = log(a); r[6] = pow(a, b); r[7] = sqrt(a);
  r[8] = inversesqrt(a); r[9] = a / b; r[10] = fract(a * b * 1000.0); r[11] = length(vec3(a, b, a * b));
  r[12] = normalize(vec3(a, b, 1.0)).x; r[13] = smoothstep(0.0, a + b, b); r[14] = asin(fract(a)); r[15] = sinh(b);
  // the last group depends on the pixel: interpolation across the triangle and a screen-space derivative
  r[16] = v_uv.x * a; r[17] = v_uv.y * b; r[18] = dFdx(v_uv.x * a); r[19] = exp2(b) * log2(a);
  int s = u_group * 4;
  o = uvec4(floatBitsToUint(r[s]), floatBitsToUint(r[s + 1]), floatBitsToUint(r[s + 2]), floatBitsToUint(r[s + 3]));
}`

const A = [0.1, 0.7853981633974483, 1.5, 2.718281828459045, 10.123, 123.456, 10000.5, 3.141592653589793]
const B = [0.3, 1.1, 2.5, 0.0123, 7.77, 0.5, 3.3333333, 1.0e-3]
const GROUPS = 5
/** groups 0–3 give the same answer at every pixel; group 4 is read at the centre pixel */
const UNIFORM_GROUPS = 4
const SIZE = 8

/** Rows of the pixel-dependent group: one pixel's answer, so they can't be cleaned of readback noise. */
export const isPixelRow = (row: number) => row % GROUPS >= UNIFORM_GROUPS

export interface GpuMath {
  /** one entry per draw: four float results as 32 hex digits */
  rows: string[]
  hash: string
  /** computations behind the hash */
  count: number
  /** pixels that should have been identical were not: the browser adds noise to what pages read back */
  noisy: boolean
}

const hex = (px: Uint32Array, i: number) =>
  [px[i], px[i + 1], px[i + 2], px[i + 3]].map((v) => v.toString(16).padStart(8, '0')).join('')

export function gpuMathSignature(): GpuMath | null {
  let gl: WebGL2RenderingContext | null = null
  try {
    gl = document.createElement('canvas').getContext('webgl2', { antialias: false, depth: false, stencil: false })
    if (!gl) return null
    const g = gl
    const shader = (type: number, src: string) => {
      const s = g.createShader(type)!
      g.shaderSource(s, src)
      g.compileShader(s)
      if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s) ?? 'shader')
      return s
    }
    const program = g.createProgram()!
    g.attachShader(program, shader(g.VERTEX_SHADER, VERTEX))
    g.attachShader(program, shader(g.FRAGMENT_SHADER, FRAGMENT))
    g.linkProgram(program)
    if (!g.getProgramParameter(program, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(program) ?? 'link')
    g.useProgram(program)

    // one triangle that covers the whole target
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer())
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW)
    const loc = g.getAttribLocation(program, 'p')
    g.enableVertexAttribArray(loc)
    g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0)

    // an integer texture, so the float bits come back exactly as the GPU produced them
    g.bindTexture(g.TEXTURE_2D, g.createTexture())
    g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA32UI, SIZE, SIZE)
    g.bindFramebuffer(g.FRAMEBUFFER, g.createFramebuffer())
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, g.getParameter(g.TEXTURE_BINDING_2D), 0)
    if (g.checkFramebufferStatus(g.FRAMEBUFFER) !== g.FRAMEBUFFER_COMPLETE) return null
    g.viewport(0, 0, SIZE, SIZE)

    const ua = g.getUniformLocation(program, 'u_a')
    const ub = g.getUniformLocation(program, 'u_b')
    const ug = g.getUniformLocation(program, 'u_group')
    const px = new Uint32Array(SIZE * SIZE * 4)
    const centre = ((SIZE >> 1) * SIZE + (SIZE >> 1)) * 4
    const rows: string[] = []
    let noisy = false
    for (let i = 0; i < A.length; i++) {
      for (let group = 0; group < GROUPS; group++) {
        g.uniform1f(ua, A[i])
        g.uniform1f(ub, B[i])
        g.uniform1i(ug, group)
        g.drawArrays(g.TRIANGLES, 0, 3)
        g.readPixels(0, 0, SIZE, SIZE, g.RGBA_INTEGER, g.UNSIGNED_INT, px)
        if (group >= UNIFORM_GROUPS) {
          rows.push(hex(px, centre))
          continue
        }
        // every pixel computed the same thing: take the most common answer, so readback noise is outvoted
        const votes = new Map<string, number>()
        for (let k = 0; k < px.length; k += 4) {
          const v = hex(px, k)
          votes.set(v, (votes.get(v) ?? 0) + 1)
        }
        if (votes.size > 1) noisy = true
        rows.push([...votes].sort((x, y) => y[1] - x[1])[0][0])
      }
    }
    // with noise in play the single-pixel group can't be trusted, so it stays out of the hash
    const stable = noisy ? rows.filter((_, i) => !isPixelRow(i)) : rows
    return { rows, hash: fnv(stable.join('')), count: stable.length * 4, noisy }
  } catch {
    return null
  } finally {
    // browsers cap live WebGL contexts per page; give this one back
    try {
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
    } catch {}
  }
}
