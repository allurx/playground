/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { cam, CAM0, pickAt, updateCamera, view } from "../src/camera.ts";
import { M4, type Vec3 } from "../src/math.ts";
import { World } from "../src/simulation.ts";

await test("solid scenery blocks stirring at the surface and from overhead", () => {
    const world = new World();
    const { level } = world.water;
    const flightDeck: Vec3 = [1.035, 1.65, 0.127];
    const roof: Vec3 = [-0.48, 2.32, -0.45];
    const channel: Vec3 = [0, level, 0.61];

    function pick(point: Vec3) {
        const [x, y, , w] = M4.apply(view.vp, point);
        return pickAt(((1 + x / w) * view.w) / 2, ((1 - y / w) * view.h) / 2, world).kind;
    }

    const [lift, pitch, roll] = world.campPose();
    const screens = [
        [390, 844],
        [844, 390],
        [1000, 800],
    ] as const;
    const edges = [
        [1.565, 1.635, 0.408],
        [1.55, 1.5, 0.55],
    ] as const;
    for (const [width, height] of screens) {
        updateCamera(width, height, 1);
        // The nose and the outer plank used to let the ray through to the water.
        for (const [x, y, z] of edges) {
            assert.equal(pick([x, y + lift + pitch * x + roll * z, z]), "orbit");
        }
        assert.equal(pick([1.764, level, 0.745]), "water");
    }

    updateCamera(1000, 800, 1);
    assert.equal(pick(roof), "orbit");
    assert.equal(pick([0.06, level, 0.09]), "orbit");
    assert.equal(pick(flightDeck), "orbit");
    assert.equal(pick(channel), "water");

    cam.az -= Math.PI;
    updateCamera(1000, 800, 1);
    assert.equal(pick(flightDeck), "orbit");
    assert.equal(pick(channel), "orbit");

    cam.el = 1.3;
    updateCamera(800, 1000, 0.6);
    assert.equal(pick(roof), "orbit");
    assert.equal(pick([-0.5, 2.01, -0.61]), "orbit");
    assert.equal(pick(flightDeck), "orbit");
    assert.equal(pick(channel), "water");
});

await test("a low-angle stir in a shower lands on the wave beneath the pointer", () => {
    const world = new World();
    world.weather = "raspberry";
    world.time = 22.23;
    Object.assign(cam, CAM0, { el: 0.056 });
    updateCamera(1280, 800, 1);

    const hit = pickAt(300, 400, world);
    assert.equal(hit.kind, "water");
    const [x, , z] = hit.q;
    const [u, v, , w] = M4.apply(view.vp, [x, world.surfaceY(x, z), z]);
    assert.ok(Math.abs(((1 + u / w) * view.w) / 2 - 300) < 1);
    assert.ok(Math.abs(((1 - v / w) * view.h) / 2 - 400) < 1);
});
