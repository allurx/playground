/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const { sin, cos, PI } = Math;
type Point = [number, number, number];

function saucer() {
    const parts: THREE.BufferGeometry[] = [];
    const cream = 0xffefd0,
        gold = 0xf3b53a,
        saffron = 0xff8211,
        brass = 0xa05721,
        navy = 0x23436a;
    function paint(shape: THREE.BufferGeometry, color: number) {
        const tint = new THREE.Color(color);
        const colors = new Float32Array(shape.getAttribute("position").count * 3);
        for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
        shape.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        parts.push(shape);
    }
    function shell(profile: [number, number][], color: number) {
        paint(
            new THREE.LatheGeometry(
                profile.map(([r, y]) => new THREE.Vector2(r, y)),
                56
            ),
            color
        );
    }
    function rim(radius: number, y: number, width: number, color: number) {
        paint(new THREE.TorusGeometry(radius, width, 6, 56).rotateX(PI / 2).translate(0, y, 0), color);
    }

    // Concentric fairings and rolled edges give the saucer a continuous silhouette through every turn.
    shell(
        [
            [0, -0.56],
            [0.48, -0.535],
            [0.78, -0.43],
            [1.24, -0.277],
            [1.42, -0.163],
        ],
        navy
    );
    shell(
        [
            [0.71, -0.48],
            [0.94, -0.39],
            [1.24, -0.265],
            [1.395, -0.143],
        ],
        cream
    );
    rim(0.91, -0.392, 0.026, gold);
    shell(
        [
            [1.29, -0.236],
            [1.456, -0.162],
            [1.51, -0.093],
            [1.51, 0.037],
            [1.44, 0.123],
        ],
        saffron
    );
    rim(1.456, -0.155, 0.033, brass);
    rim(1.49, 0.053, 0.029, cream);
    shell(
        [
            [1.44, 0.081],
            [1.423, 0.127],
            [1.264, 0.228],
            [1.08, 0.295],
            [0.81, 0.335],
            [0, 0.33],
        ],
        gold
    );
    shell(
        [
            [1.284, 0.218],
            [1.184, 0.267],
            [0.956, 0.334],
            [0.717, 0.376],
            [0, 0.382],
        ],
        cream
    );
    rim(1.273, 0.22, 0.016, brass);
    rim(0.825, 0.347, 0.063, brass);
    rim(0.827, 0.392, 0.039, gold);
    rim(0.766, 0.459, 0.018, gold);

    const lamps: THREE.BufferGeometry[] = [];
    // Recessed instruments and seats remain visible through the lower part of the glass.
    shell(
        [
            [0.37, 0.36],
            [0.561, 0.44],
            [0.544, 0.576],
            [0.46, 0.613],
            [0.37, 0.47],
        ],
        navy
    );
    rim(0.536, 0.575, 0.016, brass);
    for (const side of [-1, 1]) {
        paint(
            new THREE.SphereGeometry(1, 16, 10).scale(0.149, 0.212, 0.122).translate(side * 0.196, 0.683, -0.096),
            0x173250
        );
        paint(
            new THREE.SphereGeometry(1, 12, 7).scale(0.112, 0.109, 0.085).translate(side * 0.195, 0.759, -0.011),
            0xa96534
        );
    }
    for (let i = 0; i < 10; i++) {
        const angle = i * PI * 0.2;
        paint(new THREE.BoxGeometry(0.209, 0.117, 0.053).translate(0, 0.626, 0.48).rotateY(angle), 0x123654);
        paint(new THREE.BoxGeometry(0.134, 0.069, 0.019).translate(0, 0.641, 0.51).rotateY(angle), 0x44d6f2);
        lamps.push(new THREE.SphereGeometry(0.021, 6, 4).translate(0.108, 0.618, 0.51).rotateY(angle));
    }
    for (let i = 0; i < 18; i++) {
        const angle = (i * PI) / 9;
        const at = (r: number): Point => [sin(angle) * r, -0.045, cos(angle) * r];
        paint(
            new THREE.SphereGeometry(1, 10, 6)
                .scale(0.098, 0.093, 0.036)
                .rotateY(angle)
                .translate(...at(1.497)),
            brass
        );
        lamps.push(
            new THREE.SphereGeometry(1, 10, 6)
                .scale(0.069, 0.067, 0.035)
                .rotateY(angle)
                .translate(...at(1.526))
        );
    }
    const mesh = new THREE.Mesh(
        mergeGeometries(parts),
        new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.18, roughness: 0.29 })
    );
    mesh.add(
        new THREE.Mesh(mergeGeometries(lamps), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.43, 0.38) }))
    );

    // Sky reflections travel over the curved canopy as the observation deck banks.
    const canopy = new THREE.Mesh(
        new THREE.SphereGeometry(0.797, 40, 20, 0, PI * 2, 0, PI / 2).scale(1, 1.055, 1),
        new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            vertexShader: `
                varying vec3 facing;
                void main(){
                    facing=normalMatrix*normal;
                    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
                }
            `,
            fragmentShader: `
                varying vec3 facing;
                void main(){
                    vec3 n=normalize(facing);
                    float rim=1.-max(n.z,0.);
                    float fresnel=.045+.955*pow(rim,5.);
                    vec3 ray=reflect(vec3(0.,0.,-1.),n);
                    vec3 color=mix(vec3(.004,.085,.186),vec3(.018,.54,.77),smoothstep(.23,.96,n.y));
                    color+=vec3(.36,.9,1.32)*rim*rim;
                    float arc=ray.x+.27*ray.y;
                    float band=exp(-590.*pow(abs(arc+.45),2.))+.52*exp(-1300.*pow(abs(arc+.34),2.));
                    band*=smoothstep(.31,.69,ray.y);
                    float sun=pow(max(0.,dot(n,normalize(vec3(-.45,.67,.66)))),130.);
                    float bevel=.59*exp(-33.*abs(ray.y-.28))+.41*exp(-67.*abs(ray.y-.43));
                    color+=vec3(.75,1.23,1.5)*(band+bevel)+vec3(2.1,1.92,1.39)*sun;
                    color+=vec3(1.61,.94,.21)*fresnel*smoothstep(.17,.73,n.x);
                    float alpha=.35+.43*smoothstep(.21,.79,n.y)+.7*fresnel+.6*band+sun;
                    gl_FragColor=vec4(color,min(1.,alpha));
                    #include <colorspace_fragment>
                }
            `,
        })
    );
    canopy.position.y = 0.37;
    const glow = new THREE.Mesh(
        mergeGeometries(
            [0.43, 0.745].map((r) =>
                new THREE.TorusGeometry(r, 0.045, 8, 48).rotateX(PI / 2).translate(0, -0.58 + r * 0.116, 0)
            )
        ),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0.18, 1.82, 2.87) })
    );
    const aura = new THREE.Mesh(
        new THREE.PlaneGeometry(2.74, 1.08),
        new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            vertexShader: `
            varying vec2 p;
            void main(){
                p=uv*2.-1.;
                vec4 center=modelViewMatrix*vec4(0.,0.,0.,1.);
                center.xy+=position.xy;
                gl_Position=projectionMatrix*center;
            }
        `,
            fragmentShader: `
            varying vec2 p;
            void main(){
                float halo=1.-smoothstep(.02,1.,length(p));
                gl_FragColor=vec4(.07,.94,1.24,.68*halo*halo);
                #include <colorspace_fragment>
            }
        `,
        })
    );
    aura.position.y = -0.607;
    mesh.add(canopy, glow);
    const craft = new THREE.Group();
    craft.add(mesh, aura);
    return { craft, mesh };
}

// The contrail is a camera-facing strip on a closed track. Only its moving
// age changes each frame, including when the ship passes the seam.
function contrail(path: THREE.CatmullRomCurve3, phase: THREE.Uniform<number>) {
    const samples = 720;
    const positions = [],
        uv = [],
        index = [];
    const point = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        path.getPoint(u, point);
        path.getTangent(u, tangent);
        const span = 0.41 / Math.max(0.05, Math.hypot(tangent.x, tangent.y));
        for (const side of [-1, 1]) {
            positions.push(point.x - side * tangent.y * span, point.y + side * tangent.x * span, point.z);
            uv.push(u, side);
        }
        const j = i * 2;
        if (i > 0) index.push(j - 2, j - 1, j, j, j - 1, j + 1);
    }
    const track = new THREE.BufferGeometry();
    track.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    track.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    track.setIndex(index);
    const veil = new THREE.ShaderMaterial({
        uniforms: { phase },
        depthWrite: false,
        transparent: true,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        vertexShader: `
            varying vec2 local;
            varying vec2 sky;
            void main(){
                local=uv;
                sky=position.xy;
                gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }
        `,
        fragmentShader: `
            varying vec2 local;
            varying vec2 sky;
            uniform float phase;
            float mist(vec2 p){
                vec2 cell=floor(p),uv=smoothstep(0.,1.,fract(p));
                vec4 dots=dot(cell,vec2(1.,67.))+vec4(0.,1.,67.,68.);
                vec4 n=fract(sin(dots)*28711.23);
                return mix(mix(n.x,n.y,uv.x),mix(n.z,n.w,uv.x),uv.y);
            }
            void main(){
                float age=fract(phase-local.x);
                if(age>.43) discard;
                float plume=smoothstep(.003,.017,age)*(1.-smoothstep(.14,.43,age));
                vec2 wind=vec2(age*4.,age*-2.);
                float cloud=.56*mist(sky*5.1+wind)+.29*mist(sky*13.-wind)+.15*mist(sky*31.);
                float d=abs(local.y+(cloud-.5)*(.23+age*.76));
                float width=.104+.43*age+.102*cloud;
                float body=exp(-d*d/(width*width));
                float halo=exp(-5.*d*d);
                float alpha=plume*(body*(.39+.38*cloud)+halo*(.108+.12*cloud));
                vec3 light=mix(vec3(1.24,.65,.22),vec3(1.38,1.2,.96),body*.69+cloud*.37);
                gl_FragColor=vec4(light,alpha);
                #include <colorspace_fragment>
            }
        `,
    });
    const ribbon = new THREE.Mesh(track, veil);
    const dust = [],
        seeds = [];
    for (let i = 0; i < 580; i++) {
        const u = (i + 0.5) / 580;
        path.getPoint(u, point);
        dust.push(point.x + 0.145 * sin(i * 37.1), point.y + 0.19 * cos(i * 41.2), point.z + 0.015);
        seeds.push(u, 0.5 + 0.5 * sin(i * 79.12));
    }
    const stars = new THREE.BufferGeometry();
    stars.setAttribute("position", new THREE.Float32BufferAttribute(dust, 3));
    stars.setAttribute("seed", new THREE.Float32BufferAttribute(seeds, 2));
    const flecks = new THREE.ShaderMaterial({
        uniforms: { phase },
        transparent: true,
        depthWrite: false,
        vertexShader: `
            attribute vec2 seed;
            varying float light;
            uniform float phase;
            void main(){
                float age=fract(phase-seed.x);
                light=smoothstep(.009,.085,age)*(1.-smoothstep(.19,.43,age))*(.24+.76*pow(.5+.5*cos(age*85.+seed.y*72.),3.));
                gl_PointSize=1.+seed.y*2.1;
                gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }
        `,
        fragmentShader: `
            varying float light;
            void main(){
                gl_FragColor=vec4(1.65,1.19,.61,light*(1.-smoothstep(.08,.5,length(gl_PointCoord-.5))));
                #include <colorspace_fragment>
            }
        `,
    });
    return [ribbon, new THREE.Points(stars, flecks)];
}

export function createFlight() {
    const group = new THREE.Group();
    const { craft, mesh } = saucer();
    // The return leg stays behind the globe, clear of the two navigation labels.
    const path = new THREE.CatmullRomCurve3(
        [
            [4.9, 10.51, -13],
            [2.7, 12.02, -12],
            [0.36, 12.02, -10],
            [-4.1, 10.45, -8],
            [-10.1, 8.49, -6],
            [-12.45, 8.61, -4],
            [-11.28, 10, -3],
            [-7.1, 11.64, -3],
            [-2.7, 12.44, -4],
            [1.71, 11.38, -7],
            [3.94, 8.9, -10],
            [4.1, 6, -11],
            [1.47, 3.2, -12],
            [-2.76, 3.9, -14],
            [-1.04, 6.4, -16],
            [4.87, 8.45, -15],
        ].map((v) => new THREE.Vector3(...v)),
        true
    );
    const phase = new THREE.Uniform(0);
    const trail = new THREE.Group();
    trail.add(...contrail(path, phase));
    group.add(craft, trail);
    // On compact, nearly square screens the castle link extends farther into the sky.
    // Tighten the turn about its leftmost point without stretching the observation deck.
    const compact = matchMedia("(max-width: 590px) and (min-aspect-ratio: 3/4)");
    const narrow = matchMedia("(max-width: 392px)");
    const inset = matchMedia("(max-aspect-ratio: 9/8)");
    function update(time: number) {
        const t = (7 / 16 + time * 0.016) % 1;
        phase.value = t;
        trail.scale.x = compact.matches ? 0.57 : inset.matches ? 0.91 : 1;
        trail.position.x = -12.45 * (1 - trail.scale.x) + (inset.matches ? 1.07 : 0);
        path.getPoint(t, craft.position);
        craft.position.x = craft.position.x * trail.scale.x + trail.position.x;
        craft.position.y += 0.064 * sin(time * 1.4);
        craft.scale.setScalar(narrow.matches ? 1.17 : 1);
        mesh.rotation.set(-0.21 + 0.052 * sin(time * 0.63), time * 0.32, -0.171 + 0.094 * sin(time * 0.79), "ZXY");
    }
    return { group, update };
}

function fishGeometry(wings: boolean) {
    const parts: THREE.BufferGeometry[] = [];
    function oval(position: Point, size: Point, angle: number, color: number) {
        const shape = new THREE.SphereGeometry(1, 16, 9)
            .scale(...size)
            .rotateZ(angle)
            .translate(...position);
        const colors = new Float32Array(shape.getAttribute("position").count * 3);
        const tint = new THREE.Color(color);
        for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
        shape.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        parts.push(shape);
    }
    if (wings) {
        for (const side of [-1, 1]) {
            oval([-0.123, 0.148, 0.121 * side], [0.34, 0.102, 0.036], -0.56, 0xe3f8f9);
            oval([-0.124, 0.166, 0.15 * side], [0.283, 0.028, 0.014], -0.56, 0x499bb8);
            oval([-0.181, -0.07, 0.114 * side], [0.223, 0.046, 0.098], 0.23, 0xc6e6ee);
        }
    } else {
        oval([0, 0, 0], [0.465, 0.133, 0.129], 0, 0xd6f0f6);
        oval([-0.015, 0.054, 0], [0.423, 0.104, 0.127], 0, 0x237e9f);
        for (const sign of [-1, 1]) {
            oval([-0.482, 0.077 * sign, 0], [0.185, 0.049, 0.026], -0.72 * sign, 0xffc574);
            oval([0.29, 0.037, 0.092 * sign], [0.043, 0.045, 0.023], 0, 0x10374f);
            oval([0.302, 0.055, 0.109 * sign], [0.013, 0.014, 0.011], 0, 0xffffff);
            oval([-0.045, 0.009, 0.126 * sign], [0.316, 0.017, 0.011], 0.018, 0xffe9b1);
        }
    }
    return mergeGeometries(parts);
}

// Fold the fins before re-entry. The spray follows a shorter ballistic arc behind each tail.
export function createFlyingFish() {
    const group = new THREE.Group();
    const school = [
        [-4.28, 4.52],
        [-2.45, 3.37],
        [-0.72, 2.06],
    ] as const;
    const scales = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.19, roughness: 0.23 });
    const bodies = new THREE.InstancedMesh(fishGeometry(false), scales, school.length);
    const wings = new THREE.InstancedMesh(fishGeometry(true), scales, school.length);
    const drops = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(1),
        new THREE.MeshBasicMaterial({
            color: 0xfff6c9,
            transparent: true,
            opacity: 0.84,
            depthWrite: false,
        }),
        school.length * 26
    );
    group.add(bodies, wings, drops);
    for (const part of [bodies, wings, drops]) {
        part.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        part.frustumCulled = false;
    }
    const item = new THREE.Object3D();
    function update(time: number) {
        for (const [i, [x, y]] of school.entries()) {
            const phase = (time * 0.248 + 0.52 + x * 0.024) % 1;
            const lift = 4 * phase * (1 - phase);
            const px = x + (phase - 0.5) * 3.6,
                py = y - (phase - 0.5) * 1.8;
            const water = Math.sqrt(100 - px * px - py * py);
            const scale = 1 - i * 0.06;
            item.position.set(px, py, water - 0.81 + lift * 1.83);
            item.rotation.set(0, 0, -0.45 + (0.5 - phase) * 0.68, "ZXY");
            item.scale.setScalar(scale);
            item.updateMatrix();
            bodies.setMatrixAt(i, item.matrix);
            item.rotation.x = 0.45 * sin(time * 9 + x);
            item.scale.y *= 0.22 + 0.78 * lift;
            item.updateMatrix();
            wings.setMatrixAt(i, item.matrix);
            item.rotation.set(0, 0, 0);
            for (let j = 0; j < 26; j++) {
                const age = (time * 1.18 + j * 0.618) % 1;
                const offset = age * 0.76;
                const size = 0.036 * (1 - age) * THREE.MathUtils.smoothstep(lift, 0.27, 0.69);
                item.position.set(
                    px - 0.43 - offset,
                    py + 0.2 + offset * 0.48 + 0.14 * sin(j * 23.7) * age,
                    water - 0.81 + lift * 1.81 - age * 0.32
                );
                item.scale.set(size * 0.73, size * 0.86, size);
                item.updateMatrix();
                drops.setMatrixAt(i * 26 + j, item.matrix);
            }
        }
        bodies.instanceMatrix.needsUpdate = wings.instanceMatrix.needsUpdate = drops.instanceMatrix.needsUpdate = true;
    }
    return { group, update };
}
