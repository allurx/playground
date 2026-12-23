/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];
// Geometry colors and coordinate helpers read initialized fixed-width numeric components.
export type Vector = readonly number[];
export type Matrix = Float32Array<ArrayBuffer>;
export type Matrix4 = Matrix & Record<0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15, number>;
export const AXES2 = [0, 1] as const;
export const AXES3 = [0, 1, 2] as const;
export const TAU = Math.PI * 2;
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
};

export function makeRng(seed: number) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const v3 = {
    add: (a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a: Readonly<Vec3>, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s],
    madd: (a: Readonly<Vec3>, b: Readonly<Vec3>, s: number): Vec3 => [
        a[0] + b[0] * s,
        a[1] + b[1] * s,
        a[2] + b[2] * s,
    ],
    dot: (a: Readonly<Vec3>, b: Readonly<Vec3>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ],
    len: (a: Readonly<Vec3>) => Math.hypot(a[0], a[1], a[2]),
    dist: (a: Readonly<Vec3>, b: Readonly<Vec3>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
    norm: (a: Readonly<Vec3>): Vec3 => {
        const l = Math.hypot(a[0], a[1], a[2]) || 1;
        return [a[0] / l, a[1] / l, a[2] / l];
    },
    lerp: (a: Readonly<Vec3>, b: Readonly<Vec3>, t: number): Vec3 => [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ],
};

// 4x4 matrices, column-major Float32Array(16)
export const M4 = {
    perspective(fovy: number, aspect: number, near: number, far: number) {
        const f = 1 / Math.tan(fovy / 2),
            m = new Float32Array(16) as Matrix4;
        m[0] = f / aspect;
        m[5] = f;
        m[10] = far / (near - far);
        m[11] = -1;
        m[14] = (far * near) / (near - far);
        return m;
    },
    lookAt(eye: Readonly<Vec3>, at: Readonly<Vec3>, up: Readonly<Vec3>) {
        const z = v3.norm(v3.sub(eye, at)),
            x = v3.norm(v3.cross(up, z)),
            y = v3.cross(z, x),
            m = new Float32Array(16) as Matrix4;
        m[0] = x[0];
        m[4] = x[1];
        m[8] = x[2];
        m[1] = y[0];
        m[5] = y[1];
        m[9] = y[2];
        m[2] = z[0];
        m[6] = z[1];
        m[10] = z[2];
        m[12] = -v3.dot(x, eye);
        m[13] = -v3.dot(y, eye);
        m[14] = -v3.dot(z, eye);
        m[15] = 1;
        return m;
    },
    mul(a: Matrix4, b: Matrix4) {
        const m = new Float32Array(16) as Matrix4;
        for (let c = 0; c < 4; c++)
            for (let r = 0; r < 4; r++) {
                let s = 0;
                for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!;
                m[c * 4 + r] = s;
            }
        return m;
    },
    invert(m: Matrix4) {
        const a = m,
            inv = new Float32Array(16) as Matrix4;
        const b00 = a[0] * a[5] - a[1] * a[4],
            b01 = a[0] * a[6] - a[2] * a[4],
            b02 = a[0] * a[7] - a[3] * a[4];
        const b03 = a[1] * a[6] - a[2] * a[5],
            b04 = a[1] * a[7] - a[3] * a[5],
            b05 = a[2] * a[7] - a[3] * a[6];
        const b06 = a[8] * a[13] - a[9] * a[12],
            b07 = a[8] * a[14] - a[10] * a[12],
            b08 = a[8] * a[15] - a[11] * a[12];
        const b09 = a[9] * a[14] - a[10] * a[13],
            b10 = a[9] * a[15] - a[11] * a[13],
            b11 = a[10] * a[15] - a[11] * a[14];
        let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
        if (!det) return inv;
        det = 1 / det;
        inv[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det;
        inv[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det;
        inv[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det;
        inv[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
        inv[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det;
        inv[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det;
        inv[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det;
        inv[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * det;
        inv[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det;
        inv[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det;
        inv[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det;
        inv[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
        inv[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det;
        inv[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det;
        inv[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det;
        inv[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * det;
        return inv;
    },
    apply(m: Matrix4, p: Readonly<Vec3> | Readonly<Vec4>): Vec4 {
        const x = p[0],
            y = p[1],
            z = p[2],
            w = p.length === 4 ? p[3] : 1;
        return [
            m[0] * x + m[4] * y + m[8] * z + m[12] * w,
            m[1] * x + m[5] * y + m[9] * z + m[13] * w,
            m[2] * x + m[6] * y + m[10] * z + m[14] * w,
            m[3] * x + m[7] * y + m[11] * z + m[15] * w,
        ];
    },
};
export function ortho(l: number, r: number, b: number, t: number, n: number, f: number) {
    const m = new Float32Array(16) as Matrix4;
    m[0] = 2 / (r - l);
    m[5] = 2 / (t - b);
    m[10] = 1 / (n - f);
    m[12] = -(r + l) / (r - l);
    m[13] = -(t + b) / (t - b);
    m[14] = n / (n - f);
    m[15] = 1;
    return m;
}
