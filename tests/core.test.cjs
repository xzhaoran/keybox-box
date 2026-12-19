/* Node-side tests for DER/serial helpers plus a headless-Edge DOM test. */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const Core = require("../module/webroot/assets/keybox-core.js");

const ROOT = path.resolve(__dirname, "..");
const TMP = path.join(__dirname, ".tmp-core");
const OPENSSL = "D:\\Git\\usr\\bin\\openssl.exe";
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log("  PASS  " + name);
  } catch (error) {
    console.error("  FAIL  " + name + "\n" + error.stack);
    process.exitCode = 1;
  }
}

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

const keyPath = path.join(TMP, "test-key.pem");
const certPath = path.join(TMP, "test-cert.pem");
const generated = spawnSync(OPENSSL, [
  "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes",
  "-keyout", keyPath, "-out", certPath, "-days", "45", "-subj", "/CN=Keybox-Box-Test",
  "-set_serial", "0x00A1B2C3"
], { encoding: "utf8", windowsHide: true });
if (generated.status !== 0 || !fs.existsSync(certPath)) {
  console.error("OpenSSL fixture generation failed:\n" + generated.stderr + generated.stdout);
  process.exit(1);
}
const certPem = fs.readFileSync(certPath, "utf8").trim();

console.log("\n[1] Node core helpers");
test("normalizeSerial strips 0x, separators and leading zeros", () => {
  assert.strictEqual(Core.normalizeSerial("0x00:A1-b2 c3"), "a1b2c3");
  assert.strictEqual(Core.normalizeSerial("0000"), "0");
});
test("parseStatusList normalizes map keys", () => {
  const map = Core.parseStatusList('{"entries":{"00A1:B2C3":{"status":"REVOKED"}}}');
  assert.strictEqual(map.size, 1);
  assert.strictEqual(map.get("a1b2c3").status, "REVOKED");
});
test("parseStatusList rejects missing/array entries", () => {
  assert.throws(() => Core.parseStatusList('{"entries":[]}'));
  assert.throws(() => Core.parseStatusList('{"foo":{}}'));
  assert.throws(() => Core.parseStatusList("not json"));
});
test("PEM blocks and DER decode recover serial and future expiry", () => {
  const blocks = Core.certificateBlocks(certPem);
  assert.strictEqual(blocks.length, 1);
  const decoded = Core.decodeCertificateBlock(blocks[0]);
  assert.strictEqual(decoded.serial, "a1b2c3");
  const days = (decoded.expiry.getTime() - Date.now()) / 86400000;
  assert.ok(days > 43 && days < 47, "unexpected remaining days: " + days);
});
test("raw base64 certificate without PEM header is accepted", () => {
  const raw = certPem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const blocks = Core.certificateBlocks(raw);
  assert.strictEqual(blocks.length, 1);
  assert.strictEqual(Core.decodeCertificateBlock(blocks[0]).serial, "a1b2c3");
});
test("non-certificate PEM is rejected", () => {
  assert.throws(() => Core.certificateBlocks("-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----"));
});
test("malformed DER throws instead of returning a partial serial", () => {
  assert.throws(() => Core.decodeCertificateBlock("AQID"));
});

// Build a second fixture with expired dates for the DOM test. Its signature
// is intentionally no longer valid; the metadata parser never verifies it.
const der = Buffer.from(certPem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""), "base64");
let latin = der.toString("latin1");
const timeMatches = latin.match(/\d{12}Z/g) || [];
assert.strictEqual(timeMatches.length, 2, "expected two UTCTime fields in generated certificate");
latin = latin.replace(/\d{12}Z/g, "250101000000Z");
const expiredPem = "-----BEGIN CERTIFICATE-----\n" + Buffer.from(latin, "latin1").toString("base64").match(/.{1,64}/g).join("\n") + "\n-----END CERTIFICATE-----";

fs.writeFileSync(path.join(TMP, "browser-fixture.js"), "window.__KBX_FIXTURE__ = " + JSON.stringify({ certPem, expiredPem, serial: "a1b2c3" }) + ";\n");

console.log("\n[2] Headless Edge DOM tests (real DOMParser / XMLSerializer)");
if (!fs.existsSync(EDGE)) {
  console.error("  FAIL  Microsoft Edge not found at " + EDGE);
  process.exitCode = 1;
} else {
  const htmlUrl = require("url").pathToFileURL(path.join(__dirname, "browser.test.html")).href;
  const profile = path.join(TMP, "edge-profile");
  const browser = spawnSync(EDGE, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions",
    "--allow-file-access-from-files", "--virtual-time-budget=5000",
    "--user-data-dir=" + profile, "--dump-dom", htmlUrl
  ], { encoding: "utf8", timeout: 45000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  const dom = browser.stdout || "";
  const lines = dom.match(/<pre id="result">([\s\S]*?)<\/pre>/);
  if (!lines) {
    console.error("  FAIL  browser test page produced no result DOM");
    console.error(dom.slice(0, 1000));
    console.error(browser.stderr ? browser.stderr.slice(0, 1500) : "");
    process.exitCode = 1;
  } else {
    const readable = lines[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    console.log(readable.split("\n").map(line => "  " + line).join("\n"));
    const match = readable.match(/RESULT: (\d+) passed, (\d+) failed/);
    if (!match || Number(match[2]) !== 0) process.exitCode = 1;
    else passed += Number(match[1]);
  }
}

if (process.exitCode) {
  console.error("\nTests failed; fixtures kept at " + TMP);
} else {
  console.log("\nCore result: " + passed + " passed, 0 failed");
  fs.rmSync(TMP, { recursive: true, force: true });
}
