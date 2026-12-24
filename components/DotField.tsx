"use client"
import { useEffect, useRef } from "react"

// Dot field after "Dithered Footer" by Ato Augustine (21st.dev, MIT): a 4px grid that is solid at the
// bottom and breaks up in a band at the top. Theirs slides a CSS mask sideways; on a 4px grid that
// lands between screen pixels and shimmers. Here the grid is locked to device pixels and each dot
// grows or shrinks in place. Colours are the hero dome's stops, centred on the star.

const VERT = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}"
const FRAG = `
precision highp float;
uniform vec2 res; uniform float cell, dpr, t, hover; uniform vec2 src, ptr;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
vec3 dome(float d){
  vec3 a = vec3(.412,.314,.980), b = vec3(.302,.184,.976), c = vec3(.337,.404,1.), e = vec3(.471,.722,.976);
  if (d < .204) return mix(a, b, d/.204);
  if (d < .411) return mix(b, c, (d-.204)/.207);
  return mix(c, e, min((d-.411)/.207, 1.));
}
void main(){
  vec2 id = floor(gl_FragCoord.xy / cell);
  vec2 at = (id + .5) * cell;
  // 0 at the top edge, 1 where the field is solid (240 css px down, as in the original)
  float ramp = ((res.y - at.y) / dpr / 240. - .04) / .92;
  float n = (hash(id) + hash(id + 71.7)) * .5;
  ramp += (noise(vec2(id.x * .045 + t * .22, id.y * .06 - t * .05)) - .5) * .3;
  n += sin(t * (.35 + hash(id + 13.1) * .5) + hash(id + 5.3) * 6.283) * .05;
  float size = smoothstep(-.07, .07, ramp + n - 1.);
  float r = 1.3 * dpr * size;
  float dist = length(gl_FragCoord.xy - at);
  float a = clamp(r - dist + .5, 0., 1.) * step(.01, size);
  float far = length(max(vec2(src.x, res.x - src.x), vec2(res.y)));
  if (res.x < res.y) far *= .72;
  float swell = 1. + sin(t * .8) * .042;
  vec3 col = dome(length(vec2(at.x - src.x, (at.y - src.y) * 1.25)) / far * .66 / swell);
  float near = smoothstep(300., 70., length(at - ptr) / dpr);
  a *= mix(1., mix(.55, 1., near), hover);
  gl_FragColor = vec4(col * a, a);
}`

export default function DotField() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current
    const box = cv?.parentElement
    if (!cv || !box) return
    const gl = cv.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true })
    if (!gl) return // the CSS dots behind stay
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      return s
    }
    const prog = gl.createProgram()!
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT))
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const p = gl.getAttribLocation(prog, "p")
    gl.enableVertexAttribArray(p)
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
    const u = (n: string) => gl.getUniformLocation(prog, n)
    const U = { res: u("res"), cell: u("cell"), dpr: u("dpr"), t: u("t"), hover: u("hover"), src: u("src"), ptr: u("ptr") }

    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches
    let raf = 0, seen = false, t = 8, last = 0, dpr = 1
    let hover = 0, want = 0, px = 0, py = 0, tx = 0, ty = 0

    const draw = () => {
      gl.uniform1f(U.t, t)
      gl.uniform1f(U.hover, hover)
      gl.uniform2f(U.ptr, px * dpr, cv.height - py * dpr)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    const size = () => {
      const w = box.clientWidth, h = box.clientHeight
      dpr = Math.max(1, window.devicePixelRatio || 1)
      cv.width = Math.round(w * dpr)
      cv.height = Math.round(h * dpr)
      cv.style.width = `${cv.width / dpr}px`
      cv.style.height = `${cv.height / dpr}px`
      gl.viewport(0, 0, cv.width, cv.height)
      gl.uniform2f(U.res, cv.width, cv.height)
      gl.uniform1f(U.cell, Math.round(4 * dpr))
      gl.uniform1f(U.dpr, dpr)
      // the light sits at the foot of the star: left on wide screens, centred above the name on phones
      if (w > 640) gl.uniform2f(U.src, cv.width * 0.187, 0)
      else gl.uniform2f(U.src, cv.width * 0.5, cv.width * 0.36)
      draw()
    }
    const loop = (ms: number) => {
      const dt = Math.min(0.05, (ms - last) / 1000)
      last = ms
      t += dt
      const k = 1 - Math.exp(-dt * 7)
      hover += (want - hover) * k
      px += (tx - px) * k
      py += (ty - py) * k
      draw()
      raf = seen ? requestAnimationFrame(loop) : 0
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return
      const b = box.getBoundingClientRect()
      tx = e.clientX - b.left
      ty = e.clientY - b.top
      if (hover < 0.02) { px = tx; py = ty }
      want = 1
    }
    const leave = () => { want = 0 }
    const lost = () => cv.classList.remove("on")

    const ro = new ResizeObserver(size)
    ro.observe(box)
    size()
    cv.classList.add("on")
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting
      if (seen && !raf && !reduce) { last = performance.now(); raf = requestAnimationFrame(loop) }
    })
    io.observe(box)
    if (!reduce) {
      box.addEventListener("pointermove", move)
      box.addEventListener("pointerleave", leave)
    }
    cv.addEventListener("webglcontextlost", lost)
    return () => {
      seen = false
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      box.removeEventListener("pointermove", move)
      box.removeEventListener("pointerleave", leave)
      cv.removeEventListener("webglcontextlost", lost)
    }
  }, [])
  return (
    <>
      <canvas ref={ref} className="dots" aria-hidden="true" />
      <i className="dots-css" aria-hidden="true" />
    </>
  )
}
