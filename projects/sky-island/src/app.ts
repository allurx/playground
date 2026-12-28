/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { bindLandmarkHover, element, connectReturnLink } from "../../../shared/controls.ts";
import { createFrameLoop } from "../../../shared/frame-loop.ts";
import { createLighting } from "../../../shared/lighting.ts";
import { clearRidges, createRoutes } from "./navigation.ts";
import { createWorld, type Sight } from "./world.ts";
import { createAtmosphere } from "./atmosphere.ts";

connectReturnLink();

const canvas = element("#scene", HTMLCanvasElement);
const loading = element("#loading", HTMLDivElement);
const errorPanel = element("#error", HTMLElement);
const toolbar = element(".toolbar", HTMLDivElement);
const pauseButton = element("#pause", HTMLButtonElement);
const atlas = element("#atlas", HTMLElement);
const announcement = element("#announcement", HTMLDivElement);

element("#retry", HTMLButtonElement).addEventListener("click", () => {
    window.location.reload();
});

function showError(message?: string) {
    if (!errorPanel.hidden) return;
    loading.hidden = true;
    errorPanel.hidden = false;
    canvas.inert = true;
    canvas.hidden = true;
    if (atlas.matches(":popover-open")) atlas.hidePopover();
    document.querySelector(".routes")?.remove();
    toolbar.hidden = true;
    toolbar.inert = true;
    if (message) element("#error-detail", HTMLParagraphElement).textContent = message;
    element("#retry", HTMLButtonElement).focus();
}

async function start() {
    let renderer: THREE.WebGLRenderer;
    try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    } catch (error) {
        console.error("WebGL renderer initialization failed", error);
        showError();
        return;
    }

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.12;

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x99aec8, 50, 192);
    const camera = new THREE.PerspectiveCamera(36, 1, 0.5, 490);
    const lightPass = createLighting(renderer, camera);
    const guide = camera.clone();
    const controls = new OrbitControls(guide);
    function connectOrbit() {
        controls.connect(canvas);
        // OrbitControls writes an inline "auto" when reconnecting to the canvas.
        canvas.style.removeProperty("cursor");
    }
    connectOrbit();
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.minPolarAngle = 0.38;
    controls.maxPolarAngle = Math.PI * 0.635;
    controls.minDistance = 20;
    controls.maxDistance = 78;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.8;
    controls.autoRotateSpeed = 0.18;

    scene.add(new THREE.HemisphereLight(0xddeaff, 0xe1c0ae, 1.37));
    const sunlight = new THREE.DirectionalLight(0xffe9c8, 4.45);
    const sunDirection = new THREE.Vector3(38, 49, -32);
    sunlight.position.copy(sunDirection);
    sunlight.castShadow = true;
    sunlight.shadow.mapSize.set(2048, 2048);
    Object.assign(sunlight.shadow.camera, { left: -34, right: 34, top: 29, bottom: -29, near: 12, far: 122 });
    sunlight.shadow.camera.updateProjectionMatrix();
    sunlight.shadow.radius = 2.5;
    sunlight.shadow.normalBias = 0.038;
    sunlight.shadow.bias = -0.0002;
    scene.add(sunlight, sunlight.target);

    const fill = new THREE.DirectionalLight(0xfff5e8, 1.81);
    fill.position.set(-12, 9, 19);
    scene.add(fill);

    // Context loss can occur while the surface maps are loading.
    let active = false;
    const observer = new ResizeObserver(resize);
    canvas.addEventListener("webglcontextlost", (event) => {
        event.preventDefault();
        active = false;
        observer.disconnect();
        controls.enabled = false;
        showError("图形渲染已中断。请重新加载场景。若再次发生，可关闭其他占用显卡的页面后重试。");
    });

    const [atmosphere, world] = await Promise.all([createAtmosphere(camera, sunlight), createWorld()]);
    if (!errorPanel.hidden) return;

    scene.add(atmosphere.backdrop, world.horizon, world.flock, atmosphere.mist, world.group);

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let paused = reducedMotion.matches;
    let orbit = !reducedMotion.matches;
    let elapsed = 0;
    const requestFrame = createFrameLoop(render);
    let flight: ((delta: number) => void) | undefined;
    let focus: Sight | undefined;
    let detail: Sight["detail"];
    const routes = createRoutes(camera, atlas, world.islands, (sight) => {
        canvas.focus({ preventScroll: true });
        goTo(sight);
    });

    // OrbitControls applies the remaining rotation when damping is disabled.
    // Consume it without moving the camera away from the displayed view.
    function clearInertia() {
        const position = guide.position.clone();
        controls.enableDamping = false;
        controls.update(0);
        guide.position.copy(position);
        controls.enableDamping = true;
        controls.update(0);
    }

    // Interpolate in orbit coordinates so the camera stays outside the island, even from the rear.
    function goTo(sight: Sight) {
        detail = focus === sight && !detail ? sight.detail : undefined;
        const { name, offset, min } = detail ?? sight;
        const target = sight.center.clone();
        const deltaCenter = detail?.delta;
        if (deltaCenter) target.add(deltaCenter);
        focus = sight;
        const previousMin = controls.minDistance;
        stopOrbit();
        clearInertia();

        const origin = controls.target.clone();
        const start = new THREE.Spherical().setFromVector3(guide.position.clone().sub(origin));
        const end = new THREE.Spherical().setFromVector3(offset);
        const turn = end.theta - start.theta;
        end.theta = start.theta + Math.atan2(Math.sin(turn), Math.cos(turn));
        const arc = new THREE.Spherical();
        const distance = origin.distanceTo(target);
        let progress = 0;
        flight = (delta) => {
            progress = reducedMotion.matches
                ? 1
                : Math.min(progress + delta / (1.09 + Math.min(1.39, 0.018 * distance)), 1);
            const t = THREE.MathUtils.smootherstep(progress, 0, 1);
            arc.set(
                THREE.MathUtils.lerp(start.radius, end.radius, t) + Math.sin(t * Math.PI) * distance * 0.31,
                THREE.MathUtils.lerp(start.phi, end.phi, t) - Math.sin(t * Math.PI) * Math.min(0.41, 0.016 * distance),
                THREE.MathUtils.lerp(start.theta, end.theta, t)
            );
            target.copy(sight.center);
            if (deltaCenter) target.add(deltaCenter);
            controls.target.lerpVectors(origin, target, t);
            // Keep the orbit outside the island even when a gesture cancels a flight halfway.
            controls.minDistance = THREE.MathUtils.lerp(previousMin, min, t);
            guide.position.setFromSpherical(arc).add(controls.target);
            if (progress === 1) {
                flight = undefined;
                announcement.textContent = name;
            }
        };
        requestFrame();
    }

    function cancelFlight() {
        if (!flight) return;
        flight = undefined;
        detail = undefined;
        const target = controls.target;
        focus = world.islands.reduce((best, next) =>
            next.center.distanceToSquared(target) < best.center.distanceToSquared(target) ? next : best
        );
        requestFrame();
    }
    controls.addEventListener("start", cancelFlight);

    // Pick the visible geometry. Rocks, branches and the turning sails all participate in depth order.
    const raycaster = new THREE.Raycaster();
    function landmarkAt(clientX: number, clientY: number) {
        const bounds = canvas.getBoundingClientRect();
        const pointer = new THREE.Vector2(
            ((clientX - bounds.left) / bounds.width) * 2 - 1,
            1 - ((clientY - bounds.top) / bounds.height) * 2
        );
        raycaster.setFromCamera(pointer, camera);
        // Ignore camera-facing smoke and spray, whose quads extend beyond the visible wisps.
        const hit = raycaster.intersectObject(world.group).find(({ object }) => {
            if (!(object instanceof THREE.Mesh)) return false;
            // Raycaster also visits invisible groups, including the dormant lightning.
            for (let node: THREE.Object3D | null = object; node; node = node.parent) {
                if (!node.visible) return false;
            }
            const { material } = object as THREE.Mesh;
            return Array.isArray(material) || material.depthWrite;
        });
        for (let node = hit?.object.parent; node; node = node.parent) {
            const sight = world.sights.find(({ object }) => object === node);
            if (sight) return sight;
        }
        return undefined;
    }

    function stopOrbit() {
        orbit = false;
        controls.autoRotate = false;
    }
    let press: PointerEvent | undefined;
    canvas.addEventListener("pointerdown", (event) => {
        press = event.isPrimary && event.button === 0 && !atlas.matches(":popover-open") ? event : undefined;
        if (!event.isPrimary) stopOrbit();
    });
    function cancelPress() {
        press = undefined;
    }
    function interruptGesture() {
        cancelPress();
        if (!active) return;
        // A missed pointerup leaves OrbitControls tracking moves on the document.
        // Reconnect to discard its pointers without resetting the current view.
        connectOrbit();
        clearInertia();
    }
    canvas.addEventListener("pointermove", (event) => {
        if (
            press?.pointerId === event.pointerId &&
            Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) >= 6
        ) {
            cancelPress();
            stopOrbit();
        }
    });
    canvas.addEventListener("pointerup", (event) => {
        if (press?.pointerId !== event.pointerId) return;
        const tap = Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) < 6;
        cancelPress();
        if (tap && active) {
            const sight = landmarkAt(event.clientX, event.clientY);
            if (sight) goTo(sight);
        }
    });
    bindLandmarkHover(canvas, (x, y) => !flight && !!landmarkAt(x, y));
    canvas.addEventListener("pointercancel", cancelPress);
    canvas.addEventListener("lostpointercapture", (event) => {
        // Normal release of one finger must leave the other in control.
        if (event.buttons) interruptGesture();
        else cancelPress();
    });
    window.addEventListener("blur", interruptGesture);

    // Damping emits changes until the camera settles, even while the world is paused.
    controls.addEventListener("change", () => {
        if (active && paused) requestFrame();
    });

    function syncControls() {
        controls.autoRotate = orbit && !paused;
        pauseButton.title = paused ? "继续" : "暂停";
        pauseButton.setAttribute("aria-pressed", String(paused));
    }

    function resetView() {
        orbit = !reducedMotion.matches;
        syncControls();
        flight = undefined;
        clearInertia();
        controls.minDistance = 20;
        focus = undefined;
        detail = undefined;
        controls.target.set(1.73, 0.69, -0.49);
        guide.position.set(14.1, 9.69, 37.62);
        camera.zoom = 1;
        routes.update(undefined);
        controls.update(0);
    }

    function resize() {
        const { width, height } = canvas.getBoundingClientRect();
        camera.aspect = width / height;
        routes.resize(width, height);
        const before = focus?.center.clone();
        world.layout(camera.aspect);
        if (before && focus && !flight) {
            const shift = new THREE.Vector3().subVectors(focus.center, before);
            controls.target.add(shift);
            guide.position.add(shift);
        }
        const portrait = 1 - THREE.MathUtils.smoothstep(camera.aspect, 0.51, 1.29);
        const halfWidth = THREE.MathUtils.lerp(0.51, 0.399, portrait);
        camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(halfWidth / camera.aspect)), 36, 91);
        camera.updateProjectionMatrix();
        guide.fov = camera.fov;
        guide.aspect = camera.aspect;
        guide.updateProjectionMatrix();
        const density = Math.min(devicePixelRatio, 2, Math.sqrt(3700000 / (width * height)));
        renderer.setDrawingBufferSize(width, height, density);

        if (active) requestFrame();
    }

    function setPaused(value: boolean) {
        paused = value;
        syncControls();
        if (paused) clearInertia();
        else requestFrame();
        announcement.textContent = paused ? "已暂停" : "已继续";
    }

    function zoom(factor: number) {
        cancelFlight();
        const offset = guide.position.clone().sub(controls.target);
        offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance));
        guide.position.copy(controls.target).add(offset);
        controls.update(0);
    }

    function draw() {
        clearRidges(guide, camera, controls.target, world.islands);
        sunlight.target.position.copy(controls.target);
        sunlight.position.copy(sunDirection).add(controls.target);
        // The encircling horizon moves more slowly than the inhabited islands.
        world.horizon.position.copy(camera.position).multiplyScalar(0.56);
        atmosphere.clock.value = elapsed;
        if (lightPass) lightPass.render(scene);
        else renderer.render(scene, camera);
        routes.update(flight ? undefined : focus);
    }

    function render(delta: number) {
        if (!active) return;
        const traveling = flight !== undefined;
        flight?.(delta);
        controls.update(traveling ? 0 : delta);
        if (!paused) {
            elapsed += delta;
            world.update(elapsed);
        }
        draw();
        if (flight || !paused) requestFrame();
    }

    pauseButton.addEventListener("click", () => {
        setPaused(!paused);
    });
    function restoreView() {
        resetView();
        announcement.textContent = "视角已复位。";
    }
    element("#reset", HTMLButtonElement).addEventListener("click", restoreView);

    function handleKey(event: KeyboardEvent) {
        if (!active || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;

        const key = event.key.toLowerCase();
        if (atlas.matches(":popover-open") && key !== "m") return;
        const sight = world.shortcuts[Number(key) - 1];
        if (sight) {
            event.preventDefault();
            if (!event.repeat) goTo(sight);
        } else if (key === "m") {
            event.preventDefault();
            if (!event.repeat) atlas.togglePopover();
        } else if (event.code === "Space" || key === "p") {
            event.preventDefault();
            if (!event.repeat) setPaused(!paused);
        } else if (key === "r") {
            event.preventDefault();
            if (!event.repeat) restoreView();
        } else if (key === "+" || key === "=" || key === "-") {
            event.preventDefault();
            zoom(key === "-" ? 1.16 : 0.86);
        } else if (event.key.startsWith("Arrow")) {
            stopOrbit();
            cancelFlight();
            event.preventDefault();
            const offset = guide.position.clone().sub(controls.target);
            const spherical = new THREE.Spherical().setFromVector3(offset);
            if (event.key === "ArrowLeft") spherical.theta -= 0.12;
            if (event.key === "ArrowRight") spherical.theta += 0.12;
            if (event.key === "ArrowUp") spherical.phi -= 0.12;
            if (event.key === "ArrowDown") spherical.phi += 0.12;
            spherical.phi = THREE.MathUtils.clamp(spherical.phi, controls.minPolarAngle, controls.maxPolarAngle);
            guide.position.copy(controls.target).add(offset.setFromSpherical(spherical));
            controls.update(0);
        }
    }
    canvas.addEventListener("keydown", handleKey);
    atlas.addEventListener("keydown", handleKey);

    reducedMotion.addEventListener("change", (event) => {
        if (event.matches) {
            orbit = false;
            setPaused(true);
        }
    });

    window.addEventListener("pagehide", (event) => {
        if (event.persisted) return;

        active = false;
        observer.disconnect();
        controls.dispose();
        const geometries = new Set<THREE.BufferGeometry>();
        const materials = new Set<THREE.Material>();
        const textures = new Set<THREE.Texture>();
        scene.traverse((object) => {
            if (!(object instanceof THREE.Mesh)) return;
            if (object instanceof THREE.InstancedMesh) object.dispose();
            const mesh = object as THREE.Mesh;
            geometries.add(mesh.geometry);
            for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
                materials.add(material);
                if (material instanceof THREE.MeshStandardMaterial) {
                    if (material.map) textures.add(material.map);
                    if (material.normalMap) textures.add(material.normalMap);
                    if (material.bumpMap) textures.add(material.bumpMap);
                    if (material.emissiveMap) textures.add(material.emissiveMap);
                }
            }
        });
        for (const geometry of geometries) geometry.dispose();
        for (const material of materials) material.dispose();
        for (const texture of textures) texture.dispose();
        atmosphere.dispose();
        sunlight.shadow.dispose();
        lightPass?.dispose();
        renderer.dispose();
    });

    resize();
    resetView();
    world.update(elapsed);
    draw();
    observer.observe(canvas);
    active = true;
    loading.hidden = true;
    canvas.inert = false;
    toolbar.inert = false;
    if (!paused) requestFrame();
}

void start().catch((error: unknown) => {
    console.error("Sky island initialization failed", error);
    showError("场景加载失败，请重新加载后再试。");
});
