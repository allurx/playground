/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { DoubleSide, Group, MeshLambertMaterial, PlaneGeometry, SphereGeometry } from "three";

import { createParts } from "./parts.ts";

function createBody(feathers: MeshLambertMaterial) {
    const body = createParts();
    const white = 0xfff9ea;
    function oval(tint: number, width: number, height: number, length: number) {
        return body.paint(new SphereGeometry(1, 12, 8), tint).scale(width, height, length);
    }

    oval(white, 0.09, 0.092, 0.285).rotateX(0.13);
    oval(0x94b4ce, 0.081, 0.067, 0.237).translate(0, 0.035, -0.043);
    oval(white, 0.079, 0.081, 0.094).translate(0, 0.032, 0.254);
    body.drum(0xff961a, 0.036, 0.121, 0.004, 8)
        .rotateX(Math.PI / 2)
        .translate(0, 0.019, 0.38);
    for (const side of [-1, 1]) {
        oval(0x162439, 0.015, 0.016, 0.016).translate(0.067 * side, 0.051, 0.285);
        oval(0xd9e7f1, 0.065, 0.018, 0.157)
            .rotateY(-0.41 * side)
            .translate(side * 0.051, 0.017, -0.295);
    }
    const mesh = body.assemble(feathers);
    mesh.castShadow = mesh.receiveShadow = false;
    return mesh;
}

const sections = 24;
const rows = 6;

function createWings(material: MeshLambertMaterial) {
    const wings = createParts();
    for (const side of [-1, 1]) {
        const plane = wings.paint(new PlaneGeometry(1, 1, sections, rows), 0xffffff);
        const uv = plane.getAttribute("uv");
        const colors = plane.getAttribute("color");
        for (let i = 0; i < uv.count; i++) {
            const u = uv.getX(i);
            const back = 1 - uv.getY(i);
            // Dark outer primaries stay distinct against the bright cloud deck.
            const shade = u > 0.88 - 0.21 * back ? 0.055 : 0.91 - 0.53 * back;
            colors.setXYZ(i, shade * 0.87, shade + 0.022, shade + 0.085);
            uv.setXY(i, side * u, back);
        }
    }
    const mesh = wings.assemble(material);
    mesh.castShadow = mesh.receiveShadow = false;
    const positions = mesh.geometry.getAttribute("position");
    const uv = mesh.geometry.getAttribute("uv");

    function bend(angle: number, lag: number) {
        for (let i = 0; i < positions.count; i++) {
            const side = i < (sections + 1) * (rows + 1) ? -1 : 1;
            const u = Math.abs(uv.getX(i));
            const v = uv.getY(i);
            // The tips trail the shoulder and bend backwards at the wrist.
            const hand = u < 0.32 ? 0 : u > 0.6 ? u - 0.46 : (u - 0.32) ** 2 / 0.56;
            const arm = u - hand;
            const x = 0.04 + arm * Math.cos(angle) + hand * Math.cos(lag);
            const y = arm * Math.sin(angle) + hand * Math.sin(lag);
            const edge = (i % 2) * 0.041 * Math.max(0, u - 0.49) * v;
            const chord = (0.329 + 0.057 * Math.sin(Math.PI * u)) * (1 - u ** 3);
            positions.setXYZ(
                i,
                side * x,
                y + 0.037 + 0.054 * Math.sin(v * Math.PI) * (1 - u),
                0.15 + 0.18 * arm - 0.73 * hand - (chord + edge) * v
            );
        }
        positions.needsUpdate = true;
        mesh.geometry.computeVertexNormals();
    }
    return { mesh, bend };
}

// Follow an updraft between the islands. Bank into turns and coast between wingbeats.
export function createFlock() {
    const group = new Group();
    const feathers = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    const body = createBody(feathers);
    const birds = [0, 0.37, 1.72, 3.91, 4.6].map((phase, i) => {
        const gull = new Group();
        const wings = createWings(feathers);
        gull.add(body.clone(), wings.mesh);
        gull.scale.setScalar(0.66 + 0.12 * Math.sin(i * 5.51));
        group.add(gull);
        return (time: number) => {
            const angle = 0.172 * time + phase * 0.16 - 0.3;
            const glide = time * 0.7 + phase;
            const beat = time * 10.1 + phase * 2;
            const stroke = Math.max(0, Math.sin(glide)) ** 2;
            wings.bend(0.21 + 0.67 * stroke * Math.sin(beat), -0.079 + 0.92 * stroke * Math.sin(beat - 0.94));
            const radius = 18.28 + 0.78 * Math.sin(4 * i);
            gull.position.set(
                radius * Math.sin(angle),
                8.67 + 0.84 * Math.cos(glide * 0.51) + 0.38 * Math.sin(7 * i),
                13.2 * Math.cos(angle) - 1
            );
            gull.rotation.set(
                -0.06 + 0.041 * Math.sin(glide),
                Math.atan2(radius * Math.cos(angle), -13.2 * Math.sin(angle)),
                0.34 + 0.17 * Math.cos(glide * 0.61),
                "YXZ"
            );
        };
    });
    return {
        group,
        update(time: number) {
            for (const move of birds) move(time);
        },
    };
}
