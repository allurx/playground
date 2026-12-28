/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { World } from "../src/simulation.ts";
import { HALF } from "../src/terrain.ts";

function calmSea() {
    const world = new World();
    world.reduced = true;
    world.wind = 0;
    return world;
}

await test("tide lifts the shelter immediately and preserves the tilt of the raft", () => {
    const world = new World();
    world.advance(1 / 60);
    const before = world.campPose();
    const time = world.time;
    for (const tide of [0.1, -0.1, 0]) {
        world.setTide(tide);
        const pose = world.campPose();
        assert.equal(world.time, time);
        assert.ok(Math.abs(pose[0] - before[0] - tide) < 1e-6);
        assert.ok(Math.abs(pose[1] - before[1]) < 1e-6);
        assert.ok(Math.abs(pose[2] - before[2]) < 1e-6);
    }
});

await test("reset clears motion and keeps the selected weather and tide", () => {
    const world = calmSea();
    world.weather = "sunset";
    world.setTide(0.1);
    const { water } = world;
    const level = water.level;
    water.stir(0.87, 0.55, 1);
    world.advance(1 / 60);
    assert.notEqual(water.surfaceY(0.87, 0.55), level);

    world.reset();
    assert.equal(world.weather, "sunset");
    assert.equal(water.level, level);
    assert.ok(Math.abs(world.campPose()[0] - 0.1) < 1e-6);
    world.advance(1 / 60);
    assert.equal(water.surfaceY(0.87, 0.55), level);
});

await test("a local stir propagates smoothly and repeated draws at the same time are stable", () => {
    const world = calmSea();
    const { water } = world;
    water.stir(0, 1.5, 1);
    let previous = water.surfaceY(0, 1.5);
    const depth = water.level - previous;
    assert.ok(depth > 0);
    let amplitude = 0;
    for (let frame = 0; frame < 30; frame++) {
        world.advance(1 / 60);
        const height = water.surfaceY(0, 1.5);
        assert.ok(Math.abs(height - previous) < depth);
        previous = height;
        amplitude = Math.max(amplitude, Math.abs(water.surfaceY(0.4, 1.5) - water.level));
    }
    assert.ok(amplitude > depth * 0.01 && amplitude < depth);

    water.pack();
    assert.ok(water.tex.every(Number.isFinite));
    const texture = water.tex.slice();
    const pose = world.campPose();
    water.pack();
    assert.deepEqual(water.tex, texture);
    assert.deepEqual(world.campPose(), pose);
});

await test("a continuous stroke displaces comparable water at different pointer event rates", () => {
    function stroke(steps: number) {
        const { water } = calmSea();
        for (let i = 1; i <= steps; i++) {
            water.stir(-0.13 + (0.76 * i) / steps, 1.36 + (0.24 * i) / steps, 3, Math.hypot(0.76, 0.24) / steps);
        }
        return water.level - water.surfaceY(0.25, 1.48);
    }
    const coarse = stroke(20);
    assert.ok(coarse > 0.005 && coarse < 0.09);
    assert.ok(Math.abs(stroke(160) - coarse) < 0.005);
});

await test("offshore ripples expire without changing the local water level", () => {
    const world = calmSea();
    const { water } = world;
    const x = HALF + 2;
    water.stir(x, 0.54, 1);
    world.advance(1 / 60);
    water.pack();
    assert.equal(water.surfaceY(x, 0.54), water.level);
    assert.ok(water.energy > 0);
    for (let i = 0; i < 61; i++) world.advance(0.05);
    water.pack();
    assert.equal(water.energy, 0);
});
