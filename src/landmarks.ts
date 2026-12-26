/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { Vector3 } from "three";
import { element } from "../shared/controls.ts";
import { createHarbour } from "./harbour.ts";
import { createHighlands } from "./highlands.ts";

/**
 * Link each model on the globe to its native HTML entry. Pins sit near
 * the silhouette, while the camera flies towards the heart of the scene.
 */
export function createLandmarks() {
    const places = [
        {
            id: "bay",
            model: createHarbour(),
            anchor: new Vector3(-7.24, -4.48, 6.97),
            focus: new Vector3(-4.92, -1.38, 8.82),
            effect: "wave",
        },
        {
            id: "castle",
            model: createHighlands(),
            anchor: new Vector3(8.75, 5.97, 4.3),
            focus: new Vector3(4.32, 7.8, 7.7),
            effect: "sun",
        },
    ] as const;

    return places.map((place) => ({
        ...place,
        link: element(".work." + place.id, HTMLAnchorElement),
    }));
}

export type Landmark = ReturnType<typeof createLandmarks>[number];
