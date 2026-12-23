/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Vec3, type Matrix4, clamp, M4, v3 } from "./math.ts";
import { terrainH } from "./terrain.ts";
import type { World } from "./simulation.ts";

export interface CameraView {
    w: number;
    h: number;
    eye: Vec3;
    vp: Matrix4;
    ivp: Matrix4;
}
interface Ray {
    o: Vec3;
    d: Vec3;
}
const FOVY = (39 * Math.PI) / 180;
const FAR = 500;
export const CAM0 = { az: 0.58, el: 0.175, dist: 5.1 };
const TARGET: Vec3 = [0, 1.4, 0];
export const cam = { ...CAM0 };
export const view = cameraView(1, 1);

export function fitDist() {
    return clamp((3.95 * view.h) / view.w, CAM0.dist, 18);
}
export function cameraView(width: number, height: number, dist = cam.dist): CameraView {
    const w = width || 1,
        h = height || 1,
        ce = Math.cos(cam.el);
    const eye: Vec3 = [
        TARGET[0] + dist * ce * Math.sin(cam.az),
        TARGET[1] + dist * Math.sin(cam.el),
        TARGET[2] + dist * ce * Math.cos(cam.az),
    ];
    const projection = M4.perspective(FOVY, w / h, 0.07, FAR);
    const vp = M4.mul(projection, M4.lookAt(eye, TARGET, [0, 1, 0]));
    return { w, h, eye, vp, ivp: M4.invert(vp) };
}
export function updateCamera(canvas: HTMLCanvasElement) {
    Object.assign(view, cameraView(canvas.clientWidth, canvas.clientHeight));
}
export function screenRay(px: number, py: number): Ray {
    const nx = (px / view.w) * 2 - 1,
        ny = 1 - (py / view.h) * 2;
    const a = M4.apply(view.ivp, [nx, ny, 0, 1]),
        b = M4.apply(view.ivp, [nx, ny, 1, 1]);
    const A: Vec3 = [a[0] / a[3], a[1] / a[3], a[2] / a[3]],
        B: Vec3 = [b[0] / b[3], b[1] / b[3], b[2] / b[3]];
    return { o: view.eye.slice() as Vec3, d: v3.norm(v3.sub(B, A)) };
}
// Water is visible to the horizon. Trace the same wave field used by the renderer.
export function waterHit(ray: Ray, world: World) {
    if (ray.d[1] >= 0) return null;
    const { water } = world;
    let t = (water.level - ray.o[1]) / ray.d[1];
    for (let i = 0; i < 3; i++) {
        const q = v3.madd(ray.o, ray.d, t);
        t = (water.surfaceY(q[0], q[2]) - ray.o[1]) / ray.d[1];
    }
    return t > 0 && t < FAR ? v3.madd(ray.o, ray.d, t) : null;
}

function crossesIsland({ o, d }: Ray, limit: number) {
    // Restrict the terrain walk to the island's footprint even for near-horizontal rays.
    const approach = -(o[0] * d[0] + o[2] * d[2]) / Math.max(0.001, d[0] * d[0] + d[2] * d[2]);
    const start = Math.max(0, approach - 2.2),
        end = Math.min(limit, approach + 2.2);
    for (let t = start; t < end; t += 0.047) {
        const [x, y, z] = v3.madd(o, d, t);
        if (y < terrainH(x, z)) return true;
        if (Math.abs(x + 0.27) < 0.354 && Math.abs(z + 0.44) < 0.361 && y < 2.16) return true;
    }
    return false;
}

export function pickAt(px: number, py: number, world: World) {
    const ray = screenRay(px, py);
    const boat = world.objects.boat;
    const centre: Vec3 = [boat.x, world.water.surfaceY(boat.x, boat.z) + 0.04, boat.z];
    const off = v3.sub(ray.o, centre);
    const t = -v3.dot(off, ray.d);
    const radius = Math.max(0.183, (t * 12 * Math.tan(FOVY / 2)) / view.h);
    if (t > 0 && v3.dot(off, off) - t * t < radius * radius && !crossesIsland(ray, t - radius))
        return { kind: "boat" } as const;
    const q = waterHit(ray, world);
    if (q && !crossesIsland(ray, v3.dist(q, ray.o))) return { kind: "water", q } as const;
    return { kind: "orbit" } as const;
}
