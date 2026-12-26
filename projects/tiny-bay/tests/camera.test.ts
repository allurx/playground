/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { cam, pickAt, updateCamera, view } from "../src/camera.ts";
import { M4, type Vec3 } from "../src/math.ts";
import { World } from "../src/simulation.ts";

await test("the cabin and shoreline block picking through to water or a hidden boat at different elevations", () => {
    const world = new World();
    const { boat } = world.objects;
    const { level } = world.water;
    const hull: Vec3 = [boat.x, level + 0.04, boat.z];
    const roof: Vec3 = [-0.27, 2.19, -0.44];
    const channel: Vec3 = [0, level, 0.61];

    function pick(point: Vec3) {
        const [x, y, , w] = M4.apply(view.vp, point);
        return pickAt(((1 + x / w) * view.w) / 2, ((1 - y / w) * view.h) / 2, world).kind;
    }

    updateCamera(1000, 800, 1);
    assert.equal(pick(roof), "orbit");
    assert.equal(pick([0.06, level, 0.09]), "orbit");
    assert.equal(pick(hull), "boat");
    assert.equal(pick(channel), "water");

    cam.az -= Math.PI;
    updateCamera(1000, 800, 1);
    assert.equal(pick(hull), "orbit");
    assert.equal(pick(channel), "orbit");

    cam.el = 1.3;
    updateCamera(800, 1000, 0.6);
    assert.equal(pick(roof), "orbit");
    assert.equal(pick([-0.5, 2.01, -0.61]), "orbit");
    assert.equal(pick(hull), "boat");
    assert.equal(pick(channel), "water");
});
