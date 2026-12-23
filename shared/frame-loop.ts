/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Coalesce changes into one frame. Each scene requests its next frame while animating.
 * The first frame after idle or page restoration never advances simulation time.
 */
export function createFrameLoop(draw: (deltaSeconds: number) => void) {
    let pending: number | undefined;
    let drawingAt: number | undefined;

    function requestFrame() {
        if (pending !== undefined || document.hidden) return;
        const previous = drawingAt;
        pending = requestAnimationFrame((now) => {
            pending = undefined;
            drawingAt = now;
            draw(previous === undefined ? 0 : Math.min(0.05, Math.max(0, (now - previous) / 1000)));
            drawingAt = undefined;
        });
    }

    function stop() {
        if (pending !== undefined) cancelAnimationFrame(pending);
        pending = undefined;
    }

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) stop();
        else requestFrame();
    });
    window.addEventListener("pagehide", stop);
    window.addEventListener("pageshow", (event) => {
        if (event.persisted) requestFrame();
    });
    return requestFrame;
}
