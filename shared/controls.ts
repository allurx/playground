/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Report a broken entry template before starting the renderer.
 */
export function element<T extends Element>(selector: string, type: new () => T): T {
    const target = document.querySelector(selector);
    if (!(target instanceof type)) throw new Error(`Missing or invalid scene element: ${selector}`);
    return target;
}

/**
 * Keep wheel zoom consistent across pixel, line and page scrolling.
 * Use a 16px line on canvases, which have no text to measure.
 */
export function wheelDeltaPixels(event: WheelEvent, canvas: HTMLCanvasElement) {
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return event.deltaY * 16;
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) return event.deltaY * canvas.clientHeight;
    return event.deltaY;
}

/**
 * Picking the full 3D scene can take several milliseconds. Wait for the
 * pointer to settle and leave activation to the scene's own tap handler.
 */
export function bindLandmarkHover(canvas: HTMLCanvasElement, hitTest: (x: number, y: number) => boolean) {
    let pending: number | undefined;
    function clear() {
        window.clearTimeout(pending);
        canvas.classList.remove("is-target");
    }

    function hover(event: PointerEvent) {
        if (event.pointerType !== "mouse" || event.buttons) return;
        window.clearTimeout(pending);
        pending = window.setTimeout(() => {
            canvas.classList.toggle("is-target", !canvas.inert && hitTest(event.clientX, event.clientY));
        }, 80);
    }

    canvas.addEventListener("pointermove", hover);
    canvas.addEventListener("pointerup", hover);
    canvas.addEventListener("pointerdown", clear);
    canvas.addEventListener("pointerleave", clear);
    canvas.addEventListener("wheel", clear, { passive: true });
    canvas.addEventListener("keydown", clear);
    window.addEventListener("blur", clear);
}

// Allow keyboard activation and primary clicks. Leave modified clicks to the browser.
export function isPlainActivation(event: MouseEvent) {
    return (
        !event.defaultPrevented &&
        event.button === 0 &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey
    );
}

/**
 * A previous gallery entry can restore its live scene from the back/forward cache.
 * Keep normal links for direct visits, standalone files and other navigation histories.
 */
export function connectReturnLink() {
    const link = element("#playgroundLink", HTMLAnchorElement);
    link.addEventListener("click", (event) => {
        if (!isPlainActivation(event) || !("navigation" in window)) return;
        const navigation = window.navigation;
        const current = navigation.currentEntry;
        if (!current || current.index < 1) return;
        // Following the gallery's skip link adds #main to the same page.
        const previous = navigation.entries()[current.index - 1]?.url;
        if (previous?.split("#", 1)[0] !== link.href) return;

        event.preventDefault();
        history.back();
    });
}
