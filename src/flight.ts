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

// The rays travel in a loose school above the ocean.
// Lay each swept fin out from the spine so its tip lags behind the body.
function glider(clock: THREE.Uniform<number>) {
    const wing = new THREE.PlaneGeometry(1, 1, 21, 54);
    const p = wing.getAttribute("position"),
        uv = wing.getAttribute("uv");
    for (let i = 0; i < p.count; i++) {
        const x = uv.getX(i);
        const span = uv.getY(i) * 2 - 1;
        const d = Math.abs(span);
        const front = 0.67 - 1.49 * d ** 1.84;
        const width = (1.25 - 0.32 * Math.sin(d * Math.PI)) * (1 - d ** 1.25);
        const chord = front - (1 - x) * width;
        const camber = (0.19 * Math.sin(x * Math.PI) + 0.066) * (1 - d);
        p.setXYZ(i, chord, camber, 1.35 * span);
    }
    return new THREE.Mesh(
        wing,
        new THREE.ShaderMaterial({
            uniforms: { clock },
            side: THREE.DoubleSide,
            vertexShader: `
        uniform float clock;
        centroid varying vec2 st;
        void main(){
            st=uv;
            vec3 p=position;
            float d=abs(p.z);
            float beat=sin(clock*2.2-d*1.73+uv.x*.7*(1.-d/1.35));
            p.y+=d*(.095+.37*beat);
            p.x+=.12*d*sin(clock*2.2-d*1.73);
            gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        }`,
            fragmentShader: `
        centroid varying vec2 st;
        uniform float clock;
        void main(){
            float d=abs(st.y*2.-1.);
            float margin=max(0.,min(1.-st.x,min(st.x,1.-d)));
            float ribs=pow(.5+.5*sin(52.*d+3.2*st.x+clock*.49),8.);
            float vein=exp(-abs(st.x-.7+.19*sin(3.6*d))*34.);
            vec3 c=mix(vec3(.69,.043,.019),vec3(1.7,.671,.046),.49*st.x+.38*ribs);
            c+=vec3(1.36,.83,.36)*(exp(-46.*margin)+.71*vein+.14*ribs);
            gl_FragColor=vec4(c,1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
        }`,
        })
    );
}

export function createFlyingFish() {
    const group = new THREE.Group();
    const silk = new THREE.MeshStandardMaterial({ color: 0xff9406, emissive: 0xff7513, emissiveIntensity: 0.72 });
    const flame = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.54, 0.489) });
    const school = [
        [-3.5, 2.23, 0.83],
        [-0.1, 0.44, 1.14],
        [3.2, -2.01, 1.54],
    ] as const;
    const rays = school.map(([x, y, scale], i) => {
        const clock = new THREE.Uniform(i * 1.41);
        const wing = glider(clock);
        const spine = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), silk);
        spine.scale.set(0.69, 0.148, 0.174);
        spine.position.y = 0.146;
        wing.add(spine);
        for (const side of [-1, 1]) {
            const stripe = new THREE.CatmullRomCurve3([
                new THREE.Vector3(-0.38, 0.151, side * 0.061),
                new THREE.Vector3(-0.91, 0.124, side * 0.085),
                new THREE.Vector3(-1.48, 0.19, side * 0.126),
                new THREE.Vector3(-1.79, 0.247, side * 0.206),
            ]);
            const tail = new THREE.Mesh(new THREE.TubeGeometry(stripe, 18, 0.019, 6), flame);
            const eye = new THREE.Mesh(new THREE.SphereGeometry(0.043, 12, 6), flame);
            eye.position.set(0.491, 0.222, side * 0.114);
            wing.add(tail, eye);
        }
        group.add(wing);
        return (time: number) => {
            const t = time + i * 1.41;
            clock.value = t;
            const px = x + 0.47 * Math.sin(0.58 * t),
                py = y + 0.193 * Math.sin(0.94 * t);
            const z = Math.sqrt(100 - px * px - py * py) + 0.96 + 0.22 * Math.cos(t * 1.23);
            wing.position.set(px, py, z);
            wing.scale.setScalar(scale);
            wing.rotation.set(
                0.664 + 0.14 * Math.sin(0.9 * t),
                -0.221 + 0.09 * Math.cos(0.61 * t),
                0.24 + 0.14 * Math.cos(t),
                "ZXY"
            );
        };
    });
    return {
        group,
        update(time: number) {
            for (const ray of rays) ray(time);
        },
    };
}
