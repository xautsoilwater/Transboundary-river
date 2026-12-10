# 国际跨界河流数字孪生平台 (WEFE DSS Platform) 项目交接文档

> 最后更新时间：2026-12-10  
> 适用对象：后续接手开发的工程师或 AI 编程工具（Cursor / Windsurf / Claude Code / Codex / Antigravity 等）

---

## 1. Git 仓库与本地工作区信息

- **本地工作区路径**：`/Users/wanghaitao/Documents/Gemini/wefe_dss_platform`
- **主项目开发日志**：`/Users/wanghaitao/Documents/Gemini/docs/DEV_LOG.md`
- **GitHub 远程仓库**：`https://github.com/xautsoilwater/Transboundary-river.git`
- **主分支**：`main`（当前远端最新 commit：`c01b4db`）
- **当前本地未提交改动（提示）**：
  - `M data/river_network.geojson`（用户在平台界面中编辑水系后自动持久化生成的最新河网，共 5,631 条；其余 `data/glofas_cache/`、`data/external_gauges/ili_balkhash/`、`data/external_gauges/r_arcticnet/` 已被 `.gitignore` 或作为本地缓存目录管理）
- **内置协作文档**：
  - [README.md](./README.md)：平台背景与快速上手
  - [TEAM_DEV_GUIDE.md](./TEAM_DEV_GUIDE.md)：团队协作开发规范
  - [CONTRIBUTING.md](./CONTRIBUTING.md)：贡献与代码检查流程

---

## 2. 运行环境与进程托管

- **运行端口**：`http://127.0.0.1:8099`
- **Python 环境**：macOS `/opt/anaconda3/bin/python3`（Python 3.13，核心依赖已安装：`openpyxl`, `pyshp`/`shapefile` 等；Web 服务基于标准库 `http.server` + `ThreadingHTTPServer`，无需额外 Web 框架）
- **后台守护进程（`launchd`）**：
  - `com.wefe.dss.server`：托管 `server.py`（监听 `8099` 端口）
  - `com.wefe.dss.tunnel`：Cloudflare Tunnel 公网穿透（日志见 `.cloudflared_named.log`）
  - **重启后端服务**：`kill -9 $(lsof -t -i :8099)`，`launchd` 会在约 5~10 秒内自动拉起新进程。
- **鉴权配置**：
  - `auth_config.json`（本地密钥配置，已加入 `.gitignore`，模板见 `auth_config.example.json`）
  - 登录入口：`/login`（`login.html`），认证状态检测：`/api/auth_status`
- **发布前强制校验命令**（**每次修改后必跑**）：
  ```bash
  cd /Users/wanghaitao/Documents/Gemini/wefe_dss_platform
  python3 tools/check_project.py
  ```
  校验项包含：所有 Python 语法、全部 34 个前端 JS (`node --check`)、`/api/ui_bundle.js` 聚合打包校验、18 套 FAO/专题栅格目录完整性、`.gitignore` 敏感文件与大文件防护。

---

## 3. 代码架构总览

### 3.1 核心入口与后端
| 文件 | 职责 |
| :--- | :--- |
| `server.py` (43 KB) | 多线程 HTTP 服务、登录鉴权、`user_states/*.json` 云端状态同步、`/api/ui_bundle.js` 聚合打包（Gzip + ETag）、`/api/geodata_core.json` & `/api/geodata_secondary.json` 分级数据加载、`/api/save_rivers`（含 3~5 级与 `global_ne10m` 防覆盖保护）、`/api/glofas_river` 径流与 GRDC 偏差校正代理、`/api/dem_tiles/{z}/{x}/{y}.png` 地形切片 |
| `index.html` (208 KB) | 主界面 DOM 结构（顶部导航与 313 个可搜索跨界流域选择器、左侧控制坞、右侧水系/水库/水文站/流域详查面板、底部图表栏）；末尾引入 `/api/ui_bundle.js?v=...` 与 `src/main.js?v=...` |
| `login.html` | 平台登录页面 |
| `src/main.js` | ES Module 启动入口（导入 `BasinDigitalMap` 与核心 Store，挂载全局对象并调用 `bootstrapApplication()`） |
| `styles/main.css` | Tailwind 补充样式、高不透明度 `.glass-panel` 面板样式 |

### 3.2 核心状态与数据模板 (`src/core/`)
| 文件 | 职责 |
| :--- | :--- |
| `event_bus.js` | 全局事件总线 (`window.wefeEventBus`) |
| `storage_service.js` | `WefeLocalDB` (IndexedDB 矢量数据包本地持久化缓存) |
| `user_state_sync.js` | 用户视角、图层开关、水系样式、DEM 配色方案的防抖云端同步 (`/api/user_state`) |
| `water_store.js` | 1~5 级河流默认样式 (`DEFAULT_RIVER_LEVEL_STYLES`)、默认水文属性 (`DEFAULT_RIVER_LEVEL_ATTRIBUTES`) 及湖泊默认样式 (`DEFAULT_LAKE_STYLE`) |

### 3.3 地图渲染微内核与图层 (`src/map/`)
| 文件 | 职责 |
| :--- | :--- |
| `basin_map_engine.js` | 微内核 Facade，通过 `Object.assign` 将全部图层、几何算子与编辑工具挂载到 `BasinDigitalMapCore.prototype` |
| `core/map_viewport.js` | 画布生命周期、Web Mercator 投影、鼠标拖拽/缩放/框选/点选、平滑飞跃 `flyTo()`、流域全屏适配 `fitFeatureBoundsToScreen()`、GloFAS 断面连线标记 |
| `geometry/topology_merger.js` | 多选河流合并、批量属性编辑、拓扑更新 |
| `geometry/curve_smoother.js` | Chaikin / 样条河流折线平滑算法 |
| `tools/line_split_tool.js` | 河流折线交互式打断（自动拆分为独立 `LineString` 要素）与修剪工具 |
| `tools/node_edit_tool.js` | 河流节点拖拽、插入、删除、延长绘制工具 |
| `tools/water_style_manager.js` | 1~5 级水系样式/显隐/数据源过滤 (`all` / `rivers1` / `rivers2` / `global_ne10m`) 管理 |
| `layers/river_layer.js` | 1~5 级河网绘制、高反差橙红选中高亮 (`#F97316`)、水流粒子动画与沿线曲率宋体注记 |
| `layers/tile_dem_layer.js` | 卫星遥感/地形底图切片与实时自定义 DEM 高程渲染 |
| `layers/raster_field_layer.js` | 18 套 FAO / 专题遥感栅格场渲染（降水、ET、干旱指数、土壤有机碳、灌溉压力等） |
| `layers/transboundary_layer.js` | 313 个 OSU TFDD 国际跨界流域 + 426 个 IGRAC 2025 跨界含水层绘制与拾取 |
| `layers/fao_dam_layer.js` | 4,640 座统一水利大坝绘制（蓝/红梯形极简符号，区分已建与规划） |
| `layers/grdc_station_layer.js` | 1,789 个实测水文站绘制与交互拾取 |
| 其余图层 (`layers/*.js`) | `lake_layer.js`, `carto_base_layer.js`, `glacier_layer.js`, `hydropower_layer.js`, `renewable_layer.js`, `water_quality_layer.js`, `seismic_playa_layer.js`, `asia_glwd_layer.js` |

### 3.4 UI 交互面板 (`src/ui/`，打包进 `/api/ui_bundle.js`)
| 文件 | 职责 |
| :--- | :--- |
| `layout_domain_controller.js` | 七大领域切换、渐进加载（Core 首屏 + Secondary 后台流式合并）、`IndexedDB` 缓存指纹校验、全局 `Cmd/Ctrl+Z` 撤销快捷键 |
| `river_editor_panel.js` | 右侧河流详查/编辑面板、节点/打断工具栏、按需点击触发 ECMWF GloFAS v4 径流查询与 GRDC 偏差校正 SVG 绘图 |
| `water_style_panel.js` | 1~5 级水系样式控制台、数据源过滤按钮、大坝/水电站/冰川/地震/跨界流域/含水层等悬浮信息卡 |
| `persistence_merge_table.js` | 河流全局撤销栈 (`15` 步)、水系/湖库/测站总表、搜索式 313 个跨界流域选择器 (`selectTransboundaryBasin`) |
| `grdc_station_panel.js` | 水文站实测年/月径流过程线 SVG 渲染与 CSV 导出 |
| `lake_editor_panel.js` | 湖泊水库编辑与 NASA GWM 储水量变化序列展示 |
| `basemap_dem_controller.js` | 底图切换、自定义 DEM 色带编辑器与预设管理 |
| `science_charts_engine.js` | 科学图表渲染支撑 |

---

## 4. 核心数据资产清单 (`data/`)

| 数据文件/目录 | 规模 | 说明与来源 |
| :--- | :--- | :--- |
| `river_network.geojson` | 5,631 条 (~27.7 MB) | 1~5 级中亚/区域河网 (`rivers1`/`rivers2`) + Natural Earth 10m 全球 1~2 级干支流 (`global_ne10m`，440 条，100% 中文名，已与已有水系 22 km 空间去重) |
| `grdc_stations.geojson` & `grdc_timeseries/*.json` | 1,789 站（**100% 含实测/重建时序**） | GRDC 官方站 + CA-discharge 中亚山区站 + ArcticGRO + R-ArcticNET v4.0 额尔齐斯/鄂毕 311 站 + CDR2 新疆长序列 4 站 + Zenodo 17075252 伊犁河/巴尔喀什湖 1950–2014 年 9 站（107 个偏离站已完成河道垂足精确吸附） |
| `fao_dams.geojson` | 4,640 座 (~2.9 MB) | FAO AQUASTAT + GDW 2024 + 规划建设大坝统一库（全部已校对中英文双语名称，修正中国区拼音误译） |
| `central_asia_lakes.geojson` | 5,779 个 (~4.2 MB) | 中亚及周边湖泊水库（含 NASA GWM 水位/面积/蓄水量时序） |
| `transboundary_basins.geojson` | 313 个 (~4.5 MB) | OSU TFDD 2024 全球跨界河流流域（Douglas-Peucker 0.005° 保真抽稀） |
| `transboundary_aquifers.geojson` | 426 个 (~2.8 MB) | IGRAC 2025 全球跨界含水层（Douglas-Peucker 0.003° 保真抽稀） |
| `glaciers.geojson` | 1,885 个 (~5.8 MB) | 山地冰川编目 |
| `hydropower_plants.geojson` | 7,166 座 (~4.1 MB) | WRI 全球水电站 |
| `renewable_plants.geojson` | 16,009 座 (~8.1 MB) | 光伏/风电新能源电站 |
| `water_quality_stations.geojson` | 17,236 站 (~11.9 MB) | GLORICH + 中国 ESSD 水质监测站 |
| `earthquakes.geojson` / `playas.geojson` | 503 条 / 73 个 | USGS M4.5+ 地震与干盐湖 |
| `glofas_cache/*.json` | 118 个像元缓存 | Open-Meteo ECMWF GloFAS v4 5km 河道再分析本地缓存（支持 8km 零配额优先命中） |

---

## 5. 数据构建与维护工具脚本 (`tools/`)

| 脚本 | 用途 |
| :--- | :--- |
| `tools/check_project.py` | **必跑全量检查脚本**（语法 + UI Bundle + 栅格目录 + `.gitignore`） |
| `tools/glofas_bias_correction.py` | ECMWF GloFAS v4 3×3 主槽吸附（`0.025°` 格心对齐）、429 指数退避重试、邻域缓存优先命中与 GRDC 实测分月偏差校正引擎 |
| `tools/import_global_rivers.py` | 从 `data/raw/ne_10m_rivers_lake_centerlines.geojson` 空间去重并导入全中文全球 1~2 级河流 |
| `tools/import_rarcticnet_and_prune_empty.py` | 清理无时序空壳站 + 导入 R-ArcticNET `Ob_Data_m3_s.txt` + 重建 CDR2 新疆站 |
| `tools/import_ili_balkhash_dataset.py` | 导入 Zenodo 17075252 伊犁河-巴尔喀什湖 1950–2014 径流站 |
| `tools/snap_stations_to_rivers.py` | 对中亚及周边偏离河道的水文站执行同名河道垂足精确吸附 |
| `tools/translate_grdc_names.py` | 批量生成水文站与河流中文译名（注意：运行后需再跑一遍 `import_rarcticnet_and_prune_empty.py` 以保留中国新疆站点标准中文地名） |
| `tools/build_transboundary_datasets.py` | 构建高精度跨界流域与跨界含水层 GeoJSON |
| `tools/fix_china_dam_names.py` & `translate_all_dams_zh.py` | 批量校对大坝拼音地名与双语名称 |

---

## 6. 接手开发必读（关键注意事项与防踩坑）

1. **客户端缓存更新机制**：
   - 每次修改 `src/ui/*`、`src/map/*`、`styles/*` 或 `index.html` 后，务必同步递增 `index.html`（`?v=YYYYMMDD_vN`）、`src/main.js` 及 `src/map/basin_map_engine.js` 对应子模块导入路径上的 `?v=` 参数，否则浏览器 ES Module 或静态资源会命中强缓存。
   - `/api/ui_bundle.js` 由 `server.py` 按列表动态聚合 `src/ui/*.js`，并计算 ETag；若新增了 `src/ui/*.js` 文件，必须将其加入 `server.py` 顶部的 `UI_BUNDLE_FILES` 列表。
2. **数据防覆盖保护（至关重要）**：
   - 前端通过 `IndexedDB` (`WefeLocalDB`) 缓存全量水系数据包，并在渐进加载时分 `core` (`order <= 2`) 与 `secondary` (`order >= 3`) 两步合并。
   - 切勿绕过 `server.py` `/api/save_rivers` 的保护逻辑（该接口会自动拦截不含 `order >= 3` 或不含 `global_ne10m` 的旧会话回写请求，防止误删全库河流）。
3. **数据规范铁律**：
   - 水文站必须同时具备 `grdc_stations.geojson` 条目和 `data/grdc_timeseries/{grdc_no}.json`（包含标准字段 `annual_series: [{year, obs_q}]`、`monthly_climatology`、`monthly_recent`），禁止插入无时序空壳站。
   - 运行 `tools/translate_grdc_names.py` 会按音译规则覆盖部分中文名，跑完后建议重跑 `import_rarcticnet_and_prune_empty.py` / `import_ili_balkhash_dataset.py` 保持中国标准地名不被覆盖。
4. **GloFAS 外部 API 配额**：
   - `flood-api.open-meteo.com` 免费接口有严格的频次限制（易触发 `429 Too Many Requests`）。`glofas_bias_correction.py` 已实现 8km 本地当日缓存优先命中、顺序节流和 15km 历史缓存降级，开发中请勿在循环或页面初始化时批量自动请求 `/api/glofas_river`。
