# Sourced by the workflows. Reads the owner's one pasted secret (MUHAFIZ_SECRETS, the whole text made by make-secrets.mjs), hides every value in the log, and exports it for this step only.
while IFS= read -r line; do
  line="${line%$'\r'}"; k="${line%%=*}"; k="${k//[[:space:]]/}"; v="${line#*=}"; v="${v#"${v%%[![:space:]]*}"}"; v="${v%"${v##*[![:space:]]}"}"
  case "$k" in PEPPER|ADMIN_SETUP_KEY|BACKUP_KEY|VAPID_PRIVATE_JWK) [ -z "$v" ] || { echo "::add-mask::$v"; [ -n "${!k:-}" ] || export "$k=$v"; } ;; esac
done <<< "${MUHAFIZ_SECRETS:-}"
