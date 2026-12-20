# 来源、修改与许可证

Keybox Box 是从 [MeowDump/Integrity-Box](https://github.com/MeowDump/Integrity-Box) v54 中拆出的非官方独立衍生版，不是上游官方发行包。上游作者及原版权归 MeowDump 所有；独立提取部分按同一许可证发布。

本模块及源代码采用 **GPL-3.0-or-later**。完整许可证见同目录的 `LICENSE`（取自 `Integrity-Box-main.zip`，GPLv3，35,149 字节）。上游的版权与 GPL 声明保留在 `NOTICE.md` 和源文件 SPDX 头中。

`download yurikey` 只引用第三方仓库 [Yurii0307/yurikey](https://github.com/Yurii0307/yurikey) 的远程 `main/key` 地址；本仓库未复制其代码或 Keybox 内容，载荷仅在用户操作时下载到设备私有暂存区。

v1.5.0 的 `webroot/assets/theme.css` 为原创 CSS，其中的配色与圆角取值参考了 [YuKongA/miuix-vue](https://github.com/YuKongA/miuix-vue) 0.1.1（Apache-2.0）的 `--m-*` 设计 token 和 [zdhxiong/mdui](https://github.com/zdhxiong/mdui) 2.1.5（MIT）的 Material 3 light color roles。未随包分发这两个项目的 JS、完整 CSS 或字体；不包含任何运行时依赖。

## 核对过的输入包

| 文件 | SHA-256 | 用途 |
| --- | --- | --- |
| `v54-Integrity-Box-18-12-2026.zip` | `a142ddaaab605ee4d395319661d089cf04f863dc93983350a385c45c179d728` | 实际发行版行为基准、安装框架与原始脚本 |
| `Integrity-Box-main.zip` | `cbfe217e4bf7c1fd5cbd7ee0832e230200322b02e617f94219fc067dc8a70b8d` | 源码对照、GPLv3 许可证文本 |

两个包的 `module.prop` 都是 `version=v54`、`versionCode=54000`。对照时，两个包中的 `KeyboxLoader/integritybox.html`、`KeyboxSource/integritybox.html`、`status.sh`、`TrickyStore/integritybox.html` 和 `ksu-bridge.js` 字节一致；`webroot/common_scripts/key.sh` 的差异仅为源码包删除了 GPL 注释头。`main` 源码包缺少安装包里的编译二进制与子模块产物，因此本模块以可直接安装的 v54 包为主要行为参考。

## 直接沿用或改编的原始文件

以下为从 v54 发行包读到的原文件 SHA-256：

| 原文件 | SHA-256 | 在新项目中的处理 |
| --- | --- | --- |
| `webroot/KeyboxLoader/integritybox.html` | `b2791b98c01f027bcd8c23670cafe2c730f1cbcfdb1fb9df9ab4695b003a8fd2` | 参考本地扫描、文件导入、证书详情、序列号/有效期检查和目标选择；重写为离线中文界面 |
| `webroot/KeyboxSource/integritybox.html` | `0da861162228bee90914256791abe80df2892eeaee39f925e19f7d17a86f7eb2` | 参考 Specter、Tricky Addon 来源入口和序列号复核；移除嵌入远程页面和跨窗口下载 |
| `webroot/common_scripts/key.sh` | `0d75941eb84fc8c2cfcd544531e8f44011e65a4e44b60ed903717d9879bf42e8` | 保留官方归档 URL、十层 Base64 → hex → ROT13 解码链、SEC1 EC 与至少 3 项真实 Certificate 的结构门槛；改写为只写私有暂存区 |
| `webroot/common_scripts/spectre.sh` | `48d7d532dd6b488580816ebe4a0f4c8e77c1bea6bc5509106dbb2487ae5062d8` | 保留目录选择、混淆 Base64 字母表和解码步骤；删除解码后自动写 OMK 等副作用，改为只写暂存区 |
| `webroot/common_scripts/status.sh` | `bb4e6ecea39081198435f9b09633ef49d5ee1a90c08700287642dd4ebc648f3c` | 参考从 Google attestation status 更新吊销列表；改为独立路径、严格对象形状检查、保留旧文件 |
| `webroot/KSU/ksu-bridge.js` | `8b93ca467620fe3040ce036922cf7528e06426517d7b3ed0e48dfa31d5804e94` | 仅参考 KernelSU `exec` 的回调用法；移除应用标签/图标拦截和整套本地 HTTP CGI 桥，改为很小的原生 `ksu.exec` 封装 |
| `toolkit/status.json` | `b0cdfb75031ec165afcbc81fd3ab49b3bd447cd3c1d55cb32880e3868029e4ab` | 原样放在模块 `defaults/status.json`，作为首次运行的离线吊销快照（1,875 条）；清楚标“非实时”，不是自行下载的数据 |

`webroot/assets/keybox-core.js` 的 ASN.1/DER、证书序列号、有效期、PEM 处理和状态列表比对逻辑改编自上述两个 Keybox 页面；新增了更严格的 XML/PEM 错误分类、私钥预览脱敏以及明确的状态优先级。

`bin/keyboxctl`、`webroot/assets/app.js`、`webroot/assets/app.css`、`webroot/index.html` 和 `webroot/assets/bridge.js` 为独立提取而重写或组合的代码。安装流程新增同目录临时文件、校验、私有备份、原子替换、回读比对和失败回滚。

## 有意移除的上游功能

没有携带以下非 Keybox 管理代码或数据：属性伪造、PIF/Play Integrity 修复、Zygisk/框架隐藏、应用目标列表、HMA、Repair Mode、AutoPilot、自动更新器、广告/下载器、报告工具、TEE/KeyMint 其他配置、Android_ID、大量二进制及 toolkit 数据。

同样有意移除或改变的行为：

- 刷入、开机、Action 按钮和页面打开都不会自动下载或替换 Keybox；`action.sh` 只读地打印诊断。
- 不删除 `/data/adb/tricky_store/key_db` 或 `persistent_keys`，不执行上游 `reset_tricky_store`。
- 下载脚本不再用 `setprop` 改 DNS，不使用 `--insecure` 绕过 TLS，也不会在解码后直接覆盖 OMK/TEE-SIM。
- Tricky Addon 不再通过远程 iframe 握手下载，只打开系统浏览器；用户把 XML 放入 Download 后再导入确认。
- 原版 Keybox Loader 的完整 XML 预览包含私钥。新预览会先把 `PrivateKey` 文本替换为 `[已隐藏：私钥内容]`。
- 原版 `grep -o '<Certificate'` 会把 `<CertificateChain>` 也算进去。本模块的官方源门槛只统计真正的 `Certificate` 元素。
- 没有把 bszip 的 `/data/adb/modules/bszip/webroot/bin/keybox.xml` 打进来或复制进本项目；真机上只读地识别并按“内置备用、非生效”显示，不会把别的模块的备用文件冒充成 OH MY KEYMINT 已加载的 Keybox。

## 没有随包分发的数据

仓库中没有真实 Keybox、厂商私钥、测试用私钥或下载到的在线载荷。模块只原样携带上述来自 GPL 项目的 v54 内置状态快照，不包含另行拉取的实时响应。测试证书是测试运行时用 OpenSSL 生成的临时自签证书；多数界面截图来自内置模拟数据，另有一张真机修复后的概览截图只展示状态文字，不含 Keybox 正文；`tests/ui.test.cjs` 中的下载、状态刷新和安装均使用内存 mock。
