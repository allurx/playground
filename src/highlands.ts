/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { createCloudWorld } from "./cloud-world.ts";
import { createSettlement } from "./windward.ts";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const { sin, cos, PI } = Math;
const tau = 2 * PI;
type Point = [number, number, number];

// Mineral flecks and narrow veins cross the fractured edges of each ledge.
function minerals() {
    const size = 128;
    const bytes = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
        const u = (i % size) / size,
            v = Math.floor(i / size) / size;
        const grain = (Math.imul(i ^ (i >>> 5), 2654435761) >>> 0) / 4294967296;
        const wave = sin(tau * (u * 3 + v * 7) + 1.6 * cos(tau * (u * 2 - v)));
        const cracks = cos(tau * (u - 11 * v) + wave * 2);
        const p = 4 * i;
        const level = 171 + wave * 19 + cracks * 16 + grain * 68;
        bytes.fill(Math.min(255, level), p, p + 3);
        bytes[p + 3] = 255;
    }
    const map = new THREE.DataTexture(bytes, size, size);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
}

function materials() {
    const grain = minerals();
    return {
        rock: new THREE.MeshStandardMaterial({ map: grain, bumpMap: grain, bumpScale: 0.052, roughness: 0.91 }),
        wood: new THREE.MeshStandardMaterial({
            map: grain,
            bumpMap: grain,
            bumpScale: 0.035,
            roughness: 0.84,
            vertexColors: true,
        }),
        leaf: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
        petal: new THREE.MeshStandardMaterial({ roughness: 0.73, emissive: 0x882408, emissiveIntensity: 0.17 }),
        grain,
        dew: new THREE.MeshStandardMaterial({
            color: 0xfee7a8,
            emissive: 0xffb236,
            emissiveIntensity: 0.78,
            roughness: 0.24,
        }),
    };
}
type Materials = ReturnType<typeof materials>;

function instances(geometry: THREE.BufferGeometry, material: THREE.Material) {
    const transforms: THREE.Matrix4[] = [],
        tints: THREE.Color[] = [];
    const node = new THREE.Object3D();
    function put(color: number, at: Point, size: Point, rotation: Point = [0, 0, 0]) {
        node.position.set(...at);
        node.rotation.set(...rotation, "YXZ");
        node.scale.set(...size);
        node.updateMatrix();
        transforms.push(node.matrix.clone());
        tints.push(new THREE.Color(color));
    }
    function finish(parent: THREE.Group) {
        if (!transforms.length) return;
        const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
        transforms.forEach((m, i) => mesh.setMatrixAt(i, m));
        tints.forEach((t, i) => mesh.setColorAt(i, t));
        mesh.castShadow = mesh.receiveShadow = true;
        parent.add(mesh);
    }
    return { put, finish };
}

function quartz() {
    const stone = new THREE.IcosahedronGeometry(1, 2);
    const p = stone.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
            y = p.getY(i),
            z = p.getZ(i);
        const r = 1 + 0.147 * sin(5.4 * x + y) * cos(4 * z) + 0.065 * sin(8 * z - 3 * x - 3 * y);
        p.setXYZ(i, x * r + y * 0.066, THREE.MathUtils.clamp(y, -0.61, 0.52) + 0.125 * x - 0.08 * z, z * r);
    }
    stone.computeVertexNormals();
    return stone;
}

// A spray of pointed leaves. Light catches the fold, the margins and the
// newest leaves at the ends of the branches.
function frond(count: number) {
    const vertices: number[] = [],
        colors: number[] = [];
    function vertex(v: THREE.Vector3, shade: number) {
        vertices.push(...v.toArray());
        colors.push(shade, shade * (0.83 + 0.29 * v.y), shade * 0.87);
    }
    for (let i = 0; i < count; i++) {
        const a = i * 2.39996;
        const slope = (2 * i) / count - 0.75;
        const axis = new THREE.Vector3(cos(a), slope, sin(a)).normalize();
        const cross = new THREE.Vector3(-sin(a), 0.54 * cos(15 * i), cos(a)).normalize();
        for (let j = 0; j < 4; j++) {
            const origin = axis.clone().multiplyScalar(0.07 + 0.17 * j);
            const tip = origin
                .clone()
                .addScaledVector(axis, 0.33 + 0.126 * sin(16 * i + 7 * j))
                .addScaledVector(cross, j % 2 ? 0.31 : -0.31);
            tip.y += 0.19 * cos(13 * i + 3 * j);
            const mid = origin.clone().lerp(tip, 0.53);
            mid.y += 0.04;
            for (const side of [-1, 1]) {
                const edge = mid.clone().addScaledVector(cross, side * (0.14 + 0.05 * cos(i * 7)));
                edge.y -= 0.09;
                const l = 0.47 + 0.13 * j + 0.15 * slope;
                vertex(origin, l * 0.67);
                vertex(edge, l);
                vertex(mid, l * 1.36);
                vertex(mid, l * 1.36);
                vertex(edge, l);
                vertex(tip, l * 1.36);
            }
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    return geometry;
}

function terrace(
    parent: THREE.Group,
    m: Materials,
    random: () => number,
    width: number,
    depth: number,
    height: number,
    spill?: number
) {
    const rocks = instances(quartz(), m.rock);
    const shrubs = instances(frond(4), m.leaf);
    const flowers = instances(new THREE.IcosahedronGeometry(), m.petal);
    const dew = instances(new THREE.OctahedronGeometry(1), m.dew);
    const positions: number[] = [],
        colors: number[] = [],
        uv: number[] = [],
        indices: number[] = [];
    const tint = new THREE.Color();
    const phase = random() * tau;
    const count = 68;
    function rim(a: number) {
        return 1 + 0.057 * sin(a * 5 + phase) + 0.097 * cos(3 * a + phase) + 0.04 * sin(a * 11 - phase);
    }
    function layer(r: number, y: number, color: number) {
        const row = positions.length / 3;
        for (let i = 0; i < count; i++) {
            const a = (tau * i) / count;
            const bevel = sin(8 * a + phase + y * 7);
            const size = r * rim(a) * (1 + 0.052 * bevel);
            const x = width * (cos(a) * size + 0.123 * y);
            const z = depth * (sin(a) * size - 0.06 * y);
            const h = -height * y * (1 + 0.11 * r * (cos(4 * a + y * 6) + 0.64 * bevel));
            positions.push(x, h, z);
            uv.push(x + h * 0.25, z + 0.57 * h);
            tint.setHex(color).multiplyScalar(0.88 + 0.16 * bevel + 0.11 * random());
            colors.push(tint.r, tint.g, tint.b);
            if (!row) continue;
            const j = row + i,
                k = row + ((i + 1) % count);
            indices.push(j - count, k - count, k, j - count, k, j);
        }
    }

    layer(0, 0, 0xb2c84a);
    layer(0.67, 0, 0x8fab35);
    layer(0.962, 0, 0x87a527);
    layer(1, 0.026, 0x66811e);
    layer(0.99, 0.081, 0x496938);
    layer(0.96, 0.113, 0x473439);
    for (let i = 0; i < 4; i++) {
        const y = 0.122 + i * 0.185;
        layer(1.03 - y * 0.87, y, 0xb9a993);
        layer(0.99 - y * 0.85, y + 0.07, 0x9a8274);
        layer(0.89 - y * 0.88, y + 0.145, 0x776963);
    }
    layer(0.219, 0.905, 0x6a5253);
    layer(0.101, 0.967, 0x493549);
    layer(0, 1, 0x4e4550);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const cliff = new THREE.Mesh(geometry, m.wood);
    cliff.castShadow = cliff.receiveShadow = true;
    parent.add(cliff);

    const clusters = Math.floor(width * 15);
    for (let i = 0; i < clusters; i++) {
        const angle = (tau * i) / clusters;
        const x = width * rim(angle) * cos(angle),
            z = depth * rim(angle) * sin(angle);
        const gap = spill !== undefined && z > 0 && Math.abs(x - spill) < 0.61;
        for (let j = 0; j < 3; j++) {
            const level = 0.13 + 0.15 * j + random() * 0.23;
            const r = 0.48 * (width + depth) * (0.109 + 0.129 * random());
            const t = (gap ? 0.88 : 1.05) - 0.85 * level;
            rocks.put(
                j % 2 ? 0x937466 : 0xb59a79,
                [x * t, -height * level, z * t],
                [r, height * (0.128 + 0.168 * random()), r * 0.61],
                [0.24 * sin(i * 7), angle, random() * 0.54 - 0.23]
            );
        }
        if (gap) continue;
        if (i % 3 !== 1) {
            const count = 5 + Math.floor(random() * 26);
            const fall = 0.35 + 0.63 * random();
            const side = 0.13 * cos(i * 12.2);
            for (let j = 0; j < count; j++) {
                const t = j / count;
                const a = sin(i + j * 1.39);
                const r = 0.088 + 0.147 * (1 - t);
                const reach = 0.961 + 0.133 * sin(t * 2.26) - 0.047 * t;
                const p: Point = [
                    x * reach + side * t + 0.054 * a,
                    0.057 - j * 0.086 * fall,
                    z * (reach + 0.176 * sin(t * 3.06)) + 0.042 * cos(i * 3.2 + j),
                ];
                shrubs.put(
                    j % 4 === 0 ? 0x71a833 : j % 2 === 0 ? 0x398047 : 0x185846,
                    p,
                    [r, r * 1.26, r],
                    [0.16, i * 4 + j * 2.4, 0.42 * a]
                );
                if (j === count - 1 && i % 4 === 0) dew.put(0xffe0a5, [p[0], p[1] - 0.08, p[2]], [0.042, 0.097, 0.042]);
            }
        }
        const size = 0.208 + 0.266 * random();
        for (let k = 0; k < 5; k++) {
            const b = 0.61 + 0.38 * random();
            shrubs.put(
                k === 0 ? 0x216f5d : k % 2 ? 0x63922d : 0x96af28,
                [x * b, size * 0.35, z * b],
                [size, size * 0.87, size],
                [0, k, random()]
            );
        }
        for (let k = 0; k < 9; k++) {
            const b = 0.72 + 0.22 * random();
            const r = 0.021 + random() * 0.039;
            const color = i % 3 === 0 ? 0xffb041 : i % 2 ? 0xfff6cf : 0xb2aeff;
            flowers.put(
                color,
                [x * b + 0.15 * cos(8 * k), size * 0.69 + 0.082 * random(), z * b + 0.12 * sin(k * 2.4)],
                [r, r * 0.78, r]
            );
        }
    }
    dew.finish(parent);
    rocks.finish(parent);
    shrubs.finish(parent);
    flowers.finish(parent);
}

function skyGarden(parent: THREE.Group, m: Materials, random: () => number) {
    const bark: THREE.BufferGeometry[] = [];
    const foliage = instances(frond(7), m.leaf);
    const brush = instances(frond(3), m.leaf);
    const blooms = instances(new THREE.IcosahedronGeometry(), m.petal);
    function branch(points: Point[], size: number) {
        const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
        const tube = new THREE.TubeGeometry(curve, 8, 1, 7);
        const p = tube.getAttribute("position"),
            uv = tube.getAttribute("uv");
        const tint: number[] = [];
        for (let i = 0; i < p.count; i++) {
            const u = uv.getX(i),
                v = uv.getY(i);
            const r = size * (1.05 - 0.81 * u) * (0.96 + 0.11 * sin(4 * tau * v + u * 4));
            const q = new THREE.Vector3().fromBufferAttribute(p, i).lerp(curve.getPointAt(u), 1 - r);
            p.setXYZ(i, q.x, q.y, q.z);
            const grain = 0.72 + 0.23 * sin(3 * tau * v + u * 8);
            tint.push(grain * 0.28, grain * 0.092, grain * 0.046);
        }
        tube.setAttribute("color", new THREE.Float32BufferAttribute(tint, 3));
        tube.computeVertexNormals();
        bark.push(tube);
    }
    function tree([x, y, z]: Point, h: number, w: number, flower = false) {
        const bend = (random() - 0.51) * 0.32 * h;
        const fork: Point = [x + bend, y + h * 0.44, z - 0.023 * h];
        branch([[x, y - 0.18 * h, z], fork, [x + bend * 0.3, y + 0.92 * h, z]], 0.099 * h);
        for (let i = 0; i < 8; i++) {
            const a = i * 2.39996 + cos(x);
            const rad = w * (i === 7 ? 0.09 : 0.39 + 0.27 * random());
            const dx = x + bend + rad * cos(a),
                dz = z + rad * sin(a) * 0.72;
            const dy = y + h * (0.6 + 0.045 * i + 0.07 * random());
            branch([fork, [x + bend + rad * 0.52 * cos(a), dy - h * 0.16, dz], [dx, dy, dz]], h * 0.048);
            for (let j = 0; j < 6; j++) {
                const phi = j * 2.39996;
                const p: Point = [dx + 0.22 * w * cos(phi), dy + 0.13 * h * random(), dz + 0.177 * w * sin(phi)];
                const s = (0.25 + 0.23 * random()) * w;
                const shade = flower ? (i % 3 ? 0xc24567 : 0xe46276) : i < 3 ? 0x42682d : i < 5 ? 0x7d9834 : 0xabc337;
                foliage.put(shade, p, [s, s * 0.68, s * 0.85], [random() * 0.46, phi, 0.16]);
                if (!flower) continue;
                for (let k = 0; k < 18; k++) {
                    const r = s * (0.55 + 0.41 * random());
                    const theta = k * 2.4;
                    const beta = random() * 1.39 - 0.39;
                    const width = (0.055 + 0.088 * random()) * s;
                    const tone = k % 5 === 0 ? 0xfff8ec : k % 4 === 0 ? 0xffc6d7 : 0xff81a9;
                    blooms.put(
                        tone,
                        [p[0] + cos(theta) * r, p[1] + beta * s * 0.64, p[2] + sin(theta) * r],
                        [width, width * 0.83, width]
                    );
                }
            }
        }
    }
    function cypress([x, y, z]: Point, h: number) {
        branch(
            [
                [x, y - 0.09, z],
                [x, y + 0.37 * h, z + 0.02],
                [x + 0.046, y + 0.98 * h, z],
            ],
            h * 0.047
        );
        for (let j = 0; j < 20; j++) {
            const t = j / 20;
            const r = h * (0.132 - 0.108 * t);
            brush.put(
                j < 10 ? 0x276440 : 0x69992e,
                [x + 0.57 * r * cos(j * 2.4), y + h * (0.19 + 0.78 * t), z + 0.6 * r * sin(j * 2.4)],
                [r, r * 1.76, r],
                [0, j, 0.24]
            );
        }
    }
    function vine(x: number, y: number, z: number, length: number) {
        const n = Math.ceil(length / 0.061);
        for (let i = 0; i < n; i++) {
            const r = 0.122 * (1 - (0.79 * i) / n);
            const u = x + 0.043 * cos(i * 0.62) + (0.05 * sin(x * 23) * i) / n;
            brush.put(
                i % 2 === 0 ? 0x568827 : 0x84ac2a,
                [u, y - 0.061 * i, z + 0.053 * sin(i)],
                [r, r * 1.26, r],
                [0.29, i, 0.36]
            );
            if (i % 5 === 1) blooms.put(0xffefc3, [u - 0.02, y - 0.061 * i, z + 0.075], [0.038, 0.028, 0.034]);
        }
    }
    function drape(span: THREE.CatmullRomCurve3) {
        const count = Math.floor(span.getLength() * 6.9);
        for (let i = 0; i < count; i++) {
            const p = span.getPointAt(i / count);
            const r = 0.086 + 0.087 * (0.5 + 0.5 * sin(i * 0.46));
            brush.put(i % 2 ? 0x73a028 : 0x539339, [p.x, p.y + 0.093, p.z - 0.24], [r * 1.23, r, r], [0, i, 0]);
            if (i % 5 === 0) vine(p.x, p.y + 0.118, p.z - 0.187, 0.32 + 0.89 * random());
        }
    }
    function finish() {
        const trunk = new THREE.Mesh(mergeGeometries(bark), m.wood);
        trunk.castShadow = trunk.receiveShadow = true;
        parent.add(trunk);
        foliage.finish(parent);
        brush.finish(parent);
        blooms.finish(parent);
    }
    // The crown turns back around the limb of the globe. Roots reach over
    // the rock and flowering branches frame the channel below the tree.
    function dawnTree(hue: number, rose: number) {
        const root: Point = [-0.36, -0.27, -0.33];
        const elbow: Point = [-0.86, 1.29, -0.43];
        const fork: Point = [-0.36, 2.32, -0.71];
        branch([root, elbow, fork, [-0.66, 3.12, -1.32], [0.38, 4.54, -1.81]], 0.49);
        for (let i = 0; i < 11; i++) {
            const a = (i * tau) / 11;
            const radius = 1.06 + 0.69 * random();
            branch(
                [
                    [-0.67, 0.71, -0.36],
                    [0.72 * cos(a) - 0.43, 0.186, 0.46 * sin(a) - 0.37],
                    [-0.29 + cos(a) * radius, 0.052, 0.95 * sin(a) - 0.32],
                    [-0.12 + cos(a) * radius * 1.13, -0.22, sin(a) - 0.26],
                ],
                0.187
            );
        }

        for (let i = 0; i < 18; i++) {
            const a = i * 2.39996;
            const reach = 2.94 - (2.42 * i) / 18;
            const x = -0.42 + reach * cos(a);
            const y = 2.46 + i * 0.109 + 0.228 * cos(a * 13);
            const z = 0.56 * reach * sin(a) - 0.28 * y;
            const start: Point = i < 5 ? elbow : i < 13 ? fork : [-0.55, 3.19, -1.33];
            const end: Point = [x, y, z];
            branch(
                [start, [(x + start[0]) * 0.55, y - 0.83, z * 0.67], [x * 0.87, y - 0.53, z], end],
                0.147 + 0.089 * random()
            );
            for (let j = 0; j < 10; j++) {
                const theta = 2.4 * j;
                const r = j === 0 ? 0 : 0.36 + 0.41 * random();
                const tip: Point = [
                    x + r * cos(theta),
                    y + 0.19 + 0.25 * random() - 0.23 * r,
                    z + 0.72 * r * sin(theta),
                ];
                if (j % 3 === 0) branch([end, [(tip[0] + x) * 0.5, y + 0.16, tip[2]], tip], 0.061);
                const w = 0.46 + 0.34 * random();
                const green = i < 6 ? 0x164e48 : j % 2 === 0 ? 0x428036 : 0x699d3b;
                foliage.put(j < 3 ? green : hue, tip, [w, w * 0.71, w * 0.87], [random() * 0.53, theta, 0.34]);
                if (j % 3 === 1) {
                    const n = 7 + Math.floor(random() * 13);
                    for (let k = 0; k < n; k++) {
                        const s = 0.156 * (1 - k / n) + 0.062;
                        brush.put(
                            k < n * 0.52 ? hue : rose,
                            [tip[0] + 0.096 * cos(0.44 * k), tip[1] - 0.103 * k, tip[2] + 0.067 * sin(0.52 * k)],
                            [s, s * 1.4, s],
                            [0.3, k, 0.72]
                        );
                    }
                }
                for (let k = 0; k < 19; k++) {
                    const t = k * 2.4;
                    const slope = random() * 1.58 - 0.58;
                    const radius = w * Math.sqrt(1 - slope * slope) * (0.72 + 0.3 * random());
                    const size = 0.036 + 0.041 * random();
                    blooms.put(
                        k % 4 === 0 ? 0xffd983 : k % 3 === 0 ? rose : hue,
                        [tip[0] + radius * cos(t), tip[1] + slope * w * 0.72, tip[2] + radius * 0.87 * sin(t)],
                        [size, size * 0.77, size]
                    );
                }
            }
        }
    }

    return { tree, cypress, drape, finish, dawnTree };
}

function cascade(parent: THREE.Group, clock: THREE.Uniform<number>, stops: Point[], width: number) {
    const path = new THREE.CatmullRomCurve3(stops.map((p) => new THREE.Vector3(...p)));
    const sheet = new THREE.PlaneGeometry(1, 1, 34, 42);
    const p = sheet.getAttribute("position"),
        uv = sheet.getAttribute("uv");
    for (let i = 0; i < p.count; i++) {
        const t = 1 - uv.getY(i),
            u = uv.getX(i) - 0.5;
        const v = path.getPointAt(t);
        const spread = width * (1 - 0.22 * sin(PI * t) + 1.44 * t * t);

        p.setXYZ(i, v.x + spread * u, v.y, v.z + 0.078 * sin(26 * u) + 0.082 * cos(11 * u));
    }
    const material = new THREE.ShaderMaterial({
        uniforms: { clock },
        transparent: true,
        depthWrite: false,
        forceSinglePass: true,
        side: THREE.DoubleSide,
        vertexShader: `
            varying vec2 fall;
            uniform float clock;
            void main(){
                fall=vec2(uv.x,1.-uv.y);
                vec3 v=position;
                v.x+=.024*sin(39.*uv.y+clock*6.+14.*uv.x);
                gl_Position=projectionMatrix*modelViewMatrix*vec4(v,1.);
            }`,
        fragmentShader: `
            uniform float clock;
            varying vec2 fall;
            float wave(vec2 p){
                vec2 g=floor(p),f=smoothstep(0.,1.,fract(p));
                vec4 n=fract(sin(dot(g,vec2(1.,73.))+vec4(0.,1.,73.,74.))*23663.);
                return mix(mix(n.x,n.y,f.x),mix(n.z,n.w,f.x),f.y);
            }
            void main(){
                float t=fall.y, phase=sqrt(.042+t)-clock*.67;
                float w=fall.x+.054*(wave(vec2(fall.x*11.,phase*16.))-.5);
                float bead=wave(vec2(w*11.,phase*21.));
                float threads=wave(vec2(w*29.+.61*bead,phase*9.7));
                float mist=wave(vec2(w*54.,phase*62.));
                float foam=smoothstep(.31,.86,.46*threads+.32*bead+.22*mist+.24*smoothstep(.73,.97,t));
                vec3 c=mix(vec3(.072,.51,.81),vec3(1.,1.31,1.52),foam);
                float alpha=(1.-smoothstep(.33,.51,abs(w-.5)))*(.79+.19*foam);
                alpha*=1.-smoothstep(.36,.706,t+.157*(bead-.5)+.068*(mist-.5));
                if(alpha<.01)discard;
                gl_FragColor=vec4(c,alpha);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
    const stream = new THREE.Mesh(sheet, material);
    stream.renderOrder = -3;
    parent.add(stream);
    // The falling sheet breaks into mist before it reaches the cloud deck.
    const spray = new THREE.Mesh(
        new THREE.PlaneGeometry(width * 2.97, width * 2.05),
        new THREE.ShaderMaterial({
            uniforms: { clock },
            transparent: true,
            depthWrite: false,
            vertexShader: `
            varying vec2 q;
            void main(){
                q=2.*uv-1.;
                vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);
                p.xy+=position.xy*length(modelViewMatrix[0].xyz);
                gl_Position=projectionMatrix*p;
            }`,
            fragmentShader: `
            uniform float clock;
            varying vec2 q;
            float noise(vec2 p) {
                vec2 f=smoothstep(0.,1.,fract(p));
                vec4 n=fract(sin(dot(floor(p),vec2(1.,43.))+vec4(0.,1.,43.,44.))*16531.56);
                return mix(mix(n.x,n.y,f.x),mix(n.z,n.w,f.x),f.y);
            }
            void main(){
                vec2 x=q*vec2(3.14,2.17)+vec2(.21,-.57)*clock;
                float mass=.7*noise(x)+.3*noise(x*3.6);
                float fog=(1.-smoothstep(.035,1.,dot(q,q)))*smoothstep(.14,.82,mass);
                gl_FragColor=vec4(.827,.967,1.165,.31*fog);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
        })
    );
    spray.position.copy(path.getPointAt(0.562));
    spray.renderOrder = -2;
    spray.raycast = () => {
        /* The vapour is not a solid surface. */
    };
    parent.add(spray);
}

// Each oasis occupies a small arc in longitude. The shelf leans outward
// as it descends, leaving air between the pendant rock and the cloud sea.
export function createHighlands(requestFrame?: () => void) {
    const group = new THREE.Group();
    const clock = new THREE.Uniform(0);
    createCloudWorld(group, clock, requestFrame);
    const m = materials();
    let seed = 752033;
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const drifts: { root: THREE.Group; rest: number; phase: number }[] = [];
    const animate: ((time: number) => void)[] = [];
    function oasis(
        angle: number,
        y: number,
        z: number,
        width: number,
        depth: number,
        height: number,
        slope: number,
        tilt: number,
        spill: number
    ) {
        const root = new THREE.Group();
        root.rotation.y = angle;
        root.position.set(z * sin(angle), y, z * cos(angle));
        const island = new THREE.Group();
        island.matrixAutoUpdate = false;
        island.matrix.makeShear(tilt, 0, 0, -slope, 0, -0.32);
        root.add(island);
        group.add(root);
        terrace(island, m, random, width, depth, height, spill);
        drifts.push({ root, rest: y, phase: angle * 2.9 });
        return { root, island, garden: skyGarden(island, m, random) };
    }

    const main = oasis(0, 4.68, 8.09, 4.52, 1.33, 3.47, 0.43, -0.062, 0.39);
    main.garden.dawnTree(0xfb5770, 0xff9948);
    main.garden.tree([-3.42, 0.02, -0.17], 1.27, 0.87);
    main.garden.tree([3.34, 0.01, -0.18], 1.63, 1.05);
    main.garden.cypress([-1.83, 0.01, 0.42], 1.07);
    main.garden.cypress([1.52, 0.03, -0.56], 1.57);
    const town = createSettlement(main.island, m.grain);
    town.house([2.15, 0.02, 0.14], 0.93, 0.42, 1.12, 0x188e9c);
    town.house([-2.26, 0.017, 0.25], 0.73, -0.16, 0.87, 0x1d758a);
    main.garden.drape(
        town.walk(
            [
                [-1.97, 0.05, 0.92],
                [-1.53, 0.17, 1.29],
                [-0.83, 0.04, 1.64],
                [0.02, 0.012, 1.44],
            ],
            3,
            0.37,
            0.48
        )
    );
    main.garden.finish();
    animate.push(town.finish());

    const east = oasis(0.952, -3.37, 9.12, 2.96, 1.23, 2.55, -0.27, 0.065, -0.32);
    east.garden.tree([-0.11, 0.02, -0.09], 2.83, 1.66);
    east.garden.tree([1.37, 0.03, 0.05], 1.69, 1.03, true);
    const lookout = createSettlement(east.island, m.grain);
    lookout.house([-1.22, 0.028, 0.18], 0.76, -0.54, 1.16, 0xffaf55);
    east.garden.finish();
    animate.push(lookout.finish());

    const west = oasis(-1.09, 0.33, 9.38, 2.75, 1.16, 3.23, -0.08, -0.13, 0.23);
    west.garden.tree([-0.57, 0.05, -0.24], 2.23, 1.77, true);
    for (let i = 0; i < 8; i++)
        west.garden.cypress([1.16 + 0.64 * cos(i * 2.4), 0.04, 0.64 * sin(i * 2.4)], 1.02 + 0.91 * random());
    west.garden.finish();

    const far = oasis(PI, 2.45, 9.21, 3.84, 1.18, 3.24, 0.212, 0.094, 0.07);
    far.garden.dawnTree(0x359b78, 0xb1d658);
    const village = createSettlement(far.island, m.grain);
    village.house([-2.49, 0.04, 0.05], 0.88, 0.22, 1.16, 0xffa841);
    village.house([2.52, 0.05, 0.072], 0.73, -0.63, 0.9, 0xdf6648);
    far.garden.tree([1.47, 0.03, 0.12], 1.75, 1.18, true);
    far.garden.finish();
    animate.push(village.finish());

    function spring(root: THREE.Group, at: Point, width: number) {
        const pool = new THREE.Mesh(
            new THREE.SphereGeometry(1, 32, 13),
            new THREE.MeshStandardMaterial({
                color: 0x0c7485,
                emissive: 0x05536f,
                roughness: 0.18,
            })
        );
        pool.position.set(...at);
        pool.scale.set(width, 0.073, 0.51);
        root.add(pool);
    }
    spring(main.island, [0.38, 0.068, 0.95], 0.64);
    spring(far.island, [0.12, 0.068, 0.89], 0.54);
    cascade(
        main.root,
        clock,
        [
            [0.39, -0.24, 1.02],
            [0.49, -0.67, 1.78],
            [0.41, -2.87, 2.38],
            [0.28, -5.37, 1.81],
            [0.27, -7.55, 0.01],
        ],
        0.81
    );
    cascade(
        far.root,
        clock,
        [
            [0.12, -0.227, 1.03],
            [0.24, -0.83, 1.76],
            [0.36, -2.8, 2.06],
            [0.09, -4.71, 1.26],
            [0.11, -6.9, -0.07],
        ],
        0.69
    );
    cascade(
        west.root,
        clock,
        [
            [0.34, -0.28, 1.03],
            [0.31, -0.69, 1.38],
            [0.53, -2.2, 1.36],
            [0.43, -3.2, 0.92],
            [0.63, -4.55, 0.16],
        ],
        0.36
    );

    return {
        group,
        update(time: number) {
            clock.value = time;
            for (const { root, rest, phase } of drifts) root.position.y = rest + 0.093 * sin(time * 0.76 + phase);
            for (const tick of animate) tick(time);
        },
    };
}
