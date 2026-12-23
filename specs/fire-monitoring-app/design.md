> **AVISO:** esta especificacion v1 fue reemplazada por [`../fire-monitoring-app-v2`](../fire-monitoring-app-v2/) para la POC y se conserva solo como historial.

# Design Document: Fire Monitoring Application


> **Fase 2.** Los componentes de track logging, fotos, navegacion y biblioteca de tracks de este documento (Track_Logger, Photo_Manager, Track_Navigator, Track_Library y sus tablas Tracks, Photos, TrackFavorites, TrackRatings) quedan fuera de la POC. Ver `../fire-monitoring-app-fase2/`.

## Overview

La aplicación Fire Monitoring es un sistema distribuido de monitoreo de incendios forestales que proporciona a los brigadistas acceso en tiempo real a datos satelitales de detección de fuegos, capacidad de reportar condiciones de viento utilizando sensores del dispositivo, funcionalidad completa offline para operar en áreas remotas sin conectividad, focalización de datos por región de incidente (50km desde punto de login), y registro de rutas GPS en formato GPX compatible con Wikiloc. El sistema se compone de una aplicación móvil cross-platform (React Native), un backend serverless en AWS Lambda con Python desplegable en múltiples regiones AWS, y un pipeline automatizado de ingesta de datos NASA FIRMS.

## Architecture

La aplicación Fire Monitoring es un sistema distribuido que consta de tres componentes principales:

1. **Mobile Application (React Native)**: Aplicación cross-platform para iOS y Android que proporciona la interfaz de usuario, gestión de mapas, tracking GPS, y funcionalidad offline.

2. **Backend API (AWS Lambda + Python)**: API serverless que maneja autenticación, gestión de usuarios, almacenamiento de reportes de viento, y consultas de datos.

3. **Data Ingestion Pipeline (AWS Lambda)**: Sistema automatizado que ingiere datos de detección de incendios desde NASA FIRMS cada 30 minutos y los distribuye vía S3 + CloudFront.

### Architectural Principles

- **Offline-First**: La aplicación debe funcionar sin conexión, sincronizando datos cuando la conectividad se restaura
- **Separation of Concerns**: Backend maneja lógica de negocio y persistencia; frontend maneja UI y caché local
- **Serverless Architecture**: Uso de AWS Lambda para escalabilidad automática y reducción de costos operativos
- **Content Delivery**: Distribución de datos estáticos FIRMS mediante CloudFront para baja latencia global
- **Security by Default**: Autenticación obligatoria, encriptación en tránsito y en reposo, rate limiting
- **Region-Aware Deployment**: Parametrización por región AWS para despliegue internacional/regional
- **Incident-Focused Data**: Focalización automática de datos en región de 50km desde ubicación del brigadista
- **Audit Trail**: Registro GPX de rutas para auditabilidad y seguimiento de operaciones

## System Architecture Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                    Mobile Application                        │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │   Map UI     │  │ Wind Reporter│  │  GPS Tracker │      │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘      │
│         │                  │                  │              │
│  ┌──────▼──────────────────▼──────────────────▼────────┐   │
│  │              App State Management                    │   │
│  └──────┬───────────────────────────────────┬───────────┘   │
│         │                                    │               │
│  ┌──────▼─────────────┐            ┌────────▼──────────┐   │
│  │  Offline Store     │            │  Network Client   │   │
│  │  (SQLite/Realm)    │            │  (HTTPS)          │   │
│  └────────────────────┘            └───────┬───────────┘   │
└────────────────────────────────────────────┼───────────────┘
                                             │
                 ┌───────────────────────────┼───────────────────────┐
                 │                           │                       │
        ┌────────▼────────┐         ┌────────▼────────┐   ┌─────────▼──────┐
        │  CloudFront CDN │         │  Lambda API     │   │ Lambda Ingest  │
        │  (FIRMS Data)   │         │  (Auth, Wind)   │   │ (FIRMS Sync)   │
        └────────┬────────┘         └────────┬────────┘   └─────────┬──────┘
                 │                           │                       │
        ┌────────▼────────┐         ┌────────▼────────┐   ┌─────────▼──────┐
        │   S3 Bucket     │         │   DynamoDB      │   │   S3 Bucket    │
        │  (GeoJSON)      │         │  (Users, Wind)  │   │  (Raw FIRMS)   │
        └─────────────────┘         └─────────────────┘   └────────────────┘
```

## Components and Interfaces

### 1. Mobile Application Components

#### 1.1 Authentication Module

**Responsibilities:**
- Gestionar login/logout de usuarios
- Almacenar y gestionar tokens de sesión
- Renovar tokens expirados
- Persistir credenciales de forma segura

**Interfaces:**

```typescript
interface AuthService {
  login(username: string, password: string): Promise<AuthToken>;
  logout(): Promise<void>;
  refreshToken(token: AuthToken): Promise<AuthToken>;
  isAuthenticated(): boolean;
  getStoredToken(): AuthToken | null;
}

interface AuthToken {
  token: string;
  expiresAt: number;
  userId: string;
}
```

**Implementation Notes:**
- Usar `react-native-keychain` para almacenamiento seguro de tokens
- Implementar retry logic con exponential backoff para operaciones de red
- Validar formato de token antes de almacenar

#### 1.2 Map Engine

**Responsibilities:**
- Renderizar mapa base con soporte offline
- Mostrar capas de datos: FIRMS fires, wind reports, GPS location
- Gestionar interacciones del usuario (pan, zoom, tap)
- Clustering de iconos de fuego cuando exceden 1000 elementos
- Caché de tiles de mapa

**Interfaces:**

```typescript
interface MapEngine {
  initialize(config: MapConfig): Promise<void>;
  addLayer(layer: MapLayer): void;
  removeLayer(layerId: string): void;
  toggleLayerVisibility(layerId: string, visible: boolean): void;
  centerOnLocation(lat: number, lon: number, zoom?: number): void;
  getBounds(): BoundingBox;
  onFeatureTap(callback: (feature: GeoJSONFeature) => void): void;
}

interface MapLayer {
  id: string;
  type: 'fire' | 'wind-user' | 'wind-api' | 'gps';
  data: GeoJSON.FeatureCollection;
  visible: boolean;
  style: LayerStyle;
}

interface BoundingBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

interface LayerStyle {
  iconUrl?: string;
  iconSize?: [number, number];
  color?: string;
  opacity?: number;
}
```

**Implementation Notes:**
- Usar `react-native-maps` o Mapbox SDK
- Implementar tile caching con `react-native-fs`
- Clustering con supercluster library
- Limitar renderizado a viewport visible + buffer zone

#### 1.3 Wind Reporter Module

**Responsibilities:**
- Acceder sensores del dispositivo (accelerómetro, compass)
- Guiar calibración de sensores
- Capturar datos de dirección y velocidad del viento
- Enviar reportes al backend
- Gestionar cola offline de reportes pendientes

**Interfaces:**

```typescript
interface WindReporter {
  startCalibration(): Promise<CalibrationSession>;
  submitReport(report: WindReport): Promise<SubmissionResult>;
  getQueuedReports(): WindReport[];
  syncQueuedReports(): Promise<SyncResult>;
}

interface CalibrationSession {
  displayInstructions(): void;
  getCurrentHeading(): number;
  getTiltAngle(): number;
  confirmCalibration(): CalibrationReference;
}

interface CalibrationReference {
  referenceHeading: number;
  timestamp: number;
}

interface WindReport {
  id: string;
  latitude: number;
  longitude: number;
  direction: number; // degrees 0-360
  speed: number; // km/h
  timestamp: number;
  userId: string;
  calibration: CalibrationReference;
}

interface SubmissionResult {
  success: boolean;
  confirmationCode?: string;
  error?: string;
}

interface SyncResult {
  synced: number;
  failed: number;
  errors: Array<{reportId: string; error: string}>;
}
```

**Implementation Notes:**
- Usar `react-native-sensors` para accelerómetro y magnetómetro
- Aplicar filtro low-pass para suavizar lecturas de sensores
- Calcular dirección del viento como: `(compassHeading - calibrationReference) % 360`
- Validar tilt angle < 15° antes de aceptar calibración

#### 1.4 GPS Tracker

**Responsibilities:**
- Gestionar permisos de ubicación
- Tracking continuo de posición del usuario
- Actualizar posición en mapa en tiempo real
- Funcionar en background mode (opcional)

**Interfaces:**

```typescript
interface GPSTracker {
  requestPermissions(): Promise<PermissionStatus>;
  startTracking(options?: TrackingOptions): void;
  stopTracking(): void;
  getCurrentLocation(): Promise<Location>;
  onLocationUpdate(callback: (location: Location) => void): void;
}

interface Location {
  latitude: number;
  longitude: number;
  accuracy: number; // meters
  altitude?: number;
  timestamp: number;
}

interface TrackingOptions {
  updateInterval: number; // milliseconds
  backgroundTracking: boolean;
  distanceFilter: number; // meters
}

enum PermissionStatus {
  GRANTED = 'granted',
  DENIED = 'denied',
  RESTRICTED = 'restricted',
  NOT_DETERMINED = 'not_determined'
}
```

**Implementation Notes:**
- Usar `react-native-geolocation-service`
- Implementar background tracking con `react-native-background-geolocation`
- Batching de actualizaciones de ubicación para reducir consumo de batería
- Mostrar indicador de precisión GPS basado en `accuracy` field

#### 1.5 Offline Store

**Responsibilities:**
- Caché local de datos FIRMS
- Caché de wind reports
- Cola de reportes pendientes de sincronización
- Gestión de tiles de mapa offline
- Detección de conectividad

**Interfaces:**

```typescript
interface OfflineStore {
  // FIRMS data caching
  cacheFIRMSData(data: GeoJSON.FeatureCollection): Promise<void>;
  getCachedFIRMSData(): Promise<CachedData<GeoJSON.FeatureCollection>>;
  
  // Wind data caching
  cacheWindData(data: WindReport[]): Promise<void>;
  getCachedWindData(): Promise<CachedData<WindReport[]>>;
  
  // Queue management
  queueWindReport(report: WindReport): Promise<void>;
  getQueuedReports(): Promise<WindReport[]>;
  removeFromQueue(reportId: string): Promise<void>;
  
  // Map tiles
  cacheMapTile(tileUrl: string, data: Blob): Promise<void>;
  getCachedMapTile(tileUrl: string): Promise<Blob | null>;
  
  // Connectivity
  isOnline(): boolean;
  onConnectivityChange(callback: (online: boolean) => void): void;
}

interface CachedData<T> {
  data: T;
  timestamp: number;
  lastUpdate: string; // ISO 8601
}
```

**Implementation Notes:**
- Usar SQLite con `react-native-sqlite-storage` o Realm
- Implementar LRU cache para tiles de mapa con límite de 500 MB
- Usar `@react-native-community/netinfo` para detectar conectividad
- Timestamp en UTC para evitar problemas de timezone

#### 1.6 Region Configuration Module

**Responsibilities:**
- Cargar configuración específica por región AWS
- Proporcionar parámetros regionales (AWS region, timezone, unidades)
- Soportar cambio dinámico de región
- Mapear regiones AWS a áreas geográficas

**Interfaces:**

```typescript
interface RegionConfig {
  loadRegion(regionCode: string): Promise<RegionParameters>;
  getCurrentRegion(): RegionParameters;
  getAvailableRegions(): string[];
}

interface RegionParameters {
  code: string;  // e.g., 'ARG', 'BRA', 'CHL'
  name: string;
  awsRegion: string;  // e.g., 'sa-east-1', 'us-west-2'
  bounds: BoundingBox;
  timezone: string;
  units: {
    temperature: 'celsius' | 'fahrenheit';
    windSpeed: 'kmh' | 'mph' | 'ms';
    distance: 'km' | 'miles';
  };
  language: string;
  firmsSource: string; // VIIRS_NOAA21_NRT, etc.
}
```

**Implementation Notes:**
- Configuración almacenada en JSON embebido en la app
- Default: Argentina (ARG) → AWS region sa-east-1
- Bbox para Argentina: `[-73.5, -55.0, -53.5, -21.8]`
- Backend API endpoint URL se construye basándose en awsRegion

#### 1.7 Incident Region Manager

**Responsibilities:**
- Capturar ubicación del brigadista al login
- Definir región de incidente (radio de 50km)
- Filtrar datos de fuegos y viento por región de incidente
- Gestionar actualización de región cuando el usuario se mueve
- Renderizar indicador visual de límite de región en mapa

**Interfaces:**

```typescript
interface IncidentRegionManager {
  initializeFromLogin(location: Location): Promise<IncidentRegion>;
  getCurrentIncidentRegion(): IncidentRegion | null;
  isWithinIncidentRegion(location: Location): boolean;
  promptRegionUpdate(currentLocation: Location): Promise<boolean>;
  getBoundingBoxForRegion(): BoundingBox;
}

interface IncidentRegion {
  centerPoint: {
    latitude: number;
    longitude: number;
  };
  radiusKm: number;  // Always 50
  establishedAt: number;  // Unix timestamp
  establishedBy: string;  // user_id
}
```

**Implementation Notes:**
- Radio fijo de 50km desde punto de login
- Usar fórmula Haversine para calcular distancias
- Convertir círculo a bounding box para queries eficientes: 
  - `lat_offset = 50km / 111km ≈ 0.45°`
  - `lon_offset = 50km / (111km * cos(lat)) ≈ variable por latitud`
- Prompt de actualización cuando usuario se mueve >5km fuera del límite
- Guardar en local storage para persistir entre sesiones

#### 1.8 Track Logger

**Responsibilities:**
- Registrar coordenadas GPS a intervalos regulares durante tracking activo
- Generar archivos GPX (GPS Exchange Format) compatibles con Wikiloc
- Gestionar sesiones de tracking (iniciar, pausar, detener)
- Subir archivos GPX a S3 cuando sesión finaliza
- Almacenar tracks localmente cuando offline
- Sincronizar tracks pendientes cuando conectividad se restaura

**Interfaces:**

```typescript
interface TrackLogger {
  startTrackingSession(metadata?: TrackMetadata): Promise<TrackSession>;
  pauseTrackingSession(): void;
  resumeTrackingSession(): void;
  stopTrackingSession(): Promise<GPXFile>;
  getCurrentSession(): TrackSession | null;
  uploadTrack(gpxFile: GPXFile): Promise<UploadResult>;
  getLocalTracks(): Promise<GPXFile[]>;
  syncPendingTracks(): Promise<SyncResult>;
}

interface TrackSession {
  sessionId: string;  // UUID
  userId: string;
  startTime: number;  // Unix timestamp
  status: 'active' | 'paused' | 'stopped';
  points: TrackPoint[];
  metadata: TrackMetadata;
}

interface TrackPoint {
  latitude: number;
  longitude: number;
  elevation?: number;  // meters
  timestamp: number;  // Unix timestamp
  accuracy?: number;  // meters
}

interface TrackMetadata {
  name?: string;
  description?: string;
  activityType?: string;  // e.g., 'firefighting', 'patrol'
}

interface GPXFile {
  sessionId: string;
  userId: string;
  filename: string;  // e.g., 'track_20240115_143000.gpx'
  content: string;  // XML content
  startTime: number;
  endTime: number;
  pointCount: number;
  uploaded: boolean;
  s3Path?: string;  // Set after upload
}

interface UploadResult {
  success: boolean;
  s3Path?: string;
  error?: string;
}
```

**Implementation Notes:**
- Intervalo de captura: cada 30 segundos o cuando distancia > 10 metros
- Formato GPX 1.1 estándar (compatible con Wikiloc, Garmin, etc.)
- Estructura GPX:
  ```xml
  <?xml version="1.0" encoding="UTF-8"?>
  <gpx version="1.1" creator="FireAware">
    <metadata>
      <name>Track 2024-01-15</name>
      <time>2024-01-15T14:30:00Z</time>
    </metadata>
    <trk>
      <name>Brigade Patrol</name>
      <trkseg>
        <trkpt lat="-34.123" lon="-65.456">
          <ele>850.5</ele>
          <time>2024-01-15T14:30:00Z</time>
        </trkpt>
        <!-- More points... -->
      </trkseg>
    </trk>
  </gpx>
  ```
- S3 path structure: `tracks/{user_id}/{year}/{month}/{filename}.gpx`
- Almacenamiento local en SQLite con contenido GPX comprimido
- Usar react-native-background-geolocation para tracking continuo
- Incluir elevation cuando disponible del GPS device

#### 1.9 Photo Manager

**Responsibilities:**
- Gestionar permisos de cámara del dispositivo
- Capturar fotos mediante cámara del dispositivo
- Comprimir imágenes a formato JPEG preservando metadata EXIF
- Capturar metadata GPS (coordenadas) y timestamp automáticamente
- Permitir entrada de descripción textual opcional por foto
- Subir fotos a S3 en background cuando hay conectividad
- Gestionar cola offline de fotos pendientes de upload
- Sincronizar fotos en orden cronológico cuando conectividad se restaura

#### 1.10 Track Navigator

**Responsibilities:**
- Importar archivos GPX desde almacenamiento del dispositivo
- Proporcionar navegación turn-by-turn siguiendo track importado
- Detectar desviación del usuario respecto al track planificado
- Calcular y mostrar ETA (Estimated Time of Arrival) basado en velocidad promedio
- Emitir alertas de audio y vibración para indicaciones de navegación
- Detectar proximidad a waypoints importantes en el track
- Funcionar completamente offline con tracks cacheados

**Interfaces:**

```typescript
interface TrackNavigator {
  importGPX(filePath: string): Promise<ImportedTrack>;
  startNavigation(trackId: string): Promise<NavigationSession>;
  pauseNavigation(): void;
  resumeNavigation(): void;
  stopNavigation(): void;
  getCurrentNavigationState(): NavigationState | null;
  onDeviationAlert(callback: (alert: DeviationAlert) => void): void;
  onWaypointProximity(callback: (alert: WaypointAlert) => void): void;
}

interface ImportedTrack {
  trackId: string;
  name: string;
  description: string;
  points: TrackPoint[];
  waypoints: Waypoint[];
  totalDistanceKm: number;
  bounds: BoundingBox;
  source: string;  // 'imported' | 'library'
  importedAt: number;
}

interface Waypoint {
  name: string;
  latitude: number;
  longitude: number;
  elevation?: number;
  description?: string;
}

interface NavigationSession {
  sessionId: string;
  trackId: string;
  startTime: number;
  currentSegmentIndex: number;
  status: 'active' | 'paused' | 'completed';
}

interface NavigationState {
  currentLocation: Location;
  nearestPointOnTrack: TrackPoint;
  distanceFromTrack: number;  // meters
  distanceToNextTurn: number;  // meters
  distanceRemaining: number;   // meters
  estimatedTimeArrival: number;  // Unix timestamp
  averageSpeedKmh: number;
  nextTurnInstruction?: string;  // e.g., "Turn right in 50 meters"
}

interface DeviationAlert {
  deviationDistanceMeters: number;
  timestamp: number;
  severity: 'warning' | 'critical';  // warning: >20m, critical: >50m
}

interface WaypointAlert {
  waypoint: Waypoint;
  distanceMeters: number;
  timestamp: number;
}
```

**Implementation Notes:**
- Usar `react-native-fs` para acceso a sistema de archivos del dispositivo
- Parsing GPX con `xml2js` o `fast-xml-parser`
- Calcular desviación del track usando perpendicular distance from point to line segment:
  ```
  Para cada par de puntos consecutivos en el track (P1, P2):
  1. Calcular vector del segmento: V = P2 - P1
  2. Calcular vector desde P1 a ubicación actual: W = currentLocation - P1
  3. Proyección: c = dot(W, V) / dot(V, V)
  4. Si 0 <= c <= 1, punto más cercano está en el segmento
  5. Distancia perpendicular usando fórmula Haversine
  ```
- ETA calculation: `ETA = currentTime + (remainingDistance / averageSpeed)`
  - Average speed calculado sobre últimos 5 minutos de tracking
  - Si velocidad < 0.5 km/h, asumir usuario detenido (no actualizar ETA)
- Audio alerts con `react-native-sound`:
  - "Turn ahead in 100 meters"
  - "Turn now"
  - "You are off track"
  - "Waypoint reached"
- Vibration patterns con React Native `Vibration` API:
  - Turn ahead: patrón corto [200ms]
  - Turn now: patrón doble [200ms, 100ms, 200ms]
  - Off track: patrón continuo [500ms, 200ms, 500ms]
- Proximity threshold para waypoints: 20 metros
- Deviation thresholds:
  - Warning: >20m desde track
  - Critical: >50m desde track (repetir alerta cada 30 segundos)
- Almacenamiento local en SQLite: ImportedTracks table con contenido GPX
- Offline support: todos los tracks importados disponibles sin conectividad

#### 1.11 Track Library Client

**Responsibilities:**
- Navegar catálogo de tracks públicos disponibles
- Filtrar tracks por región geográfica
- Descargar tracks para uso offline
- Gestionar lista de tracks favoritos del usuario
- Permitir rating de tracks usados
- Mostrar badges de verificación para tracks oficiales

**Interfaces:**

```typescript
interface TrackLibraryClient {
  searchPublicTracks(filter: TrackFilter): Promise<PublicTrack[]>;
  downloadTrack(trackId: string): Promise<ImportedTrack>;
  getFavoriteTracks(): Promise<PublicTrack[]>;
  addToFavorites(trackId: string): Promise<void>;
  removeFromFavorites(trackId: string): Promise<void>;
  rateTrack(trackId: string, rating: number): Promise<void>;
  getTrackRatings(trackId: string): Promise<TrackRating[]>;
}

interface TrackLibraryClient {
  searchPublicTracks(filter: TrackFilter): Promise<PublicTrack[]>;
  downloadTrack(trackId: string): Promise<ImportedTrack>;
  getFavoriteTracks(): Promise<PublicTrack[]>;
  addToFavorites(trackId: string): Promise<void>;
  removeFromFavorites(trackId: string): Promise<void>;
  rateTrack(trackId: string, rating: number): Promise<void>;
  getTrackRatings(trackId: string): Promise<TrackRating[]>;
}

interface PublicTrack {
  trackId: string;
  userId: string;
  username: string;
  name: string;
  description: string;
  visibility: 'public' | 'private';
  verified: boolean;  // Official/verified tracks
  activityType: string;
  startTime: number;
  pointCount: number;
  distanceKm: number;
  bounds: BoundingBox;
  difficultyRating?: number;  // 1-5
  avgRating?: number;  // 0-5
  ratingCount: number;
  favoriteCount: number;
  downloadUrl: string;
  thumbnailUrl?: string;  // Map snapshot
}

interface TrackFilter {
  region?: {
    latitude: number;
    longitude: number;
    radiusKm: number;
  };
  activityType?: string;
  verified?: boolean;
  minRating?: number;
  limit: number;
  offset: number;
}

interface TrackMetadata {
  trackId: string;
  name: string;
  distanceKm: number;
  verified: boolean;
  avgRating: number;
}

interface FavoritesList {
  tracks: PublicTrack[];
  total: number;
}

interface TrackRating {
  userId: string;
  username: string;
  rating: number;  // 1-5
  comment?: string;
  timestamp: number;
}
```

**Implementation Notes:**
- API client para backend Track_Library_Service endpoints
- Local SQLite table: `FavoriteTracks` con trackId y metadata
- Display verification badge con icono distintivo (checkmark shield)
- Sort options:
  - Por rating (avgRating descending)
  - Por distancia desde ubicación actual
  - Por número de favoritos (favoriteCount descending)
  - Por fecha de creación (startTime descending)
- Filter logic ejecutado en cliente después de recibir resultados
- Caché de búsquedas recientes: 5 minutos
- Download tracks: almacenar GPX completo en ImportedTracks table
- Rating validation: 1-5 estrellas, un rating por usuario por track
- Thumbnail generation: renderizar preview del track en mapa pequeño (opcional)

**Interfaces:**

```typescript
interface PhotoManager {
  requestCameraPermission(): Promise<PermissionStatus>;
  capturePhoto(description?: string): Promise<PhotoCapture>;
  compressPhoto(photo: PhotoCapture): Promise<CompressedPhoto>;
  uploadPhoto(photo: CompressedPhoto): Promise<PhotoUpload>;
  queuePhotoForUpload(photo: CompressedPhoto): Promise<void>;
  getQueuedPhotos(): Promise<PhotoQueue[]>;
  syncQueuedPhotos(): Promise<SyncResult>;
}

interface PhotoCapture {
  photoId: string;  // UUID
  userId: string;
  uri: string;  // Local file URI
  description?: string;
  metadata: PhotoMetadata;
  capturedAt: number;  // Unix timestamp
}

interface PhotoMetadata {
  latitude: number;
  longitude: number;
  timestamp: number;  // Unix timestamp
  accuracy?: number;  // GPS accuracy in meters
  elevation?: number;  // meters
  deviceModel?: string;
  orientation?: number;  // EXIF orientation
}

interface CompressedPhoto {
  photoId: string;
  userId: string;
  uri: string;  // Local compressed file URI
  description?: string;
  metadata: PhotoMetadata;
  sizeBytes: number;
  format: 'jpeg';
  capturedAt: number;
}

interface PhotoUpload {
  photoId: string;
  s3Path: string;
  uploadedAt: number;
  success: boolean;
  error?: string;
}

interface PhotoQueue {
  photoId: string;
  photo: CompressedPhoto;
  retryCount: number;
  createdAt: number;
  lastAttempt?: number;
}

enum PermissionStatus {
  GRANTED = 'granted',
  DENIED = 'denied',
  RESTRICTED = 'restricted',
  NOT_DETERMINED = 'not_determined'
}
```

**Implementation Notes:**
- Usar `react-native-image-picker` para acceso a cámara
- Compresión JPEG con `react-native-image-resizer`:
  - Calidad: 85%
  - Max dimensión: 2048px (ancho o alto)
  - Límite tamaño: 10 MB después de compresión
  - Preservar EXIF metadata (GPS, timestamp, device)
- Background upload con `react-native-background-upload`:
  - Upload silencioso sin bloquear UI
  - Callback de progreso para status indicator
  - Retry automático con exponential backoff
- GPS metadata capturado del GPS_Tracker en momento de captura
- Timestamp en UTC (ISO 8601)
- Almacenamiento local en SQLite para cola offline
- S3 path structure: `photos/{user_id}/{year}/{month}/{photo_id}.jpg`
- Sincronización en orden cronológico (capturedAt ascendente)
- Retry limit: 3 intentos por foto con backoff 30s, 60s, 120s

### 2. Backend API Components

#### 2.1 Authentication Service

**Responsibilities:**
- Validar credenciales de usuario
- Generar y validar session tokens
- Hash de passwords con bcrypt
- Rate limiting por usuario

**API Endpoints:**

```python
POST /auth/login
Request:
{
  "username": "string",
  "password": "string"
}
Response:
{
  "token": "string",
  "expiresAt": 1234567890,
  "userId": "string"
}
Error Responses:
- 401: Invalid credentials
- 429: Rate limit exceeded
- 500: Internal server error

POST /auth/refresh
Request:
{
  "token": "string"
}
Response:
{
  "token": "string",
  "expiresAt": 1234567890
}
```

**Data Model:**

```python
@dataclass
class User:
    user_id: str  # UUID
    username: str
    password_hash: str  # bcrypt hash
    role: str  # 'brigadista' | 'admin'
    created_at: int  # Unix timestamp
    updated_at: int

@dataclass
class SessionToken:
    token: str  # JWT or random secure token
    user_id: str
    issued_at: int
    expires_at: int
```

**Implementation Notes:**
- Usar `bcrypt` con mínimo 10 rounds
- Tokens válidos por 24 horas
- Implementar token refresh 1 hora antes de expiración
- Rate limit: 100 requests/minute por IP
- DynamoDB table: `Users`, partition key: `user_id`

#### 2.2 User Management Service

**Responsibilities:**
- CRUD operations para usuarios
- Validación de datos de usuario
- Gestión de roles

**API Endpoints:**

```python
POST /users
Request:
{
  "username": "string",
  "password": "string",
  "role": "brigadista" | "admin"
}
Response:
{
  "userId": "string",
  "username": "string",
  "role": "string",
  "createdAt": 1234567890
}

GET /users/{userId}
Response:
{
  "userId": "string",
  "username": "string",
  "role": "string",
  "createdAt": 1234567890,
  "updatedAt": 1234567890
}

PUT /users/{userId}
Request:
{
  "username": "string",
  "role": "string"
}
Response: Same as GET

DELETE /users/{userId}
Response: 204 No Content
```

**Implementation Notes:**
- Validar username: 3-50 caracteres, alfanumérico + guión bajo
- Password mínimo 8 caracteres
- Prevenir duplicación de usernames con DynamoDB GSI

#### 2.3 Wind Data Service

**Responsibilities:**
- Almacenar reportes de viento de usuarios
- Consultas espaciales por bounding box
- Filtrado temporal (últimas 6 horas)
- Integración con APIs de clima externas

**API Endpoints:**

```python
POST /wind/reports
Request:
{
  "latitude": float,
  "longitude": float,
  "direction": int,  # 0-360
  "speed": float,    # km/h
  "timestamp": int,
  "calibration": {
    "referenceHeading": int,
    "timestamp": int
  }
}
Response:
{
  "reportId": "string",
  "confirmationCode": "string",
  "receivedAt": 1234567890
}

GET /wind/reports?bbox=west,south,east,north&hours=6&incidentRegionOnly=true
Response:
{
  "userReports": [
    {
      "reportId": "string",
      "latitude": float,
      "longitude": float,
      "direction": int,
      "speed": float,
      "timestamp": int,
      "userId": "string",
      "reporter": "string"  # username
    }
  ],
  "apiData": [
    {
      "source": "string",  # e.g., "OpenWeatherMap"
      "latitude": float,
      "longitude": float,
      "direction": int,
      "speed": float,
      "timestamp": int
    }
  ],
  "incidentRegion": {
    "centerLat": float,
    "centerLon": float,
    "radiusKm": 50
  }
}
```

**Data Model:**

```python
@dataclass
class WindReport:
    report_id: str  # UUID
    user_id: str
    latitude: float
    longitude: float
    direction: int  # 0-360 degrees
    speed: float    # km/h
    timestamp: int  # Unix timestamp
    calibration_heading: int
    calibration_timestamp: int
    created_at: int

# DynamoDB table structure
# Table: WindReports
# Partition Key: report_id
# GSI: user_id-timestamp-index
# GSI: geohash-timestamp-index (for spatial queries)
```

**Implementation Notes:**
- Usar geohashing para consultas espaciales eficientes
- TTL en DynamoDB: eliminar reportes > 7 días
- Validación: `0 <= direction <= 360`, `0 <= speed <= 200 km/h`
- Integración con OpenWeatherMap API para datos complementarios
- Caché de respuestas de API externa por 5 minutos
- Filtro de incident region: calcular distancia Haversine desde centerPoint, incluir solo reportes dentro de 50km

#### 2.4 Track Service

**Responsibilities:**
- Recibir y almacenar archivos GPX de brigadistas
- Gestionar paths de almacenamiento en S3 por usuario
- Proporcionar listado de tracks por usuario
- Servir tracks para visualización en mapa
- Gestionar metadatos de tracks

**API Endpoints:**

```python
POST /tracks/upload
Request:
Content-Type: multipart/form-data
- gpxFile: file (GPX XML)
- metadata: JSON {
    "sessionId": "uuid",
    "name": "string",
    "description": "string",
    "activityType": "string"
  }

Response:
{
  "trackId": "string",
  "s3Path": "string",
  "uploadedAt": 1234567890,
  "pointCount": 150,
  "duration": 3600,  # seconds
  "distance": 5.2    # kilometers
}

GET /tracks?userId={userId}&limit=50&offset=0
Response:
{
  "tracks": [
    {
      "trackId": "string",
      "userId": "string",
      "username": "string",
      "name": "string",
      "startTime": 1234567890,
      "endTime": 1234567890,
      "pointCount": 150,
      "distance": 5.2,
      "s3Path": "string",
      "downloadUrl": "string"  # Pre-signed S3 URL
    }
  ],
  "total": 120,
  "hasMore": true
}

GET /tracks/{trackId}
Response:
{
  "trackId": "string",
  "userId": "string",
  "username": "string",
  "name": "string",
  "description": "string",
  "activityType": "string",
  "startTime": 1234567890,
  "endTime": 1234567890,
  "pointCount": 150,
  "distance": 5.2,
  "bounds": {
    "west": float,
    "south": float,
    "east": float,
    "north": float
  },
  "downloadUrl": "string",  # Pre-signed S3 URL
  "gpxContent": "string"    # Full GPX XML
}

GET /tracks/{trackId}/geojson
Response:
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "geometry": {
        "type": "LineString",
        "coordinates": [[-65.123, -34.456, 850.5], ...]
      },
      "properties": {
        "trackId": "string",
        "username": "string",
        "startTime": "2024-01-15T14:30:00Z",
        "endTime": "2024-01-15T15:30:00Z",
        "distance": 5.2
      }
    }
  ]
}
```

**Data Model:**

```python
@dataclass
class TrackRecord:
    track_id: str  # UUID
    user_id: str
    username: str  # Denormalized
    session_id: str
    name: str
    description: str
    activity_type: str
    start_time: int  # Unix timestamp
    end_time: int
    point_count: int
    distance_km: float
    bounds_west: float
    bounds_south: float
    bounds_east: float
    bounds_north: float
    s3_path: str
    created_at: int
    
# DynamoDB table structure
# Table: Tracks
# Partition Key: track_id (String)

# GSI: user_id-start_time-index
# - Partition Key: user_id
# - Sort Key: start_time (descending)
# - For user track history queries

# S3 bucket structure:
# tracks/{user_id}/{year}/{month}/{sessionId}.gpx
# Example: tracks/uuid-123/2024/01/session-abc.gpx
```

**Implementation Notes:**
- Parse GPX XML para extraer metadatos (point count, bounds, duration)
- Calcular distancia total usando fórmula Haversine entre puntos consecutivos
- Pre-signed URLs válidas por 1 hora
- Validar formato GPX antes de almacenar (XML well-formed, schema válido)
- Límite tamaño de archivo: 10 MB por GPX
- Conversión GPX→GeoJSON on-demand para rendering en mapa
- Caché de GeoJSON conversions en CloudFront (1 hora)

#### 2.5 Photo Service

**Responsibilities:**
- Recibir y almacenar fotos de brigadistas con metadata GPS y timestamp
- Gestionar paths de almacenamiento en S3 organizados por usuario
- Validar formato JPEG y límite de tamaño (10 MB)
- Proporcionar listado de fotos por usuario
- Servir fotos con pre-signed URLs para visualización
- Gestionar metadata de fotos (descripción, ubicación, timestamp)

**API Endpoints:**

```python
POST /photos/upload
Request:
Content-Type: multipart/form-data
- photoFile: file (JPEG image)
- metadata: JSON {
    "photoId": "uuid",
    "description": "string (optional)",
    "latitude": float,
    "longitude": float,
    "timestamp": int,  # Unix timestamp
    "accuracy": float,  # GPS accuracy in meters (optional)
    "elevation": float  # meters (optional)
  }

Response:
{
  "photoId": "string",
  "s3Path": "string",
  "uploadedAt": 1234567890,
  "thumbnailUrl": "string",  # Pre-signed S3 URL
  "fullUrl": "string"        # Pre-signed S3 URL
}

Error Responses:
- 400: Invalid file format or size limit exceeded
- 401: Authentication required
- 413: Payload too large (>10MB)
- 500: Internal server error

GET /photos?userId={userId}&limit=50&offset=0
Response:
{
  "photos": [
    {
      "photoId": "string",
      "userId": "string",
      "username": "string",
      "description": "string",
      "latitude": float,
      "longitude": float,
      "timestamp": 1234567890,
      "uploadedAt": 1234567890,
      "thumbnailUrl": "string",
      "fullUrl": "string"
    }
  ],
  "total": 250,
  "hasMore": true
}

GET /photos/{photoId}
Response:
{
  "photoId": "string",
  "userId": "string",
  "username": "string",
  "description": "string",
  "latitude": float,
  "longitude": float,
  "accuracy": float,
  "elevation": float,
  "timestamp": 1234567890,
  "uploadedAt": 1234567890,
  "sizeBytes": 2048576,
  "s3Path": "string",
  "thumbnailUrl": "string",
  "fullUrl": "string"
}
```

**Data Model:**

```python
@dataclass
class PhotoRecord:
    photo_id: str  # UUID
    user_id: str
    username: str  # Denormalized
    description: str  # Optional
    latitude: float
    longitude: float
    accuracy: float  # GPS accuracy in meters (optional)
    elevation: float  # meters (optional)
    timestamp: int  # Photo capture timestamp (Unix)
    uploaded_at: int  # Upload timestamp (Unix)
    size_bytes: int
    s3_path: str  # Full-size photo path
    thumbnail_path: str  # Thumbnail path
    created_at: int
    
# DynamoDB table structure
# Table: Photos
# Partition Key: photo_id (String)

# GSI: user_id-timestamp-index
# - Partition Key: user_id
# - Sort Key: timestamp (descending)
# - For user photo history queries
# - Projected attributes: All

# S3 bucket structure:
# photos/{user_id}/{year}/{month}/{photo_id}.jpg (full-size)
# photos/{user_id}/{year}/{month}/thumbnails/{photo_id}_thumb.jpg (thumbnail)
# Example: photos/uuid-123/2024/01/photo-abc.jpg
```

**Implementation Notes:**
- Validar Content-Type: `image/jpeg` solamente
- Validar file size: máximo 10 MB
- Extraer EXIF metadata si está presente (GPS, timestamp, device model)
- Generar thumbnail automáticamente (300x300px, calidad 70%)
- Pre-signed URLs válidas por 1 hora
- Almacenar thumbnails para rendering eficiente en mapa
- Coordenadas validadas: `-180 <= lon <= 180`, `-90 <= lat <= 90`
- DynamoDB GSI para queries eficientes por usuario
- Timestamp en UTC (Unix timestamp)
- Lambda function con límite de timeout 30s para uploads grandes

#### 2.6 Track Library Service

**Responsibilities:**
- Gestionar catálogo de tracks públicos y privados
- Proporcionar endpoints para upload de tracks con configuración de visibilidad
- Filtrar tracks por región geográfica
- Gestionar sistema de verificación de tracks (admin only)
- Gestionar sistema de favoritos por usuario
- Gestionar sistema de ratings y reviews de tracks

**API Endpoints:**

```python
POST /tracks/upload
Request:
Content-Type: multipart/form-data
- gpxFile: file (GPX XML)
- metadata: JSON {
    "sessionId": "uuid",
    "name": "string",
    "description": "string",
    "activityType": "string",
    "visibility": "public" | "private"
  }

Response:
{
  "trackId": "string",
  "s3Path": "string",
  "uploadedAt": 1234567890,
  "pointCount": 150,
  "duration": 3600,  # seconds
  "distance": 5.2,   # kilometers
  "visibility": "public" | "private"
}

GET /tracks/public?region={lat,lon,radius}&limit=50&offset=0
Response:
{
  "tracks": [
    {
      "trackId": "string",
      "userId": "string",
      "username": "string",
      "name": "string",
      "description": "string",
      "visibility": "public",
      "verified": boolean,
      "activityType": "string",
      "startTime": 1234567890,
      "pointCount": 150,
      "distanceKm": 5.2,
      "difficultyRating": 3,  # 1-5 (optional)
      "avgRating": 4.5,       # 0-5
      "ratingCount": 23,
      "favoriteCount": 45,
      "bounds": {
        "west": float,
        "south": float,
        "east": float,
        "north": float
      },
      "downloadUrl": "string"  # Pre-signed S3 URL
    }
  ],
  "total": 120,
  "hasMore": true
}

PUT /tracks/{trackId}/verify
Request:
{
  "verified": boolean,
  "difficultyRating": int  # 1-5 (optional)
}
Response:
{
  "trackId": "string",
  "verified": boolean,
  "difficultyRating": int,
  "updatedAt": 1234567890
}
Error Responses:
- 401: Authentication required
- 403: Forbidden (admin only)

POST /tracks/{trackId}/favorite
Request: {}
Response:
{
  "trackId": "string",
  "favorited": boolean,
  "favoriteCount": 46
}

DELETE /tracks/{trackId}/favorite
Response:
{
  "trackId": "string",
  "favorited": false,
  "favoriteCount": 44
}

POST /tracks/{trackId}/rating
Request:
{
  "rating": int,  # 1-5
  "comment": "string (optional)"
}
Response:
{
  "trackId": "string",
  "userId": "string",
  "rating": 5,
  "comment": "Excellent trail",
  "timestamp": 1234567890
}

GET /tracks/{trackId}/ratings?limit=20&offset=0
Response:
{
  "ratings": [
    {
      "userId": "string",
      "username": "string",
      "rating": 5,
      "comment": "Excellent trail",
      "timestamp": 1234567890
    }
  ],
  "avgRating": 4.5,
  "total": 23,
  "hasMore": false
}
```

**Data Model:**

```python
@dataclass
class TrackRecord:
    track_id: str  # UUID
    user_id: str
    username: str  # Denormalized
    session_id: str
    name: str
    description: str
    activity_type: str
    visibility: str  # 'public' | 'private'
    verified: bool  # Admin-verified official tracks
    difficulty_rating: int  # 1-5, admin-assigned (optional)
    avg_rating: float  # 0-5, user ratings aggregate
    rating_count: int
    favorite_count: int
    start_time: int  # Unix timestamp
    end_time: int
    point_count: int
    distance_km: float
    bounds_west: float
    bounds_south: float
    bounds_east: float
    bounds_north: float
    s3_path: str
    created_at: int
    updated_at: int
    
# DynamoDB table structure
# Table: Tracks
# Partition Key: track_id (String)

# GSI: user_id-start_time-index
# - Partition Key: user_id
# - Sort Key: start_time (descending)
# - For user track history queries

# GSI: visibility-region-rating-index
# - Partition Key: visibility (String)
# - Sort Key: avg_rating (descending)
# - For public track queries ordered by rating
# - Projected attributes: All
# - Filter Expression: region bounding box check

@dataclass
class TrackFavorite:
    user_id: str  # Partition Key
    track_id: str  # Sort Key
    created_at: int

# Table: TrackFavorites
# Partition Key: user_id
# Sort Key: track_id
# For user favorites queries

# GSI: track_id-index
# - Partition Key: track_id
# - For counting favorites per track

@dataclass
class TrackRating:
    track_id: str  # Partition Key
    user_id: str   # Sort Key
    rating: int    # 1-5
    comment: str   # Optional
    username: str  # Denormalized
    timestamp: int

# Table: TrackRatings
# Partition Key: track_id
# Sort Key: user_id
# For track ratings queries

# S3 bucket structure remains:
# tracks/{user_id}/{year}/{month}/{sessionId}.gpx
```

**Implementation Notes:**
- Visibility field: `public` tracks aparecen en búsquedas, `private` solo visibles para el dueño
- Verified flag: solo admins pueden marcar tracks como verificados
  - Endpoint `/tracks/{trackId}/verify` requiere role='admin' en token
  - Verificación implica revisión manual del track por autoridad competente
- Region filtering:
  - Query parameter: `region={lat},{lon},{radius_km}`
  - Calcular bounding box desde centro y radio
  - Filtrar tracks cuyo bounds intersecta con query bounding box
  - Intersección: `NOT (track.west > query.east OR track.east < query.west OR track.south > query.north OR track.north < query.south)`
- Rating aggregation:
  - Calcular avg_rating cuando se agrega/actualiza rating
  - Update TrackRecord.avg_rating y rating_count en misma transacción
  - Formula: `avg_rating = SUM(ratings) / rating_count`
- Favorite count management:
  - Incrementar/decrementar favorite_count en TrackRecord al agregar/remover favorito
  - Usar DynamoDB atomic counter updates
- Pre-signed URLs válidas por 1 hora
- Validation:
  - Rating: 1-5 estrellas
  - Un rating por usuario por track (upsert si existe)
  - Visibility: solo 'public' o 'private'
  - Difficulty rating: 1-5, solo asignable por admins

#### 2.7 FIRMS Data Service (Read-Only)

**Responsibilities:**
- Servir datos FIRMS desde CloudFront
- Soportar filtrado por incident region
- No requiere Lambda para servicio estático base

**Endpoints:**

```
GET https://cloudfront-domain/fires/{REGION_CODE}/latest.geojson
Response: GeoJSON FeatureCollection con detecciones de fuego
Cache-Control: max-age=300 (5 minutos)

GET https://api-domain/fires/incident-region?centerLat={lat}&centerLon={lon}&radiusKm=50
Response: GeoJSON FeatureCollection filtrado por círculo de 50km
```

**Data Format:**

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "geometry": {
        "type": "Point",
        "coordinates": [-65.123, -34.567]
      },
      "properties": {
        "source": "VIIRS_NOAA21_NRT",
        "satellite": "NOAA-21",
        "instrument": "VIIRS",
        "acq_utc": "2024-01-15T14:30:00Z",
        "daynight": "D",
        "frp_mw": 12.5,
        "brightness_k": 345.2,
        "confidence": "h"
      }
    }
  ],
  "metadata": {
    "incidentRegion": {
      "centerLat": -34.567,
      "centerLon": -65.123,
      "radiusKm": 50
    },
    "generatedAt": "2024-01-15T14:35:00Z"
  }
}
```

**Implementation Notes:**
- Endpoint de incident-region implementado como Lambda para filtrado dinámico
- Calcular distancia Haversine desde centerPoint para cada fire feature
- Caché de respuestas filtradas: 5 minutos con parámetros como cache key

### 3. Data Ingestion Pipeline

#### 3.1 FIRMS Ingestion Lambda

**Responsibilities:**
- Ejecutar cada 30 minutos via EventBridge
- Fetch datos desde NASA FIRMS API
- Parse CSV a GeoJSON
- Filtrar por región configurada
- Deduplicar detecciones
- Almacenar en S3

**Implementation:**

```python
# handler.py
import json
import boto3
from datetime import datetime
from firms import fetch_csv, parse_csv, dedupe

def lambda_handler(event, context):
    """
    Environment variables:
    - BUCKET: S3 bucket name
    - REGION_CODE: Region code (e.g., 'ARG')
    - BBOX_OVERRIDE: Optional bbox override
    - SOURCES: Comma-separated FIRMS sources
    - DAY_RANGE: Days to fetch (default 2)
    - FIRMS_KEY_PARAM: SSM parameter with MAP_KEY
    """
    
    # Get configuration
    bucket = os.environ['BUCKET']
    region_code = os.environ['REGION_CODE']
    bbox = parse_bbox(os.environ.get('BBOX_OVERRIDE'))
    sources = os.environ['SOURCES'].split(',')
    day_range = int(os.environ.get('DAY_RANGE', '2'))
    
    # Get FIRMS API key from SSM
    ssm = boto3.client('ssm')
    map_key = ssm.get_parameter(
        Name=os.environ['FIRMS_KEY_PARAM'],
        WithDecryption=True
    )['Parameter']['Value']
    
    # Fetch and parse data from all sources
    all_features = []
    for source in sources:
        try:
            csv_data = fetch_csv(map_key, source.strip(), bbox, day_range)
            features = parse_csv(csv_data, source.strip())
            all_features.extend(features)
        except Exception as e:
            print(f"Error fetching {source}: {e}")
            # Continue with other sources
    
    # Deduplicate
    features = dedupe(all_features)
    
    # Create GeoJSON
    geojson = {
        'type': 'FeatureCollection',
        'features': features,
        'metadata': {
            'generated_at': datetime.utcnow().isoformat() + 'Z',
            'region': region_code,
            'sources': sources,
            'count': len(features)
        }
    }
    
    # Upload to S3
    s3 = boto3.client('s3')
    timestamp = datetime.utcnow().strftime('%Y%m%d_%H%M%S')
    
    # Latest file (for app consumption)
    s3.put_object(
        Bucket=bucket,
        Key=f'fires/{region_code}/latest.geojson',
        Body=json.dumps(geojson),
        ContentType='application/geo+json',
        CacheControl='max-age=300'  # 5 minutes
    )
    
    # Timestamped archive
    s3.put_object(
        Bucket=bucket,
        Key=f'fires/{region_code}/archive/{timestamp}.geojson',
        Body=json.dumps(geojson),
        ContentType='application/geo+json'
    )
    
    return {
        'statusCode': 200,
        'body': json.dumps({
            'region': region_code,
            'features': len(features),
            'timestamp': timestamp
        })
    }
```

**Error Handling:**
- Si una fuente falla, continuar con otras fuentes
- Logging detallado a CloudWatch
- Alertas SNS si todas las fuentes fallan
- Retry automático via Lambda DLQ

## Data Models

### Mobile Application Data Models

```typescript
// Local SQLite schema
interface FIRMSCache {
  id: number;  // Primary key
  geojson: string;  // JSON serialized
  timestamp: number;
  region: string;
}

interface WindReportCache {
  id: number;
  reports: string;  // JSON serialized array
  timestamp: number;
  bbox: string;  // "west,south,east,north"
}

interface WindReportQueue {
  id: string;  // UUID, Primary key
  report: string;  // JSON serialized WindReport
  retry_count: number;
  created_at: number;
  last_attempt: number;
}

interface MapTileCache {
  url: string;  // Primary key
  data: Blob;
  timestamp: number;
  size: number;  // bytes
}

interface TrackSessionCache {
  sessionId: string;  // Primary key
  userId: string;
  startTime: number;
  status: 'active' | 'paused' | 'stopped';
  points: string;  // JSON serialized TrackPoint[]
  metadata: string;  // JSON serialized
}

interface TrackUploadQueue {
  sessionId: string;  // Primary key
  gpxContent: string;
  metadata: string;  // JSON serialized
  retry_count: number;
  created_at: number;
  last_attempt: number;
}

interface PhotoCache {
  photoId: string;  // UUID, Primary key
  userId: string;
  localUri: string;  // Local file path
  description: string;  // Optional description
  latitude: number;
  longitude: number;
  accuracy: number;  // GPS accuracy in meters
  elevation: number;  // meters (optional)
  timestamp: number;  // Capture timestamp (Unix)
  sizeBytes: number;
  format: string;  // 'jpeg'
  uploaded: boolean;
  s3Path: string;  // Set after upload
  createdAt: number;
}

interface PhotoUploadQueue {
  photoId: string;  // UUID, Primary key
  photoData: string;  // JSON serialized CompressedPhoto
  retry_count: number;
  created_at: number;  // Unix timestamp
  last_attempt: number;  // Unix timestamp
}

interface ImportedTracks {
  trackId: string;  // UUID, Primary key
  name: string;
  description: string;
  source: string;  // 'imported' | 'library'
  gpxContent: string;  // Full GPX XML content
  points: string;  // JSON serialized TrackPoint[]
  waypoints: string;  // JSON serialized Waypoint[]
  totalDistanceKm: number;
  bounds: string;  // JSON serialized BoundingBox
  importedAt: number;  // Unix timestamp
}

interface FavoriteTracks {
  trackId: string;  // UUID, Primary key
  userId: string;
  name: string;
  description: string;
  verified: boolean;
  distanceKm: number;
  avgRating: number;
  createdAt: number;  // Unix timestamp
}

interface TrackRatings {
  trackId: string;  // Partition key
  userId: string;   // Sort key
  rating: number;   // 1-5
  comment: string;  // Optional
  timestamp: number;  // Unix timestamp
}
```

### Backend DynamoDB Data Models

#### Users Table

```
Table: Users
Partition Key: user_id (String)

Attributes:
- user_id: String (UUID)
- username: String
- password_hash: String
- role: String
- created_at: Number (Unix timestamp)
- updated_at: Number

GSI: username-index
- Partition Key: username
- For uniqueness checks and login lookups
```

#### WindReports Table

```
Table: WindReports
Partition Key: report_id (String)

Attributes:
- report_id: String (UUID)
- user_id: String
- username: String (denormalized for response)
- latitude: Number
- longitude: Number
- geohash: String (for spatial queries)
- direction: Number (0-360)
- speed: Number (km/h)
- timestamp: Number (Unix timestamp)
- calibration_heading: Number
- calibration_timestamp: Number
- created_at: Number
- ttl: Number (for auto-deletion after 7 days)

GSI: geohash-timestamp-index
- Partition Key: geohash_prefix (String, first 4 chars)
- Sort Key: timestamp
- For spatial queries

GSI: user_id-timestamp-index
- Partition Key: user_id
- Sort Key: timestamp
- For user report history
```

#### Tracks Table

```
Table: Tracks
Partition Key: track_id (String)

Attributes:
- track_id: String (UUID)
- user_id: String
- username: String (denormalized)
- session_id: String
- name: String
- description: String
- activity_type: String
- visibility: String ('public' | 'private')
- verified: Boolean (admin-verified official tracks)
- difficulty_rating: Number (1-5, admin-assigned, optional)
- avg_rating: Number (0-5, user ratings aggregate)
- rating_count: Number
- favorite_count: Number
- start_time: Number (Unix timestamp)
- end_time: Number (Unix timestamp)
- point_count: Number
- distance_km: Number
- bounds_west: Number
- bounds_south: Number
- bounds_east: Number
- bounds_north: Number
- s3_path: String (e.g., 'tracks/user-id/2024/01/session.gpx')
- created_at: Number
- updated_at: Number

GSI: user_id-start_time-index
- Partition Key: user_id
- Sort Key: start_time (descending)
- For user track history queries
- Projected attributes: All

GSI: visibility-region-rating-index
- Partition Key: visibility (String)
- Sort Key: avg_rating (descending)
- For public track queries ordered by rating
- Projected attributes: All
```

#### TrackFavorites Table

```
Table: TrackFavorites
Partition Key: user_id (String)
Sort Key: track_id (String)

Attributes:
- user_id: String
- track_id: String
- created_at: Number (Unix timestamp)

GSI: track_id-index
- Partition Key: track_id
- For counting favorites per track
```

#### TrackRatings Table

```
Table: TrackRatings
Partition Key: track_id (String)
Sort Key: user_id (String)

Attributes:
- track_id: String
- user_id: String
- rating: Number (1-5)
- comment: String (optional)
- username: String (denormalized)
- timestamp: Number (Unix timestamp)
```
- bounds_east: Number
- bounds_north: Number
- s3_path: String (e.g., 'tracks/user-id/2024/01/session.gpx')
- created_at: Number

GSI: user_id-start_time-index
- Partition Key: user_id
- Sort Key: start_time (descending)
- For user track history queries
- Projected attributes: All
```

#### Photos Table

```
Table: Photos
Partition Key: photo_id (String)

Attributes:
- photo_id: String (UUID)
- user_id: String
- username: String (denormalized)
- description: String (optional)
- latitude: Number
- longitude: Number
- accuracy: Number (GPS accuracy in meters, optional)
- elevation: Number (meters, optional)
- timestamp: Number (Photo capture timestamp, Unix)
- uploaded_at: Number (Upload timestamp, Unix)
- size_bytes: Number
- s3_path: String (e.g., 'photos/user-id/2024/01/photo-id.jpg')
- thumbnail_path: String (e.g., 'photos/user-id/2024/01/thumbnails/photo-id_thumb.jpg')
- created_at: Number

GSI: user_id-timestamp-index
- Partition Key: user_id
- Sort Key: timestamp (descending)
- For user photo history queries
- Projected attributes: All
```

**Geohash Implementation:**
- Usar geohash con precisión 6 (±0.61 km)
- Para consultas por bbox, calcular geohash prefixes y consultar en paralelo
- Library: `python-geohash`

## Error Handling

### Mobile Application

**Network Errors:**
- Retry con exponential backoff: 1s, 2s, 4s, 8s, 16s (máximo 5 intentos)
- Mostrar mensaje de error user-friendly
- Almacenar en cola offline si es un POST/PUT

**Sensor Errors:**
- Detectar permisos denegados y mostrar instrucciones
- Fallback a input manual si sensores no disponibles
- Validación de datos de sensores antes de usar

**Storage Errors:**
- Catch y log errores de SQLite/Realm
- Mostrar alerta si storage está lleno
- Implementar cleanup de caché antiguo

**Map Errors:**
- Mostrar mapa base offline si red falla
- Degradación graceful si clustering falla
- Límite de memoria para tiles cacheados

### Backend API

**HTTP Error Codes:**
- 400: Validation error (e.g., invalid bbox, missing fields)
- 401: Authentication required
- 403: Insufficient permissions
- 404: Resource not found
- 429: Rate limit exceeded
- 500: Internal server error
- 503: Service temporarily unavailable

**Error Response Format:**

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid wind speed value",
    "details": {
      "field": "speed",
      "value": -10,
      "constraint": "speed must be between 0 and 200 km/h"
    }
  }
}
```

**Lambda Error Handling:**
- Try-catch en handler principal
- Logging estructurado a CloudWatch
- Dead Letter Queue para eventos fallidos
- CloudWatch Alarms en error rate > 5%

## Security Design

### Authentication Flow

1. User submits username + password
2. Backend validates credentials, checks rate limit
3. Backend generates JWT token with 24h expiration
4. Mobile app stores token in secure keychain
5. Mobile app includes token in Authorization header: `Bearer <token>`
6. Backend validates token on each request
7. Token refresh automático 1 hora antes de expiración

### Data Encryption

**In Transit:**
- All API calls over HTTPS (TLS 1.2+)
- Certificate pinning en mobile app (opcional, recomendado)

**At Rest:**
- DynamoDB encryption enabled con AWS managed keys
- S3 bucket encryption con AES-256
- Mobile app: secure keychain/keystore para tokens
- Passwords hashed con bcrypt (10+ rounds)

### Input Validation

**Backend API:**
- Validar y sanitizar todos los inputs
- Whitelist validation para enums (role, confidence, etc.)
- Coordinate validation: `-180 <= lon <= 180`, `-90 <= lat <= 90`
- String length limits
- SQL injection prevention (no SQL, DynamoDB queries son safe)
- XSS prevention (aunque no hay HTML rendering en backend)

**Mobile App:**
- Validación client-side antes de enviar
- No confiar en validación client-side (backend re-valida)

### Rate Limiting

**Implementation:**
- Token bucket algorithm
- Límite: 100 requests/minute por user_id
- DynamoDB para contador con TTL 60 segundos
- 429 response cuando límite excedido
- Header `X-RateLimit-Remaining` en respuesta

### Privacy

**Location Data:**
- GPS solo se comparte cuando usuario reporta viento o activa tracking
- No tracking silencioso en background sin consentimiento
- Wind reports son anónimos (solo username visible)
- No almacenar trayectorias GPS en backend

## Performance Optimization

### Mobile Application

**Map Rendering:**
- Virtual rendering: solo renderizar features en viewport + buffer
- Clustering con supercluster para >1000 fires
- Throttle pan/zoom events (100ms debounce)
- Usar native drivers para animaciones
- Lazy loading de fire metadata (cargar al tap, no al render)

**Offline Storage:**
- Índices en SQLite para queries rápidas
- Compression de GeoJSON cacheado (gzip)
- LRU eviction para tiles de mapa
- Batch inserts para mejor performance

**Network Optimization:**
- HTTP/2 para multiplexing
- Compression (gzip/brotli) habilitado en CloudFront
- Batch wind report submissions cuando sea posible
- Prefetch de datos al detectar conectividad

### Backend API

**Lambda Optimization:**
- Provisioned concurrency para endpoints críticos (opcional)
- Conexión pooling para DynamoDB (AWS SDK hace esto)
- Cold start mitigation: mantener handler code pequeño
- Async I/O para llamadas externas (weather API)

**DynamoDB Optimization:**
- On-demand billing para tráfico variable
- GSI projections: solo atributos necesarios
- Batch reads cuando sea posible
- Consistent reads solo cuando necesario
- TTL para auto-cleanup de datos antiguos

**CloudFront Optimization:**
- Cache-Control headers apropiados (5 min para FIRMS)
- Compression habilitado
- HTTP/3 (QUIC) habilitado
- Edge locations optimizadas por región

## Testing Strategy

### Unit Tests

**Mobile App (Jest + React Native Testing Library):**
- Components: Auth forms, Map controls, Wind reporter UI
- Services: API client, Offline store, GPS tracker
- Utils: Coordinate conversions, Date formatting, Validation

**Backend (pytest):**
- Authentication logic
- Input validation
- Geohash calculations
- FIRMS data parsing
- DynamoDB query builders

### Integration Tests

**Mobile App:**
- Map tile loading y caching
- GPS location updates en mapa
- Offline queue synchronization
- Sensor calibration flow

**Backend:**
- End-to-end API calls con DynamoDB local
- FIRMS ingestion con mocked HTTP responses
- Rate limiting con concurrent requests
- Token refresh flow

### Property-Based Tests

Ver sección "Correctness Properties" para propiedades universales que deben ser testeadas con >100 iteraciones usando generadores aleatorios.

## Deployment Strategy

### Mobile Application

**CI/CD Pipeline:**
1. Code commit → GitHub Actions
2. Run tests (unit + integration)
3. Build Android APK + iOS IPA
4. Upload to TestFlight (iOS) + Firebase App Distribution (Android)
5. Manual approval
6. Release to App Store + Google Play

**Versioning:**
- Semantic versioning: `MAJOR.MINOR.PATCH`
- Forced updates para cambios de seguridad o breaking API changes
- Optional updates para features y bug fixes

### Backend Infrastructure

**Deployment Steps:**
1. Create SSM parameter for FIRMS API key (manual, one-time):
   ```bash
   aws ssm put-parameter \
     --name /fireaware/firms-map-key \
     --value "YOUR_MAP_KEY" \
     --type SecureString
   ```

2. Deploy CloudFormation stack:
   ```bash
   cd infra
   sam build
   sam deploy \
     --stack-name fireaware-prod \
     --parameter-overrides \
       RegionCode=ARG \
       Sources=VIIRS_NOAA21_NRT,VIIRS_NOAA20_NRT \
       ScheduleMinutes=30
   ```

3. Deploy API Lambdas:
   ```bash
   cd backend/api
   sam build
   sam deploy --stack-name fireaware-api-prod
   ```

**Environments:**
- **dev**: Development, auto-deploy on merge to dev branch
- **staging**: Pre-production, manual deployment
- **prod**: Production, manual deployment + approval

**Rollback Strategy:**
- CloudFormation changesets para review antes de aplicar
- Lambda versioning + aliases para rollback rápido
- DynamoDB point-in-time recovery habilitado
- S3 versioning habilitado para GeoJSON files

## Monitoring and Observability

### Metrics

**CloudWatch Metrics:**
- Lambda invocations, errors, duration
- DynamoDB read/write capacity, throttles
- CloudFront requests, cache hit ratio, 4xx/5xx errors
- API Gateway (si se usa) request count, latency

**Custom Metrics:**
- Wind reports submitted per hour
- FIRMS features ingested per run
- Mobile app crashes (Firebase Crashlytics)
- API response time percentiles (p50, p95, p99)

### Alarms

**Critical Alarms (PagerDuty/Email):**
- Lambda error rate > 5%
- FIRMS ingestion failures (3 consecutive)
- DynamoDB throttling events
- CloudFront 5xx error rate > 1%

**Warning Alarms (Email only):**
- Lambda duration > 30s
- DynamoDB consumed capacity > 80%
- S3 bucket size growth anomaly

### Logging

**CloudWatch Logs:**
- Structured JSON logging
- Log groups con retention 30 días (dev/staging), 90 días (prod)
- Log Insights queries para debugging

**Mobile App:**
- Firebase Crashlytics para crash reports
- Custom event logging (login, wind report submitted, etc.)
- No loggear datos sensibles (passwords, tokens completos)

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Authentication Token Generation

*For any* valid username and password credentials that exist in the system, the authentication service SHALL return a session token within 2 seconds

**Validates: Requirements 1.2**

### Property 2: Invalid Credentials Rejection

*For any* invalid credential combination (wrong password, non-existent username, malformed input), the authentication service SHALL return an appropriate error code and SHALL NOT grant access

**Validates: Requirements 1.3**

### Property 3: Password Hashing Security

*For any* password stored in the system, retrieving it from the database SHALL show a bcrypt-hashed value that cannot be reversed to plaintext

**Validates: Requirements 1.4, 15.1**

### Property 4: Session Token Persistence Round-Trip

*For any* valid session token, persisting it to device storage and retrieving it after simulated app restart SHALL return the identical token value

**Validates: Requirements 1.6**

### Property 5: User Account Validation

*For any* user account creation request with invalid or missing required fields (username, password, role), the backend SHALL reject the request with validation error

**Validates: Requirements 2.4**

### Property 6: User ID Uniqueness

*For any* set of user accounts created in the system, all user IDs SHALL be unique with no duplicates

**Validates: Requirements 2.5**

### Property 7: FIRMS GeoJSON Serialization

*For any* FIRMS data response received from NASA API, the serialization process SHALL produce valid GeoJSON format that conforms to RFC 7946

**Validates: Requirements 3.2**

### Property 8: FIRMS Data Cache Round-Trip

*For any* FIRMS dataset, caching it to offline storage and retrieving it SHALL return data equivalent to the original

**Validates: Requirements 3.6**

### Property 9: Wind Speed Validation

*For any* wind speed input value outside the valid range [0, 200] km/h, the wind reporter SHALL reject the input

**Validates: Requirements 4.5**

### Property 10: Wind Report Transmission

*For any* valid wind report submitted when online, the application SHALL successfully transmit it to the backend API

**Validates: Requirements 4.6**

### Property 11: Wind Report Storage Completeness

*For any* wind report successfully saved to the backend, querying the stored data SHALL contain all required fields (timestamp, location, direction, speed, userId)

**Validates: Requirements 4.7**

### Property 12: Wind Report Confirmation Timing

*For any* valid wind report submission, the backend SHALL return a confirmation code within 2 seconds

**Validates: Requirements 4.8**

### Property 13: Offline Wind Report Queuing

*For any* wind report submitted when network connectivity is unavailable, the offline store SHALL queue it for later transmission

**Validates: Requirements 4.9, 7.5**

### Property 14: Spatial Bounding Box Filtering

*For any* geographic bounding box query for wind reports, all returned reports SHALL have coordinates within the specified bounds

**Validates: Requirements 5.1**

### Property 15: Temporal Wind Data Filtering

*For any* wind data query at time T, only reports with timestamps within [T-6 hours, T] SHALL be returned

**Validates: Requirements 5.2**

### Property 16: Wind Data Cache Round-Trip

*For any* wind data retrieved from the backend, caching it and retrieving from offline storage SHALL return equivalent data

**Validates: Requirements 5.6**

### Property 17: Map Layer Rendering

*For any* data layer (fires, wind-user, wind-api) with valid GeoJSON features, the map engine SHALL render it as a distinct visual layer

**Validates: Requirements 6.2, 6.3, 6.4**

### Property 18: Layer Visibility Toggle Independence

*For any* map layer, toggling its visibility SHALL change only that layer's visibility state without affecting other layers

**Validates: Requirements 6.6**

### Property 19: Feature Tap Interaction

*For any* tappable map feature (fire icon, wind arrow), tapping it SHALL display the feature's associated metadata

**Validates: Requirements 6.7, 6.8**

### Property 20: Offline Queue Synchronization Timing

*For any* set of queued wind reports, when network connectivity is restored, synchronization SHALL complete within 10 seconds

**Validates: Requirements 7.6**

### Property 21: Cross-Platform Sensor Interface Consistency

*For any* device sensor (accelerometer, compass), the sensor access interface SHALL be consistent across iOS and Android platforms

**Validates: Requirements 9.5**

### Property 22: Region Configuration Parameter Loading

*For any* valid region code selected, the region configuration SHALL load the corresponding parameter set including AWS region, bounds, timezone, units, and language

**Validates: Requirements 10.1, 10.3**

### Property 23: Region-Based Unit Display

*For any* region configuration with unit preferences (celsius/fahrenheit, kmh/mph), the application SHALL display temperature and wind speed in those units

**Validates: Requirements 10.5**

### Property 24: Incident Region Center Capture at Login

*For any* valid GPS location at brigade member login, that location SHALL become the incident region center point

**Validates: Requirements 11.1**

### Property 25: Incident Region Radius Constraint

*For any* incident region created, the radius SHALL be exactly 50 kilometers

**Validates: Requirements 11.2**

### Property 26: Fire Detection Spatial Filtering by Incident Region

*For any* fire detection dataset and incident region, all returned fire detections SHALL have Haversine distance less than or equal to 50km from the incident region center point

**Validates: Requirements 11.3**

### Property 27: Map Centering on Incident Region

*For any* incident region with center coordinates, the initial map view SHALL center on those exact coordinates

**Validates: Requirements 11.4**

### Property 28: Wind Report Spatial Filtering by Incident Region

*For any* wind report dataset and incident region, all returned wind reports SHALL have Haversine distance less than or equal to 50km from the incident region center point

**Validates: Requirements 11.5**

### Property 29: Incident Region Boundary Visualization

*For any* incident region, the map SHALL render a circle boundary with center at the incident region center point and radius of 50km

**Validates: Requirements 11.6**

### Property 30: Incident Region Boundary Exit Detection

*For any* brigade member location that is more than 55km from the incident region center point (5km beyond the 50km boundary), a region update prompt SHALL be triggered

**Validates: Requirements 11.7**

### Property 31: Track Point Time Interval Constraint

*For any* active tracking session, the time delta between any two consecutive recorded points SHALL be less than or equal to 30 seconds

**Validates: Requirements 17.1**

### Property 32: GPX Format Compliance

*For any* track data generated by the track logger, the output GPX SHALL be valid XML conforming to GPX 1.1 schema

**Validates: Requirements 17.2**

### Property 33: Track Session Metadata Completeness

*For any* new tracking session, the generated GPX file SHALL contain session metadata including start time and brigade member identifier

**Validates: Requirements 17.3**

### Property 34: Track S3 Path Structure

*For any* brigade member user profile and GPX track file, the S3 storage path SHALL follow the pattern `tracks/{user_id}/{year}/{month}/{filename}.gpx`

**Validates: Requirements 17.5**

### Property 35: Track User Association

*For any* track record stored in the system, it SHALL contain the user_id field identifying the brigade member who created it

**Validates: Requirements 17.6**

### Property 36: Track History Query Filtering

*For any* user_id queried for track history, all returned track records SHALL have a user_id field matching the queried identifier

**Validates: Requirements 17.7**

### Property 37: Track Route Map Rendering

*For any* track with GPS coordinates, converting it to map geometry SHALL produce a valid GeoJSON LineString with coordinates in [longitude, latitude, elevation] format

**Validates: Requirements 17.8**

### Property 38: Track Offline Queue Persistence

*For any* completed tracking session when network connectivity is unavailable, the GPX data SHALL be stored in the local offline queue for later upload

**Validates: Requirements 17.9**

### Property 39: Track Elevation Data Conditional Inclusion

*For any* track point with available elevation data, the GPX output SHALL include the elevation value; for any track point without elevation data, the GPX output SHALL remain valid without the elevation element

**Validates: Requirements 17.10**

### Property 40: Calibration Reference Recording

*For any* device orientation when calibration is confirmed, the calibration module SHALL record that reference orientation value

**Validates: Requirements 12.5**

### Property 41: Device Tilt Warning

*For any* accelerometer reading indicating device tilt angle > 15 degrees during calibration, the calibration module SHALL display a warning message

**Validates: Requirements 12.6**

### Property 42: Wind Direction Calculation Accuracy

*For any* calibrated reference orientation and current compass reading, the calculated wind direction SHALL equal (compass_heading - reference_heading) mod 360

**Validates: Requirements 12.7**

### Property 43: Sync Queue Chronological Ordering

*For any* set of queued wind reports with different timestamps, transmission to the backend SHALL occur in chronological order (oldest first)

**Validates: Requirements 13.3**

### Property 44: Successful Transmission Queue Removal

*For any* queued wind report that is successfully transmitted to the backend, it SHALL be removed from the offline queue

**Validates: Requirements 13.4**

### Property 45: Sync Retry Limit

*For any* queued wind report that fails transmission, the system SHALL limit retry attempts to maximum 3 per report

**Validates: Requirements 13.6**

### Property 46: Fire Icon Clustering

*For any* viewport containing more than 1000 fire features, the map engine SHALL cluster the icons and display count indicators

**Validates: Requirements 14.6**

### Property 47: Bcrypt Algorithm Enforcement

*For any* password hashed by the authentication service, the hash SHALL use bcrypt algorithm with minimum 10 rounds

**Validates: Requirements 15.1**

### Property 48: Input Validation and Sanitization

*For any* API request with malicious or malformed input parameters, the backend SHALL validate and sanitize or reject the request

**Validates: Requirements 15.2**

### Property 49: HTTPS Protocol Enforcement

*For any* API request made by the mobile application, it SHALL use HTTPS protocol

**Validates: Requirements 15.3**

### Property 50: Secure Credential Storage

*For any* authentication credentials stored on the device, passwords SHALL NOT be stored in plaintext and tokens SHALL be stored in secure keychain/keystore

**Validates: Requirements 15.4**

### Property 51: GPS Location Sharing Authorization

*For any* attempt to access or share user GPS location, it SHALL only occur when the user is actively reporting wind data OR has explicitly enabled location tracking

**Validates: Requirements 15.5**

### Property 52: API Rate Limiting

*For any* user making more than 100 API requests within a 1-minute window, subsequent requests SHALL be throttled with 429 response

**Validates: Requirements 15.6**

### Property 53: Camera Permission Request

*For any* first-time photo capture attempt, the Photo_Manager SHALL request camera permissions from the device operating system

**Validates: Requirements 18.1**

### Property 54: Photo Metadata Capture Completeness

*For any* photo captured by the Photo_Manager, the resulting PhotoCapture SHALL contain GPS coordinates (latitude, longitude) and timestamp metadata

**Validates: Requirements 18.3**

### Property 55: JPEG Compression with EXIF Preservation

*For any* photo compressed by the Photo_Manager, the output SHALL be in JPEG format with EXIF metadata (GPS, timestamp) preserved and file size not exceeding 10 MB

**Validates: Requirements 18.5, 18.6**

### Property 56: Background Photo Upload When Online

*For any* photo captured when network connectivity is available, the Photo_Manager SHALL initiate background upload to S3_Storage without blocking the user interface

**Validates: Requirements 18.7**

### Property 57: Offline Photo Queuing

*For any* photo captured when network connectivity is unavailable, the Photo_Manager SHALL store the photo in PhotoUploadQueue for later synchronization

**Validates: Requirements 18.8**

### Property 58: Photo Upload Chronological Order

*For any* set of queued photos with different capture timestamps, when network connectivity is restored, upload to S3_Storage SHALL occur in chronological order (oldest first based on capturedAt timestamp)

**Validates: Requirements 18.9**

### Property 59: Photo S3 Path Structure

*For any* brigade member user profile and photo file, the S3 storage path SHALL follow the pattern `photos/{user_id}/{year}/{month}/{photo_id}.jpg`

**Validates: Requirements 18.10**

### Property 60: Photo Map Marker Display

*For any* photo with valid GPS coordinates, the Map_Engine SHALL display a photo location marker on the map at the latitude and longitude coordinates from the photo metadata

**Validates: Requirements 18.12**

### Property 61: Photo Marker Tap Metadata Display

*For any* photo location marker tapped on the map, the Map_Engine SHALL display the photo thumbnail and associated metadata including timestamp, description, and photographer username

**Validates: Requirements 18.13**

### Property 62: GPX Import Validation

*For any* GPX file imported from device storage, the Track_Navigator SHALL validate that it conforms to GPX 1.1 XML schema before accepting it

**Validates: Requirements 19.1**

### Property 63: Track Deviation Calculation Accuracy

*For any* current GPS location and imported track, the calculated deviation distance SHALL have accuracy within 5 meters of the true perpendicular distance from the nearest track segment

**Validates: Requirements 19.2**

### Property 64: ETA Calculation Formula Correctness

*For any* active navigation session with valid average speed and remaining distance, the calculated ETA SHALL equal `currentTime + (remainingDistance / averageSpeed)`

**Validates: Requirements 19.3**

### Property 65: Waypoint Proximity Detection Threshold

*For any* waypoint in an imported track, when the user's GPS location is within 20 meters of the waypoint coordinates, a proximity alert SHALL be triggered

**Validates: Requirements 19.4**

### Property 66: Turn-by-Turn Alert Timing

*For any* upcoming turn in navigation, audio and vibration alerts SHALL be triggered when the user is 100 meters before the turn point

**Validates: Requirements 19.5**

### Property 67: Deviation Alert Severity Classification

*For any* GPS location during navigation, deviation alerts SHALL classify as 'warning' when distance from track exceeds 20 meters and 'critical' when distance exceeds 50 meters

**Validates: Requirements 19.6**

### Property 68: Offline Navigation Track Availability

*For any* track imported and cached locally, navigation SHALL function without network connectivity using only cached track data and device GPS

**Validates: Requirements 19.7**

### Property 69: Public Track Region Filtering

*For any* public track search with region filter (latitude, longitude, radius), all returned tracks SHALL have bounding boxes that intersect with the query region

**Validates: Requirements 20.1**

### Property 70: Track Verification Authorization

*For any* track verification request, the Backend_API SHALL only allow users with role='admin' to successfully verify or unverify tracks

**Validates: Requirements 20.2**

### Property 71: Track Rating Value Constraint

*For any* track rating submission, the rating value SHALL be an integer between 1 and 5 inclusive

**Validates: Requirements 20.3**

### Property 72: Track Rating Uniqueness Per User

*For any* user and track combination, only one rating record SHALL exist in the TrackRatings table, with subsequent rating submissions updating the existing record

**Validates: Requirements 20.4**

### Property 73: Track Average Rating Aggregation Correctness

*For any* track with N ratings, the avg_rating field SHALL equal the sum of all rating values divided by N, calculated to one decimal place

**Validates: Requirements 20.5**

### Property 74: Favorite Count Atomic Updates

*For any* favorite add or remove operation, the track's favorite_count SHALL be atomically incremented or decremented by exactly 1

**Validates: Requirements 20.6**

### Property 75: Track Visibility Filtering

*For any* track with visibility='private', it SHALL NOT appear in public track search results for any user except the track owner

**Validates: Requirements 20.7**

### Property 76: Verified Badge Display Consistency

*For any* track with verified=true, the Track_Library_Client SHALL display a verification badge icon consistently across all UI contexts (search results, detail view, map markers)

**Validates: Requirements 20.8**

### Property 77: Track Download GPX Content Preservation

*For any* public track downloaded from the library, the downloaded GPX content SHALL be byte-for-byte identical to the original uploaded GPX file

**Validates: Requirements 20.9**

### Property 78: Imported Track Offline Persistence

*For any* track imported via Track_Navigator, the track data SHALL persist in local SQLite storage and remain accessible after app restart without network connectivity

**Validates: Requirements 19.8**

## Future Enhancements

### Phase 2 Features (Post-MVP)

1. **Real-Time Collaboration**
   - WebSocket connections para updates en tiempo real
   - Ver posición de otros brigadistas en el mapa
   - Chat entre miembros del equipo

2. **Advanced Analytics**
   - Heat maps de propagación de incendios
   - Predicción de dirección de fuego basado en viento
   - Reportes históricos y estadísticas

3. **Offline Maps Enhancement**
   - Descarga de regiones completas con un tap
   - Mapas topográficos y de vegetación
   - Rutas de evacuación pre-calculadas

4. **Integration with Emergency Services**
   - Notificaciones push para nuevos incendios
   - Botón de emergencia con SOS
   - Integración con sistemas 911

5. **Multi-Language Support**
   - Soporte completo para español, inglés, portugués
   - Localización de UI y mensajes
   - Configuración regional automática

### Technical Debt Items

- Migrar de session tokens simples a JWT con refresh tokens
- Implementar GraphQL API para queries más eficientes
- Añadir Terraform como alternativa a CloudFormation
- Implementar cache Redis para wind data queries
- Migration a React Native New Architecture (TurboModules)

## Appendix

### Technology Stack Summary

**Mobile Application:**
- Framework: React Native 0.72+
- Language: TypeScript 5.x
- State Management: Redux Toolkit o Zustand
- Maps: react-native-maps o Mapbox SDK
- Storage: react-native-sqlite-storage o Realm
- Sensors: react-native-sensors
- Location: react-native-geolocation-service
- HTTP Client: Axios
- Testing: Jest + React Native Testing Library

**Backend:**
- Runtime: AWS Lambda Python 3.12
- API: Lambda Function URLs (no API Gateway)
- Database: DynamoDB
- Storage: S3 + CloudFront
- IaC: CloudFormation (AWS SAM)
- Libraries: boto3, bcrypt, python-geohash
- Testing: pytest

**DevOps:**
- CI/CD: GitHub Actions
- Monitoring: CloudWatch + Firebase Crashlytics
- Alerting: CloudWatch Alarms + SNS
- Distribution: TestFlight + Firebase App Distribution

### External Dependencies

- NASA FIRMS API: https://firms.modaps.eosdis.nasa.gov/
- OpenWeatherMap API (optional): https://openweathermap.org/api
- Mapbox (optional): https://www.mapbox.com/

### Glossary of Technical Terms

- **Geohash**: Sistema de geocodificación que divide el mundo en grids rectangulares
- **TTL**: Time To Live, mecanismo de DynamoDB para auto-eliminar items antiguos
- **GSI**: Global Secondary Index en DynamoDB para queries alternativas
- **CDN**: Content Delivery Network, distribución de contenido en edge locations
- **JWT**: JSON Web Token, estándar de tokens seguros
- **Bcrypt**: Algoritmo de hashing de passwords con salt automático
- **LRU**: Least Recently Used, algoritmo de cache eviction
- **Supercluster**: Library para clustering eficiente de puntos geográficos
- **GPX**: GPS Exchange Format, formato XML estándar para intercambio de datos GPS
- **Haversine**: Fórmula para calcular distancias entre coordenadas en una esfera
- **Incident Region**: Área circular de 50km de radio centrada en ubicación de login del brigadista

### References

1. NASA FIRMS Documentation: https://firms.modaps.eosdis.nasa.gov/api/
2. GeoJSON Specification (RFC 7946): https://tools.ietf.org/html/rfc7946
3. React Native Documentation: https://reactnative.dev/
4. AWS Lambda Best Practices: https://docs.aws.amazon.com/lambda/latest/dg/best-practices.html
5. DynamoDB Best Practices: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/best-practices.html

---

## Desviaciones respecto al diseno original (revision de codigo)

Lo que sigue prevalece sobre el texto anterior cuando se contradicen.

| Tema | Diseno original | Implementado |
|---|---|---|
| Entrada HTTP | "API Gateway (si se usa)", rate limit 100 req/min por IP | Lambda Function URL publicas. Cada handler valida el JWT (`backend/common/auth.py`). Sin API Gateway. |
| Vigencia del token | 24 h | 24 h (`TOKEN_TTL_HOURS`), aceptado por todos los servicios; verificado en `test_rate_limit_and_token.py`. |
| Autorizacion | Token en `Authorization: Bearer` | Igual, pero antes solo estaba descrito. Ahora: todas las rutas salvo `POST /login` lo exigen; `POST /users` solo admin; el rol se relee de la base. |
| Identidad en viento | (no especificado) | Sale del claim `user_id` del token. El header `x-user-id` provisional se elimino. |
| Rate limiting | Por usuario (100/min) | Login: por usuario normalizado e IP. Resto: 100/min por usuario sumando users, wind y weather (`check_api_rate_limit`). Escritura condicional (sin doble gasto con peticiones simultaneas). Ante errores de DynamoDB deja pasar (fail-open, decision deliberada para campo). |
| Codigo compartido | Cada Lambda con su carpeta | `common/` y dependencias (bcrypt, PyJWT) en la capa `CommonLayer` (`backend/Makefile`). |
| Consulta espacial de viento | GSI `geohash-timestamp-index`, prefijos de 5 caracteres | GSI `geohash4-timestamp-index` (clave = geohash de precision 4, igualdad exacta). Cobertura exacta del bbox, maximo 100 celdas (aprox. 2 x 2 grados), paginacion. |
| Rutas | `POST /auth/login` | `POST /login` (la Function URL ya identifica el servicio). Contrato completo en `docs/api/openapi.yaml`. |
| Tiempos | Mezcla de segundos y milisegundos | Segundos Unix en toda la API. El backend rechaza timestamps futuros (>5 min) y valores en milisegundos. |
| Reintentos del cliente | 3 intentos y se descarta | Sin tope por red, backoff hasta 5 min, caducidad a 7 dias; 4xx = fallo definitivo visible; `clientReportId` para idempotencia. |
| Datos del clima | `wind_data` | `apiData` (el servicio `weather` y el consumidor `wind` no coincidian). |
| Mapa offline | Teselas en cache | MapLibre + descarga de zonas visibles (OpenFreeMap, maximo 3000 teselas por zona). Ver `docs/adr/0001-mapa-offline.md`. |
