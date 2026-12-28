/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import type { Landmark } from "./landmarks.ts";

export function createBackdrop() {
    const sun = new THREE.Vector2();
    const extent = new THREE.Vector2();
    const gaze = new THREE.Vector2();
    const halos = { bay: new THREE.Vector3(), island: new THREE.Vector3() };
    const clock = new THREE.Uniform(0);
    const route = new THREE.Uniform(0);
    const material = new THREE.ShaderMaterial({
        uniforms: {
            sun: { value: sun },
            extent: { value: extent },
            pointer: { value: gaze },
            water: { value: halos.bay },
            island: { value: halos.island },
            clock,
            route,
        },
        depthWrite: false,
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
            uniform float clock,route;
            uniform vec3 water,island;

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

            // Account for a pixel's angular coverage to keep the weakest
            // stars from blinking as the camera crosses a cell boundary.
            vec3 stars(vec2 p,float density,float scale,float cutoff){
                vec2 g=p*density;
                vec3 s=seed(floor(g));
                vec2 delta=fract(g)-s.xy*.594-.203;
                float pixel=max(fwidth(g.x),.0002);
                float luminosity=smoothstep(cutoff,1.,s.z);
                float size=scale*(.012+.022*luminosity*luminosity);
                float width=sqrt(size*size+.387*pixel*pixel);
                float d=length(delta);
                float twinkle=.864+.136*cos(clock*(.41+.71*s.x)+s.y*34.);
                vec3 tint=mix(vec3(.44,.722,1.28),vec3(1.23,.702,.38),s.x);
                float core=exp(-dot(delta,delta)/(width*width))*size*size/(width*width);
                float halo=exp(-d/(width*2.113))*luminosity;
                float spike=exp(-min(abs(delta.x),abs(delta.y))*128.-d*14.);
                spike*=smoothstep(.957,1.,s.z)*(1.-smoothstep(.11,.2,d));
                return (core*(.82+1.64*tint)+tint*(.122*halo+1.45*spike))*luminosity*twinkle;
            }

            void main() {
                vec2 p=(screen-.5)*extent;
                vec2 travel=normalize(extent)*route;
                vec2 distant=p+travel*1.062+pointer*.067;

                // Let a warm cloud bank rise from the lower left. The knots of
                // the far veil and its brighter threads move at different depths.
                vec2 layer=p+vec2(0.,1.78)+travel*2.64+pointer*.16;
                vec2 bent=layer*(1.-21./(dot(layer,layer)+10.));
                vec2 q=mat2(.904,-.427,.427,.904)*bent;
                float t=clock*.008;
                float folds=mist(q*.166+vec2(-t,.7));
                vec2 cloud=q*vec2(.085,.192)+vec2(t,folds*.86);
                float veil=mist(cloud);
                vec2 grains=cloud*3.04+vec2(veil,folds)+travel*.37+pointer*.067;
                float filaments=mist(grains);
                float nebula=veil*.69+filaments*.31;
                float arc=q.y-.02*q.x*q.x+1.8-3.35*(folds-.5);
                float band=exp(-abs(arc)*.383);
                float pool=exp(-abs(arc+.8)*.52)*smoothstep(.36,.71,nebula);
                vec3 light=mix(vec3(.011,.008,.039),vec3(.047,.042,.173),veil);
                light+=vec3(.12,.019,.193)*pow(smoothstep(.3,.78,folds),2.);
                light+=vec3(.02,.204,.435)*band*veil;
                light+=vec3(.74,.137,.195)*pool;
                float streak=band*band*smoothstep(.43,.63,nebula);
                light+=vec3(1.07,.494,.173)*streak;
                float filament=.33*sin(arc*4.+11.*filaments+clock*.24)+.67*sin(arc*1.5+4.*folds);
                light+=vec3(.95,.267,.19)*pow(.5+.5*filament,8.)*band;
                float margin=smoothstep(.62,1.,abs(screen.x-.5)*2.);
                light*=1.-.59*margin;

                // The two moving atmospheres project onto the sky outside the
                // geometry. No light is drawn through a foreground world.
                float tide=abs(length(p-water.xy)-water.z);
                float dawn=abs(length(p-island.xy)-island.z*.914);
                vec3 mistColor=mix(vec3(.01,.482,.47),vec3(.053,.211,.47),smoothstep(-4.,6.,p.y-water.y));
                light+=mistColor*exp(-.851*tide)*.53;
                light+=vec3(1.01,.32,.079)*exp(-.92*dawn)*.36;

                // Stars cross the dark lanes at different apparent speeds.
                light+=stars(distant,4.78,1.42,.6)*(.217+.31*band);
                light+=stars(p+travel*2.13+pointer*.18,1.14,.92,.314)*.655;
                light+=stars(p+travel*5.16+pointer*.37+5.37,.341,.417,.548)*1.614;

                vec2 offset=(screen-sun)*extent;
                float radius=length(offset);
                light+=vec3(3.3,1.62,.5)*exp(-.891*radius)*.72;
                light+=vec3(3.4,2.48,1.64)*exp(-3.08*radius);
                light+=vec3(1.,.61,.343)*exp(-abs(offset.y)*18.-abs(offset.x)*.649)*1.116;
                light+=vec3(7.,4.3,3.2)*exp(-22.*dot(offset,offset));
                light+=.00052*(fract(dot(gl_FragCoord.xy,vec2(.75487766,.56984029)))-.5);
                gl_FragColor=vec4(light,1.);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
    const background = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    // Draw at far depth after opaque planets so their silhouettes reject
    // the expensive cloud samples. Transparent atmospheres blend last.
    background.renderOrder = 100;
    background.frustumCulled = false;

    function resize(camera: THREE.OrthographicCamera) {
        extent.set(camera.right - camera.left, camera.top - camera.bottom);
    }

    function update(time: number, pointer: THREE.Vector2, travel: number, worlds: readonly Landmark[]) {
        clock.value = time;
        route.value = travel;
        gaze.copy(pointer);
        for (const world of worlds) {
            const center = world.model.group.position;
            halos[world.id].set(center.x, center.y, world.radius);
        }

        // Keep the light between the planets. Project the offsets into UV
        // space only after accounting for very tall or very wide screens.
        const landscape = THREE.MathUtils.smoothstep(extent.x / extent.y, 0.48, 1.04);
        const x = THREE.MathUtils.lerp(-2.5, 2.12 - 4.76 * travel, landscape);
        const y = THREE.MathUtils.lerp(3.49 - 5.56 * travel, 2.52 - 3.93 * travel, landscape);
        sun.set(0.5 + x / extent.x, 0.5 + y / extent.y);
    }
    return { background, resize, update, sun };
}
