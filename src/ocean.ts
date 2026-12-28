/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { createFlyingFish } from "./flying-fish.ts";
import { createSurf } from "./surf.ts";

// Project a uniform sheet of light through a periodic wave field. The red and
// green channels carry the slopes, blue carries the density of refracted rays.
function createWaves() {
    const size = 256;
    const mask = size - 1;
    const pixels = new Uint8Array(size * size * 4);
    const density = new Float32Array(size * size);
    const modes = Array.from({ length: 20 }, (_, i) => {
        const a = i * 2.39996;
        const k = 4 + i * 0.42;
        const u = Math.round(k * Math.cos(a));
        const v = Math.round(k * Math.sin(a));
        const wave = Float32Array.from({ length: size }, (_, t) => Math.cos((t * Math.PI * 2) / size + i * 0.61) / k);
        return { u, v, wave };
    });
    const add = (x: number, y: number, weight: number) => {
        const i = (y & mask) * size + (x & mask);
        density[i] = (density[i] ?? 0) + weight;
    };
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            let dx = 0;
            let dy = 0;
            for (const { u, v, wave } of modes) {
                const s = wave[(u * x + v * y) & mask] ?? 0;
                dx += s * u;
                dy += s * v;
            }
            const i = (x + y * size) * 4;
            pixels[i] = THREE.MathUtils.clamp(128 + dx * 19, 0, 255);
            pixels[i + 1] = THREE.MathUtils.clamp(128 + dy * 19, 0, 255);
            pixels[i + 3] = 255;

            const px = x + dx * 2.15;
            const py = y + dy * 2.15;
            const a = Math.floor(px);
            const b = Math.floor(py);
            const u = px - a;
            const v = py - b;
            add(a, b, (1 - u) * (1 - v));
            add(a + 1, b, u * (1 - v));
            add(a, b + 1, (1 - u) * v);
            add(a + 1, b + 1, u * v);
        }
    }
    for (let i = 0; i < density.length; i++) pixels[i * 4 + 2] = Math.min(255, (density[i] ?? 0) * 45);
    const waves = new THREE.DataTexture(pixels, size, size);
    waves.generateMipmaps = true;
    waves.minFilter = THREE.LinearMipmapLinearFilter;
    waves.magFilter = THREE.LinearFilter;
    waves.wrapS = waves.wrapT = THREE.RepeatWrapping;
    waves.needsUpdate = true;
    return waves;
}

// A cross swell lifts the illuminated rim above the spherical sea.
function roller(angle: number, z: number) {
    const bell = (x: number) => Math.exp(-x * x);
    const swell = 1.72 * bell((angle - 0.42) / 0.37) + 0.48 * bell((angle - 0.7) / 0.14);
    return swell * bell((z - 3.55) / 3.1) - 0.51 * bell((angle - 1.15) / 0.43) * bell(z / 4.6);
}

function oceanGeometry() {
    const geometry = new THREE.SphereGeometry(10, 192, 128);
    const vertices = geometry.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
        const x = vertices.getX(i);
        const y = vertices.getY(i);
        const z = vertices.getZ(i);
        const angle = Math.atan2(y, -x);
        const extra = roller(angle, z);
        vertices.setXYZ(i, x - Math.cos(angle) * extra, y + Math.sin(angle) * extra, z);
    }
    geometry.computeVertexNormals();
    return geometry;
}

const vertexShader = `
    #include <common>
    #include <shadowmap_pars_vertex>
    uniform float clock;
    varying vec3 point;
    varying vec3 facing;
    void main() {
        vec3 transformedNormal = normalMatrix * normal;
        float swell = sin(position.x*3.5 + position.y*4.7 + clock*1.72)
                    + sin(position.y*7.2 - position.z*1.9 - clock*1.22);
        point = position + normal * swell * .018;
        facing = transformedNormal;
        vec4 worldPosition = modelMatrix * vec4(point, 1.);
        vec4 mvPosition = viewMatrix * worldPosition;
        gl_Position = projectionMatrix * mvPosition;
        #include <shadowmap_vertex>
    }
`;

const fragmentShader = `
    #include <common>
    #include <bsdfs>
    #include <lights_pars_begin>
    #include <shadowmap_pars_fragment>
    #include <shadowmask_pars_fragment>
    uniform float clock;
    uniform sampler2D waves;
    varying vec3 point;
    varying vec3 facing;

    float softSpot(vec2 p, vec2 center, vec2 radius) {
        vec2 v = (p-center)/radius;
        return exp(-dot(v,v));
    }
    void main() {
        vec2 p = point.xy;
        vec3 face = normalize(facing);
        float t = clock;
        float nearSide = smoothstep(-1., 2.5, point.z);
        float curl = smoothstep(4.5,9.7,-p.x) * smoothstep(-3.,2.,p.y)*nearSide;
        float top = smoothstep(-1.,4.,p.y);
        float depth = max(0., face.z);
        float edge = pow(1.-min(1.,depth), 2.);

        // Bend the wave trains around the breaker. Short waves and capillary
        // ripples move across the longer swell at independent phase velocities.
        vec2 uv = vec2(p.x, p.y + .33*p.x*top);
        vec2 barrel = p + vec2(6.2,-3.48);
        uv = mix(uv, vec2(p.x+.89*barrel.y,sqrt(dot(barrel,barrel)+1.)+.33),curl);
        uv += point.z * vec2(-.09,-.16);
        uv.x += (1.-curl)*.52*(7.-point.z)*smoothstep(5.,9.,abs(p.x))*sign(p.x);
        vec2 slow = texture2D(waves,uv*.075 + vec2(t*.003,t*.007)).rg-.5;
        uv += slow*.19;
        vec2 uv1 = vec2(uv.x*.24,uv.y*.69);
        vec2 swell = texture2D(waves,uv1*.38+vec2(-t*.014,t*.011)).rg-.5;
        vec2 breakUp = texture2D(waves,uv1 + vec2(t*.015,t*.036) + slow*.04).rg-.5;
        vec2 ripples = texture2D(waves,uv1*2.15 + vec2(t*.066,-t*.043) + swell*.065).rg-.5;
        vec2 grain = texture2D(waves,uv1*vec2(5.1,3.4) + vec2(-t*.039,t*.09) + breakUp*.09).rg;
        // From the side the frontal projection collapses into streaks.
        // Crossfade to the other tangent plane around each shoulder.
        float side=smoothstep(4.,8.,abs(p.x))*(1.-smoothstep(1.8,6.5,abs(point.z)));
        if(side>0.){
            vec2 flank=vec2(point.z,p.y)*vec2(.29,.69)+slow*.11;
            swell=mix(swell,texture2D(waves,flank*.38+vec2(-t*.014,t*.011)).rg-.5,side);
            breakUp=mix(breakUp,texture2D(waves,flank+vec2(t*.015,t*.036)).rg-.5,side);
            ripples=mix(ripples,texture2D(waves,flank*2.15+vec2(t*.066,-t*.043)+swell*.065).rg-.5,side);
            grain=mix(grain,texture2D(waves,flank*vec2(5.1,3.4)+vec2(-t*.039,t*.09)).rg,side);
        }
        vec2 slope = slow*.29 + swell*.54 + breakUp*.72 + ripples*.75 + (grain-.5)*.86;
        float light = .35*slow.y + .21*swell.y + breakUp.y*.25 + ripples.y*.27;

        // Long paths through deep water absorb red first.
        vec2 q = p + slope*.35 + slow*.68;
        float pool = softSpot(q,vec2(-1.,-.5),vec2(5.4,2.4));
        float crest = softSpot(q,vec2(-10.32,2.55),vec2(.98,3.2));
        float shallows = pool + crest + softSpot(q,vec2(1.4,-6.4),vec2(3.,3.2));
        float shaft = softSpot(q,vec2(2.,-5.1),vec2(1.62,4.5));
        float shadow = 1.-(1.-getShadowMask())*.41;
        vec3 scatter = mix(vec3(.012,.126,.126),vec3(.012,.238,.344),top);
        scatter += vec3(.015,.265,.115)*shallows;
        scatter += vec3(.034,.113,.043)*shaft;
        scatter += vec3(.019,.13,.032)*crest;
        scatter += vec3(.034,.125,.083)*edge;
        scatter *= max(.34,1.+light*1.53+slow.x*.44);

        float transmitted = max(0.,shallows*.69 + edge*.82 + .075);
        vec2 floorUV = vec2(p.x + .3*p.y,p.y) * vec2(.14,.21) + point.z*.046;
        floorUV += slope*.018;
        float rays = texture2D(waves,floorUV+vec2(t*.006,-t*.013)).b;
        float focused = texture2D(waves,floorUV.yx*.81 + vec2(t*.018,-t*.003)).b;
        vec3 sun = mix(vec3(.29,.94,.72),vec3(1.19,1.,.21),smoothstep(2.,7.3,-p.y));
        scatter += sun * transmitted * (rays*rays*.76 + focused*focused*.52);
        // The light crosses the shallow shelf before striking the deeper basin.
        float sunward=smoothstep(-.82,.67,dot(face,normalize(vec3(.76,.51,.18))));
        float shelf=softSpot(q,vec2(2.89,-4.23),vec2(4.88,4.8));
        vec2 bed=vec2(p.x+.284*p.y,p.y+.26*point.z)+.015*slope;
        float caustic=texture2D(waves,bed*.103+slow*.015+t*vec2(.004,-.002)).b;
        scatter+=vec3(1.26,.76,.182)*shelf*pow(caustic,2.);
        scatter *= shadow*mix(.45,1.16,sunward);

        // Reflected skylight, broken into narrow bands by the local slopes.
        float fresnel = pow(clamp(1.-depth + slope.y*.43,0.,1.),4.);
        vec3 sky = mix(vec3(.47,.88,1.),vec3(1.,.93,.71),smoothstep(0.,8.,p.x));
        vec3 water = mix(scatter,sky,.42*fresnel);
        float sunPath = 2.35*crest + 1.05*shaft + softSpot(q,vec2(9.,-2.),vec2(1.36,4.));
        float flash = smoothstep(.27,.52,slope.y + .29*slope.x);
        float spark = smoothstep(.40,.61,slope.y - slope.x*.16 + breakUp.y*.4);
        water += vec3(1.,.86,.48) * sunPath * (flash*flash*2.6 + spark*5.) * shadow;
        water += sky * (spark*.93 + .16*flash) * (.3+edge+top*.42);
        water += vec3(1.,.81,.45) * pow(max(0.,edge+slope.y*.61),4.) * .46;
        float glints = smoothstep(.17,.53,slope.x + .35*breakUp.x);
        water += vec3(1.,.91,.48) * crest * (glints*glints*3.3+.12);

        // Thin foam left behind by the advancing tip of the roller.
        float whiteCap = smoothstep(3.,5.,-p.x)*smoothstep(2.,3.7,p.y)*nearSide;
        float bubbles = texture2D(waves,vec2(uv.x*.36-t*.083,uv.y*.98)+slope*.04).b;
        float lace = smoothstep(.34,.62, bubbles + slope.y*.26);
        float tip = 2.97 - 1.2*smoothstep(-7.,-4.,p.x);
        float distanceToLip = max(0.,point.z - tip + .86*slope.x+.78*swell.x);
        float froth = smoothstep(.16,.52,bubbles+ripples.x+.34*grain.y);
        float foam = exp(-.76*distanceToLip*distanceToLip);
        water = mix(water,vec3(.92,1.06,1.),whiteCap*foam*(.49+.51*froth));
        water += vec3(.76,.94,.9)*whiteCap*lace*exp(-.58*distanceToLip);

        float rim=1.-depth;
        float sunset=smoothstep(-.1,1.,.67*face.x+.82*face.y);
        water+=mix(vec3(.015,.24,.47),vec3(1.46,1.08,.55),sunset)*pow(max(0.,rim),3.1);
        gl_FragColor = vec4(water,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
    }
`;

export function createOcean() {
    const group = new THREE.Group();
    const clock = new THREE.Uniform(0);
    const waves = createWaves();
    const material = new THREE.ShaderMaterial({
        uniforms: {
            ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
            clock,
            waves: new THREE.Uniform(waves),
        },
        lights: true,
        vertexShader,
        fragmentShader,
    });
    const water = new THREE.Mesh(oceanGeometry(), material);
    water.receiveShadow = true;
    const spray = createSurf(roller, clock);
    const school = createFlyingFish();
    group.add(water, spray, school.group);

    return {
        group,
        update(time: number) {
            clock.value = time;
            school.update(time);
        },
    };
}
