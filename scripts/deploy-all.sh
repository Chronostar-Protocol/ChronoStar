#!/usr/bin/env bash
#
# Builds the ChronoStar contracts and deploys them to a Stellar network.
#
# Usage: scripts/deploy-all.sh [--dry-run] [testnet|mainnet|<network alias>]
#
# Environment:
#   STELLAR_DEPLOYER   Stellar CLI identity (alias) used as --source.
#                      Defaults to "deployer". Must already exist:
#                      `stellar keys generate <alias>` or `stellar keys add`.
#   STELLAR_CLI        stellar binary to run (default: stellar on PATH).
#   DRY_RUN=1          Same as --dry-run: print every command that would
#                      change the network instead of running it. Read-only
#                      checks (identity lookup) still run, so a missing
#                      identity fails a dry run too.
#
# The script runs with `set -euo pipefail`: any failing command stops the
# deployment immediately, before later contracts are deployed (#707).
set -euo pipefail
# Make command substitutions ($(...)) inherit errexit too. Bash older than
# 4.4 has no such option; that is the one intentional recovery here.
shopt -s inherit_errexit 2>/dev/null || true

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"

DRY_RUN="${DRY_RUN:-0}"
NETWORK="testnet"
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help)
      sed -n '2,18p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    -*)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
    *) NETWORK="$arg" ;;
  esac
done

STELLAR_CLI="${STELLAR_CLI:-stellar}"
DEPLOYER="${STELLAR_DEPLOYER:-deployer}"

if ! command -v "$STELLAR_CLI" >/dev/null 2>&1; then
  echo "error: '$STELLAR_CLI' not found on PATH. Install the Stellar CLI or set STELLAR_CLI." >&2
  exit 1
fi

# Fail clearly, before building anything, when the deployer identity does not
# exist (#706). `keys address` is read-only, so it also runs in dry-run mode.
if ! DEPLOYER_ADDRESS="$("$STELLAR_CLI" keys address "$DEPLOYER" 2>/dev/null)"; then
  echo "error: Stellar identity '$DEPLOYER' not found." >&2
  echo "       Create it with 'stellar keys generate $DEPLOYER' (or 'stellar keys add')," >&2
  echo "       or set STELLAR_DEPLOYER to an existing identity alias." >&2
  exit 1
fi

# Runs a command, or only prints it in dry-run mode.
run() {
  if [[ "$DRY_RUN" == "1" ]]; then
    printf '[dry-run]'
    printf ' %q' "$@"
    printf '\n'
  else
    "$@"
  fi
}

# Deploys one contract and prints its id. In dry-run mode prints a placeholder.
deploy() {
  local label="$1" wasm="$2"
  echo "Deploying $label..." >&2
  if [[ "$DRY_RUN" == "1" ]]; then
    run "$STELLAR_CLI" contract deploy --wasm "$wasm" --source "$DEPLOYER" --network "$NETWORK" >&2
    echo "DRY_RUN_${label}"
    return 0
  fi
  "$STELLAR_CLI" contract deploy \
    --wasm "$wasm" \
    --source "$DEPLOYER" \
    --network "$NETWORK"
}

echo "Deploying ChronoStar contracts to $NETWORK as $DEPLOYER ($DEPLOYER_ADDRESS)..."
[[ "$DRY_RUN" == "1" ]] && echo "Dry run: no transactions will be submitted."

cd "$REPO_ROOT/contract"

echo "Building all contracts..."
run "$STELLAR_CLI" contract build

VAULT_ID="$(deploy ScheduleVault schedule-vault/target/wasm32-unknown-unknown/release/schedule_vault.wasm)"
echo "VAULT_CONTRACT_ID=$VAULT_ID"

STREAM_ID="$(deploy RecurringStream recurring-stream/target/wasm32-unknown-unknown/release/recurring_stream.wasm)"
echo "STREAM_CONTRACT_ID=$STREAM_ID"

DCA_ID="$(deploy DCAPolicy dca-policy/target/wasm32-unknown-unknown/release/dca_policy.wasm)"
echo "DCA_CONTRACT_ID=$DCA_ID"

echo ""
echo "=== Deployment Complete ==="
echo "VAULT_CONTRACT_ID=$VAULT_ID"
echo "STREAM_CONTRACT_ID=$STREAM_ID"
echo "DCA_CONTRACT_ID=$DCA_ID"
