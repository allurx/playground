/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { globSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { defineConfig, mergeConfig, normalizePath, type Plugin } from "vite";
import base from "@allurx/js-config/vite";
import { deliveryPlugin, threeNotice, threeWeb } from "./build/project-config.ts";

/**
 * Serve workspace sources at the same public addresses as the assembled site.
 */
function projectRoutes(): Plugin {
    const aliases: Record<string, string> = {};
    for (const manifest of globSync("projects/*/package.json", { cwd: import.meta.dirname })) {
        const directory = dirname(manifest);
        aliases[`/${basename(directory)}`] = normalizePath(resolve(import.meta.dirname, directory));
    }

    return {
        name: "playground:project-routes",
        apply: "serve",
        // Resolve relative assets under their public URLs so Vite can update styles in place.
        config() {
            return { resolve: { alias: aliases } };
        },
        configureServer(server) {
            server.middlewares.use((request, response, next) => {
                const url = request.url ?? "";
                const path = url.split("?", 1)[0] ?? "";
                const route = path.replace(/\/(?:index\.html)?$/, "");
                if (!Object.hasOwn(aliases, route)) {
                    next();
                    return;
                }

                const query = url.slice(path.length);
                if (path === route) {
                    response.writeHead(302, { Location: route + "/" + query });
                    response.end();
                    return;
                }
                request.url = `/projects${route}/index.html${query}`;
                next();
            });
        },
        hotUpdate({ file }) {
            // Vite's HTML reload message must match the path in the browser.
            if (this.environment.name !== "client" || !file.endsWith(".html")) return;
            for (const [route, directory] of Object.entries(aliases)) {
                if (normalizePath(file) === directory + "/index.html") {
                    this.environment.hot.send({ type: "full-reload", path: route + "/index.html" });
                }
            }
        },
    };
}

export default mergeConfig(
    mergeConfig(base, threeWeb),
    defineConfig({
        define: { "import.meta.env.PLAYGROUND_HOME": JSON.stringify("../") },
        server: {
            host: "127.0.0.1",
            port: 5173,
            strictPort: true,
            open: true,
            watch: { ignored: [normalizePath(import.meta.dirname) + "/work/**", "**/dist/**", "**/.wrangler/**"] },
        },
        optimizeDeps: { entries: ["index.html", "projects/*/index.html"] },
        build: {
            outDir: "dist/web",
            rolldownOptions: { input: ["index.html", "404.html"] },
        },
        plugins: [projectRoutes(), deliveryPlugin([threeNotice])],
    })
);
