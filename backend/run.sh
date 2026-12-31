#!/usr/bin/env bash
set -Eeuo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)

usage() {
    cat <<'EOF'
Usage: ./run.sh [options]

Options:
  --bind-address ADDRESS                 API bind address (default: 0.0.0.0)
  --port PORT                            API port (default: 8000)
  --dynamodb-port PORT                   DynamoDB Local port (default: 8001)
  --dynamodb-install-directory DIRECTORY DynamoDB Local runtime directory
  --dynamodb-data-directory DIRECTORY    Persistent DynamoDB data directory
  -h, --help                             Show this help
EOF
}

die() {
    printf 'Error: %s\n' "$*" >&2
    exit 1
}

bind_address="0.0.0.0"
api_port=8000
dynamodb_port=8001
data_root="${XDG_DATA_HOME:-"$HOME/.local/share"}/FireAware"
dynamodb_install_directory="$data_root/DynamoDBLocal"
dynamodb_data_directory="$data_root/DynamoDBData"

while (($#)); do
    case "$1" in
        --bind-address)
            (($# >= 2)) || die "--bind-address requires a value."
            bind_address=$2
            shift 2
            ;;
        --port)
            (($# >= 2)) || die "--port requires a value."
            api_port=$2
            shift 2
            ;;
        --dynamodb-port)
            (($# >= 2)) || die "--dynamodb-port requires a value."
            dynamodb_port=$2
            shift 2
            ;;
        --dynamodb-install-directory)
            (($# >= 2)) || die "--dynamodb-install-directory requires a value."
            dynamodb_install_directory=$2
            shift 2
            ;;
        --dynamodb-data-directory)
            (($# >= 2)) || die "--dynamodb-data-directory requires a value."
            dynamodb_data_directory=$2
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

validate_port() {
    local name=$1 value=$2
    [[ $value =~ ^[0-9]+$ ]] || die "$name must be an integer between 1 and 65535."
    while [[ ${#value} -gt 1 && ${value:0:1} == 0 ]]; do
        value=${value:1}
    done
    (( ${#value} <= 5 && value >= 1 && value <= 65535 )) ||
        die "$name must be an integer between 1 and 65535."
    printf '%s\n' "$value"
}

api_port=$(validate_port "--port" "$api_port")
dynamodb_port=$(validate_port "--dynamodb-port" "$dynamodb_port")
[[ $api_port != "$dynamodb_port" ]] || die "The API and DynamoDB Local must use different ports."

port_open() {
    python3 - "$1" <<'PY'
import socket
import sys

try:
    with socket.create_connection(("127.0.0.1", int(sys.argv[1])), timeout=0.5):
        sys.exit(0)
except OSError:
    sys.exit(1)
PY
}

command -v python3 >/dev/null 2>&1 || die "Python 3 is required; install it and ensure python3 is on PATH."
python3 -c 'import boto3, bcrypt, jwt' 2>/dev/null ||
    die "Backend Python dependencies are missing. Run python3 -m pip install -r requirements.txt from backend."

command -v java >/dev/null 2>&1 ||
    die "DynamoDB Local requires Java 17 or newer; install a JRE/JDK and ensure java is on PATH."
java_version=$(java -version 2>&1) || die "Could not read the installed Java version: $java_version"
java_major=$(sed -nE 's/.*version "([0-9]+).*/\1/p; s/^openjdk ([0-9]+).*/\1/p' <<<"$java_version" | head -n 1)
[[ $java_major =~ ^[0-9]+$ ]] && ((java_major >= 17)) ||
    die "DynamoDB Local requires Java 17 or newer. Detected: ${java_version//$'\n'/ }"

port_open "$api_port" &&
    die "API port $api_port is already occupied. Stop the process using it before running FireAware."

jar_path="$dynamodb_install_directory/DynamoDBLocal.jar"
native_library_path="$dynamodb_install_directory/DynamoDBLocal_lib"
archive_path="$dynamodb_install_directory/dynamodb_local_latest.zip"
checksum_path="$dynamodb_install_directory/dynamodb_local_latest.zip.sha256"
endpoint="http://127.0.0.1:$dynamodb_port"

mkdir -p "$dynamodb_install_directory" "$dynamodb_data_directory"

if [[ ! -f $jar_path || ! -d $native_library_path ]]; then
    python3 - "$dynamodb_install_directory" "$archive_path" "$checksum_path" <<'PY'
import hashlib
import os
import re
import shutil
import sys
import urllib.request
import zipfile

install_dir, archive_path, checksum_path = sys.argv[1:]
url = "https://d1ni2b6xgvw0s0.cloudfront.net/v2.x/dynamodb_local_latest.zip"

def download(source, destination):
    with urllib.request.urlopen(source) as response, open(destination, "wb") as target:
        shutil.copyfileobj(response, target)

if not os.path.exists(archive_path):
    print("Downloading official DynamoDB Local runtime...")
    download(url, archive_path)
download(url + ".sha256", checksum_path)

with open(checksum_path, encoding="utf-8") as checksum_file:
    match = re.search(r"\b[0-9a-f]{64}\b", checksum_file.read(), re.IGNORECASE)
if not match:
    raise SystemExit("Could not read the DynamoDB Local archive checksum from AWS.")

digest = hashlib.sha256()
with open(archive_path, "rb") as archive_file:
    for chunk in iter(lambda: archive_file.read(1024 * 1024), b""):
        digest.update(chunk)
if digest.hexdigest().lower() != match.group(0).lower():
    os.remove(archive_path)
    raise SystemExit(
        "DynamoDB Local download checksum mismatch. The invalid archive was removed; rerun to download again."
    )

root = os.path.realpath(install_dir)
with zipfile.ZipFile(archive_path) as archive:
    for member in archive.infolist():
        target = os.path.realpath(os.path.join(root, member.filename))
        if os.path.commonpath((root, target)) != root:
            raise SystemExit("The verified DynamoDB Local archive contains an invalid path.")
    archive.extractall(root)
PY
    [[ -f $jar_path && -d $native_library_path ]] ||
        die "The verified DynamoDB Local archive did not contain the expected runtime files."
fi

export LOCAL_MODE=1
export DYNAMODB_ENDPOINT_URL=$endpoint
if [[ -z ${JWT_SECRET_LOCAL:-} ]]; then
    JWT_SECRET_LOCAL=$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))') ||
        die "Could not generate JWT_SECRET_LOCAL."
    export JWT_SECRET_LOCAL
fi

database_pid=""
started_database=false
cleanup() {
    if [[ $started_database == true && -n $database_pid ]] && kill -0 "$database_pid" 2>/dev/null; then
        kill "$database_pid" 2>/dev/null || true
        for _ in {1..50}; do
            kill -0 "$database_pid" 2>/dev/null || break
            sleep 0.1
        done
        kill -0 "$database_pid" 2>/dev/null && kill -KILL "$database_pid" 2>/dev/null || true
        wait "$database_pid" 2>/dev/null || true
    fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

local_server="$script_dir/scripts/local_server.py"
seed_users="$script_dir/auth/seed_users.py"

if ! port_open "$dynamodb_port"; then
    stdout_path="$dynamodb_install_directory/dynamodb-local.stdout.log"
    stderr_path="$dynamodb_install_directory/dynamodb-local.stderr.log"
    (
        cd "$dynamodb_install_directory"
        exec java "-Djava.library.path=$native_library_path" -jar "$jar_path" \
            -sharedDb -dbPath "$dynamodb_data_directory" -port "$dynamodb_port"
    ) >"$stdout_path" 2>"$stderr_path" &
    database_pid=$!
    started_database=true

    ready=false
    for _ in {1..60}; do
        if ! kill -0 "$database_pid" 2>/dev/null; then
            wait "$database_pid" || exit_code=$?
            if [[ -f $stderr_path ]]; then
                tail -n 30 "$stderr_path" >&2
            fi
            die "DynamoDB Local exited during startup (exit code ${exit_code:-unknown})."
        fi
        if port_open "$dynamodb_port"; then
            ready=true
            break
        fi
        sleep 0.5
    done
    [[ $ready == true ]] ||
        die "DynamoDB Local did not open port $dynamodb_port within 30 seconds."
else
    printf 'A process is already listening on port %s; verifying it is DynamoDB Local.\n' "$dynamodb_port"
fi

if ! python3 "$local_server" --init-tables --init-tables-only --dynamodb-endpoint "$endpoint"; then
    die "Could not connect to DynamoDB Local or initialize FireAware tables."
fi

if ! python3 "$seed_users" --ensure-local-admin --username admin --endpoint-url "$endpoint"; then
    die "Could not ensure the local admin account."
fi

printf 'Starting FireAware API at http://%s:%s. Press Ctrl+C to stop.\n' "$bind_address" "$api_port"
if python3 "$local_server" --host "$bind_address" --port "$api_port" --dynamodb-endpoint "$endpoint"; then
    :
else
    api_exit_code=$?
    die "FireAware API exited with code $api_exit_code."
fi
