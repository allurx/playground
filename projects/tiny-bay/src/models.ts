/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Vec3, type Vector, v3, TAU, makeRng, lerp } from "./math.ts";
import { terrainH, HALF, WL0, terrainNormal, GN, GDX, waterAxis } from "./terrain.ts";
import { buildCamp } from "./station.ts";

export interface MeshData {
    v: Float32Array<ArrayBuffer>;
    i: Uint32Array<ArrayBuffer>;
}
export const OBJECT_VERTEX_FLOATS = 12;
export class CampMesh {
    v: number[];
    i: number[];

    constructor() {
        this.v = [];
        this.i = [];
    }
    // Lay out the wood grain along each board before the raft moves.
    grain: "vertical" | "crosswise" | undefined;
    vertex(p: Readonly<Vec3>, n: Readonly<Vec3>, c: Vector, e = 0) {
        const k = this.v.length / OBJECT_VERTEX_FLOATS;
        const [x, y, z] = p;
        let u = 0,
            v = y;
        if (this.grain === "vertical") u = x + z;
        if (this.grain === "crosswise") {
            u = z + y * 0.5;
            v = x;
        }
        // The hand lamp samples the brightest part of the luminous core.
        this.v.push(...p, ...n, u, e > 0 ? 0 : v, ...c, e);
        return k;
    }
    tri(a: Readonly<Vec3>, b: Readonly<Vec3>, c: Readonly<Vec3>, col: Vector, e = 0) {
        const n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
        const k = this.vertex(a, n, col, e);
        this.vertex(b, n, col, e);
        this.vertex(c, n, col, e);
        this.i.push(k, k + 1, k + 2);
    }
    quad(a: Readonly<Vec3>, b: Readonly<Vec3>, c: Readonly<Vec3>, d: Readonly<Vec3>, col: Vector, e = 0) {
        this.tri(a, b, c, col, e);
        this.tri(a, c, d, col, e);
    }
    ell(p: Readonly<Vec3>, s: Readonly<Vec3>, c: Vector, az = 0, n = 24, m = 14, e = 0) {
        const start = this.v.length / OBJECT_VERTEX_FLOATS,
            cs = Math.cos(az),
            sn = Math.sin(az);
        for (let j = 0; j <= m; j++)
            for (let k = 0; k <= n; k++) {
                const ph = (Math.PI * j) / m,
                    th = (TAU * k) / n;
                const a: Vec3 = [Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)];
                const x = a[0] * s[0],
                    y = a[1] * s[1],
                    z = a[2] * s[2];
                const nr = v3.norm([a[0] / s[0], a[1] / s[1], a[2] / s[2]]);
                this.vertex(
                    [p[0] + cs * x + sn * z, p[1] + y, p[2] - sn * x + cs * z],
                    [cs * nr[0] + sn * nr[2], nr[1], -sn * nr[0] + cs * nr[2]],
                    c,
                    e
                );
            }
        for (let j = 0; j < m; j++)
            for (let k = 0; k < n; k++) {
                const a = start + j * (n + 1) + k,
                    b = a + n + 1;
                this.i.push(a, a + 1, b, a + 1, b + 1, b);
            }
    }
    box(p: Readonly<Vec3>, s: Readonly<Vec3>, c: Vector, az = 0, e = 0) {
        const cs = Math.cos(az),
            sn = Math.sin(az),
            vs: Vec3[] = [];
        for (let j = 0; j < 8; j++) {
            const x = ((j & 1 ? 1 : -1) * s[0]) / 2,
                y = ((j & 2 ? 1 : -1) * s[1]) / 2,
                z = ((j & 4 ? 1 : -1) * s[2]) / 2;
            vs.push([p[0] + cs * x + sn * z, p[1] + y, p[2] - sn * x + cs * z]);
        }
        const corners = vs as [Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3];
        for (const [a, b, cc, d] of [
            [0, 4, 6, 2],
            [1, 3, 7, 5],
            [0, 1, 5, 4],
            [2, 6, 7, 3],
            [0, 2, 3, 1],
            [4, 5, 7, 6],
        ] as const)
            this.quad(corners[a], corners[b], corners[cc], corners[d], c, e);
    }
    tube(a: Readonly<Vec3>, b: Readonly<Vec3>, r: number, c: Vector, n = 10, e = 0) {
        const d = v3.norm(v3.sub(b, a)),
            u = v3.norm(v3.cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])),
            v = v3.cross(d, u);
        for (let k = 0; k < n; k++) {
            const get = (p: Readonly<Vec3>, t: number) =>
                v3.add(p, v3.add(v3.scale(u, Math.cos(t) * r), v3.scale(v, Math.sin(t) * r)));
            const t = (k / n) * TAU,
                tt = ((k + 1) / n) * TAU;
            this.quad(get(a, t), get(b, t), get(b, tt), get(a, tt), c, e);
            this.tri(b, get(b, t), get(b, tt), c, e);
            this.tri(a, get(a, tt), get(a, t), c, e);
        }
    }
}

// The entire floating camp is rigid. Its pose is applied once in the object and shadow shaders.
export function buildCampMesh(): MeshData {
    const m = new CampMesh();
    buildCamp(m);
    return { v: new Float32Array(m.v), i: new Uint32Array(m.i) };
}

/**
 * Static bubble positions stay fixed as the tide exposes or covers them.
 */
export function buildBubbles() {
    const data: number[] = [];
    const rnd = makeRng(7);
    for (let k = 0; k < 46; k++) {
        for (let t = 0; t < 30; t++) {
            const x = (rnd() * 2 - 1) * (HALF - 0.05),
                z = (rnd() * 2 - 1) * (HALF - 0.05),
                floor = terrainH(x, z);
            if (floor > WL0 - 0.08) continue;
            const y = lerp(floor + 0.03, WL0 - 0.04, rnd());
            data.push(x, y, z, 0.004 + rnd() * rnd() * 0.012);
            break;
        }
    }
    return new Float32Array(data);
}
// Generic vertex: position(3) normal(3) uv(2).
function meshOut(pos: number[], nrm: number[], uv: number[], idx: number[]) {
    const n = pos.length / 3,
        v = new Float32Array(n * 8);
    for (let i = 0; i < n; i++) {
        v[8 * i] = pos[3 * i]!;
        v[8 * i + 1] = pos[3 * i + 1]!;
        v[8 * i + 2] = pos[3 * i + 2]!;
        v[8 * i + 3] = nrm[3 * i]!;
        v[8 * i + 4] = nrm[3 * i + 1]!;
        v[8 * i + 5] = nrm[3 * i + 2]!;
        v[8 * i + 6] = uv[2 * i]!;
        v[8 * i + 7] = uv[2 * i + 1]!;
    }
    return { v, i: new Uint32Array(idx) };
}
function bedAxis(t: number, centre: number) {
    const s = t * 2 - 1;
    const far = Math.max(0, Math.abs(s) - 0.6) / 0.4;
    return centre + 1.87 * s + (Math.sign(s) * (HALF - 1.87) - centre) * s ** 4 + Math.sign(s) * 35 * far ** 4;
}

export function buildTerrainMesh() {
    const M = 224,
        pos = [],
        nrm = [],
        uv = [],
        idx = [],
        n: Vec3 = [0, 1, 0];
    for (let j = 0; j <= M; j++)
        for (let i = 0; i <= M; i++) {
            // Concentrate samples beneath the raft, then spread them out towards the abyss.
            const x = bedAxis(i / M, -0.25),
                z = bedAxis(j / M, -0.39);
            pos.push(x, terrainH(x, z), z);
            terrainNormal(x, z, n);
            nrm.push(n[0], n[1], n[2]);
            uv.push(i / M, j / M);
        }
    for (let j = 0; j < M; j++)
        for (let i = 0; i < M; i++) {
            const a = j * (M + 1) + i,
                b = a + 1,
                c = a + M + 1,
                d = c + 1;
            idx.push(a, c, b, b, c, d);
        }
    return meshOut(pos, nrm, uv, idx);
}
// Cell-sized vertices under the raft, gradually wider spacing out to the horizon.
export function buildWaterMesh() {
    const M = waterAxis.length - 1,
        pos = [],
        nrm = [],
        uv = [],
        idx = [];
    for (const z of waterAxis)
        for (const x of waterAxis) {
            pos.push(x, 0, z);
            nrm.push(0, 1, 0);
            uv.push(0, 0);
        }
    for (let j = 0; j < M; j++)
        for (let i = 0; i < M; i++) {
            const a = j * (M + 1) + i,
                b = a + 1,
                c = a + M + 1,
                d = c + 1;
            idx.push(a, c, b, b, c, d);
        }
    return meshOut(pos, nrm, uv, idx);
}
// the caustics grid: one vertex per water cell
export function buildCausticMesh() {
    const M = GN,
        pos = [],
        nrm = [],
        uv = [],
        idx = [];
    for (let j = 0; j < M; j++)
        for (let i = 0; i < M; i++) {
            pos.push(-HALF + GDX * (i + 0.5), 0, -HALF + GDX * (j + 0.5));
            nrm.push(0, 1, 0);
            uv.push(i, j);
        }
    for (let j = 0; j < M - 1; j++)
        for (let i = 0; i < M - 1; i++) {
            const a = j * M + i,
                b = a + 1,
                c = a + M,
                d = c + 1;
            idx.push(a, c, b, b, c, d);
        }
    return meshOut(pos, nrm, uv, idx);
}
export function buildIcosphere(sub: number) {
    const t = (1 + Math.sqrt(5)) / 2;
    const verts = (
        [
            [-1, t, 0],
            [1, t, 0],
            [-1, -t, 0],
            [1, -t, 0],
            [0, -1, t],
            [0, 1, t],
            [0, -1, -t],
            [0, 1, -t],
            [t, 0, -1],
            [t, 0, 1],
            [-t, 0, -1],
            [-t, 0, 1],
        ] as Vec3[]
    ).map(v3.norm);
    let faces: Vec3[] = [
        [0, 11, 5],
        [0, 5, 1],
        [0, 1, 7],
        [0, 7, 10],
        [0, 10, 11],
        [1, 5, 9],
        [5, 11, 4],
        [11, 10, 2],
        [10, 7, 6],
        [7, 1, 8],
        [3, 9, 4],
        [3, 4, 2],
        [3, 2, 6],
        [3, 6, 8],
        [3, 8, 9],
        [4, 9, 5],
        [2, 4, 11],
        [6, 2, 10],
        [8, 6, 7],
        [9, 8, 1],
    ];
    for (let s = 0; s < sub; s++) {
        const cache = new Map<string, number>(),
            nf: Vec3[] = [];
        const mid = (a: number, b: number) => {
            const k = a < b ? `${a}_${b}` : `${b}_${a}`;
            const cached = cache.get(k);
            if (cached !== undefined) return cached;
            verts.push(v3.norm(v3.lerp(verts[a]!, verts[b]!, 0.5)));
            const index = verts.length - 1;
            cache.set(k, index);
            return index;
        };
        for (const [a, b, c] of faces) {
            const ab = mid(a, b),
                bc = mid(b, c),
                ca = mid(c, a);
            nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
        }
        faces = nf;
    }
    const pos = [],
        nrm = [],
        uv = [],
        idx = [];
    for (const v of verts) {
        pos.push(...v);
        nrm.push(...v);
        uv.push(0, 0);
    }
    for (const f of faces) idx.push(f[0], f[1], f[2]);
    return meshOut(pos, nrm, uv, idx);
}
