#!/usr/bin/env bash
set -Eeuo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
endpoint="http://127.0.0.1:8001"

usage() {
    cat <<'EOF'
Usage: ./initialize-local.sh [--dynamodb-endpoint URL]

Options:
  --dynamodb-endpoint URL  Loopback DynamoDB Local endpoint (default: http://127.0.0.1:8001)
  -h, --help               Show this help
EOF
}

die() {
    printf 'Error: %s\n' "$*" >&2
    exit 1
}

while (($#)); do
    case "$1" in
        --dynamodb-endpoint)
            (($# >= 2)) || die "--dynamodb-endpoint requires a value."
            endpoint=$2
            shift 2
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            die "Unknown option: $1 (use --help for usage)."
            ;;
    esac
done

[[ $endpoint =~ ^http://(localhost|127\.0\.0\.1)(:[0-9]+)?/?$ ]] ||
    die "--dynamodb-endpoint must use loopback HTTP."

command -v python3 >/dev/null 2>&1 || die "Python 3 is required; install it and ensure python3 is on PATH."
if ! python3 - "$endpoint" <<'PY'
import socket
import sys
from urllib.parse import urlsplit

uri = urlsplit(sys.argv[1])
try:
    with socket.create_connection((uri.hostname, uri.port or 80), timeout=1):
        pass
except OSError:
    sys.exit(1)
PY
then
    die "DynamoDB Local is not reachable at $endpoint. Start it first, then rerun this script."
fi

export LOCAL_MODE=1
if [[ -z ${JWT_SECRET_LOCAL:-} ]]; then
    JWT_SECRET_LOCAL=$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))') ||
        die "Could not generate JWT_SECRET_LOCAL."
    export JWT_SECRET_LOCAL
fi

local_server="$script_dir/scripts/local_server.py"
seed_users="$script_dir/auth/seed_users.py"

if ! python3 "$local_server" --init-tables --init-tables-only --dynamodb-endpoint "$endpoint"; then
    die "Could not initialize the local FireAware tables."
fi

if ! python3 "$seed_users" --local-admin --username admin --endpoint-url "$endpoint"; then
    die "Could not create the local admin account."
fi

printf 'Local admin account created. Start the API with ./run.sh --bind-address 127.0.0.1 --port 8000.\n'
