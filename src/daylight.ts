/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { createLighting } from "../shared/lighting.ts";
import { createDroplets } from "./sky.ts";
import { createWake } from "./wake.ts";

export function createDaylight(renderer: THREE.WebGLRenderer, camera: THREE.OrthographicCamera) {
    const sun = new THREE.Uniform(new THREE.Vector2());
    const travel = new THREE.Uniform(0);
    const wake = createWake();
    const size = new THREE.Vector2();
    const lighting = createLighting(renderer, camera, {
        uniforms: { sun, travel, ...wake.uniforms },
        declarations: `uniform vec2 sun; uniform float travel; ${wake.declarations}`,
        fragment: `
                base=refractWake(screen,base);
                vec2 light=(screen-sun)*span;
                float halo=exp(-length(light)*1.07);
                base+=vec3(1.05,.68,.32)*halo;
                // A curved wavefront crosses the lens at sea level. On the climb,
                // the same zoom scatters sunlight from the edges towards the clock.
                float t=abs(travel);
                if(t>0.){
                    float speed=sin(t*3.14159);
                    vec2 radial=screen-.5;
                    vec2 scaled=radial*span/min(span.x,span.y);
                    float r=length(scaled);
                    float ring=r-(.91*t-.065);
                    float boundary=exp(-ring*ring*200.);
                    float bend=travel<0.?boundary*.14:-.024*r;
                    vec3 streak=vec3(0.);
                    for(int i=0;i<10;i++){
                        float shift=bend-.14*r*float(i)/9.;
                        streak+=texture2D(colorMap,screen+radial*shift*speed).rgb;
                    }
                    base=mix(base,streak*.1,speed*smoothstep(.015,.47,r));
                    if(travel<0.){
                        base+=speed*(vec3(.35,.89,1.)*boundary*.52+vec3(.02,.31,.32)*smoothstep(.05,.4,ring));
                    }else{
                        base+=speed*vec3(1.,.76,.52)*pow(r,1.4)*1.3;
                    }
                }
`,
    });
    if (!lighting) return null;
    const drops = createDroplets(lighting.image);
    lighting.pass.add(drops.mesh);
    const render = (scene: THREE.Scene, light: THREE.Vector2, time: number, progress: number) => {
        renderer.getSize(size);
        wake.update(size.x, size.y);
        sun.value.copy(light);
        travel.value = progress;
        drops.clock.value = time;
        drops.mesh.visible = progress === 0;
        lighting.render(scene);
    };
    return { render, wake };
}
