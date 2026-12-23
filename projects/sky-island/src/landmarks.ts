/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { applyFinish, windowGlass } from "./surfaces.ts";
import { gardenHeight } from "./world.ts";

const COLORS = {
    stone: 0xf6e6ce,
    pale: 0xfff4de,
    shade: 0xc49c74,
    roof: 0x2d466d,
    roofLight: 0x5579a2,
    terracotta: 0xa93e28,
    gold: 0xe3ab51,
    darkGold: 0xa35d29,
    timber: 0x8f5033,
    dark: 0x382e36,
    window: 0xffbf5d,
    dial: 0xffdc88,
    canvas: 0xfff3d7,
    red: 0xe04437,
};

type MaterialName = keyof typeof COLORS;
type Materials = Record<MaterialName, THREE.MeshStandardMaterial>;
type Builder = ReturnType<typeof createBuilder>;
type Point = readonly [number, number, number];

function createMaterials(): Materials {
    const materials = Object.fromEntries(
        Object.entries(COLORS).map(([name, color]) => [
            name,
            new THREE.MeshStandardMaterial({
                color,
                roughness: name === "gold" ? 0.48 : 0.87,
                metalness: name === "gold" ? 0.13 : 0,
                flatShading: name !== "canvas" && name !== "gold",
                ...(name === "window" || name === "dial" ? { emissive: color, emissiveIntensity: 1.27 } : {}),
            }),
        ])
    ) as Materials;
    applyFinish("stone", 0.019, materials.stone, materials.shade);
    applyFinish("slate", 0.016, materials.roof, materials.terracotta);
    applyFinish("wood", 0.014, materials.timber, materials.darkGold);
    materials.window.map = materials.window.emissiveMap = windowGlass();
    materials.window.roughness = 0.24;
    materials.dial.emissiveIntensity = 1.13;
    materials.roof.roughness = materials.terracotta.roughness = 0.72;
    return materials;
}

function roofGeometry(width: number, height: number, depth: number, ridge = 0) {
    const x = width / 2;
    const z = depth / 2;
    const r = ridge / 2;
    const points = [
        [-x, 0, z],
        [x, 0, z],
        [r, height, 0],
        [-x, 0, z],
        [r, height, 0],
        [-r, height, 0],
        [x, 0, z],
        [x, 0, -z],
        [r, height, 0],
        [x, 0, -z],
        [-x, 0, -z],
        [-r, height, 0],
        [x, 0, -z],
        [-r, height, 0],
        [r, height, 0],
        [-x, 0, -z],
        [-x, 0, z],
        [-r, height, 0],
        [-x, 0, -z],
        [x, 0, -z],
        [x, 0, z],
        [-x, 0, -z],
        [x, 0, z],
        [-x, 0, z],
    ];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points.flat(), 3));
    geometry.computeVertexNormals();
    return geometry;
}

// Static details share a mesh per material, including windows and trim.
function createBuilder(target: THREE.Group, materials: Materials) {
    const buckets = new Map<MaterialName, THREE.BufferGeometry[]>();
    const transform = new THREE.Object3D();

    function add(
        geometry: THREE.BufferGeometry,
        color: MaterialName,
        x: number,
        y: number,
        z: number,
        rx = 0,
        ry = 0,
        rz = 0
    ) {
        transform.position.set(x, y, z);
        transform.rotation.set(rx, ry, rz);
        transform.updateMatrix();
        geometry.applyMatrix4(transform.matrix);
        if (color !== "window") geometry.deleteAttribute("uv");
        // Project courses in island units so a tall tower and a small cottage share a scale.
        if (color !== "window" && materials[color].map) {
            const position = geometry.getAttribute("position");
            const normal = geometry.getAttribute("normal");
            const uv = [];
            for (let i = 0; i < position.count; i++) {
                const top = Math.abs(normal.getY(i)) > 0.99;
                const face = !top && Math.abs(normal.getX(i)) > Math.abs(normal.getZ(i));
                const width = face ? position.getZ(i) : position.getX(i);
                const height = top ? position.getZ(i) : position.getY(i);
                uv.push(width / 2.15, height / 1.18);
            }
            geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
        }
        const normalized = geometry.index ? geometry.toNonIndexed() : geometry;
        if (normalized !== geometry) geometry.dispose();
        let geometries = buckets.get(color);
        if (!geometries) {
            geometries = [];
            buckets.set(color, geometries);
        }
        geometries.push(normalized);
    }

    function box(
        color: MaterialName,
        x: number,
        y: number,
        z: number,
        width: number,
        height: number,
        depth: number,
        ry = 0,
        rz = 0
    ) {
        add(new THREE.BoxGeometry(width, height, depth), color, x, y, z, 0, ry, rz);
    }

    function cylinder(
        color: MaterialName,
        x: number,
        y: number,
        z: number,
        top: number,
        bottom: number,
        height: number,
        sides = 8,
        rx = 0,
        rz = 0
    ) {
        add(new THREE.CylinderGeometry(top, bottom, height, sides), color, x, y, z, rx, 0, rz);
    }

    function roof(
        color: MaterialName,
        x: number,
        y: number,
        z: number,
        width: number,
        height: number,
        depth: number,
        ridge = 0,
        ry = 0
    ) {
        add(roofGeometry(width, height, depth, ridge), color, x, y, z, 0, ry);
    }

    function rod(color: MaterialName, start: Point, end: Point, radius = 0.025) {
        const a = new THREE.Vector3(...start);
        const b = new THREE.Vector3(...end);
        const direction = b.clone().sub(a);
        const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), 5);
        geometry.applyQuaternion(
            new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
        );
        const middle = a.add(b).multiplyScalar(0.5);
        add(geometry, color, middle.x, middle.y, middle.z);
    }

    function finish() {
        const parts: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; color: MaterialName }[] = [];
        for (const [color, geometries] of buckets) {
            const merged = mergeGeometries(geometries);
            const mesh = new THREE.Mesh(merged, materials[color]);
            mesh.castShadow = color !== "window";
            mesh.receiveShadow = true;
            target.add(mesh);
            parts.push({ mesh, color });
            for (const geometry of geometries) geometry.dispose();
        }
        buckets.clear();
        return parts;
    }

    return { add, box, cylinder, roof, rod, finish, materials };
}

function addWindow(builder: Builder, x: number, y: number, z: number, width: number, height: number, yaw = 0) {
    function panel(color: MaterialName, h: number, d: number, w: number, rise: number, depth: number) {
        builder.box(color, x + Math.sin(yaw) * d, y + h, z + Math.cos(yaw) * d, w, rise, depth, yaw);
    }
    panel("darkGold", 0, 0, width + 0.14, height + 0.12, 0.075);
    panel("dark", 0, 0.04, width + 0.05, height + 0.045, 0.036);
    panel("window", 0, 0.061, width, height, 0.02);
    panel("timber", 0, 0.076, 0.027, height, 0.024);
    panel("timber", 0.11 * height, 0.076, width, 0.024, 0.024);
    panel("pale", -height / 2 - 0.063, 0.034, width + 0.19, 0.055, 0.17);
    panel("gold", height / 2 + 0.081, 0.036, width + 0.18, 0.043, 0.145);
    if (height > 0.5) {
        const radius = width * 0.5 + 0.042;
        builder.add(
            new THREE.TorusGeometry(radius, 0.036, 5, 14, Math.PI),
            "pale",
            x + Math.sin(yaw) * 0.07,
            y + height * 0.5 + 0.02,
            z + Math.cos(yaw) * 0.07,
            0,
            yaw
        );
        for (const sign of [-1, 1]) {
            const offset = sign * radius;
            builder.box(
                "pale",
                x + Math.cos(yaw) * offset + Math.sin(yaw) * 0.054,
                y,
                z - Math.sin(yaw) * offset + Math.cos(yaw) * 0.054,
                0.046,
                height + 0.072,
                0.083,
                yaw
            );
        }
    }
}

function addFlag(builder: Builder, x: number, y: number, z: number, size = 0.35) {
    builder.cylinder("gold", x, y + size * 0.8, z, 0.018, 0.025, size * 1.6, 5);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.32 * size, 0.16 * size, 0.59 * size, -0.24 * size, 1.22 * size, -0.03 * size);
    shape.lineTo(size * 0.89, -size * 0.234);
    shape.lineTo(size * 1.2, -size * 0.42);
    shape.bezierCurveTo(0.67 * size, -0.57 * size, 0.42 * size, -0.22 * size, 0, -size * 0.435);
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: false });
    builder.add(geometry, "gold", x, y + size * 1.45, z);
}

function addTower(
    builder: Builder,
    x: number,
    z: number,
    base: number,
    height: number,
    width: number,
    roofHeight: number,
    flag = false
) {
    const top = base + height;
    builder.box("stone", x, base + height / 2, z, width, height, width);
    builder.box("shade", x, base + 0.09, z, width + 0.17, 0.18, width + 0.17);
    builder.box("pale", x, top - 0.06, z, width + 0.16, 0.18, width + 0.16);
    builder.box("gold", x, top + 0.08, z, width + 0.23, 0.08, width + 0.23);
    builder.box("darkGold", x, top + 0.15, z, width + 0.3, 0.065, width + 0.3);

    for (const direction of [-1, 1]) {
        builder.box(
            "pale",
            x + direction * (width / 2 - 0.055),
            base + height / 2,
            z + width / 2 + 0.025,
            0.12,
            height,
            0.12
        );
        builder.box(
            "gold",
            x + direction * (width / 2 - 0.055),
            base + height / 2,
            z + width / 2 + 0.091,
            0.035,
            height,
            0.025
        );
    }
    const windowColumns = width > 1.4 ? [-0.23, 0.23] : [0];
    const windowWidth = width * (windowColumns.length === 2 ? 0.23 : 0.34);
    for (let y = top - 0.6; y >= base + 0.5; y -= 1.05) {
        for (const offset of windowColumns) {
            addWindow(builder, x + offset * width, y, z + width / 2 + 0.025, windowWidth, 0.69);
            addWindow(builder, x + width / 2 + 0.025, y, z + offset * width, windowWidth, 0.69, Math.PI / 2);
            addWindow(builder, x - width / 2 - 0.025, y, z + offset * width, windowWidth, 0.69, -Math.PI / 2);
            addWindow(builder, x + offset * width, y, z - width / 2 - 0.025, windowWidth, 0.69, Math.PI);
        }
        builder.box("gold", x, y - 0.47, z, width + 0.08, 0.065, width + 0.08);
    }
    if (windowColumns.length === 2) {
        builder.box("pale", x, base + height / 2, z + width / 2 + 0.08, 0.09, height, 0.15);
        builder.box("gold", x, base + height / 2, z + width / 2 + 0.165, 0.035, height, 0.035);
        builder.box("pale", x + width / 2 + 0.08, base + height / 2, z, 0.15, height, 0.09);
        builder.box("gold", x + width / 2 + 0.165, base + height / 2, z, 0.035, height, 0.035);
    }

    // Each overhanging spire grows from a square cornice into an octagonal lantern.
    const eave = top + 0.18;
    const radius = width * 0.79 + 0.113;
    const profile = [
        [radius, 0.0],
        [radius * 0.96, 0.042],
        [radius * 0.72, 0.139],
        [radius * 0.53, 0.26],
        [radius * 0.46, 0.34],
        [radius * 0.44, 0.43],
        [radius * 0.31, 0.62],
        [radius * 0.17, 0.78],
        [0.019, 1],
    ] as const;
    const cap = new THREE.LatheGeometry(
        profile.map(([r, h]) => new THREE.Vector2(r, h * roofHeight)),
        8,
        Math.PI / 8
    );
    builder.add(cap, "roof", x, eave, z);
    builder.cylinder("roofLight", x, eave, z, radius * 0.96, radius, 0.063, 8);
    builder.cylinder("gold", x, eave - 0.041, z, radius * 0.98, radius * 0.974, 0.026, 8);
    for (let i = 0; i < 8; i++) {
        const a = ((i + 0.5) * Math.PI) / 4;
        for (let j = 1; j < profile.length; j++) {
            const p0 = profile[j - 1],
                p1 = profile[j];
            if (!p0 || !p1) continue;
            const point = ([r, h]: readonly [number, number]): Point => [
                x + Math.sin(a) * r,
                eave + h * roofHeight,
                z + Math.cos(a) * r,
            ];
            builder.rod("gold", point(p0), point(p1), 0.012);
        }
    }
    if (width > 1) {
        const y = eave + roofHeight * 0.236;
        const rw = width * 0.31;
        for (const sign of [-1, 1]) {
            const centre = z + sign * radius * 0.58;
            builder.box("pale", x, y, centre, rw, rw * 0.879, rw * 0.67);
            addWindow(builder, x, y, centre + sign * rw * 0.36, rw * 0.52, rw * 0.55, sign > 0 ? 0 : Math.PI);
            builder.roof("roof", x, y + rw * 0.41, centre, rw * 1.27, rw * 0.81, rw * 1.35);
        }
        const ledge = eave + roofHeight * 0.49;
        builder.cylinder("gold", x, ledge, z, radius * 0.435, radius * 0.45, 0.052, 8);
        builder.cylinder("roofLight", x, ledge + 0.068, z, radius * 0.399, radius * 0.432, 0.091, 8);
    }
    const finial = eave + roofHeight;
    builder.cylinder("gold", x, finial, z, 0.025, 0.082, 0.301, 8);
    builder.add(new THREE.SphereGeometry(0.079, 12, 8), "gold", x, finial + 0.121, z);
    if (flag) addFlag(builder, x, finial + 0.115, z, width * 0.41);
}

function addEntrance(builder: Builder) {
    const floor = 0.48,
        spring = 1.395;
    function arch(material: MaterialName, radius: number, z: number, depth: number, base = floor) {
        const profile = new THREE.Shape();
        profile.moveTo(-radius, base);
        profile.lineTo(radius, base);
        profile.absarc(0, spring, radius, 0, Math.PI, false);
        profile.closePath();
        builder.add(
            new THREE.ExtrudeGeometry(profile, { depth, bevelEnabled: false, curveSegments: 9 }),
            material,
            0,
            0,
            z
        );
    }
    arch("pale", 0.545, -1.99, 0.12);
    arch("darkGold", 0.494, -1.88, 0.06);
    arch("gold", 0.446, -1.83, 0.04);
    arch("timber", 0.403, -1.8, 0.044);
    arch("window", 0.36, -1.764, 0.022, spring);
    for (let i = 1; i < 6; i++) {
        const a = (i * Math.PI) / 6;
        builder.rod("darkGold", [0, spring, -1.732], [0.36 * Math.cos(a), spring + 0.36 * Math.sin(a), -1.732], 0.015);
    }
    builder.box("gold", 0, spring, -1.734, 0.815, 0.043, 0.052);
    builder.box("darkGold", 0, (floor + spring) / 2, -1.734, 0.026, spring - floor, 0.034);
    for (const side of [-1, 1]) {
        for (const y of [0.72, 1.148]) builder.box("darkGold", side * 0.208, y, -1.74, 0.275, 0.316, 0.038);
        builder.cylinder("gold", side * 0.058, 0.925, -1.705, 0.039, 0.039, 0.07, 10, Math.PI / 2);
    }
    builder.box("pale", 0, 0.498, -1.71, 1.105, 0.046, 0.26);
}

function addCastle(builder: Builder) {
    // The raised forecourt remains behind the lake's northern bank.
    builder.box("shade", 0, 0.13, -3.8, 8.05, 0.26, 5.65);
    builder.box("pale", 0, 0.31, -3.8, 7.85, 0.16, 5.45);
    builder.box("stone", 0, 0.43, -3.8, 7.55, 0.1, 5.15);
    for (let i = 0; i < 4; i++) {
        builder.box("pale", 0, 0.08 + i * 0.08, -0.8 - i * 0.17, 1.9, 0.16, 0.3);
    }

    builder.box("stone", 0, 1.43, -3.33, 4.95, 1.9, 2.7);
    builder.box("gold", 0, 0.62, -3.33, 5.08, 0.12, 2.83);
    builder.box("pale", 0, 2.37, -3.33, 5.22, 0.18, 2.97);
    builder.roof("roof", 0, 2.48, -3.33, 5.5, 1.17, 3.16, 2.5);
    builder.box("roofLight", 0, 2.51, -1.75, 5.5, 0.07, 0.08);
    builder.box("gold", 0, 3.66, -3.33, 2.6, 0.055, 0.08);
    // Gilded gable and a clock over the entrance.
    builder.box("pale", 0, 2.99, -2.18, 1.08, 0.89, 0.75);
    builder.roof("roof", 0, 3.41, -2.19, 1.34, 0.59, 1.12, 0);
    builder.cylinder("gold", 0, 3.065, -1.79, 0.38, 0.38, 0.13, 24, Math.PI / 2);
    builder.cylinder("dial", 0, 3.065, -1.715, 0.314, 0.314, 0.035, 40, Math.PI / 2);
    builder.add(new THREE.TorusGeometry(0.342, 0.027, 6, 40), "gold", 0, 3.065, -1.698);
    builder.cylinder("gold", 0, 3.065, -1.639, 0.037, 0.037, 0.04, 12, Math.PI / 2);
    for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        builder.box("dark", 0.266 * Math.sin(a), 3.065 + 0.266 * Math.cos(a), -1.694, 0.024, 0.059, 0.017, 0, -a);
    }
    builder.rod("dark", [0, 3.065, -1.67], [-0.156, 3.147, -1.67], 0.021);
    builder.rod("dark", [0, 3.065, -1.67], [0.173, 3.222, -1.67], 0.016);
    for (const x of [-1.52, 1.52]) {
        builder.box("pale", x, 2.86, -2.32, 0.57, 0.45, 0.52);
        addWindow(builder, x, 2.87, -2.05, 0.28, 0.29);
        builder.roof("roof", x, 3.07, -2.33, 0.69, 0.36, 0.73);
    }

    // Recessed doorway, balcony and a bright colonnade face the water.
    addEntrance(builder);
    for (const x of [-1.8, -1.06, 1.06, 1.8]) addWindow(builder, x, 1.51, -1.96, 0.38, 1.04);
    builder.box("pale", 0, 2.15, -1.55, 4.62, 0.16, 0.9);
    builder.box("gold", 0, 2.25, -1.55, 4.76, 0.055, 0.98);
    for (const x of [-2.13, -1.45, -0.72, 0.72, 1.45, 2.13]) {
        builder.box("shade", x, 0.6, -1.24, 0.26, 0.2, 0.26);
        builder.cylinder("pale", x, 1.35, -1.24, 0.095, 0.105, 1.4, 8);
        builder.box("gold", x, 2.03, -1.24, 0.23, 0.12, 0.24);
    }
    for (let i = 0; i < 13; i++) builder.box("pale", -2.16 + i * 0.36, 2.49, -1.17, 0.065, 0.42, 0.065);
    builder.box("gold", 0, 2.71, -1.17, 4.5, 0.075, 0.09);

    // Narrow buttresses and open loggias break up the long sides of the keep.
    for (const side of [-1, 1]) {
        for (const x of [1.44, 2.13]) {
            builder.box("pale", side * x, 1.36, -1.94, 0.118, 1.65, 0.151);
            builder.box("gold", side * x, 1.44, -1.862, 0.031, 1.37, 0.025);
        }
        for (let j = 0; j < 4; j++) {
            const x = side * (0.84 + j * 0.365);
            builder.box("shade", x, 2.294, -1.172, 0.162, 0.097, 0.142);
            builder.box("pale", x, 2.614, -1.173, 0.101, 0.105, 0.15);
        }
        builder.box("red", side * 0.726, 1.46, -1.103, 0.243, 1.059, 0.026);
        builder.box("gold", side * 0.726, 1.59, -1.08, 0.118, 0.118, 0.028, 0, Math.PI / 4);
        builder.box("gold", side * 0.726, 1.23, -1.08, 0.039, 0.47, 0.028);
        builder.box("gold", side * 0.726, 1.03, -1.08, 0.173, 0.037, 0.028);
        for (let k = 0; k < 4; k++) {
            const y = 0.12 + 0.087 * k,
                z = -0.76 - 0.164 * k;
            builder.box("shade", side * 1.061, y, z, 0.19, 0.29, 0.23);
            builder.box("pale", side * 1.061, y + 0.15, z, 0.226, 0.064, 0.26);
        }
        builder.cylinder("gold", side * 1.061, 0.42, -0.709, 0.054, 0.071, 0.35, 8);
        builder.add(new THREE.SphereGeometry(0.112, 10, 7), "dial", side * 1.061, 0.66, -0.709);
    }

    addTower(builder, 0, -4.25, 0.48, 4.65, 1.65, 2.35, true);
    addTower(builder, -2.02, -4.85, 0.48, 3.55, 1.12, 1.6, true);
    addTower(builder, 2.02, -4.85, 0.48, 3.88, 1.12, 1.7, true);
    addTower(builder, -3.08, -3.7, 0.48, 2.7, 0.94, 1.22);
    addTower(builder, 3.08, -3.7, 0.48, 2.88, 0.94, 1.32);
    addTower(builder, -2.75, -1.72, 0.48, 2.18, 0.88, 1.1);
    addTower(builder, 2.75, -1.72, 0.48, 2.18, 0.88, 1.1);

    for (const x of [-3.39, 3.39]) {
        builder.box("stone", x, 1.05, -2.52, 0.75, 1.1, 2.4);
        builder.roof("roof", x, 1.66, -2.52, 2.68, 0.6, 1.03, 1.54, Math.PI / 2);
        for (const z of [-3.16, -2.45, -1.73]) addWindow(builder, x + 0.39, 1.14, z, 0.27, 0.63, Math.PI / 2);
    }

    for (const x of [-3.65, 3.65]) {
        for (let i = 0; i < 5; i++) builder.box("stone", x, 0.78, -5.9 + i * 1.05, 0.17, 0.65, 0.17);
        builder.box("gold", x, 1.09, -3.8, 0.12, 0.08, 4.5);
    }
    for (let i = 0; i < 9; i++) builder.box("stone", -3.6 + i * 0.9, 0.77, -6.02, 0.16, 0.6, 0.16);
    builder.box("gold", 0, 1.08, -6.02, 7.4, 0.08, 0.12);
}

function addHouse(builder: Builder, x: number, z: number, size: number, roofColor: MaterialName, angle = 0) {
    const local = new THREE.Group();
    const house = createBuilder(local, builder.materials);
    const height = size * 0.8;
    house.box("shade", 0, -0.189, 0, size + 0.083, 0.606, size * 0.88 + 0.096);
    house.box("pale", 0, 0.102, 0, size + 0.11, 0.064, size * 0.88 + 0.16);
    house.box("stone", 0, height / 2 + 0.14, 0, size, height, size * 0.88);
    house.box("pale", 0, height + 0.14, 0, size + 0.08, 0.09, size * 0.96);
    house.roof(
        roofColor,
        0,
        height + 0.18,
        0,
        size * 1.27,
        size * 0.57,
        size * 1.13,
        size * (roofColor === "roof" ? 0.46 : 0.89)
    );
    house.box("gold", 0, height + size * 0.57 + 0.19, 0, size * 0.5, 0.035, 0.065);
    // The threshold meets the plinth, with a step down to the lawn.
    const doorX = -size * 0.17,
        doorHeight = height * 0.73,
        wall = size * 0.44;
    house.box("pale", doorX, 0.137 + doorHeight / 2, wall + 0.022, size * 0.37, doorHeight + 0.09, 0.068);
    house.box("timber", doorX, 0.14 + doorHeight / 2, wall + 0.054, size * 0.28, doorHeight, 0.05);
    house.box("gold", doorX + 0.08, 0.14 + doorHeight * 0.47, wall + 0.089, 0.035, 0.035, 0.025);
    house.box("stone", doorX, 0.068, wall + 0.112, size * 0.41, 0.136, 0.24);
    house.box("shade", doorX, 0.034, wall + 0.272, size * 0.45, 0.068, 0.105);
    addWindow(house, size * 0.23, height * 0.62, size * 0.448, size * 0.25, size * 0.31);
    addWindow(house, size * 0.509, height * 0.62, 0, size * 0.28, size * 0.35, Math.PI / 2);
    addWindow(house, 0, height * 0.62, -size * 0.448, size * 0.3, size * 0.33, Math.PI);
    addWindow(house, -size * 0.509, height * 0.62, 0, size * 0.23, size * 0.3, -Math.PI / 2);
    house.box("timber", -size * 0.48, height / 2 + 0.12, size * 0.45, 0.045, height, 0.055);
    house.box("timber", size * 0.48, height / 2 + 0.12, size * 0.45, 0.045, height, 0.055);
    house.box("shade", size * 0.28, height + size * 0.39, -size * 0.2, size * 0.15, size * 0.56, size * 0.15);
    house.box("pale", size * 0.28, height + size * 0.68, -size * 0.2, size * 0.2, 0.08, size * 0.2);
    if (size > 1.05) {
        house.box("pale", -0.17 * size, height + 0.335, 0.37 * size, 0.38, 0.31, 0.35);
        addWindow(house, -0.17 * size, height + 0.34, 0.37 * size + 0.175, 0.18, 0.19);
        house.roof(roofColor, -0.17 * size, height + 0.465, 0.37 * size, 0.496, 0.281, 0.49);
        for (const sign of [-1, 1])
            house.box("timber", 0.23 * size + sign * 0.204, height * 0.62, wall + 0.061, 0.059, 0.397, 0.035);
    }
    const parts = house.finish();
    local.rotation.y = angle;
    local.position.set(x, gardenHeight(x, z), z);
    local.updateMatrixWorld(true);
    // Merge the transformed cottage back into the global static batches.
    for (const { mesh: child, color } of parts) {
        child.geometry.applyMatrix4(child.matrixWorld);
        builder.add(child.geometry, color, 0, 0, 0);
    }
}

function createWindmill(materials: Materials, builder: Builder) {
    const x = 7;
    const z = -2;
    builder.cylinder("shade", x, 0.15, z, 0.69, 0.8, 0.3, 8);
    builder.cylinder("stone", x, 1.39, z, 0.39, 0.64, 2.5, 8);
    for (const y of [0.32, 1.17, 2.46]) {
        const r = 0.68 - 0.1 * y;
        builder.cylinder("timber", x, y, z, r, r + 0.013, 0.063, 8);
    }
    builder.roof("roof", x, 2.63, z, 1.12, 0.85, 1.12);
    builder.cylinder("gold", x, 2.61, z, 0.52, 0.52, 0.078, 8);
    addWindow(builder, x, 1.8, z + 0.5, 0.25, 0.46);
    for (const side of [-1, 1]) addWindow(builder, x + 0.521 * side, 1.57, z, 0.239, 0.389, (side * Math.PI) / 2);
    builder.box("timber", x, 0.42, z + 0.6, 0.33, 0.66, 0.055);
    builder.box("gold", x + 0.097, 0.47, z + 0.665, 0.039, 0.039, 0.044);
    for (const side of [-1, 1]) builder.box("pale", x + 0.191 * side, 0.44, z + 0.618, 0.051, 0.72, 0.064);
    builder.roof("terracotta", x, 0.796, z + 0.58, 0.58, 0.182, 0.39, 0.16);
    builder.box("stone", x, 0.073, z + 0.741, 0.513, 0.146, 0.288);
    builder.cylinder("gold", x, 2.59, z + 0.58, 0.13, 0.13, 0.22, 8, Math.PI / 2);

    const rotor = new THREE.Group();
    const blades = createBuilder(rotor, materials);
    for (let i = 0; i < 4; i++) {
        const angle = (i * Math.PI) / 2;
        const dx = Math.sin(angle);
        const dy = Math.cos(angle);
        blades.box("timber", dx * 0.69, dy * 0.69, 0, 0.085, 1.45, 0.075, 0, -angle);
        blades.box("canvas", dx * 0.92 + dy * 0.115, dy * 0.92 - dx * 0.115, 0.025, 0.28, 0.9, 0.031, 0, -angle);
        for (const side of [-0.043, 0.273]) {
            blades.box("timber", dx * 0.94 + dy * side, dy * 0.94 - dx * side, 0.051, 0.029, 0.964, 0.039, 0, -angle);
        }
        blades.box("red", dx * 1.365 + dy * 0.115, dy * 1.365 - dx * 0.115, 0.05, 0.311, 0.06, 0.038, 0, -angle);
        for (let j = 0; j < 5; j++) {
            const distance = 0.48 + j * 0.21;
            blades.box(
                "darkGold",
                dx * distance + dy * 0.115,
                dy * distance - dx * 0.115,
                0.056,
                0.36,
                0.035,
                0.035,
                0,
                -angle
            );
        }
    }
    blades.cylinder("darkGold", 0, 0, 0.09, 0.163, 0.163, 0.16, 16, Math.PI / 2);
    blades.cylinder("gold", 0, 0, 0.18, 0.112, 0.127, 0.069, 16, Math.PI / 2);
    blades.cylinder("dark", 0, 0, 0.22, 0.043, 0.043, 0.055, 6, Math.PI / 2);
    blades.finish();
    rotor.position.set(x, 2.59, z + 0.76);
    return rotor;
}

function createBoat(materials: Materials, scale: number, sailColor: MaterialName) {
    const group = new THREE.Group();
    const builder = createBuilder(group, materials);
    const hull = new THREE.Shape();
    hull.moveTo(-0.27, -0.45);
    hull.lineTo(-0.31, 0.17);
    hull.lineTo(0, 0.65);
    hull.lineTo(0.31, 0.17);
    hull.lineTo(0.27, -0.45);
    hull.closePath();
    const geometry = new THREE.ExtrudeGeometry(hull, {
        depth: 0.18,
        bevelEnabled: true,
        bevelSize: 0.035,
        bevelThickness: 0.035,
        bevelSegments: 1,
        steps: 1,
    });
    builder.add(geometry, "timber", 0, 0.21, 0, Math.PI / 2);
    builder.box("gold", 0, 0.2, -0.2, 0.48, 0.07, 0.1);
    builder.cylinder("darkGold", 0, 0.81, 0.04, 0.025, 0.035, 1.35, 5);
    builder.rod("darkGold", [0, 0.37, 0.04], [0.56, 0.37, 0.04], 0.025);
    const sail = new THREE.Shape();
    sail.moveTo(0.045, 0.43);
    sail.lineTo(0.045, 1.43);
    sail.quadraticCurveTo(0.48, 0.99, 0.68, 0.43);
    sail.closePath();
    builder.add(
        new THREE.ExtrudeGeometry(sail, { depth: 0.025, bevelEnabled: false, curveSegments: 3 }),
        sailColor,
        0,
        0,
        0.04
    );
    const jib = new THREE.Shape();
    jib.moveTo(0, 0.36);
    jib.lineTo(0.01, 1.3);
    jib.lineTo(0.41, 0.36);
    jib.closePath();
    builder.add(
        new THREE.ExtrudeGeometry(jib, { depth: 0.02, bevelEnabled: false }),
        "canvas",
        0,
        0,
        0.08,
        0,
        -Math.PI / 2
    );
    builder.rod("canvas", [0, 1.4, 0.04], [0, 0.22, 0.57], 0.009);
    builder.rod("canvas", [0, 1.4, 0.04], [0, 0.22, -0.42], 0.009);
    addFlag(builder, 0, 1.42, 0.04, 0.16);
    builder.finish();
    group.scale.setScalar(scale);
    return group;
}

/**
 * Create the castle, terrace cottages and independently animated sailboats.
 */
export function createLandmarks() {
    const group = new THREE.Group();
    group.name = "Sky island landmarks";
    const materials = createMaterials();
    const builder = createBuilder(group, materials);
    addCastle(builder);

    const homes = [
        [-6.91, -3.47, 0.95, "roof", 0.62],
        [-6.23, 1.36, 1.15, "terracotta", 0.48],
        [-4.06, 5.18, 0.82, "roof", 0.38],
        [5.98, 3.73, 0.91, "roof", -0.13],
        [6.28, 1.86, 1.22, "terracotta", -0.57],
        [5.15, -3.82, 0.84, "roof", -0.25],
    ] as const;
    for (const [x, z, size, color, angle] of homes) addHouse(builder, x, z, size, color, angle);
    const rotor = createWindmill(materials, builder);

    // A small landing stage gives the sailboats a readable point of departure.
    for (let i = 0; i < 7; i++) builder.box("timber", -3.7, 0.28, 1.35 + i * 0.13, 0.73, 0.08, 0.11);
    for (let i = 0; i < 9; i++) {
        const x = -4.12 - i * 0.14;
        builder.box("timber", x, 0.28, 1.73, 0.128, 0.08, 0.48);
    }
    for (const z of [1.58, 1.89]) {
        builder.box("darkGold", -4.64, 0.192, z, 1.34, 0.103, 0.074);
        builder.cylinder("darkGold", -5.13, 0.12, z, 0.056, 0.07, 0.38, 8);
    }
    for (const x of [-4.01, -3.39]) {
        for (const z of [1.38, 2.08]) builder.box("darkGold", x, 0.3, z, 0.07, 0.63, 0.07);
    }
    for (const sign of [-1, 1]) {
        for (const z of [5.99, 6.41]) {
            builder.cylinder("stone", sign * 0.913, 0.069, z, 0.138, 0.191, 0.352, 9);
            builder.box("shade", sign * 0.89, 0.189, z, 0.296, 0.082, 0.27);
        }
        builder.cylinder("darkGold", sign * 0.92, 0.609, 6.55, 0.032, 0.049, 0.441, 8);
        builder.add(new THREE.SphereGeometry(0.09, 10, 7), "dial", sign * 0.92, 0.858, 6.55);
        builder.roof("roof", sign * 0.92, 0.94, 6.55, 0.232, 0.122, 0.23);
    }
    // A shallow arch carries the village path across the spillway.
    const bridgeHeight = (x: number) => 0.175 + 0.247 * Math.cos(x * 1.49);
    for (let i = -6; i <= 6; i++) {
        const x = i * 0.166;
        const deck = bridgeHeight(x);
        builder.box("timber", x, deck, 6.2, 0.166, 0.088, 0.71, 0, -0.35 * Math.sin(x * 1.49));
        if (Math.abs(i) === 6) builder.box("shade", x, 0.075, 6.2, 0.25, 0.156, 0.81);
        if (i % 2 !== 0) continue;
        for (const z of [5.878, 6.522]) {
            builder.box("timber", x, deck + 0.175, z, 0.064, 0.45, 0.064);
            builder.box("gold", x, deck + 0.41, z, 0.082, 0.035, 0.082);
            if (i < 6) {
                const next = x + 0.332;
                for (const height of [0.16, 0.36]) {
                    builder.rod(
                        "darkGold",
                        [x, deck + height, z],
                        [next, bridgeHeight(next) + height, z],
                        height === 0.36 ? 0.047 : 0.023
                    );
                }
            }
        }
    }
    builder.finish();
    group.add(rotor);

    const boats = [
        { object: createBoat(materials, 0.85, "canvas"), rx: 2.1, rz: 1.08, phase: 0.3, speed: 0.075 },
        { object: createBoat(materials, 0.54, "canvas"), rx: 2.98, rz: 1.5, phase: 2.9, speed: 0.075 },
        { object: createBoat(materials, 0.44, "red"), rx: 2.95, rz: 1.3, phase: 4.5, speed: 0.075 },
    ];
    // Each wake follows the heading of its hull but stays on the water as the boat rocks.
    const clock = new THREE.Uniform(0);
    const wakePlane = new THREE.PlaneGeometry(2.5, 2.5).rotateX(-Math.PI / 2);
    const wakeMaterial = new THREE.ShaderMaterial({
        uniforms: { time: clock },
        transparent: true,
        depthWrite: false,
        vertexShader: `
            varying vec2 local;
            void main(){
                local=position.xz;
                gl_Position=projectionMatrix * modelViewMatrix * vec4(position,1.);
            }
        `,
        fragmentShader: `
            varying vec2 local;
            uniform float time;
            void main(){
                float d = .54-local.y;
                float side = abs(local.x);
                float crest = abs(side - .11 - d*.41 - .037*sin(17.*d + time*2.7));
                float v = (1.-smoothstep(.014,.06+fwidth(crest),crest)) * smoothstep(0.,.4,d) * (1.-smoothstep(.52,1.7,d));
                float wave = length(local*vec2(1.,.63));
                float ring = smoothstep(.7,.99,sin(wave*32.-time*2.1)) * (1.-smoothstep(.32,.81,wave));
                gl_FragColor=vec4(.82,.98,1.,.66*v+.34*ring);
                #include <colorspace_fragment>
            }
        `,
    });
    const vessels = boats.map((boat) => {
        const wake = new THREE.Mesh(wakePlane, wakeMaterial);
        wake.scale.copy(boat.object.scale);
        group.add(boat.object, wake);
        return { ...boat, wake };
    });

    function update(time: number) {
        rotor.rotation.z = -time * 0.38;
        clock.value = time;
        for (const boat of vessels) {
            const angle = time * boat.speed + boat.phase;
            boat.object.position.set(
                Math.cos(angle) * boat.rx,
                0.16 + Math.sin(time * 1.4 + boat.phase) * 0.025,
                2.2 + Math.sin(angle) * boat.rz
            );
            boat.object.rotation.set(
                Math.sin(time * 1.1 + boat.phase) * 0.035,
                Math.atan2(-Math.sin(angle) * boat.rx, Math.cos(angle) * boat.rz),
                Math.sin(time * 1.6 + boat.phase) * 0.04
            );
            boat.wake.position.set(boat.object.position.x, 0.129, boat.object.position.z);
            boat.wake.rotation.y = boat.object.rotation.y;
        }
    }

    update(0);
    return { group, update };
}
