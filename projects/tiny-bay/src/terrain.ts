/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { smooth, type Vec3 } from "./math.ts";

// The near-field solver covers the raft and the water around it.
export const HALF = 2.35,
    SIDE = 2 * HALF,
    WL0 = 1.3,
    GN = 128,
    GDX = SIDE / GN,
    RIPPLE_COUNT = 12;

// Use the exact same single-precision cell edges for the GPU mesh and picking.
// Beyond the solver the intervals grow geometrically until they cover the horizon.
const offshoreCells = 61;
export const waterAxis = Array.from({ length: GN + 2 * offshoreCells + 1 }, (_, i) => {
    const cell = i - offshoreCells - GN * 0.5;
    const outside = Math.abs(cell) - GN * 0.5;
    return Math.fround(outside <= 0 ? cell * GDX : Math.sign(cell) * (HALF + (GDX * (1.136 ** outside - 1)) / 0.136));
});

export function terrainH(x: number, z: number) {
    // A shallow ridge under the raft falls away into an open channel on every side.
    const h = 0.16 + 0.083 * Math.sin(x * 1.24 + z) * Math.cos(z * 2.1);
    const distance = Math.hypot(x, z);
    const shelf = smooth(2.1, 3.6, distance);
    const ridgeline = 0.19 * Math.sin(0.95 * x + 0.43 * z) + 0.14 * Math.cos(1.72 * z - x * 0.36);
    return h - shelf * (1.28 + ridgeline + smooth(5.6, 15, distance) * 6.1);
}
export function terrainNormal(x: number, z: number, out: Vec3) {
    const e = 0.01;
    const dx = (terrainH(x + e, z) - terrainH(x - e, z)) / (2 * e);
    const dz = (terrainH(x, z + e) - terrainH(x, z - e)) / (2 * e);
    const l = Math.hypot(dx, 1, dz);
    out[0] = -dx / l;
    out[1] = 1 / l;
    out[2] = -dz / l;
    return out;
}
// the terrain sampled on the water grid (cell centres) — reused by the sim and uploaded once to the GPU
export function terrainGrid() {
    const T = new Float32Array(GN * GN);
    for (let j = 0; j < GN; j++)
        for (let i = 0; i < GN; i++) T[j * GN + i] = terrainH(-HALF + (i + 0.5) * GDX, -HALF + (j + 0.5) * GDX);
    return T;
}
