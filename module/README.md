# Keybox Box v1.5.3

从 Integrity Box v54 单独提取并扩展的 Keybox 管理器。模块 ID `keybox-box`，状态目录 `/data/adb/keybox-box`，不读写 `/data/adb/Box-Brain`。

> 非官方衍生版，GPL-3.0-or-later。来源、原文件 SHA-256 与修改清单见 `NOTICE.md`。

## 安装与升级

1. 在 KernelSU 等 Root 管理器刷入 `keybox-box-v1.5.3.zip`。v1.0.0/v1.0.1/v1.1.0/v1.2.0/v1.3.0/v1.4.0/v1.5.0/v1.5.1/v1.5.2 可直接覆盖，无需卸载。
   - 支持热安装的 KernelSU（安装器提供 `KSU_HAS_HOT_INSTALL`）：`customize.sh` 请求 `MODULE_HOT_INSTALL_REQUEST=true` 并指定 `hotinstall.sh`，更新后**不需要重启**，新模块目录立即替换，WebUI / Action / `module.prop` 立即生效，不留 update 标记。本模块没有 `system/`、`system.prop`、`sepolicy.rule`、`initrc/`、`preinit/`，不依赖任何只在开机发生的事，符合热安装条件。`hotinstall.sh` 只重复一次 `keyboxctl hash boot-apply`（没有已保存哈希时什么都不做）；`service.sh` 在热安装时不运行，之后每次开机照常运行。
   - 旧版 KernelSU、Magisk、APatch 或安全模式下安装器不支持热安装，仍按管理器提示重启生效。
2. 从 Root 管理器打开 WebUI 并授权 root。需要管理器提供 `window.ksu.exec`；普通浏览器只能显示未连接。
3. 目标模块必须已启用且对应运行目录已存在。刷入、开机和 Action 都不会自动下载或替换 Keybox；只有用户在设置里显式开启「自动更新 Keybox」后，打开 WebUI 才会检查/更新当前主目标。

## v1.5.3 修复与调整

- 修复删除备份失败：WebUI 的文件名校验正则多转义了一个反斜杠，任何备份名都会被判为「备份目标或文件名无效」；同时修正后端 `delete-backup` 的参数取值（`shift` 后应取 `$1`/`$2`，原实现误取 `$2`/`$3`，会报「无效的备份目标」）。现在删除备份可以正常执行。
- 备份列表重排：恢复是每行右侧的主按钮；删除改为按钮上方的一行红色小字「删除备份」，点击后需要连续两次确认（两个独立弹层）才会删除，避免误触。
- 导入页的 Download 文件列表同样在「检查 / 安装」按钮上方提供红色小字「删除文件」，两次确认后只删除该 XML 文件；后端新增 `keyboxctl delete-local <path>`，仅允许删除 Download 目录中的普通 `.xml` 文件，拒绝符号链接、`..` 和越界路径。

## 单一主目标

- 自动检测只统计已启用模块或真实运行数据，残留目录不算。OMK 只认真正的引擎模块 ID（`oh_my_keymint`，CustomMyKeymint 同用此 ID）或带 `libs/*/libomk*.so` 的引擎包，以及标准 `/data/misc/keystore/omk/{keybox.xml,injector.toml,config.toml}`。`TS_bszip` 只是包名同步辅助（描述含 OhMyKeymint 且有 `ts_packager.real`），v1.3.0 起不再被当作 OMK 引擎；`doctor` 会提示它不是引擎。
- 自动顺序：OMK → Tricky Store → TEE SIM。设置页可手动选择；偏好保存在私有 `primary_engine`，引擎被移除后自动回退。
- 概览主卡、管理目标、安装目的地、备份列表、专属工具都只显示当前主目标。选择 OMK 时截图中不会出现 Tricky Store 目标或哈希；选择 Tricky Store 时不会出现 OMK 行或 scoop。
- 若主引擎已启用但运行目录未就绪，只显示该引擎的未就绪状态，不切换到其它引擎、不创建假目录。当前真机只有 TS_bszip 辅助，没有安装 Oh My KeyMint（官方或 CustomMyKeymint）或 Tricky Store，所以 v1.3.0 显示「未检测到已安装的 Keybox 引擎」、导入按钮禁用。v1.2.0 及之前曾误把 TS_bszip 当 OMK 并只读显示 bszip 内置备用 `/data/adb/modules/bszip/webroot/bin/keybox.xml`（不是生效文件、已吊销）。

## 设置页

### 界面风格 — MIUIX / Material 3（v1.5.0 新增，v1.5.1 适配暗色；v1.5.2 优化双主题视觉层级、卡片密度、导航和交互反馈，修正 MIUIX 概览胶囊与 Material 色卡）

- 设置页顶部新增「界面风格」卡片，提供 **MIUIX**（HyperOS 风格：浅色大圆角、白卡片、蓝色强调）与 **Material**（Material 3：蓝色调、胶囊按钮、填充式导航指示器）两套外观，点选后立即生效并在刷新/重开后保持。
- v1.5.2 修正：MIUIX 概览最上方的状态胶囊不再与 Material 共用蓝色，改为参考 SukiSU 的深绿面板（暗色 `#1d3328`）+ 浅绿状态小胶囊，右侧大号 **✓**；吊销/过期/无效时面板转红并显示 **✗**（两套主题共用 `app.js` 的 `heroStateIcon`，Material 只换图标不换面板）。设置页 Material 预览色卡同步改为实际渲染的底 `#ececf7` / 黑 `#252632` / 灰 `#686b79` / 蓝 `#4d618f`，选项提示由「紫色调」改为「蓝色调」。
- v1.5.1 两套风格均支持暗色：卡片下方新增「外观模式」三档 **跟随系统 / 浅色 / 深色**，默认跟随系统并监听 `prefers-color-scheme` 变化；选择存 `localStorage["kbx.ui.color"]`，不调用 root shell。`?color=light|dark|auto` 可强制预览指定明暗（测试/截图用）。
- 只改界面外观：选择写入 WebUI 的 `localStorage["kbx.ui.style"]`，不写 `/data`、不调用 root shell、不改 Keybox/引擎/备份。初始默认 MIUIX。
- 主题实现位于 `webroot/assets/theme.css`，颜色/圆角 token 参考 miuix-vue 0.1.1（Apache-2.0）与 MDUI 2.1.5（MIT）的公开设计变量，不引入 Vue 或其它运行时依赖。

### 在线获取 — Yurikey（v1.4.0 新增）

- 「获取」页新增第三方来源 **Yurikey**：从 `https://raw.githubusercontent.com/Yurii0307/yurikey/refs/heads/main/key` 下载单层标准 Base64 编码的 Keybox。下载通过 Root shell 手动触发，不在页面加载时自动进行。
- 后端命令 `keyboxctl download yurikey`：去掉空白后拒绝非 Base64 字符，单层解码后检查 `<Keybox`、SEC1 `EC PRIVATE KEY`（拒绝 PKCS#8）和至少 3 个真实 `<Certificate>` 条目；通过后才原子写入 `/data/adb/keybox-box/downloads/yurikey/keybox.xml`（0700 目录、0600 文件）。下载文本上限 2 MiB，解码后 XML 上限 1 MiB。
- 只写私有暂存，不自动安装；失败（下载、解码或结构检查）保留上一次暂存文件。界面仍需在审查弹层显式确认。
- 自动更新也接入了 Yurikey：本机暂存在 `staging-specter` 之后增加 `staging-yurikey`；在线候选在官方归档、Specter 之后增加 `download-yurikey`。来源令牌白名单同步加入这两个值。下载/校验失败或状态为 revoked/expired/unknown/pkcs8 时继续尝试下一个来源。

### 自动更新 Keybox — 默认关闭，所有主目标

- 开关和上次结果持久化在 `/data/adb/keybox-box/auto_update`、`auto_update.last`（0600）；`keyboxctl autoupdate status|on|off|record` 读写，`doctor` 显示开/关。
- 已开启时每次打开 WebUI 针对当前主目标检查一次；也可点「立即检查并更新」。当前 Keybox 有效 → 跳过；否则先在本机找有效候选：主目标备份（新→旧）、私有暂存 downloads/integrity-box → downloads/specter → downloads/yurikey、`/sdcard/Download` 最多 30 个 XML、OMK 内置备用；都没有 → 依次 Integrity Box 官方归档、Specter、Yurikey 下载最新候选。
- 只有 `Core.inspectKeyboxXml` 判定 valid、有私钥且为 SEC1 EC（Tricky Store 还要求 Certificate ≥3）才自动安装；revoked/expired/unknown/pkcs8 不自动安装。备份候选走 `restore`，其它走 `apply`，均先备份旧文件。目标目录未就绪只记 `staged` 并提示，不创建 OMK 目录、不改其它引擎。无引擎时不显示该卡片。
- 结果 token：`valid` / `installed-local` / `installed-online` / `staged` / `failed`；来源 token：`active` / `backup` / `staging-official` / `staging-specter` / `staging-yurikey` / `download-official` / `download-specter` / `download-yurikey` / `download-folder` / `bundled` / `none`。

### 更新哈希值 — 仅 Tricky Store

从手机上悲伤压缩包 bszip v.02.20 的 `hash` 功能提取语义：设置 `resetprop -n ro.boot.vbmeta.digest <value>`。本模块将其限制为：

- 只有当前主目标是 `tricky` 且官方 Tricky Store 模块启用时才显示、后端才允许保存；OMK 主目标下不显示，`hash set` 被拒绝，开机钩子跳过。
- 输入必须正好 64 位十六进制，统一转小写。只写 `boot_hash`（0600）到本模块私有状态，不创建 `Reset_BootHash` 模块。
- 不立即改属性、不自动重启；`service.sh` 在下一次开机调用 `keyboxctl hash boot-apply`。`hash reset` 移除设置。KernelSU 热安装后 `hotinstall.sh` 会立即再调用一次同样的 `boot-apply`，这样不重启的更新也不会丢失已保存哈希的效果。
- 只改 `ro.boot.vbmeta.digest`，不改其它 verified boot 属性。当前真机没有官方 Tricky Store，因此该卡完全隐藏，真机 `hash set` 返回 1，未写任何属性或文件。

### Scoop 管理 — 仅 Oh My KeyMint

- 管理 `scoop = [...]` 数组（标准 `/data/misc/keystore/omk/injector.toml`，TS_bszip 可重定位，例如手机上的 `/data/local/tmp/omk_injector.disabled`）；支持单行/多行、带引号与无引号纯文本行格式。只重写 scoop 块，其它行、注释、uid/gid/权限保持原样，并用同目录临时文件原子替换。包名限定 `[A-Za-z0-9._-]{1,255}`；重复添加无操作；移除不存在的包报错且不改文件。只有 OMK 是当前主目标且运行文件存在时才允许增删，文件缺失不创建。
- v1.2.0：Scoop 列表显示**真实图标 + 应用名 + 包名**，可按应用名或包名筛选；列表里的「隐藏系统应用」开关默认开启，可切换显示系统应用。“添加应用”打开可搜索的选择弹层（默认隐藏系统应用，弹层内也可切换），点一行即加入，已加入显示“已添加”并可连续添加；「刷新列表」强制重建目录。
- 应用目录由 `bin/keybox-apps.dex`（app_process + PackageManager）在 root 下本地生成，缓存到 `/data/adb/keybox-box/apps-cache.tsv` + `apps-cache.meta`（0600）。指纹为 `pm list packages --show-versioncode` 的 SHA-256，包/版本变化自动重建；真机实测首次 8.73 s、二次 0.39 s（540 个应用）。详见根目录 README 第 0 节与 `tools/applist/README.md`。
- v1.3.0：`scoop list` 改为一次 `sed` 输出（真机 1,736 ms → 226–277 ms，输出逐字节一致）；WebUI 会话内复用已解析的应用目录缓存，返回设置页不再重拉 1.5 MB。导入页本地 XML 按状态排序，`valid` 置顶，其余保持扫描顺序。
- 真机 scoop 当前为 `state|ready`（重定位 `/data/local/tmp/omk_injector.disabled`，540 个包：356 系统 / 184 用户）；只读验证了列表、筛选、开关、缓存，未在真机执行 scoop 增删。

## 状态、安装与备份

- 首次运行种入原版 v54 `toolkit/status.json` 离线快照（1,875 条），界面明确标“内置快照，非实时”；在线刷新失败保留旧文件。v1.3.0 真机 curl 可直连 Google 状态端点，但在线刷新结果未在本轮点按验证。不要把离线快照当成实时状态。
- “有效”=证书可解析、未过期、序列号不在当前缓存列表；不保证 Play Integrity 或签名链被平台接受。已吊销/过期/状态未知/格式问题/无 PrivateKey 按风险阻止或要求显式确认。
- Keybox 安装：校验 → 私有备份 → 同目录临时文件 → 原子替换 → 回读；失败回滚。只允许当前主目标且实际目录存在，末位 refresh=1 时默认停止 GMS/Play 商店，可在弹层取消。
- 备份在 `/data/adb/keybox-box/backups/<目标>/`，0600；恢复也先备份当前文件，可反向恢复。备份列表中恢复是主按钮，删除是按钮上方的一行红色小字，需连续两次确认，且仅允许管理当前主目标备份。只显示主引擎备份，隐藏引擎备份不显示也不可恢复。
- 预览将 `PrivateKey` 文本替换为 `[已隐藏：私钥内容]`。日志不含 XML 或完整哈希。不要公开真实 Keybox。

## 不上传、不自动做的内容

不改系统属性（只有用户显式保存 Tricky 哈希后由开机钩子 `service.sh` 或热安装钩子 `hotinstall.sh` 设置该一个属性）、不处理 PIF/Zygisk/应用目标列表、默认不删除 `key_db`/`persistent_keys`、不执行完整 Integrity Box Action。Action 只读打印诊断。不会在刷入/开机/Action 时自动下载或替换 Keybox；唯一自动写入路径是用户显式开启「自动更新 Keybox」后打开 WebUI 触发的当前主目标检查（先本地有效、再在线最新，替换前备份）。

卸载删除 `imports/`、`downloads/`、临时目录、`boot_hash`、`primary_engine`、`auto_update`、`auto_update.last`、scoop 临时文件、`apps-cache.tsv`、`apps-cache.meta`；保留备份、状态快照和当前 Keybox。不会卸载其它模块或删除其运行文件。已保存的哈希不立即应用，重启后由内核值重置。

完整说明、架构、命令与真机验证边界见项目根目录 `README.md`。来源、原文件哈希及 bszip 行为参考见 `NOTICE.md`。
