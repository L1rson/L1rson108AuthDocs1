import {
  WebGLRenderer, Scene, PerspectiveCamera, Mesh, Group, InstancedMesh, Object3D, Color, Vector2, Vector3, Vector4, Matrix4, Plane,
  ShaderMaterial, MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial, BufferGeometry, BufferAttribute, InstancedBufferAttribute,
  InstancedBufferGeometry, SphereGeometry, PlaneGeometry, CylinderGeometry, TorusGeometry, TubeGeometry, Raycaster, CapsuleGeometry, ExtrudeGeometry, Shape, Path,
  DirectionalLight, HemisphereLight, PMREMGenerator, WebGLRenderTarget, HalfFloatType, CanvasTexture, SRGBColorSpace,
  BackSide, DoubleSide, AdditiveBlending, NeutralToneMapping, FogExp2, PCFShadowMap, CatmullRomCurve3
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { noise, sky, caustic } from './world.glsl.js'
import { createBirds, createKeyFish, createKelp, createParts, createBubbles, createSplash } from './life.js'
import { createLens } from './lens.js'
import { lettering, decal, createShore, createMasts, createMist, createLanterns, createReef } from './place.js'

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const lerp = (a, b, t) => a + (b - a) * t
const FLOOR = -11

// Repeatable random numbers keep the landscape identical on every visit.
function seeded(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 } }

function duneHeight(x, z) {
  const d = -z
  const shore = 7.4 + Math.sin(x * .11) * 1.5 + Math.sin(x * .047 + 1.3) * 2
  const rise = Math.max(0, d - shore)
  const under = Math.min(0, d - shore)
  const swell = 1 + .55 * Math.sin(x * .085 + d * .05 + .8) + .3 * Math.sin(x * .19 - d * .08)
  return under * .22 + (1 - Math.exp(-rise * .11)) * 3.1 * swell + Math.max(0, d - 26) * .02
}

// Camera, look target and where the subject should sit on wide screens (-1 left, 1 right).
const STATIONS = [
  { p: [0, 1.9, 11.8], t: [0, 1.75, -2], side: .3 },
  { p: [3.4, -5.6, 8.6], t: [2.5, -9.9, -1], side: .4 },
  { p: [13.4, -4.4, 6.6], t: [15, -9.3, -1.5], side: -.4 },
  { p: [24.6, -7.6, 12.2], t: [27.4, -6, -3], side: .4 },
  { p: [40, 1.7, 9.9], t: [40.4, 1.95, -2], side: -.36 },
  { p: [63, 2.2, 14.5], t: [63.5, 2.75, -4], side: .36 }
]

function roundedRect(w, h, r) {
  const s = new Shape(), x = -w / 2, y = -h / 2
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0)
  s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2)
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI)
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5)
  return s
}
const slab = (w, h, d, r, bevel = .03) => {
  const g = new ExtrudeGeometry(roundedRect(w - bevel * 2, h - bevel * 2, r), { depth: d - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 10 })
  g.translate(0, 0, -(d - bevel * 2) / 2)
  return g
}
const box = (w, h, d, r = .05) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01))

// Superellipsoid, bent around the face: the body of the headset.
function visorGeometry(a, b, c, bend, front = .42) {
  const g = new SphereGeometry(1, 96, 64), p = g.attributes.position
  const e = (v, n) => Math.sign(v) * Math.pow(Math.abs(v), n)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z) || 1e-6
    const lat = Math.asin(clamp(y, -1, 1)), lon = Math.atan2(z, x)
    const X = a * e(Math.cos(lat), front) * e(Math.cos(lon), .62)
    const Y = b * e(Math.sin(lat), front)
    let Z = c * e(Math.cos(lat), front) * e(Math.sin(lon), .62)
    Z -= bend * X * X
    // relief for the nose
    const nose = Math.exp(-(X * X) / .09) * smooth(.05, -b, Y)
    p.setXYZ(i, X, Y + nose * .24, Z)
  }
  g.computeVertexNormals()
  // weld the seam normals so clearcoat reflections stay continuous
  const n = g.attributes.normal, w = 97
  for (let j = 0; j <= 64; j++) {
    const i = j * w, k = i + 96
    const v = new Vector3().fromBufferAttribute(n, i).add(new Vector3().fromBufferAttribute(n, k)).normalize()
    n.setXYZ(i, v.x, v.y, v.z); n.setXYZ(k, v.x, v.y, v.z)
  }
  return g
}

export function createScene(canvas, opts = {}) {
  const small = opts.small ?? false
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.still })
  renderer.toneMapping = NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  renderer.localClippingEnabled = false

  const scene = new Scene()
  const camera = new PerspectiveCamera(38, 1, .1, 400)
  const time = { value: 0 }, submerged = { value: 0 }, night = { value: 0 }, touch = { value: new Vector3(0, 0, 0) }
  const RIPPLES = small ? 5 : 9, ripples = { value: Array.from({ length: RIPPLES }, () => new Vector4(0, 0, -99, 0)) }
  const fog = scene.fog = new FogExp2(0xe9b79c, .01)
  const fogAir = new Color(.8, .4, .27), fogSea = new Color(.036, .05, .035)
  const rand = seeded(108), rand2 = seeded(1080)
  const lens = createLens(renderer, time); if (small) lens.quality = 1

  // ---------- sky ----------
  const skyMat = new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: { submerged, night, time },
    vertexShader: `varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`,
    fragmentShader: `${noise}${sky} uniform float submerged,time; varying vec3 d;
      void main(){ vec3 n=normalize(d); vec3 c=skyColor(n);
        float az=atan(n.x,-n.z); float bands=fbm(vec2(az*2.4+time*.012+n.y*3.,n.y*24.-time*.006)); float low=smoothstep(.55,.05,n.y)*smoothstep(-.02,.06,n.y);
        float strata=smoothstep(.46,.72,bands); c=mix(c,mix(vec3(.93,.55,.38),vec3(.20,.065,.04),night),strata*low*.55); c+=vec3(.12,.06,.03)*(bands-.5)*low*(1.-night*.6);
        vec2 sp=vec2(az*58.,n.y*74.); vec2 id=floor(sp); float st=cell(id); vec2 off=vec2(cell(id+3.1),cell(id+7.7))*.7+.15; float tw=.6+.4*sin(time*(1.+st*3.)+st*80.);
        c+=vec3(1.,.9,.76)*step(.955,st)*smoothstep(.11,.0,length(fract(sp)-off))*tw*night*smoothstep(.05,.3,n.y)*1.6;
        vec3 sea=mix(vec3(.018,.028,.02),vec3(.10,.125,.085),smoothstep(-.35,.75,n.y));
        c=mix(c,sea,submerged); c+=(hash(gl_FragCoord.xy)-.5)*.014;
        gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>

      }`
  })
  const dome = new Mesh(new SphereGeometry(1, 48, 32), skyMat)
  dome.frustumCulled = false; dome.renderOrder = -10
  scene.add(dome)

  // Environment light comes from the same sky, plus softboxes that give product-grade highlights.
  const pmrem = new PMREMGenerator(renderer), envScene = new Scene()
  const envDome = new Mesh(new SphereGeometry(20, 32, 24), new ShaderMaterial({ side: BackSide, uniforms: { night: { value: 0 } }, vertexShader: `varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `${sky} varying vec3 d; void main(){ vec3 n=normalize(d); vec3 c=n.y>0.?skyColor(n):mix(vec3(.42,.2,.13),vec3(.07,.06,.05),smoothstep(0.,-.5,n.y)); gl_FragColor=vec4(c,1.); }` }))
  envScene.add(envDome)
  const softbox = (x, y, z, w, h, k) => { const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(k, k * .95, k * .86), side: DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); envScene.add(m) }
  softbox(-9, 9, 7, 9, 3, 7); softbox(11, 5, 6, 2.2, 9, 5); softbox(0, 14, -4, 12, 4, 4)
  scene.environment = pmrem.fromScene(envScene, .015).texture

  const sun = new DirectionalLight(0xffd9bd, 2.6)
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -.0006; sun.shadow.normalBias = .03; sun.shadow.radius = 5
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 50 })
  scene.add(sun, sun.target)
  const hemi = new HemisphereLight(0xf6e6d4, 0x6b3a28, .5); scene.add(hemi)

  // ---------- dunes ----------
  const duneMat = new ShaderMaterial({
    uniforms: { fogColor: { value: fogAir }, clipY: { value: -1e3 }, night },
    vertexShader: `varying vec3 w; varying vec3 nrm; void main(){ vec4 q=modelMatrix*vec4(position,1.); w=q.xyz; nrm=normal; gl_Position=projectionMatrix*viewMatrix*q; }`,
    fragmentShader: `${noise}${sky} uniform vec3 fogColor; uniform float clipY; varying vec3 w; varying vec3 nrm;
      void main(){ if(w.y<clipY) discard; if(abs(w.x-63.9)<1.1&&w.z<-3.9&&w.z>-19.) discard; vec3 n=normalize(nrm);
        float l=clamp(dot(n,normalize(vec3(-.5,.55,-.1))),0.,1.);
        float g=fbm(w.xz*vec2(3.,1.3))*.5+hash(floor(w.xz*26.))*.32;
        vec3 c=mix(vec3(.16,.035,.022),vec3(.70,.24,.13),l*.75+g*.4);
        c=mix(c,vec3(.78,.36,.22),smoothstep(12.,38.,-w.z)*.7);
        c=mix(vec3(.10,.035,.025),c,smoothstep(-.05,.55,w.y));
        c*=mix(vec3(1.),vec3(.12,.13,.14),night);
        float f=1.-exp(-pow(length(w-cameraPosition)*.0135,2.));
        c=mix(c,skyColor(vec3(normalize(w-cameraPosition).x,.035,normalize(w-cameraPosition).z)),f);
        c+=(hash(gl_FragCoord.xy)-.5)*.014;
        gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>

      }`
  })
  const air = new Group(); scene.add(air)
  {
    const nx = 260, nz = 84, g = new PlaneGeometry(190, 60, nx, nz); g.rotateX(-Math.PI / 2); g.translate(33, 0, -35)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) p.setY(i, duneHeight(p.getX(i), p.getZ(i)))
    g.computeVertexNormals(); air.add(new Mesh(g, duneMat))
  }
  // Far ridgelines: olive against the warm sky.
  const ridge = (z, h, seed, c, haze) => {
    const g = new PlaneGeometry(900, 1, 560, 12), p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), top = h * (.55 + .3 * Math.sin(x * .021 + seed) + .22 * Math.sin(x * .047 + seed * 2.1) + .05 * Math.sin(x * .13 + seed))
      p.setXYZ(i, x + 27, (p.getY(i) + .5) * Math.max(1, top) , z)
    }
    const m = new Mesh(g, new ShaderMaterial({ uniforms: { c: { value: new Color(...c) }, haze: { value: haze }, h: { value: h }, night, clipY: duneMat.uniforms.clipY },
      vertexShader: `varying vec3 w; varying vec2 u; void main(){ w=position; u=uv; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
      fragmentShader: `${noise}${sky} uniform vec3 c; uniform float haze,h,clipY; varying vec3 w; varying vec2 u;
        void main(){ if(w.y<clipY) discard; vec3 d=normalize(w-cameraPosition); vec3 s=skyColor(vec3(d.x,.05,d.z));
          float g=fbm(w.xy*vec2(.5,1.2)); vec3 k=c*(.72+.45*u.y+.22*(g-.5)); k*=mix(1.,.2,night); k=mix(k,s,haze+(1.-u.y)*.38);
          k+=(hash(gl_FragCoord.xy)-.5)*.014; gl_FragColor=vec4(k,1.);
#include <colorspace_fragment>

        }` }))
    air.add(m)
  }
  ridge(-150, 30, 4.4, [.24, .29, .23], .42)
  ridge(-105, 19, 1.7, [.13, .16, .11], .24)
  ridge(-76, 11, 6.1, [.33, .10, .055], .16)

  // ---------- grass ----------
  const bladeCount = small ? 30000 : 104000
  const grassGeo = new InstancedBufferGeometry()
  {
    grassGeo.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -.72, .5, 0, .72, .5, 0, 0, 1, 0]), 3))
    grassGeo.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4])
    const a = new Float32Array(bladeCount * 4), b = new Float32Array(bladeCount * 2)
    let i = 0, guard = 0
    while (i < bladeCount && guard++ < bladeCount * 12) {
      const x = -27 + rand() * 118, z = -6 - Math.pow(rand(), 1.75) * 27, y = duneHeight(x, z)
      if (y < .03) continue
      a.set([x, y - .03, z, rand() * 6.28], i * 4); b.set([.45 + rand() * .75, rand()], i * 2); i++
    }
    grassGeo.instanceCount = i
    grassGeo.setAttribute('seat', new InstancedBufferAttribute(a, 4)); grassGeo.setAttribute('kind', new InstancedBufferAttribute(b, 2))
  }
  const grassMat = new ShaderMaterial({
    side: DoubleSide, uniforms: { time, night, touch },
    vertexShader: `${noise} attribute vec4 seat; attribute vec2 kind; uniform float time; uniform vec3 touch; varying float v; varying float k; varying float far; varying vec3 w; varying float patchy;
      void main(){ float h=position.y; v=h; k=kind.y; float ca=cos(seat.w),sa=sin(seat.w);
        float dist=length(seat.xyz-cameraPosition); float width=.013+.0011*dist;
        vec3 p=vec3(position.x*width*ca,0.,position.x*width*sa*.4);
        float gust=vnoise(seat.xz*.22+vec2(time*.55,time*.16))-.35;
        patchy=vnoise(seat.xz*.35+4.);
        float tall=kind.x*(.55+patchy*.95);
        float wave=smoothstep(.55,1.,sin(seat.x*.16+seat.z*.1-time*.85)); vec2 away=seat.xz-touch.xy; float near=touch.z*smoothstep(3.6,.2,length(away));
        vec2 lean=vec2(ca,sa)*.34+vec2(1.,.12)*(gust*.85+wave*.55)+normalize(away+.001)*near*1.15;
        p.xz+=lean*h*h*tall; p.y=h*tall*(1.-.18*dot(lean,lean)); p+=seat.xyz; w=p; far=dist;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: `${noise}${sky} varying float v; varying float k; varying float far; varying vec3 w; varying float patchy;
      void main(){ if(abs(w.x-63.9)<1.1&&w.z<-3.9&&w.z>-19.) discard; vec3 root=vec3(.11,.024,.017), body=mix(vec3(.42,.075,.04),vec3(.60,.15,.075),patchy), tip=mix(vec3(.90,.36,.20),vec3(.98,.62,.42),k);
        vec3 c=mix(root,body,smoothstep(0.,.55,v)); c=mix(c,tip,smoothstep(.42,1.,v)*(.25+.75*patchy)); c*=.8+.3*k; c*=mix(vec3(1.),vec3(.12,.12,.13),night);
        float f=1.-exp(-pow(far*.0175,2.)); vec3 d=normalize(w-cameraPosition); c=mix(c,skyColor(vec3(d.x,.04,d.z)),f);
        gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>

      }`
  })
  const grass = new Mesh(grassGeo, grassMat); grass.frustumCulled = false; air.add(grass)
  const fullBlades = grassGeo.instanceCount

  // ---------- water ----------
  const mirrorRT = new WebGLRenderTarget(8, 8, { type: HalfFloatType, samples: small ? 0 : 2 })
  const mirrorCam = new PerspectiveCamera(), mirrorMatrix = { value: new Matrix4() }
  const waterMat = new ShaderMaterial({
    side: DoubleSide, defines: { RN: RIPPLES }, uniforms: { mirror: { value: mirrorRT.texture }, mirrorMatrix, time, night, rip: ripples },
    vertexShader: `uniform mat4 mirrorMatrix; varying vec4 m; varying vec3 w; void main(){ vec4 q=modelMatrix*vec4(position,1.); w=q.xyz; m=mirrorMatrix*q; gl_Position=projectionMatrix*viewMatrix*q; }`,
    fragmentShader: `${noise}${sky} uniform sampler2D mirror; uniform float time; uniform vec4 rip[RN]; varying vec4 m; varying vec3 w;
      vec2 ripple(vec2 p){ float e=.06; float a=fbm(p),b=fbm(p+vec2(e,0.)),c=fbm(p+vec2(0.,e)); return vec2(b-a,c-a)/e; }
      void main(){ vec3 toEye=cameraPosition-w; float dist=length(toEye); toEye/=dist;
        vec2 p=w.xz*vec2(.55,1.5);
        vec2 n=ripple(p+vec2(time*.05,time*.12))*.5+ripple(p*2.7-vec2(time*.09,-time*.05))*.24;
        vec2 ring=vec2(0.); for(int i=0;i<RN;i++){ vec4 q=rip[i]; float age=time-q.z; if(age<0.||age>5.) continue; vec2 dv=w.xz-q.xy; float dd=length(dv)+.001; float front=age*2.3;
          float env=exp(-pow((dd-front)*1.1,2.))*exp(-age*.95)*q.w; ring+=dv/dd*sin((dd-front)*7.5)*env; }
        n+=ring*1.5;
        if(gl_FrontFacing){
          float calm=1./(1.+dist*.05);
          vec2 uv=m.xy/m.w; uv+=n*vec2(.022,.05)*calm;
          vec3 r=texture2D(mirror,clamp(uv,.002,.998)).rgb;
          float fres=.3+.7*pow(1.-max(toEye.y,0.),2.4);
          vec3 deep=mix(vec3(.035,.032,.022),vec3(.006,.009,.008),night);
          vec3 c=mix(deep,r*vec3(.93,.86,.82),fres);
          float line=smoothstep(.5,.9,n.x*.8+n.y*.5)*calm; c+=vec3(1.,.8,.66)*line*.16*(1.-night*.8)+vec3(1.,.72,.52)*clamp(ring.x+ring.y,0.,1.)*.3;
          float f=1.-exp(-pow(dist*.0125,2.)); c=mix(c,skyColor(vec3(-toEye.x,.03,-toEye.z)),f*.8);
          c+=(hash(gl_FragCoord.xy)-.5)*.014; gl_FragColor=vec4(c,1.);
        } else {
          // Seen from below: a bright window straight up, total internal reflection past the critical angle.
          vec3 d=-toEye; float up=clamp(d.y+n.x*.07+n.y*.05,0.,1.);
          float window=smoothstep(.55,.82,up);
          vec3 c=mix(vec3(.035,.05,.035),vec3(.13,.15,.10),up*1.2); c+=vec3(.75,.55,.4)*window*.75;
          c+=vec3(.7,.6,.45)*pow(clamp(vnoise(p*1.6+n*1.4+time*.15),0.,1.),5.)*.35*(.3+up);
          c=mix(c,vec3(.037,.051,.036),1.-exp(-dist*.028)); gl_FragColor=vec4(c,1.);
        }
       
#include <colorspace_fragment>

      }`
  })
  const water = new Mesh(new PlaneGeometry(700, 500), waterMat); water.rotation.x = -Math.PI / 2; water.position.set(27, 0, -60); scene.add(water)

  // ---------- materials ----------
  // Fine wear: handled plastic, brushed metal and cast edges, computed in object space so nothing repeats.
  const grainV = 'varying vec3 vOp;', grainF = `varying vec3 vOp;
    float h3(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
    float n3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }`
  const wear = (s, scale, bump, streak) => {
    if (small) return
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + grainV).replace('#include <begin_vertex>', '#include <begin_vertex>\nvOp=position;\n#ifdef USE_INSTANCING\nvOp+=instanceMatrix[3].xyz*.7;\n#endif')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + grainF)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        { float a=n3(vOp*${(scale * 2.2).toFixed(1)}), b=n3(vOp*vec3(${(scale * 1.5).toFixed(1)},${(scale * (streak ? 26 : 9)).toFixed(1)},${(scale * 9).toFixed(1)})); roughnessFactor=clamp(roughnessFactor*(.72+.5*a+.22*b),.03,1.); diffuseColor.rgb*=.9+.17*n3(vOp*${(scale * .8).toFixed(1)}); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 q=vOp*${(scale * 11).toFixed(1)}; float far=1./(1.+length(vViewPosition)*.12); normal=normalize(normal+(vec3(n3(q),n3(q+17.),n3(q+31.))-.5)*${bump.toFixed(3)}*far); }`)
  }
  const fine = (m, scale = 3, bump = .1, streak = false) => { m.onBeforeCompile = s => wear(s, scale, bump, streak); m.customProgramCacheKey = () => `fine${scale}${bump}${streak}`; return m }
  const wet = (m, motion = '', glow = '') => { // caustics on anything below the surface
    m.onBeforeCompile = s => {
      s.uniforms.uTime = time; s.uniforms.uSub = submerged
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn; varying float vId; uniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${motion}`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vId=0.; vec4 wpp=vec4(transformed,1.); vec3 wnn=objectNormal;
          #ifdef USE_INSTANCING
          vId=fract(sin(dot(instanceMatrix[3].xz,vec2(12.99,78.23)))*43758.5); wpp=instanceMatrix*wpp; wnn=mat3(instanceMatrix)*wnn;
          #endif
          vWp=(modelMatrix*wpp).xyz; vWn=normalize(mat3(modelMatrix)*wnn);`)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${caustic} uniform float uTime,uSub; varying vec3 vWp; varying vec3 vWn; varying float vId;`)
        .replace('#include <opaque_fragment>', `${glow}\noutgoingLight+=diffuseColor.rgb*vec3(1.,.86,.66)*caustic(vWp.xz*1.15,uTime)*max(vWn.y,0.)*uSub*1.1;\n#include <opaque_fragment>`)
    }
    const before = m.onBeforeCompile; m.onBeforeCompile = s => { before(s); wear(s, 2.4, m.metalness > .8 ? .07 : .16, m.metalness > .8) }
    m.customProgramCacheKey = () => motion + glow + (m.metalness > .8)
    return m
  }
  const bone = fine(new MeshPhysicalMaterial({ color: 0xeee5d6, roughness: .34, clearcoat: .6, clearcoatRoughness: .2 }), 4, .05)
  const glassBlack = new MeshPhysicalMaterial({ color: 0x0c0d0a, roughness: .09, clearcoat: 1, clearcoatRoughness: .03, envMapIntensity: 1.25 })
  const foam = fine(new MeshStandardMaterial({ color: 0x1d1f1a, roughness: .96 }), 9, .5)
  const strapMat = fine(new MeshStandardMaterial({ color: 0xa02e23, roughness: .78 }), 14, .55)
  const terracotta = fine(new MeshPhysicalMaterial({ color: 0xa02e23, roughness: .42, clearcoat: .35, clearcoatRoughness: .3 }), 4, .07)
  const gold = wet(new MeshStandardMaterial({ color: 0xe8a26c, metalness: 1, roughness: .27 }))
  const olive = wet(new MeshStandardMaterial({ color: 0x4a5142, roughness: .55, metalness: .25 }))
  const oliveDark = wet(new MeshStandardMaterial({ color: 0x2b3027, roughness: .5, metalness: .35 }))
  const steel = wet(new MeshStandardMaterial({ color: 0xb7b6a6, metalness: .92, roughness: .32 }))
  const paper = wet(new MeshStandardMaterial({ color: 0xf3ecdd, roughness: .62 }))
  const clay = wet(new MeshStandardMaterial({ color: 0xb8402f, roughness: .5 }))
  const pane = new MeshPhysicalMaterial({ color: 0xf6d9c4, roughness: .06, transparent: true, opacity: .2, side: DoubleSide, depthWrite: false, envMapIntensity: 1.6 })

  const add = (parent, geo, mat, x = 0, y = 0, z = 0, cast = true) => { const m = new Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = cast; parent.add(m); return m }

  // ---------- headset (the client) ----------
  // Built in layers along its own depth, so it can come apart and show what is inside.
  const headset = new Group(); scene.add(headset)
  const layer = {}, irises = [], fans = []
  {
    for (const k of ['cams', 'face', 'frame', 'board', 'optics', 'shell', 'pad', 'strap']) { layer[k] = new Group(); headset.add(layer[k]) }
    const face = add(layer.face, visorGeometry(1.33, .6, .47, .15), glassBlack, 0, .005, .085); face.scale.z = 1.04
    const pill = new CapsuleGeometry(.095, .2, 8, 20), barrel = new CylinderGeometry(.056, .062, .05, 32), ringG = new TorusGeometry(.056, .009, 10, 36), pupil = new SphereGeometry(.036, 20, 16)
    for (const x of [-.86, 0, .86]) {
      const z = .575 - .15 * x * x - Math.abs(x) * .02, g = new Group(); g.position.set(x, .02, z); g.rotation.y = x * .3; layer.cams.add(g)
      const p = add(g, pill, bone); p.scale.z = .42
      for (const y of [-.085, .085]) {
        const l = add(g, barrel, glassBlack, 0, y, .032); l.rotation.x = Math.PI / 2
        add(g, ringG, terracotta, 0, y, .056)
        const e = add(g, pupil, new MeshPhysicalMaterial({ color: 0x7d2119, roughness: .08, clearcoat: 1, metalness: .4 }), 0, y, .046); irises.push(e)
      }
    }
    // inner frame, heat spreader and vents
    add(layer.frame, visorGeometry(1.29, .57, .4, .15), olive, 0, .005, .03)
    for (let i = 0; i < 13; i++) add(layer.frame, box(.035, .26, .05, .012), oliveDark, -.84 + i * .14, .16, .425 - .15 * (i * .14 - .84) ** 2)
    // mainboard: the same processor the scroll follows into the water
    const board = layer.board
    const bs = roundedRect(2.3, .92, .18), notch = new Path(); notch.absarc(0, -.36, .17, 0, Math.PI * 2, true); bs.holes.push(notch)
    const bg = new ExtrudeGeometry(bs, { depth: .04, bevelSize: .01, bevelThickness: .01, bevelSegments: 1, curveSegments: 14 }); bg.translate(0, 0, .1); add(board, bg, new MeshStandardMaterial({ color: 0x3d4836, roughness: .5, metalness: .3 }))
    const bits = new InstancedMesh(box(.07, .05, .045, .01), gold, 90), d = new Object3D(); let n = 0
    for (let i = 0; i < 90; i++) { const x = -1.02 + (i % 18) * .12, y = -.32 + Math.floor(i / 18) * .16; if (Math.abs(x) < .36 && Math.abs(y) < .3) { d.scale.setScalar(.001) } else d.scale.setScalar(.6 + rand() * .7); d.position.set(x, y, .17); d.updateMatrix(); bits.setMatrixAt(n++, d.matrix) }
    bits.castShadow = true; board.add(bits)
    for (const x of [-.78, .78]) {
      const f = new Group(); f.position.set(x, .04, .2); board.add(f)
      const rim = add(f, new TorusGeometry(.25, .028, 12, 48), bone); rim.scale.z = 1.5
      const spin = new Group(); f.add(spin); fans.push(spin); add(spin, new CylinderGeometry(.07, .07, .07, 24), terracotta).rotation.x = Math.PI / 2
      for (let k = 0; k < 9; k++) { const b = add(spin, box(.15, .055, .012, .005), foam, Math.cos(k / 9 * 6.283) * .15, Math.sin(k / 9 * 6.283) * .15, 0); b.rotation.set(.6, 0, k / 9 * 6.283) }
    }
    for (const x of [-.55, .55]) {
      const o = new Group(); o.position.set(x, 0, 0); layer.optics.add(o)
      add(o, new CylinderGeometry(.36, .31, .3, 48, 1, false), foam, 0, 0, -.02).rotation.x = Math.PI / 2
      const gl = add(o, new SphereGeometry(.33, 40, 24), glassBlack, 0, 0, .1); gl.scale.z = .34
      add(o, new TorusGeometry(.345, .022, 12, 56), gold, 0, 0, .135)
    }
    add(layer.shell, visorGeometry(1.42, .7, .52, .16), bone)
    add(layer.shell, visorGeometry(1.31, .59, .5, .15), foam, 0, .005, .035)
    for (let i = 0; i < 9; i++) add(layer.shell, box(.05, .035, .3, .012), foam, -.32 + i * .08, .69, .02)
    add(layer.shell, box(.2, .05, .1, .02), terracotta, .62, .665, .08)
    const brand = decal('L1rson108', .62, { size: 150, w: 1024, h: 256, color: '#8f8574', font: 'Georgia, serif', weight: 700, spacing: '-6px' }); brand.position.set(0, .7, .1); brand.rotation.x = -Math.PI / 2 + .22; layer.shell.add(brand)
    for (const [x, y] of [[-1.05, .36], [1.05, .36], [-1.05, -.36], [1.05, -.36]]) { const z = .56 - .15 * x * x; const sc = add(layer.frame, new CylinderGeometry(.045, .045, .03, 6), gold, x, y, z - .2); sc.rotation.x = Math.PI / 2 }
    const pad = add(layer.pad, visorGeometry(1.18, .58, .3, .12), foam, 0, 0, -.5); pad.scale.set(1, 1, 1.1)
    for (const s of [-1, 1]) {
      const arm = add(layer.strap, box(.13, .3, 1.15, .06), bone, s * 1.36, .02, -.82); arm.rotation.y = s * .07
      add(layer.strap, new CylinderGeometry(.13, .13, .16, 32), terracotta, s * 1.41, .02, -1.22).rotation.z = Math.PI / 2
      for (let k = 0; k < 5; k++) add(layer.strap, box(.02, .16, .022, .006), foam, s * 1.44, .02, -.62 - k * .06)
      add(layer.strap, new TorusGeometry(.085, .012, 8, 28), gold, s * 1.495, .02, -1.22).rotation.y = Math.PI / 2
    }
    const strap = (curve, w, t) => {
      const N = 72, g = new BufferGeometry(), pos = [], idx = []
      for (let i = 0; i <= N; i++) {
        const c = curve(i / N), c2 = curve(Math.min(1, i / N + .001)), c1 = curve(Math.max(0, i / N - .001))
        const tan = c2.p.clone().sub(c1.p).normalize(), up = c.up, out = tan.clone().cross(up).normalize()
        for (const [a, b] of [[-w, -t], [w, -t], [w, t], [-w, t]]) { const v = c.p.clone().addScaledVector(up, a).addScaledVector(out, b); pos.push(v.x, v.y, v.z) }
        if (i < N) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + (k + 1) % 4; idx.push(a, b, a + 4, b, b + 4, a + 4) }
      }
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx)
      const h = g.toNonIndexed(); h.computeVertexNormals(); return h
    }
    const m = strapMat.clone(); m.side = DoubleSide
    add(layer.strap, strap(u => { const a = Math.PI * u; return { p: new Vector3(Math.cos(a) * 1.4, .02 - Math.sin(a) * .1, -1.2 - Math.sin(a) * 1.75), up: new Vector3(0, 1, 0) } }, .17, .035), m)
    add(layer.strap, strap(u => { const a = Math.PI * u; return { p: new Vector3(0, .5 + Math.sin(a) * 1.0 - u * .5, -.35 - (1 - Math.cos(a)) * 1.28), up: new Vector3(1, 0, 0) } }, .14, .03), m)
    for (const s of [-1, 1]) { const tag = decal(s > 0 ? 'Android / Quest' : 'VR', .5, { size: 120, color: '#8f8574' }); tag.position.set(s * 1.435, .02, -.36); tag.rotation.y = s * Math.PI / 2; layer.strap.add(tag) }
    for (let i = 0; i < 16; i++) { const a = Math.PI * (.08 + i / 16 * .84); const t = add(layer.strap, box(.2, .012, .03, .004), bone, 0, .5 + Math.sin(a) * 1.0 - a / Math.PI * .5 + .034, -.35 - (1 - Math.cos(a)) * 1.28); t.rotation.x = -(Math.PI / 2 - a) }
  }
  const spread = { cams: 3.9, face: 3.0, frame: 2.15, board: 1.4, optics: .72, shell: 0, pad: -.6, strap: -1.05 }
  // flat cables stay attached and pay out as the layers separate
  const ribbons = []
  for (const [x, y, w, a, b, c] of [[-.72, -.3, .15, 'board', 'cams', 0xb8402f], [.72, -.3, .15, 'board', 'cams', 0xe8a26c], [-.2, .37, .2, 'board', 'shell', 0xe8a26c], [.45, .36, .12, 'board', 'shell', 0xb8402f], [0, -.12, .26, 'frame', 'board', 0x5b6452]]) {
    const N = 22, g = new PlaneGeometry(w, 1, 6, N), m = new Mesh(g, new MeshStandardMaterial({ color: c, roughness: .4, metalness: .25, side: DoubleSide, map: ribbonMap() })); m.castShadow = true; m.frustumCulled = false; headset.add(m); ribbons.push({ m, x, y, w, a, b, N })
  }
  function ribbonMap() { const c = document.createElement('canvas'); c.width = 64; c.height = 4; const x = c.getContext('2d'); for (let i = 0; i < 64; i++) { x.fillStyle = i % 8 < 5 ? '#fff' : '#8a7f70'; x.fillRect(i, 0, 1, 4) } const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t }
  function layRibbons(o) {
    for (const r of ribbons) {
      r.m.visible = o > .04; if (o <= .04) continue
      const z0 = layer[r.a].position.z + .16, z1 = layer[r.b].position.z + (r.b === 'cams' ? .3 : .12), p = r.m.geometry.attributes.position, len = Math.abs(z1 - z0), slack = .1 + .16 * Math.sin(Math.min(1, o * 1.5) * Math.PI)
      for (let i = 0; i <= r.N; i++) { const u = i / r.N, e = u * u * (3 - 2 * u), z = z0 + (z1 - z0) * u, y = r.y - Math.sin(u * Math.PI) * slack * Math.min(1, len) + Math.sin(u * Math.PI * 3 + time.value * 1.6 + r.x) * .025 * o; for (let k = 0; k <= 6; k++) p.setXYZ(i * 7 + k, r.x + (k / 6 - .5) * r.w * (1 - .1 * Math.sin(e * Math.PI)), y + (r.y > 0 ? 1 : -1) * .02 * Math.sin(k), z) }
      p.needsUpdate = true; r.m.geometry.computeVertexNormals()
    }
  }
  function openHeadset(o) { layRibbons(o); openLayers(o) }
  function openLayers(o) { for (const k in spread) { layer[k].position.z = spread[k] * o; layer[k].rotation.z = o * spread[k] * .03 } layer.cams.position.y = o * .16; layer.board.position.y = -o * .05 }

  // The processor that falls out: a small twin of the one on the sea floor.
  const drop = new Group(); scene.add(drop)
  {
    add(drop, box(.62, .05, .46, .015), oliveDark); add(drop, box(.55, .04, .39, .01), olive, 0, .04, 0); add(drop, box(.24, .1, .24, .015), terracotta, .13, .09, .05)
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) add(drop, box(.03, .02, .08, .005), gold, -.24 + i * .08, -.01, s * .25)
    for (let i = 0; i < 9; i++) add(drop, box(.06, .05 + (i % 3) * .03, .06, .008), olive, -.22 + (i % 3) * .08, .07, -.13 + Math.floor(i / 3) * .08)
  }

  // ---------- sea floor: a circuit board ----------
  const sea = new Group(); scene.add(sea)
  {
    const g = new PlaneGeometry(320, 180, 1, 1); g.rotateX(-Math.PI / 2)
    const floorMat = wet(new MeshStandardMaterial({ color: 0x343a2e, roughness: .82, metalness: .1 }), '', `{ vec2 g=vWp.xz*1.6; vec2 f=abs(fract(g)-.5); vec2 cell2=floor(g); float r1=fract(sin(dot(cell2,vec2(12.9,78.2)))*43758.5);
      float via=smoothstep(.13,.1,length(fract(g)-.5))*step(.8,r1); float bore=smoothstep(.06,.04,length(fract(g)-.5))*step(.8,r1); float fade=1./(1.+length(vWp-cameraPosition)*.07);
      outgoingLight=mix(outgoingLight,vec3(.42,.22,.11),via*.75*fade)*(1.-bore*.8*fade); float seam=smoothstep(.018,.0,min(abs(fract(vWp.x*.125)-.5),abs(fract(vWp.z*.125)-.5))*8.-.0); outgoingLight*=1.-seam*.35*fade; }`)
    const f = add(sea, g, floorMat, 26, FLOOR, -10); f.castShadow = false
    // Traces run between the real stations: processor, secure element, certificate chain.
    const traceGeo = box(1, .05, .07, .02), traces = [], dummy = new Object3D()
    const seg = (x1, z1, x2, z2) => traces.push([x1, z1, x2, z2])
    const route = pts => { for (let i = 1; i < pts.length; i++) seg(...pts[i - 1], ...pts[i]) }
    for (let i = 0; i < 9; i++) { const z = -2.6 + i * .42, k = Math.abs(i - 4) * .12; route([[5, z], [7.4 + k, z], [8.6 + k, z - 1.2], [12.6, z - 1.2]]) }
    for (let i = 0; i < 7; i++) { const z = -3.6 + i * .42; route([[17, z], [19 + i * .3, z], [20.4 + i * .3, z + 1.4], [25, z + 1.4]]) }
    for (let i = 0; i < 9; i++) { const x = -1.9 + i * .42; route([[x, 2.4], [x, 4.6 + i * .25], [x - 3, 7.6 + i * .25], [x - 3, 20]]) }
    for (let i = 0; i < 9; i++) { const x = -1.9 + i * .42; route([[x, -3.2], [x, -6 - i * .25], [x + 5, -11 - i * .25], [x + 5, -34]]) }
    for (let i = 0; i < 8; i++) { const z = -2.5 + i * .42; route([[-3.4, z], [-4.6 - i * .3, z], [-14 - i * .3, z - 9.4], [-34, z - 9.4]]) }
    const live = wet(new MeshStandardMaterial({ color: 0xe8a26c, metalness: 1, roughness: .27 }), '', `float run=(abs(vWp.x-1.)+abs(vWp.z))*.13-uTime*.5+vId*3.; float head=pow(fract(-run),14.); outgoingLight+=vec3(1.,.46,.2)*(head*2.6+pow(fract(-run),3.)*.22);`)
    const im = new InstancedMesh(traceGeo, live, traces.length); im.receiveShadow = true
    traces.forEach(([a, b, c, d], i) => { const L = Math.hypot(c - a, d - b); dummy.position.set((a + c) / 2, FLOOR + .015, (b + d) / 2); dummy.rotation.set(0, -Math.atan2(d - b, c - a), 0); dummy.scale.set(L + .05, 1, 1); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix) })
    im.frustumCulled = false; sea.add(im)
  }

  // Main processor. The open blocks are the normal world; the walled quarter is the secure world.
  const teeCore = new Group()
  {
    const g = new Group(); g.position.set(1.1, FLOOR, -.4); sea.add(g)
    add(g, box(7.6, .5, 5.4, .12), oliveDark, 0, .25, 0)
    add(g, box(6.9, .16, 4.7, .06), olive, 0, .56, 0)
    const pinG = box(.17, .1, .62, .03), n = 26, pins = new InstancedMesh(pinG, gold, n * 2 + 20), d = new Object3D()
    let k = 0
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) { d.position.set(-3.5 + i * .28, .1, s * 2.9); d.rotation.set(0, 0, 0); d.updateMatrix(); pins.setMatrixAt(k++, d.matrix) }
    for (let i = 0; i < 10; i++) for (const s of [-1, 1]) { d.position.set(s * 4, .1, -2.0 + i * .44); d.rotation.set(0, Math.PI / 2, 0); d.updateMatrix(); pins.setMatrixAt(k++, d.matrix) }
    pins.castShadow = pins.receiveShadow = true; pins.frustumCulled = false; g.add(pins)
    const blocks = []
    for (let x = 0; x < 11; x++) for (let z = 0; z < 8; z++) {
      const X = -3.1 + x * .56, Z = -2.0 + z * .56
      if (X > .05 && Z > -1.0) continue
      blocks.push([X, Z, .12 + Math.pow(rand(), 2) * .75, rand()])
    }
    const busy = wet(new MeshStandardMaterial({ color: 0x4a5142, roughness: .55, metalness: .25 }), `float wv=sin(uTime*1.7+instanceMatrix[3].x*1.9)*sin(uTime*1.15-instanceMatrix[3].z*2.3); transformed.y+=(position.y+.5)*(wv*.55+.1);`,
      `float lit=step(.62,fract(sin(dot(floor(vec2(vWp.y*9.,uTime*1.6+vId*7.)),vec2(12.9,4.1))+vId*50.)*4375.5)); vec2 win=abs(fract(vec2((vWp.x+vWp.z)*6.,vWp.y*9.))-.5); outgoingLight+=vec3(1.,.55,.28)*lit*step(win.x,.3)*step(win.y,.16)*step(abs(vWn.y),.4)*.42;`)
    const bm = new InstancedMesh(box(.46, 1, .46, .035), busy, blocks.length), c = new Color()
    blocks.forEach(([X, Z, h, r], i) => { d.position.set(X, .64 + h / 2, Z); d.rotation.set(0, 0, 0); d.scale.set(1, h, 1); d.updateMatrix(); bm.setMatrixAt(i, d.matrix); bm.setColorAt(i, c.setRGB(.72 + r * .75, .72 + r * .7, .68 + r * .6)) })
    bm.castShadow = bm.receiveShadow = true; bm.frustumCulled = false; g.add(bm)
    // the enclosure
    const e = teeCore; e.position.set(1.72, .64, .62); g.add(e)
    const W = 2.9, D = 2.9, H = 1.05, t = .17
    const ring = roundedRect(W + t, D + t, .16), inner = new Path(roundedRect(W - t, D - t, .08).getPoints(8).reverse()); ring.holes.push(inner)
    const rg = new ExtrudeGeometry(ring, { depth: H - .06, bevelSize: .03, bevelThickness: .03, bevelSegments: 3, curveSegments: 10 }); rg.rotateX(-Math.PI / 2); add(e, rg, clay, 0, .03, 0)
    add(e, box(W - .2, .06, D - .2, .02), oliveDark, 0, .03, 0)
    const lids = []
    for (const s of [-1, 1]) { const h = new Group(); h.position.set(s * (W - .12) / 2, H + .03, 0); e.add(h); const l = add(h, box((W - .12) / 2 - .02, .07, D - .12, .03), pane, -s * (W - .12) / 4, 0, 0, false); l.renderOrder = 4; add(h, box(.05, .1, D - .3, .02), gold, -s * .03, .02, 0); for (const z of [-.9, 0, .9]) add(h, new CylinderGeometry(.05, .05, .3, 16), steel, 0, .04, z).rotation.x = Math.PI / 2; lids.push([h, s]) }
    e.userData.lids = lids
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { add(e, new CylinderGeometry(.2, .22, .16, 6), gold, x * W / 2, H + .06, z * D / 2) }
    const core = new Group(); core.position.y = .95; e.add(core); e.userData.core = core; const cubes = []
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let l = 0; l < 3; l++) if ((i + j * 2 + l) % 3 !== 1) cubes.push([add(core, box(.24, .24, .24, .03), gold, (i - 1.5) * .3, (l - 1) * .3 - .25, (j - 1.5) * .3), i - 1.5, l - 1, j - 1.5, rand()])
    core.userData.cubes = cubes
    const flat = (t, w, x, y, z, o) => { const m = decal(t, w, o); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); return m }
    g.add(flat('Normal world', 1.7, -2.5, .515, 2.52, { size: 130, color: '#e8a26c', metal: .8, rough: .3 }), flat('Secure world', 1.7, 1.75, .515, 2.52, { size: 130, color: '#e8a26c', metal: .8, rough: .3 }))
    const front = decal('Trusted Execution Environment', 2.3, { size: 66, h: 128, color: '#ffd9bf' }); front.position.set(0, .56, 1.565); e.add(front)
    for (const [t, sx] of [['KeyMint', 1], ['Android Keystore', -1]]) { const m = decal(t, 1.9, { size: 120, color: '#ffd9bf' }); m.position.set(sx * 1.565, .56, 0); m.rotation.y = sx * Math.PI / 2; e.add(m) }
  }

  // StrongBox: its own hardware, standing apart from the processor.
  const vault = new Group()
  {
    vault.position.set(15, FLOOR, -1.6); vault.rotation.y = -.5; sea.add(vault)
    add(vault, box(4.6, .34, 4.6, .1), oliveDark, 0, .17, 0)
    const plates = []
    for (let i = 0; i < 6; i++) {
      const outer = roundedRect(3.1, 3.1, .34), hole = new Path(); hole.absarc(0, 0, .86, 0, Math.PI * 2, true); outer.holes.push(hole)
      const g = new ExtrudeGeometry(outer, { depth: .36, bevelSize: .035, bevelThickness: .035, bevelSegments: 3, curveSegments: 40 }); g.rotateX(-Math.PI / 2)
      const p = add(vault, g, i === 5 ? clay : steel, 0, .42 + i * .5, 0); plates.push(p)
      const ticks = new InstancedMesh(box(.03, .02, .15, .006), i === 5 ? gold : oliveDark, 48), d = new Object3D()
      for (let k = 0; k < 48; k++) { const a = k / 48 * Math.PI * 2; d.position.set(Math.cos(a) * 1.05, .4, Math.sin(a) * 1.05); d.rotation.set(0, Math.PI / 2 - a, 0); d.scale.set(1, 1, k % 6 ? 1 : 1.9); d.updateMatrix(); ticks.setMatrixAt(k, d.matrix) }
      p.add(ticks); add(p, box(.16, .5, .1, .03), gold, 0, .2, 1.55)
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { add(p, new CylinderGeometry(.12, .12, .44, 6), gold, x * 1.24, .19, z * 1.24) }
    }
    const rod = new Group(); vault.add(rod); vault.userData.rod = rod
    add(rod, new CylinderGeometry(.5, .5, 3.7, 48), gold, 0, 2.05, 0)
    for (let i = 0; i < 9; i++) add(rod, new TorusGeometry(.51, .035, 10, 56), i % 2 ? steel : clay, 0, .6 + i * .38, 0).rotation.x = Math.PI / 2
    add(rod, new CylinderGeometry(.3, .42, .16, 6), clay, 0, 3.96, 0)
    const beam = new Mesh(new CylinderGeometry(1.5, .55, 7, 48, 1, true), new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { time, k: { value: 0 } },
      vertexShader: `varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `${noise} uniform float time,k; varying vec2 u; void main(){ float s=vnoise(vec2(u.x*26.,time*.5))*.7+.3; float a=pow(1.-u.y,2.2)*s*k*.5; gl_FragColor=vec4(vec3(1.,.6,.34)*a,1.);\n#include <colorspace_fragment>\n }` }))
    beam.position.y = 7; beam.renderOrder = 5; vault.add(beam); vault.userData.beam = beam.material.uniforms.k
    const names = ['Secure timing', 'Protected storage', 'Random numbers', 'Separate processing', 'Tamper resistance', 'StrongBox']
    plates.forEach((p, i) => { for (const [a, x, z] of [[0, 0, 1.605], [Math.PI / 2, 1.605, 0], [Math.PI, 0, -1.605], [-Math.PI / 2, -1.605, 0]]) { const m = decal(names[i], 1.25, { size: i === 5 ? 170 : 104, color: i === 5 ? '#ffd9bf' : '#2b3027' }); m.position.set(x + (a === 0 ? .72 : a === Math.PI ? -.72 : 0), .19, z + (a === Math.PI / 2 ? -.72 : a === -Math.PI / 2 ? .72 : 0)); m.rotation.y = a; p.add(m) } })
    vault.userData.plates = plates
  }

  // Certificate chain: attested key first, trusted root last.
  const chain = new Group()
  {
    // Everything printed here is a field or term from the documentation.
    const PRINT = [
      ['Attested key', ['attestationSecurityLevel', 'keyMintSecurityLevel', 'attestationChallenge', 'attestationApplicationId', 'softwareEnforced', 'hardwareEnforced', 'purpose', 'origin'], '1.3.6.1.4.1.11129.2.1.17'],
      ['Certificate', ['osVersion', 'osPatchLevel', 'vendorPatchLevel', 'bootPatchLevel', 'rootOfTrust'], 'Signed by the next certificate'],
      ['Certificate', ['verifiedBootKey', 'deviceLocked', 'verifiedBootState', 'verifiedBootHash'], 'Signed by the next certificate'],
      ['Trusted root', ['Android attestation root'], 'Verify against the official roots']
    ]
    const cert = i => {
      const root = i === 3, K = small ? 1 : 2, c = document.createElement('canvas'); c.width = 512 * K; c.height = 720 * K; const x = c.getContext('2d'); x.scale(K, K)
      const g0 = x.createLinearGradient(0, 0, 512, 720); g0.addColorStop(0, root ? '#ad3527' : '#faf4e8'); g0.addColorStop(1, root ? '#8a2419' : '#eadfc9'); x.fillStyle = g0; x.fillRect(0, 0, 512, 720)
      const ink = root ? '#f3cdb6' : '#7d2c23', soft = root ? '#e39a82' : '#6b5d4d'
      // engraved ground
      x.strokeStyle = ink; x.globalAlpha = root ? .12 : .1; x.lineWidth = .8
      for (let k = 0; k < 46; k++) { x.beginPath(); for (let u = 0; u <= 512; u += 6) { const y = 40 + k * 14.4 + Math.sin(u * .045 + k * .5) * 7 + Math.sin(u * .017 - k * .23) * 9; x[u ? 'lineTo' : 'moveTo'](u, y) } x.stroke() }
      x.globalAlpha = 1
      // guilloche border
      for (let k = 0; k < 3; k++) { x.beginPath(); const N = 900; for (let a = 0; a <= N; a++) { const t = a / N, per = 2 * (440 + 648), d = t * per; let px, py, nx, ny; if (d < 440) { px = 36 + d; py = 36; nx = 0; ny = 1 } else if (d < 1088) { px = 476; py = 36 + d - 440; nx = -1; ny = 0 } else if (d < 1528) { px = 476 - (d - 1088); py = 684; nx = 0; ny = -1 } else { px = 36; py = 684 - (d - 1528); nx = 1; ny = 0 } const w = Math.sin(t * Math.PI * 2 * 82 + k * 2.09) * 7; x[a ? 'lineTo' : 'moveTo'](px + nx * w, py + ny * w) } x.lineWidth = 1; x.globalAlpha = .6; x.stroke() }
      x.globalAlpha = 1; x.lineWidth = 1.4; x.strokeRect(22, 22, 468, 676); x.strokeRect(50, 50, 412, 620)
      x.save(); x.translate(256, 236); x.lineWidth = .8
      for (let q = 0; q < 4; q++) for (let k = 0; k < 44; k++) { x.beginPath(); for (let a = 0; a <= 150; a++) { const th = a / 150 * Math.PI * 2, R = 136 - q * 25 + Math.sin(th * (9 + q * 3) + k * .143) * 13; x[a ? 'lineTo' : 'moveTo'](Math.cos(th) * R, Math.sin(th) * R) } x.globalAlpha = .17; x.stroke() }
      x.restore(); x.globalAlpha = 1
      const [title, rows, foot] = PRINT[i]
      x.fillStyle = ink; x.textBaseline = 'alphabetic'; x.font = '600 38px "Host Grotesk", sans-serif'; if ('letterSpacing' in x) x.letterSpacing = '-1.4px'; x.textAlign = 'center'; x.fillText(title, 256, 432)
      if ('letterSpacing' in x) x.letterSpacing = '0px'; x.textAlign = 'left'
      const step = Math.min(27, 176 / rows.length); x.font = `${rows.length > 6 ? 17.5 : 21}px "Commit Mono", monospace`
      rows.forEach((l, k) => { const y = 470 + k * step; x.fillStyle = soft; if (rows.length === 1) { x.textAlign = 'center'; x.fillText(l, 256, 480); x.textAlign = 'left' } else { x.fillText(l, 78, y); x.globalAlpha = .4; x.fillRect(78, y + 5.5, 356, .8); x.globalAlpha = 1; x.fillRect(426, y - 9, 8, 8) } })
      x.fillStyle = ink; x.textAlign = 'center'; x.font = '15px "Commit Mono", monospace'; x.fillText(foot, 256, 655)
      const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 16; return t
    }
    const faces = PRINT.map((_, i) => wet(new MeshStandardMaterial({ map: cert(i), roughness: .55 })))
    const sheet = g => { const u = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / 2.5 + .5, p.getY(i) / 3.5 + .5); return g }
    const geo = sheet(slab(2.5, 3.5, .15, .14, .03))
    const at = [[23.6, -8.7, .8, .42, 1], [26.4, -6.9, -1.3, .24, 1.06], [29.4, -5.0, -3.4, .06, 1.16], [32.6, -2.5, -5.6, -.12, 1.42]]
    const nodes = at.map(([x, y, z, ry, s], i) => { const g = new Group(); g.position.set(x, y, z); g.rotation.set(-.06, ry, .1); g.scale.setScalar(s); add(g, geo, faces[i]); chain.add(g); g.userData.y = y
      const seal = new Group(); seal.position.set(0, .61, .1); g.add(seal); g.userData.seal = seal
      const disc = add(seal, new CylinderGeometry(.3, .3, .07, 48), i === 3 ? bone : terracotta); disc.rotation.x = Math.PI / 2
      const teeth = new InstancedMesh(box(.05, .06, .06, .01), gold, 28), d = new Object3D()
      for (let k = 0; k < 28; k++) { const a = k / 28 * Math.PI * 2; d.position.set(Math.cos(a) * .325, Math.sin(a) * .325, 0); d.rotation.set(0, 0, a); d.updateMatrix(); teeth.setMatrixAt(k, d.matrix) }
      seal.add(teeth); add(seal, new TorusGeometry(.2, .014, 8, 48), gold, 0, 0, .04); add(seal, new CylinderGeometry(.075, .075, .05, 6), gold, 0, 0, .04).rotation.x = Math.PI / 2
      const scan = new Mesh(new PlaneGeometry(2.3, .5), new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { k: { value: 0 } }, vertexShader: `varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `uniform float k; varying vec2 u; void main(){ float a=(smoothstep(.0,.08,u.y)*pow(1.-u.y,3.)*.55+smoothstep(.09,.05,abs(u.y-.06))*.9)*k; gl_FragColor=vec4(vec3(1.,.55,.3)*a,1.);\n#include <colorspace_fragment>\n }` }))
      scan.position.z = .09; scan.renderOrder = 5; g.add(scan); g.userData.scan = scan
      return g })
    chain.userData.nodes = nodes
    // interlocking links between neighbours
    const linkG = new TorusGeometry(.34, .085, 16, 48)
    for (let i = 0; i < 3; i++) {
      const a = new Vector3(...at[i].slice(0, 3)).add(new Vector3(1.12, 1.35, -.1).multiplyScalar(at[i][4])), b = new Vector3(...at[i + 1].slice(0, 3)).add(new Vector3(-1.12, -1.3, .1).multiplyScalar(at[i + 1][4]))
      const n = 4, curve = new CatmullRomCurve3([a, a.clone().lerp(b, .5).add(new Vector3(0, -.16, 0)), b])
      for (let k = 0; k < n; k++) { const p = curve.getPoint(k / (n - 1)), q = curve.getTangent(k / (n - 1)); const m = add(chain, linkG, gold, p.x, p.y, p.z); m.lookAt(p.clone().add(new Vector3(-q.y, q.x, 0))); m.rotateZ(Math.atan2(q.y, Math.hypot(q.x, q.z))); m.rotateX(k % 2 ? Math.PI / 2 : 0); m.scale.set(1.28, .86, 1) }
    }
    sea.add(chain)
  }

  // Light through the surface.
  const rays = new Group(); sea.add(rays)
  {
    const m = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, uniforms: { time, submerged },
      vertexShader: `varying vec2 u; varying float s,wy; void main(){ u=uv; s=modelMatrix[3].x; wy=(modelMatrix*vec4(position,1.)).y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `${noise} uniform float time,submerged; varying vec2 u; varying float s,wy;
        void main(){ float b=vnoise(vec2(u.x*7.+s,time*.12))*vnoise(vec2(u.x*19.-s,time*.2)); float e=smoothstep(0.,.42,u.x)*smoothstep(1.,.58,u.x);
          float a=b*e*pow(u.y,1.5)*.4*submerged*smoothstep(-.1,-3.4,wy); gl_FragColor=vec4(vec3(.95,.72,.52)*a,1.);
#include <colorspace_fragment>

        }` })
    for (let i = 0; i < 9; i++) { const q = new Mesh(new PlaneGeometry(7, 15), m); q.position.set(-6 + i * 5.2, -5.4, -4.5 - (i % 3) * 2.2); q.rotation.z = -.34; q.renderOrder = 5; rays.add(q) }
  }

  // ---------- signed token ----------
  const token = new Group(); scene.add(token)
  {
    const c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d')
    x.fillStyle = '#a02e23'; x.fillRect(0, 0, 1024, 1024); x.translate(512, 512); x.strokeStyle = '#f0bfa4'
    for (let r = 0; r < 5; r++) for (let k = 0; k < 26; k++) { x.beginPath(); for (let a = 0; a <= 360; a++) { const th = a / 180 * Math.PI, R = 440 - r * 66 + Math.sin(th * (12 + r * 5) + k * .242) * (27 - r * 2); x[a ? 'lineTo' : 'moveTo'](Math.cos(th) * R, Math.sin(th) * R) } x.globalAlpha = .34; x.lineWidth = 1.5; x.stroke() }
    x.globalAlpha = 1; x.lineWidth = 7; for (const R of [474, 122]) { x.beginPath(); x.arc(0, 0, R, 0, 7); x.stroke() }
    // the claims, set around the rim
    const around = (str, R, size) => { x.font = `${size}px "Commit Mono", monospace`; x.textAlign = 'center'; x.textBaseline = 'middle'; const n = str.length; for (let i = 0; i < n; i++) { x.save(); x.rotate(i / n * Math.PI * 2); x.translate(0, -R); x.fillText(str[i], 0, 0); x.restore() } }
    x.fillStyle = '#a02e23'; for (const [R, w] of [[424, 46], [186, 34]]) { x.beginPath(); x.arc(0, 0, R, 0, 7); x.strokeStyle = '#a02e23'; x.lineWidth = w; x.globalAlpha = 1; x.stroke() }
    x.fillStyle = '#ffdcc6'; around('nonce   timestamp   exp   package_id   package_cert_sha256_digest   app_integrity_state   device_integrity_state   unique_id   ', 424, 25); around('request_details   app_state   device_state   ', 186, 24)
    x.strokeStyle = '#f0bfa4'; x.lineWidth = 3; for (const R of [450, 398, 206, 166]) { x.beginPath(); x.arc(0, 0, R, 0, 7); x.stroke() }
    x.lineWidth = 2; for (let k = 0; k < 180; k++) { const a = k / 180 * Math.PI * 2, l = k % 15 ? 8 : 18; x.beginPath(); x.moveTo(Math.cos(a) * 122, Math.sin(a) * 122); x.lineTo(Math.cos(a) * (122 - l), Math.sin(a) * (122 - l)); x.stroke() }
    x.font = '600 74px "Host Grotesk", sans-serif'; x.fillText('Token', 0, 4)
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 16; t.center.set(.5, .5); t.rotation = Math.PI / 2
    const cap = new MeshPhysicalMaterial({ map: t, roughness: .36, clearcoat: .7, clearcoatRoughness: .18, metalness: .1 })
    const disc = new Mesh(new CylinderGeometry(1, 1, .16, 96), [terracotta, cap, cap]); disc.rotation.x = Math.PI / 2; token.add(disc)
    const rim = new Mesh(new TorusGeometry(1, .075, 20, 120), bone); token.add(rim)
    const gy = []; for (const [R, w, mat] of [[1.24, .028, gold], [1.42, .022, bone]]) { const g = new Group(); add(g, new TorusGeometry(R, w, 12, 140), mat); for (let k = 0; k < 4; k++) add(g, new CylinderGeometry(.055, .055, .1, 6), terracotta, Math.cos(k * Math.PI / 2) * R, Math.sin(k * Math.PI / 2) * R, 0).rotation.x = Math.PI / 2; token.add(g); gy.push(g) }
    token.userData.rings = gy
  }

  // ---------- server ----------
  const gate = new Group()
  {
    gate.position.set(63.9, -.1, -3.6); air.add(gate)
    const dark = new MeshStandardMaterial({ color: 0x3b4438, roughness: .4, metalness: .2 }), edge = new MeshStandardMaterial({ color: 0x3a4035, roughness: .5, metalness: .4 })
    const s = roundedRect(5.4, 7.4, .1), h = new Path(); h.moveTo(-.95, -3.71); h.lineTo(-.95, .3); h.absarc(0, .3, .95, Math.PI, 0, true); h.lineTo(.95, -3.71); h.closePath()
    // cut the doorway from the base upward
    const door = new Shape(); door.moveTo(-2.7, -3.7); door.lineTo(-.95, -3.7); door.lineTo(-.95, .3); door.absarc(0, .3, .95, Math.PI, 0, true); door.lineTo(.95, -3.7); door.lineTo(2.7, -3.7); door.lineTo(2.7, 3.7); door.lineTo(-2.7, 3.7); door.closePath()
    const g = new ExtrudeGeometry(door, { depth: 1.7, bevelSize: .05, bevelThickness: .05, bevelSegments: 3, curveSegments: 40 }); g.translate(0, 3.7, -.85)
    add(gate, g, dark)
    for (let i = 0; i < 15; i++) for (const sx of [-1, 1]) add(gate, box(1.36, .1, .06, .02), edge, sx * 1.82, .75 + i * .4, .93)
    const lampMat = new ShaderMaterial({ uniforms: { time, night }, vertexShader: `varying vec3 q; void main(){ q=instanceMatrix[3].xyz; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform float time,night; varying vec3 q; void main(){ float r=fract(sin(dot(q.xy,vec2(12.9,78.2)))*43758.5); float sweep=pow(fract(q.y*.12-time*.22),7.); float on=step(.5,fract(r*7.+time*(.25+r*.7))); vec3 c=mix(vec3(.10,.05,.03),mix(vec3(1.,.44,.2),vec3(1.,.8,.55),r),clamp(on*.6+sweep,0.,1.)); gl_FragColor=vec4(c*(.8+night*.7),1.);\n#include <colorspace_fragment>\n }` })
    const lamps = new InstancedMesh(box(.07, .05, .03, .01), lampMat, 180), d = new Object3D()
    for (let i = 0; i < 180; i++) { const c = i % 12, sx = c > 5 ? 1 : -1; d.position.set(sx * 1.82 + (c % 6 - 2.5) * .21, .95 + Math.floor(i / 12) * .4, .92); d.updateMatrix(); lamps.setMatrixAt(i, d.matrix) }
    gate.add(lamps)
    for (let i = 0; i < 4; i++) add(gate, box(3.4 + i * .9, .16, 1 + i * .5, .03), edge, 0, .36 - i * .14, 1.1 + i * .32)
    const glow = new Mesh(new PlaneGeometry(1.86, 5), new MeshBasicMaterial({ color: 0xffe3cc })); glow.position.set(0, 2.5, -15); gate.add(glow)
    const hall = new Group(); gate.add(hall)
    const inner = new MeshStandardMaterial({ color: 0x4a3a30, roughness: .55, metalness: .3, side: DoubleSide })
    add(hall, box(.12, 5, 14.4, .02), inner, -1.02, 2.4, -7.9); add(hall, box(.12, 5, 14.4, .02), inner, 1.02, 2.4, -7.9); add(hall, box(2.2, .12, 14.4, .02), inner, 0, 5.02, -7.9); add(hall, box(2.2, .1, 14.4, .02), new MeshStandardMaterial({ color: 0x2c2019, roughness: .16, metalness: .5 }), 0, .3, -7.9)
    const lit = new MeshBasicMaterial({ color: 0xffffff }); lit.color.setRGB(2.4, 1.25, .62)
    for (let i = 0; i < 9; i++) { const z = -1.5 - i * 1.5; const rib = add(hall, new TorusGeometry(.93, .06, 10, 40, Math.PI), i % 2 ? clay : gold, 0, 4.0, z); for (const sx of [-1, 1]) { add(hall, box(.12, 3.8, .16, .02), i % 2 ? clay : gold, sx * .93, 2.1, z); const l = new Mesh(box(.03, 2.6, .05, .01), lit); l.position.set(sx * .95, 2.2, z - .75); hall.add(l) } const f = new Mesh(box(1.5, .015, .05, .004), lit); f.position.set(0, .36, z); hall.add(f) }
    gate.userData.lit = lit
    const words = decal('The server decides what access the client gets.', 5.0, { size: 76, w: 2048, h: 128, color: '#ffc6a4', rough: .3, metal: .3 }); words.position.set(0, 6.95, .915); words.material.emissive = new Color(0xffa070); words.material.emissiveMap = words.material.map; words.material.emissiveIntensity = .9; gate.add(words)
    for (const [y, h] of [[6.62, .05], [7.24, .05], [.55, .05]]) add(gate, box(5.3, h, .1, .02), clay, 0, y, .92)
    for (let i = 0; i < 21; i++) { const a = Math.PI * i / 20; const v = add(gate, box(.16, .34, .14, .02), i % 2 ? clay : edge, Math.cos(a) * 1.2, 4 + Math.sin(a) * 1.2, .93); v.rotation.z = a - Math.PI / 2 }
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) { const p = add(gate, box(.2, .5, .2, .03), dark, sx * (1.7 + i * .62), .52 - i * .14, 1.5 + i * .34); const l = new Mesh(box(.13, .2, .13, .02), lit); l.position.set(p.position.x, p.position.y + .33, p.position.z); gate.add(l); add(gate, box(.24, .04, .24, .01), clay, p.position.x, p.position.y + .46, p.position.z) }
    // the leaves part only when the token arrives
    const leaves = []; for (const sx of [-1, 1]) { const l = new Group(); l.position.set(sx * .48, 0, -.15); gate.add(l); add(l, box(.95, 5.1, .16, .03), clay, 0, 2.5, 0); for (let i = 0; i < 9; i++) add(l, box(.72, .3, .05, .02), dark, 0, .7 + i * .46, .09); const h = add(l, new TorusGeometry(.17, .035, 12, 40), gold, -sx * .26, 2.2, .16); h.userData.s = sx; leaves.push(l) }
    gate.userData.leaves = leaves
    const ribs = []; for (let i = 0; i < 7; i++) { const g = new Group(); g.position.set(0, 4.05, -.6 + i * .24); gate.add(g); const t = add(g, new TorusGeometry(.98 + i * .012, .035, 10, 48, Math.PI), i % 2 ? gold : edge); ribs.push(t) }
    gate.userData.ribs = ribs
    for (const sx of [-1, 1]) { for (let i = 0; i < 4; i++) { const h = 6.6 - i * 1.25; add(gate, box(.5, h, 1.3 - i * .16, .05), i % 2 ? edge : dark, sx * (2.98 + i * .48), h / 2, -.1); add(gate, box(.52, .1, 1.34 - i * .16, .03), clay, sx * (2.98 + i * .48), h + .02, -.1) }
      for (let k = 0; k < 5; k++) { const c = new CatmullRomCurve3([new Vector3(sx * (3 + k * .42), 4.9 - k * .8, .7), new Vector3(sx * (3.3 + k * .5), 2.6 - k * .4, 1.3 + k * .1), new Vector3(sx * (3.7 + k * .62), .7, 1.9 + k * .2), new Vector3(sx * (4.0 + k * .8), -.7, 2.5 + k * .3)]); add(gate, new TubeGeometry(c, 40, .055, 10), k % 2 ? strapMat : dark) } }
    const shaft = new Mesh(new PlaneGeometry(1, 1, 1, 1), new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { time, k: { value: 0 } },
      vertexShader: `varying vec2 u; void main(){ u=uv; vec3 p=vec3(position.x*mix(1.8,7.5,1.-uv.y),.06,mix(9.,1.,uv.y)); gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
      fragmentShader: `${noise} uniform float time,k; varying vec2 u; void main(){ float e=smoothstep(0.,.3,u.x)*smoothstep(1.,.7,u.x); float w=.55+.45*vnoise(vec2(u.x*5.,u.y*26.+time*.8)); float a=e*w*pow(u.y,1.6)*k*.75; gl_FragColor=vec4(vec3(1.,.62,.38)*a,1.);\n#include <colorspace_fragment>\n }` }))
    shaft.frustumCulled = false; shaft.renderOrder = 4; gate.add(shaft); gate.userData.shaft = shaft; gate.userData.glow = glow
  }

  // ---------- life ----------
  const birds = createBirds(small ? 26 : 54, rand, { time, night }); air.add(birds)
  const fish = createKeyFish(small ? 38 : 84, rand, wet); sea.add(fish)
  sea.add(createKelp(small ? 130 : 300, rand, FLOOR, time), createParts(rand, FLOOR, { gold, steel, clay, dark: oliveDark }))
  const bubbles = createBubbles(small ? 50 : 110, rand, FLOOR, time); sea.add(bubbles)
  const splash = createSplash(small ? 50 : 110, rand, time); scene.add(splash)
  const natureU = { time, night, touch }
  air.add(createShore(rand2, duneHeight, natureU, small), createMasts(natureU), createMist(natureU), createLanterns(rand2, natureU, small))
  sea.add(createReef(rand2, FLOOR, { olive, dark: oliveDark, gold, steel }, small))
  let ripAt = 0
  function ripple(x, z, k = 1) { ripples.value[ripAt].set(x, z, time.value, k); ripAt = (ripAt + 1) % RIPPLES }
  function splashAt(x, y, z, k = 1) { splash.userData.at.value.set(x, y, z, time.value); ripple(x, z, 1.5 * k) }

  // ---------- waterline wipe ----------
  const lineU = { line: { value: -1 }, veil: { value: 0 }, time, aspect: { value: 1 } }
  const veil = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: lineU,
    vertexShader: `varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: `${noise} uniform float line,veil,time,aspect; varying vec2 u;
      void main(){ float x=u.x*aspect; float e=line+(.022*sin(x*5.+time*1.4)+.012*sin(x*11.-time*1.9))*smoothstep(0.,.1,line)*smoothstep(1.1,.95,line);
        float a=smoothstep(e+.0015,e-.0015,u.y); float d=(e-u.y);
        vec3 c=mix(vec3(.13,.15,.10),vec3(.02,.032,.022),smoothstep(0.,.7,d)); c+=vec3(1.,.74,.56)*exp(-d*90.)*.75*step(0.,d); c+=vec3(.5,.36,.25)*exp(-d*11.)*.22*step(0.,d);
        c+=(hash(gl_FragCoord.xy)-.5)*.012; gl_FragColor=vec4(c,a*veil);
#include <colorspace_fragment>

      }` }))
  veil.frustumCulled = false; veil.renderOrder = 50; scene.add(veil)

  // ---------- camera ----------
  const pos = new Vector3(), tgt = new Vector3(), pointer = new Vector2(), ease = new Vector2()
  let W = 1, H = 1, target = 0, s = 0, dpr = 1, maxDpr = 1, running = false, paused = false, raf = 0, last = 0, slow = 0, frames = 0
  const catmull = (a, b, c, d, t) => .5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t)
  const hold = x => { const i = Math.floor(x), f = x - i; return i + smooth(.16, .84, f) } // rest at each station so copy can be read
  function place(raw) {
    const x = clamp(hold(raw), 0, STATIONS.length - 1), i = Math.min(STATIONS.length - 2, Math.floor(x)), f = x - i
    const A = STATIONS[Math.max(0, i - 1)], B = STATIONS[i], C = STATIONS[i + 1], D = STATIONS[Math.min(STATIONS.length - 1, i + 2)]
    const at = (k, j) => k === 'p' && j === 1 ? lerp(B.p[1], C.p[1], f) : catmull(A[k][j], B[k][j], C[k][j], D[k][j], f)
    pos.set(at('p', 0), at('p', 1), at('p', 2)); tgt.set(at('t', 0), lerp(B.t[1], C.t[1], f), at('t', 2))
    return { x, side: lerp(B.side, C.side, f) }
  }

  // Windows: the same world seen from other places, used at the head of each chapter.
  const WINDOWS = {
    foundations: { x: 0, a: [-9, .9, 4.6], b: [-15, 1.5, 2.6], ta: [-15, 2.2, -12], tb: [-18, 2.6, -12], fov: 36 },
    hardware: { x: 1, a: [-3.2, -7.4, 5.4], b: [.6, -8.3, 4.1], ta: [2, -9.7, 0], tb: [2.6, -10, .2], fov: 38 },
    platform: { x: 4, a: [34.6, 2.0, 7.4], b: [35.8, 2.6, 6.2], ta: [37.2, 2.3, -1], tb: [37.6, 2.1, -1], fov: 38 },
    'policy-chapter': { x: 5, a: [59.2, .8, 10.5], b: [59.9, 2.6, 8.6], ta: [60.6, 3.3, -4], tb: [61.4, 3, -4], fov: 40 },
    server: { x: 3, a: [18.6, -9.2, 7.6], b: [21.8, -7.6, 6.8], ta: [26.4, -5.6, -2.6], tb: [27.4, -5.8, -2.6], fov: 40 },
    footer: { x: 5, a: [56, 1.0, 21], b: [58, 2.6, 17], ta: [58.6, 3.4, -6], tb: [59, 3.2, -6], fov: 34 }
  }
  let win = null, winU = 0, winS = 0, introAt = -99, crossed = 0, dropped = false, lastAbove = null, nextRing = 0
  const look = new Vector3(), v1 = new Vector3(), ray = new Raycaster(), hit = new Vector3(), waterPlane = new Plane(new Vector3(0, 1, 0), 0)

  function update(dt) {
    ease.lerp(pointer, 1 - Math.exp(-dt * 3)); winS += (winU - winS) * (1 - Math.exp(-dt * 6))
    const W0 = win && WINDOWS[win], raw = W0 ? W0.x : s, { x, side } = place(raw), narrow = W / H < .85
    const t = time.value
    if (W0) {
      pos.set(...W0.a).lerp(v1.set(...W0.b), winS); tgt.set(...W0.ta).lerp(v1.set(...W0.tb), winS)
      camera.fov = W0.fov * (W / H < 1.6 ? 1.12 : 1)
      pos.x += ease.x * .35; pos.y += ease.y * .12 + Math.sin(t * .35) * .05
      if (W0.x === 0 || W0.x > 3.9) pos.y = Math.max(pos.y, .55)
      camera.position.copy(pos); camera.lookAt(tgt); camera.clearViewOffset(); camera.updateProjectionMatrix()
    } else {
      const pull = narrow ? 1.62 : W / H < 1.3 ? 1.2 : 1, f = x - Math.floor(x)
      camera.fov = 38 + Math.sin(f * Math.PI) * 9
      pos.sub(tgt).multiplyScalar(pull).add(tgt)
      if (x > .35 && x < 3.6) pos.y = Math.max(pos.y, FLOOR + 1)
      if (x < .1 || x > 3.95) pos.y = Math.max(pos.y, 1.1)
      pos.x += ease.x * .5 + Math.sin(t * .23) * .12; pos.y += (ease.y * .16 + Math.sin(t * .31) * .05) * (pos.y > .8 || pos.y < -1 ? 1 : 0)
      camera.position.copy(pos); camera.lookAt(tgt); camera.rotateZ(Math.sin(f * Math.PI * 2) * .05 - ease.x * .008)
      const ox = narrow ? 0 : -side * W * .5, oy = narrow ? H * .17 : (x < .5 ? H * .06 * (1 - x * 2) : 0)
      camera.setViewOffset(W, H, ox, oy, W, H)
    }
    camera.updateMatrixWorld()

    // crossing the surface
    const y = pos.y, above = y > 0
    if (above) { lineU.line.value = 1.08 * (1 - smooth(0, .95, y)) + (y >= .95 ? -.1 : 0); lineU.veil.value = 1 }
    else { lineU.line.value = 1.2; lineU.veil.value = 1 - smooth(-.05, -1.5, y) }
    veil.visible = !W0 && lineU.veil.value > .002 && lineU.line.value > -.05
    if (lastAbove === false && above && !W0) splashAt(tgt.x - 1, 0, 1.5, 1.4)
    lastAbove = above
    submerged.value = above ? 0 : 1; night.value = smooth(4, 5, x) * .22 + smooth(3.5, 4, x) * .78
    const dark = !above || night.value > .3
    if (!W0 && above === api.under) { api.under = !above; opts.onWater?.(!above) }
    if (dark !== api.dark) { api.dark = dark; opts.onSurface?.() }
    const n = night.value
    air.visible = above; sea.visible = !above
    fog.color.copy(above ? fogAir : fogSea); if (above) fog.color.multiplyScalar(1 - n * .9); fog.density = above ? .009 : .034
    scene.environmentIntensity = above ? 1 - n * .62 : .42
    hemi.intensity = above ? .5 - n * .3 : .35; hemi.color.set(above ? 0xf6e6d4 : 0xa9ad8c); hemi.groundColor.set(above ? 0x6b3a28 : 0x10150f)
    sun.color.set(above ? (n > .5 ? 0xffb48c : 0xffd9bd) : 0xffe2c4); sun.intensity = above ? 2.6 - n * .7 : 4

    // headset: assembles on arrival, comes apart as you leave
    const far = x > 2, intro = 1 - smooth(0, 2.3, t - introAt), open = far ? 0 : Math.max(intro * .85, smooth(.015, .27, raw))
    headset.visible = above
    headset.position.set(far ? 41.6 : open * .9, (far ? 2.15 : 2.5) + Math.sin(t * .8) * .085 + (far ? 0 : open * .2), far ? -1 : -open * 1.3)
    headset.rotation.set(.05 + Math.sin(t * .55) * .035 - ease.y * .16, (far ? -.72 : -.66 - intro * .9 - open * .42) + ease.x * .3 + Math.sin(t * .4) * .05, Math.sin(t * .5) * .03)
    headset.scale.setScalar(far ? 1.02 : 1.42 - open * .22); openHeadset(open)
    irises.forEach(e => { e.position.x = clamp(ease.x + .5, -1, 1) * .016; const b = e.geometry; if (b) e.scale.setScalar(.86 + .2 * Math.sin(t * .7)) })
    fans.forEach((f, i) => { f.rotation.z = t * (7 + open * 6) * (i ? -1 : 1) })

    // the processor falls, and the camera goes after it
    const fall = smooth(.12, .4, raw), q = fall * fall
    drop.visible = !far && open > .3 && fall < 1
    v1.set(0, 0, .85 * open + .1).applyMatrix4(headset.matrixWorld)
    drop.position.set(lerp(v1.x, 1.6, fall), lerp(v1.y, -7, q), lerp(v1.z, 2.4, fall)); drop.rotation.set(1.35 - fall * 5 + t * .3 * fall, fall * 2.4, .2 + fall * 1.4); drop.scale.setScalar(1.15 + fall * .5)
    const under = drop.position.y < 0
    if (drop.visible && under && !dropped) splashAt(drop.position.x, 0, drop.position.z)
    dropped = drop.visible ? under : dropped && raw > .1

    // rings under the headset and wherever the pointer rests
    if (above && t > nextRing) { nextRing = t + 1.9; ripple(headset.position.x + Math.sin(t * 3) * .5, headset.position.z + .4, .5) }

    const go = smooth(4.12, 4.95, x)
    token.visible = above && far
    token.position.set(lerp(38.5, 63.9, go), lerp(2.1, 2.35, go) + Math.sin(go * Math.PI) * 1.1 + Math.sin(t * .9 + 1) * .06, lerp(1.2, W0 ? -.6 : -.9, go))
    token.rotation.set(0, .42 + Math.sin(t * .45) * .16 + go * Math.PI * 2 - go * .42, 0); token.scale.setScalar(lerp(.86, .52, go))
    token.userData.rings[0].rotation.set(t * .7, t * .32, 0); token.userData.rings[1].rotation.set(-t * .42, .6 + t * .55, 0)

    const door = smooth(4.55, 4.98, x); gate.visible = W0 ? W0.x === 5 : x > 4.1
    gate.userData.leaves.forEach((l, i) => { l.position.x = (i ? 1 : -1) * (.48 + door * .98) })
    gate.userData.ribs.forEach((r, i) => { r.scale.setScalar(1 + .035 * Math.sin(t * 1.6 - i * .7) * door) })
    gate.userData.shaft.material.uniforms.k.value = door * n; gate.userData.glow.material.color.setRGB(1.5 + n, 1.0 + n * .55, .66 + n * .2); gate.userData.lit.color.setRGB(1.1 + 1.6 * n, .58 + .8 * n, .3 + .36 * n)

    if (above) birds.userData.update(t, far)
    else fish.userData.update(t, x)

    // secure world: the lid opens as you reach it; the key inside never leaves
    const core = teeCore.userData.core, lift = smooth(.55, 1, x) * (1 - smooth(1.15, 1.7, x))
    teeCore.userData.lids.forEach(([h, sx]) => { h.rotation.z = -sx * lift * 1.95 })
    core.rotation.y = t * .3; core.position.y = .95 + lift * .5 + Math.sin(t * .8) * .04
    core.userData.cubes.forEach(([c, i, l, j, k]) => { const o = 1 + lift * .22 + Math.max(0, Math.sin(t * .9 + k * 6.28)) * .16; c.position.set(i * .3 * o, l * .3 * o - .25, j * .3 * o); c.rotation.x = Math.max(0, Math.sin(t * .5 + k * 9)) ** 8 * Math.PI / 2 })

    // the vault dials in as it comes into view
    const dial = 1 - smooth(1.35, 2, x), vu = vault.userData
    vu.plates.forEach((p, i) => { p.position.y = .42 + i * (.44 + smooth(1.3, 2, x) * .13); p.rotation.y = dial * (i % 2 ? 1 : -1) * (1.9 + i * .55) + Math.sin(t * .3 + i * .5) * .03 * (1 - dial) + Math.round(Math.max(0, Math.sin(t * .22 + i * 1.3)) ** 14 * 4) / 4 * Math.PI / 2 })
    vu.rod.position.y = (1 - dial) * .42 + Math.sin(t * .7) * .05; vu.rod.rotation.y = -t * .25; vu.beam.value = (1 - dial) * (.75 + .25 * Math.sin(t * 1.7))

    // the chain is checked link by link, leaf to root
    chain.userData.nodes.forEach((g, i) => {
      const u = g.userData, stamp = smooth(2.42 + i * .13, 2.56 + i * .13, x), beat = (t * .5 - i * .5) % 4
      g.position.y = u.y + Math.sin(t * .6 + i * .8) * .06; g.rotation.y = [.42, .24, .06, -.12][i] + Math.sin(t * .5 + i) * .06; g.rotation.z = .1 + Math.sin(t * .42 + i * 1.1) * .025
      u.seal.position.z = .1 + (1 - stamp) * 1.5; u.seal.rotation.z = (1 - stamp) * 4 + t * .35 * (i % 2 ? -1 : 1); u.seal.scale.setScalar(.92 + (1 - stamp) * .5)
      const on = beat > 0 && beat < 1; u.scan.material.uniforms.k.value = on ? Math.sin(beat * Math.PI) * stamp : 0; u.scan.position.y = 1.5 - (on ? beat : 0) * 3
    })

    sun.target.position.copy(tgt); sun.position.copy(tgt).add(above ? look.set(-7, 9, 6) : look.set(-5, 14, 5))
    sun.target.updateMatrixWorld()
    bubbles.material.uniforms.px.value = splash.material.uniforms.px.value = H * dpr * 1.45
    touch.value.z *= Math.exp(-dt * 1.4)
  }

  const clipPlane = new Plane(), q4 = new Vector4(), clipV = new Vector4()
  function renderMirror() {
    // Reflect the camera across y = 0 and render only what stands above the water.
    mirrorCam.copy(camera, false)
    const e = camera.matrixWorld.clone(), m = new Matrix4().makeScale(1, -1, 1), flip = new Matrix4().makeScale(1, -1, 1)
    mirrorCam.matrixAutoUpdate = false
    mirrorCam.matrixWorld.multiplyMatrices(m, e).multiply(flip); mirrorCam.matrixWorldInverse.copy(mirrorCam.matrixWorld).invert()
    mirrorCam.projectionMatrix.copy(camera.projectionMatrix)
    // mirrored view offset: the flipped Y axis needs the vertical shear flipped too
    mirrorCam.projectionMatrix.elements[9] *= -1
    mirrorMatrix.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse)
    clipPlane.setComponents(0, 1, 0, .02).applyMatrix4(mirrorCam.matrixWorldInverse)
    clipV.set(clipPlane.normal.x, clipPlane.normal.y, clipPlane.normal.z, clipPlane.constant)
    const pm = mirrorCam.projectionMatrix.elements
    q4.set((Math.sign(clipV.x) + pm[8]) / pm[0], (Math.sign(clipV.y) + pm[9]) / pm[5], -1, (1 + pm[10]) / pm[14])
    clipV.multiplyScalar(2 / clipV.dot(q4)); pm[2] = clipV.x; pm[6] = clipV.y; pm[10] = clipV.z + 1; pm[14] = clipV.w
    mirrorCam.projectionMatrixInverse.copy(mirrorCam.projectionMatrix).invert()
    water.visible = false; veil.visible = false; grassGeo.instanceCount = Math.floor(fullBlades * .4)
    const au = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false
    mirrorCam.matrixWorldAutoUpdate = false
    renderer.setRenderTarget(mirrorRT); renderer.clear(); renderer.render(scene, mirrorCam); renderer.setRenderTarget(null)
    renderer.shadowMap.autoUpdate = au; water.visible = true; grassGeo.instanceCount = fullBlades
  }

  function draw() {
    const v = veil.visible
    if (camera.position.y > 0) { renderMirror(); veil.visible = v }
    const L = lens.uniforms, above = camera.position.y > 0
    L.near.value = camera.near; L.far.value = camera.far; L.under.value = above ? 0 : 1; L.night.value = night.value
    L.focus.value = win ? camera.position.distanceTo(tgt) * .92 : camera.position.distanceTo(tgt) * (above ? .84 : .95)
    L.dof.value = above ? .55 : .5; L.bloom.value = above ? .26 + night.value * .42 : .55
    renderer.setRenderTarget(lens.main); renderer.clear(); renderer.render(scene, camera); lens.finish()
  }

  function applySize() {
    renderer.setPixelRatio(dpr); renderer.setSize(W, H, false)
    const k = small ? .5 : .6; mirrorRT.setSize(Math.max(2, Math.round(W * dpr * k)), Math.max(2, Math.round(H * dpr * k)))
    lens.resize(Math.round(W * dpr), Math.round(H * dpr)); camera.aspect = W / H; lineU.aspect.value = W / H; camera.updateProjectionMatrix()
  }
  function resize(w, h, ratio = 1) { frames = 0; W = w; H = h; maxDpr = Math.min(ratio, small ? 1.5 : 1.75); dpr = maxDpr; applySize() }

  function frame(now) {
    if (!running) return
    raf = requestAnimationFrame(frame)
    const dt = Math.min(.05, (now - last) / 1000 || .016); const real = now - last; last = now
    if (paused && s === target && Math.abs(winU - winS) < .002 && frames > 2) return
    if (!paused) time.value += dt
    s += (target - s) * (1 - Math.exp(-dt * 7)); if (Math.abs(target - s) < .0004) s = target
    update(dt); draw()
    // Trade resolution for frame rate on slower GPUs, and hand over to the still image if that is not enough.
    if (++frames > 20 && real < 400) { slow += ((real > 21 ? 1 : 0) - slow) * .04
      if (slow > .7) { slow = 0; frames = 0; if (lens.quality > 0 && (lens.quality > 1 || dpr <= 1)) lens.quality--; else if (dpr > .75) { dpr = Math.max(.7, dpr * .8); applySize() } else if (real > 60 && opts.onTooSlow) opts.onTooSlow() } }
  }

  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); api.stop(); opts.onTooSlow && opts.onTooSlow() })

  const api = {
    resize,
    setProgress(v, jump) { target = v; if (jump) s = v },
    setPaused(v) { paused = v; frames = 0; if (v) pointer.set(0, 0) },
dark: false, under: false,
    setPointer(x, y) {
      if (paused) return
      pointer.set(x, y)
      if (submerged.value) return
      // the pointer drags across the water and parts the grass
      ray.setFromCamera(pointer, camera)
      if (!ray.ray.intersectPlane(waterPlane, hit) || hit.distanceTo(camera.position) > 60) return
      const d = Math.hypot(hit.x - touch.value.x, hit.z - touch.value.y)
      if (hit.z > -8.5 && d > .9) ripple(hit.x, hit.z, Math.min(.8, .25 + d * .12))
      if (d > .3) touch.value.set(hit.x, hit.z, Math.min(1, touch.value.z + .3))
    },
    press() { if (!paused && !submerged.value && hit.z > -8.5 && hit.lengthSq()) splashAt(hit.x, 0, hit.z, .8) },
    prime() { update(.016) },
    intro() { introAt = time.value },
    window(name) { if (win === name) return; win = name; frames = 0; lastAbove = null; if (!name) camera.fov = 38 },
    setWindow(u, jump) { winU = u; if (jump) winS = u },
    start() { if (running) return; running = true; last = performance.now(); frames = 0; raf = requestAnimationFrame(frame) },
    stop() { running = false; cancelAnimationFrame(raf) },
    still(v, t = 3) { win = null; s = target = v; introAt = -99; time.value = t; update(.016); draw() },
    stillWindow(name, u, t = 5) { win = name; winU = winS = u; time.value = t; update(.016); draw() },
    get info() { return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, dpr, quality: lens.quality } },
    async ready() { await renderer.compileAsync(scene, camera) },
    dispose() { api.stop(); lens.dispose(); renderer.dispose() }
  }
  return api
}
