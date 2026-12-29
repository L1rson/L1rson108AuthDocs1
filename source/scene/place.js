// Ground detail: what grows on the shore, what stands on the horizon, what lies sunk, and what floats at night.
import {
  Group, Mesh, InstancedMesh, Object3D, Points, BufferGeometry, BufferAttribute, InstancedBufferGeometry, InstancedBufferAttribute, ShaderMaterial, MeshStandardMaterial, MeshBasicMaterial,
  PlaneGeometry, CylinderGeometry, CapsuleGeometry, IcosahedronGeometry, BoxGeometry, TubeGeometry, CatmullRomCurve3, TorusGeometry, Vector3, DoubleSide, AdditiveBlending, CanvasTexture, SRGBColorSpace, Color
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { noise, sky } from './world.glsl.js'

/* ---------- lettering ---------- */
export function lettering(lines, { w = 1024, h = 256, size = 80, color = '#f3cdb6', font = '"Host Grotesk", sans-serif', weight = 500, align = 'center', gap = 1.25, spacing = '-2px' } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d')
  x.fillStyle = color; x.font = `${weight} ${size}px ${font}`; x.textAlign = align; x.textBaseline = 'middle'; if ('letterSpacing' in x) x.letterSpacing = spacing
  ;[lines].flat().forEach((l, i, a) => x.fillText(l, align === 'center' ? w / 2 : 10, h / 2 + (i - (a.length - 1) / 2) * size * gap, w - 20))
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t
}
export function decal(text, width, opts = {}) {
  const w = opts.w ?? 1024, h = opts.h ?? 256
  const m = new Mesh(new PlaneGeometry(width, width * h / w), new MeshStandardMaterial({ map: lettering(text, opts), transparent: true, roughness: opts.rough ?? .45, metalness: opts.metal ?? 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false }))
  m.renderOrder = 3; return m
}

/* ---------- shore: poppies, reeds, stones ---------- */
export function createShore(rand, height, u, small) {
  const g = new Group(), wind = `float gust=vnoise(seat.xz*.22+vec2(time*.55,time*.16))-.35; vec2 away=seat.xz-touch.xy; vec2 lean=vec2(1.,.12)*gust*.9+normalize(away+.001)*touch.z*smoothstep(3.6,.2,length(away));`
  const fade = `float f=1.-exp(-pow(length(w-cameraPosition)*.0165,2.)); vec3 dd=normalize(w-cameraPosition); c=mix(c,skyColor(vec3(dd.x,.04,dd.z)),f);`
  const plant = (geo, count, place, vert, frag) => {
    const ig = new InstancedBufferGeometry(); ig.index = geo.index; for (const k of ['position', 'normal', 'uv']) ig.setAttribute(k, geo.attributes[k])
    const seat = new Float32Array(count * 4), kind = new Float32Array(count * 2)
    for (let i = 0; i < count; i++) { const [a, b] = place(i); seat.set(a, i * 4); kind.set(b, i * 2) }
    ig.setAttribute('seat', new InstancedBufferAttribute(seat, 4)); ig.setAttribute('kind', new InstancedBufferAttribute(kind, 2)); ig.instanceCount = count
    const m = new Mesh(ig, new ShaderMaterial({ side: DoubleSide, uniforms: u, vertexShader: `${noise} attribute vec4 seat; attribute vec2 kind; uniform float time; uniform vec3 touch; varying vec3 w,n; varying vec2 k; varying float v; void main(){ k=kind; n=normal; ${wind} vec3 p=position; ${vert} w=p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: `${noise}${sky} varying vec3 w,n; varying vec2 k; varying float v; void main(){ vec3 c; float l=.62+.38*abs(dot(normalize(n),normalize(vec3(-.5,.7,.3)))); ${frag} c*=mix(vec3(1.),vec3(.15,.16,.17),night); ${fade} gl_FragColor=vec4(c,1.);\n#include <colorspace_fragment>\n }` }))
    m.frustumCulled = false; g.add(m); return m
  }
  const onDune = (depth, pow = 1.4) => { for (;;) { const x = -26 + rand() * 116, z = -6.4 - Math.pow(rand(), pow) * depth, y = height(x, z); if (y > .12 && Math.abs(x - 63.9) > 6.5) return [x, y, z] } }
  // five cupped petals
  const cup = new CylinderGeometry(1, .16, .8, 10, 2, true); { const p = cup.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), y = p.getY(i) + .4, r = 1 + .2 * Math.cos(a * 5) * y; p.setXYZ(i, p.getX(i) * r * (y > .5 ? 1.05 : 1), y + .12 * Math.cos(a * 5) * y, p.getZ(i) * r) } }
  const drift = Array.from({ length: 24 }, () => onDune(13))
  plant(cup, small ? 700 : 2400, () => { const d = drift[Math.floor(rand() * 24)], x = d[0] + (rand() - .5) * 7 * rand(), z = Math.min(-6.6, d[2] + (rand() - .5) * 4), y = Math.max(.05, height(x, z)); return [[x, y, z, .055 + rand() * .06], [.62 + rand() * .75, rand()]] },
    `float tall=kind.x; vec3 base=p*seat.w; p=base+vec3(lean.x*tall*.55,tall-.1*dot(lean,lean),lean.y*tall*.55)+seat.xyz; v=position.y;`,
    `c=mix(vec3(.62,.045,.022),vec3(.98,.80,.62),step(.72,k.y)); c=mix(c*.32,c,smoothstep(0.,.65,v)); c*=l*1.18; if(!gl_FrontFacing) c*=.72;`)
  // reeds at the water's edge, plus a clump close to the lens for depth
  const stem = new CylinderGeometry(.5, 1, 1, 5, 6); stem.translate(0, .5, 0)
  const clumps = [[-15, -7.4], [-9, -7.2], [-3.5, -7.1], [7.5, -7], [12, -7.3], [19, -7.2], [33, -7.2], [36.5, -7], [46, -7.2], [51, -7], [57, -6.9], [71, -7], [76, -7.2]], close = [[2.35, 7.7], [44.2, 5.9], [66.6, 10.2], [-17.6, -1.4]]
  const total = small ? 150 : 420, spots = Array.from({ length: total }, (_, i) => { const near = i % 13 === 0, c = near ? close[Math.floor(rand() * close.length)] : clumps[Math.floor(rand() * clumps.length)], s = near ? .55 : 2; return [c[0] + (rand() - .5) * s, -.25, c[1] + (rand() - .5) * s * .6, 1.3 + rand() * 1.35 - (near ? .3 : 0), rand()] })
  const bend = 'p.xz+=lean*p.y*p.y*.16;'
  plant(stem, total, i => [[spots[i][0], spots[i][1], spots[i][2], spots[i][3]], [.014, spots[i][4]]], `v=p.y; p=vec3(p.x*kind.x,p.y*seat.w,p.z*kind.x); ${bend} p+=seat.xyz;`, `c=mix(vec3(.10,.05,.03),vec3(.55,.33,.17),v)*l;`)
  plant(new CapsuleGeometry(.045, .3, 4, 10), total, i => [[spots[i][0], spots[i][1], spots[i][2], spots[i][3]], [.6 + spots[i][4] * .6, spots[i][4]]], `v=p.y; p*=kind.x; p.y+=seat.w; ${bend} p+=seat.xyz;`, `c=mix(vec3(.13,.03,.018),vec3(.36,.11,.055),.5+.5*sin(v*120.)*.3+k.y*.2)*l;`)
  // stones, wet at the foot
  const rock = new IcosahedronGeometry(1, 3); { const p = rock.attributes.position, v = new Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + .16 * Math.sin(v.x * 3.1 + v.y * 2.3) + .1 * Math.sin(v.z * 5.3 - v.x * 4.1); p.setXYZ(i, v.x * k, v.y * k * .62, v.z * k) } rock.computeVertexNormals() }
  plant(rock, small ? 40 : 110, () => { const x = -24 + rand() * 112, sh = 7.4 + Math.sin(x * .11) * 1.5 + Math.sin(x * .047 + 1.3) * 2; return [[x, -.05, -sh + 1.1 + rand() * 1.6, .1 + Math.pow(rand(), 3) * .62], [rand() * 6, rand()]] },
    `p*=seat.w; float ca=cos(kind.x),sa=sin(kind.x); p.xz=mat2(ca,sa,-sa,ca)*p.xz; n.xz=mat2(ca,sa,-sa,ca)*normal.xz; p+=seat.xyz; v=p.y;`,
    `float g=fbm(w.xz*6.+w.y*4.); c=mix(vec3(.16,.10,.075),vec3(.50,.37,.28),g)*(.35+1.*clamp(dot(normalize(n),normalize(vec3(-.5,.75,.1))),0.,1.)); c=mix(vec3(.035,.02,.014),c,smoothstep(.0,.13,v));`)
  return g
}

/* ---------- relay masts on the ridge, strung together ---------- */
export function createMasts(u) {
  const g = new Group(), sites = [[-34, -58, 11], [-9, -64, 14], [18, -61, 12], [45, -66, 15], [78, -60, 13], [103, -64, 14]]
  const m = new ShaderMaterial({ uniforms: u, vertexShader: `varying vec3 w; void main(){ vec4 q=modelMatrix*vec4(position,1.);
      #ifdef USE_INSTANCING
      q=modelMatrix*instanceMatrix*vec4(position,1.);
      #endif
      w=q.xyz; gl_Position=projectionMatrix*viewMatrix*q; }`,
    fragmentShader: `${sky} varying vec3 w; void main(){ vec3 d=normalize(w-cameraPosition); vec3 c=mix(vec3(.16,.09,.07)*mix(1.,.2,night),skyColor(vec3(d.x,.07,d.z)),.42); gl_FragColor=vec4(c,1.);\n#include <colorspace_fragment>\n }` })
  const bars = [], d = new Object3D(), up = new Vector3(0, 1, 0), bar = (a, b, t) => bars.push([a, b, t])
  for (const [x, z, h] of sites) {
    const y = 4, r = i => .9 * (1 - i / 9 * .8), P = (i, k) => new Vector3(x + Math.cos(k * 2.094 + .5) * r(i), y + h * i / 9, z + Math.sin(k * 2.094 + .5) * r(i))
    for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) { bar(P(i, k), P(i + 1, k), .075); bar(P(i, k), P(i + 1, (k + 1) % 3), .035); bar(P(i + 1, k), P(i + 1, (k + 1) % 3), .035) }
    bar(new Vector3(x, y + h, z), new Vector3(x, y + h + 2.4, z), .05); for (const s of [-1, 1]) bar(new Vector3(x, y + h - .6, z), new Vector3(x + s * 2.2, y + h - .35, z), .07)
    for (let k = 0; k < 2; k++) { const dish = new Mesh(new CylinderGeometry(.85 - k * .3, .3, .34, 20, 1, true), m); dish.material.side = DoubleSide; dish.position.set(x + (k ? -.8 : .8), y + h * (.62 + k * .17), z + .4); dish.rotation.set(1.25, 0, k ? .8 : -.7); g.add(dish) }
  }
  const im = new InstancedMesh(new BoxGeometry(1, 1, 1), m, bars.length); im.frustumCulled = false
  bars.forEach(([a, b, t], i) => { const v = b.clone().sub(a); d.position.copy(a).add(b).multiplyScalar(.5); d.quaternion.setFromUnitVectors(up, v.clone().normalize()); d.scale.set(t, v.length(), t); d.updateMatrix(); im.setMatrixAt(i, d.matrix) }); g.add(im)
  for (let i = 1; i < sites.length; i++) for (const s of [-1, 1]) { const [a, b] = [sites[i - 1], sites[i]], A = new Vector3(a[0] + s * 2.2, 4 + a[2] - .35, a[1]), B = new Vector3(b[0] + s * 2.2, 4 + b[2] - .35, b[1]), M = A.clone().lerp(B, .5); M.y -= 3.2; g.add(new Mesh(new TubeGeometry(new CatmullRomCurve3([A, A.clone().lerp(M, .5).setY((A.y * .28 + M.y * .72)), M, B.clone().lerp(M, .5).setY((B.y * .28 + M.y * .72)), B]), 36, .035, 4), m)) }
  const p = new Float32Array(sites.length * 3); sites.forEach(([x, z, h], i) => p.set([x, 4 + h + 2.5, z], i * 3))
  const bg = new BufferGeometry(); bg.setAttribute('position', new BufferAttribute(p, 3))
  const beacon = new Points(bg, new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: u, vertexShader: `uniform float time,night; varying float o; void main(){ o=pow(.5+.5*sin(time*1.6+position.x),6.)*(.25+night); vec4 v=viewMatrix*vec4(position,1.); gl_PointSize=900./-v.z; gl_Position=projectionMatrix*v; }`,
    fragmentShader: `varying float o; void main(){ float r=length(gl_PointCoord*2.-1.); gl_FragColor=vec4(vec3(3.2,.5,.2)*pow(max(0.,1.-r),2.5)*o,1.);\n#include <colorspace_fragment>\n }` })); beacon.frustumCulled = false; g.add(beacon)
  return g
}

/* ---------- mist lying on the water ---------- */
export function createMist(u) {
  const g = new Group(), m = new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, uniforms: u, vertexShader: `varying vec2 q; varying vec3 w; void main(){ q=uv; vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
    fragmentShader: `${noise}${sky} uniform float time; varying vec2 q; varying vec3 w; void main(){ float n=fbm(vec2(w.x*.11+time*.045+w.z,q.y*1.6-time*.02))*fbm(vec2(w.x*.31-time*.06,q.y*2.5+w.z)); float a=n*smoothstep(0.,.1,q.y)*pow(1.-q.y,1.5)*smoothstep(0.,.12,q.x)*smoothstep(1.,.88,q.x)*2.1; vec3 d=normalize(w-cameraPosition); vec3 c=skyColor(vec3(d.x,.1,d.z))*mix(1.06,1.5,night); gl_FragColor=vec4(c,clamp(a*mix(.55,.9,night),0.,.6));\n#include <colorspace_fragment>\n }` })
  for (const [z, h, y] of [[-6.2, 1.5, -.02], [-12, 2.8, .7], [-19, 4.4, 1.6], [-44, 9, 3]]) { const p = new Mesh(new PlaneGeometry(190, h), m); p.position.set(33, y + h / 2, z); p.renderOrder = 2; g.add(p) }
  return g
}

/* ---------- night: lanterns on the water, sparks over the grass ---------- */
export function createLanterns(rand, u, small) {
  const g = new Group(), n = small ? 26 : 58, spots = []
  let guard = 0
  while (spots.length < n && guard++ < 4000) { const t = rand(), x = 34 + t * 48, z = -5 + Math.pow(rand(), 1.3) * 13; if (Math.abs(x - 63.9) < 2.1 && z < 4) continue; if (x > 50 && x < 62.6) continue; if (x > 40.4 && x < 49 && z > -2.6) continue; if (spots.some(s => Math.hypot(s[0] - x, s[1] - z) < 1.25)) continue; spots.push([x, z, rand()]) }
  const shell = new ShaderMaterial({ side: DoubleSide, uniforms: u, vertexShader: `uniform float time,night; varying vec3 q; varying float id; void main(){ q=position; vec3 s=instanceMatrix[3].xyz; id=fract(sin(dot(s.xz,vec2(12.9,78.2)))*43758.5); vec3 p=position; float a=sin(time*.6+id*20.)*.08; p.xy=mat2(cos(a),sin(a),-sin(a),cos(a))*p.xy; vec4 w=instanceMatrix*vec4(p*smoothstep(.35+id*.35,.6+id*.4,night),1.); w.y+=sin(time*.9+id*30.)*.03; w.x+=sin(time*.11+id*9.)*.5; w.z+=cos(time*.09+id*14.)*.35; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `${noise} uniform float time; varying vec3 q; varying float id; void main(){ float fl=.86+.14*vnoise(vec2(time*3.,id*50.)); float h=(q.y+.02)/.46; float frame=max(step(.86,max(abs(q.x),abs(q.z))/.17*step(min(abs(q.x),abs(q.z)),.17)*step(.86,min(abs(q.x),abs(q.z))/.17)),step(.94,h)+step(h,.05)); vec3 c=mix(vec3(2.6,1.35,.55),vec3(1.25,.32,.10),smoothstep(.05,1.,h))*fl; c*=.72+.28*fbm(q.xy*16.+q.z*11.); c=mix(c,vec3(.09,.03,.02),frame); gl_FragColor=vec4(c,1.);\n#include <colorspace_fragment>\n }` })
  const put = (geo, mat, y) => { const m = new InstancedMesh(geo, mat, spots.length), d = new Object3D(); spots.forEach(([x, z, r], i) => { d.position.set(x, y, z); d.rotation.y = r * 6; d.scale.setScalar(.75 + r * .55); d.updateMatrix(); m.setMatrixAt(i, d.matrix) }); m.frustumCulled = false; g.add(m) }
  const body = new BoxGeometry(.34, .46, .34, 1, 1, 1); body.translate(0, .23, 0); put(body, shell, .02)
  // pools of light on the water
  const pool = new PlaneGeometry(2.6, 2.6); pool.rotateX(-Math.PI / 2)
  put(pool, new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: u, vertexShader: `uniform float time; varying vec2 q; void main(){ q=uv; vec3 s=instanceMatrix[3].xyz; float id=fract(sin(dot(s.xz,vec2(12.9,78.2)))*43758.5); vec4 w=instanceMatrix*vec4(position,1.); w.x+=sin(time*.11+id*9.)*.5; w.z+=cos(time*.09+id*14.)*.35; gl_Position=projectionMatrix*viewMatrix*w; }`, fragmentShader: `uniform float night; varying vec2 q; void main(){ float r=length(q*2.-1.); gl_FragColor=vec4(vec3(1.,.42,.15)*pow(max(0.,1.-r),2.6)*.5*smoothstep(.6,1.,night),1.);\n#include <colorspace_fragment>\n }` }), .035)
  const c = small ? 90 : 260, a = new Float32Array(c * 3), k = new Float32Array(c)
  for (let i = 0; i < c; i++) { a.set([32 + rand() * 56, .5 + rand() * 3.4, -6.5 - rand() * 15], i * 3); k[i] = rand() }
  const bg = new BufferGeometry(); bg.setAttribute('position', new BufferAttribute(a, 3)); bg.setAttribute('kind', new BufferAttribute(k, 1))
  const sparks = new Points(bg, new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: u, vertexShader: `attribute float kind; uniform float time,night; varying float o; void main(){ vec3 p=position+vec3(sin(time*.5+kind*40.)*1.1,sin(time*.8+kind*70.)*.5,cos(time*.45+kind*50.)*.9); o=pow(max(0.,sin(time*(.7+kind)+kind*90.)),3.)*night; vec4 v=viewMatrix*vec4(p,1.); gl_PointSize=110./-v.z; gl_Position=projectionMatrix*v; }`,
    fragmentShader: `varying float o; void main(){ float r=length(gl_PointCoord*2.-1.); gl_FragColor=vec4(vec3(2.4,1.1,.4)*pow(max(0.,1.-r),2.2)*o,1.);\n#include <colorspace_fragment>\n }` })); sparks.frustumCulled = false; g.add(sparks)
  return g
}

/* ---------- sunken memory: boards standing like a reef wall ---------- */
export function createReef(rand, floor, mats, small) {
  const g = new Group(), boards = [], d = new Object3D()
  for (let i = 0; i < (small ? 16 : 30); i++) { const back = i % 2; boards.push([-24 + i * 2.5 + rand() * .8, -14.5 - back * 5 - rand() * 2, 3.6 + rand() * 3.4 + back * 1.8, (rand() - .5) * .5, (rand() - .5) * .16]) }
  const inst = (geo, mat, per, f) => { const m = new InstancedMesh(geo, mat, boards.length * per); let n = 0; for (const b of boards) for (let k = 0; k < per; k++) { const base = new Object3D(); base.position.set(b[0], floor - .4, b[1]); base.rotation.set(0, b[3], b[4]); base.updateMatrix(); f(d, b, k); d.updateMatrix(); m.setMatrixAt(n++, base.matrix.multiply(d.matrix)) } m.frustumCulled = false; g.add(m) }
  inst(new RoundedBoxGeometry(1, 1, 1, 1, .015), mats.olive, 1, (o, b) => { o.position.set(0, b[2] / 2, 0); o.rotation.set(0, 0, 0); o.scale.set(1.9, b[2], .09) })
  inst(new RoundedBoxGeometry(1, 1, 1, 1, .03), mats.dark, 8, (o, b, k) => { o.position.set(k % 2 ? .42 : -.42, b[2] * (.2 + Math.floor(k / 2) * .21), .08); o.scale.set(.66, b[2] * .155, .1) })
  inst(new BoxGeometry(1, 1, 1), mats.gold, 12, (o, b, k) => { o.position.set(.88, b[2] * (.08 + k * .075), .05); o.scale.set(.13, b[2] * .045, .02) })
  // heatsinks: rows of fins, like brain coral
  const fins = []; for (let s = 0; s < (small ? 5 : 11); s++) { const x = -16 + s * 5 + rand() * 1.6, z = -7.6 - rand() * 3.4, r = rand() * 3; for (let k = 0; k < 11; k++) fins.push([x, z, r, k]) }
  const fm = new InstancedMesh(new RoundedBoxGeometry(1.5, .8, .06, 1, .02), mats.steel, fins.length); fins.forEach(([x, z, r, k], i) => { d.position.set(x + Math.sin(r) * (k - 5) * .15, floor + .4, z + Math.cos(r) * (k - 5) * .15); d.rotation.set(0, r, 0); d.scale.set(1 - Math.abs(k - 5) * .035, 1 + Math.sin(k * 1.4) * .16, 1); d.updateMatrix(); fm.setMatrixAt(i, d.matrix) }); fm.frustumCulled = false; fm.castShadow = fm.receiveShadow = true; g.add(fm)
  return g
}
