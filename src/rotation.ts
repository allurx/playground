/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathUtils, type Group, type Vector2 } from "three";

/**
 * Track a drag in the same angles as the automatic orbit, so taking control
 * never snaps back to the front. Limit the tilt to keep both coasts visible.
 */
export function bindRotation(
    canvas: HTMLCanvasElement,
    globe: Group,
    pointer: Vector2,
    requestFrame: () => void,
    select: (x: number, y: number) => void
) {
    let drag: { id: number; x: number; y: number; yaw: number; tilt: number; moved: boolean } | undefined;
    let manual = false;
    function turn(yaw: number, tilt: number) {
        manual = true;
        globe.rotation.set(MathUtils.clamp(tilt, -0.22, 0.22), MathUtils.clamp(yaw, -0.52, 0.52), 0, "YXZ");
        requestFrame();
    }
    function release() {
        drag = undefined;
        canvas.classList.remove("dragging");
    }
    canvas.addEventListener("pointerdown", (event) => {
        if (!event.isPrimary || event.button !== 0) return;
        canvas.setPointerCapture(event.pointerId);
        drag = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            yaw: globe.rotation.y,
            tilt: globe.rotation.x,
            moved: false,
        };
    });
    canvas.addEventListener("pointermove", (event) => {
        if (!drag) {
            if (event.pointerType === "mouse")
                pointer.set(
                    (event.clientX / canvas.clientWidth) * 2 - 1,
                    1 - (event.clientY / canvas.clientHeight) * 2
                );
            return;
        }
        if (event.pointerId !== drag.id) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 6) return;
        drag.moved = true;
        canvas.classList.add("dragging");
        const unit = 2.1 / Math.min(canvas.clientWidth, canvas.clientHeight);
        turn(drag.yaw + dx * unit, drag.tilt + dy * unit * 0.6);
    });
    canvas.addEventListener("pointerup", (event) => {
        if (event.pointerId !== drag?.id) return;
        const click = !drag.moved;
        release();
        if (click) select(event.clientX, event.clientY);
    });
    canvas.addEventListener("lostpointercapture", release);
    window.addEventListener("blur", release);
    canvas.addEventListener("pointerleave", () => pointer.set(0, 0));
    canvas.addEventListener("keydown", (event) => {
        if (event.metaKey || event.altKey || event.ctrlKey) return;
        const { x, y } = globe.rotation;
        if (event.key === "ArrowLeft") turn(y - 0.13, x);
        else if (event.key === "ArrowRight") turn(y + 0.13, x);
        else if (event.key === "ArrowUp") turn(y, x - 0.09);
        else if (event.key === "ArrowDown") turn(y, x + 0.09);
        else if (event.key === "Home") {
            release();
            manual = false;
            pointer.set(0, 0);
            requestFrame();
        } else return;
        event.preventDefault();
    });

    function update(time: number, gaze: Vector2) {
        if (!manual && !drag)
            globe.rotation.set(
                gaze.y * 0.025,
                0.17 * Math.sin(0.17 * time) + gaze.x * 0.04,
                0.012 * Math.sin(0.35 * time),
                "YXZ"
            );
    }
    return { update, release };
}
