# App catalog helper (`bin/keybox-apps.dex`)

`scoop` 管理页的应用选择器需要本机已安装应用的 **名称、图标、包名** 与 **是否系统应用**。
WebUI 没有 PackageManager 接口，所以随模块带了一个约 6 KB 的 dex：

- `src/keybox/apps/AppList.java`：通过 `app_process` 运行，反射取得 `ActivityThread.systemMain()` 的
  `Context`，再用公开的 `PackageManager` API 遍历 `getInstalledApplications(0)`，
  `getApplicationLabel()` 取名称、`getApplicationIcon()` 取图标（画到 96×96 位图，压缩为 WebP）。
  每行输出：
  `app <TAB> packageName <TAB> label <TAB> base64-webp <TAB> system(1|0)`。
  `system=1` 来自 `ApplicationInfo.FLAG_SYSTEM`，前端在“添加应用”弹层里隐藏这些条目，
  但保留在目录中，用于给 scoop 里已有的系统应用显示名称和图标。
- `stubs/`：只用于编译期的最小 Android 类声明（真实实现来自设备 framework），不要打进 dex。

## 重新构建

需要 JDK 17（`javac`）和 r8 的 `d8`（从 Google Maven 下载
`com.android.tools:r8` 的 jar，例如 r8-9.6.3.jar，约 21 MB）：

```powershell
$t = 'tools\applist'; $b = '..\..\tmp\applist-build'
New-Item -ItemType Directory -Force "$b\stubs","$b\classes","$b\dex" | Out-Null
javac --release 8 -encoding UTF-8 -d "$b\stubs" (Get-ChildItem -Recurse -File "$t\stubs" -Filter *.java | % FullName)
javac --release 8 -encoding UTF-8 -cp "$b\stubs" -d "$b\classes" "$t\src\keybox\apps\AppList.java"
$cls = Get-ChildItem "$b\classes\keybox\apps\*.class" | % FullName
java -cp r8.jar com.android.tools.r8.D8 --min-api 29 --output "$b\dex" $cls
Copy-Item "$b\dex\classes.dex" ..\..\module\bin\keybox-apps.dex -Force
```

注意必须把 `AppList$Row.class` 等内部类一起交给 D8，否则真机会报
`NoClassDefFoundError: keybox/apps/AppList$Row`。

## 缓存与失效

`keyboxctl apps list|refresh` 负责缓存（界面只调用这两个命令）：

- 缓存：`/data/adb/keybox-box/apps-cache.tsv`（助手原始输出）与 `apps-cache.meta`
  （`format=2`、`generated=<epoch>`、`fingerprint=<sha256>`），均为 0600。
- 指纹：`pm list packages --show-versioncode` 输出排序后的 SHA-256（约 0.06 s），
  包集合或版本变化会自动触发重建；`apps refresh` 无视缓存强制重建；
  旧 `format` 的缓存会重建。`apps list` 返回的头三行：
  `state|ready`、`cached|0|1`、`generated|<epoch>`，随后是助手的 `app` 行。
- 助手缺失或失败时返回非零并保留旧缓存，`刷新列表` 可重试。

真机（Redmi K70 / Android 17 / 540 个应用）2026-12-20 实测：首次生成 7.76 s，
1,528,166 字节（全部 540 个应用都有图标，0 缺失）；二次 `apps list` 0.19 s。
