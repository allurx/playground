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
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    PlaneGeometry,
    ShaderMaterial,
    SphereGeometry,
} from "three";

type Point = [number, number, number];
type Station = [x: number, centerY: number, centerZ: number, halfWidth: number, halfHeight: number];

const alloy = 0xe6ecf7,
    porcelain = 0xfff9ea,
    gunmetal = 0x32405d,
    dark = 0x101932,
    silver = 0x859aba;
const ember = 0xff5719,
    gold = 0xffab27,
    ion = 0x3eeaff;

// Join bevelled cross sections along the nose axis. Separate the emissive strips from the painted hull.
function plates() {
    const points: number[] = [];
    const colors: number[] = [];
    const tint = new Color();
    function triangle(color: number, a: Point, b: Point, c: Point) {
        points.push(...a, ...b, ...c);
        tint.setHex(color);
        for (let i = 0; i < 3; i++) colors.push(tint.r, tint.g, tint.b);
    }
    function quad(color: number, a: Point, b: Point, c: Point, d: Point) {
        triangle(color, a, b, c);
        triangle(color, a, c, d);
    }
    function loft(color: number, stations: Station[]) {
        const bevel = [
            [-0.6, 1],
            [0.6, 1],
            [1, 0.38],
            [1, -0.45],
            [0.62, -1],
            [-0.62, -1],
            [-1, -0.45],
            [-1, 0.38],
        ] as const;
        let prev: Point[] = [];
        for (const [i, [x, y, z, w, h]] of stations.entries()) {
            const ring = bevel.map(([u, v]): Point => [x, y + h * v, z + w * u]);
            ring.forEach((p, j) => {
                const k = (j + 1) % ring.length;
                const a = prev[j],
                    b = prev[k],
                    q = ring[k];
                if (!q) return;
                if (a && b) quad(color, a, b, q, p);
                else triangle(color, [x, y, z], q, p);
                if (i === stations.length - 1) triangle(color, [x, y, z], p, q);
            });
            prev = ring;
        }
    }
    function build() {
        const geo = new BufferGeometry();
        geo.setAttribute("position", new Float32BufferAttribute(points, 3));
        geo.setAttribute("color", new Float32BufferAttribute(colors, 3));
        geo.computeVertexNormals();
        return geo;
    }
    return { loft, quad, triangle, build };
}

function cockpit() {
    const glass = new SphereGeometry(1, 32, 16);
    const p = glass.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
        const u = p.getX(i);
        p.setXYZ(i, 0.58 + 0.871 * u, 0.257 - 0.105 * u + 0.363 * p.getY(i), 0.317 * p.getZ(i) * (1 - 0.28 * u));
    }
    glass.computeVertexNormals();
    return new Mesh(
        glass,
        new ShaderMaterial({
            vertexShader: `
            varying vec3 facing;
            void main(){
                facing=normalMatrix*normal;
                gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }`,
            fragmentShader: `
            varying vec3 facing;
            void main(){
                vec3 n=normalize(facing);
                vec3 r=reflect(vec3(0.,0.,-1.),n);
                float horizon=exp(-abs(r.y-.36)*12.);
                float sun=pow(max(0.,dot(n,normalize(vec3(-.28,.48,.91)))),58.);
                vec3 glass=mix(vec3(.002,.014,.067),vec3(.0,.59,1.),smoothstep(.14,.78,n.y));
                glass+=vec3(.41,.93,1.28)*(horizon*.66+pow(1.-max(n.z,0.),3.));
                gl_FragColor=vec4(glass+sun*1.8,1.);
                #include <colorspace_fragment>
            }`,
        })
    );
}

export function createShip() {
    const hull = plates(),
        light = plates();
    // Deep keel, tapering forward fuselage and inset glass sill.
    hull.loft(dark, [
        [-1.58, 0.021, 0, 0.34, 0.18],
        [-0.49, 0, 0, 0.67, 0.35],
        [0.39, 0, 0, 0.57, 0.32],
        [1.91, -0.02, 0, 0.225, 0.15],
        [2.8, -0.038, 0, 0.021, 0.023],
    ]);
    hull.loft(alloy, [
        [-1.43, 0.138, 0, 0.27, 0.155],
        [-0.51, 0.159, 0, 0.54, 0.24],
        [0.58, 0.105, 0, 0.54, 0.222],
        [1.44, 0.08, 0, 0.365, 0.177],
        [2.57, 0.016, 0, 0.105, 0.071],
        [2.8, -0.013, 0, 0.023, 0.018],
    ]);
    hull.loft(gunmetal, [
        [-1.46, 0.298, 0, 0.19, 0.071],
        [-0.42, 0.372, 0, 0.305, 0.087],
        [0.47, 0.31, 0, 0.38, 0.081],
        [1.6, 0.185, 0, 0.117, 0.085],
    ]);
    hull.loft(ember, [
        [1.46, 0.235, 0, 0.126, 0.047],
        [2.62, 0.065, 0, 0.045, 0.029],
        [2.774, 0.02, 0, 0.015, 0.007],
    ]);
    hull.loft(ember, [
        [-1.55, 0.27, 0, 0.034, 0.031],
        [-0.93, 0.391, 0, 0.189, 0.106],
        [-0.37, 0.402, 0, 0.112, 0.066],
    ]);
    for (const side of [-1, 1]) {
        const wing = (x: number, y: number, z: number): Point => [x, y, side * z];
        // The outer wing breaks upward beyond the engine. Its long spar ends in a light blade.
        hull.quad(
            gunmetal,
            wing(1.22, 0.032, 0.32),
            wing(-1.936, 0.19, 1.92),
            wing(-1.546, 0.064, 1.155),
            wing(-1.24, -0.09, 0.31)
        );
        hull.quad(
            porcelain,
            wing(0.916, 0.107, 0.48),
            wing(-1.967, 0.234, 1.918),
            wing(-1.444, 0.147, 1.188),
            wing(-0.994, 0.081, 0.574)
        );
        hull.triangle(ember, wing(-0.698, 0.197, 1.29), wing(-1.978, 0.255, 1.936), wing(-1.556, 0.173, 1.29));
        hull.quad(
            dark,
            wing(-0.54, 0.181, 1.097),
            wing(-1.817, 0.239, 1.733),
            wing(-1.492, 0.185, 1.22),
            wing(-0.928, 0.151, 0.998)
        );
        light.quad(
            ion,
            wing(-0.79, 0.213, 1.145),
            wing(-1.793, 0.252, 1.675),
            wing(-1.714, 0.246, 1.571),
            wing(-0.87, 0.208, 1.135)
        );
        hull.loft(silver, [
            [-1.974, 0.209, side * 1.886, 0.052, 0.053],
            [-0.932, 0.148, side * 1.348, 0.064, 0.062],
            [0.91, 0.071, side * 0.447, 0.053, 0.05],
        ]);
        hull.loft(gunmetal, [
            [-2.092, 0.314, side * 1.84, 0.047, 0.112],
            [-1.68, 0.245, side * 1.742, 0.073, 0.085],
            [-1.198, 0.193, side * 1.548, 0.019, 0.028],
        ]);
        light.loft(ion, [
            [-2.108, 0.365, side * 1.86, 0.024, 0.041],
            [-1.64, 0.297, side * 1.756, 0.028, 0.03],
        ]);

        // Splayed stabilisers and reinforced twin engine housings.
        const pod = side * 0.68;
        hull.loft(gunmetal, [
            [-1.78, 0, pod, 0.24, 0.218],
            [-1.24, 0.035, pod, 0.342, 0.296],
            [-0.27, 0.04, pod, 0.31, 0.27],
            [0.72, 0.046, side * 0.564, 0.121, 0.131],
            [1.39, 0.044, side * 0.416, 0.027, 0.045],
        ]);
        hull.loft(alloy, [
            [-1.446, 0.145, pod, 0.278, 0.166],
            [-0.68, 0.188, pod, 0.29, 0.183],
            [0.03, 0.148, pod, 0.23, 0.145],
            [1.593, 0.062, side * 0.346, 0.039, 0.061],
        ]);
        hull.loft(ember, [
            [-1.389, 0.021, pod, 0.326, 0.249],
            [-1.076, 0.06, pod, 0.342, 0.254],
        ]);
        hull.loft(dark, [
            [-0.846, 0.298, pod, 0.138, 0.062],
            [-0.232, 0.283, pod, 0.116, 0.041],
            [0.52, 0.206, side * 0.553, 0.026, 0.03],
        ]);
        for (let i = 0; i < 4; i++) {
            const x = -0.846 + i * 0.132;
            hull.loft(silver, [
                [x, 0.365 - i * 0.007, pod, 0.128, 0.022],
                [x + 0.059, 0.363 - i * 0.007, pod, 0.123, 0.013],
            ]);
        }
        light.loft(ion, [
            [-1.31, 0.032, side * 1.018, 0.027, 0.034],
            [-0.49, 0.06, side * 0.986, 0.03, 0.04],
            [0.39, 0.05, side * 0.785, 0.01, 0.025],
        ]);
        hull.loft(gunmetal, [
            [-1.76, 0.56, side * 0.901, 0.041, 0.344],
            [-1.245, 0.489, side * 0.814, 0.063, 0.269],
            [-0.401, 0.28, side * 0.652, 0.072, 0.052],
        ]);
        hull.triangle(gold, wing(-1.88, 0.979, 0.999), wing(-1.16, 0.748, 0.884), wing(-0.819, 0.509, 0.787));
        hull.quad(
            alloy,
            wing(-1.86, 0.949, 0.977),
            wing(-1.03, 0.627, 0.858),
            wing(-0.555, 0.335, 0.769),
            wing(-1.43, 0.274, 0.858)
        );
        light.quad(
            ion,
            wing(-1.747, 0.786, 0.975),
            wing(-1.304, 0.603, 0.904),
            wing(-1.267, 0.521, 0.896),
            wing(-1.693, 0.687, 0.954)
        );
        hull.loft(dark, [
            [-1.824, 0, pod, 0.224, 0.202],
            [-1.56, 0, pod, 0.264, 0.24],
        ]);
        hull.loft(silver, [
            [-1.844, 0, pod, 0.239, 0.217],
            [-1.774, 0, pod, 0.232, 0.213],
        ]);
        light.loft(ion, [
            [-1.872, 0, pod, 0.18, 0.161],
            [-1.844, 0, pod, 0.19, 0.172],
        ]);
        light.loft(ion, [
            [-1.623, 0, pod, 0.268, 0.245],
            [-1.541, 0, pod, 0.276, 0.248],
        ]);
        hull.loft(silver, [
            [0.431, 0.021, side * 0.524, 0.082, 0.107],
            [1.73, 0.018, side * 0.299, 0.058, 0.072],
            [2.61, -0.02, side * 0.079, 0.018, 0.026],
        ]);
        light.loft(ion, [
            [0.468, 0.077, side * 0.594, 0.035, 0.029],
            [1.76, 0.067, side * 0.329, 0.026, 0.032],
            [2.38, 0.017, side * 0.147, 0.007, 0.011],
        ]);
    }

    const mesh = new Group();
    const fuselage = new Mesh(
        hull.build(),
        new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.32, metalness: 0.28 })
    );
    const emission = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide });
    mesh.add(fuselage, new Mesh(light.build(), emission), cockpit());

    // Crossed sheets keep both exhaust cores visible as the spacecraft rolls.
    const jet = new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true,
        vertexShader: `
            varying vec2 vUv;
            void main(){
                vUv=uv;
                gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }`,
        fragmentShader: `
            varying vec2 vUv;
            void main(){
                float t=vUv.x;
                float d=abs(vUv.y-.5)*2.;
                float core=exp(-d*d*14./(.15+t*t));
                float halo=exp(-d*d*3.3);
                vec3 color=mix(vec3(.22,.04,1.62),vec3(.018,1.32,2.57),smoothstep(.04,.88,t));
                float alpha=smoothstep(.0,.97,t)*(core+.59*halo);
                gl_FragColor=vec4(color+vec3(core*t*1.86),min(1.,alpha));
                #include <colorspace_fragment>
            }`,
    });
    const jets = new Group();
    const plume = new PlaneGeometry(1.19, 0.71).translate(-0.595, 0, 0);
    for (const side of [-1, 1]) {
        for (const angle of [0, Math.PI / 2]) {
            const beam = new Mesh(plume, jet);
            beam.position.z = side * 0.68;
            beam.rotation.x = angle;
            jets.add(beam);
        }
    }
    jets.position.x = -1.841;
    mesh.add(jets);
    function update(time: number) {
        const power = Math.sin(time * 8.3) * 0.09 + Math.sin(time * 15.6) * 0.04;
        jets.scale.x = 1 + power;
        emission.color.setScalar(2.6 + power * 3);
    }
    return { mesh, update };
}
