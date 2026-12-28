/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathUtils, Vector2 } from "three";

// Drag along the route to bring either planet into the foreground.
// A perpendicular drag rotates the worlds independently of the route.
export function bindOrbit(
    canvas: HTMLCanvasElement,
    pointer: Vector2,
    requestFrame: () => void,
    select: (x: number, y: number) => void
) {
    let travel = 0;
    const rotation = new Vector2();
    const pointers = new Map<number, Vector2>();
    let moved = false;
    let zoom = 1;

    function turn(dx: number, dy: number) {
        const portrait = canvas.clientHeight > canvas.clientWidth;
        travel = MathUtils.clamp(travel + (portrait ? dy : -dx) * 0.63, 0, 1);
        rotation.x += dx * 0.82;
        rotation.y = MathUtils.clamp(rotation.y + dy * 0.63, -1.26, 1.26);
        requestFrame();
    }

    function scale(factor: number) {
        zoom = MathUtils.clamp(zoom * factor, 0.71, 1.56);
        requestFrame();
    }

    function release() {
        pointers.clear();
        canvas.classList.remove("dragging");
    }

    canvas.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || pointers.size >= 2) return;
        canvas.setPointerCapture(event.pointerId);
        moved = pointers.size > 0;
        pointers.set(event.pointerId, new Vector2(event.clientX, event.clientY));
    });
    canvas.addEventListener("pointermove", (event) => {
        const point = pointers.get(event.pointerId);
        if (!point) {
            if (event.pointerType === "mouse")
                pointer.set(
                    (event.clientX / canvas.clientWidth) * 2 - 1,
                    1 - (event.clientY / canvas.clientHeight) * 2
                );
            return;
        }
        if (pointers.size === 2) {
            for (const other of pointers.values()) {
                if (point === other) continue;
                const previous = Math.max(1, point.distanceTo(other));
                point.set(event.clientX, event.clientY);
                scale(Math.max(1, point.distanceTo(other)) / previous);
            }
            return;
        }
        const dx = event.clientX - point.x;
        const dy = event.clientY - point.y;
        if (!moved && Math.hypot(dx, dy) < 6) return;
        moved = true;
        point.set(event.clientX, event.clientY);
        canvas.classList.add("dragging");
        const sensitivity = 3.42 / (Math.min(canvas.clientWidth, canvas.clientHeight) * zoom);
        turn(dx * sensitivity, dy * sensitivity);
    });
    function end(event: PointerEvent) {
        const point = pointers.get(event.pointerId);
        if (!point) return;
        pointers.delete(event.pointerId);
        if (pointers.size) return;
        canvas.classList.remove("dragging");
        const click =
            event.type === "pointerup" && !moved && Math.hypot(event.clientX - point.x, event.clientY - point.y) < 6;
        if (click) select(event.clientX, event.clientY);
    }
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("lostpointercapture", end);
    window.addEventListener("blur", release);
    canvas.addEventListener("pointerleave", () => pointer.set(0, 0));
    canvas.addEventListener(
        "wheel",
        (event) => {
            event.preventDefault();
            const unit =
                event.deltaMode === WheelEvent.DOM_DELTA_LINE
                    ? 16
                    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
                      ? canvas.clientHeight
                      : 1;
            scale(Math.exp(-event.deltaY * unit * 0.0015));
        },
        { passive: false }
    );
    canvas.addEventListener("keydown", (event) => {
        if (event.metaKey || event.altKey || event.ctrlKey) return;
        if (event.key === "ArrowRight" || event.key === "ArrowUp") {
            travel = Math.min(1, travel + 0.2);
            rotation.x -= 0.16;
            requestFrame();
        } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
            travel = Math.max(0, travel - 0.2);
            rotation.x += 0.16;
            requestFrame();
        } else if (event.key === "+" || event.key === "=") scale(1.15);
        else if (event.key === "-") scale(1 / 1.15);
        else if (event.key === "Home") {
            release();
            travel = 0;
            rotation.set(0, 0);
            zoom = 1;
            pointer.set(0, 0);
            requestFrame();
        } else return;
        event.preventDefault();
    });

    return {
        rotation,
        release,
        get travel() {
            return travel;
        },
        get zoom() {
            return zoom;
        },
    };
}
