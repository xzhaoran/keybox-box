# Keybox Box v1.2.0

从 Integrity Box v54 单独提取并扩展的 Keybox 管理器。模块 ID `keybox-box`，状态目录 `/data/adb/keybox-box`，不读写 `/data/adb/Box-Brain`。

> 非官方衍生版，GPL-3.0-or-later。来源、原文件 SHA-256 与修改清单见 `NOTICE.md`。

## 安装与升级

1. 在 KernelSU 等 Root 管理器刷入 `keybox-box-v1.2.0.zip`，按其要求重启。v1.0.0/v1.0.1/v1.1.0 可直接覆盖，无需卸载。
2. 从 Root 管理器打开 WebUI 并授权 root。需要管理器提供 `window.ksu.exec`；普通浏览器只能显示未连接。
3. 目标模块必须已启用且对应运行目录已存在。刷入、开机和 Action 都不会自动下载或替换 Keybox。

## 单一主目标

- 自动检测只统计已启用模块或真实运行数据，残留目录不算。真机 `TS_bszip`（module.prop 描述含 OhMyKeymint、带 `ts_packager.real`）会被识别为 OMK。
- 自动顺序：OMK → Tricky Store → TEE SIM。设置页可手动选择；偏好保存在私有 `primary_engine`，引擎被移除后自动回退。
- 概览主卡、管理目标、安装目的地、备份列表、专属工具都只显示当前主目标。选择 OMK 时截图中不会出现 Tricky Store 目标或哈希；选择 Tricky Store 时不会出现 OMK 行或 scoop。
- 若主引擎已启用但运行目录未就绪，只显示该引擎的未就绪状态，不切换到其它引擎、不创建假目录。当前真机 `TS_bszip` 已启用，所以 OMK 是唯一主目标；实际运行 `/data/misc/keystore/omk` 缺失时仅只读显示 bszip 内置备用 `/data/adb/modules/bszip/webroot/bin/keybox.xml`，并标“备用·已吊销 / 不是生效文件”。

## 设置页

### 更新哈希值 — 仅 Tricky Store

从手机上悲伤压缩包 bszip v.02.20 的 `hash` 功能提取语义：设置 `resetprop -n ro.boot.vbmeta.digest <value>`。本模块将其限制为：

- 只有当前主目标是 `tricky` 且官方 Tricky Store 模块启用时才显示、后端才允许保存；OMK 主目标下不显示，`hash set` 被拒绝，开机钩子跳过。
- 输入必须正好 64 位十六进制，统一转小写。只写 `boot_hash`（0600）到本模块私有状态，不创建 `Reset_BootHash` 模块。
- 不立即改属性、不自动重启；`service.sh` 在下一次开机调用 `keyboxctl hash boot-apply`。`hash reset` 移除设置。
- 只改 `ro.boot.vbmeta.digest`，不改其它 verified boot 属性。当前真机没有官方 Tricky Store，因此该卡完全隐藏，真机 `hash set` 返回 1，未写任何属性或文件。

### Scoop 管理 — 仅 Oh My KeyMint

- 管理 `scoop = [...]` 数组（标准 `/data/misc/keystore/omk/injector.toml`，TS_bszip 可重定位，例如手机上的 `/data/local/tmp/omk_injector.disabled`）；支持单行/多行、带引号与无引号纯文本行格式。只重写 scoop 块，其它行、注释、uid/gid/权限保持原样，并用同目录临时文件原子替换。包名限定 `[A-Za-z0-9._-]{1,255}`；重复添加无操作；移除不存在的包报错且不改文件。只有 OMK 是当前主目标且运行文件存在时才允许增删，文件缺失不创建。
- v1.2.0：Scoop 列表显示**真实图标 + 应用名 + 包名**，可按应用名或包名筛选；列表里的「隐藏系统应用」开关默认开启，可切换显示系统应用。“添加应用”打开可搜索的选择弹层（默认隐藏系统应用，弹层内也可切换），点一行即加入，已加入显示“已添加”并可连续添加；「刷新列表」强制重建目录。
- 应用目录由 `bin/keybox-apps.dex`（app_process + PackageManager）在 root 下本地生成，缓存到 `/data/adb/keybox-box/apps-cache.tsv` + `apps-cache.meta`（0600）。指纹为 `pm list packages --show-versioncode` 的 SHA-256，包/版本变化自动重建；真机实测首次 8.73 s、二次 0.39 s（540 个应用）。详见根目录 README 第 0 节与 `tools/applist/README.md`。
- 真机 scoop 当前为 `state|ready`（重定位 `/data/local/tmp/omk_injector.disabled`，540 个包：356 系统 / 184 用户）；只读验证了列表、筛选、开关、缓存，未在真机执行 scoop 增删。

## 状态、安装与备份

- 首次运行种入原版 v54 `toolkit/status.json` 离线快照（1,875 条），界面明确标“内置快照，非实时”；在线刷新失败保留旧文件。当前手机直连 Google 超时。不要把离线快照当成实时状态。
- “有效”=证书可解析、未过期、序列号不在当前缓存列表；不保证 Play Integrity 或签名链被平台接受。已吊销/过期/状态未知/格式问题/无 PrivateKey 按风险阻止或要求显式确认。
- Keybox 安装：校验 → 私有备份 → 同目录临时文件 → 原子替换 → 回读；失败回滚。只允许当前主目标且实际目录存在，末位 refresh=1 时默认停止 GMS/Play 商店，可在弹层取消。
- 备份在 `/data/adb/keybox-box/backups/<目标>/`，0600；恢复也先备份当前文件，可反向恢复。只显示主引擎备份，隐藏引擎备份不显示也不可恢复。
- 预览将 `PrivateKey` 文本替换为 `[已隐藏：私钥内容]`。日志不含 XML 或完整哈希。不要公开真实 Keybox。

## 不上传、不自动做的内容

不改系统属性（只有用户显式保存 Tricky 哈希后由开机钩子设置该一个属性）、不处理 PIF/Zygisk/应用目标列表、不自动更新、默认不删除 `key_db`/`persistent_keys`、不执行完整 Integrity Box Action。Action 只读打印诊断。

卸载删除 `imports/`、`downloads/`、临时目录、`boot_hash`、`primary_engine`、scoop 临时文件、`apps-cache.tsv`、`apps-cache.meta`；保留备份、状态快照和当前 Keybox。不会卸载其它模块或删除其运行文件。已保存的哈希不立即应用，重启后由内核值重置。

完整说明、架构、命令与真机验证边界见项目根目录 `README.md`。来源、原文件哈希及 bszip 行为参考见 `NOTICE.md`。
