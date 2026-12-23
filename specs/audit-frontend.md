# Auditoria del frontend contra requirements.md v2

> **Snapshot historico.** Este archivo registra una auditoria anterior y no reemplaza `tasks.md`
> ni los requisitos v2 vigentes. Los estados de correccion deben reconciliarse contra `tasks.md`,
> el OpenAPI y una ejecucion de pruebas posterior.

Alcance: `frontend/src`, `frontend/android` (manifest, gradle, Kotlin), `frontend/package.json`, `frontend/.env` y `.env.example`.
Contrasta con `requirements.md`, `design.md`, `docs/api/openapi.yaml` y `docs/adr/0001-mapa-offline.md`.
Metodo: lectura de codigo. No se modifico ningun archivo fuente y no se ejecutaron pruebas ni compilaciones.
Las rutas son relativas a `frontend/`. "Probado" significa que existe una prueba que cubre el comportamiento segun su texto. No se comprobo que pase.
Lo que depende de dispositivo o red figura como "no verificable".

## 1. Respuestas a las preguntas especificas

**(a) SensorService.** Es simulado. El acelerometro y el magnetometro devuelven `Math.random()` (`src/services/SensorService.ts:371-394`). La brujula usa valores fijos mas ruido (x≈20, y≈30). `accuracy` es siempre 5 (`:418`). `isSensorAvailable` devuelve siempre `true` (`:352-358`).
- No hay libreria de sensores en `package.json` ni modulo nativo de sensores.
- La formula de direccion es la de v1: `(rumbo_actual - rumbo_referencia + 360) % 360` (`SensorService.ts:317-323`, usada en `src/screens/WindReportScreen.tsx:59`). Contradice D-4.
- No hay declinacion magnetica (`GeomagneticField` no aparece en el codigo nativo).
- No hay promedio circular de 3 s ni filtro paso bajo.
- No hay compensacion de inclinacion en el rumbo (`:302` TODO).
- La rotacion de la flecha de vista previa en `WindReportScreen.tsx:161` usa `windDirection` sin `+180`. La flecha del mapa (`WindLayer.tsx:25`) si usa `(direccion+180) mod 360`.
- Limite de inclinacion 15°: `TILT_TOLERANCE_DEGREES = 15` (`:73`) y `isLevel` (`:275`). El boton se bloquea en `WindCalibrationScreen.tsx:317-323`. La entrada es simulada y siempre queda nivelada, asi que el bloqueo nunca se activa en la practica.

**(b) Region de incidente.** No existe nada.
- No hay `IncidentRegionService`, `config/regions.ts`, filtro de 50 km ni Haversine (la unica mencion es un comentario en `src/utils/index.ts:8`).
- No hay dibujo del borde, cadena de respaldo ni persistencia `incidentRegion:{userId}`.
- No hay captura de GPS al iniciar sesion. `LoginScreen.tsx` navega directo a `MainApp`.
- Quedo un residuo de v1 que D-5 manda eliminar: `incidentRegion?` en `src/types/map.ts:95`.

**(c) Offline.**
- La cola usa AsyncStorage, clave `@fireaware:wind_report_queue` (`OfflineSyncService.ts:25,62,80`), y no SQLite. D-7 y D-9 decidieron SQLite y no hay libreria SQLite en `package.json`.
- No hay cache de focos ni de viento en disco. Los focos viven en estado de React (`MapView.tsx:103`). El viento vive en estado de `useWindData` (`useWindData.ts:52`).
- `CachedFIRMSData` y `CachedWindReport` en `src/types/offline.ts:21-43` son tipos sin uso.
- Hay indicador de antiguedad del viento solo en memoria: "Sin conexion: viento de hace N min" (`MapView.tsx:291-297`).
- No hay indicador de antiguedad de los focos.
- NetInfo se usa solo para disparar el envio (`OfflineSyncService.ts:53-57`). El indicador de conexion de `HomeScreen.tsx:70-72` es texto fijo ("Online", "GPS Activo", "85%"), no un dato real.
- No hay `AppState`, asi que no se reintenta al volver a primer plano.
- Tope de 500: no existe (`enqueue`, `:106-123`, no comprueba el largo).
- Estados (`src/types/offline.ts:48-53`): `pending`, `syncing`, `synced` y `failed`. No existe "vencido". El vencimiento se marca como `failed` con un texto (`OfflineSyncService.ts:141-143`).
- Reintentar y Descartar: solo existe `clearFailed()` (`:268`) y `getFailedItems()` (`:246`). Ninguna pantalla los usa. No hay "reintentar un fallido".
- 401: el item vuelve a `pending`, se emite `auth_required` y se corta el ciclo (`:149-153`). Ver SYNC-6: el temporizador de reintento se reprograma igual.
- `resumeAfterLogin()` (`:232`) no se llama desde ningun lugar fuera de su definicion. `LoginScreen` no la llama.
- Los reportes de otro usuario se conservan, pero la cola no guarda `userId` y se envian con cualquier token vigente.
- `Retry-After` no se lee. `ApiError` no conserva cabeceras (`WindReportService.ts:36-50`).
- Constantes de backoff: base 1 s, tope 5 min, caducidad 7 dias (`OfflineSyncService.ts:26-28`). Cumplen.
- Orden cronologico y un envio por vez: `:136-154`. Cumple.
- Deteccion en 5 s: no verificable. Depende de NetInfo y no hay configuracion propia.
- `clientReportId` se genera (`:92,108`) pero `WindReportService.submitReport` **no lo incluye en el cuerpo POST** (`WindReportService.ts:104-111` solo envia latitude, longitude, speed, direction, timestamp y calibration). La idempotencia del servidor (WIND-10) no se activa. Ver hallazgo 2.

**(d) GPS.** Coexisten dos servicios.
- `SimpleLocation` (modulo Kotlin con FusedLocationProvider) lo usa `MapView.tsx:22,167,176,195`.
- `GPSTrackerService` (`react-native-geolocation-service`) lo usa `WindReportScreen.tsx:28,67,76-77` y se exporta en `services/index.ts:21`.
  Nadie llama a `GPSTrackerService.startTracking`, por lo que el reporte solo obtiene una posicion puntual con `getCurrentLocation()`. Esa funcion no pide permiso.
- Los tipos `Location` de `MapView` y `UserLocationMarker` se importan de `GPSTrackerService`.
- Intervalo de 5 s: `SimpleLocationModule.kt:82` (5000 ms), pero con `setMinUpdateDistanceMeters(10f)` (`:83`). Parado, no llegan actualizaciones cada 5 s. `GPSTrackerService.ts:209` tiene 5000 por defecto pero no se usa en el mapa.
- `SimpleLocationModule.getCurrentPosition` usa `lastLocation` sin limite de edad ni espera maxima de 10 s (`:19-60`).
- Indicador de precision: solo al tocar el punto azul (`MapView.tsx:386-389`). No hay indicador permanente.
- Boton centrar: `CenterLocationButton` (`MapView.tsx:357-363`, `:242-261`).
- Segundo plano: no existe. No hay interruptor, ajustes, servicio en primer plano ni permiso `FOREGROUND_SERVICE_LOCATION`. El manifest declara `ACCESS_BACKGROUND_LOCATION` (`AndroidManifest.xml:10`) y su propio comentario dice que habria que quitarlo si no se implementa. `GPSTrackerService.requestBackgroundPermission` existe sin uso.
- Permiso denegado: `Alert` "Permiso denegado" (`MapView.tsx:155-161`), la app sigue. No explica como activarlo y no maneja `NEVER_ASK_AGAIN`.

**(e) Mapa.**
- Las capas se guardan en AsyncStorage `@layer_visibility` (`LayerControl.tsx:33,92-124`). Son cuatro interruptores: focos, viento brigadistas, viento API y GPS. Falta el borde de region.
- Umbral de agrupacion: 1000 (`components/fireData.ts:7`). Cuenta los focos totales del archivo, no los del viewport (`fireData.ts:66-67`).
- Limites offline: `OFFLINE_CONFIG` 3000 teselas, zoom 6-14, minimo util 11 (`config/map.ts:24-32`). Planificacion en `OfflineMapService.ts:47-59` y tope nativo `setTileCountLimit(3000)` en `:64`.
- El limite de 50 MB no esta implementado ni comprobado en ningun punto.
- Listar y borrar zonas: `listRegions` y `deleteRegion` existen (`OfflineMapService.ts:102-117`) y tienen prueba. Ningun componente los llama, asi que no hay UI.
- User-Agent: `config/map.ts:21` y registro con `TransformRequestManager.addHeader`, limitado a `openfreemap.org` (`MapView.tsx:119-135`).

**(f) Refresco periodico de focos cada 5 min.** No existe. `MapView.tsx:200-223` descarga una sola vez cuando el mapa esta listo (o cuando se activa la capa).

**(g) Release, secretos y logs.**
- Release: `src/config/api.ts:51-59` (`assertSecureConfig`) rechaza URL vacia o no HTTPS en las 5 URLs. Se ejecuta al cargar el modulo (`api.ts:67`), asi que la app no arranca. Hay prueba en `src/config/__tests__/api.test.ts`.
- `MAP_STYLE_URL` no entra en esa validacion. Si queda vacia usa el estilo HTTPS por defecto (`config/map.ts:15`).
- El manifest principal tiene `usesCleartextTraffic="false"` (`AndroidManifest.xml:21`). El HTTP solo se habilita en el manifest `debug`.
- `.env` esta en `.gitignore` y no esta versionado (`git ls-files` no lo lista).
- El `.env` local **contiene valores** (longitud > 0) para `GOOGLE_MAPS_API_KEY`, `OPENWEATHER_API_KEY`, `FIRMS_NASA_KEY` y `ARTIFACT_BUCKET`, en contra de INFRA-5 ("ningun secreto en `frontend/.env`").
- `react-native-dotenv` solo inlinea las variables importadas desde `@env` (`babel.config.js`, `src/types/env.d.ts` declara solo las 6 URLs), asi que esas claves no deberian entrar al bundle. Por lectura del config: no se inspecciono el bundle.
- `android/app/build.gradle:78-82` carga `.env` en un `Properties` que luego no se usa.
- Logs: `src/utils/logger.ts` reduce los errores a nombre, mensaje, codigo, estado, metodo y URL, sin cabeceras ni cuerpos (`logger.test.ts:28`). `AuthService.properties.test.ts:422` comprueba que la contrasena no llega a la consola.
- Quedan llamadas `console.*` sueltas con objetos de error: `AuthService.ts:111,180,218,240`, `OfflineSyncService.ts:55,71,82,160,227,262`, `LayerControl.tsx:105,122`, `GPSTrackerService.ts:249` y otras. Por lectura ninguna imprime tokens.
- `MapView.tsx:184` y `WindReportScreen.tsx:136` solo bajo `__DEV__`.

**(h) Region_Config y modulo de unidades.** No existen. `config/regions.ts` no existe. Hay valores fijos: centro Buenos Aires (`config/map.ts:17`), km/h (`WindReportScreen.tsx:94,185`, `WindMarkerCallout.tsx:87`) y la URL de desarrollo `fires/ARG/latest.geojson` (`api.ts:32`).

**(i) Detalles tocados.**
- Viento (`WindMarkerCallout.tsx:70-112`): muestra direccion como "225° (SW)", velocidad en km/h, "Reporter" o "Source", hora (formato `en-US`) y coordenadas. No muestra "del NE, 45 grados". Las etiquetas estan en ingles. Para viento de API muestra `source` y no hay reportante.
- Foco (`MapView.tsx:397-418`): hora de deteccion (`acq_utc` con `toLocaleString()`, zona del dispositivo y no de Region_Config), confianza (texto y nivel), brillo (`brightness_k` en K, solo si no es nulo), mas FRP, fuente y dia/noche.

**(j) Android.** `minSdkVersion = 26` (`android/build.gradle:4`). `targetSdkVersion = 33` (`:6`), por debajo del 34 que exige Play Store en publicaciones nuevas (no es un requisito de la spec). Hay restos de iOS (carpeta `ios/`, ramas iOS en `GPSTrackerService`), irrelevantes para la POC.

**(k) Consulta de viento.**
- Recorte con `clampBounds` a `WIND_QUERY_MAX_DEGREES = 1.5` (`config/map.ts:35`, `useWindData.ts:72`). Recorta a una ventana centrada de ese lado.
- Espera de 800 ms: `WIND_DEBOUNCE_MS` (`config/map.ts:39`, `useWindData.ts:115`).
- Refresco de 5 min: `WIND_REFRESH_MS` (`config/map.ts:37`, `useWindData.ts:124`).
- No usa el bbox del circulo de incidente (INC-4).

## 2. Pruebas existentes (no se ejecutaron)

| Archivo | Cubre |
|---|---|
| `src/config/__tests__/api.test.ts` | INFRA-4, SEC-4 (URLs https en release) |
| `src/screens/__tests__/LoginScreen.test.tsx`, `.simple.test.tsx` | login (AUTH-1 desde la app; validaciones de formulario) |
| `src/services/__tests__/AuthService.test.ts` | AUTH-4, AUTH-5 (vencimiento, keychain) |
| `src/services/__tests__/AuthService.properties.test.ts` | AUTH-5, SEC-6 (sin contrasena en keychain ni consola) |
| `src/services/__tests__/session.test.ts` | AUTH-4, AUTH-8 (Bearer, 401 cierra sesion local) |
| `src/services/__tests__/OfflineSyncService.test.ts` | SYNC-2 (parcial), SYNC-3, SYNC-4, SYNC-5 (parcial), SYNC-6 (pausa 401), SYNC-7, AUTH-8 |
| `src/services/__tests__/GPSTrackerService.test.ts` | solo el servicio de GPS **no usado por el mapa** (GPS-1/2/4 sobre el servicio equivocado; incluye iOS) |
| `src/utils/__tests__/logger.test.ts` | SEC-6 |
| `__tests__/App.test.tsx` | AUTH-5 (sesion restaurada), AUTH-4 (token vencido) |
| `__tests__/components/fireData.test.ts` | MAP-3, FIRMS-6 (confianza), edad del foco |
| `__tests__/components/FIRMSLayer.test.tsx` | MAP-3 |
| `__tests__/components/LayerControl.test.tsx`, `.properties.test.tsx` | MAP-2 (interruptores y persistencia) |
| `__tests__/components/MapView.test.tsx` | MAP-1, MAP-5 (descarga), GPS-1/3 (permiso y centrar), WINDV-2, WINDV-5 (parcial), FIRMS-4 (carga inicial), FIRMS-6 |
| `__tests__/components/WindLayer.test.tsx` | WINDV-3, WINDV-6 (rotacion) |
| `__tests__/components/WindMarkerCallout.test.tsx` | WINDV-6 (detalle) |
| `__tests__/hooks/useWindData.test.tsx` | WINDV-2 (debounce, recorte, 5 min), WINDV-5 (parcial) |
| `__tests__/services/FIRMSService.test.ts` | FIRMS-4 (descarga y validacion) |
| `__tests__/services/OfflineMapService.test.ts` | MAP-5 (planificacion, limites, listar y borrar) |
| `__tests__/utils/geo.test.ts` | `clampBounds`, `countTiles` (WINDV-2, MAP-5) |

Sin ninguna prueba: `SensorService`, `WindReportService` (por eso nadie vio que omite `clientReportId`), `WindCalibrationScreen`, `WindReportScreen`, `WindReporterFlow`, `AppNavigator` (solo indirecta), `SimpleLocation`, el codigo Kotlin, region de incidente, cache.
La spec pide fast-check para la formula de direccion, el filtro Haversine y el orden/retiro de la cola (design.md, "Verificacion"). Solo hay fast-check en `fireData`, `geo`, `WindLayer`, `LayerControl` y `AuthService`.
`jest.setup.js:54` reemplaza `SimpleLocation` por un mock.

## 3. Matriz por requisito

Estados: implementado+probado, implementado sin prueba, parcial, ausente, diverge, no verificable.

| ID | Estado | Evidencia | Nota |
|---|---|---|---|
| AUTH-4 | implementado+probado | `AuthService.ts:133,170`; `session.ts:29-40`; `AppNavigator.tsx:115-123`. Pruebas: `AuthService.test.ts`, `session.test.ts`, `App.test.tsx` | El vencimiento y el 401 llevan al login. No hay renovacion. La duracion de 24 h la fija el servidor (`expiresAt`). |
| AUTH-5 | implementado+probado | `AuthService.ts:230-243` (Keychain), `:151-183`; `AppNavigator.tsx:103-112`. Pruebas: `AuthService.properties.test.ts`, `App.test.tsx` | Solo se guarda el token JSON. La contrasena no se guarda. La sesion sobrevive al reinicio. |
| AUTH-8 | implementado+probado | `AuthService.ts:208-221` solo borra el keychain; la cola esta en AsyncStorage aparte. Pruebas: `OfflineSyncService.test.ts:76,155` | La cola no se borra con el 401. Ver SYNC-6 por el ciclo de reintentos. |
| FIRMS-4 | parcial | `MapView.tsx:200-223`; `FIRMSService.ts:34-73`. Pruebas: `MapView.test.tsx:204`, `FIRMSService.test.ts` | Descarga al abrir (al estar el mapa listo). **No hay refresco cada 5 min**. El plazo de 5 s para actualizar el mapa no es verificable. |
| FIRMS-5 | ausente | `types/offline.ts:21-27` (tipo sin uso); `MapView.tsx:103` | No se guarda el archivo ni la hora de descarga. Sin red los focos no se ven. No hay indicador de hora. |
| FIRMS-6 | implementado+probado | `MapView.tsx:397-418`. Prueba: `MapView.test.tsx:188` | Muestra hora, confianza y brillo. La hora usa la zona del dispositivo, no la de Region_Config. El brillo se omite si es nulo. |
| WIND-1 | parcial | `SensorService.ts:83-481` | Existe una unica interfaz, pero no hay sensores reales: es una simulacion con `Math.random()` (`:371-394`). Sin prueba. |
| WIND-2 | implementado sin prueba | `WindCalibrationScreen.tsx:188-193,232-239` | Las instrucciones dicen "horizontal" y "borde superior hacia de donde viene el viento". Estan en ingles. Se muestran en la calibracion y no al iniciar el reporte. |
| WIND-3 | parcial | `SensorService.ts:73,264-278`; `WindCalibrationScreen.tsx:105,115,317-323` | El limite de 15° y el bloqueo estan, pero la inclinacion viene del acelerometro simulado (siempre nivelado). No hay aviso de baja precision ni movimiento en ocho. La precision del magnetometro es una constante (`:418`). |
| WIND-4 | diverge | `SensorService.ts:297-323`; `WindReportScreen.tsx:59-63,116` | Usa `(rumbo - referencia) mod 360` (defecto de v1). No hay declinacion, norte verdadero, promedio circular de 3 s ni filtro paso bajo. El rumbo se calcula con `atan2(-y,x)` sin compensar inclinacion. Contradice D-3 y D-4. La vista previa rota la flecha con `direction`, no `+180`. Sin prueba. |
| WIND-5 | diverge | `WindReportScreen.tsx:118`; `WindReporterFlow.tsx:36-39` | `calibration.referenceHeading` y `timestamp` se envian, pero `referenceHeading` **entra en el calculo** de direccion (`WindReportScreen.tsx:59-63`). La spec dice que es solo dato de auditoria. |
| WIND-6 | implementado sin prueba | `WindReportScreen.tsx:92-96,185-194` | Velocidad en km/h, 0 a 200, rechazada fuera de rango. No hay conversion por Region_Config. |
| WIND-7 | ausente | `SensorService.ts:352-358` | `isSensorAvailable` siempre devuelve `true`. No se deshabilita el reporte si falta el sensor o se niega el acceso. No hay mensaje. |
| WIND-9 | implementado sin prueba | `types/api.ts:70`; `WindReportScreen.tsx:117`; `WindReporterFlow.tsx:38` | Los timestamps del cuerpo se arman en segundos Unix con `nowSeconds()`. `createdAt` y `lastAttempt` internos de la cola estan en milisegundos y no salen al servidor. No hay comprobacion de futuro en el cliente (la hace el backend). |
| WINDV-2 | implementado+probado | `useWindData.ts:72,115,124`; `config/map.ts:35-39`. Pruebas: `useWindData.test.tsx:44-90`, `geo.test.ts`, `MapView.test.tsx:102-155` | Cumple: recorte a 1.5°, espera de 800 ms, 5 min. Recorta a una ventana centrada y avisa (`clipped`). |
| WINDV-3 | implementado+probado | `WindLayer.tsx:21-22,43-64`. Prueba: `WindLayer.test.tsx:37,47` | Capas e interruptores separados. Los "simbolos" difieren solo por color (verde y azul, mismo glifo de flecha). |
| WINDV-5 | parcial | `useWindData.ts:88-98`; `MapView.tsx:291-297`. Pruebas: `MapView.test.tsx:163`, `useWindData.test.tsx:99` | Solo se conserva la ultima respuesta en memoria y se muestra su antiguedad ("hace N min"). No se guarda por bbox ni en disco. Tras reiniciar sin red no hay datos. |
| WINDV-6 | parcial | `WindLayer.tsx:25`; `WindMarkerCallout.tsx:70-112`. Pruebas: `WindLayer.test.tsx:67,73`, `WindMarkerCallout.test.tsx` | La rotacion `(dir+180) mod 360` es correcta. El detalle muestra reportante, hora, velocidad y direccion como "225° (SW)", no "del NE, 45 grados". Etiquetas en ingles y hora en formato `en-US`. |
| MAP-1 | implementado+probado | `config/map.ts:12-15`; `MapView.tsx:304-311`. Prueba: `MapView.test.tsx:96` | MapLibre con estilo configurable. `MAP_STYLE_URL` no figura en `.env.example`. |
| MAP-2 | parcial | `LayerControl.tsx:33-124`; `MapView.tsx:91-96`. Pruebas: `LayerControl.test.tsx:220-290`, `LayerControl.properties.test.tsx` | Cuatro interruptores con persistencia en AsyncStorage. Falta el interruptor y la capa "borde de Region_Incidente". |
| MAP-3 | implementado+probado | `fireData.ts:7,66-67`; `FIRMSLayer.tsx:23,41-66`. Pruebas: `fireData.test.ts:93`, `FIRMSLayer.test.tsx:40-52` | Agrupa con contador sobre 1000. Cuenta los focos de todo el archivo y no los del viewport. |
| MAP-4 | no verificable | `FIRMSLayer.tsx` (capa nativa), `WindLayer.tsx` (`Marker` de RN por reporte) | Requiere A54 en release. Riesgo de lectura: el viento se dibuja como vistas RN individuales. |
| MAP-5 | parcial | `MapView.tsx:263-281,348-355`; `OfflineMapService.ts:47-117`; `config/map.ts:21-32`. Pruebas: `OfflineMapService.test.ts`, `MapView.test.tsx:241-262` | Hay boton, tope de 3000 teselas, zoom 6-14, minimo 11 y User-Agent. **No se aplica el limite de 50 MB.** Listar y borrar existen en el servicio pero no hay UI. El nombre de la zona es la fecha (`MapView.tsx:271`), por lo que las zonas del mismo dia se llaman igual. |
| MAP-6 | no verificable | `OfflineMapService.ts:75-97` | Depende de MapLibre nativo y modo avion. Por lectura se crea el paquete con el estilo (`mapStyle`). |
| GPS-1 | parcial | `MapView.tsx:147-161`. Prueba: `MapView.test.tsx:223,232` | Pide permiso al montar el mapa y sigue sin posicion si se niega. No explica como activarlo y no maneja `NEVER_ASK_AGAIN`. La pantalla de reporte no pide permiso. |
| GPS-2 | parcial | `SimpleLocationModule.kt:82-83` | 5000 ms con `setMinUpdateDistanceMeters(10f)`: parado no hay actualizacion cada 5 s. Sin prueba del modulo (mock en `jest.setup.js:54`). La prueba de `GPSTrackerService` no aplica al servicio usado por el mapa. |
| GPS-3 | parcial | `MapView.tsx:242-261,357-363,386-389`. Prueba: `MapView.test.tsx:223` | Hay boton de centrar. La precision solo se ve al tocar el punto azul, no hay indicador permanente. |
| GPS-4 | ausente | `AndroidManifest.xml:10` | No hay interruptor, ajustes, servicio en primer plano ni notificacion. Se declara `ACCESS_BACKGROUND_LOCATION` sin usarlo y falta `FOREGROUND_SERVICE_LOCATION`. `GPSTrackerService` guarda `backgroundTracking` pero no lo aplica. |
| GPS-5 | implementado sin prueba | `WindReportScreen.tsx:112-119`; `WindReportService.ts:141-196` | Por lectura, las coordenadas solo salen en el cuerpo del reporte y como bbox en `GET`. Las teselas de OpenFreeMap exponen el area vista (coordenadas de tesela) a un tercero. |
| GPS-6 | diverge | `MapView.tsx:22`; `WindReportScreen.tsx:28`; `services/index.ts:21`; `UserLocationMarker.tsx:8` | Siguen los dos servicios (`SimpleLocation` y `GPSTrackerService`). Tambien conviven dos dependencias de ubicacion (`react-native-geolocation-service` y `play-services-location`). |
| INC-1 | ausente | `LoginScreen.tsx:108-113` | El login no pide posicion ni fija centro. |
| INC-2 | ausente | n/a | No hay cadena de respaldo, aviso "Sin region de incidente" ni acciones. El mapa abre en Buenos Aires (`config/map.ts:17`), no en el centro del pais de Region_Config. |
| INC-3 | ausente | n/a | No hay region ni persistencia. |
| INC-4 | ausente | n/a | Sin filtro Haversine en focos ni bbox del circulo en viento. Se muestran todos los focos del archivo y el viento del viewport. |
| INC-5 | ausente | `MapView.tsx:173`, `MapScreen.tsx` | El mapa centra en la posicion GPS puntual, no en la region guardada, y no dibuja el borde. |
| INC-6 | ausente | n/a | Sin aviso de desplazamiento ni silencio de 30 min. |
| INC-7 | ausente | n/a | Sin cache ni filtro por region. |
| SYNC-1 | parcial | `OfflineSyncService.ts:53-57`; `HomeScreen.tsx:70-72` | NetInfo dispara el envio. No hay manejo de `AppState` y el indicador de conexion es texto fijo ("Online"). La deteccion en 5 s no es verificable. Sin prueba de la suscripcion (NetInfo esta mockeado en `jest.setup.js:43`). |
| SYNC-2 | parcial | `OfflineSyncService.ts:90-123`. Pruebas: `OfflineSyncService.test.ts:57-81,189-226` | Hay cola persistente y `clientReportId`. **No hay tope de 500** ni aviso, y la cola va a AsyncStorage y no a SQLite (D-9). Los 4xx se rechazan al usuario con un `Alert` generico y no se encolan. El `clientReportId` no viaja al servidor (ver hallazgo 2). |
| SYNC-3 | implementado+probado | `OfflineSyncService.ts:136-154`. Prueba: `OfflineSyncService.test.ts:89` | Orden por `createdAt` (hora de encolado, no el `timestamp` del reporte) y un envio por vez. Un fallido no bloquea a los demas. |
| SYNC-4 | implementado+probado | `OfflineSyncService.ts:26-28,36-37,141-143,186-189`. Pruebas: `OfflineSyncService.test.ts:116,131,169,228` | Backoff 1 s a 5 min, sin tope de intentos por red y caducidad a 7 dias. Lo vencido queda `failed` con un texto, no como estado "vencido". Un item caducado solo se evalua al correr la sincronizacion. |
| SYNC-5 | parcial | `OfflineSyncService.ts:181-185`; `WindReportService.ts:47-49`. Prueba: `OfflineSyncService.test.ts:141` | Un 4xx pasa a `failed` con el motivo. 408 se trata como reintentable. **No se respeta `Retry-After` en el 429** (solo backoff propio). **No hay UI "No enviado" ni acciones Reintentar y Descartar** (`clearFailed` sin uso, no hay metodo de reintento). |
| SYNC-6 | diverge | `OfflineSyncService.ts:149-153,163-165,212-219,232`. Prueba: `OfflineSyncService.test.ts:155` | Un 401 deja el item en `pending` y emite `auth_required`. Pero el `finally` llama a `scheduleNextRetry()` y como `nextAttemptAt` no se adelanta, se reprograma con retardo 0: por lectura, se reintenta sin token en bucle hasta iniciar sesion, y cada 401 vuelve a cerrar la sesion. No se ejecuto. **La cola no pausa de verdad**. `resumeAfterLogin()` nunca se llama. Los items no guardan `userId`, asi que los reportes de otro usuario se enviarian con el token vigente. |
| SYNC-7 | implementado+probado | `OfflineSyncService.ts:172-174,156-157`. Prueba: `OfflineSyncService.test.ts:89` | Se elimina tras la confirmacion. Pero `save()` se hace una sola vez al final del ciclo (`:157`): si la app muere tras confirmar un item, se reenvia al reiniciar. Sin idempotencia efectiva (hallazgo 2) puede duplicar. |
| SYNC-8 | no verificable | `OfflineSyncService.ts:136-154` | Depende de red y backend. Hay envio secuencial con timeout de 5 s (`WindReportService.ts:79`). **No hay progreso "n de m"** en UI. |
| SYNC-9 | parcial | `types/offline.ts:48-53`; `OfflineSyncService.ts:236-243` | Existen `pending`, `syncing`, `synced` y `failed`. Falta "vencido" como estado y no hay UI que muestre estados (`getQueueStatus` sin consumidores). |
| REG-1 | ausente | n/a | No existe `config/regions.ts` ni Region_Config. Los datos del pais estan dispersos como constantes (`config/map.ts:17`, `api.ts:32`). |
| REG-2 | ausente | n/a | Sin entrada por pais. No hay mecanismo de compilacion por region. |
| REG-3 | ausente | `WindReportScreen.tsx:94,185`; `WindMarkerCallout.tsx:87` | No hay modulo de unidades. Velocidad en km/h y coordenadas en grados fijas. Coincide con lo que acepta la API, pero no cumple la parte configurable. |
| INFRA-4 | parcial | `config/api.ts:8-14,36-67`; `types/env.d.ts`; `.env.example`. Prueba: `api.test.ts` | Cinco URLs validadas en release. `MAP_STYLE_URL` esta declarada pero no validada. `.env.example` omite `MAP_STYLE_URL`, conserva `GOOGLE_MAPS_API_KEY`, `SENTRY_DSN` y `ANALYTICS_KEY` y usa ejemplos `us-east-1`. La validacion corre al importar el modulo, asi que el arranque falla con una excepcion. |
| SEC-4 | implementado+probado | `config/api.ts:51-67`; `AndroidManifest.xml:21`; `src/debug/AndroidManifest.xml` | Release rechaza URL no HTTPS (5 URLs) y el manifest release prohibe el trafico en claro. No se valida `MAP_STYLE_URL`, pero el SO bloquea HTTP en release. TLS 1.2+ queda al sistema. |
| SEC-6 | implementado+probado | `utils/logger.ts:16-35`. Pruebas: `logger.test.ts:28`, `AuthService.properties.test.ts:422` | El logger omite cabeceras y cuerpos. Quedan `console.*` crudos con objetos de error (ver 1.g). Por lectura ninguno imprime tokens ni contrasenas, pero no hay barrera que lo impida. |
| PLAT-1 | implementado sin prueba | `package.json` (RN 0.88.1, TypeScript); `android/build.gradle:4` (minSdk 26); Kotlin ≈ 7.8 KB frente a ≈ 175 KB de TS en `src` | Cumple por lectura. Codigo nativo propio ≈ 4 % del codigo de la app (estimacion por bytes de `src` y `.kt`). Queda codigo iOS y `targetSdk 33`. |
| PLAT-2 | parcial | `SensorService.ts`; usos en `WindCalibrationScreen.tsx:26,71-92`, `WindReportScreen.tsx:27,55-86` | Es el unico punto de acceso a sensores, pero no hay implementacion real detras (sin libreria ni modulo nativo). Importa `Platform`, `NativeModules` y `NativeEventEmitter` sin usarlos. |

## 4. Divergencias y hallazgos (por importancia)

1. **El reporte de viento no mide nada real y usa la formula de v1.** Sensores simulados (`SensorService.ts:371-394`) y `direccion = rumbo - referencia` (`:317-323`, `WindReportScreen.tsx:59`). Al calibrar y medir en la misma posicion el resultado es casi siempre 0. WIND-1, 3, 4, 5, 7 y PLAT-2 dependen de esto. Es el defecto que D-4 describe, y el codigo lo conserva.
2. **`clientReportId` no se envia al servidor.** `WindReportService.submitReport` arma el cuerpo sin ese campo (`:104-111`), aunque `openapi.yaml:250` y `types/api.ts:28` lo declaran. El reenvio tras perder una respuesta puede duplicar reportes (WIND-10, SYNC-7). La prueba `OfflineSyncService.test.ts:57` pasa porque mockea `WindReportService`. Es un dato que, segun la lectura del codigo, la cola asume que viaja.
3. **La pausa por 401 no pausa.** Bucle de reintentos inmediatos sin token (SYNC-6), `resumeAfterLogin()` sin llamadas y cola sin `userId`. Riesgo de ráfaga de peticiones contra el limite de 100 por minuto (SEC-3) y de enviar reportes con otra identidad.
4. **No existe la Region de incidente (INC-1 a INC-7), ni Region_Config (REG-1 a REG-3).** La spec lo marca como nuevo (`IncidentRegionService`, `RegionConfig`). El mapa muestra todos los focos y el viento del viewport.
5. **No hay cache offline de focos ni viento** (FIRMS-5, WINDV-5), ni SQLite (D-7), ni refresco de focos cada 5 min (FIRMS-4). Sin red el mapa de focos queda vacio. Los tipos `CachedFIRMSData` y `CachedWindReport` estan sin uso.
6. **Cola sin tope de 500, sin estados completos ni UI** (SYNC-2, 5, 9). Los fallidos y vencidos solo existen en memoria y almacenamiento, sin pantalla. `Retry-After` se ignora. Reintentar y Descartar no estan expuestos.
7. **Indicadores de estado falsos en `HomeScreen.tsx:70-72`**: "GPS Activo", "Online" y "85 %" son literales. Dan una falsa impresion de conectividad en una app de seguridad (SYNC-1).
8. **Seguimiento en segundo plano ausente** (GPS-4), pero el manifest pide `ACCESS_BACKGROUND_LOCATION` (revision de Play) y no declara el servicio en primer plano.
9. **Dos servicios de ubicacion** (GPS-6). Ademas, `WindReportScreen` depende de `GPSTrackerService.getCurrentLocation()`, que no pide permiso y nadie inicia el seguimiento. Si el usuario niega el permiso en el mapa, el reporte queda esperando "Waiting for GPS location..." sin explicacion.
10. **Limite de 50 MB por descarga offline no aplicado** y sin UI para listar/borrar zonas (MAP-5). Tampoco hay borde de region (MAP-2).
11. **Secretos locales en `frontend/.env`** (`GOOGLE_MAPS_API_KEY`, `OPENWEATHER_API_KEY`, `FIRMS_NASA_KEY`; INFRA-5). Estan fuera de git y por configuracion de `react-native-dotenv` no entran al bundle, pero la spec los prohibe en ese archivo. Rotarlos como pide D-14.
12. **Construccion release firmada con la clave debug** (`android/app/build.gradle:112`), ProGuard desactivado y `targetSdk 33`. No son requisitos de la spec, pero afectan a una distribucion real.
13. **Idioma y formato**: la UI de calibracion, reporte y detalle de viento esta en ingles (`en-US` para horas), el resto en español. La spec fija idioma por Region_Config (REG-1).
14. **`.env.example` desactualizado**: falta `MAP_STYLE_URL`, mantiene claves de Google Maps y Sentry/Analytics, y los ejemplos son `us-east-1` mientras D-12 fija `sa-east-1`.
15. **Residuos de v1 que D-5 y D-10 mandan eliminar**: `incidentRegion` en `types/map.ts:95`, `react-native-maps` en `jest.config.js` (`transformIgnorePatterns`) y comentarios que citan numeros de requisito de v1 (por ejemplo "Requisitos 12.6").
16. **Documentacion del servicio de pruebas**: `GPSTrackerService.test.ts` (iOS incluido) da cobertura a un servicio que el mapa no usa. La cobertura real de `SimpleLocation` es nula (se mockea).
17. **Estado de `LayerControl` y MapView**: defaults distintos para viento (false en `LayerControl.tsx:78-79`, true en `MapView.tsx:92-93`). En la practica MapView pasa su estado, por lo que gana `true`, pero el contrato interno es ambiguo.

## 5. Limites de esta auditoria

- No se ejecutaron pruebas ni compilaciones. Los estados "probado" se basan en que la prueba existe y que su titulo y su lectura corresponden al requisito.
- No se inspecciono el bundle ni el APK. Lo dicho sobre secretos en el bundle se deduce de `babel.config.js` y de los imports de `@env`.
- No se verifico el backend. WIND-8, WIND-10, WIND-11 y la validacion de rangos del servidor estan fuera del alcance de este informe.
- Las metas de rendimiento y las pruebas en dispositivo (MAP-4, MAP-6, GPS-2 en pantalla apagada, SYNC-1 en 5 s, SYNC-8) no son verificables por lectura.
