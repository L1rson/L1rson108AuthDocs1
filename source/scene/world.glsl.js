// Shared GLSL: one sky, one noise, one fog, so every surface agrees on the light.
export const noise = /* glsl */`
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=.5; } return s; }
`
export const sky = /* glsl */`
uniform float night;
float cell(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec3 skyColor(vec3 d){
  float h=clamp(d.y,0.,1.);
  vec3 top=mix(vec3(.36,.43,.39),vec3(.005,.010,.010),night), mid=mix(vec3(.80,.63,.49),vec3(.022,.026,.025),night), low=mix(vec3(.80,.29,.165),vec3(.60,.15,.062),night);
  vec3 c=mix(low,mid,smoothstep(0.,mix(.2,.15,night),h));
  c=mix(c,top,smoothstep(.1,.5,h));
  float sun=max(dot(normalize(d),normalize(vec3(-.52,.2,-.82))),0.);
  c+=vec3(1.,.62,.38)*(pow(sun,5.)*.2+pow(sun,70.)*.35)*(1.-night*.94);
  return c;
}
`
export const caustic = /* glsl */`
float caustic(vec2 p,float t){
  vec2 q=p; float c=0.;
  for(int i=0;i<3;i++){ float fi=float(i);
    q=p*1.1+vec2(cos(t*.4-q.x+fi)+sin(t*.35+q.y),sin(t*.3-q.y+fi)+cos(t*.45+q.x));
    c+=1./length(vec2(p.x/(sin(q.x+t*.3)+1.4),p.y/(cos(q.y+t*.3)+1.4))*.0+vec2(sin(q.x)*1.4,cos(q.y)*1.4)+.02);
  }
  return clamp(pow(c*.16,2.2),0.,1.6);
}
`
