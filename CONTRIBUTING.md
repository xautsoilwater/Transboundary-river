# WEFE 跨界流域数字孪生平台 — 多人协同开发指南

本文档规定了多人同时开发本平台时的环境隔离、模块边界、Git 分支工作流与提交前校验规范。

---

## 一、快速上手（新成员环境搭建）

1. **克隆代码仓库**
   ```bash
   git clone <REPO_URL>
   cd wefe_dss_platform
   ```
2. **初始化本地鉴权配置**（严禁提交个人密码/密钥）
   ```bash
   cp auth_config.example.json auth_config.json
   # 按需修改 auth_config.json 中的 secret_key 与本地测试密码
   ```
3. **同步共享大数据目录**
   - `data/raw/`（原始 GeoTIFF/NetCDF）与 `data/dem_tiles/`（高程缓存）体积较大，已通过 `.gitignore` 排除。
   - 若团队启用了 Git LFS，执行 `git lfs pull` 获取成品 `.geojson` 与 `data/fao_grids/`；或从团队 NAS / 对象存储同步 `data/` 目录。
4. **使用独立端口启动本地开发服务**（避免与正式 `8099` 端口冲突）
   ```bash
   WEFE_PORT=8101 python3 server.py
   # 浏览器访问 http://127.0.0.1:8101/login
   ```

---

## 二、多人分工与模块边界（降低合并冲突）

| 目录 / 模块 | 职责说明 | 多人开发建议 |
| :--- | :--- | :--- |
| `src/map/layers/` | 独立地图图层插件（每图层一个文件） | **每人新建独立文件**，仅在 `src/map/basin_map_engine.js` 末尾注册挂载，冲突概率最低 |
| `src/map/core/` | 地图视口与交互微内核 (`map_viewport.js`) | 核心公共逻辑，修改前需在团队群同步并小步提交 |
| `src/ui/` | 前端业务与样式面板控制器 | 由 `server.py` 的 `UI_BUNDLE_FILES` 自动聚合打包；新功能尽量独立成新 JS 文件并登记到 `UI_BUNDLE_FILES` |
| `index.html` | 页面结构与浮窗容器 | **高冲突热点**：修改时严格只改自己负责的区块，不重排无关缩进 |
| `tools/` | 数据清洗、重投影与栅格构建脚本 | 按数据源拆分为独立脚本，严禁在前端代码中硬编码离线数据处理逻辑 |
| `data/fao_grids/` | 16-bit 无损编码栅格与 `catalog.json` | 新增栅格必须同步填写 `year`、`coverage`、`description`、`source` 与 `resolution` |

---

## 三、必须遵循的 6 条开发原则

1. **禁止直推 `main` 分支**：`main` 为稳定发布分支（对应 `8099` 正式服务）。所有开发必须在特性分支进行：
   - 新功能：`feat/<人名>-<简短模块名>`（如 `feat/zhangsan-soil-layer`）
   - 修 Bug：`fix/<人名>-<问题描述>`（如 `fix/lisi-legend-unit`）
2. **禁止提交敏感凭证与运行态目录**：严禁提交 `auth_config.json`、`user_states/`、`data/raw/`、`data/dem_tiles/` 及临时日志。
3. **端到端单一事实来源**：所有地图专题栅格元信息（年份、单位、来源、介绍）统一维护在 `data/fao_grids/catalog.json`，前端界面动态读取，禁止在多处散落硬编码不同版本的参数。
4. **数据年份与来源可追溯原则**：任何新增矢量或栅格数据，必须在 `catalog.json` 或弹窗元数据中明确标注**数据年份/时段、空间分辨率、权威来源与计算说明**。
5. **端口与浏览器缓存安全原则**：
   - 本地调试一律通过 `WEFE_PORT=81xx python3 server.py` 隔离端口，禁止直接杀掉公共 `8099` 进程调试未测试代码。
   - 修改前端 JS/HTML 后需同步递增缓存版本号 `?v=YYYYMMDD_vXX`（合并前检查最新版本号防止覆盖）。
6. **合并前必跑自动化校验**：提 PR / Merge Request 前必须在本地执行并通过：
   ```bash
   python3 tools/check_project.py
   ```
   若任一项报错（JS 语法、`ui_bundle` 打包、`catalog.json` 缺文件或缺年份），禁止合入 `main`。

---

## 四、标准协作流程

1. 同步主干并新建分支：`git checkout main && git pull && git checkout -b feat/yourname-topic`
2. 在独立端口调试：`WEFE_PORT=8101 python3 server.py`
3. 浏览器硬刷新（`Cmd + Shift + R`）实测功能与控制台无报错
4. 运行提交前全量校验：`python3 tools/check_project.py`
5. 提交代码并推送分支，发起 Pull Request / Merge Request，由至少 1 名同伴 Review 后合并入 `main`。
6. 正式环境拉取 `main` 后重启 `8099` 服务完成上线。
