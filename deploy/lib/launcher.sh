# shellcheck shell=bash
# Step 10: units, Caddy snippets and polkit rule of the launcher apps (plan 08). Source only.
# The work is in deploy/launcher/gen-units.sh; it sets CADDY_CHANGED when a snippet changed.

# shellcheck source=../launcher/gen-units.sh
. "$DEPLOY_DIR/launcher/gen-units.sh"

install_launcher() {
  gen_launcher_units
}
