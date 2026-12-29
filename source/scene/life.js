// Everything that moves on its own. Two rules hold the picture together:
// keys live below the surface and never cross it; only evidence (paper) travels above.
import {
  InstancedMesh, InstancedBufferGeometry, InstancedBufferAttribute, BufferGeometry, BufferAttribute, Mesh, Points, Object3D, Vector3, Vector4,
  ShaderMaterial, MeshStandardMaterial, Shape, Path, ExtrudeGeometry, DoubleSide, AdditiveBlending, Color, CylinderGeometry
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { noise, sky } from './world.glsl.js'

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const lerp = (a, b, t) => a + (b - a) * t

/* ---------- paper birds: certificates folded into wings ---------- */
export function createBirds(count, rand, uniforms) {
  // body fold runs along +x; each wing is hinged on it and has a second crease
  const v = [], hinge = []
  const tri = (a, b, c) => { for (const p of [a, b, c]) { v.push(p[0], p[1], p[2]); hinge.push(p[3] ?? 0) } }
  for (const s of [-1, 1]) {
    tri([.55, 0, 0, 0], [-.18, 0, 0, 0], [.02, 0, .52 * s, .52 * s]); tri([.55, 0, 0, 0], [.02, 0, .52 * s, .52 * s], [.26, 0, .55 * s, .55 * s])
    tri([.26, 0, .55 * s, .55 * s], [.02, 0, .52 * s, .52 * s], [-.12, 0, 1.12 * s, 1.12 * s])
    tri([-.18, 0, 0, 0], [-.62, .02, .17 * s, .05 * s], [-.1, -.13, 0, 0])
    tri([.55, 0, 0, 0], [-.1, -.13, 0, 0], [-.18, 0, 0, 0])
  }
  tri([.55, 0, 0, 0], [.78, .02, 0, 0], [.5, -.06, 0, 0])
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(v), 3)); g.setAttribute('hinge', new BufferAttribute(new Float32Array(hinge), 1))
  const kind = new Float32Array(count * 2), birds = []
  for (let i = 0; i < count; i++) { kind[i * 2] = rand() * 6.28; kind[i * 2 + 1] = rand() < .16 ? 1 : 0; birds.push({ a: rand() * 6.28, r: .55 + rand() * .75, h: rand(), v: .75 + rand() * .5, z: rand(), s: .34 + rand() * .26, bank: 0, k: rand() }) }
  g.setAttribute('kind', new InstancedBufferAttribute(kind, 2))
  const m = new ShaderMaterial({
    side: DoubleSide, uniforms,
    vertexShader: `attribute float hinge; attribute vec2 kind; uniform float time; varying vec3 w; varying vec2 uvp; varying float red;
      void main(){ float beat=time*(5.2+sin(kind.x)*1.1)+kind.x; float glide=smoothstep(-.2,.75,sin(time*.45+kind.x*2.));
        float f=(sin(beat)*.75+.18)*mix(1.,.16,glide)+.14*glide; float s=sign(hinge),h=abs(hinge); vec3 p=position; uvp=position.xz;
        float inner=min(h,.55),outer=max(h-.55,0.); float a1=f,a2=f*1.45+cos(beat)*.28*(1.-glide);
        p.z=s*(cos(a1)*inner+cos(a2)*outer); if(h<.001) p.z=0.; p.y+=sin(a1)*inner+sin(a2)*outer; p.y-=sin(beat)*.07*(1.-glide);
        vec4 q=instanceMatrix*vec4(p,1.); w=q.xyz; red=kind.y; gl_Position=projectionMatrix*viewMatrix*q; }`.replace('attribute float hinge;', 'attribute float hinge; attribute mat4 instanceMatrix;'),
    fragmentShader: `${sky} varying vec3 w; varying vec2 uvp; varying float red;
      void main(){ vec3 n=normalize(cross(dFdx(w),dFdy(w))); if(!gl_FrontFacing) n=-n; if(n.y<0.&&cameraPosition.y>w.y) n=n;
        float l=.52+.48*clamp(abs(dot(n,normalize(vec3(-.55,.62,.35)))),0.,1.);
        vec3 paper=mix(vec3(.93,.87,.76),vec3(.55,.09,.055),red);
        float line=step(.62,fract(uvp.y*13.))*step(.12,abs(uvp.y))*step(uvp.x,.2); paper=mix(paper,mix(vec3(.55,.27,.2),vec3(.86,.42,.3),red),line*.34);
        float seal=smoothstep(.085,.075,length(vec2(uvp.x-.2,abs(uvp.y)-.27))); paper=mix(paper,mix(vec3(.5,.07,.04),vec3(.93,.75,.6),red),seal);
        vec3 c=paper*l*mix(vec3(1.02,.88,.78),vec3(.34,.36,.33),night*.72); c+=vec3(1.,.55,.32)*pow(1.-abs(dot(n,normalize(cameraPosition-w))),3.)*.18;
        float d=length(w-cameraPosition); vec3 e=normalize(w-cameraPosition); c=mix(c,skyColor(vec3(e.x,.06,e.z)),1.-exp(-pow(d*.013,2.)));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`
  })
  g.instanceCount = count
  const mats = new InstancedBufferAttribute(new Float32Array(count * 16), 16); g.setAttribute('instanceMatrix', mats)
  const mesh = new Mesh(g, m); mesh.frustumCulled = false
  const o = new Object3D(), p = new Vector3(), q = new Vector3()
  const loop = (b, t, out) => { // resting flock: a loose figure over the first shore
    const a = b.a + t * .17 * b.v
    return out.set(3 + Math.cos(a) * 15 * b.r, 4.3 + b.h * 3.6 + Math.sin(a * 2 + b.k * 6) * .8, -9 + Math.sin(a * 2) * 6.5 * b.r)
  }
  const stream = (b, t, out) => { // evidence in flight: headset to server
    const u = (b.k + t * .055 * b.v) % 1, e = u * u * (3 - 2 * u)
    const spread = Math.sin(u * Math.PI)
    return out.set(lerp(41.6, 63.9, e), lerp(2.3, 2.4, e) + spread * (2.1 + b.h * 2.6), lerp(-.8, -4.2, e) + Math.sin(u * 9 + b.a) * spread * 1.5 + (b.z - .5) * 4.5 * spread)
  }
  mesh.userData.update = (t, far) => {
    const f = far ? stream : loop
    birds.forEach((b, i) => {
      f(b, t, p); f(b, t + .06, q)
      if (far && q.x < p.x) q.set(p.x + 1, p.y, p.z)
      o.position.copy(p); o.rotation.order = 'YZX'
      const dx = q.x - p.x, dz = q.z - p.z, dy = q.y - p.y
      f(b, t + .5, q); const turn = Math.atan2(-(q.z - p.z), q.x - p.x) - Math.atan2(-dz, dx)
      o.rotation.set(clamp(Math.sin(turn) * 1.5, -.7, .7), Math.atan2(-dz, dx), Math.atan2(dy, Math.hypot(dx, dz)) * .8)
      const u = far ? (b.k + t * .055 * b.v) % 1 : .5
      o.scale.setScalar(b.s * 1.5 * (far ? smooth(0, .07, u) * smooth(1, .95, u) : 1)); o.updateMatrix(); o.matrix.toArray(mats.array, i * 16)
    })
    mats.needsUpdate = true
  }
  return mesh
}

/* ---------- key fish: brass keys that school in the secure world ---------- */
export function createKeyFish(count, rand, wet, time) {
  const s = new Shape(), top = [], N = 16
  // bow (the head): a clover-ish ring; shaft (the body); bits (the tail)
  for (let i = 0; i <= 40; i++) { const a = -Math.PI + .42 + i / 40 * (Math.PI * 2 - .84); const r = .4 + .035 * Math.cos(a * 3); top.push([.62 + Math.cos(a) * -r * -1, Math.sin(a) * r]) }
  s.moveTo(...top[0]); top.slice(1).forEach(p => s.lineTo(...p))
  for (let i = 0; i <= N; i++) s.lineTo(.24 - i * .1, .115 - i * .0025)
  s.lineTo(-1.5, .16); s.lineTo(-1.62, .0)
  const bits = [[-1.5, -.14], [-1.42, -.14], [-1.42, -.46], [-1.28, -.46], [-1.28, -.27], [-1.17, -.27], [-1.17, -.52], [-1.02, -.52], [-1.02, -.3], [-.93, -.3], [-.93, -.42], [-.8, -.42], [-.8, -.11]]
  bits.forEach(p => s.lineTo(...p))
  for (let i = 0; i <= 8; i++) s.lineTo(-.72 + i * .11, -.11)
  const eye = new Path(); eye.absarc(.66, .03, .165, 0, Math.PI * 2, true); s.holes.push(eye)
  const g = new ExtrudeGeometry(s, { depth: .07, bevelSize: .025, bevelThickness: .03, bevelSegments: 2, curveSegments: 24 }); g.translate(0, 0, -.035)
  const mat = wet(new MeshStandardMaterial({ color: 0xe0a070, metalness: 1, roughness: .24 }), `
    float ph=float(gl_InstanceID)*1.7; float tail=smoothstep(.55,-1.6,position.x);
    transformed.z+=sin(position.x*2.3+uTime*5.4+ph)*.27*tail*tail+sin(uTime*5.4+ph)*.03;`)
  const mesh = new InstancedMesh(g, mat, count); mesh.frustumCulled = false; mesh.castShadow = true
  const fish = Array.from({ length: count }, (_, i) => ({ a: rand() * 6.28, r: .62 + rand() * .6, y: rand(), v: .7 + rand() * .55, s: i < 2 ? 1.05 : .2 + rand() * .24, w: rand() * 6.28, big: i < 2 }))
  const homes = [[1, -8.1, -.6], [15, -7.6, -1.8], [27.6, -6.4, -3]], c = new Vector3(), o = new Object3D(), p = new Vector3(), q = new Vector3()
  const at = (f, t, out) => {
    const a = f.a + t * .26 * f.v, r = (f.big ? 5.1 : 4.6 * f.r + 1.3)
    return out.set(c.x + Math.cos(a) * r * 1.25, c.y + (f.big ? 1.1 : (f.y - .35) * 4.4) + Math.sin(a * 2 + f.w) * .55, c.z + Math.sin(a) * r * .72 - (f.big ? 1.2 : 1.6))
  }
  mesh.userData.update = (t, x) => {
    const u = clamp(x - 1, 0, 2), i = Math.min(1, Math.floor(u)), k = u - i
    c.set(...homes[i]).lerp(p.set(...homes[i + 1]), k)
    c.y -= smooth(3.05, 3.6, x) * 5 // approaching the surface, the school turns back down
    fish.forEach((f, n) => {
      at(f, t, p); at(f, t + .08, q)
      p.y = Math.min(p.y, -1.6); o.position.copy(p); o.rotation.order = 'YZX'
      o.rotation.set(Math.sin(t * .9 + f.w) * .16, Math.atan2(-(q.z - p.z), q.x - p.x), Math.atan2(q.y - p.y, Math.hypot(q.x - p.x, q.z - p.z)) * .7)
      o.scale.setScalar(f.s); o.updateMatrix(); mesh.setMatrixAt(n, o.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
  }
  return mesh
}

/* ---------- cable kelp ---------- */
export function createKelp(count, rand, floor, time) {
  const seg = 14, pos = [], idx = []
  for (let i = 0; i <= seg; i++) pos.push(-1, i / seg, 0, 1, i / seg, 0)
  for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3) }
  const g = new InstancedBufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx)
  const seat = new Float32Array(count * 4), kind = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const clump = Math.floor(rand() * 26), cx = -20 + clump * 2.9 + Math.sin(clump * 7) * 1.4, cz = -9.5 - (clump * 5.3 % 9)
    seat.set([cx + (rand() - .5) * 2.6, floor, cz + (rand() - .5) * 2.4, rand() * 6.28], i * 4); kind.set([3 + rand() * 6.2, rand(), .045 + rand() * .07], i * 3)
  }
  g.setAttribute('seat', new InstancedBufferAttribute(seat, 4)); g.setAttribute('kind', new InstancedBufferAttribute(kind, 3)); g.instanceCount = count
  const m = new Mesh(g, new ShaderMaterial({ side: DoubleSide, uniforms: { time },
    vertexShader: `attribute vec4 seat; attribute vec3 kind; uniform float time; varying float v; varying float k; varying float u; varying float dist;
      void main(){ float h=position.y; v=h; k=kind.y; u=position.x; float plug=step(.93,h); float wd=kind.z*(plug>.5?1.9:1.);
        vec3 p=vec3(position.x*wd*cos(seat.w),h*kind.x,position.x*wd*sin(seat.w));
        float b=h*h; p.x+=sin(time*.7+seat.x*.4+h*2.6+k*2.)*b*1.25+sin(time*1.5+k*9.+h*5.)*h*.13; p.z+=cos(time*.55+seat.z+h*2.2)*b*.7; p.y-=b*.5;
        p+=seat.xyz; dist=length(p-cameraPosition); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: `uniform float time; varying float v; varying float k; varying float u; varying float dist;
      void main(){ vec3 cable=k>.86?vec3(.42,.07,.04):mix(vec3(.05,.07,.04),vec3(.13,.16,.09),k); float edge=1.-abs(u); vec3 c=cable*(.4+edge*1.1)*(.45+v*.8);
        float ribbon=step(.5,fract(u*3.+.5)); c*=.82+.3*ribbon;
        if(v>.93) c=mix(vec3(.62,.34,.17),vec3(.95,.62,.36),step(.4,fract(u*2.5)));
        float sig=smoothstep(.965,1.,fract(v*1.2-time*.22+k*7.)); c+=vec3(1.,.5,.26)*sig*edge*1.25*step(.45,k);
        c=mix(c,vec3(.037,.051,.036),1.-exp(-pow(dist*.036,2.))); gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }` }))
  m.frustumCulled = false
  return m
}

/* ---------- capacitors, coils and chips on the sea floor ---------- */
export function createParts(rand, floor, mats) {
  const spots = [], group = new Object3D()
  while (spots.length < 210) {
    const x = -14 + rand() * 52, z = -11 + rand() * 17
    if ((Math.abs(x - 1.1) < 5.8 && Math.abs(z + .4) < 4.6) || (Math.abs(x - 15) < 3.9 && Math.abs(z + 1.6) < 3.9) || (z > 2.6 && x > -4 && x < 30)) continue
    if (spots.some(p => Math.hypot(p[0] - x, p[1] - z) < .75)) continue
    spots.push([x, z, rand()])
  }
  const d = new Object3D(), put = (geo, mat, list, y) => {
    const m = new InstancedMesh(geo, mat, list.length); m.castShadow = m.receiveShadow = true; m.frustumCulled = false
    list.forEach(([x, z, r], i) => { d.position.set(x, floor + y * (.8 + r * .6), z); d.rotation.set(0, Math.round(r * 7) * Math.PI / 4, 0); d.scale.setScalar(.8 + r * .6); d.updateMatrix(); m.setMatrixAt(i, d.matrix) }); group.add(m)
  }
  const cans = spots.slice(0, 60), chips = spots.slice(60, 130), res = spots.slice(130)
  put(new CylinderGeometry(.24, .24, .62, 28), mats.dark, cans, .31); put(new CylinderGeometry(.215, .215, .03, 28), mats.steel, cans, .63); put(new CylinderGeometry(.27, .27, .07, 28), mats.dark, cans, .04)
  put(new RoundedBoxGeometry(.72, .16, .52, 2, .03), mats.dark, chips, .1); put(new RoundedBoxGeometry(.9, .05, .4, 1, .01), mats.gold, chips, .04)
  put(new RoundedBoxGeometry(.34, .13, .2, 2, .03), mats.clay, res, .07); put(new RoundedBoxGeometry(.46, .1, .19, 2, .02), mats.steel, res, .05)
  return group
}

/* ---------- bubbles and splash drops ---------- */
export function createBubbles(count, rand, floor, time) {
  const a = new Float32Array(count * 3), b = new Float32Array(count * 2), src = [[1.8, .4], [-2.4, -2.8], [15, -1.6], [23, -4], [8, -5], [31, -6]]
  for (let i = 0; i < count; i++) { const s = src[i % src.length]; a.set([s[0] + (rand() - .5) * 1.3, 0, s[1] + (rand() - .5) * 1.3], i * 3); b.set([rand(), .4 + rand()], i * 2) }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(a, 3)); g.setAttribute('kind', new BufferAttribute(b, 2))
  const m = new Points(g, new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { time, px: { value: 800 } },
    vertexShader: `attribute vec2 kind; uniform float time,px; varying float o; void main(){ float l=fract(kind.x+time*.045*kind.y); vec3 p=position; p.y=${floor.toFixed(1)}+.8+l*9.6; p.x+=sin(time*1.8+kind.x*40.)*.16*l*2.; p.z+=cos(time*1.4+kind.x*31.)*.12;
      vec4 v=viewMatrix*vec4(p,1.); o=smoothstep(0.,.06,l)*smoothstep(1.,.9,l); gl_PointSize=min(60.,px*(.035+.065*kind.y*(.5+l))/-v.z); gl_Position=projectionMatrix*v; }`,
    fragmentShader: `varying float o; void main(){ vec2 q=gl_PointCoord*2.-1.; float r=length(q); if(r>1.) discard; float rim=smoothstep(.55,.95,r)*smoothstep(1.,.93,r); float glint=smoothstep(.3,.05,length(q-vec2(-.35,-.4)));
      gl_FragColor=vec4(vec3(.95,.84,.7),(rim*.6+glint*.9+.05)*o);
      #include <colorspace_fragment>
    }` })); m.frustumCulled = false; m.renderOrder = 6
  return m
}
export function createSplash(count, rand, time) {
  const a = new Float32Array(count * 3), b = new Float32Array(count)
  for (let i = 0; i < count; i++) { const t = rand() * 6.28, r = .5 + rand() * 1.9; a.set([Math.cos(t) * r, 2.4 + rand() * 4.6, Math.sin(t) * r], i * 3); b[i] = .4 + rand() }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(a, 3)); g.setAttribute('kind', new BufferAttribute(b, 1))
  const at = { value: new Vector4(0, 0, 0, -99) }
  const m = new Points(g, new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { time, at, px: { value: 800 } },
    vertexShader: `attribute float kind; uniform float time,px; uniform vec4 at; varying float o; void main(){ float t=(time-at.w)*1.35; vec3 p=at.xyz+vec3(position.x*t,position.y*t-5.2*t*t,position.z*t); o=step(0.,t)*step(t,1.9)*step(0.,p.y+.02);
      vec4 v=viewMatrix*vec4(p,1.); gl_PointSize=o*px*.075*kind/-v.z; gl_Position=projectionMatrix*v; }`,
    fragmentShader: `varying float o; void main(){ vec2 q=gl_PointCoord*2.-1.; float r=length(q); if(r>1.||o<.5) discard; vec3 c=mix(vec3(.93,.62,.46),vec3(.24,.12,.08),smoothstep(-.6,.8,q.y)); c+=smoothstep(.4,.1,length(q-vec2(-.3,-.35))); gl_FragColor=vec4(c,smoothstep(1.,.8,r));
      #include <colorspace_fragment>
    }` })); m.frustumCulled = false; m.renderOrder = 6; m.userData.at = at
  return m
}
