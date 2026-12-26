/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { readFileSync } from "node:fs";
import { defineConfig, mergeConfig, type Plugin } from "vite";
import base from "@allurx/js-config/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import manifest from "../package.json" with { type: "json" };

interface Notice {
    name: string;
    path: URL;
}

interface ProjectOptions {
    name: string;
    notices?: readonly Notice[];
}

// Both Three.js bundles retain the LTC shaders and Ray.distanceSqToSegment.
export const threeNotices = [
    { name: "Three.js (MIT)", path: new URL("../node_modules/three/LICENSE", import.meta.url) },
    {
        name: "LTC shaders (https://github.com/selfshadow/ltc_code)",
        path: new URL("./notices/ltc.txt", import.meta.url),
    },
    { name: "Geometric Tools (GteDistRaySegment.h)", path: new URL("./notices/geometric-tools.txt", import.meta.url) },
];

// ExtrudeGeometry pulls in the copy of Earcut bundled with Three.js.
export const earcutNotice = {
    name: "Mapbox Earcut (https://github.com/mapbox/earcut/tree/v3.0.2)",
    path: new URL("./notices/earcut.txt", import.meta.url),
};

// Split the pure core before capturing the renderer and addons for Web delivery.
export const threeWeb = defineConfig({
    build: {
        rolldownOptions: {
            output: {
                codeSplitting: {
                    groups: [
                        { name: "three-core", test: /node_modules[\\/]three[\\/]build[\\/]three\.core\.js$/ },
                        { name: "three-runtime", test: /node_modules[\\/]three[\\/]/ },
                    ],
                },
            },
        },
    },
});

/**
 * Share delivery rules while each work owns its entry, renderer and runtime dependencies.
 */
export function projectConfig({ name, notices = [] }: ProjectOptions) {
    return defineConfig(({ mode }) => {
        const portable = mode === "portable";
        return mergeConfig(base, {
            base: "./",
            define: {
                "import.meta.env.PLAYGROUND_HOME": JSON.stringify(portable ? manifest.homepage : "../"),
            },
            build: {
                outDir: portable ? "dist/portable" : "dist/web",
                emptyOutDir: true,
                ...(portable
                    ? {
                          assetsInlineLimit: () => true,
                          assetsDir: "",
                          cssCodeSplit: false,
                          rolldownOptions: { output: { codeSplitting: false } },
                      }
                    : {}),
            },
            // Keep single-file requirements explicit without the plugin's warning-threshold override.
            plugins: [
                portable && viteSingleFile({ useRecommendedBuildConfig: false }),
                deliveryPlugin(notices, portable ? name : undefined),
            ],
        });
    });
}

/**
 * Carry the repository license and actual runtime notices into both delivery formats.
 */
export function deliveryPlugin(notices: readonly Notice[], name?: string): Plugin {
    const license = readFileSync(new URL("../LICENSE.txt", import.meta.url), "utf8");
    const thirdParty = notices.map((notice) => `${notice.name}\n\n${readFileSync(notice.path, "utf8")}`).join("\n\n");

    return {
        name: "playground:delivery",
        apply: "build",
        enforce: "post",
        transformIndexHtml: {
            order: "pre",
            handler(html) {
                if (!name) return html;
                const favicon = readFileSync(new URL("../public/favicon.svg", import.meta.url), "utf8");
                return html.replaceAll(
                    'href="../favicon.svg"',
                    `href="data:image/svg+xml,${encodeURIComponent(favicon)}"`
                );
            },
        },
        generateBundle: {
            order: "post",
            handler(_options, bundle) {
                if (!name) {
                    this.emitFile({ type: "asset", fileName: "LICENSE.txt", source: license });
                    if (thirdParty) {
                        this.emitFile({ type: "asset", fileName: "THIRD-PARTY-NOTICES.txt", source: thirdParty });
                    }
                    return;
                }

                const entry = bundle["index.html"];
                if (entry?.type !== "asset" || typeof entry.source !== "string") {
                    throw new Error(`${name}: portable HTML was not generated`);
                }
                if (!/<html\b/i.test(entry.source)) {
                    throw new Error(`${name}: portable HTML must contain an <html> root element`);
                }
                const header = `<!--\nCopyright 2026 allurx\nSPDX-License-Identifier: Apache-2.0\n\n${license.trim()}${thirdParty ? `\n\n${thirdParty.trim()}` : ""}\n-->`;
                const html = entry.source.replace(/<html\b/i, (tag) => `${header}\n${tag}`);
                this.emitFile({ type: "asset", fileName: `${name}.html`, source: html });
                delete bundle["index.html"];
            },
        },
    };
}
