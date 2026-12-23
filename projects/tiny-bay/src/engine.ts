/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Vec3, type Vec2, clamp, lerp } from "./math.ts";
import { World } from "./simulation.ts";
import { Renderer } from "./renderer.ts";
import { cam, CAM0, fitDist, pickAt, screenRay, waterHit, view, updateCamera } from "./camera.ts";
import { terrainH } from "./terrain.ts";

import { element, connectReturnLink } from "../../../shared/controls.ts";
import { createFrameLoop } from "../../../shared/frame-loop.ts";
import type { SceneState } from "./scene-api.ts";

type Drag =
    | { kind: "orbit"; x: number; y: number }
    | { kind: "boat" }
    | { kind: "water"; last: Vec3 | null; lt: number; moved: boolean };
interface InputState {
    paused: boolean;
    drag: Drag | null;
    pointers: Map<number, Vec2>;
    pinch: { d: number; dist: number; mx: number; my: number } | null;
    zoom: number;
}

async function startBay() {
    const canvas = element("#stage", HTMLCanvasElement);
    const bottomBar = element(".bottom-bar", HTMLElement);
    const pause = element("#pause", HTMLButtonElement);
    const status = element("#statusText", HTMLElement);
    const fallbackText = element("#fallbackText", HTMLElement);
    const input: InputState = {
        paused: false,
        drag: null,
        pointers: new Map(),
        pinch: null,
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
            showFallback("图形设备的连接中断了。请重新加载页面，让小岛再次浮现。", true);
        });
    } catch (e) {
        showFallback();
        console.error("Scene initialization failed:", e);
        return;
    }
    if (renderer.lost) return;

    const getState = (): SceneState => ({
        palette: world.weather,
        paused: input.paused,
        tide: Math.round(world.tide * 1000),
        energy: world.water.energy,
        seal: world.objects.seal.mode,
        capsized: world.objects.boat.capsized,
        wind: world.wind,
        clarity: world.clarity,
        light: world.light,
    });
    const requestFrame = createFrameLoop(frame);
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
        endDrag();
        world.reset();
        world.setTide(0);
        applyPalette("lagoon");
        applyPause(world.reduced);
        changed();
    };
    const applyPause = (on: boolean) => {
        input.paused = on;
        if (on) {
            endDrag();
            clearHover();
        }
        pause.setAttribute("aria-pressed", String(on));
        pause.title = on ? "继续" : "暂停";
        status.textContent = on ? "时间暂歇" : "海湾已苏醒";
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
    const resetView = () => {
        cam.az = CAM0.az;
        cam.el = CAM0.el;
        cam.dist = fitDist();
        input.zoom = 1;
        requestFrame();
    };
    element("#resetView", HTMLButtonElement).addEventListener("click", resetView);
    const zoom = (ratio: number) => {
        cam.dist = clamp(cam.dist * ratio, 3.2, 36);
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
                cam.el = clamp(cam.el + arrow[1], 0.056, 1.3);
                requestFrame();
            }
            if (!e.repeat && e.key.toLowerCase() === "w") ripple();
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
        world.objects.boat.held = false;
        input.drag = null;
        canvas.classList.remove("is-grabbing");
    }
    function beginDrag(e: PointerEvent, x: number, y: number) {
        clearHover();
        canvas.classList.add("is-grabbing");
        if (e.button === 2 || input.paused) {
            input.drag = { kind: "orbit", x, y };
            return;
        }
        const pk = pickAt(x, y, world);
        if (pk.kind === "boat") {
            input.drag = { kind: "boat" };
            world.objects.boat.held = true;
        } else if (pk.kind === "water") {
            input.drag = { kind: "water", last: pk.q, lt: performance.now(), moved: false };
        } else input.drag = { kind: "orbit", x, y };
    }
    function moveDrag(x: number, y: number) {
        const d = input.drag;
        if (!d) return;
        if (d.kind === "orbit") {
            cam.az -= (x - d.x) * 0.0062;
            cam.el = clamp(cam.el + (y - d.y) * 0.0048, 0.056, 1.3);
            d.x = x;
            d.y = y;
            requestFrame();
            return;
        }
        const q = waterHit(screenRay(x, y), world);
        if (!q) {
            if (d.kind === "water") d.last = null;
            return;
        }
        if (d.kind === "boat") {
            if (terrainH(q[0], q[2]) < world.water.level - 0.07 && Math.hypot(q[0], q[2]) < 80) {
                world.water.stir(q[0], q[2], 1.4, Math.hypot(q[0] - world.objects.boat.x, q[2] - world.objects.boat.z));
                world.objects.boat.x = q[0];
                world.objects.boat.z = q[2];
            }
            return;
        }
        const L = world.water.level;
        const now = performance.now();
        if (d.last) {
            const distance = Math.hypot(q[0] - d.last[0], q[2] - d.last[2]);
            const count = Math.min(12, Math.ceil(distance / 0.043));
            const speed = (1000 * distance) / Math.max(1, now - d.lt);
            for (let step = 1; step <= count; step++) {
                const px = lerp(d.last[0], q[0], step / count);
                const pz = lerp(d.last[2], q[2], step / count);
                if (terrainH(px, pz) < L - 0.01) world.water.stir(px, pz, speed, distance / count);
            }
        }
        d.moved = true;
        d.last = q;
        d.lt = now;
    }
    canvas.addEventListener("contextmenu", (e) => {
        e.preventDefault();
    });
    const startPinch = () => {
        const [a, b] = [...input.pointers.values()] as [Vec2, Vec2, ...Vec2[]];
        input.pinch = {
            d: Math.hypot(a[0] - b[0], a[1] - b[1]),
            dist: cam.dist,
            mx: (a[0] + b[0]) / 2,
            my: (a[1] + b[1]) / 2,
        };
    };
    canvas.addEventListener("pointerdown", (e) => {
        // Native pointer focus avoids promoting the first click to keyboard-visible focus.
        canvas.setPointerCapture(e.pointerId);
        const [x, y] = rel(e);
        input.pointers.set(e.pointerId, [x, y]);
        if (input.pointers.size === 2) {
            endDrag();
            startPinch();
            return;
        }
        if (input.pointers.size > 2) return;
        beginDrag(e, x, y);
    });
    canvas.addEventListener("pointermove", (e) => {
        const [x, y] = rel(e);
        if (!input.pointers.has(e.pointerId)) {
            if (!input.drag && !input.pinch && e.pointerType === "mouse") hover(x, y);
            return;
        }
        input.pointers.set(e.pointerId, [x, y]);
        if (input.pinch && input.pointers.size >= 2) {
            const [a, b] = [...input.pointers.values()] as [Vec2, Vec2, ...Vec2[]];
            const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
            cam.dist = clamp((input.pinch.dist * input.pinch.d) / Math.max(d, 1), 3.2, 36);
            input.zoom = cam.dist / fitDist();
            requestFrame();
            const mx = (a[0] + b[0]) / 2,
                my = (a[1] + b[1]) / 2;
            cam.az -= (mx - input.pinch.mx) * 0.004;
            cam.el = clamp(cam.el + (my - input.pinch.my) * 0.003, 0.056, 1.3);
            input.pinch.mx = mx;
            input.pinch.my = my;
            return;
        }
        if (input.drag) moveDrag(x, y);
    });
    const up = (e: PointerEvent) => {
        if (!input.pointers.delete(e.pointerId)) return;
        if (input.pinch) {
            if (input.pointers.size < 2) input.pinch = null;
            else startPinch();
            return;
        }
        if (e.type === "pointerup" && input.drag?.kind === "water" && input.drag.last && !input.drag.moved) {
            world.water.stir(input.drag.last[0], input.drag.last[2], 1.6);
        }
        endDrag();
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("lostpointercapture", up);
    window.addEventListener("blur", () => {
        endDrag();
        input.pointers.clear();
        input.pinch = null;
    });
    canvas.addEventListener("pointerleave", (e) => {
        if (e.pointerType === "mouse") clearHover();
    });
    canvas.addEventListener(
        "wheel",
        (e) => {
            e.preventDefault();
            zoom(Math.exp(e.deltaY * 0.0011));
        },
        { passive: false }
    );
    let hoverAt = 0;
    function clearHover() {
        canvas.classList.remove("is-pick", "is-water");
    }
    function hover(x: number, y: number) {
        if (input.paused) return;
        const now = performance.now();
        if (now - hoverAt < 30) return;
        hoverAt = now;
        const pk = pickAt(x, y, world),
            k = pk.kind;
        canvas.classList.toggle("is-pick", k === "boat");
        canvas.classList.toggle("is-water", k === "water");
    }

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
        const w = canvas.clientWidth,
            h = canvas.clientHeight;
        const previousFit = fitDist();
        view.w = w;
        view.h = h;
        const nextFit = fitDist();
        if (nextFit !== previousFit) cam.dist = clamp(nextFit * input.zoom, 3.2, 36);
        updateCamera(canvas);
        renderer.render(view);
        if (!input.paused) requestFrame();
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
    status.textContent = input.paused ? "时间暂歇" : "海湾已苏醒";
    window.dispatchEvent(new CustomEvent("scene:ready"));
}

connectReturnLink();
void startBay();
