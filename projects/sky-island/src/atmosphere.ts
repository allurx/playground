/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";

/**
 * Pack repeatable turbulence and rounded cloud lobes into a single, filterable volume.
 */
function noiseVolume() {
    const size = 64;
    const wrap = size - 1;
    const voxels = new Uint8Array(size ** 3 * 2);
    let seed = 34951;
    function random() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    }
    for (let i = 0; i < voxels.length; i += 2) voxels[i] = random() * 256;

    // Wrap the distance field at each face so no seams pass through the sky as the wind shifts.
    for (let i = 0; i < 460; i++) {
        const cx = random() * size;
        const cy = random() * size;
        const cz = random() * size;
        const radius = 4 + 3 * random();
        for (let z = Math.ceil(cz - radius); z <= cz + radius; z++) {
            for (let y = Math.ceil(cy - radius); y <= cy + radius; y++) {
                const row = ((z & wrap) * size + (y & wrap)) * size;
                const dyz = (cy - y) ** 2 + (cz - z) ** 2;
                for (let x = Math.ceil(cx - radius); x <= cx + radius; x++) {
                    const index = (row + (x & wrap)) * 2 + 1;
                    const value = 255 * (1 - (dyz + (cx - x) ** 2) / (radius * radius));
                    if (value > (voxels[index] ?? 0)) voxels[index] = value;
                }
            }
        }
    }
    const volume = new THREE.Data3DTexture(voxels, size, size, size);
    volume.format = THREE.RGFormat;
    volume.magFilter = volume.minFilter = THREE.LinearFilter;
    volume.wrapS = volume.wrapT = volume.wrapR = THREE.RepeatWrapping;
    volume.needsUpdate = true;
    return volume;
}

// Wisps drift between the observer and the lower crags. Using the same volume
// as the distant cloud deck keeps their texture consistent as the camera turns.
function cloudWisps(volume: THREE.Uniform<THREE.Data3DTexture>, clock: THREE.Uniform<number>) {
    const geometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry();
    geometry.index = quad.index;
    geometry.attributes = quad.attributes;
    const banks = [];
    for (let i = 0; i < 12; i++) {
        const angle = (i * Math.PI) / 6;
        banks.push(11 * Math.cos(angle), -4.91 + Math.sin(i * 13.4) * 1.23, 9 * Math.sin(angle), i);
    }
    geometry.setAttribute("bank", new THREE.InstancedBufferAttribute(new Float32Array(banks), 4));
    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { volume, clock },
        vertexShader: `
            uniform float clock;
            attribute vec4 bank;
            varying vec2 local;
            varying float seed;
            void main(){
                local=position.xy*2.;
                seed=bank.w;
                vec3 p = bank.xyz+vec3(2.7*sin(clock*.078+seed),.34*cos(clock*.132+seed),0.);
                vec4 eye=modelViewMatrix*vec4(p,1.);
                eye.xy+=position.xy*vec2(13.5,5.3);
                gl_Position=projectionMatrix*eye;
            }
        `,
        fragmentShader: `
            precision highp sampler3D;
            varying vec2 local;
            varying float seed;
            uniform sampler3D volume;
            uniform float clock;
            void main() {
                vec3 q=vec3(local * vec2(.13,.069) - vec2(.003,.0007)*clock,seed*.29+clock*.001);
                float mass=.55*texture(volume,q).g+.31*texture(volume,q*1.91).r
                          +.18*texture(volume,q*4.2).r+.11*texture(volume,q*9.3).r;
                float falloff=1.-smoothstep(.13,1.,dot(local,local));
                float opacity=smoothstep(.17,.91,mass)*falloff;
                gl_FragColor=vec4(mix(vec3(.46,.617,.732),vec3(1.23,1.11,.81),mass),opacity*.414);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }
        `,
    });
    const veil = new THREE.Mesh(geometry, material);
    veil.frustumCulled = false;
    return veil;
}

/**
 * Sample the far cloud ocean at display resolution. A much closer field of
 * drifting vapour has its own depth and parallax as the camera circles the island.
 */
export async function createAtmosphere(camera: THREE.PerspectiveCamera, sun: THREE.DirectionalLight) {
    const panorama = await new THREE.TextureLoader().loadAsync(new URL("./stratus.webp", import.meta.url).href);
    panorama.colorSpace = THREE.SRGBColorSpace;
    panorama.minFilter = THREE.LinearFilter;
    panorama.generateMipmaps = false;
    const noise = noiseVolume();
    const volume = new THREE.Uniform(noise);
    const clock = new THREE.Uniform(0);
    const mist = cloudWisps(volume, clock);
    const material = new THREE.ShaderMaterial({
        uniforms: {
            panorama: new THREE.Uniform(panorama),
            volume,
            clock,
            lens: new THREE.Uniform(camera.projectionMatrixInverse),
            world: new THREE.Uniform(camera.matrixWorld),
            sunlight: new THREE.Uniform(sun.position.clone().normalize()),
        },
        depthWrite: false,
        vertexShader: `
            uniform mat4 world,lens;
            varying vec3 ray;
            void main(){
                ray=mat3(world)*(lens*vec4(position.xy,1.,1.)).xyz;
                gl_Position=vec4(position.xy,1.,1.);
            }
        `,
        fragmentShader: `
            precision highp sampler3D;
            varying vec3 ray;
            uniform sampler2D panorama;
            uniform sampler3D volume;
            uniform vec3 sunlight;
            uniform float clock;

            // The two bands drift at different rates around the full circumference.
            float stardust(vec2 sky, float columns, float speed){
                vec2 cell=vec2(sky.x*.159154943+clock*speed,sky.y*.159154943)*columns;
                vec2 id=floor(cell);
                id.x=mod(id.x,columns);
                vec3 hash=fract(vec3(id.xyx)*vec3(.1031,.103,.0973));
                hash+=dot(hash,hash.yzx+33.33);
                vec3 seed=fract((hash.xxy+hash.yzz)*hash.zyx);
                vec2 p=fract(cell)-.16-.68*seed.xy;
                float intensity=smoothstep(.72,.998,seed.z)*(.67+.33*sin(53.*seed.y+clock*1.6));
                float halo=.12*exp(-dot(p,p)*46.)*(1.-smoothstep(.09,.16,length(p)));
                return intensity*(exp(-dot(p,p)*422.)+halo);
            }

            vec3 horizon(vec3 v) {
                float azimuth=atan(v.x,-v.z);
                float u=fract(.686+azimuth*.31830989+clock*.00034);
                float elevation=asin(clamp(v.y,-1.,1.));
                float y=elevation<-.55 ? .228*exp((elevation+.55)*4.56) : .8+elevation*1.04;
                // Overlap the two ends of each half-turn without mirroring the light.
                vec2 uv=vec2(u*.888,clamp(y,.002,.998));
                vec3 distant=texture2D(panorama,uv).rgb;
                if(u<.127) {
                    vec3 end=texture2D(panorama,uv+vec2(.888,0.)).rgb;
                    distant=mix(end,distant,smoothstep(0.,.126,u));
                }
                vec3 blue=mix(vec3(.015,.152,.328),vec3(.064,.477,.751),1.-smoothstep(.25,.98,v.y));
                vec3 low=mix(vec3(.16,.32,.42),vec3(.99,.74,.46),.5+.5*v.x);
                distant=mix(distant,blue,smoothstep(.89,1.26,y));
                distant=mix(low,distant,smoothstep(-1.48,-.87,elevation));

                float high=smoothstep(-.189,.068,elevation);
                distant=mix(distant,distant*vec3(.26,.43,.67),high);
                float curve=elevation+.042-.092*sin(azimuth*3.+1.1);
                vec2 sky=vec2(azimuth,elevation);
                float glints=stardust(sky,148.,.00026)+.66*stardust(sky,317.,.00013);
                distant+=vec3(1.2,.92,.59)*high*(.54+1.6*exp(-curve*curve*176.))*glints;

                vec3 moon=normalize(vec3(-.484,-.041,-1.));
                vec3 local=(v-moon)/.039;
                float r=length(local);
                float glow=.26*exp(-r*r*.52)+.12*exp(-r*r*.054);
                if(r<1.05){
                    vec3 normal=local-moon*sqrt(max(0.,1.-r*r));
                    float rock=texture(volume,normal*.1).r*.58+texture(volume,normal*.43).g*.26;
                    float lit=smoothstep(-.045,.29,dot(normal,vec3(.46,-.32,-.86)));
                    float disc=1.-smoothstep(.987,1.013,r);
                    distant*=1.-.17*disc;
                    glow+=disc*lit*(.56+rock+.8*pow(r,6.));
                }
                distant+=vec3(1.,.74,.43)*glow;
                return distant;
            }

            float density(vec3 p) {
                vec3 q=p+vec3(clock*.093,0.,clock*.019);
                float depth=p.y+6.1+.006*dot(p.xz,p.xz);
                float coverage=texture(volume,q*.016).r;
                float shape=texture(volume,q*.085).g;
                float detail=texture(volume,q.yzx*.184).g+.4*texture(volume,q*.38).r;
                float billow=coverage*1.16+shape*.64+detail*.37;
                return smoothstep(.78,1.39,billow-abs(depth)*.13);
            }

            void main(){
                vec3 v=normalize(ray);
                vec3 farColor=horizon(v);
                vec3 eye=cameraPosition*.078;
                vec3 light=vec3(0.);
                float pass=1.;
                if(v.y<-.19){
                    float start=(eye.y+2.)/-v.y;
                    float stepSize=.39/max(.37,-v.y);
                    for(int i=0;i<23;i++) {
                        float distanceAlong=start+(float(i)+.5)*stepSize;
                        if(distanceAlong>31.)break;
                        vec3 p=eye+distanceAlong*v;
                        float mass=density(p)*(1.-smoothstep(24.,31.,distanceAlong));
                        if(mass<.01)continue;
                        float occlusion=density(p+sunlight*1.34)+.62*density(p+sunlight*3.3);
                        float sun=exp(-2.*occlusion);
                        vec3 radiance=mix(vec3(.143,.241,.345),vec3(.71,.718,.72),smoothstep(-11.,-3.,p.y));
                        radiance+=vec3(1.24,.926,.52)*sun;
                        float alpha=1.-exp(-mass*stepSize*.76);
                        light+=pass*alpha*radiance;
                        pass*=1.-alpha;
                        if(pass<.015)break;
                    }
                }
                float weight=.32*(1.-smoothstep(-.55,-.19,v.y))+.14*(1.-smoothstep(-.72,-.48,v.y));
                vec3 color=mix(farColor,farColor*pass+light,weight);
                color+=vec3(.79,.55,.21)*pow(max(0.,dot(v,sunlight)),19.);
                gl_FragColor=vec4(color,1.);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }
        `,
    });
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    backdrop.frustumCulled = false;
    backdrop.renderOrder = 1;
    function dispose() {
        noise.dispose();
        panorama.dispose();
    }
    return { backdrop, mist, clock, dispose };
}
