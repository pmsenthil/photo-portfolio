import { logoImage, stamped } from './watermark'
// A strip of texture-mapped meshes bends around a vertical cylinder. Each vertex
// has a true camera-space depth. Perspective-correct interpolation keeps the
// emulsion continuous, including while turning from one frame to the next.
const vertex = `#version 300 es
in vec2 uv;
uniform vec2 viewport;
uniform vec2 size;
uniform vec2 look;
uniform float center;
uniform float motion;
uniform float radius;
out vec2 vUV;
out float light;
void main(){
  vUV=uv;
  float angle=(center+(uv.x-.5)*size.x)/radius;
  float x=radius*sin(angle);
  float y=(.5-uv.y)*size.y;
  float z=radius*(cos(angle)-1.);
  // Yaw and pitch about the optical axis in response to pointer movement.
  float yaw=look.x*.085;
  float pitch=look.y*.075;
  vec3 p=vec3(cos(yaw)*x+sin(yaw)*z,y,-sin(yaw)*x+cos(yaw)*z);
  p.yz=mat2(cos(pitch),sin(pitch),-sin(pitch),cos(pitch))*p.yz;
  p.z-=abs(motion)*viewport.x*.055;
  p.y+=sin(angle)*motion*size.y*.052;
  float perspective=1.-p.z/(viewport.x*1.1);
  gl_Position=vec4(2.*p.xy/viewport,0.,perspective);
  light=mix(1.,.56,smoothstep(.08,.52,abs(center/viewport.x)));
}`
const fragment = `#version 300 es
precision highp float;
in vec2 vUV;
in float light;
uniform sampler2D photo;
out vec4 color;
void main(){
  color=vec4(texture(photo,vUV).rgb*light,1.);
}`

export function ribbon(stage, images) {
  const canvas = stage.querySelector('canvas')
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    depth: false,
    powerPreference: 'low-power',
  })
  if (!gl) return null
  const program = gl.createProgram()
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const s = gl.createShader(kind)
    gl.shaderSource(s, source)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s))
    gl.attachShader(program, s)
    gl.deleteShader(s)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  const loc = Object.fromEntries(
    ['size', 'center', 'viewport', 'look', 'motion', 'radius'].map((k) => [
      k,
      gl.getUniformLocation(program, k),
    ]),
  )
  const grid = [],
    segments = 56
  for (let x = 0; x <= segments; x++) grid.push(x / segments, 0, x / segments, 1)
  const a = gl.getAttribLocation(program, 'uv')
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(grid), gl.STATIC_DRAW)
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
  gl.enableVertexAttribArray(a)
  const textures = new Map(),
    n = images.length,
    at = (i) => ((i % n) + n) % n
  let w,
    h,
    radius,
    spacing,
    sizes,
    frame = 0,
    active = false,
    last = 0
  let goal = 0,
    pos = 0,
    drag = 0,
    tx = 0,
    ty = 0,
    x = 0,
    y = 0
  function request() {
    if (!active || frame) return
    frame = requestAnimationFrame(paint)
  }
  function texture(i) {
    const img = images[i]
    if (!img.complete || !img.naturalWidth) return null
    // Photos without the logo built in get it drawn into their texture.
    const wants = img.hasAttribute('data-wm')
    const mark = wants ? logoImage(() => {
      textures.forEach((t) => (t.src = ''))
      request()
    }) : null
    const key = img.currentSrc + (wants ? (mark ? '#wm' : '#wait') : '')
    const old = textures.get(i)
    if (old?.src === key) return old.map
    const map = old?.map || gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, map)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mark ? stamped(img, mark) : img)
    gl.generateMipmap(gl.TEXTURE_2D)
    textures.set(i, { src: key, map })
    return map
  }
  for (const img of images) img.addEventListener('load', request)
  function distance(i, offset) {
    let d = 0,
      j = i
    for (let k = 0; k < Math.abs(offset); k++) {
      const next = j + Math.sign(offset)
      d += Math.sign(offset) * ((sizes[at(j)].width + sizes[at(next)].width) / 2 + spacing)
      j = next
    }
    return d
  }
  function paint(t) {
    frame = 0
    if (!active) return
    const dt = Math.min(50, t - last || 16)
    last = t
    const k = 1 - Math.exp(-dt / (drag ? 48 : 118))
    const diff = goal + drag - pos
    pos += diff * k
    x += (tx - x) * k
    y += (ty - y) * k
    if (Math.abs(diff) < 0.00012) pos = goal + drag
    const base = Math.floor(pos),
      progress = pos - base
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform2f(loc.look, x, y)
    gl.uniform1f(loc.motion, Math.max(-1, Math.min(diff, 1)))
    const used = new Set()
    let ready = true
    for (let j = -2; j <= 3; j++) {
      if (n === 1 && j !== 0) continue
      const center = distance(base, j) - distance(base, 1) * progress
      const i = at(base + j),
        s = sizes[i]
      if (Math.abs(center) - s.width / 2 > w * 0.72) continue
      const map = texture(i)
      if (!map) {
        ready = false
        continue
      }
      used.add(i)
      gl.bindTexture(gl.TEXTURE_2D, map)
      gl.uniform2f(loc.size, s.width, s.height)
      gl.uniform1f(loc.center, center)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, grid.length / 2)
    }
    for (const [i, tex] of textures)
      if (!used.has(i)) {
        gl.deleteTexture(tex.map)
        textures.delete(i)
      }
    if (ready) stage.classList.add('rendered')
    if (Math.abs(diff) > 0.00012 || Math.abs(tx - x) + Math.abs(ty - y) > 0.0004) request()
  }
  return {
    resize(index) {
      active = true
      goal = pos = index
      drag = 0
      w = stage.clientWidth
      h = stage.clientHeight
      if (!w || !h) return
      const dpi = Math.min(devicePixelRatio, 2, 4096 / w)
      canvas.width = Math.round(w * dpi)
      canvas.height = Math.round(h * dpi)
      gl.viewport(0, 0, canvas.width, canvas.height)
      spacing = w * 0.038
      radius = w * 0.92
      sizes = images.map((img) => {
        const aspect = +img.getAttribute('width') / +img.getAttribute('height')
        const height = Math.min(h * 0.965, (w * 0.585) / aspect)
        return { width: height * aspect, height }
      })
      gl.uniform2f(loc.viewport, w, h)
      gl.uniform1f(loc.radius, radius)
      request()
    },
    pause() {
      active = false
      cancelAnimationFrame(frame)
      frame = 0
    },
    half() {
      const angle = sizes[at(goal)].width / 2 / radius
      return (Math.sin(angle) * radius) / (1 + (radius * (1 - Math.cos(angle))) / (1.1 * w))
    },
    drag(dx) {
      drag = Math.max(-0.92, Math.min(0.92, -dx / (w * 0.52)))
      request()
    },
    move(n, animate) {
      goal += n
      if (!animate) pos = goal
      request()
    },
    tilt(a, b) {
      tx = a
      ty = b
      request()
    },
  }
}
