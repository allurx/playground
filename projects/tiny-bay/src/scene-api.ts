/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ScenePalette, SealMode } from "./simulation.ts";
export type { ScenePalette, SealMode } from "./simulation.ts";

/**
 * Tide is measured in millimetres relative to calm water, from -100 to 100.
 */
export interface SceneState {
    palette: ScenePalette;
    paused: boolean;
    tide: number;
    energy: number;
    seal: SealMode;
    capsized: boolean;
    wind: number;
    clarity: number;
    light: number;
}

/**
 * Semantic scene operations shared by the engine and its UI; GPU state stays inside the engine.
 */
export interface SceneApi {
    readonly ready: boolean;
    getState(): SceneState;
    setPalette(name: string): void;
    setPause(paused: boolean): void;
    setTide(value: number): void;
    ripple(): void;
    reset(): void;
    resetView(): void;
}

declare global {
    interface Window {
        scene?: SceneApi;
    }

    interface WindowEventMap {
        "scene:ready": CustomEvent<null>;
        "scene:change": CustomEvent<SceneState>;
        "scene:error": CustomEvent<{ message: string | null }>;
    }
}
