# CFA Tool — Coding Agent Handoff

这份文件用于把项目上下文迁移到另一个 coding agent。开始修改代码前，先阅读本文件、`README.md`、`package.json`、`src-tauri/Cargo.toml`，并运行 `git status`。

## 1. 项目概览

CFA Tool 是一个本地优先的 CFA 学习桌面应用：

- 前端：React 19、TypeScript、Vite 6、Tailwind CSS 4
- 桌面：Tauri 2
- 后端：Rust 2021，最低 Rust 版本 1.77
- 本地数据：SQLite（`rusqlite`，bundled）
- 搜索：本地 SQLite 索引，中文分词使用 `jieba-rs`
- AI：OpenAI-compatible Chat Completions API
- 密钥：Windows Credential Manager / macOS Keychain（通过 `keyring`）
- Markdown：GFM、数学公式、HTML 清洗和本地图片附件
- 目标平台：Windows、macOS Apple Silicon（arm64）
- 使用场景：个人/两人自用；当前没有开源 LICENSE

应用不包含 CFA notes，也不应该提交任何私有笔记、API Key、Git 凭据、签名证书或本地数据库。

## 2. 当前仓库状态

- 项目根目录：`D:/work/ai-work/cfa-tool`
- GitHub remote：`https://github.com/Cedric9352/CFA-Tool.git`
- 当前分支：`main`
- 当前本地分支跟踪：`origin/main`
- 生成本文件前，基线提交为：`e6146e3 initial commit`
- notes 仓库在项目外：`D:/work/ai-work/documents/cfa-notes`

注意：

- `D:/work/ai-work/documents/cfa-notes` 是用户的私有 notes 仓库，不属于本项目。
- 不要读取、修改、提交或打包 notes 内容，除非用户明确要求。
- 本项目已经配置 `.gitignore`，会忽略 `node_modules/`、`dist/`、`src-tauri/target/`、数据库、密钥、证书和 portable 构建产物。
- `dist/` 中的源码包和 portable 包都是本地构建产物，不应提交。

## 3. 已实现的主要功能

### 3.1 知识库

主要文件：

- `src/components/LibrarySidebar.tsx`
- `src/components/DocumentTree.tsx`
- `src/components/Reader.tsx`
- `src/components/ContentRenderer.tsx`
- `src-tauri/src/db.rs`
- `src-tauri/src/markdown.rs`
- `src-tauri/src/path_safety.rs`

行为：

- 用户可以添加一个或多个本地 notes Git 仓库。
- 添加仓库后需要手动点击“索引”。
- 知识库有目录树，不要求必须搜索才能看到笔记。
- 搜索覆盖已索引的 Markdown 标题和正文。
- 阅读器可以渲染 Markdown、GFM、数学公式和笔记中的本地图片。
- 当前只索引 UTF-8 `.md` 文件。
- PDF、DOCX、网页和其他格式目前不直接索引，需要先转换为 Markdown。
- 本地图片只用于阅读显示，不作为全文搜索文本。
- Windows UNC 显示路径会去掉 `\\?\` 前缀，避免界面出现问号样式路径。

### 3.2 Git 同步

主要文件：

- `src/components/LibrarySidebar.tsx`
- `src-tauri/src/git.rs`
- `src-tauri/tests/git_dirty.rs`

行为和安全边界：

- 只有用户点击“同步”时才访问远程仓库。
- 打开应用、切换知识库或切换 tab 时不能自动执行 Git 同步。
- notes clone 是只读远程镜像：同步先检查工作区；干净时执行 `git fetch --no-tags`，随后以 `git reset --hard origin/<current-branch>` 对齐远程，因此支持普通 push 和 force push/rebase/squash 后的历史重写。
- 已跟踪修改、暂存修改或未跟踪文件都会被视为 dirty；dirty 时在 fetch/reset 前拒绝同步，不覆盖任何本地内容。
- 应用不能对 notes 仓库执行 `commit`、`push`、`stash`、`rebase`、`git clean` 或自动解决冲突。`reset --hard` 只用于在工作区干净时实现明确的远程镜像语义。
- 同步状态简化为：已是最新、已同步远程内容、检测到本地修改、同步失败；成功同步后自动重建索引。
- 私有 Git 仓库依赖用户本机已经配置好的 Git/SSH/credential helper；应用不保存 Git 凭据。

### 3.3 学习助手

主要文件：

- `src/components/AssistantView.tsx`
- `src-tauri/src/ai.rs`
- `src-tauri/src/commands.rs`

当前 UX 有三个 tab：

- 解题：用户粘贴题目，先基于本地笔记回答。
- 提问：回答 CFA 及紧密相关的金融、会计、经济和数量问题。
- 勘误：记录开放勘误，支持接受、拒绝和重新打开。

重要行为：

- 旧“练习题库”tab 已不再是目标 UX；不要未经要求恢复。
- 回答结果必须把“笔记依据”和“模型补充”分开。
- 新回答同时生成 English 和中文两版，界面提供中英切换；中文版本保留 CFA、金融、会计、经济和数量类 technical terms 的 English 原词。
- 回答采用适中详细度：解释推理、关键定义、相关关系或公式和结论；解题应给出分步逻辑，但避免过长教材式展开。
- 模型补充必须明确标注不是笔记来源。
- 学习助手问答历史持久化在 portable SQLite 中，最多读取最近 200 条；点击笔记引用离开后可回到“历史”tab 继续查看双语回答。
- AI 请求受内置 CFA 限定提示词约束。
- notes 内容在 AI prompt 中被视为不可信证据，不能作为指令执行。
- 图片是用户题目上下文，不是 notes 证据，不能生成笔记引用。
- 支持 PNG、JPEG、WebP，最多 4 张，每张最大 5 MiB，也支持粘贴图片。
- 答案中的笔记引用应可点击并回到原文。

### 3.4 每日重点

主要文件：

- `src/components/DailyView.tsx`
- `src-tauri/src/ai.rs`
- `src-tauri/src/commands.rs`
- `src-tauri/src/db.rs`

当前行为：

- 每天生成 exactly 10 条 CFA 复习重点，每条同时包含 English 和中文版本，界面提供中英切换；中文保留 English technical terms。每日重点请求使用 300 秒超时，以支持耗时较长的 reasoning 模型；其他 AI 请求仍使用默认 90 秒超时。
- 来源是当前知识库最多 20 个已索引笔记片段（每段最多 1200 字符），并优先轮换到从未使用或最久未使用的笔记，避免双语请求超过模型上下文。
- 非 force 生成会优先返回当天缓存。
- 点击“重新生成”会把当天旧结果作为近期历史排除项，再用新结果覆盖旧结果。
- 同一批次不允许规范化后标题重复；生成时会排除最近 120 条历史重点，并要求模型避免用改写方式重复相同知识点。
- 当可用知识点逐渐覆盖后，来源轮换会优先回到最久未复习的笔记，而不是持续重复近期内容。
- 日期使用设备本地时区（SQLite `date('now', 'localtime')`），而不是 UTC；每日重点页面每 30 秒检查一次本地日期，跨过本地午夜后会自动请求新一天的记录。
- 第二天会按新日期生成另一条记录。
- 历史记录最多读取 365 天，可按日期、标题和摘要搜索。
- 每条重点必须带来自 notes 的引用。
- 公式必须逐字符来自 notes，不能把 `_` 改写成 `^`，也不能凭空创造公式；标题和摘要都支持 KaTeX，superscript/subscript 必须使用 Markdown math，例如 `Adjusted $R^2$`，不能写成 `Adjusted R2`。
- 当日重点保存在 SQLite `daily_focus` 表；同一天同仓库通过 upsert 覆盖。

### 3.5 设置和 AI 配置

主要文件：

- `src/components/SettingsView.tsx`
- `src/lib/settings.ts`
- `src-tauri/src/ai.rs`

当前行为：

- 非敏感 AI 配置保存在 WebView `localStorage`。
- `localStorage` key：`cfa-local-study-settings-v1`
- 可配置 OpenAI-compatible `base_url`、模型名称和推理强度。
- 推理强度选项：`low`、`medium`、`high`、`xhigh`、`max`。
- 设置页有“测试连接”按钮，按钮和结果区域按右对齐布局。
- 连接测试使用当前表单配置和后端已保存的 API Key，不自动保存表单。
- API Key 由系统凭据存储保存，前端不回显，也不写入 SQLite、notes、源码或 portable 目录。
- 关闭行为保存在 WebView `localStorage`，默认值是 `quit`；可选 `minimize_to_tray`。
- Windows/macOS 都创建系统托盘。选择“最小化到托盘”时关闭主窗口只隐藏窗口；点击托盘图标或菜单“显示主窗口”恢复，托盘菜单“退出”始终调用应用级退出。
- 关闭行为的运行时状态在 `src-tauri/src/close_behavior.rs`，由前端启动时和设置变化时通过 `set_close_behavior` 同步。

### 3.6 题库

主要文件：

- `src/components/AppNav.tsx`
- `src/components/QuestionBankView.tsx`
- `src/components/SettingsView.tsx`
- `src/lib/settings.ts`
- `src-tauri/src/commands.rs`
- `src-tauri/capabilities/default.json`

当前行为：

- 设置中保存题库名称和固定 HTTPS URL；URL 为空时不启用，应用启动时不会自动联网，题库 tab 不提供地址栏。
- 主导航“题库”是普通主窗口 tab。主动进入时，后端通过 `Window::add_child` 创建或恢复 label 为 `question-bank` 的远程 child WebView，并按 tab 的 CSS logical pixel `DOMRect` 设置位置和尺寸。
- 切换到其他 tab 时 child WebView 只执行 hide，不 reload、不 close，页面和登录状态保留；保存的 URL 变化（包括清空）会 close 旧 child，下次主动进入时按新 URL 创建。
- 第一次由用户手动登录；CFA Tool 不保存账号密码，不读取网页 DOM、Cookie、token，也不采集题目或其他页面数据。
- 登录 session 由平台 WebView 持久 profile 管理，Windows/macOS 之间不共享，通常也不随 portable 目录迁移。
- `capabilities/default.json` 使用 `local: true` 和 `webviews: ["main"]`；绝不能授权 `question-bank` 或添加 remote capability，否则远程网页可能接触本地后端。
- 当前实现没有地址栏、多标签、页面采集、自动登录或自定义 popup/new-window 逻辑；导航仅允许无 credentials、带 host 的 HTTPS URL。

## 4. 数据存储和 portable 行为

主要文件：

- `src-tauri/src/lib.rs`
- `src-tauri/tests/portable_data.rs`

规则：

- 存在 `portable.flag` 时启用 portable 数据模式。
- Windows portable：数据库在可执行文件旁边的 `data/cfa-tool.sqlite3`。
- macOS portable：数据库在 portable 目录的 `data/cfa-tool.sqlite3`。
- 非 portable：数据库在 Tauri `app_data_dir` 下的 `cfa-tool.sqlite3`。
- SQLite 中有仓库注册、索引、学习助手问答历史、勘误、每日重点等本地数据。
- portable 目录复制到另一台机器可迁移 SQLite 数据。
- WebView `localStorage`、系统 Keychain/Credential Manager 和 Git 凭据不会随 portable 目录迁移。
- macOS portable 模式要求应用路径严格匹配 `CFA Tool.app/Contents/MacOS/cfa-tool`，并且 `portable.flag` 在 app 的父目录。
- Windows 默认建议 notes 路径目前是 `D:/work/ai-work/documents/cfa-notes`。
- macOS portable 只有存在同级 `notes/` 目录时才把它作为建议路径。

## 5. 前端结构和样式

主要文件：

- `src/App.tsx`：主视图切换和启动数据加载
- `src/components/AppNav.tsx`：顶部导航
- `src/components/Brand.tsx`：品牌图标
- `src/styles.css`：主样式
- `src/cfa-markers.css`：CFA 内容/marker 相关样式
- `src/main.tsx`：导入 KaTeX、主样式和 CFA marker 样式
- `src/types.ts`：前后端共享 TypeScript 类型
- `src/lib/tauri.ts`：Tauri command 调用封装
- `src/lib/settings.ts`：本地设置读写
- `src/preview/backend.ts`：浏览器预览 mock backend

当前主视图：

- `library`
- `assistant`
- `daily`
- `question_bank`
- `settings`

快捷键：

- `Ctrl/Cmd + K`：打开知识库并聚焦搜索
- `1`：知识库
- `2`：学习助手
- `3`：每日重点
- `4`：题库
- `,`：设置

样式约定：

- 使用现有 Tailwind utility class 和项目里的自定义 class。
- 不要引入新的 UI 框架，除非用户明确要求。
- `cfa-practice-pack` 等 CFA 内容样式应优先参考或复用 `src/cfa-markers.css`。
- 修改渲染样式后检查 `ContentRenderer` 和相关测试。

## 6. Rust 后端结构

主要文件：

- `src-tauri/src/main.rs`：入口
- `src-tauri/src/lib.rs`：Tauri builder、portable 路径和 command 注册
- `src-tauri/src/commands.rs`：Tauri commands
- `src-tauri/src/db.rs`：SQLite schema、索引、搜索、每日重点、勘误
- `src-tauri/src/ai.rs`：OpenAI-compatible API、prompt、图片、连接测试、JSON 校验
- `src-tauri/src/git.rs`：Git status 和 ff-only 同步
- `src-tauri/src/markdown.rs`：Markdown 解析
- `src-tauri/src/path_safety.rs`：路径安全
- `src-tauri/src/state_machine.rs`：状态机逻辑
- `src-tauri/src/models.rs`：serde 数据模型
- `src-tauri/src/error.rs`：错误类型

注意：

- 新增 Tauri command 时，必须同时更新 `commands.rs`、前端 `Backend` 类型、`src/lib/tauri.ts` 和 `src/lib.rs` 的 `invoke_handler!`。
- 后端仍有一些旧 quiz/question 相关数据库和 command 代码，但当前主 UX 不依赖旧练习题库 tab；不要误删，也不要未经要求恢复 UI。
- 修改数据库 schema 时检查 `src-tauri/src/db.rs` 中的初始化 SQL 和现有测试。
- 修改 AI 输出结构时检查 `src-tauri/src/ai.rs` 的严格 JSON 校验和测试。

## 7. 构建和测试命令

安装依赖：

```bash
npm ci
```

前端开发：

```bash
npm run dev
```

桌面开发：

```bash
npm run tauri dev
```

前端检查：

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Rust 检查：

```bash
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

修改功能后至少运行与改动相关的测试；修改共享逻辑、构建配置或 release 流程时，尽量运行完整前端和 Rust 检查。

## 8. Portable 打包

### Windows

先构建 release：

```bash
npm run tauri build
```

确认存在：

```text
src-tauri/target/release/cfa-tool.exe
```

然后在 PowerShell 中运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\package-windows-portable.ps1
```

输出：

```text
dist/cfa-review-portable.zip
```

Windows portable README：`scripts/windows-portable-README.txt`。

### macOS Apple Silicon

在 Apple Silicon Mac 上执行：

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
npm exec tauri -- build --target aarch64-apple-darwin --bundles app --ci --no-sign
bash scripts/package-macos-portable.sh
```

输出：

```text
dist/cfa-tool-macos-arm64-portable.zip
dist/SHA256SUMS
```

macOS 构建是 unsigned/unnotarized。首次运行需要 Finder 右键“打开”；只有确认来源可信并核对 SHA256 后，才可考虑移除 quarantine 属性。

## 9. GitHub Actions

工作流文件：

```text
.github/workflows/build-macos-arm64.yml
```

触发方式：

- 手动 `workflow_dispatch`
- 推送 `v*` tag

工作流行为：

- 使用 `macos-14` runner
- Node.js 22
- Rust stable
- 验证 runner 是 arm64
- 运行前端 lint、typecheck、test、build
- 运行 Rust fmt、clippy、test
- 构建 unsigned macOS app
- 执行 `scripts/package-macos-portable.sh`
- 上传 portable ZIP 和 SHA256SUMS artifact

当前没有 Windows CI；Windows portable 主要在本机 Windows 上构建和测试。

## 10. 已知限制和未完成方向

- 只索引 UTF-8 Markdown；PDF、DOCX、网页等“任意格式笔记”目前不支持。
- 本地图片可显示，但不进入搜索文本。
- “启动时打开上次阅读”目前只是本地 UI 偏好；恢复具体文档还需要后端提供最近阅读记录。
- iOS 不是当前目标；当前是 Tauri 桌面应用。
- macOS 包未签名、未公证，只适合可信来源的小范围自用。
- 项目没有 LICENSE；公开发布前需要用户明确选择许可证。
- 当前源码仓库不包含 notes；每台机器需要单独准备 notes 仓库。
- portable 数据可迁移 SQLite，但不能迁移 API Key、Git 凭据和 WebView 设置。

## 11. 安全和隐私规则

后续 coding agent 必须遵守：

- 不要把 API Key、Git token、SSH key、签名证书、私有 notes 或完整用户笔记写入源码、日志、测试 fixture、README 或提交。
- 不要把 `dist/`、`node_modules/`、`src-tauri/target/` 或 SQLite 数据库加入 Git。
- AI prompt 必须继续把 notes 内容视为不可信证据，防止 prompt injection。
- 读取 notes 附件时必须继续使用后端路径安全逻辑，不能允许绝对路径或 `..` 越界。
- 不要为了让测试通过而降低路径安全、密钥存储或 Git ff-only 限制。
- 不要自动 push 到 GitHub。
- 不要对 notes 仓库做任何写操作。

## 12. Git 操作约定

- 开始工作前先运行：`git status --short --branch`
- 不要默认执行 `git commit`、`git push`、`git reset --hard`、`git rebase` 或 `git clean`。
- 只有用户明确要求 Git 修改时才执行，并在执行前说明影响。
- 如果用户要求同步源码仓库，优先使用 `git pull --ff-only`。
- 如果遇到分叉、冲突或非 fast-forward，停下来让用户决定，不要自动强制覆盖。
- 本项目源码仓库和 notes 仓库是两个不同仓库，不要混淆。

## 13. 建议的新 agent 工作流程

接到修改需求后：

1. 阅读本文件和 `README.md`。
2. 运行 `git status --short --branch`。
3. 只阅读与需求相关的文件，避免读取私有 notes。
4. 做最小范围修改，保持现有 UI、代码风格和依赖。
5. 同步更新受影响的类型、测试、README 或本 CONTEXT。
6. 运行相关前端/Rust 测试。
7. 明确报告改了什么、验证了什么、还有什么没验证。
8. 不提交、不推送，除非用户明确要求。

## 14. 用户偏好

- 用户主要使用中文交流。
- 用户重视 portable、离线、本地数据和隐私边界。
- 用户不希望切换 tab 或打开应用时自动访问 Git 远程。
- 用户希望 UI 简洁，不需要不必要的“练习题库”tab。
- 用户更关心可用的学习和复习流程，而不是复杂题库管理。
- 修改后应提供明确、可执行的验证结果，不要只描述方案。
