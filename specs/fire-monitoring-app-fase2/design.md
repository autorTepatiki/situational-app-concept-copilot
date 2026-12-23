# Design Document: Fire Monitoring Application - Fase 2

El diseno de estos componentes esta en `../fire-monitoring-app/design.md` (secciones Track Logger, Photo Manager, Track Navigator y Track Library, y las tablas Tracks, Photos, TrackFavorites y TrackRatings). Al retomarlos, mover aqui esas secciones y revisarlas contra la arquitectura actual: Function URLs con JWT (`backend/common/auth.py`), limite por usuario, capa `CommonLayer`, mapa MapLibre (marcadores como `Marker` o capas `GeoJSONSource`) y contrato en `docs/api/openapi.yaml`.
