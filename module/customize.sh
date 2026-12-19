#!/system/bin/sh
# Keybox Box installer hook (Magisk / KernelSU / APatch module format).
SKIPUNZIP=0

ui_print "- Keybox Box: standalone Keybox manager"
ui_print "- State and backups: /data/adb/keybox-box"

set_perm "$MODPATH/action.sh" 0 0 0755
set_perm "$MODPATH/service.sh" 0 0 0755
set_perm "$MODPATH/uninstall.sh" 0 0 0755
set_perm "$MODPATH/bin/keyboxctl" 0 0 0755
set_perm "$MODPATH/bin/keybox-apps.dex" 0 0 0644
set_perm_recursive "$MODPATH/webroot" 0 0 0755 0644

ui_print "- Flash complete. Open the module WebUI; no keybox was changed."
