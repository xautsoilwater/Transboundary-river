# 🌊 Transboundary-river 跨界流域平台 — 队员一步步共同开发操作手册

> 本手册面向所有新加入开发的队员，按步骤复制执行即可完成环境搭建、分支开发、自测校验与合并上线。

---

## 零、开始前你需要准备什么

1. **电脑软件**（若已安装可跳过）：
   - **Git**：终端运行 `git --version` 确认可用
   - **Python 3.9+**：终端运行 `python3 --version` 确认可用
   - **Node.js**：终端运行 `node --version` 确认可用（用于运行提交前 JS 语法检查）
2. **GitHub 账号权限**：
   - 将你的 GitHub 用户名发给仓库负责人（`xautsoilwater`），请负责人把你添加到仓库 **Collaborators（Write 权限）**，否则无法推送代码。

---

## 一、首次环境搭建（只需做一次）

### 第 1 步：把仓库克隆到自己电脑
打开终端（macOS 终端 / Windows Git Bash / VS Code 终端），进入你想放代码的目录，执行：

```bash
git clone https://github.com/xautsoilwater/Transboundary-river.git
cd Transboundary-river
```

配置你的 Git 提交署名（换成你自己的名字和邮箱）：
```bash
git config user.name "你的名字"
git config user.email "你的邮箱@example.com"
```

### 第 2 步：创建本地登录配置（严禁提交到 Git）
仓库中提供的是脱敏模板 `auth_config.example.json`，你需要复制一份作为本地运行时配置：

```bash
cp auth_config.example.json auth_config.json
```
*(可选)* 用编辑器打开 `auth_config.json`，把里面的 `password` 改成你自己的本地测试密码（该文件已被 `.gitignore` 屏蔽，不会上传到 GitHub）。

### 第 3 步：使用你自己的独立端口启动本地服务
为了避免多人调试时端口冲突，每位队员请向队长认领一个专属调试端口（例如：张三 `8101`、李四 `8102`、王五 `8103`，**不要占用公共正式端口 `8099`**）：

```bash
WEFE_PORT=8101 python3 server.py
```
看到控制台输出 `双栈安全服务已启动` 后，打开浏览器访问：
- `http://127.0.0.1:8101/login`
- 使用 `auth_config.json` 中的账号密码（默认 `admin` / `CHANGE_ME_DEV_PASSWORD`）登录，确认地图与图层正常显示。

---

## 二、日常开发标准 6 步流程（每次新任务都按这 6 步走）

### 第 1 步：同步最新 `main` 主干代码
每次开始新任务前，先把团队最新的代码拉下来：

```bash
git checkout main
git pull origin main
```

### 第 2 步：创建你自己的开发分支（严禁直接在 `main` 上改代码！）
按「类型/你的名字-简短功能」命名分支：
- 开发新功能：`feat/zhangsan-soil-layer`
- 修复问题：`fix/lisi-legend-unit`

```bash
git checkout -b feat/你的名字-功能名
```
*(用 `git branch` 确认当前前面带 `*` 的是你新建的分支，而不是 `main`。)*

### 第 3 步：在正确的目录里写代码（防冲突分工表）

| 你要做的事 | 应该修改/新建的文件位置 | 注意事项 |
| :--- | :--- | :--- |
| **新增地图矢量/栅格图层** | 在 `src/map/layers/` 下**新建独立 `.js` 文件** | 最后只在 `src/map/basin_map_engine.js` 中导入并挂载 |
| **新增/修改前端面板或弹窗** | 在 `src/ui/` 下编写模块 | 若新增了 JS 文件，需登记到 `server.py` 的 `UI_BUNDLE_FILES` 列表 |
| **修改页面 HTML 结构** | `index.html` | **高冲突文件！** 只改自己负责的区块，不要随意重排/格式化他人代码 |
| **编写数据清洗/下载脚本** | 在 `tools/` 下**新建独立 `.py` 脚本** | 原始大数据放 `data/raw/`（会自动被 Git 忽略，不要传到仓库） |
| **新增专题栅格图层** | 放到 `data/fao_grids/` 并更新 `catalog.json` | **必须**填写 `year`（数据年份）、`coverage`、`description`、`source` 与 `resolution` |

> **提示**：如果你改了前端 JS/HTML，记得同步递增 `index.html`、`src/main.js` 等处的 `?v=YYYYMMDD_vXX` 缓存版本号，防止浏览器读旧缓存。

### 第 4 步：在浏览器硬刷新实测
1. 启动（或重启 `Ctrl+C` 后再启动）你的独立端口服务：`WEFE_PORT=8101 python3 server.py`
2. 在浏览器按 **`Cmd + Shift + R`**（Windows 为 **`Ctrl + Shift + R`**）强制刷新页面。
3. 按 `F12` 打开浏览器开发者工具，确认 **Console 面板无红色报错**、Network 面板无 404/500 请求，并且你的新功能画面与交互正常。

### 第 5 步：运行提交前全量自动化校验（必须全绿！）
在项目根目录运行校验脚本：

```bash
python3 tools/check_project.py
```
必须看到 **5 项全部 `[PASS]`** 以及最后的：
```text
ALL CHECKS PASSED — 可以安全提交或合并代码。
```
如果有任何 `[FAIL]`，请先修复再提交。

### 第 6 步：提交并推送到你的远程分支
1. 先查看改了哪些文件，确认没有不小心带入临时文件或大文件：
   ```bash
   git status
   ```
2. 暂存并提交（写清楚改了什么）：
   ```bash
   git add .
   git commit -m "feat: 简明描述你完成的功能"
   ```
3. 推送到你自己的远程分支（**注意不是 `main`**）：
   ```bash
   git push -u origin feat/你的名字-功能名
   ```

---

## 三、在 GitHub 上发起合并请求（Pull Request）

1. 打开浏览器进入仓库主页：`https://github.com/xautsoilwater/Transboundary-river`
2. 页面顶部会自动出现黄色提示条：**`feat/你的名字-功能名 had recent pushes`**，点击右侧绿色按钮 **`Compare & pull request`**。
3. 确认合并方向为：**`base: main` ← `compare: feat/你的名字-功能名`**。
4. 在说明框里简单写清楚：
   - 本次改动的内容；
   - `python3 tools/check_project.py` 已通过；
   - 浏览器实测效果（可贴截图）。
5. 点击 **`Create pull request`**，通知队长或同伴 Review。
6. 审核通过并点击 **`Merge pull request`** 合入 `main` 后，你可以在本地切回 `main` 并清理已合并的旧分支：
   ```bash
   git checkout main
   git pull origin main
   git branch -d feat/你的名字-功能名
   ```

---

## 四、团队必须牢记的 6 条红线

1. **绝不直接往 `main` 推送代码**：一切改动走个人分支 + PR 审核。
2. **绝不提交敏感文件与原始大数据**：`auth_config.json`、`user_states/`、`data/raw/`、`data/fao_raw/`、`data/dem_tiles/`、`*.tmp` 均已屏蔽，不要用 `git add -f` 强行提交。
3. **单文件严禁超过 100 MB**：GitHub 拒绝单文件 >100MB 的提交，原始 GeoTIFF/NetCDF 请保留在本地 `data/raw/` 并通过 `tools/` 脚本转成轻量化成品（16-bit PNG / 精简 GeoJSON）。
4. **任何新数据必须标明年份与来源**：禁止接入来历不明或无年份的数据。
5. **不抢占正式 `8099` 端口**：本地调试统一用 `WEFE_PORT=81xx`。
6. **不通过 `check_project.py` 不许提 PR**。

---

## 五、常见报错快速自救

- **`OSError: [Errno 48] Address already in use`（端口被占用）**
  说明该端口已有进程在跑，换一个端口号即可，如 `WEFE_PORT=8105 python3 server.py`。
- **代码改了但浏览器界面没变化**
  1) 检查是否改错了端口号；2) 浏览器按 `Cmd + Shift + R` / `Ctrl + Shift + R` 强制刷新；3) 检查相关 `import` 的 `?v=...` 版本号是否已递增。
- **`git push` 提示鉴权失败 / 要输入密码**
  GitHub 不再支持账号密码直接推送，请使用以下任一方式：
  - 方式 1（推荐）：安装 GitHub CLI 后运行 `gh auth login` 按浏览器提示登录授权；
  - 方式 2：在 GitHub 网页生成 Personal Access Token (PAT)，推送提示输入密码时粘贴该 Token。
- **`git pull` 提示冲突（CONFLICT）**
  打开提示冲突的文件，搜索 `<<<<<<<`、`=======`、`>>>>>>>`，与相关同伴确认后保留正确代码并删除标记行，再 `git add`、`git commit` 即可。
