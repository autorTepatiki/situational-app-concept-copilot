> **AVISO:** esta especificacion v1 fue reemplazada por [`../fire-monitoring-app-v2`](../fire-monitoring-app-v2/) para la POC y se conserva solo como historial.

# Requirements Document

## Introduction

The Fire Monitoring Application is a cross-platform mobile application designed for wildfire brigade members (brigadistas) to monitor active fires, report wind conditions using sensor-assisted measurements, and access critical fire data in offline mode. The system integrates with an existing Python backend that ingests FIRMS (Fire Information for Resource Management System) data every 30 minutes, stores it in S3, and serves it via CloudFront. The application provides multi-layer mapping capabilities, real-time GPS tracking, and wind data reporting with device sensor calibration.

## Glossary

- **Fire_Monitoring_App**: The cross-platform mobile application (React Native) for wildfire brigade members
- **Backend_API**: The Python Lambda-based REST API system handling authentication, user management, and wind data
- **FIRMS_System**: NASA's Fire Information for Resource Management System providing satellite fire detection data
- **Wind_Reporter**: The sensor-assisted wind reporting module using device accelerometer and compass
- **Map_Engine**: The multi-layer mapping component displaying fires, wind data, and GPS tracking
- **Offline_Store**: The local data storage system enabling offline operation
- **Auth_Service**: The authentication and authorization service managing user sessions
- **DynamoDB_Store**: AWS DynamoDB database storing user data and wind reports
- **S3_Storage**: AWS S3 bucket storing FIRMS data and serving via CloudFront
- **Calibration_Module**: The component handling device sensor calibration for wind measurements
- **GPS_Tracker**: The GPS location tracking component
- **Region_Config**: The configuration system enabling AWS region deployment parametrization
- **Incident_Region**: The geographic area within 50km radius from brigade member's login location

## Requirements

### Requirement 1: User Authentication

**User Story:** As a brigade member, I want to securely log in to the application, so that I can access fire monitoring features and report wind data

#### Acceptance Criteria

1. THE Auth_Service SHALL provide a REST endpoint for user login accepting username and password
2. WHEN a user submits valid credentials, THE Auth_Service SHALL return a session token within 2 seconds
3. WHEN a user submits invalid credentials, THE Auth_Service SHALL return an authentication error code
4. THE Auth_Service SHALL store user credentials securely in DynamoDB_Store using encrypted password hashing
5. WHEN a session token expires, THE Fire_Monitoring_App SHALL prompt the user to re-authenticate
6. THE Fire_Monitoring_App SHALL persist session tokens securely in device storage between app launches

### Requirement 2: User Management

**User Story:** As an administrator, I want to manage brigade member accounts, so that I can control access to the application

#### Acceptance Criteria

1. THE Backend_API SHALL provide a REST endpoint for creating new user accounts
2. THE Backend_API SHALL provide a REST endpoint for updating user profile information
3. THE Backend_API SHALL provide a REST endpoint for retrieving user account details
4. WHEN a user account is created, THE Backend_API SHALL validate required fields (username, password, role)
5. THE DynamoDB_Store SHALL store user profile data with unique user identifiers

### Requirement 3: FIRMS Data Integration

**User Story:** As a brigade member, I want to see current fire locations from satellite data, so that I can monitor active fires in my region

#### Acceptance Criteria

1. THE FIRMS_System SHALL ingest satellite fire detection data every 30 minutes from NASA FIRMS API
2. WHEN FIRMS data is ingested, THE Backend_API SHALL store the data in S3_Storage in GeoJSON format
3. THE S3_Storage SHALL serve FIRMS data via CloudFront CDN for low-latency access
4. THE Fire_Monitoring_App SHALL request FIRMS data from CloudFront endpoint at application launch
5. WHEN new FIRMS data is available, THE Fire_Monitoring_App SHALL refresh the map display within 5 seconds
6. THE Offline_Store SHALL cache the most recent FIRMS data for offline access
7. WHERE network connectivity is unavailable, THE Fire_Monitoring_App SHALL display cached FIRMS data with a timestamp indicator

### Requirement 4: Wind Data Reporting

**User Story:** As a brigade member, I want to report wind conditions using my device sensors, so that other brigade members can see real-time wind data

#### Acceptance Criteria

1. THE Wind_Reporter SHALL access device accelerometer and compass sensors for wind measurement
2. WHEN the user initiates wind reporting, THE Wind_Reporter SHALL display sensor calibration instructions
3. THE Calibration_Module SHALL guide the user through device orientation calibration before measurement
4. WHEN calibration is complete, THE Wind_Reporter SHALL collect wind direction from compass readings
5. THE Wind_Reporter SHALL allow the user to input estimated wind speed in kilometers per hour
6. WHEN a wind report is submitted, THE Fire_Monitoring_App SHALL send the report to Backend_API REST endpoint
7. THE Backend_API SHALL store wind reports in DynamoDB_Store with timestamp, location, direction, and speed
8. WHEN a wind report is successfully saved, THE Backend_API SHALL return a confirmation code within 2 seconds
9. IF network connectivity is unavailable, THEN THE Offline_Store SHALL queue wind reports for transmission when connectivity is restored

### Requirement 5: Wind Data Retrieval

**User Story:** As a brigade member, I want to see wind reports from other brigade members and weather APIs, so that I can understand current wind conditions

#### Acceptance Criteria

1. THE Backend_API SHALL provide a REST endpoint for retrieving wind reports within a specified geographic bounding box
2. WHEN wind data is requested, THE Backend_API SHALL return reports from the last 6 hours
3. THE Backend_API SHALL integrate with external weather API services for supplementary wind data
4. THE Fire_Monitoring_App SHALL request wind data for the current map viewport every 5 minutes
5. WHERE network connectivity is available, THE Fire_Monitoring_App SHALL display user-reported wind data and API wind data as distinct layers
6. THE Offline_Store SHALL cache retrieved wind data for offline viewing

### Requirement 6: Multi-Layer Map Display

**User Story:** As a brigade member, I want to view fires, wind data, and my location on a map, so that I can navigate and assess fire conditions

#### Acceptance Criteria

1. THE Map_Engine SHALL display a base map layer supporting offline tile caching
2. THE Map_Engine SHALL overlay FIRMS fire detection data as a distinct layer with fire icons
3. THE Map_Engine SHALL overlay user-reported wind data as a distinct layer with directional arrows
4. THE Map_Engine SHALL overlay API-sourced wind data as a distinct layer with distinct visual markers
5. THE Map_Engine SHALL display GPS location tracking as a real-time position marker
6. THE Fire_Monitoring_App SHALL allow the user to toggle visibility of each map layer independently
7. WHEN a fire icon is tapped, THE Map_Engine SHALL display fire metadata (detection time, confidence level, brightness)
8. WHEN a wind arrow is tapped, THE Map_Engine SHALL display wind report details (reporter, time, speed, direction)

### Requirement 7: Offline Mode Operation

**User Story:** As a brigade member working in remote areas, I want to use the application without network connectivity, so that I can access critical data in the field

#### Acceptance Criteria

1. THE Offline_Store SHALL cache base map tiles for user-defined geographic regions
2. WHERE network connectivity is unavailable, THE Fire_Monitoring_App SHALL display cached FIRMS data with last update timestamp
3. WHERE network connectivity is unavailable, THE Fire_Monitoring_App SHALL display cached wind data with last update timestamp
4. WHERE network connectivity is unavailable, THE GPS_Tracker SHALL continue tracking user location
5. WHERE network connectivity is unavailable, THE Fire_Monitoring_App SHALL queue outgoing wind reports in Offline_Store
6. WHEN network connectivity is restored, THE Fire_Monitoring_App SHALL synchronize queued wind reports to Backend_API within 10 seconds
7. THE Fire_Monitoring_App SHALL display network connectivity status indicator in the user interface

### Requirement 8: GPS Location Tracking

**User Story:** As a brigade member, I want to track my location on the map, so that I can navigate to fire locations and share my position

#### Acceptance Criteria

1. THE GPS_Tracker SHALL request device location permissions at first application launch
2. WHEN location permissions are granted, THE GPS_Tracker SHALL begin continuous location tracking
3. THE GPS_Tracker SHALL update user location on the map every 5 seconds
4. THE Map_Engine SHALL center the map on user location when the location button is tapped
5. THE Fire_Monitoring_App SHALL display location accuracy indicator (GPS signal strength)
6. WHILE the application is in background mode, THE GPS_Tracker SHALL continue tracking location
7. THE Fire_Monitoring_App SHALL allow the user to enable or disable background location tracking in settings

### Requirement 9: Cross-Platform Mobile Development

**User Story:** As a development team, we want to build the application for both iOS and Android, so that all brigade members can use it regardless of device

#### Acceptance Criteria

1. THE Fire_Monitoring_App SHALL be developed using the React Native framework (decision tomada; Flutter descartado)
2. THE Fire_Monitoring_App SHALL minimize platform-specific native code to less than 10% of codebase
3. THE Fire_Monitoring_App SHALL support iOS version 13.0 and above
4. THE Fire_Monitoring_App SHALL support Android version 8.0 (API level 26) and above
5. WHERE platform-specific sensor APIs differ, THE Fire_Monitoring_App SHALL abstract sensor access through a unified interface
6. THE Fire_Monitoring_App SHALL maintain consistent user interface design across iOS and Android platforms

### Requirement 10: AWS Region Deployment Configuration

**User Story:** As a system administrator, I want to configure the application for different AWS regions, so that the system can be deployed internationally or regionally

#### Acceptance Criteria

1. THE Region_Config SHALL define AWS region-specific parameters (region identifier, timezone, language)
2. THE Fire_Monitoring_App SHALL initialize with Argentina AWS region configuration as the default
3. WHERE a different AWS region is selected, THE Region_Config SHALL load the corresponding parameter set
4. THE Backend_API SHALL deploy to the specified AWS region with region-specific resource naming
5. THE Fire_Monitoring_App SHALL display temperature and wind speed units according to Region_Config preferences

### Requirement 11: Incident Region Data Focalization

**User Story:** As a brigade member, I want to see data focused on my incident region (50km radius from my location when I login), so that I only see relevant fires and wind data for my current situation

#### Acceptance Criteria

1. WHEN a brigade member logs in, THE Fire_Monitoring_App SHALL capture the GPS location as the Incident_Region center point
2. THE Incident_Region SHALL be defined as a 50km radius from the login location
3. THE FIRMS_System SHALL filter satellite fire detection data to only include fires within the Incident_Region
4. THE Map_Engine SHALL center the initial map view on the Incident_Region center point
5. THE Backend_API SHALL return only wind reports within the Incident_Region when wind data is requested
6. THE Fire_Monitoring_App SHALL display a visual indicator of the Incident_Region boundary on the map
7. WHERE the brigade member moves beyond the Incident_Region boundary, THE Fire_Monitoring_App SHALL prompt to update the Incident_Region center point

### Requirement 12: Backend Infrastructure

**User Story:** As a DevOps engineer, I want the backend deployed on AWS with Infrastructure as Code, so that the system is reproducible and maintainable

#### Acceptance Criteria

1. THE Backend_API SHALL be deployed as AWS Lambda functions in Python
2. THE Backend_API SHALL use DynamoDB_Store for data persistence without API Gateway
3. THE Backend_API SHALL be provisioned using AWS CloudFormation templates
4. THE FIRMS_System SHALL execute data ingestion as a scheduled Lambda function every 30 minutes
5. THE S3_Storage SHALL be configured with CloudFront distribution for content delivery
6. THE Backend_API SHALL implement Lambda function URLs for direct HTTP endpoint access

### Requirement 13: Device Sensor Calibration

**User Story:** As a brigade member, I want clear guidance on calibrating my device sensors, so that my wind reports are accurate

#### Acceptance Criteria

1. WHEN wind reporting is initiated, THE Calibration_Module SHALL display step-by-step calibration instructions
2. THE Calibration_Module SHALL instruct the user to hold the device flat and level
3. THE Calibration_Module SHALL instruct the user to orient the device top edge toward wind direction
4. THE Calibration_Module SHALL display real-time compass heading in degrees during calibration
5. WHEN the user confirms calibration, THE Calibration_Module SHALL record the reference orientation
6. IF accelerometer readings indicate device tilt exceeds 15 degrees, THEN THE Calibration_Module SHALL display a warning message
7. THE Wind_Reporter SHALL calculate wind direction relative to calibrated reference orientation

### Requirement 14: Data Synchronization

**User Story:** As a brigade member, I want my offline actions synchronized when I regain connectivity, so that my reports reach the system

#### Acceptance Criteria

1. WHEN network connectivity is restored, THE Fire_Monitoring_App SHALL detect connectivity change within 5 seconds
2. WHEN connectivity is detected, THE Fire_Monitoring_App SHALL retrieve queued wind reports from Offline_Store
3. THE Fire_Monitoring_App SHALL transmit queued wind reports to Backend_API in chronological order
4. WHEN a queued report is successfully transmitted, THE Fire_Monitoring_App SHALL remove it from Offline_Store
5. IF transmission of a queued report fails, THEN THE Fire_Monitoring_App SHALL retry transmission after 30 seconds
6. THE Fire_Monitoring_App SHALL limit synchronization retries to 3 attempts per report
7. THE Fire_Monitoring_App SHALL display synchronization status (pending, syncing, complete) in the user interface

### Requirement 15: Map Performance

**User Story:** As a brigade member, I want the map to respond quickly to my interactions, so that I can efficiently navigate fire zones

#### Acceptance Criteria

1. THE Map_Engine SHALL render initial map view within 3 seconds of application launch
2. WHEN the user pans the map, THE Map_Engine SHALL update the viewport within 100 milliseconds
3. WHEN the user zooms the map, THE Map_Engine SHALL render the new zoom level within 200 milliseconds
4. THE Map_Engine SHALL load and display new map tiles within 1 second when network connectivity is available
5. THE Map_Engine SHALL limit concurrent fire icon rendering to 1000 visible icons for performance
6. WHERE more than 1000 fires exist in the viewport, THE Map_Engine SHALL cluster fire icons with count indicators

### Requirement 16: Security and Privacy

**User Story:** As a brigade member, I want my data protected and my privacy respected, so that I can trust the application

#### Acceptance Criteria

1. THE Auth_Service SHALL hash passwords using bcrypt or equivalent algorithm with minimum 10 rounds
2. THE Backend_API SHALL validate and sanitize all incoming request parameters
3. THE Fire_Monitoring_App SHALL transmit all API requests over HTTPS protocol
4. THE Fire_Monitoring_App SHALL not store plaintext passwords in device storage
5. THE GPS_Tracker SHALL only share user location when the user is actively reporting wind data or has enabled tracking
6. THE Backend_API SHALL implement rate limiting to prevent abuse (maximum 100 requests per minute per user)
7. THE DynamoDB_Store SHALL encrypt data at rest using AWS managed encryption keys
8. THE Backend_API SHALL require a valid JWT (HS256, with expiration) on every endpoint except login, because Lambda Function URLs are publicly reachable
9. THE Backend_API SHALL identify the author of a wind report from the token, never from client-supplied headers or fields
10. THE Backend_API SHALL restrict user creation to administrators and SHALL allow a non-administrator to read or rename only their own account, never change a role
11. THE Auth_Service SHALL limit login attempts per username and per source IP and respond 429 when exceeded
12. THE Fire_Monitoring_App SHALL refuse to start a release build with a non-HTTPS API URL

### Requirements 17-20: movidos a Fase 2

Track logging (17), captura y subida de fotos (18), navegacion por tracks (19) y biblioteca compartida de tracks (20) se movieron a `.kiro/specs/fire-monitoring-app-fase2/requirements.md`. No forman parte del alcance de la POC.
