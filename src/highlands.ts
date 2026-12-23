/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { createRailway } from "./railway.ts";

const tau = Math.PI * 2;
const stone = 0xdec296;
const ivory = 0xffefd0;
const slate = 0x44668c;
const brass = 0xdf922e;
const timber = 0x68321c;
const shadow = 0x48332a;

const tile = 0xbf4822;

type Point = [number, number, number];

// Bake the repeated surfaces once. Windows use their own light rather than the terrain illumination.
function finish(kind: "limestone" | "slate" | "rough" | "lamp") {
    const size = 128;
    const bytes = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
        const u = (i % size) / size,
            v = Math.floor(i / size) / size;
        const grit = (Math.imul(i ^ (i >>> 5), 2654435761) >>> 0) / 4294967296;
        const vein =
            Math.sin(tau * (2 * u + 3 * v) + Math.cos(tau * (3 * u - v))) + 0.54 * Math.sin(tau * (9 * u - 3 * v));
        const p = i * 4;
        if (kind === "lamp") {
            const intensity = Math.exp(-7 * ((u - 0.48) ** 2 + (v - 0.58) ** 2));
            bytes[p] = Math.min(255, 174 + intensity * 202);
            bytes[p + 1] = Math.min(255, 52 + intensity * 216);
            bytes[p + 2] = 14 + intensity * 117;
        } else {
            let level = 199 + 19 * vein + 86 * (grit - 0.5);
            if (kind !== "rough") {
                const row = Math.floor(10 * v);
                const vertical = (v * 10) % 1;
                const column = (kind === "slate" ? 27 : 12) * u + (row % 2) * 0.5;
                const horizontal = column % 1;
                const seam = vertical < 0.084 || horizontal < 0.058;
                const dark = kind === "slate" ? 0.43 : 0.72;
                level =
                    (215 + 42 * (grit - 0.5) + 21 * Math.sin(Math.floor(column) * 61 + row * 7)) * (seam ? dark : 1);
                if (kind === "slate") level *= 1 - 0.3 * vertical;
            }
            bytes.fill(Math.min(level, 255), p, p + 3);
        }
        bytes[p + 3] = 255;
    }
    const map = new THREE.DataTexture(bytes, size, size);
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.needsUpdate = true;
    if (kind === "lamp")
        return new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.62, 1.3, 1.05), toneMapped: false });
    return new THREE.MeshStandardMaterial({
        map,
        bumpMap: map,
        bumpScale: kind === "rough" ? 0.078 : 0.034,
        roughness: kind === "slate" ? 0.55 : 0.82,
    });
}

function shapes() {
    const gable = new THREE.CylinderGeometry(1, 1, 1, 3).rotateX(-Math.PI / 2);
    gable.scale(1 / Math.sqrt(3), 2 / 3, 1).translate(0, 1 / 3, 0);
    const rock = new THREE.IcosahedronGeometry(1, 1);
    const vertices = rock.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
        const x = vertices.getX(i),
            y = vertices.getY(i),
            z = vertices.getZ(i);
        const scale = 1 + 0.085 * Math.sin(7 * x + 4 * z) + 0.068 * Math.cos(5 * y - 3 * x);
        vertices.setXYZ(i, x * scale + y * 0.17, y * scale, z * scale);
    }
    rock.computeVertexNormals();
    // Smooth the shared silhouette without subdividing thousands of flowers.
    const leaf = new THREE.IcosahedronGeometry();
    leaf.setAttribute("normal", leaf.getAttribute("position").clone());
    return {
        rock,
        box: new THREE.BoxGeometry(),
        wall: new THREE.BoxGeometry(),
        window: new THREE.BoxGeometry(),
        dial: new THREE.CylinderGeometry(1, 1, 1, 28).rotateX(Math.PI / 2),
        gable,
        tower: new THREE.CylinderGeometry(1, 1, 1, 12),
        mill: new THREE.CylinderGeometry(0.59, 1, 1, 10),
        spire: new THREE.CylinderGeometry(0.04, 1, 1, 12),
        pyramid: new THREE.CylinderGeometry(0.045, 1, 1, 4).rotateY(Math.PI / 4),
        leaf,
        tuft: new THREE.OctahedronGeometry(),
        wheel: new THREE.CylinderGeometry(1, 1, 1, 16).rotateX(Math.PI / 2),
        hoop: new THREE.TorusGeometry(1, 0.09, 5, 32),
    };
}

type Shape = keyof ReturnType<typeof shapes>;
export type Batch = ReturnType<typeof batch>;

// Store each primitive once. Moving groups have independent instance transforms.
function batch(group: THREE.Group, geometry: ReturnType<typeof shapes>, materials: Record<Shape, THREE.Material>) {
    const pieces = new Map<Shape, { matrix: THREE.Matrix4; color: THREE.Color }[]>();
    const node = new THREE.Object3D();
    let base = new THREE.Matrix4();

    function local(origin: Point, yaw: number, draw: () => void) {
        const previous = base;
        base = previous.clone().multiply(new THREE.Matrix4().makeRotationY(yaw).setPosition(...origin));
        draw();
        base = previous;
    }
    function put(shape: Shape, color: THREE.ColorRepresentation, point: Point, size: Point, rx = 0, ry = 0, rz = 0) {
        node.position.set(...point);
        node.scale.set(...size);
        node.rotation.set(rx, ry, rz, "YXZ");
        node.updateMatrix();
        let list = pieces.get(shape);
        if (!list) {
            list = [];
            pieces.set(shape, list);
        }
        list.push({ matrix: node.matrix.clone().premultiply(base), color: new THREE.Color(color) });
    }
    function box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, rz = 0) {
        put("box", color, [x, y, z], [w, h, d], 0, 0, rz);
    }
    function finish() {
        for (const [shape, list] of pieces) {
            const mesh = new THREE.InstancedMesh(geometry[shape], materials[shape], list.length);
            for (const [index, item] of list.entries()) {
                mesh.setMatrixAt(index, item.matrix);
                mesh.setColorAt(index, item.color);
            }
            mesh.castShadow = mesh.receiveShadow = shape !== "window" && shape !== "dial";
            group.add(mesh);
        }
        pieces.clear();
    }
    return { local, put, box, finish };
}

function windowPane(b: Batch, x: number, y: number, z: number, w: number, h: number) {
    b.box(shadow, x, y, z, w + 0.075, h + 0.075, 0.055);
    b.put("window", 0xfff8eb, [x, y, z + 0.035], [w, h, 0.034]);
    b.box(timber, x, y, z + 0.059, 0.025, h, 0.023);
    b.box(timber, x, y + 0.03, z + 0.059, w, 0.026, 0.023);
    b.box(ivory, x, y - h / 2 - 0.05, z, w + 0.17, 0.08, 0.16);
}

function pitchedRoof(b: Batch, y: number, w: number, h: number, d: number, color: number) {
    const pitch = Math.atan2(h, w * 0.5);
    b.put("gable", stone, [0, y, 0], [w, h, d]);
    for (const side of [-1, 1]) {
        const span = Math.hypot(w * 0.5, h) + 0.13;
        b.box(color, w * 0.25 * side, y + h * 0.5, 0, span, 0.09, d + 0.17, -side * pitch);
        for (const face of [-1, 1])
            b.box(ivory, w * 0.25 * side, y + h * 0.5, face * (d * 0.5 + 0.1), span, 0.075, 0.06, -side * pitch);
        for (let i = 1; i < 6; i++) {
            b.box(
                color === slate ? 0x385675 : 0xdd6330,
                side * ((w * 0.5 * i) / 6 + 0.02),
                y + h * (1 - i / 6) + 0.049,
                0,
                0.051,
                0.029,
                d + 0.17,
                -side * pitch
            );
        }
    }
    b.box(color === slate ? brass : 0xe0763a, 0, y + h + 0.045, 0, 0.095, 0.105, d + 0.21);
}

function cottage(b: Batch, x: number, y: number, z: number, angle: number, w: number) {
    const h = w * 0.68,
        d = w * 0.84;
    b.local([x, y, z], angle, () => {
        b.put("wall", 0xbca37e, [0, -0.15, 0], [w + 0.12, 0.5, d + 0.09]);
        b.put("wall", 0xffe3b7, [0, h / 2, 0], [w, h, d]);
        b.box(ivory, 0, h - 0.04, 0, w + 0.1, 0.1, d + 0.1);
        pitchedRoof(b, h, w, w * 0.46, d, tile);
        b.box(0xbb6644, -w * 0.29, h + 0.26, -0.16, 0.18, 0.67, 0.18);
        b.box(ivory, -w * 0.29, h + 0.6, -0.16, 0.22, 0.07, 0.23);
        b.box(timber, -0.22 * w, 0.25, d * 0.5, 0.29, 0.53, 0.06);
        b.box(brass, -0.14 * w, 0.23, d * 0.5 + 0.04, 0.041, 0.042, 0.024);
        b.box(0xb16932, -0.22 * w, 0.025, d * 0.5 + 0.061, 0.4, 0.072, 0.2);
        b.box(0xb04d28, 0.21 * w, h * 0.52 - 0.23, d * 0.5 + 0.064, 0.37, 0.096, 0.17);
        for (let k = -3; k <= 3; k++)
            b.put(
                "leaf",
                k % 3 === 0 ? 0xff8551 : 0x638922,
                [0.21 * w + k * 0.051, h * 0.52 - 0.159, d * 0.5 + 0.13],
                [0.048, 0.046, 0.058]
            );
        for (const s of [-1, 1]) b.box(0x8e5431, 0.21 * w + s * 0.17, h * 0.52, d * 0.5 + 0.022, 0.058, 0.39, 0.08);
        windowPane(b, 0.21 * w, h * 0.52, d * 0.5, 0.21, 0.32);
        windowPane(b, 0, h + 0.17, d * 0.5, 0.15, 0.16);
        for (const s of [-1, 1]) {
            b.local([s * w * 0.5, 0, 0], (s * Math.PI) / 2, () => {
                windowPane(b, 0, h * 0.49, 0, 0.26, 0.36);
            });
            b.box(timber, s * (w * 0.5 - 0.04), h * 0.5, d * 0.5, 0.048, h, 0.05);
        }
    });
}

function banner(b: Batch, x: number, y: number, z: number, scale: number) {
    b.put("tower", brass, [x, y + 0.31 * scale, z], [0.017, 0.72 * scale, 0.017]);
    for (let i = 0; i < 10; i++) {
        const f = i * 0.1;
        b.box(
            0xffa20a,
            x + scale * (0.05 + 0.76 * f),
            y + scale * (0.46 - 0.08 * f + 0.04 * Math.sin(f * 6)),
            z + 0.07 * Math.sin(f * 7),
            scale * 0.086,
            scale * (0.26 - 0.08 * f),
            0.045
        );
    }
}

function castle(b: Batch) {
    b.local([-0.33, 0.05, -0.2], 0.035, () => {
        b.box(0x9e876b, 0, -0.15, 0, 5.14, 0.48, 2.42);
        b.box(ivory, 0, 0.08, 0, 5.26, 0.15, 2.55);
        b.put("wall", stone, [0, 1, 0], [4.65, 1.92, 1.83]);
        b.box(ivory, 0, 1.93, 0, 4.82, 0.18, 2);
        b.put("pyramid", slate, [0, 2.42, 0], [3.85, 0.87, 1.7]);
        for (const s of [-1, 1]) {
            for (const x of [1.15, 1.79]) windowPane(b, s * x, 1.08, 0.94, 0.28, 0.74);
            for (const z of [-0.91, 0.98]) {
                const back = z < 0,
                    x = s * (back ? 1.88 : 2.21),
                    r = back ? 0.43 : 0.37;
                const h = back ? (s < 0 ? 3.04 : 3.22) : 1.84;
                b.put("tower", stone, [x, h / 2, z], [r, h, r]);
                for (const band of [0.18, h - 0.21, h - 0.07])
                    b.put("tower", ivory, [x, band, z], [r + 0.057, 0.13, r + 0.057]);
                b.put("tower", brass, [x, h + 0.03, z], [r + 0.12, 0.072, r + 0.12]);
                for (let i = 0; i < 6; i++) {
                    const a = (tau * i) / 6;
                    b.local([x + Math.sin(a) * r, 0, z + Math.cos(a) * r], a, () => {
                        windowPane(b, 0, h - 0.71, 0, 0.147, 0.48);
                    });
                }
                b.put("spire", slate, [x, h + 0.4, z], [r + 0.2, 0.81, r + 0.2]);
                b.put("spire", 0x385878, [x, h + 0.75, z], [r * 0.84, 0.83, r * 0.84]);
                b.put("tower", brass, [x, h + 1.15, z], [0.044, 0.17, 0.044]);
                if (back) banner(b, x, h + 1.22, z, 0.78);
            }
        }
        b.put("wall", stone, [0, 2, 0], [1.43, 4, 1.65]);
        for (const y of [2.12, 3.19, 3.96]) b.box(ivory, 0, y, 0, 1.62, 0.15, 1.86);
        for (const x of [-0.34, 0.34]) windowPane(b, x, 3.58, 0.834, 0.29, 0.39);
        for (const s of [-1, 1])
            b.local([s * 0.73, 0, 0], (s * Math.PI) / 2, () => {
                windowPane(b, 0, 3.55, 0, 0.46, 0.47);
            });
        b.put("pyramid", slate, [0, 4.68, 0], [1.49, 1.38, 1.5]);
        b.put("pyramid", 0x385678, [0, 5.09, 0], [0.66, 0.83, 0.67]);
        b.local([0, 4.1, 0.72], 0, () => {
            b.box(stone, 0, 0.17, 0, 0.49, 0.48, 0.41);
            windowPane(b, 0, 0.18, 0.21, 0.21, 0.24);
            pitchedRoof(b, 0.42, 0.53, 0.3, 0.53, slate);
        });
        banner(b, 0, 5.4, 0, 0.87);

        // Raised clock face, hands, and gilt minute marks.
        b.box(0xe9c796, 0, 2.63, 1, 1.31, 1.17, 0.49);
        b.put("dial", 0xffffff, [0, 2.68, 1.26], [0.463, 0.463, 0.063]);
        b.put("hoop", brass, [0, 2.68, 1.29], [0.46, 0.46, 0.48]);
        for (let i = 0; i < 12; i++) {
            const a = (i * tau) / 12;
            b.box(timber, 0.364 * Math.sin(a), 2.68 + 0.364 * Math.cos(a), 1.307, 0.026, 0.069, 0.021, -a);
        }
        b.box(shadow, -0.108, 2.745, 1.335, 0.26, 0.041, 0.021, -0.52);
        b.box(shadow, 0.12, 2.788, 1.336, 0.33, 0.032, 0.021, 0.74);
        b.put("wheel", brass, [0, 2.68, 1.36], [0.054, 0.054, 0.036]);

        b.box(timber, 0, 0.68, 1.02, 0.86, 1.13, 0.38);
        b.put("wheel", timber, [0, 1.21, 1.02], [0.43, 0.43, 0.38]);
        for (let i = 0; i <= 12; i++) {
            const a = (i * Math.PI) / 12;
            b.box(ivory, 0.525 * Math.cos(a), 1.17 + 0.525 * Math.sin(a), 1.22, 0.17, 0.14, 0.19, a);
        }
        b.box(brass, 0, 0.82, 1.23, 0.024, 1.5, 0.045);
        for (const s of [-1, 1]) {
            b.put("window", 0xfff4cc, [s * 0.18, 1.14, 1.23], [0.17, 0.28, 0.046]);
            b.box(0x8e512e, s * 0.202, 0.663, 1.225, 0.334, 0.273, 0.029);
            b.put("wheel", brass, [s * 0.063, 0.882, 1.253], [0.043, 0.043, 0.07]);
            b.box(0xb82d17, s * 0.86, 1.13, 1.16, 0.22, 1.13, 0.12);
            b.box(0xffc74b, s * 0.86, 1.36, 1.24, 0.103, 0.103, 0.04, 0.785);
            for (let i = 0; i < 3; i++) b.box(0xf0a02e, s * 0.86, 0.95 - i * 0.11, 1.24, 0.049, 0.083, 0.04);
            b.box(ivory, s * 0.657, 3.52, 0.79, 0.11, 0.88, 0.17);
            b.box(brass, s * 0.656, 3.54, 0.883, 0.032, 0.72, 0.037);
            for (let i = 0; i < 5; i++) b.box(0x95633b, s * (1.02 + i * 0.23), 1.82, 0.94, 0.082, 0.18, 0.23);
            b.put("tower", ivory, [s * 0.61, 0.99, 1.27], [0.116, 1.64, 0.116]);
            for (const y of [0.27, 1.79]) b.box(stone, s * 0.61, y, 1.27, 0.34, 0.23, 0.34);
        }
        for (const y of [2.15, 3.25, 4.06]) b.box(brass, 0, y, 0.952, 1.74, 0.046, 0.06);
        b.box(ivory, 0, 1.92, 1.23, 2.18, 0.16, 0.68);
        b.box(brass, 0, 2.21, 1.52, 2.18, 0.057, 0.089);
        for (let i = -6; i <= 6; i++) b.box(ivory, i * 0.171, 2.09, 1.52, 0.066, 0.24, 0.064);
        for (let i = 0; i < 7; i++) b.box(ivory, 0, 0.132 - i * 0.055, 1.35 + i * 0.121, 1.65 + i * 0.051, 0.085, 0.22);
    });
}

const grade = (x: number, z: number) =>
    -0.031 * x * x - 2.53 * THREE.MathUtils.smoothstep(z, 0.75, 4.6) + 0.85 * THREE.MathUtils.smoothstep(-z, 0.93, 3.7);

function boundary(a: number, r = 1) {
    const radius = r * (1 + 0.021 * Math.sin(9 * a) + 0.019 * Math.cos(16 * a));
    const edge = -0.48 + 4.48 * radius * Math.sin(a);
    return [1.67 + 5.55 * radius * Math.cos(a), edge - 0.81 * THREE.MathUtils.smoothstep(edge, 1.95, 3.65)] as const;
}

function hills(parent: THREE.Group, b: Batch, random: () => number) {
    const vertices: number[] = [],
        indices: number[] = [],
        colors: number[] = [];
    const rings = 25,
        detail = 144;
    const centre = parent.position.clone().applyQuaternion(parent.quaternion.clone().invert());
    for (let ring = 0; ring <= rings + 7; ring++) {
        for (let i = 0; i < detail; i++) {
            const a = (i * tau) / detail;
            const [x, z] = boundary(a, Math.min(ring / rings, 1));
            const ripple = 0.063 * Math.sin(x * 5) * Math.sin(z * 3) + 0.048 * Math.cos(x + z * 3);
            const point = new THREE.Vector3(x, grade(x, z) + ripple, z);
            const side = (ring - rings) / 7;
            if (side > 0) {
                const world = point.multiply(parent.scale).add(centre);
                const reach = world.length();
                world.multiplyScalar(THREE.MathUtils.lerp(1, 9.3 / reach, side));
                world.y -= 0.15 * side;
                point.sub(centre).divide(parent.scale);
            }
            vertices.push(...point.toArray());
            const color = new THREE.Color(side <= 0 ? 0x90a944 : side < 0.26 ? 0x60803f : 0x867365);
            color.multiplyScalar(0.95 + 0.16 * Math.sin(2 * x + z) + 0.062 * random());
            colors.push(...color.toArray());
            if (!ring) continue;
            const v = ring * detail + i,
                n = ring * detail + ((i + 1) % detail);
            indices.push(v - detail, n - detail, v, v, n - detail, n);
            if (ring === rings) {
                for (let j = 0; j < 4; j++) {
                    const scale = 0.21 + random() * 0.31;
                    b.put(
                        "rock",
                        new THREE.Color(0x8a8477).multiplyScalar(0.53 + random() * 0.89),
                        [x * (1 - 0.057 * j), point.y - 0.42 - 0.36 * j, z * (1 - 0.065 * j)],
                        [scale, scale * 1.48, scale * 0.95],
                        random() * 1.1,
                        random() * tau,
                        random() - 0.5
                    );
                }
            }
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const uv = [];
    for (let i = 0; i < vertices.length; i += 3) uv.push((vertices[i] ?? 0) * 0.56, (vertices[i + 2] ?? 0) * 0.56);
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    const grassMaterial = finish("rough");
    grassMaterial.vertexColors = true;
    const grass = new THREE.Mesh(geometry, grassMaterial);
    grass.castShadow = grass.receiveShadow = true;
    parent.add(grass);
}

function plant(b: Batch, random: () => number, x: number, z: number, height: number, blossom = false) {
    const y = grade(x, z);
    b.put("tower", timber, [x, y + 0.31 * height, z], [0.047 * height, 0.76 * height, 0.047 * height]);
    if (blossom) {
        for (let i = 0; i < 19; i++) {
            const a = i * 2.39996;
            const dx = Math.cos(a) * height * (i < 12 ? 0.42 : 0.21),
                dz = Math.sin(a) * height * (i < 12 ? 0.33 : 0.15);
            const rise = height * (0.62 + random() * 0.27 + (i < 12 ? 0 : 0.16));
            b.put(
                "tower",
                timber,
                [x + dx * 0.42, y + rise - 0.21 * height, z + dz * 0.42],
                [0.024 * height, height * 0.48, 0.024 * height],
                0,
                -a,
                -0.79
            );
            for (let j = 0; j < 39; j++) {
                const r = height * (0.023 + random() * 0.059);
                b.put(
                    "leaf",
                    random() < 0.6 ? 0xffe6dc : random() < 0.6 ? 0xfff9e6 : 0xf79e9b,
                    [
                        x + dx + (random() - 0.5) * height * 0.39,
                        y + rise + (0.5 - random()) * height * 0.22,
                        z + dz + (random() - 0.5) * height * 0.33,
                    ],
                    [r, r * 0.76, r]
                );
            }
        }
    } else {
        for (let i = 0; i < 7; i++) {
            const r = height * (0.214 - 0.023 * i);
            b.put(
                "spire",
                i < 3 ? 0x285d35 : i < 5 ? 0x467829 : 0x668c32,
                [x, y + height * (0.37 + i * 0.098), z],
                [r, height * 0.31, r]
            );
            for (let j = 0; j < 10; j++) {
                const a = (j * tau) / 10 + random() * 0.42;
                b.put(
                    "tuft",
                    i < 4 ? 0x2e6a37 : 0x65882c,
                    [x + Math.cos(a) * r * 0.68, y + height * (0.31 + i * 0.097), z + Math.sin(a) * r * 0.68],
                    [r * 0.24, r * 0.57, r * 0.31],
                    0,
                    -a,
                    1.08
                );
            }
        }
    }
}

function gardens(b: Batch, random: () => number) {
    function cluster(x: number, y: number, z: number, r: number, flower: number) {
        b.put(
            "leaf",
            new THREE.Color(0x537527).multiplyScalar(0.55 + 0.7 * random()),
            [x, y, z],
            [r, r * 0.74, r],
            random(),
            random() * tau
        );
        for (let i = 0; i < 17; i++) {
            const a = 2.39996 * i;
            const v = random();
            const d = r * Math.sqrt(1 - v * v);
            const size = r * (0.17 + 0.27 * random());
            const px = x + Math.cos(a) * d,
                py = y + v * r * 0.65,
                pz = z + Math.sin(a) * d;
            const color = new THREE.Color(i % 2 === 0 ? 0x6d9a24 : 0x42742a).multiplyScalar(0.66 + 0.8 * random());
            b.put("tuft", color, [px, py, pz], [size, size * 1.51, size * 0.72], random(), a, random() - 0.82);
            if (flower && i % 3 === 0) {
                const hue = new THREE.Color(flower).multiplyScalar(0.79 + 0.53 * random());
                b.put("leaf", hue, [px, py + size * 0.95, pz], [0.068, 0.063, 0.061], random(), a);
            }
        }
    }
    for (let i = 0; i < 170; i++) {
        const a = (tau * i) / 170;
        const [x, z] = boundary(a, 0.91 + 0.09 * random());
        const radius = 0.14 + 0.25 * random();
        const bloom = i % 8 < 2 ? 0xffbbae : i % 17 === 0 ? 0x849df2 : i % 4 === 0 ? 0xffdd5f : 0;
        cluster(x, grade(x, z) + 0.05, z, radius, bloom);
        if (i % 4 === 0) {
            const depth = random() * 1.09;
            for (let j = 0; j < 11; j++) {
                const h = j / 11;
                b.put(
                    "tuft",
                    j % 2 ? 0x759830 : 0x38661f,
                    [
                        x + 0.55 * Math.cos(a) + 0.051 * Math.sin(j),
                        grade(x, z) - 0.27 - depth * h,
                        z + 0.54 * Math.sin(a),
                    ],
                    [0.083, 0.143, 0.058],
                    0,
                    a,
                    0.83 * Math.sin(j * 11)
                );
            }
        }
    }
    for (const [x, z] of [
        [-2.5, 2.38],
        [-1.51, 2.8],
        [3.6, 2.04],
        [4.56, 2.09],
        [6.08, 1.49],
        [1.32, 2.68],
    ] as const) {
        for (let i = 0; i < 11; i++) {
            const px = x + random() * 1.45 - 0.73,
                pz = z + random() * 0.54;
            cluster(
                px,
                grade(px, pz) + 0.08,
                pz,
                0.11 + random() * 0.157,
                x < 0 ? 0x8aa9ff : i % 3 ? 0xfa6f62 : 0xffbf78
            );
        }
    }

    // The path leaves the castle steps and winds down past the flowering cherry.
    for (let i = 0; i < 33; i++) {
        const t = i / 32,
            x = -0.27 + t * 3.2,
            z = 1.96 + t * 0.87 - 0.16 * Math.sin(t * 5);
        const y = grade(x, z);
        b.box(i % 3 ? 0xe5c58c : 0xffdeae, x, y + 0.139, z, 0.119, 0.143, 0.67);
        for (const s of [-1, 1])
            if (i % 2 === 0) cluster(x, y, z + s * 0.39, 0.1 + 0.13 * random(), i % 4 === 0 ? 0xfff4d7 : 0);
    }

    for (const [x, z, h] of [
        [-2.37, -2.46, 1.93],
        [-1.52, -3.21, 2.12],
        [-0.88, -2.49, 1.51],
        [1.98, -2.7, 1.48],
        [3.16, -3.29, 1.65],
        [5.06, -2.93, 1.76],
        [5.91, -2.61, 1.35],
    ] as const)
        plant(b, random, x, z, h);
}

// The stream passes under the second arch, folds over its sill, then falls back to the globe.
function waterfall(parent: THREE.Group, b: Batch, random: () => number) {
    const path = new THREE.CatmullRomCurve3([
        new THREE.Vector3(2.37, -2.12, 3.03),
        new THREE.Vector3(2.51, -3.59, 3.83),
        new THREE.Vector3(2.72, -4.45, 5.05),
        new THREE.Vector3(3.11, -4.62, 5.86),
        new THREE.Vector3(3.56, -5.08, 6.32),
        new THREE.Vector3(3.88, -6.31, 5.71),
        new THREE.Vector3(4.0484, -7.6671, 4.3731),
        new THREE.Vector3(4.12, -8.15, 3.46),
    ]);
    const geometry = new THREE.PlaneGeometry(1, 1, 30, 48);
    const points = geometry.getAttribute("position");
    const uv = geometry.getAttribute("uv");
    for (let i = 0; i < points.count; i++) {
        const u = uv.getX(i) - 0.5,
            t = 1 - uv.getY(i);
        const point = path.getPoint(t);
        const width = 0.89 + 0.27 * t + 0.14 * Math.cos(13 * t);
        // Align the falling sheet with the sphere's tangent so the entire lip reaches the water.
        const turn = THREE.MathUtils.smoothstep(t, 0.43, 0.855);
        point.x += width * u * (1 - 0.21 * turn);
        point.z += 0.085 * Math.sin(u * 18 + t * 3) - 0.84 * width * u * turn;
        points.setXYZ(i, point.x, point.y, point.z);
    }
    const clock = new THREE.Uniform(0);
    const material = new THREE.ShaderMaterial({
        uniforms: { clock },
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        forceSinglePass: true,
        vertexShader: `
            varying vec2 coord;
            void main(){
                coord=vec2(uv.x,1.-uv.y);
                gl_Position=projectionMatrix * modelViewMatrix * vec4(position,1.);
            }
        `,
        fragmentShader: `
            uniform float clock;
            varying vec2 coord;
            void main(){
                float x=coord.x,t=coord.y;
                float phase=t*27.-clock*7.;
                float w=x+.019*sin(phase+x*25.)+.041*sin(phase*.47+x*7.)+.007*sin(phase*2.+x*68.);
                float curtain=.5+.5*sin(26.*w+2.3*sin(w*12.)+sin(phase*.41));
                float streak=.5+.5*sin(96.*w+phase*.28);
                float foam=pow(.5+.5*cos(phase*1.9+4.*sin(w*13.)),4.);
                float edge=1.-smoothstep(.32,.53,abs(x-.5)+.08*(foam-.5));
                vec3 light=mix(vec3(.034,.31,.39),vec3(.96,1.,.94),.08+.58*curtain+.39*foam+.17*streak);
                light = mix(light,vec3(.9,1.,1.),smoothstep(.74,.86,t));
                gl_FragColor=vec4(light,edge*(.57+.24*streak+.14*foam));
                #include <colorspace_fragment>
            }
        `,
    });
    parent.add(new THREE.Mesh(geometry, material));
    const foam = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(0.06),
        new THREE.MeshBasicMaterial({ color: 0xf4ffff, transparent: true, opacity: 0.82, depthWrite: false }),
        230
    );
    foam.frustumCulled = false;
    const ring = path.getPoint(6 / 7);
    for (let i = 0; i < 85; i++) {
        const a = random() * tau;
        b.put(
            "leaf",
            0xe4fafd,
            [
                ring.x + 0.45 * Math.cos(a),
                ring.y + 0.07 * random(),
                ring.z + 0.23 * Math.sin(a) - 0.47 * Math.cos(a) + 0.06,
            ],
            [0.06, 0.04, 0.05]
        );
    }
    const item = new THREE.Object3D();
    parent.add(foam);
    return (time: number) => {
        for (let i = 0; i < foam.count; i++) {
            const t = (time * 0.97 + i * 0.346473) % 1;
            const a = i * 2.39996;
            const r = 0.4 + t * 0.61;
            item.position.set(
                ring.x + Math.cos(a) * r * 0.81,
                ring.y + Math.sin(Math.PI * t) * (0.24 + 0.22 * Math.sin(i)),
                ring.z + Math.sin(a) * r * 0.48 - 0.84 * r * Math.cos(a) + 0.07
            );
            item.scale.setScalar(0.16 + 0.7 * Math.sin(Math.PI * t));
            item.updateMatrix();
            foam.setMatrixAt(i, item.matrix);
        }
        foam.instanceMatrix.needsUpdate = true;
        clock.value = time;
    };
}

export function createHighlands() {
    const group = new THREE.Group();
    group.position.set(3.58, 7.22, 7.54);
    group.rotation.set(0.34, 0, -0.2, "ZXY");
    group.scale.set(1, 1.03, 0.72);
    const geometry = shapes();
    const walls = finish("limestone"),
        roof = finish("slate"),
        lamp = finish("lamp"),
        grit = finish("rough");
    const matte = new THREE.MeshStandardMaterial({ roughness: 0.86 });
    const material = {
        rock: grit,
        box: grit,
        wall: walls,
        window: lamp,
        dial: lamp,
        gable: walls,
        tower: walls,
        mill: walls,
        spire: roof,
        pyramid: roof,
        leaf: grit,
        tuft: matte,
        wheel: matte,
        hoop: matte,
    };
    const b = batch(group, geometry, material);
    let seed = 614;
    function random() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    }

    hills(group, b, random);
    castle(b);
    for (const [x, z, angle, w] of [
        [-2.56, 1.86, 0.29, 1.04],
        [-1.65, 2.44, 0.18, 1.12],
        [3.4, 1.48, -0.26, 1.45],
        [4.51, 1.6, -0.12, 1.28],
        [5.98, 0.69, -0.5, 1.18],
        [4.22, -0.44, 0.24, 1.13],
    ] as const) {
        cottage(b, x, grade(x, z), z, angle, w);
    }
    for (const [x, z, h] of [
        [-3.63, -0.77, 2.37],
        [-3.4, 0.34, 1.36],
        [-3.19, -1.86, 2.4],
        [3.25, -1.58, 1.44],
        [5.56, -1.08, 2.05],
        [6.32, -1.6, 1.67],
        [6.83, -0.34, 1.57],
    ] as const)
        plant(b, random, x, z, h);
    plant(b, random, -3.34, 1.15, 2.18, true);
    plant(b, random, 1.31, 2.15, 1.19, true);

    gardens(b, random);
    const splash = waterfall(group, b, random);
    const rotor = new THREE.Group();
    rotor.position.set(4.73, 1.33, -0.76);
    group.add(rotor);
    b.put("mill", stone, [4.73, 0.14, -1.27], [0.49, 2.32, 0.49]);
    windowPane(b, 4.73, 0.79, -0.93, 0.18, 0.32);
    b.put("tower", timber, [4.73, 1.21, -1.27], [0.4, 0.084, 0.4]);
    b.put("spire", tile, [4.73, 1.49, -1.27], [0.43, 0.56, 0.43]);
    const blades = batch(rotor, geometry, material);
    for (let i = 0; i < 4; i++) {
        const angle = (i * tau) / 4;
        for (const dx of [-0.105, 0.105])
            blades.box(
                timber,
                dx * Math.cos(angle) - 0.6 * Math.sin(angle),
                0.6 * Math.cos(angle) + dx * Math.sin(angle),
                0,
                0.043,
                1.11,
                0.053,
                angle
            );
        for (let j = 0; j < 8; j++) {
            const t = 0.37 + j * 0.103;
            blades.box(0x975325, -t * Math.sin(angle), t * Math.cos(angle), 0.01, 0.24, 0.026, 0.063, angle);
        }
    }
    blades.put("wheel", brass, [0, 0, 0.06], [0.13, 0.13, 0.19]);
    blades.finish();
    const runTrain = createRailway(group, b, (part) => batch(part, geometry, material));
    b.finish();
    function update(time: number) {
        runTrain(time);
        splash(time);
        rotor.rotation.z = 0.73 - time * 0.42;
    }
    update(0);
    return { group, update };
}
