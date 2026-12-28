/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { sequence } from "./garden.ts";

const tau = Math.PI * 2;

// Each belt has its own depth and relief. The farthest ridges dissolve
// into the cloud deck while the nearest clusters show individual trees.
export function createHorizon() {
    const random = sequence(744973);
    const group = new THREE.Group();
    const clock = new THREE.Uniform(0);
    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { clock },
        vertexShader: `
            attribute vec3 tint;
            varying vec3 colour,land;
            varying float reach;
            void main(){
                vec3 n=normal;
                float sunlight=max(0.,dot(n,normalize(vec3(.72,.89,-.67))));
                float rim=.36+.34*n.y+1.12*sunlight;
                colour=tint*vec3(.39,.48,.69)+tint*rim*vec3(1.1,.96,.77);
                land=(modelMatrix*vec4(position,1.)).xyz;
                vec4 p=modelViewMatrix*vec4(position,1.);
                reach=length(p.xyz);
                gl_Position=projectionMatrix*p;
            }`,
        fragmentShader: `
            varying vec3 colour,land;
            varying float reach;
            uniform float clock;
            void main(){

                float grain=fract(1.e4*sin(dot(floor(land*6.),vec3(12.08,8.3,5.8))));
                float breeze=.5+.5*sin(.058*land.x-.032*land.z+.031*clock);
                float cirrus=.5+.5*cos(.37*land.y+.67*sin(.13*land.x-.18*clock)+clock*.072);
                float low=smoothstep(.078,.49,-normalize(land-cameraPosition).y);
                float air=smoothstep(97.,406.,reach);
                vec3 haze=mix(vec3(.064,.129,.214),vec3(.369,.431,.456),breeze*.36+low*.39);
                float rock=.82+.28*grain+.11*sin(land.y*7.+.26*land.x);
                vec3 cliff=mix(colour*rock,haze,.17+air*.75+cirrus*.065);
                float fog=(.91-.59*air)*(1.-.66*low)*(1.-.21*cirrus);
                gl_FragColor=vec4(cliff,fog);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });

    function belt(distance: number, count: number, level: number) {
        const vertices: number[] = [],
            indices: number[] = [],
            colors: number[] = [];
        const tint = new THREE.Color();
        function ledge(cx: number, y: number, cz: number, r: number, drop: number, sharpness: number) {
            const sides = 16;
            const phase = random() * tau;
            const depth = 0.46 + 0.81 * random();
            const rise = r * sharpness;
            const lean = (random() - 0.5) * r;
            const height = 0.65 + 0.66 * random();
            const treeCount = Math.min(38, Math.floor(r * 5.2));
            function layer(h: number, radius: number, offset: number, color: number, rough: number) {
                const start = vertices.length / 3;
                for (let i = 0; i < sides; i++) {
                    const a = (tau * i) / sides;
                    const edge = 1 + 0.19 * Math.sin(3 * a + phase) + 0.14 * Math.cos(a * 5 - phase);
                    const w = radius * r * edge * (0.86 + 0.29 * random());
                    const dx = w * Math.cos(a),
                        dz = w * Math.sin(a) * depth;
                    vertices.push(
                        cx + dx + lean * offset,
                        y + h * height + rough * r * (0.27 * random() + 0.13 * edge),
                        cz + dz
                    );
                    tint.setHex(color).multiplyScalar(0.74 + 0.44 * random());
                    colors.push(tint.r, tint.g, tint.b);
                    if (radius !== 0 || h < 0) {
                        const from = start + i,
                            to = start + ((i + 1) % sides);
                        indices.push(from - sides, to - sides, to, from - sides, to, from);
                    }
                }
            }
            layer(rise, 0, 0.33, 0x627761, 0);
            layer(0.68 * rise, 0.4, 0.24, 0x71804b, sharpness);
            layer(0.26 * rise, 0.73, 0.17, 0x405f34, 0.43);
            layer(0, 1, 0, 0x395634, 0.25);
            layer(-0.093 * drop, 0.98, 0, 0x576b48, 0.19);
            layer(-0.17 * drop, 0.88, 0, 0x645d5a, 0.12);
            layer(-0.19 * drop, 0.95, 0.12, 0x877568, 0.11);
            layer(-0.47 * drop, 0.74, 0.36, 0x716767, 0.84);
            layer(-0.61 * drop, 0.58, 0.41, 0x514e45, 0.19);
            layer(-0.67 * drop, 0.64, 0.46, 0x84745e, 0.21);
            layer(-0.79 * drop, 0.39, 0.75, 0x4d5261, 0.46);
            layer(-0.96 * drop, 0.21, 0.84, 0x454352, 0.28);
            layer(-drop, 0, 1, 0x36374d, 0);
            for (let i = 0; i < treeCount; i++) {
                const a = i * 2.4;
                const span = 0.33 + 0.55 * random();
                const x = cx + span * r * Math.cos(a),
                    z = cz + span * r * Math.sin(a) * depth;
                const top = y + height * rise * (1 - span);
                const h = r * (0.217 + 0.328 * random());
                const size = h * (0.13 + random() * 0.12);
                const b = vertices.length / 3;
                vertices.push(x, top + h, z);
                colors.push(0.19, 0.26, 0.09);
                for (let k = 0; k < 5; k++) {
                    vertices.push(
                        x + size * Math.cos((k * tau) / 5),
                        top - h * 0.27,
                        z + size * Math.sin((k * tau) / 5)
                    );
                    colors.push(0.016, 0.056, 0.038);
                    indices.push(b, b + 1 + ((k + 1) % 5), b + 1 + k);
                }
            }
        }
        for (let i = 0; i < count; i++) {
            const a = ((i + 0.13 + 0.36 * random()) * tau) / count;
            const d = distance * (0.91 + 0.15 * random());
            const y = level + (random() - 0.48) * distance * 0.166;
            const x = d * Math.cos(a),
                z = d * Math.sin(a);
            const size = (0.013 + 0.021 * random()) * distance;
            const peak = random();
            ledge(x, y, z, size, (0.76 + random() * 1.44) * size, peak * peak * 1.3);
            const spires = Math.floor(1 + random() * 6);
            for (let j = 0; j < spires; j++) {
                const t = a + 2.4 * j;
                const r = size * (0.54 + random() * 0.76);
                const w = size * (0.18 + 0.42 * random());
                ledge(
                    x + r * Math.cos(t),
                    y + (random() - 0.53) * size * 1.13,
                    z + r * Math.sin(t),
                    w,
                    (0.51 + 3.31 * random()) * w,
                    random() * 0.87
                );
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
        geometry.setAttribute("tint", new THREE.Float32BufferAttribute(colors, 3));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        const mesh = new THREE.Mesh(geometry, material);
        mesh.renderOrder = -distance;
        group.add(mesh);
    }
    belt(84, 19, -12);
    belt(136, 29, -23);
    belt(211, 43, -23);
    belt(371, 74, -42);
    belt(76, 17, -36);
    return { group, clock };
}
