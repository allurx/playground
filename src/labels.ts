/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathUtils, Vector3, type Group, type OrthographicCamera } from "three";
import { element } from "../shared/controls.ts";
import type { Landmark } from "./landmarks.ts";

/**
 * Place link text in the margins and project only the leader tips onto the
 * moving model. Read layout on resize, never between per-frame style writes.
 */
export function createLabels(landmarks: readonly Landmark[], pause: HTMLButtonElement) {
    const routes = element(".routes", SVGSVGElement);
    const projection = new Vector3();
    let stacked = false;
    let pauseLeft = 0,
        pauseBottom = 0;
    function connect({ link, id, anchor }: Landmark) {
        const pin = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        pin.id = id + "-pin";
        path.id = id + "-route";
        pin.setAttribute("r", "4");
        routes.append(path, pin);
        let side = 1;
        let x = 0,
            y = 0,
            width = 0,
            height = 0;
        function resize() {
            x = link.offsetLeft;
            y = link.offsetTop;
            width = link.offsetWidth;
            height = link.offsetHeight;
            side = stacked ? (y + height / 2 < h / 2 ? 1 : -1) : x + width / 2 < w / 2 ? -1 : 1;
            return { x, y, width, height, side };
        }

        function update(globe: Group, camera: OrthographicCamera, w: number, h: number) {
            projection.copy(anchor).applyMatrix4(globe.matrixWorld);
            // Keep the links available when the globe hides their landmarks.
            const facing = MathUtils.smoothstep(projection.z, 0, 2.5);
            projection.project(camera);
            const edge = Math.max(Math.abs(projection.x), Math.abs(projection.y));
            const opacity = facing * (1 - MathUtils.smoothstep(edge, 0.93, 1));
            path.style.opacity = pin.style.opacity = String(opacity);
            const px = (1 + projection.x) * 0.5 * w;
            const py = (1 - projection.y) * 0.5 * h;
            const horizontal = !stacked;
            const unit = w / (camera.right - camera.left);
            const shiftX = ((projection.x * w) / 2 - anchor.x * unit) * (horizontal ? 0.08 : 0.22);
            const shiftY = (py - h * 0.5 + (anchor.y - 1.78) * unit) * (horizontal ? 0.4 : 0.09);
            const top = MathUtils.clamp(y + MathUtils.clamp(shiftY, -0.09 * h, 0.09 * h), 10, h - height - 10);
            const right = side > 0 && top < pauseBottom + 10 ? pauseLeft - 10 : w - 12;
            const left = Math.min(right - width, Math.max(12, x + MathUtils.clamp(shiftX, -0.055 * w, 0.055 * w)));
            link.style.translate = (left - x).toFixed(1) + "px " + (top - y).toFixed(1) + "px";
            if (opacity === 0) return;

            const startX = horizontal ? left + (side < 0 ? width + 8 : -8) : left + width * (0.5 - side * 0.17);
            const startY = horizontal ? top + height * 0.64 : top + (side > 0 ? height + 6 : -6);
            const arc = horizontal ? startY + (py - startY) * 0.92 + height * 0.45 : startY + (py - startY) * 0.18;
            const ctrlX = horizontal ? (px + startX) * 0.5 : px;
            path.setAttribute("d", `M${startX} ${startY} Q${ctrlX} ${arc} ${px} ${py}`);
            pin.setAttribute("cx", String(px));
            pin.setAttribute("cy", String(py));
        }
        return { resize, update };
    }
    const labels = landmarks.map(connect);
    let w = 0,
        h = 0;
    function resize(width: number, height: number) {
        w = width;
        h = height;
        pauseLeft = pause.offsetLeft;
        pauseBottom = pause.offsetTop + pause.offsetHeight;
        stacked = getComputedStyle(routes).getPropertyValue("--stacked").trim() === "1";

        // Reserve the innermost edge of each row or column of links.
        let top = 0,
            bottom = h,
            margin = 0;
        for (const label of labels) {
            const box = label.resize();
            if (!stacked) margin = Math.max(margin, box.side < 0 ? box.x + box.width : w - box.x);
            else if (box.side > 0) top = Math.max(top, box.y + box.height);
            else bottom = Math.min(bottom, box.y);
        }
        if (stacked) return (24.5 * h) / Math.max(h * 0.45, bottom - top - 18);
        return (21 * h) / Math.max(w * 0.38, w - 2 * (margin + 10));
    }
    function update(globe: Group, camera: OrthographicCamera) {
        for (const label of labels) label.update(globe, camera, w, h);
    }
    return { resize, update };
}
