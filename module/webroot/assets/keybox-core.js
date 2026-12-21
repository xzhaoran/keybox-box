/*
 * Keybox Box - offline keybox inspection helpers
 * Derived from Integrity Box's Keybox Loader / Keybox Source pages.
 * Copyright (C) MeowDump and Keybox Box contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * This file parses public certificate metadata in the WebView. Private-key
 * material is never displayed by the UI and is only held in memory briefly
 * when the user explicitly selects or downloads a keybox.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.KeyboxCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function normalizeSerial(value) {
    var serial = String(value == null ? "" : value).trim().toLowerCase();
    serial = serial.replace(/^0x/, "").replace(/[:\s-]/g, "");
    serial = serial.replace(/^0+/, "");
    return serial || "0";
  }

  function parseStatusList(raw) {
    var data = JSON.parse(String(raw == null ? "" : raw));
    if (!data || !data.entries || typeof data.entries !== "object" || Array.isArray(data.entries)) {
      throw new Error("status.json 缺少 entries 对象");
    }
    var entries = new Map();
    Object.keys(data.entries).forEach(function (serial) {
      if (!String(serial).trim()) return;
      entries.set(normalizeSerial(serial), data.entries[serial]);
    });
    return entries;
  }

  function readAsn1Element(bytes, offset) {
    if (offset >= bytes.length) throw new Error("证书数据意外结束");
    var tag = bytes[offset++];
    if (offset >= bytes.length) throw new Error("ASN.1 长度无效");
    var length = bytes[offset++];
    if (length & 0x80) {
      var count = length & 0x7f;
      if (!count || count > 4 || offset + count > bytes.length) throw new Error("ASN.1 长度编码无效");
      length = 0;
      for (var i = 0; i < count; i++) length = length * 256 + bytes[offset++];
    }
    var contentStart = offset;
    var end = contentStart + length;
    if (end > bytes.length) throw new Error("证书数据被截断");
    return { tag: tag, contentStart: contentStart, length: length, end: end };
  }

  function parseCertificateTime(bytes, element) {
    var raw = "";
    for (var i = element.contentStart; i < element.end; i++) raw += String.fromCharCode(bytes[i]);
    var year, month, day, hour, minute, second, zone = "Z";
    if (element.tag === 0x17) {
      var m = raw.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(Z|[+-]\d{4})$/);
      if (!m) throw new Error("证书 UTCTime 无效");
      year = Number(m[1]);
      year += year >= 50 ? 1900 : 2000;
      month = Number(m[2]) - 1;
      day = Number(m[3]);
      hour = Number(m[4]);
      minute = Number(m[5]);
      second = Number(m[6] || 0);
      zone = m[7];
    } else if (element.tag === 0x18) {
      var g = raw.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.\d+)?(Z|[+-]\d{4})$/);
      if (!g) throw new Error("证书 GeneralizedTime 无效");
      year = Number(g[1]);
      month = Number(g[2]) - 1;
      day = Number(g[3]);
      hour = Number(g[4]);
      minute = Number(g[5]);
      second = Number(g[6]);
      zone = g[7];
    } else {
      throw new Error("不支持的证书时间格式");
    }
    if (zone === "Z") return new Date(Date.UTC(year, month, day, hour, minute, second));
    var sign = zone.charAt(0) === "+" ? 1 : -1;
    var offsetMinutes = sign * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(3, 5)));
    return new Date(Date.UTC(year, month, day, hour, minute, second) - offsetMinutes * 60000);
  }

  function certificateSerialAndExpiryFromDer(bytes) {
    var cert = readAsn1Element(bytes, 0);
    if (cert.tag !== 0x30) throw new Error("X.509 证书不是 DER sequence");
    var tbs = readAsn1Element(bytes, cert.contentStart);
    if (tbs.tag !== 0x30) throw new Error("缺少 TBSCertificate");
    var offset = tbs.contentStart;
    var field = readAsn1Element(bytes, offset);
    if (field.tag === 0xa0) {
      offset = field.end;
      field = readAsn1Element(bytes, offset);
    }
    if (field.tag !== 0x02 || !field.length) throw new Error("未找到证书序列号");
    var serial = "";
    for (var i = field.contentStart; i < field.end; i++) serial += bytes[i].toString(16).padStart(2, "0");
    offset = field.end;
    offset = readAsn1Element(bytes, offset).end; // signature algorithm
    offset = readAsn1Element(bytes, offset).end; // issuer
    var validity = readAsn1Element(bytes, offset);
    if (validity.tag !== 0x30) throw new Error("未找到证书有效期");
    var notBefore = readAsn1Element(bytes, validity.contentStart);
    var notAfter = readAsn1Element(bytes, notBefore.end);
    var expiry = parseCertificateTime(bytes, notAfter);
    if (isNaN(expiry.getTime())) throw new Error("无法解析证书到期时间");
    return { serial: normalizeSerial(serial), expiry: expiry };
  }

  function certificateBlocks(text) {
    var source = String(text == null ? "" : text).trim();
    var blocks = [];
    var re = /-----BEGIN (?:X509 )?CERTIFICATE-----([\s\S]*?)-----END (?:X509 )?CERTIFICATE-----/g;
    var m;
    while ((m = re.exec(source))) blocks.push(m[1]);
    if (!blocks.length) {
      if (/-----BEGIN [^-]+-----/.test(source)) throw new Error("PEM 块不是证书");
      var raw = source.replace(/<[^>]*>/g, "").trim();
      if (raw) blocks.push(raw);
    }
    return blocks.map(function (block) {
      return block.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
    }).filter(Boolean);
  }

  function decodeCertificateBlock(encoded) {
    var block = String(encoded || "");
    while (block.length % 4) block += "=";
    var bin = atob(block);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return certificateSerialAndExpiryFromDer(bytes);
  }

  function parseXml(xml) {
    if (typeof DOMParser === "undefined") throw new Error("当前环境不支持 DOMParser");
    var doc = new DOMParser().parseFromString(String(xml == null ? "" : xml), "application/xml");
    var errors = doc.getElementsByTagName("parsererror");
    if (errors && errors.length) throw new Error("Keybox XML 格式错误");
    if (!doc.documentElement) throw new Error("Keybox XML 为空");
    return doc;
  }

  function localName(node) {
    return String((node && (node.localName || node.nodeName)) || "").split(":").pop().toLowerCase();
  }

  function allElements(doc) {
    return Array.prototype.slice.call(doc.getElementsByTagName("*"));
  }

  function uniquePush(list, value) {
    var text = String(value == null ? "" : value).trim();
    if (text && list.indexOf(text) === -1) list.push(text);
  }

  function readMetadata(doc) {
    var metadata = {
      rootName: doc.documentElement ? localName(doc.documentElement) : "",
      deviceIds: [],
      keyAlgorithms: [],
      certificateFormats: [],
      numberOfCertificates: [],
      privateKeyCount: 0,
      privateKeyKind: "none"
    };
    allElements(doc).forEach(function (node) {
      var name = localName(node);
      if (name === "keybox") {
        var deviceId = node.getAttribute("DeviceID") || node.getAttribute("deviceID") || node.getAttribute("deviceid");
        if (deviceId) uniquePush(metadata.deviceIds, deviceId);
      }
      if (name === "numberofcertificates") uniquePush(metadata.numberOfCertificates, node.textContent);
      if (name === "certificate") {
        var format = node.getAttribute("format");
        if (format) uniquePush(metadata.certificateFormats, format);
      }
      if (name === "key") {
        var algorithm = node.getAttribute("algorithm");
        if (algorithm) uniquePush(metadata.keyAlgorithms, algorithm);
      }
      if (name === "privatekey") {
        metadata.privateKeyCount++;
        var pem = node.textContent || "";
        if (/-----BEGIN EC PRIVATE KEY-----/.test(pem)) metadata.privateKeyKind = "sec1-ec";
        else if (/-----BEGIN (?:RSA )?PRIVATE KEY-----/.test(pem)) {
          if (metadata.privateKeyKind === "none") metadata.privateKeyKind = "pkcs8";
        } else if (pem.trim() && metadata.privateKeyKind === "none") metadata.privateKeyKind = "unknown";
      }
    });
    return metadata;
  }

  function extractCertificatesFromDoc(doc) {
    var nodes = allElements(doc).filter(function (node) { return localName(node) === "certificate"; });
    if (!nodes.length) throw new Error("未找到 Certificate 条目");
    var certificates = [];
    var errors = [];
    nodes.forEach(function (node, index) {
      var blocks;
      try {
        blocks = certificateBlocks(node.textContent || "");
        if (!blocks.length) throw new Error("证书内容为空");
      } catch (e) {
        errors.push("证书 " + (index + 1) + "：" + (e.message || e));
        return;
      }
      blocks.forEach(function (block) {
        try {
          certificates.push(decodeCertificateBlock(block));
        } catch (e) {
          errors.push("证书 " + (index + 1) + "：" + (e.message || e));
        }
      });
    });
    var serials = [];
    certificates.forEach(function (cert) {
      if (serials.indexOf(cert.serial) === -1) serials.push(cert.serial);
    });
    return { certificateCount: nodes.length, certificates: certificates, serials: serials, errors: errors };
  }

  function statusHas(statusEntries, serial) {
    if (!statusEntries) return false;
    if (typeof statusEntries.has === "function") return statusEntries.has(serial);
    return Object.prototype.hasOwnProperty.call(statusEntries, serial);
  }

  function statusGet(statusEntries, serial) {
    if (!statusEntries) return undefined;
    if (typeof statusEntries.get === "function") return statusEntries.get(serial);
    return statusEntries[serial];
  }

  function inspectKeyboxXml(xml, statusEntries) {
    var result = {
      state: "invalid",
      detail: "",
      serials: [],
      matches: [],
      certificateCount: 0,
      certificates: [],
      errors: [],
      expiry: null,
      remainingDays: null,
      metadata: null
    };
    var doc;
    try {
      doc = parseXml(xml);
      result.metadata = readMetadata(doc);
    } catch (e) {
      result.detail = e.message || String(e);
      return result;
    }

    var parsed;
    try {
      parsed = extractCertificatesFromDoc(doc);
    } catch (e) {
      result.detail = e.message || String(e);
      return result;
    }
    result.certificateCount = parsed.certificateCount;
    result.certificates = parsed.certificates;
    result.serials = parsed.serials;
    result.errors = parsed.errors;

    if (!parsed.certificates.length || !parsed.serials.length) {
      result.detail = parsed.errors.join("；") || "无法从证书中提取序列号";
      return result;
    }

    parsed.serials.forEach(function (serial) {
      if (statusHas(statusEntries, serial)) {
        var entry = statusGet(statusEntries, serial);
        result.matches.push({
          serial: serial,
          status: String((entry && entry.status) || "LISTED").toUpperCase(),
          reason: String((entry && entry.reason) || "")
        });
      }
    });

    var expiries = parsed.certificates.map(function (cert) { return cert.expiry; }).filter(function (date) {
      return date instanceof Date && !isNaN(date.getTime());
    });
    var expiry = expiries.length ? new Date(Math.min.apply(null, expiries.map(function (date) { return date.getTime(); }))) : null;
    result.expiry = expiry ? expiry.toISOString() : null;

    if (result.matches.length) {
      result.state = "revoked";
      result.detail = "有 " + result.matches.length + " 个证书序列号出现在 Google 状态列表中。";
      return result;
    }
    if (expiry && expiry.getTime() <= Date.now()) {
      result.state = "expired";
      result.detail = "证书链中最早的到期时间已经过去。";
      return result;
    }
    if (parsed.errors.length) {
      result.state = "unknown";
      result.detail = parsed.errors.length + " 个证书或证书块无法解析，无法确认整条证书链。";
      return result;
    }
    if (!expiry) {
      result.state = "unknown";
      result.detail = "无法确定证书到期时间。";
      return result;
    }
    result.remainingDays = Math.ceil((expiry.getTime() - Date.now()) / 86400000);
    if (!statusEntries) {
      result.state = "unknown";
      result.detail = "证书已解析且未过期，但尚未缓存 Google 吊销列表，无法判断是否被吊销。";
      return result;
    }
    result.state = "valid";
    result.detail = "所有证书序列号均未命中当前缓存的 Google 状态列表，且证书链尚未过期。";
    return result;
  }

  function sanitizeXmlPreview(xml) {
    var doc = parseXml(xml);
    allElements(doc).forEach(function (node) {
      if (localName(node) === "privatekey") node.textContent = "[已隐藏：私钥内容]";
    });
    if (typeof XMLSerializer === "undefined") throw new Error("当前环境不支持 XMLSerializer");
    return new XMLSerializer().serializeToString(doc).replace(/></g, ">\n<");
  }

  return {
    normalizeSerial: normalizeSerial,
    parseStatusList: parseStatusList,
    readAsn1Element: readAsn1Element,
    certificateSerialAndExpiryFromDer: certificateSerialAndExpiryFromDer,
    certificateBlocks: certificateBlocks,
    decodeCertificateBlock: decodeCertificateBlock,
    inspectKeyboxXml: inspectKeyboxXml,
    sanitizeXmlPreview: sanitizeXmlPreview
  };
});
