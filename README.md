# 转播机位规划系统（篮球联赛）

浏览器里的篮球联赛转播机位规划工具：按图纸 1:1 建模场馆，录入机身/镜头与支撑方式，
拖拽布置机位、实时预览画面，用 **Web Worker** 计算视锥覆盖与射线遮挡（重点：球员被篮架/观众
挡住的时刻逐帧检出），六机位同屏切换模拟导播，方案与机位表持久化到 **IndexedDB**。

技术栈：**TypeScript 5 + Babylon.js 7 + Vite 5 + Web Worker + IndexedDB**，无后端、无外部资源
（场馆纹理全部 Canvas 程序化生成）。

## 运行

```bash
npm install
npm run dev        # 开发服务器（默认 http://127.0.0.1:5173）
npm run build      # tsc 类型检查 + 生产构建到 dist/
npm run preview    # 预览生产构建（http://127.0.0.1:4173）
npm test           # 遮挡几何与编排回合的 vitest 断言（13 项）
npm run smoke      # Playwright + 本机 Chrome/Edge 端到端冒烟（自动起 preview、截图、断言）
```

冒烟脚本可用环境变量调整：`SMOKE_PORT=4217`（默认）、`BASE_URL=http://...`（指向已运行服务）、
`SOFT_GL=0`（不强制 SwiftShader，使用硬件 GPU 测帧率）、`CHROME_PATH=...`。
截图与结果输出到 `scripts/shots/`。

## 七个页面（hash 路由）

| 路由 | 页面 | 能力 |
|---|---|---|
| `#/venue` | 场馆 | 按图纸建模：28×15m 球场与标线、两侧 12 排+两端 6 排阶梯看台与观众、两套篮架（背板/悬臂/圆柱立柱/底座护垫）、中央吊斗四面大屏、4 块 LED 广告板、灯光马道；图层开关、6 个预设视角 |
| `#/library` | 机位库 | 5 款机身 + 5 支镜头种子数据；录入/删除自定义机身（成像器宽度、卡口、重量、四种支撑兼容性）与镜头（焦距范围）；IndexedDB 持久化、可恢复默认 |
| `#/placement` | 机位布置 | 机位列表增删/复制/启停；3D 中拖拽相机模型移动、拖拽彩色目标球改指向；右侧精调位置 X/Y/Z、yaw/pitch、焦距（钳制在镜头范围内）、机身/镜头/支撑、高度预设；右下角**画中画**为所选机位 16:9 实时画面；当前时刻遮挡名单 |
| `#/preview` | 画面预览 | 所选机位全屏 16:9 实时画面 + 转播 HUD（机位/时间/REC/FOV/FPS）；焦距/机身/镜头/支撑调节；球馆灯光开关与强度、大屏亮度/颜色/内容（比分/回放/广告）、地板反光；10 名球员逐人可见状态 |
| `#/coverage` | 覆盖分析 | Worker 全量分析；俯视覆盖图（绿可见/红遮挡/灰视锥外 + 遮挡体 footprint + 视锥 + 球员实时状态）；10 泳道 10 分钟遮挡时间轴（点击/拖拽跳转）；遮挡事件清单（按类别筛选、定位时刻、3D 高亮遮挡体）；三段内置验证回合一键跳转；**遮挡算法自检面板** |
| `#/switcher` | 切换台 | 单 Canvas 多视口六宫格（每视口精确 16:9，与 Worker 视锥同源）；PGM/PVW tally、点格选预览、双击或 `C`/Enter 切出、切换记录、自动导播（按球位视锥+遮挡打分，2.6s 切机）、阴影开关、实时 FPS/帧耗时/分辨率缩放 |
| `#/plans` | 方案 | 机位表（编号/名称用途/机身/镜头焦距/支撑/位置/指向/覆盖率/状态）；方案保存/载入/删除（IndexedDB `plans` store）；导出 CSV（带 BOM，Excel 直开）/JSON、复制 TSV |

底部常驻回放传输条：10 分钟、10Hz 跟踪数据（6001 帧 × 10 球员 + 球），播放/暂停/拖轴/0.5–2× 速，
时间状态跨页面共享；空格播放暂停。

## 遮挡计算如何保证准确

- **单一几何数据源** `src/core/venue.ts`：`buildOccluders()` 生成 125 个解析遮挡体
  （AABB 与竖直圆柱），Babylon 场景按同一规格建模，Worker 用同一份数组求交——画面里看到的
  篮架/观众/广告板就是射线测试的几何体，不存在“视觉模型与计算模型不一致”。
- **求交核心** `src/core/occlusion.ts`：slab 法射线-AABB、XZ 二次方程+高度区间射线-竖直圆柱；
  `traceRay` 只统计相机与目标之间的最近命中；相机原点落在遮挡体内时跳过该体（机位自身所在排）。
- **视锥** `src/core/cameraMath.ts`：由焦距 + 成像器宽度 + 16:9 画幅算水平/垂直 FOV，
  基向量判定点在视锥内；Babylon 机位相机的 `fov` 与 viewport 宽高比（每视口 contain 16:9）
  与之一致，所以预览构图和覆盖统计严格对应。
- **球员采样**：头(1.72m)/躯干(1.32)/腰胯/膝/脚 5 个采样点；头或躯干被挡记为
  `code=2 篮架遮挡` / `code=3 其他遮挡`，仅下肢被挡记 `code=4 局部遮挡`，头躯干均在视锥外记 0。
- **事件提取**：同一球员连续遮挡帧合并为事件（≤0.3s 间隙桥接），主遮挡体按帧投票。
- **验证数据内置三段编排回合**（确定性种子生成，可复现）：
  - E1 `t≈108.6–129.1s`：A33 韩擎在东端篮架立柱前滞留 20.5s，CAM-03 视线被
    `BASKET-PLUS-POLE` 遮挡（测试断言事件时间窗与遮挡体 ID）；
  - E2 `t≈308.6–331.1s`：B55 石岩西端对称场景，CAM-04 被 `BASKET-MINUS-POLE` 遮挡 22.5s；
  - E3 `t≈432.5–467s`：B14 吴峥东侧底角，CAM-06 视线被第 5 排观众带
    `STAND-E-R5-CROWD-1` 遮挡 34.5s。
- `npm test` 的 13 项断言覆盖求交原语与三段端到端事件；Coverage 页“遮挡算法自检”在浏览器内
  运行同样断言（7/7 通过）；`window.__CAM_PLAN__` 暴露分析结果与 API 供自动化核验。
- 全量分析规模：6 机位 × 6001 帧 × 10 球员 × 5 采样 × 125 遮挡体，Node 约 5–7s，
  浏览器 Worker 约 5–25s（视机器负载），带进度回调；Worker 不可用时自动回退主线程。

## 六机位帧率

- 六宫格用 Babylon `scene.activeCameras` 一次 `scene.render()` 渲染 6 个 viewport，
  场景低多边形 + 静态网格按材质合并（看台/墙/桁架/屏框数百网格合并为个位数 draw call），
  无外部贴图、无后处理；DPR 固定 1，运行时按 FPS 自适应 `hardwareScalingLevel`（1→3 降分辨率），
  切换台可关阴影。HUD/控制台实时显示 FPS、每帧渲染耗时与缩放级别。
- 本机（Windows 11 + Chrome，硬件 GPU）六宫格可稳定 ≥30 FPS；SwiftShader 软件渲染的无头
  环境仅用于功能冒烟，帧率不代表目标硬件表现（冒烟脚本对软件渲染器自动放宽阈值）。

## IndexedDB 结构（库名 `cam-planner-db`，版本 1）

- `plans`（keyPath `id`）：方案记录（机位数组 + 灯光状态 + 名称说明时间戳）；
- `bodies` / `lenses`（keyPath `id`）：机位库设备；
- `kv`（显式键）：`draft-plan` 编辑草稿（防抖自动保存，启动恢复）。

## 目录结构

```
src/
  core/            框架无关的纯计算：types/vec/cameraMath/occlusion/venue/analysis/selfcheck
  data/            tracking（10 分钟跟踪数据生成 + 编排回合）、catalog（设备与默认六机位）、db（IndexedDB）
  workers/         analysis.worker.ts（视锥/遮挡全量计算）
  state/           store（发布订阅+回放时钟）、workerClient、analysisRunner（含自动导播）
  babylon/         Stage（引擎/多视口/布局/拖拽/自适应）、VenueBuilder、Actors、RigLayer、textures
  ui/              shell/router/dom/TransportBar/map2d/TimelineStrip + pages/（7 个页面）
  styles.css       深色导播台主题
  main.ts / debug.ts
scripts/smoke.mjs  Playwright 端到端冒烟与截图
```

## 调试 API

浏览器控制台或自动化中可用 `window.__CAM_PLAN__`：
`waitForAnalysis()`、`getEvents()`、`getBasketEvents()`、`runSelfCheck()`、
`runAnalysis(force)`、`seek(t)`、`navigate(route)`、`fps()`、`store`、`getStage()`。
