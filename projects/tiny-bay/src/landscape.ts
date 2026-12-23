/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

export const landscapeShader = /* wgsl */ `
@group(0) @binding(9) var skyTexture: texture_2d<f32>;

fn aurora(uv: vec2f) -> vec3f {
  var col = vec3f(0.0);
  let t = F.cam.w;
  // A pair of folded veils drifts across the sky. Their lower folds stay crisp, fading upward.
  for (var j = 0; j < 2; j++) {
    let layer = f32(j);
    let angle = uv.x + uv.y * .07 + layer * .635 + .023 * sin(uv.y * 3.0 + uv.x * 8.0 - t * .22);
    let phase = t * (.084 + .04 * layer);
    let curl = angle * 8.0 + phase + sin(angle * 10.0 - phase) * .56;
    let curve = .40 + .14 * layer + .155 * sin(curl) + .068 * sin(angle * 16.0 + phase) + .02 * sin(angle * 40.0 - phase);
    let h = uv.y - curve;
    let strand = vec3f(26.0 * cos(angle), 26.0 * sin(angle) + 1.7 * sin(angle * 22.0 + phase), h * 1.4 + phase);
    let folds = .43 + .44 * vnoise(strand) + .13 * vnoise(strand * vec3f(5.6, 2.0, 1.0));
    let curtain = exp(-abs(h) * select(29.0, 5.1, h > 0.0)) * smoothstep(-.08, .41, uv.y);
    let hue = .5 + .45 * sin(angle * 7.0 - phase) + .30 * h;
    let green = vec3f(.018, .52, .30);
    let blue = vec3f(.021, .179, .46);
    col += mix(green, blue, smoothstep(.20, 1.12, hue)) * curtain * folds * folds;
  }
  let stars = vec2f((uv.x / (2.0 * PI) + .5) * 5376.0, uv.y * 260.0);
  let grid = floor(stars);
  let cell = fract(stars);
  col += vec3f(.5, .65, .7) * step(.9985, hash21(grid)) * exp(-length(cell - .5) * 8.0) * smoothstep(.05, .8, uv.y);
  // An occasional shooting star quietly crosses the aurora.
  let phase = fract(t / 19.0);
  let travel = clamp(phase / .10, 0.0, 1.0);
  let head = vec2f(-.40 + travel * 1.2, .90 - travel * .62);
  let delta = vec2f(uv.x * 2.0, uv.y) - head;
  let along = dot(delta, normalize(vec2f(-1.2, .62)));
  let across = abs(dot(delta, normalize(vec2f(.62, 1.2))));
  let tail = exp(-across * 600.0) * smoothstep(0.0, .012, along) * (1.0 - smoothstep(.02, .25, along));
  let flash = smoothstep(0.0, .015, phase) * (1.0 - smoothstep(.085, .11, phase));
  col += vec3f(.6, .84, .85) * (tail + exp(-length(delta) * 450.0)) * flash * F.misc.y;
  return col;
}

// The density in each orbital band determines both its opacity and its shadow.
fn ringDensity(r:f32)->f32 {
  let inner=smoothstep(1.16,1.29,r)*(1.-smoothstep(1.48,1.52,r));
  let outer=smoothstep(1.55,1.57,r)*(1.-smoothstep(1.76,1.79,r));
  let dust=smoothstep(1.81,1.82,r)*(1.-smoothstep(1.84,1.95,r));
  return (.61*inner+.93*outer+.53*dust)*(.86+.12*sin(177.*r)+.076*sin(429.*r));
}

// Intersect the tilted disc and globe independently. The planet can eclipse
// the far ring while casting a second, narrower shadow across the cloud bands.
fn ringWorld(rd:vec3f, center:vec3f, radius:f32, sky:vec3f)->vec3f {
  let along=dot(rd,center);
  if(along<.979){return sky;}
  let tangent=normalize(cross(center,vec3f(0.,1.,0.)));
  let up=cross(tangent,center);
  let axis=normalize(up*.89-tangent*.31-center*.32);
  let light=normalize(-tangent*.85+up*.39-center*.19);
  let radial=length(rd*along-center)/radius;
  let nightTint=mix(vec3f(1.),vec3f(.58,.69,.78),F.misc.z);
  let gold=mix(vec3f(1.09,.786,.396),vec3f(1.15,.427,.121),F.misc.x)*nightTint;
  let jade=mix(vec3f(.034,.444,.417),vec3f(.024,.184,.312),F.misc.z);
  var col=sky+gold*.14*exp(-5.1*abs(radial-1.));
  var depth=2.;
  if(radial<1.01){
    depth=along-radius*sqrt(max(0.,1.-radial*radial));
    let n=normalize(rd*depth-center);
    let latitude=dot(n,axis);
    let drift=F.cam.w*F.misc.y*.005;
    let eddies=vnoise(n*5.+vec3f(drift,0.,0.))-.5;
    let vapor=vnoise(n*19.)-.5;
    let layer=latitude+.09*eddies+.027*vapor;
    let bands=noise2(vec2f(layer*24.,drift))*.43+noise2(vec2f(layer*91.,.26))*.19;
    let storm=smoothstep(.17,.58,bands+.33*eddies+.12*vapor);
    let surface=mix(jade,gold,.12+.56*storm+.11*sin(layer*12.));
    let incidence=dot(n,light);
    let ringHit=-latitude/dot(axis,light);
    let shade=select(1.,1.-.57*ringDensity(length(n+light*ringHit)),ringHit>0.);
    let direct=smoothstep(-.21,.42,incidence)*(.36+.70*max(0.,incidence));
    let scattering=pow(1.-max(0.,dot(-rd,n)),2.);
    let ambient=mix(vec3f(.11,.278,.355),vec3f(.041,.086,.16),F.misc.z);
    var body=surface*(ambient+direct*shade)+vec3f(.026,.091,.118);
    body+=scattering*mix(vec3f(.12,.404,.56),gold*.67,smoothstep(-.54,.42,incidence));
    body+=gold*.57*exp(-63.*abs(radial-1.));
    col=mix(col,body,1.-smoothstep(.984,1.01,radial));
  }
  let planeT=dot(axis,center)/dot(axis,rd);
  if(planeT<depth){
    let hit=(rd*planeT-center)/radius;
    let r=length(hit);
    let coverage=ringDensity(r);
    let shadowDistance=max(0.,-dot(hit,light));
    let daylight=smoothstep(.933,1.079,length(hit+shadowDistance*light));
    let ice=mix(jade*.61,gold*(.9+.27*sin(37.*r)),daylight);
    col=mix(col,ice,min(1.,coverage));
  }
  return mix(sky,col,(1.-F.environment.w*.69)*smoothstep(-.004,.05,rd.y));
}

// Eight crystal facets face the light at different angles. Their centres are
// finite points, so they drift relative to the distant sky during an orbit.
fn crystal(rd:vec3f,center:vec3f,radius:f32,phase:f32,sky:vec3f)->vec3f {
  let t=F.cam.w*F.misc.y;
  let delta=center+vec3f(.38*sin(.089*t+phase),.23*sin(.31*t+phase),0.)-F.cam.xyz;
  let along=dot(rd,delta);
  if(along<0. || length(rd*along-delta)>1.72*radius) { return sky; }
  let yaw=t*.12+phase;
  let axis=normalize(vec3f(.21*cos(phase),1.,.19*sin(phase)));
  let u=normalize(cross(axis,vec3f(cos(yaw),0.,sin(yaw))));
  let w=cross(u,axis);
  var nearest=0.;
  var farT=1000.;
  var face=axis;
  for(var i=0u;i<8u;i++){
    let n=select(-u,u,(i&1u)!=0u)+select(-w,w,(i&2u)!=0u)+select(-axis,axis,(i&4u)!=0u)*.61;
    let angle=dot(rd,n);
    let k=(radius+dot(delta,n))/angle;
    if(angle<0. && k>nearest) {nearest=k;face=n;}
    if(angle>0.) {farT=min(farT,k);}
  }
  if(farT<=nearest){return sky;}
  let n=normalize(face);
  let glint=pow(max(0.,dot(reflect(rd,n),normalize(vec3f(-1.,.7,.1)))),7.);
  let rim=1.-smoothstep(0.,radius*.4,farT-nearest);
  let refracted=refract(rd,n,.746);
  let cut=abs(dot(n,normalize(vec3f(.67,.51,.15))));
  let interior=mix(vec3f(.027,.36,.42),vec3f(.85,.96,1.),cut*cut);
  let transmission=sky*(.26+.43*abs(refracted.y));
  let light=interior*(.37+.51*dot(n,axis))+vec3f(1.,.78,.34)*glint;
  return mix(sky,transmission+light+vec3f(1.6,1.44,1.11)*rim*.56,.81);
}

fn landscape(rd:vec3f)->vec3f {
  let dusk=F.misc.x;
  let night=F.misc.z;
  let cloud=F.environment.w;
  let bearing=rd.xz/max(.0001,length(rd.xz));
  let elevation=asin(clamp(rd.y,-1.,1.));
  let forward=vec2f(-.548024,-.836463);
  let right=vec2f(.836463,-.548024);
  let angle=atan2(dot(bearing,right),dot(bearing,forward));
  let time=F.cam.w*F.misc.y;
  let aspect=F.res.x/F.res.y;

  // Map the sky strip to two hemispheres, with a distinct billow profile on
  // the opposite shore. Overlap the end columns instead of stretching them.
  let u=fract(.239+angle/PI+.094*sin(angle)+.005*sin(.09*time));
  let rear=1.-smoothstep(.26,.89,dot(bearing,forward));
  let height=max(0.,elevation)*(1.-.37*rear)+rear*(.016+.013*cos(3.*angle+.62));
  let v=(1.-3.87*clamp(height,0.,.17))*exp(-11.31*max(0.,height-.17));
  let uv=vec2f(.94*u,v);
  var sky=textureSampleLevel(skyTexture,lin,uv,0.).rgb;
  if(u<.064){
    sky=mix(textureSampleLevel(skyTexture,lin,uv+vec2f(.94,0.),0.).rgb,sky,smoothstep(0.,.064,u));
  }
  let brightness=dot(sky,vec3f(.2126,.7152,.0722));
  var col=sky*vec3f(.956,.973,1.);
  let amber=mix(vec3f(.092,.183,.269),vec3f(1.27,.484,.134),smoothstep(.13,.86,brightness));
  col=mix(col,mix(amber,sky*vec3f(1.12,.65,.44),.46),dusk);
  col=mix(col,vec3f(.099,.202,.31)+brightness*vec3f(.66,.68,.79),cloud);
  if(night>.5){
    col=mix(F.bgBottom.rgb,F.bgTop.rgb,smoothstep(.0,.17,elevation));
    col+=sky*.012+aurora(vec2f(angle,elevation*4.1));
    let stars=vec2f(angle*256./PI,elevation*108.);
    let magnitude=hash21(floor(stars));
    let star=fract(stars)-.5+.48*(hash21(floor(stars)+8.7)-.5);
    let sparkle=exp(-length(star)*9.5);
    let twinkle=.72+.28*sin(time*1.71+183.5*magnitude);
    col+=vec3f(1.56,1.68,1.96)*twinkle*smoothstep(.87,.995,magnitude)*(sparkle*sparkle+.11*sparkle);
  }

  let sunBearing=normalize(F.sun.xz);
  let glow=normalize(vec3f(sunBearing.x,mix(.098,.056,dusk),sunBearing.y));
  let delta=length(rd-glow);
  let sun=mix(vec3f(1.,.76,.36),vec3f(1.,.51,.176),dusk);
  let radiance=(1.-night)*(1.-cloud)*F.sun.w;
  col+=radiance*sun*(.18*exp(-delta*6.)+.81*exp(-delta*35.));
  col+=radiance*vec3f(2.7,2.,1.53)*(1.-smoothstep(.011,.013,delta));

  let eye=normalize(forward+right*min(.35,aspect*mix(.114,.16,smoothstep(.54,1.,aspect))));
  let center=normalize(vec3f(eye.x,.077,eye.y));
  col=ringWorld(rd,center,clamp(aspect*.106,.043,.067),col);
  if(elevation>-.015 && elevation<.219) {
    col=crystal(rd,vec3f(-25.4,4.84,-17.85),.42,1.81,col);
    col=crystal(rd,vec3f(-12.1,2.71,-12.48),.112,.37,col);
    col=crystal(rd,vec3f(-23.17,4.67,-61.12),.292,3.12,col);
  }
  if(cloud>.5) {
    let p=vec2f(angle*90./PI,elevation*48.)+vec2f(-.33,.72)*time;
    let cell=floor(p);
    let seed=vec2f(cell.x-floor(cell.x/180.)*180.,cell.y);
    let offset=vec2f(hash21(seed+3.1),hash21(seed+7.5))*.72+.14;
    let r=length(fract(p)-offset);
    col+=vec3f(.61,.74,.87)*smoothstep(.61,.94,hash21(seed))*exp(-r*r*242.)*cloud;
  }
  return col*F.environment.x;
}
`;
