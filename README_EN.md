# Keybox Box v1.5.2 — Standalone Keybox Manager

**Language:** [简体中文](README.md) | English

<p align="center">
  <img src="Screenshot_2026-12-21-00-44-46-880_com.sukisu.nova.jpg" width="320" alt="MIUIX dark mode — invalid status" />
  <img src="Screenshot_2026-12-21-00-45-15-753_com.sukisu.nova.jpg" width="320" alt="Material light mode — valid status" />
</p>
<p align="center">
  <sub>MIUIX dark mode · Invalid status　|　Material light mode · Valid status</sub>
</p>

An unofficial derivative independently extracted from Integrity Box v54 (GPL-3.0-or-later). The module ID is `keybox-box`, and its state directory is `/data/adb/keybox-box`. It does not depend on `integrity-box` or `/data/adb/Box-Brain`. Neither of the two original ZIP archives was modified.

**Current version:** `v1.5.2` (MIUIX / Material dual themes, embedded Tricky Addon repository, and backup deletion).  
**Latest revision package:** `keybox-box-v1.5.2-hotfix-ui-patch-v2.zip` (UI revision package; visual behavior on a physical device and the repository download flow still require real-device verification).  
**Baseline:** Integrity Box v54 (`versionCode=54000`).

## 0. Scoop App List, System-App Toggle, and Cache

- The Scoop card in Settings uses an app list instead of package-name chips and manual text entry. Each row shows the real app icon, app name, package name, and a remove button. The filter searches app names and package names instantly. “Hide system apps” is enabled by default; system apps identified by `ApplicationInfo.FLAG_SYSTEM` (such as GMS, Play Store, and System UI) are hidden unless the toggle is turned off.
- “Add app” opens a searchable bottom sheet listing installed apps with icons, names, and package names. System apps are hidden by default here as well, with its own “Hide system apps” toggle. Search is case-insensitive and matches app names or package names. Selecting a row immediately runs `scoop add`; the sheet stays open for multiple additions. Already-added apps are marked and disabled. “Refresh list” rebuilds the app catalog.
- The catalog is generated locally by the bundled `module/bin/keybox-apps.dex`, executed as root through `app_process`. It uses `PackageManager.getInstalledApplications`, `getApplicationLabel`, and `getApplicationIcon` to collect package names, labels, and 96×96 WebP icons, as well as the `FLAG_SYSTEM` flag. No network access is involved. Source and rebuild instructions are in `tools/applist/`.
- Cache files are `/data/adb/keybox-box/apps-cache.tsv` (raw catalog rows) and `apps-cache.meta` (metadata containing `format=2`, `generated`, and `fingerprint`); both use mode `0600`. The fingerprint is a SHA-256 digest of sorted `pm list packages --show-versioncode` output. A change in installed packages or version codes triggers a rebuild. `apps refresh` forces a rebuild, and old cache formats are invalidated automatically. Settings and the app picker use the disk cache first, then reuse the in-memory catalog during the same WebUI session. On the test device, the first generation took 8.73 seconds and the next `apps list` took 0.39 seconds: 540 apps (356 system / 184 user), 1.53 MB, and no missing icons.

## 1. Engine Detection and Primary Target

### Detecting enabled engines

`keyboxctl engines` counts only **enabled modules or actual runtime data**. A leftover data directory alone does not count.

- **OMK:** An enabled module of the `oh_my_keymint` family; or a module whose title/description contains `OhMyKeymint` and which includes `bin/ts_packager(.real)` (the device's `TS_bszip` is in this category); or the presence of `/data/misc/keystore/omk/{keybox.xml,injector.toml,config.toml}`.
- **Tricky Store:** An enabled `tricky_store`, `TrickyStore`, `tricky_store_oos`, or `tricky-store` module; or the presence of `/data/adb/tricky_store/keybox.xml`. The test device only had a leftover `target.txt`, so it was not counted as installed.
- **TEE SIM:** An enabled `teesim` module, or the presence of `/data/adb/teesim/{keybox.xml,config.json}`.
- Modules containing `disable` or missing `module.prop` are ignored. The device's observed output was only `omk|module:TS_bszip`.

### Primary-target selection and isolation

- If no preference is saved, automatic priority is **OMK → Tricky Store → TEE SIM**.
- Settings can save a `primary_engine` preference. It is honored only while that engine remains installed; otherwise selection falls back automatically.
- The primary target controls the main card, the target shown on Overview, destinations for import/download review, the visible restorable backups, and target-specific tools. Unselected engines and their backups are not rendered.
- If the selected engine is installed but its runtime directory is not ready, the UI shows that engine as not ready. It does not switch to another engine merely to show an available target. On the test device, OMK was primary and a bszip fallback was shown read-only as revoked.

## 2. Settings

Settings is the fifth bottom-navigation tab. Target-specific tools follow the primary target: **the hash tool appears only when Tricky Store is primary, while Scoop appears only when Oh My KeyMint is primary**. They are never shown together; switching the primary target removes the other tool from the DOM.

### 2.1 Primary target

- “Automatic” uses OMK-first priority.
- When multiple engines are installed, Settings lists the enabled engines for explicit selection. With only one engine, it offers “Automatic” and that engine. The main UI still displays only one selected target.
- Saving uses the backend command `settings primary <tricky|omk|teesim|auto>`. The `primary_engine` preference file uses mode `0600`; the backend rejects an engine that is not installed.

### 2.2 Update hash (adapted from the bszip `hash` function; Tricky Store only)

On the test device, `cmd_hash` in bszip's `tools.sh` writes the supplied value into a persistent module as `resetprop -n ro.boot.vbmeta.digest <value>`, but only when `/data/adb/modules/tricky_store` exists. This project preserves the property semantics with stricter integration:

- Input must be a **64-character hexadecimal SHA-256** value and is normalized to lowercase. Invalid input is rejected before calling the backend.
- The value is stored privately at `/data/adb/keybox-box/boot_hash`. No separate `Reset_BootHash` module is created, so switching engines or uninstalling this module does not leave another active module behind.
- The property is **not changed immediately**, and no reboot is triggered automatically. The added `service.sh` invokes `keyboxctl hash boot-apply` on the next boot.
- Two conditions must both be true: (1) the current primary target is `tricky`; and (2) the official Tricky Store module is actually enabled. When OMK is primary, the backend rejects `hash set`, and the boot hook skips application.
- `hash reset` removes the setting so it will no longer be applied on the next boot. If it was already applied during the current boot, the property returns to the kernel value after reboot.
- Only `ro.boot.vbmeta.digest` is written. Properties such as `ro.boot.vbmeta.device_state` and `verifiedbootstate` are not changed. `resetprop` is located through `/data/adb/ksu/bin/resetprop`, Magisk, or PATH; bszip is not required.

**The test device did not have the official Tricky Store module, so the hash item was completely hidden in Settings. A real `hash set` call returned exit code 1, and neither `boot_hash` nor `Reset_BootHash` was created.** The hash feature was covered by backend tests using a mocked resetprop call recorder and by the simulated UI bridge; the property was not changed on the physical device.

### 2.3 Scoop management (Oh My KeyMint only)

- Scoop manages the `scoop = [...]` string array in the OMK injector file. The standard path is `/data/misc/keystore/omk/injector.toml`; TS_bszip can relocate the injector (on the test device it was `/data/local/tmp/omk_injector.disabled`). Both single-line and multi-line arrays are supported, including the original quoted TOML and unquoted plain-text formats.
- Only package names matching `[A-Za-z0-9._-]{1,255}` are accepted. Duplicate additions do not create duplicate entries. Removing a nonexistent package fails without changing the file.
- Only the `scoop` assignment block is rewritten. Other TOML lines, comments, and assignments are preserved. The replacement retains the original file's UID, GID, and permissions (typically keystore-owned `0600` on the test device), using a same-directory temporary file followed by an atomic `mv`.
- Add/remove operations are allowed only when OMK is the primary target and the injector file exists. If the file is missing, `scoop list` returns `missing`; the UI shows a read-only warning and does not create a dummy file.
- The UI is an app list with icons, app names, and package names; package names are no longer entered manually. “Hide system apps” is enabled by default. “Add app” opens a searchable picker, where selecting a row adds it to the current Scoop list. Already-added rows are disabled, and multiple apps can be added without closing the picker. Names and icons come from the local app catalog cache (Section 0).
- On the test device, `scoop list` returned `state|ready` and 540 packages (356 system / 184 user; the TS_bszip configuration included all packages by default). The list, search, system-app toggle, and cache reads were verified read-only on the device. Scoop add/remove and injector rewriting were not performed against the user's real injector; those behaviors and format preservation were covered by backend tests and simulated UI tests.

## 3. Other Features

| Page | Capabilities |
| --- | --- |
| Overview | Shows only the primary engine card and target row; parses certificates, status, expiry, and built-in fallback; refreshes the revocation list; shows a read-only notice when Root is not connected. |
| Import | Imports XML from an arbitrary directory or scans the first 30 files in `/sdcard/Download`; displays metadata, serial numbers, expiry, and private-key type; provides a redacted preview; installation is allowed only to the current primary target after review. |
| Sources | Offers the original Integrity Box archive, Specter, and Yurikey. The Tricky Addon repository is embedded in the WebUI; download URLs are origin-checked and returned to the WebUI for private staging. Downloads are not installed automatically. |
| Backups | Shows backups for the primary target only. The current file is backed up before overwrite or restore; restore also backs up the current file, allowing reversal. |
| Settings | Primary-target selection; Tricky Store-only hash tool; OMK-only Scoop app list, searchable picker, and system-app visibility toggle. |
| Action button | Runs read-only `doctor` diagnostics. Flashing, boot, and Action operations do not automatically replace a Keybox. |

Status semantics: **Valid** means only that the certificate chain parses, is not expired, and its serial numbers are not present in the currently cached status list (initially the bundled v54 snapshot, not live data). **Revoked** means at least one serial number matches the list. **Expired** uses the earliest `notAfter` value. **Unknown** means the list is missing or some certificates cannot be parsed. **Invalid** means the XML, certificate, or private-key structure is malformed. PKCS#8, unknown private-key types, or fewer than 3 real certificate entries under Tricky Store trigger warnings. A missing `PrivateKey` or malformed XML blocks installation. “Valid” does not guarantee Play Integrity.

## 4. Installation and Upgrade

1. Flash `dist/keybox-box-current-version.zip` and reboot as instructed by your Root manager. For upgrades, use the manager's in-place upgrade option. Keep the current package and backups if you may need to roll back.
2. Open the WebUI from the Root manager and grant root access. It requires `window.ksu.exec`. A normal browser shows a disconnected/read-only state and does not pretend that Root access is available.
3. Actual target paths: Tricky Store `/data/adb/tricky_store/keybox.xml`; OMK `/data/misc/keystore/omk/keybox.xml`; TEE SIM `/data/adb/teesim/keybox.xml`. The target directory must already exist; the backend does not create it automatically.
4. To refresh the online revocation list, select “Update list” on Overview. The test device timed out when connecting directly to Google, so it continued using the bundled snapshot and displayed a non-live-data indicator.

## 5. State, Backups, and Uninstallation

```text
/data/adb/keybox-box/                   0700 root:root
├── status.json                         0600  current revocation list (bundled v54 snapshot on first run)
├── status.source                       bundled or online
├── keybox.log                          operation log; target/backup name/hash prefix, no XML or full hash
├── primary_engine                      optional saved primary target, 0600
├── boot_hash                           optional; writable only for Tricky primary + enabled official module, 0600
├── apps-cache.tsv                      0600  installed-app catalog (package/name/WebP icon/system flag)
├── apps-cache.meta                     0600  format/generated/fingerprint cache metadata
├── backups/<tricky|omk|teesim>/YYYYMMDD-HHMMSS.xml   0600
├── imports/                            temporary file-picker staging; deleted after use
└── downloads/integrity-box/keybox.xml, downloads/specter/keybox.xml
```

- Active Keybox writes use a same-directory temporary file → `cmp` → `mv` → read-back verification. A private backup is made before overwrite. If backup creation fails, the target is not written; on failure, rollback is attempted.
- Restore is restricted to the current primary target. Backups belonging to hidden engines are not shown or restorable. The current file is backed up before restore, making the operation reversible. Individual backups can be deleted after a second confirmation; the backend validates the target and filename again and cannot delete backups belonging to another engine.
- `uninstall.sh` removes `imports/`, `downloads/`, temporary directories, `boot_hash`, `primary_engine`, Scoop temporary files, `apps-cache.tsv`, and `apps-cache.meta`. It preserves backups, the current Keybox, and the status snapshot. It does not uninstall other modules or delete their runtime files. A property applied during the current boot returns to the kernel value after reboot.
- Online status refresh uses only `https://android.googleapis.com/attestation/status`. A response is replaced only after passing the 8 MiB size limit and JSON-shape checks; on failure, the previous file is retained.

## 6. Online Sources

- **Integrity Box upstream archive:** Ten layers of Base64 → hex → ROT13. A payload is staged only if it contains `<Keybox`, SEC1 EC material, and at least 3 actual `<Certificate>` elements (`<CertificateChain>` is not counted). Requires `xxd` / BusyBox.
- **Specter:** Third-party directory selection and obfuscated Base64 decoding. The result is staged only; it is not automatically copied to a target.
- **Tricky Addon:** The repository page is embedded in the WebUI. An iframe `postMessage` handshake receives download requests. Only HTTPS URLs from the specified repository origin are accepted. After a download is selected, the embedded page closes and the WebUI downloads the file to private staging before continuing through the existing review flow. It does not redirect to the system browser and does not install automatically.
- Downloads are never installed automatically. A write to the current primary target occurs only after confirmation in the install/restore dialog. DNS is not temporarily changed and TLS verification is not disabled. The real online download endpoint has not yet been verified.

## 7. Source Layout and Commands

```text
keybox-standalone/
├── README.md
├── tools/build_zip.py
├── tools/applist/{README.md, src/keybox/apps/AppList.java, stubs/...}
├── dist/keybox-box-current-version.zip + SHA256SUMS.txt
├── module/
│   ├── module.prop  customize.sh  action.sh  service.sh  uninstall.sh
│   ├── bin/keyboxctl  bin/keybox-apps.dex
│   ├── defaults/status.json              # unchanged original v54 snapshot
│   ├── META-INF/...  LICENSE  NOTICE.md  README.md
│   └── webroot/index.html + assets/{app.js,app.css,keybox-core.js,bridge.js,favicon.svg}
└── tests/{shell.test.sh,core.test.cjs,browser.test.html,ui.test.cjs}
```

Backend commands (`apply/restore` are advanced entry points that bypass the UI certificate checks; do not use them manually for routine operation):

```sh
sh /data/adb/modules/keybox-box/bin/keyboxctl engines
sh /data/adb/modules/keybox-box/bin/keyboxctl doctor
sh /data/adb/modules/keybox-box/bin/keyboxctl status ensure
sh /data/adb/modules/keybox-box/bin/keyboxctl status refresh
sh /data/adb/modules/keybox-box/bin/keyboxctl settings primary tricky|omk|teesim|auto
sh /data/adb/modules/keybox-box/bin/keyboxctl hash status
sh /data/adb/modules/keybox-box/bin/keyboxctl hash set <64-character-hex>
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

`hash boot-apply` is invoked at boot by `service.sh` and should not normally be run manually. The final argument of `apply/restore` is `1` to stop GMS / GMS unstable / Play Store after success, or `0` to leave them running.

Source origins, original-file SHA-256 values, the hash of the original v54 `toolkit/status.json` snapshot, and the modification/removal inventory are documented in [module/NOTICE.md](module/NOTICE.md). Main sources: [MeowDump/Integrity-Box](https://github.com/MeowDump/Integrity-Box) and [5ec1cff/TrickyStore](https://github.com/5ec1cff/TrickyStore). Hash behavior was referenced from `cmd_hash` in `webroot/bin/tools.sh` of bszip v.02.20 installed on the test device; no bszip module or Keybox content was copied.

## 7.1 v1.5.2 UI Revisions

- MIUIX and Material remain independently selectable themes and support system / light / dark appearance modes. The MIUIX valid-status pill uses a light mint-green background in light mode and retains a darker green background in dark mode. Invalid, revoked, and expired states use red tones. Material colors are not overridden by MIUIX-specific styling.
- The Tricky Addon Keybox Repository is now embedded in the WebUI. The WebUI and repository communicate through an origin-restricted iframe `postMessage` handshake. Download requests are accepted only from the repository's same-origin HTTPS URLs. After selection, the embedded page closes and the WebUI downloads the file to private staging, then continues through the existing validation and review flow.
- The backup list supports deleting an individual backup. A second confirmation is shown before deletion, and the backend restricts the operation to the current primary target and validates the backup filename. There is no bulk deletion, and backups belonging to other engines are not touched.
- These revisions are limited to WebUI styling, embedded-repository interaction, and the backup-deletion entry point/documentation. They do not change Keybox certificate checks, engine selection, automatic source-update policy, or install/restore workflows.

## 8. Verification Scope and Limitations

### Not yet verified / not guaranteed

- The physical test device did not have the official Tricky Store module, so the hash property was never actually written or tested across a reboot. Only the rejection gate was verified, and a test module directory plus a fake `resetprop` recorder confirmed that the expected arguments would be `-n ro.boot.vbmeta.digest <hash>`. The effect of the real KSU `resetprop` on `ro.boot.vbmeta.digest` still needs testing with Tricky Store installed.
- The “Add app” picker and Scoop add/remove operations were not performed on the physical device, to avoid changing the user's real injector. Picker, search, toggle, and add/remove behavior were covered by 158 simulated `ksu.exec` UI tests and backend temporary-file tests. On-device checks were read-only and covered the list, filtering, system-app toggle, and cache reads. The `FLAG_SYSTEM` classification came from the device's PackageManager (356 system / 184 user apps).
- The current ZIP has not yet been flashed and verified through a reboot on a physical device. The installed files were updated over ADB and the UI loaded successfully. Actual boot-time invocation of `service.sh` by the manager, GMS force-stop with `refresh=1`, the uninstall script, and post-reboot state have not been verified on-device.
- No real online Integrity Box / Specter Keybox payload was downloaded; decoding was tested only with synthetic payloads. The real Google status endpoint timed out on the test network. The bundled v54 snapshot is not live and may become outdated.
- The test device only had a bszip built-in fallback, and the bundled snapshot classified it as revoked. There is no evidence that OH MY KEYMINT had loaded that fallback. No real Keybox was verified for Play Integrity, and acceptance of a new Keybox by an attestation engine has not been tested.

If an issue occurs, first inspect `/data/adb/keybox-box/keybox.log`, the Root manager's module log, and the actual target file. Do not clear backups or repeatedly overwrite files before collecting evidence. Preserve the exact exit code and error text for diagnosis.

## 9. Acknowledgements

Thank you to the authors and maintainers of the following projects for their open-source work, which provided the upstream foundation, technical references, or design inspiration for this project:

- **MeowDump** — [Integrity-Box](https://github.com/MeowDump/Integrity-Box): The upstream foundation of Keybox Box. This project is an independently extracted and modified derivative based on its v54 release and follows the applicable open-source license.
- **5ec1cff** — [TrickyStore](https://github.com/5ec1cff/TrickyStore): Thanks for the TrickyStore project and its maintenance. Related ecosystem conventions were referenced for engine detection and target management.
- **Yurii0307** — [yurikey](https://github.com/Yurii0307/yurikey): Provides an optional third-party Keybox source entry. This project only references its remote download URL when explicitly initiated by the user.
- **YuKongA** — [miuix-vue](https://github.com/YuKongA/miuix-vue): Referenced for MIUIX theme design tokens and color choices.
- **zdhxiong** — [mdui](https://github.com/zdhxiong/mdui): Referenced for Material 3 color roles and visual design.

We also thank the developers and testers in the Android Root, KernelSU, KeyMint/TEE, and open-source security-tool communities. If an attribution is missing or needs correction, please let us know by opening an Issue.

These acknowledgements do not imply that the listed projects or authors participated in the development of Keybox Box, nor do they constitute an endorsement. The code, trademarks, and licenses of each project remain with their respective authors or maintainers. See `module/NOTICE.md` for details of source materials and reuse.
