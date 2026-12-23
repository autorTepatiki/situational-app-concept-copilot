# Requirements Document: Fire Monitoring Application - Fase 2

## Introduction

Funcionalidad diferida de la POC (`../fire-monitoring-app/`). Se retoma cuando el corte vertical login -> mapa con focos -> reporte de viento -> modo offline este validado en campo. Se conserva la numeracion original de los requisitos para no romper referencias.

Tambien quedan para esta fase las propuestas de comunicacion sin red celular (APRS, LoRa) de `docs/ideas/`.

## Glossary

Ademas de los terminos de la Fase 1:

- **Track_Logger**: The GPS tracking component that records brigade member movement paths in GPX format
- **Photo_Manager**: The photo capture and upload management component handling camera access, metadata capture, background upload, and offline queuing
- **Track_Navigator**: Component for turn-by-turn navigation along imported GPX tracks
- **Track_Library**: Shared repository of public and verified tracks filterable by region

## Requirements

### Requirement 17: Brigade Member Track Logging

**User Story:** As a brigade member, I want to track my walk-points, so that my track is auditable and might be followed as well

#### Acceptance Criteria

1. THE Track_Logger SHALL record GPS coordinates at regular intervals (maximum 30 seconds between points) during active tracking
2. THE Track_Logger SHALL store track data in GPX (GPS Exchange Format) standard format compatible with Wikiloc
3. WHEN a tracking session is started, THE Track_Logger SHALL create a new GPX file with session metadata (start time, brigade member identifier)
4. WHEN a tracking session is completed, THE Track_Logger SHALL upload the GPX file to S3_Storage
5. THE S3_Storage SHALL organize GPX files by brigade member user profile in a dedicated track storage path
6. THE Fire_Monitoring_App SHALL associate each GPX track file with the brigade member user profile
7. THE Backend_API SHALL provide a REST endpoint for retrieving track history by brigade member identifier
8. THE Fire_Monitoring_App SHALL allow other brigade members to view and follow tracked routes on the Map_Engine
9. WHERE network connectivity is unavailable, THE Track_Logger SHALL store GPX data locally and upload when connectivity is restored
10. THE Track_Logger SHALL include elevation data in GPX output when available from device GPS

### Requirement 18: Photo Capture and Background Upload

**User Story:** As a brigade member, I want to take photos and upload them in background (using available data network if any, else, store them for later), so that I can document fires, damage, and terrain conditions

#### Acceptance Criteria

1. THE Photo_Manager SHALL request device camera permissions at first use
2. WHEN camera permissions are granted, THE Photo_Manager SHALL provide access to the device camera for photo capture
3. WHEN a photo is captured, THE Photo_Manager SHALL automatically record GPS location and timestamp as metadata
4. THE Photo_Manager SHALL allow the brigade member to input an optional text description for each photo
5. WHEN a photo is captured, THE Photo_Manager SHALL compress the image to JPEG format while preserving EXIF metadata
6. THE Photo_Manager SHALL limit individual photo file size to 10 MB after compression
7. WHERE network connectivity is available, THE Photo_Manager SHALL upload photos to S3_Storage in background mode without blocking user interface
8. WHERE network connectivity is unavailable, THE Photo_Manager SHALL queue photos in Offline_Store for later synchronization
9. WHEN network connectivity is restored, THE Photo_Manager SHALL automatically upload queued photos in chronological order
10. THE S3_Storage SHALL organize photos by brigade member user profile in a dedicated photo storage path
11. THE Fire_Monitoring_App SHALL associate each photo with the brigade member user profile
12. THE Map_Engine SHALL display photo location markers on the map using GPS coordinates from photo metadata
13. WHEN a photo location marker is tapped, THE Map_Engine SHALL display the photo thumbnail and metadata (timestamp, description, photographer)

### Requirement 19: Track Navigation and Guidance

**User Story:** As a brigade member, I want to navigate along a pre-planned track with turn-by-turn guidance, so that I can follow safe established routes during fire operations

#### Acceptance Criteria

1. THE Fire_Monitoring_App SHALL allow importing GPX files from device storage
2. THE Map_Engine SHALL display imported track as a route overlay with start/end markers and waypoints
3. WHEN navigation is activated, THE GPS_Tracker SHALL monitor user position relative to track in real-time
4. WHERE user deviates more than 50 meters from track centerline, THE Fire_Monitoring_App SHALL display deviation alert with direction to return
5. THE Fire_Monitoring_App SHALL display remaining distance to track end point
6. THE Fire_Monitoring_App SHALL calculate and display estimated time of arrival (ETA) based on current speed
7. THE Fire_Monitoring_App SHALL provide audio and vibration alerts when approaching waypoints (within 20 meters)
8. THE Fire_Monitoring_App SHALL allow navigation in offline mode using cached track data
9. THE Fire_Monitoring_App SHALL display elevation profile for imported tracks when available
10. WHERE track contains multiple segments, THE Fire_Monitoring_App SHALL allow navigation segment-by-segment

### Requirement 20: Shared Track Library

**User Story:** As a brigade member, I want to browse and download verified safe routes for my region, so that I can follow established paths and share knowledge with my team

#### Acceptance Criteria

1. THE Backend_API SHALL provide REST endpoint for uploading tracks marked as "public" or "private"
2. THE Backend_API SHALL filter available public tracks by incident region (50km radius from user location)
3. THE DynamoDB_Store SHALL store track metadata including visibility (public/private), verification status, difficulty rating, and uploader information
4. THE Fire_Monitoring_App SHALL display list of available public tracks with metadata (name, distance, duration, elevation gain, difficulty, uploader, verification status)
5. THE Fire_Monitoring_App SHALL allow downloading public tracks for offline navigation and storage
6. THE Fire_Monitoring_App SHALL allow users to mark tracks as favorites for quick access
7. WHERE a user has admin role, THE Backend_API SHALL allow marking tracks as "verified" or "recommended"
8. THE Fire_Monitoring_App SHALL display verified tracks with distinctive badge or icon
9. THE Backend_API SHALL provide endpoint for rating tracks (1-5 stars) and comments
10. THE Fire_Monitoring_App SHALL sort tracks by relevance (distance from user, verification status, rating)
