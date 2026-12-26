/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathUtils, Quaternion, Vector2, Vector3, type Group } from "three";

/**
 * Apply each step around an axis in the screen plane. Input stays aligned
 * with the pointer even after rolling the globe over either pole.
 */
export function bindOrbit(
    canvas: HTMLCanvasElement,
    globe: Group,
    pointer: Vector2,
    requestFrame: () => void,
    select: (x: number, y: number) => void
) {
    const axis = new Vector3();
    const step = new Quaternion();
    const pointers = new Map<number, Vector2>();
    let moved = false;
    let manual = false;
    let zoom = 1;

    function turn(dx: number, dy: number) {
        const distance = Math.hypot(dx, dy);
        if (!distance) return;
        manual = true;
        axis.set(dy / distance, dx / distance, 0);
        globe.quaternion.premultiply(step.setFromAxisAngle(axis, distance)).normalize();
        requestFrame();
    }

    function scale(factor: number) {
        zoom = MathUtils.clamp(zoom * factor, 0.7, 1.8);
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
        const sensitivity = 4.2 / (Math.min(canvas.clientWidth, canvas.clientHeight) * zoom);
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
        if (event.key === "ArrowLeft") turn(-0.13, 0);
        else if (event.key === "ArrowRight") turn(0.13, 0);
        else if (event.key === "ArrowUp") turn(0, -0.13);
        else if (event.key === "ArrowDown") turn(0, 0.13);
        else if (event.key === "+" || event.key === "=") scale(1.15);
        else if (event.key === "-") scale(1 / 1.15);
        else if (event.key === "Home") {
            release();
            manual = false;
            zoom = 1;
            pointer.set(0, 0);
            requestFrame();
        } else return;
        event.preventDefault();
    });

    function update(time: number, gaze: Vector2) {
        if (!manual && !pointers.size)
            globe.rotation.set(
                gaze.y * 0.025,
                0.17 * Math.sin(0.17 * time) + gaze.x * 0.04,
                0.012 * Math.sin(0.35 * time)
            );
    }
    return {
        update,
        release,
        get zoom() {
            return zoom;
        },
    };
}
