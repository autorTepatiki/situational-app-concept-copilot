# Diseno v2: Fire Monitoring (POC)

Este documento registra decisiones y componentes de la POC. El contrato HTTP esta solo en `docs/api/openapi.yaml`.
El detalle de Fase 2 (tracks, fotos, navegacion, biblioteca) esta en `../fire-monitoring-app-fase2/design.md`.
Los IDs `AUTH-n`, `WIND-n`, etc. remiten a `requirements.md`.

## Arquitectura

```
App RN (Android) ── HTTPS ──> Lambda Function URL: auth | users | wind | weather ──> DynamoDB
      │                                                                   └──> OpenWeatherMap (cache 5 min)
      └── HTTPS ──> CloudFront ──> S3  fires/{REGION}/latest.geojson  <── Lambda ingesta (cada 30 min) <── NASA FIRMS
      └── teselas ──> OpenFreeMap (POC)
```

Principios: offline primero; el servidor no guarda estado de la sesion de campo (la region de incidente vive en el dispositivo);
una sola fuente de verdad por tema (contrato en OpenAPI, decisiones en este archivo).

## Decisiones

Estado: **Implementada** (ya esta en el codigo), **Confirmada** (decidida por el responsable del proyecto, pendiente de implementar), **Propuesta** (falta confirmar, ver `README.md`).

### D-1 Contrato unico. Implementada
`openapi.yaml` manda. Rutas: `POST /login`, `/users`, `/users/{userId}`, `/wind/reports`, `/weather/wind`; cada servicio con su Function URL.
Formato de error plano `{error, message, field?}` (el anidado `{error:{code,details}}` de v1 se descarta).
`backend/tests/test_contract.py` valida el archivo contra el backend, y desde las correcciones de la auditoria tambien la forma del error (400, 401, 403, 404, 409, 429, 503, 500). Todos los handlers usan `common/errors.py`; el 429 declara `retry_after`. Todo cambio de API empieza en ese archivo.

### D-2 Sesion sin renovacion. Implementada
Un token de 24 h por login. No existen `/auth/refresh` ni `DELETE /users`. Al vencer, la App muestra el login; la Cola se conserva (SYNC-6).
Motivo: la App no guarda la contrasena (AUTH-5), asi que renovar en silencio exigiria otro mecanismo. Riesgo: un turno de campo de mas de 24 h sin
red ni login obliga a iniciar sesion al volver la senal.

### D-3 Norte verdadero. Confirmada
`direction` es el rumbo verdadero desde el que sopla el viento. Motivo: `apiData` (OpenWeatherMap `wind.deg`) esta referido al norte verdadero y el mapa
tambien; mezclar norte magnetico en una misma capa produce errores de la declinacion (en Argentina entre unos 3 y 10 grados al oeste segun la zona; verificar con el modelo WMM del
dispositivo antes de fijar el numero). El dispositivo corrige: Android con `GeomagneticField.getDeclination(lat, lon, alt, tiempo)`.
Cambio de contrato: la descripcion de `direction` en `openapi.yaml` pasa de "norte magnetico del dispositivo" a "norte verdadero". Los campos no cambian.
Alternativa: norte magnetico, mas simple, con error sistematico entre capas.

### D-4 Formula de direccion. Confirmada
Defecto de v1: `(rumbo_actual - rumbo_referencia) mod 360`. Si el usuario calibra apuntando el dispositivo hacia el viento y mide en esa misma posicion, el resultado es
casi siempre 0, y la direccion absoluta nunca se calcula. v2:

```
rumbo_verdadero = (azimut_magnetico + declinacion) mod 360     # azimut del borde superior, dispositivo horizontal
direccion       = round(promedio_circular(rumbo_verdadero, ventana 3 s)) mod 360
rotacion_flecha = (direccion + 180) mod 360                    # la flecha apunta hacia donde va el viento
```

El promedio es circular (suma de senos y cosenos, `atan2`), no aritmetico, para que 359 y 1 den 0 y no 180.
`calibration.referenceHeading` conserva el rumbo del paso de calibracion solo como dato de auditoria (WIND-5).
La calibracion real del sensor es la del magnetometro (ocho) y la comprobacion de inclinacion (<= 15 grados).
Casos de prueba fijos: rumbo verdadero 90 produce direccion 90 y flecha 270; rumbos 359 y 1 en la ventana producen 0; declinacion -8 con azimut 10 produce 2.
El valor 360 sigue aceptado por la API por compatibilidad, pero la App nunca lo envia.
Estado actual: `SensorService.ts` aun usa datos simulados (`Math.random()`); implementar esto reemplaza la simulacion.

### D-5 Region de incidente en el cliente. Confirmada
Hoy v1 filtra en tres lugares (ingesta, backend, cliente). v2:

| Dato | Ingesta/backend | Cliente |
|---|---|---|
| Focos | solo bbox del pais | Haversine <= 50 km sobre el archivo del pais guardado |
| Viento | `bbox` solicitado (sin parametro de region) | bbox que circunscribe el circulo (un grado de lado como maximo) y luego Haversine <= 50 km |

Ventajas: el servidor sigue sin estado, funciona sin red, cambiar de centro no pide datos nuevos (INC-7), y un solo archivo en CloudFront sirve a todos.
Costo: el cliente baja el archivo completo del pais. La decision esta confirmada; **medir** su tamano con datos reales de una temporada alta antes de cerrar la decision; si pasa de unos 5 MB comprimido, se parte por celdas (`fires/{REGION}/{celda}.geojson`).
Se eliminan de v1: `GET /fires/incident-region`, parametro `incidentRegionOnly` y objeto `incidentRegion` en la respuesta de viento.

### D-6 Respaldo cuando falta GPS. Confirmada
Orden: posicion nueva (10 s) -> ultima conocida (< 30 min) -> region guardada -> sin region (todo el pais + aviso). El login nunca espera mas de 10 s por el GPS.
Almacenamiento: clave `incidentRegion:{userId}` en almacenamiento local; contenido `{centerLat, centerLon, radiusKm: 50, establishedAt, establishedBy, source: 'login'|'gps-prompt'|'manual'}`.
`establishedAt` en segundos Unix.

### D-7 Cache de focos y viento en SQLite. Confirmada
Focos: archivo completo del pais, comprimido, con hora de descarga. Viento: ultima respuesta por bbox redondeado y hora. Se reemplazan (no se acumulan) para limitar el tamano.
Actualizacion de focos: carga inicial, luego cada 5 min en primer plano (coincide con `max-age=300`); si la descarga falla, se conserva el cache y se muestra su antiguedad.
Almacenamiento: SQLite (decision confirmada; se descarta AsyncStorage). Tablas: `fires_cache` (archivo del pais comprimido, hora de descarga, region), `wind_cache` (respuesta por bbox y hora) y `report_queue` (cola, D-9). Libreria a elegir en la tarea T-4.0 (v1 proponia `react-native-sqlite-storage`; comprobar que es compatible con la arquitectura nueva de React Native 0.88 antes de adoptarla). La cola actual en AsyncStorage se migra a SQLite sin perder reportes pendientes.

### D-8 Politica de sincronizacion. Implementada (defectos de la auditoria corregidos)
La politica sigue lo que hace `OfflineSyncService.ts`: backoff exponencial desde 1 s con tope de 5 min, sin tope de intentos por red, caducidad a 7 dias, 4xx = fallo definitivo visible, idempotencia con `clientReportId`.
La auditoria encontro tres defectos, ya corregidos (T-10.10 a T-10.12), junto con el respeto de `Retry-After` (T-10.14) y el aislamiento por usuario (los items guardan `userId`; los ajenos se conservan sin enviarse): (1) `WindReportService.submitReport` no envia `clientReportId`, de modo que la idempotencia no funciona; (2) un 401 no pausa la cola: el `finally` de `startSync` reprograma el reintento con espera 0 y se repite sin token; (3) la cola se guarda una sola vez al final del ciclo, no por reporte. Quedan sin efecto las reglas de v1: "reintentar a los 30 s", "maximo 3 intentos" y "backoff 1-16 s, 5 intentos".
La meta de 10 s (SYNC-8) es de rendimiento en el caso normal (<= 20 reportes) y no una garantia de duracion de la politica de reintentos.
Presupuesto de peticiones: el envio de la Cola comparte el limite de 100 por minuto (SEC-3). 20 reportes caben; con colas mayores el 429 espacia los envios con `Retry-After`.

### D-9 Tope de la Cola. Confirmada
500 reportes, almacenados en la tabla `report_queue` de SQLite. Al llegar al tope se rechaza el reporte nuevo con un mensaje claro; nunca se borra uno antiguo sin que el usuario lo vea.

### D-10 Mapa. Parcial (ADR 0001; auditoria)
MapLibre React Native 11, estilo OpenFreeMap "liberty" en la POC. Descarga offline nativa de zonas con limite de 3000 teselas y 50 MB por zona, iniciada por el usuario.
El limite de 50 MB por zona hoy no se aplica (solo el de 3000 teselas), y listar y borrar zonas existe en el servicio pero no en la interfaz. Sin LRU propio de 500 MB (v1). Para produccion se requiere origen de teselas propio o contratado (PMTiles en el bucket existente) y estilo de alto contraste; los terminos de OpenFreeMap deben volver a revisarse antes de salir.
No se usa clave de Google Maps (variable de v1 que ya no aplica).

### D-11 Plataformas. Confirmada
Criterios de aceptacion solo en Android (A54 y emulador API 26). iOS queda fuera de la POC por decision del responsable: se retira el requisito de iOS 13 de v1 y no se mantiene como objetivo. Si iOS entra mas adelante, hace falta spike de MapLibre y permisos propios.

### D-12 Region AWS. Confirmada
`deploy.sh` usa la region del perfil AWS. v1 dice `sa-east-1` (latencia desde Argentina) y los ejemplos de `seed_users.py` usan `us-east-1`. Region unica `sa-east-1`, que se pasa a `deploy.sh` (perfil) y a `seed_users.py --region sa-east-1`.
Region confirmada: `sa-east-1`. CloudFront es global. Antes del primer despliegue se comprueba que Lambda, DynamoDB, S3 y SSM esten disponibles en esa region en la cuenta usada (no verificado aun).

### D-13 Clima. Implementada
OpenWeatherMap con clave en SSM. Cache de 5 min. Falla suave: sin clave o con error del proveedor, `apiData` es `[]` con HTTP 200. Corregido (T-10.1, T-10.9): sin clave o con falla del proveedor responde 200 con `apiData: []` y no se cachea. La clave de cache usa celdas de 0,25 grados y un fallo de cache dispara como maximo 9 llamadas (`MAX_PROVIDER_CALLS`), en paralelo. Verificar que el plan gratuito cubra el uso previsto (llamadas por minuto y por mes) antes del despliegue; no esta verificado en esta revision.

### D-14 Secretos y primer administrador. Parcial (auditoria; scripts corregidos)
Tres parametros SSM SecureString (INFRA-5). Primer administrador con `seed_users.py --admin-only` (USR-6). Sin usuarios de prueba en AWS: `--test-users` exige `--endpoint-url` a localhost. `deploy.sh` verifica los tres parametros SSM. `local_server.py` ya no fija el secreto JWT ni imprime prefijos de claves. Pendiente: crear el administrador en AWS y rotar las claves de los `.env` locales (T-6.5, T-6.7). Rotar las claves de `.env` local tras las pruebas del APK (pendiente de `PROXIMOS_PASOS.md`).
El bundle de la App recibe solo URLs publicas (`frontend/.env`), nunca claves.

### D-15 `wind` obtiene `apiData` sin llamada HTTP a `weather`. Implementada
Hoy `GET /wind/reports` llama a `weather` por HTTP reenviando el JWT: cada consulta gasta 2 fichas del limite, un 429 de `weather` se oculta como `apiData: []` y en cache fria `weather` puede exceder el timeout de 3 s de `wind`. Propuesta: mover la logica de clima a un modulo de `CommonLayer` que `wind` y `weather` importan; `wind` lo llama en proceso, con un tope de celdas por consulta. Cache en dos niveles, ambos de 5 min: (1) memoria del contenedor Lambda, por clave de celda de cuadricula (el bbox se redondea a celdas fijas para que un desplazamiento pequeno del mapa reuse la entrada); (2) la tabla DynamoDB de cache que ya existe, compartida entre contenedores. El nivel 1 evita la lectura a DynamoDB y es por contenedor, asi que no es coherente entre instancias: es aceptable porque los datos son de clima y tienen 5 min de vigencia. No se cachean resultados vacios por fallo del proveedor (D-13). Costo: `wind` necesita permiso sobre el parametro SSM del clima y sobre la tabla de cache. Descartado: mantener HTTP y excluir las llamadas internas del limitador (exige una credencial interna).

### D-16 Limitador de login fail-closed. Implementada
Hoy el limitador de login deja pasar ante cualquier error de DynamoDB y se omite si falta `RATE_LIMIT_TABLE`. Si DynamoDB no responde, el login tampoco puede leer la tabla de usuarios, asi que fallar cerrado (503) no empeora la disponibilidad y evita fuerza bruta durante una degradacion. El limite de API de las rutas autenticadas sigue en fail-open (SEC-3).

### D-17 Unicidad de `username` por reserva transaccional. Implementada
Item de reserva `user_id = "username#<nombre>"` en la tabla Users, sin atributo `username` (no entra al GSI `username-index`), escrito con `TransactWriteItems` junto al usuario. Renombrar mueve la reserva en la misma transaccion. Un `TransactionCanceled` es 409. Distingue mayusculas, como el login. Los usuarios previos sin reserva siguen cubiertos por la comprobacion previa por GSI. Las reservas devuelven 404 en `GET` y `PUT /users/{id}`.

### D-18 Alarmas e ingesta. Implementada en la plantilla (sin desplegar)
`ScheduleMinutes` admite {10, 15, 20, 30, 60}. Metrica EMF `FireAware/IngestFeatures`; alarma de ingesta sin datos en tres periodos seguidos con datos faltantes como incumplimiento. Topico SNS y suscripcion por correo opcional (`AlarmEmail`). Versionado del bucket de datos con expiracion de versiones antiguas a los 7 dias.

### D-19 Configuracion ARG. Confirmada
La Region_Config contiene:

```text
codigo: ARG
bbox: [-73.6, -55.1, -53.6, -21.8]
centro: [-38.4161, -63.6167]
zona horaria: America/Argentina/Buenos_Aires
idioma: es
temperatura: celsius
velocidad del viento: kmh
distancia: km
fuentes FIRMS: [VIIRS_NOAA21_NRT, VIIRS_NOAA20_NRT]
```

La capa de ingesta puede incluir focos de paises vecinos dentro del rectangulo; el filtro de Region_Incidente se aplica solamente en el cliente.

### D-20 FIRMS minimo y manejo de resultados. Confirmada
El Feature GeoJSON conserva como propiedades minimas `source`, `acq_utc`, `confidence` y `brightness_k`. La deduplicacion usa coordenadas redondeadas a 4 decimales y hora de adquisicion dentro de una tolerancia de 30 minutos. Una deteccion valida sin datos conserva el `latest.geojson` existente. Una fila CSV invalida se descarta sin abortar la fuente. Si todas las fuentes fallan, no se publica ni se modifica el archivo vigente y se emite una alarma.

### D-21 Consulta meteorologica. Confirmada
`GET /weather/wind` acepta `bbox`, o el par `latitude` y `longitude`. Se rechaza con 400 si ambos grupos se usan juntos. Si solo hay punto, se consulta el punto; si solo hay bbox, se consulta el bbox. El proveedor prevalece en la POC y OpenFreeMap se limita a la POC.

### D-22 Idempotencia del reporte de viento. Confirmada
`clientReportId` es obligatorio. Reenviar el mismo id devuelve el mismo `reportId` y `confirmationCode`; `receivedAt` puede cambiar. Si el contenido difiere, se devuelve la confirmacion del reporte original y no se crea ni modifica otro reporte.

### D-23 Limites de login. Confirmada
Ventana fija de 15 minutos: 5 intentos fallidos por usuario normalizado y 20 por IP. Al excederse, se responde 429 con `Retry-After` y se aplica el bloqueo durante 15 minutos. Si el limitador falla, `/login` responde 503 sin autenticar.

### D-24 Cola offline y UI. Confirmada
La sincronizacion usa `capturedAt` como orden cronologico. La migracion desde AsyncStorage a SQLite bloquea el envio y avisa si no puede completarse; no borra la cola original. Si SQLite no puede escribir, la App deshabilita temporalmente el envio de nuevos reportes y muestra una advertencia persistente. Los reportes fallidos ofrecen Reintentar y Descartar; Descartar pide confirmacion.

### D-25 Privacidad de teselas y medicion. Confirmada
Antes de usar o descargar el mapa se muestra el aviso de privacidad sobre las solicitudes de teselas. OpenFreeMap se usa solamente en la POC. El origen de teselas propio o contratado sera requisito para produccion. Una posicion GPS solo sale del dispositivo dentro de un reporte de viento o como bbox de consulta. Las metas p95 se miden con 30 muestras, descartando 3 calentamientos y sin eliminar atipicos.

## Componentes de la App

| Componente | Responsabilidad | Archivo actual |
|---|---|---|
| AuthService / session | login, token en Keychain, 401 -> login | `services/AuthService.ts`, `session.ts` |
| FIRMSService | descarga y cache de focos | `services/FIRMSService.ts` |
| WindReportService, useWindData | enviar y consultar viento | `services/WindReportService.ts`, `hooks/useWindData.ts` |
| OfflineSyncService | cola y reintentos (D-8) | `services/OfflineSyncService.ts` |
| SensorService | sensores y direccion (D-3, D-4) | `services/SensorService.ts` (simulado con `Math.random()`) |
| Location (unico) | GPS en primer y segundo plano | `GPSTrackerService.ts` o `SimpleLocation.ts` (decidir) |
| IncidentRegionService | region, fallback, filtro, aviso (D-5, D-6) | **nuevo**, `services/IncidentRegionService.ts` |
| RegionConfig | parametros del pais, unidades | **nuevo**, `config/regions.ts` |
| CacheService | cache de focos y viento (D-7) | **nuevo**, `services/CacheService.ts` |
| OfflineMapService / MapView | teselas y capas | `services/OfflineMapService.ts`, `components/MapView.tsx` |

## Verificacion

- Pruebas por propiedades (fast-check en la App, hypothesis en el backend) para: formula de direccion y promedio circular (D-4), filtro Haversine, orden y retiro de la Cola, validacion de rangos de la API.
- `test_contract.py` y un equivalente en la App sobre `openapi.yaml`.
- Pruebas en dispositivo, segun la tabla "Condiciones de prueba": login, focos y viento con servidor local; mapa en modo avion; cola al volver la senal; GPS en segundo plano; brujula contra una referencia real (brujula de otro dispositivo en un punto abierto, tolerancia +-10 grados).
- Criterios de salida de la POC: ver `tasks.md`, tarea T-9.



