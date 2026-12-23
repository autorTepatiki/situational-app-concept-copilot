> **AVISO:** esta especificacion v1 fue reemplazada por [`../fire-monitoring-app-v2`](../fire-monitoring-app-v2/) para la POC y se conserva solo como historial.

# Implementation Plan: Fire Monitoring Application

## Overview

Este plan de implementación sigue una estrategia de construcción incremental priorizando funcionalidad backend crítica primero (autenticación, APIs), seguido por la aplicación móvil core (mapas, GPS), luego capacidad de reportar viento, y finalmente optimizaciones y modo offline completo. Cada tarea construye sobre las anteriores, permitiendo validación temprana de funcionalidad mediante tests.

El stack tecnológico es:
- **Mobile**: React Native + TypeScript
- **Backend**: AWS Lambda Python 3.12 + DynamoDB
- **Infrastructure**: CloudFormation (AWS SAM)

## Estado verificado (revision de codigo y pruebas)

Los checkboxes de abajo se marcaron al generar cada tarea y **no se reconciliaron con el codigo**. Esta tabla refleja lo que
se verifico leyendo el codigo y ejecutando las pruebas (backend: pytest; frontend: jest). Los checkboxes de detalle siguen
sin actualizar; usar esta tabla como fuente.

| Tarea | Estado real |
|---|---|
| 1-4 Backend auth, usuarios, validacion | Hecho y probado. Autorizacion JWT y rate limit de login agregados en la revision (antes no existian). |
| 6-7 API de viento | Hecho y probado con DynamoDB simulado (moto). El GSI de consulta estaba mal y se corrigio (`geohash4-timestamp-index`). |
| 8 Despliegue SAM | **No ejecutado.** Plantilla y capa `CommonLayer` listas; falta correr `scripts/deploy.sh` en una cuenta real y `sam build` (requiere `make`). |
| 10-11 Ingesta FIRMS y S3/CloudFront | Codigo y plantilla presentes con pruebas de la ingesta; sin desplegar. |
| 13-14 Proyecto RN y autenticacion movil | Hecho. Sesion compartida, Bearer token y vuelta al login ante 401 agregados. |
| 16-18 Mapa, capas, toques | Hecho con MapLibre (antes react-native-maps). |
| 19 GPS | Parcial: `GPSTrackerService` y modulo nativo `SimpleLocation` conviven; falta decidir uno. |
| 21-23 Sensores, direccion, envio de viento | Envio real conectado en la revision (antes simulaba un codigo de confirmacion). Pendiente probar en dispositivo. |
| 24 Viento en el mapa | Hecho: `useWindData` consulta `GET /wind/reports` para el viewport (al moverse y cada 5 min). |
| 26-28 Offline: almacenamiento, cola, sincronizacion | Cola de reportes de viento hecha (`OfflineSyncService`). Sin cache de focos ni de viento. |
| 29 Teselas offline | Hecho: descarga de la zona visible (`OfflineMapService`). Sin probar en dispositivo. |
| 31-33, 53-56 | Sin hacer. |
| 34-52 | Movidas a Fase 2 (`../fire-monitoring-app-fase2/tasks.md`). |

Notas:
- La numeracion salta de 42 a 47 (faltan 43-46).
- Las referencias `_Requirements: x.y_` usan una numeracion distinta a `requirements.md` (por ejemplo "11.1, 15.7" para tablas
  DynamoDB; en requirements.md 11 es la region de incidente y 15 rendimiento del mapa). La trazabilidad hay que rehacerla.
- El API real esta descrito en `docs/api/openapi.yaml`; las rutas son `POST /login`, `/users`, `/wind/reports`, `/weather/wind`
  (no `/auth/login`).
## Tasks

### Phase 1: Backend Infrastructure and Authentication

- [x] 1. Set up backend infrastructure and DynamoDB tables
  - Create CloudFormation template for DynamoDB tables (Users, WindReports)
  - Configure Users table with `user_id` partition key and `username` GSI
  - Configure WindReports table with `report_id` partition key, `geohash-timestamp-index` GSI, and `user_id-timestamp-index` GSI
  - Enable DynamoDB encryption at rest and TTL for WindReports (7 days)
  - Create SSM parameter structure for FIRMS API key storage
  - _Requirements: 11.1, 11.2, 11.3, 15.7_

- [x] 2. Implement authentication service
  - [x] 2.1 Create authentication Lambda function with login endpoint
    - Implement `POST /auth/login` handler accepting username and password
    - Validate credentials against DynamoDB Users table
    - Return session token with expiration timestamp within 2 seconds
    - _Requirements: 1.1, 1.2_
  
  - [x] 2.2 Write property test for authentication token generation
    - **Property 1: Authentication Token Generation**
    - **Validates: Requirements 1.2**
    - Test that valid credentials always return a token within 2 seconds
  
  - [x] 2.3 Implement password hashing with bcrypt
    - Hash passwords with bcrypt using minimum 10 rounds
    - Store hashed passwords in DynamoDB
    - _Requirements: 1.4, 15.1_
  
  - [x] 2.4 Write property test for password hashing security
    - **Property 3: Password Hashing Security**
    - **Validates: Requirements 1.4, 15.1**
    - Test that stored passwords cannot be reversed to plaintext
  
  - [x] 2.5 Implement invalid credentials rejection
    - Return authentication error codes for invalid credentials
    - Handle non-existent usernames and wrong passwords
    - _Requirements: 1.3_
  
  - [x] 2.6 Write property test for invalid credentials rejection
    - **Property 2: Invalid Credentials Rejection**
    - **Validates: Requirements 1.3**
    - Test that any invalid credential combination returns error without granting access

- [x] 3. Implement user management service
  - [x] 3.1 Create user CRUD Lambda functions
    - Implement `POST /users` endpoint for creating accounts
    - Implement `GET /users/{userId}` for retrieving user details
    - Implement `PUT /users/{userId}` for updating profiles
    - Validate required fields (username, password, role)
    - _Requirements: 2.1, 2.2, 2.3, 2.4_
  
  - [x] 3.2 Write property test for user account validation
    - **Property 5: User Account Validation**
    - **Validates: Requirements 2.4**
    - Test that invalid or missing required fields are rejected
  
  - [x] 3.3 Implement username uniqueness enforcement
    - Use DynamoDB GSI to prevent duplicate usernames
    - Return validation error if username already exists
    - _Requirements: 2.5_
  
  - [x] 3.4 Write property test for user ID uniqueness
    - **Property 6: User ID Uniqueness**
    - **Validates: Requirements 2.5**
    - Test that all created user IDs are unique

- [x] 4. Implement input validation and security
  - [x] 4.1 Add request validation middleware
    - Validate and sanitize all incoming request parameters
    - Implement coordinate validation: `-180 <= lon <= 180`, `-90 <= lat <= 90`
    - Add string length limits and enum whitelisting
    - _Requirements: 15.2_
  
  - [x] 4.2 Write property test for input validation
    - **Property 34: Input Validation and Sanitization**
    - **Validates: Requirements 15.2**
    - Test that malformed or malicious inputs are rejected
  
  - [x] 4.3 Implement rate limiting
    - Create token bucket algorithm using DynamoDB with TTL
    - Limit requests to 100/minute per user_id
    - Return 429 response when limit exceeded
    - _Requirements: 15.6_
  
  - [x] 4.4 Write property test for API rate limiting
    - **Property 38: API Rate Limiting**
    - **Validates: Requirements 15.6**
    - Test that >100 requests/minute are throttled with 429 response

- [ ] 5. Checkpoint - Backend authentication and user management complete
  - Ensure all tests pass, ask the user if questions arise.

### Phase 2: Wind Data API

- [x] 6. Implement wind data reporting API
  - [x] 6.1 Create wind report submission Lambda function
    - Implement `POST /wind/reports` endpoint
    - Accept latitude, longitude, direction, speed, timestamp, calibration data
    - Generate UUID for report_id and confirmation code
    - Store in DynamoDB WindReports table with geohash
    - Return confirmation within 2 seconds
    - _Requirements: 4.6, 4.7, 4.8_
  
  - [x] 6.2 Write property test for wind report transmission
    - **Property 10: Wind Report Transmission**
    - **Validates: Requirements 4.6**
    - Test that valid online reports are successfully transmitted
  
  - [x] 6.3 Write property test for wind report storage completeness
    - **Property 11: Wind Report Storage Completeness**
    - **Validates: Requirements 4.7**
    - Test that all required fields are stored and retrievable
  
  - [x] 6.4 Write property test for wind report confirmation timing
    - **Property 12: Wind Report Confirmation Timing**
    - **Validates: Requirements 4.8**
    - Test that confirmation is returned within 2 seconds
  
  - [x] 6.5 Implement wind speed validation
    - Validate wind speed is in range [0, 200] km/h
    - Return validation error for out-of-range values
    - _Requirements: 4.5_
  
  - [x] 6.6 Write property test for wind speed validation
    - **Property 9: Wind Speed Validation**
    - **Validates: Requirements 4.5**
    - Test that values outside [0, 200] are rejected

- [x] 7. Implement wind data retrieval API
  - [x] 7.1 Create wind data query Lambda function
    - Implement `GET /wind/reports?bbox=west,south,east,north&hours=6` endpoint
    - Use geohash-based spatial queries for bounding box filtering
    - Filter reports to last 6 hours from current time
    - Return user-reported wind data with reporter usernames
    - _Requirements: 5.1, 5.2_
  
  - [x] 7.2 Write property test for spatial bounding box filtering
    - **Property 14: Spatial Bounding Box Filtering**
    - **Validates: Requirements 5.1**
    - Test that all returned coordinates are within specified bounds
  
  - [x] 7.3 Write property test for temporal filtering
    - **Property 15: Temporal Wind Data Filtering**
    - **Validates: Requirements 5.2**
    - Test that only reports within [T-6 hours, T] are returned
  
  - [x] 7.4 Integrate external weather API (optional)
    - Add OpenWeatherMap API integration for supplementary wind data
    - Cache external API responses for 5 minutes
    - Return API data as distinct from user reports
    - _Requirements: 5.3, 5.5_

- [ ] 8. Deploy backend Lambda functions with SAM
  - [x] 8.1 Create SAM template for API Lambda functions
    - Define Lambda functions for auth, user management, wind APIs
    - Configure Lambda function URLs for direct HTTP access (no API Gateway)
    - Set environment variables for DynamoDB table names
    - Configure IAM roles with least-privilege permissions
    - _Requirements: 11.1, 11.6_
  
  - [ ] 8.2 Create deployment scripts
    - Write `sam build` and `sam deploy` commands
    - Configure CloudFormation stack parameters
    - Document deployment process
    - _Requirements: 11.3_

- [ ] 9. Checkpoint - Wind data API complete
  - Ensure all tests pass, ask the user if questions arise.

### Phase 3: FIRMS Data Ingestion Pipeline

- [ ] 10. Implement FIRMS data ingestion
  - [ ] 10.1 Create FIRMS data fetching module
    - Implement CSV fetching from NASA FIRMS API
    - Support multiple sources (VIIRS_NOAA21_NRT, VIIRS_NOAA20_NRT)
    - Parse CSV to GeoJSON format
    - Implement deduplication logic
    - _Requirements: 3.1, 3.2_
  
  - [ ] 10.2 Write property test for FIRMS GeoJSON serialization
    - **Property 7: FIRMS GeoJSON Serialization**
    - **Validates: Requirements 3.2**
    - Test that output conforms to RFC 7946 GeoJSON format
  
  - [ ] 10.3 Create FIRMS ingestion Lambda handler
    - Implement scheduled Lambda triggered every 30 minutes
    - Fetch data for configured region (Argentina default)
    - Upload GeoJSON to S3 as `fires/{REGION}/latest.geojson`
    - Create timestamped archive files
    - _Requirements: 3.1, 3.2, 11.4_
  
  - [ ] 10.4 Implement country-based filtering
    - Filter FIRMS data by country configuration bounding box
    - Support Argentina bbox: `[-73.5, -55.0, -53.5, -21.8]`
    - Make region configurable via environment variables
    - _Requirements: 10.4_
  
  - [ ] 10.5 Write property test for country-based fire filtering
    - **Property 23: Country-Based Fire Filtering**
    - **Validates: Requirements 10.4**
    - Test that only fires within country boundaries are returned

- [ ] 11. Configure S3 and CloudFront for FIRMS data
  - [ ] 11.1 Create S3 bucket with CloudFront distribution
    - Configure S3 bucket for FIRMS GeoJSON storage
    - Enable S3 versioning and encryption (AES-256)
    - Create CloudFront distribution with S3 origin
    - Set Cache-Control headers to 5 minutes (max-age=300)
    - _Requirements: 3.3, 11.5, 15.7_
  
  - [ ] 11.2 Configure EventBridge rule for scheduled ingestion
    - Create EventBridge rule triggering every 30 minutes
    - Connect to FIRMS ingestion Lambda function
    - Configure Lambda DLQ for failed executions
    - _Requirements: 11.4_

- [ ] 12. Checkpoint - FIRMS data pipeline complete
  - Ensure all tests pass, ask the user if questions arise.

### Phase 4: Mobile App Foundation

- [x] 13. Set up React Native project structure
  - [x] 13.1 Initialize React Native project with TypeScript
    - Create React Native 0.72+ project with TypeScript template
    - Configure ESLint and Prettier
    - Set up folder structure: `src/components`, `src/services`, `src/screens`, `src/store`
    - Install core dependencies: react-navigation, axios, react-native-maps
    - _Requirements: 9.1, 9.2_
  
  - [x] 13.2 Configure iOS and Android build settings
    - Set minimum iOS version to 13.0
    - Set minimum Android API level to 26
    - Configure app permissions in Info.plist and AndroidManifest.xml
    - _Requirements: 9.3, 9.4_

- [x] 14. Implement authentication module for mobile
  - [x] 14.1 Create authentication service client
    - Implement API client with Axios for authentication endpoints
    - Create `login()` and `logout()` functions
    - Handle token storage in secure keychain using react-native-keychain
    - Implement token expiration checking
    - _Requirements: 1.1, 1.2, 1.5, 1.6, 15.4_
  
  - [x] 14.2 Write property test for session token persistence
    - **Property 4: Session Token Persistence Round-Trip**
    - **Validates: Requirements 1.6**
    - Test that tokens persist correctly across app restarts
  
  - [x] 14.3 Write property test for secure credential storage
    - **Property 36: Secure Credential Storage**
    - **Validates: Requirements 15.4**
    - Test that passwords are never stored in plaintext
  
  - [x] 14.4 Create login screen UI
    - Build login form with username and password inputs
    - Display error messages for invalid credentials
    - Show loading indicator during authentication
    - _Requirements: 1.1, 1.3_
  
  - [x] 14.5 Write property test for HTTPS enforcement
    - **Property 35: HTTPS Protocol Enforcement**
    - **Validates: Requirements 15.3**
    - Test that all API requests use HTTPS protocol

- [ ] 15. Checkpoint - Mobile authentication complete
  - Ensure all tests pass, ask the user if questions arise.

### Phase 5: Map Display and GPS Tracking

- [x] 16. Implement map engine
  - [x] 16.1 Set up map component with react-native-maps
    - Initialize map view with base map layer
    - Configure map to center on Argentina coordinates
    - Implement pan and zoom controls
    - _Requirements: 6.1, 10.5_
  
  - [x] 16.2 Write property test for country-based map centering
    - **Property 24: Country-Based Map Centering**
    - **Validates: Requirements 10.5**
    - Test that map centers on country's defined coordinates
  
  - [x] 16.3 Implement FIRMS fire layer rendering
    - Fetch FIRMS GeoJSON from CloudFront endpoint
    - Parse and display fire detections as map markers
    - Use custom fire icon for markers
    - _Requirements: 3.4, 6.2_
  
  - [x] 16.4 Write property test for map layer rendering
    - **Property 17: Map Layer Rendering**
    - **Validates: Requirements 6.2, 6.3, 6.4**
    - Test that all data layers render as distinct visual layers
  
  - [x] 16.5 Implement fire icon clustering
    - Use supercluster library for clustering >1000 fires
    - Display cluster count indicators
    - Optimize rendering for performance
    - _Requirements: 14.5, 14.6_
  
  - [x] 16.6 Write property test for fire icon clustering
    - **Property 32: Fire Icon Clustering**
    - **Validates: Requirements 14.6**
    - Test that >1000 fires are clustered with count indicators

- [x] 17. Implement layer visibility controls
  - [x] 17.1 Create layer toggle UI components
    - Add toggle switches for each layer (fires, wind-user, wind-api, GPS)
    - Implement independent visibility control per layer
    - Persist layer visibility preferences
    - _Requirements: 6.6_
  
  - [x] 17.2 Write property test for layer visibility independence
    - **Property 18: Layer Visibility Toggle Independence**
    - **Validates: Requirements 6.6**
    - Test that toggling one layer doesn't affect others

- [x] 18. Implement feature tap interactions
  - [x] 18.1 Add tap handlers for fire markers
    - Display fire metadata modal on tap (detection time, confidence, brightness)
    - Parse and format fire properties from GeoJSON
    - _Requirements: 6.7_
  
  - [x] 18.2 Add tap handlers for wind markers
    - Display wind report details modal on tap (reporter, time, speed, direction)
    - Format wind data for user-friendly display
    - _Requirements: 6.8_
  
  - [x] 18.3 Write property test for feature tap interaction
    - **Property 19: Feature Tap Interaction**
    - **Validates: Requirements 6.7, 6.8**
    - Test that tapping features displays associated metadata

- [ ] 19. Implement GPS tracking
  - [x] 19.1 Create GPS tracker service
    - Implement location permissions request flow
    - Start continuous location tracking with 5-second intervals
    - Handle permission denied scenarios
    - _Requirements: 8.1, 8.2_
  
  - [ ] 19.2 Display user location on map
    - Show real-time GPS position as marker on map
    - Update location every 5 seconds
    - Add "center on location" button
    - Display location accuracy indicator
    - _Requirements: 6.5, 8.3, 8.4, 8.5_
  
  - [ ] 19.3 Implement background location tracking (optional)
    - Add toggle for background tracking in settings
    - Configure background location permissions
    - Continue tracking when app is in background
    - _Requirements: 8.6, 8.7, 15.5_
  
  - [ ] 19.4 Write property test for GPS location sharing authorization
    - **Property 37: GPS Location Sharing Authorization**
    - **Validates: Requirements 15.5**
    - Test that location is only shared with explicit authorization

- [ ] 20. Checkpoint - Map and GPS complete
  - Ensure all tests pass, ask the user if questions arise.

### Phase 6: Wind Reporting Functionality

- [ ] 21. Implement sensor access and calibration
  - [ ] 21.1 Create sensor interface abstraction
    - Implement unified sensor interface using react-native-sensors
    - Access accelerometer and magnetometer (compass) sensors
    - Abstract platform-specific differences between iOS and Android
    - _Requirements: 4.1, 9.5_
  
  - [ ] 21.2 Write property test for cross-platform sensor consistency
    - **Property 21: Cross-Platform Sensor Interface Consistency**
    - **Validates: Requirements 9.5**
    - Test that sensor interface is consistent across platforms
  
  - [ ] 21.3 Implement calibration module UI
    - Display step-by-step calibration instructions
    - Show instructions to hold device flat and level
    - Display instructions to orient device toward wind direction
    - Show real-time compass heading in degrees
    - _Requirements: 12.1, 12.2, 12.3, 12.4_
  
  - [ ] 21.4 Implement device tilt detection
    - Calculate tilt angle from accelerometer readings
    - Display warning if tilt exceeds 15 degrees
    - Only allow calibration confirmation when level
    - _Requirements: 12.6_
  
  - [ ] 21.5 Write property test for device tilt warning
    - **Property 27: Device Tilt Warning**
    - **Validates: Requirements 12.6**
    - Test that tilt >15 degrees triggers warning message
  
  - [ ] 21.6 Implement calibration reference recording
    - Record compass heading when user confirms calibration
    - Store calibration reference with timestamp
    - _Requirements: 12.5_
  
  - [ ] 21.7 Write property test for calibration reference recording
    - **Property 26: Calibration Reference Recording**
    - **Validates: Requirements 12.5**
    - Test that reference orientation is recorded correctly

- [ ] 22. Implement wind direction calculation
  - [ ] 22.1 Calculate wind direction from sensors
    - Implement formula: `(compass_heading - reference_heading) mod 360`
    - Apply low-pass filter to smooth sensor readings
    - Display calculated direction in real-time
    - _Requirements: 12.7_
  
  - [ ] 22.2 Write property test for wind direction calculation
    - **Property 28: Wind Direction Calculation Accuracy**
    - **Validates: Requirements 12.7**
    - Test that calculation matches expected formula

- [ ] 23. Implement wind report submission
  - [ ] 23.1 Create wind reporter UI
    - Build wind reporting screen with calibration flow
    - Add input field for wind speed (km/h)
    - Show current GPS location on form
    - Add submit button
    - _Requirements: 4.2, 4.5_
  
  - [ ] 23.2 Implement wind report API client
    - Send wind report to `POST /wind/reports` endpoint
    - Include all required fields (location, direction, speed, timestamp, calibration)
    - Handle online submission with confirmation
    - Display success message with confirmation code
    - _Requirements: 4.6, 4.8_

- [ ] 24. Implement wind data display on map
  - [ ] 24.1 Fetch and display user-reported wind data
    - Request wind data from `GET /wind/reports` for current viewport
    - Refresh wind data every 5 minutes
    - Display as directional arrow markers on map
    - _Requirements: 5.4, 5.5, 6.3_
  
  - [ ] 24.2 Display API-sourced wind data (if available)
    - Fetch weather API wind data from backend
    - Render as distinct layer with different visual markers
    - _Requirements: 5.3, 5.5, 6.4_

- [ ] 25. Checkpoint - Wind reporting complete
  - Ensure all tests pass, ask the user if questions arise.

### Phase 7: Offline Mode and Synchronization

- [ ] 26. Implement offline storage
  - [ ] 26.1 Set up local database with SQLite
    - Install and configure react-native-sqlite-storage
    - Create tables for cached FIRMS data, wind data, and report queue
    - Implement LRU cache management for map tiles
    - _Requirements: 3.6, 5.6, 7.1_
  
  - [ ] 26.2 Implement FIRMS data caching
    - Cache FIRMS GeoJSON to local database on fetch
    - Store timestamp with cached data
    - Retrieve cached data when offline
    - _Requirements: 3.6, 7.2_
  
  - [ ] 26.3 Write property test for FIRMS cache round-trip
    - **Property 8: FIRMS Data Cache Round-Trip**
    - **Validates: Requirements 3.6**
    - Test that cached data equals original after round-trip
  
  - [ ] 26.4 Implement wind data caching
    - Cache retrieved wind reports to local database
    - Store with last update timestamp
    - Display cached data when offline
    - _Requirements: 5.6, 7.3_
  
  - [ ] 26.5 Write property test for wind data cache round-trip
    - **Property 16: Wind Data Cache Round-Trip**
    - **Validates: Requirements 5.6**
    - Test that cached wind data equals original

- [ ] 27. Implement offline queue management
  - [ ] 27.1 Create offline report queue
    - Queue wind reports to local database when offline
    - Store reports with retry count and timestamps
    - Display queued reports status in UI
    - _Requirements: 4.9, 7.5_
  
  - [ ] 27.2 Write property test for offline queuing
    - **Property 13: Offline Wind Report Queuing**
    - **Validates: Requirements 4.9, 7.5**
    - Test that offline reports are queued correctly
  
  - [ ] 27.3 Implement connectivity detection
    - Use @react-native-community/netinfo for connectivity monitoring
    - Detect connectivity changes within 5 seconds
    - Display network status indicator in UI
    - _Requirements: 7.7, 13.1_

- [ ] 28. Implement data synchronization
  - [ ] 28.1 Create sync service
    - Retrieve queued reports from local database on connectivity restore
    - Transmit reports in chronological order (oldest first)
    - Implement exponential backoff retry logic (1s, 2s, 4s, 8s, 16s)
    - Limit retries to 3 attempts per report
    - _Requirements: 7.6, 13.2, 13.3, 13.5, 13.6_
  
  - [ ] 28.2 Write property test for sync timing
    - **Property 20: Offline Queue Synchronization Timing**
    - **Validates: Requirements 7.6**
    - Test that sync completes within 10 seconds of connectivity restore
  
  - [ ] 28.3 Write property test for chronological ordering
    - **Property 29: Sync Queue Chronological Ordering**
    - **Validates: Requirements 13.3**
    - Test that reports are transmitted oldest-first
  
  - [ ] 28.4 Implement queue cleanup after successful sync
    - Remove successfully transmitted reports from queue
    - Keep failed reports for retry
    - Display sync status in UI (pending, syncing, complete)
    - _Requirements: 13.4, 13.7_
  
  - [ ] 28.5 Write property test for successful transmission removal
    - **Property 30: Successful Transmission Queue Removal**
    - **Validates: Requirements 13.4**
    - Test that successful reports are removed from queue
  
  - [ ] 28.6 Write property test for retry limit
    - **Property 31: Sync Retry Limit**
    - **Validates: Requirements 13.6**
    - Test that retry attempts are limited to 3 per report

- [ ] 29. Implement offline map tile caching
  - [ ] 29.1 Create map tile cache system
    - Cache base map tiles to local storage
    - Implement LRU eviction with 500 MB limit
    - Load cached tiles when offline
    - Allow user to pre-download regions
    - _Requirements: 7.1, 7.4_

- [ ] 30. Checkpoint - Offline mode complete
  - Ensure all tests pass, ask the user if questions arise.

### Phase 8: Region Configuration and Incident Region

- [ ] 31. Implement region configuration system
  - [ ] 31.1 Create region configuration module
    - Create JSON config file with AWS region parameters
    - Define Argentina AWS region as default (ARG)
    - Include region identifier, timezone, language, units for each region
    - _Requirements: 10.1, 10.2_
  
  - [ ] 31.2 Implement region parameter loading
    - Load region configuration on app initialization
    - Support dynamic region switching
    - Apply region-specific settings (timezone, units, etc.)
    - _Requirements: 10.3_
  
  - [ ] 31.3 Write property test for region parameter loading
    - **Property 22: Region Configuration Parameter Loading**
    - **Validates: Requirements 10.3**
    - Test that correct parameters load for each region code
  
  - [ ] 31.4 Implement unit conversion based on region
    - Display temperature in celsius or fahrenheit based on region config
    - Display wind speed in km/h, mph, or m/s based on region config
    - _Requirements: 10.5_
  
  - [ ] 31.5 Write property test for region-based unit display
    - **Property 25: Region-Based Unit Display**
    - **Validates: Requirements 10.5**
    - Test that units match region preferences

- [ ] 32. Implement incident region manager
  - [ ] 32.1 Create incident region manager module
    - Capture GPS location at login as incident region center
    - Calculate 50km radius boundary from center point
    - Store incident region in app state
    - _Requirements: 11.1, 11.2_
  
  - [ ] 32.2 Implement FIRMS data filtering for incident region
    - Filter FIRMS fire data to only include fires within 50km radius
    - Apply spatial filtering using haversine distance calculation
    - _Requirements: 11.3_
  
  - [ ] 32.3 Write property test for incident region fire filtering
    - **Property 39: Incident Region Fire Filtering**
    - **Validates: Requirements 11.3**
    - Test that only fires within 50km radius are displayed
  
  - [ ] 32.4 Implement incident region map centering
    - Center map on incident region center point at login
    - Display visual boundary circle on map (50km radius)
    - _Requirements: 11.4, 11.6_
  
  - [ ] 32.5 Implement wind data filtering for incident region
    - Filter wind reports to only include data within 50km radius
    - Apply same spatial filtering as FIRMS data
    - _Requirements: 11.5_
  
  - [ ] 32.6 Write property test for incident region wind filtering
    - **Property 40: Incident Region Wind Filtering**
    - **Validates: Requirements 11.5**
    - Test that only wind reports within 50km radius are returned
  
  - [ ] 32.7 Implement incident region update flow
    - Detect when user moves beyond incident region boundary
    - Prompt user to update incident region center
    - Recalculate boundary and re-filter data
    - _Requirements: 11.7_

- [ ] 33. Checkpoint - Region configuration and incident region complete
  - Ensure all tests pass, ask the user if questions arise.

### Phases 9-12: movidas a Fase 2

Las tareas 34-52 (track logging, fotos, navegacion y biblioteca de tracks) estan en `.kiro/specs/fire-monitoring-app-fase2/tasks.md`.

### Phase 13: Performance Optimization and Polish

- [ ] 53. Optimize map performance
  - [ ] 53.1 Implement virtual rendering for map features
    - Render only features in viewport plus buffer zone
    - Implement throttling for pan/zoom events (100ms debounce)
    - Use native drivers for animations
    - Lazy load fire metadata on tap
    - _Requirements: 14.1, 14.2, 14.3_
  
  - [ ] 53.2 Optimize network requests
    - Enable gzip/brotli compression on API responses
    - Implement request batching for wind reports where possible
    - Prefetch data when connectivity is detected
    - _Requirements: 14.4_

- [ ] 54. Implement error handling and user feedback
  - [ ] 54.1 Add comprehensive error handling
    - Handle network errors with retry logic and user-friendly messages
    - Handle sensor errors with fallback to manual input
    - Handle storage errors with cleanup suggestions
    - Catch and log all errors to Firebase Crashlytics
    - _Requirements: 1.3, 1.5_
  
  - [ ] 54.2 Add loading states and progress indicators
    - Show loading spinners for API calls
    - Display progress for large data downloads
    - Add skeleton screens for map loading
    - Show sync progress for queued reports

- [ ] 55. Final integration testing
  - [ ] 55.1 Run end-to-end integration tests
    - Test complete flow: login → map load → GPS → wind report → sync
    - Test offline mode: cache → queue → sync on reconnect
    - Test map interactions: pan, zoom, layer toggle, feature tap
    - Test cross-platform consistency between iOS and Android
    - Test track logging: start → record → stop → upload → display
    - Test photo capture: capture → compress → queue → upload → display
    - Test incident region filtering and boundary display
    - Test track navigation: import → display → navigate → deviation alerts
    - Test track library: browse → filter → download → favorite → rate

- [ ] 56. Final checkpoint - Application complete
  - Ensure all tests pass, verify all requirements are implemented, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional property-based tests that can be skipped for faster MVP delivery
- Each task references specific requirements for traceability
- Property tests should use >100 random test cases with appropriate input generators
- Checkpoints ensure incremental validation and provide natural breaking points
- Backend tasks (Phase 1-3) should be completed before mobile app implementation begins
- The implementation follows a vertical slice approach: complete backend + frontend for each feature before moving to the next
- All API communication must use HTTPS (enforced by mobile app and CloudFront)
- Background GPS tracking is optional and requires explicit user consent
- Track logging uses GPX format for Wikiloc compatibility and stores files in S3 by user profile
- Photo capture uses JPEG format with automatic compression and thumbnail generation, stored in S3 with year/month path structure
- Background upload and offline queuing ensure photos are never lost when connectivity is unavailable
- Incident region filtering (50km radius) is applied to both FIRMS fire data and wind reports at login
- Track navigation provides real-time guidance with deviation alerts (>50m), distance/ETA calculation, and waypoint proximity notifications
- Track library enables sharing verified safe routes with filtering by region, difficulty, and verification status
- Downloaded tracks are cached locally for offline navigation with full GPX support including elevation profiles
- Track ratings and favorites are queued when offline and synchronized when connectivity is restored

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "13.1"] },
    { "id": 1, "tasks": ["2.1", "13.2"] },
    { "id": 2, "tasks": ["2.2", "2.3", "14.1"] },
    { "id": 3, "tasks": ["2.4", "2.5", "14.2", "14.3"] },
    { "id": 4, "tasks": ["2.6", "3.1", "14.4"] },
    { "id": 5, "tasks": ["3.2", "3.3", "14.5"] },
    { "id": 6, "tasks": ["3.4", "4.1", "16.1"] },
    { "id": 7, "tasks": ["4.2", "4.3", "16.2", "16.3"] },
    { "id": 8, "tasks": ["4.4", "6.1", "16.4", "16.5"] },
    { "id": 9, "tasks": ["6.2", "6.3", "6.4", "6.5", "16.6", "17.1"] },
    { "id": 10, "tasks": ["6.6", "7.1", "17.2"] },
    { "id": 11, "tasks": ["7.2", "7.3", "7.4", "18.1", "18.2"] },
    { "id": 12, "tasks": ["8.1", "18.3", "19.1"] },
    { "id": 13, "tasks": ["8.2", "10.1", "19.2"] },
    { "id": 14, "tasks": ["10.2", "10.3", "19.3", "19.4"] },
    { "id": 15, "tasks": ["10.4", "10.5", "11.1"] },
    { "id": 16, "tasks": ["11.2"] },
    { "id": 17, "tasks": ["5"] },
    { "id": 18, "tasks": ["12"] },
    { "id": 19, "tasks": ["21.1", "21.2"] },
    { "id": 20, "tasks": ["21.3", "21.4"] },
    { "id": 21, "tasks": ["21.5", "21.6", "21.7"] },
    { "id": 22, "tasks": ["22.1", "22.2"] },
    { "id": 23, "tasks": ["23.1", "23.2"] },
    { "id": 24, "tasks": ["24.1", "24.2"] },
    { "id": 25, "tasks": ["15"] },
    { "id": 26, "tasks": ["20"] },
    { "id": 27, "tasks": ["26.1", "26.2"] },
    { "id": 28, "tasks": ["26.3", "26.4", "26.5"] },
    { "id": 29, "tasks": ["27.1", "27.2", "27.3"] },
    { "id": 30, "tasks": ["28.1", "28.2", "28.3"] },
    { "id": 31, "tasks": ["28.4", "28.5", "28.6"] },
    { "id": 32, "tasks": ["29.1"] },
    { "id": 33, "tasks": ["9"] },
    { "id": 34, "tasks": ["25"] },
    { "id": 35, "tasks": ["30"] },
    { "id": 36, "tasks": ["31.1", "31.2", "32.1"] },
    { "id": 37, "tasks": ["31.3", "31.4", "32.2"] },
    { "id": 38, "tasks": ["31.5", "32.3", "32.4"] },
    { "id": 39, "tasks": ["32.5", "32.6", "32.7"] },
    { "id": 40, "tasks": ["33"] },
    { "id": 41, "tasks": ["34.1", "34.2", "35.1"] },
    { "id": 42, "tasks": ["34.3", "34.4", "35.2"] },
    { "id": 43, "tasks": ["34.5", "35.3", "35.4"] },
    { "id": 44, "tasks": ["35.5", "36.1", "36.2"] },
    { "id": 45, "tasks": ["36.3", "36.4", "36.5"] },
    { "id": 46, "tasks": ["37"] },
    { "id": 47, "tasks": ["38.1", "38.2"] },
    { "id": 48, "tasks": ["38.3", "38.4", "38.5"] },
    { "id": 49, "tasks": ["38.6", "38.7", "39.1"] },
    { "id": 50, "tasks": ["39.2", "39.3", "39.4"] },
    { "id": 51, "tasks": ["39.5", "39.6", "39.7", "39.8"] },
    { "id": 52, "tasks": ["40.1", "40.2", "40.3"] },
    { "id": 53, "tasks": ["40.4", "40.5", "40.6"] },
    { "id": 54, "tasks": ["40.7", "41.1", "41.2"] },
    { "id": 55, "tasks": ["41.3", "41.4", "41.5", "41.6"] },
    { "id": 56, "tasks": ["42"] },
    { "id": 57, "tasks": ["47.1", "47.2"] },
    { "id": 58, "tasks": ["47.3", "47.4", "47.5"] },
    { "id": 59, "tasks": ["47.6", "47.7", "47.8"] },
    { "id": 60, "tasks": ["47.9", "47.10", "47.11", "47.12"] },
    { "id": 61, "tasks": ["48.1", "48.2", "49.1", "49.2"] },
    { "id": 62, "tasks": ["48.3", "48.4", "48.5", "49.3"] },
    { "id": 63, "tasks": ["48.6", "48.7", "48.8", "49.4", "49.5"] },
    { "id": 64, "tasks": ["49.6", "49.7", "49.8"] },
    { "id": 65, "tasks": ["49.9", "49.10", "50.1", "50.2"] },
    { "id": 66, "tasks": ["50.3", "50.4", "50.5"] },
    { "id": 67, "tasks": ["50.6", "50.7", "50.8"] },
    { "id": 68, "tasks": ["50.9", "50.10", "50.11"] },
    { "id": 69, "tasks": ["51.1", "51.2", "51.3"] },
    { "id": 70, "tasks": ["51.4", "51.5", "51.6"] },
    { "id": 71, "tasks": ["52"] },
    { "id": 72, "tasks": ["53.1", "53.2"] },
    { "id": 73, "tasks": ["54.1", "54.2"] },
    { "id": 74, "tasks": ["55.1"] },
    { "id": 75, "tasks": ["56"] }
  ]
}
```
