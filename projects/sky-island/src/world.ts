/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { applyFinish } from "./surfaces.ts";
import { createWater, shore } from "./water.ts";

const TAU = Math.PI * 2;

function randomSource(seed: number) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

/**
 * One draw per shape, with independent color and transform for every specimen.
 */
function scatter(geometry: THREE.BufferGeometry) {
    const pieces: { matrix: THREE.Matrix4; color: THREE.Color }[] = [];
    const transform = new THREE.Object3D();

    function add(
        color: THREE.ColorRepresentation,
        x: number,
        y: number,
        z: number,
        width: number,
        height: number,
        depth: number,
        yaw = 0,
        lean = 0
    ) {
        transform.position.set(x, y, z);
        transform.scale.set(width, height, depth);
        transform.rotation.set(0, yaw, lean);
        transform.updateMatrix();
        pieces.push({ matrix: transform.matrix.clone(), color: new THREE.Color(color) });
    }

    function build(material: THREE.Material) {
        const mesh = new THREE.InstancedMesh(geometry, material, pieces.length);
        for (const [i, piece] of pieces.entries()) {
            mesh.setMatrixAt(i, piece.matrix);
            mesh.setColorAt(i, piece.color);
        }
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        return mesh;
    }
    return { add, build };
}

function rim(angle: number) {
    const n =
        0.061 * Math.sin(3 * angle + 0.51) +
        0.062 * Math.sin(5 * angle + 0.98) +
        0.045 * Math.cos(9 * angle) +
        0.017 * Math.cos(19 * angle);
    const channels = Math.min(Math.abs(Math.cos(angle)) * 4, Math.abs(Math.sin(angle - 2.66)) * 4);
    // Keep a breaking edge below the windmill without a spur wider than the garden.
    const leeward = THREE.MathUtils.smoothstep(Math.cos(angle), 0.63, 0.97);
    return 1 + n * Math.min(1, channels) * (1 - 0.46 * leeward) - 0.056 * leeward;
}

// The lake, its two outlets and the castle foundations stay level. Beyond them,
// each bank rises into a separate garden terrace.
export function gardenHeight(x: number, z: number) {
    const hill = (u: number, v: number, sx: number, sz: number) =>
        Math.exp(-(((x - u) / sx) ** 2 + ((z - v) / sz) ** 2));
    const shelf =
        hill(-7.5, -2.73, 3.1, 3.2) * 1.55 +
        hill(6, -5.1, 2.32, 2.17) * 1.42 +
        hill(7.4, 3, 2.63, 2.1) * 0.82 +
        hill(-4.8, 5.68, 2.3, 1.47) * 0.55 +
        hill(1.86, -7.43, 4, 1.32) * 0.81;
    const bank = Math.hypot(x / 4.61, (z - 2.2) / 2.58);
    const { smoothstep } = THREE.MathUtils;
    const dry =
        smoothstep(bank, 1.05, 1.33) *
        smoothstep(Math.hypot(x + 9.24, z - 3.44), 0.86, 1.84) *
        smoothstep(Math.hypot(x - 7, z + 2), 0.74, 1.97);
    const platform = smoothstep(Math.max(Math.abs(x) - 4.02, Math.abs(z + 3.8) - 2.83), 0, 0.71);
    const creases = 0.077 * Math.sin(2.36 * x + z) * Math.cos(z * 2.31) + 0.11 * Math.cos(0.87 * x - 1.7 * z);
    return (shelf + creases) * dry * platform * smoothstep(Math.abs(x), 0.87, 2.17);
}

/**
 * The upper terraces and the hanging, tapered crags meet on one irregular mesh.
 */
function bedrock(random: () => number) {
    const segments = 146,
        top = 32,
        sides = 22;
    const positions: number[] = [],
        colors: number[] = [],
        indices: number[] = [];
    const uv: number[] = [],
        ground: number[] = [];
    for (let ring = 0; ring <= top + sides; ring++) {
        const t = Math.max(0, (ring - top) / sides);
        for (let i = 0; i < segments; i++) {
            const a = (i * TAU) / segments;
            const fault = Math.sin(7 * a + 0.42) * 0.56 + Math.cos(15 * a + 1.6) * 0.28 + 0.15 * Math.sin(27 * a);
            const terrace = rim(a);
            const relief = 1 + 0.092 * Math.sin(t * 8 + fault * 4) * Math.sin(Math.PI * t);
            const radius = ring <= top ? ring / top : Math.pow(1 - t, 0.79) * relief;
            const x = 11 * terrace * Math.cos(a) * radius - t * t * 1.21;
            const z = 8.45 * terrace * Math.sin(a) * radius + t * t * 0.59;
            const meadow = gardenHeight(x, z);
            const sink = t * (6.54 + fault * 3.18 * (1 - t)) + 0.43 * Math.sin(t * 16 + 5 * a) * Math.sin(t * Math.PI);
            const y = meadow * (1 - t) - sink;
            positions.push(x, y, z);

            const moss = 1 - THREE.MathUtils.smoothstep(t, 0.009, 0.15 + 0.089 * fault);
            const quartz = new THREE.Color(0x625c7b).lerp(new THREE.Color(0xd2bba3), 0.67 + 0.21 * fault - 0.37 * t);
            const grass = new THREE.Color(0x3a7751).lerp(
                new THREE.Color(0xaabb46),
                0.46 + 0.25 * Math.sin(1.4 * x + z) + 0.21 * Math.sin(2 * z)
            );
            const light = 0.84 + 0.23 * random() + 0.18 * Math.sin(3 * a + 7 * t) * Math.cos(18 * a + 3 * t);
            colors.push(...quartz.lerp(grass, moss).multiplyScalar(light).toArray());
            uv.push(x * 0.36 + y * 0.093, z * 0.36 - y * 0.25);
            ground.push(x / 24 + 0.5, z / 24 + 0.5);
            if (!ring) continue;
            const first = ring * segments + i,
                next = ring * segments + ((i + 1) % segments);
            if (ring > 1) indices.push(first - segments, next - segments, next);
            if (ring < top + sides) indices.push(first - segments, next, first);
        }
    }
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    mesh.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    mesh.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    mesh.setAttribute("uv1", new THREE.Float32BufferAttribute(ground, 2));
    mesh.setIndex(indices);
    mesh.computeVertexNormals();
    const island = new THREE.Mesh(mesh, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 }));
    island.castShadow = island.receiveShadow = true;
    applyFinish("grass", 0.059, island.material);
    return island;
}

/**
 * A crystal grows from a wide socket into a faceted point. The lower facets
 * transmit more honey-coloured light than the faces seated in the rock.
 */
function crystalShape() {
    const positions: number[] = [],
        colors: number[] = [],
        indices: number[] = [];
    const profile = [
        [0.48, 0.49, 0xa75825],
        [1, 0.31, 0xf1a33b],
        [0.84, -0.26, 0xffd55e],
        [0.015, -0.57, 0xfff3bb],
    ] as const;
    for (const [row, [radius, y, tint]] of profile.entries()) {
        for (let i = 0; i < 6; i++) {
            const a = (i * TAU) / 6;
            positions.push(Math.cos(a) * radius, y + 0.042 * Math.sin(3.7 * i) * radius, Math.sin(a) * radius);
            colors.push(...new THREE.Color(tint).multiplyScalar((i % 2 ? 0.94 : 1.46) * (0.49 + 0.44 * row)).toArray());
            if (row === 0) continue;
            const v = 6 * row + i,
                w = 6 * row + ((i + 1) % 6);
            indices.push(v - 6, w - 6, v, v, w - 6, w);
        }
    }
    const shape = new THREE.BufferGeometry();
    shape.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    shape.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    shape.setIndex(indices);
    shape.computeVertexNormals();
    return shape;
}

/**
 * Bake the soft contact shadows into the ground's second UV channel, once per scene.
 */
function groundShadows(material: THREE.MeshStandardMaterial) {
    const size = 256;
    const pixels = new Uint8Array(size * size).fill(255);
    const map = new THREE.DataTexture(pixels, size, size, THREE.RedFormat);
    map.channel = 1;
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    material.aoMap = map;
    return (x: number, z: number, radius: number) => {
        const cx = (x / 24 + 0.5) * size,
            cz = (z / 24 + 0.5) * size,
            r = (radius * size) / 24;
        for (let j = Math.max(0, Math.floor(cz - r)); j < Math.min(size, cz + r); j++) {
            for (let i = Math.max(0, Math.floor(cx - r)); i < Math.min(size, cx + r); i++) {
                const d = ((i + 0.5 - cx) ** 2 + (j + 0.5 - cz) ** 2) / (r * r);
                const value = 255 - 226 * (1 - Math.min(1, d)) ** 2;
                pixels[j * size + i] = Math.min(value, pixels[j * size + i] ?? 255);
            }
        }
    };
}

/**
 * Irregular faces stay joined at UV seams because the displacement depends on position.
 */
function weatheredShape(erosion: number) {
    const shape = new THREE.IcosahedronGeometry(1, erosion > 0.25 ? 2 : 1);
    const positions = shape.getAttribute("position");
    const p = new THREE.Vector3();
    for (let i = 0; i < positions.count; i++) {
        p.fromBufferAttribute(positions, i);
        const variation = Math.cos(p.y * 11 + p.z * 3) * Math.sin(p.x * 10 + p.z * 7);
        p.multiplyScalar(
            1 +
                erosion *
                    (0.57 * variation +
                        0.45 * Math.sin(p.x * 4 + p.y * 6 - p.z * 4) +
                        0.23 * Math.cos(p.y * 14 + p.z * 19))
        );
        positions.setXYZ(i, p.x, p.y, p.z);
    }
    shape.computeVertexNormals();
    return shape;
}

function gardens(random: () => number, ground: THREE.MeshStandardMaterial) {
    const group = new THREE.Group();
    const shadeGround = groundShadows(ground);
    const between = (min: number, max: number) => min + random() * (max - min);
    const leaf = scatter(weatheredShape(0.22));
    const tips = scatter(new THREE.OctahedronGeometry(1));
    const foliageRandom = randomSource(8145);
    const pebble = scatter(new THREE.IcosahedronGeometry(1));
    const timber = scatter(new THREE.CylinderGeometry(0.337, 0.59, 1, 8));
    const boulder = scatter(weatheredShape(0.31));
    const bloom = scatter(new THREE.IcosahedronGeometry(1));
    const tones = [0x255649, 0x3e7043, 0x649440, 0x8caa38, 0xc2c658];
    const tint = (i: number) => tones[i] ?? 0xa2b341;
    function crown(hue: number, x: number, y: number, z: number, size: number, height: number) {
        const color = new THREE.Color(tint(hue));
        leaf.add(
            color.clone().multiplyScalar(0.75),
            x,
            y,
            z,
            size * 0.84,
            height * 0.79,
            size * 0.82,
            foliageRandom() * TAU
        );
        // Distribute sunlit sprays over the crown rather than along a fixed ring.
        for (let i = 0; i < Math.ceil(34 * size + 12); i++) {
            const a = i * 2.39996 + foliageRandom() * 0.55;
            const lift = foliageRandom() * 1.77 - 0.77;
            const radius = Math.sqrt(1 - lift * lift) * size * (0.72 + 0.35 * foliageRandom());
            const width = size * (0.16 + 0.15 * foliageRandom());
            const tint = color.clone().multiplyScalar(1.09 + lift * 0.37 + foliageRandom() * 0.76);
            tips.add(
                tint,
                x + radius * Math.cos(a),
                y + height * lift * 0.89,
                z + radius * Math.sin(a),
                width,
                width * 1.32,
                width * 0.55,
                -a,
                -0.34 - foliageRandom() * 1.4
            );
        }
    }
    function tree(x: number, z: number, height: number) {
        const scale = height / 2,
            base = gardenHeight(x, z);
        shadeGround(x, z, 0.56 * height);
        const trunk = between(-0.12, 0.12);
        timber.add(0x715039, x, base + height * 0.31, z, 0.122 * scale, height * 0.66, 0.122 * scale, random(), trunk);
        const hue = Math.floor(random() * 2);
        for (let i = 0; i < 8; i++) {
            const a = i * 2.3999 + trunk * 5;
            const spread = (i === 7 ? 0.025 : between(0.21, 0.5)) * scale;
            const size = between(0.28, 0.45) * scale;
            const bx = x + Math.cos(a) * spread,
                bz = z + Math.sin(a) * spread;
            const y = base + height * (0.47 + 0.058 * i);
            crown(hue + Math.floor(i * 0.38), bx, y, bz, size, size * between(0.84, 1.28));
            if (i < 5)
                timber.add(
                    0x78543b,
                    (x + bx) / 2,
                    base + height * 0.43,
                    (z + bz) / 2,
                    0.071 * scale,
                    0.65 * scale,
                    0.071 * scale,
                    -a,
                    -0.63
                );
        }
    }
    const trees = [
        [-9.2, -2.7, 2],
        [-9.5, -0.5, 1.55],
        [-9.2, 1.6, 1.9],
        [-8.35, 3.9, 1.7],
        [-6.65, 5.62, 1.45],
        [-4.68, 6.65, 1.1],

        [6.84, 5.35, 1.3],
        [8.32, 3.27, 1.9],
        [9.34, 1.55, 1.61],
        [9.15, -1.18, 2.25],
        [8.4, -3.74, 1.9],
        [6.91, -5.27, 2.21],
        [4.89, -6.53, 2.31],
        [-4.9, -6.49, 2.14],
        [-7.12, -5.24, 1.93],
        [-8.49, -4.21, 1.86],
        [-2.63, -7.28, 1.61],
        [0, -7.48, 1.85],
        [2.57, -7.24, 1.91],
    ] as const;
    for (const [x, z, height] of trees) tree(x, z, height);

    // Flowering branches spread over the two garden terraces.
    const petals = randomSource(172);
    for (const [x, z, size] of [
        [-5.67, -1.27, 1.49],
        [4.65, -1.25, 1.1],
        [-7.58, 2.81, 1.08],
        [7.67, 3.82, 0.93],
    ] as const) {
        shadeGround(x, z, size * 1.42);
        timber.add(0x623f2b, x, gardenHeight(x, z) + 0.71 * size, z, 0.16 * size, 1.48 * size, 0.16 * size, 0, 0.053);
        for (let j = 0; j < 19; j++) {
            const a = j * 2.39996;
            const radial = size * (j < 12 ? 0.79 : 0.31) * (0.81 + 0.36 * petals());
            const lift = gardenHeight(x, z) + size * ((j < 12 ? 1.59 : 1.99) + 0.38 * (petals() - 0.5));
            const bx = x + radial * Math.cos(a);
            const bz = z + radial * Math.sin(a);
            timber.add(
                0x70432c,
                (bx + x) * 0.5,
                lift - 0.36 * size,
                (bz + z) * 0.5,
                0.076 * size,
                1.1 * size,
                0.066 * size,
                -a,
                -0.81
            );
            const tone = new THREE.Color(0xf18b85).multiplyScalar(0.54 + 0.28 * petals());
            leaf.add(tone, bx, lift, bz, 0.344 * size, 0.26 * size, 0.32 * size, a);
            for (let k = 0; k < 63; k++) {
                const phi = k * 2.39996;
                const y = petals() * 1.7 - 0.7;
                const r = Math.sqrt(1 - y * y) * size * (0.37 + 0.11 * petals());
                const radius = (0.034 + 0.055 * petals()) * size;
                const color = new THREE.Color(k % 4 === 0 ? 0xffddd5 : k % 3 === 0 ? 0xfff6e2 : 0xf4a1aa);
                color.multiplyScalar(1 + 0.4 * y + 0.29 * petals());
                bloom.add(
                    color,
                    bx + r * Math.cos(phi),
                    lift + 0.34 * size * y,
                    bz + r * Math.sin(phi),
                    radius,
                    radius * 0.72,
                    radius,
                    phi,
                    y
                );
            }
        }
    }
    for (let i = 0; i < 280; i++) {
        const a = TAU * random(),
            r = between(0.81, 0.977) * rim(a);
        const x = 11 * Math.cos(a) * r,
            z = 8.45 * Math.sin(a) * r;
        if ((Math.abs(x) < 1.15 && z > 0) || (x < -8.7 && z > 2.9 && z < 4.15)) continue;
        const size = between(0.11, 0.44);
        shadeGround(x, z, size * 1.95);
        const hue = Math.floor(random() * 4);
        crown(hue, x, gardenHeight(x, z) + size * 0.28, z, size, size * between(0.73, 1.27));
        if (i % 3 === 0) continue;
        const color =
            random() < 0.28 ? 0xfff6d6 : random() < 0.54 ? 0xffaf2a : foliageRandom() < 0.46 ? 0xeb5363 : 0x97b3ff;
        for (let j = 0; j < 5; j++) {
            const angle = random() * TAU;
            const radius = between(0.04, 0.084);
            bloom.add(
                color,
                x + Math.cos(angle) * size * 0.69,
                gardenHeight(x, z) + size * between(0.96, 1.25),
                z + Math.sin(angle) * size * 0.71,
                radius,
                radius * 0.81,
                radius
            );
        }
    }
    for (let i = 0; i < 118; i++) {
        const a = (i * TAU) / 118;
        const p = shore(a, between(1.01, 1.036));
        if (Math.abs(p.x) < 0.86 && p.z > 4) continue;
        if (i % 13 === 0 || i % 23 === 0) continue;
        const size = between(0.074, 0.23) * (0.83 + 0.33 * Math.sin(a * 8.4));
        if (Math.sin(a * 7.2) > 0.13 && Math.abs(p.x) > 1.09) {
            const x = p.x * 1.058,
                z = 2.2 + (p.z - 2.2) * 1.091;
            const s = between(0.15, 0.335);
            crown(1 + (i % 3), x, 0.073, z, s, s * 0.85);
            for (let j = 0; j < 9; j++) {
                const r = between(0.041, 0.078);
                bloom.add(
                    i % 2 === 0 ? 0xffc5aa : 0xf8dd88,
                    x + between(-s, s),
                    s * 0.94,
                    z + between(-s, s),
                    r,
                    r * 0.84,
                    r
                );
            }
        }
        pebble.add(i % 3 ? 0xe0bc88 : 0xffecd0, p.x, 0.09, p.z, size, size * 0.67, size * 0.73, a);
    }
    for (const side of [-1, 1]) {
        for (let i = 0; i < 20; i++) {
            const scale = between(0.09, 0.19);
            pebble.add(
                i % 4 ? 0xe0c698 : 0x96ab7b,
                side * (0.7 + random() * 0.15),
                0.085,
                4.84 + i * 0.18,
                scale,
                scale * 0.75,
                0.21
            );
        }
    }
    for (let i = 0; i < 22; i++) {
        const angle = (i * TAU) / 22;
        if (angle > 1.48 && angle < 2.85) continue;
        const size = 0.18 + 0.07 * Math.cos(i);
        pebble.add(
            0x9c9978,
            -9.24 + 0.73 * Math.cos(angle),
            0.1,
            3.44 + 0.73 * Math.sin(angle),
            size,
            size * 1.3,
            size
        );
    }
    // Fractures run in clusters. Each taper is embedded in the same core as the shelf above it.
    const crystals = scatter(crystalShape());
    const fissures = randomSource(870153);
    for (const [x, y, z, w] of [
        [-2.9, -2.5, 6.17, 1.36],
        [1.98, -2.13, 6.45, 1.28],
        [-7.33, -1.56, 3.15, 1.09],
        [4.4, -2.45, -4.83, 1.22],
        [4.29, -2.51, 4.69, 1.57],
        [-0.48, -2.04, 6.93, 0.8],
        [5.12, -3.03, 1.09, 1.33],
    ] as const) {
        for (let j = 0; j < 22; j++) {
            const angle = j * 2.39996;
            const radius = 0.28 + 0.41 * fissures();
            const height = radius * (1.04 + 0.87 * fissures());
            const color = new THREE.Color(0xb19e8e).multiplyScalar(0.53 + 0.6 * fissures());
            boulder.add(
                color,
                x + w * Math.sin(angle),
                y + w * Math.cos(angle) * 0.69,
                z + 0.22 * Math.sin(j * 0.47),
                radius,
                height,
                radius * 0.83,
                angle,
                0.34 * Math.cos(7 * angle)
            );
        }
    }

    for (const [cx, cz, width, tip] of [
        [-7.6, 1.84, 1.63, 3.22],
        [-5.17, 4.36, 2.01, 4.86],
        [0.74, 2.36, 2.17, 7.23],
        [2.86, 3.89, 1.88, 5.26],
        [6.51, 2.18, 1.61, 3.59],
        [1.62, -2.85, 2.24, 5.99],
        [-5.1, -3.2, 1.68, 3.84],
        [6.8, -2.72, 1.74, 3.17],
    ] as const) {
        for (let i = 0; i < 24; i++) {
            const a = i * 2.39996;
            const radial = i === 0 ? 0 : Math.sqrt(random());
            const x = cx + Math.cos(a) * radial * width,
                z = cz + Math.sin(a) * radial * width;
            const bottom = Math.max(1.54, tip * (1 - 0.45 * radial) * between(0.88, 1.14));
            const top = 0.82 + random() * 0.53;
            const size = between(0.44, 0.98);
            const tint = new THREE.Color(random() > 0.43 ? 0xcab396 : 0x897e87).multiplyScalar(between(0.62, 1.2));
            boulder.add(
                tint,
                x,
                -(top + bottom) / 2,
                z,
                size,
                (bottom - top) / 2,
                size * 0.86,
                a,
                0.13 * Math.sin(i * 5)
            );
        }
    }
    for (let i = 0; i < 390; i++) {
        const a = random() * TAU;
        const edge = rim(a) * between(0.85, 0.994);
        const x = Math.cos(a) * 11 * edge,
            z = Math.sin(a) * 8.45 * edge;
        if ((Math.abs(x) < 1.02 && z > 0) || (x < -8.2 && z > 2.41 && z < 4.78)) continue;
        const y = gardenHeight(x, z),
            size = between(0.22, 0.86);
        const stone = new THREE.Color(i % 3 ? 0xb2aa98 : 0x9a8a81).multiplyScalar(between(0.68, 1.34));
        boulder.add(
            stone,
            x,
            y - 0.17 - size * 0.46,
            z,
            size,
            size * between(0.64, 1.22),
            size * between(0.71, 1.25),
            a,
            between(-1.07, 0.91)
        );
        if (i % 3 !== 0) continue;
        const length = between(5, 29) * (1 + 0.43 * Math.cos(6 * a));
        const outer = rim(a);
        for (let j = 0; j < length; j++) {
            const width = between(0.065, 0.164) * (1 - (0.45 * j) / length);
            const radial = outer + 0.022 + 0.014 * Math.sin(j * 0.47);
            const px = 11 * Math.cos(a) * radial + 0.096 * Math.sin(j * 0.69);
            const pz = 8.45 * Math.sin(a) * radial + 0.13 * Math.cos(j * 0.28);
            const green = tint(Math.floor(random() * 4));
            for (let k = 0; k < 4; k++)
                tips.add(
                    green,
                    px + between(-width, width),
                    y + 0.07 - j * 0.085,
                    pz + between(-width, width),
                    width * 0.57,
                    width * 1.23,
                    width * 0.34,
                    random() * TAU,
                    between(-1.45, 1.45)
                );
            if (j % 5 === 1) bloom.add(0xffc6e1, px, y - j * 0.085, pz, 0.063, 0.099, 0.062);
        }
    }
    for (const [x, y, z, scale] of [
        [-7.21, -1.89, 5.45, 1.42],
        [-4.66, -3.31, 6.04, 1.12],
        [0.67, -5.85, 2.86, 1.16],
        [3.64, -2.78, 6.32, 1.49],
        [7.57, -1.91, 4.57, 1.21],
        [4.9, -2.29, -4.83, 1.24],
        [-4.66, -2.71, -4.15, 1.06],
    ] as const) {
        const outward = Math.atan2(-z, x);
        boulder.add(0xad927f, x, y + 0.56 * scale, z, 0.79 * scale, 0.58 * scale, 0.69 * scale, outward, 0.18);
        for (let i = 0; i < 7; i++) {
            const a = i * 2.39996;
            const r = i === 0 ? 0 : between(0.24, 0.54) * scale;
            const w = scale * (i === 0 ? 0.24 : between(0.081, 0.163));
            const h = scale * (i === 0 ? 1.88 : between(0.57, 1.44));
            crystals.add(
                0xffffff,
                x + r * Math.cos(a),
                y + between(-0.25, 0.32),
                z + r * Math.sin(a),
                w,
                h,
                w,
                outward + a * 0.43,
                0.22 + 0.57 * random()
            );
        }
    }
    const gem = crystals.build(
        new THREE.MeshStandardMaterial({
            vertexColors: true,
            flatShading: true,
            roughness: 0.23,
            metalness: 0.12,
            emissive: 0xffac33,
            emissiveIntensity: 0.24,
        })
    );
    group.add(gem);

    // A short run of stepping stones joins the bridge to the two garden paths.
    for (const side of [-1, 1]) {
        for (let i = 0; i < 17; i++) {
            const f = i / 16;
            const x = side * (1.29 + f * (side > 0 ? 4.1 : 2.55));
            const z = 6.19 - f * f * (side > 0 ? 1.73 : 0.76) + 0.086 * Math.sin(f * 6.1);
            const r = 0.2 + 0.03 * Math.sin(9.37 * i);
            pebble.add(i % 3 === 0 ? 0xd7c9ad : 0xead2aa, x, gardenHeight(x, z) + 0.028, z, r, 0.067, r * 1.47, f);
        }
    }
    // Plant the cottage foundations and soften the transition from the palace steps to the water.
    for (const [x, z, length] of [
        [-2.45, -0.71, 2.4],
        [2.46, -0.72, 2.53],
        [-6.23, 2.02, 1.43],
        [5.88, 4.34, 1.22],
        [6.4, 2.43, 1.76],
        [-4.52, 5.75, 1.2],
        [-5.66, -1.27, 2.7],
        [4.78, -1.11, 1.61],
    ] as const) {
        const level = gardenHeight(x, z);
        for (let i = 0; i < 18; i++) {
            const px = x + (random() - 0.5) * length,
                pz = z + between(-0.22, 0.21);
            const r = between(0.11, 0.29);
            const y = gardenHeight(px, pz);
            if (level > y + 0.05)
                boulder.add(0xb99d7e, px, y - 0.08, pz, r * 1.33, level - y + 0.11, r, random(), 0.27);
            crown(i % 3, px, y + 0.063, pz, r, r * 0.91);
            for (let j = 0; j < 4; j++) {
                const scale = between(0.029, 0.068);
                bloom.add(
                    i % 3 ? 0xffb6a6 : 0xffde7b,
                    px + between(-r, r),
                    y + r,
                    pz + between(-r, r),
                    scale,
                    scale * 0.87,
                    scale
                );
            }
        }
    }
    const matte = new THREE.MeshStandardMaterial({ roughness: 0.91 });
    const flowers = new THREE.MeshStandardMaterial({ roughness: 0.78, emissive: 0x8f454d, emissiveIntensity: 0.17 });
    const foliage = new THREE.MeshStandardMaterial({ roughness: 0.93 });
    const rock = new THREE.MeshStandardMaterial({ roughness: 0.93 });
    applyFinish("foliage", 0.042, foliage);
    applyFinish("rock", 0.068, rock);
    group.add(
        leaf.build(foliage),
        tips.build(matte),
        timber.build(matte),
        boulder.build(rock),
        pebble.build(matte),
        bloom.build(flowers)
    );
    return group;
}

// Motes drift up through the leaves. Their glow fades at both ends of each cycle.
function pollen() {
    const time = new THREE.Uniform(0);
    const sprites = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            uniforms: { time },
            vertexShader: `
            varying vec2 mote;
            varying float luminosity;
            uniform float time;
            void main(){
                float index=float(gl_InstanceID);
                float theta=index*2.39996;
                float radius=6.6+3.8*sin(index*4.81);
                float age=fract(index*.61803399+time*(.082+.026*sin(index)));
                vec3 p=vec3(radius*cos(theta),-1.8+age*7.4,radius*sin(theta)*.78);
                p.xz+=.39*vec2(sin(theta*35.+time*.57),cos(theta+time*.65));
                luminosity=sin(3.14159*age)*(.38+.62*pow(.5+.5*sin(time*2.8+theta),3.));
                vec4 center=modelViewMatrix*vec4(p,1.);
                center.xy+=position.xy*(.12+.25*luminosity);
                gl_Position=projectionMatrix*center;
                mote=uv*2.-1.;
            }
        `,
            fragmentShader: `
            varying vec2 mote;
            varying float luminosity;
            void main(){
                float d=dot(mote,mote);
                float halo=.33*exp(-4.9*d)+.92*exp(-120.*d);
                gl_FragColor=vec4(1.64,1.05,.38,luminosity*halo);
                #include <colorspace_fragment>
            }
        `,
        }),
        134
    );
    sprites.frustumCulled = false;
    return { sprites, time };
}

export function createWorld() {
    const group = new THREE.Group();
    group.name = "island-landscape";
    const random = randomSource(531840);
    const water = createWater(random);
    const terrain = bedrock(random);
    group.add(terrain, gardens(random, terrain.material), water.group);
    const dust = pollen();
    group.add(dust.sprites);
    return {
        group,
        update(time: number) {
            water.update(time);
            dust.time.value = time;
        },
    };
}
