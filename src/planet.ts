/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { createFrameLoop } from "../shared/frame-loop.ts";
import { bindLandmarkHover, element } from "../shared/controls.ts";
import { createDaylight } from "./daylight.ts";
import { createJourney } from "./journey.ts";
import { bindOrbit } from "./orbit.ts";
import { createLabels } from "./labels.ts";
import { createBackdrop } from "./sky.ts";
import { createLandmarks } from "./landmarks.ts";
import { createOcean } from "./ocean.ts";
import { createFlight, createFlyingFish } from "./flight.ts";

const canvas = element("#planet", HTMLCanvasElement);
const pause = element("#pause", HTMLButtonElement);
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
    const landmarks = createLandmarks();
    const flight = createFlight();
    const fish = createFlyingFish();
    globe.add(ocean.group, ...landmarks.map(({ model }) => model.group), fish.group);
    const sky = createBackdrop();
    scene.add(sky.background, globe, flight.group);

    const pointer = new THREE.Vector2();
    const labels = createLabels(landmarks, pause);
    const gaze = new THREE.Vector2();
    const requestFrame = createFrameLoop(draw);
    let time = 0;
    let paused = reduced.matches;
    const journey = createJourney(
        canvas,
        landmarks,
        globe,
        camera,
        () => !canvas.inert && !paused && !contrast.matches && !reduced.matches,
        requestFrame
    );
    let span = 0;
    let aspect = 1;

    // The viewport and user zoom determine the framing. A journey can
    // animate camera.zoom independently without changing the user's view.
    function frameGlobe() {
        const half = (span * 0.5) / orbit.zoom;
        if (camera.top === 1.78 + half && camera.right === half * aspect) return;
        camera.top = 1.78 + half;
        camera.bottom = 1.78 - half;
        camera.left = -half * aspect;
        camera.right = half * aspect;
        camera.updateProjectionMatrix();
        sky.resize(camera);
    }

    function resize() {
        const { clientWidth: width, clientHeight: height } = canvas;
        if (!width || !height) return;
        const scale = Math.min(devicePixelRatio, 2, Math.sqrt(2400000 / (width * height)));
        renderer.setDrawingBufferSize(width, height, scale);
        aspect = width / height;
        span = Math.max(25.2, 26.9 / aspect, labels.resize(width, height));
        frameGlobe();
        requestFrame();
    }

    function syncPause() {
        if (paused) daylight?.wake.clear();
        pause.setAttribute("aria-pressed", String(paused));
        pause.title = paused ? "播放动画" : "暂停动画";
        requestFrame();
    }

    function draw(delta: number) {
        if (canvas.inert || contrast.matches || context.isContextLost()) return;
        if (!paused) time += delta;
        const t = paused ? 0 : 1 - Math.exp(-delta * 3);
        gaze.lerp(pointer, t);
        if (!journey.active) orbit.update(time, gaze);
        const travel = journey.update(delta, orbit.zoom);
        if (travel === null) return;
        frameGlobe();
        flight.update(time);
        fish.update(time);
        ocean.update(time);
        for (const { model } of landmarks) model.update(time);
        sky.update(time, gaze);
        try {
            if (daylight) daylight.render(scene, sky.sun, time, travel);
            else renderer.render(scene, camera);
        } catch (error) {
            console.error("Planet rendering failed", error);
            suspend();
            return;
        }
        if (!journey.active) labels.update(globe, camera);
        if (!journey.returning && (!paused || journey.active)) requestFrame();
    }

    function setReady(ready: boolean) {
        canvas.inert = !ready;
        document.body.classList.toggle("ready", ready);
    }

    function suspend() {
        orbit.release();
        setReady(false);
        journey.interrupt();
    }

    // Include the ocean in the hit test so it occludes landmarks on the far side.
    const picker = new THREE.Raycaster();
    function landmarkAt(x: number, y: number) {
        const box = canvas.getBoundingClientRect();
        picker.setFromCamera(
            new THREE.Vector2(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2),
            camera
        );
        const hit = picker.intersectObjects(globe.children, true)[0];
        if (!hit) return;
        let root: THREE.Object3D = hit.object;
        while (root.parent && root.parent !== globe) root = root.parent;
        return landmarks.find(({ model }) => model.group === root);
    }

    const orbit = bindOrbit(canvas, globe, pointer, requestFrame, (x, y) => {
        const place = landmarkAt(x, y);
        if (place) journey.enter(place);
    });
    bindLandmarkHover(canvas, (x, y) => !journey.active && !!landmarkAt(x, y));
    canvas.addEventListener("pointermove", (event) => {
        if (event.pointerType === "mouse" && !event.buttons && !paused && !reduced.matches && !journey.active) {
            daylight?.wake.move(event.offsetX, canvas.clientHeight - event.offsetY);
        }
    });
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
        orbit.release();
        journey.interrupt();
        requestFrame();
    });
    canvas.addEventListener("webglcontextlost", suspend);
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
        canvas.inert = true;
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
