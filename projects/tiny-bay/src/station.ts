/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { makeRng, TAU, v3, type Vec3 } from "./math.ts";
import type { CampMesh } from "./models.ts";

// Material codes share the last vertex channel with lamp radiance.
const metal = -4,
    glass = -5,
    ion = -6,
    cloth = -7,
    airframe = -8;
const terracotta: Vec3 = [0.469, 0.113, 0.046],
    iron: Vec3 = [0.04, 0.052, 0.057],
    brass: Vec3 = [0.39, 0.179, 0.059];
const oak: Vec3 = [0.212, 0.085, 0.044],
    hemp: Vec3 = [0.536, 0.349, 0.157],
    pine: Vec3 = [0.379, 0.176, 0.067];
const khaki: Vec3 = [0.778, 0.445, 0.119],
    sail: Vec3 = [0.827, 0.664, 0.4],
    canvas: Vec3 = [0.047, 0.206, 0.196];
const ember: Vec3 = [0.827, 0.106, 0.027],
    blue: Vec3 = [0.038, 0.456, 0.638];
// Shared with the pointer hit test. Individual planks overhang the frame.
export const rafts = [
    { x: -0.279, z: -0.396, width: 1.413, depth: 1.268, deck: 1.46, drums: 7 },
    { x: 1.035, z: 0.127, width: 1.034, depth: 0.936, deck: 1.5, drums: 5 },
] as const;
const { x: padX, z: padZ } = rafts[1];
export const aircraft = { x: padX, y: 1.638, z: padZ, scale: 0.216, yaw: -0.48 };

function rope(m: CampMesh, a: Vec3, b: Vec3, sag: number, radius = 0.0037, tint = hemp) {
    let p = a;
    for (let j = 1; j <= 10; j++) {
        const t = j / 10;
        const q = v3.lerp(a, b, t);
        q[1] -= sag * 4 * t * (1 - t);
        m.tube(p, q, radius, tint, 5);
        p = q;
    }
}

// The two rafts lash together at the step. Timber beams and sealed
// drums sit across the current, with straps around both the deck and the drums.
function pontoons(m: CampMesh, raft: (typeof rafts)[number]) {
    const { x, z, width: w, depth: d, deck, drums: n } = raft;
    const rand = makeRng(733 * n);
    m.grain = "vertical";
    for (let i = 0; i < n; i++) {
        const px = x + w * ((i + 0.5) / n - 0.5);
        const radius = (0.464 * w) / n;
        const tint = i % 3 ? ([0.036, 0.144, 0.161] as Vec3) : terracotta;
        const front = z + d * 0.5 - 0.024 + 0.033 * rand();
        const back = z - d * 0.5 - 0.032 + rand() * 0.043;
        const y = deck - 0.052 - radius;
        m.tube([px, y, back], [px, y, front], radius, tint, 16, metal);
        for (const end of [back, front]) {
            const sign = end === back ? -1 : 1;
            m.tube([px, y, end], [px, y, end + sign * 0.009], radius * 0.92, v3.scale(tint, 0.72), 14, metal);
            m.tube([px + 0.024, y + 0.032, end], [px + 0.024, y + 0.032, end + sign * 0.014], 0.012, brass, 8, metal);
        }
        for (const f of [0.06, 0.19, 0.81, 0.94]) {
            const p = back + f * (front - back);
            m.tube([px, y, p], [px, y, p + 0.015], radius + 0.006, iron, 16, metal);
        }
    }
    for (const side of [-1, 1]) {
        const px = x + side * (w * 0.5 - 0.043);
        m.box([px, deck - 0.056, z], [0.047, 0.068, d + 0.02], oak);
    }

    m.grain = "crosswise";
    for (const offset of [-0.36, 0, 0.36]) m.box([x, deck - 0.049, z + offset * d], [w, 0.036, 0.061], oak);
    const count = Math.ceil(d / 0.074);
    for (let j = 0; j < count; j++) {
        const pz = z + d * ((j + 0.5) / count - 0.5);
        const width = w + 0.064 * rand();
        const y = deck - 0.016 + (rand() - 0.5) * 0.006;
        const tint = v3.scale(j % 4 ? pine : oak, 0.73 + 0.47 * rand());
        m.box([x, y, pz], [width, 0.032, d / count - 0.003], tint, (rand() - 0.5) * 0.004);
        for (const side of [-1, 1]) {
            const px = x + side * (w * 0.5 - 0.04);
            m.ell([px, y + 0.016, pz], [0.005, 0.002, 0.005], iron, 0, 6, 3, metal);
        }
    }
    m.grain = undefined;
    for (const side of [-1, 1]) {
        for (const end of [-1, 1]) {
            const px = x + side * (w * 0.5 - 0.082),
                pz = z + end * (d * 0.5 - 0.076);
            m.tube([px, deck - 0.171, pz], [px, deck + 0.076, pz], 0.022, oak, 7);
            for (let k = 0; k < 4; k++)
                m.tube([px, deck + 0.012 * k, pz], [px, deck + 0.012 * k + 0.01, pz], 0.026, hemp, 10);
        }
    }
}

function deck(m: CampMesh) {
    for (const raft of rafts) pontoons(m, raft);
    for (const z of [-0.172, 0.113]) {
        const a: Vec3 = [0.344, 1.501, z],
            b: Vec3 = [0.601, 1.544, z];
        for (let k = 0; k < 3; k++)
            rope(m, v3.add(a, [0, 0, k * 0.009]), v3.add(b, [0, 0, 0.012 + k * 0.009]), 0.048, 0.0043);
        m.tube([0.344, 1.412, z], a, 0.017, iron, 7, metal);
        m.tube([0.601, 1.43, z], b, 0.017, iron, 7, metal);
    }
    for (let i = 0; i < 6; i++)
        m.box([0.383 + i * 0.033, 1.472 + i * 0.006, -0.016], [0.032, 0.033, 0.191], i % 2 ? pine : oak);
    for (const dz of [-0.218, 0.218]) {
        const z = padZ + dz;
        m.box([padX, 1.504, z], [0.838, 0.011, 0.072], iron, 0, metal);
        for (let j = 0; j < 5; j++) {
            m.box([padX + 0.212 + j * 0.043, 1.511, z], [0.021, 0.003, 0.067], khaki, -0.33, cloth);
        }
    }
    // The short handrail ends before the boarding ramp.
    for (let i = 0; i < 3; i++) {
        const z = -0.859 + i * 0.314;
        m.tube([0.372, 1.358, z], [0.372, 1.62, z], 0.016, iron, 7, metal);
        if (i) rope(m, [0.372, 1.608, z - 0.314], [0.372, 1.608, z], 0.056, 0.004, hemp);
    }
}

function shelter(m: CampMesh) {
    const front: Vec3 = [-0.338, 2.271, -0.122];
    const rear: Vec3 = [-0.426, 2.037, -0.889];
    const canopy = (s: number, u: number, v: number): Vec3 => {
        const ridge = v3.lerp(front, rear, v);
        const foot: Vec3 = [
            s < 0 ? -0.878 : 0.133,
            1.492 + v * 0.023 + (1 - v) * (s > 0 ? 0.112 : 0.036),
            -0.117 - 0.779 * v,
        ];
        const p = v3.lerp(ridge, foot, u);
        const bow = Math.sin(Math.PI * v),
            fold = Math.sin(Math.PI * u);
        p[0] -= bow * 0.014 + fold * s * 0.057;
        p[1] -= bow * (0.057 - 0.025 * u) + fold * 0.022;
        p[1] += 0.012 * fold * Math.sin(22 * v - 4 * u) + 0.008 * Math.sin(44 * u + 8 * v) * u;
        p[2] += 0.057 * Math.sin(v * 2.1 + 3 * u) * u;
        return p;
    };
    // Cut the lee panel diagonally and leave an entrance under the ridge.
    m.grain = "vertical";
    for (const s of [-1, 1]) {
        const base: Vec3 = [s < 0 ? -0.803 : 0.066, 1.446, -0.13];
        const peak: Vec3 = [front[0] - 0.067 * s, 2.383, front[2]];
        m.tube(base, peak, 0.016, oak, 9);
        m.tube([s < 0 ? -0.802 : 0.005, 1.431, -0.837], rear, 0.015, pine, 8);
        for (const v of [0, 1]) {
            const eye = canopy(s, 1, v);
            const pin: Vec3 = [s < 0 ? -0.905 : 0.339, 1.522, v === 0 ? 0.151 : -0.954];
            rope(m, eye, pin, 0.017);
            if (v === 0) rope(m, front, pin, 0.016, 0.0047);
        }
    }
    for (let i = 0; i < 6; i++) {
        const y = 2.239 + 0.009 * i;
        m.tube([-0.333, y, -0.127], [-0.333, y + 0.008, -0.127], 0.035, hemp, 10);
    }
    m.grain = undefined;
    for (let i = 0; i < 12; i++) {
        const a = canopy(1, 0, i / 12),
            b = canopy(1, 0, (i + 1) / 12);
        m.tube(a, b, 0.014, oak, 7);
        if (i % 3 === 0) m.tube(a, v3.lerp(a, b, 0.34), 0.017, hemp, 7);
    }

    const random = makeRng(8611);
    for (const s of [-1, 1]) {
        for (let i = 0; i < 23; i++) {
            const u = i / 23,
                u1 = (i + 1) / 23;
            for (let j = 0; j < 27; j++) {
                const v = j / 27,
                    v1 = (j + 1) / 27;
                const a = canopy(s, u, v),
                    b = canopy(s, u1, v),
                    c = canopy(s, u1, v1),
                    d = canopy(s, u, v1);
                const stripe = j === 1 || j === 24;
                const tint = i > 19 ? canvas : stripe ? terracotta : j < 4 || j > 22 ? khaki : sail;
                const worn = v3.scale(tint, (1.11 - 0.37 * u) * (0.92 + 0.11 * random()));
                m.quad(a, b, c, d, worn, cloth);
                if (i === 0 || i === 22 || i === 13) m.tube(a, d, 0.0036, oak, 4);
                if (j === 0 || j === 11 || j === 26) m.tube(a, b, 0.0054, hemp, 5);
            }
            const a = canopy(s, u, 0),
                b = canopy(s, u1, 0);
            const edge = (t: number): Vec3 => [
                front[0] + s * (0.338 * t * t + 0.069 * t),
                front[1] - 0.803 * t,
                front[2] - 0.055 * Math.sin(t * 6),
            ];
            m.quad(a, b, edge(u1), edge(u), v3.scale(khaki, 0.83), cloth);
            m.tube(edge(u), edge(u1), 0.005, oak, 5);
            m.tri(canopy(s, u, 1), canopy(s, u1, 1), [-0.426, 1.446, -0.87], canvas, cloth);
        }
        const hem = canopy(s, 1, 0);
        for (let j = 0; j < 27; j++) {
            const a = canopy(s, 1, j / 27),
                b = canopy(s, 1, (j + 1) / 27);
            const tail = (p: Vec3): Vec3 => v3.add(p, [s * 0.008, -0.046, 0.014]);
            m.quad(a, b, tail(b), tail(a), canvas, cloth);
        }
        m.ell(hem, [0.016, 0.015, 0.022], brass, 0, 8, 6, metal);
    }
    m.box([-0.361, 1.472, -0.493], [0.533, 0.022, 0.695], canvas, 0, cloth);
    for (let j = 0; j < 9; j++)
        m.ell(
            [-0.326, 1.508, -0.715 + j * 0.058],
            [0.184, 0.051, 0.051],
            v3.scale(canvas, 0.55 + 0.22 * Math.sin(j)),
            0,
            12,
            6,
            cloth
        );
    m.tube([-0.524, 1.553, -0.745], [-0.142, 1.553, -0.745], 0.074, sail, 12, cloth);

    // The only warm source is a hand lamp slung underneath the front stay.
    const x = -0.48,
        z = -0.108;
    const hook: Vec3 = [x, 2.011, -0.13];
    m.tube(hook, [x, 2.014, -0.067], 0.006, brass, 7, metal);
    m.tube([x, 2.014, -0.067], [x, 1.847, z], 0.004, iron, 6, metal);
    m.tube([x, 1.698, z], [x, 1.716, z], 0.058, iron, 12, metal);
    m.tube([x, 1.716, z], [x, 1.818, z], 0.039, [1, 0.314, 0.052], 14, 0.95);
    m.tube([x, 1.817, z], [x, 1.831, z], 0.057, iron, 12, metal);
    m.ell([x, 1.831, z], [0.057, 0.029, 0.057], brass, 0, 12, 7, metal);
    for (let k = 0; k < 4; k++) {
        const a = (TAU * (k + 0.5)) / 4;
        const px = x + 0.044 * Math.sin(a),
            pz = z + 0.044 * Math.cos(a);
        m.tube([px, 1.716, pz], [px, 1.822, pz], 0.004, iron, 5, metal);
    }
}

// The parked airframe uses the camp's native object mesh. All panels,
// landing struts and restraints are part of the static geometry.
type Frame = [x: number, y: number, z: number, width: number, height: number];

function expeditionShip(m: CampMesh) {
    const { scale, yaw } = aircraft;
    const alloy: Vec3 = [0.783, 0.853, 0.924],
        navy: Vec3 = [0.036, 0.085, 0.173],
        silver: Vec3 = [0.32, 0.447, 0.556];
    const point = (x: number, y: number, z: number): Vec3 => [
        padX + scale * (Math.cos(yaw) * x + Math.sin(yaw) * z),
        aircraft.y + scale * y,
        padZ + scale * (-Math.sin(yaw) * x + Math.cos(yaw) * z),
    ];
    const corners = [
        [-0.6, 1],
        [0.6, 1],
        [1, 0.38],
        [1, -0.45],
        [0.62, -1],
        [-0.62, -1],
        [-1, -0.45],
        [-1, 0.38],
    ] as const;
    function plate(tint: Vec3, sections: Frame[], material = airframe) {
        let prev: Vec3[] = [];
        for (const [i, [x, y, z, w, h]] of sections.entries()) {
            const ring = corners.map(([u, v]) => point(x, y + v * h, z + u * w));
            for (const [j, p] of ring.entries()) {
                const k = (j + 1) % ring.length;
                const a = prev[j],
                    b = prev[k],
                    q = ring[k];
                if (!q) continue;
                if (a && b) m.quad(a, b, q, p, tint, material);
                else m.tri(point(x, y, z), q, p, tint, material);
                if (i === sections.length - 1) m.tri(point(x, y, z), p, q, tint, material);
            }
            prev = ring;
        }
    }
    plate(navy, [
        [-1.61, 0.012, 0, 0.337, 0.184],
        [-0.53, 0, 0, 0.653, 0.345],
        [0.42, 0, 0, 0.56, 0.324],
        [1.96, -0.02, 0, 0.212, 0.16],
        [2.8, -0.051, 0, 0.02, 0.02],
    ]);
    plate(alloy, [
        [-1.47, 0.133, 0, 0.28, 0.164],
        [-0.51, 0.155, 0, 0.54, 0.242],
        [0.58, 0.11, 0, 0.55, 0.215],
        [1.41, 0.08, 0, 0.369, 0.183],
        [2.58, 0.018, 0, 0.102, 0.076],
        [2.81, -0.017, 0, 0.022, 0.024],
    ]);
    plate(ember, [
        [1.42, 0.253, 0, 0.116, 0.038],
        [2.54, 0.091, 0, 0.065, 0.023],
        [2.77, 0.02, 0, 0.017, 0.011],
    ]);
    plate(ember, [
        [-1.55, 0.27, 0, 0.034, 0.031],
        [-0.93, 0.391, 0, 0.189, 0.106],
        [-0.37, 0.402, 0, 0.112, 0.066],
    ]);
    plate(navy, [
        [-0.86, 0.35, 0, 0.302, 0.066],
        [0.44, 0.305, 0, 0.362, 0.077],
        [1.6, 0.185, 0, 0.117, 0.085],
    ]);
    m.ell(point(0.557, 0.286, 0), [0.189, 0.079, 0.068], [0.011, 0.038, 0.062], yaw, 28, 12, glass);

    for (const side of [-1, 1]) {
        const wing = (x: number, y: number, z: number) => {
            const folded = Math.max(0, z - 0.98);
            return point(x, y + folded * (side > 0 ? 0.35 : 0.733), side * (z - folded * (side > 0 ? 0.1 : 0.32)));
        };
        const pod = side * 0.68;
        // Close the leading edge between the painted skins. Its polished
        // bevel catches the reflected sky even when the wing is edge-on.
        const root = wing(0.916, 0.107, 0.48),
            tip = wing(-1.968, 0.234, 1.918),
            lowerRoot = wing(1.22, 0.017, 0.32),
            lowerTip = wing(-1.936, 0.153, 1.92);
        m.quad(lowerRoot, lowerTip, wing(-1.547, 0.064, 1.155), wing(-1.24, -0.09, 0.31), navy, airframe);
        m.quad(root, tip, wing(-1.444, 0.147, 1.188), wing(-0.994, 0.081, 0.574), alloy, airframe);
        m.quad(lowerRoot, lowerTip, tip, root, silver, airframe);
        m.tube(root, tip, 0.008, alloy, 8, airframe);
        m.tri(wing(-0.69, 0.197, 1.29), wing(-1.98, 0.256, 1.939), wing(-1.556, 0.173, 1.29), ember);
        m.quad(
            wing(-0.54, 0.181, 1.097),
            wing(-1.817, 0.239, 1.733),
            wing(-1.492, 0.185, 1.22),
            wing(-0.928, 0.151, 0.998),
            navy
        );
        m.tube(wing(-1.95, 0.238, 1.884), wing(-1.37, 0.199, 1.583), 0.008, blue, 6, ion);
        plate(navy, [
            [-1.78, 0, pod, 0.24, 0.218],
            [-1.24, 0.035, pod, 0.342, 0.296],
            [-0.27, 0.04, pod, 0.31, 0.27],
            [0.72, 0.046, side * 0.564, 0.121, 0.131],
            [1.39, 0.044, side * 0.416, 0.027, 0.045],
        ]);
        plate(alloy, [
            [-1.446, 0.145, pod, 0.278, 0.166],
            [-0.68, 0.188, pod, 0.29, 0.183],
            [0.03, 0.148, pod, 0.23, 0.145],
            [1.593, 0.062, side * 0.346, 0.039, 0.061],
        ]);
        plate(ember, [
            [-1.39, 0.021, pod, 0.326, 0.249],
            [-1.076, 0.06, pod, 0.342, 0.254],
        ]);
        plate(navy, [
            [-0.846, 0.298, pod, 0.138, 0.062],
            [-0.232, 0.283, pod, 0.116, 0.041],
            [0.52, 0.206, side * 0.553, 0.026, 0.03],
        ]);
        for (let i = 0; i < 4; i++) {
            const x = -0.846 + i * 0.132;
            plate(
                silver,
                [
                    [x, 0.365 - i * 0.007, pod, 0.128, 0.022],
                    [x + 0.059, 0.363 - i * 0.007, pod, 0.123, 0.013],
                ],
                metal
            );
        }
        plate(navy, [
            [-1.76, 0.56, side * 0.901, 0.041, 0.344],
            [-1.245, 0.489, side * 0.814, 0.063, 0.269],
            [-0.401, 0.28, side * 0.652, 0.072, 0.052],
        ]);
        m.quad(
            wing(-1.86, 0.949, 0.977),
            wing(-1.03, 0.627, 0.858),
            wing(-0.555, 0.335, 0.769),
            wing(-1.43, 0.274, 0.858),
            alloy,
            airframe
        );
        m.tri(wing(-1.88, 0.979, 0.999), wing(-1.16, 0.748, 0.884), wing(-0.819, 0.509, 0.787), ember);
        plate(
            silver,
            [
                [0.431, 0.021, side * 0.524, 0.082, 0.107],
                [1.73, 0.018, side * 0.299, 0.058, 0.072],
                [2.61, -0.02, side * 0.079, 0.018, 0.026],
            ],
            airframe
        );
        plate(
            blue,
            [
                [0.468, 0.077, side * 0.594, 0.035, 0.029],
                [1.76, 0.067, side * 0.329, 0.026, 0.032],
                [2.38, 0.017, side * 0.147, 0.007, 0.011],
            ],
            ion
        );
        m.tube(wing(-1.84, 0, 0.68), wing(-1.56, 0, 0.68), 0.053, silver, 14, metal);
        m.tube(wing(-1.863, 0, 0.68), wing(-1.845, 0, 0.68), 0.048, blue, 14, ion);
        m.tube(wing(-1.877, 0, 0.68), wing(-1.863, 0, 0.68), 0.039, iron, 14);

        // Radiator fins follow the outer profile of each nacelle.
        for (let j = 0; j < 5; j++) {
            const x = -1.32 + j * 0.173;
            const y = 0.151 - 0.03 * Math.sin(j);
            m.box(wing(x, y, 0.951), [0.031, 0.043, 0.011], j % 2 ? terracotta : iron, yaw, metal);
            m.ell(wing(x, y + 0.054, 0.99), [0.0035, 0.0035, 0.004], brass, 0, 6, 4, metal);
        }

        // The landing gear rests on graphite skids. Short straps secure each leg.
        const foot = wing(-0.734, -0.604, 0.718);
        m.box(foot, [0.101, 0.016, 0.042], navy, yaw);
        m.tube(foot, wing(-0.592, -0.134, 0.624), 0.014, silver, 8, metal);
        m.tube(foot, wing(-1.133, -0.145, 0.619), 0.009, iron, 7, metal);
        m.tube(wing(-0.683, -0.358, 0.698), point(-1.183, -0.6, side * 1.227), 0.006, ember, 5);
        m.box(point(-1.183, -0.616, side * 1.227), [0.042, 0.016, 0.036], brass, yaw, metal);
    }
    m.box(point(1.341, -0.604, 0), [0.092, 0.016, 0.043], navy, yaw);
    m.tube(point(1.341, -0.604, 0), point(1.08, -0.124, 0), 0.012, silver, 8, metal);
    m.tube(point(1.341, -0.604, 0), point(1.52, -0.124, 0), 0.008, iron, 7, metal);
}

// A collapsible radio mast also carries the expedition pennant.
function gear(m: CampMesh) {
    const mast: Vec3 = [-0.839, 1.463, -0.061],
        joint: Vec3 = [-0.908, 2.207, -0.113],
        tip: Vec3 = [-0.939, 2.553, -0.137];
    m.tube(mast, joint, 0.013, iron, 9, metal);
    m.tube(joint, tip, 0.008, brass, 7, metal);
    for (let k = 0; k < 3; k++) {
        const center = v3.lerp(joint, tip, 0.56 + 0.158 * k);
        const spread = 0.143 - 0.031 * k;
        m.tube(v3.add(center, [-spread, 0, -0.025]), v3.add(center, [spread, 0, 0.025]), 0.0046, iron, 6, metal);
    }
    rope(m, tip, [-0.433, 2.023, -0.875], 0.146, 0.0031, iron);
    rope(m, joint, [-0.345, 2.242, -0.127], 0.084, 0.0028, iron);
    rope(m, joint, [-0.892, 1.493, 0.156], 0.04);
    const edge = (t: number): Vec3 => [
        -0.908 - 0.363 * t,
        2.187 + 0.046 * Math.sin(5.3 * t) - 0.074 * t,
        -0.107 + 0.036 * Math.sin(10 * t),
    ];
    for (let i = 0; i < 26; i++) {
        const a = edge(i / 26),
            b = edge((i + 1) / 26);
        const width = (t: number) => 0.135 - 0.123 * t;
        m.quad(
            a,
            b,
            v3.add(b, [0, -width((i + 1) / 26), 0]),
            v3.add(a, [0, -width(i / 26), 0]),
            i > 4 && i < 8 ? sail : ember,
            cloth
        );
    }

    m.grain = "vertical";
    for (const [x, z, y] of [
        [-0.723, 0.064, 1.524],
        [-0.535, 0.103, 1.524],
        [-0.699, 0.077, 1.661],
        [0.211, -0.463, 1.524],
    ] as const) {
        m.box([x, y, z], [0.17, 0.126, 0.158], pine);
        m.box([x, y + 0.062, z], [0.176, 0.015, 0.168], oak);
        m.box([x, y - 0.052, z], [0.176, 0.016, 0.161], oak);
        for (const s of [-1, 1]) {
            m.box([x + 0.055 * s, y, z], [0.014, 0.142, 0.169], iron, 0, metal);
            m.ell([x + 0.055 * s, y + 0.034, z + 0.085], [0.0037, 0.0037, 0.0037], brass, 0, 6, 4, metal);
        }
        for (let i = 0; i < 3; i++) m.box([x, y + 0.02 - 0.012 * i, z + 0.082], [0.037, 0.004, 0.003], hemp);
    }
    m.grain = undefined;
    // Spare oxygen bottles, wrapping and a coil of spare line.
    for (let k = 0; k < 3; k++) {
        const x = 0.166 + 0.093 * k;
        m.tube([x, 1.51, -0.102], [x, 1.51, -0.341], 0.043, k === 1 ? terracotta : iron, 12, metal);
        m.tube([x, 1.51, -0.102], [x, 1.51, -0.073], 0.024, brass, 8, metal);
        for (const z of [-0.269, -0.151]) m.tube([x, 1.51, z], [x, 1.51, z + 0.019], 0.046, hemp, 11, cloth);
    }
    for (let j = 0; j < 4; j++) {
        const point = (a: number): Vec3 => [
            -0.332 + 0.071 * Math.cos(a),
            1.469 + 0.011 * j + 0.002 * Math.sin(4 * a + j),
            0.109 + 0.063 * Math.sin(a),
        ];
        for (let i = 0; i < 16; i++) m.tube(point((TAU * i) / 16), point((TAU * (i + 1)) / 16), 0.006, hemp, 5);
    }
}

export function buildCamp(m: CampMesh) {
    deck(m);
    shelter(m);
    gear(m);
    expeditionShip(m);
    rope(m, [0.286, 1.525, -0.211], [0.862, 1.702, -0.049], 0.146, 0.008, iron);
    rope(m, [0.207, 1.518, -0.168], [0.814, 1.633, -0.087], 0.114, 0.005, terracotta);
}
