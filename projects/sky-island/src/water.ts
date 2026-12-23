/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";

const TAU = Math.PI * 2;

/**
 * The bank vegetation, stones and water share a gently scalloped boundary.
 */
export function shore(angle: number, radius = 1) {
    const scale =
        radius *
        (1 + 0.046 * Math.sin(5 * angle + 1) + 0.021 * Math.cos(9 * angle) + 0.028 * Math.sin(3 * angle + 0.54));
    return new THREE.Vector3(Math.cos(angle) * 4.61 * scale, 0.12, 2.2 + Math.sin(angle) * 2.58 * scale);
}

function lagoon() {
    const positions = [0, 0.12, 2.2];
    const uv = [0, 0];
    const indices = [];
    const segments = 96;
    for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * TAU;
        positions.push(...shore(angle).toArray());
        uv.push(Math.cos(angle), Math.sin(angle));
        indices.push(0, 1 + ((i + 1) % segments), 1 + i);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(indices);
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    return geometry;
}

function surfaceMaterial(clock: THREE.Uniform<number>) {
    return new THREE.ShaderMaterial({
        uniforms: { time: clock },
        vertexShader: `
            varying vec3 surface;
            varying vec2 radial;
            void main() {
                surface = position;
                radial = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
            }
        `,
        fragmentShader: `
            uniform float time;
            varying vec3 surface;
            varying vec2 radial;

            // Intersect two refracted wave fields. Fade fine detail below a pixel.
            float caustic(vec2 p, float t) {
                vec2 bend = p + .68 * vec2(sin(p.y + t), cos(p.x - .7 * t));
                float cell = sin(bend.x + .45 * t) + cos(bend.y - t) + .64 * sin(dot(bend, vec2(.72,1.15)));
                float blur = max(.07, fwidth(cell));
                return (1. - smoothstep(.02, .15 + blur, abs(cell))) * .11 / (.12 + blur);
            }

            void main() {
                vec2 point = surface.xz;
                float t = time * .72;
                float edge = min(length(radial), max(abs(point.x)/.68, 5.33 - point.y));
                float flow = smoothstep(4.4, 5.7, point.y);
                point.y -= flow * .08 * sin(point.y * 3.1 - 3.2 * t);
                float glow = caustic(point * 8., t) + caustic(point.yx * 6. + 5., -.8 * t);
                float ripples = sin(point.y * 27. + sin(point.x * 9. + t) * 1.8 - 2. * t)
                    + sin(point.y * 17. - point.x * 6. + 1.4 * t);
                vec3 view = normalize(cameraPosition - surface);
                float fresnel = pow(1. - clamp(view.y + .047 * ripples, 0., 1.), 3.);
                vec3 water = mix(vec3(.012, .179, .258), vec3(.041, .53, .43), smoothstep(.16, .96, edge));
                water += vec3(.31, .31, .17) * smoothstep(.75, 1., edge+.024*ripples);
                water += vec3(.14, .24, .17) * glow + .012 * ripples;
                // Grazing rays catch the brighter sky. The banks interrupt that reflection.
                float bank = smoothstep(.62, .84, edge + .055 * ripples);
                vec3 reflection = mix(vec3(.32,.642,.89), vec3(.45,.33,.18), bank);
                // A warm reflection breaks into small fragments beneath the tall windows.
                float palace = smoothstep(.32,.94,view.z) * smoothstep(-.45,.45,-point.y+.97);
                float panes = smoothstep(.52,.94,cos(7.8*point.x+1.9*ripples+time*.29));
                reflection += palace * vec3(.98,.46,.119)*panes;
                water = mix(water, reflection, .56 * fresnel);
                vec2 reflected = vec2(-view.x,-view.z)+vec2(.041*ripples,.056*sin(81.*point.x+time));
                float path = exp(-8.*abs(reflected.x-.052))*smoothstep(.49,.86,-reflected.y);
                water += vec3(1.21,.765,.234) * path * (.19+.88*smoothstep(.81,1.89,ripples));
                float glint = smoothstep(1.68, 1.97, ripples) * (.17 + .83 * pow(abs(sin(point.x * 3. + t)), 4.));
                water += (1. - smoothstep(.18, .51, length(fwidth(point)))) * vec3(1., .84, .58) * glint;
                gl_FragColor = vec4(water, 1.);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }
        `,
    });
}

/**
 * The sheet curves over the lip. Streaks accelerate and split into spray as they fall.
 */
function cascadeMaterial(clock: THREE.Uniform<number>) {
    return new THREE.ShaderMaterial({
        uniforms: { time: clock },
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        forceSinglePass: true,
        vertexShader: `
            uniform float time;
            varying vec2 coordinates;
            void main() {
                coordinates = vec2(uv.x, 1. - uv.y);
                float t = coordinates.y;
                vec3 p = position;
                p.y = -t * t;
                p.x *= 1. - .37*t + .85*t*t;
                p.x += .083 * sin(13. * t - time * 3.2 + 12. * uv.x) * t;
                p.z = t + .11 * sin(19. * uv.x + 3. * t) * t + .026*sin(45.*uv.x + time*2.)*t;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
            }
        `,
        fragmentShader: `
            uniform float time;
            varying vec2 coordinates;
            void main() {
                float x = coordinates.x, t = coordinates.y;
                float phase = t * 32. - time * 12.; x += .012*sin(phase+x*31.)+.006*cos(2.2*phase+x*16.);
                float lane = x * 37. + .63 * sin(x * 15. + phase);
                float crest = .5 + .5 * sin(lane + 2. * sin(x * 18.));
                float filaments = .5 + .5 * sin(193.*x + 1.6*sin(61.*x + phase*.45) + 2.4*sin(32.*x - t*5.));
                float streak = pow(.5 + .5 * sin(phase + 9. * x + sin(x * 31.) * 2.), 4.);
                float edge = 1. - smoothstep(.22, .52, abs(x - .5));
                float breakup = .59 + .24 * crest + .24 * streak + .06 * edge;
                float alpha = (1. - smoothstep(breakup-.18, breakup+.09, t)) * (.82 + .17 * crest);
                vec3 color = mix(vec3(.046,.42,.51), vec3(.93,.99,.95), .14 + .73 * crest);
                color += .52 * streak * crest + .17 * (1. - smoothstep(0.,.22,t));
                color *= .82 + .25*filaments;
                color = mix(color, vec3(1.,.98,.94), .61 * t);
                alpha *= 1. - smoothstep(.21,.88,t) * (.56-.5*filaments);
                alpha *= smoothstep(0., .46, edge + (.21 * filaments - .14) * t);
                gl_FragColor = vec4(color, alpha * (1. - smoothstep(.55, .96, t)));
                #include <colorspace_fragment>
            }
        `,
    });
}

/**
 * Fine spray spreads out, losing density as it leaves the falling sheet.
 */
function mistMaterial(clock: THREE.Uniform<number>) {
    return new THREE.ShaderMaterial({
        uniforms: { time: clock },
        transparent: true,
        depthWrite: false,
        vertexShader: `
            varying vec2 point;
            void main() {
                point = position.xy;
                vec4 center = modelViewMatrix * vec4(0.,0.,0.,1.);
                center.xy += point * vec2(5.66,4.78);
                gl_Position = projectionMatrix * center;
            }
        `,
        fragmentShader: `
            varying vec2 point;
            uniform float time;
            float noise(vec2 p){
                vec2 f=fract(p);
                f=f*f*(3.-2.*f);
                vec2 i=floor(p);
                vec4 q=dot(i,vec2(1.,65.))+vec4(0.,1.,65.,66.);
                vec4 a=fract(sin(q)*43758.54);
                return mix(mix(a.x,a.y,f.x),mix(a.z,a.w,f.x),f.y);
            }
            void main(){
                vec2 p=point+vec2(0.,time*.17);
                float fog=.6*noise(7.*p)+.29*noise(15.*p+time*.4)+.11*noise(37.*p);
                vec2 d=point * vec2(1.06 + point.y, .87);
                d.x += .053*sin(p.y*15.+time*.44);
                float density = (1.-smoothstep(.02,.42,length(d))) * (.22+.61*fog);
                gl_FragColor=vec4(.87,.94,1.,density);
                #include <colorspace_fragment>
            }
        `,
    });
}

export function createWater(random: () => number) {
    const group = new THREE.Group();
    const clock = new THREE.Uniform(0);
    const surface = surfaceMaterial(clock);
    const shadow = new THREE.ShadowMaterial({ color: 0x0b527c, opacity: 0.44, depthWrite: false });
    const stream = new THREE.PlaneGeometry(1.36, 4.18, 6, 36);
    stream.rotateX(-Math.PI / 2);
    stream.translate(0, 0.123, 6.49);
    const channel = stream.getAttribute("position");
    for (let i = 0; i < channel.count; i++) {
        const z = channel.getZ(i);
        const bulge = 0.087 * Math.sin(z * 4.3) + 0.043 * Math.cos(z * 6.1);
        channel.setX(i, channel.getX(i) * (1 + bulge * Math.sin(((z - 4.4) * Math.PI) / 4.18)));
    }
    const uv = stream.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 1, 1);
    const spring = new THREE.CircleGeometry(0.81, 32);
    const radial = spring.getAttribute("uv");
    for (let i = 0; i < radial.count; i++) radial.setXY(i, radial.getX(i) * 2 - 1, radial.getY(i) * 2 - 1);
    spring.rotateX(-Math.PI / 2);
    spring.translate(-9.24, 0.12, 3.44);
    for (const geometry of [lagoon(), stream, spring]) {
        geometry.computeVertexNormals();
        const water = new THREE.Mesh(geometry, surface);
        const shade = new THREE.Mesh(geometry, shadow);
        shade.receiveShadow = true;
        group.add(water, shade);
    }

    const falls = [
        { x: 0, z: 8.42, width: 1.36, length: 8.85, reach: 1.45, rotation: 0 },
        { x: -9.68, z: 3.9, width: 0.91, length: 7.3, reach: 1.36, rotation: -0.61 },
    ];
    const material = cascadeMaterial(clock);
    const mist = mistMaterial(clock);
    const veil = new THREE.PlaneGeometry(1, 1);
    const sheet = new THREE.PlaneGeometry(1, 1, 22, 40);
    const spray = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(1),
        new THREE.MeshStandardMaterial({
            color: 0xc5f3ff,
            roughness: 0.34,
            emissive: 0x75c9e7,
            emissiveIntensity: 0.32,
            transparent: true,
            opacity: 0.84,
            depthWrite: false,
        }),
        352
    );
    spray.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    spray.frustumCulled = false;
    spray.renderOrder = 1;
    group.add(spray);
    const drops: {
        fall: (typeof falls)[number];
        phase: number;
        x: number;
        z: number;
        size: number;
        speed: number;
        foam: boolean;
    }[] = [];
    for (const fall of falls) {
        const water = new THREE.Mesh(sheet, material);
        water.position.set(fall.x, 0.12, fall.z);
        water.rotation.y = fall.rotation;
        water.scale.set(fall.width, fall.length, fall.reach);
        const vapor = new THREE.Mesh(veil, mist);
        vapor.renderOrder = 2;
        vapor.frustumCulled = false;
        vapor.position.set(
            fall.x + Math.sin(fall.rotation) * fall.reach,
            -fall.length * 0.61,
            fall.z + Math.cos(fall.rotation) * fall.reach
        );
        group.add(water, vapor);
        for (let i = 0; i < 176; i++) {
            drops.push({
                fall,
                phase: random(),
                x: random() - 0.5,
                z: random() - 0.5,
                size: i < 54 ? 0.013 + random() * 0.036 : 0.008 + random() * 0.021,
                speed: 0.34 + random() * 0.18,
                foam: i < 54,
            });
        }
    }
    const dummy = new THREE.Object3D();
    function update(time: number) {
        clock.value = time;
        for (const [i, drop] of drops.entries()) {
            const { fall, x, z, size, phase, foam } = drop;
            const t = (phase + time * drop.speed * (foam ? 4 : 1)) % 1;
            const radius = size * (foam ? 0.85 : 1 - t * 0.76) * Math.sin(Math.PI * t);
            const across = x * fall.width * (foam ? 1.05 : 1.05 + t * t * 0.94);
            const ahead = foam ? (t - 0.5) * 0.45 + z * 0.29 : t * (fall.reach + z * 1.5);
            const height = foam ? Math.sin(t * Math.PI) * size * 1.27 : -t * t * fall.length;
            const sin = Math.sin(fall.rotation),
                cos = Math.cos(fall.rotation);
            dummy.position.set(fall.x + across * cos + ahead * sin, 0.12 + height, fall.z + ahead * cos - across * sin);
            dummy.scale.set(radius, radius * (foam ? 1 : 1 + 5 * t), radius);
            dummy.updateMatrix();
            spray.setMatrixAt(i, dummy.matrix);
        }
        spray.instanceMatrix.needsUpdate = true;
    }
    return { group, update };
}
