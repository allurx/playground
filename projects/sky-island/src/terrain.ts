/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import {
    BufferGeometry,
    Color,
    DoubleSide,
    Float32BufferAttribute,
    Group,
    IcosahedronGeometry,
    InstancedMesh,
    Mesh,
    MeshLambertMaterial,
    Object3D,
    PlaneGeometry,
    ShaderMaterial,
    Uniform,
    Vector3,
} from "three";
import type { SceneSurfaces } from "./surfaces.ts";

const tau = 2 * Math.PI;
const riverHeading = Math.PI / 6;
const pond = { x: 0.1, z: 2.61, radiusX: 0.95, radiusZ: 0.73 };

// Share the contours between rock strata and keep the lip of the pool level.
function createCliff(surfaces: SceneSurfaces) {
    const positions: number[] = [];
    const colors: number[] = [];
    const uv: number[] = [];
    const sides = 64;
    const shade = new Color();

    function face(a: Vector3, b: Vector3, c: Vector3, color: number, gain: number) {
        for (const point of [a, b, c]) {
            const mottling = Math.sin(3.4 * point.x + point.z) * Math.cos(4.7 * point.z - point.y);
            shade.setHex(color).multiplyScalar(gain + 0.14 * mottling);
            positions.push(point.x, point.y, point.z);
            uv.push((point.x + point.y * 0.7) * 0.55, (point.z + point.y * 2) * 0.55);
            colors.push(shade.r, shade.g, shade.b);
        }
    }

    let above: (angle: number) => Vector3 = () => new Vector3();
    function layer(radius: number, y: number, roughness: number, color: number) {
        function below(angle: number) {
            if (radius === 0) return new Vector3(0, y, 0);
            const ledge = Math.cos(5 * angle + y) + 0.45 * Math.sin(19 * angle + 2 * y);
            const slope = 0.72 * Math.sin(7 * angle + y) + 0.45 * Math.cos(23 * angle);
            const r = radius + roughness * ledge + 0.075 * Math.sin(11 * angle);
            return new Vector3(r * Math.sin(angle), y + roughness * slope, r * Math.cos(angle));
        }

        let top = above(0);
        let bottom = below(0);
        for (let i = 0; i < sides; i++) {
            const angle = (tau * ((i + 1) % sides)) / sides;
            const nextTop = above(angle);
            const nextBottom = below(angle);
            const tint = y === 0 ? 1 : 0.93 + 0.09 * Math.cos(17 * i + y);
            if (radius !== 0) face(top, bottom, nextBottom, color, tint);
            if (top.lengthSq() > 0) face(top, nextBottom, nextTop, color, tint);
            top = nextTop;
            bottom = nextBottom;
        }
        above = below;
    }

    for (const radius of [1.2, 1.95, 2.56, 2.94, 3.31]) layer(radius, 0, 0, 0x8cb557);
    layer(3.38, -0.085, 0.046, 0x88b649);
    layer(3.36, -0.22, 0.105, 0x669641);
    layer(3.27, -0.31, 0.134, 0x526f37);
    const grassVertices = positions.length / 3;
    layer(3.19, -0.38, 0.135, 0x644a35);
    layer(3.03, -0.59, 0.155, 0x987050);
    layer(2.91, -0.72, 0.155, 0x6e5040);
    layer(2.8, -0.81, 0.17, 0x544139);
    layer(2.86, -0.89, 0.18, 0xa78b6e);
    layer(2.61, -1.06, 0.22, 0x927665);
    layer(2.47, -1.21, 0.24, 0x675150);
    layer(2.3, -1.29, 0.25, 0x86716c);
    layer(1.98, -1.6, 0.29, 0x73636b);
    layer(1.61, -1.95, 0.31, 0x635765);
    layer(1.08, -2.33, 0.24, 0x50475c);
    layer(0.66, -2.76, 0.16, 0x514457);
    layer(0, -3.13, 0, 0x484563);

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    geometry.addGroup(0, grassVertices, 0);
    geometry.addGroup(grassVertices, positions.length / 3 - grassVertices, 1);
    const cliff = new Mesh(geometry, [surfaces.meadow, surfaces.cliff]);
    cliff.receiveShadow = true;
    return cliff;
}

// Fold heart-shaped ivy leaves along their midribs and turn the tips down.
function createIvy() {
    const positions: number[] = [];
    const colors: number[] = [];
    function vertex(p: Vector3, light: number) {
        positions.push(p.x, p.y, p.z);
        colors.push(light * 0.94, light, light * 0.72);
    }
    for (let i = 0; i < 7; i++) {
        const angle = 2.4 * i;
        const root = new Vector3(0, 0.42, 0);
        const tip = new Vector3(0.91 * Math.sin(angle), -0.72 + 0.38 * Math.sin(3 * i), 0.86 * Math.cos(angle));
        const fold = root.clone().lerp(tip, 0.44);
        fold.y += 0.12;
        const width = new Vector3(Math.cos(angle), 0, -Math.sin(angle));
        for (const side of [-1, 1]) {
            const edge = root
                .clone()
                .lerp(tip, 0.31)
                .addScaledVector(width, 0.41 * side);
            const lobe = root
                .clone()
                .lerp(tip, 0.095)
                .addScaledVector(width, 0.23 * side);
            lobe.y += 0.16;
            vertex(root, 0.5);
            vertex(lobe, 1.28);
            vertex(edge, 0.86);
            vertex(root, 0.5);
            vertex(edge, 0.86);
            vertex(fold, 1.21);
            vertex(fold, 1.21);
            vertex(edge, 0.86);
            vertex(tip, 0.64);
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    return geometry;
}

function createOutcrops(surfaces: SceneSurfaces) {
    // Flatten the top and bottom of each ledge and stagger the corners.
    const slab = new IcosahedronGeometry(1, 1);
    const vertices = slab.getAttribute("position");
    const colors: number[] = [];
    for (let i = 0; i < vertices.count; i++) {
        const x = vertices.getX(i);
        const y = vertices.getY(i);
        const z = vertices.getZ(i);
        const edge = 1 + 0.14 * Math.sin(x * 5 + z * 7);
        vertices.setXYZ(i, x * edge, Math.min(0.59, Math.max(-0.62, y)) + x * 0.1, z * edge + 0.15 * y);

        // Moss grows on top while the underside catches a little cool skylight.
        const moss = Math.max(0, y - 0.25 + 0.19 * Math.cos(6 * x + 11 * z));
        const light = 0.87 + 0.47 * y;
        colors.push(light - 0.49 * moss, light + 0.12 * moss, 0.91 - 0.36 * moss + 0.24 * y);
    }
    slab.setAttribute("color", new Float32BufferAttribute(colors, 3));
    slab.computeVertexNormals();

    const clusters = 38;
    const shore = [0.82, 1.16, 1.85, 2.13, 2.69, 3.21, 3.5, 3.97, 4.72, 5.06, 5.4];
    const rocks = new InstancedMesh(slab, surfaces.cliff, clusters * 5 + shore.length * 2);
    const vines = new InstancedMesh(
        createIvy(),
        new MeshLambertMaterial({ side: DoubleSide, vertexColors: true }),
        clusters * 15
    );
    rocks.count = vines.count = 0;
    const stone = new Object3D();
    const color = new Color();

    function place(batch: InstancedMesh, tint: number) {
        stone.updateMatrix();
        batch.setMatrixAt(batch.count, stone.matrix);
        batch.setColorAt(batch.count++, color.setHex(tint));
    }

    for (let i = 0; i < clusters; i++) {
        const angle = (i / clusters) * tau + 0.068 * Math.sin(i * 7);
        if (angle > 0.25 && angle < 0.82) continue;

        const size = 0.43 + 0.18 * Math.cos(i * 23);
        const x = Math.sin(angle);
        const z = Math.cos(angle);
        const height = -0.78 + 0.1 * Math.sin(i * 2.7);
        stone.position.set(x * 2.82, height, z * 2.82);
        stone.scale.set(size * 1.27, size, size * 0.88);
        stone.rotation.set(-0.32, angle, 0.18 * Math.sin(i * 2), "YXZ");
        place(rocks, i % 2 ? 0xac8866 : 0x947863);

        stone.position.set(x * 3.08, height + 0.29, z * 3.08);
        stone.scale.set(size * 0.87, 0.11, size * 0.6);
        place(rocks, i % 3 ? 0x917556 : 0x706350);

        if (i % 3 !== 0) {
            stone.position.set(x * 2.14, height - 0.5, z * 2.14);
            stone.scale.set(0.53, size * 1.26, 0.54);
            stone.rotation.set(-0.49, angle - 0.14, 0.21 * Math.cos(i * 7), "YXZ");
            place(rocks, i % 2 ? 0x826a65 : 0x70606e);

            stone.position.set(x * 2.6 + z * 0.22, height - 0.29, z * 2.6 - x * 0.22);
            stone.scale.set(size * 0.53, 0.12, 0.3);
            place(rocks, i % 2 ? 0x9b846d : 0x8b7064);
        }

        // Taper the hanging rock columns towards the foot of the island.
        if (i % 2 === 0) {
            const reach = 0.5 + 0.5 * Math.sin(i * 5);
            const radius = 1.7 - 0.69 * reach;
            stone.position.set(x * radius, -1.8 - 0.46 * reach, z * radius);
            stone.scale.set(0.37, 0.59 + size * 0.77, 0.41);
            stone.rotation.set(-0.57, angle, 0.23 * Math.sin(i * 4), "YXZ");
            place(rocks, i % 4 ? 0x766174 : 0x907471);
        }

        // Let each strand of ivy narrow as it hangs from the rock face.
        const length = 2 + Math.floor(13.5 * (0.5 + 0.5 * Math.sin(23.74 * i + 0.74)) ** 1.6);
        for (let j = 0; j < length; j++) {
            const r = 3.42 + 0.06 * Math.sin(11 * angle) - 0.11 * Math.exp(-j);
            const span = 0.21 - 0.009 * j;
            const sway = 0.065 * Math.sin(i + 0.76 * j) + 0.014 * j * Math.cos(i);
            stone.position.set(x * r + z * sway, -0.012 - j * 0.106, z * r - x * sway);
            stone.scale.set(span, span * 1.15, span * 0.85);
            stone.rotation.set(-0.34, angle + j * 2.4, 0.18 * Math.cos(j), "YXZ");
            place(vines, j % 3 ? 0x498446 : 0x91b642);
        }
    }

    // Keep the spillway clear between the pebbles on the bank.
    const up = new Vector3(0, 1, 0);
    for (const angle of shore) {
        const x = pond.x + pond.radiusX * Math.sin(angle);
        const z = pond.z + pond.radiusZ * Math.cos(angle);
        const size = 0.15 + 0.055 * Math.cos(angle * 7);
        stone.position.set(x, 0.04, z).applyAxisAngle(up, riverHeading);
        stone.rotation.set(0.14, angle, 0.22);
        stone.scale.set(size, size * 0.77, size * 0.88);
        place(rocks, Math.sin(angle * 8) > 0 ? 0x9c9990 : 0xc1b195);

        stone.position.x -= size * Math.cos(angle + riverHeading);
        stone.position.z += size * Math.sin(angle + riverHeading);
        stone.scale.multiplyScalar(0.52);
        place(rocks, 0xe6d1aa);
    }
    rocks.receiveShadow = vines.receiveShadow = true;
    rocks.castShadow = vines.castShadow = true;
    return [rocks, vines];
}

const waterNoise = `
    uniform float time;

    float seed(vec2 cell) {
        vec2 q = fract(cell * vec2(0.1175, 0.1833));
        return fract((q.x + 5.34) * (q.y + 9.71) * (q.x + q.y + 0.31));
    }

    float ripple(vec2 point) {
        vec2 cell = floor(point);
        vec2 w = smoothstep(vec2(0.0), vec2(1.0), fract(point));
        float a = mix(seed(cell), seed(cell + vec2(1.0, 0.0)), w.x);
        float b = mix(seed(cell + vec2(0.0, 1.0)), seed(cell + vec2(1.0)), w.x);
        return mix(a, b, w.y);
    }
`;

export function createPond(time: Uniform<number>, plunge = false) {
    const material = new MeshLambertMaterial();
    // Receive shadows on the pond while shading the bottom and the sky reflection separately.
    material.onBeforeCompile = (shader) => {
        shader.uniforms["time"] = time;
        shader.uniforms["plunge"] = new Uniform(plunge);
        const varyings = "varying vec2 poolUV; varying vec3 eye;\n";
        shader.vertexShader =
            varyings +
            shader.vertexShader.replace(
                "#include <begin_vertex>",
                `
            #include <begin_vertex>
            poolUV = position.xz;
            vec3 viewRay = normalize(-(modelViewMatrix * vec4(position, 1.)).xyz);
            eye = vec3(dot(viewRay, normalize(modelViewMatrix[0].xyz)),
                       dot(viewRay, normalize(modelViewMatrix[1].xyz)),
                       dot(viewRay, normalize(modelViewMatrix[2].xyz)));
        `
            );
        shader.fragmentShader =
            varyings +
            "uniform bool plunge;\n" +
            waterNoise +
            shader.fragmentShader.replace(
                "#include <emissivemap_fragment>",
                `
            vec2 p = poolUV * vec2(${pond.radiusX}, ${pond.radiusZ}) * (plunge ? 2.2 : 1.);
            vec2 drift = vec2(.19, .52) * time;
            float waves = ripple(p * vec2(5., 13.) - drift);
            float ripples = ripple(p * vec2(12., 36.) + drift * 1.4 + waves);
            float shore = smoothstep(.53, 1., length(poolUV) + .08 * (waves - .5));
            vec3 bottom = mix(vec3(.003,.135,.21), vec3(.117,.44,.281), shore);
            diffuseColor.rgb = bottom * (.75 + .38 * waves + .19 * ripples);

            // Reflect the lower window of the mill in the rippled surface.
            vec3 slope = normalize(vec3(.27 * (waves - .5), 1., .37 * (ripples - .5)));
            vec3 ray = reflect(-eye, slope);
            vec3 windowCenter = vec3(.51,.68,-1.78);
            vec2 windowUV = vec2(p.x, 0.) - windowCenter.xy + ray.xy * ((p.y - windowCenter.z) / max(.1, -ray.z));
            vec2 pane = abs(windowUV) / vec2(.16,.23);
            float glass = (1. - smoothstep(.56, 1.18, max(pane.x, pane.y))) * smoothstep(.2, .6, -ray.z);
            float capillary = ripple(p * vec2(23.,69.) + drift * 2.2 + waves);
            float glint = smoothstep(.62,.86, ripples * .64 + waves * .19 + capillary * .17);
            float fresnel = pow(1. - clamp(dot(eye, slope), 0., 1.), 5.);
            vec3 sky = vec3(.55,.79,.96);
            totalEmissiveRadiance = sky * (.55 * fresnel + .64 * glint + .018);
            if (!plunge) totalEmissiveRadiance += glass * vec3(.08,.14,.15);
            if (plunge) {
                vec2 splash = poolUV * vec2(1.,.72) + vec2(.08,.24);
                float d = length(splash) + .08 * (waves - .5);
                float rings = .5 + .5 * sin(62.*d - 5.4*time + ripples);
                float foam = (1. - smoothstep(.19,.62,d)) * (.23+.33*rings+.72*capillary);
                totalEmissiveRadiance += foam * vec3(.52,.76,.92);
            }
        `
            );
    };
    const pool = new Mesh(new IcosahedronGeometry(1, 3), material);
    pool.position.set(pond.x, 0.014, pond.z);
    pool.scale.set(pond.radiusX, 0.02, pond.radiusZ);
    pool.receiveShadow = true;
    return pool;
}

export function createStream(time: Uniform<number>) {
    // Map the vertical coordinate to flight time for a parabolic fall and accelerating foam.
    const sheet = new PlaneGeometry(1, 1, 32, 42);
    const points = sheet.getAttribute("position");
    const uv = sheet.getAttribute("uv");
    for (let i = 0; i < points.count; i++) {
        const x = uv.getX(i) - 0.5;
        const t = 0.81 - 1.01 * uv.getY(i);
        const fall = Math.max(0, t);
        const width = 1.08 - 0.51 * fall + 1.43 * fall ** 2;
        const speed = 0.79 + 0.14 * Math.cos(x * 14) + 0.08 * Math.sin(x * 28);
        const z = 3.37 + (t < 0 ? 2.6 : speed) * t;
        points.setXYZ(i, x * width, 0.033 - 3.55 * fall * fall, z);
        uv.setY(i, t);
    }

    const water = new ShaderMaterial({
        uniforms: { time },
        transparent: true,
        side: DoubleSide,
        // Write depth so the occlusion pass sees water instead of the rock behind it.
        depthWrite: true,
        forceSinglePass: true,
        vertexShader: `
            uniform float time;
            varying vec2 flow;
            void main() {
                flow = uv;
                vec3 p = position;
                float wave = 17.0 * (uv.y - time * 0.74) + 9.0 * uv.x;
                p.x += 0.04 * max(uv.y, 0.0) * sin(wave);
                p.z += 0.025 * cos(wave + 19.0 * uv.x);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
            }`,
        fragmentShader: `
            ${waterNoise}
            varying vec2 flow;

            void main() {
                float t = max(flow.y, 0.0);
                float travel = flow.y - 0.74 * time;
                float swell = ripple(vec2(6.0 * flow.x, 7.0 * travel));
                float across = flow.x + (0.028 + .041 * t) * (swell - 0.5);
                float threads = ripple(vec2(33. * across, 8. * travel));
                float bubbles = ripple(vec2(67. * across, 54. * travel));
                float plume = ripple(vec2(13. * across, 2. * travel));
                float lip = 1. - smoothstep(.03, .16, abs(flow.y - .025));
                float flecks = ripple(vec2(101.*across, 134.*travel));
                float foam = smoothstep(.36, .81, .36 * threads + .26 * plume + .22 * bubbles + .16 * flecks + .17 * lip + .17*t);
                vec3 deep = mix(vec3(.004,.14,.29), vec3(.046,.56,.65), swell);
                vec3 water = mix(deep, vec3(.86,.98,1.), foam);
                water += vec3(.95) * smoothstep(.74,.96, .45 * threads + .55 * bubbles);

                float margin = 1. - abs(2. * flow.x - 1.) + (plume - .5) * (.22 + .72 * t);
                float edge = smoothstep(.0, .118 + .29 * t, margin);
                // Let the water break into fine spray above the clouds.
                float fade = 1. - smoothstep(.57, .787, t + .087 * (.54 - threads));
                float alpha = edge * fade * smoothstep(-.19, .01, flow.y + (swell - .5) * .075);
                if (alpha < .015) discard;
                gl_FragColor = vec4(water, alpha);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    });
    return new Mesh(sheet, water);
}

export function createSpray(time: Uniform<number>) {
    const mist = new Mesh(
        new PlaneGeometry(1.62, 0.79),
        new ShaderMaterial({
            uniforms: { time },
            transparent: true,
            depthWrite: false,
            vertexShader: `
            varying vec2 offset;
            void main() {
                offset = uv * 2. - 1.;
                vec4 center = modelViewMatrix * vec4(0.,0.,0.,1.);
                gl_Position = projectionMatrix * (center + vec4(position.xy * length(modelViewMatrix[1].xyz), 0., 0.));
            }`,
            fragmentShader: `
            ${waterNoise}
            varying vec2 offset;
            void main() {
                vec2 uv = offset * vec2(3.3, 2.2) + vec2(-time * .43, time * 1.22);
                float billow = ripple(uv) + .43 * ripple(uv * 2.4) + .21 * ripple(uv * 5.1);
                float fade = 1. - smoothstep(.24, 1., length(offset) + .22 * (.8 - billow));
                vec3 color = vec3(.81,.97,1.);
                gl_FragColor = vec4(color, .79 * fade * smoothstep(.26, 1.24, billow));
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
        })
    );
    mist.position.set(0, -1.33, 4.24);
    mist.renderOrder = 1;
    return mist;
}

function createWaterfall() {
    const group = new Group();
    const clock = new Uniform(0);
    group.rotation.y = riverHeading;
    group.add(createPond(clock), createStream(clock), createSpray(clock));

    const drops = new InstancedMesh(
        new IcosahedronGeometry(1),
        new MeshLambertMaterial({ color: 0xd4ffff, emissive: 0x466d88 }),
        58
    );
    const drop = new Object3D();
    drops.frustumCulled = false;
    group.add(drops);

    function update(time: number) {
        clock.value = time;
        for (let i = 0; i < drops.count; i++) {
            const variation = Math.sin(i * 13);
            const x = Math.sin(i * 17) * 0.46;
            const fall = i < 34;
            const t = (time * ((fall ? 0.97 : 1.76) + 0.25 * variation) + i * 0.618) % 1;
            const arc = Math.sin(t * Math.PI);
            const radius = (0.016 + 0.007 * Math.cos(i * 8)) * arc;
            if (fall) {
                drop.position.set(
                    x * (1 + 0.62 * t),
                    0.06 + 0.13 * t - 2.05 * t * t,
                    3.42 + (0.81 + 0.27 * variation) * t
                );
                drop.scale.set(radius, radius * (1 + 1.7 * t), radius);
            } else {
                drop.position.set(
                    x * (1 + 0.2 * t),
                    0.033 + (0.08 + 0.055 * variation) * arc,
                    3.15 + 0.31 * t + 0.13 * variation
                );
                drop.scale.setScalar(radius * 1.28);
            }
            drop.updateMatrix();
            drops.setMatrixAt(i, drop.matrix);
        }
        drops.instanceMatrix.needsUpdate = true;
    }
    return { group, update };
}

export function createTerrain(surfaces: SceneSurfaces) {
    const group = new Group();
    const river = createWaterfall();
    group.add(createCliff(surfaces), ...createOutcrops(surfaces), river.group);
    return { group, waterfall: river.group, update: river.update };
}
