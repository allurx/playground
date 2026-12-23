/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Vec2, type Vec3, type Matrix, clamp, smooth, lerp } from "./math.ts";
import { GN, terrainGrid, WL0, GDX, RIPPLE_COUNT, HALF, terrainH } from "./terrain.ts";

export type ScenePalette = "lagoon" | "raspberry" | "lime" | "sunset";
export interface WaterSample {
    h: number;
    u: number;
    w: number;
    gx: number;
    gz: number;
}
interface BoatState {
    x: number;
    z: number;
    angle: number;
    held: boolean;
    vx: number;
    vz: number;
    roll: number;
    rollV: number;
    pitch: number;
    pitchV: number;
    risk: number;
    capsized: boolean;
    flipSign: number;
    splashed: boolean;
}
interface RaftState {
    x: number;
    z: number;
    y: number;
    rx: number;
    rz: number;
}
interface SealBase {
    x: number;
    z: number;
    y: number;
    vx: number;
    vz: number;
    vy: number;
    angle: number;
    roll: number;
    risk: number;
    age: number;
    stroke: number;
    dir: Vec2;
}
type SealState = SealBase & ({ mode: "raft" | "swim" } | { mode: "slip" | "fall"; start: Vec3; rollSign: number });
export type SealMode = SealState["mode"];
interface Splash {
    age: number;
    p: Vec3;
}
// Heights live at cell centres, velocities on cell faces (staggered grid). Wave speed is sqrt(g·depth), so waves
// slow down and steepen over the sandbar and around the island. A small surface-tension term makes short ripples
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
    sample(x: number, z: number, out: Partial<WaterSample>): WaterSample {
        const N = this.N;
        const fx = (x + HALF) / GDX - 0.5,
            fz = (z + HALF) / GDX - 0.5;
        const i0 = clamp(Math.floor(fx), 0, N - 2),
            j0 = clamp(Math.floor(fz), 0, N - 2);
        const tx = clamp(fx - i0, 0, 1),
            tz = clamp(fz - j0, 0, 1),
            h = this.h;
        const k = j0 * N + i0;
        out.h = (h[k]! * (1 - tx) + h[k + 1]! * tx) * (1 - tz) + (h[k + N]! * (1 - tx) + h[k + N + 1]! * tx) * tz;
        out.gx = ((h[k + 1]! - h[k]!) * (1 - tz) + (h[k + N + 1]! - h[k + N]!) * tz) / GDX;
        out.gz = ((h[k + N]! - h[k]!) * (1 - tx) + (h[k + N + 1]! - h[k + 1]!) * tx) / GDX;
        const ic = clamp(Math.round(fx), 0, N - 1),
            jc = clamp(Math.round(fz), 0, N - 1);
        out.u = 0.5 * (this.u[jc * (N + 1) + ic]! + this.u[jc * (N + 1) + ic + 1]!);
        out.w = 0.5 * (this.w[jc * N + ic]! + this.w[(jc + 1) * N + ic]!);
        const w = this.weight(x, z);
        out.h *= w;
        out.gx *= w;
        out.gz *= w;
        out.u *= w;
        out.w *= w;
        return out as WaterSample;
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
class BayObjects {
    boat: BoatState;
    raft: RaftState;
    seal: SealState;
    splashes: [Splash, Splash];

    constructor() {
        this.boat = {
            x: 0.87,
            z: 0.55,
            angle: -0.55,
            held: false,
            vx: 0,
            vz: 0,
            roll: 0,
            rollV: 0,
            pitch: 0,
            pitchV: 0,
            risk: 0,
            capsized: false,
            flipSign: 1,
            splashed: false,
        };
        this.raft = { x: -1.03, z: 0.39, y: WL0, rx: 0, rz: 0 };
        this.seal = {
            mode: "raft",
            x: -1.03,
            z: 0.39,
            y: WL0 + 0.049,
            vx: 0,
            vz: 0,
            vy: 0,
            angle: 0.3,
            roll: 0,
            risk: 0,
            age: 0,
            stroke: 0,
            dir: [-1, 0],
        };
        this.splashes = [
            { age: 10, p: [0, 0, 0] },
            { age: 10, p: [0, 0, 0] },
        ];
    }
    whalePose(time: number, level: number) {
        const t = time * 0.18 + 0.64,
            dx = 0.61 * Math.cos(t),
            dz = -0.216 * Math.sin(t);
        // Surface while crossing the channel. Keep the tight turns by the ice below the waterline.
        const breath = smooth(0.78, 0.996, Math.abs(Math.cos(t)));
        return {
            x: Math.sin(t) * 0.61,
            z: 1.394 + Math.cos(t) * 0.216,
            y: level - 0.305 + Math.sin(time * 0.7) * 0.029 + 0.324 * breath,
            angle: Math.atan2(-dz, dx),
        };
    }
    seaReading(W: Water, x: number, z: number) {
        const s = W.sample(x, z, {}),
            r = 0.15;
        // Average across the hull, so a single noisy grid slope cannot overturn it.
        const gx = (W.surfaceY(x + r, z) - W.surfaceY(x - r, z)) / (2 * r);
        const gz = (W.surfaceY(x, z + r) - W.surfaceY(x, z - r)) / (2 * r);
        const danger = Math.abs(s.h) * 0.8 + Math.max(0, Math.hypot(gx, gz) - 0.22) * 0.13;
        return { h: s.h, u: s.u, w: s.w, gx, gz, danger };
    }
    splash(W: Water, slot: 0 | 1, x: number, z: number, strength: number) {
        this.splashes[slot] = { age: 0, p: [x, W.surfaceY(x, z), z] };
        W.addVolume(x, z, -strength, 0.1);
        W.addVolume(x, z, strength, 0.22);
    }
    // A change of tide moves the raft and its passenger even while time is paused.
    alignRaft(W: Water, time: number) {
        const raft = this.raft;
        raft.x = -1.03 + Math.sin(time * 0.18 + 7) * 0.025;
        raft.z = 0.39 + Math.cos(time * 0.2 + 7) * 0.022;
        const rw = this.seaReading(W, raft.x, raft.z);
        raft.y = W.level + rw.h;
        raft.rx = clamp(Math.atan(rw.gz) * 0.7, -0.5, 0.5);
        raft.rz = clamp(-Math.atan(rw.gx) * 0.7, -0.5, 0.5);
        if (this.seal.mode === "raft") {
            this.seal.x = raft.x;
            this.seal.z = raft.z;
            this.seal.y = raft.y + 0.049;
        }
        return rw;
    }
    advance(W: Water, dt: number, time: number) {
        const raft = this.raft,
            seal = this.seal,
            b = this.boat;
        const rw = this.alignRaft(W, time);
        const n = Math.max(1, Math.ceil(dt * 120)),
            h = dt / n;
        for (let i = 0; i < n; i++) {
            for (const splash of this.splashes) splash.age += h;
            const bw = this.seaReading(W, b.x, b.z),
                ca = Math.cos(b.angle),
                sa = Math.sin(b.angle);
            const roll = -Math.atan(bw.gx * ca - bw.gz * sa) * 0.75;
            const pitch = Math.atan(bw.gx * sa + bw.gz * ca) * 0.6;
            b.risk = clamp(b.risk + h * (b.held ? -0.8 : bw.danger > 0.1 ? (bw.danger - 0.1) * 12 : -0.75), 0, 0.4);
            if (!b.capsized && !b.held && b.risk > 0.14) {
                b.capsized = true;
                b.flipSign = Math.sign(roll || bw.u || 1);
            }
            const target = b.capsized ? b.flipSign * Math.PI + roll * 0.16 : roll;
            b.rollV = clamp(b.rollV + ((target - b.roll) * 24 - b.rollV * 7.2) * h, -5.5, 5.5);
            b.roll += b.rollV * h;
            b.pitchV += (pitch - b.pitch) * 28 * h - b.pitchV * 8 * h;
            b.pitch += b.pitchV * h;
            if (b.capsized && !b.splashed && Math.abs(b.roll) > Math.PI * 0.48) {
                b.splashed = true;
                this.splash(W, 1, b.x, b.z, 0.0008);
            }
            if (!b.held) {
                b.vx = clamp(b.vx + (clamp(bw.u, -1, 1) * 0.18 - bw.gx * 0.025 - b.vx * 1.5) * h, -0.22, 0.22);
                b.vz = clamp(b.vz + (clamp(bw.w, -1, 1) * 0.18 - bw.gz * 0.025 - b.vz * 1.5) * h, -0.22, 0.22);
                const radius = Math.hypot(b.x, b.z);
                const drift = (Math.max(0, radius - HALF) * 0.53 * h) / Math.max(1, radius);
                const x = b.x + b.vx * h - b.x * drift,
                    z = b.z + b.vz * h - b.z * drift;
                if (terrainH(x, z) < W.level - 0.12) {
                    b.x = x;
                    b.z = z;
                } else {
                    b.vx *= 0.4;
                    b.vz *= 0.4;
                }
            } else {
                b.vx = 0;
                b.vz = 0;
            }
            if (seal.mode === "raft") {
                seal.risk = clamp(seal.risk + h * (rw.danger > 0.09 ? (rw.danger - 0.09) * 12 : -0.8), 0, 0.4);
                if (seal.risk > 0.12) {
                    let dx = -rw.gx,
                        dz = -rw.gz,
                        len = Math.hypot(dx, dz);
                    if (len < 0.1) {
                        dx = -0.8;
                        dz = 0.6;
                        len = 1;
                    }
                    dx /= len;
                    dz /= len;
                    const ox = raft.x + 0.25,
                        oz = raft.z + 0.39,
                        ol = Math.hypot(ox, oz);
                    if ((dx * ox) / ol + (dz * oz) / ol < 0.3) {
                        dx = ox / ol;
                        dz = oz / ol;
                    }
                    if (terrainH(raft.x + dx * 0.45, raft.z + dz * 0.45) > W.level - 0.15) {
                        dx = -0.8;
                        dz = 0.6;
                    }
                    Object.assign(seal, {
                        dir: [dx, dz],
                        mode: "slip",
                        age: 0,
                        start: [seal.x, seal.y, seal.z],
                        rollSign: dx < 0 ? 1 : -1,
                    });
                    seal.angle = Math.atan2(-dz, dx);
                }
            } else if (seal.mode === "slip") {
                seal.age += h;
                const t = clamp(seal.age / 0.38, 0, 1),
                    travel = 0.34 * smooth(0, 1, t);
                seal.x = seal.start[0] + seal.dir[0] * travel;
                seal.z = seal.start[2] + seal.dir[1] * travel;
                seal.y = lerp(seal.start[1], W.surfaceY(seal.x, seal.z) + 0.015, t);
                seal.roll = seal.rollSign * t * 0.85;
                if (t === 1) {
                    Object.assign(seal, { mode: "fall" });
                    seal.age = 0;
                    seal.vx = seal.dir[0] * 0.52;
                    seal.vz = seal.dir[1] * 0.52;
                    seal.vy = -0.25;
                }
            } else if (seal.mode === "fall") {
                seal.age += h;
                seal.x += seal.vx * h;
                seal.z += seal.vz * h;
                seal.vy -= 2.8 * h;
                seal.y += seal.vy * h;
                seal.roll += seal.rollSign * 2 * h;
                if (seal.y < W.surfaceY(seal.x, seal.z) - 0.07 || seal.age > 0.8) {
                    Object.assign(seal, { mode: "swim" });
                    seal.age = 0;
                    seal.vy = 0;
                    this.splash(W, 0, seal.x, seal.z, 0.0012);
                }
            } else {
                seal.age += h;
                const sw = this.seaReading(W, seal.x, seal.z);
                const y = W.level + sw.h - 0.075;
                seal.vy = clamp(seal.vy + ((y - seal.y) * 40 - seal.vy * 9) * h, -1.3, 1.3);
                seal.y += seal.vy * h;
                // Active swimming, with a turn back towards the island when the seal ventures offshore.
                const fx = Math.cos(seal.angle),
                    fz = -Math.sin(seal.angle);
                let sx = fx + Math.sin(seal.age * 0.6) * fz * 0.12 * h,
                    sz = fz - Math.sin(seal.age * 0.6) * fx * 0.12 * h;
                const margin = HALF - 0.65;
                if (Math.abs(seal.x) > margin) sx -= Math.sign(seal.x) * (Math.abs(seal.x) - margin) * 7;
                if (Math.abs(seal.z) > margin) sz -= Math.sign(seal.z) * (Math.abs(seal.z) - margin) * 7;
                const aheadX = seal.x + fx * 0.45,
                    aheadZ = seal.z + fz * 0.45;
                if (terrainH(aheadX, aheadZ) > W.level - 0.2) {
                    sx += (seal.x + 0.25) * 2;
                    sz += (seal.z + 0.39) * 2;
                }
                const heading = Math.atan2(-sz, sx),
                    turn = Math.atan2(Math.sin(heading - seal.angle), Math.cos(heading - seal.angle));
                seal.angle += clamp(turn, -1.8 * h, 1.8 * h);
                seal.stroke += h * 7.2;
                const speed = 0.14 + 0.035 * Math.sin(seal.stroke) * Math.sin(seal.stroke);
                seal.vx += (Math.cos(seal.angle) * speed + clamp(sw.u, -1, 1) * 0.018 - seal.vx) * h * 4;
                seal.vz += (-Math.sin(seal.angle) * speed + clamp(sw.w, -1, 1) * 0.018 - seal.vz) * h * 4;
                const x = clamp(seal.x + seal.vx * h, -HALF + 0.2, HALF - 0.2),
                    z = clamp(seal.z + seal.vz * h, -HALF + 0.2, HALF - 0.2);
                if (terrainH(x, z) < W.level - 0.14) {
                    seal.x = x;
                    seal.z = z;
                } else {
                    seal.vx *= 0.3;
                    seal.vz *= 0.3;
                    seal.angle += h * 1.8;
                }
                seal.roll *= Math.exp(-4 * h);
            }
        }
    }
}

const WATER_H = 1 / 240;
export class World {
    weather: ScenePalette = "lagoon";

    readonly water = new Water();
    objects = new BayObjects();

    accW = 0;
    reduced = false;
    time = 0;
    shimmer = 0;
    wind = 0.18;
    clarity = 0.6;
    light = 0.65;
    windClock = 0;
    snowClock = 0;

    /**
     * Tide displacement in metres relative to the calm waterline.
     */
    get tide() {
        return this.water.level - WL0;
    }

    setTide(v: number) {
        const level = WL0 + v;
        const delta = level - this.water.level;
        this.water.setLevel(level);
        const seal = this.objects.seal;
        if (seal.mode !== "raft") {
            seal.y += delta;
            if (seal.mode === "slip") seal.start[1] += delta;
        }
        this.objects.alignRaft(this.water, this.time);
    }
    reset() {
        this.water.reset();
        this.objects = new BayObjects();
        this.objects.alignRaft(this.water, this.time);
        this.windClock = 0;
        this.snowClock = 0;

        this.accW = 0;
    }
    advance(dt: number) {
        // Feed wind and snowfall into the water before integrating the next step.
        this.windClock += dt;
        if (this.windClock > 0.14 && this.wind > 0) {
            this.windClock = 0;
            this.water.addVolume(-1.75, Math.sin(this.time * 0.63) * 1.17, -(this.wind ** 2) * 0.00043, 0.13);
        }
        if (this.weather === "raspberry") {
            this.snowClock += dt;
            if (this.snowClock > 0.055) {
                this.snowClock = 0;
                const x = Math.sin(this.time * 2.3) * 1.35,
                    z = Math.cos(this.time * 1.7) * 1.35;
                this.water.addVolume(x, z, -0.00029, 0.124);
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
        this.objects.advance(this.water, dt, this.time);
    }
    bad() {
        return this.water.bad();
    }
}
