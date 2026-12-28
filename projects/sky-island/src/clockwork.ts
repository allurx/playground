/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { createParts } from "./parts.ts";
import { grain } from "./surfaces.ts";

const { sin, cos, PI } = Math;
type Parts = ReturnType<typeof createParts>;

function inlay(parts: Parts, points: THREE.Vector3[], radius: number, color: number) {
    const curve = new THREE.CatmullRomCurve3(points);
    parts.paint(new THREE.TubeGeometry(curve, 12, radius, 5), color);
}

function brass() {
    return new THREE.MeshStandardMaterial({
        vertexColors: true,
        metalness: 0.47,
        roughness: 0.32,
        bumpMap: grain,
        bumpScale: 0.006,
    });
}

// Two crossing orbits carry counterweights around the lifting stone.
// Both the mill hub and the keel turn with the shaft at different ratios.
function orrery() {
    const hoop = createParts();
    const light = createParts();
    hoop.paint(new THREE.TorusGeometry(1, 0.059, 8, 64), 0xa65925);
    hoop.paint(new THREE.TorusGeometry(0.914, 0.021, 7, 64), 0xf9b75c);
    for (let i = 0; i < 36; i++) {
        const a = (i * PI) / 18;
        const major = i % 3 === 0;
        hoop.box(major ? 0xffda83 : 0xd58732, major ? 0.091 : 0.048, major ? 0.185 : 0.08, 0.086)
            .translate(0, 1, 0)
            .rotateZ(a);
        if (major)
            light
                .paint(new THREE.SphereGeometry(0.033, 8, 5), 0xffc858)
                .translate(0, 1, 0.06)
                .rotateZ(a);
    }
    const ring = hoop.assemble(brass());
    const goldMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });
    goldMaterial.color.setScalar(2.15);
    ring.add(light.assemble(goldMaterial));
    const paths = createParts();
    for (const tilt of [-1, 1]) {
        paths.paint(new THREE.TorusGeometry(0.83, 0.028, 8, 48).rotateY(tilt * 0.98), 0xedb65a);
        paths.paint(new THREE.SphereGeometry(0.104, 16, 10).translate(0.83, 0, 0).rotateY(tilt * 0.98), 0xffe2a6);
    }
    const orbits = paths.assemble(brass());
    const jewel = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.59),
        new THREE.MeshStandardMaterial({
            flatShading: true,
            color: 0x1183b7,
            metalness: 0.19,
            roughness: 0.12,
            emissive: 0x066987,
            emissiveIntensity: 0.68,
        })
    );
    jewel.scale.set(0.83, 1.32, 0.78);
    const group = new THREE.Group();
    group.add(ring, orbits, jewel);
    return {
        group,
        update(angle: number, light: number) {
            ring.rotation.z = -angle * 0.35;
            orbits.rotation.set(0.37 + 0.18 * sin(angle), 0.21 * cos(angle), angle * 1.6);
            jewel.rotation.y = -angle * 1.9;
            jewel.material.emissiveIntensity = light;
        },
    };
}

export function createRotor() {
    const group = new THREE.Group();
    const ribs = createParts(),
        cells = createParts(),
        filaments = createParts();
    for (let blade = 0; blade < 4; blade++) {
        const a = blade * PI * 0.5;
        function local(x: number, y: number, z: number) {
            return new THREE.Vector3(x * cos(a) - y * sin(a), x * sin(a) + y * cos(a), z);
        }
        function spar(t: number) {
            return local(0.18 * t * t * t, 0.17 + 1.38 * t, 0.014 + 0.084 * t);
        }
        const edge = Array.from({ length: 7 }, (_, i) => spar(i / 6));
        inlay(ribs, edge, 0.036, 0xa45d26);
        inlay(
            filaments,
            edge.map((p) => p.clone().add(new THREE.Vector3(0, 0, 0.038))),
            0.009,
            0xffc45c
        );
        // Sweep the vanes back like overlapping flight feathers. Leave air
        // between them and carry each vein all the way to the outer rim.
        for (let i = 0; i < 7; i++) {
            const base = 0.23 + i * 0.169,
                length = 0.215 + 0.268 * sin(((i + 0.65) * PI) / 7);
            function surface(u: number, v: number) {
                const t = (base - 0.17 + 0.162 * v) / 1.38;
                const tip = 0.034 * sin(PI * u) + 0.085 * u * u;
                const x = 0.18 * t * t * t + length * u;
                const y = base + 0.145 * v * (1 - 0.68 * u * u) + (0.115 + 0.026 * i) * u + tip;
                const z = 0.031 + (0.03 * i) / 3 + 0.077 * sin(PI * u) + 0.019 * sin(v * PI);
                return local(x, y, z);
            }
            const cell = new THREE.PlaneGeometry(1, 1, 9, 3);
            const p = cell.getAttribute("position"),
                uv = cell.getAttribute("uv");
            for (let j = 0; j < p.count; j++) {
                const vertex = surface(uv.getX(j), uv.getY(j));
                p.setXYZ(j, vertex.x, vertex.y, vertex.z);
            }
            cell.computeVertexNormals();
            cells.paint(cell, i === 6 ? 0xd2fffa : i % 2 === 0 ? 0x2ccbdd : 0x3c99be);
            const samples = (v: number) => Array.from({ length: 7 }, (_, j) => surface(j / 6, v));
            inlay(ribs, samples(0), 0.013, 0xd18c36);
            inlay(
                filaments,
                samples(0.47).map((v) => v.add(new THREE.Vector3(0, 0, 0.005))),
                0.008,
                0x89f6ff
            );
            inlay(ribs, [surface(1, 0), surface(1, 0.5), surface(1, 1)], 0.014, 0xf7c263);
            ribs.paint(new THREE.SphereGeometry(0.031, 8, 5).translate(...surface(0.017, 0).toArray()), 0xffcb68);
        }
        const tip = spar(1);
        ribs.drum(0xffdb88, 0.055, 0.213, 0, 8)
            .rotateZ(a - 0.25)
            .translate(...tip.toArray());
        inlay(ribs, [spar(0), local(-0.124, 0.53, 0.049), spar(0.79)], 0.014, 0xffc05d);
        filaments.paint(
            new THREE.SphereGeometry(0.055, 10, 7).translate(...local(-0.056, 0.617, 0.047).toArray()),
            0x85ffff
        );
    }
    const crystal = new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        roughness: 0.21,
        metalness: 0.27,
    });
    const veins = new THREE.MeshBasicMaterial({ vertexColors: true });
    const hub = orrery();
    hub.group.scale.setScalar(0.269);
    hub.group.position.z = 0.11;
    group.add(ribs.assemble(brass()), cells.assemble(crystal), filaments.assemble(veins), hub.group);
    return {
        group,
        update(angle: number, light: number) {
            group.rotation.z = angle;
            hub.update(angle, light);
            veins.color.setScalar(0.95 + light * 0.86);
        },
    };
}

export function createKeel() {
    const group = new THREE.Group();
    const engine = orrery();
    const frame = createParts();
    // Three struts run into the cliff. The pendulum below stays vertical
    // while the rings gimbal around its long axis.
    for (const side of [-1, 1]) {
        inlay(
            frame,
            [
                new THREE.Vector3(side * 2.19, 2.6, -0.4),
                new THREE.Vector3(side * 1.37, 0.45, 0.08),
                new THREE.Vector3(side, 0, 0),
            ],
            0.083,
            0x845127
        );
        inlay(
            frame,
            [
                new THREE.Vector3(side * 1.24, 1.8, 0.3),
                new THREE.Vector3(side * 1.1, 0.61, 0.21),
                new THREE.Vector3(side, 0, 0),
            ],
            0.04,
            0xefae55
        );
    }
    frame.drum(0xb87537, 0.126, 1.4, 0.241).translate(0, 1.68, 0);
    frame.drum(0xf7c36a, 0.011, 0.8, 0.093, 7).translate(0, -1.38, 0);
    const lamp = new THREE.PointLight(0x27dfff, 2.7, 4.7);
    lamp.position.set(-0.15, 0.86, 1.06);
    group.add(frame.assemble(brass()), engine.group, lamp);
    group.rotation.y = 0.27;
    group.position.set(-1.57, -6.33, 2.21);
    group.scale.setScalar(1.33);
    return {
        group,
        update(angle: number, light: number) {
            engine.update(-angle, light);
            lamp.intensity = 1.6 * light;
        },
    };
}
