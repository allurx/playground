/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import {
    CanvasTexture,
    Color,
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    MeshStandardMaterial,
    RepeatWrapping,
    SRGBColorSpace,
    TextureLoader,
    Vector2,
} from "three";

// Sample a mipmapped grain at two scales to keep the fine detail steady at a distance.
function createGrain() {
    const size = 128;
    const data = new Uint8Array(size * size * 4);
    let seed = 4381;
    function random() {
        seed = Math.imul(seed, 1664525) + 1013904223;
        return seed >>> 24;
    }

    const coarse = new Uint8Array(16 * 16).map(random);
    function sample(x: number, y: number) {
        return coarse[(x % 16) + (y % 16) * 16] ?? 0;
    }
    function blend(a: number, b: number, offset: number) {
        return a + (b - a) * ((offset % 8) / 8);
    }

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = Math.floor(x / 8);
            const v = Math.floor(y / 8);
            const first = blend(sample(u, v), sample(u + 1, v), x);
            const second = blend(sample(u, v + 1), sample(u + 1, v + 1), x);
            const brightness = 182 + 0.14 * blend(first, second, y) + 0.14 * random();
            const index = (y * size + x) * 4;
            data[index] = data[index + 1] = data[index + 2] = brightness;
            data[index + 3] = 255;
        }
    }
    const texture = new DataTexture(data, size, size);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
}

export const grain = createGrain();

export function createWindowGlass() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not draw the window texture");
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;

    // Cool glass reflects the sky above a warm glow near the centre of each pane.
    const light = context.createRadialGradient(37, 29, 2, 37, 29, 39);
    light.addColorStop(0, "#fff8ca");
    light.addColorStop(0.42, "#ffc55c");
    light.addColorStop(0.79, "#de6b2a");
    light.addColorStop(1, "#82372e");
    context.fillStyle = light;
    context.fillRect(0, 0, 64, 64);
    return new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.19,
        metalness: 0.31,
        emissive: 0xffcd87,
        emissiveMap: texture,
        emissiveIntensity: 0.12,
    });
}

// Load each colour map with its matching normal map before the first frame.
// Keeping the files under src lets Vite embed the same assets in the portable HTML.
export async function createSceneSurfaces() {
    const loader = new TextureLoader();
    const texture = (name: string) => loader.loadAsync(new URL(`./materials/${name}.webp`, import.meta.url).href);

    async function scanned(name: string, gain: Color, roughness: number, relief: number) {
        const [map, normalMap] = await Promise.all([texture(name), texture(name + "-normal")]);
        map.colorSpace = SRGBColorSpace;
        for (const layer of [map, normalMap]) {
            layer.wrapS = layer.wrapT = RepeatWrapping;
            layer.anisotropy = 4;
        }
        return new MeshStandardMaterial({
            color: gain,
            roughness,
            map,
            normalMap,
            normalScale: new Vector2(relief, relief),
            vertexColors: true,
        });
    }

    // Match the baked colour of the scans to the linear vertex tints.
    const [beams, cliff, plaster, meadow] = await Promise.all([
        scanned("timber", new Color(5.35, 5.63, 5.98), 0.78, 0.68),
        scanned("cliff", new Color(3.5, 4.56, 6.72), 0.94, 0.88),
        scanned("masonry", new Color(2.94, 3.77, 5.04), 0.92, 0.86),
        scanned("meadow", new Color(2.76, 3.43, 4.52), 0.94, 0.64),
    ]);

    // The fence and path use per-instance tints.
    const fenceWood = beams.clone();
    const pathStone = cliff.clone();
    fenceWood.vertexColors = pathStone.vertexColors = false;
    return { beams, cliff, plaster, meadow, fenceWood, pathStone };
}

export type SceneSurfaces = Awaited<ReturnType<typeof createSceneSurfaces>>;
