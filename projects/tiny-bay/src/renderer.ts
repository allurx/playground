/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Vec4, type Matrix, v3, type Vec3, M4, ortho } from "./math.ts";
import type { ScenePalette, World } from "./simulation.ts";
import {
    OBJECT_VERTEX_FLOATS,
    buildCampMesh,
    buildBubbles,
    type MeshData,
    buildTerrainMesh,
    buildWaterMesh,
    buildCausticMesh,
    buildIcosphere,
} from "./models.ts";
import { GN, GDX, RIPPLE_COUNT, HALF } from "./terrain.ts";
import { buildFish, buildReef } from "./reef.ts";
import type { CameraView } from "./camera.ts";
import { compositeShader, sceneShader } from "./shaders.ts";

interface MeshBuffers {
    vb: GPUBuffer;
    ib: GPUBuffer;
    count: number;
}
interface PipelineBase {
    vs: string;

    buffers?: GPUVertexBufferLayout[];

    cull?: GPUCullMode;
    depth?: GPUDepthStencilState;
    ms?: number;
}
type PipelineOptions = PipelineBase &
    ({ fs: string; targets: GPUColorTargetState[] } | { fs?: never; targets?: never });
interface GroupOptions {
    caustic?: GPUTextureView;
    shadow?: GPUTextureView;
    scene?: GPUTextureView;
    dist?: GPUTextureView;
    reflection?: GPUTextureView;
}
type Palette = Record<
    "sigma" | "waterTint" | "sand" | "sandWet" | "edgeLight" | "deepWater" | "bgTop" | "bgBottom",
    Vec4
>;
const ocean: Palette = {
    sigma: [1.63, 0.384, 0.24, 0],
    waterTint: [0.009, 0.335, 0.414, 1],
    sand: [0.44, 0.527, 0.49, 1],
    sandWet: [0.519, 0.617, 0.546, 1],
    edgeLight: [0.67, 0.83, 0.92, 1],
    deepWater: [0.002, 0.086, 0.17, 1],
    bgTop: [0.055, 0.158, 0.231, 1],
    bgBottom: [0.275, 0.443, 0.531, 1],
};
const PALETTES: Record<ScenePalette, Palette> = {
    lagoon: ocean,
    raspberry: {
        ...ocean,
        sigma: [1.93, 0.61, 0.39, 0],
        waterTint: [0.026, 0.158, 0.235, 1],
        edgeLight: [0.54, 0.759, 0.85, 1],
    },
    lime: {
        ...ocean,
        waterTint: [0.007, 0.12, 0.139, 1],
        deepWater: [0.002, 0.039, 0.074, 1],
        bgTop: [0.004, 0.013, 0.052, 1],
        bgBottom: [0.014, 0.041, 0.068, 1],
    },
    sunset: {
        ...ocean,
        waterTint: [0.069, 0.211, 0.258, 1],
        deepWater: [0.018, 0.07, 0.131, 1],
        edgeLight: [0.86, 0.63, 0.436, 1],
    },
};
const lightLevels: Record<ScenePalette, [number, number]> = {
    lagoon: [0.84, 0.95],
    raspberry: [0.38, 0.76],
    lime: [0.19, 0.89],
    sunset: [0.78, 0.9],
};
const FRAME_FLOATS = 108 + RIPPLE_COUNT * 4,
    SHADOW_RES = 2048,
    CAUSTIC_RES = 512,
    MSAA = 4;
const GEN: GPUVertexBufferLayout[] = [
    {
        arrayStride: 32,
        attributes: [
            { shaderLocation: 0, offset: 0, format: "float32x3" },
            { shaderLocation: 1, offset: 12, format: "float32x3" },
            { shaderLocation: 2, offset: 24, format: "float32x2" },
        ],
    },
];
const OBJECT_LAYOUT: GPUVertexBufferLayout[] = [
    {
        arrayStride: OBJECT_VERTEX_FLOATS * 4,
        attributes: [
            { shaderLocation: 0, offset: 0, format: "float32x3" },
            { shaderLocation: 1, offset: 12, format: "float32x3" },
            { shaderLocation: 2, offset: 24, format: "float32x2" },
            { shaderLocation: 3, offset: 32, format: "float32x4" },
        ],
    },
];
const ADD: GPUBlendState = {
    color: { srcFactor: "one", dstFactor: "one", operation: "add" },
    alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
};

export class WebGPUUnavailableError extends Error {}

export class Renderer {
    canvas: HTMLCanvasElement;
    dev: GPUDevice;
    world: World;
    lost: boolean;
    ctx: GPUCanvasContext;
    format: GPUTextureFormat;
    frame: Matrix;
    frameBuf: GPUBuffer;
    bubbleBuf: GPUBuffer;
    readonly bubbleCount: number;
    waterTex: GPUTexture;
    causticTex: GPUTexture;
    shadowTex: GPUTexture;
    dummy: { depth: GPUTextureView; color: GPUTextureView };
    lin: GPUSampler;
    cmp: GPUSampler;
    M: Record<"terrain" | "surf" | "caustic" | "bubble" | "objects" | "reef" | "fish", MeshBuffers>;
    mod: GPUShaderModule;
    modComp: GPUShaderModule;
    bgl: GPUBindGroupLayout;
    pp: Record<
        | "sTerrain"
        | "shadowObjects"
        | "caustic"
        | "backdrop"
        | "reflection"
        | "reef"
        | "terrain"
        | "objects"
        | "bubble"
        | "copy"
        | "surf"
        | "comp",
        GPURenderPipeline
    >;
    views: {
        caustic: GPUTextureView;
        shadow: GPUTextureView;
        water: GPUTextureView;
        sky: GPUTextureView;
        clouds: GPUTextureView;
        reflection: GPUTextureView;
    };
    bgShadow: GPUBindGroup;
    bgCaustic: GPUBindGroup;
    bgOpaque: GPUBindGroup;
    private targets?: ReturnType<Renderer["createTargets"]>;

    static async create(
        canvas: HTMLCanvasElement,
        world: World,
        onFailure?: (info: GPUDeviceLostInfo | GPUError) => void
    ) {
        const gpu = (navigator as { gpu?: GPU }).gpu;
        if (!gpu) throw new WebGPUUnavailableError("WebGPU is unavailable");
        const adapter = await gpu.requestAdapter();
        if (!adapter) throw new WebGPUUnavailableError("No WebGPU adapter available");

        const sky = new Image();
        sky.src = new URL("./assets/firmament.webp", import.meta.url).href;
        const clouds = new Image();
        clouds.src = new URL("../../../shared/cumulus.webp", import.meta.url).href;
        await Promise.all([sky.decode(), clouds.decode()]);
        const dev = await adapter.requestDevice();
        try {
            const renderer = new Renderer(canvas, dev, world, sky, clouds, onFailure);
            await renderer.checkShaders();
            return renderer;
        } catch (error) {
            dev.destroy();
            throw error;
        }
    }
    constructor(
        canvas: HTMLCanvasElement,
        dev: GPUDevice,
        world: World,
        sky: HTMLImageElement,
        clouds: HTMLImageElement,
        onFailure?: (info: GPUDeviceLostInfo | GPUError) => void
    ) {
        this.canvas = canvas;
        this.dev = dev;
        this.world = world;
        this.lost = false;
        dev.addEventListener("uncapturederror", (e) => {
            e.preventDefault();
            if (this.lost) return;
            console.error("GPU error:", e.error);
            this.lost = true;
            dev.destroy();
            onFailure?.(e.error);
        });
        void dev.lost.then((info) => {
            if (this.lost) return;
            this.lost = true;
            if (info.reason !== "destroyed") {
                console.error("GPU device lost:", info);
                onFailure?.(info);
            }
        });
        const context = canvas.getContext("webgpu");
        if (!context) throw new WebGPUUnavailableError("No WebGPU canvas context available");
        this.ctx = context;
        this.format = navigator.gpu.getPreferredCanvasFormat();
        this.ctx.configure({ device: dev, format: this.format, alphaMode: "opaque" });
        this.frame = new Float32Array(FRAME_FLOATS);
        const U = GPUBufferUsage,
            TU = GPUTextureUsage;
        const buf = (size: number, usage: GPUBufferUsageFlags) =>
            dev.createBuffer({ size: Math.max(16, Math.ceil(size / 16) * 16), usage });
        this.frameBuf = buf(FRAME_FLOATS * 4, U.UNIFORM | U.COPY_DST);
        const bubbles = buildBubbles();
        this.bubbleCount = bubbles.length / 4;
        this.bubbleBuf = buf(bubbles.byteLength, U.STORAGE | U.COPY_DST);
        dev.queue.writeBuffer(this.bubbleBuf, 0, bubbles);
        this.waterTex = dev.createTexture({
            size: [GN, GN],
            format: "rgba32float",
            usage: TU.TEXTURE_BINDING | TU.COPY_DST,
        });
        this.causticTex = dev.createTexture({
            size: [CAUSTIC_RES, CAUSTIC_RES],
            format: "rgba16float",
            usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING,
        });
        this.shadowTex = dev.createTexture({
            size: [SHADOW_RES, SHADOW_RES],
            format: "depth32float",
            usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING,
        });
        function upload(image: HTMLImageElement, format: GPUTextureFormat) {
            const size = [image.naturalWidth, image.naturalHeight];
            const texture = dev.createTexture({
                size,
                format,
                usage: TU.TEXTURE_BINDING | TU.RENDER_ATTACHMENT | TU.COPY_DST,
            });
            dev.queue.copyExternalImageToTexture({ source: image }, { texture }, size);
            return texture.createView();
        }
        this.dummy = {
            depth: dev.createTexture({ size: [1, 1], format: "depth32float", usage: TU.TEXTURE_BINDING }).createView(),
            color: dev.createTexture({ size: [1, 1], format: "rgba16float", usage: TU.TEXTURE_BINDING }).createView(),
        };
        this.lin = dev.createSampler({
            magFilter: "linear",
            minFilter: "linear",
            addressModeU: "clamp-to-edge",
            addressModeV: "clamp-to-edge",
        });
        this.cmp = dev.createSampler({
            compare: "less",
            magFilter: "linear",
            minFilter: "linear",
            addressModeU: "clamp-to-edge",
            addressModeV: "clamp-to-edge",
        });
        const mesh = (m: MeshData) => {
            const vb = dev.createBuffer({ size: m.v.byteLength, usage: U.VERTEX | U.COPY_DST });
            dev.queue.writeBuffer(vb, 0, m.v);
            const ib = dev.createBuffer({ size: Math.ceil(m.i.byteLength / 4) * 4, usage: U.INDEX | U.COPY_DST });
            dev.queue.writeBuffer(ib, 0, m.i);
            return { vb, ib, count: m.i.length };
        };
        this.M = {
            terrain: mesh(buildTerrainMesh()),
            surf: mesh(buildWaterMesh()),
            caustic: mesh(buildCausticMesh()),
            bubble: mesh(buildIcosphere(1)),
            objects: mesh(buildCampMesh()),
            reef: mesh(buildReef()),
            fish: mesh(buildFish()),
        };

        this.mod = dev.createShaderModule({ code: sceneShader, label: "scene" });
        this.modComp = dev.createShaderModule({ code: compositeShader, label: "composite" });
        const S = GPUShaderStage,
            VF = S.VERTEX | S.FRAGMENT;
        this.bgl = dev.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: VF, buffer: { type: "uniform" } },
                { binding: 1, visibility: VF, buffer: { type: "read-only-storage" } },
                { binding: 2, visibility: VF, texture: { sampleType: "unfilterable-float" } },
                { binding: 3, visibility: VF, texture: { sampleType: "float" } },
                { binding: 4, visibility: VF, sampler: { type: "filtering" } },
                { binding: 5, visibility: VF, texture: { sampleType: "depth" } },
                { binding: 6, visibility: VF, sampler: { type: "comparison" } },
                { binding: 7, visibility: VF, texture: { sampleType: "float" } },
                { binding: 8, visibility: VF, texture: { sampleType: "float" } },
                { binding: 9, visibility: S.FRAGMENT, texture: { sampleType: "float" } },
                { binding: 10, visibility: S.FRAGMENT, texture: { sampleType: "float" } },
                { binding: 11, visibility: S.FRAGMENT, texture: { sampleType: "float" } },
            ],
        });
        const layout = dev.createPipelineLayout({ bindGroupLayouts: [this.bgl] });
        const m = this.mod;
        const pipe = (o: PipelineOptions) =>
            dev.createRenderPipeline({
                layout,
                vertex: { module: m, entryPoint: o.vs, buffers: o.buffers ?? [] },
                ...(o.fs ? { fragment: { module: m, entryPoint: o.fs, targets: o.targets } } : {}),
                primitive: { topology: "triangle-list", cullMode: o.cull ?? "none" },
                ...(o.depth ? { depthStencil: o.depth } : {}),
                multisample: { count: o.ms ?? 1 },
            });
        const shadowDepth: GPUDepthStencilState = {
            format: "depth32float",
            depthWriteEnabled: true,
            depthCompare: "less",
            depthBias: 3,
            depthBiasSlopeScale: 2.5,
        };
        const OPQ: GPUColorTargetState[] = [{ format: "rgba16float" }, { format: "rgba16float" }];
        const dW: GPUDepthStencilState = { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" };
        const dR: GPUDepthStencilState = { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" };
        const dA: GPUDepthStencilState = { format: "depth24plus", depthWriteEnabled: false, depthCompare: "always" };
        this.pp = {
            sTerrain: pipe({ vs: "vsShadowTerrain", buffers: GEN, depth: shadowDepth }),
            shadowObjects: pipe({ vs: "vsShadowObjects", buffers: OBJECT_LAYOUT, depth: shadowDepth }),
            caustic: pipe({
                vs: "vsCaustic",
                fs: "fsCaustic",
                buffers: GEN,
                targets: [{ format: "rgba16float", blend: ADD }],
            }),
            backdrop: pipe({ vs: "vsFull", fs: "fsBackdrop", targets: OPQ, depth: dR, ms: MSAA }),
            reflection: pipe({ vs: "vsFull", fs: "fsReflection", targets: [{ format: "rgba16float" }] }),
            reef: pipe({ vs: "vsReef", fs: "fsReef", buffers: GEN, targets: OPQ, depth: dW, ms: MSAA }),
            terrain: pipe({ vs: "vsTerrain", fs: "fsTerrain", buffers: GEN, targets: OPQ, depth: dW, ms: MSAA }),
            objects: pipe({
                vs: "vsObjects",
                fs: "fsObjects",
                buffers: OBJECT_LAYOUT,
                targets: OPQ,
                depth: dW,
                ms: MSAA,
            }),
            bubble: pipe({ vs: "vsBubble", fs: "fsBubble", buffers: GEN, targets: OPQ, depth: dW, ms: MSAA }),
            copy: pipe({ vs: "vsCopy", fs: "fsCopy", targets: [{ format: "rgba16float" }], depth: dA, ms: MSAA }),
            surf: pipe({
                vs: "vsWaterSurf",
                fs: "fsWater",
                buffers: GEN,
                targets: [{ format: "rgba16float" }],
                depth: dR,
                ms: MSAA,
                cull: "back",
            }),
            comp: dev.createRenderPipeline({
                layout: "auto",
                vertex: { module: this.modComp, entryPoint: "vsFull" },
                fragment: { module: this.modComp, entryPoint: "fsComposite", targets: [{ format: this.format }] },
                primitive: { topology: "triangle-list" },
            }),
        };
        this.views = {
            caustic: this.causticTex.createView(),
            shadow: this.shadowTex.createView(),
            water: this.waterTex.createView(),
            sky: upload(sky, "rgba8unorm-srgb"),
            // The cloud atlas encodes transmission in three directions, not display colours.
            clouds: upload(clouds, "rgba8unorm"),
            reflection: dev
                .createTexture({
                    size: [320, 96],
                    format: "rgba16float",
                    usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING,
                })
                .createView(),
        };
        // groups that do not depend on the canvas size
        this.bgShadow = this.group({ shadow: this.dummy.depth });
        this.bgCaustic = this.group({ caustic: this.dummy.color, shadow: this.dummy.depth });
        this.bgOpaque = this.group({});
    }
    group(o: GroupOptions) {
        const d = this.dummy;
        return this.dev.createBindGroup({
            layout: this.bgl,
            entries: [
                { binding: 0, resource: { buffer: this.frameBuf } },
                { binding: 1, resource: { buffer: this.bubbleBuf } },
                { binding: 2, resource: this.views.water },
                { binding: 3, resource: o.caustic ?? this.views.caustic },
                { binding: 4, resource: this.lin },
                { binding: 5, resource: o.shadow ?? this.views.shadow },
                { binding: 6, resource: this.cmp },
                { binding: 7, resource: o.scene ?? d.color },
                { binding: 8, resource: o.dist ?? d.color },
                { binding: 9, resource: this.views.sky },
                { binding: 10, resource: o.reflection ?? d.color },
                { binding: 11, resource: this.views.clouds },
            ],
        });
    }
    dispose() {
        if (this.lost) return;
        this.lost = true;
        this.ctx.unconfigure();
        this.dev.destroy();
    }

    async checkShaders() {
        const errors = [];
        for (const mod of [this.mod, this.modComp] as const) {
            const compilationInfo = (mod as { getCompilationInfo?: GPUShaderModule["getCompilationInfo"] })
                .getCompilationInfo;
            if (!compilationInfo) continue;
            const info = await compilationInfo.call(mod);
            for (const msg of info.messages)
                if (msg.type === "error") errors.push(`${mod.label} ${msg.lineNum}:${msg.linePos} ${msg.message}`);
        }
        if (errors.length) throw new Error("着色器编译失败：" + errors.join("\n"));
    }
    private resize() {
        const c = this.canvas,
            dpr = Math.min(window.devicePixelRatio || 1, 2);
        let w = Math.max(1, Math.round(c.clientWidth * dpr));
        let h = Math.max(1, Math.round(c.clientHeight * dpr));
        const px = w * h,
            cap = 2.4e6;
        if (px > cap) {
            const k = Math.sqrt(cap / px);
            w = Math.round(w * k);
            h = Math.round(h * k);
        }
        if (this.targets?.width === w && this.targets.height === h) return this.targets;
        for (const texture of this.targets?.textures ?? []) texture.destroy();
        c.width = w;
        c.height = h;
        this.targets = this.createTargets(w, h);
        return this.targets;
    }

    /**
     * Texture views and the bind groups referencing them share a single viewport lifetime.
     */
    private createTargets(width: number, height: number) {
        const textures: GPUTexture[] = [];
        const target = (format: GPUTextureFormat, sampleCount = 1, sampled = false) => {
            const texture = this.dev.createTexture({
                size: [width, height],
                format,
                sampleCount,
                usage: GPUTextureUsage.RENDER_ATTACHMENT | (sampled ? GPUTextureUsage.TEXTURE_BINDING : 0),
            });
            textures.push(texture);
            return texture.createView();
        };
        const views = {
            sceneMS: target("rgba16float", MSAA),
            distMS: target("rgba16float", MSAA),
            depthMS: target("depth24plus", MSAA),
            scene: target("rgba16float", 1, true),
            dist: target("rgba16float", 1, true),
            finalMS: target("rgba16float", MSAA),
            final: target("rgba16float", 1, true),
        };
        const water = this.group({ scene: views.scene, dist: views.dist, reflection: this.views.reflection });
        const composite = this.dev.createBindGroup({
            layout: this.pp.comp.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: views.final }],
        });
        return { width, height, textures, views, water, composite };
    }

    private fillFrame(view: CameraView, width: number, height: number) {
        const f = this.frame,
            W = this.world,
            P = PALETTES[W.weather];
        const put = (offset: number, values: Vec4) => {
            f.set(values, offset);
        };
        f.set(view.vp, 0);
        f.set(view.ivp, 16);
        const weather = W.weather;
        const afternoon = weather === "lagoon";
        const L = v3.norm(
            afternoon ? [-0.716, 0.41, -0.7] : weather === "sunset" ? [-0.74, 0.23, -0.67] : [-0.5, 0.78, 0.38]
        );
        const cloud = weather === "raspberry" ? 0.94 : 0;
        const [solar, sky] = lightLevels[weather];
        const sunStrength = solar * (0.35 + W.light);
        const skyStrength = sky * (1 + (W.light - 0.65) * 0.35);
        const absorption = 1.9 - W.clarity * 1.5;
        // The sun's shadow camera covers the camp and the water close to it.
        const c: Vec3 = [0, 1.0, 0],
            eye = v3.madd(c, L, 8);
        const sv = M4.lookAt(eye, c, Math.abs(L[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0]);
        const shadowVP = M4.mul(ortho(-3.8, 3.8, -3.8, 3.8, 1, 16), sv);
        f.set(shadowVP, 32);
        put(48, [...view.eye, W.time]);
        put(52, [...L, sunStrength]);
        put(56, [width, height, 1 / width, 1 / height]);
        put(60, [W.water.level, GDX, HALF, GN]);
        put(64, [P.sigma[0] * absorption, P.sigma[1] * absorption, P.sigma[2] * absorption, W.water.firm]);
        put(68, [P.waterTint[0], P.waterTint[1], P.waterTint[2], W.water.damp]);
        put(72, P.sand);
        put(76, P.sandWet);
        put(80, P.edgeLight);
        put(84, P.deepWater);
        put(88, P.bgTop);
        put(92, P.bgBottom);
        put(96, [skyStrength, W.wind, afternoon ? 1 : 0, cloud]);
        put(100, [weather === "sunset" ? 1 : 0, W.reduced ? 0 : 1, weather === "lime" ? 1 : 0, Number(view.submerged)]);
        f.set(W.water.ripples, 104);
        put(FRAME_FLOATS - 4, W.campPose());
    }
    render(view: CameraView) {
        if (this.lost) return;
        const dev = this.dev,
            q = dev.queue,
            W = this.world,
            pp = this.pp,
            M = this.M;
        const targets = this.resize();
        this.fillFrame(view, targets.width, targets.height);
        q.writeBuffer(this.frameBuf, 0, this.frame);
        W.water.pack();
        q.writeTexture({ texture: this.waterTex }, W.water.tex, { bytesPerRow: GN * 16 }, [GN, GN]);
        const enc = dev.createCommandEncoder();
        const draw = (p: GPURenderPassEncoder, m: MeshBuffers, n = 1) => {
            p.setVertexBuffer(0, m.vb);
            p.setIndexBuffer(m.ib, "uint32");
            p.drawIndexed(m.count, n);
        };
        // 1. sun shadow map
        {
            const p = enc.beginRenderPass({
                colorAttachments: [],
                depthStencilAttachment: {
                    view: this.views.shadow,
                    depthClearValue: 1,
                    depthLoadOp: "clear",
                    depthStoreOp: "store",
                },
            });
            p.setBindGroup(0, this.bgShadow);
            p.setPipeline(pp.sTerrain);
            draw(p, M.terrain);
            p.setPipeline(pp.shadowObjects);
            draw(p, M.objects);
            p.end();
        }
        // 2. caustics on the sand
        {
            const p = enc.beginRenderPass({
                colorAttachments: [
                    {
                        view: this.views.caustic,
                        clearValue: { r: 0, g: 0, b: 0, a: 0 },
                        loadOp: "clear",
                        storeOp: "store",
                    },
                ],
            });
            p.setBindGroup(0, this.bgCaustic);
            p.setPipeline(pp.caustic);
            draw(p, M.caustic);
            p.end();
        }
        const V = targets.views;
        // Filter the sky over each wave facet. Small stars and narrow ring lanes
        // would alias if the full-resolution panorama was sampled at each crest.
        if (!view.submerged) {
            const p = enc.beginRenderPass({
                colorAttachments: [{ view: this.views.reflection, loadOp: "clear", storeOp: "store" }],
            });
            p.setBindGroup(0, this.bgOpaque);
            p.setPipeline(pp.reflection);
            p.draw(3);
            p.end();
        }
        // 3. everything solid, with its distance from the eye
        {
            const p = enc.beginRenderPass({
                colorAttachments: [
                    {
                        view: V.sceneMS,
                        resolveTarget: V.scene,
                        clearValue: { r: 0.8, g: 0.78, b: 0.74, a: 1 },
                        loadOp: "clear",
                        storeOp: "discard",
                    },
                    {
                        view: V.distMS,
                        resolveTarget: V.dist,
                        clearValue: { r: 1e4, g: 0, b: 0, a: 1 },
                        loadOp: "clear",
                        storeOp: "discard",
                    },
                ],
                depthStencilAttachment: {
                    view: V.depthMS,
                    depthClearValue: 1,
                    depthLoadOp: "clear",
                    depthStoreOp: "store",
                },
            });
            p.setBindGroup(0, this.bgOpaque);
            p.setPipeline(pp.backdrop);
            p.draw(3);
            p.setPipeline(pp.terrain);
            draw(p, M.terrain);
            p.setPipeline(pp.objects);
            draw(p, M.objects);
            p.setPipeline(pp.reef);
            draw(p, M.reef);
            draw(p, M.fish, 65);
            p.setPipeline(pp.bubble);
            draw(p, M.bubble, this.bubbleCount);
            p.end();
        }
        // 4. the sea itself, over a copy of the solid scene
        {
            const p = enc.beginRenderPass({
                colorAttachments: [
                    {
                        view: V.finalMS,
                        resolveTarget: V.final,
                        clearValue: { r: 0, g: 0, b: 0, a: 1 },
                        loadOp: "clear",
                        storeOp: "discard",
                    },
                ],
                depthStencilAttachment: { view: V.depthMS, depthLoadOp: "load", depthStoreOp: "discard" },
            });
            p.setBindGroup(0, targets.water);
            p.setPipeline(pp.copy);
            p.draw(3);
            if (!view.submerged) {
                p.setPipeline(pp.surf);
                draw(p, M.surf);
            }
            p.end();
        }
        // 5. tone and dither to the canvas
        {
            const p = enc.beginRenderPass({
                colorAttachments: [
                    {
                        view: this.ctx.getCurrentTexture().createView(),
                        clearValue: { r: 0, g: 0, b: 0, a: 1 },
                        loadOp: "clear",
                        storeOp: "store",
                    },
                ],
            });
            p.setPipeline(pp.comp);
            p.setBindGroup(0, targets.composite);
            p.draw(3);
            p.end();
        }
        q.submit([enc.finish()]);
    }
}
