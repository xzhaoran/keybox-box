/*
 * Keybox Box - KernelSU-compatible WebUI shell bridge
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Only the root-manager-provided ksu.exec API is used. There is no local
 * network CGI server and no HTTP command endpoint in this module.
 */
(function () {
  "use strict";

  var callbackCounter = 0;

  function isExecApi(value) {
    return value && typeof value.exec === "function";
  }

  function findNativeApi() {
    var scopes = [window];
    try { if (window.parent && window.parent !== window) scopes.push(window.parent); } catch (e) {}
    try { if (window.top && window.top !== window && window.top !== window.parent) scopes.push(window.top); } catch (e) {}
    var i;
    for (i = 0; i < scopes.length; i++) {
      try {
        if (isExecApi(scopes[i].ksu)) return scopes[i].ksu;
        if (isExecApi(scopes[i].kernelsu)) return scopes[i].kernelsu;
      } catch (e) {}
    }
    return null;
  }

  function normalizeResult(result) {
    if (result && typeof result === "object") {
      var numericCode = result.errno;
      if (numericCode === undefined) numericCode = result.code;
      var code = Number(numericCode);
      return {
        code: isFinite(code) ? code : 0,
        stdout: typeof result.stdout === "string" ? result.stdout : String(result.stdout == null ? "" : result.stdout),
        stderr: typeof result.stderr === "string" ? result.stderr : String(result.stderr == null ? "" : result.stderr)
      };
    }
    return { code: 0, stdout: String(result == null ? "" : result), stderr: "" };
  }

  function shellQuote(value) {
    return "'" + String(value).replace(/'/g, "'\\''") + "'";
  }

  function runViaApi(api, command) {
    return new Promise(function (resolve, reject) {
      if (!api) {
        reject(new Error("未检测到 Root WebUI 的 ksu.exec 接口。请在已授权的 Root 管理器 WebUI 中打开本模块。"));
        return;
      }
      if (!command || typeof command !== "string") {
        reject(new Error("空的 shell 命令"));
        return;
      }

      var callbackName = "__kbx_shell_cb_" + Date.now() + "_" + (++callbackCounter);
      var finished = false;
      var targets = [];
      targets.push(window);
      try { if (window.parent && window.parent !== window) targets.push(window.parent); } catch (e) {}
      try { if (window.top && window.top !== window) targets.push(window.top); } catch (e) {}

      function cleanup() {
        targets.forEach(function (target) {
          try {
            if (target[callbackName] === callback) delete target[callbackName];
          } catch (e) {}
        });
      }

      function finish(code, stdout, stderr) {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        cleanup();
        resolve(normalizeResult({ errno: code, stdout: stdout, stderr: stderr }));
      }

      function callback() {
        if (arguments.length === 1 && arguments[0] && typeof arguments[0] === "object") {
          var value = normalizeResult(arguments[0]);
          finish(value.code, value.stdout, value.stderr);
        } else {
          finish(arguments[0], arguments[1], arguments[2]);
        }
      }

      var timeout = setTimeout(function () {
        if (finished) return;
        finished = true;
        cleanup();
        reject(new Error("Root shell 命令超时"));
      }, 130000);

      targets.forEach(function (target) {
        try { target[callbackName] = callback; } catch (e) {}
      });

      try {
        var returned = api.exec(command, "{}", callbackName);
        // Some KernelSU-compatible implementations also return a Promise.
        if (returned && typeof returned.then === "function") {
          returned.then(function (value) {
            if (finished) return;
            var normalized = normalizeResult(value);
            finish(normalized.code, normalized.stdout, normalized.stderr);
          }).catch(function (error) {
            if (finished) return;
            finished = true;
            clearTimeout(timeout);
            cleanup();
            reject(error instanceof Error ? error : new Error(String(error)));
          });
        }
      } catch (error) {
        if (!finished) {
          finished = true;
          clearTimeout(timeout);
          cleanup();
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      }
    });
  }

  function exec(command) {
    // Test-only injection point used by the offline UI harness. Normal
    // WebUI sessions never define this global and always use ksu.exec.
    if (typeof window.__KBX_TEST_EXEC__ === "function") {
      return Promise.resolve(window.__KBX_TEST_EXEC__(command)).then(normalizeResult);
    }
    return runViaApi(findNativeApi(), command);
  }

  window.KeyboxBridge = {
    exec: exec,
    shellQuote: shellQuote,
    isAvailable: function () { return typeof window.__KBX_TEST_EXEC__ === "function" || !!findNativeApi(); }
  };
})();
