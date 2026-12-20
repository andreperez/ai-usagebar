#!/usr/bin/env bash
# Install the AI Usage Bar GNOME Shell extension from this checkout.
# Compiles the GSettings schema, then symlinks (default, for development) or
# copies (--copy) this folder into ~/.local/share/gnome-shell/extensions.
# Run, then reload the shell.
set -euo pipefail

usage() {
    echo "Usage: install.sh [--copy]"
    echo "  (no option)  symlink this folder; edits apply on the next shell reload"
    echo "  --copy       copy this folder; use it when the checkout is not mounted"
    echo "               yet at login. Run again after changing or updating it."
    echo
    echo "Schema changes (schemas/*.xml) always need a rerun: this script recompiles"
    echo "the GSettings schema; a plain pull does not."
}

MODE=link
case "$#:${1-}" in
    0:) ;;
    1:--copy) MODE=copy ;;
    1:-h | 1:--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
esac

UUID="ai-usagebar@akitaonrails.github.io"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"

# Replacing DEST would delete the files being installed.
if [[ ! -L "$DEST" && "$SRC" -ef "$DEST" ]]; then
    echo "error: run install.sh from the source checkout, not the installed copy" >&2
    exit 1
fi

echo "› Compiling schema…"
glib-compile-schemas "$SRC/schemas"

mkdir -p "$(dirname "$DEST")"
rm -rf "$DEST"
if [[ $MODE == copy ]]; then
    echo "› Copying $SRC → $DEST"
    cp -r "$SRC" "$DEST"
else
    echo "› Linking $DEST → $SRC"
    ln -s "$SRC" "$DEST"
fi

echo
if [[ $MODE == copy ]]; then
    echo "✓ Installed (copy). Run again with --copy after changing the source."
else
    echo "✓ Installed (dev symlink)."
fi
echo
echo "Next:"
echo "  1. Reload GNOME Shell:"
echo "       • X11  → Alt+F2, type 'r', Enter"
echo "       • Wayland → log out and back in"
echo "  2. Enable it:"
echo "       gnome-extensions enable $UUID"
echo "  3. Settings (interval, bars, position):"
echo "       gnome-extensions prefs $UUID"
echo
echo "Logs:  journalctl -f -o cat /usr/bin/gnome-shell"
