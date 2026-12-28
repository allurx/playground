/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { createShip } from "./ship.ts";

const { sin, cos } = Math;

// A banked pass between the two worlds, followed by a dive behind them.
// Evaluate the same frame for the hull and the wake, including at the orbit seam.
export function createFlight() {
    const group = new THREE.Group();
    const ship = createShip();
    const position = new THREE.Vector3();
    const heading = new THREE.Vector3();
    const attitude = new THREE.Euler(0, 0, 0, "ZYX");
    const rotation = new THREE.Quaternion();

    // Both engines sample the same flight curve as the hull. When the route
    // turns towards the camera the wake stays attached to its two nozzles.
    function orbit(angle: number, span: number, rise: number) {
        const s = sin(angle),
            c = cos(angle);
        const dx = span * c,
            dy = rise * c + 3.4 * s,
            dz = -14.5 * s;
        position.set(span * s, rise * s - 3.4 * c, 14.5 * c);
        heading.set(dx, dy, dz).normalize();
        attitude.set(0.86 - 0.31 * s, Math.atan2(-dz, Math.hypot(dx, dy)), Math.atan2(dy, dx));
        rotation.setFromEuler(attitude);
        return 0.739 + 0.102 * c;
    }

    const segments = 80;
    const positions = new THREE.BufferAttribute(new Float32Array((segments + 1) * 12), 3);
    positions.setUsage(THREE.DynamicDrawUsage);
    const uv = [],
        index = [];
    for (let i = 0; i <= segments; i++) {
        for (const side of [0, 1]) {
            uv.push(i / segments, -1, i / segments, 1);
            const j = i * 4 + side * 2;
            if (i) index.push(j - 4, j - 3, j, j, j - 3, j + 1);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", positions);
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const clock = new THREE.Uniform(0);
    const wake = new THREE.Mesh(
        geometry,
        new THREE.ShaderMaterial({
            uniforms: { clock },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            forceSinglePass: true,
            blending: THREE.AdditiveBlending,
            vertexShader: `
            varying vec2 trail;
            void main(){
                trail=uv;
                gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }`,
            fragmentShader: `
            uniform float clock;
            varying vec2 trail;
            void main(){
                float age=trail.x;
                float flow=age*61.-clock*4.7;
                float d=trail.y+age*(.077*sin(flow)+.041*sin(flow*2.41));
                float core=exp(-d*d*165.);
                float mist=exp(-d*d*6.3);
                float filament=exp(-d*d*32.)*(.7+.3*sin(flow));
                float fade=smoothstep(.0,.031,age)*(1.-smoothstep(.04,1.,age));
                vec3 light=mix(vec3(.024,.53,1.27),vec3(.44,.075,.94),smoothstep(.15,.83,age));
                light=light*(.23*mist+.56*filament)+vec3(.55,1.52,2.05)*core;
                gl_FragColor=vec4(light,fade);
                #include <colorspace_fragment>
            }`,
        })
    );
    wake.frustumCulled = false;
    group.add(ship.mesh, wake);
    const nozzle = new THREE.Vector3();
    const edge = new THREE.Vector3();
    const point = new THREE.Vector3();
    function update(time: number, width: number, height: number, travel: number) {
        const span = Math.min(14.5, width * 0.36);
        const rise = Math.min(13.2, height * 0.273);
        const angle = time * 0.14 + 0.261 - travel * 0.55;
        clock.value = time;
        const scale = orbit(angle, span, rise);
        ship.mesh.position.copy(position);
        ship.mesh.quaternion.copy(rotation);
        ship.mesh.scale.setScalar(scale);
        ship.update(time);

        // Reconstruct both nozzle paths rather than accumulating frames. A resize,
        // a pause or the first still frame all show an unbroken pair of streams.
        for (let i = 0; i <= segments; i++) {
            const age = i / segments;
            const size = orbit(angle - age * 1.15, span, rise);
            const width = (0.37 + 0.34 * age) / Math.hypot(heading.x, heading.y);
            edge.set(-heading.y, heading.x, 0).multiplyScalar(width);
            for (let j = 0; j < 2; j++) {
                nozzle
                    .set(-2.04, 0, j ? 0.68 : -0.68)
                    .multiplyScalar(size)
                    .applyQuaternion(rotation)
                    .add(position);
                point.copy(nozzle).sub(edge);
                positions.setXYZ(4 * i + 2 * j, point.x, point.y, point.z);
                point.copy(nozzle).add(edge);
                positions.setXYZ(4 * i + 2 * j + 1, point.x, point.y, point.z);
            }
        }
        positions.needsUpdate = true;
    }
    return { group, update };
}
