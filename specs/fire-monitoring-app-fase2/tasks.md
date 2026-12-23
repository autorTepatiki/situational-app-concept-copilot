# Implementation Plan: Fire Monitoring Application - Fase 2

Tareas diferidas de la POC. Numeracion original conservada (34-52; 43-46 nunca existieron).

Antes de empezar:
- Declarar en `AndroidManifest.xml` los permisos de camara y almacenamiento que se quitaron de la POC.
- Agregar las rutas nuevas a `docs/api/openapi.yaml` y a `backend/tests/test_contract.py`.
- Toda ruta nueva usa `authenticate` y `check_api_rate_limit` (`backend/common`).

## Tasks

### Phase 9: Brigade Member Track Logging

- [ ] 34. Implement track logger module
  - [ ] 34.1 Create track logger service
    - Implement GPS coordinate recording at 30-second intervals during active tracking
    - Store coordinates with timestamp, elevation, and accuracy metadata
    - Manage tracking session lifecycle (start, pause, resume, stop)
    - _Requirements: 17.1, 17.3_
  
  - [ ] 34.2 Implement GPX file generation
    - Generate GPX (GPS Exchange Format) files from recorded coordinates
    - Include session metadata (start time, brigade member ID, session name)
    - Format GPX for Wikiloc compatibility
    - Include elevation data when available from GPS
    - _Requirements: 17.2, 17.3, 17.10_
  
  - [ ] 34.3 Write property test for GPX format compliance
    - **Property 41: GPX Format Compliance**
    - **Validates: Requirements 17.2**
    - Test that generated GPX conforms to GPS Exchange Format standard
  
  - [ ] 34.4 Implement local GPX storage for offline mode
    - Store GPX files in local device storage when offline
    - Queue GPX files for upload when connectivity is unavailable
    - Maintain upload queue with retry logic
    - _Requirements: 17.9_
  
  - [ ] 34.5 Write property test for offline GPX queuing
    - **Property 42: Offline Track Queuing**
    - **Validates: Requirements 17.9**
    - Test that GPX files are queued correctly when offline

- [ ] 35. Implement track upload and storage backend
  - [ ] 35.1 Create Tracks DynamoDB table
    - Configure Tracks table with `track_id` partition key
    - Add `user_id-timestamp` GSI for querying user's track history
    - Store track metadata: track_id, user_id, start_time, end_time, s3_path
    - Enable encryption at rest
    - _Requirements: 17.4, 17.5, 17.6_
  
  - [ ] 35.2 Create track service Lambda function
    - Implement `POST /tracks/upload` endpoint for GPX file upload
    - Accept GPX file and associate with authenticated user_id
    - Upload GPX file to S3 in path structure: `tracks/{user_id}/{track_id}.gpx`
    - Store track metadata in Tracks DynamoDB table
    - Return track_id and confirmation within 2 seconds
    - _Requirements: 17.4, 17.5, 17.6_
  
  - [ ] 35.3 Write property test for track upload confirmation
    - **Property 43: Track Upload Confirmation**
    - **Validates: Requirements 17.4**
    - Test that GPX upload returns confirmation within 2 seconds
  
  - [ ] 35.4 Implement track retrieval endpoint
    - Implement `GET /tracks?user_id={user_id}` endpoint
    - Return list of tracks for specified user with metadata
    - Include S3 presigned URLs for GPX file download
    - Support filtering by date range
    - _Requirements: 17.7_
  
  - [ ] 35.5 Configure S3 bucket for track storage
    - Create S3 bucket or use existing S3_Storage for tracks
    - Configure bucket policy for track file access
    - Organize files by user: `tracks/{user_id}/{track_id}.gpx`
    - Enable versioning for track files
    - _Requirements: 17.5_

- [ ] 36. Implement track display on mobile
  - [ ] 36.1 Create track upload UI
    - Add "Start Tracking" and "Stop Tracking" buttons in mobile app
    - Display real-time tracking status and duration
    - Show GPX upload progress and confirmation
    - _Requirements: 17.3, 17.4_
  
  - [ ] 36.2 Implement track history view
    - Create screen for viewing user's track history
    - Display list of past tracks with metadata (date, duration, distance)
    - Allow user to select and view track on map
    - _Requirements: 17.7_
  
  - [ ] 36.3 Implement track overlay on map
    - Fetch GPX track data from backend
    - Parse GPX and render track path on Map_Engine
    - Display track as polyline overlay with distinct color
    - Support viewing other brigade members' tracks
    - _Requirements: 17.7, 17.8_
  
  - [ ] 36.4 Write property test for track display
    - **Property 44: Track Display Accuracy**
    - **Validates: Requirements 17.8**
    - Test that displayed track matches GPX coordinate data
  
  - [ ] 36.5 Implement track following feature
    - Allow user to select another brigade member's track to follow
    - Display track path with direction indicators
    - Add "Center on Track" button to focus map on selected track
    - _Requirements: 17.8_

- [ ] 37. Checkpoint - Track logging complete
  - Ensure all tests pass, ask the user if questions arise.

### Phase 10: Photo Capture and Upload

- [ ] 38. Implement backend photo service
  - [ ] 38.1 Create Photos DynamoDB table
    - Configure Photos table with `photo_id` partition key
    - Add `user_id-timestamp-index` GSI for querying user's photo history
    - Store photo metadata: photo_id, user_id, timestamp, gps_location, description, s3_path, thumbnail_path
    - Enable encryption at rest
    - _Requirements: 18.1, 18.6_
  
  - [ ] 38.2 Create photo upload Lambda function
    - Implement `POST /photos/upload` endpoint for photo upload (multipart/form-data)
    - Validate JPEG format and enforce 10MB size limit
    - Generate unique photo_id for each upload
    - Upload photo to S3 in path structure: `photos/{user_id}/{year}/{month}/{photo_id}.jpg`
    - Store metadata in Photos DynamoDB table
    - Return photo_id and confirmation within 2 seconds
    - _Requirements: 18.2, 18.3, 18.4_
  
  - [ ] 38.3 Write property test for photo upload confirmation
    - **Property 45: Photo Upload Confirmation**
    - **Validates: Requirements 18.2**
    - Test that photo upload returns confirmation within 2 seconds
  
  - [ ] 38.4 Write property test for photo metadata storage
    - **Property 46: Photo Metadata Storage**
    - **Validates: Requirements 18.6**
    - Test that all metadata fields are stored correctly in DynamoDB
  
  - [ ] 38.5 Implement automatic thumbnail generation
    - Trigger Lambda function on S3 photo upload event
    - Generate 300x300px thumbnail with 70% JPEG quality
    - Store thumbnail in S3 path: `thumbnails/{user_id}/{year}/{month}/{photo_id}_thumb.jpg`
    - Update Photos table with thumbnail path
    - _Requirements: 18.7_
  
  - [ ] 38.6 Implement photo retrieval endpoints
    - Implement `GET /photos?userId={userId}` to retrieve user's photo list
    - Implement `GET /photos/{photoId}` to retrieve single photo metadata
    - Return S3 presigned URLs for photo and thumbnail download
    - Support date range filtering
    - _Requirements: 18.13_
  
  - [ ] 38.7 Write property test for S3 path structure
    - **Property 47: S3 Photo Path Structure**
    - **Validates: Requirements 18.3**
    - Test that S3 paths follow correct year/month structure

- [ ] 39. Implement mobile photo manager
  - [ ] 39.1 Create Photo Manager module
    - Implement photo capture using react-native-image-picker
    - Request camera permissions on iOS and Android
    - Handle permission denial scenarios
    - _Requirements: 18.1, 18.8_
  
  - [ ] 39.2 Write property test for camera permission request
    - **Property 48: Camera Permission Request**
    - **Validates: Requirements 18.8**
    - Test that camera access requires explicit permission
  
  - [ ] 39.3 Implement JPEG compression
    - Compress captured photos using react-native-image-resizer
    - Target 85% JPEG quality with max dimension 2048px
    - Preserve EXIF metadata during compression
    - Ensure post-compression size is under 10MB
    - _Requirements: 18.4, 18.5_
  
  - [ ] 39.4 Write property test for JPEG compression
    - **Property 49: JPEG Compression Quality**
    - **Validates: Requirements 18.5**
    - Test that compression preserves EXIF metadata
  
  - [ ] 39.5 Implement automatic metadata capture
    - Extract GPS location from GPS_Tracker service at capture time
    - Extract timestamp from GPS_Tracker service
    - Store metadata with photo
    - _Requirements: 18.6_
  
  - [ ] 39.6 Write property test for metadata capture
    - **Property 50: Photo Metadata Capture**
    - **Validates: Requirements 18.6**
    - Test that GPS and timestamp are captured correctly
  
  - [ ] 39.7 Implement optional description field
    - Add text input for photo description in UI
    - Limit description to 500 characters
    - Make description optional
    - _Requirements: 18.6_
  
  - [ ] 39.8 Validate file size before upload
    - Check compressed photo size before upload
    - Reject photos exceeding 10MB with user-friendly message
    - Suggest re-capture or quality reduction
    - _Requirements: 18.4_

- [ ] 40. Implement photo background upload and offline queue
  - [ ] 40.1 Implement background upload service
    - Use react-native-background-upload for iOS and Android
    - Upload photos in background when app is inactive
    - Display upload progress notification
    - _Requirements: 18.9_
  
  - [ ] 40.2 Write property test for background upload
    - **Property 51: Background Photo Upload**
    - **Validates: Requirements 18.9**
    - Test that upload continues when app is in background
  
  - [ ] 40.3 Create offline photo upload queue
    - Create PhotoUploadQueue table in SQLite
    - Queue photos when offline with metadata
    - Store local file path for queued photos
    - Display queue status in UI (pending, uploading, complete)
    - _Requirements: 18.10_
  
  - [ ] 40.4 Write property test for offline photo queuing
    - **Property 52: Offline Photo Queuing**
    - **Validates: Requirements 18.10**
    - Test that photos are queued correctly when offline
  
  - [ ] 40.5 Implement connectivity-based synchronization
    - Detect connectivity restore using @react-native-community/netinfo
    - Automatically sync queued photos on connectivity restore
    - Upload photos in chronological order (oldest first)
    - _Requirements: 18.11_
  
  - [ ] 40.6 Write property test for chronological sync order
    - **Property 53: Photo Sync Chronological Order**
    - **Validates: Requirements 18.11**
    - Test that queued photos are uploaded oldest-first
  
  - [ ] 40.7 Implement retry logic for failed uploads
    - Retry failed uploads up to 3 times
    - Use exponential backoff: 30s, 60s, 120s
    - Remove from queue after successful upload
    - Mark as failed after 3 retries
    - _Requirements: 18.12_

- [ ] 41. Implement photo display on map
  - [ ] 41.1 Add photo marker layer to Map_Engine
    - Fetch user's photos from backend
    - Display photo markers on map using GPS coordinates from metadata
    - Use camera icon for photo markers
    - Make photo layer independently toggleable
    - _Requirements: 18.13_
  
  - [ ] 41.2 Implement tap handler for photo markers
    - Display photo thumbnail and metadata on marker tap
    - Show capture timestamp, description, and location
    - Add button to view full-size photo
    - _Requirements: 18.13_
  
  - [ ] 41.3 Write property test for photo map marker display
    - **Property 54: Photo Map Marker Display**
    - **Validates: Requirements 18.13**
    - Test that photo markers appear at correct GPS coordinates
  
  - [ ] 41.4 Write property test for photo marker metadata
    - **Property 55: Photo Marker Metadata Display**
    - **Validates: Requirements 18.13**
    - Test that tapping photo marker displays correct metadata
  
  - [ ] 41.5 Implement camera access from app
    - Add camera button to map UI
    - Launch camera capture flow from button tap
    - Display photo capture UI with description input
    - Show upload progress after capture
    - _Requirements: 18.1_
  
  - [ ] 41.6 Implement user photo gallery
    - Create screen for viewing user's photo history
    - Display thumbnails in grid layout
    - Show photo metadata (date, location, description)
    - Allow selection to view full-size photo
    - Allow selection to view photo location on map
    - _Requirements: 18.13_

- [ ] 42. Checkpoint - Photo capture and upload complete
  - Ensure all tests pass, ask the user if questions arise.

### Phase 12: Track Navigation and Shared Library

- [ ] 47. Implement Track Navigator Module
  - [ ] 47.1 Implement GPX import from device storage
    - Use react-native-fs to access device file system
    - Implement file picker for selecting GPX files
    - Validate GPX file format before import
    - Handle import errors with user-friendly messages
    - _Requirements: 19.1_
  
  - [ ] 47.2 Implement GPX parsing and validation
    - Use xml2js library to parse GPX XML structure
    - Extract track points (trkpt) with latitude, longitude, elevation, timestamp
    - Extract waypoints (wpt) with metadata
    - Validate required GPX elements (trk, trkseg, trkpt)
    - Store parsed track data in app state
    - _Requirements: 19.1, 19.2_
  
  - [ ] 47.3 Write property test for GPX import validation
    - **Property 56: GPX Import Validation**
    - **Validates: Requirements 19.1**
    - Test that valid GPX files are imported correctly
  
  - [ ] 47.4 Implement track deviation calculation
    - Calculate perpendicular distance from user position to track centerline
    - Use Haversine formula for distance calculation
    - Find nearest track segment to current position
    - Calculate cross-track distance using spherical geometry
    - _Requirements: 19.3, 19.4_
  
  - [ ] 47.5 Implement deviation alerts
    - Monitor deviation distance in real-time during navigation
    - Trigger alert when deviation exceeds 50 meters
    - Calculate direction vector to return to nearest track point
    - Display visual alert with return direction arrow
    - Trigger audio notification and vibration
    - _Requirements: 19.4_
  
  - [ ] 47.6 Write property test for deviation calculation accuracy
    - **Property 57: Track Deviation Calculation**
    - **Validates: Requirements 19.4**
    - Test that deviation calculation is accurate within 5 meters
  
  - [ ] 47.7 Implement distance and ETA calculation
    - Calculate remaining distance along track from current position
    - Sum distances of remaining track segments using Haversine
    - Calculate rolling average speed from last 10 position updates
    - Compute ETA based on average speed and remaining distance
    - Update distance and ETA every 5 seconds during navigation
    - _Requirements: 19.5, 19.6_
  
  - [ ] 47.8 Write property test for ETA calculation
    - **Property 58: ETA Calculation Accuracy**
    - **Validates: Requirements 19.6**
    - Test that ETA updates correctly as position changes
  
  - [ ] 47.9 Implement waypoint proximity detection
    - Monitor distance to upcoming waypoints during navigation
    - Calculate distance to next waypoint using Haversine
    - Trigger proximity alert when within 20 meters of waypoint
    - Display waypoint name and description when approaching
    - _Requirements: 19.7_
  
  - [ ] 47.10 Implement waypoint audio and vibration alerts
    - Play audio notification when approaching waypoint (20m threshold)
    - Trigger device vibration pattern
    - Display on-screen notification with waypoint information
    - _Requirements: 19.7_
  
  - [ ] 47.11 Implement elevation profile display
    - Extract elevation data from GPX track points
    - Generate elevation profile chart
    - Display elevation vs distance graph
    - Show current position on elevation profile
    - Handle tracks without elevation data gracefully
    - _Requirements: 19.9_
  
  - [ ] 47.12 Implement multi-segment navigation
    - Detect tracks with multiple trkseg elements
    - Allow user to select specific segment for navigation
    - Display segment list with start/end points
    - Support switching between segments during navigation
    - _Requirements: 19.10_

- [ ] 48. Implement Track Navigation UI
  - [ ] 48.1 Create track selection and import UI
    - Add "Import Track" button to navigation screen
    - Implement file picker dialog for GPX selection
    - Display imported track metadata (name, distance, duration)
    - Show track import confirmation message
    - _Requirements: 19.1_
  
  - [ ] 48.2 Implement track overlay on map
    - Render imported track as polyline on Map_Engine
    - Display start marker (green flag) and end marker (checkered flag)
    - Display waypoint markers along track with icons
    - Use distinct color for navigation track (blue)
    - Support toggling track visibility
    - _Requirements: 19.2_
  
  - [ ] 48.3 Implement navigation control panel
    - Create floating panel displaying navigation metrics
    - Show remaining distance to destination
    - Show estimated time of arrival (ETA)
    - Show current speed
    - Show current elevation (when available)
    - Update all metrics in real-time every 5 seconds
    - _Requirements: 19.5, 19.6, 19.9_
  
  - [ ] 48.4 Implement deviation indicator UI
    - Display deviation distance in navigation panel
    - Show visual warning when deviation exceeds 50 meters
    - Display directional arrow pointing back to track
    - Use color coding: green (<25m), yellow (25-50m), red (>50m)
    - _Requirements: 19.4_
  
  - [ ] 48.5 Implement navigation controls
    - Add "Start Navigation" button to begin track following
    - Add "Pause" button to pause navigation tracking
    - Add "Stop" button to end navigation session
    - Add "Resume" button to continue paused navigation
    - Display navigation status (active, paused, stopped)
    - _Requirements: 19.3_
  
  - [ ] 48.6 Implement segment navigation UI
    - Display segment selector for multi-segment tracks
    - Show segment details (distance, elevation change)
    - Allow switching between segments
    - Highlight active segment on map
    - _Requirements: 19.10_
  
  - [ ] 48.7 Write property test for navigation UI state consistency
    - **Property 59: Navigation UI State Consistency**
    - **Validates: Requirements 19.3**
    - Test that UI state matches navigation service state
  
  - [ ] 48.8 Implement offline navigation support
    - Cache imported track data in local SQLite database
    - Display cached tracks in track library
    - Allow navigation with cached tracks when offline
    - Show offline indicator during offline navigation
    - _Requirements: 19.8_

- [ ] 49. Implement Backend Track Library Service
  - [ ] 49.1 Update Tracks DynamoDB table schema
    - Add `visibility` field (public/private) to Tracks table
    - Add `verified` boolean field for admin verification
    - Add `difficulty_rating` field (1-5 scale)
    - Add `avg_rating` field for aggregated user ratings
    - Add `rating_count` field to track number of ratings
    - Add `favorite_count` field to track popularity
    - Add `region_geohash` field for spatial filtering
    - _Requirements: 20.3, 20.7_
  
  - [ ] 49.2 Create GSI for public track queries
    - Create `visibility-region-rating-index` GSI
    - Partition key: visibility (public/private)
    - Sort key: composite of region_geohash + avg_rating
    - Enable efficient queries for public tracks by region
    - _Requirements: 20.2, 20.10_
  
  - [ ] 49.3 Update track upload endpoint
    - Modify `POST /tracks/upload` to accept visibility parameter
    - Validate visibility field (public/private)
    - Calculate and store region_geohash from track start coordinates
    - Return track_id and confirmation
    - _Requirements: 20.1_
  
  - [ ] 49.4 Implement public tracks retrieval endpoint
    - Create `GET /tracks/public` endpoint
    - Accept query parameters: region (lat/lon), radius (default 50km)
    - Filter tracks by region using geohash-based spatial query
    - Support filtering by difficulty_rating
    - Return track metadata including verification status and ratings
    - Sort results by relevance (distance, verification, rating)
    - _Requirements: 20.2, 20.4, 20.10_
  
  - [ ] 49.5 Write property test for public track filtering
    - **Property 60: Public Track Region Filtering**
    - **Validates: Requirements 20.2**
    - Test that only tracks within specified region are returned
  
  - [ ] 49.6 Implement track verification endpoint
    - Create `PUT /tracks/{trackId}/verify` endpoint (admin only)
    - Verify user has admin role from authentication token
    - Update track verified status to true
    - Return 403 Forbidden if user lacks admin role
    - _Requirements: 20.7_
  
  - [ ] 49.7 Write property test for admin authorization
    - **Property 61: Admin Authorization Check**
    - **Validates: Requirements 20.7**
    - Test that only admin users can verify tracks
  
  - [ ] 49.8 Implement track rating endpoint
    - Create `POST /tracks/{trackId}/rating` endpoint
    - Accept rating value (1-5 stars) and optional comment
    - Store individual ratings in Ratings DynamoDB table
    - Recalculate avg_rating and rating_count for track
    - Update Tracks table with new aggregated values
    - _Requirements: 20.9_
  
  - [ ] 49.9 Write property test for rating aggregation
    - **Property 62: Track Rating Aggregation**
    - **Validates: Requirements 20.9**
    - Test that average rating is calculated correctly
  
  - [ ] 49.10 Implement track favorites endpoint
    - Create `POST /tracks/{trackId}/favorite` endpoint
    - Store favorite in UserFavorites DynamoDB table
    - Increment favorite_count in Tracks table
    - Create `DELETE /tracks/{trackId}/favorite` for unfavoriting
    - Decrement favorite_count on unfavorite
    - _Requirements: 20.6_

- [ ] 50. Implement Mobile Track Library Client
  - [ ] 50.1 Create Track Library API client module
    - Implement client for `GET /tracks/public` endpoint
    - Implement client for `GET /tracks/{trackId}` endpoint
    - Implement client for `POST /tracks/{trackId}/rating` endpoint
    - Implement client for `POST /tracks/{trackId}/favorite` endpoint
    - Handle authentication tokens in API requests
    - _Requirements: 20.4, 20.6, 20.9_
  
  - [ ] 50.2 Create local track library tables
    - Create `FavoriteTracks` SQLite table (track_id, user_id, timestamp)
    - Create `ImportedTracks` SQLite table (track_id, name, metadata, gpx_data, cached_at)
    - Create `TrackRatings` SQLite table for offline rating queue
    - _Requirements: 20.5, 20.6_
  
  - [ ] 50.3 Implement track library browse UI
    - Create Track Library screen with track list
    - Display track cards with metadata (name, distance, duration, elevation)
    - Show verification badge for verified tracks
    - Display average rating with star icons
    - Show favorite indicator for favorited tracks
    - _Requirements: 20.4, 20.8_
  
  - [ ] 50.4 Write property test for verified track badges
    - **Property 63: Verified Track Badge Display**
    - **Validates: Requirements 20.8**
    - Test that verified tracks display distinctive badge
  
  - [ ] 50.5 Implement track filtering and sorting
    - Add filter controls for difficulty rating
    - Add filter for verified tracks only
    - Add filter for favorited tracks
    - Sort tracks by distance from user location (default)
    - Sort by rating (highest first)
    - Sort by upload date (newest first)
    - _Requirements: 20.10_
  
  - [ ] 50.6 Implement track download for offline use
    - Add "Download" button to track detail view
    - Fetch GPX data from backend
    - Store GPX data in ImportedTracks SQLite table
    - Display download progress indicator
    - Show "Downloaded" badge on cached tracks
    - Allow navigation with downloaded tracks when offline
    - _Requirements: 20.5_
  
  - [ ] 50.7 Write property test for offline track download
    - **Property 64: Offline Track Download**
    - **Validates: Requirements 20.5**
    - Test that downloaded tracks are accessible offline
  
  - [ ] 50.8 Implement favorites system
    - Add heart icon to track cards for favoriting
    - Toggle favorite status on tap
    - Sync favorites to backend when online
    - Store favorites locally in FavoriteTracks table
    - Display favorited tracks in separate "Favorites" tab
    - _Requirements: 20.6_
  
  - [ ] 50.9 Write property test for favorite synchronization
    - **Property 65: Favorite Sync**
    - **Validates: Requirements 20.6**
    - Test that favorites are synced correctly when online
  
  - [ ] 50.10 Implement rating system
    - Add rating UI to track detail view
    - Display 5-star rating input
    - Add optional comment text field
    - Submit rating to backend when online
    - Queue rating locally when offline for later sync
    - Display user's previous rating if exists
    - _Requirements: 20.9_
  
  - [ ] 50.11 Write property test for rating submission
    - **Property 66: Track Rating Submission**
    - **Validates: Requirements 20.9**
    - Test that ratings are submitted and queued correctly

- [ ] 51. Implement Track Library Integration
  - [ ] 51.1 Integrate Track Library with Map_Engine
    - Add "Browse Tracks" button to map screen
    - Display track preview on map when selected from library
    - Show track start/end markers and route overlay
    - Add "Start Navigation" button for selected track
    - _Requirements: 20.4_
  
  - [ ] 51.2 Integrate Track Navigator with downloaded tracks
    - Load downloaded tracks from ImportedTracks table
    - Parse cached GPX data for navigation
    - Support navigation with locally cached tracks
    - Display "Offline" indicator when using cached track
    - _Requirements: 20.5_
  
  - [ ] 51.3 Implement sync for favorites and ratings
    - Detect connectivity restoration
    - Upload queued favorites to backend
    - Upload queued ratings to backend
    - Use exponential backoff for failed syncs (5s, 10s, 20s)
    - Remove from queue after successful upload
    - _Requirements: 20.6, 20.9_
  
  - [ ] 51.4 Write property test for end-to-end track flow
    - **Property 67: End-to-End Track Flow**
    - **Validates: Requirements 20.4, 20.5**
    - Test complete flow: browse → download → navigate
  
  - [ ] 51.5 Implement track notifications
    - Subscribe to new verified tracks in user's incident region
    - Display push notification when new verified track is published
    - Show badge count on Track Library tab
    - _Requirements: 20.8_
  
  - [ ] 51.6 Implement track upload from app
    - Add "Share Track" button to track history view
    - Allow user to mark personal track as public or private
    - Upload personal track to public library when marked public
    - Display upload progress and confirmation
    - _Requirements: 20.1_

- [ ] 52. Checkpoint - Track navigation and library complete
  - Ensure all tests pass, ask the user if questions arise.
