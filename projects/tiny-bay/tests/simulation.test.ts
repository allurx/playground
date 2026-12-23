/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { BayMesh, OBJECT_VERTEX_FLOATS } from "../src/models.ts";
import { World } from "../src/simulation.ts";
import { HALF } from "../src/terrain.ts";

function calmBay() {
    const world = new World();
    world.reduced = true;
    world.wind = 0;
    return world;
}

await test("changing tide while paused immediately moves the floes, seal and boat with the water", () => {
    const world = calmBay();
    const mesh = new BayMesh();
    world.advance(1 / 60);
    mesh.updateVertices(world);
    const { water, time } = world;
    const level = water.level;
    const before = mesh.vertices.slice();
    const floating = ["floe", "raft", "raftSeal", "boat"];
    const parts = mesh.parts.filter(({ kind }) => floating.includes(kind));
    assert.deepEqual(new Set(parts.map(({ kind }) => kind)), new Set(floating));

    for (const tide of [0.1, -0.1, 0]) {
        world.setTide(tide);
        mesh.updateVertices(world);
        assert.equal(world.time, time);
        assert.equal(water.level, level + tide);
        const { raft, seal } = world.objects;
        assert.equal(raft.y, water.surfaceY(raft.x, raft.z));
        assert.equal(seal.mode, "raft");
        assert.ok(seal.y > raft.y);
        // Compare vertical displacement so the test does not depend on the shape of each model.
        for (const { kind, start, end } of parts) {
            let error = 0;
            for (let i = start; i < end; i++) {
                const y = i * OBJECT_VERTEX_FLOATS + 1;
                const initial = before[y],
                    current = mesh.vertices[y];
                assert.ok(initial !== undefined && current !== undefined);
                error = Math.max(error, Math.abs(current - initial - tide));
            }
            assert.ok(error < 1e-6, `${kind} missed the waterline by ${error} m`);
        }
    }
});

await test("reset clears motion and keeps the selected weather and tide", () => {
    const world = calmBay();
    world.weather = "sunset";
    world.setTide(0.1);
    const { water } = world;
    const level = water.level;
    const boat = { ...world.objects.boat };
    world.objects.boat.held = true;
    water.stir(boat.x, boat.z, 1);
    world.advance(1 / 60);
    assert.notEqual(water.surfaceY(boat.x, boat.z), level);

    world.reset();
    assert.equal(world.weather, "sunset");
    assert.equal(water.level, level);
    assert.equal(world.objects.raft.y, level);
    assert.deepEqual(world.objects.boat, boat);
    world.advance(1 / 60);
    assert.equal(water.surfaceY(boat.x, boat.z), level);
});

await test("a local stir propagates smoothly and repeated draws at the same time are stable", () => {
    const world = calmBay();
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

    const mesh = new BayMesh();
    water.pack();
    mesh.updateVertices(world);
    assert.ok(water.tex.every(Number.isFinite));
    const texture = water.tex.slice();
    const vertices = mesh.vertices.slice();
    water.pack();
    mesh.updateVertices(world);
    assert.deepEqual(water.tex, texture);
    assert.deepEqual(mesh.vertices, vertices);
});

await test("a continuous stroke displaces comparable water at different pointer event rates", () => {
    function stroke(steps: number) {
        const { water } = calmBay();
        for (let i = 1; i <= steps; i++) {
            water.stir(-0.13 + (0.76 * i) / steps, 1.36 + (0.24 * i) / steps, 3, Math.hypot(0.76, 0.24) / steps);
        }
        return water.level - water.surfaceY(0.25, 1.48);
    }
    const coarse = stroke(20);
    assert.ok(coarse > 0.005 && coarse < 0.09);
    assert.ok(Math.abs(stroke(160) - coarse) < 0.005);
});

await test("a boat dragged beyond the shallows returns gradually and offshore ripples expire", () => {
    const world = calmBay();
    const {
        water,
        objects: { boat },
    } = world;
    boat.x = HALF + 2;
    boat.held = true;
    water.stir(boat.x, boat.z, 1);
    world.advance(1 / 60);
    water.pack();
    assert.equal(boat.x, HALF + 2);
    assert.equal(water.surfaceY(boat.x, boat.z), water.level);
    assert.ok(water.energy > 0);
    boat.held = false;
    world.advance(1 / 60);
    assert.ok(boat.x > HALF + 1.9 && boat.x < HALF + 2);
    for (let i = 0; i < 61; i++) world.advance(0.05);
    water.pack();
    assert.equal(water.energy, 0);
    assert.ok(boat.x < HALF + 1);
});
