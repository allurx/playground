/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathUtils, Vector3, type PerspectiveCamera } from "three";
import { element } from "../../../shared/controls.ts";
import type { Sight } from "./world.ts";

const icons = {
    mill: "M8 22l1.4-7h5.2l1.4 7M6 22h12 M10.5 9.5a2.1 2.1 0 1 0 3-3a2.1 2.1 0 1 0-3 3M10 6 6 2 4 4l5 3m6 0 5-3-2-2-4 4M9 9l-5 3 2 2 4-4m4 0 4 4 2-2-5-3",
    blossom:
        "M12 10c-6-8-11 0-4 2-8 4-1 10 3 4 0 9 9 5 5-2 8 1 8-7 0-5 3-8-6-9-4 1ZM11 12a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0",
    falls: "M2 6h5q4 0 4 4v6m3-10h8m-7 3v5m4-4v6M4 9h1q2 0 2 3v2M2 19q3-3 7-1t7 0q3-2 6 1",
    lens: "M3 8 17 3l3 7-14 4zM15 4l2.4 7M20 3l2 5M10 13l-4 8m5-8 4 8M4 10l-2 1",
    canopy: "M5 15C-1 10 4 6 8 7 7 0 17 0 17 7 24 6 23 15 18 15M10 21v-5l-3-3 5-4 5 4-3 3v5M7 21h10",
    hull: "M2 9c0-8 19-8 19 0S2 17 2 9Zm1-2q8 3 17 0M6 14l3 6h6l3-6M2 9 1 4m20 5 2-4",
    bloom: "M12 18C4 10 12 2 12 2s8 8 0 16ZM8 11 2 8q0 10 10 10 10 0 10-10l-6 3M6 21h12",
    gem: "M12 2 4 9l8 13 8-13-8-7Zm0 0L9 9l3 13 3-13-3-7M4 9h16",
    lava: "M2 21l7-12 3 3 3-3 7 12ZM7 18l2-4 2 2 2-2 4 3M9 6 6 3m9 3 3-3m-6 3V2",
};

// Keep two neighbouring destinations in view. The compass always offers
// direct passage to the whole archipelago, regardless of camera heading.
export function createRoutes(
    camera: PerspectiveCamera,
    atlas: HTMLElement,
    islands: readonly Sight[],
    visit: (sight: Sight) => void
) {
    const nav = document.createElement("nav");
    nav.className = "routes";
    nav.setAttribute("aria-label", "飞往附近浮岛");
    nav.hidden = true;
    atlas.after(nav);
    const chart = element("#atlas .destinations", HTMLDivElement);
    const routes = islands.map((sight) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = sight.name;
        button.setAttribute("aria-label", "飞往" + sight.name);
        button.addEventListener("click", () => {
            visit(sight);
        });
        nav.append(button);

        const pin = document.createElement("button");
        pin.type = "button";
        const symbol = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        symbol.setAttribute("viewBox", "0 0 24 24");
        symbol.setAttribute("aria-hidden", "true");
        const line = document.createElementNS(symbol.namespaceURI, "path");
        line.setAttribute("d", icons[sight.icon]);
        symbol.append(line);
        pin.append(symbol, sight.name);
        pin.addEventListener("click", () => {
            atlas.hidePopover();
            visit(sight);
        });
        chart.append(pin);
        return { sight, button, pin };
    });
    const point = new Vector3();
    let width = 0,
        height = 0;
    let nearby: typeof routes = [];
    let selected: Sight | undefined;
    function resize(w: number, h: number) {
        width = w;
        height = h;
        // Layout can change which islands are nearest without changing the current pin.
        nearby = [];
    }
    function update(current: Sight | undefined) {
        if (selected !== current) {
            selected = current;
            nav.hidden = !current;
            nearby = [];
            for (const route of routes) {
                if (current?.island === route.sight.island) route.pin.setAttribute("aria-current", "location");
                else route.pin.removeAttribute("aria-current");
            }
        }
        if (!current) return;
        if (!nearby.length) {
            const distance = ({ sight }: (typeof routes)[number]) => sight.center.distanceToSquared(current.center);
            nearby = routes
                .filter(({ sight }) => sight.island !== current.island)
                .sort((a, b) => distance(a) - distance(b))
                .slice(0, 2);
            for (const route of routes) route.button.hidden = !nearby.includes(route);
        }
        let previousX = -200,
            previousY = -200;
        for (const { button, sight } of nearby) {
            point.copy(sight.center).applyMatrix4(camera.matrixWorldInverse);
            const dx = point.x,
                dy = -point.y;
            const bearing = Math.atan2(dy, dx);
            const boundX = Math.max(0, width * 0.5 - 65);
            const boundY = Math.max(0, height * 0.5 - 98);
            const k = Math.min(boundX / Math.max(0.001, Math.abs(dx)), boundY / Math.max(0.001, Math.abs(dy)));
            const x = width * 0.5 + k * dx;
            let y = height * 0.5 + k * dy;
            if (Math.abs(x - previousX) < 112 && Math.abs(y - previousY) < 50) {
                y = previousY + (previousY < height * 0.5 ? 52 : -52);
            }
            y = MathUtils.clamp(y, 78, height - 86);
            button.style.transform = `translate(${Math.round(x - 54)}px,${Math.round(y - 22)}px)`;
            button.style.setProperty("--bearing", `${bearing}rad`);
            previousX = x;
            previousY = y;
        }
    }
    return { resize, update };
}

// Preserve the user's orbit on the guide camera. Lift the viewing camera
// over a nearer island as it crosses the sight line, then descend again.
export function clearRidges(
    guide: PerspectiveCamera,
    camera: PerspectiveCamera,
    target: Vector3,
    islands: readonly Sight[]
) {
    const dx = guide.position.x - target.x,
        dz = guide.position.z - target.z;
    const span = Math.hypot(dx, dz);
    const radius = guide.position.distanceTo(target);
    let pitch = Math.atan2(guide.position.y - target.y, span);
    for (const { center } of islands) {
        const x = center.x - target.x,
            z = center.z - target.z;
        const ahead = (x * dx + z * dz) / span;
        const lateral = Math.abs(x * dz - z * dx) / span;
        const side = 1 - MathUtils.smoothstep(lateral, 3, 13);
        const front = MathUtils.smoothstep(ahead, 8, 14) * (1 - MathUtils.smoothstep(ahead - radius, -2, 9));
        if (side * front === 0) continue;
        const clearance = Math.atan2(center.y + 11.72 - target.y, Math.max(2, ahead - 5.2));
        pitch = MathUtils.lerp(pitch, Math.max(pitch, clearance), side * front);
    }
    const scale = (Math.cos(pitch) * radius) / span;
    camera.position.set(dx * scale, Math.sin(pitch) * radius, dz * scale).add(target);
    camera.lookAt(target);
}
