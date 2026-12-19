/*
 * Offline UI regression tests and screenshot harness.
 * - Serves the real module WebUI on localhost, with a test-only ksu.exec mock.
 * - Never uses or writes any real /data path; all mock paths live in memory.
 * Run: node tests/ui.test.cjs [--screenshots-only]
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const WEBROOT = path.join(ROOT, "module", "webroot");
const ARTIFACTS = path.join(__dirname, "artifacts");
const TMP = path.join(os.tmpdir(), "keybox-box-ui-" + process.pid);
const OPENSSL = "D:\\Git\\usr\\bin\\openssl.exe";
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const MIME = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };
const screenshotsOnly = process.argv.includes("--screenshots-only");
const skipScreenshots = process.argv.includes("--no-screenshots");
const requestedScenarios = process.argv.slice(2).filter(arg => !arg.startsWith("--"));

fs.mkdirSync(TMP, { recursive: true });
fs.mkdirSync(ARTIFACTS, { recursive: true });

function makeCert(name, serial, days) {
  const key = path.join(TMP, name + "-key.pem");
  const cert = path.join(TMP, name + "-cert.pem");
  const run = spawnSync(OPENSSL, [
    "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes",
    "-keyout", key, "-out", cert, "-days", String(days), "-subj", "/CN=Keybox-Box-" + name,
    "-set_serial", serial
  ], { encoding: "utf8", windowsHide: true });
  if (run.status !== 0) throw new Error("openssl failed: " + run.stderr);
  return fs.readFileSync(cert, "utf8").trim();
}

const certA = makeCert("valid", "0x00A1B2C3", 45);
const certB = makeCert("revoked", "0x00D4E5F6", 45);
const derA = Buffer.from(certA.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""), "base64");
const timeMatches = derA.toString("latin1").match(/\d{12}Z/g) || [];
assert.strictEqual(timeMatches.length, 2);
const expiredDer = Buffer.from(derA.toString("latin1").replace(/\d{12}Z/g, "250101000000Z"), "latin1");
const certExpired = "-----BEGIN CERTIFICATE-----\n" + expiredDer.toString("base64").match(/.{1,64}/g).join("\n") + "\n-----END CERTIFICATE-----";
const serialA = "a1b2c3";
const serialB = "d4e5f6";

function keybox(deviceId, cert, count, keyType) {
  const key = keyType === "pkcs8" ? "-----BEGIN PRIVATE KEY-----\nUI-SECRET-PRIVATE-MARKER\n-----END PRIVATE KEY-----" :
    "-----BEGIN EC PRIVATE KEY-----\nUI-SECRET-PRIVATE-MARKER\n-----END EC PRIVATE KEY-----";
  let certs = "";
  for (let i = 0; i < count; i++) certs += '<Certificate format="pem">' + cert + "</Certificate>";
  return '<?xml version="1.0" encoding="utf-8"?><AndroidAttestation><NumberOfKeyboxes>1</NumberOfKeyboxes><Keybox DeviceID="' + deviceId +
    '"><Key algorithm="ecdsa"><PrivateKey format="pem">' + key + "</PrivateKey><CertificateChain><NumberOfCertificates>" + count +
    "</NumberOfCertificates>" + certs + "</CertificateChain></Key></Keybox></AndroidAttestation>";
}

const activeValid = keybox("MOCK-ACTIVE-VALID", certA, 3, "sec1");
const activeExpired = keybox("MOCK-TEESIM-EXPIRED", certExpired, 3, "sec1");
const downloadValid = keybox("DOWNLOAD-VALID", certA, 3, "sec1");
const downloadRevoked = keybox("DOWNLOAD-REVOKED", certB, 3, "sec1");
const downloadExpired = keybox("DOWNLOAD-EXPIRED", certExpired, 3, "sec1");
const downloadPkcs8 = keybox("DOWNLOAD-PKCS8", certA, 3, "pkcs8");
const officialDownload = keybox("ONLINE-OFFICIAL-VALID", certA, 3, "sec1");
const specterDownload = keybox("ONLINE-SPECTER-REVOKED", certB, 3, "sec1");
const statusJson = JSON.stringify({ entries: { [serialB]: { status: "REVOKED", reason: "KEY_COMPROMISE" } } });
const OMK_BUNDLED_PATH = "/data/adb/modules/bszip/webroot/bin/keybox.xml";
const PRIMARY_PREF_PATH = "/data/adb/keybox-box/primary_engine";
const BOOT_HASH_PATH = "/data/adb/keybox-box/boot_hash";
const OMK_INJECTOR_PATH = "/data/misc/keystore/omk/injector.toml";
const nowSec = Math.floor(Date.now() / 1000);
const MOCK_ICONS = {
  gms: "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",
  vending: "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",
  grok: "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",
  wood: "UklGRq4GAABXRUJQVlA4WAoAAAAwAAAAXwAAXwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZBTFBIEQIAAA2Qw///2UzfpOHrqbE+Z9u2bVurMdnTTdZk27a1+2bf1W3S5Ji01+98r4iYABRR8Aa61m2p+32iqmqiLKG0pmFlc/lC8nvm0ZubX5M2Su5tN2Ec/mlJFjVV8XgDepsaXUPq4f13kiWpXNoL5S2PGV//xsr3RZN3dQbByKBld2cYxWl/CiSFiRvGXi+CsLobeAaPPV9su5H3g+vCdmMNZ/I5sB02u7fhRNgNvh3mj7IcrAbjQZ0X/a1jF0qY//T2n+RjIH1+iPGHbWBdsWvcb5XdaWH4i3cAloG3sGI54O1BDANvx9EBzENNb2A8NYzfL4zhNuxkBbjLvhA5RLuy61yTXa027Jrr7HQ/O5+PndfDTlTYKSo7VWOniexEmZ0k0cN/b5sSOdOQ2VkiOSurkcvmVHK5vELOKHjIFZJecqnvAXLxjE4u86wFuacva5N7d707udvfguQ+JFWZmpmwD42ldgrYN4HaPuB+3TCxr8+BxLWhxC4CwOolAi172W/vH42hdRx/nLLRTyo160/5UadIDcdfbz5dSGkjHC7uNIjQuStO7JHzO9B5sh6Ojd6zh5G5tBoujXHt51PZeAGurUUvTvlopIegqDdGbhorULDPTkaRjSmPV/QPl92388tRwrfL7zaZMFQuI+PUvhcocfzGvtPeWKcaLTW/V1RUTZSkEpmmlc3lrVQ88+L1zc9xFBEAVlA4IKYCAACQEgCdASpgAGAAPmEskkakIqGhKBjqqIAMCU2nK8/3/7H9+eWSMNDL8QDcAboB0gHPreyT+3v7GE7cX4AY0Bmmoyc5Mzv8xCm8T81dZgfkgG/KGdifsAHxiaS5hQxFkOcwZi9+ippkiPxktK7YkEiaDr9C8HMebjZCPMK04OQZpVQclcGCZZS7gqCejVmrllQR9Q1ut7jp6aO3wnvoAP787S4QVBHCg4Zi//L0SXofb9cunJmYbZ90Pmrfl3nOVfYHwXz7w+Z3uJX57DgNKwylB22z7zldiYmHYn0/4hPHAXprX+6ACoqGlNvlBoo1TvacQHU9g4DpYNTyBPIBrmDzTJsSZvxwfYdPFBUUtfvudH9Rkh0jex48+5fNUyBVn8XLuh3LhNN45gaKlROddTfedP/Lq/1AbkGdBCpf7wR71KpjMqcFoaB8FQAvXDavVNYkS6tD+dQvS4rMPqVX0CdcgUuYGQV+hitV+ub80NCAvI/8YYSlzMC+72L9gBYujs5Bf/X/B/jVH4+sFmaOZvJ0DHLK+OOwpYRn4FadlXdrfcnD9y24w/J39emmOMpTZf/Zd94sI4CSB6HEgzvvX5Qb/MbZ8/mJKfwzpJU4KSbX6QAeyr+2riBb/7ABX5+H/kv0e2IRTGP85gOj8QImEUgA+3/lxNSaUnKj6GWVnhQLBMvTH8Qt3Quw7QElLcQhIfd0Q9y/UmsLbkdU7uNX8vjyQV8ICyKmkjCBi9tvOtN5RhQBLUAMuzOQeWHDiaQxd1b01AygkyBsHGQD3pO99GU0RmRHgzvQ+xZq5a9YLdnVPVBp1n/KYiDvNyRHoH7C7e+Mmk//GblWHKs7kqYQYP9n+0V+AfEjO2zGVedPX5tx/cmRPKHu4K1b5W9K9zoS5Myn/dSAAAA="
};
const MOCK_APPS = [
  { pkg: "com.google.android.gms", label: "Google Play 服务", icon: MOCK_ICONS.gms, system: true },
  { pkg: "com.android.vending", label: "Google Play 商店", icon: MOCK_ICONS.vending, system: true },
  { pkg: "com.android.systemui", label: "系统界面", icon: MOCK_ICONS.vending, system: true },
  { pkg: "com.android.settings", label: "设置", icon: MOCK_ICONS.grok, system: true },
  { pkg: "com.example.app", label: "示例应用", icon: MOCK_ICONS.gms, system: false },
  { pkg: "com.example.chat", label: "聊天", icon: MOCK_ICONS.vending, system: false },
  { pkg: "ai.x.grok", label: "Grok", icon: MOCK_ICONS.grok, system: false },
  { pkg: "com.One.WoodenLetter", label: "一个木函", icon: MOCK_ICONS.wood, system: false },
  { pkg: "com.example.ts", label: "TypeScript 示例", icon: MOCK_ICONS.gms, system: false }
];

const initialFiles = {
  "/data/adb/tricky_store/keybox.xml": activeValid,
  "/data/adb/teesim/keybox.xml": activeExpired,
  "/data/adb/keybox-box/status.json": statusJson,
  "/data/adb/keybox-box/status.source": "online\n",
  "/sdcard/Download/keybox-valid.xml": downloadValid,
  "/sdcard/Download/archive/keybox-revoked.xml": downloadRevoked,
  "/sdcard/Download/keybox-expired.xml": downloadExpired,
  "/sdcard/Download/keybox-pkcs8.xml": downloadPkcs8,
  "/sdcard/Download/notes.xml": "<notes><text>not a keybox</text></notes>"
};
const initialBackups = [
  { target: "tricky", size: 4567, mtime: nowSec - 86400, name: "20261218-103000.xml" },
  { target: "tricky", size: 4480, mtime: nowSec - 172800, name: "20261217-090000.xml" },
  { target: "teesim", size: 4620, mtime: nowSec - 259200, name: "20261216-081500.xml" }
];
const initialBackupFiles = {
  ["tricky/" + initialBackups[0].name]: activeValid,
  ["tricky/" + initialBackups[1].name]: downloadValid,
  ["teesim/" + initialBackups[2].name]: activeExpired
};

function buildMock() {
  const data = { files: initialFiles, backups: initialBackups, backupFiles: initialBackupFiles, statusMtime: nowSec - 1800,
    dirs: { tricky: true, omk: false, teesim: true }, nowSec, officialDownload, specterDownload, statusJson,
    downloadRevoked, downloadValid, engines: [{ key: "tricky", reason: "module:tricky_store" }],
    scoop: { present: false, packages: [] }, hashCurrent: "5f".repeat(32),
    apps: MOCK_APPS, appsGenerated: nowSec, appsListCalls: 0, appsRefreshCalls: 0, refreshAdded: false,
    paths: { pref: PRIMARY_PREF_PATH, hash: BOOT_HASH_PATH, scoop: OMK_INJECTOR_PATH } };
  return "(function(){\n" +
    "var D=" + JSON.stringify(data) + ";\n" +
    "window.__KBX_TEST_DATA__=D;\n" +
    "window.__KBX_TEST_CALLS__=[];\n" +
    "var SC=new URLSearchParams(location.search).get('scenario'); if(SC==='empty-device'){delete D.files['/data/adb/tricky_store/keybox.xml'];delete D.files['/data/adb/teesim/keybox.xml'];delete D.files['/data/adb/keybox-box/status.json'];delete D.files['/data/adb/keybox-box/status.source'];D.dirs={tricky:true,omk:false,teesim:false};D.backups=[];} if(SC==='omk-bundled'){delete D.files['/data/adb/tricky_store/keybox.xml'];delete D.files['/data/adb/teesim/keybox.xml'];delete D.files['/data/adb/keybox-box/status.json'];delete D.files['/data/adb/keybox-box/status.source'];D.files['" + OMK_BUNDLED_PATH + "']=D.officialDownload;D.dirs={tricky:true,omk:false,teesim:false};D.backups=[];}\n" +
    "if(SC==='omk-bundled'){D.engines=[{key:'omk',reason:'module:TS_bszip'}];D.files['" + OMK_BUNDLED_PATH + "']=D.downloadRevoked;} if(SC==='no-engine'){D.engines=[];delete D.files['/data/adb/tricky_store/keybox.xml'];delete D.files['/data/adb/teesim/keybox.xml'];D.backups=[];} if((SC==='settings-omk'||SC==='settings-omk-picker')){D.engines=[{key:'omk',reason:'module:TS_bszip'}];D.scoop={present:true,packages:['com.google.android.gms','com.android.vending']};D.dirs={tricky:true,omk:false,teesim:false};delete D.files['/data/adb/tricky_store/keybox.xml'];delete D.files['/data/adb/teesim/keybox.xml'];D.backups=[];} if(SC==='settings-omk-actual'){D.engines=[{key:'omk',reason:'module:TS_bszip'},{key:'omk',reason:'runtime-data'}];D.paths.scoop='/data/local/tmp/omk_injector.disabled';D.scoop={present:true,packages:['ai.x.grok','com.One.WoodenLetter']};D.dirs={tricky:true,omk:false,teesim:false};delete D.files['/data/adb/tricky_store/keybox.xml'];delete D.files['/data/adb/teesim/keybox.xml'];D.backups=[];} if(SC==='settings-both'){D.engines=[{key:'omk',reason:'module:TS_bszip'},{key:'tricky',reason:'module:tricky_store'},{key:'tricky',reason:'runtime-keybox'}];D.scoop={present:true,packages:['com.google.android.gms']};}\n" +
    "var T={'tricky':'/data/adb/tricky_store/keybox.xml','omk':'/data/misc/keystore/omk/keybox.xml','teesim':'/data/adb/teesim/keybox.xml'};\n" +
    // SukiSU Nova 3.x normalizes every non-zero native exit code to 1.
    "function done(errno,stdout,stderr){return {errno:errno?1:0,stdout:stdout||'',stderr:stderr||''};}\n" +
    "function backup(name){var t=T[name]; if(!Object.prototype.hasOwnProperty.call(D.files,t))return 'none'; var stamp='20261219-223000'; var n=stamp+'.xml',i=2; while(D.backups.some(function(b){return b.target===name&&b.name===n;})){n=stamp+'-'+(i++)+'.xml';} D.backupFiles[name+'/'+n]=D.files[t]; D.backups.push({target:name,size:D.files[t].length,mtime:D.nowSec,name:n}); return n;}\n" +
    "function primaryKey(){var pref=Object.prototype.hasOwnProperty.call(D.files,D.paths.pref)?String(D.files[D.paths.pref]).trim():''; var keys=D.engines.map(function(e){return e.key;}); if(pref&&keys.indexOf(pref)!==-1)return pref; var order=['omk','tricky','teesim']; for(var i=0;i<order.length;i++)if(keys.indexOf(order[i])!==-1)return order[i]; return '';}\n" +
    "window.__KBX_TEST_EXEC__=function(s){\n" +
    " s=String(s); window.__KBX_TEST_CALLS__.push(s);\n" +
    " var ex=s.match(/^if \\[ -f '([^']+)' \\]; then printf '1'; else printf '0'; fi$/); if(ex){var xp=ex[1]; var xbp=xp.indexOf('/data/adb/keybox-box/backups/')===0?xp.slice('/data/adb/keybox-box/backups/'.length):''; var found=Object.prototype.hasOwnProperty.call(D.files,xp)||(xbp&&Object.prototype.hasOwnProperty.call(D.backupFiles,xbp)); return done(0,found?'1':'0','');}\n" +
    " var r=s.match(/^cat -- '([^']+)'$/); if(r){var p=r[1]; if(Object.prototype.hasOwnProperty.call(D.files,p))return done(0,D.files[p],''); var bp=p.indexOf('/data/adb/keybox-box/backups/')===0?p.slice('/data/adb/keybox-box/backups/'.length):''; if(bp&&Object.prototype.hasOwnProperty.call(D.backupFiles,bp))return done(0,D.backupFiles[bp],''); return done(44,'','');}\n" +
    " if(s.indexOf(\"stat -c '%Y'\")!==-1)return done(0,String(D.statusMtime),'');\n" +
    " if(s.indexOf(\"printf '1\\\\n'\")!==-1)return done(0,(D.dirs.tricky?'1':'0')+'\\n'+(D.dirs.omk?'1':'0')+'\\n'+(D.dirs.teesim?'1':'0')+'\\n','');\n" +
    " if(s.indexOf('am start ')===0)return done(0,'Starting: Intent { act=android.intent.action.VIEW }','');\n" +
    " var marker=\"bin/keyboxctl' \"; var i=s.indexOf(marker);\n" +
    " if(i!==-1){var a=s.slice(i+marker.length).trim();\n" +
    "  if(a==='scan'){var o=''; Object.keys(D.files).forEach(function(p){if(p.indexOf('/sdcard/Download/')===0)o+=D.files[p].length+'|'+p+'\\n';}); return done(0,o,'');}\n" +
    "  if(a==='list-backups'){return done(0,D.backups.map(function(b){return b.target+'|'+b.size+'|'+b.mtime+'|'+b.name;}).join('\\n')+(D.backups.length?'\\n':''),'');}\n" +
    "  if(a==='status ensure'){if(!Object.prototype.hasOwnProperty.call(D.files,'/data/adb/keybox-box/status.json')){D.files['/data/adb/keybox-box/status.json']=D.statusJson;D.files['/data/adb/keybox-box/status.source']='bundled\\n';D.statusMtime=D.nowSec-172800;}return done(0,'KBX_OK status available\\n','');}\n" +
    "  if(a==='status refresh'){D.statusMtime=D.nowSec; D.files['/data/adb/keybox-box/status.source']='online\\n'; return done(0,'KBX_OK status refreshed bytes='+D.files['/data/adb/keybox-box/status.json'].length+'\\n','');}\n" +
    "  if(a==='download official'){D.files['/data/adb/keybox-box/downloads/integrity-box/keybox.xml']=D.officialDownload; return done(0,'KBX_OK source=integrity-box\\n','');}\n" +
    "  if(a==='download specter'){D.files['/data/adb/keybox-box/downloads/specter/keybox.xml']=D.specterDownload; return done(0,'KBX_OK source=specter\\n','');}\n" +
    "  if(a==='engines'){return done(0,D.engines.map(function(e){return e.key+'|'+e.reason;}).join('\\n')+(D.engines.length?'\\n':''),'');}\n" +
    "  var pm=a.match(/^settings primary (auto|tricky|omk|teesim)$/); if(pm){var pv=pm[1]; if(pv==='auto'){delete D.files[D.paths.pref];return done(0,'KBX_OK primary=auto\\n','');} if(!D.engines.some(function(e){return e.key===pv;}))return done(1,'','KBX_ERROR: engine not installed'); D.files[D.paths.pref]=pv+'\\n'; return done(0,'KBX_OK primary='+pv+'\\n','');}\n" +
    "  if(a==='hash status'){var hmT=D.engines.some(function(e){return e.key==='tricky'&&e.reason.indexOf('module:')===0;}); var hc=Object.prototype.hasOwnProperty.call(D.files,D.paths.hash)?String(D.files[D.paths.hash]).trim():'none'; return done(0,'current='+D.hashCurrent+'\\nconfigured='+hc+'\\ntricky_module='+(hmT?'1':'0')+'\\n','');}\n" +
    "  if(a==='hash reset'){delete D.files[D.paths.hash];return done(0,'KBX_OK boot_hash reset\\n','');}\n" +
    "  var hs=a.match(/^hash set ([0-9a-fA-F]{64})$/); if(hs){var hmE=D.engines.some(function(e){return e.key==='tricky'&&e.reason.indexOf('module:')===0;}); if(!hmE||primaryKey()!=='tricky')return done(1,'','KBX_ERROR: Tricky Store not active primary'); D.files[D.paths.hash]=hs[1].toLowerCase()+'\\n'; return done(0,'KBX_OK boot_hash reboot_required=1\\n','');}\n" +
    "  if(a==='scoop list'){var so='path|'+D.paths.scoop+'\\n'; if(!D.scoop.present)return done(0,so+'state|missing\\n',''); so+='state|ready\\n'; D.scoop.packages.forEach(function(p){so+='pkg|'+p+'\\n';}); return done(0,so,'');}\n" +
    "  if(a==='apps list'||a==='apps refresh'){D.appsListCalls=(D.appsListCalls||0)+1; if(a==='apps refresh'){D.appsRefreshCalls=(D.appsRefreshCalls||0)+1; if(!D.refreshAdded){D.refreshAdded=true; D.apps.push({pkg:'com.example.refreshed',label:'刷新后新增',icon:'',system:false});}} return done(0,'state|ready\\ncached|'+(a==='apps list'?'1':'0')+'\\ngenerated|'+D.appsGenerated+'\\n'+D.apps.map(function(x){return 'app\\t'+x.pkg+'\\t'+x.label+'\\t'+x.icon+'\\t'+(x.system?'1':'0');}).join('\\n')+'\\n','');}\n" +
    "  var sa=a.match(/^scoop add '([A-Za-z0-9._-]+)'$/); if(sa){if(primaryKey()!=='omk')return done(1,'','KBX_ERROR: scoop only when OMK is primary'); if(!D.scoop.present)return done(1,'','KBX_ERROR: OMK injector.toml missing'); if(D.scoop.packages.indexOf(sa[1])===-1)D.scoop.packages.push(sa[1]); return done(0,'KBX_OK scoop add\\n','');}\n" +
    "  var sr=a.match(/^scoop remove '([A-Za-z0-9._-]+)'$/); if(sr){if(primaryKey()!=='omk')return done(1,'','KBX_ERROR: scoop only when OMK is primary'); if(!D.scoop.present)return done(1,'','KBX_ERROR: OMK injector.toml missing'); var si=D.scoop.packages.indexOf(sr[1]); if(si===-1)return done(1,'','KBX_ERROR: package not in scoop'); D.scoop.packages.splice(si,1); return done(0,'KBX_OK scoop remove\\n','');}\n" +
    "  var m=a.match(/^apply (tricky|omk|teesim) '([^']+)' ([01])$/); if(m){var t=m[1]; if(!D.dirs[t])return done(1,'','KBX_ERROR: 目标目录不存在'); if(!Object.prototype.hasOwnProperty.call(D.files,m[2]))return done(1,'','KBX_ERROR: 源文件不存在'); var b=backup(t); D.files[T[t]]=D.files[m[2]]; return done(0,'KBX_OK target='+t+' backup='+b+'\\n','');}\n" +
    "  m=a.match(/^restore (tricky|omk|teesim) '([^']+)' ([01])$/); if(m){var t2=m[1],key=t2+'/'+m[2]; if(!Object.prototype.hasOwnProperty.call(D.backupFiles,key))return done(1,'','KBX_ERROR: 找不到该备份'); var b2=backup(t2); D.files[T[t2]]=D.backupFiles[key]; return done(0,'KBX_OK target='+t2+' backup='+b2+'\\n','');}\n" +
    "  return done(127,'','mock unhandled ctl: '+a);\n" +
    " }\n" +
    " var prep=s.match(/chmod 600 '([^']+)'/); if(s.indexOf('mkdir -p ')===0&&prep){D.files[prep[1]]=''; return done(0,'','');}\n" +
    " var app=s.match(/^printf '%s' '([^']+)' \\| base64 -d >> '([^']+)'$/); if(app){D.files[app[2]]=(D.files[app[2]]||'')+atob(app[1]); return done(0,'','');}\n" +
    " var rm=s.match(/^rm -f '([^']+)'$/); if(rm){delete D.files[rm[1]]; return done(0,'','');}\n" +
    " return done(127,'','mock unhandled: '+s.slice(0,160));\n" +
    "};\n" +
    "})();\n";
}

const MOCK_JS = buildMock();

const ACTIONS_JS = [
  "(async function(){",
  "  var out=[]; function check(n,c,d){out.push((c?'PASS  ':'FAIL  ')+n+(c?'':' :: '+d));}",
  "  function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}",
  "  async function wait(fn,label,timeout){var end=Date.now()+(timeout||9000);while(Date.now()<end){try{if(fn())return true;}catch(e){}await sleep(35);}throw new Error('timeout waiting for '+label);}",
  "  function txt(sel){var e=document.querySelector(sel);return e?e.textContent:'';}",
  "  function cs(sel){var e=document.querySelector(sel);return e?getComputedStyle(e):null;}",
  "  try{",
  "    var sc=new URLSearchParams(location.search).get('scenario');",
  "    if(sc==='offline'){",
  "      await wait(function(){return document.querySelector('#bridge-banner .bridge-banner');},'offline banner');",
  "      check('offline shows explicit bridge banner',txt('#bridge-banner').indexOf('没有检测到 Root WebUI')!==-1,txt('#bridge-banner'));",
  "      check('offline connection pill says 未连接 Root',txt('#connection-text')==='未连接 Root',txt('#connection-text'));",
  "      check('offline refresh disabled',document.getElementById('refresh-all').disabled===true,'not disabled');",
  "      check('offline hero waits for Root WebUI',txt('.hero-title').indexOf('等待 Root WebUI')!==-1,txt('.hero-title'));",
  "    } else {",
  "      await wait(function(){return document.getElementById('connection-pill').classList.contains('is-online') && !document.getElementById('refresh-all').classList.contains('spinning') && document.querySelectorAll('.local-item .button:not(:disabled)').length>=4;},'initial data');",
    "      check('mock ksu bridge marked online',txt('#connection-text').indexOf('已连接')!==-1,txt('#connection-text'));",
  "      if(sc==='omk-bundled'){",
  "        check('OMK-only primary shows OMK pill',txt('#connection-text')==='OMK · 已连接',txt('#connection-text'));",
  "        check('OMK-only hero reflects bundled fallback status',txt('#overview-hero .hero-title')==='Oh My KeyMint 内置备用 Keybox 已吊销',txt('#overview-hero .hero-title'));",
  "        check('OMK-only hero does not mention Tricky Store',txt('#overview-hero').indexOf('Tricky Store')===-1,txt('#overview-hero'));",
  "        check('OMK-only target list shows exactly one engine',document.querySelectorAll('.target-card').length===1,String(document.querySelectorAll('.target-card').length));",
  "        check('OMK-only target list hides Tricky',document.getElementById('target-list').textContent.indexOf('Tricky')===-1,document.getElementById('target-list').textContent);",
  "        var omkRow=document.querySelectorAll('.target-card')[0];",
  "        check('OMK row surfaces bszip bundled candidate',omkRow.textContent.indexOf('备用·已吊销')!==-1 && omkRow.textContent.indexOf('"+OMK_BUNDLED_PATH+"')!==-1,omkRow.textContent);",
  "        check('OMK candidate is marked non-effective fallback',omkRow.textContent.indexOf('bszip 内置备用文件')!==-1 && omkRow.textContent.indexOf('不是生效文件')!==-1,omkRow.textContent);",
  "        check('OMK bundled candidate has enabled inspect action',omkRow.querySelector('button').disabled===false && omkRow.querySelector('button').textContent.trim()==='检查',omkRow.querySelector('button').textContent);",
  "        check('fallback row does not overflow mobile layout',document.documentElement.scrollWidth<=window.innerWidth+1,document.documentElement.scrollWidth+' > '+window.innerWidth);",
  "        omkRow.querySelector('button').click();",
  "        await wait(function(){return document.getElementById('review-title');},'bundled review');",
  "        check('bundled candidate opens normal inspection review',txt('#review-title')==='检查并安装 Keybox' && txt('.verification').indexOf('已吊销')!==-1,txt('.verification'));",
  "        check('review label does not claim bundled file is effective',txt('.sheet-subtitle').indexOf('备用，不是已生效文件')!==-1,txt('.sheet-subtitle'));",
  "        check('review only offers the OMK primary, never Tricky fallback target',document.querySelectorAll('.dest-option').length===1 && document.querySelectorAll('.dest-option')[0].disabled===true && txt('.dest-options').indexOf('Oh My KeyMint')!==-1,txt('.dest-options'));",
  "        check('revoked candidate without risk acknowledgement stays disabled',document.getElementById('confirm-install').disabled===true,'enabled');",
  "        document.getElementById('opt-risk').click();",
  "        check('even acknowledged fallback remains disabled because OMK runtime missing',document.getElementById('confirm-install').disabled===true,'enabled after risk');",
  "      } else if(sc==='empty-device'){",
  "        check('missing active keybox is 未安装, not read failure',txt('#overview-hero .hero-title')==='Tricky Store 未安装 Keybox',txt('#overview-hero .hero-title'));",
  "        check('Tricky-only empty keybox page hides other engines',document.querySelectorAll('.target-card').length===1 && document.getElementById('target-list').textContent.indexOf('Oh My KeyMint')===-1,document.getElementById('target-list').textContent);",
    "        check('missing target row says 未安装',document.querySelectorAll('.target-card')[0].textContent.indexOf('未安装')!==-1,document.querySelectorAll('.target-card')[0].textContent);",
    "        check('missing target row has no 读取失败',document.getElementById('target-list').textContent.indexOf('读取失败')===-1,document.getElementById('target-list').textContent);",
  "        check('first run seeds bundled offline snapshot without network',txt('#status-list-card').indexOf('内置吊销列表快照')!==-1 && txt('#status-list-card').indexOf('Integrity Box v54')!==-1,txt('#status-list-card'));",
  "        check('seeded snapshot is not shown as command error or live update',txt('#status-list-card').indexOf('命令失败')===-1 && txt('#status-list-card').indexOf('更新于')===-1,txt('#status-list-card'));",
    "        check('missing status file did not create an error toast',!document.querySelector('.toast.error'),txt('.toast.error'));",
    "        check('available empty tricky target offers import',document.querySelectorAll('.target-card')[0].querySelector('button').disabled===false && document.querySelectorAll('.target-card')[0].textContent.indexOf('导入')!==-1,document.querySelectorAll('.target-card')[0].textContent);",
    "      } else if(!sc||sc==='overview'){",
  "        check('active tricky keybox shows valid',txt('#overview-hero .hero-title')==='Tricky Store Keybox 有效',txt('#overview-hero .hero-title'));",
  "        check('active metadata DeviceID rendered',txt('#overview-hero .hero-meta').indexOf('MOCK-ACTIVE-VALID')!==-1,txt('#overview-hero .hero-meta'));",
  "        check('Tricky-only view shows exactly one target',document.querySelectorAll('.target-card').length===1,String(document.querySelectorAll('.target-card').length));",
  "        check('Tricky-only target row is Tricky Store',document.getElementById('target-list').textContent.indexOf('Tricky Store')!==-1 && document.getElementById('target-list').textContent.indexOf('Oh My KeyMint')===-1,document.getElementById('target-list').textContent);",
  "        check('Tricky-only connection pill names Tricky',txt('#connection-text')==='Tricky · 已连接',txt('#connection-text'));",
  "        check('cached revocation list shown',txt('#status-list-card').indexOf('已缓存')!==-1,txt('#status-list-card'));",
  "        check('desktop/mobile layout does not overflow horizontally',document.documentElement.scrollWidth<=window.innerWidth+1,document.documentElement.scrollWidth+' > '+window.innerWidth);",
  "        check('bottom tabbar is fixed and visible',cs('.tabbar').position==='fixed' && cs('.tabbar').display==='grid',cs('.tabbar').position);",
  "      } else if(sc==='import'){",
  "        check('five local XML files parsed',document.querySelectorAll('.local-item').length===5,String(document.querySelectorAll('.local-item').length));",
  "        check('valid local item badge',document.querySelectorAll('.local-item')[0].textContent.indexOf('有效')!==-1,document.querySelectorAll('.local-item')[0].textContent);",
  "        check('revoked local item badge',document.querySelectorAll('.local-item')[1].textContent.indexOf('已吊销')!==-1,document.querySelectorAll('.local-item')[1].textContent);",
  "        check('invalid local XML badge',document.querySelectorAll('.local-item')[4].textContent.indexOf('文件无效')!==-1,document.querySelectorAll('.local-item')[4].textContent);",
  "      } else if(sc==='online'){",
  "        check('three online sources listed',document.querySelectorAll('.source-card').length===3,String(document.querySelectorAll('.source-card').length));",
  "        check('official source and third-party labels',document.querySelectorAll('.source-card')[0].textContent.indexOf('上游归档')!==-1 && document.querySelectorAll('.source-card')[1].textContent.indexOf('第三方')!==-1,'source labels');",
  "        check('no auto-install call on load',window.__KBX_TEST_CALLS__.every(function(c){return c.indexOf(' apply ')===-1 && c.indexOf(' download ')===-1;}),JSON.stringify(window.__KBX_TEST_CALLS__));",
  "      } else if(sc==='backups'){",
  "        check('only Tricky backups listed under Tricky primary',document.querySelectorAll('.backup-item').length===2,String(document.querySelectorAll('.backup-item').length));",
  "        check('hidden TEE backup is not rendered',document.getElementById('backup-list').textContent.indexOf('TEE SIM')===-1 && document.getElementById('backup-list').textContent.indexOf('teesim')===-1,document.getElementById('backup-list').textContent);",
  "        check('backup summary counts only visible engine',txt('#backup-summary').indexOf('2备份快照')!==-1,txt('#backup-summary'));",
  "      } else if(sc==='review-valid'){",
  "        document.querySelectorAll('.local-item .button')[0].click();",
  "        await wait(function(){return document.getElementById('review-title');},'valid review');",
  "        check('review title present',txt('#review-title')==='检查并安装 Keybox',txt('#review-title'));",
  "        check('review says valid',txt('.verification').indexOf('有效')!==-1,txt('.verification'));",
  "        check('confirm enabled for clean valid SEC1 chain',document.getElementById('confirm-install').disabled===false,'disabled');",
  "        check('no risk override needed for valid SEC1 chain',!document.getElementById('opt-risk'),'risk checkbox present');",
  "        check('preview hides private key in DOM',document.getElementById('modal-root').innerHTML.indexOf('UI-SECRET-PRIVATE-MARKER')===-1,'marker present');",
  "        check('preview contains redaction text',txt('.xml-preview').indexOf('[已隐藏：私钥内容]')!==-1,'no redaction text');",
  "        check('only current primary is offered as install destination',document.querySelectorAll('.dest-option').length===1 && document.querySelectorAll('.dest-option')[0].textContent.indexOf('Tricky Store')!==-1,document.getElementById('modal-root').textContent);",
  "        check('install review never mentions hidden OMK target',document.querySelector('.dest-options').textContent.indexOf('Oh My KeyMint')===-1,txt('.dest-options'));",
  "        check('install did not happen before confirmation',window.__KBX_TEST_CALLS__.every(function(c){return c.indexOf(' apply ')===-1;}),'apply already called');",
  "      } else if(sc==='review-revoked'){",
  "        document.querySelectorAll('.local-item .button')[1].click();",
  "        await wait(function(){return document.getElementById('review-title');},'revoked review');",
  "        check('revoked verification displayed',txt('.verification').indexOf('已吊销')!==-1,txt('.verification'));",
  "        check('warning box lists risk',txt('.warning-box').indexOf('吊销列表')!==-1,txt('.warning-box'));",
  "        check('confirm disabled before explicit risk acknowledgment',document.getElementById('confirm-install').disabled===true,'enabled too early');",
  "        document.getElementById('opt-risk').click();",
  "        check('confirm enabled only after risk acknowledgment',document.getElementById('confirm-install').disabled===false,'still disabled');",
  "      } else if(sc==='review-pkcs8'){",
  "        document.querySelectorAll('.local-item .button')[3].click();",
  "        await wait(function(){return document.getElementById('review-title');},'pkcs8 review');",
  "        check('PKCS8 compatibility warning shown',txt('.warning-box').indexOf('PKCS#8')!==-1,txt('.warning-box'));",
  "        check('PKCS8 needs explicit override',document.getElementById('confirm-install').disabled===true && !!document.getElementById('opt-risk'),'gate missing');",
  "      } else if(sc==='review-invalid'){",
  "        document.querySelectorAll('.local-item .button')[4].click();",
  "        await wait(function(){return document.getElementById('review-title');},'invalid review');",
  "        check('malformed XML reported invalid',txt('.verification').indexOf('文件无效')!==-1,txt('.verification'));",
  "        check('blocked notice shown',txt('.notice.red').indexOf('已阻止安装')!==-1,txt('.notice.red'));",
  "        check('confirm disabled for invalid XML',document.getElementById('confirm-install').disabled===true,'enabled');",
  "      } else if(sc==='install-valid'){",
  "        document.querySelectorAll('.local-item .button')[0].click();",
  "        await wait(function(){return document.getElementById('confirm-install') && !document.getElementById('confirm-install').disabled;},'confirm ready');",
  "        document.getElementById('confirm-install').click();",
  "        await wait(function(){return !document.querySelector('.modal-backdrop') && document.querySelector('.toast.success') && txt('#overview-hero').indexOf('DOWNLOAD-VALID')!==-1;},'install completed',12000);",
  "        check('install success toast names target',txt('.toast.success').indexOf('已安装到 Tricky Store')!==-1,txt('.toast.success'));",
  "        check('overview refreshed from installed XML',txt('#overview-hero').indexOf('DOWNLOAD-VALID')!==-1,txt('#overview-hero'));",
  "        check('backend apply called once',window.__KBX_TEST_CALLS__.filter(function(c){return c.indexOf(' apply tricky ')!==-1;}).length===1,JSON.stringify(window.__KBX_TEST_CALLS__.slice(-4)));",
  "        check('refresh option passed as 1 by default',window.__KBX_TEST_CALLS__.some(function(c){return c.indexOf(' apply tricky ')!==-1 && c.slice(-3)===\"' 1\";}),JSON.stringify(window.__KBX_TEST_CALLS__.slice(-4)));",
  "        check('Tricky backup count increased to three',txt('#backup-summary').indexOf('3备份快照')!==-1,txt('#backup-summary'));",
  "      } else if(sc==='download-official'){",
  "        location.hash='#online';",
  "        await wait(function(){return document.querySelector('[data-source=\"official\"]');},'online controls');",
  "        document.querySelector('[data-source=\"official\"]').click();",
  "        await wait(function(){return document.getElementById('review-title');},'download review',12000);",
  "        check('downloaded official staged result reviewed',txt('.verification').indexOf('有效')!==-1,txt('.verification'));",
  "        check('download used staging path',document.getElementById('modal-root').textContent.indexOf('/downloads/integrity-box/keybox.xml')!==-1,txt('.sheet-subtitle'));",
  "        check('download did not install automatically',window.__KBX_TEST_CALLS__.every(function(c){return c.indexOf(' apply ')===-1;}),'apply found');",
  "        check('source success status shown behind modal',document.getElementById('online-list').textContent.indexOf('已保存到私有暂存区')!==-1,txt('#online-list'));",
  "      } else if(sc==='restore-review'){",
  "        location.hash='#backups';",
  "        await wait(function(){return document.querySelector('[data-action=\"restore-backup\"]');},'backup control');",
  "        document.querySelector('[data-action=\"restore-backup\"]').click();",
  "        await wait(function(){return document.getElementById('review-title');},'restore review');",
  "        check('restore review uses restore wording',txt('#review-title')==='检查并恢复备份',txt('#review-title'));",
  "        check('restore target fixed and confirm enabled',txt('.dest-options').indexOf('Tricky Store')!==-1 && !document.getElementById('confirm-install').disabled,txt('.dest-options'));",
  "      } else if(sc==='no-engine'){",
  "        check('no enabled engine gives explicit empty state',txt('#overview-hero .hero-title')==='未检测到已安装的 Keybox 引擎',txt('#overview-hero .hero-title'));",
  "        check('residual directories do not render any target card',document.querySelectorAll('.target-card').length===0 && txt('#target-list').indexOf('未检测到已启用引擎')!==-1,txt('#target-list'));",
  "        check('no-engine does not use Tricky as a fallback',txt('#connection-text')==='Root · 已连接',txt('#connection-text'));",
  "      } else if(sc==='settings-tricky'){",
  "        location.hash='#settings';",
  "        await wait(function(){return document.getElementById('hash-settings') && txt('#hash-settings').indexOf('5f'.repeat(32))!==-1 && document.querySelectorAll('.engine-option').length===2;},'Tricky settings and hash status');",
  "        check('Tricky-only settings offers auto plus Tricky only',document.querySelectorAll('.engine-option').length===2 && document.getElementById('engine-settings').textContent.indexOf('Tricky Store')!==-1 && document.getElementById('engine-settings').textContent.indexOf('Oh My KeyMint')===-1,txt('#engine-settings'));",
  "        check('automatic primary is selected by default',document.querySelector('.engine-option.selected').getAttribute('data-engine')==='auto',document.querySelector('.engine-option.selected').textContent);",
  "        check('Tricky primary shows hash settings',txt('#hash-settings').indexOf('更新哈希值')!==-1 && txt('#hash-settings').indexOf('ro.boot.vbmeta.digest')!==-1,txt('#hash-settings'));",
  "        check('Tricky primary hides scoop settings completely',!document.getElementById('scoop-settings') && txt('#settings-tools').indexOf('Scoop')===-1,txt('#settings-tools'));",
  "        check('hash current value is displayed',txt('#hash-settings').indexOf('5f'.repeat(32))!==-1,txt('#hash-settings').slice(0,650));",
  "        var hinput=document.getElementById('hash-input'); hinput.value='xyz'; document.querySelector('[data-action=hash-save]').click(); await sleep(120);",
  "        check('invalid hash is rejected before backend call',!window.__KBX_TEST_CALLS__.some(function(c){return c.indexOf('hash set')!==-1;}),JSON.stringify(window.__KBX_TEST_CALLS__.slice(-3)));",
  "        var goodHash='ab'.repeat(32); hinput.value=goodHash; document.querySelector('[data-action=hash-save]').click();",
  "        await wait(function(){return txt('#hash-settings').indexOf(goodHash)!==-1 && window.__KBX_TEST_CALLS__.some(function(c){return c.indexOf(' hash set ')!==-1;});},'hash saved');",
  "        check('valid hash is sent to backend and shown as configured',txt('#hash-settings').indexOf(goodHash)!==-1,txt('#hash-settings'));",
  "        check('hash save reports reboot required semantics in toast',document.querySelectorAll('.toast.success').length>=1 && txt('.toast.success').indexOf('重启后')!==-1,txt('.toast.success'));",
  "        document.querySelector('[data-action=hash-reset]').click();",
  "        await wait(function(){return txt('#hash-settings').indexOf('未设置（开机不覆盖）')!==-1;},'hash reset');",
  "        check('hash reset sends backend command and returns configured state to none',txt('#hash-settings').indexOf('未设置（开机不覆盖）')!==-1 && window.__KBX_TEST_CALLS__.some(function(c){return c.indexOf(' hash reset')!==-1;}),txt('#hash-settings').slice(0,650));",
  "      } else if(sc==='settings-omk'){",
  "        location.hash='#settings';",
  "        await wait(function(){return document.getElementById('scoop-settings') && document.querySelectorAll('.scoop-row').length===2 && txt('#scoop-chips').indexOf('Google Play 服务')!==-1 && document.querySelectorAll('#scoop-chips img.app-icon').length===2;},'OMK settings with app catalog');",
  "        check('OMK-only settings lists auto plus OMK only',document.querySelectorAll('.engine-option').length===2 && document.getElementById('engine-settings').textContent.indexOf('Oh My KeyMint')!==-1 && document.getElementById('engine-settings').textContent.indexOf('Tricky Store')===-1,txt('#engine-settings'));",
  "        check('OMK settings page never mentions Tricky Store',txt('#view-settings').indexOf('Tricky Store')===-1,txt('#view-settings'));",
  "        check('OMK primary hides hash settings completely',!document.getElementById('hash-settings') && txt('#settings-tools').indexOf('ro.boot.vbmeta.digest')===-1,txt('#settings-tools'));",
  "        check('OMK primary shows scoop management as an app list',txt('#scoop-settings').indexOf('Scoop 管理')!==-1 && document.querySelectorAll('#scoop-chips .scoop-row').length===2,txt('#scoop-settings').slice(0,800));",
  "        check('scoop rows show icon, app name and package name',txt('#scoop-chips').indexOf('Google Play 服务')!==-1 && txt('#scoop-chips').indexOf('Google Play 商店')!==-1 && txt('#scoop-chips').indexOf('com.google.android.gms')!==-1 && txt('#scoop-chips').indexOf('com.android.vending')!==-1 && document.querySelectorAll('#scoop-chips img.app-icon').length===2,txt('#scoop-chips').slice(0,900));",
  "        check('scoop list has an explicit hide-system toggle, on by default',!!document.getElementById('scoop-system-toggle') && document.getElementById('scoop-system-toggle').getAttribute('aria-pressed')==='true' && txt('#scoop-system-toggle').indexOf('隐藏系统应用')!==-1 && txt('#scoop-filter-count').indexOf('显示 0 / 2')!==-1,txt('#scoop-filter-count'));",
  "        var sysRows=function(){return Array.prototype.slice.call(document.querySelectorAll('#scoop-chips .scoop-row')).filter(function(r){return !r.hidden;});};",
  "        check('scoop list hides system apps by default',sysRows().length===0 && Array.prototype.every.call(document.querySelectorAll('#scoop-chips .scoop-row'),function(r){return r.hidden;}),String(sysRows().length));",
  "        document.getElementById('scoop-system-toggle').click();",
  "        check('turning the toggle off shows system apps in scoop list',document.getElementById('scoop-system-toggle').getAttribute('aria-pressed')==='false' && sysRows().length===2 && txt('#scoop-filter-count')==='显示 2 / 2',txt('#scoop-filter-count'));",
  "        document.getElementById('scoop-system-toggle').click();",
  "        check('turning the toggle on hides system apps again',document.getElementById('scoop-system-toggle').getAttribute('aria-pressed')==='true' && sysRows().length===0 && txt('#scoop-filter-count')==='显示 0 / 2',txt('#scoop-filter-count'));",
  "        check('scoop helper no longer exposes a raw package text input',!document.getElementById('scoop-input') && !document.querySelector('[data-action=scoop-add]'),'old manual input still present');",
  "        check('no hash backend command is issued in OMK mode',window.__KBX_TEST_CALLS__.every(function(c){return c.indexOf(' hash ')===-1;}),JSON.stringify(window.__KBX_TEST_CALLS__.slice(-8)));",
  "        check('OMK overview shows only its own target',document.querySelectorAll('.target-card').length===1 && document.getElementById('target-list').textContent.indexOf('Oh My KeyMint')!==-1 && document.getElementById('target-list').textContent.indexOf('Tricky')===-1,txt('#target-list'));",
  "        var pickBtn=document.querySelector('[data-action=scoop-pick]'); pickBtn.click();",
  "        var visiblePick=function(){return Array.prototype.filter.call(document.querySelectorAll('#scoop-picker-list .app-pick-row'),function(r){return !r.hidden;});};",
  "        check('add button opens a searchable picker immediately from loaded catalog',!!document.getElementById('scoop-picker') && !!document.getElementById('scoop-app-search') && visiblePick().length===window.__KBX_TEST_DATA__.apps.filter(function(a){return !a.system;}).length,txt('#scoop-picker-count'));",
  "        check('picker rows show icon, app name and package name',Array.prototype.every.call(document.querySelectorAll('#scoop-picker-list .app-pick-row'),function(r){return !!r.querySelector('img.app-icon') && !!r.querySelector('.app-name') && !!r.querySelector('.app-pkg');}),txt('#scoop-picker-list').slice(0,500));",
  "        check('picker hides system apps even when already in scoop',txt('#scoop-picker-list').indexOf('Google Play')===-1 && txt('#scoop-picker-list').indexOf('系统界面')===-1 && txt('#scoop-picker-list').indexOf('com.android.vending')===-1 && document.querySelectorAll('#scoop-picker-list .app-pick-row[data-pkg=\"com.android.vending\"]').length===0 && document.querySelectorAll('#scoop-picker-list .app-pick-row[data-pkg=\"com.android.systemui\"]').length===0 && visiblePick().length===5,txt('#scoop-picker-list').slice(0,600));",
  "        check('opening the picker does not re-scan apps when catalog is in memory',window.__KBX_TEST_CALLS__.filter(function(c){return c.indexOf('apps refresh')!==-1;}).length===0,'unexpected apps refresh');",
  "        check('picker exposes a hide-system toggle, on by default',!!document.getElementById('scoop-picker-system-toggle') && document.getElementById('scoop-picker-system-toggle').getAttribute('aria-pressed')==='true' && txt('#scoop-picker-system-toggle').indexOf('隐藏系统应用')!==-1,txt('#scoop-picker-system-toggle'));",
  "        document.getElementById('scoop-picker-system-toggle').click();",
  "        check('picker toggle can show system apps when turned off',document.getElementById('scoop-picker-system-toggle').getAttribute('aria-pressed')==='false' && visiblePick().length===window.__KBX_TEST_DATA__.apps.length && visiblePick().some(function(r){return r.getAttribute('data-pkg')==='com.android.systemui';}) && txt('#scoop-picker-count').indexOf('共 9 个应用')!==-1,txt('#scoop-picker-count'));",
  "        check('shown system apps already in scoop are marked added',document.querySelectorAll('#scoop-picker-list .app-pick-row.is-added').length===2 && document.querySelector('#scoop-picker-list .app-pick-row[data-pkg=\"com.android.vending\"]').disabled===true,'system added rows missing');",
  "        document.getElementById('scoop-picker-system-toggle').click();",
  "        check('picker toggle can hide system apps again',document.getElementById('scoop-picker-system-toggle').getAttribute('aria-pressed')==='true' && visiblePick().length===5 && document.querySelector('#scoop-picker-list .app-pick-row[data-pkg=\"com.android.systemui\"]')===null,txt('#scoop-picker-count'));",
  "        var searchInput=document.getElementById('scoop-app-search'); searchInput.value='聊天'; searchInput.dispatchEvent(new Event('input',{bubbles:true}));",
  "        check('search filters picker by app name',visiblePick().length===1 && visiblePick()[0].getAttribute('data-pkg')==='com.example.chat' && txt('#scoop-picker-count').indexOf('显示 1 / ')!==-1,txt('#scoop-picker-count'));",
  "        searchInput.value='wooden'; searchInput.dispatchEvent(new Event('input',{bubbles:true}));",
  "        check('search also matches package name',visiblePick().length===1 && visiblePick()[0].getAttribute('data-pkg')==='com.One.WoodenLetter',txt('#scoop-picker-count'));",
  "        searchInput.value='vending'; searchInput.dispatchEvent(new Event('input',{bubbles:true}));",
  "        check('searching a hidden system app returns no result',visiblePick().length===0 && !document.getElementById('scoop-picker-empty').hidden && txt('#scoop-picker-count').indexOf('显示 0 / 5')!==-1,txt('#scoop-picker-count'));",
  "        searchInput.value=''; searchInput.dispatchEvent(new Event('input',{bubbles:true}));",
  "        check('clearing search restores all user apps',visiblePick().length===window.__KBX_TEST_DATA__.apps.filter(function(a){return !a.system;}).length,String(visiblePick().length));",
  "        searchInput.value='示例应用'; searchInput.dispatchEvent(new Event('input',{bubbles:true}));",
  "        visiblePick()[0].click();",
  "        await wait(function(){return window.__KBX_TEST_CALLS__.some(function(c){return c.indexOf(\"scoop add 'com.example.app'\")!==-1;}) && document.querySelectorAll('#scoop-picker-list .app-pick-row.is-added').length===1;},'scoop add from picker');",
  "        check('tapping an app row adds its package to scoop',document.querySelectorAll('#scoop-picker-list .app-pick-row.is-added').length===1 && txt('#scoop-picker-list').indexOf('示例应用')!==-1,txt('#scoop-picker-list').slice(0,700));",
  "        check('picker stays open after adding for multi-select',!!document.getElementById('scoop-picker'),'picker closed');",
  "        document.querySelector('#scoop-picker [data-action=close-scoop-picker]').click();",
  "        await wait(function(){return !document.getElementById('scoop-picker');},'picker closed');",
  "        check('picker close button closes the sheet',!document.querySelector('.modal-backdrop') && !document.body.classList.contains('modal-open'),'modal still open');",
  "        check('added app appears in scoop list with its display name and icon',document.querySelectorAll('#scoop-chips .scoop-row').length===3 && txt('#scoop-chips').indexOf('示例应用')!==-1 && txt('#scoop-chips').indexOf('com.example.app')!==-1 && !!document.querySelector('#scoop-chips .scoop-row[data-pkg=\"com.example.app\"] img.app-icon'),txt('#scoop-settings').slice(0,1200));",
  "        check('scoop counter updates after add',txt('#scoop-settings').indexOf('当前应用（3）')!==-1,txt('#scoop-settings').slice(0,300));",
  "        document.querySelector('[data-action=scoop-pick]').click();",
  "        var beforeRefresh=window.__KBX_TEST_DATA__.apps.filter(function(a){return !a.system;}).length; document.getElementById('scoop-apps-refresh').click();",
  "        await wait(function(){return window.__KBX_TEST_DATA__.appsRefreshCalls>=1 && document.querySelectorAll('#scoop-picker-list .app-pick-row').length===beforeRefresh+1;},'apps refresh');",
  "        check('refresh list button forces apps refresh and picks up new catalog entry',window.__KBX_TEST_CALLS__.some(function(c){return c.indexOf(' apps refresh')!==-1;}) && txt('#scoop-picker-list').indexOf('刷新后新增')!==-1,txt('#scoop-picker-list').slice(-500));",
  "        document.querySelector('#scoop-picker [data-action=close-scoop-picker]').click();",
  "        await wait(function(){return !document.getElementById('scoop-picker');},'picker closed after refresh');",
  "        var oldRemove=Array.prototype.slice.call(document.querySelectorAll('#scoop-chips .app-remove')).filter(function(b){return b.getAttribute('data-pkg')==='com.example.app';})[0]; oldRemove.click();",
  "        await wait(function(){return document.querySelectorAll('#scoop-chips .scoop-row').length===2 && txt('#scoop-settings').indexOf('com.example.app')===-1;},'scoop remove');",
  "        check('scoop remove updates visible rows',document.querySelectorAll('#scoop-chips .scoop-row').length===2 && txt('#scoop-settings').indexOf('com.google.android.gms')!==-1,txt('#scoop-settings').slice(0,800));",
  "        check('scoop remove sends exact package to backend',window.__KBX_TEST_CALLS__.some(function(c){return c.indexOf(\"scoop remove 'com.example.app'\")!==-1;}),JSON.stringify(window.__KBX_TEST_CALLS__.slice(-5)));",
  "        document.querySelector('[data-action=scoop-pick]').click();",
  "        var exampleRow=document.querySelector('#scoop-picker-list .app-pick-row[data-pkg=\"com.example.app\"]');",
  "        check('removed user app becomes addable again in picker',!!exampleRow && !exampleRow.disabled && !exampleRow.classList.contains('is-added') && document.querySelectorAll('#scoop-picker-list .app-pick-row').length===6, txt('#scoop-picker-list').slice(0,500));",
  "        document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));",
  "        await wait(function(){return !document.getElementById('scoop-picker');},'escape closes picker');",
  "        check('Escape closes picker',!document.querySelector('.modal-backdrop') && !document.body.classList.contains('modal-open'),'modal still open');",
  "        document.querySelector('[data-action=scoop-pick]').click();",
  "        check('reopening picker renders synchronously from in-memory cache',document.querySelectorAll('#scoop-picker-list .app-pick-row').length>0 && !document.querySelector('#scoop-picker-list .picker-loading'),'still loading');",
  "        document.querySelector('#scoop-picker [data-action=close-scoop-picker]').click();",
  "      } else if(sc==='settings-omk-actual'){",
  "        location.hash='#settings';",
  "        await wait(function(){return document.getElementById('scoop-settings') && document.querySelectorAll('.scoop-row').length===2 && txt('#scoop-settings').indexOf('/data/local/tmp/omk_injector.disabled')!==-1 && txt('#scoop-chips').indexOf('Grok')!==-1 && txt('#scoop-chips').indexOf('一个木函')!==-1;},'actual TS_bszip scoop settings');",
  "        check('actual TS_bszip relocated scoop path is shown',txt('#scoop-settings').indexOf('/data/local/tmp/omk_injector.disabled')!==-1,txt('#scoop-settings').slice(0,800));",
  "        check('actual unquoted package names are listed with icons and display names',txt('#scoop-chips').indexOf('ai.x.grok')!==-1 && txt('#scoop-chips').indexOf('com.One.WoodenLetter')!==-1 && txt('#scoop-chips').indexOf('Grok')!==-1 && txt('#scoop-chips').indexOf('一个木函')!==-1 && document.querySelectorAll('#scoop-chips img.app-icon').length===2,txt('#scoop-chips').slice(0,900));",
  "        check('actual OMK scoop is usable, not a missing warning',txt('#scoop-settings').indexOf('当前应用（2）')!==-1 && !document.querySelector('#scoop-settings .notice.amber'),txt('#scoop-settings').slice(0,950));",
  "        check('relocated scoop mode still hides hash completely',!document.getElementById('hash-settings') && txt('#view-settings').indexOf('Tricky Store')===-1,txt('#view-settings'));",
  "        var sf=document.getElementById('scoop-filter'); sf.value='wooden'; sf.dispatchEvent(new Event('input',{bubbles:true}));",
  "        check('scoop filter narrows list by app name without rerender',Array.prototype.slice.call(document.querySelectorAll('#scoop-chips .scoop-row')).filter(function(c){return !c.hidden;}).length===1 && txt('#scoop-filter-count')==='显示 1 / 2',txt('#scoop-filter-count'));",
  "        sf.value=''; sf.dispatchEvent(new Event('input',{bubbles:true}));",
  "        document.querySelector('[data-action=scoop-pick]').click();",
  "        var tsSearch=document.getElementById('scoop-app-search'); tsSearch.value='TypeScript'; tsSearch.dispatchEvent(new Event('input',{bubbles:true}));",
  "        var tsRow=document.querySelector('#scoop-picker-list .app-pick-row[data-pkg=\"com.example.ts\"]');",
  "        check('search finds an app not yet in scoop',!!tsRow && !tsRow.hidden && !tsRow.disabled,'ts row missing');",
  "        tsRow.click();",
  "        await wait(function(){return window.__KBX_TEST_CALLS__.some(function(c){return c.indexOf(\"scoop add 'com.example.ts'\")!==-1;}) && document.querySelector('#scoop-picker-list .app-pick-row[data-pkg=\"com.example.ts\"]').classList.contains('is-added');},'actual scoop add');",
  "        check('relocated scoop add reaches backend with actual path active',window.__KBX_TEST_CALLS__.some(function(c){return c.indexOf(\"scoop add 'com.example.ts'\")!==-1;}),JSON.stringify(window.__KBX_TEST_CALLS__.slice(-6)));",
  "        document.querySelector('#scoop-picker [data-action=close-scoop-picker]').click();",
  "        await wait(function(){return !document.getElementById('scoop-picker') && document.querySelectorAll('#scoop-chips .scoop-row').length===3;},'actual scoop add visible');",
  "        check('added TypeScript app shows display name in relocated scoop list',txt('#scoop-chips').indexOf('TypeScript 示例')!==-1 && txt('#scoop-chips').indexOf('com.example.ts')!==-1,txt('#scoop-chips').slice(0,900));",
  "        var actualRemove=Array.prototype.slice.call(document.querySelectorAll('#scoop-chips .app-remove')).filter(function(b){return b.getAttribute('data-pkg')==='ai.x.grok';})[0]; actualRemove.click();",
  "        await wait(function(){return document.querySelectorAll('#scoop-chips .scoop-row').length===2 && txt('#scoop-chips').indexOf('ai.x.grok')===-1;},'actual scoop remove');",
  "        check('relocated scoop remove keeps mixed-case package and new entry',txt('#scoop-settings').indexOf('com.One.WoodenLetter')!==-1 && txt('#scoop-settings').indexOf('com.example.ts')!==-1,txt('#scoop-settings').slice(0,1000));",
  "      } else if(sc==='settings-omk-picker'){",
  "        location.hash='#settings';",
  "        await wait(function(){return document.getElementById('scoop-settings') && document.querySelectorAll('#scoop-chips img.app-icon').length===2;},'OMK settings for picker screenshot');",
  "        document.querySelector('[data-action=scoop-pick]').click();",
  "        await wait(function(){return document.getElementById('scoop-picker') && document.querySelectorAll('#scoop-picker-list .app-pick-row').length===window.__KBX_TEST_DATA__.apps.filter(function(a){return !a.system;}).length;},'picker rows for screenshot');",
  "        check('picker scenario renders only user apps in searchable catalog',document.querySelectorAll('#scoop-picker-list .app-pick-row').length===window.__KBX_TEST_DATA__.apps.filter(function(a){return !a.system;}).length && !!document.getElementById('scoop-app-search') && txt('#scoop-picker-list').indexOf('Google Play')===-1,txt('#scoop-picker-count'));",
  "      } else if(sc==='settings-both'){",
  "        location.hash='#settings';",
  "        await wait(function(){return document.getElementById('scoop-settings') && document.querySelectorAll('.engine-option').length===3;},'both-engine settings');",
  "        check('both installed engines are selectable in settings only',document.querySelectorAll('.engine-option').length===3 && document.getElementById('engine-settings').textContent.indexOf('Tricky Store')!==-1 && document.getElementById('engine-settings').textContent.indexOf('Oh My KeyMint')!==-1,txt('#engine-settings'));",
  "        check('automatic mode chooses OMK for both installed',txt('#connection-text')==='OMK · 已连接' && document.querySelectorAll('.target-card').length===1 && txt('#target-list').indexOf('Oh My KeyMint')!==-1 && txt('#target-list').indexOf('Tricky')===-1,txt('#connection-text')+' / '+txt('#target-list'));",
  "        check('OMK primary shows scoop and no hash even when both installed',!!document.getElementById('scoop-settings') && !document.getElementById('hash-settings'),txt('#settings-tools'));",
  "        document.querySelector('[data-engine=tricky]').click();",
  "        await wait(function(){return txt('#connection-text')==='Tricky · 已连接' && document.getElementById('hash-settings') && !document.getElementById('scoop-settings');},'switch primary to Tricky');",
  "        check('settings switch persists chosen Tricky primary via backend',window.__KBX_TEST_CALLS__.some(function(c){return c.indexOf('settings primary tricky')!==-1;}),JSON.stringify(window.__KBX_TEST_CALLS__.slice(-6)));",
  "        check('explicit Tricky primary changes overview to Tricky only',document.querySelectorAll('.target-card').length===1 && txt('#target-list').indexOf('Tricky Store')!==-1 && txt('#target-list').indexOf('Oh My KeyMint')===-1,txt('#target-list'));",
  "        check('explicit Tricky primary exposes hash and removes scoop',!!document.getElementById('hash-settings') && !document.getElementById('scoop-settings'),txt('#settings-tools'));",
  "        document.querySelector('[data-tab=overview]').click();",
  "        await wait(function(){return document.getElementById('view-overview').classList.contains('is-active');},'overview tab');",
  "        check('overview hero is now Tricky result',txt('#overview-hero .hero-title')==='Tricky Store Keybox 有效' && txt('#overview-hero').indexOf('MOCK-ACTIVE-VALID')!==-1,txt('#overview-hero'));",
  "        document.querySelector('[data-tab=backups]').click(); await sleep(80);",
  "        check('backup page under explicit Tricky hides TEE backup',document.querySelectorAll('.backup-item').length===2 && document.getElementById('backup-list').textContent.indexOf('TEE SIM')===-1,txt('#backup-list'));",
  "        document.querySelector('[data-tab=settings]').click();",
  "        await wait(function(){return document.querySelectorAll('.engine-option').length===3;},'settings return');",
  "        document.querySelector('[data-engine=auto]').click();",
  "        await wait(function(){return txt('#connection-text')==='OMK · 已连接' && document.getElementById('scoop-settings') && !document.getElementById('hash-settings');},'switch back auto');",
  "        check('auto selection returns to OMK-only with scoop and no hash',document.querySelectorAll('.target-card').length===1 && txt('#target-list').indexOf('Oh My KeyMint')!==-1 && txt('#target-list').indexOf('Tricky')===-1 && !document.getElementById('hash-settings'),txt('#target-list'));",
  "      } else {throw new Error('unknown scenario '+sc);}",
  "    }",
  "  }catch(e){check('scenario completed without exception',false,e&&e.stack?e.stack:String(e));}",
  "  var pre=document.createElement('pre');pre.id='ui-test-result';pre.textContent=out.join('\\n');document.body.appendChild(pre);",
  "})();"
].join("\n");

function stripTags(html) {
  return html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

function startServer() {
  const server = http.createServer(function (req, res) {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/__test/mock.js") {
      res.writeHead(200, { "Content-Type": MIME[".js"], "Cache-Control": "no-store" }); res.end(MOCK_JS); return;
    }
    if (url.pathname === "/__test/actions.js") {
      res.writeHead(200, { "Content-Type": MIME[".js"], "Cache-Control": "no-store" }); res.end(ACTIONS_JS); return;
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      let html = fs.readFileSync(path.join(WEBROOT, "index.html"), "utf8");
      const scenario = url.searchParams.get("scenario");
      if (scenario !== "offline") html = html.replace('<script src="assets/keybox-core.js"></script>', '<script src="/__test/mock.js"></script>\n  <script src="assets/keybox-core.js"></script>');
      if (scenario) html = html.replace("</body>", '<script src="/__test/actions.js"></script>\n</body>');
      res.writeHead(200, { "Content-Type": MIME[".html"], "Cache-Control": "no-store" }); res.end(html); return;
    }
    const rel = url.pathname.replace(/^\/+/, "");
    const file = path.resolve(WEBROOT, rel);
    if (!file.startsWith(WEBROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404); res.end("not found"); return;
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function runEdge(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(EDGE, args, { windowsHide: true });
    let stdout = "", stderr = "";
    const timer = setTimeout(() => { try { child.kill(); } catch (e) {} reject(new Error("Edge timed out")); }, timeoutMs || 50000);
    child.stdout.on("data", chunk => { stdout += chunk.toString(); });
    child.stderr.on("data", chunk => { stderr += chunk.toString(); });
    child.on("error", err => { clearTimeout(timer); reject(err); });
    child.on("close", code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}

async function dump(base, scenario) {
  const profile = path.join(TMP, "profile-" + scenario + "-" + Date.now());
  const result = await runEdge([
    "--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions", "--hide-scrollbars",
    "--window-size=430,1000", "--virtual-time-budget=14000", "--user-data-dir=" + profile,
    "--dump-dom", base + "/?scenario=" + encodeURIComponent(scenario)
  ]);
  const m = result.stdout.match(/<pre id="ui-test-result">([\s\S]*?)<\/pre>/);
  return { raw: result.stdout, report: m ? m[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") : "", stderr: result.stderr, code: result.code };
}

async function screenshot(base, hash, name, width, height, scenario) {
  const output = path.join(ARTIFACTS, name);
  const profile = path.join(TMP, "shot-" + name + "-" + Date.now());
  const port = await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => { const p = probe.address().port; probe.close(() => resolve(p)); });
  });
  const child = spawn(EDGE, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions", "--hide-scrollbars",
    "--remote-debugging-port=" + port, "--user-data-dir=" + profile, "about:blank"
  ], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", chunk => { stderr += chunk.toString(); });
  let client = null;
  try {
    let wsUrl = "";
    for (let i = 0; i < 100 && !wsUrl; i++) {
      try {
        const targets = await fetch("http://127.0.0.1:" + port + "/json/list").then(r => r.json());
        const page = targets.find(t => t.type === "page");
        if (page) wsUrl = page.webSocketDebuggerUrl;
      } catch (e) {}
      if (!wsUrl) await new Promise(r => setTimeout(r, 100));
    }
    if (!wsUrl) throw new Error("Edge DevTools endpoint did not start: " + stderr.slice(0, 600));

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    let seq = 0;
    const pending = new Map();
    ws.addEventListener("message", event => {
      let message;
      try { message = JSON.parse(String(event.data)); } catch (e) { return; }
      if (!message.id || !pending.has(message.id)) return;
      const item = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) item.reject(new Error(message.error.message || JSON.stringify(message.error)));
      else item.resolve(message.result || {});
    });
    const send = (method, params) => new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
    });
    const evaluate = async expression => {
      const result = await send("Runtime.evaluate", { expression: expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error("page evaluate failed: " + JSON.stringify(result.exceptionDetails));
      return result.result ? result.result.value : undefined;
    };
    client = { send: send, evaluate: evaluate, close: () => { try { ws.close(); } catch (e) {} } };

    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", {
      width: width, height: height, deviceScaleFactor: 1, mobile: width < 600,
      screenWidth: width, screenHeight: height
    });
    await send("Page.navigate", { url: base + "/" + (scenario ? "?scenario=" + encodeURIComponent(scenario) : "") + hash });
    const deadline = Date.now() + 30000;
    let ready = false;
    while (Date.now() < deadline) {
      ready = await evaluate(scenario ? "(function(){return document.readyState==='complete' && !!document.getElementById('ui-test-result');})()" : "(function(){var r=document.getElementById('refresh-all');return document.readyState==='complete' && !!r && !r.disabled && !r.classList.contains('spinning') && document.getElementById('connection-pill').classList.contains('is-online') && document.querySelectorAll('.local-item .button:not(:disabled)').length>=4 && document.querySelectorAll('.backup-item').length===2;})()");
      if (ready) break;
      await new Promise(r => setTimeout(r, 120));
    }
    if (!ready) throw new Error("page did not become ready for screenshot");
    await new Promise(r => setTimeout(r, 450));
    // The behavior harness appends a plain-text report <pre> after its run;
    // hide that test-only node before measuring/capturing the product UI.
    await evaluate("(function(){var p=document.getElementById('ui-test-result');if(p)p.style.display='none';return true;})()");
    // Scenario runs may end right after a toast; hide test-only leftover toasts in screenshots.
    await evaluate("(function(){var t=document.querySelectorAll('.toast');for(var i=0;i<t.length;i++)t[i].remove();return true;})()");
    const metrics = await evaluate("({innerWidth:window.innerWidth,scrollWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth})");
    if (metrics.innerWidth !== width || metrics.scrollWidth > width + 1) {
      const overflow = await evaluate("(function(){return Array.prototype.slice.call(document.querySelectorAll('*')).map(function(e){var r=e.getBoundingClientRect();return {tag:e.tagName,cls:String(e.className||'').slice(0,70),id:e.id||'',right:Math.round(r.right),width:Math.round(r.width),scroll:e.scrollWidth};}).filter(function(x){return x.right>window.innerWidth+1||x.scroll>window.innerWidth+1;}).slice(0,14);})()");
      const intrinsic = await evaluate("(function(){var out=[];Array.prototype.slice.call(document.querySelectorAll('.view:not([hidden]) *, .modal-backdrop *')).forEach(function(e){var old=e.style.width;e.style.width='min-content';var w=e.getBoundingClientRect().width;e.style.width=old;if(w>300)out.push({tag:e.tagName,cls:String(e.className||'').slice(0,60),id:e.id||'',min:Math.round(w)});});out.sort(function(a,b){return b.min-a.min;});return out.slice(0,20);})()");
      throw new Error("viewport/layout mismatch at " + width + ": " + JSON.stringify(metrics) + "\noverflow: " + JSON.stringify(overflow) + "\nintrinsic: " + JSON.stringify(intrinsic));
    }
    const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: false });
    fs.writeFileSync(output, Buffer.from(shot.data, "base64"));
    console.log("  saved  tests/artifacts/" + name + " (" + fs.statSync(output).size + " bytes, viewport " + metrics.innerWidth + "px, layout " + metrics.scrollWidth + "px)");
  } finally {
    if (client) client.close();
    try { child.kill(); } catch (e) {}
    await new Promise(resolve => { if (child.exitCode !== null) resolve(); else { child.once("close", resolve); setTimeout(resolve, 1500); } });
  }
}

async function main() {
  const server = await startServer();
  const base = "http://127.0.0.1:" + server.address().port;
  let passed = 0, failed = 0;
  try {
    if (!screenshotsOnly) {
      console.log("\n[1] UI behavior with real WebUI + mock ksu.exec");
      const scenarios = ["offline", "no-engine", "empty-device", "omk-bundled", "overview", "import", "online", "backups", "review-valid", "review-revoked", "review-pkcs8", "review-invalid", "install-valid", "download-official", "restore-review", "settings-tricky", "settings-omk", "settings-omk-actual", "settings-omk-picker", "settings-both"].filter(s => !requestedScenarios.length || requestedScenarios.includes(s));
      for (const scenario of scenarios) {
        const result = await dump(base, scenario);
        if (!result.report) {
          failed++; console.error("  FAIL  scenario " + scenario + " produced no report\n" + result.stderr.slice(0, 1200)); continue;
        }
        console.log("\n  scenario: " + scenario);
        for (const line of result.report.split(/\r?\n/)) {
          if (!line.trim()) continue;
          if (line.startsWith("PASS")) { passed++; console.log("    " + line); }
          else { failed++; console.error("    " + line); }
        }
      }
    }
    if (!skipScreenshots) {
      console.log("\n[2] Screenshots");
      await screenshot(base, "#overview", "overview-mobile.png", 390, 1120);
      await screenshot(base, "#import", "import-mobile.png", 390, 1120);
      await screenshot(base, "#online", "online-mobile.png", 390, 1250);
      await screenshot(base, "#backups", "backups-mobile.png", 390, 1050);
      await screenshot(base, "#overview", "overview-desktop.png", 960, 1040);
      await screenshot(base, "#import", "review-valid-mobile.png", 390, 1380, "review-valid");
      await screenshot(base, "#settings", "settings-omk-apps-mobile.png", 390, 1650, "settings-omk-actual");
      await screenshot(base, "#settings", "scoop-picker-mobile.png", 390, 950, "settings-omk-picker");
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  if (failed) { console.error("\nUI tests: " + passed + " passed, " + failed + " failed"); process.exitCode = 1; }
  else if (!screenshotsOnly) console.log("\nUI result: " + passed + " passed, 0 failed");
}

main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
