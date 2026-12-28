/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { createParts } from "./parts.ts";

const { sin, cos, PI } = Math;

// Six recurved sepals shelter each seed. Keep the stems attached to the
// branch roots as the suspended fruit swings in the breeze.
export function createPods(group: THREE.Group, roots: THREE.Vector3[]) {
    const stem = createParts();
    const shell = createParts();
    stem.drum(0xb7893f, 0.014, 1.61, 0.008, 7).translate(0, -0.805, 0);
    stem.drum(0x7c6c2b, 0.129, 0.14, 0.06, 9).translate(0, -1.603, 0);
    for (let i = 0; i < 6; i++) {
        const a = (PI * i) / 3;
        const arc = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0, -1.54, 0),
            new THREE.Vector3(0.19, -1.83, 0),
            new THREE.Vector3(0.181, -2.06, 0.035),
            new THREE.Vector3(0.072, -2.27, 0.044),
        ]);
        stem.paint(new THREE.TubeGeometry(arc, 13, 0.017, 5).rotateY(a), 0xb65634);
        shell.paint(
            new THREE.SphereGeometry(1, 12, 6)
                .scale(0.073, 0.17, 0.105)
                .rotateZ(0.62)
                .translate(0.15, -1.68, 0)
                .rotateY(a),
            0xff6d46
        );
    }
    for (let i = 0; i < 3; i++) {
        stem.paint(new THREE.SphereGeometry(0.045, 8, 5).translate(0, -1.16 - 0.134 * i, 0), 0xd38827);
        shell.paint(new THREE.SphereGeometry(0.037 - i * 0.007, 8, 5).translate(0, -2.42 - 0.135 * i, 0), 0xffd59c);
    }
    shell.paint(new THREE.SphereGeometry(1, 14, 10).scale(0.177, 0.296, 0.177).translate(0, -1.94, 0), 0xffcd59);
    const a = stem.assemble(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.64 }));
    const b = shell.assemble(new THREE.MeshBasicMaterial({ vertexColors: true }));
    const shafts = new THREE.InstancedMesh(a.geometry, a.material, roots.length);
    const fruit = new THREE.InstancedMesh(b.geometry, b.material, roots.length);
    shafts.frustumCulled = fruit.frustumCulled = false;
    group.add(shafts, fruit);
    const item = new THREE.Object3D();
    const lamp = new THREE.PointLight(0xff9c4d, 1.5, 5.8);
    lamp.position.set(-4.72, 5, 1.9);
    group.add(lamp);
    return (time: number) => {
        for (const [i, root] of roots.entries()) {
            item.position.copy(root);
            item.rotation.set(
                0.096 * cos(i * 1.7 + time),
                0.34 * sin(0.49 * time + i),
                0.114 * sin(0.83 * time + 0.66 * i)
            );
            item.scale.setScalar(0.79 + 0.21 * sin(i * 7.96));
            item.updateMatrix();
            shafts.setMatrixAt(i, item.matrix);
            fruit.setMatrixAt(i, item.matrix);
        }
        b.material.color.setScalar(2.16 + 0.72 * sin(time * 1.43));
        lamp.intensity = 1.64 + 0.41 * sin(time * 1.43);
        shafts.instanceMatrix.needsUpdate = fruit.instanceMatrix.needsUpdate = true;
    };
}

// A countercurrent climbs around the falling water, returning beads
// to the upper spring without interrupting the two curtains of foam.
export function createUpdraft(group: THREE.Group) {
    const path = new THREE.CatmullRomCurve3(
        Array.from({ length: 69 }, (_, i) => {
            const t = i / 68;
            const a = 1.32 + PI * 3.41 * t;
            const r = 1.12 + 1.07 * sin(t * PI);
            return new THREE.Vector3(cos(a) * r, -5.18 + 9.42 * t, 5.93 - 2.65 * t + sin(a) * r);
        })
    );
    const clock = new THREE.Uniform(0);
    const river = new THREE.Mesh(
        new THREE.TubeGeometry(path, 184, 0.081, 10),
        new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            uniforms: { clock },
            vertexShader: `
            varying vec2 p;
            varying vec3 n;
            void main(){
                n=normalMatrix*normal;
                p=uv;
                gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }`,
            fragmentShader: `
            uniform float clock;
            varying vec2 p;
            varying vec3 n;
            void main(){
                float tide=p.x-clock*.123;
                float ripple=sin(192.*tide+4.*sin(72.*tide));
                float thread=sin(12.566*p.y+184.*tide+.43*ripple);
                float rim=1.-max(normalize(n).z,0.);
                float foam=smoothstep(.28,.98,thread+.29*ripple);
                vec3 tint=mix(vec3(.019,.294,.47),vec3(.41,1.41,1.78),rim*.91+foam*.61);
                float cover=smoothstep(.0,.074,p.x)*(1.-smoothstep(.91,1.,p.x));
                gl_FragColor=vec4(tint,(.36+.23*rim+.42*foam)*cover);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
        })
    );
    const pearls = new THREE.InstancedMesh(
        new THREE.SphereGeometry(1, 16, 10),
        new THREE.MeshStandardMaterial({
            color: 0x51ddec,
            emissive: 0x076b8d,
            roughness: 0.14,
            metalness: 0.37,
        }),
        81
    );
    pearls.frustumCulled = false;
    const flecks = new THREE.InstancedMesh(
        new THREE.SphereGeometry(1, 8, 5),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 3.1, 3.4) }),
        81
    );
    flecks.frustumCulled = false;
    group.add(river, pearls, flecks);
    const drop = new THREE.Object3D();
    return (time: number) => {
        clock.value = time;
        for (let i = 0; i < pearls.count; i++) {
            const t = (i / pearls.count + time * 0.123) % 1;
            path.getPoint(t, drop.position);
            const spread = i % 8 === 0 ? 0 : 0.18 + 0.12 * sin(i * 13);
            const phase = 2.4 * i + time * 3.28;
            drop.position.x += spread * sin(phase);
            drop.position.z += spread * cos(phase);
            const size = (i % 8 === 0 ? 0.165 : 0.034 + 0.016 * sin(i * 7)) * sin(PI * t) ** 0.33;
            drop.scale.setScalar(size);
            drop.updateMatrix();
            pearls.setMatrixAt(i, drop.matrix);
            drop.position.addScalar(size * 0.58);
            drop.scale.setScalar(size * 0.21);
            drop.updateMatrix();
            flecks.setMatrixAt(i, drop.matrix);
        }
        pearls.instanceMatrix.needsUpdate = flecks.instanceMatrix.needsUpdate = true;
    };
}
