/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { smooth, lerp, type Vec3 } from "./math.ts";

// The near-field solver covers the island and its immediate shallows.
export const HALF = 2.35,
    SIDE = 2 * HALF,
    WL0 = 1.3,
    GN = 128,
    GDX = SIDE / GN,
    RIPPLE_COUNT = 12;

export function terrainH(x: number, z: number) {
    // Vary the shoreline without changing the level foundation under the cabin.
    const radial = Math.hypot((x + 0.25) / 1.08, (z + 0.39) / 0.84);
    const r = radial + smooth(0.57, 0.86, radial) * (0.026 * Math.sin(x * 14 + z * 6) + 0.015 * Math.cos(z * 21));
    let h = 0.42 + 0.018 * Math.sin(x * 2.4 + z) * Math.cos(z * 2.1);
    h = lerp(h, 1.495, 1 - smooth(0.58, 1.02, r));
    h += 0.026 * Math.sin(x * 7) * Math.cos(z * 6) * (1 - smooth(0.55, 0.85, r));
    // Wind-scoured ridges are confined to the beach, clear of the level cabin pad.
    const shore = smooth(0.592, 0.68, r) * (1 - smooth(0.82, 1, r));
    const ridges = Math.sin(41 * x + 6 * z) + 0.52 * Math.sin(78 * x + 43 * z) + 0.27 * Math.sin(89 * x - 43 * z);
    return h + shore * ridges * 0.026;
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
