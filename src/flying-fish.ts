/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";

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
