# Keybox Box v1.5.2 — 独立 Keybox 管理器

从 Integrity Box v54 拆出的非官方衍生版（GPL-3.0-or-later）。模块 ID 是 `keybox-box`，状态目录是 `/data/adb/keybox-box`；不依赖 `integrity-box` 或 `/data/adb/Box-Brain`。原版两个 ZIP 均未被修改。

**当前版本：** `v1.5.2`（MIUIX / Material 双主题、内嵌 Tricky Addon 仓库与备份删除功能）。  
**最新修订包：** `keybox-box-v1.5.2-hotfix-ui-patch-v2.zip`（本次 UI 修订包；真机视觉与仓库下载流程仍需实际验证）。  
**基线：** Integrity Box v54（`versionCode=54000`）。历史 v1.2.0 真机验证记录保留在下文。

![手机真机：OMK-only 概览](tests/artifacts/real-device-overview.png)

## 0. v1.2.0 新增：Scoop 应用列表、系统应用开关与缓存

- 设置页 Scoop 卡片从“包名 chips + 手输包名”改成应用列表：每行显示真实图标、应用名、包名和移除按钮；筛选框按**应用名或包名**即时过滤。列表右下角的「隐藏系统应用」开关默认开启（青色高亮、眼睛带斜线图标），系统应用（`ApplicationInfo.FLAG_SYSTEM`，如 GMS、Play 商店、系统界面）默认不显示；点一下显示系统应用，再点恢复隐藏。
- 「添加应用」打开可搜索的底部弹层：列出本机已安装应用（图标 + 名称 + 包名），默认同样隐藏系统应用，弹层里也有「隐藏系统应用」开关。搜索按应用名或包名匹配（不区分大小写）；点一行直接 `scoop add`，弹层保持打开可连续添加；已加入的显示“已添加”并禁用；右上「刷新列表」强制重建应用目录。
- 应用目录由模块自带 `module/bin/keybox-apps.dex`（源码与重建方法见 `tools/applist/`）在 root 下用 `app_process` 运行：`PackageManager.getInstalledApplications` 取包名、`getApplicationLabel` 取名称、`getApplicationIcon` 渲染 96×96 WebP 图标，并输出 `FLAG_SYSTEM` 标志。纯本地，不联网。
- 缓存：`/data/adb/keybox-box/apps-cache.tsv`（助手原始行）与 `apps-cache.meta`（`format=2`、`generated`、`fingerprint`），均 `0600`。指纹为 `pm list packages --show-versioncode` 输出排序后的 SHA-256；包集合或版本号变化会自动重建，`apps refresh` 强制重建，旧格式缓存自动失效。打开设置页/弹层先用缓存，同一次 WebUI 会话内还复用内存目录。真机实测首次生成 8.73 s，第二次 `apps list` 0.39 s；540 个应用（356 系统 / 184 用户）、1.53 MB、0 缺失图标。

v1.1.0 的核心变化是 **单一主引擎视图**：手机检测到已启用的 Oh My KeyMint（模块 ID `TS_bszip`，module.prop 描述为 OhMyKeymint，并带 `ts_packager.real`），所以顶部主卡、管理目标和安装/备份范围只显示 OMK；不再出现 Tricky Store 或 TEE SIM 的目标行。

## 1. 为什么之前显示不对，以及现在如何识别

原版和 v1.0.x 有几个问题，均在真机日志/文件系统核对后修复：

- **退出码 44 被归一成 1**：SukiSU Nova 的 `window.ksu.exec` 会把任何非零退出码都变成 1。v1.0.0 把 44 当“文件不存在”哨兵，导致缺失的 Keybox 被误报为“读取失败”。v1.0.1 起改成退出码 0 的 `[ -f ]` + `printf 1/0` 探测，存在时才 `cat`。
- **顶部大字只统计 Tricky Store**：v1.0.1 曾把它改成“Tricky Store 未安装 Keybox”并列出全部三个目标。v1.1.0 改为真正按实际主引擎决定整页内容。
- **OMK 内置备用不是生效文件**：真机 `/data/adb/modules/oh_my_keymint`、`/data/misc/keystore/omk`、`injector.toml` 均不存在；实际存在的是 bszip 自带 `/data/adb/modules/bszip/webroot/bin/keybox.xml`（16,989 字节），README 的旧逻辑已正确将它标为“备用·已吊销 / 不是生效文件”。本模块不会为了显示“已安装”而创建假的 `/data/misc/keystore/omk`。
- **在线吊销列表被网络阻断**：真机 `curl` 到 `android.googleapis.com:443` 超时。首次运行会种入原版 v54 自带的 `toolkit/status.json`（191,852 字节、1,875 条）作为离线快照，页面明确写“内置吊销列表快照 / 非实时”；在线刷新失败保留旧文件和 `bundled` 来源标记。

### 已启用引擎的判定

`keyboxctl engines` 只统计**已启用模块或真实运行数据**，仅残留数据目录不算：

- **OMK**：已启用的 `oh_my_keymint` 类模块，或标题描述含 `OhMyKeymint` 且带 `bin/ts_packager(.real)` 的模块（手机上的 `TS_bszip` 属于此类）；或已有 `/data/misc/keystore/omk/{keybox.xml,injector.toml,config.toml}`。
- **Tricky Store**：已启用的 `tricky_store` / `TrickyStore` / `tricky_store_oos` / `tricky-store` 模块，或已有 `/data/adb/tricky_store/keybox.xml`。手机仅有遗留 `target.txt`，所以不被算作已安装。
- **TEE SIM**：已启用的 `teesim`，或已有 `/data/adb/teesim/{keybox.xml,config.json}`。
- 带 `disable` 或缺少 `module.prop` 的模块被忽略。真机当前输出只有 `omk|module:TS_bszip`。

### 主目标选择与隔离

- 未保存偏好时自动顺序：**OMK → Tricky Store → TEE SIM**。
- 设置页可保存 `primary_engine` 偏好；只有该引擎仍已安装才生效，移除后自动回退。
- 当前主目标决定：顶部主卡、概览“管理目标”、导入/下载审查的目的地、可恢复备份列表、专属工具。未选中的引擎及其备份不渲染。
- 如果主引擎已安装但运行目录未就绪，界面会显示该引擎的主卡/未就绪行，不会切换到其它引擎“凑可用”。手机当前正是：OMK 为主、只读显示 bszip 备用且标“已吊销”。

真机实际设置页（OMK-only；无 Tricky Store 目标，无哈希入口；scoop 因运行文件缺失只读提示）：

![手机真机：OMK-only 设置页](tests/artifacts/real-device-settings-omk.png)

## 2. 设置页

设置是第五个底部标签。专属工具跟随主目标：**哈希值只在 Tricky Store 主目标下出现，scoop 只在 Oh My KeyMint 主目标下出现**。两者不会同时显示；切换主目标后另一项从 DOM 移除。

### 2.1 主目标

- “自动选择”使用 OMK 优先。
- 同时安装多个引擎时，设置页会列出这些已启用引擎供明确选择；单个引擎时只有“自动选择 + 该引擎”。主界面仍只显示选中一个。
- 保存通过后端 `settings primary <tricky|omk|teesim|auto>`，偏好文件 `primary_engine` 权限 `0600`；未安装的引擎会被后端拒绝。

### 2.2 更新哈希值（从悲伤压缩包的 `hash` 功能提取，Tricky Store 独占）

手机上 bszip 的 `tools.sh` 中 `cmd_hash` 的行为是：只在 `/data/adb/modules/tricky_store` 存在时，把传入值写成 `resetprop -n ro.boot.vbmeta.digest <value>` 的持久化模块。本模块保留同样的属性语义，但做了更严格的集成：

- 输入必须是 **64 位十六进制 SHA-256**，统一转小写；不合格不调用后端。
- 保存到本模块私有 `/data/adb/keybox-box/boot_hash`，不创建独立 `Reset_BootHash` 模块，因此切换引擎/卸载后不会留下另一个模块继续生效。
- **不立即改属性，不自动重启**。由本模块新增的 `service.sh` 在下次开机调用 `keyboxctl hash boot-apply`。
- 应用条件双重门控：① 当前主目标是 `tricky`；② 官方 Tricky Store 模块实际已启用。OMK 为主时 `hash set` 后端直接拒绝，开机钩子跳过。
- `hash reset` 移除设置，下次开机不再覆盖；如果本开机已应用过，属性需重启后才恢复内核值。
- 只写 `ro.boot.vbmeta.digest`，不改 `ro.boot.vbmeta.device_state`、`verifiedbootstate` 等其它属性。`resetprop` 通过 `/data/adb/ksu/bin/resetprop`、Magisk 或 PATH 查找，不依赖 bszip。

**手机当前没有官方 Tricky Store 模块，所以设置页完全不显示哈希项；真机调用 `hash set` 返回退出码 1，`boot_hash` 与 `Reset_BootHash` 都没有被创建。** 哈希功能由后端测试（真实伪造 resetprop 调用记录）与界面模拟桥覆盖，未在真机实际改属性。

### 2.3 Scoop 管理（Oh My KeyMint 独占）

- 管理的是 OMK injector 文件里的 `scoop = [...]` 字符串数组：标准路径 `/data/misc/keystore/omk/injector.toml`，TS_bszip 可把 injector 重定位（手机当前是 `/data/local/tmp/omk_injector.disabled`）。支持单行与多行、带引号 TOML 与无引号纯文本行两种原格式解析。
- 只接受 `[A-Za-z0-9._-]{1,255}` 的包名；重复添加不产生重复项；移除不存在的包会失败且不改文件。
- 只重写 `scoop` 赋值块，其它 TOML 行、注释和赋值保持原样；替换后保留原文件 uid/gid/权限（真机通常是 keystore 的 `0600`），采用同目录临时文件后原子 `mv`。
- 只有当前主目标为 OMK 且已存在 injector 文件才允许增删；文件缺失时 `scoop list` 返回 `missing`，前端只读警告，不创建假文件。
- UI 是带图标 + 应用名 + 包名的应用列表，不再手输包名。列表的「隐藏系统应用」开关默认开启，系统应用（FLAG_SYSTEM）默认不显示；点开关可显示/隐藏。点“添加应用”弹出可搜索弹层（默认隐藏系统应用，也可切换），点应用行即加入当前 scoop；“已添加”行禁用，弹层可连续添加。应用名/图标来自本机应用目录缓存（见第 0 节）。
- 手机当前真实状态：`scoop list` 为 `state|ready`，540 个包（356 系统 / 184 用户；TS_bszip 配置里默认包含全部包）。真机已只读验证了列表、搜索、隐藏系统应用开关与缓存读取；没有在真机上执行 scoop 增删/改写用户的 injector，增删与格式保持由后端测试和模拟界面测试验证。

## 3. 其余功能

| 页面 | 能力 |
| --- | --- |
| 概览 | 只显示主引擎主卡和目标行；解析证书、状态、到期与内置备用；刷新吊销列表；未连接 Root 时只读提示 |
| 导入 | 任意目录 XML 或扫描 `/sdcard/Download`（前 30 个）；元数据、序列号、到期、私钥类型；脱敏预览；审查后仅能安装到当前主目标 |
| 获取 | 原版 Integrity Box 官方归档、Specter、Yurikey；Tricky Addon 仓库在 WebUI 内嵌显示，下载地址经来源校验后传回 WebUI 并进入私有暂存；不自动安装 |
| 备份 | 只显示主目标备份；覆盖/恢复前先备份，恢复也先备份当前文件，可反向恢复 |
| 设置 | 主目标选择；Tricky Store 专属哈希；OMK 专属 scoop 应用列表、搜索选择弹层与「隐藏系统应用」开关 |
| Action 按钮 | 只读 `doctor` 诊断；刷入、开机、Action 都不会自动替换 Keybox |

状态语义：**有效**只表示证书链能解析、未过期，且序列号未命中当前缓存状态列表（首次是 v54 内置快照，不是实时）；**已吊销**是命中列表任一序列号；**已过期**取最早 `notAfter`；**未知**是缺列表/部分证书无法解析；**无效**是 XML/证书/私钥结构不合格。PKCS#8、未知私钥、Tricky Store 下真实证书条目 <3 会警告；缺 `PrivateKey` 或坏 XML 阻止安装。“有效”不保证 Play Integrity。

## 4. 安装与升级

1. 刷入 `dist/keybox-box-v1.2.0.zip`，按 Root 管理器要求重启。v1.0.0/v1.0.1/v1.1.0 可直接覆盖，无需卸载。
2. 从 Root 管理器打开 WebUI 并授予 root；需要 `window.ksu.exec`。普通浏览器会显示未连接，不会假装成功。
3. 三目标真实路径：Tricky Store `/data/adb/tricky_store/keybox.xml`；OMK `/data/misc/keystore/omk/keybox.xml`；TEE SIM `/data/adb/teesim/keybox.xml`。目标目录必须实际存在才可写，后端不会自动创建。
4. 需要在线吊销列表时在概览点击“更新列表”。手机当前网络直连 Google 超时，仍使用内置快照且界面有非实时标记。

模拟界面预览：[390px Tricky-only 概览](tests/artifacts/overview-mobile.png)、[安装审查弹层](tests/artifacts/review-valid-mobile.png)、[导入](tests/artifacts/import-mobile.png)、[获取](tests/artifacts/online-mobile.png)、[备份](tests/artifacts/backups-mobile.png)、[960px 桌面](tests/artifacts/overview-desktop.png)、[Scoop 应用列表（隐藏系统应用开启）](tests/artifacts/settings-omk-apps-mobile.png)、[添加应用搜索弹层](tests/artifacts/scoop-picker-mobile.png)。真机截图：[OMK-only 概览](tests/artifacts/real-device-overview.png)、[v1.1.0 设置](tests/artifacts/real-device-settings-omk.png)、[v1.2.0 Scoop 应用列表](tests/artifacts/real-device-scoop-apps.png)。

## 5. 状态、备份和卸载

```text
/data/adb/keybox-box/                   0700 root:root
├── status.json                         0600  当前吊销列表（首次为内置 v54 快照）
├── status.source                       bundled 或 online
├── keybox.log                          操作日志；目标/备份名/哈希前缀，不含 XML 或完整哈希
├── primary_engine                      可选；明确保存的主目标，0600
├── boot_hash                           可选；仅 Tricky 主目标且官方模块启用时可写，0600
├── apps-cache.tsv                      0600  已安装应用目录（pkg/名称/WebP图标/system 标志）
├── apps-cache.meta                     0600  format/generated/fingerprint 缓存元数据
├── backups/<tricky|omk|teesim>/YYYYMMDD-HHMMSS.xml   0600
├── imports/                            文件选择器暂存，用后删除
└── downloads/integrity-box/keybox.xml, downloads/specter/keybox.xml
```

- 活动 Keybox 写入为同目录临时文件 → `cmp` → `mv` → 回读；覆盖前先私有备份，备份失败不写目标；失败尝试回滚。
- 恢复目标固定为当前主目标；隐藏引擎的旧备份不会显示或恢复。恢复前又备份当前文件，因此恢复可逆。备份列表支持逐份删除，删除前二次确认，后端再次校验目标与文件名，不能删除其它引擎的备份。
- `uninstall.sh` 删除 `imports/`、`downloads/`、临时目录、`boot_hash`、`primary_engine`、scoop 临时文件、`apps-cache.tsv`、`apps-cache.meta`；保留备份、当前 Keybox 和状态快照。它不会卸载其它模块或删除其运行文件；已应用的本次开机属性随重启由内核值重置。
- 在线刷新状态只从 `https://android.googleapis.com/attestation/status`；大小 ≤8 MiB、JSON 形状检查通过才替换，失败保留旧文件。

## 6. 在线来源

- Integrity Box 上游归档：十层 Base64 → hex → ROT13；`<Keybox`、SEC1 EC、至少 3 个真实 `<Certificate>`（不把 `<CertificateChain>` 算进去）才进暂存。需 `xxd`/BusyBox。
- Specter：第三方目录选择与混淆 Base64 解码；只进暂存，不自动复制目标。
- Tricky Addon：在 WebUI 内嵌显示仓库页面；通过 iframe postMessage 握手接收下载请求，只接受 HTTPS 且来源为指定仓库域名的地址。点击下载后关闭内嵌页，由 WebUI 下载到私有暂存区并进入原有审查流程，不跳转系统浏览器，也不自动安装。
- 下载不会自动安装；只有确认弹层安装/恢复才写入当前主目标。不临时改 DNS，不关闭 TLS 校验。当前未验证真实在线下载端点。

## 7. 源码与命令

```text
keybox-standalone/
├── README.md
├── tools/build_zip.py
├── tools/applist/{README.md, src/keybox/apps/AppList.java, stubs/...}
├── dist/keybox-box-v1.2.0.zip + SHA256SUMS.txt
├── module/
│   ├── module.prop  customize.sh  action.sh  service.sh  uninstall.sh
│   ├── bin/keyboxctl  bin/keybox-apps.dex
│   ├── defaults/status.json              # 原版 v54 快照，原样
│   ├── META-INF/...  LICENSE  NOTICE.md  README.md
│   └── webroot/index.html + assets/{app.js,app.css,keybox-core.js,bridge.js,favicon.svg}
└── tests/{shell.test.sh,core.test.cjs,browser.test.html,ui.test.cjs,artifacts/}
```

后端命令（`apply/restore` 是高级入口，绕过界面证书检查；普通使用不要手调）：

```sh
sh /data/adb/modules/keybox-box/bin/keyboxctl engines
sh /data/adb/modules/keybox-box/bin/keyboxctl doctor
sh /data/adb/modules/keybox-box/bin/keyboxctl status ensure
sh /data/adb/modules/keybox-box/bin/keyboxctl status refresh
sh /data/adb/modules/keybox-box/bin/keyboxctl settings primary tricky|omk|teesim|auto
sh /data/adb/modules/keybox-box/bin/keyboxctl hash status
sh /data/adb/modules/keybox-box/bin/keyboxctl hash set <64位十六进制>
sh /data/adb/modules/keybox-box/bin/keyboxctl hash reset
sh /data/adb/modules/keybox-box/bin/keyboxctl scoop list
sh /data/adb/modules/keybox-box/bin/keyboxctl scoop add com.example.app
sh /data/adb/modules/keybox-box/bin/keyboxctl scoop remove com.example.app
sh /data/adb/modules/keybox-box/bin/keyboxctl apps list
sh /data/adb/modules/keybox-box/bin/keyboxctl apps refresh
sh /data/adb/modules/keybox-box/bin/keyboxctl scan
sh /data/adb/modules/keybox-box/bin/keyboxctl list-backups
sh /data/adb/modules/keybox-box/bin/keyboxctl apply tricky /path/to/keybox.xml 1
sh /data/adb/modules/keybox-box/bin/keyboxctl restore tricky 20261219-221500.xml 1
```

`hash boot-apply` 由 `service.sh` 开机调用，不建议手动执行。`apply/restore` 末位 1 表示成功后停止 GMS/GMS unstable/Play 商店，0 不停止。

来源、原文件 SHA-256、原版 v54 `toolkit/status.json` 快照哈希、修改/移除清单见 [module/NOTICE.md](module/NOTICE.md)。主要来源：[MeowDump/Integrity-Box](https://github.com/MeowDump/Integrity-Box)、[5ec1cff/TrickyStore](https://github.com/5ec1cff/TrickyStore)。哈希行为参考用户手机已安装的悲伤压缩包 bszip v.02.20 `webroot/bin/tools.sh` 的 `cmd_hash`，未复制其模块或 Keybox 内容。

## 7.1 v1.5.2 UI 修订

- MIUIX 与 Material 主题继续独立切换，并支持跟随系统/浅色/深色外观模式。MIUIX 有效状态胶囊按明暗模式分别配色：浅色使用浅薄荷绿底色，深色保留深绿色底色；失效、吊销、过期状态使用红色系。Material 主题不受 MIUIX 配色覆盖影响。
- Tricky Addon Keybox Repository 改为 WebUI 内嵌页面。WebUI 与仓库通过限定来源的 iframe postMessage 握手通信；下载请求仅接受仓库同源 HTTPS 地址，点击下载后关闭内嵌页面并回到 WebUI，由 WebUI 下载到私有暂存区，再进入原有校验与审查流程。
- 备份列表增加单份删除操作。删除前显示二次确认，后端限定当前主目标并校验备份文件名；不提供批量删除，也不触碰其它引擎的备份。
- 本次修订仅涉及 WebUI 样式、仓库嵌入交互及备份删除入口/说明；不改变 Keybox 证书检查、引擎选择、自动更新来源策略或安装/恢复流程。

## 8. 验证记录

最终本地回归（2026-12-20，Windows / Node 24 / Edge headless / OpenSSL 3.5 / Git Bash）：

| 检查 | 结果 | 覆盖 |
| --- | --- | --- |
| JS `node --check`、Shell `sh -n` | 通过 | app.js/bridge/core；keyboxctl/action/service/customize/uninstall |
| `tests/shell.test.sh` | **140 passed, 0 failed** | 原有 Keybox 安装/回滚/解码/状态、引擎/主目标、Tricky 哈希、scoop；新增第 11 节应用目录缓存 20 项（首次生成、0600 缓存、命中不调助手、版本变化失效、强制刷新、旧格式重建、缺 dex 报错并保留旧缓存） |
| `node tests/core.test.cjs` | **28 passed, 0 failed** | 7 Node DER/序列号/状态解析 + 21 Edge DOM X.509、到期、吊销、无效、脱敏、PKCS#8/missing key |
| `node tests/ui.test.cjs` | **158 passed, 0 failed** | 既有全部场景 + scoop 应用列表（图标/名称/包名）、隐藏系统应用开关（列表与弹层）、搜索/添加/已添加/移除/刷新、弹层关闭；390px/960px 无横向溢出并更新截图 |

### 真机 ADB 验证（Redmi K70 / Android 17 / SukiSU Nova v3.0.0-r1）

- 电源/系统未重启。v1.2.0 增量：先将原模块目录备份到 `/data/local/tmp/keybox-box-module-backup`（v1.1.0），再通过 ADB 推送改动文件 `module.prop`、`bin/keyboxctl`、`bin/keybox-apps.dex`、`webroot/assets/app.js`、`webroot/assets/app.css`、`uninstall.sh`、`customize.sh`。逐文件本地/设备 SHA-256 一致；`module.prop` 为 v1.2.0/12000。
- 真机运行 `keyboxctl apps list`（真实模块路径、真实状态目录）：首次（`cached|0`）生成 540 个应用，356 个系统 / 184 个用户，0 缺失图标，`apps-cache.tsv` 1,529,246 字节、`apps-cache.meta` 107 字节，均 0600；首次 8.73 s，第二次 `cached|1` 0.39 s。AppList 输出 5 列（pkg / label / WebP 图标 / system 标志）。
- 真机把 WebUI 重开加载 v1.2.0 后：设置页 Scoop 卡显示「当前应用（540）」、筛选框、「隐藏系统应用」开关（默认高亮开启）、「添加应用」按钮；列表行显示真实图标 + 应用名 + 包名。默认隐藏系统应用后为 `显示 184 / 540`（用户应用：Grok、NectarLink、MT管理器、RoseLink、小米文档阅读器（WPS定制）、一个木函…）；输入 `b` 筛选后为 `显示 49 / 540`。见 [真机 Scoop 应用列表](tests/artifacts/real-device-scoop-apps.png)。
- 真机 scoop 状态与 v1.1.0 记录不同：`scoop list` 返回 `path|/data/local/tmp/omk_injector.disabled`、`state|ready`，共 540 个 `pkg|` 行（TS_bszip 的配置里包含全部包，含系统应用）。我们只读检查，没有在真机执行 scoop 增删（避免改写用户的 injector）；增删/格式/权限由后端测试与模拟界面验证。
- `keyboxctl engines` 真机输出仍为 `omk|module:TS_bszip`；`doctor` 仍报告 Tricky 未安装、OMK 运行目录未就绪、bszip 内置备用 16,989 字节非生效、内置吊销快照。
- 真机 v1.1.0 时的记录：[真机概览](tests/artifacts/real-device-overview.png)、[真机设置](tests/artifacts/real-device-settings-omk.png)；`hash set <64hex>` 退出 1（只有官方 Tricky Store 可设置）；`boot_hash`、`primary_engine`、`/data/adb/modules/Reset_BootHash` 均 **ABSENT**；三个真实目标 Keybox 未被测试写入。
- 早先 v1.0.1 的真机隔离写入验证仍有效：在 `/data/local/tmp/kbx-device-test` 用手机现有 XML 两次 `apply`、`list-backups`、`restore`，`cmp` 与 SHA-256 匹配，备份权限 `0600`；临时目录已删除。该验证证明 Android toybox 下后端读写链可用，不代表 attestation 引擎接受 Keybox。

### 尚未验证 / 不保证

- 真机没有官方 Tricky Store 模块，所以哈希属性从未在手机实际写入或重启验证；仅验证了拒绝门控，并用测试用模块目录 + 假 `resetprop` 记录验证会传 `-n ro.boot.vbmeta.digest <hash>`。真实 KSU `resetprop` 对 `ro.boot.vbmeta.digest` 的效果需安装 Tricky Store 后实测。
- 真机上的“添加应用”弹层与 scoop 增删没有实际操作（避免改用户真实 injector）；弹层/搜索/开关/增删行为由模拟 ksu.exec 的 UI 测试（158 项）和后端临时文件测试验证；真机只读验证了列表、筛选、隐藏系统应用开关与目录缓存读取。应用的 `FLAG_SYSTEM` 分类来自真机 PackageManager（356 系统 / 184 用户）。
- 最终 ZIP 尚未在真机通过刷入并重启验证；当前手机通过 ADB 更新已安装文件后完整加载。`service.sh` 在真实开机时由管理器调用的行为、`refresh=1` 的 GMS force-stop、卸载脚本和重启后状态未真机验证。
- 没下载真实在线 Integrity Box/Specter Keybox 载荷；只用合成载荷验证解码。真实 Google 状态端点在本机网络超时，内置 v54 快照非实时且可能过时。
- 真机只有 bszip 内置备用且快照判定已吊销；没有证据表明 OH MY KEYMINT 已加载该备用。没有验证任何真实 Keybox 的 Play Integrity 或新 Keybox 是否被 attestation 引擎接受。

遇到异常先看 `/data/adb/keybox-box/keybox.log`、Root 管理器模块日志和实际目标文件；不要先清备份或反复覆盖。保留现场、具体退出码和错误文本再定位。
