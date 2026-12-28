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

// Home's atlas stores light from the right, left and above in RGB, with
// integrated opacity in alpha. Keep this data linear. In a full orbit the
// projected direction of the sun, not the edge of the screen, sets the light.
function cloudDeck(atlas: THREE.Texture, clock: THREE.Uniform<number>, sunlight: THREE.Vector3) {
    const geometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry();
    geometry.setIndex(quad.index);
    geometry.attributes = quad.attributes;
    const layers: number[] = [];
    const styles: number[] = [];
    let seed = 86593;
    const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;

    // Centres stay in the world as the viewer flies past. Overlapping banks
    // around the horizon become smaller and more widely spaced underfoot.
    for (let row = 25; row >= 0; row--) {
        const distance = 13 + row * 16;
        const count = Math.ceil((2 * Math.PI * distance) / 26);
        for (let i = 0; i < count; i++) {
            const angle = (2 * Math.PI * (i + 0.65 * random() + 0.49 * (row % 2))) / count;
            const reach = distance + random() * 12;
            const swell = Math.sin(angle * 7 + 0.034 * reach) + 0.62 * Math.cos(angle * 11 - 0.018 * reach);
            const width = (28 + 58 * random() ** 2) * (1 + 0.0021 * distance);
            const top = -39 - random() * 33 + swell * 12;
            const y = top - width * 0.23 + distance * 0.064;
            layers.push(reach * Math.cos(angle), y, reach * Math.sin(angle), width);
            styles.push(
                Math.floor(random() * 4),
                random() > 0.5 ? 1 : -1,
                (random() - 0.5) * 0.29,
                0.5 + random() * 0.27
            );
        }
    }
    geometry.setAttribute("centre", new THREE.InstancedBufferAttribute(new Float32Array(layers), 4));
    geometry.setAttribute("style", new THREE.InstancedBufferAttribute(new Float32Array(styles), 4));
    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { atlas: new THREE.Uniform(atlas), clock, sunlight: new THREE.Uniform(sunlight) },
        vertexShader: `
            attribute vec4 centre,style;
            uniform float clock;
            uniform vec3 sunlight;
            varying vec2 tex;
            varying float direct,opacity,haze,reflectance;
            void main(){
                float id=style.x;
                tex=.5*(vec2(mod(id,2.),floor(id/2.))+vec2(.5+position.x*style.y,uv.y));
                vec3 origin=centre.xyz+vec3(14.*sin(clock*.022+centre.z*.017),1.8*cos(clock*.05+centre.x*.11),0.);
                vec3 delta=origin-cameraPosition;
                float depth=length(delta);
                vec3 eye=(viewMatrix*vec4(origin,1.)).xyz;
                float a=style.z;
                vec2 p=position.xy*vec2(1.,style.w);
                p.x+=.064*p.y*sin(clock*.17+centre.z);
                vec2 corner=mat2(cos(a),sin(a),-sin(a),cos(a))*p;
                eye.xy+=centre.w*corner;
                gl_Position=projectionMatrix*vec4(eye,1.);

                vec3 sun=mat3(viewMatrix)*sunlight;
                direct=smoothstep(-.55,.55,style.y*sun.x);
                haze=smoothstep(90.,495.,depth);
                reflectance=dot(sunlight,normalize(delta))*.5+.5;
                opacity=smoothstep(29.,91.,depth)*(1.-smoothstep(375.,486.,depth));
                opacity*=1.-smoothstep(.72,1.62,centre.w/depth);
            }`,
        fragmentShader: `
            uniform sampler2D atlas;
            varying vec2 tex;
            varying float direct,opacity,haze,reflectance;
            void main(){
                vec4 t=texture2D(atlas,tex);
                if(t.a*opacity<.003)discard;
                float lit=sqrt(mix(mix(t.g,t.r,direct),t.b,.24));
                vec3 silver=mix(vec3(.19,.322,.59),vec3(1.13,1.16,1.22),lit);
                silver+=vec3(.29,.057,-.124)*smoothstep(.49,.9,lit)*reflectance;
                vec3 air=mix(vec3(.377,.617,.91),vec3(.925,.746,.664),reflectance);
                gl_FragColor=vec4(mix(silver,air,haze*.77),t.a*opacity*.83);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
    const clouds = new THREE.Mesh(geometry, material);
    clouds.frustumCulled = false;
    clouds.renderOrder = -480;
    return clouds;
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
        banks.push(10.7 * Math.cos(angle), -5.51 + Math.sin(i * 13.4) * 1.23, 9 * Math.sin(angle), i);
    }
    for (let i = 0; i < 46; i++) {
        const a = 2.39996 * i,
            r = 40 + 82 * (0.5 + 0.5 * Math.cos(13 * i));
        banks.push(Math.cos(a) * r, -13.5 + 12 * Math.sin(14.1 * i), Math.sin(a) * r, 14 + i);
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
                eye.xy+=position.xy*vec2(13.5,5.3)*mix(1.,3.6,step(13.,seed));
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
                gl_FragColor=vec4(mix(vec3(.46,.617,.732),vec3(1.23,1.11,.81),mass),opacity*mix(.26,.58,step(13.,seed)));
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
 * Trace the moving cloud ocean in world space. A much closer field of
 * drifting vapour has its own depth and parallax as the camera circles the island.
 */
export async function createAtmosphere(camera: THREE.PerspectiveCamera, sun: THREE.DirectionalLight) {
    const atlas = await new THREE.TextureLoader().loadAsync(
        new URL("../../../shared/cumulus.webp", import.meta.url).href
    );
    const noise = noiseVolume();
    const volume = new THREE.Uniform(noise);
    const clock = new THREE.Uniform(0);
    const mist = new THREE.Group();
    mist.add(cloudDeck(atlas, clock, sun.position.clone().normalize()), cloudWisps(volume, clock));
    const material = new THREE.ShaderMaterial({
        uniforms: {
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

            // A gas giant with counter-rotating cloud bands. Rings lie on a
            // tilted plane, so their near arcs cross the disc and the far arcs disappear.
            vec3 gasGiant(vec3 v, vec3 sky){
                vec3 centre=normalize(vec3(-.59,.136,-1.));
                float f=dot(centre,v);
                if(f<.62 || v.y<-.315)return sky;
                vec3 right=normalize(cross(centre,vec3(0.,1.,0.)));
                vec3 up=cross(right,centre);
                vec3 axis=normalize(up-.36*right-.23*centre);
                vec3 sun=normalize(.85*right+.42*up+.09*centre);
                const float radius=.306;
                float r=length(v*f-centre)/radius;
                float rim=abs(r-1.);
                vec3 amber=vec3(1.55,.691,.26);
                vec3 halo=mix(vec3(.42,.196,.75),amber,smoothstep(-.09,.11,dot(v,right)));
                vec3 light=sky+halo*(.24*exp(-14.*rim)+1.53*exp(-128.*rim));
                float depth=2.;
                if(r<1.005){
                    depth=f-radius*sqrt(max(0.,1.-r*r));
                    vec3 n=normalize(v*depth-centre);
                    float lat=dot(n,axis);
                    float lon=dot(n,right);
                    float drift=clock*.00159;
                    vec3 p=vec3(lon+drift,lat,dot(n,up));
                    vec2 eye=(p.xy-vec2(.34,-.29))*vec2(1.,1.8);
                    float spin=3.75*exp(-dot(eye,eye)*32.);
                    p.xy+=(mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*eye-eye)*vec2(1.,.56);
                    float vapor=texture(volume,p*vec3(.13,.23,.087)).r;
                    float curl=texture(volume,p*.66+vapor*.048).r;
                    float detail=texture(volume,p*2.9+curl*.074).r;
                    float latitude=p.y+.044*(vapor-.5)+.019*(curl-.5)+.0047*detail;
                    vec3 q=vec3(latitude,.088,.226);
                    float zone=.44*texture(volume,q*.24).r+.31*texture(volume,q*.84).r
                              +.17*texture(volume,q*2.37).r+.08*texture(volume,q*7.3).r;
                    float bands=smoothstep(.23,.79,zone+.117*sin(27.*latitude)+.05*curl);
                    vec3 jasper=mix(vec3(.086,.012,.078),vec3(.94,.166,.056),bands);
                    jasper=mix(jasper,vec3(1.29,.816,.39),smoothstep(.61,.95,bands)*(.78+.32*detail));
                    float incident=dot(n,sun);
                    float direct=pow(max(0.,incident*.89+.11),.68);
                    float reflection=smoothstep(-.49,.31,incident);
                    vec3 body=mix(vec3(.036,.027,.109),vec3(.237,.047,.105),reflection);
                    body+=jasper*(.184+direct*1.02)*(.74+detail*.36);
                    float edge=1.-max(0.,dot(-v,n));
                    body+=halo*(pow(edge,2.)*.76+1.63*exp(-116.*rim));
                    light=mix(body,light,smoothstep(.996,1.004,r));
                }
                float tilt=dot(v,axis);
                if(tilt<-.0001){
                    float t=dot(centre,axis)/tilt;
                    if(t<depth){
                        vec3 hit=(v*t-centre)/radius;
                        float d=length(hit);
                        float sheen=smoothstep(.94,1.11,length(hit-sun*min(0.,dot(hit,sun))));
                        float lane=smoothstep(1.13,1.28,d)*(1.-smoothstep(1.41,1.46,d));
                        lane+=.72*smoothstep(1.49,1.5,d)*(1.-smoothstep(1.52,1.59,d));
                        lane+=.4*smoothstep(1.6,1.62,d)*(1.-smoothstep(1.65,1.81,d));
                        float dust=.55+.12*sin(177.*d)+.077*sin(391.*d)+.2*texture(volume,hit).r;
                        vec3 rings=mix(vec3(.144,.08,.213),vec3(1.47,.92,.58),sheen);
                        light=mix(light,rings,lane*dust);
                    }
                }
                float haze=smoothstep(-.203,-.012,v.y);
                return mix(sky,light, .946*haze);
            }

            vec3 horizon(vec3 v) {
                float altitude=smoothstep(-.166,.439,v.y);
                float facing=max(0.,dot(v,normalize(vec3(.49,.15,-.845))));
                vec3 sky=mix(vec3(.92,.743,.625),vec3(.049,.245,.57),smoothstep(-.19,.06,v.y));
                sky=mix(sky,vec3(.007,.031,.136),smoothstep(.035,.711,v.y));
                sky+=vec3(.322,.176,.047)*pow(facing,22.);
                sky+=vec3(1.9,.89,.41)*pow(facing,191.);
                vec2 plane=vec2(atan(v.x,-v.z),asin(clamp(v.y,-1.,1.)));
                float stars=stardust(plane,231.,.000034)+.47*stardust(plane,569.,.000053);
                sky+=vec3(.81,1.,1.23)*stars*altitude;
                sky=gasGiant(v,sky);

                // Strands of high-altitude cirrus drift between the gas giant and the crags.
                vec3 p=v*vec3(.134,.96,.183)+vec3(clock*.00081,.067,.142);
                float mass=.54*texture(volume,p).r+.294*texture(volume,p*3.093).r+.16*texture(volume,p*11.37).r;
                float veil=smoothstep(.463,.902,mass)*(.349+.4*pow(facing,4.));
                return mix(sky,vec3(.89,.91,1.03),veil*(1.-smoothstep(.026,.483,v.y)));
            }

            // In world units the cloud tops are below the lowest landing. Draw
            // their silhouette from the same density field as the interior.
            float body(vec3 q) {
                float bank=texture(volume,q*.00061).r;
                float roll=texture(volume,q*.00217).r;
                float lobes=texture(volume,q*.0058).g;
                float deck=(q.y+67.)*.022;
                return 1.12*bank+.34*roll+.62*lobes-.813-max(deck,-.36*deck);
            }
            float density(vec3 q) {
                float broad=body(q);
                if(broad<-.17)return 0.;
                vec2 billows=texture(volume,q*.0142).rg;
                float scallop=texture(volume,q*.0361).g;
                float fringe=texture(volume,q*.079).r;
                return smoothstep(-.074,.386,broad+.187*billows.g+.207*billows.r+.126*scallop+.067*fringe-.285);
            }
            void main(){
                vec3 v=normalize(ray);
                vec3 sky=horizon(v);
                vec3 color=sky;
                if(v.y<-.018){
                    vec3 eye=cameraPosition+vec3(clock*.67,0.,clock*.24);
                    float downward=max(.026,-v.y);
                    float start=max(0.,(eye.y+8.)/downward);
                    float finish=min(425.,(eye.y+83.)/downward);
                    float stepSize=min(10.,max(.85,(finish-start)/28.));
                    float jitter=.47+.06*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
                    float trans=1.;
                    float sunward=pow(max(0.,dot(sunlight,v)),4.);
                    vec3 radiance=vec3(0.);
                    for(int i=0;i<29;i++){
                        float d=start+(float(i)+jitter)*stepSize;
                        if(d>finish)break;
                        vec3 q=eye+v*d;
                        float mass=density(q);
                        if(mass<.001)continue;
                        // Three cone samples approximate the sunlight scattered in the column overhead.
                        float occlusion=max(0.,body(q+sunlight*3.))*.78
                                       +max(0.,body(q+sunlight*7.1))*.97
                                       +max(0.,body(q+sunlight*13.))*.84;
                        float sun=exp(-occlusion*5.16);
                        float top=smoothstep(-57.,-16.,q.y);
                        vec3 ambient=mix(vec3(.026,.061,.143),vec3(.16,.287,.49),top);
                        vec3 warm=mix(vec3(.38,.376,.45),vec3(1.17,1.04,.91),top);
                        vec3 local=ambient+warm*sun*(.86+sunward*.45);
                        local+=vec3(.14,.117,.094)*pow(1.-mass,4.);
                        float air=1.-exp(-d*.00194);
                        local=mix(local,mix(vec3(.15,.217,.372),vec3(.664,.669,.744),top),air);
                        float alpha=1.-exp(-mass*stepSize*.174);
                        radiance+=trans*alpha*local;
                        trans*=1.-alpha;
                        if(trans<.016)break;
                    }
                    vec3 abyss=mix(vec3(.29,.418,.647),vec3(.024,.108,.256),smoothstep(.16,.73,downward));
                    color=mix(sky,radiance+trans*abyss,smoothstep(.039,.216,downward));
                }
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
        atlas.dispose();
    }
    return { backdrop, mist, clock, dispose };
}
