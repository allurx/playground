/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { createPods, createUpdraft } from "./currents.ts";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { batch, createBark, createLeafCluster, createLeafMaterial, sequence } from "./garden.ts";
import { createPond, createSpray, createStream } from "./terrain.ts";
import { grain, type SceneSurfaces } from "./surfaces.ts";

const { sin, cos, PI } = Math;
const tau = PI * 2;
type Point = [number, number, number];

// The caps stay level at the waterline. Beneath them, strata step back
// into narrow roots with vertical seams that run through several ledges.
function crag(x: number, y: number, z: number, rx: number, rz: number, depth: number, phase: number) {
    const sides = 52;
    const positions: number[] = [],
        shades: number[] = [],
        uv: number[] = [],
        indices: number[] = [];
    const tint = new THREE.Color();
    const mossColor = new THREE.Color(0x647738);
    function ring(radius: number, level: number, shade: number, moss: number) {
        const row = positions.length / 3;
        for (let i = 0; i <= sides; i++) {
            const a = (tau * i) / sides;
            const fracture = sin(5 * a + phase) * 0.085 + cos(8 * a + phase) * 0.069 + sin(13 * a + phase) * 0.046;
            const taper = 0.48 + 0.52 * Math.abs(cos(2.5 * a + phase));
            const uneven = Math.min(1, level * 5);
            const step = cos(3 * a + phase + 11 * level);
            const r = radius * (1 + fracture + 0.025 * step + 0.043 * uneven * cos(21 * a - phase + level));
            const px = rx * (r * cos(a) + 0.14 * level * sin(phase)),
                pz = rz * (r * sin(a) + 0.18 * level * cos(phase));
            const py = -depth * level * (1 + radius * 0.12 * step + radius * fracture);
            positions.push(x + px, y + py, z + pz);
            uv.push(px * 0.35 + py * 0.15, pz * 0.34 + py * 0.33);
            tint.setHex(shade)
                .lerp(mossColor, moss * taper)
                .multiplyScalar(0.89 + 0.13 * step + 0.12 * taper);
            shades.push(tint.r, tint.g, tint.b);
            if (row > 0 && i > 0) {
                const b = row + i,
                    top = b - sides - 1;
                indices.push(top - 1, top, b, top - 1, b, b - 1);
            }
        }
    }
    ring(0, 0, 0x95a751, 0);
    ring(0.62, 0, 0x9eb24c, 0.2);
    ring(0.96, 0, 0x88a23f, 0.32);
    ring(1, 0.023, 0x759439, 0.49);
    ring(1, 0.062, 0x5f782c, 0.53);
    const start = indices.length;
    ring(0.99, 0.08, 0x786747, 0.38);
    ring(0.92, 0.106, 0x574c3f, 0.25);
    for (let i = 0; i < 5; i++) {
        const h = 0.104 + 0.171 * i;
        const span = 1 - h ** 1.22;
        ring(span * 1.04, h + 0.012, 0xb5a186, 0.09);
        ring(span * 0.98, h + 0.07, 0x887865, 0.063);
        ring(span * 0.87, h + 0.13, 0x766455, 0.04);
        ring(span * 0.78, h + 0.156, 0x5d5046, 0);
    }
    ring(0, 1, 0x645856, 0);
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    mesh.setAttribute("color", new THREE.Float32BufferAttribute(shades, 3));
    mesh.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    mesh.setIndex(indices);
    mesh.computeVertexNormals();
    return { mesh, start };
}

// Drooping fans of needles share one mesh. Each tier has a distinct
// silhouette, leaving windows in the crown for the backlight.
function firBoughs() {
    const positions: number[] = [],
        colors: number[] = [];
    const random = sequence(351);
    function vertex(x: number, y: number, z: number, shade: number) {
        positions.push(x, y, z);
        colors.push(shade * (0.43 + 0.76 * y), shade * (0.57 + 0.51 * y), shade * (0.74 + 0.18 * y));
    }
    for (let i = 0; i < 96; i++) {
        const a = i * 2.39996 + random() * 0.26;
        const y = 0.21 + i / 120;
        const len = (1.035 - y) ** 0.69 * (0.16 + 0.146 * random());
        const tilt = len * (0.29 + random() * 0.38);
        const light = 0.64 + random() * 0.62;
        for (let j = 0; j < 5; j++) {
            const t = (j + 1) / 5,
                dx = t * len;
            const side = (0.37 + 0.45 * random()) * len * (1 - t * 0.81);
            const height = y - tilt * t + 0.028 * t ** 3;
            for (const sign of [-1, 1]) {
                const w = side * sign;
                vertex((dx - len * 0.34) * cos(a), y - tilt * (t - 0.36), (dx - len * 0.34) * sin(a), light * 0.63);
                vertex(dx * cos(a) - w * sin(a), height - side * 0.52, dx * sin(a) + w * cos(a), light);
                vertex((dx + len * 0.16) * cos(a), height, (dx + len * 0.16) * sin(a), light * 1.14);
            }
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    return geometry;
}

function boulder() {
    const shape = new THREE.IcosahedronGeometry(1, 2);
    const p = shape.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
            y = p.getY(i),
            z = p.getZ(i);
        const rough = 0.95 + 0.16 * sin(4 * x + y) * cos(7 * z - 2 * y) + 0.09 * cos(9 * x + 4 * z);
        p.setXYZ(i, x * rough, THREE.MathUtils.clamp(y, -0.68, 0.61) + x * 0.11 + z * 0.08, z * rough);
    }
    shape.computeVertexNormals();
    return shape;
}

// Fold the petals towards the light around a golden centre.
function corolla() {
    const vertices: number[] = [],
        tints: number[] = [];
    for (let i = 0; i < 5; i++) {
        const a = (i * tau) / 5;
        const dx = cos(a),
            dz = sin(a);
        for (let j = 0; j < 6; j++) {
            vertices.push(0, 0, 0);
            tints.push(1, 0.51, 0.064);
            for (const k of [j + 1, j]) {
                const reach = 0.64 + 0.59 * cos((k * tau) / 6),
                    wing = 0.425 * sin((k * tau) / 6);
                vertices.push(dx * reach + dz * wing, 0.22 * reach + wing * wing, dz * reach - dx * wing);
                tints.push(1, 0.82 + 0.13 * reach, 0.88 + 0.07 * reach);
            }
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(tints, 3));
    geometry.computeVertexNormals();
    return geometry;
}

function landscape(surfaces: SceneSurfaces, seed: number) {
    const random = sequence(seed);
    const group = new THREE.Group();
    const stems: THREE.Vector3[] = [];
    const canopy = createLeafMaterial();
    const stone = batch(boulder(), surfaces.pathStone);
    const leaves = batch(createLeafCluster("vine"), canopy);
    const petals = batch(corolla(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const firs = batch(firBoughs(), canopy);
    const trunks = batch(
        createBark(),
        new THREE.MeshStandardMaterial({ map: grain, vertexColors: true, roughness: 0.97 })
    );
    const slabs: THREE.BufferGeometry[] = [];
    const layers: { start: number; length: number }[] = [];

    function branch(a: THREE.Vector3, b: THREE.Vector3, r: number) {
        const direction = b.clone().sub(a);
        const orientation = new THREE.Quaternion().setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            direction.clone().normalize()
        );
        trunks.add(0x74472e, a.clone().lerp(b, 0.5).toArray(), [r, direction.length() * 1.11, r], orientation);
    }

    function fir(x: number, y: number, z: number, h: number) {
        const base = new THREE.Vector3(x, y - 0.08, z);
        branch(base, new THREE.Vector3(x, y + h * 0.78, z), h * 0.018);
        const green = random() < 0.48 ? 0x478554 : 0x6e973e;
        const spread = h * (0.73 + random() * 0.48);
        firs.add(green, [x, y, z], [spread, h, spread], [0, random() * tau, 0.095 * (random() - 0.5)]);
    }

    function blossom(x: number, y: number, z: number, h: number) {
        const crown = batch(createLeafCluster(), canopy);
        const root = new THREE.Vector3(x, y - 0.16, z);
        const elbow = new THREE.Vector3(x - 0.133 * h, y + 0.32 * h, z);
        const fork = new THREE.Vector3(x + 0.02 * h, y + 0.5 * h, z - 0.035 * h);

        // Curved heartwood and radiating buttress roots support the spreading crown.
        const wood: THREE.BufferGeometry[] = [];
        function limb(points: THREE.Vector3[], radius: number) {
            const curve = new THREE.CatmullRomCurve3(points);
            const shell = new THREE.TubeGeometry(curve, 15, 1, 12);
            const p = shell.getAttribute("position"),
                uv = shell.getAttribute("uv");
            for (let i = 0; i < p.count; i++) {
                const u = uv.getX(i),
                    v = uv.getY(i);
                const taper =
                    (1.08 - 0.93 * u) * (1 + 0.066 * sin(5 * tau * v + u * 6) + 0.048 * cos(3 * tau * v + u * 14));
                const center = curve.getPointAt(u);
                const point = new THREE.Vector3().fromBufferAttribute(p, i).lerp(center, 1 - radius * taper);
                p.setXYZ(i, point.x, point.y, point.z);
                uv.setXY(i, u * 1.54, v * 0.38);
            }
            shell.computeVertexNormals();
            wood.push(shell);
        }
        limb(
            [
                root,
                elbow,
                fork,
                fork.clone().add(new THREE.Vector3(0.55, 0.86, 0.11)),
                fork.clone().add(new THREE.Vector3(0.49, 1.46, 0.37)),
            ],
            0.11 * h
        );
        for (let i = 0; i < 7; i++) {
            const a = i * 2.4;
            const foot = root.clone().add(new THREE.Vector3(0.54 * cos(a), 0.27, 0.62 * sin(a)));
            limb(
                [
                    elbow.clone().lerp(root, 0.56),
                    foot,
                    root.clone().add(new THREE.Vector3(1.42 * cos(a), 0.065, 1.22 * sin(a))),
                ],
                0.175
            );
        }
        for (let i = 0; i < 250; i++) {
            const a = 2.4 * i;
            const r = 0.45 + Math.sqrt(random()) * 1.92;
            const w = 0.022 + 0.033 * random();
            petals.add(
                i % 2 === 0 ? 0xffcad5 : 0xf784ac,
                [x + cos(a) * r, y + 0.016, z + sin(a) * r],
                [w, w, w],
                [0.11, a, 0.19]
            );
        }
        for (let i = 0; i < 9; i++) {
            const a = i * 2.4;
            const r = i === 8 ? 0 : h * (0.34 + random() * 0.28);
            const b = new THREE.Vector3(x + r * cos(a), y + h * (0.5 + 0.047 * i), z + 0.76 * r * sin(a));
            const start = i < 4 ? elbow : fork;
            const bend = start.clone().lerp(b, 0.51);
            bend.y -= 0.109 * h;
            const elbowTip = b.clone().lerp(bend, 0.28);
            elbowTip.y += 0.154 * cos(a);
            limb([start.clone().lerp(root, 0.09), bend, elbowTip, b], 0.051 * h);
            for (let j = 0; j < 7; j++) {
                const tip = b.clone();
                tip.x += cos(j * 2.4) * h * 0.188;
                tip.y += h * (random() * 0.135 + 0.011);
                tip.z += sin(j * 2.4) * h * 0.166;
                if (j < 4) branch(b, tip, h * 0.013);
                if (j === 0 || j === 3) stems.push(tip);
                const size = h * (0.14 + 0.114 * random());
                crown.add(j % 2 ? 0xb94867 : 0xc4656e, tip.toArray(), [size, size * 0.68, size], [0, j, a]);
                for (let k = 0; k < 41; k++) {
                    const angle = k * 2.4;
                    const cosPhi = random() * 1.64 - 0.64;
                    const extent = size * Math.sqrt(1 - cosPhi * cosPhi);
                    const p: Point = [
                        tip.x + cos(angle) * extent,
                        tip.y + cosPhi * size * 0.69,
                        tip.z + sin(angle) * extent,
                    ];
                    const w = (0.051 + 0.089 * random()) * size;
                    petals.add(
                        k % 3 === 0 ? 0xffd3c7 : k % 5 === 0 ? 0xfff5ed : 0xf789a3,
                        p,
                        [w, w * 0.79, w],
                        [1.32 + cosPhi, angle, cosPhi]
                    );
                }
            }
        }
        const bark = new THREE.MeshStandardMaterial({
            color: 0x64402d,
            roughness: 0.94,
            map: surfaces.beams.map,
            normalMap: surfaces.beams.normalMap,
        });
        bark.color.multiplyScalar(5);
        const tree = new THREE.Mesh(mergeGeometries(wood), bark);
        tree.castShadow = tree.receiveShadow = true;
        group.add(tree, crown.build());
    }

    function shelf(x: number, y: number, z: number, rx: number, rz: number, depth: number, spillway = false) {
        const { mesh, start } = crag(x, y, z, rx, rz, depth, random() * tau);
        slabs.push(mesh);
        layers.push({ start, length: mesh.getIndex()?.count ?? 0 });
        const count = Math.ceil((rx + rz) * 9);
        for (let i = 0; i < count; i++) {
            const a = (tau * i) / count;
            const px = x + cos(a) * rx,
                pz = z + sin(a) * rz;
            if (spillway && sin(a) > 0.66 && Math.abs(px - x) < rx * 0.32) continue;
            const seedY = random();
            const w = Math.sqrt(rx * rz) * (0.079 + 0.13 * random());
            const len = Math.min(w * 1.7, depth * (0.089 + 0.096 * random()));
            const y0 = y - depth * (0.12 + 0.32 * random());
            const ring = 0.85 + 0.19 * random() - ((y - y0) * 0.57) / depth;
            stone.add(
                i % 4 === 0 ? 0x857369 : 0xa18c74,
                [x + cos(a) * rx * ring, y0 - 0.08 * len, z + sin(a) * rz * ring],
                [w * 1.25, len, w * 0.98],
                [random() * 0.34, a, random() * 0.31]
            );
            if (i % 3 === 0) {
                const t = 0.37 + 0.22 * random();
                stone.add(
                    0x74655e,
                    [x + rx * t * cos(a), y - depth * 0.52, z + rz * t * sin(a)],
                    [w * 0.91, depth * (0.093 + 0.14 * random()), w * 0.84],
                    [0.13, a, 0.42 * (random() - 0.5)]
                );
            }
            const v = 0.16 + seedY * 0.38;
            for (let j = 0; j < 3; j++) {
                const radius = 0.72 + 0.24 * random();
                const center: Point = [x + rx * cos(a) * radius, y + v * 0.23, z + rz * sin(a) * radius];
                leaves.add(j ? 0x668b2d : 0x33653b, center, [v, v * 0.67, v], [0, j, random() * 0.45]);
                if (j > 0 && i % 4 === 0) {
                    for (let k = 0; k < 5; k++) {
                        const r = 0.03 + random() * 0.059;
                        petals.add(
                            i % 3 === 0 ? 0xffba28 : 0xffeddd,
                            [
                                center[0] + cos(k * 2.4) * v * 0.54,
                                center[1] + v * 0.49,
                                center[2] + sin(k * 2.4) * v * 0.54,
                            ],
                            [r, r, r],
                            [0.65 * cos(k), i, 0.72 * sin(k)]
                        );
                    }
                }
            }
            if (i % 2 === 0) {
                const length = Math.floor(5 + random() * 18);
                for (let j = 0; j < length; j++) {
                    const s = 0.34 * (1 - j / (length + 2));
                    leaves.add(
                        j % 3 === 0 ? 0x788f2c : 0x3f742c,
                        [px + sin(j * 0.47) * 0.12, y - 0.16 * j, pz + cos(j * 0.65) * 0.078],
                        [s, s * 1.22, s],
                        [0.38, j, 0.27]
                    );
                }
            }
        }
    }

    function finish() {
        const geometry = mergeGeometries(slabs);
        let offset = 0;
        for (const { start, length } of layers) {
            geometry.addGroup(offset, start, 0);
            geometry.addGroup(offset + start, length - start, 1);
            offset += length;
        }
        const ground = new THREE.Mesh(geometry, [surfaces.meadow, surfaces.cliff]);
        ground.castShadow = ground.receiveShadow = true;
        group.add(ground, stone.build(), trunks.build(), leaves.build(), petals.build(false), firs.build());
        return group;
    }

    return { group, stems, shelf, stone, leaves, fir, blossom, finish };
}

export function createArch(surfaces: SceneSurfaces) {
    const land = landscape(surfaces, 7813);
    land.shelf(-4.55, 3.42, 0, 3.24, 3.04, 12.8);
    land.shelf(4.44, 2.2, 0.83, 2.69, 2.62, 8.9);
    land.shelf(-5.76, 0.48, 1, 2.68, 2.16, 5.4);
    land.shelf(5.81, -0.11, -0.36, 2.08, 1.95, 5.83);
    land.blossom(-4.76, 3.42, 0, 4.93);
    land.fir(4.01, 2.2, 0.18, 3.91);
    land.fir(4.85, 2.2, -0.08, 3.24);
    land.fir(5.41, 2.2, 1.12, 2.45);
    land.fir(-6.39, 0.48, 2.14, 2.83);

    const profile = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-4.95, -1.5, 0),
        new THREE.Vector3(-3.16, 1.32, 0.4),
        new THREE.Vector3(-1.3, 2.06, 0.32),
        new THREE.Vector3(1.14, 1.91, 0.57),
        new THREE.Vector3(3.31, 0.25, 0.81),
        new THREE.Vector3(4, -2.55, 0.87),
    ]);
    const bridge = new THREE.TubeGeometry(profile, 48, 1.14, 18);
    const position = bridge.getAttribute("position"),
        uv = bridge.getAttribute("uv");
    const tint = new THREE.Color();
    const colors = [];
    for (let i = 0; i < position.count; i++) {
        const u = uv.getX(i),
            v = uv.getY(i);
        const p = new THREE.Vector3().fromBufferAttribute(position, i);
        const center = profile.getPointAt(u);
        const rough = 0.13 * sin(47 * u + 2 * tau * v) + 0.06 * cos(u * 91 + v * tau * 3);
        p.sub(center)
            .multiplyScalar(1 + rough)
            .multiply(new THREE.Vector3(0.86, 0.91, 1.57))
            .add(center);
        position.setXYZ(i, p.x, p.y, p.z);
        uv.setXY(i, u * 5, v * 3);
        tint.setHex(p.y - center.y > 0.56 ? 0x68832e : 0xa78a6e).multiplyScalar(0.87 + 0.12 * sin(49 * u));
        colors.push(...tint.toArray());
    }
    bridge.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    bridge.computeVertexNormals();
    const span = new THREE.Mesh(bridge, surfaces.cliff);
    span.castShadow = span.receiveShadow = true;
    land.group.add(span);
    for (let i = 0; i < 86; i++) {
        const p = profile.getPointAt(0.18 + (0.61 * i) / 86);
        const z = sin(i * 4.3);
        const size = 0.19 + 0.31 * (0.5 + 0.5 * sin(i * 13));
        land.stone.add(
            0x8e7861,
            [p.x, p.y + 0.74, p.z + z * 0.85],
            [size * 1.36, size * 0.74, size * 1.55],
            [0, i, 0.04]
        );
        land.leaves.add(
            i % 2 ? 0x6d9531 : 0x8da440,
            [p.x, p.y + 1.035, p.z + z * 0.84],
            [size * 1.47, size, size * 1.35],
            [0, i, 0]
        );
    }
    const group = land.finish();
    const sway = createPods(group, land.stems);
    const drift = new THREE.InstancedMesh(
        new THREE.SphereGeometry(1, 6, 4),
        new THREE.MeshLambertMaterial({ color: 0xffc0d4, emissive: 0x491d28 }),
        102
    );
    group.add(drift);
    const petal = new THREE.Object3D();
    drift.frustumCulled = false;
    drift.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    function update(time: number) {
        sway(time);
        for (let i = 0; i < drift.count; i++) {
            const age = (time * (0.086 + 0.032 * sin(17 * i)) + i * 0.618) % 1;
            const a = i * 2.39996;
            const turn = time * 1.36 + a;
            const fall = age * age;
            petal.position.set(
                -4.9 + cos(a) * 2.46 + age * 6.4 + sin(turn) * 0.42,
                7.36 + sin(a) * 0.92 - fall * 6.39,
                1.44 + sin(i * 5.1) + cos(turn * 0.53) * 0.76
            );
            petal.rotation.set(turn * 1.43, turn, 0.6 * cos(2.1 * turn));
            const w = (0.048 + 0.023 * cos(i * 1.2)) * sin(age * PI);
            petal.scale.set(w, 0.184 * w, w * 0.75);
            petal.updateMatrix();
            drift.setMatrixAt(i, petal.matrix);
        }
        drift.instanceMatrix.needsUpdate = true;
    }
    return { group, update };
}

export function createCascades(surfaces: SceneSurfaces) {
    const land = landscape(surfaces, 391);
    land.shelf(0, 4, 0, 5.82, 3.81, 5.57, true);
    land.shelf(0.75, 5, -1.29, 3.92, 2.3, 3.77);
    land.shelf(-4.72, 5.52, -0.94, 2, 1.74, 5.26);
    land.shelf(0.36, -5.24, 5.83, 4.69, 3.05, 6.68, true);
    land.shelf(3.91, -4.26, 5.37, 1.84, 1.72, 5.59);
    for (let i = 0; i < 21; i++) {
        const r = Math.sqrt(i / 21),
            a = i * 2.39996;
        land.fir(
            0.75 + cos(a) * r * 3.12,
            5,
            -1.29 + sin(a) * r * 1.77,
            1.98 + 2.79 * (1 - r) + 1.71 * (0.5 + 0.5 * sin(i * 13.71))
        );
    }
    land.fir(-4.62, 5.52, -1.31, 4.77);
    land.fir(-5.28, 5.52, -0.66, 3.07);
    land.fir(-4.31, 5.52, 0.31, 2.76);
    for (const side of [-1, 1]) {
        land.fir(side * 4.24, 4, 1.41, 2.56);
        land.fir(side * 3.28, 4, 2.11, 1.9);
        land.fir(side * 2.75, 4, 1.78, 1.37);
        land.fir(side * 2.66, -5.24, 4.81, 2.6);
    }
    land.fir(3.72, -4.26, 5.26, 3.45);
    land.fir(4.51, -4.26, 5.57, 2.34);
    // The banks follow the actual pool profiles, breaking at each spillway.
    const pebbles = sequence(823);
    const basins = [
        [0, 4.087, 2.03, 2.63, 1.88],
        [0.3, -5.149, 6.21, 3.13, 2.43],
    ] as const;
    for (const [cx, y, cz, rx, rz] of basins) {
        for (let i = 0; i < 124; i++) {
            const a = (tau * i) / 124;
            if (Math.abs(cos(a)) < 0.41 && sin(a) > 0) continue;
            const radius = 0.939 + 0.076 * pebbles();
            const x = cx + radius * rx * cos(a),
                z = cz + rz * radius * sin(a);
            const r = 0.066 + 0.21 * pebbles();
            land.stone.add(i % 3 ? 0xc9b493 : 0x869088, [x, y - 0.036, z], [r * 1.25, r * 0.76, r], [0.21, a, 0.14]);
            if (i % 4 === 0 && sin(a) < 0.63) {
                land.leaves.add(0x698f36, [x, y + 0.039, z], [r, r * 1.48, r], [0, a, 0.42]);
            }
        }
    }
    const group = land.finish();
    const clock = new THREE.Uniform(0);

    for (const [x, y, z, rx, rz] of basins) {
        const pool = createPond(clock, y < 0);
        pool.position.set(x, y, z);
        pool.scale.set(rx, 0.083, rz);
        group.add(pool);
    }
    for (const [x, y, z, w, h] of [
        [-0.62, 4.12, 3.42, 1.31, 6.1],
        [0.71, 4.12, 3.45, 0.75, 5.89],
        [0.19, -5.16, 8.48, 1.55, 3.62],
    ] as const) {
        const stream = createStream(clock);
        stream.scale.set(w, h, 2.57);
        stream.position.set(x, y, z - 3.37 * 2.57);
        const mist = createSpray(clock);
        mist.position.set(x, y - h * (y > 0 ? 1.46 : 1.58), z + 2.01);
        mist.scale.setScalar(y > 0 ? 2.61 : 2.19);
        group.add(stream, mist);
    }
    const rise = createUpdraft(group);
    const spray = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(1),
        new THREE.MeshLambertMaterial({ color: 0xf1fcff, emissive: 0x5e9cc4 }),
        244
    );
    spray.frustumCulled = false;
    spray.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(spray);
    const drop = new THREE.Object3D();
    function update(time: number) {
        clock.value = time * 0.63;
        rise(time);
        for (let i = 0; i < spray.count; i++) {
            const age = (time * (0.77 + 0.29 * sin(i * 12.43)) + i * 0.618) % 1;
            const a = i * 2.4,
                side = i % 2 === 0 ? -0.62 : 0.71;
            const splash = i < 178;
            const r = age * (1.04 + 0.57 * cos(37.43 * i));
            if (splash) {
                drop.position.set(
                    side + cos(a) * r,
                    -5.12 + (4.52 + 2.61 * cos(9.04 * i)) * age * (1 - age),
                    5.14 + sin(a) * r
                );
            } else {
                drop.position.set(
                    side + cos(a) * (0.37 + 0.34 * age),
                    4.31 - 9.54 * age * age,
                    3.42 + age * (1.91 + 0.73 * sin(a))
                );
            }
            const size = (0.033 + 0.017 * cos(i * 4.16)) * sin(PI * age);
            drop.scale.set(size, size * (splash ? 1.32 : 2.8), size);
            drop.updateMatrix();
            spray.setMatrixAt(i, drop.matrix);
        }
        spray.instanceMatrix.needsUpdate = true;
    }
    return { group, update };
}
