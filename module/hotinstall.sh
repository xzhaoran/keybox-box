#!/system/bin/sh
# Keybox Box hot-install hook (KernelSU MODULE_HOT_RUN_SCRIPT).
# KernelSU runs this once, right after the new module directory replaces the
# old one, so an update does not have to wait for a reboot. service.sh is not
# run during a hot install, so the one boot-time effect this module has
# (re-applying a hash the user already saved) is repeated here. Without a saved
# hash, without an enabled Tricky Store module or with another primary engine
# keyboxctl returns without touching anything. Nothing is downloaded,
# installed or written by this script.
MODDIR="${0%/*}"
[ "$MODDIR" != "$0" ] || MODDIR="$PWD"
[ -f "$MODDIR/bin/keyboxctl" ] || MODDIR="/data/adb/modules/keybox-box"
sh "$MODDIR/bin/keyboxctl" hash boot-apply
echo "Keybox Box: hot install done. WebUI is live; no keybox was changed."
