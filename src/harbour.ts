/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";

type Point = [number, number, number];
const { PI, cos, sin } = Math;
const turn = PI * 2;
const Y = new THREE.Vector3(0, 1, 0);
const V = (point: Point) => new THREE.Vector3(...point);
const sphere = (x: number, y: number) => Math.sqrt(Math.max(0, 100 - x * x - y * y));

/**
 * A small repeated height field puts fine grain on the timber and stone.
 */
function surface(wood: boolean) {
    const size = 128;
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
        const u = (i % size) / size,
            v = Math.floor(i / size) / size;
        const ripple = sin(turn * (3 * v + u)) + 0.6 * cos(turn * (7 * v - 2 * u));
        const ring = sin(turn * 19 * u + 1.2 * ripple);
        const grit = (Math.imul(i ^ (i >>> 5), 1597334677) >>> 0) / 4294967296;
        const value = wood ? 211 + ring * 21 + (grit - 0.5) * 41 : 197 + ripple * 12 + (grit - 0.5) * 72;
        data.fill(Math.min(255, value), i * 4, i * 4 + 3);
        data[i * 4 + 3] = 255;
    }
    const map = new THREE.DataTexture(data, size, size);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return new THREE.MeshStandardMaterial({
        map,
        bumpMap: map,
        bumpScale: wood ? 0.069 : 0.14,
        roughness: wood ? 0.68 : 0.89,
    });
}

function lampGlass() {
    const size = 64;
    const pixels = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
        const dx = (i % size) / size - 0.5,
            dy = Math.floor(i / size) / size - 0.455;
        const t = Math.exp(-6 * (dx * dx + dy * dy));
        pixels.set([248 + 7 * t, 61 + 171 * t, 4 + 119 * t, 255], i * 4);
    }
    const map = new THREE.DataTexture(pixels, size, size);
    map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.7, 1.34, 1.05), toneMapped: false });
}

/**
 * Each primitive and finish shares a draw call, including details on the moving boat.
 */
function workshop() {
    const stone = surface(false);
    const timber = surface(true);
    const parts = {
        board: [new THREE.BoxGeometry(), timber],
        post: [new THREE.CylinderGeometry(1, 1, 1, 9), timber],
        stone: [new THREE.DodecahedronGeometry(), stone],
        leaf: [new THREE.OctahedronGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.86 })],
        bough: [new THREE.ConeGeometry(1, 1, 5), stone],
        glass: [new THREE.BoxGeometry(), lampGlass()],
    } as const;
    type Kind = keyof typeof parts;
    const batches = new Map<Kind, { matrix: THREE.Matrix4; color: THREE.Color }[]>();
    let frame = new THREE.Matrix4();

    function place(kind: Kind, position: Point, scale: Point, color: number, rotation: THREE.Quaternion, light = 1) {
        const matrix = new THREE.Matrix4().compose(V(position), rotation, V(scale)).premultiply(frame);
        const items = batches.get(kind) ?? [];
        items.push({ matrix, color: new THREE.Color(color).multiplyScalar(light) });
        batches.set(kind, items);
    }
    function local(position: Point, angles: Point, build: () => void, depth = 1) {
        const previous = frame;
        frame = frame.clone().multiply(
            new THREE.Matrix4()
                .makeRotationFromEuler(new THREE.Euler(...angles))
                .setPosition(...position)
                .scale(new THREE.Vector3(1, 1, depth))
        );
        build();
        frame = previous;
    }
    function box(position: Point, size: Point, color: number, roll = 0, light = 1, glow = false) {
        place(
            glow ? "glass" : "board",
            position,
            size,
            color,
            new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, roll)),
            light
        );
    }
    function branch(a: Point, b: Point, radius: number, color: number, light = 1) {
        const start = V(a),
            end = V(b);
        const middle = start.clone().lerp(end, 0.5);
        const rotation = new THREE.Quaternion().setFromUnitVectors(Y, end.clone().sub(start).normalize());
        place("post", middle.toArray(), [radius, start.distanceTo(end), radius], color, rotation, light);
    }
    function bough(a: Point, b: Point, width: number, color: number, light: number) {
        const start = V(a),
            end = V(b);
        const rotation = new THREE.Quaternion().setFromUnitVectors(Y, end.clone().sub(start).normalize());
        place(
            "bough",
            start.clone().lerp(end, 0.5).toArray(),
            [width, start.distanceTo(end), width * 0.69],
            color,
            rotation,
            light
        );
    }
    function clump(position: Point, size: Point, color: number, light = 1, rock = false, roll = 0) {
        const rotation = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(position[1] * 0.37, position[0] * 13, roll)
        );
        place(rock ? "stone" : "leaf", position, size, color, rotation, light);
    }
    function assemble() {
        const group = new THREE.Group();
        for (const [kind, items] of batches) {
            const [geometry, material] = parts[kind];
            const mesh = new THREE.InstancedMesh(geometry, material, items.length);
            for (const [index, { matrix, color }] of items.entries()) {
                mesh.setMatrixAt(index, matrix);
                mesh.setColorAt(index, color);
            }
            mesh.castShadow = kind !== "glass";
            mesh.receiveShadow = true;
            group.add(mesh);
        }
        batches.clear();
        return group;
    }
    return { box, branch, clump, bough, local, assemble };
}

type Tools = ReturnType<typeof workshop>;

function cabin(tools: Tools, random: () => number) {
    const { box, local, clump } = tools;
    const red = 0xbb3821,
        cream = 0xffedbe,
        chestnut = 0x744125;
    const warmWindow = (width: number, height: number, shutters: boolean) => {
        box([0, 0, 0], [width + 0.14, height + 0.15, 0.09], chestnut);
        box([0, 0, 0.073], [width, height, 0.05], 0xffffff, 0, 1, true);
        for (const side of [-1, 1]) {
            box([side * (width + 0.055) * 0.5, 0, 0.1], [0.075, height + 0.1, 0.09], cream);
            box([0, side * (height + 0.054) * 0.5, 0.113], [width + 0.21, 0.082, 0.135], cream);
            if (shutters) {
                const x = side * (width * 0.5 + 0.21);
                box([x, 0, 0.042], [0.21, height + 0.11, 0.048], 0x732816);
                for (let k = 0; k < 8; k++)
                    box([x, height * (k / 8 - 0.431), 0.077], [0.166, height * 0.105, 0.026], 0xbe4b21);
                for (const t of [-1, 1]) box([x, t * height * 0.39, 0.091], [0.23, 0.041, 0.03], 0xe6a85b);
            }
        }
        box([0, 0, 0.126], [0.037, height, 0.044], 0xf3c688);
        if (shutters) box([0, 0, 0.126], [width, 0.035, 0.045], 0xe5a45f);
    };
    box([0, 0.045, 0], [2.55, 0.19, 2.32], 0x744127);
    box([0, 0.91, 0], [2.37, 1.71, 2.15], 0x782413);
    for (let k = -8; k <= 8; k++) {
        const x = k * 0.14;
        const h = 2.993 - Math.abs(x) * 0.99;
        for (const side of [-1, 1]) box([x, h * 0.5, side * 1.09], [0.135, h, 0.08], red, 0, 0.83 + 0.29 * random());
    }
    for (const side of [-1, 1]) {
        for (let k = -7; k <= 7; k++)
            box([side * 1.19, 0.91, k * 0.145], [0.08, 1.7, 0.143], red, 0, 0.84 + 0.34 * random());
        for (const z of [-1.09, 1.09]) box([side * 1.21, 0.91, z], [0.131, 1.79, 0.132], cream);
        local([side * 1.22, 0.94, 0.43], [0, (side * PI) / 2, 0], () => {
            warmWindow(0.411, 0.67, false);
        });
        local([side * 1.22, 0.94, -0.44], [0, (side * PI) / 2, 0], () => {
            warmWindow(0.411, 0.67, false);
        });
    }
    local([0, 1.03, 1.14], [0, 0, 0], () => {
        warmWindow(1.13, 0.81, true);
    });
    local([0, 2.3, 1.14], [0, 0, 0], () => {
        warmWindow(0.43, 0.46, false);
    });
    box([0, 0.42, 1.28], [1.37, 0.22, 0.28], chestnut);
    box([0, 0.503, 1.28], [1.46, 0.055, 0.32], 0xc98e51);
    box([0, 1.674, 1.14], [2.389, 0.079, 0.106], 0x693821);
    for (const side of [-1, 1]) {
        box([side * 0.934, 1.48, 1.157], [0.152, 0.409, 0.159], 0x775532);
        box([side * 0.934, 1.64, 1.258], [0.218, 0.092, 0.227], cream);
        for (let i = 0; i < 15; i++) {
            const h = 0.55 * random();
            clump(
                [side * (0.89 + 0.24 * random()), 1.642 - h, 1.24 + 0.09 * random()],
                [0.093, 0.101, 0.064],
                0x679223,
                1 + random()
            );
        }
    }
    for (let j = 0; j < 43; j++) {
        const x = (random() - 0.5) * 1.38;
        clump(
            [x, 0.54 + random() * 0.1, 1.36 + random() * 0.08],
            [0.089, 0.091, 0.134],
            0x64821a,
            0.78 + 0.45 * random()
        );
        clump([x, 0.59 + random() * 0.14, 1.44 + random() * 0.064], [0.052, 0.056, 0.052], j % 4 ? 0xf34727 : 0xffce2d);
    }
    // Individual overlapping shingles leave a dark reveal beneath each course.
    for (const side of [-1, 1]) {
        local([0, 3.04, 0], [0, 0, -side * 0.78], () => {
            box([side * 1.09, -0.066, 0], [2.25, 0.15, 2.85], 0x392f28);
            for (let row = 0; row < 10; row++) {
                for (let tile = 0; tile < 13; tile++) {
                    const z = (tile - 6) * 0.214 + (row % 2) * 0.068;
                    box(
                        [side * (0.112 + row * 0.216), 0.029 + random() * 0.014, z],
                        [0.236, 0.069, 0.211],
                        0x4e647d,
                        -side * 0.115,
                        0.7 + 0.76 * random()
                    );
                }
            }
            for (const z of [-1.43, 1.43]) {
                box([side * 1.08, -0.029, z], [2.28, 0.18, 0.105], cream);
                box([side * 1.08, -0.144, z], [2.28, 0.055, 0.116], 0xb76d38);
                box([side * 1.08, 0.031, z], [2.28, 0.036, 0.145], 0xfff8df);
            }
        });
    }
    box([0, 3.064, 0], [0.145, 0.129, 2.96], 0xf3d597);
    const brick = 0xb35333;
    box([-0.81, 2.86, -0.16], [0.464, 1.42, 0.449], 0x948472);
    for (let k = 0; k < 8; k++) {
        const y = 2.27 + k * 0.177;
        for (const side of [-1, 1]) {
            const across = k % 2 === 0;
            box(
                [-0.81 + (across ? 0.122 * side : 0), y, -0.16 + (across ? 0 : 0.122 * side)],
                [across ? 0.23 : 0.481, 0.163, across ? 0.481 : 0.23],
                brick,
                0,
                0.72 + 0.5 * random()
            );
        }
    }
    box([-0.81, 3.64, -0.16], [0.65, 0.15, 0.65], cream);
    box([-0.81, 3.722, -0.16], [0.344, 0.043, 0.35], 0x402820);
}

function garden(tools: Tools, random: () => number) {
    const { clump, branch, bough } = tools;
    function pine([x, y, z]: Point, height: number) {
        branch([x, y, z], [x, y + height * 0.77, z], height * 0.018, 0x6d3b1d);
        bough([x, y + height * 0.77, z], [x, y + height * 1.06, z], height * 0.037, 0x648a12, 1.41);
        for (let k = 0; k < 11; k++) {
            const h = height * (0.16 + 0.081 * k);
            const span = height * (0.212 - 0.016 * k);
            const count = 9 - Math.floor(0.36 * k);
            for (let i = 0; i < count; i++) {
                const angle = turn * (i / count + 0.07 * k) + 0.18 * random();
                const dx = cos(angle),
                    dz = sin(angle),
                    r = span * (0.59 + 0.63 * random());
                const lift = (random() - 0.5) * height * 0.069;
                const shade = 0.48 + k * 0.027 + random() * 0.68;
                const pos = (f: number, s: number, t: number): Point => [
                    x + r * (dx * f - dz * s),
                    y + h + lift + height * t,
                    z + r * (dz * f + dx * s),
                ];
                clump(pos(0.28, 0, 0.011), [r * 0.41, r * 0.37, r * 0.38], 0x214e15, shade);
                bough(pos(0.04, 0, 0.052), pos(1, 0, -0.02), r * 0.32, 0x155623, shade);
                for (const side of [-1, 1]) {
                    for (let twig = 0; twig < 3; twig++) {
                        const reach = 0.14 + 0.23 * twig;
                        bough(
                            pos(reach, 0.04 * side, 0.071 - 0.1 * reach),
                            pos(reach + 0.53, side * (0.39 - 0.064 * twig), -0.009 - random() * 0.048),
                            r * (0.193 - 0.019 * twig),
                            twig === 2 ? 0x66921c : 0x317c16,
                            shade * (0.73 + 0.72 * random())
                        );
                    }
                }
            }
        }
    }
    function flowers([x, y, z]: Point, width: number, color: number, leaves = true) {
        if (leaves) clump([x, y - 0.106, z], [width * 0.94, width * 0.62, width * 0.81], 0x567a1c, 1, true);
        for (let i = 0; i < 34; i++) {
            const a = turn * random(),
                rise = random();
            const radius = width * Math.sqrt(1 - rise * rise) * (0.59 + 0.53 * random());
            const size = width * (0.123 + 0.17 * random());
            clump(
                [x + radius * cos(a), y + rise * width * 0.79, z + radius * sin(a)],
                [size, size, size],
                i % 7 === 0 ? 0xffedbb : color,
                0.71 + 0.69 * random()
            );
        }
    }
    pine([-8.33, -1.64, 7.22], 5.32);
    pine([-9.23, -1.31, 6.43], 3.12);
    pine([-7.81, -2.39, 8.37], 3.13);
    pine([-5.49, -1.56, 8.78], 4.32);
    pine([-4.52, -1.64, 9.02], 4.83);
    pine([-6.88, -1.58, 7.99], 3.5);

    const trunk: Point = [-2.99, -2.62, 10.05];
    branch(trunk, [-2.91, -1.62, 9.8], 0.085, 0x683618);
    for (let i = 0; i < 14; i++) {
        const a = (turn * i) / 14,
            radius = 0.32 + 0.79 * random();
        const x = -2.89 + radius * cos(a),
            y = -0.07 - 0.76 * radius + 0.52 * random(),
            z = 10.02 + radius * sin(a) * 0.64;
        const fork: Point = [-1.81 + x * 0.364, -1.28 + 0.41 * random(), (z + 9.78) * 0.5];
        branch([-2.91, -1.62, 9.8], fork, 0.032 + random() * 0.029, 0x71321c);
        branch(fork, [x, y, z], 0.033, 0x86422a);
        for (let j = 0; j < 3; j++) {
            const bud: Point = [x + 0.47 * (random() - 0.5), y + 0.93 * (random() - 0.69), z + 0.41 * (random() - 0.5)];
            branch(
                V(fork)
                    .lerp(new THREE.Vector3(x, y, z), 0.72)
                    .toArray(),
                bud,
                0.014,
                0x784933
            );
            flowers(bud, 0.28 + 0.17 * random(), j % 2 ? 0xffa4ae : 0xffe6da, false);
        }
    }
    for (const [x, y, z, w, c] of [
        [-7.91, -2.91, 8.48, 0.4, 0xa895ff],
        [-7.18, -2.93, 9.39, 0.38, 0x749ddf],
        [-7.55, -2.61, 9.05, 0.35, 0x879de9],
        [-7.02, -3.03, 9.5, 0.26, 0xb798f7],
        [-6.51, -2.92, 9.96, 0.22, 0xffdda2],
        [-6.13, -3.2, 10.18, 0.28, 0xfff1cd],
        [-8.74, -1.29, 6.69, 0.43, 0xffe6c1],
        [-8.33, -0.93, 6.91, 0.28, 0xffe6c1],
        [-2.49, -2.32, 9.74, 0.29, 0xfce990],
        [-3.55, -2.42, 9.98, 0.25, 0xeb7a38],
    ] as const)
        flowers([x, y, z + 0.52], w, c);
    for (let i = 0; i < 124; i++) {
        const x = -8.11 + i * 0.019;
        const r = 0.08 + 0.074 * random();
        const z = 9.36 + (1.45 * (x + 8.11)) / 2.35;
        clump([x, -3.12 + 0.27 * random(), z], [r, r, r], i % 3 ? 0x669328 : 0xffda72, 0.98 + random() * 0.44);
    }
}

function headland({ clump, box, local }: Tools, random: () => number) {
    // The outer ledge meets the sea on a spherical arc. The upper ledge levels out beneath the cottage.
    const path = [
        [-9.5, -0.57, 5.01],
        [-8.91, -1.45, 6.42],
        [-8.23, -2.31, 7.79],
        [-7.19, -2.76, 8.37],
        [-6.13, -2.91, 9.17],
        [-5.18, -2.84, 9.66],
        [-4.37, -2.59, 9.69],
        [-3.35, -2.47, 9.64],
        [-2.42, -2.44, 9.53],
        [-1.97, -2.23, 9.38],
    ] satisfies Point[];
    const shore = new THREE.CatmullRomCurve3(path.map(V));
    for (let i = 0; i < 32; i++) {
        const { x, y, z } = shore.getPoint(i / 31);
        const depth = sphere(x, y);
        const drop = (1.59 + 0.23 * cos(i * 0.21)) * Math.min(1, 0.22 + Math.min(i, 31 - i) * 0.143);
        for (let j = 0; j < 4; j++) {
            const t = j * 0.27;
            const py = y - drop * t - 0.32 - 0.21 * random();
            const r = 0.35 + 0.29 * random();
            const tint = random();
            clump(
                [x + 0.24 * (random() - 0.5), py, z * (1 - t) + sphere(x, py) * t + 0.08],
                [r * 0.91, r * (0.38 + 0.76 * random()), r],
                tint < 0.33 ? 0x736755 : tint < 0.72 ? 0x968877 : 0xa99371,
                (0.91 + 0.76 * random()) * (1 - 0.4 * t),
                true,
                2 * random() - 1
            );
        }
        clump([x, y - 0.026, z - 0.35], [0.62, 0.35, 0.85], 0x718c1d, 0.88 + 0.53 * random(), true);
        if (x < -5.81 || x > -3.53) {
            clump([x, y + 0.13, z + 0.064], [0.41, 0.27, 0.49], 0x658725, 0.57 + 0.62 * random(), true);
            for (let j = 0; j < 17; j++)
                clump(
                    [x + random() * 0.47 - 0.235, y + 0.34 * random(), z + 0.42 + random() * 0.13],
                    [0.13, 0.139, 0.157],
                    0x90a32d,
                    0.65 + 1.11 * random()
                );
        }
        const ledge = Math.max(depth, z - 1.58);
        if (x > -9.1) clump([x, y + 0.02, ledge], [0.49, 0.34, 0.7], 0x5d7614, 0.69 + 0.42 * random(), true);
        if (x < -6.45) {
            clump([x, y - 0.4, z - 0.71], [0.68, 0.83, 1.05], 0x544b36, 0.95, true, i);
            clump([x, y - 0.19, z - 0.61], [0.62, 0.71, 0.83], 0x657320, 1.05, true, i);
        }
    }
    for (let i = 0; i < 225; i++) {
        const t = i / 225;
        const { x, y, z } = shore.getPoint(t);
        const dy = random() * 0.94;
        if (x < -5.54 || x > -3.74) {
            const w = 0.062 + 0.14 * random();
            const green = dy < 0.49;
            clump(
                [x + random() * 0.23, y + 0.25 - dy, z + 0.49 - dy * 0.23],
                [w * 1.6, w, w],
                green ? 0x809d26 : 0xc2ab91,
                0.79 + 0.83 * random(),
                i % 4 === 1,
                random() * 2
            );
        }
    }
    box([-4.71, -2.77, 9.69], [2.47, 0.221, 1.19], 0xb49268);
    for (let i = 0; i < 7; i++) {
        const x = -4.85 + i * 0.117,
            y = -2.84 - i * 0.231,
            z = 10.33 + i * 0.055;
        box([x, y - 0.16, z - 0.721], [0.942, 0.36, 1.14], 0x887052);
        local([x, y, z], [0.29, 0.081, 0.025 * (random() - 0.5)], () => {
            box([0, 0, 0], [0.94 + 0.04 * random(), 0.25, 0.46], i % 3 === 1 ? 0xb99b73 : 0xddc7a1);
            box([0, 0.104, 0.059], [0.978, 0.063, 0.429], 0xf5d6a4);
            box([0, -0.098, 0.013], [0.94, 0.042, 0.414], 0x855d39);
        });
        for (const side of [-1, 1]) {
            clump(
                [x + 0.608 * side, y - 0.08, z - 0.18],
                [0.279, 0.239, 0.26],
                0xb09c7d,
                0.79 + random() * 0.4,
                true,
                i * 0.5
            );
        }
    }
    for (let j = 0; j < 25; j++) {
        const x = -6.74 + random() * 4.36,
            y = -4.32 - 0.18 * sin((x + 6.74) * 0.92);
        const r = 0.117 + 0.29 * random();
        clump(
            [x, y, sphere(x, y) + 0.45],
            [r * 1.48, r * 0.72, r * 0.82],
            0xba9f77,
            0.82 + random() * 0.69,
            true,
            random() - 0.5
        );
    }
    // A continuous bank sits behind the broken rock faces, including at oblique viewing angles.
    const rows = 9;
    const cols = 58;
    const geometry = new THREE.PlaneGeometry(1, 1, cols, rows);
    const vertex = geometry.getAttribute("position");
    for (let col = 0; col <= cols; col++) {
        const { x, y, z } = shore.getPoint(col / cols);
        const drop = (1.59 + 0.23 * cos((col / cols) * 6.51)) * Math.min(1, 0.22 + Math.min(col, cols - col) * 0.077);
        for (let row = 0; row <= rows; row++) {
            const t = (row - 3) / (rows - 3);
            const py = y - 0.22 - drop * t;
            const front = t < 0 ? 1 + t * 2 : 1 - t;
            const pz = THREE.MathUtils.lerp(sphere(x, py) - 0.22, z - 0.144, front);
            vertex.setXYZ(row * (cols + 1) + col, x, py, pz);
        }
    }
    geometry.computeVertexNormals();
    const bank = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x6b6840, side: THREE.DoubleSide }));
    bank.castShadow = bank.receiveShadow = true;
    return bank;
}

function landing(tools: Tools) {
    const { box, branch, local } = tools;
    local(
        [-1.45, -2.75, 10.24],
        [0.33, 0.021, 0.071],
        () => {
            for (let j = 0; j < 14; j++)
                box([-1.953 + 0.3 * j, 0, 0], [0.288, 0.16, 1.68], j % 3 ? 0xc58340 : 0xe5ad66);
            for (const side of [-1, 1]) {
                box([0, -0.198, 0.73 * side], [4.31, 0.18, 0.14], 0x714620);
                let last: Point | undefined;
                for (const x of [-1.74, -0.66, 0.38, 1.81]) {
                    const z = side * 0.78;
                    if (side > 0 && x > 0.15 && x < 1.4) continue;
                    // A short bollard leaves clearance for the skiff on the outer berth.
                    const bollard = x > 0 && side > 0;
                    const bottom = bollard ? -0.26 : x > 0 ? -0.933 : -1.2;
                    branch([x, bottom, z], [x, 0.58, z], 0.081, 0x86502b);
                    if (!bollard) branch([x, bottom, z], [x, bottom + 0.19, z], 0.091, 0x4b4840);
                    for (const y of [-0.13, 0.44]) branch([x, y, z], [x, y + 0.06, z], 0.096, 0xe8c580);
                    const end: Point = [x, 0.51, z];
                    if (last && (side < 0 || x < 0)) {
                        let a = last;
                        for (let k = 1; k <= 9; k++) {
                            const t = k / 9;
                            const b: Point = [THREE.MathUtils.lerp(last[0], x, t), 0.5 - 0.181 * sin(t * PI), z];
                            branch(a, b, 0.021, 0xc79950);
                            a = b;
                        }
                    }
                    last = end;
                }
            }
            box([1.28, 0.9, -0.56], [0.139, 1.96, 0.13], 0x8e5227);
            box([0.89, 1.8, -0.56], [1.05, 0.119, 0.118], 0x996133, -0.118);
            branch([1.28, 1.31, -0.56], [0.93, 1.8, -0.56], 0.048, 0x774021);
            branch([0.48, 1.56, -0.56], [0.48, 1.821, -0.56], 0.025, 0x39250c);
            box([0.48, 1.39, -0.56], [0.207, 0.31, 0.207], 0xfff8ce, 0, 1, true);
            for (const y of [1.21, 1.57]) box([0.48, y, -0.56], [0.293, 0.053, 0.277], 0x673722);
            for (const x of [0.363, 0.596]) box([x, 1.39, -0.437], [0.025, 0.32, 0.023], 0xa05a21);
        },
        0.39
    );
}

function skiff(tools: Tools) {
    const { box, branch } = tools;
    const section = (t: number, h: number): Point => {
        const extent = 1 + h * 0.63;
        return [1.21 * cos(t) * extent, h + 0.126 * cos(t) ** 4, 0.513 * sin(t) * extent];
    };
    for (let j = 0; j < 5; j++) {
        const h = 0.085 * j;
        for (let k = 0; k < 30; k++) {
            const a = (turn * k) / 30,
                b = (turn * (k + 1)) / 30;
            branch(
                section(a, h),
                section(b, h),
                j === 4 ? 0.055 : 0.072,
                j === 4 ? 0xfcc478 : j % 2 ? 0xcd4821 : 0xad3217
            );
        }
    }
    box([0, 0.01, 0], [1.9, 0.09, 0.77], 0x933a17);
    for (const x of [-0.52, 0.42]) box([x, 0.3, 0], [0.29, 0.068, 1.1], 0xc67129);
    const group = tools.assemble();
    group.position.set(0.13, -4.16, 9.6);
    group.scale.z = 0.72;
    return group;
}

function chimneySmoke() {
    const count = 18;
    const centres = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    const square = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = square.index;
    geometry.setAttribute("position", square.getAttribute("position"));
    geometry.setAttribute("puff", centres);
    geometry.instanceCount = count;
    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: `
            attribute vec4 puff;
            varying vec2 centre;
            varying float age;
            void main(){
                centre=position.xy*2.;
                age=puff.w;
                vec4 p=modelViewMatrix*vec4(puff.xyz,1.);
                p.xy+=position.xy*(.24+.59*age);
                gl_Position=projectionMatrix*p;
            }`,
        fragmentShader: `
            varying vec2 centre;
            varying float age;
            void main(){
                float d=dot(centre,centre);
                float opacity=(1.-smoothstep(.008,.94,d))*(1.-age)*.66;
                gl_FragColor=vec4(mix(vec3(.54,.59,.6),vec3(1.,.956,.82),.62+centre.y*.44),opacity);
                #include <colorspace_fragment>
            }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(-6.43, 1.28, 9.97);
    mesh.frustumCulled = false;
    mesh.raycast = () => {
        // A drifting puff is outside the clickable landscape.
    };
    function update(time: number) {
        for (let i = 0; i < count; i++) {
            const age = (i / count + time * 0.35) % 1;
            const x = -age * age * 2.06 + 0.12 * sin(age * 15 + time) * age;
            const y = age * 2.59 - age * age * 0.67 + 0.08 * sin(age * 17 + time * 1.5);
            centres.setXYZW(i, x, y, 0.07 * cos(age * 4), age);
        }
        centres.needsUpdate = true;
    }
    return { mesh, update };
}

export function createHarbour() {
    let seed = 48235;
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const tools = workshop();
    const bank = headland(tools, random);
    tools.local(
        [-5.64, -2.32, 8.98],
        [0.213, 0.434, 0],
        () => {
            cabin(tools, random);
        },
        0.91
    );
    garden(tools, random);
    landing(tools);

    const group = tools.assemble();
    const boat = skiff(tools);
    const smoke = chimneySmoke();
    group.add(boat, bank, smoke.mesh);
    return {
        group,
        update(time: number) {
            smoke.update(time);
            boat.position.y = -4.27 + 0.045 * sin(time * 1.57);
            boat.rotation.set(
                0.34 + 0.026 * cos(time * 1.3),
                -0.09 + 0.022 * sin(time * 0.8),
                -0.121 + 0.029 * cos(time * 1.91)
            );
        },
    };
}
