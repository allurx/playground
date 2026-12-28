/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { batch, createLeafCluster, createLeafMaterial, sequence } from "./garden.ts";
import { createParts } from "./parts.ts";
import { grain, createWindowGlass, type SceneSurfaces } from "./surfaces.ts";

const { sin, cos, PI } = Math;
const tau = 2 * PI;
type Point = [number, number, number];
type Parts = ReturnType<typeof createParts>;
const copper = 0xa05728,
    gold = 0xf4bd57,
    iron = 0x34465a,
    ivory = 0xffe7b9;
const timber = 0x723a1e,
    cedar = 0xb5622f,
    roof = 0x14727a,
    berry = 0xd43a23;
const up = new THREE.Vector3(0, 1, 0);

function rod(parts: Parts, color: number, start: Point, end: Point, r: number, tip = r, sides = 7) {
    const a = new THREE.Vector3(...start),
        b = new THREE.Vector3(...end);
    const middle = a.clone().lerp(b, 0.5);
    const direction = b.sub(a);
    const segment = parts.drum(color, r, direction.length(), tip, sides);
    return segment
        .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, direction.normalize()))
        .translate(middle.x, middle.y, middle.z);
}

function turn(path: [number, number][], segments = 36) {
    return new THREE.LatheGeometry(
        path.map(([r, y]) => new THREE.Vector2(r, y)),
        segments
    );
}

function globe(p: Parts, tint: number, x: number, y: number, z: number, r: number, h = r, d = r) {
    return p.paint(new THREE.SphereGeometry(1, 10, 7).scale(r, h, d), tint).translate(x, y, z);
}

function cable(parts: Parts, a: Point, b: Point, sag: number, r = 0.021, color = timber) {
    const start = new THREE.Vector3(...a),
        end = new THREE.Vector3(...b);
    const p = start.clone();
    for (let i = 1; i <= 12; i++) {
        const t = i / 12;
        const q = start.clone().lerp(end, t);
        q.y -= 4 * t * (1 - t) * sag;
        rod(parts, color, p.toArray(), q.toArray(), r, r, 4);
        p.copy(q);
    }
}

// Reuse the windmill's scanned materials. Moving assemblies keep separate
// transforms while the fixed architecture resolves to one draw per finish.
function workshop(surfaces: SceneSurfaces) {
    const wood = createParts(),
        stone = createParts(),
        trim = createParts(),
        paint = createParts(),
        glass = createParts();
    const metal = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.34,
        metalness: 0.28,
        bumpMap: grain,
        bumpScale: 0.016,
    });
    const enamel = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.69,
        map: grain,
        bumpMap: grain,
        bumpScale: 0.018,
    });
    const windows = createWindowGlass();
    windows.emissiveIntensity = 1.46;
    function assemble(group: THREE.Group) {
        group.add(
            wood.assemble(surfaces.beams),
            stone.assemble(surfaces.plaster),
            trim.assemble(metal),
            paint.assemble(enamel),
            glass.assemble(windows)
        );
    }
    return { wood, stone, trim, paint, glass, metal, enamel, windows, assemble };
}

// A sloping, fractured keel changes silhouette at every level. Cracks and
// moss repeat at smaller scales along the profile of the garden terraces.
function bedrock(surfaces: SceneSurfaces, rx: number, rz: number, height: number, level: number, seed: number) {
    const group = new THREE.Group(),
        random = sequence(seed);
    const rock = new THREE.IcosahedronGeometry(1, 1);
    const vertices = rock.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
        const x = vertices.getX(i),
            y = vertices.getY(i),
            z = vertices.getZ(i);
        const f = 1 + 0.126 * sin(7 * x - 4 * z) + 0.191 * cos(7 * y - 5 * z);
        vertices.setXYZ(i, x * f + 0.143 * y, y * (0.82 + 0.13 * sin(9 * x + 6 * y)) + 0.137 * x, z * f - 0.2 * y);
    }
    rock.computeVertexNormals();
    const cliffs = batch(rock, surfaces.pathStone);
    const leaves = batch(createLeafCluster("vine"), createLeafMaterial());
    const petals = batch(new THREE.OctahedronGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.87 }));
    const profile: [number, number][] = [
        [0, -height],
        [0.49, -height * 0.67],
        [0.71, -height * 0.43],
        [0.86, -height * 0.21],
        [0.962, -0.57],
        [1, -0.183],
        [0.948, 0.02],
        [0.72, 0.089],
        [0, 0.08],
    ];
    const land = turn(profile, 62);
    const p = land.getAttribute("position"),
        uv = land.getAttribute("uv");
    const shades: number[] = [];
    for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getX(i), p.getZ(i)),
            y = p.getY(i);
        const depth = -y / height;
        const f = 1 + 0.065 * sin(5 * a + seed) + 0.04 * cos(11 * a + seed * 0.75) + 0.055 * cos(7 * a - 5 * depth);
        const x = rx * p.getX(i) * f + depth * 0.94 * sin(seed),
            z = rz * p.getZ(i) * f + 0.67 * depth * cos(seed);
        const tint = new THREE.Color(y > -0.2 ? 0x88a545 : y > -0.59 ? 0x5e7734 : 0x948271).multiplyScalar(
            0.87 + 0.14 * sin(4 * x + z)
        );
        p.setXYZ(i, x, level + y + 0.31 * depth * p.getX(i), z);
        uv.setXY(i, x * 0.41 + y * 0.19, z * 0.45 + y * 0.52);
        shades.push(...tint.toArray());
    }
    land.setAttribute("color", new THREE.Float32BufferAttribute(shades, 3));
    land.computeVertexNormals();
    const turf = new THREE.Mesh(land, surfaces.cliff);
    turf.castShadow = turf.receiveShadow = true;
    group.add(turf);

    for (let i = 0; i < 55; i++) {
        const a = i * 2.39996;
        const f = 1 + 0.065 * sin(5 * a + seed) + 0.04 * cos(11 * a + seed * 0.75) + 0.055 * cos(7 * a);
        const x = rx * f * sin(a),
            z = rz * f * cos(a);
        const span = 0.49 + 0.42 * random();
        for (let j = 0; j < 4; j++) {
            const d = j * 0.171 + 0.041 + 0.017 * sin(a * 3 + j),
                tail = 1 - d * (0.754 + 0.145 * cos(4 * a + seed));
            const size = span * (0.74 + random() * 0.51);
            cliffs.add(
                j === 0 ? 0x817b57 : j === 3 ? 0x776864 : 0x98816d,
                [x * tail, level - 0.231 - d * height, z * tail],
                [size, size * (j === 3 ? 2.433 : 1.04), size * 0.9],
                [0.11 * cos(a), a, 0.15 * sin(i)]
            );
        }
        for (let j = 0; j < 3; j++) {
            const r = 0.253 + random() * 0.267,
                dx = (random() - 0.5) * 0.73,
                dz = (random() - 0.5) * 0.73;
            const hue = j % 3 ? 0x6d942c : 0x337548;
            leaves.add(
                hue,
                [x * 0.974 + dx, level + 0.132 - r * j * 0.12, z * 0.974 + dz],
                [r, r * 1.23, r],
                [0, a, j]
            );
            if (i % 4 === 0) continue;
            for (let k = 0; k < 4; k++) {
                const b = k * 2.4;
                const w = 0.038 + 0.059 * random();
                petals.add(
                    i % 3 ? (k % 2 ? 0xffc156 : 0xffe9ac) : 0xff8777,
                    [
                        x * 0.96 + dx + r * 0.51 * cos(b),
                        level + 0.23 + r * random() * 0.37,
                        z * 0.96 + dz + r * 0.51 * sin(b),
                    ],
                    [w, w * 0.89, w],
                    [0, b, j]
                );
            }
        }
        if (i % 3 === 0) {
            const l = 4 + Math.floor(9 * random());
            for (let j = 0; j < l; j++) {
                const r = 0.137 + 0.12 * (1 - j / l);
                leaves.add(
                    j % 3 ? 0x64872e : 0x44651b,
                    [x * 1.095 + 0.082 * sin(j * 1.7), level - j * 0.202, z * 1.095],
                    [r, r * 1.46, r],
                    [0, a, j * 0.88]
                );
            }
        }
    }
    group.add(cliffs.build(), leaves.build(), petals.build(false));
    return group;
}

function observatory(surfaces: SceneSurfaces) {
    const group = bedrock(surfaces, 5.7, 4.62, 5.61, -0.91, 772);
    const { wood, stone, trim, paint, glass, assemble, metal, enamel } = workshop(surfaces);
    const navy = 0x194771;
    // A suspended equatorial dial balances the clockwork above.
    for (const [r, y] of [
        [5.129, -3.81],
        [4.868, -4.755],
    ] as const) {
        trim.paint(
            new THREE.TorusGeometry(r, 0.074, 8, 64)
                .scale(1, 0.86, 1)
                .rotateX(PI * 0.5)
                .translate(0, y, 0),
            gold
        );
        for (let j = 0; j < 22; j++) {
            const a = (tau * j) / 22;
            trim.box(j % 2 ? copper : gold, 0.118, j % 2 ? 0.31 : 0.55, 0.156)
                .rotateY(a)
                .translate(r * sin(a), y, r * 0.86 * cos(a));
        }
    }
    trim.drum(copper, 1.61, 1.083, 2.75).translate(0, -5.79, 0);
    trim.drum(gold, 1.67, 0.162, 1.673).translate(0, -6.327, 0);
    globe(glass, 0x23eaef, 0, -6.619, 0, 1.19, 1.18, 1.19);
    for (let i = 0; i < 8; i++) {
        const a = (tau * i) / 8;
        rod(trim, copper, [5.129 * sin(a), -3.81, 4.41 * cos(a)], [4.868 * sin(a), -4.755, 4.187 * cos(a)], 0.069);
        rod(trim, copper, [4.868 * sin(a), -4.755, 4.187 * cos(a)], [1.552 * sin(a), -6.31, 1.552 * cos(a)], 0.069);
    }

    // Stepped marble foundations and a ring of backlit arched windows.
    stone.paint(
        turn(
            [
                [0, -1.22],
                [3.72, -1.22],
                [3.69, -0.53],
                [3.34, -0.51],
                [3.34, -0.331],
                [2.98, -0.32],
                [2.98, -0.16],
                [0, -0.16],
            ],
            48
        ),
        0xe2bd89
    );
    stone.drum(ivory, 2.559, 2.39, 2.487, 40).translate(0, 1, 0);
    for (const y of [-0.14, 0.28, 1.75, 2.02]) {
        trim.drum(y > 0.3 ? gold : copper, 2.72, 0.089, 2.72, 48).translate(0, y, 0);
    }
    for (let i = 0; i < 14; i++) {
        const a = (i * tau) / 14,
            x = sin(a) * 2.522,
            z = cos(a) * 2.522;
        function panel(p: Parts, tint: number, dx: number, y: number, dz: number, w: number, h: number, d: number) {
            p.box(tint, w, h, d).translate(dx, y, dz).rotateY(a).translate(x, 0, z);
        }
        panel(paint, navy, 0, 0.893, 0.036, 0.77, 1.208, 0.063);
        paint
            .drum(navy, 0.386, 0.082)
            .rotateX(PI / 2)
            .translate(0, 1.466, 0.042)
            .rotateY(a)
            .translate(x, 0, z);
        glass
            .drum(0xffdc90, 0.294, 0.044)
            .rotateX(PI / 2)
            .translate(0, 1.426, 0.084)
            .rotateY(a)
            .translate(x, 0, z);
        panel(glass, 0xffd689, 0, 0.92, 0.081, 0.586, 0.989, 0.052);
        for (const gap of [-0.302, 0, 0.302]) panel(trim, copper, gap, 0.941, 0.117, 0.034, 1.043, 0.032);
        for (const y of [0.445, 0.91, 1.423]) panel(trim, gold, 0, y, 0.121, 0.682, 0.044, 0.04);
        panel(stone, 0xd4a369, 0, 0.353, 0.081, 0.832, 0.113, 0.25);
        if (i === 0 || i === 7) {
            panel(wood, timber, 0, 0.537, 0.143, 0.958, 1.367, 0.19);
            for (const side of [-1, 1]) {
                panel(paint, 0x186869, side * 0.181, 0.52, 0.256, 0.338, 1.239, 0.055);
                panel(trim, gold, side * 0.181, 0.183, 0.298, 0.347, 0.043, 0.037);
                panel(trim, gold, side * 0.181, 0.864, 0.298, 0.347, 0.043, 0.037);
                panel(trim, gold, side * 0.073, 0.597, 0.311, 0.052, 0.113, 0.042);
            }
            panel(stone, ivory, 0, 1.229, 0.201, 1.054, 0.117, 0.39);
        }
        const t = a + PI / 14;
        stone.drum(0xf4deae, 0.123, 1.92, 0.096, 12).translate(2.624 * sin(t), 0.948, 2.624 * cos(t));
        for (const y of [0.203, 1.785]) trim.drum(gold, 0.143, 0.113).translate(2.624 * sin(t), y, 2.624 * cos(t));
    }

    const dome = new THREE.Group(),
        roofParts = createParts(),
        gilding = createParts();
    const curve: [number, number][] = [
        [0, 1.95],
        [2.77, 1.95],
        [2.821, 2.094],
        [2.499, 2.24],
        [2.363, 2.77],
        [2.126, 3.31],
        [1.769, 3.769],
        [1.208, 4.19],
        [0.631, 4.478],
        [0.19, 4.614],
        [0, 4.648],
    ];
    roofParts.paint(turn(curve, 64), navy);
    for (let i = 0; i < 22; i++) {
        const a = (i * tau) / 22;
        const points = curve.map(([r, y]): Point => [r * sin(a), y, r * cos(a)]);
        let previous: Point | undefined;
        for (const p of points) {
            if (previous) rod(gilding, gold, previous, p, 0.044, 0.036, 6);
            previous = p;
        }
    }
    gilding.drum(gold, 2.873, 0.114, 2.868, 64).translate(0, 2.104, 0);
    gilding.drum(gold, 0.314, 0.283, 0.237, 22).translate(0, 4.629, 0);
    globe(gilding, gold, 0, 4.925, 0, 0.227);
    dome.add(roofParts.assemble(enamel), gilding.assemble(metal));
    group.add(dome);

    // The brass tube and the dome sweep together, keeping the objective aligned.
    const telescope = createParts(),
        lens = createParts();
    for (const [start, end, r, c] of [
        [1.71, 3.762, 0.503, copper],
        [3.57, 4.98, 0.439, gold],
        [4.82, 5.64, 0.407, copper],
        [5.55, 5.93, 0.512, gold],
    ] as const) {
        telescope.drum(c, r, end - start, r * 0.97, 24).translate(0, (start + end) * 0.5, 0);
        for (const d of [start, end]) telescope.drum(iron, r + 0.041, 0.094, r + 0.041, 24).translate(0, d, 0);
    }
    lens.paint(new THREE.SphereGeometry(0.439, 36, 16).scale(1, 0.29, 1).translate(0, 5.993, 0), 0x1b71ae);
    for (const t of [2.721, 2.89, 3.064, 4.313, 4.447, 4.581]) {
        const r = t < 3.44 ? 0.491 : 0.435;
        telescope.drum(0xfcc778, r + 0.021, 0.041, r + 0.021, 36).translate(0, t, 0);
    }
    for (let i = 0; i < 14; i++) {
        const a = (tau * i) / 14;
        telescope.drum(gold, 0.031, 0.268, 0.031, 6).translate(0.51 * cos(a), 5.771, 0.51 * sin(a));
    }
    const scope = new THREE.Group();
    scope.add(
        telescope.assemble(metal),
        lens.assemble(
            new THREE.MeshStandardMaterial({
                vertexColors: true,
                roughness: 0.17,
                metalness: 0.28,
                emissive: 0x053476,
                emissiveIntensity: 0.46,
            })
        )
    );
    scope.position.set(0, 2.123, 0);
    scope.rotation.set(1.074, -0.616, 0, "YXZ");
    dome.add(scope);

    // A broad staircase spans the three raised terraces.
    for (let i = 0; i < 10; i++) {
        const z = 2.91 + i * 0.171;
        wood.box(i % 3 ? cedar : timber, 1.68 + i * 0.095, 0.143, 0.219).translate(0, -0.176 - i * 0.071, z);
        if (i % 3 === 0)
            for (const s of [-1, 1])
                trim.drum(gold, 0.051, 0.59).translate(s * (0.764 + i * 0.044), 0.112 - i * 0.071, z);
    }
    for (const side of [-1, 1]) rod(trim, copper, [side * 0.764, 0.388, 2.855], [side * 1.198, -0.24, 4.538], 0.056);
    // The meridian arcs share bronze pivots. They swing clear of the
    // dome and the objective, even when the telescope pans left.
    const radius = 4.484,
        yAxis = 2.176,
        zAxis = -1.68;
    for (const sign of [-1, 1]) {
        const x = sign * radius;
        stone.drum(0xdbb487, 0.794, 2.865, 0.599, 20).translate(x, 0.532, zAxis);
        for (const y of [-0.57, 0.037, 1.327, 1.855])
            trim.drum(y === 0.037 ? copper : gold, 0.805, 0.098, 0.805, 20).translate(x, y, zAxis);
        paint.drum(navy, 0.693, 0.337, 0.75, 20).translate(x, 1.58, zAxis);
        for (let i = 0; i < 9; i++) {
            const a = (tau * i) / 9;
            const place = (p: Parts, color: number, y: number, w: number, h: number, d: number) => {
                p.box(color, w, h, 0.086)
                    .rotateY(a)
                    .translate(x + d * sin(a), y, zAxis + d * cos(a));
            };
            place(wood, timber, 0.708, 0.33, 0.914, 0.711);
            place(glass, 0xffda88, 0.722, 0.204, 0.724, 0.759);
            place(trim, gold, 0.739, 0.253, 0.06, 0.812);
            place(trim, gold, 1.589, 0.053, 0.321, 0.737);
        }
        trim.drum(iron, 0.442, 0.764, 0.442, 32)
            .rotateZ(PI / 2)
            .translate(x, yAxis, zAxis);
        for (const s of [-1, 1]) {
            trim.drum(gold, 0.367, 0.102, 0.367, 24)
                .rotateZ(PI / 2)
                .translate(x + 0.413 * s, yAxis, zAxis);
            globe(trim, copper, x + 0.45 * s, yAxis, zAxis, 0.131, 0.244, 0.244);
        }
    }
    assemble(group);

    const orbits = [0, 1, 2].map((i) => {
        const frame = new THREE.Group(),
            brass = createParts();
        const r = radius + 0.286 * i;
        const arc = new THREE.TorusGeometry(r, 0.079, 8, 88, PI).scale(radius / r, 1, 1);
        brass.paint(arc, i === 1 ? copper : gold);
        for (let j = 0; j < 37; j++) {
            const a = (PI * j) / 36;
            brass
                .box(gold, j % 3 === 0 ? 0.278 : 0.147, 0.043, 0.119)
                .rotateZ(a)
                .translate(radius * cos(a), r * sin(a), 0);
        }
        const moon = new THREE.Group();
        const body = new THREE.Mesh(
            new THREE.SphereGeometry(0.396, 28, 16),
            new THREE.MeshStandardMaterial({
                color: i === 1 ? 0x41b5ec : i === 0 ? 0xff8143 : 0xffcd56,
                roughness: 0.31,
                metalness: 0.13,
                emissive: i === 1 ? 0x1d77ba : 0x9a3112,
                emissiveIntensity: 0.27,
            })
        );
        const orbit = new THREE.Mesh(
            new THREE.TorusGeometry(0.59, 0.033, 6, 36),
            new THREE.MeshStandardMaterial({ color: 0xf8b537, metalness: 0.31, roughness: 0.27 })
        );
        orbit.rotation.set(1.33, 0.13, i);
        moon.add(body, orbit);
        frame.add(brass.assemble(metal), moon);
        frame.position.set(0, yAxis, zAxis);
        frame.rotation.x = (i - 1) * 0.62;
        group.add(frame);
        return (time: number) => {
            const angle = PI * 0.5 + (1.218 - 0.089 * i) * sin(time * (0.1 + 0.016 * i) + 1.19 + 2.016 * i);
            moon.position.set(radius * cos(angle), r * sin(angle), 0);
            moon.rotation.z = 0.51 * sin(time * 0.72 + i);
        };
    });
    return {
        name: "星轨天文台",
        group,
        offset: new THREE.Vector3(4.24, 7.542, 30),
        min: 12,
        detail: {
            name: "观星镜",
            delta: new THREE.Vector3(-0.81, 3.37, 1.539),
            offset: new THREE.Vector3(7.05, 4.77, 13.86),
            min: 13.7,
        },
        update(time: number) {
            dome.rotation.y = 0.246 * sin(time * 0.14);
            for (const move of orbits) move(time);
        },
    };
}

// The market canopies follow the same hanging lantern line as the paths.
function treeMarket(surfaces: SceneSurfaces) {
    const group = bedrock(surfaces, 5.83, 4.267, 5.706, -1.213, 977);
    const { wood, stone, trim, paint, glass, assemble, windows } = workshop(surfaces);
    const random = sequence(413);
    const foliage = batch(createLeafCluster("vine"), createLeafMaterial());
    const crown = batch(
        new THREE.IcosahedronGeometry(1),
        new THREE.MeshStandardMaterial({ map: grain, roughness: 0.89 })
    );
    const fruit = batch(new THREE.IcosahedronGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.52 }));
    const lampMaterial = new THREE.MeshStandardMaterial({
        color: 0xffda77,
        emissive: 0xff5a09,
        emissiveIntensity: 1.6,
    });
    const lamp = batch(new THREE.SphereGeometry(1, 8, 6), lampMaterial);
    const knots: [number, number, number, number][] = [
        [-4.23, 5.11, -0.78, 1.66],
        [-3.693, 5.191, 1.493, 1.53],
        [-2.111, 6.21, 0.69, 1.853],
        [-1.56, 5.92, -2.31, 1.721],
        [0.815, 6.816, -0.614, 2.269],
        [0.683, 6.02, 1.69, 1.485],
        [2.813, 5.51, 1.523, 1.903],
        [3.817, 5.144, -1.105, 2.038],
        [1.413, 4.88, -2.416, 1.764],
    ];

    // The trunk curves in one continuous surface, with broad buttresses
    // tapering into smaller furrows as the canopy catches more sun.
    const bole = new THREE.CylinderGeometry(0.397, 1.384, 7.712, 38, 32);
    const bark = bole.getAttribute("position");
    for (let i = 0; i < bark.count; i++) {
        const t = bark.getY(i) / 7.712 + 0.5;
        const a = Math.atan2(bark.getZ(i), bark.getX(i));
        const grain = 1 + 0.093 * sin(7 * a + 3 * t) + 0.072 * cos(13 * a - 5 * t) + 0.204 * (1 - t) ** 3 * cos(9 * a);
        bark.setXYZ(
            i,
            bark.getX(i) * grain + 0.242 * sin(t * 7),
            bark.getY(i) + 2.528,
            bark.getZ(i) * grain - 0.617 + 0.179 * cos(t * 6)
        );
    }
    bole.computeVertexNormals();
    wood.paint(bole, timber);
    for (let i = 0; i < 15; i++) {
        const a = (tau * i) / 15;
        rod(wood, 0x803d21, [0.19, 0.985, -0.782], [2.012 * sin(a), -1.31, 1.778 * cos(a) - 0.682], 0.334, 0.192, 8);
        const x = 5.371 * sin(a),
            z = 4.078 * cos(a);
        const end: Point = [x * 0.942, -3.654 - 1.635 * cos(a * 4) ** 2, z * 0.996];
        const edge: Point = [x * 0.977, -1.391, z * 0.978];
        rod(wood, 0x844922, edge, end, 0.263, 0.083, 7);
        if (i % 2) {
            const y = end[1] - 0.897;
            rod(trim, iron, end, [end[0], y, end[2]], 0.021);
            lamp.add(0xff8c2f, [end[0], y, end[2]], [0.224, 0.414, 0.224]);
            trim.drum(gold, 0.163, 0.108, 0.163, 7).translate(end[0], y - 0.361, end[2]);
        }
    }
    // Old branches fork beneath dense inner crowns. Hundreds of leaf fans
    // catch the sun along their edges, leaving gaps to the pathways below.
    for (const [x, y, z, r] of knots) {
        const elbow: Point = [x * 0.537, y - 0.714, z * 0.614];
        rod(wood, 0x883e22, [0, 3.461, -0.73], elbow, 0.427, 0.263);
        rod(wood, timber, elbow, [x, y, z], 0.29, 0.136);
        for (let i = 0; i < 10; i++) {
            const a = i * 2.39996;
            const width = r * (0.429 + random() * 0.19);
            const level = Math.sqrt(i / 10);
            const px = x + r * cos(a) * level * 0.839,
                pz = z + r * sin(a) * level * 0.738;
            const py = y + 0.41 * (1 - level) + 0.22 * random();
            const hue = i % 7 === 0 ? 0xdd7248 : i % 3 === 0 ? 0xde5245 : 0xb23142;
            crown.add(hue, [px, py, pz], [width * 0.74, width * 0.42, width * 0.63], [0.171, a, 0]);
            for (let j = 0; j < 3; j++) {
                const d = a + (j * tau) / 3;
                foliage.add(
                    j % 3 === 0 ? 0xf5a05f : j % 2 ? 0xff6762 : 0xff7264,
                    [px + 0.586 * width * cos(d), py + 0.117 * width, pz + 0.51 * width * sin(d)],
                    [width * 0.944, width * 0.873, width * 0.873],
                    [0.19, d, 0.31]
                );
            }
        }
    }

    function strand(a: Point, b: Point, sag: number) {
        cable(wood, a, b, sag, 0.02);
        for (let i = 1; i < 7; i++) {
            const t = i / 7;
            const p = new THREE.Vector3(...a).lerp(new THREE.Vector3(...b), t);
            p.y -= sag * 4 * t * (1 - t);
            const y = p.y - 0.316 - 0.178 * sin(i * 7);
            rod(trim, iron, p.toArray(), [p.x, y, p.z], 0.012);
            lamp.add(i % 3 ? 0xffe38a : 0xff8934, [p.x, y, p.z], [0.109, 0.16, 0.109]);
            for (const h of [-0.146, 0.146]) trim.drum(copper, 0.083, 0.042, 0.083, 7).translate(p.x, y + h, p.z);
        }
    }

    // Round, suspended cottages hang in cradles between the old limbs.
    function nest(x: number, y: number, z: number, r: number, tint: number) {
        const base: Point = [x, y, z];
        const roofline: [number, number][] = [
            [0, -0.047],
            [1.224, 0],
            [1.083, 0.146],
            [0.935, 0.406],
            [0.619, 0.616],
            [0.287, 0.74],
            [0.053, 1.07],
        ];
        wood.drum(cedar, r * 1.18, 0.22, r * 1.27, 18).translate(...base);
        stone.drum(ivory, r * 0.89, 1.649, r * 0.73, 16).translate(x, y + 0.86, z);
        paint.paint(
            turn(roofline, 24)
                .scale(r, 1.237, r)
                .translate(x, y + 1.68, z),
            tint
        );
        globe(trim, gold, x, y + 3.028, z, 0.119, 0.184, 0.119);
        for (let i = 0; i < 10; i++) {
            const a = (tau * i) / 10;
            const dx = r * sin(a),
                dz = r * cos(a);
            const place = (p: Parts, c: number, d: number, h: number, w: number, height: number, depth: number) => {
                p.box(c, w, height, depth)
                    .rotateY(a)
                    .translate(x + d * dx, y + h, z + d * dz);
            };
            place(wood, 0x84371e, 0.787, 0.884, 0.413, 0.861, 0.227);
            place(trim, gold, 0.862, 0.473, 0.466, 0.057, 0.161);
            place(trim, copper, 0.862, 1.263, 0.508, 0.067, 0.149);
            let rib: Point = [x + 1.224 * dx, y + 1.68, z + 1.224 * dz];
            for (const [rad, level] of roofline.slice(2)) {
                const q: Point = [x + dx * rad, y + 1.68 + 1.237 * level, z + dz * rad];
                rod(trim, gold, rib, q, 0.025, 0.025, 5);
                rib = q;
            }
            place(glass, 0xffdf86, 0.901, 0.891, 0.284, 0.614, 0.046);
            place(trim, gold, 0.923, 0.899, 0.309, 0.045, 0.041);
            place(wood, timber, 1.166, 0.316, 0.047, 0.517, 0.082);
            const next = a + tau / 10;
            rod(
                wood,
                cedar,
                [x + dx * 1.166, y + 0.564, z + dz * 1.166],
                [x + r * sin(next) * 1.166, y + 0.564, z + r * cos(next) * 1.166],
                0.046
            );
            if (i % 2 === 0) {
                rod(wood, timber, [x, y - 0.923, z], [x + dx * 1.045, y - 0.02, z + dz * 1.045], 0.052);
                rod(
                    wood,
                    timber,
                    [x + dx * 1.143, y, z + dz * 1.143],
                    [x + dx * 0.883, y + 1.66, z + dz * 0.883],
                    0.037
                );
            }
        }
        rod(wood, timber, [x, y - 0.861, z], [0, y - 1.143, -0.715], 0.17, 0.32);
    }
    // A narrow footbridge joins the raised porches across the trunk.
    for (let i = 0; i < 18; i++) {
        const t = i / 17,
            x = -1.98 + t * 4.06;
        const y = 1.081 + t * 0.189 - 0.32 * 4 * t * (1 - t),
            z = 1.459 - 0.49 * t;
        wood.box(i % 3 ? cedar : timber, 0.231, 0.109, 0.629)
            .rotateY(0.12)
            .translate(x, y, z);
        if (i % 3 === 0) rod(wood, cedar, [x, y, z + 0.256], [x, y + 0.443, z + 0.256], 0.034);
    }
    cable(wood, [-1.98, 1.524, 1.715], [2.08, 1.713, 1.225], 0.32, 0.034, 0xffc279);
    nest(-2.874, 1.105, 0.581, 1.32, roof);
    nest(2.897, 1.31, 0.003, 1.17, 0x2b5681);
    nest(0.657, 0.614, -2.747, 1.093, 0xdd7633);
    strand([-2.87, 2.786, 1.882], [2.842, 2.994, 1.21], 0.588);
    strand([-3.61, 2.753, -0.33], [0.695, 2.317, -3.62], 0.574);

    // Market stalls with scalloped fabric, spice bowls and open fruit crates.
    for (const [x, z, a, tint] of [
        [-3.612, 1.991, 0.34, berry],
        [0.049, 2.628, 0, roof],
        [3.323, 1.543, -0.36, 0xd99228],
    ] as const) {
        const at = (u: number, v: number, w: number): Point => [
            x + u * cos(a) + w * sin(a),
            v,
            z + w * cos(a) - u * sin(a),
        ];
        for (const s of [-1, 1]) {
            for (const j of [-1, 1])
                rod(wood, cedar, at(s * 0.969, -1.23, j * 0.407), at(s * 0.969, 0.701 - j * 0.104, j * 0.407), 0.064);
        }
        wood.box(cedar, 2.117, 0.694, 0.815)
            .rotateY(a)
            .translate(...at(0, -0.851, 0));
        wood.box(timber, 2.274, 0.143, 0.972)
            .rotateY(a)
            .translate(...at(0, -0.484, 0));
        for (let j = 0; j < 9; j++) {
            const u = -0.962 + j * 0.242,
                c = j % 2 ? ivory : tint;
            paint
                .box(c, 0.244, 0.083, 1.544)
                .rotateX(0.25)
                .rotateY(a)
                .translate(...at(u, 0.668, 0));
            paint
                .drum(c, 0.122, 0.045, 0.122, 10)
                .rotateX(PI / 2)
                .rotateY(a)
                .translate(...at(u, 0.429, 0.739));
            paint
                .box(c, 0.241, 0.136, 0.063)
                .rotateY(a)
                .translate(...at(u, 0.49, 0.738));
            wood.box(0xa5502b, 0.211, 0.58, 0.069)
                .rotateY(a)
                .translate(...at(u * 0.95, -0.816, 0.412));
        }
        for (let j = 0; j < 3; j++) {
            const u = (j - 1) * 0.673;
            wood.drum(0x853f21, 0.168, 0.18, 0.307, 10).translate(...at(u, -0.334, 0.116));
            for (let k = 0; k < 31; k++) {
                const t = 2.39996 * k,
                    d = 0.247 * Math.sqrt(k / 31);
                const r = 0.061 + random() * 0.035;
                fruit.add(
                    j === 0 ? (k % 4 ? 0xff9b1a : 0xfc4b23) : j === 1 ? 0x93b42c : 0xbd1736,
                    at(u + cos(t) * d, -0.112 - 0.629 * d, sin(t) * d + 0.116),
                    [r, r, r]
                );
            }
        }
        lamp.add(0xffcc62, at(-0.981, 0.128, 0.41), [0.146, 0.229, 0.146]);
        for (const side of [-1, 1]) {
            rod(trim, copper, at(side * 0.986, -0.621, 0.414), at(side * 0.986, 0.526, 0.414), 0.038);
            rod(wood, timber, at(-1.053, -0.85, side * 0.437), at(1.053, -0.85, side * 0.437), 0.042);
        }
        for (let i = 0; i < 5; i++) {
            const u = -0.834 + i * 0.411;
            const parcel = i % 2 ? 0xcc7e2f : 0x337b62;
            const c = at(u, -0.832, 0.586);
            paint.drum(parcel, 0.141, 0.422, 0.183, 9).translate(...c);
            trim.drum(gold, 0.194, 0.037, 0.194, 9).translate(c[0], -0.639, c[2]);
            globe(wood, copper, c[0], -0.591, c[2], 0.166, 0.066, 0.166);
        }
    }
    assemble(group);
    const lights = lamp.build(false);
    group.add(foliage.build(), crown.build(), lights, fruit.build());
    // Wind carries a handful of blossoms off the high canopy.
    const petals = new THREE.InstancedMesh(
        new THREE.OctahedronGeometry(),
        new THREE.MeshStandardMaterial({ color: 0xff9383 }),
        88
    );
    petals.frustumCulled = false;
    group.add(petals);
    const petal = new THREE.Object3D();
    return {
        name: "绯树灯市",
        group,
        offset: new THREE.Vector3(5.27, 5.19, 30.94),
        min: 12.4,
        detail: {
            name: "树屋集市",
            delta: new THREE.Vector3(-0.11, 1.14, 2.26),
            offset: new THREE.Vector3(-3.79, 1.066, 13.67),
            min: 11.37,
        },
        update(time: number) {
            for (let i = 0; i < petals.count; i++) {
                const t = (i * 0.618034 + 0.091 * time) % 1;
                const a = i * 2.39996 + t * 0.38;
                petal.position.set(
                    (4.958 + cos(7 * i)) * sin(a) + t * 0.724,
                    5.75 - t * 7.574,
                    (3.154 + sin(i)) * cos(a)
                );
                petal.rotation.set(a + t * 4.43, i, time + i);
                petal.scale.set(0.088, 0.021, 0.049).multiplyScalar(sin(PI * t));
                petal.updateMatrix();
                petals.setMatrixAt(i, petal.matrix);
            }
            petals.instanceMatrix.needsUpdate = true;
            windows.emissiveIntensity = 1.64 + 0.24 * sin(time * 2.19);
            lampMaterial.emissiveIntensity = 1.842 + 0.35 * sin(time * 2.84);
        },
    };
}

function harbour(surfaces: SceneSurfaces) {
    const group = bedrock(surfaces, 4.976, 3.876, 4.778, -1.527, 24);
    const { wood, trim, stone, paint, glass, assemble, enamel, metal } = workshop(surfaces);
    // Pier supports continue below the cliff. The timber truss and outriggers
    // carry the landing platform well beyond the stone shelf.
    for (let i = 0; i < 37; i++) {
        const x = -5.173 + i * 0.292;
        wood.box(i % 4 ? 0x94552e : 0x754524, 0.276, 0.167, 2.285).translate(x, -1.202, 2.316);
        if (i % 4) continue;
        for (const z of [1.302, 3.315]) {
            wood.box(0x73421c, 0.197, 2.21, 0.213).translate(x, -1.827, z);
            trim.drum(iron, 0.163, 0.129, 0.163, 10).translate(x, -0.771, z);
            rod(wood, timber, [x, -2.818, z], [x * 0.67, -1.266, z * 0.68], 0.143);
        }
    }
    for (const z of [1.302, 3.315]) {
        wood.box(cedar, 10.89, 0.253, 0.264).translate(0, -1.427, z);
        for (let i = 0; i < 9; i++) {
            const x = -5.173 + i * 1.168;
            cable(wood, [x, -0.81, z], [x + 1.168, -0.81, z], 0.181, 0.034, 0xe0b574);
        }
    }

    // Four tapering legs converge under the signal platform.
    const towerX = -3.837,
        towerZ = -2.371;
    stone.drum(0xbf9d74, 1.668, 0.927, 1.618, 14).translate(towerX, -1.153, towerZ);
    stone.drum(0x8f7758, 0.361, 2.165, 1.67, 14).translate(towerX, -2.697, towerZ);
    const level = (a: number, t: number): Point => [
        towerX + (1.48 - 0.77 * t) * sin(a),
        -0.751 + 5.189 * t,
        towerZ + (1.48 - 0.77 * t) * cos(a),
    ];
    for (let i = 0; i < 4; i++) {
        const a = PI * 0.5 * i + PI * 0.25;
        rod(wood, timber, level(a, 0), level(a, 1), 0.18, 0.102, 8);
        for (let j = 0; j < 4; j++) {
            const b = a + PI * 0.5,
                t = j / 4;
            rod(trim, 0xc57032, level(a, t), level(b, t), 0.083);
            rod(trim, iron, level(a, t), level(b, t + 0.25), 0.063);
            rod(trim, iron, level(b, t), level(a, t + 0.25), 0.051);
        }
    }
    trim.drum(iron, 1.167, 0.224, 1.309, 24).translate(towerX, 4.421, towerZ);
    paint.drum(berry, 0.822, 1.165, 0.829, 18).translate(towerX, 5.036, towerZ);
    for (let j = 0; j < 8; j++) {
        const a = (tau * j) / 8;
        glass
            .box(0xffde85, 0.519, 0.548, 0.138)
            .rotateY(a)
            .translate(towerX + 0.796 * sin(a), 5.114, towerZ + 0.796 * cos(a));
        trim.drum(copper, 0.049, 0.676, 0.049, 8).translate(towerX + 1.191 * sin(a), 4.814, towerZ + 1.191 * cos(a));
    }
    trim.paint(new THREE.TorusGeometry(1.187, 0.049, 6, 32).rotateX(PI / 2), gold).translate(towerX, 5.114, towerZ);
    paint.drum(roof, 1.127, 0.77, 0.216, 24).translate(towerX, 5.973, towerZ);
    trim.drum(gold, 0.053, 1.07, 0.04, 8).translate(towerX, 6.743, towerZ);
    globe(trim, gold, towerX, 7.327, towerZ, 0.116);

    // A hoist lowers a cargo sling below the edge of the pier.
    for (const side of [-1, 1]) {
        rod(wood, timber, [side * 3.99, -2.844, 2.81], [side * 3.64, -2.819, 4.589], 0.104);
        rod(wood, timber, [side * 3.581, -2.177, 1.545], [side * 3.64, -2.819, 4.589], 0.085);
    }
    rod(wood, timber, [-3.64, -2.819, 4.589], [3.64, -2.819, 4.589], 0.117);
    const cargo = new THREE.Group();
    const frame = createParts(),
        barrel = createParts();
    for (let i = 0; i < 3; i++) {
        const x = (i - 1) * 0.747;
        barrel.drum(cedar, 0.371, 0.949, 0.367, 14).translate(x, 0, 0);
        for (const y of [-0.326, 0.326]) frame.drum(iron, 0.39, 0.081, 0.39, 14).translate(x, y, 0);
        globe(frame, gold, x, 0.482, 0, 0.112, 0.05, 0.112);
    }
    barrel.box(timber, 2.486, 0.119, 0.858).translate(0, -0.548, 0);
    for (const x of [-0.945, 0.945]) {
        for (const z of [-0.381, 0.381]) rod(frame, copper, [x, -0.58, z], [x, 0.481, 0], 0.039);
    }
    cargo.add(barrel.assemble(surfaces.beams), frame.assemble(metal));
    const cables = [-0.945, 0.945].map((x) => {
        const line = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 1, 6), surfaces.fenceWood);
        line.position.set(x - 1.6, 0, 4.589);
        return line;
    });
    group.add(cargo, ...cables);

    // Stacked freight leaves a clear passage between the mooring lines.
    const crates = sequence(3827);
    for (let i = 0; i < 12; i++) {
        const x = -4.368 + (i % 6) * 1.472,
            z = i < 6 ? 0.66 : -1.81;
        if (x < -2.6 || i % 4 === 0) continue;
        const h = 0.629 + crates() * 0.611;
        for (const s of [-1, 1]) {
            rod(wood, timber, [x - 0.478, -1.417, z + s * 0.536], [x + 0.478, -1.389 + h, z + s * 0.536], 0.052);
            for (const k of [-1, 1])
                wood.box(0x6a3617, 0.09, h, 0.092).translate(x + 0.517 * k, -1.422 + h * 0.5, z + 0.475 * s);
            trim.box(iron, 0.066, h + 0.057, 1.113).translate(x + s * 0.389, -1.415 + h * 0.5, z);
        }
        wood.box(0xb17a44, 1.106, h, 1.014).translate(x, -1.422 + h * 0.5, z);
        for (const s of [-1, 1]) {
            trim.box(copper, 0.091, h + 0.032, 1.065).translate(x + 0.383 * s, -1.401 + h * 0.5, z);
            wood.box(cedar, 1.154, 0.116, 1.047).translate(x, s === 1 ? -1.447 + h : -1.372, z);
        }
    }
    assemble(group);

    const ship = new THREE.Group(),
        silk = createParts(),
        spars = createParts(),
        cabin = createParts(),
        lights = createParts();
    // Each gore is stitched from a double-curved panel. The cords run
    // along the raised seam between the ivory and turquoise stripes.
    const hull = new THREE.SphereGeometry(1, 64, 36);
    const p = hull.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
            y = p.getY(i),
            z = p.getZ(i);
        const a = Math.atan2(z, y);
        const girth = 1.928 * (1 + 0.102 * x) * (0.984 + 0.016 * cos(16 * a));
        p.setXYZ(i, 4.94 * x, y * girth, z * girth * 0.907);
    }
    hull.computeVertexNormals();
    silk.paint(hull, 0xffe6b7);
    const skin = (a: number, t: number, d = 1): Point => {
        const r = 1.93 * (1 + 0.102 * cos(t)) * sin(t) * d;
        return [4.944 * cos(t), r * cos(a), r * 0.907 * sin(a)];
    };
    for (let j = 0; j < 16; j++) {
        const a = (tau * j) / 16;
        const panel = new THREE.PlaneGeometry(1, 1, 4, 29);
        const uv = panel.getAttribute("uv"),
            v = panel.getAttribute("position");
        for (let i = 0; i < v.count; i++) {
            const t = PI * (0.059 + 0.875 * uv.getY(i));
            const angle = a + 0.383 * (1 - uv.getX(i));
            const q = skin(angle, t, 1.003 + 0.045 * sin(PI * uv.getX(i)));
            v.setXYZ(i, ...q);
        }
        panel.computeVertexNormals();
        silk.paint(panel, j % 4 === 0 ? 0x206985 : j % 4 === 2 ? 0xea8833 : 0xffefc8);
        for (let k = 0; k < 18; k++)
            rod(spars, 0xbd874b, skin(a, (k * PI) / 18), skin(a, ((k + 1) * PI) / 18), 0.024, 0.024, 5);
    }
    for (const t of [0.422, 0.74, 1.104, PI - 1.104, PI - 0.74, PI - 0.422]) {
        const r = 2.012 * (1 + 0.102 * cos(t)) * sin(t);
        spars
            .paint(new THREE.TorusGeometry(r, 0.04, 6, 46).scale(0.908, 1, 1).rotateY(PI * 0.5), gold)
            .translate(4.947 * cos(t), 0, 0);
    }
    // Varnished insignia on both sides of the envelope.
    for (const side of [-1, 1]) {
        const z = side * 1.811;
        spars
            .drum(iron, 0.688, 0.109, 0.688, 36)
            .rotateX(PI / 2)
            .translate(0.281, 0, z);
        spars.paint(new THREE.TorusGeometry(0.598, 0.038, 6, 36), gold).translate(0.281, 0, z + side * 0.064);
        for (let j = 0; j < 8; j++) {
            const a = (tau * j) / 8;
            spars
                .drum(gold, 0.107, j % 2 ? 0.533 : 0.922, 0.009, 4)
                .translate(0, j % 2 ? 0.113 : 0.186, 0)
                .rotateZ(a)
                .translate(0.281, 0, z + side * 0.139);
        }
        globe(lights, 0xffb83b, 0.281, 0, z + side * 0.213, 0.126);
    }
    for (const side of [-1, 1]) {
        globe(spars, gold, 4.895 * side, 0, 0, 0.211, 0.337, 0.337);
        // Paired rudders and the small fins share a swept leading edge.
        for (const pitch of [0, PI / 2]) {
            const tail = new THREE.BoxGeometry(1, 1, 0.099);
            const v = tail.getAttribute("position");
            for (let k = 0; k < v.count; k++) {
                const t = v.getY(k) + 0.5;
                v.setXYZ(
                    k,
                    -3.991 + v.getX(k) * (2.052 - 0.912 * t) - 1.124 * t,
                    (0.234 + 2.064 * t) * side,
                    v.getZ(k)
                );
            }
            tail.computeVertexNormals();
            silk.paint(tail.rotateX(pitch), berry);
            const vector = (x: number, y: number): Point => [x, y * side * cos(pitch), y * side * sin(pitch)];
            rod(spars, gold, vector(-2.963, 0.236), vector(-4.55, 2.297), 0.072, 0.032);
            rod(spars, gold, vector(-5.017, 0.236), vector(-5.686, 2.297), 0.081, 0.048);
        }
        for (const x of [-2.151, -1.117, 1.117, 2.151]) {
            rod(spars, timber, [x, -1.248, side * 1.126], [x * 0.902, -2.819, side * 0.509], 0.032);
        }
    }
    for (const side of [-1, 1]) {
        rod(spars, iron, [-1.29, -3.145, side * 0.518], [-2.791, -2.664, side * 0.841], 0.112, 0.067);
        rod(spars, gold, [-2.48, -2.706, side * 0.381], [-2.791, -2.664, side * 0.841], 0.116, 0.091);
        for (let i = 0; i < 8; i++) {
            const t = i / 7,
                x = t * 4.617 - 2.303;
            const z = side * (0.81 - 0.32 * (1 - 2 * t) ** 4);
            rod(spars, gold, [x, -2.92, z], [x, -2.517, z], 0.035);
        }
        cable(spars, [-2.31, -2.54, side * 0.612], [2.31, -2.54, side * 0.612], 0.164, 0.021);
    }
    for (let i = 0; i < 23; i++) {
        const t = (i - 11) / 11;
        const w = 0.821 - 0.622 * t ** 4;
        const h = 0.577 - 0.354 * t * t;
        cabin.box(i % 3 ? cedar : 0x8e481a, 0.234, h, w * 2).translate(t * 2.59, -3.159 + t * t * 0.181, 0);
        spars.box(gold, 0.235, 0.064, w * 2 + 0.055).translate(t * 2.59, -2.878 + t * t * 0.124, 0);
    }
    cabin.box(0x8f4f23, 2.582, 0.755, 1.308).translate(0.3, -2.556, 0);
    for (const side of [-1, 1]) {
        for (let k = 0; k < 6; k++) {
            const x = k * 0.41 - 0.711;
            lights.box(0xffc359, 0.272, 0.348, 0.083).translate(x, -2.56, side * 0.641);
            spars.box(gold, 0.023, 0.36, 0.105).translate(x, -2.56, side * 0.671);
            spars.box(gold, 0.31, 0.026, 0.109).translate(x, -2.56, side * 0.672);
        }
    }
    silk.box(roof, 2.851, 0.173, 1.558).translate(0.3, -2.17, 0);
    for (const side of [-1, 1]) {
        for (let j = 0; j < 3; j++) {
            const z = side * (0.132 + j * 0.174);
            lights.box(0xffe6b2, 0.046, 0.317, 0.117).translate(1.602, -2.553, z);
        }
        rod(spars, copper, [1.348, -2.114, side * 0.622], [1.351, -2.744, side * 0.604], 0.067);
        globe(lights, 0xffdb97, 2.407, -2.521, side * 0.383, 0.083);
        rod(spars, iron, [2.406, -2.83, side * 0.383], [2.406, -2.518, side * 0.383], 0.035);
    }
    const cabinGlass = createWindowGlass();
    cabinGlass.emissiveIntensity = 1.18;
    ship.add(silk.assemble(enamel), spars.assemble(metal), cabin.assemble(surfaces.beams), lights.assemble(cabinGlass));
    const props = [-1, 1].map((side) => {
        const rotor = createParts();
        for (let j = 0; j < 4; j++) {
            const a = (tau * j) / 4;
            rotor.box(0xe5ab51, 0.117, 0.643, 0.207).translate(0, 0.467, 0).rotateX(a);
            rotor.box(berry, 0.125, 0.112, 0.211).translate(0, 0.731, 0).rotateX(a);
        }
        globe(rotor, copper, 0, 0, 0, 0.317, 0.212, 0.212);
        const prop = rotor.assemble(metal);
        prop.position.set(-2.792, -2.664, side * 0.841);
        ship.add(prop);
        return prop;
    });
    group.add(ship);
    ship.rotation.y = -0.142;
    return {
        name: "浮舟空港",
        group,
        offset: new THREE.Vector3(4.31, 5.19, 31.46),
        min: 12.1,
        detail: {
            name: "云帆飞艇",
            delta: new THREE.Vector3(1.82, 3.626, 2.37),
            offset: new THREE.Vector3(6.23, 2.23, 15.66),
            min: 14.2,
        },
        update(time: number) {
            ship.position.set(1.96, 4.644 + 0.167 * sin(time * 0.81), 2.46);
            ship.rotation.x = 0.042 * cos(time * 0.546);
            cargo.position.set(-1.6, -5.104 + 0.476 * sin(time * 0.429), 4.589);
            for (const line of cables) {
                const lower = cargo.position.y + 0.442;
                line.position.y = (lower - 2.819) * 0.5;
                line.scale.y = -2.819 - lower;
            }
            props.forEach((prop, i) => {
                prop.rotation.x = time * (i ? 3.5 : -3.5);
            });
        },
    };
}

export function createEast(surfaces: SceneSurfaces) {
    return [observatory(surfaces), treeMarket(surfaces), harbour(surfaces)] as const;
}
