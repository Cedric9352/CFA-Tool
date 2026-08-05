CFA Tool 0.1.0 - macOS Apple Silicon portable build

运行方式
1. 解压整个目录，保留 CFA Tool.app、portable.flag 和 data 的相对位置。
2. 首次运行请在 Finder 中右键 CFA Tool.app，选择“打开”，再确认运行未签名应用。
3. 仅在你确认压缩包来源可信且已核对 SHA256SUMS 后，如仍被隔离属性阻止，可在本目录执行：
   xattr -dr com.apple.quarantine "CFA Tool.app"
4. 在应用左侧添加本地 notes 仓库并执行“索引”。发行包不包含任何 notes；若本目录存在 notes 文件夹，应用会将它作为建议路径。
5. 可在设置中配置固定 HTTPS 题库 URL 和名称；主窗口题库 tab 无地址栏，仅在主动进入时联网。首次需手动登录，CFA Tool 不保存密码、不读取页面、不采集页面数据；登录 session 由系统 WebView 管理，不会随 portable 目录跨 Mac 迁移。远程 child WebView 无 Tauri capability；切换 tab 只隐藏并保留页面状态，修改或清空 URL 后会关闭旧 child，并在下次进入时重建。
6. 可在设置中选择关闭主窗口时退出应用或最小化到菜单栏托盘；点击托盘图标、Dock 图标或“显示主窗口”恢复，托盘菜单“退出”会真正退出应用。

Portable 数据目录
- portable.flag 启用便携模式；SQLite 索引、仓库注册、学习助手问答历史、每日重点、勘误和刷题记录写入本目录的 data/cfa-tool.sqlite3，不会写入 CFA Tool.app 内。
- 复制整个目录可携带 SQLite 数据。界面与 AI 非敏感偏好仍由当前 macOS 用户的 WebView 应用存储管理。
- OpenAI-compatible API Key 仅保存在当前 macOS 用户的 Keychain，不写入 SQLite、notes 或本目录，因此不会随 portable 目录复制。

Git 与凭据边界
- Git 状态/同步功能要求系统 PATH 中存在 git，并由当前用户自行配置 SSH、Git credential helper 或其他访问权限。
- 本发行包不包含 Git 凭据、SSH key、API key 或 notes。
- notes clone 作为只读远程镜像：仅点击同步时执行 fetch，并在工作区干净时用 reset --hard 对齐远程分支，因此支持 force push 后的历史重写；存在本地修改或未跟踪文件时会停止同步。应用不会执行 commit、push、stash、rebase 或 git clean。

系统要求
- Apple Silicon Mac（arm64），macOS 12 或更高版本。
- 此构建 unsigned/unnotarized，仅供确认来源可信的两位用户自行使用。
