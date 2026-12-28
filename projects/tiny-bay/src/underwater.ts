/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

export const underwaterShader = /* wgsl */ `
@vertex fn vsReef(v:VIn,@builtin(instance_index) instance:u32) -> SOut {
  var o:SOut;
  o.n=v.nrm;
  o.uv=v.uv;
  o.lp=v.pos;
  var p=v.pos;
  let t=F.cam.w;
  if (v.uv.x>=3.) {
    // Schools trace separate loops around the channel. A phase delay bends the tail
    // on each stroke while the head stays on the tangent to the route.
    let seed=f32(instance);
    let shoal=f32(instance / 32u);
    let id=f32(instance % 32u);
    let offset=hash21(vec2f(seed,1.));
    let phase=t*(.235+.047*shoal)+shoal*1.7+.064*id-.86;
    let fin=sin(t*(6.6+offset*3.1)+phase+v.pos.x*4.);
    p.z+=fin*max(0.,.26-p.x)*.241;
    p*=.098+.179*offset;
    let yaw=normalize(vec2f(cos(phase),-.39*sin(phase)));
    p=vec3f(p.x*yaw.x-p.z*yaw.y,p.y,p.x*yaw.y+p.z*yaw.x);
    o.n=vec3f(v.nrm.x*yaw.x-v.nrm.z*yaw.y,v.nrm.y,v.nrm.x*yaw.y+v.nrm.z*yaw.x);
    let radius=2.4+hash21(vec2f(seed,3.26))*.77;
    let x=radius*sin(phase)-1.76*shoal+1.32*sin(shoal*3.);
    let z=2.73+shoal*.97+radius*.39*cos(phase)+.21*sin(seed*3.);
    let y=F.water.x-.681+.236*sin(phase*2.+shoal)+.38*(offset-.5)+.098*sin(t+seed);
    p+=vec3f(x,y,z);
    o.uv.x+=.074*shoal;
    o.uv.y=offset;
  } else if (v.uv.x>=1. && v.uv.x<2.1){
    let bend=v.uv.y*v.uv.y;
    let phase=t*.92+dot(p.xz,vec2f(2.7,1.3))-v.uv.y*2.4;
    p.x+=bend*(.135*sin(phase)+.045*cos(phase*2.7));
    p.z+=bend*.088*cos(phase*.75);
  }
  o.wp=p;
  o.clip=F.viewProj*vec4f(p,1.);
  return o;
}

@fragment fn fsReef(i:SOut) -> OOut {
  let p=i.wp;
  let light=submergedSun();
  let V=normalize(F.cam.xyz-p);
  let n=normalize(i.n);
  let N=select(-n,n,dot(n,V)>0.);
  let sun=max(0.,dot(N,light));
  let shoal=i.uv.x>2.9;
  let shade=shadowAt(p);
  let depth=max(0.,F.water.x-p.y);
  let lines=focalLines(p.xz*.62+light.xz*depth*.51);
  let caustic=.14+.96*lines;
  let illumination=vec3f(.163,.364,.472)*(.58+.39*N.y)+sunColor()*(.32+sun*.83)*shade*(.61+caustic);
  let night=F.misc.z;
  var albedo=vec3f(0.);
  var glow=vec3f(0.);
  if(shoal){
    // Silvery sides, dark blue backs, gilded ventral fins and an iridescent lateral line.
    let uv=i.lp.xy;
    let stripe=sin(uv.x*48.+uv.y*4.);
    let coral=smoothstep(.55,.66,i.uv.y);
    let side=mix(vec3f(.12,.56,.81),vec3f(1.,.41,.054),coral);
    let back=mix(vec3f(.016,.089,.19),vec3f(.32,.079,.008),coral);
    albedo=mix(mix(vec3f(.85,.92,.79),side,smoothstep(-.105,.01,uv.y)),back,smoothstep(.0,.114,uv.y));
    albedo*=1.-.41*smoothstep(.51,.88,stripe)*smoothstep(-.053,.02,uv.y);
    if(i.uv.x>=3.46){albedo=vec3f(.97,.42,.073)*(.71+.29*sin(94.*uv.y+21.*uv.x));}
    let flash=pow(max(dot(N,normalize(V+light)),0.),13.);
    let iris=length(uv-vec2f(.441,.031));
    let eye=1.-smoothstep(.017,.023,iris);
    albedo=mix(albedo,vec3f(.84,.64,.32),1.-smoothstep(.026,.032,iris));
    let gill=exp(-122.*abs(uv.x-.338+1.87*uv.y*uv.y))*(1.-smoothstep(.057,.123,abs(uv.y)));
    albedo*=1.-.76*gill;
    let scales=noise2(uv*vec2f(74.,118.));
    albedo*=.79+.41*scales;
    glow=vec3f(.41,.81,1.)*(flash*.73+.18+.47*night)*exp(-abs(uv.y+.008)*97.);
    glow+=vec3f(.83,.93,.92)*flash*shade*F.sun.w;
    albedo*=1.-.99*eye;
    glow*=1.-eye;
    glow+=vec3f(.84,.97,1.)*exp(-163.*length(uv-vec2f(.448,.039)));
  } else if(i.uv.x>2.1){
    let tips=smoothstep(1.,5.,i.uv.y);
    let polyps=.57+.49*noise2(p.xy*96.+p.z*84.);
    let pigment=mix(vec3f(.988,.118,.041),vec3f(.985,.424,.055),smoothstep(2.32,2.43,i.uv.x));
    albedo=pigment*(.32+tips)*polyps;
    glow=mix(vec3f(.42,.042,.019),vec3f(.26,.112,.84),night)*tips*tips*polyps;
  } else if(i.uv.x>=1.) {
    let tissue=noise2(i.lp.xy*vec2f(93.,17.)+i.lp.z*37.);
    let green=mix(vec3f(.013,.113,.072),vec3f(.195,.496,.187),i.uv.y);
    let copper=mix(vec3f(.176,.03,.018),vec3f(.71,.17,.052),i.uv.y);
    albedo=mix(green,copper,smoothstep(1.76,1.84,i.uv.x))*(.68+.54*tissue);
    glow=albedo*.54*max(0.,-dot(N,light))*F.sun.w;
    glow+=vec3f(.007,.28,.25)*night*smoothstep(.47,.98,i.uv.y)*tissue;
  }else{
    let stone=vnoise(p*vec3f(6.,12.,6.));
    let chips=vnoise(p*43.+stone*1.7);
    let strata=vnoise(p*vec3f(33.,151.,31.)+stone+chips*.86);
    let algae=smoothstep(.53,.84,N.y+.52*stone-.2);
    let veins=1.-smoothstep(.0,.073,abs(.53-strata-.14*(chips-.5)));
    let pits=noise2(p.xy*173.+p.z*95.);
    albedo=mix(vec3f(.27,.229,.214),vec3f(.084,.271,.19),algae);
    albedo*=(.16+.42*stone+.39*chips+.16*pits+.69*strata)*(.37+.93*chips);
    albedo+=vec3f(.21,.16,.106)*veins*pits;
    glow=vec3f(.019,.49,.58)*night*smoothstep(.64,.88,stone)*smoothstep(.67,.92,strata);
  }
  let point=albedo*illumination*vec3f(.63,.714,.81)+glow*.613;
  return oout(point,p);
}

// Render the underside of the same ocean. Refraction opens a cone of sky overhead,
// surrounded by total internal reflection and broken highlights on the wave facets.
fn diveView(px:vec2i,info:vec4f,solid:vec3f) -> vec3f {
  let t=F.cam.w*F.misc.y;
  let ndc=(vec2f(px)+.5)*F.res.zw*vec2f(2.,-2.)+vec2f(-1.,1.);
  let far=F.invViewProj*vec4f(ndc,1.,1.);
  let rd=normalize(far.xyz/far.w-F.cam.xyz);
  let waterDistance=(F.water.x-F.cam.y)/max(.0001,rd.y);
  let distanceToSurface=min(info.x,waterDistance);
  let night=F.misc.z;
  let rain=F.environment.w;
  let dusk=F.misc.x;
  let sunlight=submergedSun();
  let sun=normalize(vec3f(sunlight.x,.48,sunlight.z));
  let up=smoothstep(-.81,.49,rd.y);
  let halo=pow(max(0.,dot(sun,rd)),5.);
  let deep=mix(vec3f(.001,.009,.03),vec3f(.002,.121,.236),up);
  let sky=mix(vec3f(.077,.563,.768),vec3f(.632,.301,.122),dusk);
  let blue=mix(deep*.84,sky*.62,halo*.58);
  let haze=mix(blue,vec3f(.001,.009,.038)+blue*.13,night);
  let mist=mix(haze,vec3f(.029,.112,.156),rain*.66);
  let absorption=exp(-distanceToSurface*vec3f(.46,.27,.23));
  var col=mix(mist,solid,absorption);

  if(waterDistance<info.x){
    let p=F.cam.xz+rd.xz*waterDistance;
    let pressure=wsample(p);
    let slow=noise2(p*2.2+t*.26);
    let wave=sin(p*vec2f(6.,13.)+1.55*slow+t*1.76);
    let ripple=vec2f(noise2(p*vec2f(22.,39.)+t*.94),noise2(p*vec2f(41.,26.)-t*.71))-.5;
    let n=normalize(vec3f(pressure.y+.084*wave.x+.21*ripple.x,-1.,pressure.z+.094*wave.y+.21*ripple.y));
    let view=refract(rd,n,1.333);
    // Outside Snell's window refract returns zero. Fade the sky in from the
    // transmitted side so a grazing ray cannot sample the zenith by mistake.
    let critical=smoothstep(.0,.21,dot(view,-n));
    let folded=reflect(rd,n);
    let sheen=max(0.,dot(folded,-sunlight));
    let glint=pow(sheen,9.)*(.28+.81*slow);
    let fold=focalLines(p*.48);
    var reflected=mist*(.68+slow*.41+.39*wave.y)+sky*(glint*1.03+.23*max(.0,wave.x+ripple.y)+.217*fold)*(1.-.87*night);
    if(critical>0.){
      reflected=mix(reflected,skyPanorama(view,false),critical*.82);
    }
    col=mix(mist,reflected,exp(-waterDistance*.15));
  }

  // Integrate the moving pattern of surface illumination along the camera ray.
  let extent=min(13.,distanceToSurface);
  var beams=0.;
  for(var k=0;k<12;k++){
    let d=extent*(f32(k)+.5)/12.;
    let p=F.cam.xyz+d*rd;
    let h=max(0.,F.water.x-p.y);
    let foot=p.xz+sunlight.xz*(h/sunlight.y);
    let warp=noise2(foot*.92+t*.072);
    let band=noise2(foot*vec2f(2.1,.831)+.61*warp-t*.054);
    beams+=smoothstep(.48,.94,band)*exp(-.76*h-.18*d)*(.32+.68*warp);
  }
  col+=mix(sky,vec3f(.011,.092,.162),night)*beams*extent*.043*(.13+1.75*halo+up*.46)*(1.-.61*rain);
  // Suspended silt stays in the water column as the camera turns.
  for(var j=0;j<3;j++){
    let d=.85+f32(j)*1.51;
    let q=normalize(rd*d+vec3f(.055*sin(t*.3),.048*sin(t*.23),.076*sin(t*.37)));
    let grid=vec2f(atan2(q.x,q.z),asin(clamp(q.y,-1.,1.)))*(14.+f32(j)*9.);
    let seed=hash21(floor(grid));
    let grain=fract(grid)-.5+.66*vec2f(seed-.5,hash21(floor(grid)+.84)-.5);
    let dust=exp(-dot(grain,grain)*mix(4600.,183.,seed));
    col+=vec3f(.39,.78,.93)*dust*seed*seed*.127*smoothstep(.0,.25,extent-d);
  }
  return col;
}
`;
