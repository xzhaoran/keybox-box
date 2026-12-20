#!/system/bin/sh
# Keybox Box action button: report only. It never downloads or installs.
MODDIR="${0%/*}"
exec sh "$MODDIR/bin/keyboxctl" doctor
