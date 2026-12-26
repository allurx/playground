/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { bindLandmarkHover, element, connectReturnLink } from "../../../shared/controls.ts";
import { createFrameLoop } from "../../../shared/frame-loop.ts";
import { createLighting } from "../../../shared/lighting.ts";
import { createWorld } from "./world.ts";
import { createAtmosphere } from "./atmosphere.ts";
import { createLandmarks } from "./landmarks.ts";

connectReturnLink();

const canvas = element("#scene", HTMLCanvasElement);
const loading = element("#loading", HTMLDivElement);
const errorPanel = element("#error", HTMLElement);
const toolbar = element(".toolbar", HTMLDivElement);
const pauseButton = element("#pause", HTMLButtonElement);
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
    const camera = new THREE.PerspectiveCamera(36, 1, 0.5, 180);
    const lightPass = createLighting(renderer, camera);
    const controls = new OrbitControls(camera, canvas);
    // OrbitControls writes an inline "auto" when connecting to the canvas.
    canvas.style.removeProperty("cursor");
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.minPolarAngle = 0.38;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 20;
    controls.maxDistance = 78;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.8;
    controls.autoRotateSpeed = 0.3;

    scene.add(new THREE.HemisphereLight(0xdbedff, 0xf8c989, 1.68));
    const sunlight = new THREE.DirectionalLight(0xffe4b5, 4.98);
    sunlight.position.set(7, 21, -30);
    sunlight.castShadow = true;
    sunlight.shadow.mapSize.set(2048, 2048);
    Object.assign(sunlight.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 85 });
    sunlight.shadow.camera.updateProjectionMatrix();
    sunlight.shadow.radius = 2.5;
    sunlight.shadow.normalBias = 0.022;
    sunlight.shadow.bias = -0.0002;
    scene.add(sunlight);

    const fill = new THREE.DirectionalLight(0xffecd4, 1.66);
    fill.position.set(-12, 7, 19);
    scene.add(fill);

    // The context can be lost while the panorama is still loading.
    let active = false;
    const observer = new ResizeObserver(resize);
    canvas.addEventListener("webglcontextlost", (event) => {
        event.preventDefault();
        active = false;
        observer.disconnect();
        controls.enabled = false;
        showError("图形渲染已中断。请重新加载场景。若再次发生，可关闭其他占用显卡的页面后重试。");
    });

    const atmosphere = await createAtmosphere(camera, sunlight);
    if (!errorPanel.hidden) return;

    const world = createWorld();
    const landmarks = createLandmarks();
    scene.add(atmosphere.backdrop, atmosphere.mist, world.group, landmarks.group);

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let paused = reducedMotion.matches;
    let orbit = !reducedMotion.matches;
    let elapsed = 9;
    const requestFrame = createFrameLoop(render);
    let flight: ((delta: number) => void) | undefined;

    // OrbitControls applies the remaining rotation when damping is disabled.
    // Consume it without moving the camera away from the displayed view.
    function clearInertia() {
        const position = camera.position.clone();
        controls.enableDamping = false;
        controls.update(0);
        camera.position.copy(position);
        controls.enableDamping = true;
        controls.update(0);
    }

    // Interpolate in orbit coordinates so the camera stays outside the island, even from the rear.
    function goTo(target: THREE.Vector3, offset: THREE.Vector3, name: string) {
        stopOrbit();
        clearInertia();

        const origin = controls.target.clone();
        const start = new THREE.Spherical().setFromVector3(camera.position.clone().sub(origin));
        const end = new THREE.Spherical().setFromVector3(offset);
        const turn = end.theta - start.theta;
        end.theta = start.theta + Math.atan2(Math.sin(turn), Math.cos(turn));
        const arc = new THREE.Spherical();
        let progress = 0;
        flight = (delta) => {
            progress = reducedMotion.matches ? 1 : Math.min(progress + delta / 1.2, 1);
            const t = THREE.MathUtils.smootherstep(progress, 0, 1);
            arc.set(
                THREE.MathUtils.lerp(start.radius, end.radius, t),
                THREE.MathUtils.lerp(start.phi, end.phi, t),
                THREE.MathUtils.lerp(start.theta, end.theta, t)
            );
            controls.target.lerpVectors(origin, target, t);
            // Keep the orbit outside the island even when a gesture cancels a flight halfway.
            controls.minDistance = 12 + controls.target.length();
            camera.position.setFromSpherical(arc).add(controls.target);
            if (progress === 1) {
                flight = undefined;
                announcement.textContent = name;
            }
        };
        requestFrame();
    }

    controls.addEventListener("start", () => {
        flight = undefined;
    });
    const clock = () => {
        goTo(new THREE.Vector3(0, 3.68, -2.3), new THREE.Vector3(-4.95, 3.6, 18.3), "钟楼");
    };
    const mill = () => {
        goTo(new THREE.Vector3(5.8, 2.86, -1.9), new THREE.Vector3(9.6, 4.4, 16.6), "风车");
    };
    const falls = () => {
        goTo(new THREE.Vector3(0, -1.8, 6.1), new THREE.Vector3(-8.3, 4.8, 17.6), "瀑布");
    };
    const spring = () => {
        goTo(new THREE.Vector3(-8.3, -1.64, 3.2), new THREE.Vector3(-13.3, 5.2, 16.4), "瀑布");
    };

    // The castle and village geometry is batched by material, and the shaders
    // displace the falling water. Project their visible features independently.
    const features = [
        { action: clock, point: new THREE.Vector3(0, 3.065, -1.65), radius: 1.04 },
        { action: clock, point: new THREE.Vector3(0, 4.48, -3.31), radius: 1.24 },
        { action: mill, point: new THREE.Vector3(7, 2.59, -0.98), radius: 1.44 },
        { action: mill, point: new THREE.Vector3(7, 1.14, -1.41), radius: 0.68 },
        { action: falls, point: new THREE.Vector3(0, -0.46, 8.83), radius: 1.14 },
        { action: falls, point: new THREE.Vector3(0, -2.1, 9.15), radius: 1.18 },
        { action: falls, point: new THREE.Vector3(0, -4.08, 9.44), radius: 1.35 },
        { action: spring, point: new THREE.Vector3(-9.83, -0.38, 4.25), radius: 0.85 },
        { action: spring, point: new THREE.Vector3(-10.05, -2, 4.52), radius: 1.03 },
        { action: spring, point: new THREE.Vector3(-10.22, -3.61, 4.76), radius: 1.12 },
    ];
    const occluders: THREE.Object3D[] = [];
    for (const group of [world.group, landmarks.group]) {
        group.traverse((object) => {
            if (
                object instanceof THREE.Mesh &&
                object.material instanceof THREE.MeshStandardMaterial &&
                !object.material.transparent
            )
                occluders.push(object);
        });
    }

    function landmarkAt(clientX: number, clientY: number) {
        const bounds = canvas.getBoundingClientRect();
        const pointer = new THREE.Vector2(clientX - bounds.left, clientY - bounds.top);
        const hits = [];
        for (const feature of features) {
            const { point, radius } = feature;
            const local = point.clone().applyMatrix4(camera.matrixWorldInverse);
            if (local.z >= 0) continue;
            const projected = point.clone().project(camera);
            const x = (projected.x + 1) * bounds.width * 0.5;
            const y = (1 - projected.y) * bounds.height * 0.5;
            const distance = pointer.distanceTo(new THREE.Vector2(x, y));
            const projectedRadius = (radius * bounds.height * camera.projectionMatrix.elements[5]) / (-2 * local.z);
            if (distance <= Math.max(22, projectedRadius)) hits.push({ feature, distance });
        }

        // Raycast only within a projected target. Nearer rock, trees
        // and buildings must hide a target when viewed from the other side.
        const raycaster = new THREE.Raycaster();
        for (const { feature } of hits.sort((a, b) => a.distance - b.distance)) {
            const direction = feature.point.clone().sub(camera.position);
            raycaster.far = direction.length() - 0.16;
            raycaster.set(camera.position, direction.normalize());
            if (raycaster.intersectObjects(occluders, false).length === 0) return feature.action;
        }
        return undefined;
    }

    function stopOrbit() {
        orbit = false;
        controls.autoRotate = false;
    }
    let press: PointerEvent | undefined;
    canvas.addEventListener("pointerdown", (event) => {
        press = event.isPrimary && event.button === 0 ? event : undefined;
        if (!event.isPrimary) stopOrbit();
    });
    function cancelPress() {
        press = undefined;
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
        if (tap && active) landmarkAt(event.clientX, event.clientY)?.();
    });
    bindLandmarkHover(canvas, (x, y) => !flight && !!landmarkAt(x, y));
    canvas.addEventListener("pointercancel", cancelPress);
    canvas.addEventListener("lostpointercapture", cancelPress);
    window.addEventListener("blur", cancelPress);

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
        controls.target.set(0, 0.47, 0);
        camera.position.set(8.4, 10.65, 36.1);
        camera.zoom = 1;
        controls.update(0);
    }

    function resize() {
        const { width, height } = canvas.getBoundingClientRect();
        camera.aspect = width / height;
        // Keep the full island readable in portrait without stretching the scene.
        const portraitFov = THREE.MathUtils.radToDeg(2 * Math.atan(0.345 / camera.aspect));
        camera.fov = THREE.MathUtils.clamp(Math.max(36 + (1.2 - camera.aspect) * 30, portraitFov), 36, 82);
        camera.updateProjectionMatrix();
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
        flight = undefined;
        const offset = camera.position.clone().sub(controls.target);
        offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance));
        camera.position.copy(controls.target).add(offset);
        controls.update(0);
    }

    function draw() {
        atmosphere.clock.value = elapsed;
        if (lightPass) lightPass.render(scene);
        else renderer.render(scene, camera);
    }

    function render(delta: number) {
        if (!active) return;
        const traveling = flight !== undefined;
        flight?.(delta);
        controls.update(traveling ? 0 : delta);
        if (!paused) {
            elapsed += delta;
            world.update(elapsed);
            landmarks.update(elapsed);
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

    canvas.addEventListener("keydown", (event) => {
        if (!active || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;

        const key = event.key.toLowerCase();
        if (key === "1" || key === "2" || key === "3") {
            event.preventDefault();
            if (!event.repeat) {
                if (key === "1") clock();
                else if (key === "2") mill();
                else falls();
            }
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
            flight = undefined;
            event.preventDefault();
            const offset = camera.position.clone().sub(controls.target);
            const spherical = new THREE.Spherical().setFromVector3(offset);
            if (event.key === "ArrowLeft") spherical.theta -= 0.12;
            if (event.key === "ArrowRight") spherical.theta += 0.12;
            if (event.key === "ArrowUp") spherical.phi -= 0.12;
            if (event.key === "ArrowDown") spherical.phi += 0.12;
            spherical.phi = THREE.MathUtils.clamp(spherical.phi, controls.minPolarAngle, controls.maxPolarAngle);
            camera.position.copy(controls.target).add(offset.setFromSpherical(spherical));
            controls.update(0);
        }
    });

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
                    if (material.aoMap) textures.add(material.aoMap);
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
    landmarks.update(elapsed);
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
