#!/system/bin/sh
# Do not delete the active keybox or the user's backups during uninstall.
# Only private temporary/staged files are removed.
STATE="/data/adb/keybox-box"
if [ -d "$STATE" ]; then
    rm -rf "$STATE/imports" "$STATE/downloads" "$STATE"/.work.* 2>/dev/null
    rm -f "$STATE/boot_hash" "$STATE/primary_engine" "$STATE/auto_update" "$STATE/auto_update.last" "$STATE"/.scoop-* 2>/dev/null
    rm -f "$STATE/apps-cache.tsv" "$STATE/apps-cache.meta" "$STATE"/.apps-* 2>/dev/null
fi
echo "Keybox Box removed. Active keybox files and backups were kept."
echo "Backups, if any: /data/adb/keybox-box/backups"
