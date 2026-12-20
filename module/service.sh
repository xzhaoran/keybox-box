#!/system/bin/sh
# Keybox Box late-start service.
# The only action is applying a user-configured Tricky Store-exclusive boot
# hash, and only when the selected primary engine is Tricky Store and that
# module is enabled. No network and no automatic Keybox changes happen here.
MODDIR="${0%/*}"
[ "$MODDIR" != "$0" ] || MODDIR="/data/adb/modules/keybox-box"
exec sh "$MODDIR/bin/keyboxctl" hash boot-apply
