/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Vec3, makeRng, TAU, v3 } from "./math.ts";
import type { MeshData } from "./models.ts";
import { terrainH } from "./terrain.ts";

// A series of submerged outcrops and kelp beds border the channel.
// All vegetation stays rooted in the same mesh that catches the refracted sun.
export function buildReef(): MeshData {
    const random = makeRng(14529);
    const verts: number[] = [],
        indices: number[] = [];
    function rock(x: number, y: number, z: number, r: number, h: number) {
        const start = verts.length / 8;
        const phase = random() * TAU;
        const rings = 10,
            sides = 16;
        for (let j = 0; j <= rings; j++) {
            const theta = (Math.PI * j) / rings;
            const height = Math.cos(theta),
                width = Math.sin(theta);
            for (let k = 0; k < sides; k++) {
                const a = (k * TAU) / sides + phase;
                const warp =
                    1 + 0.22 * Math.cos(3 * a + height) + 0.11 * Math.sin(5 * a - phase) + 0.164 * (random() - 0.5);
                const nx = width * Math.cos(a),
                    nz = width * Math.sin(a);
                const n = v3.norm([nx, (height * r) / h, nz]);
                verts.push(
                    x + r * (nx * warp + 0.17 * height),
                    y + h * (height + 0.095 * nx),
                    z + r * nz * warp,
                    ...n,
                    0,
                    phase
                );
                if (j) {
                    const b = start + j * sides + k,
                        c = start + j * sides + ((k + 1) % sides);
                    indices.push(b - sides, c - sides, b, c - sides, c, b);
                }
            }
        }
    }
    function kelp(x: number, y: number, z: number, h: number, hue: number) {
        const width = (0.019 + random() * 0.052) * Math.sqrt(h);
        const phase = random() * TAU;
        const lean = (random() - 0.5) * 0.58;
        const first = verts.length / 8;
        const count = 17;
        for (let i = 0; i <= count; i++) {
            const t = i / count;
            const turn = phase + 3.82 * t;
            const u = Math.cos(turn),
                v = Math.sin(turn);
            const fold = Math.sin(phase + 9 * t) * 0.076;
            const midX = x + h * t * (lean + fold),
                midZ = z + h * t * (0.23 * Math.sin(phase) + 0.06 * Math.cos(phase + 8 * t));
            const spread = width * (0.022 + Math.sin(Math.PI * t) ** 0.68) * (0.78 + 0.27 * Math.cos(t * 43 + phase));
            for (let j = -1; j <= 1; j++) {
                const n = v3.norm([v + 0.38 * u * j, 0.29 + 0.13 * fold, -u + 0.38 * v * j]);
                const curl = Math.abs(j) * spread * 0.3;
                verts.push(
                    midX + spread * u * j + curl * v,
                    y + t * h,
                    midZ + spread * v * j - curl * u,
                    ...n,
                    1 + hue,
                    t
                );
                if (i > 0 && j > -1) {
                    const b = first + i * 3 + j + 1;
                    indices.push(b - 4, b - 3, b, b - 4, b, b - 1);
                }
            }
        }
    }
    // Fans grow outwards from the rock, branching in a plane that faces the current.
    function fan(x: number, y: number, z: number, length: number, angle: number) {
        const u = Math.cos(angle),
            v = Math.sin(angle);
        const hue = random();
        function fork(p: Vec3, direction: number, size: number, order: number) {
            const splay = Math.sin(direction);
            const turn = 0.47 * (random() - 0.5);
            const tip: Vec3 = [
                p[0] + size * (u * splay - v * turn),
                p[1] + size * Math.cos(direction),
                p[2] + size * (v * splay + u * turn),
            ];
            const r = size * (order === 0 ? 0.105 : 0.065);
            const first = verts.length / 8;
            for (let j = 0; j < 5; j++) {
                const a = (j * TAU) / 5;
                const n: Vec3 = [
                    u * Math.cos(a) * Math.cos(direction) - v * Math.sin(a),
                    -Math.cos(a) * Math.sin(direction),
                    v * Math.cos(a) * Math.cos(direction) + u * Math.sin(a),
                ];
                verts.push(...v3.madd(p, n, r), ...n, 2.2 + hue * 0.32, order);
                verts.push(...v3.madd(tip, n, r * 0.54), ...n, 2.2 + hue * 0.32, order + 1);
                const b = first + 2 * j,
                    c = first + 2 * ((j + 1) % 5);
                indices.push(b, c, b + 1, b + 1, c, c + 1);
            }
            if (order < 4) {
                fork(tip, direction * 0.86 - 0.24 - 0.48 * random(), size * (0.53 + 0.36 * random()), order + 1);
                fork(tip, direction * 0.69 + 0.28 + 0.57 * random(), size * (0.56 + 0.32 * random()), order + 1);
                if (order < 2) fork(tip, direction * 0.8 + 0.13, size * 0.64, order + 1);
            }
        }
        fork([x, y, z], -0.22 + 0.44 * random(), length, 0);
    }
    for (let i = 0; i < 35; i++) {
        const a = i * 2.39996;
        const radius = 4.2 + random() * 8.8;
        const x = radius * Math.cos(a),
            z = 3.4 + radius * Math.sin(a);
        if (Math.abs(x) < 1.34 && z > 0 && z < 10) continue;
        garden(x, z, 0.53 + random() * 1.34);
    }
    function garden(cx: number, cz: number, size: number) {
        for (let j = 0; j < 13; j++) {
            const angle = 2.4 * j;
            const r = j === 0 ? 0 : Math.sqrt(j / 13) * size;
            const x = cx + r * Math.cos(angle),
                z = cz + r * Math.sin(angle);
            const y = terrainH(x, z);
            const radius = size * (0.17 + 0.29 * random()) * (j === 0 ? 1.37 : 1);
            const height = Math.min(0.81 - y, radius * (0.65 + 1.28 * random()));
            if (height < 0.073) continue;
            rock(x, y, z, radius, height);
            if (j % 3 === 1 && height < 1.1) {
                fan(x, y + height * 0.81, z, Math.min(0.21, (1.08 - y - height) * 0.33), angle * 0.42);
            }
            if (j % 3 === 0) continue;
            const hue = random();
            for (let k = 0; k < 8; k++) {
                const length = Math.min(1.04 - y, (0.19 + random() * 1.15) * Math.min(1, size));
                kelp(
                    x + 0.72 * radius * Math.sin(k),
                    y + height * 0.43,
                    z + 0.75 * radius * Math.cos(k),
                    length * 0.77,
                    hue
                );
            }
        }
    }
    for (const [x, z, r] of [
        [-1.49, 1.72, 0.82],
        [1.88, 1.45, 0.94],
        [2.22, 4.25, 0.81],
        [-2.78, 4.73, 0.97],
        [-1.23, 5.8, 0.61],
        [1.33, 5.85, 0.68],
        [-0.86, 2.04, 0.54],
        [3.4, 1.8, 1.1],
        [-0.83, 3.77, 0.64],
        [-5.38, 2.38, 1.21],
    ] as const)
        garden(x, z, r);
    return { v: new Float32Array(verts), i: new Uint32Array(indices) };
}

// One fusiform body with separate tail lobes. The GPU steers the school and bends each tail.
export function buildFish(): MeshData {
    const verts: number[] = [],
        indices: number[] = [];
    const sides = 14;
    for (let i = 0; i <= 22; i++) {
        const t = i / 22;
        const waist = Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) * (0.42 + t * 0.827);
        for (let j = 0; j < sides; j++) {
            const a = (j * TAU) / sides;
            const c = Math.cos(a),
                s = Math.sin(a);
            const n = v3.norm([0.57 * (t - 0.56), c, 1.78 * s]);
            verts.push(t - 0.42, waist * 0.172 * c, waist * 0.094 * s, ...n, 3, t);
            if (i > 0) {
                const b = i * sides + j,
                    d = i * sides + ((j + 1) % sides);
                indices.push(b - sides, d - sides, b, d - sides, d, b);
            }
        }
    }
    function fin(a: Vec3, b: Vec3, c: Vec3) {
        const k = verts.length / 8;
        const n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
        for (const p of [a, b, c]) verts.push(...p, ...n, 3.5, 0);
        indices.push(k, k + 1, k + 2);
    }
    for (const side of [-1, 1]) {
        for (let j = 0; j < 10; j++) {
            const rim = (t: number): Vec3 => [-0.463 - 0.176 * t ** 1.7, 0.181 * t * side, 0.017 * Math.sin(3.14 * t)];
            fin([-0.268, 0.046 * side, 0], rim(j / 10), rim((j + 1) / 10));
        }
        fin([-0.29, 0.043 * side, 0], [-0.468, 0, 0], [-0.29, -0.043 * side, 0]);
        fin([0.268, -0.021, 0.075 * side], [0.235, -0.069, 0.075 * side], [0.032, -0.106, 0.16 * side]);
        fin([0.103, -0.094, 0], [-0.059, -0.18, 0.064 * side], [0.032, -0.094, 0]);
    }
    fin([-0.17, 0.074, 0], [-0.211, 0.227, 0], [0.24, 0.141, 0]);
    return { v: new Float32Array(verts), i: new Uint32Array(indices) };
}
