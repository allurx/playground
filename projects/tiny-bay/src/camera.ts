/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Vec3, type Matrix4, clamp, M4, v3 } from "./math.ts";
import { waterAxis, WL0 } from "./terrain.ts";
import { aircraft, rafts } from "./station.ts";
import type { World } from "./simulation.ts";

export interface CameraView {
    w: number;
    h: number;
    eye: Vec3;
    vp: Matrix4;
    ivp: Matrix4;
    submerged: boolean;
}
interface Ray {
    o: Vec3;
    d: Vec3;
}
const FAR = 500;
export const CAM0 = { az: 0.38, el: -0.094, dist: 4.36, submerged: false };
const TARGET: Vec3 = [0, 1.4, 0];
export const cam = { ...CAM0 };
export const view = cameraView(1, 1);

export function fitDist(w = view.w, h = view.h) {
    return clamp((3.97 * h) / w, CAM0.dist, 18);
}

export function limitDistance(distance: number, w = view.w, h = view.h) {
    const fitted = fitDist(w, h);
    return cam.submerged ? clamp(distance, 0.46 * fitted, 1.59 * fitted) : clamp(distance, 3.2, 36);
}

function cameraView(w: number, h: number, level = WL0): CameraView {
    const { dist } = cam;
    const aspect = w / h;
    // On short screens, widen the lens to keep both the top of the planet and
    // the landing deck in view above the controls. The dive has its own lens.
    const compact = cam.submerged ? 0 : clamp((720 - h) / 400, 0, 1);
    const portrait = clamp((0.92 - aspect) / 0.41, 0, 1);
    const el = cam.el + 0.064 * compact;
    const az = cam.submerged ? cam.az - clamp((0.93 - aspect) * 0.64, 0, 0.35) : cam.az + 0.115 * portrait;
    const ce = Math.cos(el);
    const direction: Vec3 = [ce * Math.sin(az), Math.sin(el), ce * Math.cos(az)];
    let eye: Vec3, target: Vec3, fov: number;
    if (cam.submerged) {
        // Look around from inside the channel. Zoom the lens rather than dollying through the reef.
        eye = [0, level - 0.83, 3.24 + clamp((2.24 * h) / w, 3.62, 5.65)];
        target = v3.sub(eye, direction);
        fov = (0.98 * dist) / fitDist(w, h);
    } else {
        // Leave the sunlit water to port on wide screens. Re-centre the deck
        // as the aircraft approaches the right edge, or when zooming in.
        const wide = clamp((dist - 3.2) / (CAM0.dist - 3.2), 0, 1);
        const x = -0.15 + 0.32 * clamp((1.32 - aspect) / 0.55, 0, 1);
        const lift = 0.09 + 0.02 * portrait - 0.16 * compact;
        target = [x * wide, 1.73 + lift * wide, (-0.07 - 0.08 * portrait) * wide];
        eye = v3.madd(target, direction, dist);
        // Beyond the low orbit, tilt up from a fixed height above the tide.
        if (el < 0.056) {
            eye[1] = target[1] + dist * Math.sin(0.056);
            target = v3.sub(eye, direction);
        }
        fov = ((51 + 7 * compact) * Math.PI) / 180;
    }
    const projection = M4.perspective(fov, w / h, 0.07, FAR);
    const vp = M4.mul(projection, M4.lookAt(eye, target, [0, 1, 0]));
    return { w, h, eye, vp, ivp: M4.invert(vp), submerged: cam.submerged };
}

export function updateCamera(width: number, height: number, zoom: number, level = WL0) {
    const w = width || 1;
    const h = height || 1;
    cam.dist = limitDistance(fitDist(w, h) * zoom, w, h);
    Object.assign(view, cameraView(w, h, level));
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

// A grazing ray can cross several crests. Visit the cells from front to back
// and split the height interpolation along the same diagonal as buildWaterMesh.
export function waterHit({ o, d }: Ray, world: World) {
    if (d[1] >= 0) return null;

    let i = waterAxis.findIndex((x) => x > o[0]);
    let j = waterAxis.findIndex((z) => z > o[2]);
    let start = 0;
    while (start < FAR) {
        const x0 = waterAxis[i - 1],
            x1 = waterAxis[i],
            z0 = waterAxis[j - 1],
            z1 = waterAxis[j];
        if (x0 === undefined || x1 === undefined || z0 === undefined || z1 === undefined) break;
        const nextX = d[0] === 0 ? Infinity : ((d[0] > 0 ? x1 : x0) - o[0]) / d[0];
        const nextZ = d[2] === 0 ? Infinity : ((d[2] > 0 ? z1 : z0) - o[2]) / d[2];
        const end = Math.min(nextX, nextZ, FAR);

        // The signed distance in Y is linear inside either triangle.
        const u = (o[0] - x0) / (x1 - x0),
            du = d[0] / (x1 - x0);
        const v = (o[2] - z0) / (z1 - z0),
            dv = d[2] / (z1 - z0);
        const a = world.surfaceY(x0, z0),
            b = world.surfaceY(x1, z0);
        const c = world.surfaceY(x0, z1),
            e = world.surfaceY(x1, z1);
        const gap = (t: number) => {
            const s = u + du * t,
                r = v + dv * t;
            const y = s + r <= 1 ? a + (b - a) * s + (c - a) * r : e + (b - e) * (1 - r) + (c - e) * (1 - s);
            return o[1] + d[1] * t - y;
        };

        const corner = du + dv === 0 ? end : clamp((1 - u - v) / (du + dv), start, end);
        let above = gap(start);
        for (const stop of [corner, end]) {
            const below = gap(stop);
            if (above > 0 && below <= 0) return v3.madd(o, d, start + ((stop - start) * above) / (above - below));
            start = stop;
            above = below;
        }

        if (end === nextX) i += Math.sign(d[0]);
        if (end === nextZ) j += Math.sign(d[2]);
    }
    return null;
}

function crossesCamp({ o, d }: Ray, limit: number, world: World) {
    // Invert the deck tilt before testing the shelter, platform and moored aircraft.
    const [lift, pitch, roll] = world.campPose();
    const cos = Math.cos(aircraft.yaw),
        sin = Math.sin(aircraft.yaw);
    const approach = v3.dot(v3.sub(TARGET, o), d);
    const start = Math.max(0, approach - 2.2),
        end = Math.min(limit, approach + 2.2);
    for (let t = end; t > start; t -= 0.031) {
        const [x, h, z] = v3.madd(o, d, t);
        const y = h - lift - pitch * x - roll * z;
        if (y < 1.216) continue;
        for (const raft of rafts) {
            if (
                Math.abs(x - raft.x) <= raft.width / 2 + 0.034 &&
                Math.abs(z - raft.z) <= raft.depth / 2 + 0.015 &&
                y <= raft.deck + 0.013
            )
                return true;
        }
        if (Math.abs(x + 0.36) < 0.47 && Math.abs(z + 0.46) < 0.38 && y < 2.432 - 0.65 * Math.abs(x + 0.48))
            return true;
        // In airframe coordinates the span tapers from the folded wings to
        // the nose, which projects past the front edge of the landing pad.
        const dx = x - aircraft.x,
            dz = z - aircraft.z;
        const along = (cos * dx - sin * dz) / aircraft.scale;
        const side = (sin * dx + cos * dz) / aircraft.scale;
        const up = (y - aircraft.y) / aircraft.scale;
        if (
            along >= -2 &&
            along <= 2.87 &&
            Math.abs(side) <= 0.09 + (2.87 - along) * 0.377 &&
            up >= -0.65 &&
            up <= 1 - 0.21 * Math.max(0, along + 1.6)
        )
            return true;
    }
    return false;
}

export function pickAt(px: number, py: number, world: World) {
    if (cam.submerged) return { kind: "orbit" } as const;
    const ray = screenRay(px, py);
    const q = waterHit(ray, world);
    if (!q || crossesCamp(ray, v3.dist(q, ray.o), world)) return { kind: "orbit" } as const;

    return { kind: "water", q } as const;
}
