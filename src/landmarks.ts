/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { Group, MathUtils, type Vector2 } from "three";
import { element } from "../shared/controls.ts";
import { createHighlands } from "./highlands.ts";
import { createOcean } from "./ocean.ts";
import { createFlyingFish } from "./flight.ts";

function waterWorld() {
    const ocean = createOcean();
    const school = createFlyingFish();
    const group = new Group();
    group.add(ocean.group, school.group);
    return {
        group,
        update(time: number) {
            ocean.update(time);
            school.update(time);
        },
    };
}

export function createLandmarks(requestFrame: () => void) {
    const worlds = [
        { id: "bay", model: waterWorld(), effect: "wave" },
        { id: "island", model: createHighlands(requestFrame), effect: "sun" },
    ] as const;
    const places = worlds.map((world) => ({
        ...world,
        link: element(".work." + world.id, HTMLAnchorElement),
        radius: 0,
    }));
    // Lay the route across the diagonal in portrait. Only depth and the
    // projected size of each planet change as the viewer travels between them.
    function frame(
        width: number,
        height: number,
        travel: number,
        time: number,
        turn: Vector2,
        gaze: Vector2,
        zoom: number
    ) {
        const ratio = width / height;
        const stack = 1 - MathUtils.smoothstep(ratio, 0.55, 1.48);
        const angle = 0.29 + stack * 0.86;
        const dx = Math.cos(angle),
            dy = Math.sin(angle);
        const space = Math.min(1, width / (15.25 + 17.69 * dx), height / (15.25 + 17.09 * dy));
        const separation = Math.min(19, 15.74 + Math.max(0, Math.max(width, height) - 37) * 0.17);
        for (const [i, place] of places.entries()) {
            const near = 1 - Math.abs(i - travel);
            const sign = i === 0 ? -1 : 1;
            const along = sign * (separation * 0.5 + 1.43 - 2.86 * near) * space;
            const planet = place.model.group;
            place.radius = (4.69 + 3.39 * near) * space * zoom;
            planet.scale.setScalar(place.radius / 10);
            planet.position.set(dx * along, dy * along, 5 * near - 2.5);
            planet.rotation.set(
                turn.y * 0.37 + 0.03 * gaze.y,
                turn.x * 0.41 + 0.065 * gaze.x + 0.099 * Math.sin(time * 0.19 + i * 0.4),
                0.014 * Math.sin(time * 0.27)
            );
            place.model.update(time);
        }
    }
    return { places, frame };
}
export type Landmark = ReturnType<typeof createLandmarks>["places"][number];
