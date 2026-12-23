#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

REGION="sa-east-1"
PROFILE=""
ACCOUNT=""
STACK_NAME="fireaware-poc"
ALARM_EMAIL=""
SCHEDULE_MINUTES="30"
REGION_CODE="ARG"
BBOX_OVERRIDE=""

usage() {
  echo "Usage: $0 --profile PROFILE --account 12_DIGIT_ACCOUNT [--stack-name NAME] [--alarm-email EMAIL] [--schedule-minutes 10|15|20|30|60] [--region-code AAA] [--bbox-override west,south,east,north]" >&2
}

while (($#)); do
  case "$1" in
    --profile) PROFILE="${2:-}"; shift 2 ;;
    --account) ACCOUNT="${2:-}"; shift 2 ;;
    --stack-name) STACK_NAME="${2:-}"; shift 2 ;;
    --alarm-email) ALARM_EMAIL="${2:-}"; shift 2 ;;
    --schedule-minutes) SCHEDULE_MINUTES="${2:-}"; shift 2 ;;
    --region-code) REGION_CODE="${2:-}"; shift 2 ;;
    --bbox-override) BBOX_OVERRIDE="${2:-}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) usage; exit 2 ;;
  esac
done

[[ -n "$PROFILE" && "$ACCOUNT" =~ ^[0-9]{12}$ ]] || { usage; exit 2; }
[[ "$STACK_NAME" =~ ^[A-Za-z][A-Za-z0-9-]{0,127}$ ]] || { echo "Invalid CloudFormation stack name." >&2; exit 2; }
[[ "$SCHEDULE_MINUTES" =~ ^(10|15|20|30|60)$ ]] || { echo "Unsupported schedule interval." >&2; exit 2; }
[[ "$REGION_CODE" =~ ^[A-Z]{3}$ ]] || { echo "RegionCode must be three uppercase ASCII letters." >&2; exit 2; }
python3 -c 'import json,sys; sys.exit(0 if sys.argv[1] in json.load(open("backend/ingest/regions.json", encoding="utf-8")) else 1)' "$REGION_CODE" || {
  echo "RegionCode is not configured in backend/ingest/regions.json." >&2; exit 2;
}
if [[ -n "$BBOX_OVERRIDE" ]]; then
  [[ "$BBOX_OVERRIDE" =~ ^-?[0-9]+([.][0-9]+)?,-?[0-9]+([.][0-9]+)?,-?[0-9]+([.][0-9]+)?,-?[0-9]+([.][0-9]+)?$ ]] || {
    echo "BboxOverride must be four comma-separated decimal coordinates." >&2; exit 2;
  }
  python3 -c 'import math,sys; x=list(map(float,sys.argv[1].split(","))); sys.exit(0 if len(x)==4 and all(map(math.isfinite,x)) and -180<=x[0]<=x[2]<=180 and -90<=x[1]<=x[3]<=90 else 1)' "$BBOX_OVERRIDE" || {
    echo "BboxOverride coordinates are outside valid longitude/latitude ranges." >&2; exit 2;
  }
fi
command -v aws >/dev/null || { echo "aws CLI is required." >&2; exit 1; }
command -v sam >/dev/null || { echo "AWS SAM CLI is required." >&2; exit 1; }

actual_account="$(aws sts get-caller-identity --profile "$PROFILE" --region "$REGION" --query Account --output text)"
[[ "$actual_account" == "$ACCOUNT" ]] || { echo "Refusing deployment: selected AWS account does not match --account." >&2; exit 1; }

for parameter in /fireaware/firms-map-key /fireaware/jwt-secret /fireaware/openweather-api-key; do
  found="$(aws ssm describe-parameters --profile "$PROFILE" --region "$REGION" \
    --parameter-filters "Key=Name,Option=Equals,Values=$parameter" \
    --query "Parameters[?Name=='$parameter' && Type=='SecureString'].Name | [0]" --output text)"
  [[ "$found" == "$parameter" ]] || { echo "Missing required SecureString parameter: $parameter" >&2; exit 1; }
done

sam build --template-file infra/template.yaml --build-dir backend/.aws-sam/build --cache-dir backend/.aws-sam/cache
args=(--template-file backend/.aws-sam/build/template.yaml --stack-name "$STACK_NAME"
      --region "$REGION" --profile "$PROFILE" --capabilities CAPABILITY_IAM
      --resolve-s3 --no-confirm-changeset --no-fail-on-empty-changeset
      --parameter-overrides "RegionCode=$REGION_CODE" "ScheduleMinutes=$SCHEDULE_MINUTES")
if [[ -n "$BBOX_OVERRIDE" ]]; then args+=( "BboxOverride=$BBOX_OVERRIDE" ); fi
if [[ -n "$ALARM_EMAIL" ]]; then args+=( "AlarmEmail=$ALARM_EMAIL" ); fi
sam deploy "${args[@]}"
