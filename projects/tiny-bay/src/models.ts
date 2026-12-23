/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import {
    type Vec3,
    type Vector,
    v3,
    TAU,
    makeRng,
    AXES3,
    lerp,
    type Vec2,
    smooth,
    type Matrix,
    AXES2,
    clamp,
} from "./math.ts";
import { terrainH, HALF, WL0, terrainNormal, GN, GDX } from "./terrain.ts";
import type { World, WaterSample } from "./simulation.ts";

interface PartDetails {
    flag: { p: Vec3 };
    seal: { p: Vec3; a: number };
    raft: { p: Vec3; a: number; seed: number };
    raftSeal: { p: Vec3; a: number };
    floe: { p: Vec3; a: number; seed: number };
    boat: { p: Vec3 };
    whale: { p: Vec3 };
    snow: { p: Vec3; seed: number };
    spray: { p: Vec3; slot: 0 | 1; seed: number };
}
type PartKind = keyof PartDetails;
type Part = { [K in PartKind]: PartDetails[K] & { kind: K; start: number; end: number; a?: number } }[PartKind];
export interface MeshData {
    v: Float32Array<ArrayBuffer>;
    i: Uint32Array<ArrayBuffer>;
}
export const OBJECT_VERTEX_FLOATS = 12;
class ArcticMesh {
    v: number[];
    i: number[];
    parts: Part[];

    constructor() {
        this.v = [];
        this.i = [];
        this.parts = [];
    }
    // Generate UVs before animating the boat and ice. The seal uses the same channel for its flipper joints.
    grain: "vertical" | "crosswise" | "hull" | undefined;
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
        if (this.grain === "hull") {
            u = y + x * 0.1;
            v = z;
        }
        this.v.push(...p, ...n, u, v, ...c, e);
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
        const first = this.v.length;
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
        // Emissive boxes are window panes. Map each pane from edge to edge for the glass shader.
        if (e > 0) {
            const axis = s[0] > s[2] ? 0 : 2;
            for (let i = first; i < this.v.length; i += OBJECT_VERTEX_FLOATS) {
                this.v[i + 6] = (this.v[i + axis]! - p[axis]) / s[axis];
                this.v[i + 7] = (this.v[i + 1]! - p[1]) / s[1];
            }
        }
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
    part<K extends PartKind>(kind: K, opts: PartDetails[K], fn: () => void) {
        const start = this.v.length / OBJECT_VERTEX_FLOATS;
        fn();
        this.parts.push({ kind, ...opts, start, end: this.v.length / OBJECT_VERTEX_FLOATS } as Part);
    }
    // Each bough folds down either side of its spine, with a smaller cap of snow caught on top.
    spruce(x: number, z: number, height: number, seed: number) {
        const random = makeRng(seed);
        const ground = terrainH(x, z);
        this.tube([x, ground - 0.04, z], [x, ground + 0.89 * height, z], 0.019 * height, [0.18, 0.077, 0.031], 8);
        for (let layer = 0; layer < 10; layer++) {
            const count = 14 - Math.floor(layer * 0.6);
            const y = ground + height * (0.095 + 0.084 * layer);
            for (let j = 0; j < count; j++) {
                const a = ((j + random() * 0.56) / count) * TAU + 0.48 * layer;
                const radius = height * (0.274 - layer * 0.022) * (0.65 + 0.41 * random());
                const point = (r: number, w: number, lift: number): Vec3 => [
                    x + radius * (r * Math.cos(a) - w * Math.sin(a)),
                    y + height * lift,
                    z + radius * (r * Math.sin(a) + w * Math.cos(a)),
                ];
                const lift = (random() - 0.5) * 0.078;
                const tip = point(1, 0, lift + random() * 0.052);
                const root = point(0, 0, 0.15);
                const ridge = point(0.54, 0, 0.054 + lift);
                const needles: Vec3 = [0.026 + layer * 0.003, 0.094 + random() * 0.143, 0.041];
                const snow: Vec3 = [0.77, 0.86, 0.91];
                const cover = 0.18 + random() * 0.49;
                for (const side of [-1, 1]) {
                    const flank = point(0.6, side * 0.28, 0.015 + lift);
                    this.tri(root, ridge, flank, needles);
                    this.tri(flank, ridge, tip, needles);
                    for (let twig = 0; twig < 4; twig++) {
                        const reach = 0.39 + 0.15 * twig;
                        const bud = point(reach, side * 0.06, lift + 0.1 * (1 - reach));
                        const end = point(
                            reach + 0.14 + 0.19 * random(),
                            side * (0.37 - 0.05 * twig),
                            lift - random() * 0.04
                        );
                        this.tri(bud, flank, end, needles);
                        this.tri(bud, end, point(reach + 0.12, 0, lift), [0.022, 0.106, 0.037]);
                        // Small sprays break up the silhouette without adding an alpha texture.
                        for (let n = 0; n < 4; n++) {
                            const stem = v3.lerp(bud, end, random());
                            const spike = point(
                                reach + 0.31 + random() * 0.16,
                                side * (0.19 + random() * 0.23),
                                lift + 0.027 - random() * 0.076
                            );
                            const tint = 0.65 + random() * 0.71;
                            this.tri(
                                stem,
                                spike,
                                v3.add(stem, [0, height * 0.009, height * 0.007]),
                                v3.scale(needles, tint)
                            );
                        }
                    }
                    this.tri(flank, tip, point(0, 0, 0.048), [0.012, 0.066, 0.036]);
                    const cap = (p: Vec3): Vec3 => v3.add(ridge, v3.scale(v3.sub(p, ridge), cover));
                    const peak = point(0.54, 0, 0.066 + lift);
                    this.tri(cap(root), peak, cap(flank), snow);
                    this.tri(cap(flank), peak, cap(tip), snow);
                }
            }
        }
    }

    // A broken mineral core with a separate rounded snow cap. Preserve the coarse
    // surface normal under the smaller fractures for smooth reflected light.
    rock(x: number, y: number, z: number, size: number, seed: number, cap: boolean) {
        const random = makeRng(seed);
        const hue = random();
        const width = 0.91 + 0.52 * random();
        const height = 0.67 + 0.27 * random();
        // Run the buried half into the bed, including where the beach drops away.
        const root = Math.max(0, y - terrainH(x, z) - height * size + 0.018);
        const start = this.v.length;
        const large = size > 0.05;
        this.ell(
            [x, y, z],
            [width * size, height * size, size * 0.87],
            [0.076 + 0.137 * hue, 0.088 + 0.089 * hue, 0.089 + 0.063 * hue],
            seed,
            large ? 13 : 7,
            large ? 9 : 5,
            -1
        );
        for (let i = start; i < this.v.length; i += OBJECT_VERTEX_FLOATS) {
            const dx = this.v[i]! - x,
                dy = this.v[i + 1]! - y,
                dz = this.v[i + 2]! - z;
            const band =
                1 +
                0.15 * Math.sin(dx * 47 + dz * 42 + seed) +
                0.1 * Math.cos(dy * 68 + dz * 28) +
                0.056 * Math.sin(dx * 135 - dy * 52 + seed * 5);
            this.v[i] = x + dx * band + dy * 0.26;
            this.v[i + 1] = y + dy * band - root * smooth(0, size * height, -dy);
            this.v[i + 2] = z + dz * band + dx * 0.09;
        }
        if (cap) {
            const radius = 0.47 + random() * 0.28;
            this.drift([x + 0.006, y + size * height * 0.8, z], [size * width * radius, size * 0.24, size * radius]);
        }
    }

    drift(p: Vec3, size: Vec3) {
        const first = this.v.length;
        this.ell(p, size, [0.87, 0.94, 0.97], 0, 13, 8);
        for (let i = first; i < this.v.length; i += OBJECT_VERTEX_FLOATS) {
            const dx = this.v[i]! - p[0],
                dz = this.v[i + 2]! - p[2];
            this.v[i + 1] =
                this.v[i + 1]! + size[1] * (0.14 * Math.sin(dx * 65 + dz * 51) + 0.059 * Math.sin(83 * dz - 31 * dx));
        }
    }

    icicle(x: number, y: number, z: number, h: number, r: number) {
        const tip: Vec3 = [x - 0.003, y - h, z + 0.002];
        const root = (angle: number): Vec3 => [x + Math.cos(angle) * r, y, z + Math.sin(angle) * r];
        for (let i = 0; i < 8; i++) this.tri(root((i * TAU) / 8), tip, root(((i + 1) * TAU) / 8), [0.54, 0.77, 0.86]);
    }

    shoreline() {
        const random = makeRng(9587);
        for (const [x, z, r] of [
            [-0.958, -0.181, 0.129],
            [-0.874, -0.068, 0.113],
            [-0.799, 0.029, 0.096],
            [-0.706, 0.043, 0.059],
            [-0.58, 0.147, 0.063],
            [-0.497, 0.18, 0.056],
            [-0.394, 0.17, 0.082],
            [-0.226, 0.186, 0.043],
            [-0.123, 0.203, 0.061],
            [-0.065, 0.188, 0.033],
            [0.062, 0.161, 0.044],
            [0.29, -0.064, 0.064],
            [0.451, -0.238, 0.127],
            [0.517, -0.318, 0.089],
            [0.516, -0.507, 0.061],
            [-0.819, -0.745, 0.125],
            [-0.219, -0.952, 0.11],
            [0.048, -0.868, 0.083],
        ] as const) {
            this.rock(x, WL0 + 0.007, z, r, random() * TAU, r > 0.069);
            for (let j = 0; j < 4; j++) {
                const a = random() * TAU;
                this.rock(
                    x + Math.cos(a) * r * 1.31,
                    WL0 - 0.009,
                    z + Math.sin(a) * r * 1.08,
                    0.011 + 0.33 * r * random(),
                    a,
                    false
                );
            }
        }
        this.drift([-0.468, 1.339, 0.144], [0.118, 0.027, 0.07]);
        this.drift([-0.219, 1.316, 0.177], [0.064, 0.017, 0.06]);
        this.drift([-0.38, 1.491, -0.089], [0.138, 0.049, 0.089]);
        for (const [x, z] of [
            [-0.774, -0.111],
            [-0.641, -0.08],
            [-0.81, -0.207],
            [0.249, -0.273],
            [0.317, -0.548],
        ] as const) {
            for (let j = 0; j < 31; j++) {
                const a = j * 2.39;
                const d = 0.051 * random();
                const dx = Math.cos(a) * d,
                    dz = Math.sin(a) * d;
                const y = terrainH(x + dx, z + dz);
                const tip: Vec3 = [x + dx * 1.6 + 0.012, y + 0.027 + 0.04 * random(), z + dz * 1.51];
                this.tri(
                    [x + dx - 0.005, y - 0.011, z + dz],
                    tip,
                    [x + dx + 0.005, y - 0.011, z + dz + 0.004],
                    j % 3 ? [0.15, 0.248, 0.055] : [0.66, 0.34, 0.057]
                );
            }
        }
    }
    floe(rx: number, rz: number, seed: number) {
        const random = makeRng(seed);
        this.grain = "vertical";
        const n = 26;
        const phase = random() * TAU;
        const thickness = clamp(rx / 0.24, 0.3, 1);
        const edge = Array.from({ length: n }, (_, i): Vec3 => {
            const a = (TAU * i) / n;
            const r =
                0.81 +
                0.135 * Math.sin(3 * a + phase) +
                0.11 * Math.cos(5 * a - phase) +
                0.056 * Math.sin(8 * a + phase) +
                random() * 0.097;
            return [Math.cos(a) * rx * r, thickness * (0.021 + random() * 0.025), Math.sin(a) * rz * r];
        });
        const cap = ([x, y, z]: Vec3): Vec3 => [x * 0.87, y + thickness * 0.014, z * 0.87];
        const lip = ([x, y, z]: Vec3): Vec3 => [x * 0.967, y + thickness * 0.008, z * 0.967];
        const base = ([x, , z]: Vec3): Vec3 => [x * 0.86, -0.089 * thickness, z * 0.86];
        for (const [i, a] of edge.entries()) {
            const b = edge[(i + 1) % n]!;
            this.tri([0, 0.06 * thickness, 0], cap(b), cap(a), [0.87, 0.96, 1]);
            this.quad(cap(a), cap(b), lip(b), lip(a), [0.84, 0.92, 0.99]);
            this.quad(lip(a), lip(b), b, a, [0.77, 0.91, 0.99]);
            this.quad(a, b, base(b), base(a), [0.32, 0.74 + random() * 0.13, 0.95]);
            this.tri([0, -0.09 * thickness, 0], base(a), base(b), [0.21, 0.51, 0.79]);
        }
        for (let i = 0; i < (rx > 0.12 ? 4 : 1); i++) {
            const angle = phase + i * 2.4;
            const r = rx * (0.18 + 0.13 * random());
            this.ell(
                [rx * 0.53 * Math.cos(angle), 0.045 * thickness, rz * 0.49 * Math.sin(angle)],
                [r, thickness * (0.013 + random() * 0.012), r * 0.83],
                [0.85, 0.93, 0.98],
                angle,
                8,
                5
            );
        }
        this.grain = undefined;
    }

    // Nested elliptical sections leave the floor and ribs visible between the two thwarts.
    skiff() {
        this.grain = "hull";
        const hull: Vec3 = [0.63, 0.16, 0.055];
        const rail: Vec3 = [0.94, 0.47, 0.12];
        const section = (angle: number, scale: number, y: number): Vec3 => {
            const z = Math.sin(angle);
            return [Math.cos(angle) * scale * 0.108, y + z ** 4 * 0.022, z * scale * 0.24];
        };
        for (let j = 0; j < 36; j++) {
            const a = (TAU * j) / 36;
            const b = (TAU * (j + 1)) / 36;
            const strake = (r1: number, y1: number, r2: number, y2: number, color: Vec3) => {
                this.quad(section(a, r1, y1), section(a, r2, y2), section(b, r2, y2), section(b, r1, y1), color);
            };
            strake(0.57, -0.045, 0.763, -0.003, hull);
            strake(0.763, -0.003, 0.816, -0.001, [0.26, 0.067, 0.011]);
            strake(0.816, -0.001, 0.919, 0.023, [0.49, 0.081, 0.017]);
            strake(0.919, 0.023, 0.944, 0.026, [0.33, 0.064, 0.012]);
            strake(0.944, 0.026, 1, 0.049, hull);
            strake(1, 0.049, 1, 0.064, [0.89, 0.09, 0.018]);
            strake(1, 0.064, 0.87, 0.064, rail);
            strake(0.87, 0.064, 0.65, 0.009, [0.41, 0.135, 0.031]);
            this.tri([0, 0.009, 0], section(b, 0.65, 0.009), section(a, 0.65, 0.009), [0.23, 0.068, 0.015]);
            this.tri([0, -0.051, 0], section(a, 0.57, -0.045), section(b, 0.57, -0.045), hull);
        }
        for (const z of [-0.112, -0.048, 0.025, 0.107]) {
            this.box([0, 0.016, z], [0.129, 0.008, 0.009], [0.57, 0.233, 0.061]);
        }
        for (const z of [-0.08, 0.065] as const) {
            this.box([0, 0.061, z], [0.178, 0.011, 0.037], [0.66, 0.32, 0.12]);
            for (const x of [-0.067, 0.067])
                this.ell([x, 0.067, z], [0.003, 0.001, 0.003], [0.22, 0.16, 0.09], 0, 6, 4);
        }
        for (const side of [-1, 1] as const) {
            this.tube([side * 0.022, 0.093, 0.075], [side * 0.265, 0.018, -0.12], 0.005, [0.54, 0.29, 0.11]);
            this.ell([side * 0.26, 0.018, -0.12], [0.021, 0.005, 0.06], [0.87, 0.43, 0.093], -side * 0.9, 12, 6);
            this.tube([side * 0.097, 0.057, 0.016], [side * 0.097, 0.083, 0.016], 0.006, [0.11, 0.12, 0.14]);
        }
        this.grain = undefined;
    }

    whale() {
        const dark: Vec3 = [0.014, 0.106, 0.278],
            pale: Vec3 = [0.62, 0.78, 0.8];
        const blend = (a: Readonly<Vec3>, b: Readonly<Vec3>, t: number) => AXES3.map((k) => lerp(a[k], b[k], t));
        // One continuous smooth hull from peduncle to the broad rounded rostrum.
        const profile: Vec3[] = [
            [-0.67, 0.001, 0.001],
            [-0.55, 0.045, 0.055],
            [-0.37, 0.075, 0.095],
            [-0.15, 0.145, 0.18],
            [0.1, 0.18, 0.215],
            [0.34, 0.155, 0.185],
            [0.51, 0.09, 0.13],
            [0.575, 0.003, 0.003],
        ];
        // Shared derivatives at each section keep the specular highlight continuous along the back.
        const shape = (x: number): Vec2 => {
            let i = 0;
            while (i < profile.length - 2 && x > profile[i + 1]![0]) i++;
            const a = profile[i]!,
                b = profile[i + 1]!;
            const prev = profile[i - 1] ?? a,
                next = profile[i + 2] ?? b;
            const span = b[0] - a[0];
            const t = (x - a[0]) / span;
            const radius = (k: 1 | 2) => {
                const m0 = ((b[k] - prev[k]) / (b[0] - prev[0])) * span;
                const m1 = ((next[k] - a[k]) / (next[0] - a[0])) * span;
                return lerp(a[k], b[k], t * t * (3 - 2 * t)) + t * (1 - t) * (m0 * (1 - t) - m1 * t);
            };
            return [radius(1), radius(2)];
        };
        const surface = (x: number, t: number): Vec3 => {
            const [ry, rz] = shape(x);
            return [x, Math.cos(t) * ry + 0.018 * Math.sin((x + 0.69) * 2.4), Math.sin(t) * rz];
        };
        const start = this.v.length / OBJECT_VERTEX_FLOATS,
            n = 112,
            m = 64;
        for (let i = 0; i <= n; i++)
            for (let j = 0; j <= m; j++) {
                const x = lerp(-0.67, 0.574, i / n),
                    t = (TAU * j) / m,
                    p = surface(x, t);
                const tx = v3.sub(surface(Math.min(0.574, x + 0.001), t), surface(Math.max(-0.67, x - 0.001), t));
                const tt = v3.sub(surface(x, t + 0.001), surface(x, t - 0.001));
                const norm = v3.norm(v3.cross(tt, tx));
                const underside = smooth(0.1, 0.64, -Math.cos(t)) * (0.7 + 0.3 * smooth(-0.5, -0.05, x));
                const fleck = 0.97 + 0.035 * Math.sin(x * 83 + Math.sin(t * 17) * 3) * Math.sin(t * 37);
                this.vertex(
                    p,
                    norm,
                    blend(dark, pale, underside).map((v) => v * fleck)
                );
            }
        for (let i = 0; i < n; i++)
            for (let j = 0; j < m; j++) {
                const a = start + i * (m + 1) + j,
                    b = a + m + 1;
                this.i.push(a, a + 1, b, a + 1, b + 1, b);
            }
        // Sweep elliptical sections. Differentiate the actual surface so tapered edges catch the light.
        const fin = (section: (t: number, cosine: number, sine: number) => Vec3, segments = 32) => {
            const base = this.v.length / OBJECT_VERTEX_FLOATS,
                sides = 18;
            for (let i = 0; i <= segments; i++) {
                const t = i / segments;
                for (let j = 0; j <= sides; j++) {
                    const angle = (TAU * j) / sides,
                        c = Math.cos(angle),
                        s = Math.sin(angle);
                    const point = section(t, c, s);
                    const along = v3.sub(section(Math.min(1, t + 0.001), c, s), section(Math.max(0, t - 0.001), c, s));
                    const around = v3.sub(section(t, -s, c), section(t, 0, 0));
                    const normal = v3.norm(v3.cross(around, along));
                    this.vertex(point, normal, blend(dark, pale, Math.max(0, -normal[1]) * 0.6));
                }
            }
            for (let i = 0; i < segments; i++)
                for (let j = 0; j < sides; j++) {
                    const a = base + i * (sides + 1) + j,
                        b = a + sides + 1;
                    this.i.push(a, a + 1, b, a + 1, b + 1, b);
                }
        };

        // Span both flukes with a single surface. The central notch blends into the tail stock.
        fin((t, c, s) => {
            const span = 2 * t - 1;
            const r = (Math.hypot(span, 0.05) - 0.05) / (Math.hypot(1, 0.05) - 0.05);
            const arch = Math.sin(Math.PI * r);
            return [
                -0.59 - 0.03 * arch - 0.17 * r ** 2 + c * (0.09 * Math.sqrt(1 - r) + 0.05 * arch + 0.001),
                0.046 * r ** 2 + s * (0.023 * (1 - r) + 0.008 * arch + 0.001),
                0.35 * span,
            ];
        }, 64);
        for (const side of [-1, 1] as const) {
            fin((t, c, s) => {
                const arch = Math.sin(t * Math.PI);
                return [
                    0.055 - 0.28 * t - 0.035 * arch + c * (0.025 * (1 - t) + 0.06 * arch + 0.001),
                    -0.038 - 0.1 * Math.sin(t * Math.PI * 0.8) + side * s * (0.023 * (1 - t) + 0.001),
                    side * (0.105 + 0.435 * t),
                ];
            });
            // Glossy eyes, pale scars and small rostral tubercles.
            this.ell([0.345, 0.031, side * 0.18], [0.014, 0.016, 0.009], [0.008, 0.013, 0.018], 0, 20, 14);
            this.ell([0.349, 0.037, side * 0.187], [0.004, 0.004, 0.002], [0.87, 0.96, 1], 0, 12, 8);
            for (let j = 0; j < 6; j++) {
                const x = 0.27 + j * 0.037,
                    [ry, rz] = shape(x);
                this.ell(
                    [x, ry * 0.49 + 0.018, side * rz * 0.84],
                    [0.01, 0.009, 0.009],
                    blend(dark, pale, 0.3),
                    0,
                    10,
                    8
                );
            }
            // Closed mouth contour, following the hull instead of a separate jaw blob.
            for (let j = 0; j < 25; j++) {
                const x = 0.12 + j * 0.016,
                    x2 = x + 0.016,
                    [, rz] = shape(x),
                    [, rz2] = shape(x2);
                this.tube(
                    [x, -0.032, side * rz * 0.977],
                    [x2, -0.032, side * rz2 * 0.977],
                    0.0019,
                    [0.035, 0.1, 0.135],
                    6
                );
            }
        }
        // Dorsal fin and ventral throat grooves follow the same body.
        fin(
            (t, c, s) => [
                -0.22 - 0.092 * t + c * (0.071 * (1 - t) ** 2 + 0.001),
                0.076 + 0.145 * t,
                -s * (0.018 * (1 - t) + 0.001),
            ],
            24
        );
        for (let j = 0; j < 9; j++) {
            const angle = Math.PI + (j - 4) * 0.1;
            for (let k = 0; k < 20; k++) {
                const x = -0.12 + k * 0.026,
                    a = surface(x, angle),
                    b = surface(x + 0.026, angle);
                a[1] -= 0.001;
                b[1] -= 0.001;
                this.tube(a, b, 0.0014, [0.32, 0.52, 0.58], 5);
            }
        }
    }
    seal(p: Readonly<Vec3> = [0, 0, 0], size = 1) {
        const ell = (q: Readonly<Vec3>, s: Readonly<Vec3>, c: Vector, az = 0, n = 18, m = 10) => {
            this.ell(v3.add(p, v3.scale(q, size)), v3.scale(s, size), c, az, n, m);
        };
        const grey: Vec3 = [0.54, 0.62, 0.66],
            cream: Vec3 = [0.8, 0.84, 0.83],
            black: Vec3 = [0.016, 0.028, 0.037];
        ell([0, 0.105, 0], [0.18, 0.11, 0.095], grey, 0, 27, 16);
        ell([0.105, 0.15, 0], [0.088, 0.085, 0.084], cream, 0, 26, 16);
        ell([0.191, 0.163, 0], [0.018, 0.012, 0.019], black);
        for (const sign of [-1, 1] as const) {
            ell([0.169, 0.142, sign * 0.019], [0.031, 0.025, 0.033], [0.87, 0.834, 0.73]);
            ell([0.15, 0.179, sign * 0.065], [0.015, 0.016, 0.012], black);
            ell([0.157, 0.186, sign * 0.073], [0.0045, 0.0045, 0.0045], [1, 1, 1], 0, 10, 6);
            const front = this.v.length;
            ell([-0.035, 0.041, sign * 0.092], [0.09, 0.025, 0.04], grey, sign * 0.5);
            for (let k = front; k < this.v.length; k += 12) this.v[k + 6] = sign;
            const rear = this.v.length;
            ell([-0.19, 0.059, sign * 0.043], [0.07, 0.025, 0.046], grey, sign * 0.45);
            for (let k = rear; k < this.v.length; k += 12) this.v[k + 6] = sign * 2;
            for (let j = 0; j < 4; j++) {
                const root: Vec3 = [0.19, 0.149 - j * 0.006, sign * 0.03];
                const mid: Vec3 = [0.21, 0.154 - j * 0.012, sign * 0.067];
                const end: Vec3 = [0.224 + j * 0.003, 0.151 - j * 0.018, sign * (0.105 + j * 0.007)];
                for (const [a, b] of [
                    [root, mid],
                    [mid, end],
                ] as const)
                    this.tube(v3.madd(p, a, size), v3.madd(p, b, size), 0.00147 * size, [0.146, 0.185, 0.197], 4);
            }
        }
        for (let j = 0; j < 9; j++) {
            const a = j * 0.86;
            ell(
                [-0.08 + Math.cos(a) * 0.07, 0.18 + Math.sin(a) * 0.012, Math.sin(a) * 0.05],
                [0.015, 0.004, 0.009],
                [0.41, 0.5, 0.55],
                a,
                10,
                6
            );
        }
    }
}

/**
 * Rest geometry stays independent of the simulation. Only moving parts update their vertices.
 */
export class BayMesh {
    readonly vertices: Matrix;
    readonly rest: Matrix;
    readonly indices: Uint32Array<ArrayBuffer>;
    readonly parts: Part[];
    constructor() {
        const m = new ArcticMesh(),
            snow: Vec3 = [0.87, 0.94, 0.97],
            wood: Vec3 = [0.3, 0.19, 0.115];
        // Separate planks, window frames and snow preserve the cabin structure in close orbit views.
        const cx = -0.27,
            cz = -0.44,
            base = 1.515,
            front = cz + 0.305,
            back = cz - 0.305;
        const timber: Vec3 = [0.54, 0.068, 0.024],
            trim: Vec3 = [0.66, 0.71, 0.69],
            slate: Vec3 = [0.09, 0.15, 0.18];
        m.grain = "vertical";
        m.box([cx, base - 0.025, cz], [0.68, 0.085, 0.66], [0.29, 0.34, 0.36]);
        m.box([cx, base + 0.185, cz], [0.62, 0.37, 0.59], [0.28, 0.033, 0.011]);
        for (const x of [cx - 0.308, cx + 0.308]) {
            for (const z of [back, front]) m.box([x, base + 0.18, z], [0.045, 0.38, 0.045], trim);
        }
        for (let k = 0; k < 14; k++) {
            const x = cx - 0.299 + k * 0.046,
                tint = 0.79 + (k % 4) * 0.093;
            m.box(
                [x, base + 0.19, front],
                [0.043, 0.375, 0.015],
                timber.map((v) => v * tint)
            );
            m.box(
                [x, base + 0.19, back],
                [0.043, 0.375, 0.015],
                timber.map((v) => v * tint)
            );
        }
        for (let k = 0; k < 13; k++) {
            const z = back + 0.012 + k * 0.048,
                tint = 0.9 + (k % 3) * 0.045;
            for (const side of [-1, 1] as const)
                m.box(
                    [cx + side * 0.314, base + 0.19, z],
                    [0.013, 0.375, 0.043],
                    timber.map((v) => v * tint)
                );
        }
        m.tri([cx - 0.316, base + 0.37, front], [cx + 0.316, base + 0.37, front], [cx, base + 0.63, front], timber);
        m.tri([cx + 0.316, base + 0.37, back], [cx - 0.316, base + 0.37, back], [cx, base + 0.63, back], timber);
        for (const side of [-1, 1]) {
            m.box([cx, base + 0.37, cz + 0.316 * side], [0.627, 0.025, 0.018], [0.26, 0.063, 0.023]);
            m.box([cx, base + 0.384, cz + 0.319 * side], [0.607, 0.008, 0.022], trim);
        }

        // Dark eaves support a thick snow layer with softened roof ridges and edges.
        for (const side of [-1, 1] as const) {
            const eave = cx + side * 0.38;
            const roof: [Vec3, Vec3, Vec3, Vec3] = [
                [cx, base + 0.65, front + 0.075],
                [eave, base + 0.345, front + 0.075],
                [eave, base + 0.345, back - 0.075],
                [cx, base + 0.65, back - 0.075],
            ];
            if (side < 0) roof.reverse();
            m.quad(...roof, slate);
            // The snow mantle rises over the middle of each roof slope and sags between the rafters.
            const mantle = (u: number, v: number): Vec3 => {
                const drift = Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
                const powder =
                    0.021 +
                    0.016 * Math.sin(14 * u + v * 6 + 0.52 * Math.sin(v * 8)) +
                    0.011 * Math.cos(v * 23 + u * 9) +
                    0.003 * Math.sin(v * 53 + u * 15);
                return [cx + 0.38 * side * u, base + 0.677 - 0.305 * u + drift * powder, front + 0.075 - v * 0.76];
            };
            for (let i = 0; i < 16; i++) {
                for (let j = 0; j < 28; j++) {
                    const u = i / 16,
                        v = j / 28;
                    m.quad(
                        mantle(u, v),
                        mantle(u + 1 / 16, v),
                        mantle(u + 1 / 16, v + 1 / 28),
                        mantle(u, v + 1 / 28),
                        snow
                    );
                }
            }
            m.tube([eave, base + 0.365, back - 0.075], [eave, base + 0.365, front + 0.075], 0.023, snow, 12);
            for (const z of [front + 0.077, back - 0.077]) {
                m.tube([cx, base + 0.627, z], [eave, base + 0.322, z], 0.018, [0.29, 0.094, 0.039], 10);
                m.tube([cx, base + 0.646, z], [eave, base + 0.341, z], 0.016, trim, 10);
                m.tube([cx, base + 0.674, z], [eave, base + 0.369, z], 0.018, snow, 10);
            }
            // Separate cedar ends under an irregular lip of roof snow.
            for (let k = 0; k < 14; k++) {
                const z = back - 0.046 + k * 0.054;
                m.box(
                    [eave, base + 0.337, z],
                    [0.039, 0.028, 0.052],
                    k % 2 ? [0.25, 0.087, 0.026] : [0.34, 0.135, 0.053]
                );
                m.ell([eave, base + 0.369, z], [0.027, 0.019 + 0.007 * Math.cos(k * 4), 0.043], snow, 0, 9, 5);
            }
            const melt = makeRng(51 + side);
            for (let k = 0; k < 15; k++) {
                const z = front + 0.065 - 0.047 * k;
                if (melt() > 0.25)
                    m.icicle(eave + side * 0.017, base + 0.354, z, 0.036 + 0.067 * melt(), 0.005 + 0.005 * melt());
                if (melt() > 0.41)
                    m.icicle(eave + side * 0.014, base + 0.354, z + 0.012, 0.029 + 0.044 * melt(), 0.004);
            }
        }
        m.tube([cx, base + 0.68, back - 0.08], [cx, base + 0.68, front + 0.08], 0.022, snow, 12);
        const chimneyX = cx - 0.19,
            chimneyZ = cz - 0.14;
        m.box([chimneyX, base + 0.64, chimneyZ], [0.083, 0.327, 0.094], [0.18, 0.14, 0.104]);
        for (let i = 0; i < 8; i++) {
            const cross = i % 2 === 0;
            for (const sign of [-1, 1]) {
                m.box(
                    [
                        chimneyX + (cross ? sign * 0.022 : 0),
                        base + 0.493 + i * 0.041,
                        chimneyZ + (cross ? 0 : sign * 0.025),
                    ],
                    cross ? [0.041, 0.037, 0.1] : [0.088, 0.037, 0.047],
                    (i + sign) % 3 === 0 ? [0.23, 0.076, 0.042] : [0.39, 0.11, 0.048]
                );
            }
        }
        m.box([chimneyX, base + 0.81, chimneyZ], [0.121, 0.027, 0.124], slate);
        m.box([chimneyX, base + 0.829, chimneyZ], [0.114, 0.016, 0.122], snow);
        m.box([chimneyX, base + 0.838, chimneyZ], [0.064, 0.005, 0.073], [0.035, 0.026, 0.024]);

        // Windows, handles and sills use separate geometry; restrained emission preserves day and night shading.
        const oak: Vec3 = [0.38, 0.135, 0.033];
        // Recess the attic lights behind projecting wooden muntins and sills.
        for (const side of [-1, 1]) {
            const z = cz + side * 0.314,
                y = base + 0.444;
            m.box([cx, y, z], [0.113, 0.108, 0.022], oak);
            m.box([cx, y, z + side * 0.013], [0.082, 0.08, 0.008], [1, 0.48, 0.075], 0, 0.76);
            m.box([cx, y, z + side * 0.019], [0.009, 0.091, 0.009], trim);
            m.box([cx, y - 0.055, z + side * 0.01], [0.132, 0.013, 0.052], snow);
        }
        m.box([cx + 0.14, base + 0.146, front + 0.013], [0.178, 0.308, 0.022], trim);
        m.box([cx + 0.14, base + 0.143, front + 0.024], [0.15, 0.286, 0.019], [0.038, 0.13, 0.16]);
        m.box([cx + 0.14, base + 0.202, front + 0.037], [0.092, 0.098, 0.008], [1, 0.45, 0.08], 0, 0.72);
        for (const y of [0.07, 0.202]) m.box([cx + 0.14, base + y, front + 0.042], [0.104, 0.009, 0.01], oak);
        m.box([cx + 0.14, base + 0.202, front + 0.042], [0.008, 0.098, 0.01], oak);
        m.box([cx + 0.14, base + 0.303, front + 0.046], [0.198, 0.012, 0.085], snow);
        m.ell([cx + 0.19, base + 0.115, front + 0.045], [0.008, 0.008, 0.005], [0.68, 0.54, 0.29], 0, 10, 8);
        const wx = cx - 0.14,
            wy = base + 0.23,
            wz = front + 0.025;
        m.box([wx, wy, wz], [0.17, 0.15, 0.011], [1, 0.58, 0.21], 0, 0.58);
        for (const dx of [-0.092, 0, 0.092] as const) m.box([wx + dx, wy, wz + 0.01], [0.012, 0.172, 0.019], trim);
        for (const dy of [-0.081, 0, 0.081] as const) m.box([wx, wy + dy, wz + 0.01], [0.19, 0.012, 0.019], trim);
        for (const side of [-1, 1]) {
            const x = wx + side * 0.116;
            m.box([x, wy, wz], [0.032, 0.166, 0.017], oak);
            for (const offset of [-0.054, 0.054]) m.box([x, wy + offset, wz + 0.009], [0.038, 0.012, 0.006], wood);
        }
        m.box([wx, wy + 0.097, wz + 0.008], [0.268, 0.018, 0.046], oak);
        m.box([wx, wy + 0.112, wz + 0.008], [0.264, 0.013, 0.049], snow);
        // Spruce tips and winter berries in a cedar window box.
        m.box([wx, wy - 0.122, wz + 0.022], [0.216, 0.053, 0.062], oak);
        m.box([wx, wy - 0.103, wz + 0.024], [0.227, 0.014, 0.071], wood);
        const berries = makeRng(57);
        for (let j = 0; j < 18; j++) {
            const x = wx - 0.103 + j * 0.012;
            const z = wz + 0.043 + 0.016 * berries();
            const tip: Vec3 = [x, wy - 0.059 + berries() * 0.017, z];
            m.tri(
                [x - 0.018, wy - 0.093, z - 0.01],
                tip,
                [x + 0.014, wy - 0.097, z + 0.006],
                [0.055, 0.21 + berries() * 0.15, 0.043]
            );
            m.ell(
                [x, wy - 0.083 + berries() * 0.018, z + 0.004],
                [0.009, 0.009, 0.009],
                j % 4 ? [0.91, 0.061, 0.006] : [1, 0.49, 0.015],
                j,
                6,
                4
            );
        }
        m.box([cx + 0.337, base + 0.24, cz - 0.045], [0.011, 0.135, 0.15], [1, 0.53, 0.16], 0, 0.5);
        for (const dz of [-0.084, 0, 0.084] as const)
            m.box([cx + 0.34, base + 0.24, cz - 0.045 + dz], [0.018, 0.158, 0.009], trim);
        for (const dy of [-0.077, 0, 0.077] as const)
            m.box([cx + 0.34, base + 0.24 + dy, cz - 0.045], [0.018, 0.012, 0.18], trim);
        m.box([cx + 0.35, base + 0.15, cz - 0.045], [0.06, 0.02, 0.205], snow);

        m.grain = "crosswise";
        // A quarter turn below the door links the last stair to the pier.
        for (let j = 0; j < 3; j++) {
            const z = front + 0.083 + j * 0.067;
            m.box([cx + 0.14, base - 0.004 - j * 0.013, z], [0.22, 0.047, 0.067], [0.38, 0.226, 0.106]);
        }
        for (let k = 0; k < 5; k++) {
            const x = -0.005 + 0.057 * k;
            m.box([x, 1.474 - 0.021 * k, 0.087], [0.057, 0.041, 0.171], k % 2 ? wood : [0.45, 0.27, 0.113]);
        }
        for (const z of [0.026, 0.145]) {
            m.tube([-0.033, 1.45, z], [0.269, 1.352, z], 0.019, oak);
            m.tube([0.174, 0.98, z], [0.174, 1.4, z], 0.014, wood);
        }
        m.drift([cx - 0.28, base - 0.005, front], [0.169, 0.033, 0.084]);
        m.drift([cx + 0.28, base - 0.009, back], [0.16, 0.037, 0.115]);
        m.drift([cx - 0.32, base - 0.019, cz - 0.12], [0.07, 0.043, 0.18]);
        // Pier with planks, frost, posts and a little lantern.
        for (let k = 0; k < 9; k++) {
            const z = -0.1 + k * 0.062;
            m.box([0.4, 1.38, z], [0.3, 0.042, 0.055], k % 3 ? [0.34, 0.21, 0.116] : [0.23, 0.117, 0.056]);
            if (k < 3) m.box([0.4, 1.405, z], [0.28, 0.009, 0.044], snow);
            for (const x of [0.285, 0.515]) m.ell([x, 1.401, z], [0.004, 0.002, 0.004], slate, 0, 8, 4);
        }
        m.grain = "vertical";
        for (const x of [0.26, 0.54] as const) {
            m.box([x, 1.337, 0.15], [0.037, 0.06, 0.56], oak);
            m.tube([x, 1.03, 0.36], [x, 1.34, 0.042], 0.016, wood);
            for (const z of [-0.1, 0.36] as const) {
                m.tube([x, 0.36, z], [x, 1.5, z], 0.02, wood);
                for (let k = 0; k < 3; k++) {
                    const y = 1.432 + k * 0.01;
                    m.tube([x, y, z], [x, y + 0.008, z], 0.023, [0.71, 0.47, 0.24], 16);
                }
                m.ell([x, 1.5, z], [0.027, 0.008, 0.027], snow, 0, 10, 6);
            }
        }
        m.box([0.26, 1.506, 0.36], [0.078, 0.023, 0.078], slate);
        m.box([0.26, 1.56, 0.36], [0.066, 0.1, 0.066], [0.14, 0.21, 0.25]);
        m.box([0.26, 1.56, 0.397], [0.043, 0.06, 0.008], [1, 0.44, 0.07], 0, 1);
        m.box([0.294, 1.56, 0.36], [0.008, 0.06, 0.043], [1, 0.44, 0.07], 0, 1);
        m.box([0.26, 1.619, 0.36], [0.082, 0.019, 0.082], snow);
        m.grain = undefined;
        // Trees root on the shelves flanking the cabin, beyond the roof and clear of the pier.
        m.spruce(-0.883, -0.414, 0.87, 31);
        m.spruce(0.279, -0.696, 0.61, 52);
        const stones = makeRng(89);
        for (const [x, z, size] of [
            [-0.773, -0.124, 0.072],
            [-0.57, 0.012, 0.051],
            [0.236, -0.312, 0.054],
            [0.31, -0.583, 0.061],
            [-0.72, -0.61, 0.056],
        ] as const) {
            for (let k = 0; k < 3; k++) {
                const r = size * (1 - k * 0.24);
                const px = x + k * size * 0.62,
                    pz = z + stones() * 0.033;
                const y = terrainH(px, pz);
                m.ell([px, y, pz], [r * 0.75, r * 0.79, r * 0.89], [0.2, 0.185, 0.145], k, 7, 5);
                m.ell(
                    [px, y + r * 0.51, pz],
                    [r * 0.61, r * 0.32, r * 0.7],
                    k === 1 ? [0.145, 0.244, 0.063] : snow,
                    k,
                    7,
                    4
                );
            }
        }
        m.shoreline();
        m.grain = "vertical";
        for (const side of [-1, 1]) {
            const x = cx + side * 0.31;
            m.box([x, base + 0.18, front + 0.024], [0.033, 0.384, 0.011], wood);
            m.box([x + side * 0.018, base + 0.18, front + 0.031], [0.007, 0.381, 0.013], trim);
            for (const h of [0.042, 0.13, 0.272, 0.336]) {
                m.box([x, base + h, front + 0.031], [0.039, 0.012, 0.011], oak);
                m.ell([x, base + h, front + 0.04], [0.003, 0.003, 0.002], [0.36, 0.23, 0.11], 0, 8, 4);
            }
            m.tube([x, base + 0.265, front + 0.026], [x + side * 0.046, base + 0.319, front + 0.06], 0.009, oak);
            m.box([x + side * 0.024, base + 0.326, front + 0.033], [0.084, 0.021, 0.046], wood);
            for (let i = 0; i < 6; i++) {
                const at = cx + side * (0.045 + i * 0.052);
                const y = base + 0.645 - Math.abs(at - cx) * 0.801;
                if (stones() > 0.52)
                    m.icicle(at, y - 0.003, front + 0.084, 0.037 + 0.067 * stones(), 0.006 + 0.004 * stones());
                if (stones() > 0.62) m.icicle(at + 0.009, y - 0.008, front + 0.084, 0.048 + 0.021 * stones(), 0.004);
            }
        }
        m.grain = "crosswise";
        for (let i = 0; i < 5; i++) {
            m.box([cx + 0.14, base + 0.026 + i * 0.021, front + 0.039], [0.13, 0.018, 0.009], [0.045, 0.171, 0.173]);
        }
        for (const x of [0.256, 0.547]) {
            m.box([x, 1.336, 0.156], [0.026, 0.038, 0.512], [0.18, 0.062, 0.016]);
            for (let i = 1; i < 8; i++)
                m.ell([x + 0.018, 1.336, -0.087 + 0.064 * i], [0.005, 0.006, 0.006], slate, 0, 9, 6);
        }
        for (let i = 0; i < 4; i++)
            m.box(
                [0.26 - 0.031 + (i % 2) * 0.062, 1.563, 0.36 - 0.031 + (i >= 2 ? 0.062 : 0)],
                [0.007, 0.115, 0.007],
                wood
            );
        m.grain = undefined;

        // A flag flutters independently of the island.
        const fx = -0.89,
            fz = -0.18,
            fy = terrainH(fx, fz);
        m.tube([fx, fy, fz], [fx, fy + 0.53, fz], 0.008, [0.3, 0.42, 0.48]);
        m.part("flag", { p: [fx, fy + 0.44, fz] }, () => {
            for (let i = 0; i < 14; i++) {
                const a = (i / 14) * 0.19,
                    b = ((i + 1) / 14) * 0.19;
                const cloth = (u: number, v: number): Vec3 => [
                    u,
                    v - (0.042 * u) / 0.19 + 0.022 * Math.sin(31 * u),
                    0.018 * Math.sin(42 * u),
                ];
                m.quad(cloth(a, -0.055), cloth(b, -0.055), cloth(b, 0.045), cloth(a, 0.045), [0.91, 0.125, 0.027]);
            }
        });
        // Seals: one on snow, one sharing a floating ice raft.
        m.part("seal", { p: [0.217, terrainH(0.217, -0.2) - 0.012, -0.2], a: -0.97 }, () => {
            m.seal([0, 0, 0], 0.82);
        });
        m.part("raft", { p: [-1.03, 1.31, 0.39], a: 0.3, seed: 7 }, () => {
            m.floe(0.29, 0.22, 7);
        });
        m.part("raftSeal", { p: [-1.03, 1.375, 0.39], a: 0.3 }, () => {
            m.seal([0, 0, 0], 0.75);
        });
        for (const [x, z, rx, rz, seed] of [
            // Uneven floes drift in two groups outside the whale's crossing.
            [-1.69, -0.53, 0.278, 0.157, 3],
            [-1.96, -0.31, 0.095, 0.058, 4],
            [-1.88, -0.81, 0.079, 0.13, 5],
            [-1.83, 0.63, 0.116, 0.076, 25],
            [-1.69, 0.514, 0.043, 0.053, 42],
            [1.45, -0.81, 0.32, 0.186, 6],
            [1.09, -0.51, 0.107, 0.08, 11],
            [1.73, -1.11, 0.15, 0.081, 15],
            [1.85, 0.34, 0.13, 0.067, 54],
            [1.78, 0.512, 0.073, 0.051, 50],
            [1.91, 0.551, 0.046, 0.052, 37],
            [-0.021, -1.76, 0.346, 0.142, 31],
            [-0.33, -1.61, 0.091, 0.069, 55],
        ] as const) {
            m.part("floe", { p: [x, 1.3, z], a: seed * 0.3, seed }, () => {
                m.floe(rx, rz, seed);
            });
        }
        // Wooden orange expedition skiff. Separate object so it can be pulled by the user.
        m.part("boat", { p: [0, 0, 0] }, () => {
            m.skiff();
        });
        // Humpback whale, animated tail and paired flippers. Pale ventral pleats catch the caustics.
        m.part("whale", { p: [0, 0.81, 1.32] }, () => {
            m.whale();
        });
        // Tiny suspended snowflakes. Their paths stay in the miniature, not across the interface.
        const r = makeRng(180);
        for (let k = 0; k < 96; k++)
            m.part("snow", { p: [(r() * 2 - 1) * 1.65, 1.6 + r() * 1.3, (r() * 2 - 1) * 1.65], seed: r() * 9 }, () => {
                m.ell([0, 0, 0], [0.006, 0.006, 0.006], [0.93, 0.98, 1], 0, 5, 3);
            });
        for (const slot of AXES2)
            for (let k = 0; k < 14; k++)
                m.part("spray", { p: [0, 0, 0], slot, seed: k }, () => {
                    m.ell([0, 0, 0], [0.009, 0.014, 0.009], [0.66, 0.87, 0.96], 0, 6, 4);
                });
        this.vertices = new Float32Array(m.v);
        this.rest = this.vertices.slice();
        // The CPU keeps the flipper joint index in the rest mesh. The GPU gets
        // stable skin coordinates and a material code in the unused emission slot.
        for (const part of m.parts) {
            const whale = part.kind === "whale";
            if (!whale && part.kind !== "seal" && part.kind !== "raftSeal") continue;
            for (let j = part.start; j < part.end; j++) {
                const i = j * OBJECT_VERTEX_FLOATS;
                this.vertices[i + 6] = this.rest[i]!;
                this.vertices[i + 7] = this.rest[i + 1]! + 0.7 * this.rest[i + 2]!;
                this.vertices[i + 11] = whale ? -3 : -2;
            }
        }
        this.indices = new Uint32Array(m.i);
        this.parts = m.parts;
    }
    updateVertices(world: World) {
        const objects = world.objects,
            W = world.water,
            time = world.time,
            ws = {} as WaterSample;
        for (const p of this.parts) {
            let [x, y, z] = p.p,
                a = p.a ?? 0,
                rx = 0,
                rz = 0,
                scale = 1;
            if (p.kind === "whale") {
                const pose = objects.whalePose(time, W.level);
                x = pose.x;
                y = pose.y;
                z = pose.z;
                a = pose.angle;
            } else if (p.kind === "boat") {
                x = objects.boat.x;
                z = objects.boat.z;
                y = W.surfaceY(x, z) + (objects.boat.capsized ? 0.023 : 0);
                a = objects.boat.angle + Math.sin(time * 0.45) * 0.04;
                rx = objects.boat.pitch;
                rz = objects.boat.roll;
            } else if (p.kind === "raft") {
                x = objects.raft.x;
                z = objects.raft.z;
                y = objects.raft.y;
                rx = objects.raft.rx;
                rz = objects.raft.rz;
            } else if (p.kind === "raftSeal") {
                const s = objects.seal;
                x = s.x;
                y = s.y;
                z = s.z;
                a = s.angle;
                rx = s.mode === "raft" ? objects.raft.rx : Math.sin(time * 3) * 0.05;
                rz = s.mode === "raft" ? objects.raft.rz : s.roll;
            } else if (p.kind === "spray") {
                const s = objects.splashes[p.slot],
                    t = s.age,
                    angle = (p.seed / 14) * TAU;
                scale = t < 0.68 ? Math.max(0.15, 1 - t / 0.68) : 0;
                x = s.p[0] + Math.cos(angle) * t * 0.5;
                y = s.p[1] + t * (1.5 + (p.seed % 3) * 0.16) - 2.7 * t * t;
                z = s.p[2] + Math.sin(angle) * t * 0.5;
                if (!scale) y = -2;
            } else if (p.kind === "floe") {
                x += Math.sin(time * 0.18 + p.seed) * 0.025;
                z += Math.cos(time * 0.2 + p.seed) * 0.022;
                W.sample(x, z, ws);
                y = W.level + ws.h;
                rx = clamp(ws.gz * 0.6, -0.25, 0.25);
                rz = clamp(-ws.gx * 0.6, -0.25, 0.25);
            } else if (p.kind === "seal") {
                rx = Math.sin(time * 1.2) * 0.015;
            } else if (p.kind === "snow") {
                const snowing = world.weather === "raspberry";
                y = 1.3 + ((((p.p[1] + 3 - time * (snowing ? 0.68 : 0.09) + p.seed) % 1.6) + 1.6) % 1.6);
                x = p.p[0] + Math.sin(time * 0.8 + p.seed) * 0.04 + (snowing ? Math.sin(time + p.seed) * 0.15 : 0);
            }
            const ca = Math.cos(a),
                sa = Math.sin(a),
                cx = Math.cos(rx),
                sx = Math.sin(rx),
                cz = Math.cos(rz),
                sz = Math.sin(rz);
            const rot = (xx: number, yy: number, zz: number): Vec3 => {
                const y1 = yy * cx - zz * sx,
                    z1 = yy * sx + zz * cx,
                    x2 = xx * cz - y1 * sz,
                    y2 = xx * sz + y1 * cz;
                return [x2 * ca + z1 * sa, y2, -x2 * sa + z1 * ca];
            };
            for (let j = p.start; j < p.end; j++) {
                const k = j * OBJECT_VERTEX_FLOATS,
                    R = this.rest;
                let xx = R[k]!,
                    yy = R[k + 1]!,
                    zz = R[k + 2]!,
                    nx = R[k + 3]!,
                    ny = R[k + 4]!,
                    nz = R[k + 5]!;
                xx *= scale;
                yy *= scale;
                zz *= scale;
                if (p.kind === "seal" || p.kind === "raftSeal") {
                    const swimming = p.kind === "raftSeal" && objects.seal.mode === "swim";
                    const size = p.kind === "seal" ? 0.82 : 0.75,
                        phase = swimming ? objects.seal.stroke : time * 1.25;
                    const joint = R[k + 6]!,
                        side = Math.sign(joint),
                        rear = Math.abs(joint) > 1.5;
                    if (joint) {
                        const pivotY = (rear ? 0.059 : 0.041) * size,
                            pivotZ = side * (rear ? 0.018 : 0.062) * size;
                        const flap =
                            side * Math.sin(phase + (rear ? 1.2 : side * 0.5)) * (swimming ? (rear ? 0.85 : 0.7) : 0.1);
                        const c = Math.cos(flap),
                            s = Math.sin(flap),
                            dy = yy - pivotY,
                            dz = zz - pivotZ;
                        yy = pivotY + c * dy - s * dz;
                        zz = pivotZ + s * dy + c * dz;
                        const nY = ny;
                        ny = c * ny - s * nz;
                        nz = s * nY + c * nz;
                    }
                    if (swimming) {
                        const tail = clamp((-xx - 0.02 * size) / (0.2 * size), 0, 1);
                        zz += Math.sin(phase + xx * 7) * tail * 0.019;
                        yy += Math.sin(phase * 0.5) * 0.005 * smooth(0, 0.05 * size, yy);
                    } else {
                        yy += Math.sin(phase) * 0.006 * smooth(0.02 * size, 0.1 * size, yy);
                        if (xx > 0.055 * size && yy > 0.09 * size) {
                            const yaw = Math.sin(time * 0.75 + (p.kind === "seal" ? 1 : 0)) * 0.22;
                            const c = Math.cos(yaw),
                                s = Math.sin(yaw),
                                dx = xx - 0.055 * size;
                            xx = 0.055 * size + c * dx + s * zz;
                            zz = -s * dx + c * zz;
                            yy += 0.012 * Math.sin(time * 1.37 + size * 11) * smooth(0.09, 0.165, xx / size);
                            const nX = nx;
                            nx = c * nx + s * nz;
                            nz = -s * nX + c * nz;
                        }
                    }
                }
                if (p.kind === "whale" && xx < -0.19) {
                    const phase = time * 2.1 + xx * 4;
                    const amplitude = (-xx - 0.19) * 0.19;
                    yy += amplitude * Math.sin(phase);
                    // Apply the inverse transpose of the tail bend to its surface normal.
                    nx -= ny * (4 * amplitude * Math.cos(phase) - 0.19 * Math.sin(phase));
                }
                if (p.kind === "flag")
                    zz += Math.sin(time * (1.1 + world.wind * 4) + xx * 23) * xx * (0.02 + world.wind * 0.22);
                if (p.kind === "snow" && world.weather !== "raspberry") {
                    xx *= 0.45;
                    yy *= 0.45;
                    zz *= 0.45;
                }
                const pos = rot(xx, yy, zz),
                    n = rot(nx, ny, nz);
                this.vertices[k] = x + pos[0];
                this.vertices[k + 1] = y + pos[1];
                this.vertices[k + 2] = z + pos[2];
                this.vertices[k + 3] = n[0];
                this.vertices[k + 4] = n[1];
                this.vertices[k + 5] = n[2];
            }
        }
    }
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
function shoreAxis(t: number, centre: number) {
    const s = t * 2 - 1;
    return centre + 1.26 * s + (Math.sign(s) * (HALF - 1.26) - centre) * s ** 4;
}

export function buildTerrainMesh() {
    const M = 168,
        pos = [],
        nrm = [],
        uv = [],
        idx = [],
        n: Vec3 = [0, 1, 0];
    for (let j = 0; j <= M; j++)
        for (let i = 0; i <= M; i++) {
            // Concentrate samples on the rough shore while leaving the featureless seabed sparse.
            const x = shoreAxis(i / M, -0.25),
                z = shoreAxis(j / M, -0.39);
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
// Cell-sized vertices through the shallows, gradually wider spacing out to the horizon.
export function buildWaterMesh() {
    const extra = 61;
    function coordinate(i: number) {
        const cell = i - extra - GN * 0.5;
        if (Math.abs(cell) <= GN * 0.5) return cell * GDX;
        const outside = Math.abs(cell) - GN * 0.5;
        return Math.sign(cell) * (HALF + (GDX * (Math.pow(1.136, outside) - 1)) / 0.136);
    }
    const M = GN + 2 * extra,
        pos = [],
        nrm = [],
        uv = [],
        idx = [];
    for (let j = 0; j <= M; j++)
        for (let i = 0; i <= M; i++) {
            pos.push(coordinate(i), 0, coordinate(j));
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
