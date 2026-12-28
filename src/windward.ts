/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const { sin, cos, PI } = Math;
type Point = [number, number, number];
const timber = 0x713c25,
    cedar = 0xaf582c,
    bone = 0xffe4b6,
    copper = 0xf3a444,
    azure = 0x168078;

// Timber ribs, glazed sails and lit windows each share a draw across the settlement.
function fabricator(group: THREE.Group, material: THREE.Material) {
    const parts: THREE.BufferGeometry[] = [];
    function add(g: THREE.BufferGeometry, tone: number, frame?: THREE.Matrix4) {
        if (frame) g.applyMatrix4(frame);
        const tint = new THREE.Color(tone);
        const data = new Float32Array(g.getAttribute("position").count * 3);
        for (let i = 0; i < data.length; i += 3) tint.toArray(data, i);
        g.setAttribute("color", new THREE.BufferAttribute(data, 3));
        parts.push(g);
    }
    function arc(points: THREE.Vector3[], width: number, tone: number, frame?: THREE.Matrix4) {
        const path = new THREE.CatmullRomCurve3(points);
        add(new THREE.TubeGeometry(path, Math.max(5, points.length * 2), width, 6), tone, frame);
    }
    function finish() {
        const mesh = new THREE.Mesh(mergeGeometries(parts), material);
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
    }
    return { add, arc, finish };
}

export function createSettlement(group: THREE.Group, grain: THREE.Texture) {
    const wood = fabricator(
        group,
        new THREE.MeshStandardMaterial({
            vertexColors: true,
            map: grain,
            bumpMap: grain,
            bumpScale: 0.019,
            roughness: 0.77,
        })
    );
    const alloy = fabricator(
        group,
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.29 })
    );
    const enamel = fabricator(
        group,
        new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.21,
            metalness: 0.15,
            side: THREE.DoubleSide,
            bumpMap: grain,
            bumpScale: 0.011,
        })
    );
    const lamp = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < 4096; i++) {
        const x = (i % 64) / 63,
            y = Math.floor(i / 64) / 63;
        const glow = 0.08 + 0.92 * Math.max(0, sin(x * PI) * sin(PI * y)) ** 0.58;
        lamp[4 * i] = 255 * glow;
        lamp[4 * i + 1] = 196 * glow * glow;
        lamp[4 * i + 2] = 117 * glow * glow;
        lamp[4 * i + 3] = 255;
    }
    const pane = new THREE.DataTexture(lamp, 64, 64);
    pane.needsUpdate = true;
    pane.magFilter = THREE.LinearFilter;
    const light = new THREE.MeshStandardMaterial({
        emissiveMap: pane,
        map: pane,
        vertexColors: true,
        roughness: 0.22,
        metalness: 0.16,
        emissive: 0xffc175,
        emissiveIntensity: 0.75,
    });
    const windows = fabricator(group, light);
    const sphere = new THREE.SphereGeometry(1, 10, 7);
    function house(at: Point, size: number, yaw: number, sweep: number, tone: number) {
        const frame = new THREE.Matrix4()
            .makeRotationY(yaw)
            .scale(new THREE.Vector3(size, size, size))
            .setPosition(...at);
        const place = (y: number, rx: number, rz: number, h: number, top = 1) =>
            new THREE.CylinderGeometry(top, 1, h, 36).scale(rx, 1, rz).translate(0, y, 0);

        // The keel is embedded in the cliff. Windows open all the way around
        // the windward side above a cantilevered, planted gallery.
        wood.add(place(-0.19, 0.39, 0.325, 0.38, 2.36), timber, frame);
        wood.add(place(-0.053, 1.11, 0.93, 0.125), cedar, frame);
        alloy.add(place(0.022, 1.143, 0.953, 0.039), copper, frame);
        wood.add(place(0.44, 0.794, 0.674, 0.868, 0.96), timber, frame);
        wood.add(place(0.182, 0.826, 0.718, 0.26), bone, frame);
        alloy.add(place(0.326, 0.867, 0.726, 0.047), azure, frame);
        wood.add(place(0.926, 1.032, 0.833, 0.098), timber, frame);
        alloy.add(place(0.986, 1.047, 0.86, 0.051), bone, frame);

        for (let i = 0; i < 12; i++) {
            const a = (i * PI) / 6;
            const arch = new THREE.CylinderGeometry(0.99, 1, 0.513, 6, 1, true, a + 0.043, PI / 6 - 0.086)
                .scale(0.817, 1, 0.696)
                .translate(0, 0.612, 0);
            windows.add(arch, i % 3 === 1 ? 0xffda74 : 0xffbd46, frame);
            const radial = (r: number, y: number, b = a) => new THREE.Vector3(sin(b) * r, y, 0.854 * cos(b) * r);
            wood.arc([radial(0.84, 0.16), radial(0.823, 0.66), radial(0.914, 0.903)], 0.034, cedar, frame);
            for (const sign of [1, -1]) {
                wood.arc(
                    [
                        radial(0.821, 0.61),
                        radial(0.816, 0.77, a + sign * 0.067),
                        radial(0.815, 0.863, a + sign * 0.249),
                    ],
                    0.021,
                    bone,
                    frame
                );
            }
            const angle = a + PI / 12;
            const mullion = radial(0.84, 0.624, angle);
            wood.add(new THREE.CylinderGeometry(0.013, 0.017, 0.481, 6).translate(...mullion.toArray()), timber, frame);
            const shade = radial(0.871, 0.81, angle);
            wood.add(
                new THREE.BoxGeometry(0.372, 0.043, 0.071).rotateY(angle).translate(...shade.toArray()),
                cedar,
                frame
            );
            const post = radial(1.078, 0.196);
            wood.add(new THREE.CylinderGeometry(0.021, 0.029, 0.334, 7).translate(...post.toArray()), timber, frame);
            if (i % 2 === 0)
                windows.add(
                    sphere.clone().scale(0.052, 0.073, 0.052).translate(post.x, 0.393, post.z),
                    0xffdd85,
                    frame
                );
            wood.arc([radial(0.22, -0.57), radial(0.57, -0.305), radial(1.07, -0.074)], 0.036, timber, frame);
        }
        for (const y of [0.125, 0.326]) {
            alloy.add(
                new THREE.TorusGeometry(1.083, 0.017, 6, 48)
                    .rotateX(PI / 2)
                    .scale(1, 1, 0.853)
                    .translate(0, y, 0),
                copper,
                frame
            );
        }

        // The windward spar curves towards the air current. An open gap
        // separates the two layers of glazed shingles above the lanterns.
        const rake = 0.51 * sweep;
        function sail(a: number, r: number) {
            const lift = 1 - r;
            const scallop = 0.12 * cos(3 * a + yaw);
            const radius = r * (1.26 + 0.17 * cos(a * 2 + 0.6) + 0.08 * sin(5 * a));
            const x = radius * cos(a) + rake * lift ** 1.5;
            const z = radius * 0.83 * sin(a) - 0.36 * lift;
            const height =
                1.047 +
                lift * (0.62 + 0.53 * sweep) +
                0.27 * sweep * lift ** 4 +
                r * r * (scallop + 0.108 * sin(a + 0.46)) +
                0.14 * sin(PI * r);
            return new THREE.Vector3(x, height, z);
        }
        const panels = 12;
        for (let i = 0; i < panels; i++) {
            const a = (2 * PI * i) / panels;
            const rib = Array.from({ length: 8 }, (_, j) => sail(a, j / 7));
            alloy.arc(rib, 0.024, copper, frame);
            const panel = new THREE.PlaneGeometry(1, 1, 5, 10);
            const p = panel.getAttribute("position"),
                uv = panel.getAttribute("uv");
            for (let j = 0; j < p.count; j++) {
                const u = uv.getX(j),
                    v = uv.getY(j);
                const vertex = sail(a + (u * 2 * PI) / panels, v);
                vertex.y += 0.071 * sin(u * PI) * sin(v * PI);
                p.setXYZ(j, vertex.x, vertex.y, vertex.z);
            }
            panel.computeVertexNormals();
            enamel.add(panel, tone, frame);
            const fin = sail(a, 1);
            if (i % 2 === 0) {
                const flag = fin.clone().multiplyScalar(1.116);
                alloy.arc([sail(a, 0.68), fin, flag], 0.034, copper, frame);
                const tie = fin.clone().multiplyScalar(0.78);
                tie.y = 0.71;
                wood.arc([tie, sail(a, 0.93), flag], 0.027, timber, frame);
                windows.add(
                    sphere
                        .clone()
                        .scale(0.042, 0.081, 0.042)
                        .translate(...flag.toArray()),
                    0xfff27f,
                    frame
                );
            }
        }
        for (const [r, width, color] of [
            [1, 0.051, timber],
            [0.947, 0.027, bone],
            [0.86, 0.019, copper],
            [0.34, 0.026, copper],
        ] as const) {
            const path = Array.from({ length: 46 }, (_, i) => sail((2 * PI * i) / 45, r));
            alloy.arc(path, width, color, frame);
        }
        const crown = sail(0, 0);
        alloy.add(
            sphere
                .clone()
                .scale(0.105, 0.126, 0.105)
                .translate(...crown.toArray()),
            copper,
            frame
        );
        if (size > 1) {
            // Two aerodynamic outriggers keep the highest roof in tension.
            for (const side of [-1, 1]) {
                const from = sail(side < 0 ? PI : 0, 1);
                const mid = new THREE.Vector3(from.x * 0.81, 1.71, -0.16);
                const tip = crown.clone().add(new THREE.Vector3(0.33, 0.306, side * 0.08));
                alloy.arc([from, mid, crown, tip], 0.044, copper, frame);
                alloy.arc([from, mid.clone().add(new THREE.Vector3(0, 0.123, 0)), tip], 0.021, bone, frame);
            }
        }
    }

    // Forked struts support the curved boardwalk and leave open bays below.
    function walk(stops: Point[], spans: number, width: number, drop: number) {
        const path = new THREE.CatmullRomCurve3(stops.map((v) => new THREE.Vector3(...v)));
        const up = new THREE.Vector3(0, 1, 0);
        function side(t: number, across: number, height: number) {
            const p = path.getPointAt(t);
            const tangent = path.getTangentAt(t);
            return p.addScaledVector(tangent.cross(up).normalize(), across * width).addScaledVector(up, height);
        }
        const steps = spans * 7;
        for (let i = 0; i < steps; i++) {
            const t = (i + 0.5) / steps;
            const tangent = path.getTangentAt(t);
            const curve = new THREE.BoxGeometry((path.getLength() / steps) * 1.02, 0.072, width)
                .rotateZ(Math.asin(tangent.y))
                .rotateY(Math.atan2(-tangent.z, tangent.x))
                .translate(...side(t, 0, 0).toArray());
            wood.add(curve, i % 3 ? 0xc88651 : 0xe0ac73);
        }
        for (const sign of [-1, 1]) {
            const edge = sign * 0.46;
            for (const y of [-0.087, 0.227]) {
                const nodes = Array.from({ length: spans * 3 + 1 }, (_, i) => side(i / (spans * 3), edge, y));
                wood.arc(nodes, y < 0 ? 0.075 : 0.024, y < 0 ? bone : timber);
            }
            for (let i = 0; i <= spans * 2; i++) {
                const t = i / (2 * spans);
                const p = side(t, edge, 0.11);
                alloy.add(new THREE.CylinderGeometry(0.024, 0.037, 0.261, 7).translate(...p.toArray()), copper);
                if (i % 2 !== 0) continue;
                windows.add(
                    sphere
                        .clone()
                        .scale(0.047, 0.077, 0.047)
                        .translate(p.x, p.y + 0.163, p.z),
                    0xffd455
                );
                const foot = side(t, edge * 0.5, -drop);
                for (const dir of [-1, 1]) {
                    if (t + (dir * 0.5) / spans < 0 || t + (dir * 0.5) / spans > 1) continue;
                    const joints = [
                        foot,
                        side(t + (0.046 * dir) / spans, edge * 0.76, -drop * 0.52),
                        side(t + (0.188 * dir) / spans, edge * 0.93, -drop * 0.22),
                        side(t + (0.5 * dir) / spans, edge, -0.108),
                    ];
                    wood.arc(joints, 0.074, bone);
                    alloy.arc(
                        joints.map((v) => v.clone().add(new THREE.Vector3(0, -0.068, 0.024))),
                        0.017,
                        copper
                    );
                }
                if (sign === 1) {
                    const bottom = side(t, 0, -drop * 0.82);
                    wood.add(
                        new THREE.CylinderGeometry(0.118, 0.084, drop * 0.44, 9).translate(...bottom.toArray()),
                        timber
                    );
                    alloy.add(new THREE.CylinderGeometry(0.135, 0.103, 0.087, 9).translate(...foot.toArray()), copper);
                }
            }
        }
        return path;
    }
    function finish() {
        wood.finish();
        alloy.finish();
        enamel.finish();
        windows.finish();
        return (time: number) => {
            light.emissiveIntensity = 1.69 + 0.11 * sin(time * 1.86);
        };
    }
    return { house, walk, finish };
}
