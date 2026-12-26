/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { RIPPLE_COUNT } from "./terrain.ts";
import { landscapeShader } from "./landscape.ts";

export const sceneShader = /* wgsl */ `
struct Frame {
  viewProj: mat4x4f, invViewProj: mat4x4f, shadowVP: mat4x4f,
  cam: vec4f, sun: vec4f, res: vec4f, water: vec4f, sigma: vec4f, waterTint: vec4f,
  sand: vec4f, sandWet: vec4f, edgeLight: vec4f, deepWater: vec4f,
  bgTop: vec4f, bgBottom: vec4f,
  // Sky radiance, wind, afternoon lighting and cloud cover.
  environment: vec4f, misc: vec4f, ripples:array<vec4f,${RIPPLE_COUNT}>
};
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> inst: array<vec4f>;
@group(0) @binding(2) var waterTex: texture_2d<f32>;
@group(0) @binding(3) var causticTex: texture_2d<f32>;
@group(0) @binding(4) var lin: sampler;
@group(0) @binding(5) var shadowTex: texture_depth_2d;
@group(0) @binding(6) var shadowCmp: sampler_comparison;
@group(0) @binding(7) var sceneTex: texture_2d<f32>;
@group(0) @binding(8) var distTex: texture_2d<f32>;

const PI = 3.14159265;

fn hash31(p: vec3f) -> f32 {
  var q = fract(p * 0.1031);
  q += dot(q, q.zyx + 31.32);
  return fract((q.x + q.y) * q.z);
}

fn hash21(p: vec2f) -> f32 {
  var q = fract(vec3f(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn noise2(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0)), u.x);
  return mix(a, b, u.y);
}

fn vnoise(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = mix(
    mix(hash31(i), hash31(i + vec3f(1.0, 0.0, 0.0)), u.x),
    mix(hash31(i + vec3f(0.0, 1.0, 0.0)), hash31(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y);
  let b = mix(
    mix(hash31(i + vec3f(0.0, 0.0, 1.0)), hash31(i + vec3f(1.0, 0.0, 1.0)), u.x),
    mix(hash31(i + vec3f(0.0, 1.0, 1.0)), hash31(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y);
  return mix(a, b, u.z);
}

// the sea's state: (height offset, d/dx, d/dz, sand height), bilinear from the sim texture
fn wsample(xz: vec2f) -> vec4f {
  let N = F.water.w;
  let g = (xz + vec2f(F.water.z)) / F.water.y - 0.5;
  let i0 = clamp(floor(g), vec2f(0.0), vec2f(N - 2.0));
  let t = clamp(g - i0, vec2f(0.0), vec2f(1.0));
  let c = vec2i(i0);
  let a = textureLoad(waterTex, c, 0);
  let b = textureLoad(waterTex, c + vec2i(1, 0), 0);
  let d = textureLoad(waterTex, c + vec2i(0, 1), 0);
  let e = textureLoad(waterTex, c + vec2i(1, 1), 0);
  let near=mix(mix(a, b, t.x), mix(d, e, t.x), t.y);
  return vec4f(near.xyz*(1.-smoothstep(F.water.z-.3,F.water.z,length(xz))),near.w);
}

fn causticAt(lp: vec3f) -> vec3f {
  // The simulation grid ends at the cell centres. Clamp to the interior to avoid a black strip along the last cell.
  let uv = clamp(lp.xz / (2.0 * F.water.z) + 0.5, vec2f(1.0 / F.water.w), vec2f(1.0 - 1.0 / F.water.w));
  let raw = textureSampleLevel(causticTex, lin, uv, 0.0).rgb;
  return raw * 1.55 / (vec3f(1.0) + raw * .42);
}

// Light bends towards the normal at the waterline. Project casters and receivers
// through the same interface so low evening light does not black out the seabed.
fn submergedSun() -> vec3f {
  return -refract(-F.sun.xyz, vec3f(0.0, 1.0, 0.0), .75);
}

fn shadowClip(wp: vec3f) -> vec4f {
  let depth = max(F.water.x - wp.y, 0.0);
  let transmitted = submergedSun();
  let bend = (transmitted - F.sun.xyz) * (depth / transmitted.y);
  let warped = wp + bend;
  return F.shadowVP * vec4f(warped, 1.0);
}

fn shadowAt(wp: vec3f) -> f32 {
  let c = shadowClip(wp);
  let p = c.xyz / c.w;
  let uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || p.z > 1.0) { return 1.0; }
  let d = p.z - .00041;
  var s = 0.0;
  let tx = 1.0 / 2048.0;
  // Stable disk samples preserve contact edges; depth softens shadows seen through water.
  let underwater = max(F.water.x - wp.y, 0.0);
  let radius = mix(1.4, 4.8, F.environment.w) + min(underwater * 12.0, 18.0);
  for (var k = 0; k < 12; k++) {
    let a = f32(k) * 2.39996323;
    let r = sqrt((f32(k) + 0.5) / 12.0) * radius;
    s += textureSampleCompareLevel(shadowTex, shadowCmp, uv + vec2f(cos(a), sin(a)) * r * tx, d);
  }
  return s / 12.0;
}

// Broad sky illumination and a soft solar halo, shared by every reflective material.
fn studio(d: vec3f, boxGain: f32) -> vec3f {
  let horizon = mix(vec3f(.69, .79, .81), vec3f(1.12, .67, .38), F.misc.x + .73 * F.environment.z);
  let zenith = mix(vec3f(.36, .53, .66), vec3f(.35, .42, .54), F.misc.x);
  var c = mix(horizon, zenith, smoothstep(0.0, .9, d.y));
  c = mix(c, mix(horizon, vec3f(.62, .71, .75), .55), F.environment.w * .55);
  c = mix(c, vec3f(.17, .39, .64), 1.0 - smoothstep(-.45, .02, d.y));
  c *= mix(1.0, .095, F.misc.z) * F.environment.x;
  let sunColor = mix(vec3f(1.0, .94, .83), vec3f(1.0, .57, .28), F.misc.x);
  c += sunColor * pow(max(dot(d, F.sun.xyz), 0.0), 42.0) * boxGain * .48 * F.sun.w;
  if (F.misc.z > .5) {
    let t = F.cam.w;
    let band = pow(max(0.0, 1.0 - abs(d.y - .28 - .10 * sin(d.x * 5.0 + t * .15)) * 5.0), 3.0);
    c += vec3f(.025, .28, .16) * band * (.6 + .4 * sin(d.x * 28.0 + t * .3));
  }
  return c;
}

fn skyLight(n: vec3f) -> vec3f {
  let up = n.y * .5 + .5;
  let ground = mix(vec3f(.09, .148, .183), vec3f(.15, .15, .17), F.misc.x);
  let coolSky = mix(vec3f(.43, .52, .58), vec3f(.38, .43, .54), F.misc.x);
  let sky = mix(coolSky, vec3f(.50, .55, .66), F.environment.z);
  return mix(ground, sky, up) * mix(1.0, .27, F.misc.z) * mix(1.0, 1.12, F.environment.w) * F.environment.x;
}

fn dielectric(n: vec3f, v: vec3f, l: vec3f, rough: f32, f0: f32) -> f32 {
  let h = normalize(v + l);
  let nv = max(dot(n, v), .001);
  let nl = max(dot(n, l), .001);
  let nh = max(dot(n, h), 0.0);
  let vh = max(dot(v, h), 0.0);
  let a = rough * rough;
  let a2 = a * a;
  let d = a2 / max(PI * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0), .0000001);
  let k = pow(rough + 1.0, 2.0) / 8.0;
  let g = nv / (nv * (1.0 - k) + k) * nl / (nl * (1.0 - k) + k);
  let f = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
  return d * g * f / max(4.0 * nv * nl, .001);
}

struct OOut { @location(0) color: vec4f, @location(1) dist: vec4f };
fn oout(col: vec3f, wp: vec3f) -> OOut {
  var o: OOut;
  o.color = vec4f(col, 1.0);
  o.dist = vec4f(length(wp - F.cam.xyz), wp.y, 0.0, 1.0);
  return o;
}

fn sunColor() -> vec3f {
  let soft = mix(vec3f(1.0, .95, .86), vec3f(1.51, 1.16, .73), F.environment.z);
  let day = mix(soft, vec3f(1.12, .65, .34), F.misc.x);
  return mix(day, vec3f(.39, .61, .78), F.misc.z) * F.sun.w;
}

fn focusedSun(caustic: vec3f) -> vec3f {
  return (vec3f(.06, .18, .14) + caustic * vec3f(.46, .87, .75)) * sunColor();
}

fn oceanAmbient() -> vec3f {
  return vec3f(.045, .24, .285) * mix(1.0, .21, F.misc.z) * F.environment.x;
}

// how much sun reaches a world point: direct above the sea, through the waves (caustics) below it
fn incidentLight(lp: vec3f, sh: f32) -> vec3f {
  let s = wsample(lp.xz);
  let surf = F.water.x + s.x;
  let under = (1.0 - smoothstep(surf - 0.01, surf + 0.004, lp.y)) * step(s.w, F.water.x - 0.004);
  return mix(sunColor(), focusedSun(causticAt(lp)), under) * sh;
}

fn sunlight(lp: vec3f, wp: vec3f) -> vec3f {
  return incidentLight(lp, shadowAt(wp));
}

struct VIn { @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f };
struct SOut {
  @builtin(position) clip: vec4f,
  @location(0) wp: vec3f,
  @location(1) lp: vec3f,
  @location(2) n: vec3f,
  @location(3) uv: vec2f
};

${landscapeShader}

struct BOut { @builtin(position) clip: vec4f, @location(0) ndc: vec2f };
@vertex fn vsFull(@builtin(vertex_index) vi: u32) -> BOut {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u)) * 2.0 - 1.0;
  var o: BOut;
  o.clip = vec4f(p, 0.99999, 1.0);
  o.ndc = p;
  return o;
}

@fragment fn fsBackdrop(i: BOut) -> OOut {
  let a = F.invViewProj * vec4f(i.ndc, 0.0, 1.0);
  let b = F.invViewProj * vec4f(i.ndc, 1.0, 1.0);
  let ro = a.xyz / a.w;
  let rd = normalize(b.xyz / b.w - ro);
  var col=landscape(rd);
  var o: OOut;
  o.dist=vec4f(1e4,0.,0.,1.);
  // Project a short plume along the wind. Opaque geometry in front of this pass clips the smoke.
  let chimney = vec3f(-.46, 2.353, -.58) - ro;
  let offset = chimney - rd * dot(chimney, rd);
  if (dot(offset, offset) < 1.28 && rd.y > -.98) {
    var smoke = 0.0;
    for (var k = 0; k < 7; k++) {
      let age = fract(f32(k) / 7.0 + .29 * F.cam.w * F.misc.y);
      let drift = age * age * (.18 + .58 * F.environment.y) + sin(age * 11.0 + F.cam.w * F.misc.y) * age * .05;
      let q = chimney + vec3f(-drift, age * (.25 + .4 * age) + .002, 0.0);
      let d = q - rd * dot(q, rd);
      let r = .026 + .125 * age;
      smoke += exp(-dot(d, d) / (r * r)) * (1.0 - age) * smoothstep(.0, .14, age);
    }
    let fog = mix(vec3f(.96, .98, 1.0), vec3f(.34, .43, .55), F.misc.z);
    col = mix(col, fog, (1.0 - exp(-.66 * smoke)) * smoothstep(-.98, -.77, rd.y));
  }
  o.color = vec4f(col, 1.0);
  return o;
}

// ── sand and seabed ──
@vertex fn vsTerrain(v: VIn) -> SOut {
  var o: SOut;
  o.lp = v.pos;
  o.wp = v.pos;
  o.clip = F.viewProj * vec4f(o.wp, 1.0);
  o.n = v.nrm;
  o.uv = v.uv;
  return o;
}

@fragment fn fsTerrain(i: SOut) -> OOut {
  let lp = i.lp;
  let N0 = normalize(i.n);
  let V = normalize(F.cam.xyz - i.wp);
  let L = F.sun.xyz;
  let s = wsample(lp.xz);
  let surf = F.water.x + s.x;
  // Wind-packed snow has soft, broad variation and a fine crystalline surface.
  let gp = lp * 84.0;
  let e = 0.16;
  let n0 = vnoise(gp);
  let g = vec3f(vnoise(gp + vec3f(e, 0.0, 0.0)) - n0, 0.0, vnoise(gp + vec3f(0.0, 0.0, e)) - n0) / e;
  let N = normalize(N0 - g * 0.035);
  let snowPatch = noise2(lp.xz * 8.0);
  let wetBand = 1.0 - smoothstep(surf - .012, surf + .035 + .055 * snowPatch, lp.y);
  var base = mix(F.sand.rgb, F.sandWet.rgb, wetBand);
  base *= 0.95 + 0.065 * vnoise(lp * vec3f(12.0, 7.0, 22.0)) - 0.025 * n0;
  let sunVisibility = shadowAt(i.wp);
  let light = incidentLight(lp, sunVisibility);
  let under = 1.0 - smoothstep(surf - 0.01, surf + 0.004, lp.y);
  let ndl = max(dot(N, mix(L, submergedSun(), under)), 0.0);
  let amb = mix(skyLight(N), oceanAmbient(), under);
  let snowWrap = pow(clamp(dot(-N, L) * .5 + .5, 0.0, 1.0), 3.0) * .075 * (1.0 - under);
  let depth = smoothstep(.02, .60, surf - lp.y);
  let shore = 1.0 - smoothstep(.003, .042, abs(surf - lp.y));
  let cabin = length(max(abs(lp.xz - vec2f(-.27, -.44)) - vec2f(.31, .295), vec2f(0.0)));
  let seal = length((lp.xz - vec2f(.217, -.2)) * vec2f(10.,11.));
  let cabinShadow = .44 * exp(-cabin * 17.0) + .68 * exp(-seal);
  let occlusion = (1.0 - cabinShadow) * (1.0 - (.20 + .45 * under) * (1.0 - sunVisibility));
  let snowGrain = .80 + .146 * snowPatch + .163 * n0;
  var col = base * (amb * occlusion + light * (ndl * mix(.66, .89, under) + snowWrap));
  col *= mix(snowGrain, 1.0, under);
  let rimWarmth = max(0., dot(N,normalize(vec3f(-.87,.42,.16))));
  col += vec3f(.37,.164,.031)*rimWarmth*rimWarmth*F.environment.z*(1.-under)*occlusion;
  col += vec3f(.075, .14, .16) * shore * (.17 + F.sun.w) * (.5 + snowPatch);
  // Light concentrates on the submerged face of the ice shelf.
  let focus = causticAt(lp);
  let cliff = (1.0 - smoothstep(.38, .91, abs(N.y))) * smoothstep(-.04, .18, surf - lp.y);
  col += depth * focus * focus * vec3f(.20, .16, .10) * F.sun.w * ndl * (1.0 - cliff) * sunVisibility;
  if (cliff > .001) {
    let warp = vnoise(lp * vec3f(6.0, 3.7, 6.0));
    let ice = lp + vec3f(.06, .025, -.04) * warp;
    let vein = vnoise(ice * vec3f(23.0, 2.8, 23.0));
    let crystals = vnoise(ice * vec3f(54.0, 8.0, 54.0));
    let shelf = mix(vec3f(.038, .23, .35), vec3f(.51, .77, .82), vein * .65 + crystals * .35);
    let frost = 1.0 - smoothstep(.0, .42, surf - lp.y);
    let iceColor = mix(shelf, vec3f(.86, .97, 1.0), frost * .73);
    let fissures = smoothstep(.61, .95, vein) * (.40 + .6 * crystals);
    let trapped = vec3f(.11, .35, .52) * fissures;
    let iceLight = amb + light * (.08 + .25 * ndl) + .46 * skyLight(N);
    col = mix(col, (iceColor + trapped) * iceLight * (.70 + .50 * warp), .91 * cliff);
  }
  let windows = .54 * exp(-6.5 * length(lp - vec3f(-.27, 1.55, -.04)));
  let pier = .32 * exp(-9.5 * length(lp - vec3f(.26, 1.5, .36)));
  col += vec3f(1.0, .32, .06) * (F.misc.z + .21 * F.environment.z) * (windows + pier);
  if (lp.y>surf-.05) {
    let ridges=lp+.028*vnoise(lp*vec3f(19.,34.,16.));
    let chalk=vnoise(ridges*vec3f(23.,87.,33.));
    col*=.79+.29*chalk+.14*vnoise(lp*301.);
    col+=vec3f(.115,.226,.182)*smoothstep(.52,.76,chalk)*(1.-smoothstep(.0,.13,lp.y-surf))*F.sun.w;
  }
  col += dielectric(N, V, L, mix(.78, .41, wetBand), .025) * light * ndl * .34;
  let fres = .028 + .972 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  col = mix(col, studio(reflect(-V, N), .5), fres * .24 * wetBand * (1.0 - under));
  var terrain=oout(col,i.wp);
  terrain.dist.b=1.;
  return terrain;
}

// ── scene objects ──
// The cabin, ice floes, animals and pier share a scene mesh; vertex data distinguishes their materials.
struct ObjectIn {
  @location(0) pos: vec3f,
  @location(1) nrm: vec3f,
  @location(2) uv: vec2f,
  @location(3) ex: vec4f
};
struct ObjectOut {
  @builtin(position) clip: vec4f,
  @location(0) wp: vec3f,
  @location(1) lp: vec3f,
  @location(2) n: vec3f,
  @location(3) uv: vec2f,
  @location(4) col: vec4f
};
@vertex fn vsObjects(v: ObjectIn) -> ObjectOut {
  var o: ObjectOut;
  o.lp = v.pos;
  o.wp = v.pos;
  o.clip = F.viewProj * vec4f(o.wp, 1.0);
  o.n = v.nrm;
  o.uv = v.uv;
  o.col = v.ex;
  return o;
}

@fragment fn fsObjects(i: ObjectOut, @builtin(front_facing) ff: bool) -> OOut {
  var N = normalize(i.n);
  if (!ff) { N = -N; }
  let V = normalize(F.cam.xyz - i.wp);
  let L = F.sun.xyz;
  // The generated palette identifies snow, ice and timber without another mesh pass.
  let rock = i.col.a < -.5 && i.col.a> -1.5;
  let fur = i.col.a< -1.5 && i.col.a> -2.5;
  let whale = i.col.a< -2.5;
  let snow = smoothstep(.71, .85, min(i.col.r, min(i.col.g, i.col.b))) * step(i.col.r, i.col.b + .025)*step(-.5,i.col.a);
  let timber = smoothstep(.04, .14, i.col.r - i.col.b) * (1.0 - step(.72, i.col.r));
  let ice = smoothstep(.08, .22, i.col.b - i.col.r) * smoothstep(.40, .65, i.col.g) * (1.0 - snow);
  // Wood fibres follow the original object-space planks when the boat tilts or turns.
  let board = i.uv * vec2f(37.0, 5.6);
  let knot = noise2(board);
  let growth = board.x + (knot - .5) * .45;
  let pore = noise2(vec2f(growth * 4.5, board.y * 3.0));
  let band = 1.0 - smoothstep(.12, .95, abs(sin(growth * 7.0 + knot)));
  let fibre = noise2(vec2f(growth * 10.1, board.y * 4.0));
  let grain = (knot - .5) * .39 + (pore - .5) * .49 - (band - .35) * .19 + (fibre - .5) * .26;
  let gp = i.lp * 125.0;
  let noise = vnoise(gp);
  let gradient = vec3f(
    vnoise(gp + vec3f(.18, 0.0, 0.0)) - noise,
    vnoise(gp + vec3f(0.0, .18, 0.0)) - noise,
    vnoise(gp + vec3f(0.0, 0.0, .18)) - noise
  ) / .18;
  N = normalize(N - gradient * (.055 * snow + .037 * timber + select(.0,.14,rock)));
  let light = sunlight(i.lp, i.wp);
  let night = F.misc.z;
  let ndl = max(dot(N, L), 0.0);
  let wet = 1.0 - smoothstep(F.water.x - .008, F.water.x + .025, i.lp.y);
  let rough = mix(mix(mix(.36, .70, timber), .63, snow), .24, ice);
  let roughness = mix(rough, .19, wet * .75);
  let albedo = i.col.rgb * (1.0 + grain * timber + (noise - .5) * (.085 * snow + .033));
  let ground = wsample(i.lp.xz).w;
  let contact = .55 + .45 * smoothstep(.0, .11, i.lp.y - ground);
  let rim = max(0.0, dot(N, normalize(vec3f(.55, .4, -.7))));
  let rimColor = mix(vec3f(.10, .21, .36), vec3f(.34, .19, .10), F.environment.z);
  let fill = rimColor * rim * mix(1.0, .55, night);
  let bounce = vec3f(.08, .051, .021) * (1.0 - wet) * F.environment.z * F.sun.w;
  let diffuse = mix(.86, .61, snow * F.environment.z);
  var col = albedo * ((skyLight(N) + bounce) * contact + light * ndl * diffuse + fill);
  let sheen = pow(1.0 - clamp(dot(V, N), .0, 1.0), 2.0);
  col += light * sheen * smoothstep(-.23,.36,dot(N,L)) * vec3f(.48,.24,.086) * (1.0-wet);
  // Recess the timber beneath the sloping eaves, including around the side windows.
  let wall=abs(i.lp.xz-vec2f(-.27,-.44));
  let roof=2.165-.803*wall.x;
  let gap=roof-i.lp.y;
  let cabin=(1.-smoothstep(.328,.381,max(wall.x,wall.y)))*smoothstep(1.483,1.59,i.lp.y);
  let underRoof=smoothstep(.0,.018,gap)*(1.-smoothstep(.014,.167,gap));
  let footing=1.-smoothstep(1.51,1.605,i.lp.y);
  col*=1.-cabin*(.56*underRoof+.29*footing);
  let tips=smoothstep(.05,.145,i.col.g-i.col.r)*(1.-smoothstep(.08,.23,i.col.b));
  let gold=vec3f(1.,.49,.072)*F.environment.z*F.sun.w;
  let glancing=pow(max(.0,dot(N,normalize(vec3f(-.72,.68,.31)))),2.);
  col+=gold*(.073*timber+.121*tips+.18*snow)*glancing*(1.-underRoof*cabin);
  col+=gold*(.009+.043*sheen)*tips;
  // Preserve the small facets of sunlit snow below the highlight shoulder.
  col *= 1.0 - .105 * snow * F.environment.z;
  // Caustics on dark, wet skin stay legible even when the bay absorbs the warm wavelengths.
  let skin = wet * smoothstep(.034, .12, i.col.b - i.col.r) * (1.0 - smoothstep(.18, .4, i.col.r));
  col += skin * light * vec3f(.007, .057, .108) * (.18 + .82 * ndl) * (.91 + .18 * noise);
  col += skin * vec3f(.01, .048, .084) * smoothstep(.25, .86, N.y) * F.sun.w;
  col += albedo * timber * vec3f(.055, .031, .012) * (.36 + F.sun.w);
  if(rock){
    let chip=vnoise(i.lp*vec3f(44.,106.,46.));
    let marble=.22*chip+.4*vnoise(i.lp*vec3f(31.,82.,22.)+chip*.64)+.38*vnoise(i.lp*vec3f(96.,212.,96.));
    col*=.17+1.39*marble+.21*noise;
    col+=vec3f(.15,.115,.062)*smoothstep(.67,.84,marble)*F.sun.w;
  }
  if(snow>.05){
    let windPacked=vnoise(i.lp*vec3f(11.,33.,9.));
    col*=.72+.29*windPacked+.19*noise;
  }
  // UVs stay on the pelts as the animals swim. Only the pupils and nose stay glossy.
  if(fur && i.col.r>.23 && i.col.r<.93){
    let hairs=noise2(i.uv*vec2f(114.,419.));
    let spots=noise2(i.uv*vec2f(38.,54.));
    col*=(.71+.43*hairs+.14*noise)*(1.-.23*smoothstep(.59,.83,spots));
    col+=vec3f(.31,.30,.237)*sheen*(.37+.63*F.sun.w);
  }
  if(whale && i.col.b>.09){
    let fleck=noise2(i.uv*vec2f(27.,92.));
    let mottling=noise2(i.uv*vec2f(12.,24.));
    col*=.71+.37*fleck+.25*mottling;
    col+=vec3f(.004,.073,.155)*(.38+F.sun.w)*(.42+.58*max(.0,N.y));
  }
  // Cloudy glacial ice transmits more light through the thin upper rim than the submerged foot.
  if (ice > .0) {
    let fissure = noise2(i.uv * vec2f(43.0, 7.0));
    let crystal = noise2(i.uv * vec2f(26.0, 33.0));
    let cloud = clamp(.24 + crystal * .52 + smoothstep(.63, .86, fissure) * .22, .0, 1.0);
    let backLight = .36 + .64 * max(dot(-N, L), 0.0);
    let edge = smoothstep(-.035, .05, i.uv.y);
    let tint = mix(vec3f(.016, .31, .49), vec3f(.46, .91, 1.0), cloud * edge);
    let lit = tint * (skyLight(N) * .62 + (light + .14) * backLight * .81);
    col = mix(col, lit, ice * .73);
    col += ice * light * vec3f(.061,.24,.25)*backLight*edge;
  }
  // Snow scatters light into its shaded edges; ice retains a restrained clear coat.
  col += albedo * light * .085 * snow * pow(max(dot(-N, L) * .5 + .5, 0.0), 2.0);
  col += dielectric(N, V, L, roughness, mix(.028, .045, ice)) * light * ndl * .7;
  let fres = .035 + .965 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  col = mix(col, studio(reflect(-V, N), .6), fres * (ice * .30 + wet * .18));
  let warmth = exp(-length(i.lp - vec3f(-.25, 1.65, -.10)) * 7.0);
  let lantern = exp(-length(i.lp - vec3f(.26, 1.56, .36)) * 11.0);
  let frontLight=exp(-length(i.lp-vec3f(-.41,1.745,-.092))*12.);
  col += vec3f(1.0, .34, .036) * (warmth * .51 + lantern * .89 + frontLight*.65) * (.215 + night + .26 * F.misc.x);
  if (i.col.a > .0) {
    // Recessed glass shades around the frame. Reflected sky falls across the warm interior.
    let uv = i.uv;
    let inset = smoothstep(.0, .19, .5 - max(abs(uv.x), abs(uv.y)));
    let pool = exp(-dot(uv, uv) * 9.7);
    let reflection = smoothstep(-.075, .17, uv.y - .32 * uv.x) * (.12 + .12 * noise2(uv * vec2f(16.0, 2.0)));
    let radiance = i.col.rgb * vec3f(1.87, 1.26, .54) * (.43 + .35 * inset + 1.19 * pool + .42 * night);
    let panel = mix(radiance, studio(reflect(-V, N), 1.0), reflection * (1.0 - night));
    col = mix(col, panel, .7 + .3 * i.col.a);
  }
  return oout(col, i.wp);
}

// ── bubbles (seen through the water pass, so they pick up its colour) ──
@vertex fn vsBubble(v: VIn, @builtin(instance_index) ii: u32) -> SOut {
  let A = inst[ii];
  var o: SOut;
  o.lp = A.xyz + v.pos * A.w;
  o.wp = o.lp;
  o.clip = F.viewProj * vec4f(o.wp, 1.0);
  o.n = v.nrm;
  o.uv = vec2f(0.0);
  return o;
}

@fragment fn fsBubble(i: SOut) -> OOut {
  if (i.lp.y > F.water.x + wsample(i.lp.xz).x) { discard; }
  let N = normalize(i.n);
  let V = normalize(F.cam.xyz - i.wp);
  let L = F.sun.xyz;
  let nv = clamp(dot(N, V), 0.0, 1.0);
  let rim = pow(1.0 - nv, 1.6);
  var col = mix(F.waterTint.rgb * 0.7 + vec3f(0.25), vec3f(1.0, 1.0, 0.98), rim);
  col += vec3f(1.0) * pow(max(dot(N, normalize(L + V)), 0.0), 80.0) * 2.0;
  return oout(col, i.wp);
}

// ── shadow casters ──
@vertex fn vsShadowTerrain(v: VIn) -> @builtin(position) vec4f { return shadowClip(v.pos); }
@vertex fn vsShadowObjects(v: ObjectIn) -> @builtin(position) vec4f { return shadowClip(v.pos); }
// ── caustics: refract a grid through the waves onto the sand; brightness = how much each triangle shrinks ──
struct CaOut {
  @builtin(position) clip: vec4f,
  @location(0) oldP: vec2f,
  @location(1) newP: vec2f,
  @location(2) att: vec3f,
  @location(3) wet: f32
};
@vertex fn vsCaustic(v: VIn) -> CaOut {
  let s = textureLoad(waterTex, vec2i(v.uv), 0);
  let level = F.water.x;
  let surf = level + s.x;
  let n = normalize(vec3f(-s.y, 1.0, -s.z));
  let Lin = -normalize(F.sun.xyz);
  let r = refract(Lin, n, 0.75);
  let r0 = -submergedSun();
  // Project both rays to the same receiving depth. Mismatched depths create a false bright ring at cliffs.
  let t = max(surf - s.w, 0.001) / max(-r.y, 0.25);
  let t0 = max(level - s.w, 0.001) / max(-r0.y, 0.25);
  let shift = r.xz * t - r0.xz * t0;
  var o: CaOut;
  // Remove the mean displacement of flat water to keep the lit footprint inside the simulated grid.
  let edge = F.water.z - max(abs(v.pos.x), abs(v.pos.z));
  let landing = v.pos.xz + shift * smoothstep(0.0, .25, edge) * smoothstep(.18, .57, level - s.w);
  o.clip = vec4f(landing.x / F.water.z, -landing.y / F.water.z, 0.0, 1.0);
  o.oldP = v.pos.xz;
  o.newP = landing;
  o.att = exp(-F.sigma.rgb * t * .72);
  o.wet = smoothstep(0.0, .065, level - s.w);
  return o;
}

// Fine wavelets fall below the simulation grid. Resolve their moving focal lines once on the light map.
fn focalLines(xz: vec2f) -> f32 {
  let t = F.cam.w * F.misc.y * .82;
  let warp = vec2f(noise2(xz * 1.84 + t * .16), noise2(xz * 2.76 - t * .11));
  let p = xz + .185 * warp + .033 * sin(xz.yx * 14.0 + t);
  // Sum curvatures of four crossing wave trains. Their focal folds bend, fade and split
  // as the local surface curvature changes, independent of the coarser simulation grid.
  let a = sin(dot(p, vec2f(15.3, 5.3)) + t);
  let b = sin(dot(p, vec2f(-7.1, 21.9)) - t * 1.3);
  let c = sin(dot(p, vec2f(20.0, -18.1)) - t * 1.9);
  let d = sin(dot(p, vec2f(33.2, 20.6)) + t * 2.3);
  let xx = .8 * a + .08 * b + .39 * c + .24 * d;
  let zz = .10 * a + .79 * b + .32 * c + .09 * d;
  let xzCurve = .28 * a - .26 * b - .35 * c + .15 * d;
  let jacobian = abs((1.0 - xx) * (1.0 - zz) - xzCurve * xzCurve);
  let density = .36 + .76 * smoothstep(.08, .85, warp.x + .18 * d);
  let caustic = .97 * exp(-jacobian * 12.0) + .41 * exp(-jacobian * 2.6);
  return caustic * density;
}

@fragment fn fsCaustic(i: CaOut) -> @location(0) vec4f {
  let dx = dpdx(i.oldP);
  let dy = dpdy(i.oldP);
  let area = abs(dx.x * dy.y - dx.y * dy.x);
  let gain = clamp(area / max(abs(dpdx(i.newP.x) * dpdy(i.newP.y)), 1e-9), 0.0, 4.0);
  let primary = focalLines(i.oldP);
  let fine = focalLines(vec2f(i.oldP.y, -i.oldP.x) * 1.84 + 3.24);
  let net = primary * .92 + fine * (.24 + primary * .63);
  let radiance = vec3f(.39, .44, .41) + net * vec3f(2.96, 1.56, 1.24);
  return vec4f(i.att * gain * i.wet * radiance, 1.0);
}

// The water mesh extends continuously from the shore to the far plane.
struct WOut {
  @builtin(position) clip: vec4f,
  @location(0) wp: vec3f,
  @location(1) n: vec3f
};
@vertex fn vsWaterSurf(v: VIn) -> WOut {
  let s=wsample(v.pos.xz);
  var o:WOut;
  o.wp=vec3f(v.pos.x,F.water.x+s.x,v.pos.z);
  o.clip=F.viewProj*vec4f(o.wp,1.);
  o.n=normalize(vec3f(-s.y,1.,-s.z));
  return o;
}

@fragment fn fsCopy(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let pixel=vec2i(pos.xy);
  let color=textureLoad(sceneTex,pixel,0);
  let centre=textureLoad(distTex,pixel,0);
  if(centre.y<F.water.x-.02 || centre.x>38.){return color;}
  // Opposing samples suppress plane slopes. Occlusion is local to the ledge,
  // never applied across the distant panorama or underwater.
  let scale=F.res.y/centre.x;
  var occlusion=.0;
  for(var k=0;k<8;k++){
    let angle=f32(k)*2.39996;
    let span=.012+.015*f32(k);
    let offset=vec2i(round(vec2f(cos(angle),sin(angle))*max(1.6,scale*span)));
    let a=centre.x-textureLoad(distTex,clamp(pixel+offset,vec2i(0),vec2i(F.res.xy)-1),0).x;
    let b=centre.x-textureLoad(distTex,clamp(pixel-offset,vec2i(0),vec2i(F.res.xy)-1),0).x;
    let da=clamp(a/span,-1.,1.)*(1.-smoothstep(.12,.31,abs(a)));
    let db=clamp(b/span,-1.,1.)*(1.-smoothstep(.12,.31,abs(b)));
    occlusion+=max(0.,da+db-.1);
  }
  return vec4f(color.rgb*exp(-occlusion*.117),1.);
}

@vertex fn vsCopy(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u)) * 2.0 - 1.0;
  return vec4f(p, 0.0, 1.0);
}

// Only solids at the local waterline contribute a meniscus. A floe cannot cast a ring over the distant bed.
fn waterContact(px: vec2i, depth: f32) -> f32 {
  let d = textureLoad(distTex, clamp(px, vec2i(0), vec2i(F.res.xy) - 1), 0).r;
  return 1.0 - smoothstep(.026, .075, abs(depth - d));
}

@fragment fn fsWater(i: WOut) -> @location(0) vec4f {
  let px=vec2i(i.clip.xy);
  let t=F.cam.w*F.misc.y;
  let V=normalize(F.cam.xyz-i.wp);
  let L=F.sun.xyz;
  let p=i.wp.xz;
  let radius=length(p);
  let dist=length(F.cam.xyz-i.wp);
  let footprint=max(length(dpdx(p)),length(dpdy(p)));
  let detail=1.-smoothstep(.014,.16,footprint);

  // Wind sweeps the swell and the short capillary waves in different directions.
  let q=p+.134*sin(p.yx*3.43+t*.34)+.071*sin(p*7.63+p.yx*4.68-t*.79);
  let swell=vec2f(sin(dot(q,vec2f(3.11,6.51))-t*1.39),cos(dot(q,vec2f(6.12,-3.7))+t*1.28));
  let wave=vec2f(cos(dot(q,vec2f(19.3,4.9))+t*1.81)+.56*sin(dot(q,vec2f(-13.4,25.5))-t*2.34),
                 sin(dot(q,vec2f(6.52,29.6))-t*2.1)+.61*cos(dot(q,vec2f(36.,-34.))+t*2.87));
  let roughness=.023+.038*F.environment.y;
  var slope=(.91*swell+wave*detail)*roughness;
  slope*=1.-smoothstep(.13,.94,footprint);
  let broad=sin(dot(p,vec2f(.47,.88))-t*.89)+.51*sin(dot(p,vec2f(1.37,.81))+t*.59);
  slope+=vec2f(broad,-.69*broad)*roughness*.43*(1.-smoothstep(.72,5.,footprint));
  // Outside the finite solver a stroke leaves a moving, dispersing ring in world space.
  for(var k=0u;k<${RIPPLE_COUNT}u;k++){
    let impulse=F.ripples[k];
    if(impulse.w<=0.){continue;}
    let rel=p-impulse.xy;
    let size=max(1.,length(impulse.xy)*.13);
    let age=impulse.z;
    let d=length(rel)/size;
    let offset=d-age*(1.21+F.sigma.w*.68);
    let ring=exp(-offset*offset*8.-age*(1.04+1.2*F.waterTint.w))*cos(offset*27.)*impulse.w*.17;
    slope+=ring*rel/max(.01,length(rel));
  }
  let N=normalize(i.n+vec3f(slope.x,0.,slope.y));
  let refraction=refract(-V,N,.7502);
  // Reconstruct the sand bed along the refracted ray. The caustic map ends in the
  // shallows, then the same wave folds carry on until absorption hides the seabed.
  let floorPath=(.68+.25*noise2(p*.82)+.19*radius)/max(.19,-refraction.y);
  let hit=i.wp+refraction*floorPath;
  let fade=smoothstep(1.46,2.28,length(hit.xz));
  var focus=causticAt(hit);
  if(fade>0. && radius<16.){
    let lines=focalLines(hit.xz);
    let light=vec3f(.31,.36,.38)+lines*vec3f(.94,1.07,1.01);
    focus=mix(focus,light,fade);
  }
  let visibility=shadowAt(i.wp);
  let bedLight=.23+.77*shadowAt(hit);
  let sand=F.sandWet.rgb*(oceanAmbient()+focusedSun(focus)*bedLight*.56);
  let offshore=smoothstep(1.4,8.8,radius+.54*sin(q.y));
  let sandColor=sand+focus*focus*vec3f(.21,.18,.13)*F.sun.w*bedLight;
  let offshoreColor=F.deepWater.rgb*(.13+.71*F.sun.w);
  let bottom=mix(sandColor,offshoreColor,offshore);

  // Refract submerged meshes. Reject samples that cross silhouettes above the waterline.
  let info=textureLoad(distTex,px,0);
  let od=info.r;
  let objectDepth=max(0.,od-dist);
  let probe=F.viewProj*vec4f(i.wp+refraction*min(objectDepth,.085),1.);
  let uv=clamp(probe.xy/probe.w*vec2f(.5,-.5)+.5,vec2f(0.),vec2f(1.));
  let od2=textureSampleLevel(distTex,lin,uv,0.).r;
  let original=textureLoad(sceneTex,px,0).rgb;
  let shifted=textureSampleLevel(sceneTex,lin,uv,0.).rgb;
  let confidence=(1.-smoothstep(.045,.32,abs(od2-od)))*smoothstep(.008,.12,od2-dist);
  let submersion=max(0.,F.water.x-info.g);
  let cliffMask=1.-smoothstep(.022,.23,submersion);
  let nearIsland=1.-smoothstep(.92,1.18,length(i.wp.xz-V.xz*objectDepth));
  let object=mix(1.,cliffMask,max(nearIsland,info.b))*(1.-smoothstep(450.,500.,od));
  let behind=mix(bottom,mix(original,shifted,confidence),object);
  let path=mix(floorPath,objectDepth*(.76+info.b),object);
  let trans=exp(-F.sigma.rgb*path*vec3f(.92,.85,.94));
  let scatter=mix(F.waterTint.rgb,F.deepWater.rgb,offshore)*(.12+.60*F.sun.w);
  var col=mix(scatter,behind,trans);
  col+=F.waterTint.rgb*focus*.064*F.sun.w*(1.-offshore)*visibility;

  // Project the broken reflection through the same camera so the hut, lantern,
  // ice and sky follow the view. Blend to sky radiance outside the frame.
  let ray=reflect(-V,N);
  var reflection=landscape(ray);
  let toShore=dot(vec2f(-.25,-.39)-p,ray.xz)/max(.04,dot(ray.xz,ray.xz));
  if(toShore>.0 && toShore<5.) {
    let localPoint=i.wp+ray*toShore;
    let proj=F.viewProj*vec4f(localPoint,1.);
    let samplePoint=proj.xy/max(.001,proj.w)*vec2f(.5,-.5)+.5;
    let hitDepth=textureSampleLevel(distTex,lin,samplePoint,0.).r;
    let diff=abs(hitDepth-length(localPoint-F.cam.xyz));
    let inView=all(samplePoint>vec2f(0.))&&all(samplePoint<vec2f(1.));
    let shoreColor=textureSampleLevel(sceneTex,lin,samplePoint,0.).rgb;
    let visible=select(.0,1.,inView)*smoothstep(F.water.x,F.water.x+.05,localPoint.y)*(1.-smoothstep(.64,1.46,diff));
    reflection=mix(reflection,shoreColor,visible*.84);
  }
  // Nearby floating objects shade the water under their rim. Project their
  // visible height across the waterline for short, broken contact reflections.
  var contact=.0;
  var image=.0;
  var mirrorColor=vec3f(.0);
  if(radius<4.){
    let scale=F.res.y/max(.1,dist);
    for(var k=1;k<=6;k++){
      let f=f32(k)*.031*(1.+.33*swell.x+.21*wave.y);
      let delta=vec2i(vec2f(round(slope.x*f*scale*3.),-max(1.,round(f*scale))));
      let samplePixel=clamp(px+delta,vec2i(0),vec2i(F.res.xy)-1);
      let source=textureLoad(distTex,samplePixel,0);
      let h=source.g-F.water.x;
      let range=source.r-dist;
      let near=step(-.063,h)*(1.-smoothstep(.16,.76,abs(range)));
      contact=max(contact,near*exp(-f*12.-max(.0,range)*4.));
      let score=near*exp(-f*2.6)*smoothstep(.0,.026,h)*(1.-smoothstep(.001,.041,abs(h-.35*f)));
      if(score>.01){image+=score;mirrorColor+=textureLoad(sceneTex,samplePixel,0).rgb*score;}
    }
  }
  col*=mix(vec3f(.22,.35,.44),vec3f(1.),1.-contact)*(.72+.28*visibility);
  mirrorColor/=max(image,.001);
  image=min(1.,image*.53);
  reflection=mix(reflection,mirrorColor,image);
  let nv=clamp(dot(N,V),.0,1.);
  let fres=.016+mix(.35,.12,object)*pow(1.-nv,4.9);
  col=mix(col,reflection,max(fres,image*.47));
  let variance=length(dpdx(N))+length(dpdy(N));
  let rough=clamp(.092+variance*.4,.092,.27);
  let sunSpecular=dielectric(N,V,L,rough,.0204)*max(dot(N,L),0.);
  col+=sunColor()*min(.18,sunSpecular*.055)*visibility*(1.-.54*object);
  let facet=noise2(q*vec2f(15.,31.)+t*vec2f(.38,.57));
  let alignment=dot(ray.xz,normalize(L.xz))/max(.001,length(ray.xz));
  let fleck=pow(max(0.,alignment),52.)*exp(-abs(ray.y-L.y)*4.1);
  let spark = noise2(p*vec2f(31.,67.)+vec2f(.28,-.63)*t);
  let gold=mix(sunColor(),vec3f(1.38,.713,.215)*F.sun.w,F.environment.z+F.misc.x);
  col+=gold*visibility*fleck*(.077+1.13*smoothstep(.66,.945,facet)*detail*spark)*(1.-.63*object);
  col+=sunColor()*smoothstep(.886,1.,spark)*detail*(.125+1.2*fleck)*(1.-.69*object);
  let streak=pow(max(0.,alignment),149.) * smoothstep(.4,3.1,-dot(p,V.xz));
  col+=gold*streak*visibility*(.123+1.06*smoothstep(.58,.934,facet))*(1.-smoothstep(.14,1.6,footprint));
  let radiance=exp(-length(p-vec2f(.26,.36))*5.4)+.86*exp(-length(p-vec2f(-.41,.08))*4.2);
  col+=vec3f(1.,.52,.09)*radiance*(.18+.81*F.misc.z)*smoothstep(.19,.86,facet);
  let dx=vec2i(max(1,i32(.016*F.res.y/dist)),0);
  let a=max(waterContact(px-dx,dist),waterContact(px+dx,dist));
  let b=max(waterContact(px-dx.yx,dist),waterContact(px+dx.yx,dist));
  col+=F.edgeLight.rgb*(.085+.092*facet)*max(a,b)*(1.-smoothstep(.06,.28,path));
  col=mix(col,reflection,smoothstep(9.,115.,dist));
  // A long atmospheric path gradually hides the last waves at the horizon.
  col=mix(col,original,smoothstep(135.,440.,dist));
  return vec4f(col,1.);
}
`;

export const compositeShader = /* wgsl */ `
@group(0) @binding(0) var hdrTex: texture_2d<f32>;
@vertex fn vsFull(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u)) * 2.0 - 1.0;
  return vec4f(p, 0.0, 1.0);
}

fn shoulder(x: f32) -> f32 { return select(x, 0.8 + 0.2 * (1.0 - exp(-(x - 0.8) / 0.2)), x > 0.8); }
fn toSrgb(x: f32) -> f32 { return select(1.055 * pow(x, 1.0 / 2.4) - 0.055, 12.92 * x, x <= 0.0031308); }
@fragment fn fsComposite(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  var c = max(textureLoad(hdrTex, vec2i(pos.xy), 0).rgb, vec3f(0.0));
  c = vec3f(shoulder(c.r), shoulder(c.g), shoulder(c.b));
  let n = fract(sin(dot(pos.xy, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5;
  return vec4f(vec3f(toSrgb(c.r), toSrgb(c.g), toSrgb(c.b)) + n / 255.0, 1.0);
}
`;
