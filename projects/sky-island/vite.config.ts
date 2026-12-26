/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { defineConfig, mergeConfig } from "vite";
import { earcutNotice, projectConfig, threeNotices, threeWeb } from "../../build/project-config.ts";

const delivery = projectConfig({ name: "sky-island", notices: [...threeNotices, earcutNotice] });

export default defineConfig((environment) => {
    const config = delivery(environment);
    return environment.mode === "portable" ? config : mergeConfig(config, threeWeb);
});
