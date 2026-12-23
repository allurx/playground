/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathUtils, Vector3, type Group, type OrthographicCamera } from "three";

/**
 * Project the current landmark into camera space. Returning from a work
 * reverses the flight, with the browser retaining any cached manual pose.
 */
export function createJourney(
    canvas: HTMLCanvasElement,
    bay: HTMLAnchorElement,
    castle: HTMLAnchorElement,
    globe: Group,
    camera: OrthographicCamera,
    animate: () => boolean,
    requestFrame: () => void
) {
    interface Trip {
        link: HTMLAnchorElement;
        focus: Vector3;
        elapsed: number;
    }
    let trip: Trip | undefined;
    let pullback: Animation | undefined;

    function centerCamera() {
        camera.zoom = 1;
        camera.position.set(0, 0, 45);
        camera.updateProjectionMatrix();
    }

    function reset() {
        trip = undefined;
        pullback?.cancel();
        pullback = undefined;
        canvas.style.removeProperty("transform-origin");
        document.body.classList.remove("returning");
        centerCamera();
        delete document.body.dataset["trip"];
        document.body.style.removeProperty("--veil");
        requestFrame();
    }
    function begin(link: HTMLAnchorElement, returning: boolean) {
        const focus = link === bay ? new Vector3(-4.92, -1.38, 8.82) : new Vector3(4.32, 7.8, 7.7);
        globe.updateMatrixWorld();
        focus.applyMatrix4(globe.matrixWorld);
        trip = { link, focus, elapsed: 0 };
        document.body.dataset["trip"] = link === bay ? "bay" : "castle";
        if (returning) {
            // Composite a single full view about the projected landmark. Replaying
            // the water, shadows and lens passes every frame stalls on GPU recovery.
            centerCamera();
            camera.updateMatrixWorld();
            const point = focus.project(camera);
            const zoom = 2.47;
            // Center the chosen landmark at full zoom without uncovering a canvas edge.
            const origin = (v: number) => `${MathUtils.clamp(50 + (50 * v * zoom) / (zoom - 1), 0, 100)}%`;
            canvas.style.transformOrigin = origin(point.x) + " " + origin(-point.y);
            document.body.classList.add("returning");
            pullback = canvas.animate([{ transform: `scale(${zoom})` }, { transform: "scale(1)" }], {
                duration: 650,
                easing: "cubic-bezier(.22,.66,.22,1)",
                fill: "both",
            });
            pullback.onfinish = reset;
        }
        requestFrame();
    }

    function enter(link: HTMLAnchorElement) {
        if (!animate()) location.assign(link.href);
        else if (!trip) begin(link, false);
    }
    for (const link of [bay, castle]) {
        link.addEventListener("click", (event) => {
            // Preserve modified clicks, keyboard activation and native links without WebGL.
            if (
                !animate() ||
                event.defaultPrevented ||
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
            )
                return;
            event.preventDefault();
            enter(link);
        });
    }

    function restore() {
        // A history traversal can recreate the document with its original referrer.
        const activation = "navigation" in window ? window.navigation.activation : null;
        const from = activation?.from?.url ?? document.referrer;
        const previous = trip?.link ?? [bay, castle].find((link) => link.href === from);
        if (previous && animate()) begin(previous, true);
        else if (trip) reset();
    }

    function interrupt() {
        if (!trip) return;
        if (pullback) reset();
        else location.assign(trip.link.href);
    }
    function update(delta: number) {
        if (!trip || pullback) return 0;
        const { link, focus } = trip;
        trip.elapsed += delta;
        const t = Math.min(1, trip.elapsed / 0.75);
        const amount = MathUtils.smootherstep(t, 0, 1);
        const close = link === bay;
        const arc = Math.sin(amount * Math.PI);
        camera.zoom = Math.exp(amount * (close ? 1.18 : 1.08));
        camera.position.x = focus.x * amount + arc * (close ? 0.43 : -0.56);
        camera.position.y = (focus.y - (camera.top + camera.bottom) * 0.5) * amount + arc * (close ? -0.48 : 0.43);
        camera.updateProjectionMatrix();
        document.body.style.setProperty("--veil", String(MathUtils.smoothstep(t, 0.58, 0.97)));
        if (t === 1) {
            location.assign(link.href);
            return null;
        }
        return close ? -t : t;
    }
    window.addEventListener("keydown", (event) => {
        if (trip && event.key === "Escape") reset();
    });
    return {
        update,
        enter,
        restore,
        interrupt,
        get returning() {
            return !!pullback;
        },
        get active() {
            return !!trip;
        },
    };
}
