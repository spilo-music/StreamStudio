export type EnhanceLevel = 'off' | 'light' | 'strong'

export function parseEnhance(value: string | null): EnhanceLevel {
  return value === 'off' || value === 'strong' ? value : 'light'
}

export function sharpnessFor(level: EnhanceLevel): number {
  return { off: 0, light: 0.55, strong: 0.9 }[level]
}

export function fitRect(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number
): { x: number; y: number; width: number; height: number } {
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    return { x: 0, y: 0, width: targetWidth, height: targetHeight }
  }
  const scale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight)
  const width = Math.round(sourceWidth * scale)
  const height = Math.round(sourceHeight * scale)
  return {
    x: Math.floor((targetWidth - width) / 2),
    y: Math.floor((targetHeight - height) / 2),
    width,
    height
  }
}

const VertexShader = `
attribute vec2 position;
varying vec2 uv;
void main() {
  uv = vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5);
  gl_Position = vec4(position, 0.0, 1.0);
}`

const FragmentShader = `
precision highp float;
uniform sampler2D frame;
uniform vec2 pixel;
uniform float sharpness;
varying vec2 uv;
vec3 tap(vec2 offset) {
  return texture2D(frame, uv + offset * pixel).rgb;
}
void main() {
  vec3 b = tap(vec2(0.0, -1.0));
  vec3 d = tap(vec2(-1.0, 0.0));
  vec3 e = tap(vec2(0.0, 0.0));
  vec3 f = tap(vec2(1.0, 0.0));
  vec3 h = tap(vec2(0.0, 1.0));
  vec3 low = min(min(min(d, e), min(f, b)), h);
  vec3 high = max(max(max(d, e), max(f, b)), h);
  vec3 amount = sqrt(clamp(min(low, 1.0 - high) / max(high, vec3(0.0001)), 0.0, 1.0));
  float peak = -1.0 / mix(8.0, 5.0, sharpness);
  vec3 weight = amount * peak;
  vec3 result = (b * weight + d * weight + f * weight + h * weight + e) / (1.0 + 4.0 * weight);
  gl_FragColor = vec4(clamp(result, 0.0, 1.0), 1.0);
}`

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (shader === null) {
    return null
  }
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) === true ? shader : null
}

export class VideoEnhancer {
  private readonly gl: WebGLRenderingContext
  private readonly pixelUniform: WebGLUniformLocation | null
  private readonly texture: WebGLTexture | null

  private constructor(
    private readonly video: HTMLVideoElement,
    private readonly canvas: HTMLCanvasElement,
    gl: WebGLRenderingContext,
    program: WebGLProgram,
    sharpness: number
  ) {
    this.gl = gl
    gl.useProgram(program)
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'position')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    this.texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.uniform1f(gl.getUniformLocation(program, 'sharpness'), sharpness)
    this.pixelUniform = gl.getUniformLocation(program, 'pixel')
  }

  public static create(
    video: HTMLVideoElement,
    canvas: HTMLCanvasElement,
    sharpness: number
  ): VideoEnhancer | null {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false })
    if (gl === null) {
      return null
    }
    const vertex = compile(gl, gl.VERTEX_SHADER, VertexShader)
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FragmentShader)
    const program = gl.createProgram()
    if (vertex === null || fragment === null) {
      return null
    }
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
      return null
    }
    return new VideoEnhancer(video, canvas, gl, program, sharpness)
  }

  public draw(): void {
    const { gl, canvas, video } = this
    const width = Math.max(1, Math.round(canvas.clientWidth * window.devicePixelRatio))
    const height = Math.max(1, Math.round(canvas.clientHeight * window.devicePixelRatio))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      return
    }
    const target = fitRect(video.videoWidth, video.videoHeight, width, height)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.viewport(target.x, target.y, target.width, target.height)
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video)
    gl.uniform2f(this.pixelUniform, 1 / target.width, 1 / target.height)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
}
