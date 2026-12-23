/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { Vector3, type Group, type OrthographicCamera } from "three";
import { element } from "../shared/controls.ts";

/**
 * Place link text in the margins and project only the leader tips onto the
 * moving model. Read layout on resize, never between per-frame style writes.
 */
export function createLabels(bay: HTMLAnchorElement, castle: HTMLAnchorElement, pause: HTMLButtonElement) {
    const projection = new Vector3();
    let stacked = false;
    let pauseLeft = 0,
        pauseBottom = 0;
    function connect(link: HTMLAnchorElement, id: string, anchor: Vector3, side: number) {
        const pin = element("#" + id + "-pin", SVGCircleElement);
        const path = element("#" + id + "-route", SVGPathElement);
        let x = 0,
            y = 0,
            width = 0,
            height = 0;
        function resize() {
            x = link.offsetLeft;
            y = link.offsetTop;
            width = link.offsetWidth;
            height = link.offsetHeight;
        }

        function update(globe: Group, camera: OrthographicCamera, w: number, h: number) {
            projection.copy(anchor).applyMatrix4(globe.matrixWorld).project(camera);
            const px = (1 + projection.x) * 0.5 * w;
            const py = (1 - projection.y) * 0.5 * h;
            const horizontal = !stacked;
            const unit = w / (camera.right - camera.left);
            const shiftX = ((projection.x * w) / 2 - anchor.x * unit) * (horizontal ? 0.08 : 0.22);
            const shiftY = (py - h * 0.5 + (anchor.y - 1.78) * unit) * (horizontal ? 0.4 : 0.09);
            const top = Math.min(h - height - 10, Math.max(10, y + shiftY));
            const right = side > 0 && top < pauseBottom + 10 ? pauseLeft - 10 : w - 12;
            const left = Math.min(right - width, Math.max(12, x + shiftX));
            link.style.translate = (left - x).toFixed(1) + "px " + (top - y).toFixed(1) + "px";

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
    const harbour = connect(bay, "bay", new Vector3(-7.24, -4.48, 6.97), -1);
    const tower = connect(castle, "castle", new Vector3(8.75, 5.97, 4.3), 1);
    let w = 0,
        h = 0;
    function resize(width: number, height: number) {
        w = width;
        h = height;
        pauseLeft = pause.offsetLeft;
        pauseBottom = pause.offsetTop + pause.offsetHeight;
        harbour.resize();
        tower.resize();
        stacked = getComputedStyle(bay).getPropertyValue("--stacked").trim() === "1";
        // Reserve the occupied margin before choosing the camera span.
        if (stacked) {
            const space = bay.offsetTop - castle.offsetTop - castle.offsetHeight;
            return (24.5 * h) / Math.max(h * 0.45, space - 18);
        }
        const margin = Math.max(w - castle.offsetLeft, bay.offsetLeft + bay.offsetWidth);
        return (21 * h) / Math.max(w * 0.38, w - 2 * (margin + 10));
    }
    function update(globe: Group, camera: OrthographicCamera) {
        harbour.update(globe, camera, w, h);
        tower.update(globe, camera, w, h);
    }
    return { resize, update };
}
