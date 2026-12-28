/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import type { OrthographicCamera } from "three";
import { element } from "../shared/controls.ts";
import type { Landmark } from "./landmarks.ts";

// Links remain in the page even when WebGL is unavailable. Only their
// leaders follow the animated planets and disappear during an approach.
export function createLabels(places: readonly Landmark[]) {
    const routes = element(".routes", SVGSVGElement);
    const links = places.map(({ link, id }) => {
        const pin = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        pin.id = id + "-pin";
        path.id = id + "-route";
        pin.setAttribute("r", "3.5");
        routes.append(path, pin);
        return { link, pin, path, x: 0, y: 0 };
    });
    let width = 0,
        height = 0;
    function resize(w: number, h: number) {
        width = w;
        height = h;
        for (const entry of links) {
            const box = entry.link.getBoundingClientRect();
            entry.x = box.x + box.width * 0.36;
            entry.y = box.y + box.height / 2;
        }
    }
    function update(camera: OrthographicCamera) {
        const pixels = width / (camera.right - camera.left);
        places.forEach(({ model, radius }, i) => {
            const label = links[i];
            if (!label) return;
            const cx = width * 0.5 + model.group.position.x * pixels;
            const cy = height * 0.5 - model.group.position.y * pixels;
            const dx = label.x - cx,
                dy = label.y - cy;
            const distance = Math.hypot(dx, dy);
            const from = distance - 28;
            const to = radius * pixels * 0.89;
            const show = from > to + 12;
            label.path.style.opacity = label.pin.style.opacity = show ? "1" : "0";
            if (!show) return;
            const x = cx + (to * dx) / distance,
                y = cy + (to * dy) / distance;
            const startX = cx + (from * dx) / distance,
                startY = cy + (from * dy) / distance;
            label.pin.setAttribute("cx", String(x));
            label.pin.setAttribute("cy", String(y));
            label.path.setAttribute("d", `M${startX} ${startY} Q${startX} ${y} ${x} ${y}`);
        });
    }
    return { resize, update };
}
