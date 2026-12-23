# FireAware - Especificacion v2 (POC)

Este directorio contiene las especificaciones para implementar la POC de monitoreo de incendios.
No contiene una implementacion existente.

## Fuentes de verdad

- [specs/README.md](specs/README.md): alcance, decisiones y estado de especificacion.
- [specs/requirements.md](specs/requirements.md): requisitos verificables.
- [specs/design.md](specs/design.md): arquitectura y decisiones D-1 a D-25.
- [specs/tasks.md](specs/tasks.md): plan de implementacion y trazabilidad.
- [docs/api/openapi.yaml](docs/api/openapi.yaml): contrato HTTP canonico.

## Alcance fijo

- Aplicacion Android React Native con TypeScript.
- Backend AWS con Lambda Python 3.12, DynamoDB, S3 y CloudFront.
- Datos NASA FIRMS, reportes de viento y datos meteorologicos OpenWeatherMap.
- Operacion offline con SQLite, cola de reportes y descarga de teselas.
- Region AWS `sa-east-1`.
- Fase 2 excluida: tracks, fotos, navegacion por tracks y biblioteca de tracks.

## Arquitectura de la POC

```text
App React Native (Android)
  -> Lambda Function URLs: auth, users, wind, weather
  -> DynamoDB
  -> OpenWeatherMap

App React Native
  -> CloudFront
  -> S3: fires/{REGION_CODE}/latest.geojson
  <- Lambda FIRMS programada
  <- NASA FIRMS

App React Native
  -> OpenFreeMap (solo POC)
```

## Decisiones cerradas

- Region ARG: bbox `[-73.6,-55.1,-53.6,-21.8]`, centro `[-38.4161,-63.6167]`, zona horaria `America/Argentina/Buenos_Aires`, español y km/h.
- Region de incidente: radio de 50 km, bbox circunscrito calculado por latitud y filtro Haversine final en el cliente.
- FIRMS: fuentes predeterminadas NOAA-21 y NOAA-20; propiedades minimas `source`, `acq_utc`, `confidence` y `brightness_k`.
- Deduplicacion FIRMS: coordenadas a 4 decimales y adquisicion dentro de 30 minutos.
- Falla FIRMS: conservar `latest.geojson` ante corrida sin datos validos o falla total; descartar filas invalidas individualmente.
- Viento: norte verdadero y convencion meteorologica de "desde donde sopla".
- `clientReportId`: obligatorio e idempotente.
- Cola: orden por `capturedAt`; limite de 500; migracion SQLite bloqueante con aviso; falla SQLite con advertencia persistente.
- UI: seleccion manual de region, reintento y descarte confirmado de reportes fallidos, y gestion de zonas offline.
- Login: 5 intentos fallidos por usuario normalizado y 20 por IP en 15 minutos; bloqueo de 15 minutos.
- Rendimiento: 30 mediciones por escenario, descartando 3 calentamientos y conservando los atipicos.
- Errores: `{error, message, field?}`; documentar 500/503 segun corresponda.
- Privacidad: aviso antes de usar teselas; OpenFreeMap solo para POC; ubicacion solo en reportes o como bbox.

## Documentacion historica

Las auditorias `specs/audit-backend.md` y `specs/audit-frontend.md` son snapshots historicos.
No deben usarse como fuente de verdad sin reconciliar su estado con `specs/tasks.md`,
el OpenAPI y una ejecucion posterior de pruebas.
