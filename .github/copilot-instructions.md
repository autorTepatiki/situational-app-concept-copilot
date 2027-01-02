# FireAware repository instructions

## Source of truth

- Start with `README.md`, `specs/README.md`, `specs/requirements.md`, `specs/design.md`, `specs/tasks.md`, and `docs/api/openapi.yaml`.
- Treat `docs/api/openapi.yaml` as the canonical HTTP contract. Frontend types and backend validation must match it.
- `specs/fire-monitoring-app/` is historical v1; `specs/fire-monitoring-app-fase2/` describes out-of-scope work. Do not edit or implement from them when they conflict with v2.
- `specs/audit-backend.md` and `specs/audit-frontend.md` are historical snapshots. Reconcile any findings with v2 documents and current code/tests.

## Repository layout

- `frontend/`: React Native 0.88 / TypeScript Android POC.
- `backend/`: Python 3.12 Lambda handlers, shared modules, and pytest suite.
- `infra/template.yaml`: AWS SAM infrastructure: Lambda Function URLs, DynamoDB, S3, CloudFront, FIRMS ingestion, and alarms.
- `docs/api/openapi.yaml`: canonical REST contract.
- `specs/`: requirements, decisions, implementation plan, and traceability.

## Commands

Run Python commands from the repository root.

```bash
# Backend setup and tests
python3 -m pip install -r backend/requirements-dev.txt
python3 -m pytest backend/tests
python3 -m pytest backend/tests/test_weather.py
python3 -m pytest backend/tests/test_weather.py::test_missing_weather_secret_returns_uncached_empty_data
```

Run frontend commands from `frontend/`:

```bash
npm ci
cp .env.example .env
npx tsc --noEmit
npm run lint
npx jest --runInBand
npx jest __tests__/App.test.tsx --runInBand
npm start
npm run android
```

For a single Android-native build check, run from `frontend/`:

```bash
./android/gradlew -p android :app:assembleDebug
```

For the local backend:

```bash
# Python 3, Java 17+, DynamoDB Local download, and AWS-free local mode
cd backend
./run.sh --bind-address 127.0.0.1 --port 8000
```

`run.sh` starts DynamoDB Local on `8001`, initializes tables, seeds a local admin, and starts the API on `8000`. Configure the Android app with `.env.example` and use `adb reverse tcp:8000 tcp:8000` for a USB device/emulator.

For infrastructure validation/build/deployment:

```bash
sam validate --lint --template-file infra/template.yaml
sam build --template-file infra/template.yaml --build-dir backend/.aws-sam/build --cache-dir backend/.aws-sam/cache
bash scripts/deploy.sh --profile PROFILE --account 123456789012
```

Deployment is intentionally external to normal tests. The deploy script requires the three SSM `SecureString` parameters, an AWS account/profile match, and valid region configuration.

## Architecture

- The app is a screen/state composition in `frontend/App.tsx`; `AppContent` owns the session, selected screen, incident region, and map center.
- Frontend behavior is organized as service modules under `frontend/src/services/` (API/auth, FIRMS, SQLite, cache, queue/sync, location, sensors, and offline maps) and rendered by components under `frontend/src/components/`.
- `frontend/src/services/ApiClient.ts` is the shared HTTP boundary. It attaches the stored bearer token, handles 401 logout, and normalizes API errors and `Retry-After`.
- `frontend/src/services/Database.ts` owns SQLite and the offline queue migration. It uses `fireaware.db`, creates `fires_cache`, `wind_cache`, `report_queue`, and `kv`, and migrates the legacy AsyncStorage queue without deleting pending reports on migration failure.
- Backend Lambda entry points are in `backend/{auth,users,wind,weather,ingest}/handler.py`; shared behavior is in `backend/common/`.
- Lambda handlers use `common.errors.handle` and `common.http` helpers. Keep error responses flat as `{error, message, field?}` and use `ApiError` for expected failures.
- `backend/common/weather_service.py` is shared by wind/weather handlers. It combines a short-lived in-process cache and DynamoDB cache.
- AWS infrastructure is defined in `infra/template.yaml`; handlers receive table and SSM parameter names from environment variables and use `CommonLayer` for shared Python code.
- FIRMS data is ingested periodically, stored in S3, and exposed through CloudFront. The app queries the FIRMS and weather/wind services separately.

## Repository-specific conventions

- All API timestamps are Unix seconds, never milliseconds. Preserve `capturedAt` ordering and the seven-day wind-report retention window.
- Wind direction is 0-359 degrees clockwise from true north, meteorological "from" convention. 360 may be accepted only for compatibility and should not be emitted by the app.
- Speeds use km/h. Latitude/longitude and all numeric payload values must be finite; reject booleans and out-of-range coordinates.
- Wind report idempotency uses a required `clientReportId` matching `^[A-Za-z0-9_-]{8,64}$`. It is immutable per original report and must not be regenerated when queueing/retrying.
- The offline queue is capped at 500 reports, ordered by `capturedAt`, and queued items are associated with a `userId`; do not send another user's pending reports.
- A 401 pauses queue synchronization until login calls `resumeQueueAfterLogin()`. A 429 must honor `Retry-After`.
- Login is fail-closed on rate-limit infrastructure failures (503); API rate-limit failures are fail-open except for login.
- Region ARG uses bbox `[-73.6,-55.1,-53.6,-21.8]`, center `[-38.4161,-63.6167]`, Argentina Buenos Aires timezone, Spanish, and km/h.
- Incident filtering is a 50 km radius: calculate a circumscribed bbox for the query, then apply a Haversine check in the client.
- FIRMS uses NOAA-21/NOAA-20 sources by default, deduplicates rounded coordinates/acquisition windows, discards malformed rows, and preserves `latest.geojson` on invalid or failed ingests.
- Frontend environment variables are public configuration only: `AUTH_FUNCTION_URL`, `USERS_FUNCTION_URL`, `WIND_FUNCTION_URL`, `WEATHER_FUNCTION_URL`, `FIRMS_CLOUDFRONT_URL`, and `MAP_STYLE_URL`. Never add secrets to `.env` or the bundle.
- Use `frontend/src/config/region.ts` constants instead of duplicating region units, bbox, or limits.
- Update `docs/api/openapi.yaml`, backend types/validation, frontend types, and contract tests together when changing the API.
