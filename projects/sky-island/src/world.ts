/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { Group, MathUtils, Vector3 } from "three";
import { createKeel } from "./clockwork.ts";
import { createWest } from "./west.ts";
import { createEast } from "./east.ts";
import { createFlock } from "./wildlife.ts";
import { createHorizon } from "./horizon.ts";
import { createGarden } from "./garden.ts";
import { createSceneSurfaces } from "./surfaces.ts";
import { createTerrain } from "./terrain.ts";
import { createArch, createCascades } from "./uplands.ts";
import { createWindmill } from "./windmill.ts";

export interface Sight {
    name: string;
    icon: "mill" | "blossom" | "falls" | "lens" | "canopy" | "hull" | "bloom" | "gem" | "lava";
    object: Group;
    island: Group;
    center: Vector3;
    offset: Vector3;
    min: number;
    detail?: { name: string; delta: Vector3; offset: Vector3; min: number };
}

type Destination = ReturnType<typeof createEast>[number] | ReturnType<typeof createWest>[number];

function asSight(site: Destination, icon: Sight["icon"]): Sight {
    return { ...site, icon, object: site.group, island: site.group, center: site.group.position };
}

export async function createWorld() {
    const surfaces = await createSceneSurfaces();
    const terrain = createTerrain(surfaces);
    const garden = createGarden(surfaces);
    const mill = createWindmill(surfaces);

    const home = new Group();
    const keel = createKeel();
    const land = new Group();
    land.scale.set(3.024, 2.12, 2);
    mill.group.scale.x = 0.84;
    land.add(terrain.group, garden.group, mill.group);
    home.add(land, keel.group);

    const horizon = createHorizon();
    const flock = createFlock();

    const orchard = createArch(surfaces);
    const arch = orchard.group;
    const cascades = createCascades(surfaces);
    const east = createEast(surfaces);
    const west = createWest(surfaces);
    const destinations = [...east, ...west];
    const group = new Group();
    group.add(home, arch, cascades.group, ...destinations.map((site) => site.group));
    const up = new Vector3(0, 1, 0);
    arch.rotation.y = 0.46;
    cascades.group.rotation.y = 0.04;

    // The near ridge frames the windmill. Put the other destinations around
    // and behind the camera so circling the island reveals new coastlines.
    function layout(aspect: number) {
        const portrait = 1 - MathUtils.smoothstep(aspect, 0.51, 1.29);
        arch.position.set(-24 + portrait * 13.5, 2.4 + portrait * 10.9, -29 + portrait * 10.2).applyAxisAngle(up, 0.28);
        cascades.group.position
            .set(24.3 - portrait * 14.6, 1.3 - portrait * 15.6, -23 + portrait * 24)
            .applyAxisAngle(up, 0.28);
        east[0].group.position.set(15.4 + portrait * 2.7, 6.85 + portrait * 12.4, -58).applyAxisAngle(up, 0.28);
        east[1].group.position.set(29, -2.2, 23).applyAxisAngle(up, 0.28);
        east[2].group.position.set(40, -12.4, 2).applyAxisAngle(up, 0.28);
        west[0].group.position.set(-26, 1.4, 26).applyAxisAngle(up, 0.28);
        west[1].group.position.set(-38, -16.8, 3).applyAxisAngle(up, 0.28);
        west[2].group.position.set(-36, 6.5, -53).applyAxisAngle(up, 0.28);
    }

    const homeView: Sight = {
        name: "风车岛",
        icon: "mill",
        object: home,
        island: home,
        center: new Vector3(0, 0.76, 0),
        offset: new Vector3(8.8, 9.76, 31.46),
        min: 14,
    };
    const shortcuts = [
        {
            name: "小屋",
            icon: "mill",
            island: home,
            object: mill.cottage,
            center: new Vector3(-1.37, 2.18, 0.03),
            offset: new Vector3(-4.2, 4.85, 15.5),
            min: 14.7,
        },
        {
            name: "风车",
            icon: "mill",
            island: home,
            object: mill.tower,
            center: new Vector3(2.84, 4.8, 0.6),
            offset: new Vector3(5.72, 4.5, 16.3),
            min: 15.6,
        },
        {
            name: "瀑布",
            icon: "mill",
            island: home,
            object: terrain.waterfall,
            center: new Vector3(5.3, -1.39, 6.39),
            offset: new Vector3(3.4, 6.35, 19.62),
            min: 18,
        },
        {
            name: "花树石拱",
            icon: "blossom",
            island: arch,
            object: arch,
            center: arch.position,
            offset: new Vector3(11.6, 8.46, 33.69),
            min: 13.5,
            detail: {
                name: "花树",
                delta: new Vector3(-4.29, 5.19, 2.18),
                offset: new Vector3(6.87, 3.58, 14.63),
                min: 14.8,
            },
        },
        {
            name: "松林叠瀑",
            icon: "falls",
            island: cascades.group,
            object: cascades.group,
            center: cascades.group.position,
            offset: new Vector3(-6.7, 11.18, 42.21),
            min: 15,
            detail: {
                name: "瀑下碧潭",
                delta: new Vector3(0.38, -4.03, 5.3),
                offset: new Vector3(-6.9, 6.04, 13.1),
                min: 14.7,
            },
        },
        homeView,
    ] as const;
    const islands = [
        homeView,
        shortcuts[3],
        shortcuts[4],
        asSight(east[0], "lens"),
        asSight(east[1], "canopy"),
        asSight(east[2], "hull"),
        asSight(west[0], "bloom"),
        asSight(west[1], "gem"),
        asSight(west[2], "lava"),
    ];
    return {
        group,
        shortcuts,
        sights: [shortcuts[0], shortcuts[1], shortcuts[2], ...islands],
        islands,
        layout,
        horizon: horizon.group,
        flock: flock.group,
        update(time: number) {
            home.position.y = 0.128 * Math.sin(1.07 * time);
            terrain.update(time);
            garden.update(time);
            const shaft = 0.65 - time * 0.48 + 0.054 * Math.sin(1.25 * time);
            const pulse = 0.85 + 0.28 * Math.sin(shaft * 4);
            mill.update(time, shaft, pulse);
            keel.update(shaft, pulse);
            orchard.update(time);
            cascades.update(time);
            for (const site of destinations) site.update(time);
            horizon.clock.value = time;
            flock.update(time);
        },
    };
}
