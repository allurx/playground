/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";

export function createBackdrop() {
    const sun = new THREE.Vector2();
    const extent = new THREE.Vector2();
    const pointer = new THREE.Vector2();
    const clock = new THREE.Uniform(0);
    const material = new THREE.ShaderMaterial({
        uniforms: { sun: { value: sun }, extent: { value: extent }, pointer: { value: pointer }, clock },
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        vertexShader: `
            varying vec2 screen;
            void main(){
                screen=uv;
                gl_Position=vec4(position.xy,1.,1.);
            }
        `,
        fragmentShader: `
            varying vec2 screen;
            uniform vec2 sun,extent,pointer;
            uniform float clock;
            vec3 seed(vec2 p){
                vec3 a=fract(p.xyx*vec3(.1031,.11369,.13787));
                a+=dot(a,a.yzx+19.19);
                return fract((a.xxy+a.yzz)*a.zyx);
            }

            float noise(vec2 p) {
                vec2 i=floor(p), f=fract(p);
                f=f*f*(3.-2.*f);
                return mix(mix(seed(i).x,seed(i+vec2(1,0)).x,f.x),
                           mix(seed(i+vec2(0,1)).x,seed(i+1.).x,f.x),f.y);
            }

            float mist(vec2 p) {
                float field=0.;
                float w=.51;
                for(int i=0;i<5;i++){
                    field+=w*noise(p);
                    p=mat2(1.72,1.2,-1.2,1.72)*p+3.15;
                    w*=.49;
                }
                return field;
            }

            vec3 stars(vec2 p,float density,float scale) {
                vec2 cell=p*density;
                vec3 r=seed(floor(cell));
                vec2 d=fract(cell)-.69*r.xy-.155;
                float pulse=.79+.21*cos(clock*(.52+r.x)+r.y*31.);
                vec3 hue=mix(vec3(.49,.79,1.),vec3(1.,.644,.246),r.y);
                float radius=(.022+.054*pow(r.z,9.))*scale;
                float dist=length(d)/radius;
                float core=exp(-dist*dist*3.);
                float rays=exp(-min(abs(d.x),abs(d.y))*122.-dist*.69)*smoothstep(.974,.998,r.z);
                return (hue*(.46*exp(-dist*.94)+1.2*rays)+core)*pulse*smoothstep(.66,1.,r.z);
            }

            void main(){
                vec2 p=(screen-.5)*extent+vec2(0.,1.78);
                float radius=length(p);
                vec2 bent=p*(1.-21./(dot(p,p)+10.));
                vec2 q=mat2(.904,-.427,.427,.904)*(bent+pointer*.2);
                float t=clock*.008;
                float folds=mist(q*.166+vec2(-t,.7));
                vec2 cloud=q*vec2(.085,.192)+vec2(t,folds*.86);
                float veil=mist(cloud);
                float filaments=mist(cloud*3.04+vec2(veil,folds));
                float nebula=veil*.69+filaments*.31;
                float arc=q.y-.02*q.x*q.x+1.8-3.35*(folds-.5);
                float band=exp(-abs(arc)*.383);
                float pool=exp(-abs(arc+.8)*.52)*smoothstep(.36,.71,nebula);
                vec3 light=mix(vec3(.011,.008,.039),vec3(.047,.042,.173),veil);
                light+=vec3(.12,.019,.193)*pow(smoothstep(.3,.78,folds),2.);
                light+=vec3(.02,.204,.435)*band*veil;
                light+=vec3(.74,.137,.195)*pool;
                float streak=pow(band,2.)*smoothstep(.43,.63,nebula);
                light+=vec3(1.07,.494,.173)*streak;
                // Curl thin strands of light around the planet instead of a flat haze.
                float glow=exp(-.64*abs(radius-9.92));
                light+=mix(vec3(.01,.482,.47),vec3(1.01,.32,.079),smoothstep(-5.,7.,p.y))*glow*.73;
                float filament=.33*sin(arc*4.+11.*filaments+clock*.24)+.67*sin(arc*1.5+4.*folds);
                light+=vec3(.95,.267,.19)*pow(.5+.5*filament,8.)*band;
                float margin=smoothstep(.62,1.,abs(screen.x-.5)*2.);
                light*=1.-.69*margin;
                vec2 delta=(screen-sun)*extent;
                light+=vec3(3.3,1.62,.5)*exp(-.73*length(delta));
                light+=stars(bent+pointer*.072,3.1,1.)*.43;
                light+=stars(bent*1.19+pointer*.210+5.,.92,.8)*1.45;
                light+=stars(p+pointer*.44+vec2(-t,t*.45),.39,.56)*1.8;
                light+=.001*(fract(dot(gl_FragCoord.xy,vec2(.75487766,.56984029)))-.5);
                gl_FragColor=vec4(light,1.);
                #include <colorspace_fragment>
            }`,
    });
    const background = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    background.renderOrder = -100;
    background.frustumCulled = false;
    function resize(camera: THREE.OrthographicCamera) {
        extent.set(camera.right - camera.left, camera.top - camera.bottom);
        sun.set(0.5 + 7.6 / extent.x, (9.36 - camera.bottom) / extent.y);
    }
    function update(time: number, gaze: THREE.Vector2) {
        clock.value = time;
        pointer.copy(gaze);
    }
    return { background, resize, update, sun };
}

/**
 * Refract the live scene inside each floating droplet. The high-curvature rim
 * reflects the bright surroundings instead of the inverted image at the centre.
 */
export function createDroplets(image: THREE.Texture) {
    const shapes = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(2, 2);
    shapes.attributes = plane.attributes;
    shapes.index = plane.index;
    const drops = [
        // Angular position, orbit radius, droplet radius and angular velocity.
        [0.31, 13.14, 0.52, 0.032],
        [0.236, 13.92, 0.126, 0.032],
        [0.389, 12.7, 0.18, 0.032],
        [-0.45, 12.62, 0.27, -0.043],
        [-0.48, 13.44, 0.09, -0.043],
        [-0.92, 11.68, 0.52, 0.017],
        [-0.83, 11.7, 0.13, 0.017],
        [2.95, 13.06, 0.27, 0.035],
        [2.91, 13.85, 0.11, 0.035],
        [3.86, 12.8, 0.47, -0.022],
        [3.94, 13.7, 0.12, -0.022],
        [4.07, 13.41, 0.21, -0.022],
        [1.92, 12.9, 0.18, -0.032],
    ];
    shapes.setAttribute("orbit", new THREE.InstancedBufferAttribute(new Float32Array(drops.flat()), 4));
    shapes.instanceCount = drops.length;
    const clock = new THREE.Uniform(0);
    const material = new THREE.ShaderMaterial({
        uniforms: { image: { value: image }, clock },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        vertexShader: `
            attribute vec4 orbit;
            uniform float clock;
            varying vec2 point,center,inverseSize;
            void main(){
                float a=orbit.x+clock*orbit.w;
                vec3 pos=vec3(cos(a),sin(a)*.91,.0)*(orbit.y+.14*sin(a*6.+clock*.61));
                vec4 clip=projectionMatrix*modelViewMatrix*vec4(pos,1.);
                inverseSize=vec2(projectionMatrix[0].x,projectionMatrix[1].y)*.5;
                point=position.xy;
                center=clip.xy*.5+.5;
                gl_Position=clip+vec4(2.*point*orbit.z*inverseSize,0.,0.);
            }`,
        fragmentShader: `
            uniform sampler2D image;
            varying vec2 point,center,inverseSize;
            void main(){
                float r=length(point);
                if(r>1.)discard;
                vec3 normal=vec3(point,sqrt(max(0.,1.-r*r)));
                vec2 index=.5+inverseSize*(vec2(0.,-1.78)-point*14./(.42+normal.z));
                vec3 object=texture2D(image,index).rgb;
                vec3 ambient=texture2D(image,center).rgb;
                vec3 light=mix(ambient,object*vec3(.74,.97,1.),.51);
                light*=1.-.47*smoothstep(.37,.91,r);
                light+=vec3(.24,.48,.67)*pow(r,7.);
                float glint=max(0.,dot(normal,normalize(vec3(.43,.52,.63))));
                light+=vec3(3.,2.6,2.)*pow(glint,98.);
                light+=vec3(1.,.91,.6)*exp(-110.*abs(r-.932))*(1.-point.y);
                gl_FragColor=vec4(light,1.-smoothstep(.96,1.,r));
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
    const mesh = new THREE.Mesh(shapes, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return { mesh, clock };
}
