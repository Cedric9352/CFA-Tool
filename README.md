# CFA Tool

CFA Tool 是一个面向 CFA 学习的本地优先桌面应用。它可以索引和阅读本地 Markdown 笔记，支持 Git 仓库同步，并在笔记依据不足时通过 OpenAI-compatible LLM API 辅助解题、回答问题和生成每日重点。

应用使用 Tauri + React + TypeScript 构建，支持 Windows 和 macOS Apple Silicon（arm64）。项目主要面向个人或小范围自用场景。

## 主要功能

- 本地 CFA Markdown 知识库
  - 添加一个或多个本地 Git notes 仓库。
  - 手动建立索引，显示按父目录组织的笔记目录。
  - 支持 Markdown、GFM 表格、数学公式和笔记中的图片附件。
  - 支持全文检索并可从搜索结果打开原文。
- Git 同步
  - 只有点击“同步”按钮时才访问远程仓库。
  - notes clone 被视为只读镜像：工作区干净时执行 `fetch`，并通过 `reset --hard` 对齐远程当前分支，因此支持普通 push 和 force push 后的历史重写。
  - 检测到已跟踪修改、暂存修改或未跟踪文件时会拒绝同步，不会覆盖本地内容。
  - 应用不会执行 `commit`、`push`、`stash`、`rebase` 或 `git clean`。
- 学习助手
  - 粘贴题目，优先参照本地笔记回答。
  - 同时生成 English 和中文回答，可随时切换；中文保留 English technical terms，并采用适中详细度解释推理和解题步骤。
  - 问答历史保存在本地 SQLite 中，点击引用查看原文后仍可返回历史回答。
  - 笔记不足时提供单独标注的 CFA 限定模型补充。
  - 支持开放型 CFA 相关提问。
  - 支持 PNG、JPEG、WebP 图片，也可以直接粘贴题目截图。
  - 支持记录和管理开放勘误。
- 每日重点
  - 根据已索引笔记生成每日重点，同时提供 English/中文切换，中文保留 English technical terms。
  - 优先轮换从未使用或最久未使用的笔记，并排除最近 120 条历史重点，减少同批次、重新生成和跨天重复。
  - 生成请求会压缩笔记片段和历史上下文、限制双语摘要长度并预留足够输出 tokens，降低响应被截断或超出模型上下文的概率；每日重点单次请求超时为 300 秒，以支持耗时较长的 reasoning 模型。
  - 结果按设备本地时区的日期保存在本地数据库；页面跨过本地午夜后会自动加载或生成新一天的重点。
  - 可以查询历史生成结果，并按日期、标题或摘要搜索。
- AI 配置
  - 支持 OpenAI-compatible API 地址和模型名称。
  - 推理等级支持 `low`、`medium`、`high`、`xhigh`、`max`。
  - 提供连接测试按钮。
  - API Key 由系统凭据存储保护，不写入 notes 或 Git 仓库。
- 题库
  - 在设置中配置固定的 HTTPS 题库 URL 和名称；只有主动进入主窗口题库 tab 时才联网，tab 不提供地址栏。
  - 题库内容显示在主窗口内嵌的远程 child WebView 中，首次使用需手动登录；登录 session 由 Windows WebView2 或 macOS WKWebView 管理。
  - CFA Tool 不保存账号密码，不读取题库页面、Cookie 或 token，也不采集或迁移题目及其他页面数据。
  - 远程 child WebView 不获得任何 Tauri capability，不能调用 notes、Git、SQLite、API Key 等本地功能。
  - 切换到其他 tab 时 child WebView 只隐藏并保留页面状态；保存的 URL 变化或清空时关闭旧 child，下次进入题库 tab 再按新 URL 创建。
- 系统托盘
  - Windows 和 macOS 均提供托盘图标。
  - 可在设置中选择关闭主窗口时“退出应用”或“最小化到托盘”。
  - 左键点击托盘图标或选择“显示主窗口”可恢复窗口；托盘菜单“退出”始终真正退出应用。

## 环境要求

### 通用

- Node.js 22 或兼容的较新 LTS 版本
- npm
- Git
- Rust stable toolchain
- Tauri 2 的本机构建依赖

### Windows

- Windows 10/11
- Visual Studio Build Tools 或 Visual Studio 的 C++ 桌面开发组件
- WebView2 Runtime
- PowerShell

### macOS

- Apple Silicon Mac（arm64）
- macOS 12 或更高版本
- Xcode Command Line Tools
- Rust target：`aarch64-apple-darwin`

## 开发环境安装

```bash
npm ci
```

如果尚未安装 Rust，请先安装 Rust stable，并确认以下命令可用：

```bash
node --version
npm --version
rustc --version
git --version
```

## 前端开发

启动 Vite 开发服务器：

```bash
npm run dev
```

运行完整前端检查：

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## 运行桌面应用

```bash
npm run tauri dev
```

首次使用时，在应用中添加本地 notes 仓库，然后点击“索引”。应用不会自动 clone 仓库，也不会在打开知识库或切换页面时自动同步 Git。

例如 Windows 上可以添加：

```text
D:\work\ai-work\documents\cfa-notes
```

Git 私有仓库可以使用，但需要先在本机完成 Git 认证，例如配置 SSH、Git Credential Manager 或其他 Git credential helper。CFA Tool 使用当前系统 Git，不会保存或管理 Git 凭据。

## AI 配置

在应用设置中填写：

- **服务地址**：OpenAI-compatible API 的基础地址，例如 `https://example.com/v1`
- **模型**：服务端实际提供的模型名称
- **推理强度**：`low`、`medium`、`high`、`xhigh` 或 `max`
- **API Key**：通过连接测试验证服务是否可用

当前实现中，非敏感 AI 配置保存在当前用户的 WebView `localStorage` 中；API Key 通过 Windows Credential Manager 或 macOS Keychain 保存，不写入项目目录、SQLite 数据库、notes 或源码包。

## Windows portable 构建

先完成前端和 Rust 环境配置，然后构建 Tauri release 可执行文件。可根据项目脚本执行对应的 Tauri 构建命令，确保生成：

```text
src-tauri/target/release/cfa-tool.exe
```

再运行 PowerShell 打包脚本：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\package-windows-portable.ps1
```

脚本会生成：

```text
dist\cfa-review-portable.zip
```

portable 目录中包含可执行文件、`portable.flag`、`README.txt` 和 `data` 目录。SQLite 数据会保存在可执行文件旁边的 `data` 目录中。

## macOS Apple Silicon portable 构建

在 Apple Silicon Mac 上安装依赖后，执行：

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

脚本会生成：

```text
dist/cfa-tool-macos-arm64-portable.zip
dist/SHA256SUMS
```

该版本为 unsigned/unnotarized 构建。首次打开时，在 Finder 中右键应用并选择“打开”，确认运行未签名应用。只对可信来源的文件执行以下命令，并在执行前核对 SHA256：

```bash
xattr -dr com.apple.quarantine "CFA Tool.app"
```

## GitHub Actions

`.github/workflows/build-macos-arm64.yml` 会在以下情况下构建 macOS arm64 portable 包：

- 手动触发 `workflow_dispatch`
- 推送以 `v` 开头的 Git tag，例如 `v0.1.0`

工作流会在 macOS 14 arm64 runner 上运行前端和 Rust 检查，构建 unsigned 应用，并上传 portable ZIP 与 SHA256 文件作为 workflow artifact。

GitHub Actions 对公开仓库通常提供免费的公开仓库 Actions 使用额度；私有仓库的额度取决于 GitHub 账号和计划。具体额度以 GitHub 当前官方政策为准。

## Portable 数据与安全边界

当 portable 包中存在 `portable.flag` 时：

- Windows：SQLite 数据写入可执行文件旁边的 `data/cfa-tool.sqlite3`。
- macOS：SQLite 数据写入 portable 目录的 `data/cfa-tool.sqlite3`。
- 仓库注册、索引、每日重点和勘误记录保存在本地 SQLite 数据库。
- notes 不会被复制进构建包，需要在每台机器上单独准备或 clone。
- Git 凭据和 AI API Key 不会随 portable 目录迁移。

因此，复制 portable 目录可以迁移本地索引和学习记录，但不会迁移系统 Keychain/Credential Manager 中的 API Key；在另一台电脑上需要重新配置 AI API Key 和 Git 认证。

## 项目结构

```text
src/                         React 前端与 UI 组件
src/lib/                     前端设置和 Tauri 调用封装
src-tauri/src/               Tauri/Rust 后端
src-tauri/tests/             Rust 集成测试
scripts/                     portable 打包脚本
.github/workflows/           GitHub Actions 构建流程
```

## 源码包说明

源码仓库不应包含以下内容：

- `node_modules/`
- `dist/`
- `src-tauri/target/`
- 本地 SQLite 数据库
- `.env` 和 API Key
- 证书、私钥及签名文件
- CFA notes 私有仓库

项目根目录的 `.gitignore` 已包含这些规则。上传到 GitHub 时，建议上传解压后的源码目录，而不是把源码 ZIP 本身提交到仓库。

## 许可与使用范围

当前项目未声明开源许可证。若要公开发布或允许他人再分发，请先补充合适的 LICENSE，并确认其中不包含私有 notes、API Key、签名证书或其他个人数据。
