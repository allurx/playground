/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

export const landscapeShader = /* wgsl */ `
@group(0) @binding(9) var skyTexture: texture_2d<f32>;
@group(0) @binding(11) var cloudTexture:texture_2d<f32>;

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

// The same planet is sampled by the sky, the reflected ray above water and
// the refracted ray below it. Keep its direction independent of the lens.
fn ringDensity(r:f32)->f32 {
  let inner=smoothstep(1.12,1.31,r)*(1.-smoothstep(1.47,1.49,r));
  let outer=smoothstep(1.51,1.52,r)*(1.-smoothstep(1.64,1.69,r));
  let dust=smoothstep(1.69,1.72,r)*(1.-smoothstep(1.75,1.91,r));
  let lanes=.73+.075*sin(178.*r)+.047*sin(389.*r)+.17*noise2(vec2f(731.*r,3.));
  return (.79*inner+outer+.42*dust)*lanes;
}

fn gasClouds(n:vec3f,latitude:f32,daylight:vec3f)->vec3f{
  let spin=F.cam.w*F.misc.y*.003;
  let lon=dot(n,vec3f(.78,-.28,-.56));
  var p=vec2f(lon+spin,latitude);
  // Shear the cloud bands around an oval storm. Smaller eddies ride the jet stream.
  let eye=(p-vec2f(-.21,-.24))*vec2f(1.,1.8);
  let r=length(eye);
  let twist=3.6*exp(-r*r*42.);
  p+= (vec2f(eye.x*cos(twist)+eye.y*sin(twist),eye.y*cos(twist)-eye.x*sin(twist))-eye)*vec2f(1.,.555);
  let flow=noise2(p*vec2f(8.,21.)+7.5);
  let storm=noise2(p*vec2f(27.,41.)+4.*flow);
  let small=noise2(p*vec2f(82.,141.)+2.*storm);
  let fine=noise2(p*215.+small);
  let band=p.y+.041*(flow-.5)+.021*(storm-.5)+.009*(small-.5)+.003*(fine-.5);
  let raw=.52*noise2(vec2f(band*11.,.14))+.23*noise2(vec2f(band*49.,4.))
         +.14*noise2(vec2f(band*153.,.7))+.11*small;
  let stripes=smoothstep(.16,.82,raw+.07*sin(40.*band)+.08*storm);
  let amber=vec3f(.509,.219,.102);
  let base=mix(vec3f(.012,.084,.161),vec3f(.081,.389,.482),stripes);
  let cloud=mix(base,mix(amber,daylight,.64+.31*fine),smoothstep(.61,.93,stripes));
  let oval=(1.-smoothstep(.077,.17,r))*(.23+.39*storm+.27*small);
  return mix(cloud,amber,oval)*(.81+.22*small+.16*fine);
}

fn ringWorld(rd:vec3f,center:vec3f,sky:vec3f,veil:f32)->vec3f{
  let along=dot(rd,center);
  if(along<.68 || rd.y<0.){return sky;}
  let radius=.289;
  let tangent=normalize(cross(center,vec3f(0.,1.,0.)));
  let up=cross(tangent,center);
  let axis=normalize(up*.91-tangent*.34-center*.243);
  let light=normalize(-tangent*.88+up*.36-center*.13);
  let radial=length(rd*along-center)/radius;
  let night=F.misc.z;
  let gold=mix(vec3f(1.15,.953,.684),vec3f(1.23,.452,.161),F.misc.x);
  let illuminant=mix(gold,vec3f(.18,.51,.67),night);
  var col=sky+illuminant*.215*exp(-21.*abs(radial-1.));
  var depth=2.;
  if(radial<1.004){
    depth=along-radius*sqrt(max(0.,1.-radial*radial));
    let n=normalize(rd*depth-center);
    let latitude=dot(n,axis);
    let surface=gasClouds(n,latitude,gold);
    let ringHit=-latitude/dot(axis,light);
    let shade=select(1.,1.-.65*ringDensity(length(n+light*ringHit)),ringHit>0.);
    let direct=max(0.,dot(n,light));
    let edge=pow(1.-max(0.,dot(-rd,n)),2.2);
    let shadow=mix(vec3f(.017,.051,.117),vec3f(.002,.005,.021),night);
    var body=shadow+surface*(vec3f(.121,.18,.285)+direct*1.41*shade)*mix(vec3f(1.),vec3f(.19,.36,.47),night);
    body+=edge*mix(vec3f(.064,.18,.25),illuminant,smoothstep(-.19,.54,dot(n,light)));
    body+=illuminant*1.28*exp(-179.*abs(radial-1.))*(.38+direct);
    col=mix(col,body,1.-smoothstep(.996,1.004,radial));
  }

  // Eclipse the far side of the rings and cast their shadow across the globe.
  let tilt=dot(axis,rd);
  if(tilt< -.001){
    let t=dot(axis,center)/tilt;
    if(t<depth){
      let hit=(rd*t-center)/radius;
      let r=length(hit);
      let sunlight=smoothstep(.96,1.057,length(hit-light*min(0.,dot(hit,light))));
      let ice=mix(vec3f(.036,.08,.162),illuminant*(.78+.21*sin(37.*r)),sunlight);
      col=mix(col,ice,ringDensity(r));
    }
  }
  let haze=smoothstep(.0,.14,rd.y);
  let transmission=(.45+.52*haze)*(1.-.44*F.environment.w)*(1.-veil*.54);
  return mix(sky,col,transmission*smoothstep(.0,.023,rd.y));
}

// Place banks around the full azimuth so the horizon stays continuous on
// a complete turn. A cloud can cross either boundary of its angular cell.
fn cumulus(colour:vec3f,angle:f32,elevation:f32,light:f32,alignment:f32,planet:f32)->vec3f {
  if(elevation<-.023 || elevation>.37){return colour;}
  let time=F.cam.w*F.misc.y;
  let dusk=F.misc.x;
  let night=F.misc.z;
  let rain=F.environment.w;
  let warm=pow(max(0.,alignment),9.);
  let mist=mix(vec3f(.591,.761,.921),vec3f(.931,.517,.279),dusk);
  var result=colour;
  for(var i=0;i<3;i++){
    let depth=f32(i)*.5;
    let count=42.-14.*f32(i);
    let lane=angle*count/(2.*PI)+depth*3.71-time*(.009+.005*depth);
    for(var j=-1;j<=1;j++){
      let cell=floor(lane)+f32(j);
      let seed=vec2f(cell-count*floor(cell/count),depth*71.3+19.);
      let pick=hash21(seed+4.1);
      let size=hash21(seed+8.7);
      let offset=hash21(seed+1.37);
      let side=select(-1.,1.,hash21(seed+7.81)>.5);
      let width=(.93+.79*size)*(2.*PI)/count;
      let height=width*(.266+.186*pick);
      let centre=.006+.017*size+depth*(.022+.067*offset);
      let y=(elevation-centre)/height;
      let x=(lane-cell-.26-.48*offset)*(2.*PI)/(width*count);
      let uv=vec2f(.5+side*(x+.043*y*sin(offset*14.+time*.12)),.5-y-.053*x*(pick-.5));
      if(any(uv<=vec2f(.002)) || any(uv>=vec2f(.998))){continue;}
      let tile=floor(2.*vec2f(hash21(seed+2.28),hash21(seed+5.72)));
      let data=textureSampleLevel(cloudTexture,lin,(tile+uv)*.5,0.);
      // The atlas keeps the right, left and overhead light paths separate.
      // A mirrored silhouette must exchange its lateral lighting as well.
      let direct=mix(data.g,data.r,smoothstep(-.38,.38,side*light));
      let lit=sqrt(.76*direct+.24*data.b);
      let crest=smoothstep(.54,.91,lit);
      let shade=mix(vec3f(.213,.346,.579),vec3f(.377,.228,.254),dusk);
      let bright=mix(vec3f(1.19,1.173,1.097),vec3f(1.54,.801,.406),dusk);
      var cloud=mix(shade,bright,lit)+vec3f(.184,.089,.024)*crest*warm;
      cloud=mix(cloud,mist,.54-.47*depth);
      cloud=mix(cloud,mix(vec3f(.079,.159,.236),vec3f(.617,.721,.811),lit),rain);
      cloud=mix(cloud,mix(vec3f(.017,.034,.094),vec3f(.154,.259,.349),lit),night);
      let breaks=smoothstep(.19,.79,pick+.41*rain);
      let amount=mix(.543,.926*breaks,depth);
      let open=1.-.906*planet*smoothstep(.013,.13,elevation);
      let alpha=data.a*amount*open*smoothstep(-.014,.026,elevation)*(1.-.37*night);
      result=mix(result,cloud,alpha);
    }
  }
  return result;
}

fn skyPanorama(rd:vec3f, rain:bool)->vec3f {
  let dusk=F.misc.x;
  let night=F.misc.z;
  let cloud=F.environment.w;
  let bearing=rd.xz/max(.0001,length(rd.xz));
  let elevation=asin(clamp(rd.y,-1.,1.));
  let forward=vec2f(-.548024,-.836463);
  let right=vec2f(.836463,-.548024);
  let angle=atan2(dot(bearing,right),dot(bearing,forward));
  let time=F.cam.w*F.misc.y;

  // Map the sky strip to two hemispheres, with a distinct billow profile on
  // the far horizon. Overlap the end columns instead of stretching them.
  let u=fract(.239+angle/PI+.094*sin(angle)+.005*sin(.09*time));
  let rear=1.-smoothstep(.26,.89,dot(bearing,forward));
  let height=max(0.,elevation)*(1.-.37*rear)+rear*(.016+.013*cos(3.*angle+.62));
  let v=(1.-3.87*clamp(height,0.,.17))*exp(-11.31*max(0.,height-.17));
  let uv=vec2f(.94*u,v);
  var sky=textureSampleLevel(skyTexture,lin,uv,0.).rgb;
  if(u<.064){
    sky=mix(textureSampleLevel(skyTexture,lin,uv+vec2f(.94,0.),0.).rgb,sky,smoothstep(0.,.064,u));
  }
  // High cirrus follows the cool blue gradient above the sunlit haze.
  let zenith=mix(vec3f(.094,.344,.656),vec3f(.021,.089,.267),smoothstep(.21,.78,elevation));
  let vapour=mix(vec3f(.617,.807,.931),zenith,smoothstep(.0,.18,elevation));
  let brightness=dot(sky,vec3f(.2126,.7152,.0722));
  // Use the same wind and time for the high clouds and the broken veil
  // hanging in front of the planet. Only the latter darkens in a shower.
  let streak=smoothstep(.067,.83,brightness);
  let altitude=smoothstep(.0,.279,elevation);
  let amber=mix(vec3f(.092,.183,.269),vec3f(1.27,.484,.134),smoothstep(.13,.86,brightness));
  var col=mix(mix(vapour,sky*vec3f(.92,.98,1.),.243),mix(amber,sky*vec3f(1.12,.65,.44),.42),dusk);
  col=mix(col,vec3f(.087,.179,.24)+brightness*vec3f(.55,.625,.73),cloud);
  let horizon=mix(vec3f(.82,.92,.99),vec3f(1.16,.471,.156),dusk);
  if(night>.5){
    col=mix(F.bgBottom.rgb,F.bgTop.rgb,smoothstep(.0,.21,elevation));
    col+=sky*.007;
  }

  let sunBearing=normalize(F.sun.xz);
  let glow=normalize(vec3f(sunBearing.x,mix(.099,.049,dusk),sunBearing.y));
  let delta=length(rd-glow);
  let sun=mix(vec3f(1.,.84,.617),vec3f(1.,.29,.057),dusk);
  let radiance=(1.-night)*(1.-cloud*.89)*F.sun.w;
  col+=radiance*sun*(.25*exp(-delta*6.)+.93*exp(-delta*37.));
  col+=radiance*sun*4.76*(1.-smoothstep(.011,.014,delta));

  let p=vec2f(sin(angle)*4.+cos(angle)*1.71,elevation*16.)+vec2f(-.026,.003)*time;
  let swirl=noise2(p*1.6);
  let clouds=.51*noise2(p+.77*swirl)+.28*noise2(p*3.21+1.3*swirl)+.142*noise2(p*7.93)+.068*noise2(p*23.4);
  let shelf=smoothstep(.38,.741,clouds-.053+.097*streak+cloud*.167-.068*night);
  let veil=clamp(shelf*(1.-smoothstep(.106,.32,elevation))+.164*streak,0.,1.);
  let eye=normalize(forward+right*.242);
  let center=normalize(vec3f(eye.x,.208,eye.y));
  col=ringWorld(rd,center,col,veil);
  let storm=mix(vec3f(.035,.098,.162),horizon*.81,smoothstep(.19,.87,1.21-clouds-.475*altitude));
  let wisp=1.-smoothstep(.202,.437,elevation);
  col=mix(col,storm*(1.-.74*night),shelf*(.102+.58*cloud)*wisp);
  col+=radiance*sun*.75*exp(-9.*delta)*max(.0,streak-.28)*shelf;
  if(night>.5){col+=aurora(vec2f(angle,elevation*4.1))*.65;}
  let lateral=dot(sunBearing,vec2f(-bearing.y,bearing.x));
  col=cumulus(col,angle,elevation,lateral,dot(sunBearing,bearing),smoothstep(.907,.967,dot(center,rd)));
  if(cloud>.5 && rain){
    // Wind shears each layer of rain. Use different fall speeds and apparent lengths.
    for(var j=0;j<2;j++){
      let layer=f32(j);
      let grid=vec2f(angle-.23*elevation,elevation)*vec2f(173.+94.*layer,24.+17.*layer);
      let cell=grid+vec2f(.91*time,time*(21.+9.*layer));
      let id=floor(cell);
      let seed=hash21(id);
      let offset=fract(cell)-vec2f(.11+.78*hash21(id+6.4),.5);
      let segment=exp(-abs(offset.x)*29.-offset.y*offset.y*17.);
      col+=vec3f(.25,.389,.56)*segment*smoothstep(.72,.978,seed);
    }
  }
  return col*F.environment.x;
}

fn landscape(rd:vec3f)->vec3f {
  return skyPanorama(rd,true);
}
`;
