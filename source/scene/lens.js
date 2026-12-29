// The camera's glass: light bloom, focus, grade and grain. Three quality steps, so slower machines keep the picture and lose the polish.
import { WebGLRenderTarget, HalfFloatType, DepthTexture, UnsignedIntType, Scene, OrthographicCamera, Mesh, PlaneGeometry, ShaderMaterial, Vector2, NoToneMapping, AdditiveBlending, NoBlending } from 'three'

const vertexShader = 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }'
export function createLens(renderer, time) {
  const cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1), scene = new Scene(), quad = new Mesh(new PlaneGeometry(2, 2)); quad.frustumCulled = false; scene.add(quad)
  const main = new WebGLRenderTarget(8, 8, { type: HalfFloatType, samples: 4 }); main.depthTexture = new DepthTexture(8, 8, UnsignedIntType)
  const LEVELS = 5, mips = Array.from({ length: LEVELS }, () => new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false }))
  const mat = (fragmentShader, uniforms, extra) => new ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false, ...extra })
  const down = mat(`uniform sampler2D t; uniform vec2 px; uniform float first; varying vec2 u;
    vec3 s(vec2 o){ return clamp(texture2D(t,u+o*px).rgb,0.,12.); }
    void main(){ vec3 c=s(vec2(0.))*.25+(s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)))*.125+(s(vec2(-2.,0.))+s(vec2(2.,0.))+s(vec2(0.,-2.))+s(vec2(0.,2.)))*.0625;
      if(first>.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.82,1.5,l); } gl_FragColor=vec4(c,1.); }`, { t: { value: null }, px: { value: new Vector2() }, first: { value: 0 } })
  const up = mat(`uniform sampler2D t; uniform vec2 px; varying vec2 u; vec3 s(float x,float y){ return texture2D(t,u+vec2(x,y)*px*1.4).rgb; }
    void main(){ vec3 c=s(0.,0.)*.25+(s(-1.,0.)+s(1.,0.)+s(0.,-1.)+s(0.,1.))*.125+(s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.))*.0625; gl_FragColor=vec4(c*.85,1.); }`, { t: { value: null }, px: { value: new Vector2() } }, { blending: AdditiveBlending, transparent: true })
  const U = { t: { value: main.texture }, d: { value: main.depthTexture }, b: { value: mips[0].texture }, px: { value: new Vector2() }, time, near: { value: .1 }, far: { value: 400 }, focus: { value: 10 }, dof: { value: 1 }, bloom: { value: .5 }, under: { value: 0 }, night: { value: 0 }, aspect: { value: 1 }, rush: { value: 0 } }
  const show = mat(`uniform sampler2D t,d,b; uniform vec2 px; uniform float time,near,far,focus,dof,bloom,under,night,aspect,rush; varying vec2 u;
    float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    float dist(vec2 q){ float z=texture2D(d,q).r*2.-1.; return 2.*near*far/(far+near-z*(far-near)); }
    float coc(float z){ return clamp((abs(z-focus)/z-.30)*1.25,0.,1.); }
    vec3 neutral(vec3 c){ float x=min(c.r,min(c.g,c.b)); float o=x<.08?x-6.25*x*x:.04; c-=o; float p=max(c.r,max(c.g,c.b)); if(p<.76) return c+o*.5; float n=1.-.0576/(p-.52); c*=n/p; float g=1.-1./(.15*(p-n)+1.); return mix(c,vec3(n),g); }
    void main(){ vec2 q=u; vec2 m=u-.5;
      q+=under*vec2(sin(u.y*17.+time*1.1),cos(u.x*14.+time*.9))*.0011;
      vec3 c;
      #if QUALITY > 1
        float z=dist(q), k=coc(z)*dof; vec3 sum=vec3(0.); float w=0.; float R=6.5;
        if(k<.02&&coc(dist(q+vec2(px.x*9.,0.)))*dof<.02&&coc(dist(q-vec2(px.x*9.,0.)))*dof<.02) c=texture2D(t,q).rgb;
        else { for(int i=0;i<20;i++){ float r=sqrt((float(i)+.5)/20.); float a=float(i)*2.39996+hash(gl_FragCoord.xy)*1.2; vec2 o=vec2(cos(a),sin(a))*r*R*px; float zz=dist(q+o); float kk=coc(zz)*dof; if(zz>z) kk=min(kk,k); float g=smoothstep(r-.25,r+.05,kk)+.02; vec3 s=clamp(texture2D(t,q+o).rgb,0.,6.); g*=1.+dot(s,vec3(.33))*.9; sum+=s*g; w+=g; } c=sum/w; }
      #else
        c=texture2D(t,q).rgb;
      #endif
      #if QUALITY > 0
                c+=texture2D(b,q).rgb*bloom;
      #endif
      c=neutral(clamp(c,0.,24.)); float l=dot(c,vec3(.3,.58,.12));
      c=mix(vec3(l),c,1.12); c=mix(c,c*c*(3.-2.*c),.42);
      c*=1.-smoothstep(.18,.95,dot(m*vec2(min(aspect,1.8)*.72,1.),m*vec2(min(aspect,1.8)*.72,1.))*2.)*.34;
      gl_FragColor=vec4(max(c,0.),1.);
      #include <colorspace_fragment>
      gl_FragColor.rgb+=(hash(gl_FragCoord.xy+fract(time)*61.)-.5)*.026; }`, U, { defines: { QUALITY: 2 } })
  const pass = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(scene, cam) }
  let quality = 2
  return {
    uniforms: U, main,
    get quality() { return quality },
    set quality(q) { quality = q; show.defines.QUALITY = q; show.needsUpdate = true; main.samples = q > 1 ? 4 : 2; main.dispose() },
    resize(w, h) { main.setSize(w, h); U.px.value.set(1 / w, 1 / h); U.aspect.value = w / h; mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)))) },
    finish() {
      const auto = renderer.autoClear, tone = renderer.toneMapping; renderer.autoClear = false; renderer.toneMapping = NoToneMapping
      if (quality > 0) {
        let from = main
        mips.forEach((m, i) => { down.uniforms.t.value = from.texture; down.uniforms.px.value.set(1 / from.width, 1 / from.height); down.uniforms.first.value = i ? 0 : 1; pass(down, m); from = m })
        for (let i = LEVELS - 1; i > 0; i--) { up.uniforms.t.value = mips[i].texture; up.uniforms.px.value.set(1 / mips[i].width, 1 / mips[i].height); pass(up, mips[i - 1]) }
      }
      pass(show, null); renderer.autoClear = auto; renderer.toneMapping = tone
    },
    dispose() { main.dispose(); mips.forEach(m => m.dispose()) }
  }
}
