/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type Point = [number, number, number];

function fishingBoat() {
    const parts: THREE.BufferGeometry[] = [];
    const cream = 0xffefcc;
    const wood = 0xa25222;
    const red = 0xdf3e1e;
    const brass = 0xf6a937;
    const ocean = 0x154960;
    const rope = 0x44392b;
    const v = (point: Point) => new THREE.Vector3(...point);
    function add(shape: THREE.BufferGeometry, color: number) {
        const geometry = shape.index ? shape.toNonIndexed() : shape;
        geometry.deleteAttribute("uv");
        if (!geometry.hasAttribute("normal")) geometry.computeVertexNormals();
        const tint = new THREE.Color(color);
        const attribute = new THREE.BufferAttribute(new Float32Array(geometry.getAttribute("position").count * 3), 3);
        for (let i = 0; i < attribute.count; i++) attribute.setXYZ(i, tint.r, tint.g, tint.b);
        geometry.setAttribute("color", attribute);
        parts.push(geometry);
    }
    function box(color: number, center: Point, size: Point) {
        add(new THREE.BoxGeometry(...size).translate(...center), color);
    }
    function rod(color: number, a: Point, b: Point, radius: number) {
        const span = v(b).sub(v(a));
        const middle = span.clone().multiplyScalar(0.5).add(v(a));
        const rod = new THREE.CylinderGeometry(radius, radius, span.length(), 7);
        rod.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.normalize()));
        add(rod.translate(middle.x, middle.y, middle.z), color);
    }

    // Each waterline tapers at the bow and climbs towards the stem.
    function rail(t: number, side: number, h: number): Point {
        const scale = 1 + h * 0.35;
        return [
            (t * 2.86 - 1.38) * scale,
            0.2 + h + Math.pow(t, 4) * 0.225 + 0.055 * (1 - t),
            side * 0.48 * (1 - t * t * t) * (0.72 + 0.28 * Math.sin(t * Math.PI)) * scale,
        ];
    }
    for (const side of [-1, 1]) {
        function strake(color: number, low: number, high: number, deck = false) {
            const points: number[] = [];
            for (let i = 0; i < 16; i++) {
                const a = rail(i / 16, side, low);
                const b = rail((i + 1) / 16, side, low);
                const c = rail(i / 16, deck ? 0 : side, high);
                const d = rail((i + 1) / 16, deck ? 0 : side, high);
                points.push(...a, ...b, ...c, ...c, ...b, ...d);
            }
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
            add(geometry, color);
        }
        strake(ocean, -0.57, -0.38);
        strake(0xb22e19, -0.38, -0.24);
        strake(0xd8452b, -0.24, -0.058);
        strake(cream, -0.058, 0.015);
        strake(wood, 0.015, 0.05);
        strake(0xd19250, 0.05, 0.05, true);
        for (const t of [0.69, 0.78, 0.87]) {
            const [x, y, z] = rail(t, side, -0.17);
            rod(cream, [x, y, z], [x, y, z + side * 0.018], 0.043);
            rod(ocean, [x, y, z], [x, y, z + side * 0.025], 0.027);
        }
        // The deck rail follows the curve of the gunwale at the bow.
        let last: Point | undefined;
        for (const t of [0.6, 0.7, 0.8, 0.9, 0.995]) {
            const base = rail(t, side, 0.047);
            const tip: Point = [base[0], base[1] + 0.137, base[2]];
            rod(cream, base, tip, 0.01);
            if (last) rod(brass, last, tip, 0.013);
            last = tip;
        }
    }
    box(red, [-1.3, 0.09, 0], [0.08, 0.31, 0.63]);
    box(cream, [-0.25, 0.52, 0], [0.95, 0.59, 0.66]);
    box(wood, [-0.25, 0.8, 0], [1.1, 0.06, 0.79]);
    box(red, [-0.25, 0.85, 0], [1.03, 0.044, 0.7]);
    for (const x of [-0.55, -0.25, 0.05]) {
        box(ocean, [x, 0.63, 0], [0.22, 0.242, 0.68]);
        box(0x63aac6, [x - 0.077, 0.66, 0], [0.027, 0.14, 0.686]);
    }
    for (const z of [-0.147, 0.147]) box(ocean, [0.23, 0.63, z], [0.025, 0.24, 0.22]);
    add(new THREE.TorusGeometry(0.1, 0.034, 5, 15).translate(-0.38, 0.367, 0.36), 0xff5617);
    for (const side of [-1, 1]) {
        box(cream, [-0.38 + side * 0.098, 0.367, 0.366], [0.065, 0.048, 0.064]);
        box(cream, [-0.38, 0.367 + side * 0.098, 0.366], [0.048, 0.065, 0.064]);
    }
    for (const z of [-0.17, 0.17]) {
        box(wood, [-1.08, 0.349, z], [0.41, 0.135, 0.282]);
        box(0xe2a754, [-1.08, 0.42, z], [0.409, 0.045, 0.287]);
    }
    box(brass, [0.6, 0.353, 0], [0.38, 0.125, 0.24]);
    rod(rope, [0.6, 0.36, -0.16], [0.6, 0.36, 0.16], 0.068);
    rod(cream, [-0.55, 0.83, 0], [-0.55, 1.09, 0], 0.084);
    rod(red, [-0.55, 1.04, 0], [-0.55, 1.13, 0], 0.098);
    rod(wood, [0.17, 0.85, 0], [0.17, 2.12, 0], 0.023);
    rod(brass, [0.17, 2.08, 0], [0.17, 2.17, 0], 0.035);
    rod(wood, [-1.01, 0.29, 0], [-1.01, 2.05, 0], 0.018);
    rod(wood, [-0.04, 1.92, 0], [0.385, 1.92, 0], 0.021);
    rod(brass, [0.17, 1.73, 0], [0.17, 1.81, 0], 0.039);
    rod(rope, [-1.01, 2, 0], [-0.47, 1.897, 0], 0.011);
    rod(rope, [-0.47, 1.897, 0], [0.17, 1.95, 0], 0.011);
    rod(rope, [-1.01, 1.99, 0], [-1.31, 0.31, 0.23], 0.009);
    rod(rope, [-1.01, 2, 0], [-0.32, 0.86, 0], 0.01);
    rod(rope, [0.17, 1.95, 0], [1.38, 0.47, 0], 0.011);
    rod(rope, [0.17, 1.95, 0], [0.58, 0.41, 0.29], 0.008);
    const pennant = new THREE.BufferGeometry();
    pennant.setAttribute(
        "position",
        new THREE.Float32BufferAttribute([-1.01, 2.05, 0, -1.01, 1.8, 0, -0.56, 1.94, 0.08], 3)
    );
    add(pennant, 0xff6d0b);

    const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.67 });
    const boat = new THREE.Mesh(mergeGeometries(parts), material);
    boat.castShadow = true;
    boat.receiveShadow = true;
    return boat;
}

// Recycle spray along short ballistic arcs. Distances and droplet diameters are
// in scene units, so a plume retains its scale on different pixel densities.
function breakingWave(roller: (angle: number, z: number) => number) {
    let seed = 24357;
    function random() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    }
    const origins: number[] = [];
    const launches: number[] = [];
    for (let i = 0; i < 3920; i++) {
        const plume = i % 2 === 0;
        const bow = i >= 3400;
        const angle = bow ? 0.819 + 0.072 * random() : i % 3 === 0 ? 0.57 + 0.36 * random() : 0.24 + random() * 0.91;
        const breaker = Math.pow(Math.cos(14.1 * angle + 0.63), 8) + 0.56 * Math.pow(Math.sin(27 * angle), 6);
        const burst = (0.14 + 0.63 * breaker) * Math.min(1, (angle - 0.24) * 11, (1.15 - angle) * 19);
        const z = bow ? 4.28 + 0.22 * random() : 2.84 + random() * 1.49 - Math.max(0, angle - 0.83) * 4.3;
        const radius = Math.sqrt(100 - z * z) + roller(angle, z) + random() * 0.116;
        const diameter = plume ? 0.02 + 0.052 * random() : 0.11 + random() * 0.43;
        origins.push(-Math.cos(angle) * radius, Math.sin(angle) * radius, z, diameter);
        launches.push(
            random(),
            0.63 + random() * 0.85,
            (bow ? 0.58 : burst) * ((plume ? 0.28 : 0.016) + Math.pow(random(), 2) * (plume ? 1.5 : 0.44)),
            random() + (bow ? 0.19 : -0.65)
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

export function createSurf(roller: (angle: number, z: number) => number) {
    const group = new THREE.Group();
    const boat = fishingBoat();
    const { spray, clock } = breakingWave(roller);
    group.add(boat, spray);
    function update(time: number) {
        boat.position.set(-7.45, 6.54 + 0.051 * Math.sin(time * 1.48), 4.03);
        boat.rotation.set(0.16, -0.231, 0.352 + 0.034 * Math.sin(time * 1.48 + 0.87), "ZXY");
        clock.value = time;
    }
    update(0);
    return { group, update };
}
