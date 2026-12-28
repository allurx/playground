/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as T from "three";
import { batch, sequence } from "./garden.ts";
import type { SceneSurfaces } from "./surfaces.ts";

const { sin, cos, PI } = Math;
const tau = 2 * PI;
const up = new T.Vector3(0, 1, 0);
type Point = [number, number, number];

// Sample curved surfaces in their own coordinates, keeping continuous colours,
// normals and UVs from the tips of the petals down to the island's roots.
function surface(columns: number, rows: number, sample: (u: number, v: number) => [T.Vector3, T.Color]) {
    const positions: number[] = [],
        colors: number[] = [],
        uv: number[] = [],
        indices: number[] = [];
    for (let row = 0; row <= rows; row++) {
        for (let i = 0; i <= columns; i++) {
            const u = i / columns,
                v = row / rows;
            const [p, shade] = sample(u, v);
            positions.push(p.x, p.y, p.z);
            colors.push(shade.r, shade.g, shade.b);
            uv.push(u, v);
            if (row > 0 && i > 0) {
                const b = row * (columns + 1) + i;
                indices.push(b - columns - 2, b - columns - 1, b, b - columns - 2, b, b - 1);
            }
        }
    }
    const mesh = new T.BufferGeometry();
    mesh.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    mesh.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    mesh.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    mesh.setIndex(indices);
    mesh.computeVertexNormals();
    return mesh;
}

function add(group: T.Group, geometry: T.BufferGeometry, material: T.Material) {
    const mesh = new T.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
}

function facing(direction: T.Vector3) {
    return new T.Quaternion().setFromUnitVectors(up, direction.normalize());
}

// Layers of weathered rock overlap long tapered columns. The fractured edge
// carries through to the underside, visible when approaching from below.
function escarpment(
    group: T.Group,
    surfaces: SceneSurfaces,
    width: number,
    depth: number,
    rock: number,
    top: number,
    seed: number,
    capMaterial = surfaces.cliff
) {
    const random = sequence(seed);
    const outline = (a: number) => 1 + 0.068 * sin(5 * a + seed) + 0.044 * cos(11 * a + seed) + 0.037 * sin(17 * a);
    function ledge(a: number, t: number) {
        const shelf = sin(t * 31 + sin(3 * a) * 0.67);
        const w = (1 - t ** 1.63) ** 0.79;
        const relief = Math.min(1, 12 * t) * (0.061 * shelf + 0.046 * cos(29 * a + t * 8));
        const r = width * w * (outline(a) + relief);
        return new T.Vector3(
            cos(a) * r + 0.36 * t,
            -depth * t * (1 + 0.081 * w * sin(7 * a)),
            sin(a) * r * 0.76 - 0.81 * t
        );
    }
    const crag = surface(96, 22, (u, t) => {
        const a = tau * u;
        const shelf = sin(t * 31 + sin(3 * a) * 0.67);
        const shade = new T.Color(rock).multiplyScalar((0.67 + 0.18 * shelf + 0.28 * random()) * (1 - 0.51 * t));
        shade.lerp(new T.Color(top), Math.max(0, 1 - 8 * t) * 0.88);
        return [ledge(a, t), shade];
    });
    const uv = crag.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8, uv.getY(i) * 3);
    add(group, crag, surfaces.cliff);
    const cap = surface(96, 7, (u, t) => {
        const a = u * tau,
            r = width * t * outline(a);
        return [
            new T.Vector3(r * cos(a), 0.28 * (1 - t * t) + 0.052 * sin(a * 11) * t * (1 - t), r * 0.76 * sin(a)),
            new T.Color(top).multiplyScalar(0.69 + 0.47 * random()),
        ];
    });
    const topUV = cap.getAttribute("uv"),
        p = cap.getAttribute("position");
    for (let i = 0; i < p.count; i++) topUV.setXY(i, p.getX(i) * 0.37, p.getZ(i) * 0.37);
    add(group, cap, capMaterial);
    const pillars = batch(new T.CylinderGeometry(1, 0.22, 1, 6, 2), surfaces.pathStone);
    const blocks = batch(new T.IcosahedronGeometry(1, 1), surfaces.pathStone);
    const tint = new T.Color();
    for (let i = 0; i < 117; i++) {
        const a = i * 2.39996;
        const t = Math.sqrt(random());
        const r = width * t * outline(a);
        const h = depth * (1 - 0.72 * t * t) * (0.74 + 0.38 * random());
        const radius = 0.27 + 0.61 * random();
        pillars.add(
            tint
                .setHex(rock)
                .multiplyScalar(0.48 + 0.55 * random())
                .getHex(),
            [r * cos(a), -h * 0.52 - 0.21, r * 0.76 * sin(a)],
            [radius, h, radius * 0.82],
            [0.18 * random(), a, 0.14 * cos(4 * a)]
        );
        const x = width * outline(a) * cos(a),
            z = width * 0.76 * outline(a) * sin(a);
        const size = 0.16 + 0.442 * random();
        blocks.add(
            tint
                .setHex(rock)
                .multiplyScalar(0.44 + 0.77 * random())
                .getHex(),
            [x, -size * 0.85, z],
            [size, size * (0.74 + 0.78 * cos(11 * a) ** 2), size * 1.13],
            [0.48 * random(), a, random() - 0.5]
        );
    }
    group.add(pillars.build(), blocks.build());
    return { outline, ledge };
}

function path(group: T.Group, points: Point[], radius: number, material: T.Material) {
    const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
    const mesh = add(group, new T.TubeGeometry(curve, 26, radius, 7), material);
    return mesh;
}

// The varying width and cross-section create a rolled rim and a raised centre vein.
// Veins divide from the midrib rather than radiating from the flower's centre.
function petal(tint: number, tip: number, lift: number) {
    const geometry = surface(12, 19, (u, t) => {
        const w = u * 2 - 1;
        const span = sin(PI * t) ** 0.68;
        const x = w * span * 0.32 * (0.76 + 0.35 * t);
        const z = t + 0.047 * span * sin(3.2 * w + 3 * t);
        const y =
            lift * t * t +
            0.085 * sin(PI * t) -
            0.12 * span * w * w +
            0.019 * sin(w * 5 + 7 * t) * span +
            0.011 * sin(u * PI * 12) * span;
        const color = new T.Color(tint).lerp(new T.Color(tip), Math.min(1, t ** 1.6 + 0.19 * w * w));
        color.multiplyScalar(0.66 + 0.36 * t + 0.16 * cos(w * PI * 7 + 3 * t) + 0.25 * Math.exp(-31 * Math.abs(w)));
        return [new T.Vector3(x, y, z), color];
    });
    return geometry;
}

function starBloom(surfaces: SceneSurfaces) {
    const group = new T.Group();
    const random = sequence(143);
    const { outline } = escarpment(group, surfaces, 5.79, 6.55, 0x91735e, 0x80ac37, 143, surfaces.meadow);
    const creepers = batch(new T.OctahedronGeometry(0.94), new T.MeshStandardMaterial({ roughness: 0.72 }));
    for (let i = 0; i < 63; i++) {
        const a = i * 2.4,
            r = 5.79 * outline(a);
        const length = 0.38 + 2.76 * (0.5 + 0.5 * sin(6 * a)) ** 2;
        for (let j = 0; j < 14; j++) {
            const t = j / 13;
            const w = r + 0.013 + 0.357 * sin(PI * t) + 0.12 * cos(4 * a + 2 * t);
            const size = (0.29 + 0.08 * sin(a * 57 + j * 4)) * (1 - 0.67 * t);
            const da = a + 0.025 * cos(3 * j);
            creepers.add(
                j % 5 === 4 ? 0xffc570 : j % 2 ? 0x437939 : 0x92af2e,
                [w * cos(da), 0.05 - t * length, 0.76 * w * sin(da)],
                [size, size * 1.56, size * 0.82],
                [0.21, a, 0.71 * sin(7 * a + j)]
            );
        }
    }
    group.add(creepers.build());
    const bough = new T.MeshStandardMaterial({ color: 0x537536, roughness: 0.75 });
    const stem = path(
        group,
        [
            [0, -0.21, 0],
            [0.52, 1.51, 0.16],
            [-0.38, 2.32, 0],
            [-0.34, 3.2, -0.14],
        ],
        0.28,
        bough
    );
    const crown = new T.Group();
    crown.position.set(-0.34, 3.2, -0.14);
    group.add(crown);
    const petalSurface = new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.63,
        side: T.DoubleSide,
        emissive: 0xf05436,
        emissiveIntensity: 0.077,
    });
    petalSurface.onBeforeCompile = (shader) => {
        shader.vertexShader =
            "varying vec2 vein;\n" +
            shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvein=uv;");
        shader.fragmentShader =
            "varying vec2 vein;\n" +
            shader.fragmentShader.replace(
                "#include <color_fragment>",
                `
            #include <color_fragment>
            float width=abs(vein.x-.5);
            float branch=vein.y-.41*width-.107*sin(width*4.+vein.y*9.);
            float fine=pow(abs(cos(branch*91.)),19.);
            float midrib=1.-smoothstep(.0,.016,width);
            diffuseColor.rgb*=.85+.15*fine+.23*midrib;
            diffuseColor.rgb+=vec3(.074,.019,.006)*(fine+.71*midrib)*smoothstep(.02,.3,vein.y);
        `
            );
    };
    const leaves = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.71, side: T.DoubleSide });
    const fans = batch(petal(0x2f6e4e, 0xaed84b, 0.37), leaves);
    for (let i = 0; i < 31; i++) {
        const a = i * 2.4;
        const r = 0.77 + 3.74 * random();
        const h = 1.36 + 1.63 * random();
        fans.add(
            i % 2 ? 0x9feec5 : 0xffedde,
            [r * cos(a), -0.11, r * 0.74 * sin(a)],
            [h * 0.78, h, h],
            [random() * 0.77 - 0.92, a, 0.44 * random()]
        );
    }
    group.add(fans.build());
    for (const [count, span, lift, root, edge] of [
        [13, 3.76, 0.11, 0xd42955, 0xffb699],
        [10, 3.39, 0.435, 0xf46b38, 0xffead4],
        [8, 2.48, 0.806, 0xff9928, 0xfff294],
    ] as const) {
        const row = batch(petal(root, edge, lift), petalSurface);
        for (let i = 0; i < count; i++) {
            const a = (i * tau) / count + lift;
            const len = span * (0.94 + 0.14 * random());
            row.add(
                0xffffff,
                [0, 0, 0],
                [span, len, len],
                new T.Quaternion().setFromEuler(new T.Euler((random() - 0.5) * 0.19, a, 0.35 * random() - 0.19, "YXZ"))
            );
        }
        crown.add(row.build());
    }
    const gold = new T.MeshStandardMaterial({
        color: 0xffb224,
        emissive: 0xec632c,
        emissiveIntensity: 0.39,
        roughness: 0.48,
    });
    const receptacle = add(crown, new T.SphereGeometry(0.88, 32, 18), gold);
    receptacle.scale.y = 0.67;
    receptacle.position.y = 0.32;
    const filaments = batch(new T.CylinderGeometry(0.63, 1, 1, 6), gold);
    const pollen = batch(
        new T.IcosahedronGeometry(1, 1),
        new T.MeshStandardMaterial({ emissive: 0xffbe46, emissiveIntensity: 0.64 })
    );
    for (let i = 0; i < 113; i++) {
        const a = 2.39996 * i,
            r = 0.82 * Math.sqrt(i / 113);
        const base = new T.Vector3(r * cos(a), 0.31 + 0.51 * (1 - r * r), r * sin(a));
        const direction = new T.Vector3(0.47 * cos(a), 0.46 + random() * 0.69, 0.47 * sin(a)).multiplyScalar(
            0.31 + 0.96 * r
        );
        filaments.add(
            0xffa822,
            base.clone().addScaledVector(direction, 0.5).toArray(),
            [0.018, direction.length(), 0.018],
            facing(direction.clone())
        );
        pollen.add(0xffcf54, base.add(direction).toArray(), [0.084, 0.118, 0.061], [0, a, 0.28 * cos(a)]);
    }
    crown.add(filaments.build(), pollen.build());

    // A pearl and its elliptical belt rise from the living flower.
    const pearl = new T.Group();
    crown.add(pearl);
    const sun = new T.MeshStandardMaterial({ color: 0xffad23, emissive: 0xff9727, emissiveIntensity: 1.28 });
    add(pearl, new T.SphereGeometry(0.62, 36, 22), sun);
    for (let i = 0; i < 2; i++)
        add(pearl, new T.TorusGeometry(0.89 + 0.143 * i, 0.026 - i * 0.011, 6, 64), gold).rotation.x = 1.31;
    const daisies = batch(new T.IcosahedronGeometry(), new T.MeshStandardMaterial({ roughness: 0.82 }));
    for (let i = 0; i < 126; i++) {
        const a = 2.39996 * i,
            r = 1.26 + 4.47 * random();
        const x = r * cos(a),
            z = 0.71 * r * sin(a);
        const h = 0.14 + 0.34 * random();
        const shade = i % 3 ? 0xffb6bd : 0xffea76;
        for (let j = 0; j < 5; j++) {
            const angle = (j * tau) / 5 + a;
            daisies.add(
                shade,
                [x + 0.12 * cos(angle), h, z + 0.12 * sin(angle)],
                [0.13, 0.076, 0.077],
                [0, -angle, 0.4]
            );
        }
        daisies.add(0xf48c23, [x, h + 0.05, z], [0.087, 0.066, 0.087]);
        daisies.add(0x548d2d, [x, h * 0.5, z], [0.125, h, 0.14]);
    }
    group.add(daisies.build());
    const seeds = seedHeads(group);
    return {
        name: "星蕊岛",
        group,
        offset: new T.Vector3(5, 7.5, 30.1),
        min: 10.7,
        detail: {
            name: "星蕊",
            delta: new T.Vector3(-0.34, 4.28, 0.43),
            offset: new T.Vector3(3.7, 7.3, 14.5),
            min: 13.2,
        },
        update(time: number) {
            crown.rotation.set(
                0.69 + 0.039 * sin(time * 0.49),
                0.066 * sin(time * 0.31),
                -0.208 + 0.059 * sin(time * 0.71)
            );
            stem.rotation.z = 0.011 * sin(0.59 * time);
            pearl.position.y = 2.13 + 0.13 * sin(time * 1.16);
            pearl.rotation.z = 0.49 + 0.14 * sin(time * 0.84);
            sun.emissiveIntensity = 1.42 + 0.47 * sin(time * 1.16);
            seeds(time);
        },
    };
}

function seedHeads(group: T.Group) {
    const random = sequence(247);
    const fluff = new T.MeshStandardMaterial({
        color: 0xfff8df,
        roughness: 0.86,
        emissive: 0xffdb92,
        emissiveIntensity: 0.13,
    });
    const strands = batch(new T.CylinderGeometry(0.009, 0.013, 1, 4), fluff);
    const seeds = batch(new T.IcosahedronGeometry(1), new T.MeshStandardMaterial({ color: 0xe68b28 }));
    for (let i = 0; i < 39; i++) {
        const a = 2.39996 * i,
            r = 4.26 + random() * 1.21;
        const x = r * cos(a),
            z = r * 0.71 * sin(a),
            y = 0.44 + 1.41 * random();
        strands.add(0x997437, [x, y * 0.5, z], [3, y, 3]);
        seeds.add(0xffc564, [x, y, z], [0.105, 0.122, 0.105]);
        for (let j = 0; j < 15; j++) {
            const b = j * 2.39996,
                h = (j / 15) * 1.42 - 0.42;
            const width = Math.sqrt(1 - h * h);
            const ray = new T.Vector3(width * cos(b), h, width * sin(b));
            strands.add(
                0xffffff,
                [x + ray.x * 0.185, y + ray.y * 0.185, z + ray.z * 0.185],
                [1.35, 0.36, 1.35],
                facing(ray)
            );
        }
    }
    group.add(strands.build(false), seeds.build(false));
    const tufts = new T.InstancedMesh(new T.OctahedronGeometry(1), fluff, 116);
    tufts.frustumCulled = false;
    const twig = new T.Object3D();
    group.add(tufts);
    return (time: number) => {
        for (let i = 0; i < tufts.count; i++) {
            const t = (time * (0.044 + 0.014 * cos(3 * i)) + i * 0.61803) % 1;
            const a = i * 2.4 + t * 0.53;
            const size = sin(PI * t) * (0.041 + 0.029 * cos(i * 7));
            twig.position.set(
                4.8 * cos(a) + t * 1.14,
                0.81 + 7.7 * t + 0.49 * sin(5 * a + t * 11 + i * 81),
                3.6 * sin(a) + 0.44 * sin(t * 7 + a)
            );
            twig.rotation.set(a + t * 4, t * 5, sin(a));
            twig.scale.set(size, size * 1.73, size * 0.54);
            twig.updateMatrix();
            tufts.setMatrixAt(i, twig.matrix);
        }
        tufts.instanceMatrix.needsUpdate = true;
    };
}

// Two broken faces and a tapering tip catch different bands of light as
// the core turns. Facet tints continue into the much smaller cave lining.
function prism() {
    const geometry = surface(6, 4, (u, t) => {
        const a = tau * u;
        const r = t === 0 ? 0.34 : t === 1 ? 0.04 : t === 0.75 ? 0.81 : 1;
        const h = t === 0 ? 0 : t === 0.25 ? 0.18 : t === 0.5 ? 0.643 : t === 0.75 ? 0.788 + 0.06 * cos(2 * a) : 1;
        const tint = new T.Color(0x3b136f).lerp(new T.Color(0x9beeee), t ** 1.78);
        tint.multiplyScalar(0.79 + 0.27 * sin(3.55 * a));
        return [new T.Vector3(r * sin(a), h, r * cos(a)), tint];
    });
    return geometry;
}

function geode(surfaces: SceneSurfaces) {
    const group = new T.Group();
    const random = sequence(819);
    escarpment(group, surfaces, 5.61, 6.82, 0x50517b, 0x494674, 819);
    const facets = new T.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.22,
        metalness: 0.21,
        side: T.DoubleSide,
        emissive: 0x341487,
        emissiveIntensity: 0.38,
    });
    facets.onBeforeCompile = (shader) => {
        shader.vertexShader =
            "varying vec2 facet;\n" +
            shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nfacet=uv;");
        shader.fragmentShader =
            "varying vec2 facet;\n" +
            shader.fragmentShader.replace(
                "#include <emissivemap_fragment>",
                `
            #include <emissivemap_fragment>
            float layer=facet.y+.026*sin(facet.x*22.);
            float edge=pow(abs(cos(18.85*facet.x)),64.);
            float seam=pow(abs(sin(23.*layer)),21.);
            float heat=pow(facet.y,3.)*.34+edge*.167+seam*.114;
            totalEmissiveRadiance+=vec3(.15,.79,1.24)*heat;
        `
            );
    };
    const glass = prism();
    const teeth = batch(glass, facets);
    const boulders = batch(new T.IcosahedronGeometry(1, 1), surfaces.pathStone);
    const heart = new T.Group();
    const centre = new T.Vector3(0, 3.43, -0.48);
    const ring = new T.Group();
    group.add(heart, ring);
    // The cavern was torn open at the crown. The growth axes still point
    // towards the centre of the old sphere, including those under the lip.
    for (let i = 0; i < 73; i++) {
        const a = 1.963 + (5.66 * i) / 72;
        const x = 3.99 * cos(a),
            y = 3.27 + 3.71 * sin(a),
            z = -0.79 + 0.56 * sin(2 * a);
        const d = 0.69 + 0.43 * random() + 0.21 * sin(4 * a);
        boulders.add(
            i % 3 ? 0x474e72 : 0x7a819d,
            [x, y, z],
            [d, d * 0.86, d * 1.19],
            [a, 0.51 * sin(9 * a), 0.56 * random()]
        );
        for (let j = 0; j < 9; j++) {
            const f = 2.4 * j;
            const r = 0.67 + 0.53 * random();
            const radius = 0.104 + 0.24 * random();
            const base = new T.Vector3(x - r * cos(f) * cos(a), y - r * cos(f) * sin(a), z + r * sin(f));
            const inward = centre.clone().sub(base).normalize();
            inward.z += 0.68 * sin(f);
            inward.x += 0.42 * (random() - 0.5);
            const h = (0.29 + 0.93 * random()) * (0.86 + 0.21 * sin(3 * a));
            teeth.add(j % 3 ? 0xbeb6ff : 0xefb8ef, base.toArray(), [radius, h, radius], facing(inward));
        }
    }
    for (let i = 0; i < 237; i++) {
        const a = i * 2.39996;
        const r = 1.8 + 3.57 * random();
        const radius = 0.08 + random() * 0.29;
        const length = (0.32 + 1.76 * random()) * (1 - 0.51 * sin(a));
        teeth.add(
            i % 3 ? 0xddaaff : 0x7ce8ed,
            [r * cos(a), -0.18, 0.72 * r * sin(a)],
            [radius, length, radius],
            [0.38 * sin(a), a, -0.56 * cos(a)]
        );
        if (i % 6 === 0)
            teeth.add(
                0x94ffed,
                [r * cos(a), -2.43, 0.77 * r * sin(a)],
                [radius * 0.83, length * 1.43, radius * 0.83],
                [PI + 0.39 * sin(a), a, 0.57 * cos(a)]
            );
    }
    group.add(boulders.build(), teeth.build());
    const core = new T.MeshStandardMaterial({
        color: 0x5bc8ff,
        metalness: 0.33,
        roughness: 0.14,
        flatShading: true,
        emissive: 0x20cbf2,
        emissiveIntensity: 0.75,
    });
    const stone = add(heart, new T.IcosahedronGeometry(1, 1), core);
    stone.scale.set(0.94, 1.61, 0.88);
    const chips = batch(glass, facets);
    for (let i = 0; i < 59; i++) {
        const a = i * 2.39996;
        const height = 0.07 + 0.51 * random(),
            r = 0.76 + 0.72 * random();
        chips.add(
            i % 3 ? 0xc6d6ff : 0xffdae3,
            [r * cos(a), (random() - 0.5) * 1.97, r * sin(a)],
            [height * 0.28, height, height * 0.28],
            [i * 0.4, a, i * 0.91]
        );
    }
    ring.add(chips.build());
    const gleams = new T.MeshBasicMaterial({ color: new T.Color(1.78, 1.52, 1.06) });
    for (let i = 0; i < 3; i++) {
        const orbit = add(ring, new T.TorusGeometry(1.51 + 0.19 * i, 0.016 + i * 0.006, 6, 74), gleams);
        orbit.rotation.set(1.07 + 0.64 * i, 0.08, 1.06 * i);
        orbit.castShadow = false;
    }
    const satellites = batch(new T.IcosahedronGeometry(1), gleams);
    for (let i = 0; i < 147; i++) {
        const a = 2.4 * i;
        const r = 1.88 + random() * 0.847;
        const size = 0.009 + 0.036 * random();
        satellites.add(
            0xafffff,
            [r * cos(a), random() * 2.37 - 1.19, r * sin(a)],
            [size, size * 1.8, size],
            [a, 0.4, 0.3]
        );
    }
    ring.add(satellites.build(false));
    return {
        name: "星髓岛",
        group,
        offset: new T.Vector3(4.1, 5.5, 31),
        min: 10.4,
        detail: { name: "晶洞", delta: centre, offset: new T.Vector3(2.2, 1.8, 15.1), min: 11.7 },
        update(time: number) {
            heart.position.copy(centre);
            heart.position.y += 0.234 * sin(time * 1.63);
            heart.rotation.set(0.183 * sin(time), time * 0.35, 0.236);
            core.emissiveIntensity = 0.61 + 0.29 * sin(time * 1.63);
            ring.position.copy(heart.position);
            ring.rotation.set(0.24 + 0.19 * sin(time * 0.53), -time * 0.21, time * 0.29);
        },
    };
}

function eruption(group: T.Group) {
    const random = sequence(865);
    const plumes = new T.Group();
    group.add(plumes);
    // Billboards represent only the turbulent vapour between the solid embers.
    const clock = new T.Uniform(0);
    const smoke = new T.InstancedMesh(
        new T.PlaneGeometry(1, 1),
        new T.ShaderMaterial({
            uniforms: { clock },
            transparent: true,
            depthWrite: false,
            vertexShader: `
        uniform float clock;
        varying vec2 point;
        varying float age;
        varying float seed;
        void main(){
            seed=float(gl_InstanceID)*2.39996;
            age=fract(clock*.163+float(gl_InstanceID)*.618);
            float r=.176+age*1.27;
            vec3 drift=vec3(r*cos(seed)-age*age*2.56,3.61+age*4.31,r*sin(seed)-.34);
            vec4 p=modelViewMatrix*vec4(drift,1.);
            p.xy+=position.xy*(1.09+3.26*age);
            point=uv*2.-1.;
            gl_Position=projectionMatrix*p;
        }`,
            fragmentShader: `
        uniform float clock;
        varying vec2 point;
        varying float age;
        varying float seed;
        float noise(vec2 p){
            vec2 i=floor(p);
            vec2 t=fract(p);
            t=t*t*(3.-2.*t);
            vec4 cell=dot(i,vec2(1.,57.))+vec4(0.,1.,57.,58.);
            vec4 h=fract(sin(cell)*43758.5453);
            return mix(mix(h.x,h.y,t.x),mix(h.z,h.w,t.x),t.y);
        }
        void main(){
            vec2 p=point*3.8+seed+vec2(.0,-clock*.43);
            float grit=.49*noise(p)+.33*noise(2.37*p)+.18*noise(5.79*p);
            float density=1.-smoothstep(.19,.99,length(point)+.62*(grit-.5));
            vec3 soot=mix(vec3(.069,.048,.071),vec3(.42,.336,.355),grit);
            vec3 color=mix(vec3(1.26,.18,.028),soot,smoothstep(.0,.31,age));
            gl_FragColor=vec4(color,density*(.33+.23*grit)*sin(3.14159*age));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
        }`,
        }),
        61
    );
    smoke.frustumCulled = false;
    smoke.raycast = () => {
        // The camera-facing vapour fills transparent corners outside the plume.
    };
    plumes.add(smoke);
    const hot = new T.MeshBasicMaterial({ color: new T.Color(2.9, 0.682, 0.117) });
    const sparks = new T.InstancedMesh(new T.IcosahedronGeometry(1), hot, 167);
    sparks.frustumCulled = false;
    plumes.add(sparks);
    const arc = new T.Group();
    group.add(arc);
    const bolt = new T.MeshBasicMaterial({ color: new T.Color(2.63, 3.31, 4.52) });
    function fork(start: T.Vector3, stop: T.Vector3, radius: number) {
        const points: T.Vector3[] = [];
        for (let j = 0; j <= 14; j++) {
            const t = j / 14;
            const p = start.clone().lerp(stop, t);
            p.x += sin(t * PI) * (random() - 0.5) * 1.18;
            p.z += sin(t * PI) * (random() - 0.5) * 0.81;
            points.push(p);
        }
        const curve = new T.CatmullRomCurve3(points, false, "catmullrom", 0.134);
        const spark = add(arc, new T.TubeGeometry(curve, 36, radius, 4), bolt);
        spark.castShadow = false;
    }
    const start = new T.Vector3(-1.84, 6.37, 0.15);
    for (const side of [-1, 1]) fork(start, new T.Vector3(4.92 * side, 0.65, -0.51), 0.031);
    const item = new T.Object3D();
    return (time: number) => {
        clock.value = time;
        for (let i = 0; i < sparks.count; i++) {
            const t = (time * (0.49 + 0.15 * sin(37 * i)) + i * 0.618) % 1;
            const a = i * 2.4;
            const r = t * (1.23 + 2.61 * (0.5 + 0.5 * sin(43 * i)));
            const y = 3.84 + t * (8.07 + 4.87 * sin(41 * i)) - t * t * 14;
            const size = (0.054 + 0.039 * cos(17 * i)) * sin(PI * t);
            item.position.set(r * cos(a), y, r * sin(a));
            item.scale.set(size, size * 1.74, size);
            item.rotation.z = a + t * 5;
            item.updateMatrix();
            sparks.setMatrixAt(i, item.matrix);
        }
        sparks.instanceMatrix.needsUpdate = true;
        const phase = time % 5.73;
        arc.visible = phase < 0.142 || (phase > 0.243 && phase < 0.328);
        arc.rotation.y = Math.floor(time / 5.73) * 2.4;
    };
}

function cinder(surfaces: SceneSurfaces) {
    const group = new T.Group();
    const random = sequence(747);
    const { ledge } = escarpment(group, surfaces, 5.03, 5.62, 0x414460, 0x39374e, 747);
    const basalt = batch(new T.CylinderGeometry(0.84, 0.69, 1, 6, 3), surfaces.pathStone);
    // Keep the lava rivulets anchored to the same displaced cone as the loose rock.
    function flank(a: number, t: number) {
        const relief = sin(11 * a) * 0.093 + 0.11 * cos(6 * a) + 0.074 * sin(19 * a - 3 * t);
        const r = 1.06 + 3.94 * t ** 1.56 + relief * (0.64 + t);
        const h = 3.62 * (1 - t) ** 1.29 + 0.73 * relief + 0.083 * sin(21 * t + a * 3);
        return new T.Vector3(r * cos(a), h, r * 0.82 * sin(a));
    }
    const slope = surface(102, 28, (u, t) => {
        const p = flank(u * tau, t);
        const color = new T.Color(0x4b3034).multiplyScalar(0.63 + 0.56 * random() + 0.34 * cos(29 * u * tau));
        color.lerp(new T.Color(0xf36425), Math.max(0, 1 - t * 12));
        return [p, color];
    });
    const uv = slope.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 11, uv.getY(i) * 3);
    add(group, slope, surfaces.cliff);
    for (let i = 0; i < 249; i++) {
        const a = i * 2.4;
        const p = flank(a, 0.33 + 0.66 * random());
        const r = 0.1 + 0.32 * random();
        const h = r * (1.97 + 2.03 * random());
        basalt.add(
            i % 3 ? 0x514551 : 0x60453a,
            [p.x, p.y + h * 0.14 - 0.28, p.z],
            [r, h, r],
            [0.19 * sin(a), a, -0.31 * cos(a)]
        );
    }
    group.add(basalt.build());
    const molten = new T.MeshStandardMaterial({
        color: 0x6b2813,
        emissive: 0xfb6104,
        emissiveIntensity: 0.21,
        roughness: 0.48,
    });
    const heat = new T.Uniform(0);
    molten.onBeforeCompile = (shader) => {
        shader.uniforms["heat"] = heat;
        shader.vertexShader =
            "varying vec2 surfaceUV;\n" +
            shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nsurfaceUV=uv;");
        shader.fragmentShader =
            "varying vec2 surfaceUV; uniform float heat;\n" +
            shader.fragmentShader.replace(
                "#include <emissivemap_fragment>",
                `
            #include <emissivemap_fragment>
            vec2 travel=surfaceUV*vec2(11.,6.)-vec2(heat*1.85,.0);
            float veins=sin(travel.x*1.3+sin(travel.y*2.+heat))*.43;
            veins+=.51*cos(travel.y*3.7+travel.x*1.67)+.23*sin(travel.x*7.4+travel.y*4.56);
            vec3 hot=mix(vec3(.39,.024,.001),vec3(2.51,.593,.045),smoothstep(-.57,.91,veins));
            totalEmissiveRadiance+=hot;
        `
            );
    };
    const crater = surface(52, 13, (u, v) => {
        const p = flank(u * tau, 0);
        p.x *= 1.04 * v;
        p.z *= 1.04 * v;
        p.y = 3.496 + 0.12 * sin(v * 11 + u * tau * 3) * v + 0.026 * random();
        return [p, new T.Color(0xffbd17)];
    });
    add(group, crater, molten);
    const lava = batch(new T.IcosahedronGeometry(1), molten);
    for (let i = 0; i < 9; i++) {
        const a = (i * tau) / 9;
        const pts: Point[] = [];
        for (let j = 0; j <= 27; j++) {
            const t = j / 27;
            const p = flank(a + 0.074 * sin(t * 9 + a) + 0.043 * cos(t * 21 - a), t);
            p.y += 0.041;
            pts.push(p.toArray());
            const r = 0.073 + 0.084 * random();
            lava.add(0xff7014, p.toArray(), [r, r * 0.46, r * 1.4], [a, t, 0.4]);
        }
        if (i % 2 === 0) {
            const beta = a + 0.074 * sin(9 + a) + 0.043 * cos(21 - a);
            for (let j = 0; j <= 23; j++) {
                const t = j / 23;
                const angle = beta + t * 0.12 * sin(a * 2.1 + 7 * t);
                const p = ledge(angle, t * (0.65 + 0.17 * cos(7 * a)));
                const gain = 1.022 - 0.24 * t ** 6;
                pts.push([p.x * gain, p.y, p.z * gain]);
            }
        }
        path(group, pts, 0.048 + 0.052 * random(), molten);
    }
    group.add(lava.build(false));
    const sparks = eruption(group);
    return {
        name: "燃烬岛",
        group,
        offset: new T.Vector3(7.2, 8.4, 27.2),
        min: 10,
        detail: { name: "熔火口", delta: new T.Vector3(0, 2.78, 0), offset: new T.Vector3(5.8, 7.6, 13.4), min: 11 },
        update(time: number) {
            heat.value = time;
            sparks(time);
        },
    };
}

export function createWest(surfaces: SceneSurfaces) {
    return [starBloom(surfaces), geode(surfaces), cinder(surfaces)] as const;
}
