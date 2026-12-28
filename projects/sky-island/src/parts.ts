/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { BoxGeometry, BufferAttribute, Color, CylinderGeometry, Mesh } from "three";
import type { BufferGeometry, Material } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Bake colour into the vertices and batch pieces that share a material and motion.
export function createParts() {
    const pieces: BufferGeometry[] = [];

    function paint(geometry: BufferGeometry, tint: number) {
        const color = new Color(tint);
        const count = geometry.getAttribute("position").count;
        const colors = new BufferAttribute(new Float32Array(count * 3), 3);
        for (let i = 0; i < count; i++) colors.setXYZ(i, color.r, color.g, color.b);
        geometry.setAttribute("color", colors);
        pieces.push(geometry);
        return geometry;
    }

    function box(tint: number, width: number, height: number, depth: number) {
        return paint(new BoxGeometry(width, height, depth), tint);
    }

    function drum(tint: number, radius: number, height: number, top = radius, sides = 16) {
        return paint(new CylinderGeometry(top, radius, height, sides), tint);
    }

    function assemble<T extends Material>(material: T) {
        const mesh = new Mesh(mergeGeometries(pieces), material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        return mesh;
    }

    return { paint, box, drum, assemble };
}
