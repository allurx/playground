/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import {
    BoxGeometry,
    BufferGeometry,
    Color,
    CylinderGeometry,
    DoubleSide,
    Euler,
    Float32BufferAttribute,
    Group,
    InstancedMesh,
    Matrix4,
    MeshLambertMaterial,
    MeshStandardMaterial,
    PlaneGeometry,
    Quaternion,
    RingGeometry,
    SphereGeometry,
    Vector3,
} from "three";
import type { Material } from "three";
import { grain } from "./surfaces.ts";
import type { SceneSurfaces } from "./surfaces.ts";

type Triple = [number, number, number];

// Use the same seed for the trees, flowers and path on every visit.
export function sequence(seed: number) {
    return () => {
        seed = Math.imul(seed, 1664525) + 1013904223;
        return (seed >>> 0) / 4294967296;
    };
}

// Batch the transforms and colours of each shape into a single draw.
export function batch(geometry: BufferGeometry, material: Material) {
    const pieces: { color: number; matrix: Matrix4 }[] = [];

    function add(color: number, center: Triple, size: Triple, rotation: Triple | Quaternion = [0, 0, 0]) {
        const matrix = new Matrix4();
        if (rotation instanceof Quaternion) matrix.makeRotationFromQuaternion(rotation);
        else matrix.makeRotationFromEuler(new Euler(...rotation));
        matrix.scale(new Vector3(...size)).setPosition(...center);
        pieces.push({ color, matrix });
    }

    function build(castShadow = true) {
        const mesh = new InstancedMesh(geometry, material, pieces.length);
        const tint = new Color();
        pieces.forEach(({ color, matrix }, i) => {
            mesh.setColorAt(i, tint.setHex(color));
            mesh.setMatrixAt(i, matrix);
        });
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
        return mesh;
    }

    return { add, build };
}

// Fold each leaf along its midrib, leaving gaps between the sunlit tips.
export function createLeafCluster(kind: "tree" | "vine" = "tree") {
    const vine = kind === "vine";
    const twigs = vine ? 8 : 14;
    const random = sequence(731);
    const positions: number[] = [];
    const colors: number[] = [];

    function vertex(p: Vector3, light: number) {
        const tint = light * (0.86 + 0.45 * p.y);
        positions.push(p.x, p.y, p.z);
        colors.push(tint * (1 + p.y * 0.36), tint, tint * (1 - p.y * 0.3));
    }

    for (let i = 0; i < twigs; i++) {
        const angle = 2.4 * i + 0.31 * random();
        const axis = new Vector3(Math.cos(angle), (vine ? 0.255 : 0.145) * i - 0.82, Math.sin(angle)).normalize();
        const cross = new Vector3(-axis.z, 0, axis.x).normalize();
        for (let j = 0; j < 5; j++) {
            const root = axis.clone().multiplyScalar(0.11 + 0.15 * j);
            const direction = axis.clone().addScaledVector(cross, (j % 2 ? -1 : 1) * (0.55 + 0.72 * random()));
            direction.y += 0.71 * random() - 0.26;
            direction.normalize();
            const tip = root.clone().addScaledVector(direction, 0.26 + 0.14 * random());
            const middle = root.clone().lerp(tip, 0.47);
            middle.y -= 0.055;
            const wing = new Vector3(-direction.z, 0.72 * random() - 0.36, direction.x)
                .normalize()
                .multiplyScalar((vine ? 0.113 : 0.065) + 0.047 * random());
            const light = 0.67 + 0.52 * random() + 0.043 * j;
            for (const side of [-1, 1]) {
                const edge = middle.clone().addScaledVector(wing, side);
                // A folded pair of triangles is enough for the small leaves cascading over the rock faces.
                if (vine) {
                    vertex(root, light * 0.54);
                    vertex(edge, light * (1 + 0.1 * side));
                    vertex(tip, light * 1.23);
                    continue;
                }
                const shoulder = root
                    .clone()
                    .lerp(edge, 0.66)
                    .addScaledVector(wing, 0.23 * side);
                shoulder.y += 0.031;
                const edgeLight = light * (1 + 0.12 * side);
                vertex(root, light * 0.54);
                vertex(shoulder, light * 0.83);
                vertex(middle, light * 0.98);
                vertex(middle, light * 0.98);
                vertex(shoulder, light * 0.83);
                vertex(edge, edgeLight);
                vertex(middle, light * 0.98);
                vertex(edge, edgeLight);
                vertex(tip, light * 1.22);
            }
        }
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    return geometry;
}

export function createLeafMaterial() {
    const leaves = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    // Lend the back of each leaf a warm tint from the same shadowed light.
    leaves.onBeforeCompile = (shader) => {
        const lighting = "#include <lights_lambert_pars_fragment>";
        shader.fragmentShader = shader.fragmentShader.replace(
            lighting,
            `
            ${lighting}
            void illuminateLeaf(IncidentLight light, vec3 pos, vec3 n, vec3 viewDir,
                                vec3 coatNormal, LambertMaterial leaf, inout ReflectedLight reflected) {
                RE_Direct_Lambert(light, pos, n, viewDir, coatNormal, leaf, reflected);
                float through = max(0.0, -dot(n, light.direction));
                reflected.directDiffuse += through * light.color * vec3(0.37,0.28,0.10) * BRDF_Lambert(leaf.diffuseColor);
            }
            #undef RE_Direct
            #define RE_Direct illuminateLeaf
        `
        );
    };
    return leaves;
}

export function createBark() {
    const trunk = new CylinderGeometry(0.55, 1, 1, 16, 7);
    const vertices = trunk.getAttribute("position");
    const uv = trunk.getAttribute("uv");
    const colors: number[] = [];
    for (let i = 0; i < vertices.count; i++) {
        const a = Math.atan2(vertices.getX(i), vertices.getZ(i));
        const h = vertices.getY(i);
        const furrow = Math.cos(5 * a + h) + 0.66 * Math.sin(7 * a - 3 * h);
        const r = 1 + 0.073 * furrow + 0.086 * Math.cos(3 * a) + 0.1 * (0.5 - h) ** 4;
        const light = 0.86 + 0.27 * furrow + 0.26 * h;
        vertices.setXYZ(
            i,
            r * vertices.getX(i) + 0.24 * Math.sin(6.28 * h),
            h,
            r * vertices.getZ(i) + 0.161 * Math.cos(3.14 * h)
        );
        uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 0.64);
        colors.push(light, light * 0.94, light * 0.78);
    }
    trunk.setAttribute("color", new Float32BufferAttribute(colors, 3));
    trunk.computeVertexNormals();
    return trunk;
}

function createTimber() {
    // Sample the grain along each board before turning the posts and rails.
    const board = new BoxGeometry(1, 1, 1, 3, 1, 3);
    const points = board.getAttribute("position");
    const normals = board.getAttribute("normal");
    const uv = board.getAttribute("uv");
    for (let i = 0; i < points.count; i++) {
        const x = points.getX(i);
        const z = points.getZ(i);
        const corner = Math.abs(x * z) > 0.2;
        const edge = corner ? 0.464 : 0.5;
        points.setXYZ(
            i,
            Math.sign(x) * (Math.abs(x) < 0.4 ? 0.414 : edge),
            points.getY(i),
            Math.sign(z) * (Math.abs(z) < 0.4 ? 0.414 : edge)
        );
        const u = normals.getX(i) ? z : x;
        if (!normals.getY(i)) uv.setX(i, 0.38 + 0.22 * u);
    }
    board.computeVertexNormals();
    return board;
}

function createFlagstone() {
    const stone = new RingGeometry(0, 1, 14, 3).rotateX(-Math.PI / 2);
    const points = stone.getAttribute("position");
    const uv = stone.getAttribute("uv");
    for (let i = 0; i < points.count; i++) {
        const x = points.getX(i);
        const z = points.getZ(i);
        const ring = Math.round(3 * Math.hypot(x, z));
        if (ring === 0) {
            points.setY(i, 0.5);
            continue;
        }
        const a = Math.atan2(x, z);
        const shape = 1 + 0.09 * Math.sin(3 * a) + 0.058 * Math.cos(5 * a + 1) + 0.038 * Math.sin(8 * a);
        const r = shape * (ring === 1 ? 0.81 : ring === 2 ? 0.977 : 1);
        const y = ring === 1 ? 0.5 : ring === 2 ? 0.275 + 0.103 * Math.cos(5 * a) : -0.5;
        const u = Math.sign(x) * Math.abs((3 * x) / ring) ** 0.7 * r;
        const v = Math.sign(z) * Math.abs((3 * z) / ring) ** 0.7 * r;
        points.setXYZ(i, u, y, v);
        uv.setXY(i, 0.5 + u * 0.415, 0.5 + v * 0.225);
    }
    stone.computeVertexNormals();
    return stone;
}

function createBlade() {
    const blade = new PlaneGeometry(1, 2, 1, 2);
    const vertices = blade.getAttribute("position");
    const colors: number[] = [];
    for (let i = 0; i < vertices.count; i++) {
        const t = (vertices.getY(i) + 1) / 2;
        vertices.setX(i, vertices.getX(i) * (1 - 0.96 * t * t));
        vertices.setZ(i, t * (1 - t));
        colors.push(0.49 + t, 0.55 + t * 0.81, 0.4 + t * 0.44);
    }
    blade.setAttribute("color", new Float32BufferAttribute(colors, 3));
    blade.computeVertexNormals();
    return blade;
}

export function createGarden(surfaces: SceneSurfaces) {
    const group = new Group();
    const random = sequence(3627);
    const bark = new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.94,
        map: grain,
        bumpMap: grain,
        bumpScale: 0.1,
    });
    const branches = batch(createBark(), bark);
    const leaves = createLeafMaterial();
    const foliage = batch(createLeafCluster(), leaves);
    const timber = batch(createTimber(), surfaces.fenceWood);
    const stones = batch(createFlagstone(), surfaces.pathStone);
    const grass = batch(createBlade(), leaves);
    const blooms = batch(new SphereGeometry(1, 7, 5), new MeshLambertMaterial());

    // The outer branches reach towards the sun above the darker lower canopy.
    function tree(x: number, z: number, height: number, width: number) {
        function bough(start: Triple, end: Triple, radius: number) {
            const scale = new Vector3(width, height, width);
            const a = new Vector3(...start).multiply(scale);
            const b = new Vector3(...end).multiply(scale);
            const axis = b.clone().sub(a);
            const length = axis.length();
            const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize());
            const center = a.lerp(b, 0.5).add(new Vector3(x, 0, z));
            branches.add(0x906043, center.toArray(), [radius * width, length * 1.08, radius * width], rotation);
        }

        const fork: Triple = [0.105 * random(), 0.24 + 0.1 * random(), 0.018];
        const bend: Triple = [-0.19 + 0.14 * random(), 0.46, -0.04];
        bough([0, -0.02, 0], fork, 0.166);
        bough(fork, bend, 0.12);
        bough(bend, [-0.1, 0.81, -0.01], 0.083);
        bough(fork, [0.36, 0.436, 0.12], 0.072);
        bough([0.36, 0.436, 0.12], [0.67, 0.592, 0.23], 0.043);
        bough([0.67, 0.592, 0.23], [0.86, 0.69, 0.15], 0.025);
        bough(bend, [-0.33, 0.607, -0.33], 0.046);
        bough([-0.33, 0.607, -0.33], [-0.59, 0.715, -0.26], 0.022);
        bough([-0.58, 0.5, 0.1], [-0.87, 0.55, 0.03], 0.043);
        bough([-0.87, 0.55, 0.03], [-1.03, 0.62, 0.21], 0.023);
        bough([0.36, 0.436, 0.12], [0.47, 0.64, 0.05], 0.047);
        bough(bend, [-0.58, 0.5, 0.1], 0.082);
        bough([-0.58, 0.5, 0.1], [-0.69, 0.64, 0.13], 0.046);
        bough(bend, [-0.11, 0.64, 0.54], 0.06);
        for (const angle of [0.4, 2.5, 4.6]) {
            bough([0, 0.083, 0], [0.34 * Math.sin(angle), 0.005, 0.34 * Math.cos(angle)], 0.085);
        }

        function crown(color: number, dx: number, y: number, dz: number, radius: number, rise: number) {
            const count = width > 0.65 ? 9 : 6;
            const phase = random() * Math.PI * 2;
            for (let i = 0; i < count; i++) {
                const a = phase + i * 2.4;
                const distance = i === 0 ? 0 : (0.32 + 0.4 * random()) * radius;
                const center: Triple = [
                    x + (dx + distance * Math.cos(a)) * width,
                    (y + (random() - 0.46) * rise) * height,
                    z + (dz + distance * Math.sin(a)) * width,
                ];
                const r = radius * width * (0.53 + 0.25 * random());
                foliage.add(
                    color,
                    center,
                    [r, rise * height * (0.56 + 0.36 * random()), r * 0.82],
                    [random() * 0.57, a, random() * 0.9 - 0.45]
                );
            }
        }

        crown(0x768534, -0.93, 0.594, 0.191, 0.338, 0.107);
        crown(0x709333, 0.723, 0.628, 0.19, 0.339, 0.11);
        crown(0x42793a, -0.41, 0.74, -0.34, 0.46, 0.15);
        crown(0x25664a, -0.06, 0.59, -0.15, 0.84, 0.18);
        crown(0x4b8b40, -0.69, 0.61, 0.1, 0.59, 0.141);
        crown(0x72aa37, 0.43, 0.65, 0.06, 0.51, 0.15);
        crown(0x43863d, 0, 0.65, 0.47, 0.48, 0.14);
        crown(0x80b73d, -0.38, 0.74, 0.38, 0.56, 0.15);
        crown(0xb4ca42, 0.25, 0.79, 0.16, 0.51, 0.15);
        crown(0x69a238, -0.56, 0.79, -0.24, 0.5, 0.15);
        crown(0xbacd47, -0.15, 0.89, -0.04, 0.53, 0.132);
    }

    tree(-2.23, 0.37, 3.17, 1.04);
    tree(2.43, -1.22, 1.89, 0.59);

    function shrub(x: number, z: number, r: number) {
        for (let i = 0; i < 5; i++) {
            const a = 2.4 * i + random();
            const spread = i === 0 ? 0 : 0.62 * r;
            foliage.add(
                i === 0 ? 0x398147 : i % 2 ? 0x79ac3d : 0x9fbe3c,
                [x + spread * Math.cos(a), r * (0.2 + 0.17 * random()), z + spread * Math.sin(a)],
                [r * 0.75, r * (0.58 + 0.26 * random()), r * 0.7],
                [0.2, a, 0.2]
            );
        }
    }

    shrub(-2.63, -0.44, 0.46);
    shrub(-2.04, -1.21, 0.64);
    shrub(1.96, -1.71, 0.45);
    shrub(-2.13, 0.71, 0.32);
    shrub(-1.49, 0.44, 0.35);
    shrub(0.37, 0.74, 0.26);
    shrub(2.12, 0.4, 0.43);
    shrub(2.74, 0.11, 0.27);
    shrub(2.68, -0.42, 0.54);
    shrub(-1.58, 2.36, 0.26);

    // Leave openings in the fence for the path and the water.
    function fence(start: number, count: number) {
        const step = 0.21;
        const radius = 2.84;
        for (let i = 0; i < count; i++) {
            const a = start + i * step;
            const x = radius * Math.cos(a);
            const z = radius * Math.sin(a);
            const y = 0.23 + 0.022 * Math.sin(i * 4);
            timber.add(i % 2 ? 0xa96639 : 0xbb7949, [x, y - 0.02, z], [0.117, 2 * y, 0.13], [0, -a, 0]);
            timber.add(0xe0ae70, [x, 2 * y - 0.01, z], [0.14, 0.045, 0.15], [0, -a, 0]);

            if (i === 0) continue;
            const mid = a - step / 2;
            const inset = radius * Math.cos(step / 2);
            const along = new Quaternion().setFromEuler(new Euler(Math.PI / 2, -mid, 0, "YXZ"));
            for (const level of [0.13, 0.32]) {
                const center: Triple = [inset * Math.cos(mid), level, inset * Math.sin(mid)];
                timber.add(
                    level < 0.2 ? 0xc58755 : 0xd99e61,
                    center,
                    [0.07, 2 * radius * Math.sin(step / 2), 0.09],
                    along
                );
            }
        }
    }

    fence(2.12, 4);
    fence(0.15, 3);
    fence(4.29, 5);

    // Keep the stepping stones clear of grass.
    function pathX(z: number) {
        return -0.55 + 0.28 * Math.sin((z - 0.7) * 1.97);
    }

    const sandstone = new Color(0xe6c59a);
    const slab = new Color();
    for (let i = 0; i < 8; i++) {
        const z = 0.83 + i * 0.289;
        const x = pathX(z);
        const height = 0.028 + 0.018 * random();
        const angle = 0.47 * Math.cos((z - 0.7) * 1.97) + (i % 2) * Math.PI + (random() - 0.5) * 0.24;
        const tint = slab.setHex(0xb3a18a).lerp(sandstone, random());
        const length = 0.118 + 0.024 * random();
        stones.add(tint.getHex(), [x, height - 0.038, z], [0.276 + 0.074 * random(), 0.076, length], [0, angle, 0]);
        if (random() < 0.68) {
            const side = random() < 0.5 ? 1 : -1;
            stones.add(
                0xbaa387,
                [x + side * 0.361, 0, z + random() * 0.145],
                [0.035 + 0.065 * random(), 0.059, 0.043],
                [0, i, 0]
            );
        }
    }

    function flower(x: number, z: number, height: number, color: number, petals: number) {
        const stem = new Vector3(x, height, z);
        const tilt = -0.45 - 0.77 * random();
        const yaw = (random() - 0.5) * 1.68;
        const r = 0.018 + height * 0.125;
        grass.add(0x578a39, [x, height * 0.52, z], [0.018, height * 0.55, 0.023], [0, yaw, 0]);
        grass.add(0x7eb73f, [x, height * 0.39, z], [0.053, height * 0.32, 0.045], [0, yaw, random() - 0.5]);
        for (let i = 0; i < petals; i++) {
            const a = (2 * Math.PI * i) / petals + x;
            const facing = new Quaternion().setFromEuler(new Euler(tilt, yaw, a, "YXZ"));
            const center = new Vector3(0, r, 0).applyQuaternion(facing).add(stem);
            blooms.add(color, center.toArray(), [(r * 3.25) / petals, r * 1.06, r * 0.44], facing);
        }
        const center = new Vector3(0, 0, r * 0.34).applyEuler(new Euler(tilt, yaw, 0, "YXZ")).add(stem);
        blooms.add(petals === 8 ? 0xac692e : 0xffb729, center.toArray(), [r * 0.66, r * 0.66, r * 0.57]);
    }

    function bouquet(x: number, z: number, color: number) {
        const count = 3 + Math.floor(random() * 4);
        const phase = random() * Math.PI * 2;
        for (let i = 0; i < count; i++) {
            const a = phase + i * 2.4;
            const r = 0.096 * Math.sqrt(i);
            const u = x + Math.cos(a) * r;
            const v = z + Math.sin(a) * r;
            if (v > 0.65 && Math.abs(u - pathX(v)) < 0.38) continue;
            const h = i === 0 ? 0.281 + 0.107 * random() : 0.11 + 0.145 * random();
            const daisy = random() < 0.31;
            flower(u, v, h, daisy ? 0xfff4d7 : color, daisy ? 8 : 5);
        }
    }

    bouquet(-1.95, 1.25, 0xffcd34);
    bouquet(-2.68, 0.73, 0xff8aa3);
    bouquet(-1.39, 1.41, 0xfffcde);
    bouquet(-1.05, 0.99, 0xff6782);
    bouquet(-1.33, 2.1, 0xffe447);
    bouquet(-1.24, 2.7, 0xff8aa3);
    bouquet(0.24, 2.5, 0xffcc30);
    bouquet(0.2, 1.92, 0xff6c72);
    bouquet(0.12, 1.17, 0xfff9df);
    bouquet(1.47, 1.04, 0xffdb2f);
    bouquet(1.96, 0.87, 0xff6579);
    bouquet(2.4, 1.27, 0xff758c);
    bouquet(1.32, -1.42, 0xf5ac28);
    bouquet(0.26, -1.92, 0xc1a2f2);
    bouquet(-1.16, -1.97, 0xff7c68);
    bouquet(-1.43, -2.14, 0xf5c648);

    // Vary the golden angle slightly to break up the arcs of grass.
    for (let i = 0; i < 310; i++) {
        const radius = 3.17 * Math.sqrt(i / 310);
        const azimuth = i * 2.39996 + 0.12 * Math.sin(i * 8);
        const x = radius * Math.cos(azimuth);
        const z = radius * Math.sin(azimuth);
        if (x > -1.5 && x < 2.1 && z > -1.77 && z < 0.71) continue;
        if (z > 0.65 && Math.abs(x - pathX(z)) < 0.42) continue;
        if (Math.hypot(x - 1.45, z - 2.25) < 1.05) continue;

        const lush = 0.5 + 0.5 * Math.sin(x * 3.7 + z) * Math.cos(z * 5.9 - x);
        const height = 0.027 + (0.04 + 0.095 * lush) * random();
        const count = 2 + Math.floor(lush * 5);
        for (let j = 0; j < count; j++) {
            const angle = i + 2.4 * j + random() * 0.38;
            const h = height * (0.49 + 0.65 * random());
            const color = random() < 0.17 ? 0xdbc767 : lush > 0.48 ? 0x63983b : 0x9bb941;
            const center: Triple = [x + h * Math.cos(angle), h * 0.75, z + h * Math.sin(angle)];
            grass.add(color, center, [0.034, h, 0.04], [0, -angle, -0.4 - 0.28 * Math.cos(i + j)]);
        }
    }

    // The rear garden comes into view when orbiting past the chimney.
    shrub(-1.72, -1.68, 0.46);
    shrub(0.56, -1.69, 0.53);
    shrub(1.37, -1.33, 0.31);
    bouquet(-0.52, -1.89, 0xf6bf41);
    bouquet(1.25, -2.02, 0xff8aa3);
    bouquet(0.51, -2.21, 0xfffcde);

    const crowns = foliage.build();
    const meadow = new Group();
    meadow.add(grass.build(false), blooms.build(false));
    group.add(branches.build(), crowns, timber.build(), stones.build(), meadow);

    // Shear each batch at ground level so roots stay fixed in the breeze.
    crowns.matrixAutoUpdate = false;
    meadow.matrixAutoUpdate = false;
    function update(time: number) {
        const breeze = Math.sin(time * 1.25) + 0.38 * Math.sin(time * 2.86);
        crowns.matrix.makeShear(0, 0, 0.019 * breeze, 0, 0, 0);
        meadow.matrix.makeShear(0, 0, 0.118 * breeze, 0, 0, 0);
        crowns.matrixWorldNeedsUpdate = true;
        meadow.matrixWorldNeedsUpdate = true;
    }

    return { group, update };
}
