/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import type { Batch } from "./highlands.ts";

const start = -0.78;
const end = 2.55;
const height = -2.92;
const iron = 0x232537;
const gold = 0xf6ab3a;
const red = 0xc93b20;
const granite = 0xad9270;
const trim = 0xe6ca9d;

function route(angle: number) {
    const x = 3.42 + 4.72 * Math.sin(angle);
    const z = -0.43 + 5.7 * Math.cos(angle);
    const yaw = Math.atan2(5.7 * Math.sin(angle), 4.72 * Math.cos(angle));
    return { x, z, yaw };
}

// A sequence of voussoirs forms a continuous intrados below the rail bed.
function span(b: Batch, a: number, d: number) {
    const from = route(a),
        to = route(a + d);
    const width = Math.hypot(to.x - from.x, to.z - from.z);
    const r = width * 0.391;
    const yaw = Math.atan2(from.z - to.z, to.x - from.x);
    b.local([(from.x + to.x) / 2, height, (from.z + to.z) / 2], yaw, () => {
        b.box(granite, 0, -0.165, 0, width + 0.045, 0.33, 0.85);
        for (let row = 0; row < 5; row++) {
            for (let i = 0; i < 11; i++) {
                const x = width * ((i + 0.5) / 11 - 0.5);
                const y = -0.19 - 0.16 * row;
                if (Math.hypot(x, y + 1.18) < r + 0.055) continue;
                b.box((i + row) % 3 === 0 ? 0xb0a389 : 0xbbaa93, x, y, 0.436, width / 11 - 0.007, 0.147, 0.05);
            }
        }
        for (let i = 0; i < 15; i++) {
            const t = (Math.PI * (i + 0.5)) / 15;
            b.box(
                i % 3 === 1 ? trim : 0xd7b78b,
                r * Math.cos(t),
                r * Math.sin(t) - 1.18,
                0.012,
                0.28,
                r * 0.239,
                0.94,
                t
            );
        }
        for (let i = 0; i < 16; i++) {
            const x = ((i + 0.5) / 16 - 0.5) * width;
            const h = Math.max(0.15, 1.01 - Math.sqrt(Math.max(0, r * r - x * x)));
            b.box(i % 4 === 0 ? 0xbda37f : granite, x, -0.14 - h * 0.5, 0, width / 16 + 0.005, h, 0.84);
        }
    });
    b.local([from.x, height, from.z], from.yaw, () => {
        b.put("wall", granite, [0, -1.25, 0], [width * 0.226, 2.05, 0.94]);
        for (let j = 0; j < 5; j++) b.box(j % 2 ? 0xb29a7d : 0x9d846d, 0, -1.09 - j * 0.27, 0, width * 0.23, 0.23, 1);
        b.box(trim, 0, -1.01, 0, width * 0.27, 0.107, 1.07);
    });
}

function portal(b: Batch, angle: number, direction: number) {
    const track = route(angle);
    b.local([track.x, height, track.z], track.yaw + (direction * Math.PI) / 2, () => {
        b.box(0x29221e, 0, 0.29, -0.31, 1.08, 0.69, 0.18);
        b.put("wheel", 0x29221e, [0, 0.65, -0.31], [0.54, 0.54, 0.18]);
        for (const s of [-1, 1]) {
            b.put("wall", granite, [s * 0.69, -0.55, 0], [0.35, 2.98, 0.59]);
            for (let i = 0; i < 4; i++) b.box(trim, s * 0.588, 0.1 + i * 0.2, 0.22, 0.21, 0.188, 0.13);
        }
        for (let i = 0; i < 13; i++) {
            const t = (Math.PI * (i + 0.5)) / 13;
            b.box(
                i % 3 === 0 ? 0xb4a083 : trim,
                0.62 * Math.cos(t),
                0.67 + 0.62 * Math.sin(t),
                0.035,
                0.27,
                0.172,
                0.48,
                t
            );
        }
        b.box(granite, 0, 1.384, -0.06, 1.81, 0.21, 0.62);
        b.box(trim, 0, 1.51, -0.06, 1.92, 0.078, 0.72);
        for (let i = 0; i < 66; i++) {
            const a = i * 2.39996;
            const x = Math.cos(a) * 0.85;
            const z = -1.42 + 0.36 * Math.sin(a);
            const y = 1.18 - i * 0.061;
            b.put("leaf", i % 3 ? 0x887960 : 0x6e6758, [x, y, z], [0.53, 0.76, 0.63], i, a, 0.25);
            b.put("leaf", 0x678629, [x * 1.43, y - 0.04, z + 0.28], [0.25, 0.29, 0.27], a, i);
        }
        for (let i = 0; i < 17; i++) {
            const x = Math.sin(i * 3.52) * 0.97;
            const z = -0.23 - Math.abs(Math.cos(i * 1.67));
            const y = 1.34 + 0.18 * Math.sin(i * 1.8);
            b.put("leaf", i % 3 === 1 ? 0x638028 : 0x7a992f, [x, y, z], [0.35, 0.32, 0.31], i * 0.31, i * 0.52);
            for (let j = 0; j < 8; j++) {
                const px = x + 0.23 * Math.cos(j * 1.73);
                const py = y + 0.22 + 0.13 * Math.sin(j * 3.89);
                b.put("tuft", j % 2 ? 0x36571e : 0x70922d, [px, py, z + 0.16], [0.108, 0.146, 0.09], i, j, i * 0.3);
                if (j % 3 === 0)
                    b.put("leaf", j % 2 ? 0xec977a : 0xf8e58b, [px, py + 0.08, z + 0.21], [0.07, 0.07, 0.07]);
            }
        }
    });
}

function carriage(b: Batch, engine: boolean) {
    const w = engine ? 1.45 : 1.04;
    b.box(iron, 0, 0.29, 0, w, 0.16, 0.55);
    b.box(red, 0, 0.37, 0, w + 0.04, 0.058, 0.59);
    for (const side of [-1, 1]) {
        for (const sign of [-1, 1]) {
            const x = sign * w * 0.317,
                z = side * 0.271;
            b.put("wheel", iron, [x, 0.19, z], [0.162, 0.162, 0.094]);
            b.put("wheel", gold, [x, 0.19, z + side * 0.054], [0.087, 0.087, 0.014]);
            b.put("wheel", iron, [x, 0.19, z + side * 0.065], [0.045, 0.045, 0.012]);
        }
        b.box(0x997d57, 0, 0.141, side * 0.349, w * 0.64, 0.034, 0.022);
    }
    const offset = engine ? 0.411 : 0,
        cabin = engine ? 0.52 : 0.98;
    b.box(red, offset, 0.62, 0, cabin, 0.48, 0.55);
    b.box(gold, offset, 0.516, 0, cabin + 0.028, 0.032, 0.574);
    b.box(iron, offset, 0.93, 0, cabin + 0.12, 0.113, 0.66);
    for (const side of [-1, 1]) {
        for (let i = 0; i < (engine ? 1 : 3); i++) {
            const x = offset + (engine ? 0 : (i - 1) * 0.29);
            b.box(trim, x, 0.695, 0.279 * side, 0.24, 0.25, 0.025);
            b.box(0x594332, x, 0.69, 0.296 * side, 0.189, 0.19, 0.018);
            b.box(0xffaf39, x - 0.017, 0.68, 0.309 * side, 0.123, 0.155, 0.015);
        }
    }
    if (!engine) return;
    b.put("tower", iron, [-0.28, 0.564, 0], [0.239, 0.916, 0.239], 0, 0, Math.PI / 2);
    for (const x of [-0.724, -0.29, 0.123])
        b.put("tower", gold, [x, 0.564, 0], [0.251, 0.036, 0.251], 0, 0, Math.PI / 2);
    b.put("tower", iron, [-0.49, 0.92, 0], [0.092, 0.412, 0.092]);
    b.put("tower", gold, [-0.49, 1.126, 0], [0.117, 0.063, 0.117]);
    b.put("tower", iron, [-0.74, 0.56, 0], [0.205, 0.049, 0.205], 0, 0, Math.PI / 2);
    b.put("leaf", gold, [-0.79, 0.557, 0], [0.09, 0.094, 0.094]);
}

export function createRailway(parent: THREE.Group, b: Batch, build: (group: THREE.Group) => Batch) {
    const centre = parent.position.clone().applyQuaternion(parent.quaternion.clone().invert());
    const step = (end - start) / 8;
    for (let i = 0; i < 8; i++) span(b, start + i * step, step);

    for (let i = 0; i <= 104; i++) {
        const a = start + ((end - start) * i) / 104;
        const { x, z, yaw } = route(a);
        b.local([x, height, z], yaw, () => {
            b.box(0xe1c6a4, 0, -0.046, 0, 0.19, 0.11, 1.02);
            b.box(0x684129, 0, 0.039, 0, 0.078, 0.055, 0.75);
            for (const s of [-1, 1]) b.box(0x463830, 0, 0.094, s * 0.228, 0.19, 0.048, 0.047);
        });
        // Carry each span back to the ocean sphere, leaving the spillway clear.
        const river = a > -0.335 && a < 0.135;
        const coast = new THREE.Vector3(x, height - 2.45, z);
        // Continue the headland behind the bridge, leaving the arches and the train unobstructed.
        const back = new THREE.Vector3(x - 1.64 * Math.sin(yaw), height - 1.52, z - 1.56 * Math.cos(yaw));
        if (i % 2 === 0 && !river) {
            b.put("leaf", 0x746c60, back.toArray(), [0.95, 1.53, 0.94], 0.18, i, 0.12);
            b.put("leaf", 0x5d7929, [back.x, height - 0.36, back.z], [0.94, 1, 0.79], 0.14, i);
        }

        const seabed = coast
            .clone()
            .multiply(parent.scale)
            .add(centre)
            .setLength(9.65)
            .sub(centre)
            .divide(parent.scale);
        for (let j = 0; j < 8; j++) {
            const r = 0.48 + 0.17 * Math.sin(i * 9.5 + j * 3.18);
            const p = coast.clone().lerp(seabed, j / 7);
            p.z -= river ? 0.89 : 0.12;
            p.y += 0.24 * Math.sin(i * 8.1 + j);
            b.put(
                "leaf",
                j === 0 && !river && i % 4 === 0 ? 0x637c2c : i % 3 === 0 ? 0x898276 : 0x716958,
                p.toArray(),
                [r, r * 1.22, r],
                i * 0.73,
                j * 1.34,
                1.7 * i
            );
        }
        if (!river) {
            for (let j = 0; j < 7; j++) {
                const r = 0.101 + 0.127 * Math.sin(i * 2.37 + j * 4.31) ** 2;
                const x1 = x + Math.sin(yaw) * 0.51 + 0.27 * Math.sin(i * 3 + j);
                const y = height - 1.89 + 0.41 * Math.sin(i * 0.62) + 0.23 * Math.sin(j * 3.8);
                const z1 = z + Math.cos(yaw) * 0.57 + 0.19 * Math.cos(7 * j + i);
                b.put("leaf", j % 2 ? 0x637e23 : 0x38642b, [x1, y, z1], [r, r * 0.82, r], j, i * 0.13);
                if (i % 7 < 3)
                    b.put(
                        "tuft",
                        i % 5 ? 0xffacbf : 0xffdd64,
                        [x1 + 0.05, y + r * 0.74, z1 + 0.11],
                        [0.067, 0.071, 0.065],
                        i,
                        j
                    );
            }
        }
    }

    for (let i = 0; i < 48; i++) {
        const t = i / 47;
        const x = 0.1 + 0.52 * Math.cos(i * 2.4);
        const y = height - 0.39 - t * 1.7;
        const z = 3.81 + 0.91 * t + 0.31 * Math.sin(i * 1.73);
        b.put("leaf", i % 3 ? 0x968575 : 0x66624d, [x, y, z], [0.48, 0.57, 0.46], i, t);
    }
    portal(b, start, 1);
    portal(b, end, -1);
    for (let i = 0; i < 66; i++) {
        const t = i / 65;
        const y = height - 2.28 + 3.86 * t;
        const x = 5.68 + 0.58 * Math.sin(i * 3.58);
        const z = -5.42 + 0.62 * Math.cos(i * 2.47);
        b.put("leaf", t > 0.85 ? 0x54712b : 0x8a7968, [x, y, z], [0.71, 0.87, 0.86], i, t);
    }
    const train = [true, false, false].map((engine) => {
        const group = new THREE.Group();
        parent.add(group);
        const car = build(group);
        carriage(car, engine);
        car.finish();
        return group;
    });
    const steam = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(1, 1),
        new THREE.MeshStandardMaterial({
            color: 0xfff8f0,
            transparent: true,
            opacity: 0.48,
            depthWrite: false,
            roughness: 1,
        }),
        32
    );
    steam.frustumCulled = false;
    parent.add(steam);
    const puff = new THREE.Object3D();

    return (time: number) => {
        const phase = end + 0.22 - ((time * 0.19 + end + 0.29) % (end - start + 1.03));
        for (const [index, car] of train.entries()) {
            const angle = phase + (index === 0 ? 0 : index === 1 ? 0.276 : 0.509);
            const track = route(angle);
            car.position.set(track.x, height + 0.123, track.z);
            car.rotation.y = track.yaw;
            car.visible = angle >= start - 0.151 && angle <= end + 0.156;
        }
        for (let i = 0; i < steam.count; i++) {
            const age = (i / steam.count + time * 0.64) % 1;
            const angle = phase - 0.098 + age * 0.297;
            const p = route(angle);
            const r = angle >= start && angle <= end ? 0.31 * Math.sin(age * Math.PI) ** 0.65 : 0;
            puff.position.set(
                p.x + 1.18 * age + 0.105 * Math.sin(17 * i),
                height + 1.27 + 1.06 * Math.sqrt(age) + 0.133 * Math.cos(i * 6.9),
                p.z + 0.19 * Math.sin(i * 7)
            );
            puff.scale.set(r, r * 0.79, r);
            puff.updateMatrix();
            steam.setMatrixAt(i, puff.matrix);
        }
        steam.instanceMatrix.needsUpdate = true;
    };
}
