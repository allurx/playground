/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";

// Recycle spray along short ballistic arcs. Distances and droplet diameters are
// in scene units, so a plume retains its scale on different pixel densities.
export function createSurf(roller: (angle: number, z: number) => number) {
    let seed = 24357;
    function random() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    }
    const origins: number[] = [];
    const launches: number[] = [];
    for (let i = 0; i < 3400; i++) {
        const plume = i % 2 === 0;
        const angle = i % 3 === 0 ? 0.57 + 0.36 * random() : 0.24 + random() * 0.91;
        const breaker = Math.pow(Math.cos(14.1 * angle + 0.63), 8) + 0.56 * Math.pow(Math.sin(27 * angle), 6);
        const burst = (0.14 + 0.63 * breaker) * Math.min(1, (angle - 0.24) * 11, (1.15 - angle) * 19);
        const z = 2.84 + random() * 1.49 - Math.max(0, angle - 0.83) * 4.3;
        const radius = Math.sqrt(100 - z * z) + roller(angle, z) + random() * 0.116;
        const diameter = plume ? 0.02 + 0.052 * random() : 0.11 + random() * 0.43;
        origins.push(-Math.cos(angle) * radius, Math.sin(angle) * radius, z, diameter);
        launches.push(
            random(),
            0.63 + random() * 0.85,
            burst * ((plume ? 0.28 : 0.016) + Math.pow(random(), 2) * (plume ? 1.5 : 0.44)),
            random() - 0.65
        );
    }
    const geometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geometry.setIndex(quad.index);
    geometry.setAttribute("position", quad.getAttribute("position"));
    geometry.setAttribute("origin", new THREE.InstancedBufferAttribute(new Float32Array(origins), 4));
    geometry.setAttribute("launch", new THREE.InstancedBufferAttribute(new Float32Array(launches), 4));
    const clock = new THREE.Uniform(0);
    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { clock },
        vertexShader: `
            attribute vec4 origin;
            attribute vec4 launch;
            uniform float clock;
            varying vec2 disc;
            varying float opacity;
            void main(){
                float age = fract(clock * launch.y + launch.x);
                float arc = 4.*age*(1.-age);
                vec3 p = origin.xyz + vec3(launch.w*age,arc*launch.z-.22*age,age*.43);
                p.x -= .47 * launch.z * arc;
                vec4 eye = modelViewMatrix * vec4(p,1.);
                eye.xy += position.xy*origin.w;
                gl_Position = projectionMatrix * eye;
                disc = 2.*position.xy;
                opacity = smoothstep(0.,.56,arc) * mix(.89,.14,smoothstep(.03,.2,origin.w));
            }
        `,
        fragmentShader: `
            varying vec2 disc;
            varying float opacity;
            void main(){
                float fade = pow(max(0.,1.-dot(disc,disc)),2.);
                gl_FragColor = vec4(1.,.997,.973,opacity*fade);
            }
        `,
    });
    const spray = new THREE.Mesh(geometry, material);
    spray.frustumCulled = false;
    // The foam is animated by the shader. Its base quad is not a click target.
    spray.raycast = () => undefined;
    return { spray, clock };
}
