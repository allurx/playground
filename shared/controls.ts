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
 * A previous gallery entry can restore its live scene from the back/forward cache.
 * Keep normal links for direct visits, standalone files and other navigation histories.
 */
export function connectReturnLink() {
    const link = element("#playgroundLink", HTMLAnchorElement);
    link.addEventListener("click", (event) => {
        if (
            event.defaultPrevented ||
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
        )
            return;
        if (!("navigation" in window)) return;
        const navigation = window.navigation;
        const current = navigation.currentEntry;
        if (!current || current.index < 1 || navigation.entries()[current.index - 1]?.url !== link.href) return;
        event.preventDefault();
        history.back();
    });
}
