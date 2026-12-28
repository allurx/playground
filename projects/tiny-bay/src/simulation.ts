/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Vec4, type Matrix, clamp, smooth } from "./math.ts";
import { GN, terrainGrid, WL0, GDX, RIPPLE_COUNT, HALF, terrainH } from "./terrain.ts";

export type ScenePalette = "lagoon" | "raspberry" | "lime" | "sunset";
// Heights live at cell centres, velocities on cell faces (staggered grid). Wave speed is sqrt(g·depth), so waves
// slow down and steepen over the shallower ridges. A small surface-tension term makes short ripples
// springy, while the outer band absorbs waves approaching the edge of the solver.
// Grid offsets stay inside GN-sized typed buffers; face loops include their allocated boundary row.
class Water {
    N: number;
    T: Matrix;
    h: Matrix;
    lap: Matrix;
    u: Matrix;
    w: Matrix;
    D: Matrix;
    fx: Matrix;
    fz: Matrix;
    tex: Matrix;
    level: number;
    gEff: number;
    tension: number;
    damp: number;
    firm: number;
    readonly ripples = new Float32Array(RIPPLE_COUNT * 4);
    readonly damping = new Float32Array(GN * GN);
    private nextRipple = 0;
    mean: number;
    energy: number;

    constructor() {
        const N = GN;
        this.N = N;
        this.T = terrainGrid();
        this.h = new Float32Array(N * N);
        this.lap = new Float32Array(N * N);
        this.u = new Float32Array((N + 1) * N); // x-faces: index j*(N+1)+i, face between cell i-1 and i
        this.w = new Float32Array(N * (N + 1)); // z-faces: index j*N+i, face between row j-1 and j
        this.D = new Float32Array(N * N);
        this.fx = new Float32Array((N + 1) * N); // depth at x-faces (0 = closed)
        this.fz = new Float32Array(N * (N + 1));
        this.tex = new Float32Array(N * N * 4); // h, dh/dx, dh/dz, terrain — uploaded each frame
        this.level = WL0;
        this.gEff = 2.6;
        this.tension = 0.00012;
        this.damp = 0.3;
        this.firm = 0.5;
        this.mean = 0;
        this.energy = 0;
        // A fixed-step sponge layer suppresses reflected square waves at the open boundary.
        for (let i = 0; i < N * N; i++) {
            const x = ((i % N) + 0.5) * GDX - HALF;
            const z = (Math.floor(i / N) + 0.5) * GDX - HALF;
            this.damping[i] = Math.exp(-WATER_H * 26 * smooth(HALF - 0.51, HALF, Math.max(Math.abs(x), Math.abs(z))));
        }
        this.setLevel(WL0);
    }
    setLevel(L: number) {
        const N = this.N,
            T = this.T,
            D = this.D;
        this.level = L;
        for (let k = 0; k < N * N; k++) {
            const d = L - T[k]!;
            D[k] = d > 0.012 ? d : 0;
            if (!D[k]!) this.h[k] = 0;
        }
        for (let j = 0; j < N; j++)
            for (let i = 0; i <= N; i++) {
                const k = j * (N + 1) + i;
                this.fx[k] = i === 0 || i === N ? 0 : Math.min(D[j * N + i - 1]!, D[j * N + i]!);
                if (!this.fx[k]) this.u[k] = 0;
            }
        for (let j = 0; j <= N; j++)
            for (let i = 0; i < N; i++) {
                const k = j * N + i;
                this.fz[k] = j === 0 || j === N ? 0 : Math.min(D[(j - 1) * N + i]!, D[j * N + i]!);
                if (!this.fz[k]) this.w[k] = 0;
            }
    }
    reset() {
        this.h.fill(0);
        this.ripples.fill(0);
        this.u.fill(0);
        this.w.fill(0);
        this.energy = 0;
        this.mean = 0;
    }

    step(dt: number) {
        const N = this.N,
            h = this.h,
            u = this.u,
            w = this.w,
            D = this.D,
            fx = this.fx,
            fz = this.fz,
            lap = this.lap;
        const g = this.gEff * (0.75 + 0.5 * this.firm),
            sig = this.tension * (0.5 + this.firm),
            inv = 1 / GDX;
        const keep = Math.exp(-(0.18 + 1.6 * this.damp) * dt);
        // curvature for the surface-tension term
        for (let j = 0; j < N; j++)
            for (let i = 0; i < N; i++) {
                const k = j * N + i;
                if (!D[k]!) {
                    lap[k] = 0;
                    continue;
                }
                const c = h[k]!;
                const l = i > 0 && D[k - 1]! ? h[k - 1]! : c,
                    r = i < N - 1 && D[k + 1]! ? h[k + 1]! : c;
                const b = j > 0 && D[k - N]! ? h[k - N]! : c,
                    t = j < N - 1 && D[k + N]! ? h[k + N]! : c;
                lap[k] = (l + r + b + t - 4 * c) * inv * inv;
            }
        // momentum
        for (let j = 0; j < N; j++)
            for (let i = 1; i < N; i++) {
                const f = j * (N + 1) + i;
                if (!fx[f]!) continue;
                const a = j * N + i - 1,
                    b = a + 1;
                u[f] = (u[f]! + dt * (-g * (h[b]! - h[a]!) * inv + sig * (lap[b]! - lap[a]!) * inv)) * keep;
            }
        for (let j = 1; j < N; j++)
            for (let i = 0; i < N; i++) {
                const f = j * N + i;
                if (!fz[f]!) continue;
                const a = (j - 1) * N + i,
                    b = a + N;
                w[f] = (w[f]! + dt * (-g * (h[b]! - h[a]!) * inv + sig * (lap[b]! - lap[a]!) * inv)) * keep;
            }
        // continuity (and a slow pull of the mean level back to rest, which undoes clamping and finger losses)
        const corr = this.mean * Math.min(1, dt * 1.5);
        let sum = 0,
            cnt = 0;
        for (let j = 0; j < N; j++)
            for (let i = 0; i < N; i++) {
                const k = j * N + i;
                if (!D[k]!) continue;
                const fl = j * (N + 1) + i;
                const div = fx[fl + 1]! * u[fl + 1]! - fx[fl]! * u[fl]! + (fz[k + N]! * w[k + N]! - fz[k]! * w[k]!);
                let v = h[k]! - dt * div * inv - corr;
                if (v < -D[k] * 0.9) v = -D[k] * 0.9;
                else if (v > 0.45) v = 0.45;
                h[k] = v * this.damping[k]!;
                sum += h[k];
                cnt++;
            }
        this.mean = cnt ? sum / cnt : 0;
    }

    // Fade the finite simulation continuously into the surrounding open water.
    weight(x: number, z: number) {
        return 1 - smooth(HALF - 0.3, HALF, Math.hypot(x, z));
    }
    surfaceY(x: number, z: number) {
        const N = this.N,
            fx = (x + HALF) / GDX - 0.5,
            fz = (z + HALF) / GDX - 0.5;
        const i0 = clamp(Math.floor(fx), 0, N - 2),
            j0 = clamp(Math.floor(fz), 0, N - 2);
        const tx = clamp(fx - i0, 0, 1),
            tz = clamp(fz - j0, 0, 1),
            h = this.h,
            k = j0 * N + i0;
        return (
            this.level +
            this.weight(x, z) *
                ((h[k]! * (1 - tx) + h[k + 1]! * tx) * (1 - tz) + (h[k + N]! * (1 - tx) + h[k + N + 1]! * tx) * tz)
        );
    }
    // Splashes, pointer strokes and floating bodies add (vol > 0) or remove (vol < 0) a smooth volume profile.
    addVolume(x: number, z: number, vol: number, rad: number) {
        const N = this.N,
            h = this.h,
            D = this.D;
        const r = Math.max(rad, GDX * 1.5),
            s2 = r * r * 0.5;
        const i0 = Math.max(0, Math.floor((x - 2 * r + HALF) / GDX)),
            i1 = Math.min(N - 1, Math.ceil((x + 2 * r + HALF) / GDX));
        const j0 = Math.max(0, Math.floor((z - 2 * r + HALF) / GDX)),
            j1 = Math.min(N - 1, Math.ceil((z + 2 * r + HALF) / GDX));
        let wsum = 0;
        for (let j = j0; j <= j1; j++)
            for (let i = i0; i <= i1; i++) {
                if (!D[j * N + i]!) continue;
                const dx = -HALF + (i + 0.5) * GDX - x,
                    dz = -HALF + (j + 0.5) * GDX - z;
                wsum += Math.exp(-(dx * dx + dz * dz) / s2);
            }
        if (wsum < 1e-6) return;
        const amp = vol / (wsum * GDX * GDX);
        for (let j = j0; j <= j1; j++)
            for (let i = i0; i <= i1; i++) {
                const k = j * N + i;
                if (!D[k]!) continue;
                const dx = -HALF + (i + 0.5) * GDX - x,
                    dz = -HALF + (j + 0.5) * GDX - z;
                h[k] = clamp(h[k]! + amp * Math.exp(-(dx * dx + dz * dz) / s2), -D[k] * 0.9, 0.45);
            }
    }
    // a finger drawn through the water: a moving dent whose wake does the rest
    stir(x: number, z: number, speed: number, pathLength = 0.12) {
        const s = clamp(speed, 0, 3);
        const offshore = smooth(HALF - 0.5, HALF, Math.hypot(x, z));
        if (offshore > 0 && pathLength > 0) {
            this.ripples.set([x, z, 0, offshore * (0.38 + 0.2 * s)], this.nextRipple);
            this.nextRipple = (this.nextRipple + 4) % this.ripples.length;
        }
        // Integrate the swept path, so high-frequency pointer events do not excavate a trench.
        if (offshore < 1) this.addVolume(x, z, -0.00018 * (0.35 + s) * Math.min(1, pathLength / 0.12), 0.104);
    }
    pack() {
        const N = this.N,
            h = this.h,
            D = this.D,
            t = this.tex,
            T = this.T,
            inv = 0.5 / GDX;
        let e = 0;
        for (let j = 0; j < N; j++)
            for (let i = 0; i < N; i++) {
                const k = j * N + i,
                    c = h[k]!;
                const l = i > 0 && D[k - 1]! ? h[k - 1]! : c,
                    r = i < N - 1 && D[k + 1]! ? h[k + 1]! : c;
                const b = j > 0 && D[k - N]! ? h[k - N]! : c,
                    f = j < N - 1 && D[k + N]! ? h[k + N]! : c;
                const o = 4 * k;
                t[o] = c;
                t[o + 1] = (r - l) * inv;
                t[o + 2] = (f - b) * inv;
                t[o + 3] = T[k]!;
                e += c * c;
            }
        for (let i = 0; i < this.ripples.length; i += 4)
            e += this.ripples[i + 3]! ** 2 * Math.exp(-2 * this.ripples[i + 2]!);
        this.energy = e;
    }
    bad() {
        for (let k = 0; k < this.h.length; k += 7) if (!Number.isFinite(this.h[k]!)) return true;
        return false;
    }
}
const WATER_H = 1 / 240;
export class World {
    weather: ScenePalette = "lagoon";

    readonly water = new Water();

    accW = 0;
    reduced = false;
    time = 0;
    shimmer = 0;
    wind = 0.28;
    clarity = 0.6;
    light = 0.65;
    windClock = 0;
    rainClock = 0;

    /**
     * Tide displacement in metres relative to the calm waterline.
     */
    get tide() {
        return this.water.level - WL0;
    }

    setTide(v: number) {
        this.water.setLevel(WL0 + v);
    }

    // A broad swell lifts the whole raft. The same three wave trains drive the water mesh.
    surfaceY(x: number, z: number) {
        const t = this.reduced ? 0 : this.time;
        const sea = (this.weather === "raspberry" ? 0.166 : 0.106) * this.wind;
        const swell =
            Math.sin(x * 0.62 + z * 1.18 - 1.62 * t) +
            0.41 * Math.sin(x * 1.99 - z * 0.67 - 2.15 * t) +
            0.77 * Math.sin(x * 0.54 - z * 0.39 - 1.21 * t);
        return this.water.surfaceY(x, z) + sea * swell * (1 - smooth(12, 29, Math.hypot(x, z)));
    }

    // Sample the two pontoons and the ends of the deck. Keep a single rigid plane
    // for the sailcloth, struts and airship rather than deforming them on each ripple.
    campPose(): Vec4 {
        const west = this.surfaceY(-0.98, 0),
            east = this.surfaceY(0.98, 0);
        const front = this.surfaceY(0, 0.69),
            aft = this.surfaceY(0, -0.69);
        return [(west + east + front + aft) * 0.25 - WL0, (east - west) / 1.96, (front - aft) / 1.38, 0];
    }

    reset() {
        this.water.reset();
        this.windClock = 0;
        this.rainClock = 0;

        this.accW = 0;
    }
    advance(dt: number) {
        // Feed wind and showers into the water before integrating the next step.
        this.windClock += dt;
        if (this.windClock > 0.14 && this.wind > 0) {
            this.windClock = 0;
            this.water.addVolume(-1.75, Math.sin(this.time * 0.63) * 1.17, -(this.wind ** 2) * 0.00043, 0.13);
        }
        if (this.weather === "raspberry") {
            this.rainClock += dt;
            if (this.rainClock > 0.055) {
                this.rainClock = 0;
                const x = Math.sin(this.time * 2.3) * 1.35,
                    z = Math.cos(this.time * 1.7) * 1.35;
                this.water.addVolume(x, z, -0.000124, 0.067);
            }
        }

        this.time += dt;
        this.accW += dt;
        for (let i = 0; i < this.water.ripples.length; i += 4) {
            if (this.water.ripples[i + 3]) {
                this.water.ripples[i + 2] = this.water.ripples[i + 2]! + dt;
                if (this.water.ripples[i + 2]! > 3) this.water.ripples[i + 3] = 0;
            }
        }
        // a faint shimmer so the caustics never quite stand still (not with reduced motion)
        if (!this.reduced) {
            this.shimmer -= dt;
            if (this.shimmer <= 0) {
                this.shimmer = 0.35 + Math.random() * 0.5;
                const x = (Math.random() * 2 - 1) * (HALF - 0.2),
                    z = (Math.random() * 2 - 1) * (HALF - 0.2);
                if (terrainH(x, z) < this.water.level - 0.1)
                    this.water.addVolume(x, z, (Math.random() < 0.5 ? -1 : 1) * 0.00022, 0.07);
            }
        }
        let m = 0;
        while (this.accW >= WATER_H && m < 12) {
            this.water.step(WATER_H);
            this.accW -= WATER_H;
            m++;
        }
        if (m >= 12) this.accW = 0;
    }
    bad() {
        return this.water.bad();
    }
}
