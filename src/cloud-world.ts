/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";

// Store rounded clouds in red and three channels of turbulence in GBA.
// Wrapping each cell at the volume boundary keeps the current seamless.
function weather() {
    const side = 64;
    const data = new Uint8Array(side ** 3 * 4);
    let seed = 31419;
    const next = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < data.length; i += 4) {
        data[i + 1] = next() * 255;
        data[i + 2] = next() * 255;
        data[i + 3] = next() * 255;
    }
    const mask = side - 1;
    for (let i = 0; i < 565; i++) {
        const x0 = side * next(),
            y0 = side * next(),
            z0 = side * next(),
            r = 2.53 + 4.67 * next();
        for (let z = Math.ceil(z0 - r); z < z0 + r; z++) {
            for (let y = Math.ceil(y0 - r); y < y0 + r; y++) {
                const row = ((z & mask) * side + (y & mask)) * side;
                const h = (y - y0) ** 2 + (z - z0) ** 2;
                for (let x = Math.ceil(x0 - r); x < x0 + r; x++) {
                    const index = (row + (x & mask)) * 4;
                    const d = 1 - ((x - x0) ** 2 + h) / (r * r);
                    if (d > 0) data[index] = Math.max(data[index] ?? 0, 255 * Math.sqrt(d));
                }
            }
        }
    }
    const noise = new THREE.Data3DTexture(data, side, side, side);
    noise.magFilter = noise.minFilter = THREE.LinearFilter;
    noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
    noise.needsUpdate = true;
    return noise;
}

// Trace the cloud layer in local space. The eye and sunlight stay in
// world space when a visitor rolls the entire planet over either pole.
function cloudSea(clock: THREE.Uniform<number>) {
    const material = new THREE.ShaderMaterial({
        uniforms: {
            ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
            cloud: new THREE.Uniform(weather()),
            clock,
        },
        lights: true,
        vertexShader: `
            #include <common>
            #include <shadowmap_pars_vertex>
            varying vec3 point,eye,sun;
            void main(){
                vec3 transformedNormal=normalMatrix*normal;
                vec4 worldPosition=modelMatrix*vec4(position,1.);
                vec4 mvPosition=viewMatrix*worldPosition;
                gl_Position=projectionMatrix*mvPosition;
                #include <shadowmap_vertex>
                point=position;
                eye=normalize(vec3(modelViewMatrix[0].z,modelViewMatrix[1].z,modelViewMatrix[2].z));
                sun=normalize(vec3(.65,.72,.2)*mat3(modelMatrix));
            }
        `,
        fragmentShader: `
            #include <common>
            #include <bsdfs>
            #include <lights_pars_begin>
            #include <shadowmap_pars_fragment>
            #include <shadowmask_pars_fragment>
            precision highp sampler3D;
            uniform sampler3D cloud;
            uniform float clock;
            varying vec3 point,eye,sun;

            float mass(vec3 q){
                vec4 base=texture(cloud,q*.032);
                float lobes=texture(cloud,q.zxy*.073+.006*base.wyz).r;
                float wisp=texture(cloud,q.yzx*.177+.012*base.y).r;
                return .54*base.x + .324*lobes + .136*wisp;
            }
            void main(){
                vec3 n=normalize(point);
                float facing=clamp(dot(eye,n),0.,1.);
                float irradiance=dot(sun,n);
                float day=smoothstep(-.53,.84,irradiance);
                float limb=pow(1.-facing,2.);
                float shadow=.955+.045*getShadowMask();

                // A single curving weather front separates the apricot day
                // side from violet twilight. Clear air shows between the storms.
                vec3 p=n*8.67;
                float latitude=dot(p,vec3(-.249,.969,.04));
                float belt=latitude+.51*sin(p.x*.71+p.z*.24);
                float warmth=smoothstep(-4.93,2.62,belt+.69*irradiance);
                float jet=.5+.5*cos(belt*.89-.53);
                float angle=.063*sin(belt*.69)+.0064*clock;
                p.xz=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p.xz;
                vec3 eddy=texture(cloud,p*.0069).gba-.5;
                p+=.64*eddy;
                vec3 deep=mix(vec3(.018,.053,.269),vec3(.521,.078,.133),warmth);
                vec3 bright=mix(vec3(.157,.137,.573),vec3(1.52,.49,.146),warmth);
                vec3 tint=mix(deep,bright,day);
                vec3 sunbeam=mix(vec3(.78,.394,.52),vec3(1.91,1.42,.88),day);
                float depth=min(2.5,1.23/max(.38,facing));
                float trans=1.;
                vec3 scatter=vec3(0.);
                for(int i=0;i<11;i++){
                    float d=(float(i)+.2)/11.*depth;
                    vec3 q=p-d*eye;
                    float height=d*(facing-.056*d);
                    float cloudiness=mass(q)+.126*jet-.614;
                    float density=smoothstep(.0,.281,cloudiness+.217*height);
                    if(density<.015)continue;
                    float alpha=1.-exp(-.83*density);
                    float relief=mass(q+.51*sun);
                    float lit=clamp(.83-.92*relief+cloudiness-.46*height,.02,.98);
                    vec3 shade=mix(vec3(.066,.127,.46),vec3(.675,.185,.228),warmth);
                    vec3 silver=mix(vec3(.45,.43,.921),sunbeam,day);
                    vec3 body=mix(shade,silver,smoothstep(.045,.73,lit));
                    scatter+=body*alpha*trans;
                    trans*=1.-alpha;
                    if(trans<.009)break;
                }
                vec3 colour=(scatter+tint*trans);
                colour=mix(colour,bright,.21*smoothstep(.55,.98,1.-facing));
                colour*=shadow*mix(vec3(.32,.41,.78),vec3(1.26,1.16,.96),day);
                colour+=limb*mix(vec3(.26,.291,.84),vec3(1.47,.74,.329),day);
                colour+=sunbeam*pow(1.-facing,5.)*.56;
                gl_FragColor=vec4(colour,1.);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }
        `,
    });
    const sea = new THREE.Mesh(new THREE.SphereGeometry(8.67, 128, 80), material);
    sea.receiveShadow = true;
    return sea;
}

function corona() {
    const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(9.34, 96, 64),
        new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.BackSide,
            blending: THREE.AdditiveBlending,
            vertexShader: `
            varying vec3 facing;
            void main(){
                facing=normalMatrix*normal;
                gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }`,
            fragmentShader: `
            varying vec3 facing;
            void main(){
                vec3 n=normalize(facing);
                float altitude=length(n.xy);
                float sun=smoothstep(-.74,.58,n.x*.67+n.y*.72);
                vec3 tint=mix(vec3(.19,.119,.9),vec3(1.47,.54,.14),sun);
                gl_FragColor=vec4(tint,.47*exp(-44.*(altitude-.928))*(1.-smoothstep(.954,.999,altitude)));
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
        })
    );
    mesh.raycast = () => {
        /* The atmosphere has no solid surface. */
    };
    mesh.renderOrder = -20;
    return mesh;
}

// Place broad banks along two broken fronts. Their footprints are
// curved onto a thin shell and fade before reaching the limb.
function upperClouds(clock: THREE.Uniform<number>, atlas: THREE.Texture) {
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1, 16, 12);
    geo.index = quad.index;
    geo.attributes = quad.attributes;
    const centres: number[] = [],
        styles: number[] = [];
    for (let i = 0; i < 19; i++) {
        const a = (i * 2 * Math.PI) / 19;
        const y = -2.46 + 1.4 * Math.sin(a - 0.24) + 1.16 * Math.cos(a * 4);
        const r = Math.sqrt(8.67 ** 2 - y * y);
        centres.push(r * Math.sin(a), y, r * Math.cos(a), 6.74 + 1.88 * Math.sin(i * 2.4));
        styles.push(i % 4, i % 3 === 0 ? -1 : 1, 0.48 + 0.14 * Math.cos(i * 2.4), 0.21 * Math.cos(a));
        if (i % 3 === 0) continue;
        const top = 3.66 + 1.96 * Math.sin(a + 0.66);
        const radius = Math.sqrt(8.67 ** 2 - top * top);
        centres.push(radius * Math.sin(a + 0.1), top, radius * Math.cos(a + 0.1), 4.97 + 1.8 * Math.cos(a));
        styles.push((i + 1) % 4, 1, 0.61, 0.18 * Math.cos(2 * a));
    }
    geo.setAttribute("bank", new THREE.InstancedBufferAttribute(new Float32Array(centres), 4));
    geo.setAttribute("style", new THREE.InstancedBufferAttribute(new Float32Array(styles), 4));
    const mesh = new THREE.Mesh(
        geo,
        new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            uniforms: { atlas: new THREE.Uniform(atlas), clock },
            vertexShader: `
            attribute vec4 bank,style;
            uniform float clock;
            varying vec2 tex;
            varying float direct,day,opacity;
            void main(){
                float a=.0071*clock;
                vec3 centre=bank.xyz;
                centre.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*centre.xz;
                vec3 n=normalize(normalMatrix*centre);
                vec3 axis=normalize(normalMatrix*vec3(0.,1.,0.));
                vec2 up=normalize(axis.xy+vec2(.0001));
                vec2 horizontal=vec2(up.y,-up.x);
                float inclination=style.w+.058*sin(.18*clock+style.x);
                vec2 point=mat2(cos(inclination),sin(inclination),-sin(inclination),cos(inclination))*vec2(position.x,position.y*style.z);
                vec2 local=n.xy*8.67+bank.w*(horizontal*point.x+up*point.y);
                float reach=length(local);
                float z=sqrt(max(0.,8.86*8.86-dot(local,local)));
                vec4 eye=modelViewMatrix*vec4(0.,0.,0.,1.);
                eye.xyz+=length(modelViewMatrix[0].xyz)*vec3(local,z);
                gl_Position=projectionMatrix*eye;
                tex=.5*(vec2(mod(style.x,2.),floor(style.x/2.))+vec2(.5+position.x*style.y,uv.y));
                direct=.5+.5*style.y*dot(horizontal,normalize(vec2(.65,.72)));
                day=smoothstep(-.62,.92,dot(n,vec3(.65,.72,.21)));
                opacity=smoothstep(.02,.63,n.z)*(1.-smoothstep(6.84,8.54,reach))*smoothstep(.01,.25,length(axis.xy));
            }`,
            fragmentShader: `
            varying vec2 tex;
            varying float direct,day,opacity;
            uniform sampler2D atlas;
            void main(){
                vec4 t=texture2D(atlas,tex);
                if(opacity*t.a<.004)discard;
                float light=sqrt(mix(mix(t.g,t.r,direct),t.b,.37));
                vec3 shade=mix(vec3(.116,.096,.378),vec3(.54,.215,.287),day);
                vec3 sky=mix(vec3(.76,.614,1.26),vec3(1.69,1.12,.717),day);
                gl_FragColor=vec4(mix(shade,sky,light),opacity*t.a*.627);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
        })
    );
    mesh.frustumCulled = false;
    mesh.raycast = () => {
        /* Pick the solid globe. */
    };
    mesh.renderOrder = -12;
    return mesh;
}

export function createCloudWorld(group: THREE.Group, clock: THREE.Uniform<number>, requestFrame?: () => void) {
    group.add(cloudSea(clock), corona());
    new THREE.TextureLoader().load(
        new URL("../shared/cumulus.webp", import.meta.url).href,
        (atlas) => {
            group.add(upperClouds(clock, atlas));
            requestFrame?.();
        },
        undefined,
        (error: unknown) => {
            console.warn("Cloud atlas unavailable. Keeping the volumetric cloud layer.", error);
        }
    );
}
