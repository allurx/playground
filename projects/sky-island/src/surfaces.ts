/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";

/**
 * Periodic lattice noise keeps the seam invisible when a surface repeats.
 */
function noise(u: number, v: number, scale: number) {
    const x = u * scale,
        y = v * scale;
    const ix = Math.floor(x),
        iy = Math.floor(y);
    const sx = THREE.MathUtils.smoothstep(x - ix, 0, 1);
    const sy = THREE.MathUtils.smoothstep(y - iy, 0, 1);
    function sample(i: number, j: number) {
        const hash = Math.imul(i % scale, 374761393) + Math.imul(j % scale, 668265263);
        return (Math.imul(hash ^ (hash >>> 13), 1274126177) >>> 0) / 4294967296;
    }
    const top = THREE.MathUtils.lerp(sample(ix, iy), sample(ix + 1, iy), sx);
    const bottom = THREE.MathUtils.lerp(sample(ix, iy + 1), sample(ix + 1, iy + 1), sx);
    return THREE.MathUtils.lerp(top, bottom, sy);
}

/**
 * Staggered courses with a beveled lower edge.
 */
function courses(u: number, v: number, slate: boolean) {
    const row = Math.floor(v * 10);
    const offset = (u * 11 + (row % 2) * 0.5 + 0.08 * Math.cos(row * 17)) % 11;
    const x = offset % 1;
    const y = (v * 10) % 1;
    const bevel = slate ? 0.35 * (x - 0.5) ** 2 : 0;
    if (y < bevel + 0.07 || x < 0.048) return slate ? 0.32 : 0.66;
    const light = slate ? 1.03 - 0.41 * y + (y < bevel + 0.14 ? 0.08 : 0) : 0.92;
    return light + Math.sin(13.1 * row + 51.7 * Math.floor(offset)) * (slate ? 0.136 : 0.065);
}

type Finish = "stone" | "slate" | "wood" | "grass" | "rock" | "foliage";

function shade(kind: Finish, u: number, v: number) {
    const fleck = noise(u, v, 128) - 0.5;
    if (kind === "slate" || kind === "stone")
        return courses(u, v, kind === "slate") + fleck * 0.148 + (noise(u, v, 23) - 0.5) * 0.1;
    const grain = noise(u, v, 5);
    if (kind === "wood") {
        const rings = v * 18 + grain * 0.98 + 0.16 * noise(u, v, 16);
        return 0.8 + 0.11 * Math.sin(rings * Math.PI * 2) + 0.052 * Math.cos(rings * Math.PI * 6) + fleck * 0.11;
    }
    const fine = noise(u, v, 48) - 0.5;
    const patches = grain * 0.49 + noise(u, v, 13) * 0.51;
    if (kind === "grass") return 0.66 + patches * 0.36 + fine * 0.27 + fleck * 0.32;
    if (kind === "rock") {
        const seam = Math.abs(Math.sin(9 * (v + grain * 0.08) * Math.PI * 2 + patches * 1.4));
        return 0.48 + patches * 0.46 + fine * 0.25 + fleck * 0.32 + 0.135 * THREE.MathUtils.smoothstep(seam, 0, 0.57);
    }
    return 0.55 + patches * 0.46 + fine * 0.43 + fleck * 0.18;
}

/**
 * Bake one tile per surface, shared by all meshes of the same finish.
 */
export function applyFinish(kind: Finish, relief: number, ...materials: THREE.MeshStandardMaterial[]) {
    const size = 256;
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
        const value = shade(kind, (i % size) / size, Math.floor(i / size) / size);
        const light = Math.min(255, Math.round(value * 255));
        data[i * 4] = light;
        data[i * 4 + 1] = light;
        data[i * 4 + 2] = light;
        data[i * 4 + 3] = 255;
    }
    const texture = new THREE.DataTexture(data, size, size);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    for (const material of materials) {
        material.map = texture;
        material.bumpMap = texture;
        material.bumpScale = relief;
    }
}

/**
 * Soft interior light, dark reveals and a brighter band of reflected sky on the upper panes.
 */
export function windowGlass() {
    const size = 96;
    const pixels = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
        const x = (i % size) / size,
            y = Math.floor(i / size) / size;
        const edge = Math.min(x, 1 - x, y, 1 - y);
        const reveal = 0.4 + 0.6 * THREE.MathUtils.smoothstep(edge, 0, 0.16);
        const light = Math.exp(-5 * ((x - 0.48) ** 2 + (y - 0.36) ** 2));
        const plane = y - 0.18 * x;
        const sky = THREE.MathUtils.smoothstep(plane, 0.44, 0.71);
        const glint = Math.exp(-((plane - 0.603) ** 2) * 680);
        pixels[4 * i] = Math.min(255, (51 + 218 * light + 36 * sky + 24 * glint) * reveal);
        pixels[4 * i + 1] = (24 + 135 * light + 69 * sky + 41 * glint) * reveal;
        pixels[4 * i + 2] = (10 + 49 * light + 121 * sky + 64 * glint) * reveal;
        pixels[4 * i + 3] = 255;
    }
    const pane = new THREE.DataTexture(pixels, size, size);
    pane.minFilter = pane.magFilter = THREE.LinearFilter;
    pane.needsUpdate = true;
    return pane;
}
