#!/system/bin/sh
# Keybox Box installer hook (Magisk / KernelSU / APatch module format).
SKIPUNZIP=0

ui_print "- Keybox Box: standalone Keybox manager"
ui_print "- State and backups: /data/adb/keybox-box"

set_perm "$MODPATH/action.sh" 0 0 0755
set_perm "$MODPATH/service.sh" 0 0 0755
set_perm "$MODPATH/uninstall.sh" 0 0 0755
set_perm "$MODPATH/hotinstall.sh" 0 0 0755
set_perm "$MODPATH/bin/keyboxctl" 0 0 0755
set_perm "$MODPATH/bin/keybox-apps.dex" 0 0 0644
set_perm_recursive "$MODPATH/webroot" 0 0 0755 0644

# Hot install (KernelSU). Without this request every install/update is staged
# in /data/adb/modules_update and the manager asks for a reboot before the
# WebUI shows the new version. This module ships no system/, system.prop,
# sepolicy.rule, initrc/ or preinit/ and depends on nothing that only
# happens at boot, so asking KernelSU to apply the new directory right away
# is safe. Older installers ignore these variables and reboot as before.
# hotinstall.sh only re-applies a hash the user already saved; see it.
if [ "$KSU_HAS_HOT_INSTALL" = "true" ]; then
  export MODULE_HOT_INSTALL_REQUEST=true
  export MODULE_HOT_RUN_SCRIPT=hotinstall.sh
  ui_print "- Hot install requested: WebUI is live without a reboot."
else
  ui_print "- This installer applies the module on the next reboot."
fi

ui_print "- Flash complete. Open the module WebUI; no keybox was changed."
