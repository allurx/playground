# Allurx Playground

在「奇异世界」里，每件互动作品都是一颗星球。拖动星空在行星间航行，滚轮或双指捏合调整远近，点选星球或作品名进入。首页只加载自己的场景，停用 JavaScript 或无法使用 WebGL 2 时仍可通过作品名进入。

在线体验：[play.allurx.io](https://play.allurx.io)。

- **水之境** 需要 WebGPU。探险者的庇护所和飞船停在海上。播放时按住并划过海面拨水，拖动天空或浮筏环视。也可以按住右键拖动或用双指滑动来环视。选择水波下的箭头潜入水下，再次选择回到海面。可切换晴日、阵雨、极光和落日。
- **浮岛之境** 需要 WebGL 2。拖动环视，点选岛屿即可飞往那里。到达后可以点选地标或再次点选岛屿近看，也能直接飞向邻岛。打开罗盘中的「群岛航图」，可以从任意位置前往九处目的地。

两件作品都需要开启硬件加速。滚轮或双指捏合可以缩放，底部按钮可以暂停和复位视角。首页和作品都遵循系统的减少动态效果偏好。

画布获得焦点后，用方向键航行或转动视角，加减键缩放。首页按 Home 键复位，进入作品的动画途中可按 Esc 取消。两件作品按空格或 P 键暂停或继续，R 键复位。

- 在水之境按 D 键潜入或浮出。在海面按 W 键拨水，若已暂停会同时恢复播放。
- 在浮岛之境按 M 键打开或关闭航图。数字键 1 至 6 分别前往小屋、风车、瀑布、花树石拱、松林叠瀑和风车岛。

## 本地运行

安装 [.node-version](.node-version) 指定的 Node.js，然后执行：

```sh
npm ci
npm run dev
```

开发服务从源码打开[作品集](http://127.0.0.1:5173/)，修改样式时自动热更新，修改页面或场景代码后自动重新加载。也可以直接访问[水之境](http://127.0.0.1:5173/tiny-bay/)或[浮岛之境](http://127.0.0.1:5173/sky-island/)。在作品目录执行 `npm run dev` 会启动同一服务并打开该作品。

`npm run verify` 依次执行格式检查、类型感知 ESLint、类型检查、工作区测试、Web 和单文件构建。`npm test` 可单独运行测试，目前覆盖水之境不同视角下的点选与遮挡、潮位联动、拨水与波纹传播和模拟状态重置。需要核对交付效果时，先运行 `npm run build`，再用 `npm run preview` 通过 Wrangler 检查正式产物和响应头。根命令和工具版本以 [package.json](package.json) 为准。

WebGPU 需要安全上下文。电脑上的 localhost 与其他设备上的局域网 HTTP 不是相同运行环境；移动设备应通过 HTTPS 验证。

## 工程结构

- [首页](index.html) 和 [404 页面](404.html) 共用 [样式](src/styles.css)。[星际航行](src/planet.ts) 独立渲染深空、两颗行星和飞船。[地标连线](src/labels.ts) 跟随三维投影，[转场](src/journey.ts) 负责推近和返回。
- `projects/<name>/`：独立 npm workspace，包含入口页面、`src/` 源码、Vite 配置，以及分别检查浏览器和 Node 环境的 TypeScript 配置。
- [水之境源码](projects/tiny-bay/src/) 中的 `simulation.ts` 管理物理状态，`station.ts` 和 `reef.ts` 构建海上营地与水下生态，`renderer.ts`、`shaders.ts` 和 `landscape.ts` 负责 WebGPU 绘制，`engine.ts` 协调输入、逐帧更新与场景接口。
- [浮岛之境源码](projects/sky-island/src/) 中的 `world.ts` 组装各岛及其近景。`navigation.ts` 管理航图和邻岛路线，`horizon.ts` 和 `atmosphere.ts` 分别绘制远岛与云海。
- [共享模块](shared/) 包含图标、由体积密度场生成的[积云光照图集](shared/cumulus.webp)、基础控件、动画帧调度和 WebGL 场景的光照后处理。场景暂停后仅在画面变化时重绘，页面隐藏时停止调度。
- `build/project-config.ts`：组合共享 Vite 基线、双构建和许可交付规则。
- `public/` 包含从首页场景导出的横竖屏封面、[响应头](public/_headers)和[旧地址跳转](public/_redirects)。
- `scripts/build.ts`：按交付类型汇集集合页与作品产物。
- `work/`：任务临时资料，不参与构建或版本控制。

作品使用原生 HTML、CSS 与严格 TypeScript，渲染能力按各自需要选择。共同 ESLint、Prettier、TypeScript 和 Vite 基线来自 `@allurx/js-config`；接入约定见 [allurx-build 的 Node 工程指南](https://github.com/allurx/allurx-build/blob/main/docs/node.md)。

### 新增作品

1. 在 `projects/<name>/` 创建 workspace，沿用已有作品的配置结构。目录名用小写英文字母和数字，单词之间可用单个连字符分隔，以便[打包发布附件](scripts/package-release.ts)。声明自己的专用依赖，提供 `build`、`build:portable`、`type-check` 和 `dev` 命令，并在 Vite 配置中使用 `projectConfig`。
2. 共用控件引入 `shared/controls.css`；作品自行维护场景配色与特有功能。共享 SVG 在构建时内嵌，两种交付均不依赖额外的图标请求。
3. 运行根目录 `npm install` 更新工作区锁文件，在 `index.html` 添加作品链接与简短介绍。在[行星布局](src/landmarks.ts)中关联独立的入口模型与转场效果，并为新星球调整航线和视角。行星 `id` 对应链接的类名和作品页的 `data-work`，两端的转场底色见[入场样式](shared/arrival.css)。在[首页样式](src/styles.css)中安排标题，核对横竖屏下的间距和遮挡。场景修改后，从实际画布更新 `public/illustrations/` 中的封面。
4. 运行 `npm run verify`，并分别验证 Web 和单文件的实际运行。根构建、类型检查与发布打包自动遍历作品，无需逐件复制 CI 或修改聚合清单。

运行资源必须可内嵌，优先从源码导入或通过 CSS `url()` 引用；不要依赖单文件旁的散文件或远程运行资源。[单文件插件的限制](https://github.com/richardtallent/vite-plugin-singlefile#caveats)需要在新增作品时一并核对，返回链接仍可指向集合页。

返回作品集的链接统一写成 `href="%PLAYGROUND_HOME%"`。Vite 在构建时将它替换为 Web 版的 `../` 或单文件版的公开首页地址（根 `package.json` 的 `homepage`），关闭 JavaScript 后仍可返回。

### 双构建

| 命令                     | 作品输出                                    | 根目录汇集结果                |
| ------------------------ | ------------------------------------------- | ----------------------------- |
| `npm run build:web`      | `projects/<name>/dist/web/`                 | `dist/web/<name>/` 与集合首页 |
| `npm run build:portable` | `projects/<name>/dist/portable/<name>.html` | `dist/portable/<name>.html`   |
| `npm run build`          | 两种交付                                    | 两种结果                      |

Web 版使用独立脚本、样式和资源，通过 HTTP 或 HTTPS 访问。单文件版包含运行所需的脚本、样式、图标及许可声明，可以独立保存；实际运行仍取决于浏览器、GPU 和打开方式的支持。单次构建只更新对应交付目录。

根 Web 构建以 `package.json` 的 `homepage` 为公开基址，根据生成的作品入口输出 `robots.txt` 与 `sitemap.xml`。单文件附件不进入站点部署目录，也不重复收录。

## 部署与发布

站点使用 Cloudflare Workers Static Assets，域名与 `dist/web/` 资源目录见 [wrangler.jsonc](wrangler.jsonc)。[CI 工作流](.github/workflows/ci.yml)对 PR 只做验证。推送到 `main` 或在该分支手动触发工作流时，验证通过后部署同一次构建的 Web 产物。本地 `npm run deploy` 只部署已有产物。

操作与凭据要求见 [allurx-build 静态站点部署指南](https://github.com/allurx/allurx-build/blob/main/docs/cloudflare-static-site.md)。工作流固定完整 commit SHA，配置包使用精确发行版本，二者独立维护。[Renovate 配置](.github/renovate.json)继承[共享依赖策略](https://github.com/allurx/allurx-build/blob/main/docs/dependency-updates.md)。

单文件通过独立的 [Release 工作流](.github/workflows/release.yml)发布。推送稳定 SemVer 形式的 annotated `vMAJOR.MINOR.PATCH` tag 会公开发布各作品 HTML 和 `SHA256SUMS.txt`；tag 对应提交必须已被 `main` 包含。发布前应确认版本、目标提交和发布授权。

本地可以在完整构建后运行 `npm run package:release -- <tag>` 检查附件；将 `<tag>` 替换为计划发布的完整版本标签。该命令只生成 `dist/release/`，不创建 tag 或上传文件。

## 许可证

项目采用 [Apache License 2.0](LICENSE.txt)。Web 构建交付项目许可证和实际打包的第三方代码声明，单文件构建将相同内容嵌入 HTML。首页和浮岛之境包含 Three.js、LTC 着色器和 Geometric Tools 的声明。第三方声明的来源和适用范围见[构建配置](build/project-config.ts)。

浮岛之境的[木材](https://polyhaven.com/a/rough_wood)、[墙面](https://polyhaven.com/a/plaster_stone_wall_01)、[岩石](https://polyhaven.com/a/rock_face_03)和[草地](https://polyhaven.com/a/leafy_grass)贴图来自 Poly Haven，采用 [CC0](https://polyhaven.com/license)。
