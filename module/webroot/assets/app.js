(function () {
  "use strict";

  var Core = window.KeyboxCore;
  var Bridge = window.KeyboxBridge;
  if (!Core || !Bridge) {
    document.body.innerHTML = '<div class="noscript">Keybox Box 资源加载失败：缺少 core 或 bridge。</div>';
    return;
  }

  var MODULE_DIR = "/data/adb/modules/keybox-box";
  var CTL = MODULE_DIR + "/bin/keyboxctl";
  var STATE_DIR = "/data/adb/keybox-box";
  var STATUS_PATH = STATE_DIR + "/status.json";
  var STATUS_SOURCE_PATH = STATE_DIR + "/status.source";
  var PRIMARY_PREF_PATH = STATE_DIR + "/primary_engine";
  var IMPORT_DIR = STATE_DIR + "/imports";
  var BACKUP_ROOT = STATE_DIR + "/backups";
  var Q_CTL = Bridge.shellQuote(CTL);
  var MAX_XML_BYTES = 1048576;
  var LOCAL_LIMIT = 30;
  var REPO_URL = "https://keybox.kowx712.cc/";
  var REPO_ORIGIN = "https://keybox.kowx712.cc";
  var repoIframe = null;
  var repoHandshakeTimer = null;
  var repoMessageHandler = null;

  var TARGET_ORDER = ["tricky", "omk", "teesim"];
  var TARGETS = {
    tricky: {
      short: "Tricky Store",
      full: "Tricky Store / OOS / TEE Simulator RS",
      path: "/data/adb/tricky_store/keybox.xml",
      dir: "/data/adb/tricky_store",
      icon: "key"
    },
    omk: {
      short: "Oh My KeyMint",
      full: "Oh My KeyMint",
      path: "/data/misc/keystore/omk/keybox.xml",
      dir: "/data/misc/keystore/omk",
      icon: "shield"
    },
    teesim: {
      short: "TEE SIM",
      full: "TEE SIM JingMatrix",
      path: "/data/adb/teesim/keybox.xml",
      dir: "/data/adb/teesim",
      icon: "memory"
    }
  };

  var DOWNLOAD_PATHS = {
    official: STATE_DIR + "/downloads/integrity-box/keybox.xml",
    specter: STATE_DIR + "/downloads/specter/keybox.xml",
    yurikey: STATE_DIR + "/downloads/yurikey/keybox.xml"
  };
  // bszip ships this as an OMK-capable bundled fallback. It is a useful
  // read-only candidate, but it is not the live file under the OMK runtime
  // directory and must never be presented as if OH MY KEYMINT had loaded it.
  var OMK_BUNDLED_PATH = "/data/adb/modules/bszip/webroot/bin/keybox.xml";

  var ONLINE_SOURCES = [
    {
      id: "official",
      name: "Integrity Box 上游归档",
      tag: "github.com/MeowDump/Integrity-Box · archive/Megatron",
      icon: "cloud",
      thirdParty: false,
      description: "沿用原版 key.sh 的官方归档与解码链，并保留 SEC1 EC 私钥和至少 3 项证书链的结构检查。",
      points: [
        "解码成功后只保存到本模块的私有暂存区，不直接写入任何运行目标。",
        "下载、解码或结构检查失败时，保留上一次暂存文件。"
      ],
      actionLabel: "下载到暂存区"
    },
    {
      id: "specter",
      name: "Specter",
      tag: "rawbin.dpejoh.com · 原版第三方在线来源",
      icon: "radar",
      thirdParty: true,
      description: "复现原版 Keybox Source 的 Specter 目录选择和解码步骤；只取回暂存，不自动复制到任何目标。",
      points: [
        "按目录里的 revoked / softbanned 字段挑选条目，优先未吊销且未软封禁的版本。",
        "目录、载荷和可用性均由第三方控制；下载后仍需通过本机解析、状态检查和你的确认。"
      ],
      actionLabel: "下载到暂存区"
    },
    {
      id: "yurikey",
      name: "Yurikey",
      tag: "github.com/Yurii0307/yurikey · main/key",
      icon: "key",
      thirdParty: true,
      description: "从 Yurii0307/yurikey 仓库的 main/key 拉取单层 Base64 编码的 Keybox，解码后只保存到本模块的私有暂存区。",
      points: [
        "载荷与更新节奏由第三方仓库控制；下载、解码或结构检查失败时保留上一次暂存文件。",
        "解码后沿用 SEC1 EC 私钥与至少 3 项证书链的结构检查，安装前仍由你确认。"
      ],
      actionLabel: "下载到暂存区"
    },
    {
      id: "tricky-addon",
      name: "Tricky Addon Keybox Repository",
      tag: "keybox.kowx712.cc · 第三方网页仓库",
      icon: "external",
      thirdParty: true,
      description: "在 WebUI 内嵌打开第三方 Keybox 仓库；选择 Keybox 后通过仓库的 iframe 消息协议将下载地址安全传回 WebUI，不离开当前界面。",
      points: [
        "直接在下方内嵌页面浏览仓库并选择 XML。",
        "点击下载后自动关闭内嵌页面，文件进入本机暂存并弹出检查界面；确认后才可安装。"
      ],
      actionLabel: "内嵌浏览仓库"
    }
  ];

  var ICONS = {
    key: '<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
    home: '<path d="m3 10 9-7 9 7"/><path d="M5 9.5V20h14V9.5"/><path d="M9.5 20v-6h5v6"/>',
    upload: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 20h14"/>',
    cloud: '<path d="M7 18a5 5 0 0 1-.8-9.94A6.5 6.5 0 0 1 18.9 10 4 4 0 0 1 18 18Z"/><path d="M12 11v7"/><path d="m9.5 14.5 2.5-2.5 2.5 2.5"/>',
    radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12 18 6"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
    archive: '<rect x="3" y="4" width="18" height="5" rx="2"/><path d="M5 9v10h14V9"/><path d="M10 13h4"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.5-3L4 10"/><path d="M4 5v5h5"/><path d="M4 13a8 8 0 0 0 14.5 3L20 14"/><path d="M20 19v-5h-5"/>',
    shield: '<path d="M12 3 5 6v5c0 4.5 2.8 8 7 10 4.2-2 7-5.5 7-10V6Z"/><path d="m9 12 2 2 4-4"/>',
    memory: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
    gear: '<path d="M4 6h9M18 6h2M4 12h2M11 12h9M4 18h7M16 18h4"/><circle cx="15.5" cy="6" r="2.5"/><circle cx="8.5" cy="12" r="2.5"/><circle cx="13.5" cy="18" r="2.5"/>',
    file: '<path d="M6 3h8l4 4v14H6Z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h6"/>',
    alert: '<path d="M10.3 4.2 2.7 17.4A1.7 1.7 0 0 0 4.2 20h15.6a1.7 1.7 0 0 0 1.5-2.6L13.7 4.2a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.6 2.5L16 9.5"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    external: '<path d="M14 4h6v6"/><path d="m20 4-9 9"/><path d="M18 13v6H5V6h6"/>',
    folder: '<path d="M3 6h7l2 2h9v11H3Z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.6"/>',
    eyeOff: '<path d="m3 3 18 18"/><path d="M10.6 5.7A10.9 10.9 0 0 1 12 5.5c6.4 0 10 6.5 10 6.5a17.7 17.7 0 0 1-3.2 4.1M6.5 6.8A17.6 17.6 0 0 0 2 12s3.6 6.5 10 6.5c1.6 0 3-.4 4.2-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h4a5 5 0 0 0 5-5 4 4 0 0 0-4-4Z"/><circle cx="7.5" cy="11" r=".8"/><circle cx="10" cy="7.5" r=".8"/><circle cx="14.5" cy="7.5" r=".8"/>'
  };

  var STATE_LABELS = {
    valid: "有效",
    revoked: "已吊销",
    expired: "已过期",
    unknown: "状态未知",
    invalid: "文件无效",
    missing: "未安装",
    loading: "读取中"
  };

  var state = {
    bridge: Bridge.isAvailable(),
    loading: true,
    refreshing: false,
    statusEntries: null,
    statusSource: "",
    statusError: "",
    statusMtime: 0,
    statusBytes: 0,
    statusLoading: true,
    statusBusy: false,
    targets: {},
    installedEngines: [],
    engineReasons: {},
    primaryTarget: null,
    primaryPreference: "",
    engineBusy: false,
    engineError: "",
    hashStatus: { loaded: false, loading: false, current: "", configured: "none", trickyModule: false, busy: false, error: "" },
    scoopStatus: { loaded: false, loading: false, state: "", path: "", packages: [], busy: false, error: "" },
    appCatalog: { loaded: false, loading: false, apps: [], index: {}, generated: 0, cached: false, error: "" },
    autoUpdate: { loaded: false, loading: false, enabled: false, busy: false, error: "", message: "", lastTime: 0,
      lastResult: "", lastSource: "", lastTarget: "" },
    scoopFilter: "",
    scoopHideSystem: true,
    backups: [],
    backupsLoaded: false,
    backupsLoading: false,
    backupsError: "",
    localItems: [],
    localLoaded: false,
    localLoading: false,
    localError: "",
    onlineBusy: null,
    onlineMessages: {},
    activeTab: "overview",
    selectedTarget: "tricky"
  };

  TARGET_ORDER.forEach(function (key) {
    state.targets[key] = {
      available: null,
      exists: null,
      xml: null,
      inspection: null,
      error: "",
      fallback: null
    };
  });

  var review = null;
  var scoopPicker = null;
  var appCatalogRequest = null;

  function icon(name, className) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"' +
      (className ? ' class="' + escapeHtml(className) + '"' : "") + ' aria-hidden="true">' +
      (ICONS[name] || ICONS.info) + "</svg>";
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function stateLabel(key) {
    return STATE_LABELS[key] || STATE_LABELS.unknown;
  }

  function badge(key, text) {
    var safe = Object.prototype.hasOwnProperty.call(STATE_LABELS, key) || key === "neutral" ? key : "unknown";
    return '<span class="badge state-' + safe + '">' + escapeHtml(text || stateLabel(key)) + "</span>";
  }

  function formatBytes(value) {
    var bytes = Number(value) || 0;
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  function formatDate(value) {
    var date = value instanceof Date ? value : new Date(value);
    if (!value || isNaN(date.getTime())) return "未知";
    try {
      return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "short", day: "numeric" }).format(date);
    } catch (e) {
      return date.toISOString().slice(0, 10);
    }
  }

  function formatUnix(seconds) {
    var value = Number(seconds);
    if (!value) return "未知";
    return formatDate(new Date(value * 1000));
  }

  function breakablePath(value) {
    return escapeHtml(value).replace(/\//g, "/<wbr>");
  }

  function loadingBlock(text) {
    return '<div class="empty-state"><span class="spinner"></span><strong>' + escapeHtml(text) + "</strong></div>";
  }

  function emptyBlock(iconName, title, text) {
    return '<div class="empty-state"><span data-icon="' + escapeHtml(iconName) + '">' + icon(iconName) +
      "</span><strong>" + escapeHtml(title) + "</strong><p>" + escapeHtml(text) + "</p></div>";
  }

  function showToast(message, kind) {
    var region = document.getElementById("toast-region");
    var el = document.createElement("div");
    el.className = "toast " + (kind || "info");
    el.textContent = message;
    region.appendChild(el);
    setTimeout(function () {
      el.classList.add("is-leaving");
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 240);
    }, 4300);
  }

  var activeConfirm = null;

  function confirmDanger(options) {
    return new Promise(function (resolve) {
      var root = document.getElementById("modal-root");
      var opt = options || {};
      root.innerHTML = '<div class="modal-backdrop" data-role="confirm-backdrop"><section class="sheet confirm-sheet" role="alertdialog" aria-modal="true" aria-labelledby="confirm-dialog-title">' +
        '<div class="sheet-handle"></div>' +
        '<div class="confirm-body"><div class="confirm-icon">' + icon("alert") + '</div><div class="confirm-copy">' +
        '<p class="eyebrow">' + escapeHtml(opt.eyebrow || "DELETE") + '</p>' +
        '<h2 class="sheet-title" id="confirm-dialog-title">' + escapeHtml(opt.title || "确认删除？") + '</h2>' +
        '<p class="confirm-text">' + escapeHtml(opt.message || "") + '</p>' +
        (opt.detail ? '<p class="confirm-detail">' + escapeHtml(opt.detail) + '</p>' : '') +
        '</div></div>' +
        '<div class="sheet-actions"><button class="button ghost" type="button" data-confirm="cancel">取消</button>' +
        '<button class="button danger" type="button" data-confirm="ok">' + escapeHtml(opt.confirmLabel || "删除") + '</button></div>' +
        '</section></div>';
      document.body.classList.add("modal-open");
      var closed = false;
      function close(result) {
        if (closed) return;
        closed = true;
        root.innerHTML = "";
        document.body.classList.remove("modal-open");
        activeConfirm = null;
        resolve(result);
      }
      activeConfirm = { close: function () { close(false); } };
      root.querySelector('[data-confirm="cancel"]').addEventListener("click", function () { close(false); });
      root.querySelector('[data-confirm="ok"]').addEventListener("click", function () { close(true); });
      var backdrop = root.querySelector('[data-role="confirm-backdrop"]');
      backdrop.addEventListener("click", function (event) {
        if (event.target === backdrop) close(false);
      });
      var cancelButton = root.querySelector('[data-confirm="cancel"]');
      try { cancelButton.focus({ preventScroll: true }); } catch (e) { try { cancelButton.focus(); } catch (e2) {} }
    });
  }

  function resultError(result) {
    var text = String((result && (result.stderr || result.stdout)) || "").trim();
    text = text.replace(/^KBX_ERROR:\s*/i, "");
    if (!text && result) text = "命令失败（退出码 " + result.code + "）";
    return new Error(text || "命令失败");
  }

  function runExec(command) {
    if (!state.bridge) return Promise.reject(new Error("未检测到 Root WebUI 桥，请从 Root 管理器中打开本模块。"));
    return Bridge.exec(command);
  }

  function runCtl(args) {
    return runExec(Q_CTL + " " + args).then(function (result) {
      if (result.code !== 0) throw resultError(result);
      return result.stdout;
    });
  }

  function readFileIfExists(path) {
    // Some Root WebUI bridges (including SukiSU Nova 3.x) normalize every
    // non-zero native exit code to 1. Never use a magic non-zero code such as
    // 44 for "missing": probe with exit code 0, then read only if present.
    var quoted = Bridge.shellQuote(path);
    var probe = "if [ -f " + quoted + " ]; then printf '1'; else printf '0'; fi";
    return runExec(probe).then(function (result) {
      if (result.code !== 0) throw resultError(result);
      if (String(result.stdout || "").trim() !== "1") return null;
      return runExec("cat -- " + quoted).then(function (readResult) {
        if (readResult.code !== 0) throw resultError(readResult);
        return readResult.stdout;
      });
    });
  }

  function hydrateStaticIcons() {
    document.querySelectorAll("[data-icon]").forEach(function (el) {
      el.innerHTML = icon(el.getAttribute("data-icon"));
    });
    document.getElementById("brand-mark").innerHTML = icon("key");
    document.getElementById("refresh-all").innerHTML = icon("refresh");
  }

  function bindStaticEvents() {
    document.querySelectorAll(".tab").forEach(function (tab) {
      tab.addEventListener("click", function () { switchTab(tab.getAttribute("data-tab"), true); });
    });
    document.getElementById("connection-pill").addEventListener("click", function () {
      if (!state.bridge) {
        showToast("请在 KernelSU/APatch 等 Root 管理器的 WebUI 中打开本模块，并授予 root。普通浏览器没有 ksu.exec。", "error");
      } else {
        showToast(state.loading ? "正在读取设备状态…" : "Root shell 已连接。", "success");
      }
    });
    document.getElementById("refresh-all").addEventListener("click", function () { refreshAll(false); });
    document.getElementById("pick-file").addEventListener("click", function () {
      document.getElementById("file-input").click();
    });
    document.getElementById("file-input").addEventListener("change", handleFilePick);
    document.getElementById("rescan-local").addEventListener("click", function () { scanLocal(true); });
    document.getElementById("reload-backups").addEventListener("click", function () {
      loadBackups(true).then(function () { renderBackups(); });
    });

    document.addEventListener("click", handleDelegatedClick);
    document.addEventListener("change", handleDelegatedChange);
    document.addEventListener("input", handleSettingsInput);
    window.addEventListener("hashchange", function () {
      var name = (window.location.hash || "").replace(/^#/, "");
      if (document.getElementById("view-" + name) && name !== state.activeTab) switchTab(name, false);
    });
    try {
      var darkMedia = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
      if (darkMedia) {
        if (darkMedia.addEventListener) darkMedia.addEventListener("change", syncUiColorScheme);
        else if (darkMedia.addListener) darkMedia.addListener(syncUiColorScheme);
      }
    } catch (e) {}
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      if (activeConfirm) { activeConfirm.close(); return; }
      if (review && !review.busy) closeReview();
      else if (scoopPicker && !scoopPicker.adding) closeScoopPicker();
    });
  }

  function switchTab(name, updateHash) {
    if (!document.getElementById("view-" + name)) return;
    state.activeTab = name;
    document.querySelectorAll(".view").forEach(function (view) {
      var active = view.getAttribute("data-view") === name;
      view.hidden = !active;
      view.classList.toggle("is-active", active);
    });
    document.querySelectorAll(".tab").forEach(function (tab) {
      var active = tab.getAttribute("data-tab") === name;
      tab.classList.toggle("is-active", active);
      if (active) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    });
    if (updateHash) {
      try { window.history.replaceState(null, "", "#" + name); } catch (e) { window.location.hash = name; }
    }
    if (name === "import" && state.bridge && !state.localLoaded && !state.localLoading) scanLocal(false);
    if (name === "settings" && state.bridge && !state.loading) loadSettingsData();
    try { window.scrollTo(0, 0); } catch (e) {}
  }

  function renderConnection() {
    var pill = document.getElementById("connection-pill");
    var text = document.getElementById("connection-text");
    pill.classList.toggle("is-online", !!state.bridge);
    pill.classList.toggle("is-offline", !state.bridge);
    var prefix = state.primaryTarget === "omk" ? "OMK" : state.primaryTarget === "tricky" ? "Tricky" : state.primaryTarget === "teesim" ? "TEE SIM" : "Root";
    text.textContent = state.bridge ? (state.loading ? "读取中…" : prefix + " · 已连接") : "未连接 Root";
  }

  function renderBridgeBanner() {
    var el = document.getElementById("bridge-banner");
    if (state.bridge) {
      el.innerHTML = "";
      return;
    }
    el.innerHTML = '<div class="bridge-banner">' + icon("lock") +
      '<div><strong>没有检测到 Root WebUI 接口</strong><p>本页面只通过 Root 管理器注入的 <code>ksu.exec</code> 操作本地文件，没有内置 HTTP 服务，也不会在普通浏览器里假装成功。请从 KernelSU、APatch 或其他兼容的 Root 管理器 WebUI 打开 Keybox Box，并允许 shell 以 root 执行。</p></div></div>';
  }

  function metadataPanel(inspection, targetPath) {
    var meta = inspection.metadata || {};
    var remaining = inspection.remainingDays;
    var stats = [
      { value: remaining === null || remaining === undefined ? "—" : (remaining <= 0 ? "0" : String(remaining)), label: "剩余天数" },
      { value: inspection.certificateCount ? String(inspection.certificateCount) : "0", label: "证书数量" },
      { value: inspection.serials && inspection.serials.length ? String(inspection.serials.length) : "0", label: "序列号" }
    ];
    var rows = [
      ["到期时间", inspection.expiry ? formatDate(inspection.expiry) : "未知"],
      ["DeviceID", meta.deviceIds && meta.deviceIds.length ? meta.deviceIds.join("、") : "未提供"],
      ["目标路径", targetPath || "未提供"],
      ["私钥类型", keyKindLabel(meta.privateKeyKind) + (meta.privateKeyCount ? "（" + meta.privateKeyCount + " 项，内容已隐藏）" : "")],
      ["Key 算法", meta.keyAlgorithms && meta.keyAlgorithms.length ? meta.keyAlgorithms.join(" / ") : "未提供"],
      ["证书格式", meta.certificateFormats && meta.certificateFormats.length ? meta.certificateFormats.join(" / ") : "未提供 / 原始 Base64"]
    ];
    return '<div class="hero-stats">' + stats.map(function (item) {
      return '<div class="hero-stat"><strong>' + escapeHtml(item.value) + '</strong><span>' + escapeHtml(item.label) + '</span></div>';
    }).join("") + '</div><div class="hero-info">' + rows.map(function (row) {
      return '<div class="hero-info-row"><span class="hero-info-label">' + escapeHtml(row[0]) +
        '</span><span class="hero-info-value">' + escapeHtml(row[1]) + '</span></div>';
    }).join("") + '</div>';
  }

  function heroStateTitle(shortName, stateKey) {
    if (stateKey === "valid") return shortName + " Keybox 有效";
    if (stateKey === "revoked") return shortName + " Keybox 已吊销";
    if (stateKey === "expired") return shortName + " Keybox 已过期";
    if (stateKey === "unknown") return shortName + " Keybox 状态未知";
    if (stateKey === "invalid") return shortName + " Keybox 文件无效";
    return shortName + " Keybox 状态不可用";
  }

  // ✓ for a usable keybox, ✗ for every failure state, ! while unknown.
  function heroStateIcon(stateKey) {
    if (stateKey === "valid") return "check";
    if (stateKey === "revoked" || stateKey === "expired" || stateKey === "invalid") return "close";
    return "alert";
  }

  function renderHero() {
    var el = document.getElementById("overview-hero");
    if (!state.bridge) {
      el.innerHTML = '<div class="hero-card" data-state="missing"><div class="hero-top"><div class="hero-icon">' + icon("lock") +
        '</div><div class="hero-copy"><p class="hero-kicker">单一主目标</p><h2 class="hero-title">等待 Root WebUI</h2><p class="hero-desc">连接后会检测实际已启用的引擎，只显示并管理当前主目标。</p></div></div></div>';
      return;
    }
    if (state.loading) {
      el.innerHTML = '<div class="skeleton-card" aria-label="正在读取状态"></div>';
      return;
    }
    if (state.engineError) {
      el.innerHTML = '<div class="hero-card" data-state="invalid">' + heroTop(heroStateIcon("invalid"), "引擎检测", "无法检测已启用引擎", state.engineError, "invalid") + "</div>";
      return;
    }
    if (!state.primaryTarget) {
      el.innerHTML = '<div class="hero-card" data-state="missing"><div class="hero-top"><div class="hero-icon">' + icon("alert") +
        '</div><div class="hero-copy"><p class="hero-kicker">单一主目标</p><h2 class="hero-title">未检测到已安装的 Keybox 引擎</h2><p class="hero-desc">没有找到已启用且受支持的 OMK、Tricky Store 或 TEE SIM。仅残留数据目录不会被当作已安装；安装并启用其中一个引擎后再刷新。</p></div></div>' +
        '<div class="hero-actions"><button class="button ghost" type="button" data-action="refresh-all">' + icon("refresh") + "<span>重新检查</span></button></div></div>";
      return;
    }
    var key = state.primaryTarget;
    var def = TARGETS[key];
    var target = state.targets[key];
    if (!target || target.exists === null || target.available === null) {
      el.innerHTML = '<div class="skeleton-card" aria-label="正在读取状态"></div>';
      return;
    }
    var kicker = def.short + " / 主目标";
    if (target.error) {
      el.innerHTML = '<div class="hero-card" data-state="invalid">' + heroTop(heroStateIcon("invalid"), kicker, def.short + " Keybox 读取失败", target.error, "invalid") + "</div>";
      return;
    }
    if (target.exists) {
      var ins = target.inspection || Core.inspectKeyboxXml(target.xml, state.statusEntries);
      el.innerHTML = '<div class="hero-card" data-state="' + escapeHtml(ins.state) + '">' +
        heroTop(heroStateIcon(ins.state), kicker, heroStateTitle(def.short, ins.state), ins.detail, ins.state) +
        metadataPanel(ins, target.fallback && target.fallback.path ? target.fallback.path : def.path) +
        '<div class="hero-actions"><button class="button primary" type="button" data-action="goto-import" data-target="' + key + '">' +
        icon("upload") + "<span>更换 / 导入 Keybox</span></button><button class=\"button ghost\" type=\"button\" data-action=\"refresh-all\">" +
        icon("refresh") + "<span>重新检查</span></button></div></div>";
      return;
    }
    if (key === "omk" && target.fallback) {
      var fallbackIns = target.fallback.inspection || Core.inspectKeyboxXml(target.fallback.xml, state.statusEntries);
      var fallbackDetail = "已检测到已启用的 Oh My KeyMint 模块，但 OMK 运行目录尚无 keybox.xml。只读识别到 bszip 内置备用文件（不是生效文件）；" +
        fallbackIns.detail + " 点下方“检查”可查看此备用文件，不会把它当成已生效的 OMK Keybox。";
      el.innerHTML = '<div class="hero-card" data-state="' + escapeHtml(fallbackIns.state) + '">' +
        heroTop(heroStateIcon(fallbackIns.state), kicker, "Oh My KeyMint 内置备用 Keybox " + stateLabel(fallbackIns.state), fallbackDetail, fallbackIns.state) +
        metadataPanel(fallbackIns, target.fallback.path) +
        '<div class="hero-actions"><button class="button primary" type="button" data-action="open-fallback" data-target="omk">' +
        icon("key") + "<span>检查备用文件</span></button><button class=\"button ghost\" type=\"button\" data-action=\"refresh-all\">" +
        icon("refresh") + "<span>重新检查</span></button></div></div>";
      return;
    }
    var missingDesc = target.available ?
      def.short + " 已启用，但目标位置尚无 keybox.xml。导入或获取一个 XML 并检查后，可以安装到当前主目标。" :
      def.short + " 已检测到已启用模块，但运行目录 " + def.dir + " 尚未就绪；本模块不会创建假目录，也不会显示或写入其他引擎。";
    el.innerHTML = '<div class="hero-card" data-state="missing"><div class="hero-top"><div class="hero-icon">' + icon("key") +
      '</div><div class="hero-copy"><p class="hero-kicker">' + escapeHtml(kicker) + '</p><h2 class="hero-title">' + escapeHtml(def.short + " 未安装 Keybox") + '</h2><p class="hero-desc">' +
      escapeHtml(missingDesc) + '</p></div></div><div class="hero-actions">' +
      (target.available ? '<button class="button primary" type="button" data-action="goto-import" data-target="' + key + '">' + icon("upload") + "<span>导入 Keybox</span></button>" : "") +
      '<button class="button ghost" type="button" data-action="refresh-all">' + icon("refresh") + "<span>重新检查</span></button></div></div>";
  }

  function heroTop(iconName, kicker, title, detail, stateKey) {
    return '<div class="hero-top"><div class="hero-icon">' + icon(iconName) + '</div><div class="hero-copy"><p class="hero-kicker">' +
      escapeHtml(kicker) + '</p><h2 class="hero-title">' + escapeHtml(title) + "</h2>" +
      (detail ? '<p class="hero-desc">' + escapeHtml(detail) + "</p>" : "") +
      '</div><span class="badge state-' + escapeHtml(stateKey) + '">' + escapeHtml(stateLabel(stateKey)) + "</span></div>";
  }

  function renderTargets() {
    var el = document.getElementById("target-list");
    if (!state.bridge) {
      el.innerHTML = emptyBlock("lock", "Root 未连接", "连接后会检测实际已启用的引擎，并只显示当前主目标。");
      return;
    }
    if (state.loading) {
      el.innerHTML = loadingBlock("正在检测已启用的引擎…");
      return;
    }
    if (!state.primaryTarget) {
      el.innerHTML = emptyBlock("alert", "未检测到已启用引擎", "只显示实际启用且受支持的主引擎；仅残留目录不会被当作已安装。");
      return;
    }
    el.innerHTML = [state.primaryTarget].map(function (key) {
      var def = TARGETS[key];
      var target = state.targets[key];
      var status = "loading";
      var label = "读取中";
      var actionLabel = "读取中";
      var disabled = true;
      var action = "goto-import";
      var targetPath = def.path;
      var note = "";
      if (!state.bridge) {
        status = "missing";
        label = "未连接";
        actionLabel = "不可用";
      } else if (target.available !== null && target.exists !== null) {
        if (!target.available) {
          if (key === "omk" && target.fallback) {
            var fallbackIns = target.fallback.inspection || Core.inspectKeyboxXml(target.fallback.xml, state.statusEntries);
            status = fallbackIns.state;
            label = "备用·" + stateLabel(status);
            actionLabel = "检查";
            disabled = false;
            action = "open-fallback";
            targetPath = target.fallback.path;
            note = "OMK 运行目录未就绪；检测到 bszip 内置备用文件（不是生效文件）";
          } else {
            status = "missing";
            label = "目录未就绪";
            actionLabel = "不可用";
          }
        } else if (target.error) {
          status = "invalid";
          label = "读取失败";
          actionLabel = "导入";
          disabled = false;
        } else if (!target.exists) {
          if (key === "omk" && target.fallback) {
            var fallbackIns2 = target.fallback.inspection || Core.inspectKeyboxXml(target.fallback.xml, state.statusEntries);
            status = fallbackIns2.state;
            label = "备用·" + stateLabel(status);
            actionLabel = "检查";
            disabled = false;
            action = "open-fallback";
            targetPath = target.fallback.path;
            note = "OMK 运行目录尚无 keybox.xml；检测到 bszip 内置备用文件（不是生效文件）";
          } else {
            status = "missing";
            label = "未安装";
            actionLabel = "导入";
            disabled = false;
          }
        } else {
          var ins = target.inspection || Core.inspectKeyboxXml(target.xml, state.statusEntries);
          status = ins.state;
          label = stateLabel(ins.state);
          actionLabel = "更换";
          disabled = false;
        }
      }
      return '<div class="target-card' + (key === "tricky" ? " is-active" : "") + '">' +
        '<div class="target-icon">' + icon(def.icon) + "</div>" +
        '<div class="target-copy"><p class="target-name">' + escapeHtml(def.full) + '</p><p class="target-path">' + breakablePath(targetPath) +
        "</p>" + (note ? '<p class="target-note">' + escapeHtml(note) + "</p>" : "") +
        '</div><div class="target-side">' + badge(status, label) +
        '<button class="button ' + (status === "missing" ? "soft" : "ghost") + ' small" type="button" data-action="' + action + '" data-target="' +
        key + '"' + (disabled ? " disabled" : "") + ">" + escapeHtml(actionLabel) + "</button></div></div>";
    }).join("");
  }

  function renderStatusCard() {
    var el = document.getElementById("status-list-card");
    var busy = state.statusBusy || state.statusLoading;
    var heading, detail;
    if (state.statusEntries) {
      if (state.statusSource === "bundled") {
        heading = "内置吊销列表快照";
        detail = "来自 Integrity Box v54 的 toolkit/status.json（" + state.statusEntries.size +
          " 条记录），不是实时在线数据；可点右侧手动在线更新。";
      } else {
        heading = "Google 吊销列表已缓存";
        detail = "更新于 " + formatUnix(state.statusMtime) + " · " + state.statusEntries.size +
          " 条记录 · " + formatBytes(state.statusBytes) + " · 仅在浏览器内离线比对证书序列号";
      }
    } else if (state.statusLoading) {
      heading = "正在读取本地吊销列表";
      detail = "稍候即可检查证书是否出现在 Google 状态列表中。";
    } else {
      heading = "尚未缓存吊销列表";
      detail = state.statusError ? "状态未知：" + state.statusError : "更新一次后，证书序列号比对可以离线工作。下载失败不会改动旧文件。";
    }
    el.innerHTML = '<div class="status-card"><div class="status-card-icon">' + icon("cloud") +
      '</div><div class="status-card-copy"><strong>' + escapeHtml(heading) + "</strong><p>" + escapeHtml(detail) +
      '</p></div><button class="button soft small" type="button" data-action="status-refresh"' + (busy ? " disabled" : "") + ">" +
      (busy ? '<span class="spinner"></span>' : icon("refresh")) + "<span>" + (state.statusEntries ? "更新列表" : "获取吊销列表") + "</span></button></div>";
  }

  function renderOverview() {
    renderConnection();
    renderBridgeBanner();
    renderHero();
    renderTargets();
    renderStatusCard();
    var refresh = document.getElementById("refresh-all");
    refresh.classList.toggle("spinning", state.refreshing);
    refresh.disabled = state.refreshing || !state.bridge;
  }

  async function loadStatus() {
    state.statusLoading = true;
    try {
      var raw = await readFileIfExists(STATUS_PATH);
      var ensureError = "";
      if (raw === null) {
        // First run: ask the backend to seed the offline snapshot that shipped
        // with this module. A network refresh remains a separate manual action.
        try {
          await runCtl("status ensure");
          raw = await readFileIfExists(STATUS_PATH);
        } catch (seedError) {
          ensureError = seedError && seedError.message ? seedError.message : String(seedError);
        }
      }
      if (raw === null) {
        state.statusEntries = null;
        state.statusSource = "";
        state.statusMtime = 0;
        state.statusBytes = 0;
        state.statusError = ensureError;
        return;
      }
      var parsed = Core.parseStatusList(raw);
      state.statusEntries = parsed;
      state.statusSource = String((await readFileIfExists(STATUS_SOURCE_PATH)) || "").trim();
      state.statusBytes = new Blob([raw]).size;
      state.statusError = "";
      var stat = await runExec("if [ -f " + Bridge.shellQuote(STATUS_PATH) + " ]; then stat -c '%Y' " + Bridge.shellQuote(STATUS_PATH) + "; fi");
      state.statusMtime = Number(String(stat.stdout || "").trim()) || 0;
    } catch (error) {
      state.statusEntries = null;
      state.statusSource = "";
      state.statusError = error && error.message ? error.message : String(error);
    } finally {
      state.statusLoading = false;
    }
  }

  async function detectTargetDirs() {
    var command = TARGET_ORDER.map(function (key) {
      return "if [ -d " + Bridge.shellQuote(TARGETS[key].dir) + " ]; then printf '1\\n'; else printf '0\\n'; fi";
    }).join("; ");
    var result = await runExec(command);
    if (result.code !== 0) throw resultError(result);
    return String(result.stdout || "").split(/\r?\n/).map(function (line) { return line.trim(); });
  }

  async function loadEngines() {
    state.engineError = "";
    try {
      var output = await runCtl("engines");
      var installed = [];
      var reasons = {};
      String(output || "").split(/\r?\n/).forEach(function (line) {
        if (!line.trim()) return;
        var separator = line.indexOf("|");
        var key = separator === -1 ? line.trim() : line.slice(0, separator).trim();
        var reason = separator === -1 ? "" : line.slice(separator + 1).trim();
        if (!TARGETS[key]) return;
        if (installed.indexOf(key) === -1) installed.push(key);
        if (!reasons[key]) reasons[key] = [];
        if (reason && reasons[key].indexOf(reason) === -1) reasons[key].push(reason);
      });
      state.installedEngines = installed;
      state.engineReasons = reasons;
      var prefRaw = String((await readFileIfExists(PRIMARY_PREF_PATH)) || "").trim();
      var pref = installed.indexOf(prefRaw) !== -1 ? prefRaw : "";
      state.primaryPreference = pref;
      // A saved choice wins only while that engine is still installed.
      // Automatic mode uses OMK first, then Tricky Store, then TEE SIM.
      if (pref) state.primaryTarget = pref;
      else if (installed.indexOf("omk") !== -1) state.primaryTarget = "omk";
      else if (installed.indexOf("tricky") !== -1) state.primaryTarget = "tricky";
      else if (installed.indexOf("teesim") !== -1) state.primaryTarget = "teesim";
      else state.primaryTarget = null;
      if (state.primaryTarget) state.selectedTarget = state.primaryTarget;
    } catch (error) {
      state.installedEngines = [];
      state.engineReasons = {};
      state.primaryTarget = null;
      state.primaryPreference = "";
      state.engineError = error && error.message ? error.message : String(error);
      throw error;
    }
  }

  async function loadTargets() {
    var dirs = await detectTargetDirs();
    await Promise.all(TARGET_ORDER.map(async function (key, index) {
      var available = dirs[index] === "1";
      var xml = null;
      var error = "";
      if (available) {
        try {
          xml = await readFileIfExists(TARGETS[key].path);
        } catch (e) {
          error = e && e.message ? e.message : String(e);
          xml = null;
        }
      }
      var fallback = null;
      if (key === "omk" && xml === null) {
        try {
          var bundledXml = await readFileIfExists(OMK_BUNDLED_PATH);
          if (bundledXml !== null) {
            fallback = {
              path: OMK_BUNDLED_PATH,
              xml: bundledXml,
              inspection: Core.inspectKeyboxXml(bundledXml, state.statusEntries)
            };
          }
        } catch (e) {
          fallback = null;
        }
      }
      state.targets[key] = {
        available: available,
        exists: available ? xml !== null : false,
        xml: xml,
        inspection: xml !== null ? Core.inspectKeyboxXml(xml, state.statusEntries) : null,
        error: error,
        fallback: fallback
      };
    }));
  }

  function recomputeInspections() {
    TARGET_ORDER.forEach(function (key) {
      var target = state.targets[key];
      if (target && target.xml !== null && target.xml !== undefined) {
        target.inspection = Core.inspectKeyboxXml(target.xml, state.statusEntries);
      }
      if (target && target.fallback) {
        target.fallback.inspection = Core.inspectKeyboxXml(target.fallback.xml, state.statusEntries);
      }
    });
  }

  async function refreshAll(initial) {
    if (!state.bridge) {
      state.loading = false;
      renderOverview();
      return;
    }
    if (state.refreshing) return;
    state.refreshing = true;
    if (initial) state.loading = true;
    renderOverview();
    try {
      await loadStatus();
      await loadEngines();
      await loadAutoUpdateStatus();
      await loadTargets();
      renderOverview();
      renderLocal();
      await loadBackups(false);
    } catch (error) {
      showToast(error && error.message ? error.message : String(error), "error");
    } finally {
      state.loading = false;
      state.refreshing = false;
      renderOverview();
      renderBackups();
      renderSettings();
    }
    if (!state.localLoaded && !state.localLoading) scanLocal(false);
    if (state.activeTab === "settings") loadSettingsData();
  }

  async function refreshStatus(button) {
    if (state.statusBusy || !state.bridge) return;
    state.statusBusy = true;
    renderStatusCard();
    renderHero();
    try {
      await runCtl("status refresh");
      await loadStatus();
      recomputeInspections();
      renderOverview();
      renderLocal();
      if (review) {
        review.inspection = Core.inspectKeyboxXml(review.candidate.xml, state.statusEntries);
        review.riskAccepted = false;
        renderReview();
      }
      showToast(state.statusEntries ? "Google 吊销列表已更新。" : "命令结束，但无法解析状态列表。", state.statusEntries ? "success" : "error");
    } catch (error) {
      showToast("吊销列表更新失败：" + (error && error.message ? error.message : String(error)), "error");
    } finally {
      state.statusBusy = false;
      renderOverview();
    }
  }

  function parseNumber(value) {
    var number = Number(value);
    return isFinite(number) && number >= 0 ? number : 0;
  }

  // Valid files first; every other state keeps the original scan order.
  function sortLocalItems() {
    state.localItems.sort(function (a, b) {
      var av = localItemState(a).state === "valid" ? 0 : 1;
      var bv = localItemState(b).state === "valid" ? 0 : 1;
      if (av !== bv) return av - bv;
      return (a.order || 0) - (b.order || 0);
    });
  }

  async function scanLocal(showNotice) {
    if (!state.bridge || state.localLoading) return;
    state.localLoading = true;
    state.localError = "";
    renderLocal();
    try {
      var output = await runCtl("scan");
      var seen = {};
      var items = [];
      String(output || "").split(/\r?\n/).forEach(function (line) {
        line = line.trim();
        if (!line) return;
        var separator = line.indexOf("|");
        var size = separator === -1 ? 0 : parseNumber(line.slice(0, separator).trim());
        var path = separator === -1 ? line : line.slice(separator + 1);
        if (path.charAt(0) !== "/" || !/\.xml$/i.test(path) || seen[path]) return;
        seen[path] = true;
        items.push({
          size: size,
          path: path,
          name: path.slice(path.lastIndexOf("/") + 1),
          order: items.length,
          xml: undefined,
          error: ""
        });
      });
      state.localItems = items.slice(0, LOCAL_LIMIT);
      state.localLoaded = true;
      renderLocal();
      if (showNotice) showToast("扫描完成：发现 " + items.length + " 个 XML 文件。", "success");

      var snapshot = state.localItems.slice();
      for (var i = 0; i < snapshot.length; i++) {
        var item = snapshot[i];
        try {
          item.xml = await readFileIfExists(item.path);
          if (item.xml === null) item.error = "文件已不存在";
        } catch (error) {
          item.error = error && error.message ? error.message : String(error);
        }
        sortLocalItems();
        renderLocal();
      }
      state.localLoading = false;
      sortLocalItems();
      renderLocal();
    } catch (error) {
      state.localError = error && error.message ? error.message : String(error);
      state.localLoading = false;
      renderLocal();
      if (showNotice) showToast("扫描失败：" + state.localError, "error");
    }
  }

  function localItemState(item) {
    if (item.error) return { state: "invalid", label: "读取失败" };
    if (item.xml === undefined) return { state: "loading", label: "读取中" };
    if (item.xml === null) return { state: "invalid", label: "已不存在" };
    if (!item._inspection || item._inspectionStatus !== state.statusEntries) {
      item._inspection = Core.inspectKeyboxXml(item.xml, state.statusEntries);
      item._inspectionStatus = state.statusEntries;
    }
    var inspection = item._inspection;
    return { state: inspection.state, label: stateLabel(inspection.state), inspection: inspection };
  }

  function renderLocal() {
    var el = document.getElementById("local-list");
    var rescan = document.getElementById("rescan-local");
    if (rescan) rescan.textContent = state.localLoading ? "扫描中…" : "重新扫描";
    if (!state.bridge) {
      el.innerHTML = emptyBlock("lock", "Root 未连接", "连接 Root WebUI 后会扫描 Download 目录。");
      return;
    }
    if (state.localError) {
      el.innerHTML = emptyBlock("alert", "扫描失败", state.localError);
      return;
    }
    if (state.localLoading && !state.localItems.length) {
      el.innerHTML = loadingBlock("正在扫描 Download…");
      return;
    }
    if (!state.localItems.length) {
      el.innerHTML = emptyBlock("folder", "Download 里没有 XML", "把 Keybox XML 放进 Download 后点击“重新扫描”，也可以直接选择任意位置的文件。");
      return;
    }
    el.innerHTML = state.localItems.map(function (item, index) {
      var info = localItemState(item);
      var blocked = item.xml === undefined || item.xml === null || item.error || !state.primaryTarget;
      return '<div class="local-item"><div class="file-icon">' + icon("file") +
        '</div><div class="item-copy"><p class="item-name">' + escapeHtml(item.name) +
        '</p><p class="item-sub" title="' + escapeHtml(item.path) + '">' + escapeHtml(item.path) +
        '</p><div class="item-meta-line">' + badge(info.state, info.label) + '<span class="item-size">' + formatBytes(item.size) +
        '</span></div></div><div class="item-actions">' +
        '<button class="text-danger" type="button" data-action="delete-local" data-index="' + index + '" aria-label="删除文件 ' + escapeHtml(item.name) + '">' + icon("trash") + "删除文件</button>" +
        '<button class="button soft small" type="button" data-action="open-local" data-index="' + index + '"' +
        (blocked ? " disabled" : "") + ">检查 / 安装</button></div></div>";
    }).join("");
  }

  async function openLocalItem(index) {
    if (!state.primaryTarget) {
      showToast("未检测到已启用的 Keybox 引擎，无法安装。请先安装并启用 OMK、Tricky Store 或 TEE SIM。", "error");
      return;
    }
    var item = state.localItems[index];
    if (!item) return;
    if (item.xml === undefined || item.xml === null) {
      try {
        item.xml = await readFileIfExists(item.path);
        if (item.xml === null) item.error = "文件已不存在";
      } catch (error) {
        item.error = error && error.message ? error.message : String(error);
      }
      renderLocal();
    }
    if (item.error || item.xml === null || item.xml === undefined) {
      showToast(item.error || "无法读取该文件。", "error");
      return;
    }
    openReview({
      xml: item.xml,
      path: item.path,
      label: item.name,
      origin: "local",
      persisted: true,
      size: item.size
    });
  }

  async function deleteLocalFile(index) {
    var item = state.localItems[index];
    if (!item || !item.path) return;
    var path = item.path;
    if (path.charAt(0) !== "/" || path.indexOf("..") !== -1 || !/\.xml$/.test(path)) {
      showToast("文件路径无效。", "error");
      return;
    }
    var first = await confirmDanger({
      eyebrow: "DELETE LOCAL FILE",
      title: "删除这个 XML 文件？",
      message: "只会删除 Download 目录中的这个文件，不会改动任何已安装的 Keybox 或备份。删除后无法撤销。",
      detail: path,
      confirmLabel: "继续删除"
    });
    if (!first) return;
    var second = await confirmDanger({
      eyebrow: "CONFIRM AGAIN",
      title: "再次确认删除文件",
      message: "这是第二次确认。确定要从 Download 中永久删除这个文件吗？",
      detail: path,
      confirmLabel: "确认删除"
    });
    if (!second) return;
    try {
      await runCtl("delete-local " + Bridge.shellQuote(path));
      var position = state.localItems.indexOf(item);
      if (position !== -1) state.localItems.splice(position, 1);
      renderLocal();
      showToast("文件已删除：" + item.name, "success");
    } catch (error) {
      showToast("删除文件失败：" + (error && error.message ? error.message : String(error)), "error");
    }
  }

  function openBundledOmk() {
    var fallback = state.targets.omk && state.targets.omk.fallback;
    if (!fallback) {
      showToast("未找到 OMK 模块内置备用文件，请重新扫描。", "error");
      return;
    }
    openReview({
      xml: fallback.xml,
      path: fallback.path,
      label: "bszip 内置 OMK Keybox（备用，不是已生效文件）",
      origin: "bundled",
      persisted: true,
      size: new Blob([fallback.xml]).size
    }, "tricky");
  }

  function renderOnline() {
    var el = document.getElementById("online-list");
    if (!state.bridge) {
      el.innerHTML = emptyBlock("lock", "Root 未连接", "在线下载只通过模块的 Root shell 完成，普通浏览器无法暂存文件。");
      return;
    }
    el.innerHTML = ONLINE_SOURCES.map(function (source) {
      var busy = state.onlineBusy === source.id;
      var disabled = state.onlineBusy && !busy;
      var message = state.onlineMessages[source.id];
      return '<article class="source-card' + (source.thirdParty ? " third-party" : "") + '"><div class="source-head"><div class="source-icon">' +
        icon(source.icon) + '</div><div class="source-title-wrap"><h3 class="source-title">' + escapeHtml(source.name) +
        '</h3><span class="source-tag">' + escapeHtml(source.tag) + "</span></div>" +
        (source.thirdParty ? '<span class="source-warning">' + icon("alert") + "第三方</span>" : "") + "</div>" +
        '<p class="source-desc">' + escapeHtml(source.description) + '</p><ul class="source-points">' +
        source.points.map(function (point) { return "<li>" + escapeHtml(point) + "</li>"; }).join("") +
        '</ul><div class="source-footer"><button class="button ' + (source.thirdParty ? "ghost" : "soft") +
        '" type="button" data-action="' + (source.id === "tricky-addon" ? "open-repo" : "download-source") +
        '" data-source="' + source.id + '"' + (busy || disabled ? " disabled" : "") + ">" +
        (busy ? '<span class="spinner"></span>' : icon(source.icon)) + "<span>" + (busy ? "正在获取…" : escapeHtml(source.actionLabel)) + "</span></button>" +
        (message ? '<p class="source-status ' + (message.kind === "error" ? "error" : "") + '">' + escapeHtml(message.text) + "</p>" : "") +
        "</div></article>";
    }).join("");
  }

  async function downloadSource(sourceId) {
    if (state.onlineBusy) return;
    var path = DOWNLOAD_PATHS[sourceId];
    var source = ONLINE_SOURCES.filter(function (item) { return item.id === sourceId; })[0];
    if (!path || !source) return;
    state.onlineBusy = sourceId;
    state.onlineMessages[sourceId] = { kind: "info", text: "正在下载并解码到私有暂存区，不会自动安装…" };
    renderOnline();
    var candidate = null;
    var failure = null;
    try {
      await runCtl("download " + sourceId);
      var xml = await readFileIfExists(path);
      if (xml === null) throw new Error("下载命令结束，但暂存文件不存在。");
      candidate = {
        xml: xml,
        path: path,
        label: source.name,
        origin: "download",
        persisted: true,
        size: xml.length
      };
      state.onlineMessages[sourceId] = { kind: "success", text: "已保存到私有暂存区。请在检查弹层中确认是否安装。" };
    } catch (error) {
      failure = error && error.message ? error.message : String(error);
      state.onlineMessages[sourceId] = { kind: "error", text: failure };
    } finally {
      state.onlineBusy = null;
      renderOnline();
    }
    if (failure) showToast(source.name + " 获取失败：" + failure, "error");
    else if (candidate) openReview(candidate);
  }

  function stopRepoHandshake() {
    if (repoHandshakeTimer !== null) {
      clearInterval(repoHandshakeTimer);
      repoHandshakeTimer = null;
    }
  }

  function startRepoHandshake() {
    stopRepoHandshake();
    if (!repoIframe || !repoIframe.contentWindow) return;
    var sendHandshake = function () {
      try { repoIframe.contentWindow.postMessage({ type: "handshake" }, REPO_ORIGIN); } catch (e) {}
    };
    sendHandshake();
    repoHandshakeTimer = setInterval(sendHandshake, 500);
  }

  function openRepository() {
    var root = document.getElementById("modal-root");
    if (!root) return;
    closeRepository();
    root.innerHTML = '<div class="modal-backdrop repo-embed-backdrop" id="repo-embed-backdrop">' +
      '<section class="sheet repo-embed-sheet" role="dialog" aria-modal="true" aria-label="Tricky Addon Keybox Repository">' +
      '<div class="sheet-handle"></div><div class="sheet-head"><div class="sheet-title-wrap">' +
      '<p class="eyebrow">THIRD-PARTY REPOSITORY</p><h2 class="sheet-title">Tricky Addon Keybox Repository</h2>' +
      '<p class="sheet-subtitle">在内嵌页面中选择 Keybox；点击下载后将自动返回 WebUI 并进入本机检查流程。</p></div>' +
      '<button class="sheet-close" type="button" data-action="close-repo" aria-label="关闭">' + icon("close") + '</button></div>' +
      '<iframe id="repo-embed-frame" class="repo-embed-frame" src="' + escapeHtml(REPO_URL) + '" title="Tricky Addon Keybox Repository" ' +
      'referrerpolicy="no-referrer" allow="clipboard-read; clipboard-write"></iframe>' +
      '<div class="sheet-actions"><button class="button ghost" type="button" data-action="close-repo">返回 WebUI</button></div>' +
      '</section></div>';
    repoIframe = document.getElementById("repo-embed-frame");
    if (repoIframe) repoIframe.addEventListener("load", startRepoHandshake);
    repoMessageHandler = handleRepoMessage;
    window.addEventListener("message", repoMessageHandler);
  }

  function closeRepository() {
    stopRepoHandshake();
    if (repoMessageHandler) {
      window.removeEventListener("message", repoMessageHandler);
      repoMessageHandler = null;
    }
    repoIframe = null;
    var root = document.getElementById("modal-root");
    if (root) root.innerHTML = "";
  }

  async function handleRepoMessage(event) {
    if (event.origin !== REPO_ORIGIN || !repoIframe || event.source !== repoIframe.contentWindow) return;
    var message = event.data;
    if (!message || typeof message !== "object") return;
    if (message.type === "handshake_ack") {
      stopRepoHandshake();
      return;
    }
    if (message.type === "error") {
      closeRepository();
      showToast("仓库下载失败：" + String(message.identity || message.error || "未知错误"), "error");
      return;
    }
    if (message.type !== "download" || typeof message.url !== "string") return;

    var downloadUrl;
    try {
      downloadUrl = new URL(message.url, REPO_URL);
      if (downloadUrl.protocol !== "https:" || downloadUrl.origin !== REPO_ORIGIN) {
        throw new Error("下载地址不属于可信仓库域名。");
      }
    } catch (error) {
      closeRepository();
      showToast("仓库返回的下载地址无效：" + (error.message || String(error)), "error");
      return;
    }

    closeRepository();
    showToast("已选择 Keybox，正在返回 WebUI 并获取文件…", "info");
    try {
      var response = await fetch(downloadUrl.href, { method: "GET", credentials: "omit", cache: "no-store" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      var xml = await response.text();
      if (!xml || !xml.trim()) throw new Error("仓库返回了空文件。");
      var bytes = new TextEncoder().encode(xml);
      if (bytes.length > MAX_XML_BYTES) throw new Error("Keybox XML 超过 1 MiB 限制。");
      var stagedPath = await stageImport(bytes);
      openReview({
        xml: xml,
        path: stagedPath,
        label: "Tricky Addon Keybox Repository",
        origin: "repo",
        persisted: true,
        size: bytes.length
      });
    } catch (error) {
      showToast("获取仓库 Keybox 失败：" + (error && error.message ? error.message : String(error)), "error");
    }
  }

  async function loadBackups(showNotice) {
    if (!state.bridge) {
      state.backups = [];
      state.backupsLoaded = true;
      renderBackups();
      return;
    }
    state.backupsLoading = true;
    state.backupsError = "";
    renderBackups();
    try {
      var output = await runCtl("list-backups");
      var items = [];
      String(output || "").split(/\r?\n/).forEach(function (line) {
        if (!line.trim()) return;
        var parts = line.split("|");
        if (parts.length < 4 || !TARGETS[parts[0]]) return;
        items.push({
          target: parts[0],
          size: parseNumber(parts[1]),
          mtime: parseNumber(parts[2]),
          name: parts.slice(3).join("|")
        });
      });
      items.sort(function (a, b) { return b.mtime - a.mtime; });
      state.backups = items;
      state.backupsLoaded = true;
      if (showNotice) showToast("备份列表已刷新。", "success");
    } catch (error) {
      state.backupsError = error && error.message ? error.message : String(error);
      if (showNotice) showToast("读取备份失败：" + state.backupsError, "error");
    } finally {
      state.backupsLoading = false;
      renderBackups();
    }
  }

  function renderBackups() {
    var summary = document.getElementById("backup-summary");
    var el = document.getElementById("backup-list");
    var visibleBackups = state.backups.filter(function (item) { return item.target === state.primaryTarget; });
    var totalBytes = visibleBackups.reduce(function (sum, item) { return sum + item.size; }, 0);
    var targetsWithBackups = {};
    visibleBackups.forEach(function (item) { targetsWithBackups[item.target] = true; });
    summary.innerHTML = '<div class="summary-stat"><strong>' + visibleBackups.length +
      '</strong><span>备份快照</span></div><div class="summary-stat"><strong>' + formatBytes(totalBytes) +
      '</strong><span>占用空间</span></div><div class="summary-stat"><strong>' + Object.keys(targetsWithBackups).length +
      "</strong><span>可回滚目标</span></div>";

    if (!state.bridge) {
      el.innerHTML = emptyBlock("lock", "Root 未连接", "连接后才能读取私有备份目录。");
      return;
    }
    if (state.backupsLoading && !visibleBackups.length) {
      el.innerHTML = loadingBlock("正在读取备份…");
      return;
    }
    if (state.backupsError && !visibleBackups.length) {
      el.innerHTML = emptyBlock("alert", "备份读取失败", state.backupsError);
      return;
    }
    if (!visibleBackups.length) {
      el.innerHTML = emptyBlock("archive", "当前主目标还没有备份", state.primaryTarget ? "只显示当前主引擎的快照；第一次覆盖已有 Keybox 或恢复备份前，旧文件会自动出现在这里。" : "未检测到已启用引擎，因此没有可管理的主目标备份。");
      return;
    }
    el.innerHTML = visibleBackups.map(function (item) {
      var def = TARGETS[item.target];
      return '<div class="backup-item"><div class="backup-icon">' + icon("archive") +
        '</div><div class="item-copy"><p class="item-name">' + escapeHtml(item.name) +
        '</p><p class="item-sub">' + escapeHtml(def.short) + " · " + escapeHtml(formatUnix(item.mtime)) + " · " + formatBytes(item.size) +
        '</p></div><div class="item-actions">' +
        '<button class="text-danger" type="button" data-action="delete-backup" data-target="' + item.target +
        '" data-name="' + escapeHtml(item.name) + '" aria-label="删除备份 ' + escapeHtml(item.name) + '">' + icon("trash") + "删除备份</button>" +
        '<button class="button soft small" type="button" data-action="restore-backup" data-target="' + item.target +
        '" data-name="' + escapeHtml(item.name) + '">恢复备份</button></div></div>';
    }).join("");
  }

  async function deleteBackup(targetKey, name) {
    if (!TARGETS[targetKey] || targetKey !== state.primaryTarget || !/^[A-Za-z0-9._-]+\.xml$/.test(name || "") || name.indexOf("..") !== -1) {
      showToast("备份目标或文件名无效。", "error");
      return;
    }
    var first = await confirmDanger({
      eyebrow: "DELETE SNAPSHOT",
      title: "删除这份备份？",
      message: "删除后无法撤销，也不能再从这份快照恢复。当前已安装的 Keybox 不会受影响。",
      detail: name,
      confirmLabel: "继续删除"
    });
    if (!first) return;
    var second = await confirmDanger({
      eyebrow: "CONFIRM AGAIN",
      title: "再次确认删除",
      message: "这是第二次确认。确定要永久删除这份备份吗？",
      detail: name,
      confirmLabel: "确认删除"
    });
    if (!second) return;
    try {
      await runCtl("delete-backup " + targetKey + " " + Bridge.shellQuote(name));
      await loadBackups(false);
      showToast("备份已删除。", "success");
    } catch (error) {
      showToast("删除备份失败：" + (error && error.message ? error.message : String(error)), "error");
    }
  }

  async function restoreBackup(targetKey, name) {
    if (!TARGETS[targetKey] || !name) return;
    if (targetKey !== state.primaryTarget) {
      showToast("该备份不属于当前主目标，已隐藏且不会恢复。", "error");
      return;
    }
    try {
      var xml = await readFileIfExists(BACKUP_ROOT + "/" + targetKey + "/" + name);
      if (xml === null) throw new Error("备份文件已不存在，请刷新列表。");
      openReview({
        xml: xml,
        path: BACKUP_ROOT + "/" + targetKey + "/" + name,
        label: name,
        origin: "backup",
        persisted: true,
        mode: "restore",
        forcedTarget: targetKey,
        backupName: name,
        size: new Blob([xml]).size
      });
    } catch (error) {
      showToast("无法读取备份：" + (error && error.message ? error.message : String(error)), "error");
    }
  }

  async function handleFilePick(event) {
    var input = event.target;
    var file = input.files && input.files[0];
    input.value = "";
    if (!file) return;
    if (!/\.xml$/i.test(file.name || "")) {
      showToast("请选择扩展名为 .xml 的 Keybox 文件。", "error");
      return;
    }
    if (!file.size || file.size > MAX_XML_BYTES) {
      showToast(file.size ? "文件超过 1 MiB 上限。" : "所选文件为空。", "error");
      return;
    }
    try {
      var buffer = await file.arrayBuffer();
      var bytes = new Uint8Array(buffer);
      var xml = new TextDecoder("utf-8").decode(bytes);
      if (!xml.trim()) throw new Error("所选文件为空。");
      openReview({
        xml: xml,
        bytes: bytes,
        path: "",
        label: file.name,
        origin: "picker",
        persisted: false,
        size: bytes.length
      });
    } catch (error) {
      showToast("无法读取所选文件：" + (error && error.message ? error.message : String(error)), "error");
    }
  }

  function chooseTarget(preferred) {
    var installed = state.installedEngines || [];
    if (preferred && installed.indexOf(preferred) !== -1 && state.targets[preferred] && state.targets[preferred].available) return preferred;
    if (state.primaryTarget && targetReady(state.primaryTarget)) return state.primaryTarget;
    if (state.selectedTarget && installed.indexOf(state.selectedTarget) !== -1 && state.targets[state.selectedTarget] && state.targets[state.selectedTarget].available) return state.selectedTarget;
    for (var i = 0; i < installed.length; i++) {
      if (targetReady(installed[i])) return installed[i];
    }
    return state.primaryTarget || preferred || state.selectedTarget || "";
  }

  function openReview(candidate, preferredTarget) {
    if (scoopPicker) scoopPicker = null;
    var mode = candidate.mode === "restore" ? "restore" : "install";
    var target = mode === "restore" ? candidate.forcedTarget : chooseTarget(preferredTarget);
    var previewText = "";
    var previewError = "";
    try {
      previewText = Core.sanitizeXmlPreview(candidate.xml);
    } catch (error) {
      previewError = error && error.message ? error.message : String(error);
    }
    review = {
      candidate: candidate,
      inspection: Core.inspectKeyboxXml(candidate.xml, state.statusEntries),
      mode: mode,
      target: target,
      refresh: true,
      riskAccepted: false,
      error: "",
      busy: false,
      previewText: previewText,
      previewError: previewError
    };
    document.body.classList.add("modal-open");
    renderReview();
  }

  function closeReview() {
    if (review && review.busy) return;
    review = null;
    document.getElementById("modal-root").innerHTML = "";
    document.body.classList.remove("modal-open");
  }

  function keyKindLabel(kind) {
    if (kind === "sec1-ec") return "SEC1 EC";
    if (kind === "pkcs8") return "PKCS#8 / 其他";
    if (kind === "unknown") return "未知 PEM 类型";
    return "未找到";
  }

  function assessReview() {
    var ins = review.inspection;
    var meta = ins.metadata || {};
    var warnings = [];
    var blocking = [];
    if (ins.state === "invalid") {
      blocking.push(ins.detail || "无法解析为包含证书的 Keybox XML。");
      return { warnings: warnings, blocking: blocking };
    }
    if (!meta.privateKeyCount) {
      blocking.push("未找到 PrivateKey 条目。没有私钥的证书文件无法用于 attestation，已阻止安装。");
    }
    if (ins.state === "revoked") warnings.push("证书序列号已命中当前 Google 吊销列表，该 Keybox 通常不可用。");
    else if (ins.state === "expired") warnings.push("证书链已经过期，通常不应再安装。");
    else if (ins.state === "unknown") warnings.push("状态无法完全确认：" + (ins.detail || "可能缺少吊销列表或部分证书无法解析。"));

    if (meta.privateKeyKind === "pkcs8") {
      warnings.push("检测到 PKCS#8 或其他非 SEC1 私钥。上游 key.sh 的注释指出部分目标可能只接受 SEC1 EC（BEGIN EC PRIVATE KEY）；请确认你的目标确实支持。");
    } else if (meta.privateKeyKind === "unknown") {
      warnings.push("私钥 PEM 类型未被识别，无法确认目标模块是否支持。");
    }
    if (review.target === "tricky" && ins.certificateCount && ins.certificateCount < 3) {
      warnings.push("该文件的 Certificate 条目只有 " + ins.certificateCount + " 项；上游 key.sh 对 Tricky Store 要求至少 3 项。");
    }
    return { warnings: warnings, blocking: blocking };
  }

  function targetReady(key) {
    return !!(key && state.installedEngines.indexOf(key) !== -1 && state.targets[key] && state.targets[key].available === true);
  }

  function reviewCanSubmit() {
    if (!review || review.busy) return false;
    var assessment = assessReview();
    if (assessment.blocking.length) return false;
    if (!review.target || !targetReady(review.target)) return false;
    if (assessment.warnings.length && !review.riskAccepted) return false;
    return true;
  }

  function reviewMetaRow(label, value) {
    return '<div class="meta-row"><span>' + escapeHtml(label) + "</span><strong>" + escapeHtml(value) + "</strong></div>";
  }

  function renderReview() {
    var root = document.getElementById("modal-root");
    if (!review) {
      root.innerHTML = "";
      return;
    }
    var ins = review.inspection;
    var meta = ins.metadata || {};
    var assessment = assessReview();
    var isRestore = review.mode === "restore";
    var targetDef = TARGETS[review.target];
    var busy = review.busy;
    var metaRows = [];
    metaRows.push(reviewMetaRow("到期时间", ins.expiry ? formatDate(ins.expiry) : "未知"));
    metaRows.push(reviewMetaRow("剩余时间", ins.remainingDays === null || ins.remainingDays === undefined ? "未知" :
      (ins.remainingDays <= 0 ? "已过期" : "约 " + ins.remainingDays + " 天")));
    metaRows.push(reviewMetaRow("证书链", ins.certificateCount ? ins.certificateCount + " 个 Certificate" : "未找到"));
    metaRows.push(reviewMetaRow("证书序列号", ins.serials && ins.serials.length ? ins.serials.length + " 个不重复序列号" : "无法提取"));
    metaRows.push(reviewMetaRow("私钥", keyKindLabel(meta.privateKeyKind) + (meta.privateKeyCount ? "（内容已隐藏）" : "")));
    metaRows.push(reviewMetaRow("DeviceID", meta.deviceIds && meta.deviceIds.length ? meta.deviceIds.join(", ") : "未提供"));
    metaRows.push(reviewMetaRow("Key 算法", meta.keyAlgorithms && meta.keyAlgorithms.length ? meta.keyAlgorithms.join(" / ") : "未提供"));
    metaRows.push(reviewMetaRow("证书格式", meta.certificateFormats && meta.certificateFormats.length ? meta.certificateFormats.join(" / ") : "未提供 / 原始 Base64"));

    var destinations = "";
    if (isRestore) {
      destinations = '<div class="dest-options"><div class="dest-option selected"><span class="dest-radio"></span><div class="dest-copy"><strong>' +
        escapeHtml(targetDef.full) + "</strong><code>" + breakablePath(targetDef.path) + '</code></div><span class="dest-badge">' +
        (targetReady(review.target) ? "恢复目标" : "目录未就绪") + "</span></div></div>";
    } else {
      var destinationKeys = state.primaryTarget ? [state.primaryTarget] : [];
      destinations = '<div class="dest-options" role="radiogroup" aria-label="安装目标">' + destinationKeys.map(function (key) {
        var def = TARGETS[key];
        var ready = targetReady(key);
        var selected = review.target === key;
        return '<button class="dest-option' + (selected ? " selected" : "") + '" type="button" role="radio" aria-checked="' +
          (selected ? "true" : "false") + '" data-action="select-dest" data-target="' + key + '"' + (busy || !ready ? " disabled" : "") +
          '><span class="dest-radio"></span><div class="dest-copy"><strong>' + escapeHtml(def.full) + "</strong><code>" +
          breakablePath(def.path) + '</code></div><span class="dest-badge">' + (ready ? (selected ? "已选择" : "可用") : "目录未就绪") + "</span></button>";
      }).join("") + "</div>";
      if (!destinationKeys.some(targetReady)) {
        var destinationMessage = state.primaryTarget ? "当前只显示主目标 " + TARGETS[state.primaryTarget].short + "，但它的运行目录未就绪，无法写入；不会自动切换到其它引擎，也不会创建假目录。" : "未检测到已启用的主引擎，无法安装。";
        destinations += '<div class="notice red">' + icon("alert") + "<p>" + escapeHtml(destinationMessage) + "</p></div>";
      }
    }

    var confirmLabel;
    if (busy) confirmLabel = '<span class="spinner"></span><span>处理中…</span>';
    else if (isRestore) confirmLabel = icon("refresh") + "<span>恢复此备份</span>";
    else if (targetDef) confirmLabel = icon("check") + "<span>安装到 " + escapeHtml(targetDef.short) + "</span>";
    else confirmLabel = icon("alert") + "<span>没有可用目标</span>";
    var confirmClass = assessment.warnings.length ? "button danger" : "button primary";
    var riskHtml = assessment.warnings.length ? '<label class="check-row risk"><input id="opt-risk" type="checkbox"' +
      (review.riskAccepted ? " checked" : "") + (busy ? " disabled" : "") +
      '><span>我已阅读以上警告，了解该文件可能已吊销、过期或与目标不兼容，仍要继续。</span></label>' : "";
    var blockingHtml = assessment.blocking.length ? '<div class="notice red">' + icon("alert") + "<div><strong>已阻止安装</strong><p>" +
      assessment.blocking.map(escapeHtml).join(" ") + "</p></div></div>" : "";
    var warningHtml = assessment.warnings.length ? '<div class="warning-box"><strong>需要你的明确确认</strong><ul>' +
      assessment.warnings.map(function (item) { return "<li>" + escapeHtml(item) + "</li>"; }).join("") + "</ul></div>" : "";
    var previewHtml = review.previewError ? '<details class="preview-block"><summary>无法生成 XML 预览</summary><pre class="xml-preview">' +
      escapeHtml(review.previewError) + "</pre></details>" : '<details class="preview-block"><summary>查看已脱敏 XML 预览（私钥内容已隐藏）</summary><pre class="xml-preview">' +
      escapeHtml(review.previewText) + "</pre></details>";
    var errorHtml = review.error ? '<div class="modal-error">' + escapeHtml(review.error) + "</div>" : "";
    var actionWord = isRestore ? "恢复后" : "安装后";

    root.innerHTML = '<div class="modal-backdrop" data-role="review-backdrop"><section class="sheet" role="dialog" aria-modal="true" aria-labelledby="review-title">' +
      '<div class="sheet-handle"></div><div class="sheet-head"><div class="sheet-title-wrap"><p class="eyebrow">' +
      (isRestore ? "RESTORE SNAPSHOT" : "VERIFY BEFORE WRITE") + '</p><h2 class="sheet-title" id="review-title">' +
      (isRestore ? "检查并恢复备份" : "检查并安装 Keybox") + '</h2><p class="sheet-subtitle">' +
      escapeHtml(review.candidate.label || "所选文件") + (review.candidate.path ? " · " + breakablePath(review.candidate.path) : "") +
      '</p></div><button class="sheet-close" type="button" data-action="close-modal" aria-label="关闭"' + (busy ? " disabled" : "") + ">" + icon("close") + "</button></div>" +
      '<div class="verification state-' + escapeHtml(ins.state) + '"><div class="verification-icon">' +
      icon(ins.state === "valid" ? "check" : ins.state === "revoked" || ins.state === "expired" || ins.state === "invalid" ? "alert" : "info") +
      '</div><div class="verification-copy"><strong>' + escapeHtml(stateLabel(ins.state)) + '</strong><p>' + escapeHtml(ins.detail || "") + "</p></div></div>" +
      blockingHtml + '<div class="meta-grid">' + metaRows.join("") + "</div>" + warningHtml +
      '<div class="review-section"><span class="review-label">' + (isRestore ? "恢复目标" : "安装到哪个目标？") + "</span>" + destinations + "</div>" +
      '<label class="check-row"><input id="opt-refresh" type="checkbox"' + (review.refresh ? " checked" : "") + (busy ? " disabled" : "") +
      '><span>' + actionWord + '停止 Google Play 服务、Play 商店与 GMS（com.google.android.gms / unstable / com.android.vending），促使新 Keybox 生效；不会自动启动它们。</span></label>' +
      riskHtml + previewHtml + errorHtml +
      '<div class="sheet-actions"><button class="button ghost" type="button" data-action="close-modal"' + (busy ? " disabled" : "") + ">取消</button>" +
      '<button class="' + confirmClass + '" id="confirm-install" type="button" data-action="confirm-install"' + (reviewCanSubmit() ? "" : " disabled") + ">" + confirmLabel + "</button></div>" +
      "</section></div>";
  }

  function updateReviewControls() {
    var button = document.getElementById("confirm-install");
    if (button) button.disabled = !reviewCanSubmit();
  }

  function bytesToBase64(bytes) {
    var binary = "";
    var step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + step, bytes.length)));
    }
    return btoa(binary);
  }

  async function stageImport(bytes) {
    var name = "import-" + Date.now() + "-" + Math.floor(Math.random() * 1000000).toString(36) + ".xml";
    var path = IMPORT_DIR + "/" + name;
    var prep = await runExec("mkdir -p " + Bridge.shellQuote(IMPORT_DIR) + " && chmod 700 " + Bridge.shellQuote(IMPORT_DIR) +
      " && : > " + Bridge.shellQuote(path) + " && chmod 600 " + Bridge.shellQuote(path));
    if (prep.code !== 0) throw resultError(prep);
    var offset = 0;
    var chunkSize = 12000;
    try {
      while (offset < bytes.length) {
        var chunk = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
        var encoded = bytesToBase64(chunk);
        var result = await runExec("printf '%s' " + Bridge.shellQuote(encoded) + " | base64 -d >> " + Bridge.shellQuote(path));
        if (result.code !== 0) throw resultError(result);
        offset += chunk.length;
      }
      return path;
    } catch (error) {
      try { await runExec("rm -f " + Bridge.shellQuote(path)); } catch (e) {}
      throw error;
    }
  }

  function parseBackupLabel(result) {
    var match = String(result || "").match(/(?:^|\s)backup=([^\s]+)/);
    return match ? match[1] : "none";
  }

  async function confirmReview() {
    if (!reviewCanSubmit()) return;
    review.busy = true;
    review.error = "";
    renderReview();
    var refresh = review.refresh ? "1" : "0";
    var targetName = TARGETS[review.target].short;
    var isRestore = review.mode === "restore";
    var staged = "";
    try {
      var output;
      if (isRestore) {
        output = await runCtl("restore " + review.target + " " + Bridge.shellQuote(review.candidate.backupName) + " " + refresh);
      } else {
        var sourcePath = review.candidate.path;
        if (!review.candidate.persisted) {
          var bytes = review.candidate.bytes;
          if (!bytes) bytes = new TextEncoder().encode(review.candidate.xml);
          if (bytes.length > MAX_XML_BYTES) throw new Error("文件超过 1 MiB 上限。");
          staged = await stageImport(bytes);
          sourcePath = staged;
        }
        output = await runCtl("apply " + review.target + " " + Bridge.shellQuote(sourcePath) + " " + refresh);
      }
      var backupName = parseBackupLabel(output);
      if (staged) {
        try { await runExec("rm -f " + Bridge.shellQuote(staged)); } catch (e) {}
        staged = "";
      }
      review.busy = false;
      review = null;
      document.getElementById("modal-root").innerHTML = "";
      document.body.classList.remove("modal-open");
      var backupMessage = backupName === "none" ? "目标原先没有文件，因此未生成旧文件备份。" : "旧文件已备份为 " + backupName + "。";
      showToast((isRestore ? "已将备份恢复到 " : "已安装到 ") + targetName + "。" + backupMessage, "success");
      await refreshAll(false);
      switchTab("overview", true);
    } catch (error) {
      review.busy = false;
      review.error = error && error.message ? error.message : String(error);
      renderReview();
      showToast((isRestore ? "恢复失败：" : "安装失败：") + review.error, "error");
    }
  }

  function handleDelegatedChange(event) {
    if (!review) return;
    if (event.target && event.target.id === "opt-risk") {
      review.riskAccepted = !!event.target.checked;
      updateReviewControls();
    } else if (event.target && event.target.id === "opt-refresh") {
      review.refresh = !!event.target.checked;
    }
  }

  function filterScoopRows() {
    var rows = document.querySelectorAll("#scoop-chips .scoop-row");
    if (!rows.length) return;
    var query = String(state.scoopFilter || "").trim().toLowerCase();
    var hideSystem = state.scoopHideSystem !== false;
    var visible = 0;
    Array.prototype.forEach.call(rows, function (row) {
      var search = row.getAttribute("data-search") || row.textContent || "";
      var app = state.appCatalog.index[row.getAttribute("data-pkg") || ""];
      var system = !!(app && app.system);
      var match = (!query || search.toLowerCase().indexOf(query) !== -1) && !(hideSystem && system);
      row.hidden = !match;
      if (match) visible++;
    });
    var counter = document.getElementById("scoop-filter-count");
    if (counter) counter.textContent = "显示 " + visible + " / " + rows.length;
    var empty = document.getElementById("scoop-filter-empty");
    if (empty) empty.hidden = visible !== 0;
  }

  function handleSettingsInput(event) {
    if (!event.target) return;
    if (event.target.id === "scoop-filter") {
      state.scoopFilter = String(event.target.value || "");
      filterScoopRows();
    } else if (event.target.id === "scoop-app-search" && scoopPicker) {
      scoopPicker.query = String(event.target.value || "");
      filterScoopPicker();
    }
  }

  function trickyExclusiveAvailable() {
    return state.primaryTarget === "tricky" &&
      (state.engineReasons.tricky || []).some(function (reason) { return reason.indexOf("module:") === 0; });
  }

  function engineReasonText(key) {
    return (state.engineReasons[key] || []).map(function (reason) {
      if (reason.indexOf("module:") === 0) return "已启用模块 " + reason.slice(7);
      if (reason === "runtime-keybox") return "检测到运行 Keybox 文件";
      if (reason === "runtime-data") return "检测到运行数据";
      return reason;
    }).join(" · ") || "已检测到";
  }

  function resetHashStatus() {
    state.hashStatus = { loaded: false, loading: false, current: "", configured: "none", trickyModule: false, busy: false, error: "" };
  }

  function resetScoopStatus() {
    state.scoopStatus = { loaded: false, loading: false, state: "", path: "", packages: [], busy: false, error: "" };
  }

  function resetAppCatalog() {
    state.appCatalog = { loaded: false, loading: false, apps: [], index: {}, generated: 0, cached: false, error: "" };
    appCatalogRequest = null;
  }

  function parseAppCatalog(output) {
    var apps = [];
    var index = {};
    var generated = 0;
    var cached = false;
    String(output || "").split(/\r?\n/).forEach(function (line) {
      if (line.indexOf("app\t") === 0) {
        var parts = line.split("\t");
        var pkg = parts[1] || "";
        if (!pkg || index[pkg]) return;
        var label = parts[2] || pkg;
        var icon = parts[3] || "";
        if (!/^[A-Za-z0-9+/=]+$/.test(icon)) icon = "";
        var app = { pkg: pkg, label: label, icon: icon, system: parts[4] === "1" };
        apps.push(app);
        index[pkg] = app;
      } else if (line.indexOf("generated|") === 0) {
        generated = Number(line.slice(10)) || 0;
      } else if (line.indexOf("cached|") === 0) {
        cached = line.slice(7) === "1";
      }
    });
    return { apps: apps, index: index, generated: generated, cached: cached };
  }

  async function loadAppCatalog(force) {
    if (!state.bridge) return;
    if (appCatalogRequest) return appCatalogRequest;
    state.appCatalog.loading = true;
    state.appCatalog.error = "";
    if (scoopPicker) updateScoopPickerBody();
    appCatalogRequest = (async function () {
      try {
        var output = await runCtl(force ? "apps refresh" : "apps list");
        var catalog = parseAppCatalog(output);
        state.appCatalog = {
          loaded: true, loading: false, apps: catalog.apps, index: catalog.index,
          generated: catalog.generated, cached: catalog.cached, error: ""
        };
      } catch (error) {
        state.appCatalog.loading = false;
        state.appCatalog.error = error && error.message ? error.message : String(error);
      } finally {
        appCatalogRequest = null;
        renderSettings();
        if (scoopPicker) updateScoopPickerBody();
      }
    })();
    return appCatalogRequest;
  }

  function appDisplayName(pkg) {
    var app = state.appCatalog.index[pkg];
    return app && app.label ? app.label : pkg;
  }

  function appIconHtml(pkg) {
    var app = state.appCatalog.index[pkg];
    if (app && app.icon) {
      return '<img class="app-icon" src="data:image/webp;base64,' + app.icon + '" alt="" loading="lazy" decoding="async">';
    }
    var name = app && app.label ? app.label : pkg;
    var letter = String(name || "?").trim().charAt(0).toUpperCase() || "?";
    return '<span class="app-icon app-icon-fallback" aria-hidden="true">' + escapeHtml(letter) + "</span>";
  }

  async function loadHashStatus() {
    if (!state.bridge || !trickyExclusiveAvailable()) {
      resetHashStatus();
      return;
    }
    state.hashStatus.loading = true;
    try {
      var output = await runCtl("hash status");
      var values = {};
      String(output || "").split(/\r?\n/).forEach(function (line) {
        var separator = line.indexOf("=");
        if (separator > 0) values[line.slice(0, separator)] = line.slice(separator + 1).trim();
      });
      state.hashStatus.current = values.current || "";
      state.hashStatus.configured = values.configured || "none";
      state.hashStatus.trickyModule = values.tricky_module === "1";
      state.hashStatus.loaded = true;
      state.hashStatus.error = "";
    } catch (error) {
      state.hashStatus.loaded = true;
      state.hashStatus.error = error && error.message ? error.message : String(error);
    } finally {
      state.hashStatus.loading = false;
      state.hashStatus.busy = false;
      renderSettings();
    }
  }

  async function loadScoopStatus() {
    if (!state.bridge || state.primaryTarget !== "omk") {
      resetScoopStatus();
      return;
    }
    state.scoopStatus.loading = true;
    try {
      var output = await runCtl("scoop list");
      var next = { loaded: true, loading: true, state: "", path: "", packages: [], busy: state.scoopStatus.busy, error: "" };
      String(output || "").split(/\r?\n/).forEach(function (line) {
        if (!line.trim()) return;
        var separator = line.indexOf("|");
        var key = separator === -1 ? line : line.slice(0, separator);
        var value = separator === -1 ? "" : line.slice(separator + 1);
        if (key === "path") next.path = value;
        else if (key === "state") next.state = value;
        else if (key === "pkg" && value) next.packages.push(value);
      });
      state.scoopStatus = next;
    } catch (error) {
      resetScoopStatus();
      state.scoopStatus.loaded = true;
      state.scoopStatus.state = "error";
      state.scoopStatus.error = error && error.message ? error.message : String(error);
    } finally {
      state.scoopStatus.loading = false;
      state.scoopStatus.busy = false;
      renderSettings();
    }
  }

  async function loadSettingsData() {
    if (!state.bridge) {
      resetHashStatus();
      resetScoopStatus();
      renderSettings();
      return;
    }
    var tasks = [];
    if (trickyExclusiveAvailable()) tasks.push(loadHashStatus());
    else resetHashStatus();
    if (state.primaryTarget === "omk") {
      tasks.push(loadScoopStatus());
      // The 540-row catalog with inline icons is ~1.5 MB. Keep the parsed
      // catalog in memory across tab switches; revalidating it (pm list +
      // full TSV transfer) on every settings visit made scoop feel slow.
      if (!state.appCatalog.loaded && !state.appCatalog.loading) tasks.push(loadAppCatalog(false));
    } else {
      resetScoopStatus();
      resetAppCatalog();
      state.scoopFilter = "";
    }
    renderSettings();
    if (tasks.length) await Promise.all(tasks);
    renderSettings();
  }

  var AUTO_UPDATE_RESULTS = {
    "valid": "当前 Keybox 有效，无需更新",
    "installed-local": "已用本地有效 Keybox 更新",
    "installed-online": "已从在线来源更新",
    "staged": "找到有效 Keybox，但目标目录未就绪，未安装",
    "failed": "未找到可安装的有效 Keybox"
  };
  var AUTO_UPDATE_SOURCES = {
    "active": "当前生效文件",
    "backup": "本地备份",
    "staging-official": "本地暂存 · 官方归档",
    "staging-specter": "本地暂存 · Specter",
    "staging-yurikey": "本地暂存 · Yurikey",
    "download-official": "在线 · Integrity Box 官方归档",
    "download-specter": "在线 · Specter",
    "download-yurikey": "在线 · Yurikey",
    "download-folder": "Download 目录 XML",
    "bundled": "OMK 内置备用文件",
    "none": ""
  };

  async function loadAutoUpdateStatus() {
    if (!state.bridge) {
      state.autoUpdate.loading = false;
      return;
    }
    var au = state.autoUpdate;
    au.loading = true;
    try {
      var output = await runCtl("autoupdate status");
      var values = {};
      String(output || "").split(/\r?\n/).forEach(function (line) {
        var separator = line.indexOf("=");
        if (separator <= 0) return;
        values[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
      });
      au.enabled = values.enabled === "1";
      au.lastTime = parseNumber(values.time || 0);
      au.lastResult = values.result || "";
      au.lastSource = values.source || "";
      au.lastTarget = values.target || "";
      au.loaded = true;
      au.error = "";
    } catch (error) {
      au.loaded = true;
      au.error = error && error.message ? error.message : String(error);
    } finally {
      au.loading = false;
      renderSettings();
    }
  }

  function autoUpdateInspect(xml, target) {
    var inspection = Core.inspectKeyboxXml(xml, state.statusEntries);
    var meta = inspection.metadata || {};
    var ok = inspection.state === "valid" && meta.privateKeyCount > 0 && meta.privateKeyKind === "sec1-ec" &&
      !(target === "tricky" && inspection.certificateCount && inspection.certificateCount < 3);
    return { ok: ok, inspection: inspection };
  }

  async function recordAutoUpdate(result, source, target) {
    var au = state.autoUpdate;
    au.lastResult = result;
    au.lastSource = source || "none";
    au.lastTarget = target || "none";
    au.lastTime = Math.floor(Date.now() / 1000);
    try {
      await runCtl("autoupdate record " + result + " " + (source || "none") + " " + (target || "none"));
    } catch (error) {}
  }

  async function collectAutoUpdateCandidates(target) {
    var candidates = [];
    var backups = (state.backups || []).filter(function (item) { return item.target === target; });
    backups.sort(function (a, b) { return b.mtime - a.mtime; });
    backups.forEach(function (item) {
      candidates.push({ path: BACKUP_ROOT + "/" + target + "/" + item.name, source: "backup", backupName: item.name });
    });
    candidates.push({ path: DOWNLOAD_PATHS.official, source: "staging-official" });
    candidates.push({ path: DOWNLOAD_PATHS.specter, source: "staging-specter" });
    candidates.push({ path: DOWNLOAD_PATHS.yurikey, source: "staging-yurikey" });
    try {
      var scan = await runCtl("scan");
      var seen = {};
      var downloadCount = 0;
      String(scan || "").split(/\r?\n/).forEach(function (line) {
        line = line.trim();
        if (!line) return;
        var separator = line.indexOf("|");
        var path = separator === -1 ? line : line.slice(separator + 1);
        if (path.charAt(0) !== "/" || !/\.xml$/i.test(path) || seen[path]) return;
        seen[path] = true;
        if (path.indexOf(BACKUP_ROOT + "/") === 0 || path.indexOf(STATE_DIR + "/downloads/") === 0) return;
        if (downloadCount >= LOCAL_LIMIT) return;
        downloadCount++;
        candidates.push({ path: path, source: "download-folder" });
      });
    } catch (error) {}
    if (target === "omk") candidates.push({ path: OMK_BUNDLED_PATH, source: "bundled" });
    return candidates;
  }

  async function runAutoUpdate(manual) {
    var au = state.autoUpdate;
    if (!state.bridge || au.busy) return;
    if (!manual && !au.enabled) return;
    var target = state.primaryTarget;
    if (!target) {
      au.message = "未检测到已启用的主引擎，无法自动更新。";
      renderSettings();
      return;
    }
    if (state.loading || state.refreshing) {
      au.message = "正在读取设备状态，请稍后再检查。";
      renderSettings();
      return;
    }
    au.busy = true;
    au.error = "";
    au.message = "正在检查当前 Keybox…";
    renderSettings();
    var installed = false;
    try {
      var targetState = state.targets[target] || {};
      if (targetState.exists && targetState.xml !== null && targetState.xml !== undefined) {
        var activeCheck = autoUpdateInspect(targetState.xml, target);
        if (activeCheck.ok) {
          await recordAutoUpdate("valid", "active", target);
          au.message = "当前 " + TARGETS[target].short + " Keybox 有效，无需更新。";
          return;
        }
      }

      au.message = "当前 Keybox 无效或缺失，正在本机查找有效候选…";
      renderSettings();
      var candidates = await collectAutoUpdateCandidates(target);
      var chosen = null;
      var i;
      for (i = 0; i < candidates.length; i++) {
        var candidate = candidates[i];
        var xml = null;
        try { xml = await readFileIfExists(candidate.path); } catch (error) { xml = null; }
        if (xml === null || xml === undefined) continue;
        if (autoUpdateInspect(xml, target).ok) { chosen = candidate; break; }
      }

      var applyCandidate = async function (cand) {
        if (!targetReady(target)) {
          await recordAutoUpdate("staged", cand.source, target);
          au.message = "已找到有效 Keybox（" + (AUTO_UPDATE_SOURCES[cand.source] || cand.source) + "），但 " +
            TARGETS[target].short + " 的运行目录未就绪，没有安装。";
          return;
        }
        if (cand.source === "backup") {
          await runCtl("restore " + target + " " + Bridge.shellQuote(cand.backupName) + " 1");
        } else {
          await runCtl("apply " + target + " " + Bridge.shellQuote(cand.path) + " 1");
        }
        installed = true;
        await recordAutoUpdate(cand.source.indexOf("download-") === 0 ? "installed-online" : "installed-local", cand.source, target);
        au.message = "已自动更新 " + TARGETS[target].short + " Keybox（" + (AUTO_UPDATE_SOURCES[cand.source] || cand.source) +
          "）；替换前已备份旧文件。";
      };

      if (chosen) { await applyCandidate(chosen); return; }

      var onlineSources = [
        { id: "official", source: "download-official", name: "Integrity Box 官方归档" },
        { id: "specter", source: "download-specter", name: "Specter" },
        { id: "yurikey", source: "download-yurikey", name: "Yurikey" }
      ];
      var failures = [];
      for (var s = 0; s < onlineSources.length; s++) {
        var src = onlineSources[s];
        var srcName = src.name;
        au.message = "本地没有有效的，正在从 " + srcName + " 下载最新候选…";
        renderSettings();
        try {
          await runCtl("download " + src.id);
          var dlXml = await readFileIfExists(DOWNLOAD_PATHS[src.id]);
          if (dlXml === null) throw new Error("下载命令结束但暂存文件不存在");
          var dlCheck = autoUpdateInspect(dlXml, target);
          if (!dlCheck.ok) {
            failures.push(srcName + " 候选状态为" + stateLabel(dlCheck.inspection.state));
            continue;
          }
          await applyCandidate({ path: DOWNLOAD_PATHS[src.id], source: src.source });
          return;
        } catch (error) {
          failures.push(srcName + "：" + (error && error.message ? error.message : String(error)));
        }
      }
      await recordAutoUpdate("failed", "none", target);
      au.message = "自动更新失败：" + (failures.join("；") || "没有找到有效的 Keybox") + "。当前 Keybox 未被替换。";
    } catch (error) {
      au.error = error && error.message ? error.message : String(error);
      try { await recordAutoUpdate("failed", "none", target); } catch (e) {}
      au.message = "自动更新失败：" + au.error + "。当前 Keybox 未被替换。";
    } finally {
      au.busy = false;
      renderSettings();
      if (installed) {
        try { await refreshAll(false); } catch (e) {}
      }
    }
  }

  async function toggleAutoUpdate() {
    var au = state.autoUpdate;
    if (!state.bridge || au.loading || au.busy) return;
    var next = !au.enabled;
    au.error = "";
    au.loading = true;
    renderSettings();
    try {
      await runCtl("autoupdate " + (next ? "on" : "off"));
      au.enabled = next;
      if (!next) au.message = "自动更新已关闭；已有的 Keybox 不会被改动。";
      showToast(next ? "已开启自动更新 Keybox，正在检查…" : "已关闭自动更新 Keybox。", "success");
    } catch (error) {
      au.error = error && error.message ? error.message : String(error);
      showToast("切换自动更新失败：" + au.error, "error");
    } finally {
      au.loading = false;
      renderSettings();
    }
    if (next && au.enabled) await runAutoUpdate(true);
  }

  function renderAutoUpdateSettings() {
    var au = state.autoUpdate;
    var head = '<div class="settings-head"><div class="settings-head-icon">' + icon("refresh") +
      '</div><div class="settings-head-copy"><h3 class="settings-title">自动更新 Keybox</h3><span class="settings-tag">当前主目标</span></div></div>';
    if (au.loading && !au.loaded) {
      return '<div class="settings-card" id="auto-update-settings">' + head + loadingBlock("正在读取自动更新设置…") + "</div>";
    }
    var lastText = "";
    if (au.lastTime) {
      var resultText = AUTO_UPDATE_RESULTS[au.lastResult] || au.lastResult || "未知结果";
      var sourceText = AUTO_UPDATE_SOURCES[au.lastSource] || "";
      lastText = '<div class="data-display"><span>上次检查（' + escapeHtml(formatUnix(au.lastTime)) + '）</span><code>' +
        escapeHtml(resultText + (sourceText ? " · " + sourceText : "")) + "</code></div>";
    }
    var statusLine = "";
    if (au.busy) statusLine = '<p class="settings-help"><span class="spinner"></span> ' + escapeHtml(au.message || "正在检查并更新…") + "</p>";
    else if (au.message) statusLine = '<p class="settings-help">' + escapeHtml(au.message) + "</p>";
    var body = '<p class="settings-desc">开启后，每次打开 WebUI 会检查当前主目标的 Keybox：有效就跳过；无效时先在本机（备份、暂存下载、Download 中的 XML、OMK 内置备用）找有效的，没有再依次从 Integrity Box 上游归档、Specter 和 Yurikey 下载最新候选并校验。自动替换前会先备份旧文件；目标目录未就绪时只报告，不创建目录也不写入。</p>' +
      '<div class="scoop-head"><span class="settings-subtitle">自动更新：' + (au.enabled ? "已开启" : "已关闭") + '</span>' +
      '<button class="system-toggle" id="auto-update-toggle" type="button" data-action="auto-update-toggle" aria-pressed="' +
      (au.enabled ? "true" : "false") + '"' + (au.loading ? " disabled" : "") + ">" + icon(au.enabled ? "check" : "refresh") +
      "<span>" + (au.enabled ? "已开启 · 点此关闭" : "已关闭 · 点此开启") + "</span></button></div>" +
      '<div class="settings-actions"><button class="button ghost small" id="auto-update-check" type="button" data-action="auto-update-check"' +
      (au.busy || au.loading ? " disabled" : "") + ">" + icon("refresh") + "<span>立即检查并更新</span></button></div>" +
      lastText + statusLine +
      (au.error ? '<div class="modal-error">' + escapeHtml(au.error) + "</div>" : "") +
      '<p class="settings-help">只处理当前主目标；先本地后在线，自动替换前自动备份。不会改动其它引擎，不会修改系统属性，也不会替你创建 OMK 运行目录。这里的“有效”指证书可解析、未过期且未命中缓存的 Google 吊销列表（内置快照非实时）。</p>';
    return '<div class="settings-card" id="auto-update-settings">' + head + body + "</div>";
  }

  function renderHashSettings() {
    var hs = state.hashStatus;
    if (hs.loading && !hs.loaded) return '<div class="settings-card">' + loadingBlock("正在读取哈希设置…") + "</div>";
    var configuredText = hs.configured === "none" ? "未设置（开机不覆盖）" :
      hs.configured === "invalid" ? "配置无效（开机将跳过）" : hs.configured;
    return '<div class="settings-card" id="hash-settings">' +
      '<div class="settings-head"><div class="settings-head-icon">' + icon("shield") +
      '</div><div class="settings-head-copy"><h3 class="settings-title">更新哈希值</h3><span class="settings-tag">Tricky Store 独有</span></div></div>' +
      '<p class="settings-desc">参考悲伤压缩包的“更新哈希值”：保存后由本模块在下次开机执行 <code>resetprop -n ro.boot.vbmeta.digest</code>。只有官方 Tricky Store 模块启用且为当前主目标时才会应用；不会创建独立的 <code>Reset_BootHash</code> 模块，也不会自动重启。</p>' +
      '<div class="data-display"><span>当前系统 ro.boot.vbmeta.digest</span><code>' + escapeHtml(hs.current || "未读取到") + "</code></div>" +
      '<div class="data-display"><span>下次开机的 Tricky Store 哈希设置</span><code>' + escapeHtml(configuredText) + "</code></div>" +
      '<div class="input-row"><input class="text-input" id="hash-input" type="text" inputmode="text" maxlength="64" autocomplete="off" spellcheck="false" placeholder="64 位十六进制 SHA-256" aria-label="新的哈希值"' + (hs.busy ? " disabled" : "") +
      '><button class="button primary" type="button" data-action="hash-save"' + (hs.busy ? " disabled" : "") + ">" + (hs.busy ? '<span class="spinner"></span>' : "保存") + "</button></div>" +
      '<div class="settings-actions"><button class="button ghost small" type="button" data-action="hash-reset"' + (hs.busy || hs.configured === "none" ? " disabled" : "") + ">" + icon("refresh") + "<span>移除哈希设置</span></button></div>" +
      (hs.error ? '<div class="modal-error">' + escapeHtml(hs.error) + "</div>" : "") +
      '<p class="settings-help">必须是 64 位十六进制 SHA-256，保存时统一为小写。只设置 <code>ro.boot.vbmeta.digest</code>，不改其它属性。切换到其它主目标后启动钩子会跳过；当前开机已应用的属性需重启才会恢复为内核值。</p></div>';
  }

  function scoopRowHtml(pkg, busy) {
    var label = appDisplayName(pkg);
    return '<div class="app-row scoop-row" data-pkg="' + escapeHtml(pkg) + '" data-search="' + escapeHtml((label + " " + pkg).toLowerCase()) + '">' +
      appIconHtml(pkg) +
      '<div class="app-row-copy"><strong class="app-name">' + escapeHtml(label) + '</strong><code class="app-pkg">' + escapeHtml(pkg) + "</code></div>" +
      '<button class="app-remove" type="button" data-action="scoop-remove" data-pkg="' + escapeHtml(pkg) + '" aria-label="移除 ' + escapeHtml(label) + '"' + (busy ? " disabled" : "") + ">" + icon("close") + "</button></div>";
  }

  function renderScoopSettings() {
    var ss = state.scoopStatus;
    var head = '<div class="settings-head"><div class="settings-head-icon">' + icon("archive") +
      '</div><div class="settings-head-copy"><h3 class="settings-title">Scoop 管理</h3><span class="settings-tag">Oh My KeyMint 独有</span></div></div>';
    if (ss.loading && !ss.loaded) return '<div class="settings-card" id="scoop-settings">' + head + loadingBlock("正在读取 OMK scoop 文件…") + "</div>";
    var body = '<p class="settings-desc"><code>scoop</code> 是当前 OMK injector 文件里的包名清单：标准 OMK 使用带引号的 TOML 数组，TS_bszip 使用带 <code>.disabled</code> 后缀的纯文本行格式（实际仍由 TS_bszip 配置指向）。这里只重写 scoop 块，其它行、注释、文件所有者和权限保持不变，并按原文件风格写回；未启用 OMK 或配置缺失时不会创建文件。</p>';
    if (ss.state === "missing" || ss.state === "error") {
      body += '<div class="notice amber">' + icon("alert") + "<p>" + escapeHtml(ss.error || "无法读取 OMK scoop 文件：" + (ss.path || "未找到配置") + "。本模块不会自动创建假运行文件。") + "</p></div>";
      return '<div class="settings-card" id="scoop-settings">' + head + body + "</div>";
    }
    if (ss.state === "invalid") {
      body += '<div class="notice red">' + icon("alert") + "<p>无法解析 OMK scoop 文件中的 scoop 块；未修改原文件。</p></div>";
      return '<div class="settings-card" id="scoop-settings">' + head + body + "</div>";
    }
    body += '<div class="scoop-head"><span class="settings-subtitle">当前应用（' + ss.packages.length + '）</span><button class="button primary small" type="button" data-action="scoop-pick"' + (ss.busy ? " disabled" : "") + ">" + icon("plus") + "<span>添加应用</span></button></div>";
    if (ss.packages.length) {
      var hideSystem = state.scoopHideSystem !== false;
      body += '<div class="scoop-filter-row"><input class="text-input scoop-filter" id="scoop-filter" type="text" autocomplete="off" spellcheck="false" placeholder="筛选应用名或包名…" aria-label="筛选 scoop 应用" value="' + escapeHtml(state.scoopFilter) + '"></div>';
      body += '<div class="scoop-filter-meta"><span class="scoop-filter-count" id="scoop-filter-count">显示 ' + ss.packages.length + " / " + ss.packages.length + '</span><button class="system-toggle" id="scoop-system-toggle" type="button" data-action="scoop-toggle-system" aria-pressed="' + (hideSystem ? "true" : "false") + '">' + icon(hideSystem ? "eyeOff" : "eye") + "<span>隐藏系统应用</span></button></div>";
      body += '<div class="app-list" id="scoop-chips">' + ss.packages.map(function (pkg) { return scoopRowHtml(pkg, ss.busy); }).join("") + "</div>";
      body += '<div class="app-list-empty" id="scoop-filter-empty" hidden>没有匹配的应用</div>';
    } else {
      body += '<p class="settings-help">scoop 目前为空，点击“添加应用”从已安装应用列表中选择。</p>';
    }
    body += '<p class="settings-help">移除会立即从 scoop 块删除该包；重复添加不会产生重复项。应用名称与图标来自本机已安装应用缓存，不会联网。' +
      (state.appCatalog.error ? ' <span class="scoop-catalog-warn">应用名称/图标暂不可用：' + escapeHtml(state.appCatalog.error) + "</span>" : "") +
      " 当前路径：<code>" + escapeHtml(ss.path || "未提供") + "</code></p>";
    if (ss.error) body += '<div class="modal-error">' + escapeHtml(ss.error) + "</div>";
    return '<div class="settings-card" id="scoop-settings">' + head + body + "</div>";
  }

  function openScoopPicker() {
    if (!state.bridge || state.primaryTarget !== "omk" || scoopPicker) return;
    scoopPicker = { query: "", adding: "", error: "", hideSystem: true };
    document.body.classList.add("modal-open");
    renderScoopPicker();
    if (!state.appCatalog.loaded && !state.appCatalog.loading) loadAppCatalog(false);
    var input = document.getElementById("scoop-app-search");
    if (input) { try { input.focus(); } catch (e) {} }
  }

  function closeScoopPicker() {
    if (!scoopPicker || scoopPicker.adding) return;
    scoopPicker = null;
    var root = document.getElementById("modal-root");
    if (root) root.innerHTML = "";
    document.body.classList.remove("modal-open");
  }

  function pickerRowHtml(app) {
    var added = state.scoopStatus.packages.indexOf(app.pkg) !== -1;
    var busy = !!(scoopPicker && scoopPicker.adding === app.pkg);
    var disabled = added || !!(scoopPicker && scoopPicker.adding);
    var indicator = busy ? '<span class="spinner"></span>' :
      added ? '<span class="app-added-tag">' + icon("check") + "<span>已添加</span></span>" :
      '<span class="app-add-plus">' + icon("plus") + "</span>";
    return '<button class="app-pick-row' + (added ? " is-added" : "") + '" type="button" data-action="scoop-pick-app" data-pkg="' + escapeHtml(app.pkg) +
      '" data-search="' + escapeHtml((app.label + " " + app.pkg).toLowerCase()) + '"' + (disabled ? " disabled" : "") + ">" +
      appIconHtml(app.pkg) +
      '<span class="app-row-copy"><strong class="app-name">' + escapeHtml(app.label) + '</strong><code class="app-pkg">' + escapeHtml(app.pkg) + "</code></span>" +
      indicator + "</button>";
  }

  function filterScoopPicker() {
    if (!scoopPicker) return;
    var input = document.getElementById("scoop-app-search");
    var query = String((input ? input.value : scoopPicker.query) || "").trim().toLowerCase();
    var rows = document.querySelectorAll("#scoop-picker-list .app-pick-row");
    var visible = 0;
    Array.prototype.forEach.call(rows, function (row) {
      var search = row.getAttribute("data-search") || "";
      var match = !query || search.indexOf(query) !== -1;
      row.hidden = !match;
      if (match) visible++;
    });
    var countEl = document.getElementById("scoop-picker-count");
    if (countEl) countEl.textContent = query ? "显示 " + visible + " / " + rows.length + " 个应用" : "共 " + rows.length + " 个应用";
    var emptyEl = document.getElementById("scoop-picker-empty");
    if (emptyEl) emptyEl.hidden = visible !== 0 || !rows.length || !query;
  }

  function updateScoopPickerBody() {
    var listEl = document.getElementById("scoop-picker-list");
    if (!scoopPicker || !listEl) return;
    var ac = state.appCatalog;
    var countEl = document.getElementById("scoop-picker-count");
    var errorEl = document.getElementById("scoop-picker-error");
    var refreshBtn = document.getElementById("scoop-apps-refresh");
    var systemToggle = document.getElementById("scoop-picker-system-toggle");
    var savedScroll = listEl.scrollTop;
    var message = scoopPicker.error || ac.error || "";
    if (errorEl) { errorEl.hidden = !message; errorEl.textContent = message; }
    if (refreshBtn) {
      refreshBtn.disabled = !!ac.loading;
      refreshBtn.innerHTML = (ac.loading ? '<span class="spinner"></span>' : icon("refresh")) + "<span>" + (ac.loading ? "刷新中…" : "刷新列表") + "</span>";
    }
    if (systemToggle) {
      var hideSystem = scoopPicker.hideSystem !== false;
      systemToggle.setAttribute("aria-pressed", hideSystem ? "true" : "false");
      systemToggle.innerHTML = icon(hideSystem ? "eyeOff" : "eye") + "<span>隐藏系统应用</span>";
    }
    if (!ac.loaded) {
      if (countEl) countEl.textContent = ac.error ? "读取失败" : "正在读取应用列表…";
      listEl.innerHTML = ac.error ? "" : '<div class="empty-state picker-loading"><span class="spinner"></span><strong>正在读取应用列表…</strong><p>首次需要几秒；之后直接使用本机缓存。</p></div>';
      return;
    }
    if (!ac.apps.length) {
      if (countEl) countEl.textContent = "没有已安装的应用";
      listEl.innerHTML = "";
      return;
    }
    var pickerApps = ac.apps.filter(function (app) { return !(scoopPicker.hideSystem !== false && app.system); });
    listEl.innerHTML = pickerApps.map(pickerRowHtml).join("");
    filterScoopPicker();
    listEl.scrollTop = savedScroll;
  }

  function renderScoopPicker() {
    if (!scoopPicker) return;
    var root = document.getElementById("modal-root");
    root.innerHTML = '<div class="modal-backdrop" data-role="picker-backdrop"><section class="sheet app-picker-sheet" id="scoop-picker" role="dialog" aria-modal="true" aria-labelledby="scoop-picker-title">' +
      '<div class="sheet-handle"></div><div class="sheet-head"><div class="sheet-title-wrap"><p class="eyebrow">SCOOP · INSTALLED APPS</p><h2 class="sheet-title" id="scoop-picker-title">添加应用</h2><p class="sheet-subtitle">从已安装应用里搜索并点击添加；系统应用默认隐藏，可用“隐藏系统应用”开关显示。只写入当前 OMK 的 scoop 列表。</p></div>' +
      '<button class="sheet-close" type="button" data-action="close-scoop-picker" aria-label="关闭">' + icon("close") + "</button></div>" +
      '<div class="picker-search">' + icon("search", "picker-search-icon") + '<input class="text-input" id="scoop-app-search" type="search" autocomplete="off" spellcheck="false" placeholder="搜索应用名或包名…" aria-label="搜索应用" value="' + escapeHtml(scoopPicker.query) + '"></div>' +
      '<div class="picker-meta"><span id="scoop-picker-count">正在读取应用列表…</span><div class="picker-meta-actions"><button class="system-toggle" id="scoop-picker-system-toggle" type="button" data-action="scoop-toggle-picker-system" aria-pressed="true">' + icon("eyeOff") + "<span>隐藏系统应用</span></button>" +
      '<button class="text-button picker-refresh" id="scoop-apps-refresh" type="button" data-action="scoop-apps-refresh">' + icon("refresh") + "<span>刷新列表</span></button></div></div>" +
      '<div class="modal-error" id="scoop-picker-error" hidden></div>' +
      '<div class="app-pick-list" id="scoop-picker-list"></div>' +
      '<div class="app-pick-empty" id="scoop-picker-empty" hidden>没有匹配的应用</div>' +
      '<div class="sheet-actions"><button class="button ghost" type="button" data-action="close-scoop-picker">完成</button></div>' +
      "</section></div>";
    updateScoopPickerBody();
  }

  var UI_STYLE_KEY = "kbx.ui.style";
  var UI_COLOR_KEY = "kbx.ui.color";

  function normalizeUiStyle(value) {
    return value === "material" ? "material" : "miuix";
  }

  function currentUiStyle() {
    return normalizeUiStyle(document.documentElement.getAttribute("data-style"));
  }

  function normalizeUiColorMode(value) {
    return value === "light" || value === "dark" ? value : "auto";
  }

  function currentUiColorMode() {
    return normalizeUiColorMode(document.documentElement.getAttribute("data-color-mode"));
  }

  function matchesDarkMedia() {
    try { return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches); } catch (e) { return false; }
  }

  function updateThemeColorMeta() {
    var meta = document.getElementById("theme-color-meta");
    if (!meta) return;
    var dark = document.documentElement.getAttribute("data-color-scheme") === "dark";
    meta.setAttribute("content", currentUiStyle() === "material" ? (dark ? "#141218" : "#fef7ff") : (dark ? "#000000" : "#f2f3f7"));
  }

  function applyUiColorMode(mode) {
    var next = normalizeUiColorMode(mode);
    document.documentElement.setAttribute("data-color-mode", next);
    var dark = next === "dark" || (next === "auto" && matchesDarkMedia());
    document.documentElement.setAttribute("data-color-scheme", dark ? "dark" : "light");
    updateThemeColorMeta();
    return next;
  }

  function syncUiColorScheme() {
    if (currentUiColorMode() === "auto") applyUiColorMode("auto");
  }

  function setUiColorMode(mode) {
    var next = applyUiColorMode(mode);
    try { localStorage.setItem(UI_COLOR_KEY, next); } catch (e) {}
    renderSettings();
    showToast("外观模式已切换为" + (next === "auto" ? "跟随系统" : next === "dark" ? "深色" : "浅色") + "。", "success");
  }

  function applyUiStyle(style) {
    var next = normalizeUiStyle(style);
    document.documentElement.setAttribute("data-style", next);
    updateThemeColorMeta();
    return next;
  }

  function setUiStyle(style) {
    var next = applyUiStyle(style);
    try { localStorage.setItem(UI_STYLE_KEY, next); } catch (e) {}
    renderSettings();
    showToast("界面风格已切换为 " + (next === "material" ? "Material" : "MIUIX") + "。", "success");
  }

  function renderAppearanceSettings() {
    var active = currentUiStyle();
    var colorMode = currentUiColorMode();
    var options = [
      { id: "miuix", name: "MIUIX", hint: "HyperOS · 大圆角 · 蓝色强调" },
      { id: "material", name: "Material", hint: "Material 3 · 胶囊按钮 · 蓝色调" }
    ];
    var colorOptions = [
      { id: "auto", label: "跟随系统" },
      { id: "light", label: "浅色" },
      { id: "dark", label: "深色" }
    ];
    var html = '<div class="settings-card appearance-card" id="appearance-card"><div class="settings-head"><div class="settings-head-icon">' + icon("palette") +
      '</div><div class="settings-head-copy"><h3 class="settings-title">界面风格</h3><span class="settings-tag">我的外观</span></div></div>' +
      '<p class="settings-desc">选择 WebUI 的显示风格。只改界面外观，不会改动 Keybox、引擎或模块设置。</p><div class="appearance-options">';
    html += options.map(function (item) {
      var selected = item.id === active;
      return '<button class="appearance-option' + (selected ? " selected" : "") + '" type="button" data-action="set-ui-style" data-ui-style="' + item.id + '" aria-pressed="' + (selected ? "true" : "false") + '">' +
        '<span class="appearance-preview preview-' + item.id + '" aria-hidden="true"><i class="ap-title"></i><i class="ap-body"></i><i class="ap-pill"></i></span>' +
        '<span class="appearance-copy"><strong>' + item.name + '</strong><small>' + item.hint + '</small></span>' +
        '<span class="appearance-check" aria-hidden="true">' + icon("check") + '</span></button>';
    }).join("");
    html += '</div><span class="appearance-mode-label">外观模式</span><div class="appearance-mode" role="group" aria-label="外观模式">';
    html += colorOptions.map(function (item) {
      var selected = item.id === colorMode;
      return '<button class="appearance-mode-option' + (selected ? " selected" : "") + '" type="button" data-action="set-ui-color" data-ui-color="' + item.id + '" aria-pressed="' + (selected ? "true" : "false") + '">' + item.label + '</button>';
    }).join("");
    html += '</div><p class="settings-help">风格与外观模式只保存在本机 WebUI 的 localStorage；“跟随系统”会响应系统的深浅色切换。</p></div>';
    return html;
  }

  function renderSettingsContent() {
    var engineEl = document.getElementById("engine-settings");
    var toolsEl = document.getElementById("settings-tools");
    if (!engineEl || !toolsEl) return;
    var appearanceEl = document.getElementById("appearance-settings");
    if (appearanceEl) appearanceEl.innerHTML = renderAppearanceSettings();
    if (!state.bridge) {
      engineEl.innerHTML = emptyBlock("lock", "Root 未连接", "连接后才能检测已启用的引擎和设置工具。");
      toolsEl.innerHTML = "";
      return;
    }
    if (state.loading) {
      engineEl.innerHTML = loadingBlock("正在检测已启用的引擎…");
      toolsEl.innerHTML = "";
      return;
    }
    if (!state.installedEngines.length) {
      engineEl.innerHTML = '<div class="settings-card"><div class="settings-head">' + '<div class="settings-head-icon">' + icon("gear") +
        '</div><div class="settings-head-copy"><h3 class="settings-title">主目标</h3><span class="settings-tag">单一引擎视图</span></div></div><p class="settings-desc">未检测到已启用的 OMK、Tricky Store 或 TEE SIM；安装并启用引擎并刷新后，这里才会出现可选项。</p></div>';
      toolsEl.innerHTML = "";
      return;
    }
    var autoSelected = !state.primaryPreference;
    var autoHint = state.installedEngines.indexOf("omk") !== -1 ? "有 OMK 时优先使用 OMK" : "使用唯一已启用引擎；多个时按内置优先级";
    var options = '<button class="engine-option' + (autoSelected ? " selected" : "") + '" type="button" data-action="set-primary" data-engine="auto"' + (state.engineBusy ? " disabled" : "") +
      '><span class="dest-radio"></span><div class="engine-copy"><strong>自动选择</strong><small>' + escapeHtml(autoHint) + "</small></div></button>";
    options += state.installedEngines.map(function (key) {
      var selected = state.primaryPreference === key;
      return '<button class="engine-option' + (selected ? " selected" : "") + '" type="button" data-action="set-primary" data-engine="' + key + '"' + (state.engineBusy ? " disabled" : "") +
        '><span class="dest-radio"></span><div class="engine-copy"><strong>' + escapeHtml(TARGETS[key].full) + "</strong><small>" + escapeHtml(engineReasonText(key)) + "</small></div></button>";
    }).join("");
    engineEl.innerHTML = '<div class="settings-card"><div class="settings-head"><div class="settings-head-icon">' + icon("gear") +
      '</div><div class="settings-head-copy"><h3 class="settings-title">主目标</h3><span class="settings-tag">当前：' + escapeHtml(state.primaryTarget ? TARGETS[state.primaryTarget].short : "无") +
      '</span></div></div><p class="settings-desc">概览主卡、管理目标、安装目标、恢复选项和备份只显示当前主目标。安装多个引擎时可手动切换；选择会保存在模块私有目录，引擎移除后自动回退。</p><div class="engine-options">' +
      options + '</div><p class="settings-help">' + escapeHtml(state.installedEngines.length > 1 ? "自动优先级：OMK → Tricky Store → TEE SIM。专属工具跟随主目标切换，不会同时显示。" : "专属工具只跟随当前主目标显示，不会出现其它引擎。") + "</p></div>";

    var autoHtml = renderAutoUpdateSettings();
    if (trickyExclusiveAvailable()) {
      toolsEl.innerHTML = autoHtml + renderHashSettings();
    } else if (state.primaryTarget === "tricky") {
      toolsEl.innerHTML = autoHtml + '<div class="settings-card"><p class="settings-desc">当前只检测到 Tricky Store 的运行 Keybox，未检测到已启用的官方模块，因此专属哈希设置不可用。</p></div>';
    } else if (state.primaryTarget === "omk") {
      toolsEl.innerHTML = autoHtml + renderScoopSettings();
      filterScoopRows();
    } else {
      toolsEl.innerHTML = autoHtml;
    }
  }

  function renderSettings() {
    var active = document.activeElement;
    var focusId = active && active.id ? active.id : "";
    var selStart = null;
    var selEnd = null;
    if (active && typeof active.selectionStart === "number") {
      selStart = active.selectionStart;
      selEnd = active.selectionEnd;
    }
    renderSettingsContent();
    if (focusId) {
      var again = document.getElementById(focusId);
      if (again && again !== document.activeElement) {
        try {
          again.focus();
          if (selStart !== null && typeof again.setSelectionRange === "function") again.setSelectionRange(selStart, selEnd);
        } catch (e) {}
      }
    }
  }

  async function savePrimaryEngine(value) {
    if (state.engineBusy || !state.bridge) return;
    state.engineBusy = true;
    renderSettings();
    try {
      await runCtl("settings primary " + value);
      await loadEngines();
      renderOverview();
      renderBackups();
      showToast("主目标已切换为 " + (value === "auto" ? "自动选择（" + TARGETS[state.primaryTarget].short + "）" : TARGETS[value].short) + "。", "success");
    } catch (error) {
      showToast("主目标切换失败：" + (error && error.message ? error.message : String(error)), "error");
    } finally {
      state.engineBusy = false;
    }
    await loadSettingsData();
  }

  async function saveHashSetting() {
    var input = document.getElementById("hash-input");
    var value = input ? String(input.value || "").trim() : "";
    if (!/^[0-9a-fA-F]{64}$/.test(value)) {
      showToast("哈希值必须是正好 64 位十六进制字符。", "error");
      return;
    }
    if (state.hashStatus.busy) return;
    state.hashStatus.busy = true;
    state.hashStatus.error = "";
    renderSettings();
    try {
      await runCtl("hash set " + value.toLowerCase());
      await loadHashStatus();
      showToast("哈希值已保存；重启后且 Tricky Store 仍为主目标时生效。", "success");
    } catch (error) {
      state.hashStatus.busy = false;
      state.hashStatus.error = error && error.message ? error.message : String(error);
      renderSettings();
      showToast("保存哈希值失败：" + state.hashStatus.error, "error");
    }
  }

  async function clearHashSetting() {
    if (state.hashStatus.busy) return;
    state.hashStatus.busy = true;
    state.hashStatus.error = "";
    renderSettings();
    try {
      await runCtl("hash reset");
      await loadHashStatus();
      showToast("哈希设置已移除；下次开机不再覆盖。", "success");
    } catch (error) {
      state.hashStatus.busy = false;
      state.hashStatus.error = error && error.message ? error.message : String(error);
      renderSettings();
      showToast("移除哈希设置失败：" + state.hashStatus.error, "error");
    }
  }

  async function addScoopPackage(pkg) {
    if (!scoopPicker || scoopPicker.adding) return;
    if (!/^[A-Za-z0-9._-]{1,255}$/.test(pkg)) {
      showToast("包名只能包含字母、数字、点、下划线和连字符。", "error");
      return;
    }
    if (state.scoopStatus.packages.indexOf(pkg) !== -1) return;
    scoopPicker.adding = pkg;
    scoopPicker.error = "";
    updateScoopPickerBody();
    try {
      await runCtl("scoop add " + Bridge.shellQuote(pkg));
      await loadScoopStatus();
      if (scoopPicker) {
        scoopPicker.adding = "";
        updateScoopPickerBody();
      }
      showToast("已添加 scoop 应用：" + appDisplayName(pkg), "success");
    } catch (error) {
      var message = error && error.message ? error.message : String(error);
      if (scoopPicker) {
        scoopPicker.adding = "";
        scoopPicker.error = message;
        updateScoopPickerBody();
      }
      showToast("添加 scoop 失败：" + message, "error");
    }
  }

  async function removeScoopPackage(pkg) {
    if (!pkg || state.scoopStatus.busy) return;
    state.scoopStatus.busy = true;
    state.scoopStatus.error = "";
    renderSettings();
    try {
      await runCtl("scoop remove " + Bridge.shellQuote(pkg));
      await loadScoopStatus();
      if (scoopPicker) updateScoopPickerBody();
      showToast("已从 scoop 移除：" + pkg, "success");
    } catch (error) {
      state.scoopStatus.busy = false;
      state.scoopStatus.error = error && error.message ? error.message : String(error);
      renderSettings();
      showToast("移除 scoop 失败：" + state.scoopStatus.error, "error");
    }
  }

  async function handleDelegatedClick(event) {
    var target = event.target && event.target.closest ? event.target.closest("[data-action]") : null;
    if (!target || target.disabled) return;
    var action = target.getAttribute("data-action");
    if (action === "refresh-all") {
      if (target.id === "refresh-all") return; // static listener handles and spins the icon
      refreshAll(false);
    } else if (action === "set-ui-style") {
      var nextStyle = target.getAttribute("data-ui-style");
      if (nextStyle === "miuix" || nextStyle === "material") {
        if (nextStyle !== currentUiStyle()) setUiStyle(nextStyle);
        applyUiStyle(nextStyle);
      }
    } else if (action === "set-ui-color") {
      var nextColor = target.getAttribute("data-ui-color");
      if (nextColor === "auto" || nextColor === "light" || nextColor === "dark") {
        if (nextColor !== currentUiColorMode()) setUiColorMode(nextColor);
      }
    } else if (action === "set-primary") {
      savePrimaryEngine(target.getAttribute("data-engine"));
    } else if (action === "hash-save") {
      saveHashSetting();
    } else if (action === "hash-reset") {
      clearHashSetting();
    } else if (action === "auto-update-toggle") {
      toggleAutoUpdate();
    } else if (action === "auto-update-check") {
      runAutoUpdate(true);
    } else if (action === "scoop-pick") {
      openScoopPicker();
    } else if (action === "scoop-toggle-system") {
      state.scoopHideSystem = state.scoopHideSystem === false;
      renderSettings();
    } else if (action === "scoop-toggle-picker-system") {
      if (scoopPicker) {
        scoopPicker.hideSystem = scoopPicker.hideSystem === false;
        updateScoopPickerBody();
      }
    } else if (action === "scoop-pick-app") {
      addScoopPackage(target.getAttribute("data-pkg"));
    } else if (action === "close-scoop-picker") {
      closeScoopPicker();
    } else if (action === "scoop-apps-refresh") {
      loadAppCatalog(true);
    } else if (action === "scoop-remove") {
      removeScoopPackage(target.getAttribute("data-pkg"));
    } else if (action === "goto-import") {
      state.selectedTarget = target.getAttribute("data-target") || state.selectedTarget;
      switchTab("import", true);
    } else if (action === "open-fallback") {
      openBundledOmk();
    } else if (action === "status-refresh") {
      refreshStatus(target);
    } else if (action === "open-local") {
      openLocalItem(Number(target.getAttribute("data-index")));
    } else if (action === "delete-local") {
      deleteLocalFile(Number(target.getAttribute("data-index")));
    } else if (action === "download-source") {
      downloadSource(target.getAttribute("data-source"));
    } else if (action === "open-repo") {
      openRepository();
    } else if (action === "close-repo") {
      closeRepository();
    } else if (action === "delete-backup") {
      deleteBackup(target.getAttribute("data-target"), target.getAttribute("data-name"));
    } else if (action === "restore-backup") {
      restoreBackup(target.getAttribute("data-target"), target.getAttribute("data-name"));
    } else if (action === "close-modal") {
      closeReview();
    } else if (action === "select-dest" && review && !review.busy) {
      var key = target.getAttribute("data-target");
      if (TARGETS[key] && targetReady(key)) {
        review.target = key;
        review.riskAccepted = false;
        renderReview();
      }
    } else if (action === "confirm-install") {
      confirmReview();
    }
  }

  async function init() {
    hydrateStaticIcons();
    bindStaticEvents();
    var initialTab = (window.location.hash || "").replace(/^#/, "");
    if (!document.getElementById("view-" + initialTab)) initialTab = "overview";
    switchTab(initialTab, false);
    renderOverview();
    renderLocal();
    renderOnline();
    renderBackups();
    renderSettings();
    if (!state.bridge) {
      state.loading = false;
      renderOverview();
      return;
    }
    await refreshAll(true);
    if (state.bridge && state.autoUpdate.enabled && state.primaryTarget) runAutoUpdate(false);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
