#!/usr/bin/env sh
# Backend regression tests. Runs in Git Bash / any POSIX shell with Git coreutils.
# All paths are redirected below the test work directory; no device path is touched.
set -u

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
WORK="$ROOT/tests/.tmp-shell"
rm -rf "$WORK"
mkdir -p "$WORK/state" "$WORK/root/data/adb/tricky_store" "$WORK/root/data/misc/keystore/omk" \
    "$WORK/root/data/adb/teesim" "$WORK/mock" "$WORK/decode"

export KEYBOX_BOX_SOURCE_ONLY=1
export KEYBOX_BOX_ALLOW_NONROOT=1
export KEYBOX_BOX_STATE="$WORK/state"
export KEYBOX_BOX_TEST_ROOT="$WORK/root"
export KEYBOX_BOX_MODULE_DIR="$ROOT/module"
. "$ROOT/module/bin/keyboxctl"

# Enabled-engine fixtures: official Tricky Store + the phone's renamed OMK
# package. TEE SIM has a disabled module, which must be ignored.
mkdir -p "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/tricky_store" \
    "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/TS_bszip/bin" \
    "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/teesim" \
    "$KEYBOX_BOX_TEST_ROOT/data/adb/ksu/bin" "$KEYBOX_BOX_TEST_ROOT/data/local/tmp"
printf 'id=tricky_store\nname=Tricky Store\n' > "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/tricky_store/module.prop"
printf 'id=TS_bszip\ndescription=OhMyKeymint test package\n' > "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/TS_bszip/module.prop"
printf '#!/bin/sh\n' > "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/TS_bszip/bin/ts_packager.real"
chmod 755 "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/TS_bszip/bin/ts_packager.real"
printf 'id=teesim\nname=TEE SIM\n' > "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/teesim/module.prop"
touch "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/teesim/disable"

PASS=0
FAIL=0
pass() { PASS=$((PASS + 1)); printf '  PASS  %s\n' "$1"; }
fail() { FAIL=$((FAIL + 1)); printf '  FAIL  %s\n' "$1"; }
assert_eq() { if [ "$2" = "$3" ]; then pass "$1"; else fail "$1 (expected [$3], got [$2])"; fi; }
assert_contains() { case "$2" in *"$3"*) pass "$1" ;; *) fail "$1 (missing [$3] in [$2])" ;; esac; }
assert_not_contains() { case "$2" in *"$3"*) fail "$1 (unexpected [$3] in [$2])" ;; *) pass "$1" ;; esac; }
assert_ok() { if "$@" >/dev/null 2>&1; then pass "exit success: $*"; else fail "exit success: $*"; fi; }
assert_fails() { if "$@" >/dev/null 2>&1; then fail "expected failure: $*"; else pass "expected failure: $*"; fi; }
count_backups() {
    _n=0
    for _f in "$BACKUP_ROOT/$1"/*.xml; do [ -f "$_f" ] && _n=$((_n + 1)); done
    printf '%s' "$_n"
}

cat > "$WORK/mock/one.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<AndroidAttestation><NumberOfKeyboxes>1</NumberOfKeyboxes><Keybox DeviceID="TEST-ONE"><Key algorithm="ecdsa"><PrivateKey format="pem">-----BEGIN EC PRIVATE KEY-----TEST-ONLY-----END EC PRIVATE KEY-----</PrivateKey><CertificateChain><NumberOfCertificates>3</NumberOfCertificates><Certificate format="pem">AAAA</Certificate><Certificate format="pem">BBBB</Certificate><Certificate format="pem">CCCC</Certificate></CertificateChain></Key></Keybox></AndroidAttestation>
XML
cat > "$WORK/mock/two.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<AndroidAttestation><NumberOfKeyboxes>1</NumberOfKeyboxes><Keybox DeviceID="TEST-TWO"><Key algorithm="ecdsa"><PrivateKey format="pem">-----BEGIN EC PRIVATE KEY-----TEST-ONLY-TWO-----END EC PRIVATE KEY-----</PrivateKey><CertificateChain><NumberOfCertificates>3</NumberOfCertificates><Certificate format="pem">DDDD</Certificate><Certificate format="pem">EEEE</Certificate><Certificate format="pem">FFFF</Certificate></CertificateChain></Key></Keybox></AndroidAttestation>
XML
cat > "$WORK/mock/bad.xml" <<'XML'
<not-a-keybox>This is an ordinary XML document.</not-a-keybox>
XML

printf '\n[1] install, backup, restore and rollback\n'
TARGET="$(target_path tricky)"
OUT="$(install_file tricky "$WORK/mock/one.xml" 0 apply)"
assert_contains "first install reports KBX_OK" "$OUT" "KBX_OK target=tricky"
assert_ok cmp -s "$WORK/mock/one.xml" "$TARGET"
assert_eq "first install needs no old-file backup" "$(count_backups tricky)" "0"
assert_ok cmp -s "$ROOT/module/defaults/status.json" "$STATUS_FILE"
assert_eq "first state write seeds bundled v54 status snapshot" "$(cat "$STATUS_SOURCE_FILE")" "bundled"
assert_contains "doctor labels bundled list as non-live snapshot" "$(cmd_doctor)" "内置 v54 快照"
OUT="$(cmd_status_ensure)"
assert_contains "status ensure is idempotent when snapshot already seeded" "$OUT" "KBX_OK status available"

OUT="$(install_file tricky "$WORK/mock/two.xml" 0 apply)"
assert_contains "second install reports KBX_OK" "$OUT" "KBX_OK target=tricky"
assert_ok cmp -s "$WORK/mock/two.xml" "$TARGET"
assert_eq "second install made one backup" "$(count_backups tricky)" "1"
BACKUP1="$(cmd_list_backups | awk -F'|' '$1=="tricky" {print $4; exit}')"
assert_ok cmp -s "$WORK/mock/one.xml" "$BACKUP_ROOT/tricky/$BACKUP1"

OUT="$(cmd_restore tricky "$BACKUP1" 0 2>"$WORK/restore.err")"
assert_contains "restore reports KBX_OK" "$OUT" "KBX_OK target=tricky"
assert_ok cmp -s "$WORK/mock/one.xml" "$TARGET"
assert_eq "restore backed up the replaced keybox too" "$(count_backups tricky)" "2"
ROUNDTRIP=""
for f in "$BACKUP_ROOT/tricky"/*.xml; do
    if grep -q 'DeviceID="TEST-TWO"' "$f"; then ROUNDTRIP="$f"; fi
done
if [ -n "$ROUNDTRIP" ]; then pass "replaced keybox is recoverable from second backup"; else fail "second backup missing TEST-TWO content"; fi

BEFORE="$(sha256sum "$TARGET" | awk '{print $1}')"
if (cmd_apply tricky "$WORK/mock/bad.xml" 0 >"$WORK/bad.out" 2>"$WORK/bad.err"); then
    fail "non-keybox XML must be rejected"
else
    pass "non-keybox XML rejected"
fi
assert_contains "rejection explains missing Keybox element" "$(cat "$WORK/bad.err")" "未找到 Keybox 元素"
assert_eq "rejected install leaves active file untouched" "$(sha256sum "$TARGET" | awk '{print $1}')" "$BEFORE"

if (cmd_apply tricky "$WORK/mock/whitespace name.xml" 0 >"$WORK/missing.out" 2>"$WORK/missing.err"); then
    fail "missing source must fail"
else
    pass "missing source rejected"
fi
assert_eq "missing source leaves active file untouched" "$(sha256sum "$TARGET" | awk '{print $1}')" "$BEFORE"

rm -rf "$KEYBOX_BOX_TEST_ROOT/data/adb/teesim"
if (cmd_apply teesim "$WORK/mock/one.xml" 0 >"$WORK/no-dir.out" 2>"$WORK/no-dir.err"); then
    fail "missing target directory must fail"
else
    pass "missing target directory rejected"
fi
assert_contains "missing target explains prerequisite" "$(cat "$WORK/no-dir.err")" "目标目录不存在"
if [ ! -e "$KEYBOX_BOX_TEST_ROOT/data/adb/teesim/keybox.xml" ]; then pass "missing target was not created"; else fail "missing target was unexpectedly created"; fi

mkdir -p "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/bszip/webroot/bin"
cp "$WORK/mock/one.xml" "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/bszip/webroot/bin/keybox.xml"
FB_OUT="$(cmd_doctor)"
assert_contains "doctor reports bszip OMK bundled candidate without treating it as active" "$FB_OUT" "[备用] omk"
assert_contains "doctor labels bundled OMK file non-effective" "$FB_OUT" "非 OMK 生效文件"

if (cmd_restore tricky "../escape.xml" 0 >"$WORK/traversal.out" 2>"$WORK/traversal.err"); then
    fail "backup traversal name must fail"
else
    pass "backup traversal name rejected"
fi
assert_eq "traversal attempt leaves active file untouched" "$(sha256sum "$TARGET" | awk '{print $1}')" "$BEFORE"

printf '\n[2] decoded source validation helpers\n'
cat > "$WORK/mock/official.xml" <<'XML'
<AndroidAttestation><Keybox DeviceID="OFFICIAL_TEST"><Key algorithm="ecdsa"><PrivateKey format="pem">-----BEGIN EC PRIVATE KEY-----TEST-----END EC PRIVATE KEY-----</PrivateKey><CertificateChain><Certificate format="pem">MQ==</Certificate><Certificate format="pem">Mg==</Certificate><Certificate format="pem">Mw==</Certificate></CertificateChain></Key></Keybox></AndroidAttestation>
XML
tr 'A-Za-z' 'N-ZA-Mn-za-m' < "$WORK/mock/official.xml" > "$WORK/decode/rot13"
od -An -tx1 -v "$WORK/decode/rot13" | tr -d ' \n' > "$WORK/decode/hex"
cp "$WORK/decode/hex" "$WORK/mock/official.encoded"
for _i in $(seq 1 10); do
    base64 -w 0 "$WORK/mock/official.encoded" > "$WORK/decode/next"
    mv -f "$WORK/decode/next" "$WORK/mock/official.encoded"
done
if decode_official_payload "$WORK/mock/official.encoded" "$WORK/decode/official.xml" "$WORK/decode"; then pass "official ten-layer decoder completes"; else fail "official decoder failed"; fi
assert_ok cmp -s "$WORK/mock/official.xml" "$WORK/decode/official.xml"
assert_ok validate_official_decoded "$WORK/decode/official.xml"

sed 's/BEGIN EC PRIVATE KEY/BEGIN PRIVATE KEY/' "$WORK/mock/official.xml" > "$WORK/decode/pkcs8.xml"
assert_fails validate_official_decoded "$WORK/decode/pkcs8.xml"
sed 's#<Certificate format="pem">Mw==</Certificate>##' "$WORK/mock/official.xml" > "$WORK/decode/short-chain.xml"
assert_fails validate_official_decoded "$WORK/decode/short-chain.xml"

STANDARD='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
SHUFFLED='1dgWnocayqxU3r6vA5lCIPYfHmkV08b4tz+KMsp2NQ9LRXihODwSj7BEFJ/ZuGTe'
base64 -w 0 "$WORK/mock/official.xml" | tr "$STANDARD" "$SHUFFLED" > "$WORK/mock/specter.encoded"
if decode_specter_payload "$WORK/mock/specter.encoded" "$WORK/decode/specter.xml" "$WORK/decode"; then pass "specter shuffled-base64 decoder completes"; else fail "specter decoder failed"; fi
assert_ok cmp -s "$WORK/mock/official.xml" "$WORK/decode/specter.xml"

printf '\n[3] status-list shape validation\n'
printf '%s\n' '{"entries":{}}' > "$WORK/mock/status-good.json"
printf '%s\n' '{"entries":[]}' > "$WORK/mock/status-array.json"
printf '%s\n' '{"notEntries":{}}' > "$WORK/mock/status-missing.json"
assert_ok validate_status_candidate "$WORK/mock/status-good.json"
assert_fails validate_status_candidate "$WORK/mock/status-array.json"
assert_fails validate_status_candidate "$WORK/mock/status-missing.json"
printf 'not json' > "$WORK/mock/status-text.json"
assert_fails validate_status_candidate "$WORK/mock/status-text.json"

printf '\n[4] mocked online downloads only touch private staging\n'
cp "$WORK/mock/official.encoded" "$WORK/mock/download-official.bin"
download_file() { cp "$WORK/mock/download-official.bin" "$2"; }
OUT="$(cmd_download_official 2>"$WORK/download-official.err")"
assert_contains "official staging returns KBX_OK" "$OUT" "KBX_OK source=integrity-box"
assert_ok cmp -s "$WORK/mock/official.xml" "$DOWNLOAD_ROOT/integrity-box/keybox.xml"
assert_ok cmp -s "$WORK/mock/one.xml" "$TARGET"

cat > "$WORK/mock/catalog.json" <<'JSON'
{"entries":[{"source":"test-source","version":"1.0","revoked":false,"softbanned":false},{"source":"other","version":"2.0","revoked":true,"softbanned":false}],"latest":"test-source"}
JSON
cp "$WORK/mock/specter.encoded" "$WORK/mock/download-specter.b64"
download_file() {
    case "$1" in
        *catalog) cp "$WORK/mock/catalog.json" "$2" ;;
        *"/key/test-source/1.0") cp "$WORK/mock/download-specter.b64" "$2" ;;
        *) rm -f "$2"; return 1 ;;
    esac
}
OUT="$(cmd_download_specter 2>"$WORK/download-specter.err")"
assert_contains "specter staging returns KBX_OK" "$OUT" "KBX_OK source=specter"
assert_ok cmp -s "$WORK/mock/official.xml" "$DOWNLOAD_ROOT/specter/keybox.xml"
assert_ok cmp -s "$WORK/mock/one.xml" "$TARGET"
assert_contains "specter log records chosen source/version" "$(cat "$LOG_FILE")" "download specter staged source=test-source version=1.0"

printf '\n[5] failed refresh preserves known-good state\n'
printf '%s' '{"entries":{"abcd":{"status":"REVOKED"}}}' > "$STATUS_FILE"
cp "$STATUS_FILE" "$WORK/mock/status-before.json"
download_file() { rm -f "$2"; return 1; }
if (cmd_status_refresh refresh >"$WORK/status-fail.out" 2>"$WORK/status-fail.err"); then
    fail "failed status download must return nonzero"
else
    pass "failed status download rejected"
fi
assert_ok cmp -s "$STATUS_FILE" "$WORK/mock/status-before.json"

cp "$WORK/mock/status-good.json" "$WORK/mock/status-candidate.json"
download_file() { cp "$WORK/mock/status-candidate.json" "$2"; }
OUT="$(cmd_status_refresh refresh 2>"$WORK/status-ok.err")"
assert_contains "status refresh succeeds with valid object" "$OUT" "KBX_OK status refreshed"
assert_ok cmp -s "$STATUS_FILE" "$WORK/mock/status-good.json"
assert_eq "successful online refresh records online provenance" "$(cat "$STATUS_SOURCE_FILE")" "online"

printf '\n[6] action doctor is read-only and reports installed state\n'
OUT="$(cmd_doctor)"
assert_contains "doctor reports tricky installed" "$OUT" "[已安装] tricky"
assert_contains "doctor reports cached status list" "$OUT" "Google 吊销列表: 已缓存"
assert_contains "doctor reports backups" "$OUT" "Keybox Box 备份数: 2"

printf '\n[7] enabled-engine detection and primary preference\n'
ENG="$(cmd_engines)"
assert_contains "engines detects renamed OhMyKeymint package" "$ENG" "omk|module:TS_bszip"
assert_contains "engines detects enabled official Tricky Store" "$ENG" "tricky|module:tricky_store"
assert_not_contains "disabled TEE SIM module is ignored" "$ENG" "teesim|"
assert_eq "automatic primary chooses OMK when both are enabled" "$(selected_primary_key)" "omk"
OUT="$(cmd_settings_primary tricky)"
assert_contains "explicit primary saves Tricky Store" "$OUT" "KBX_OK primary=tricky"
assert_eq "saved primary is used while installed" "$(selected_primary_key)" "tricky"
assert_eq "primary preference persisted with expected value" "$(cat "$PRIMARY_PREF_FILE")" "tricky"
if (cmd_settings_primary teesim >"$WORK/bad-primary.out" 2>"$WORK/bad-primary.err"); then
    fail "disabled engine must not be selectable as primary"
else
    pass "disabled engine rejected as primary"
fi
assert_eq "rejected primary change preserves saved preference" "$(selected_primary_key)" "tricky"

printf '\n[8] Tricky Store-exclusive boot hash setting\n'
HASH_LOWER="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
HASH_UPPER="0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF"
FAKE_RP="$KEYBOX_BOX_TEST_ROOT/data/adb/ksu/bin/resetprop"
cat > "$FAKE_RP" <<'FAKE_RP_EOF'
#!/bin/sh
printf '%s\n' "$*" >> "$KEYBOX_BOX_TEST_ROOT/data/local/tmp/resetprop.calls"
FAKE_RP_EOF
chmod 755 "$FAKE_RP"
OUT="$(cmd_hash_set "$HASH_UPPER")"
assert_contains "hash setting accepts and normalizes 64 hex chars" "$OUT" "KBX_OK boot_hash"
assert_eq "hash stored lowercase" "$(cat "$BOOT_HASH_FILE")" "$HASH_LOWER"
STATUS_H="$(cmd_hash_status)"
assert_contains "hash status reports configured value" "$STATUS_H" "configured=$HASH_LOWER"
assert_contains "hash status confirms official Tricky module" "$STATUS_H" "tricky_module=1"
if (cmd_hash_set "xyz" >"$WORK/bad-hash.out" 2>"$WORK/bad-hash.err"); then fail "non-hex hash rejected"; else pass "non-hex hash rejected"; fi
assert_eq "invalid hash leaves saved value untouched" "$(cat "$BOOT_HASH_FILE")" "$HASH_LOWER"
if (cmd_hash_set "abc" >"$WORK/short-hash.out" 2>"$WORK/short-hash.err"); then fail "short hash rejected"; else pass "short hash rejected"; fi
assert_eq "short hash leaves saved value untouched" "$(cat "$BOOT_HASH_FILE")" "$HASH_LOWER"

cmd_hash_reset >/dev/null
assert_eq "hash reset removes saved value" "$(cat "$BOOT_HASH_FILE" 2>/dev/null || true)" ""
cmd_settings_primary auto >/dev/null
if (cmd_hash_set "$HASH_LOWER" >"$WORK/omk-hash.out" 2>"$WORK/omk-hash.err"); then
    fail "hash setting must be rejected while OMK is primary"
else
    pass "hash setting rejected while OMK is primary"
fi
if [ ! -s "$BOOT_HASH_FILE" ]; then pass "rejected OMK-mode hash did not create config"; else fail "rejected OMK-mode hash created config"; fi

cmd_settings_primary tricky >/dev/null
cmd_hash_set "$HASH_LOWER" >/dev/null
RESET_LOG="$KEYBOX_BOX_TEST_ROOT/data/local/tmp/resetprop.calls"
: > "$RESET_LOG"
cmd_settings_primary auto >/dev/null
cmd_hash_boot_apply
assert_eq "boot hook skips hash entirely when automatic primary is OMK" "$(wc -l < "$RESET_LOG" | tr -d ' ')" "0"
cmd_settings_primary tricky >/dev/null
cmd_hash_boot_apply
assert_eq "boot hook applies once for explicit Tricky primary" "$(wc -l < "$RESET_LOG" | tr -d ' ')" "1"
assert_eq "boot hook passes exact digest to resetprop -n" "$(cat "$RESET_LOG")" "-n ro.boot.vbmeta.digest $HASH_LOWER"
touch "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/tricky_store/disable"
: > "$RESET_LOG"
cmd_hash_boot_apply
assert_eq "boot hook skips when official Tricky module is disabled" "$(wc -l < "$RESET_LOG" | tr -d ' ')" "0"
if (cmd_hash_set "$HASH_UPPER" >"$WORK/disabled-tricky.out" 2>"$WORK/disabled-tricky.err"); then
    fail "hash setting rejected when official module disabled"
else
    pass "hash setting rejected when official module disabled"
fi
rm -f "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/tricky_store/disable"
cmd_hash_reset >/dev/null
: > "$RESET_LOG"
cmd_hash_boot_apply
assert_eq "boot hook applies nothing after hash reset" "$(wc -l < "$RESET_LOG" | tr -d ' ')" "0"

printf '\n[9] Oh My KeyMint scoop management\n'
cmd_settings_primary auto >/dev/null
mkdir -p "${OMK_INJECTOR%/*}"
cat > "$OMK_INJECTOR" <<'INJECTOR_EOF'
# OMK config preserved by Keybox Box tests
mode = "test"
scoop = [
  "com.google.android.gms",
  "com.android.vending",
]
keep = "untouched"
INJECTOR_EOF
chmod 600 "$OMK_INJECTOR"
INJECTOR_MODE="$(stat -c '%a' "$OMK_INJECTOR")"
SCOOP_LIST="$(cmd_scoop_list)"
assert_contains "scoop list reports ready OMK config" "$SCOOP_LIST" "state|ready"
assert_contains "scoop parser reads first package" "$SCOOP_LIST" "pkg|com.google.android.gms"
assert_contains "scoop parser reads second package" "$SCOOP_LIST" "pkg|com.android.vending"
OUT="$(cmd_scoop_add 'com.example.app')"
assert_contains "scoop add reports success" "$OUT" "KBX_OK scoop add package=com.example.app"
SCOOP_CONTENT="$(cat "$OMK_INJECTOR")"
assert_contains "scoop add inserts package" "$SCOOP_CONTENT" '"com.example.app",'
assert_contains "scoop edit preserves other TOML assignments" "$SCOOP_CONTENT" 'keep = "untouched"'
assert_contains "scoop edit preserves comments" "$SCOOP_CONTENT" '# OMK config preserved by Keybox Box tests'
assert_contains "scoop edit preserves mode string" "$SCOOP_CONTENT" 'mode = "test"'
assert_eq "scoop edit preserves file mode" "$(stat -c '%a' "$OMK_INJECTOR")" "$INJECTOR_MODE"
OUT="$(cmd_scoop_add 'com.example.app')"
assert_contains "duplicate scoop add is a no-op" "$OUT" "unchanged package=com.example.app"
assert_eq "duplicate scoop add leaves one entry" "$(grep -c '^  "com.example.app",$' "$OMK_INJECTOR")" "1"
SCOOP_BEFORE_BAD="$(sha256sum "$OMK_INJECTOR" | awk '{print $1}')"
if (cmd_scoop_add 'bad/pkg' >"$WORK/bad-scoop.out" 2>"$WORK/bad-scoop.err"); then fail "invalid scoop package rejected"; else pass "invalid scoop package rejected"; fi
assert_eq "invalid scoop package leaves config untouched" "$(sha256sum "$OMK_INJECTOR" | awk '{print $1}')" "$SCOOP_BEFORE_BAD"
OUT="$(cmd_scoop_remove 'com.android.vending')"
assert_contains "scoop remove reports success" "$OUT" "KBX_OK scoop remove package=com.android.vending"
assert_not_contains "removed package absent from list" "$(cmd_scoop_list)" "pkg|com.android.vending"
assert_contains "other packages survive removal" "$(cmd_scoop_list)" "pkg|com.example.app"
if (cmd_scoop_remove 'not.present' >"$WORK/missing-scoop.out" 2>"$WORK/missing-scoop.err"); then fail "removing absent scoop package rejected"; else pass "removing absent scoop package rejected"; fi
cmd_settings_primary tricky >/dev/null
SCOOP_BEFORE_GATE="$(sha256sum "$OMK_INJECTOR" | awk '{print $1}')"
if (cmd_scoop_add 'com.example.blocked' >"$WORK/gated-scoop.out" 2>"$WORK/gated-scoop.err"); then
    fail "scoop add must be rejected when Tricky is primary"
else
    pass "scoop add rejected when Tricky is primary"
fi
assert_eq "gated scoop edit leaves config untouched" "$(sha256sum "$OMK_INJECTOR" | awk '{print $1}')" "$SCOOP_BEFORE_GATE"
cmd_settings_primary auto >/dev/null
mv "$OMK_INJECTOR" "$OMK_INJECTOR.saved"
assert_contains "missing injector.toml reported, not created" "$(cmd_scoop_list)" "state|missing"
if (cmd_scoop_add 'com.example.nope' >"$WORK/no-injector.out" 2>"$WORK/no-injector.err"); then fail "scoop add fails when OMK runtime missing"; else pass "scoop add fails when OMK runtime missing"; fi
if [ ! -e "$OMK_INJECTOR" ]; then pass "missing OMK runtime file was not fabricated"; else fail "missing OMK runtime file was created"; fi
mv "$OMK_INJECTOR.saved" "$OMK_INJECTOR"
printf '%s\n' 'scoop = ["com.inline.one", "com.inline.two"]' 'other = 7' > "$OMK_INJECTOR"
INLINE_LIST="$(cmd_scoop_list)"
assert_contains "inline scoop array parses first entry" "$INLINE_LIST" "pkg|com.inline.one"
assert_contains "inline scoop array parses second entry" "$INLINE_LIST" "pkg|com.inline.two"
cmd_scoop_add 'com.inline.three' >/dev/null
assert_contains "inline scoop array can be edited and normalized" "$(cat "$OMK_INJECTOR")" '"com.inline.three",'
assert_contains "inline edit preserves unrelated option" "$(cat "$OMK_INJECTOR")" 'other = 7'

printf '\n[10] TS_bszip relocated plain-line scoop format\n'
mkdir -p "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/TS_bszip/config"
ACTUAL_OMK_INJECTOR="$KEYBOX_BOX_TEST_ROOT/data/local/tmp/test_omk_injector.disabled"
printf '%s\n' 'OMK_INJECTOR=/data/local/tmp/test_omk_injector.disabled' > "$KEYBOX_BOX_TEST_ROOT/data/adb/modules/TS_bszip/config/config.conf"
cat > "$ACTUAL_OMK_INJECTOR" <<'ACTUAL_INJECTOR_EOF'
version = 1
scoop = [
  ai.x.grok
  com.One.WoodenLetter
]
[main]
enabled = true
log_level = "debug"
ACTUAL_INJECTOR_EOF
chmod 644 "$ACTUAL_OMK_INJECTOR"
ACTUAL_MODE="$(stat -c '%a' "$ACTUAL_OMK_INJECTOR")"
assert_eq "TS_bszip config relocates scoop file to tmp .disabled text" "$(resolve_omk_injector)" "$ACTUAL_OMK_INJECTOR"
ACTUAL_LIST="$(cmd_scoop_list)"
assert_contains "relocated scoop reports actual path" "$ACTUAL_LIST" "path|$ACTUAL_OMK_INJECTOR"
assert_contains "plain-line scoop parses first package" "$ACTUAL_LIST" "pkg|ai.x.grok"
assert_contains "plain-line scoop parses dotted mixed-case package" "$ACTUAL_LIST" "pkg|com.One.WoodenLetter"
assert_contains "active injector is detected as OMK runtime evidence" "$(cmd_engines)" "omk|runtime-data"
OUT="$(cmd_scoop_add 'com.example.ts')"
assert_contains "relocated plain-line scoop can be added" "$OUT" "KBX_OK scoop add package=com.example.ts"
ACTUAL_CONTENT="$(cat "$ACTUAL_OMK_INJECTOR")"
assert_contains "plain-line writer keeps unquoted package style" "$ACTUAL_CONTENT" '  com.example.ts'
assert_not_contains "plain-line writer does not add TOML quotes around package" "$ACTUAL_CONTENT" '"com.example.ts"'
assert_contains "relocated scoop edit preserves version line" "$ACTUAL_CONTENT" 'version = 1'
assert_contains "relocated scoop edit preserves following table" "$ACTUAL_CONTENT" '[main]'
assert_contains "relocated scoop edit preserves quoted settings" "$ACTUAL_CONTENT" 'log_level = "debug"'
assert_eq "relocated scoop edit preserves original file mode" "$(stat -c '%a' "$ACTUAL_OMK_INJECTOR")" "$ACTUAL_MODE"
cmd_scoop_remove 'ai.x.grok' >/dev/null
assert_not_contains "relocated scoop remove deletes plain-line package" "$(cmd_scoop_list)" "pkg|ai.x.grok"
assert_contains "relocated scoop remove keeps other plain package" "$(cmd_scoop_list)" "pkg|com.One.WoodenLetter"

printf '\n[11] app catalog cache and refresh\n'
mkdir -p "$WORK/appbin"
export TEST_APP_PM_STATE="$WORK/app-pm-state"
export TEST_APP_GEN_COUNT="$WORK/app-gen-count"
printf '%s\n' 'package:com.example.one versionCode:1' 'package:com.android.settings versionCode:10' > "$TEST_APP_PM_STATE"
cat > "$WORK/appbin/pm" <<'PM_EOF'
#!/bin/sh
case "$*" in
  "list packages --show-versioncode") cat "$TEST_APP_PM_STATE" ;;
  "list packages") sed 's/ versionCode:[0-9][0-9]*//' "$TEST_APP_PM_STATE" ;;
  *) exit 1 ;;
esac
PM_EOF
cat > "$WORK/appbin/fake-app-process" <<'AP_EOF'
#!/bin/sh
printf 'x\n' >> "$TEST_APP_GEN_COUNT"
printf 'app\tcom.example.one\t示例一\tQUJD\t0\n'
printf 'app\tcom.android.settings\t设置\tREVG\t1\n'
AP_EOF
chmod 755 "$WORK/appbin/pm" "$WORK/appbin/fake-app-process"
PATH="$WORK/appbin:$PATH"
export PATH
APPS_PROCESS="$WORK/appbin/fake-app-process"
: > "$TEST_APP_GEN_COUNT"
APPS_FIRST="$(cmd_apps_catalog)"
assert_contains "apps first run reports ready" "$APPS_FIRST" "state|ready"
assert_contains "apps first run is generated, not cached" "$APPS_FIRST" "cached|0"
assert_contains "apps output carries a user app row flagged 0" "$APPS_FIRST" "$(printf 'app\tcom.example.one\t示例一\tQUJD\t0')"
assert_contains "apps output keeps a system app row flagged 1" "$APPS_FIRST" "$(printf 'app\tcom.android.settings\t设置\tREVG\t1')"
assert_eq "apps cache file mode is 0600" "$(stat -c '%a' "$APPS_CACHE_FILE")" "600"
assert_eq "first apps list invoked the helper once" "$(wc -l < "$TEST_APP_GEN_COUNT" | tr -d ' ')" "1"
assert_contains "apps meta records the current cache format" "$(cat "$APPS_META_FILE")" "format=2"
APPS_CACHED="$(cmd_apps_catalog)"
assert_contains "second apps list reports cache hit" "$APPS_CACHED" "cached|1"
assert_eq "cached apps list does not invoke the helper again" "$(wc -l < "$TEST_APP_GEN_COUNT" | tr -d ' ')" "1"
assert_contains "cached apps payload still carries the app rows" "$APPS_CACHED" "$(printf 'app\tcom.example.one\t示例一\tQUJD\t0')"
printf '%s\n' 'package:com.example.one versionCode:2' 'package:com.android.settings versionCode:10' > "$TEST_APP_PM_STATE"
APPS_UPDATED="$(cmd_apps_catalog)"
assert_contains "changed versionCode invalidates the app cache" "$APPS_UPDATED" "cached|0"
assert_eq "changed app version regenerates the catalog once" "$(wc -l < "$TEST_APP_GEN_COUNT" | tr -d ' ')" "2"
APPS_FORCED="$(cmd_apps_catalog refresh)"
assert_contains "apps refresh forces a rebuild even with matching fingerprint" "$APPS_FORCED" "cached|0"
assert_eq "apps refresh runs the helper again" "$(wc -l < "$TEST_APP_GEN_COUNT" | tr -d ' ')" "3"
APPS_FP="$(apps_fingerprint)"
printf 'generated=1\nfingerprint=%s\n' "$APPS_FP" > "$APPS_META_FILE"
APPS_OLDFORMAT="$(cmd_apps_catalog)"
assert_contains "cache without current format marker is rebuilt" "$APPS_OLDFORMAT" "cached|0"
assert_eq "old-format rebuild invoked the helper once more" "$(wc -l < "$TEST_APP_GEN_COUNT" | tr -d ' ')" "4"
APPS_DEX_REAL="$APPS_DEX"
APPS_DEX="$WORK/no-such-apps.dex"
if (cmd_apps_catalog refresh >"$WORK/apps-missing.out" 2>"$WORK/apps-missing.err"); then
    fail "missing app catalog helper must fail"
else
    pass "missing app catalog helper rejected"
fi
assert_contains "missing helper explains the failure" "$(cat "$WORK/apps-missing.err")" "缺少应用列表助手"
assert_eq "missing helper failure leaves the last catalog run count untouched" "$(wc -l < "$TEST_APP_GEN_COUNT" | tr -d ' ')" "4"
APPS_DEX="$APPS_DEX_REAL"
APPS_AFTER_FAIL="$(cmd_apps_catalog)"
assert_contains "previous app cache remains usable after a failed refresh" "$APPS_AFTER_FAIL" "cached|1"
assert_contains "cache survives a failed refresh with its rows intact" "$APPS_AFTER_FAIL" "$(printf 'app\tcom.example.one\t示例一\tQUJD\t0')"

printf '\nResult: %s passed, %s failed\n' "$PASS" "$FAIL"
if [ "$FAIL" -ne 0 ]; then exit 1; fi
rm -rf "$WORK"
exit 0
