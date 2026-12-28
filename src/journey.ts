/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathUtils, type OrthographicCamera } from "three";
import { isPlainActivation } from "../shared/controls.ts";
import type { Landmark } from "./landmarks.ts";

/**
 * Project the current landmark into camera space. Returning from a work
 * reverses the flight, with the browser retaining any cached manual pose.
 */
export function createJourney(
    canvas: HTMLCanvasElement,
    landmarks: readonly Landmark[],
    camera: OrthographicCamera,
    animate: () => boolean,
    requestFrame: () => void
) {
    interface Trip {
        place: Landmark;
        source: Element | null;
        elapsed: number;
        unlock?: number;
    }
    let trip: Trip | undefined;
    let pullback: Animation | undefined;

    function centerCamera() {
        camera.zoom = 1;
        camera.position.set(0, 0, 45);
        camera.updateProjectionMatrix();
    }

    function reset() {
        const source = trip?.source;
        window.clearTimeout(trip?.unlock);
        trip = undefined;
        pullback?.cancel();
        pullback = undefined;
        canvas.style.removeProperty("transform-origin");
        document.body.classList.remove("returning");
        centerCamera();
        delete document.body.dataset["trip"];
        document.body.style.removeProperty("--veil");
        document.body.inert = false;
        if (source instanceof HTMLElement && source !== document.body) source.focus({ preventScroll: true });
        requestFrame();
    }

    function begin(place: Landmark, returning: boolean) {
        trip = { place, source: document.activeElement, elapsed: 0 };
        // Lock the fading controls and keyboard input without changing the canvas's own GPU readiness.
        document.body.inert = true;
        document.body.dataset["trip"] = place.id;
        if (returning) {
            // Composite a single full view about the projected landmark. Replaying
            // the water, shadows and lens passes every frame stalls on GPU recovery.
            centerCamera();
            camera.updateMatrixWorld();
            const zoom = 2.47;
            const point = place.model.group.position.clone().project(camera);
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

    function enter(place: Landmark) {
        if (!animate()) location.assign(place.link.href);
        else if (!trip) begin(place, false);
    }
    for (const place of landmarks) {
        place.link.addEventListener("click", (event) => {
            if (!animate() || !isPlainActivation(event)) return;
            event.preventDefault();
            enter(place);
        });
    }

    function restore() {
        // A history traversal can recreate the document with its original referrer.
        const activation = "navigation" in window ? window.navigation.activation : null;
        const from = activation?.from?.url ?? document.referrer;
        const previous = trip?.place ?? landmarks.find(({ link }) => link.href === from);
        if (trip) reset();
        if (previous && animate()) begin(previous, true);
    }

    // A cancelled cross-document navigation can leave this page visible
    // without a failure event. Unlock the UI without retrying the request.
    function depart() {
        if (!trip || trip.unlock !== undefined) return;
        trip.unlock = window.setTimeout(reset, 1500);
        location.assign(trip.place.link.href);
    }

    function interrupt() {
        if (!trip) return;
        if (pullback) reset();
        else depart();
    }
    function update(delta: number) {
        if (!trip || pullback) return 0;
        if (trip.unlock !== undefined) return null;
        const { place } = trip;
        const focus = place.model.group.position;
        trip.elapsed += delta;
        const t = Math.min(1, trip.elapsed / 0.97);
        const amount = MathUtils.smootherstep(t, 0, 1);
        const wave = place.effect === "wave";
        const arc = Math.sin(amount * Math.PI);
        camera.zoom = Math.pow(29 / place.radius, amount);
        camera.position.x = focus.x * amount + arc * (wave ? 0.43 : -0.56);
        camera.position.y = focus.y * amount + arc * (wave ? -0.48 : 0.43);
        camera.updateProjectionMatrix();
        document.body.style.setProperty("--veil", String(MathUtils.smoothstep(t, 0.58, 0.97)));
        if (t === 1) {
            depart();
            return null;
        }
        return wave ? -t : t;
    }
    window.addEventListener("pagehide", () => {
        window.clearTimeout(trip?.unlock);
    });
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
