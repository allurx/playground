/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Vec3, type Vec2, clamp, lerp } from "./math.ts";
import { World } from "./simulation.ts";
import { Renderer, WebGPUUnavailableError } from "./renderer.ts";
import { cam, CAM0, fitDist, limitDistance, pickAt, screenRay, waterHit, view, updateCamera } from "./camera.ts";

import { element, connectReturnLink, wheelDeltaPixels } from "../../../shared/controls.ts";
import { createFrameLoop } from "../../../shared/frame-loop.ts";
import type { SceneState } from "./scene-api.ts";

type Drag = { kind: "orbit" } | { kind: "water"; last: Vec3 | null; lt: number; moved: boolean };
interface InputState {
    paused: boolean;
    drag: Drag | null;
    pointers: Map<number, Vec2>;
    mouse: Vec2 | null;
    zoom: number;
}

async function startOcean() {
    const canvas = element("#stage", HTMLCanvasElement);
    const bottomBar = element(".bottom-bar", HTMLElement);
    const pause = element("#pause", HTMLButtonElement);
    const dive = element("#dive", HTMLButtonElement);
    const status = element("#statusText", HTMLElement);
    const fallbackText = element("#fallbackText", HTMLElement);
    const input: InputState = {
        paused: false,
        drag: null,
        pointers: new Map(),
        mouse: null,
        zoom: 1,
    };
    const showFallback = (msg?: string, interrupted = false) => {
        if (msg) fallbackText.textContent = msg;
        document.body.classList.add("scene-error");
        document.body.classList.remove("scene-ready");
        canvas.inert = true;
        bottomBar.inert = true;
        element("#fallback", HTMLElement).classList.add("show");
        status.textContent = interrupted ? "场景已中断" : "场景无法启动";
        window.dispatchEvent(new CustomEvent("scene:error", { detail: { message: fallbackText.textContent } }));
        element("#fallbackTitle", HTMLElement).focus({ preventScroll: true });
    };
    const world = new World();
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let renderer: Renderer;
    try {
        renderer = await Renderer.create(canvas, world, () => {
            showFallback("图形设备的连接中断了。请重新加载页面。", true);
        });
    } catch (e) {
        showFallback(e instanceof WebGPUUnavailableError ? undefined : "场景加载失败，请重新加载后再试。");
        console.error("Scene initialization failed:", e);
        return;
    }
    if (renderer.lost) return;

    const getState = (): SceneState => ({
        palette: world.weather,
        paused: input.paused,
        tide: Math.round(world.tide * 1000),
        energy: world.water.energy,
        wind: world.wind,
        clarity: world.clarity,
        light: world.light,
    });
    const scheduleFrame = createFrameLoop(frame);
    // Refresh the cursor after input or a layout change, without tracing a ray on every wave frame.
    let refreshHover = false;
    const requestFrame = () => {
        refreshHover = true;
        scheduleFrame();
    };
    const changed = () => {
        requestFrame();
        window.dispatchEvent(new CustomEvent("scene:change", { detail: getState() }));
    };
    const swatches = document.querySelectorAll<HTMLElement>(".swatch");
    const applyPalette = (name: string) => {
        if (name !== "lagoon" && name !== "raspberry" && name !== "lime" && name !== "sunset") return false;
        world.weather = name;
        document.body.dataset["weather"] = name;
        swatches.forEach((b) => {
            b.setAttribute("aria-pressed", String(b.dataset["palette"] === name));
        });
        return true;
    };
    const setPalette = (name: string) => {
        if (applyPalette(name)) changed();
    };
    swatches.forEach((b) => {
        b.addEventListener("click", () => {
            setPalette(b.dataset["palette"] ?? "");
        });
    });
    const setTide = (value: number) => {
        if (!Number.isFinite(value)) return;
        world.setTide(Math.round(clamp(value, -100, 100)) / 1000);
        changed();
    };
    const ripple = () => {
        if (input.paused) setPause(false);
        world.water.stir(0.85, 1.12, 2.4);
        world.water.stir(-0.65, 1.3, 1.6);
    };
    const reset = () => {
        cancelGesture();
        world.reset();
        world.setTide(0);
        applyPalette("lagoon");
        applyPause(world.reduced);
        changed();
    };
    const applyPause = (on: boolean) => {
        input.paused = on;
        if (on) cancelGesture();
        pause.setAttribute("aria-pressed", String(on));
        pause.title = on ? "继续" : "暂停";
        status.textContent = on ? "时间暂歇" : "动画已继续";
    };
    const setPause = (on: boolean) => {
        applyPause(on);
        changed();
    };
    world.reduced = reducedMotion.matches;
    if (world.reduced) setPause(true);
    reducedMotion.addEventListener("change", () => {
        world.reduced = reducedMotion.matches;
        if (world.reduced) setPause(true);
        else requestFrame();
    });
    pause.addEventListener("click", () => {
        setPause(!input.paused);
    });
    let surfacePose = { ...CAM0, zoom: 1 };
    function toggleDepth() {
        cancelGesture();
        if (cam.submerged) {
            cam.az = surfacePose.az;
            cam.el = surfacePose.el;
            input.zoom = surfacePose.zoom;
        } else {
            surfacePose = { ...cam, zoom: input.zoom };
            cam.az = 0.64;
            cam.el = 0.067;
            input.zoom = 1;
        }
        cam.submerged = !cam.submerged;
        cam.dist = input.zoom * fitDist();
        dive.title = cam.submerged ? "返回海面" : "潜入水下";
        dive.setAttribute("aria-label", dive.title);
        dive.toggleAttribute("data-submerged", cam.submerged);
        status.textContent = cam.submerged ? "已潜入水下" : "已回到海面";
        requestFrame();
    }
    dive.addEventListener("click", toggleDepth);
    const resetView = () => {
        if (cam.submerged) toggleDepth();
        else cancelGesture();
        cam.az = CAM0.az;
        cam.el = CAM0.el;
        cam.dist = fitDist();
        input.zoom = 1;
        requestFrame();
    };
    element("#resetView", HTMLButtonElement).addEventListener("click", resetView);
    const tilt = (dy: number) => {
        cam.el = clamp(cam.el + dy, cam.submerged ? -1.39 : -0.61, 1.3);
    };
    const zoom = (ratio: number) => {
        cam.dist = limitDistance(cam.dist * ratio);
        input.zoom = cam.dist / fitDist();
        requestFrame();
    };
    window.addEventListener("keydown", (e) => {
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || renderer.lost) return;
        if (
            e.target instanceof Element &&
            e.target.closest('input, textarea, select, button, a, summary, [contenteditable="true"]')
        )
            return;
        if (e.code === "Space") {
            e.preventDefault();
            if (!e.repeat) setPause(!input.paused);
        }
        if (e.target === canvas) {
            const arrows: Record<string, Vec2 | undefined> = {
                ArrowLeft: [-0.12, 0],
                ArrowRight: [0.12, 0],
                ArrowUp: [0, 0.08],
                ArrowDown: [0, -0.08],
            };
            const arrow = arrows[e.code];
            if (arrow) {
                e.preventDefault();
                cam.az += arrow[0];
                tilt(arrow[1]);
                requestFrame();
            }
            if (!cam.submerged && !e.repeat && e.key.toLowerCase() === "w") ripple();
            if (!e.repeat && e.key.toLowerCase() === "d") toggleDepth();
            if (!e.repeat && e.key.toLowerCase() === "p") setPause(!input.paused);
            if (!e.repeat && e.key.toLowerCase() === "r") resetView();
            if (e.key === "+" || e.key === "-" || e.key === "=") {
                e.preventDefault();
                zoom(e.key === "-" ? 1.1 : 0.9);
            }
        }
    });

    // Pointer interaction
    const rel = (e: PointerEvent): Vec2 => {
        const r = canvas.getBoundingClientRect();
        return [e.clientX - r.left, e.clientY - r.top];
    };
    function endDrag() {
        input.drag = null;
        canvas.classList.remove("is-grabbing", "is-water");
    }
    function cancelGesture() {
        endDrag();
        input.pointers.clear();
    }
    function beginDrag(e: PointerEvent, x: number, y: number) {
        input.mouse = null;
        canvas.classList.remove("is-water");
        canvas.classList.add("is-grabbing");
        if (e.button === 2 || cam.submerged || input.paused) {
            input.drag = { kind: "orbit" };
            return;
        }
        const pk = pickAt(x, y, world);
        if (pk.kind === "water") {
            input.drag = { kind: "water", last: pk.q, lt: performance.now(), moved: false };
            canvas.classList.replace("is-grabbing", "is-water");
        } else input.drag = { kind: "orbit" };
    }
    function moveDrag(x: number, y: number, previous: Vec2) {
        const d = input.drag;
        if (!d) return;
        if (d.kind === "orbit") {
            cam.az -= (x - previous[0]) * 0.0062;
            tilt((y - previous[1]) * 0.0048);
            requestFrame();
            return;
        }
        d.moved = true;
        const q = waterHit(screenRay(x, y), world);
        if (!q) {
            d.last = null;
            return;
        }
        const now = performance.now();
        if (d.last) {
            const distance = Math.hypot(q[0] - d.last[0], q[2] - d.last[2]);
            const count = Math.min(12, Math.ceil(distance / 0.043));
            const speed = (1000 * distance) / Math.max(1, now - d.lt);
            for (let step = 1; step <= count; step++) {
                const px = lerp(d.last[0], q[0], step / count);
                const pz = lerp(d.last[2], q[2], step / count);
                world.water.stir(px, pz, speed, distance / count);
            }
        }
        d.last = q;
        d.lt = now;
    }
    canvas.addEventListener("contextmenu", (e) => {
        e.preventDefault();
    });
    canvas.addEventListener("pointerdown", (e) => {
        if (input.pointers.size >= 2 || (e.button !== 0 && e.button !== 2)) return;
        // Native pointer focus avoids promoting the first click to keyboard-visible focus.
        canvas.setPointerCapture(e.pointerId);
        const [x, y] = rel(e);
        input.pointers.set(e.pointerId, [x, y]);
        if (input.pointers.size === 2) endDrag();
        else beginDrag(e, x, y);
    });
    canvas.addEventListener("pointermove", (e) => {
        const [x, y] = rel(e);
        const previous = input.pointers.get(e.pointerId);
        if (!previous) {
            if (!input.pointers.size && !e.buttons && e.pointerType === "mouse") {
                input.mouse = [x, y];
                refreshHover = true;
            }
            return;
        }
        // Pressure-only events must not turn a tap into a zero-length stroke.
        if (previous[0] === x && previous[1] === y) return;
        if (input.pointers.size === 2) {
            // Each moving finger contributes half of the midpoint displacement.
            for (const other of input.pointers.values()) {
                if (other === previous) continue;
                const before = Math.max(1, Math.hypot(previous[0] - other[0], previous[1] - other[1]));
                const after = Math.max(1, Math.hypot(x - other[0], y - other[1]));
                cam.az -= (x - previous[0]) * 0.002;
                tilt((y - previous[1]) * 0.0015);
                zoom(before / after);
            }
        } else moveDrag(x, y, previous);
        input.pointers.set(e.pointerId, [x, y]);
    });
    const up = (e: PointerEvent) => {
        if (!input.pointers.delete(e.pointerId) || input.pointers.size) return;
        if (e.type === "pointerup" && input.drag?.kind === "water" && input.drag.last && !input.drag.moved) {
            world.water.stir(input.drag.last[0], input.drag.last[2], 1.6);
        }
        endDrag();
        if (e.type === "pointerup" && e.pointerType === "mouse") {
            input.mouse = rel(e);
            refreshHover = true;
        }
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("lostpointercapture", up);
    window.addEventListener("blur", () => {
        input.mouse = null;
        cancelGesture();
    });
    canvas.addEventListener("pointerleave", (e) => {
        if (e.pointerType === "mouse" && !input.drag) {
            input.mouse = null;
            canvas.classList.remove("is-water");
        }
    });
    canvas.addEventListener(
        "wheel",
        (e) => {
            e.preventDefault();
            zoom(Math.exp(wheelDeltaPixels(e, canvas) * 0.0011));
        },
        { passive: false }
    );

    resetView();
    const observer = new ResizeObserver(requestFrame);
    observer.observe(canvas);
    window.addEventListener("pagehide", (event) => {
        if (event.persisted) return;
        observer.disconnect();
        renderer.dispose();
    });
    window.addEventListener("resize", requestFrame);

    function frame(dt: number) {
        if (renderer.lost) return;
        if (!input.paused && dt > 0) {
            world.advance(dt);
            if (world.bad()) {
                console.warn("simulation reset after an invalid state");
                world.reset();
            }
        }

        const { clientWidth, clientHeight } = canvas;
        if (clientWidth !== view.w || clientHeight !== view.h) cancelGesture();
        updateCamera(clientWidth, clientHeight, input.zoom, world.water.level);
        if (refreshHover && input.mouse && !input.paused && !cam.submerged) {
            canvas.classList.toggle("is-water", pickAt(...input.mouse, world).kind === "water");
        }
        refreshHover = false;
        renderer.render(view);
        if (!input.paused) scheduleFrame();
    }

    // UI controls use semantic scene operations without directly changing physics objects or GPU state.
    window.scene = Object.freeze({
        get ready() {
            return !renderer.lost;
        },
        getState,
        setPalette,
        setPause,
        setTide,
        ripple,
        reset,
        resetView,
    });
    document.body.classList.add("scene-ready");
    status.classList.add("sr-only");
    canvas.inert = false;
    bottomBar.inert = false;
    status.textContent = input.paused ? "时间暂歇" : "海面已苏醒";
    window.dispatchEvent(new CustomEvent("scene:ready"));
}

connectReturnLink();
void startOcean();
