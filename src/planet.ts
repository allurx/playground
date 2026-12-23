/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { createFrameLoop } from "../shared/frame-loop.ts";
import { element } from "../shared/controls.ts";
import { createDaylight } from "./daylight.ts";
import { createJourney } from "./journey.ts";
import { bindRotation } from "./rotation.ts";
import { createLabels } from "./labels.ts";
import { createBackdrop } from "./sky.ts";
import { createHighlands } from "./highlands.ts";
import { createHarbour } from "./harbour.ts";
import { createOcean } from "./ocean.ts";
import { createFlight, createFlyingFish } from "./flight.ts";

const canvas = element("#planet", HTMLCanvasElement);
const pause = element("#pause", HTMLButtonElement);
const castle = element(".castle", HTMLAnchorElement);
const bay = element(".bay", HTMLAnchorElement);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const contrast = matchMedia("(forced-colors: active)");

function lightPlanet(scene: THREE.Scene) {
    const sun = new THREE.DirectionalLight(0xffe8c8, 5.36);
    sun.position.set(19, 21, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(2048);
    Object.assign(sun.shadow.camera, { left: -14, right: 14, bottom: -14, top: 14, near: 8, far: 49 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.00021;
    sun.shadow.normalBias = 0.017;
    sun.shadow.radius = 2.1;
    const fill = new THREE.DirectionalLight(0xfff4ea, 1.54);
    fill.position.set(-8, 6, 10);
    // Soft violet from the nebula and a cool reflection below the waterline.
    const rim = new THREE.DirectionalLight(0xe1baff, 2.64);
    rim.position.set(-10, 4, -12);
    scene.add(sun, fill, rim, new THREE.HemisphereLight(0xfff4ef, 0x8cdded, 1.37));
}

function start(context: WebGL2RenderingContext) {
    const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.1;
    const camera = new THREE.OrthographicCamera(-16, 16, 13.55, -10, 0.1, 110);
    camera.position.z = 45;
    const scene = new THREE.Scene();
    lightPlanet(scene);
    let daylight = createDaylight(renderer, camera);
    const globe = new THREE.Group();
    const ocean = createOcean();
    const harbour = createHarbour();
    const highlands = createHighlands();
    const flight = createFlight();
    const fish = createFlyingFish();
    globe.add(ocean.group, harbour.group, highlands.group, fish.group);
    const sky = createBackdrop();
    scene.add(sky.background, globe, flight.group);

    const pointer = new THREE.Vector2();
    const labels = createLabels(bay, castle, pause);
    const gaze = new THREE.Vector2();
    const requestFrame = createFrameLoop(draw);
    let time = 0;
    let paused = reduced.matches;
    let active = false;
    const journey = createJourney(
        canvas,
        bay,
        castle,
        globe,
        camera,
        () => active && !paused && !contrast.matches && !reduced.matches,
        requestFrame
    );
    let span = 0;
    let lastTilt = Number.NaN;

    // Raise the upper edge as the summit tips away, with the sea still inside the lower edge.
    function frameGlobe(tilt: number) {
        if (tilt === lastTilt) return;
        lastTilt = tilt;
        const half = span * 0.5;
        const center = 1.78 + Math.max(-tilt, 0) * 3.1;
        camera.top = center + half;
        camera.bottom = center - half;
        camera.updateProjectionMatrix();
        sky.resize(camera);
    }

    function resize() {
        const { clientWidth: width, clientHeight: height } = canvas;
        if (!width || !height) return;
        const scale = Math.min(devicePixelRatio, 2, Math.sqrt(2400000 / (width * height)));
        renderer.setDrawingBufferSize(width, height, scale);
        const aspect = width / height;
        const spaceForLinks = labels.resize(width, height);
        span = Math.max(25.2, 26.9 / aspect, spaceForLinks);
        camera.left = (-span * aspect) / 2;
        camera.right = -camera.left;
        lastTilt = Number.NaN;
        frameGlobe(globe.rotation.x);
        requestFrame();
    }

    function syncPause() {
        pause.setAttribute("aria-pressed", String(paused));
        pause.title = paused ? "播放动画" : "暂停动画";
        requestFrame();
    }

    function draw(delta: number) {
        if (!active || contrast.matches || context.isContextLost()) return;
        if (!paused) time += delta;
        const t = paused ? 0 : 1 - Math.exp(-delta * 3);
        gaze.lerp(pointer, t);
        if (!journey.active) rotation.update(time, gaze);
        frameGlobe(globe.rotation.x);
        flight.update(time);
        fish.update(time);
        ocean.update(time);
        harbour.update(time);
        highlands.update(time);
        sky.update(time, gaze);
        const travel = journey.update(delta);
        if (travel === null) return;
        if (daylight) daylight.render(scene, sky.sun, time, travel);
        else renderer.render(scene, camera);
        if (!journey.active) labels.update(globe, camera);
        if (!journey.returning && (!paused || journey.active)) requestFrame();
    }

    function setReady(ready: boolean) {
        active = ready;
        canvas.inert = !ready;
        document.body.classList.toggle("ready", ready);
    }

    // Keep both native links usable independently of WebGL picking and dragging.
    const picker = new THREE.Raycaster();
    function select(x: number, y: number) {
        const box = canvas.getBoundingClientRect();
        picker.setFromCamera(
            new THREE.Vector2(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2),
            camera
        );
        const hit = picker.intersectObjects(globe.children, true)[0];
        if (!hit) return;
        let root: THREE.Object3D = hit.object;
        while (root.parent && root.parent !== globe) root = root.parent;
        if (root === highlands.group) journey.enter(castle);
        if (root === harbour.group) journey.enter(bay);
    }

    const rotation = bindRotation(canvas, globe, pointer, requestFrame, select);
    pause.addEventListener("click", () => {
        paused = !paused;
        syncPause();
    });
    reduced.addEventListener("change", () => {
        if (reduced.matches) {
            journey.interrupt();
            paused = true;
            syncPause();
        }
    });
    contrast.addEventListener("change", () => {
        rotation.release();
        journey.interrupt();
        requestFrame();
    });
    canvas.addEventListener("webglcontextlost", () => {
        rotation.release();
        setReady(false);
        journey.interrupt();
    });
    canvas.addEventListener("webglcontextrestored", () => {
        // The multisampled buffers belonged to the previous context.
        daylight = createDaylight(renderer, camera);
        setReady(true);
        resize();
    });
    window.addEventListener("pageshow", (event) => {
        if (!event.persisted) return;
        resize();
        journey.restore();
    });
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    window.addEventListener("pagehide", (event) => {
        if (event.persisted) return;
        active = false;
        observer.disconnect();
        renderer.dispose();
    });
    setReady(!context.isContextLost());
    resize();
    syncPause();
    // Draw once before starting the return clock. Shader compilation can take several frames.
    draw(0);
    journey.restore();
}

const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
if (context) {
    try {
        start(context);
    } catch (error) {
        console.error("Planet initialization failed", error);
        document.body.classList.remove("ready");
        canvas.inert = true;
    }
}
