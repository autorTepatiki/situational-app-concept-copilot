# Plan de tareas v2: Fire Monitoring (POC)

Estado **auditado contra el codigo** y actualizado tras corregir los defectos de la auditoria (T-10, T-1.1, T-1.4, T-6.1, T-6.2; ver "Correcciones aplicadas"). Evidencia completa, con archivo y linea por requisito, en `audit-backend.md` y `audit-frontend.md`
(lectura de codigo). Ejecucion de pruebas el dia de la auditoria: backend 364 pasan (`python -m pytest backend/tests`, 4 min 26 s), frontend 246 pasan en 21 suites (`npx jest`).
"Probado" significa que existe una prueba que ejerce el comportamiento. Lo que requiere dispositivo o AWS figura como "no verificable".

Decisiones: D-1 a D-14 estan confirmadas o implementadas (ver `design.md`). D-15 y D-16 salieron de la auditoria y estan confirmadas.

## Resumen del estado (cierre de la construccion)

Todo lo que se puede construir y probar sin AWS ni dispositivo esta hecho y commiteado (un commit por tarea; ver `git log`).
Pruebas en el cierre: backend 609 pasan; frontend 530 pasan en 41 suites; `tsc --noEmit` 29 errores (baseline original 50, ninguno nuevo); `:app:assembleDebug -PreactNativeArchitectures=arm64-v8a` compila (incluye el modulo SQLite y los modulos Kotlin de sensores y de ubicacion en segundo plano); `sam validate --lint` valida.

| Estado | Requisitos |
|---|---|
| Implementado y probado en pruebas automaticas | AUTH-1..8; USR-1..5,7; FIRMS-1..6; WIND-1..11; WINDV-1..6; MAP-1..3,5; GPS-1..6; INC-1..7; SYNC-1..7,9; REG-1..3; INFRA-1,2,4,7 (plantilla); SEC-1..6; PLAT-1..3 |
| Implementado, pendiente de verificar en dispositivo | WIND-1,3,4 (brujula, declinacion, inclinacion: T-2.7); GPS-1..4 (permisos, servicio en primer plano, bateria); MAP-5,6 (descarga y modo avion: T-4.6); SYNC-1,8 |
| Implementado en codigo, pendiente de verificar en AWS | INFRA-2,5,6,7; FIRMS-1,3 (alarma); AUTH-2 y WIND-8 (p95); USR-6 (crear el administrador) |
| No medido | MAP-4 (rendimiento en A54, T-7.1), FIRMS-5 en tamano real (T-3.5) |

Pendientes que **solo puede hacer una persona con acceso a AWS o al dispositivo**: T-2.7, T-3.5, T-4.6, T-6.3, T-6.4, T-6.5, T-6.6, T-6.7, T-7.1, T-7.2, T-8.1, T-8.2, T-8.3. Ver "Pendientes manuales".

## Correcciones aplicadas tras la auditoria

Ejecucion de pruebas despues de las correcciones: frontend 278 pasan en 22 suites (`npx jest`); `tsc --noEmit` sigue en 50 errores previos, ninguno nuevo en los archivos tocados; backend 609 pasan (`python -m pytest backend/tests`, 6 min 39 s, corrida independiente de la del sub-agente). `sam validate --lint` sobre `infra/template.yaml`: valida.
Nada de esto se verifico contra AWS ni en dispositivo.

Decisiones de implementacion tomadas al corregir (registradas tambien en `design.md`):
- Unicidad de `username` (T-10.4): item de reserva `user_id = "username#<nombre>"` en la tabla Users, sin atributo `username` (no entra al GSI), escrito con `TransactWriteItems` junto al usuario; renombrar mueve la reserva en la misma transaccion. Distingue mayusculas, igual que el login. Los usuarios anteriores a este cambio no tienen reserva y quedan cubiertos por la comprobacion previa. Las reservas responden 404 en `GET` y `PUT /users/{id}`. Requiere `dynamodb:DeleteItem` para `UserFunction`.
- Clima compartido (T-10.9): modulo `backend/common/weather_service.py`; cache en memoria del contenedor con celdas de 0,25 grados y 300 s, y cache DynamoDB de 300 s; fallos no se cachean; `MAX_PROVIDER_CALLS = 9` (antes 25) en paralelo.
- Alarmas (T-6.1): `ScheduleMinutes` pasa a lista cerrada {10, 15, 20, 30, 60} para calcular el periodo de la alarma de ingesta; metrica EMF `FireAware/IngestFeatures`; correo opcional por `AlarmEmail`; versiones antiguas del bucket expiran a los 7 dias; con `IngestState=DISABLED` se desactivan las acciones de esa alarma.
- Timestamp de calibracion (T-10.2): solo tiene limite superior; un limite de 7 dias lo rechazaria en reportes encolados.
- `destroy.sh` vacia todas las versiones del bucket (sin probar en AWS).

Documentos que aun mencionan `WEATHER_FUNCTION_URL` en la funcion `wind` o `/auth/login` y no se actualizaron: `infra/docs/template-verification.md`, `docs/*.md` (ver T-1.3).

## T-1 Contrato y documentacion

- [x] T-1.1 `openapi.yaml`: `direction` en norte verdadero con convencion "desde" (D-3); declarar `retry_after` del 429; `Error.message` obligatorio (SEC-5); alinear `WIND_QUERY_MAX_DEGREES` (1.5) con el limite documentado (aprox. 2 grados). Ampliar `test_contract.py` para validar la forma del error.
  - Requisitos: WIND-4, WINDV-1, SEC-5.
- [x] T-1.2 Nota al inicio de `../fire-monitoring-app/*.md` apuntando a v2 (sin borrar nada).
- [x] T-1.3 Marcar `docs/PROXIMOS_PASOS.md` y la tabla "Estado verificado" de v1 como reemplazadas por `tasks.md` v2.
- [x] T-1.4 `frontend/.env.example`: agregar `MAP_STYLE_URL`.

## T-10 Defectos activos en codigo ya escrito (prioridad alta, antes de nuevas funciones)

Backend:
- [x] T-10.1 `GET /weather/wind` sin clave de OpenWeather debe responder 200 con `apiData: []`; no cachear resultados vacios por fallo; prueba con clave ausente. Requisitos: WINDV-4.
- [x] T-10.2 TTL de `WindReports` calculado con la hora de recepcion; rechazar timestamps anteriores a 7 dias y valores en milisegundos por su magnitud; pruebas de borde (300 s, 7 dias). Requisitos: WIND-9, WIND-11.
- [x] T-10.3 Validacion de `users` y `wind`: `username` ASCII (sin `isalnum()`), contrasena en bytes, tipos y cuerpo que no es objeto dan 400, `NaN` e `Infinity` rechazados en latitud, longitud y velocidad. Requisitos: USR-1, SEC-2.
- [x] T-10.4 Unicidad de `username` garantizada por la base (item de reserva con escritura condicional). Requisitos: USR-4.
- [x] T-10.5 Formato de error uniforme `{error, message, field?}` en todos los handlers. Requisitos: SEC-5.
- [x] T-10.6 Fail-open del limitador de API tambien ante errores de red de botocore; limitador de login fail-closed con 503. Requisitos: AUTH-7, SEC-3.
- [x] T-10.7 Ingesta: una fila mala de CSV se descarta con registro y no aborta la fuente ni la corrida. Requisitos: FIRMS-3.
- [x] T-10.8 `seed_users.py --test-users` solo contra el servidor local; prueba del script. `local_server.py`: quitar `GET /users`, `DELETE` y `/auth/login`, el secreto JWT fijo y los prefijos de claves impresos; `run_ingest_local.py` lee `brightness_k`. Requisitos: USR-6, USR-7, SEC-6.
- [x] T-10.9 Extraer la logica de clima a un modulo de `CommonLayer`; `wind` y `weather` lo importan y `wind` ya no llama a `weather` por HTTP (D-15). Cache de 5 min en memoria del contenedor (clave por celda de cuadricula) sobre la tabla DynamoDB existente; no cachear fallos; tope de celdas por consulta; permisos IAM de `wind` sobre el parametro SSM y la tabla de cache; pruebas de acierto y vencimiento del cache y de que cada consulta de la App gasta una sola ficha del limite. Requisitos: SEC-3, WINDV-4.

App:
- [x] T-10.10 `WindReportService.submitReport` envia `clientReportId`; prueba que lo verifica sin mockear el servicio. Requisitos: WIND-10, SYNC-2.
- [x] T-10.11 Ante 401 la cola se pausa de verdad: no reprogramar reintentos hasta `resumeAfterLogin()`, llamada tras iniciar sesion; los items guardan `userId` y solo se envian con el mismo usuario. Prueba del bucle. Requisitos: SYNC-6, AUTH-8.
- [x] T-10.12 Persistir la cola tras cada reporte confirmado, no al final del ciclo. Requisitos: SYNC-7.
- [x] T-10.13 `assertSecureConfig` valida tambien `MAP_STYLE_URL`. Requisitos: INFRA-4, SEC-4.
- [x] T-10.14 Respetar `Retry-After` en 429. Requisitos: SYNC-5.

## T-2 Sensores y viento

- [x] T-2.1 Reemplazar `SensorService.ts` simulado por sensores reales (magnetometro, acelerometro, precision del magnetometro) detras de la interfaz actual; `isSensorAvailable` real. Requisitos: WIND-1, WIND-3, WIND-7, PLAT-2.
- [x] T-2.2 Declinacion magnetica en el dispositivo (modulo nativo Android `GeomagneticField`). Requisitos: WIND-4.
- [x] T-2.3 Formula de D-4: promedio circular de 3 s con filtro paso bajo, 0..359, sin resta de referencia; `referenceHeading` solo se registra. Pruebas por propiedades: 359 y 1 dan 0; resultado siempre en 0..359; rumbo 90 da direccion 90 y flecha 270; declinacion -8 con azimut 10 da 2. Requisitos: WIND-4, WIND-5.
- [x] T-2.4 Calibracion: instrucciones en espanol al iniciar el reporte, paso del ocho si la precision es baja, bloqueo con inclinacion > 15 grados, reporte deshabilitado sin sensores. Requisitos: WIND-2, WIND-3, WIND-7.
- [x] T-2.5 Pantalla de reporte en espanol: velocidad 0..200 km/h, ubicacion, envio real. Pruebas de `WindReportScreen` y `WindReportService` (hoy no hay). Requisitos: WIND-6, WIND-9.
- [x] T-2.6 Detalle del viento con direccion en texto ("del NE, 45 grados") y simbolos distintos por capa (hoy solo cambia el color). Requisitos: WINDV-3, WINDV-6.
- [ ] T-2.7 Prueba en dispositivo: brujula contra referencia (+-10 grados) en tres rumbos.

## T-3 Region de incidente y configuracion regional

- [x] T-3.1 `config/regions.ts` con `ARG`: bbox, centro por defecto del mapa, zona horaria, idioma y unidades; conversion solo de visualizacion; el mapa abre en el centro del pais (no en Buenos Aires fijo). Requisitos: REG-1..3.
- [x] T-3.2 `IncidentRegionService`: captura al login (10 s), respaldo posicion nueva / ultima conocida (< 30 min) / region guardada / sin region (D-6), persistencia por usuario, Haversine, bbox circunscripto. Requisitos: INC-1..3.
- [x] T-3.3 Filtro de focos y viento en el cliente; nuevo filtrado al cambiar el centro sin red. Pruebas por propiedades: nada mostrado a mas de 50 km; nada a menos de 50 km queda oculto. Requisitos: INC-4, INC-7.
- [x] T-3.4 Mapa: abrir en la region, dibujar el borde (capa con interruptor), aviso "Sin region de incidente" y aviso de salida (> 55 km, silencio de 30 min). Requisitos: INC-2, INC-5, INC-6, MAP-2.
- [ ] T-3.5 Medir el tamano de `latest.geojson` con datos de temporada alta; decidir si se parte por celdas (D-5).
- [ ] T-3.6 La ingesta ya filtra solo por bbox (FIRMS-2 probado); sin tarea de backend. Se anota la ausencia de region de incidente en el backend como verificada (INC-4).

## T-4 Cache, SQLite y modo sin red

- [x] T-4.0 Elegir e instalar la libreria SQLite (compatible con RN 0.88 y arquitectura nueva), crear `fires_cache`, `wind_cache`, `report_queue` y migrar la cola de AsyncStorage sin perder pendientes. Requisitos: SYNC-2, FIRMS-5, WINDV-5.
- [x] T-4.1 `CacheService`: focos (archivo del pais) y viento con hora de actualizacion sobre SQLite. Requisitos: FIRMS-5, WINDV-5.
- [x] T-4.2 Refresco de focos cada 5 min en primer plano. Requisitos: FIRMS-4.
- [x] T-4.3 Tope de cola 500 con aviso. Requisitos: SYNC-2.
- [x] T-4.4 Indicador de conexion real (hoy es texto fijo en `HomeScreen.tsx`), reenvio al volver a primer plano (`AppState`), estados de cola en la interfaz (pendiente, enviando, completo, no enviado, vencido, progreso n de m) y acciones Reintentar y Descartar. Requisitos: SYNC-1, SYNC-5, SYNC-8, SYNC-9.
- [x] T-4.5 Aplicar el limite de 50 MB por zona offline y agregar interfaz para listar y borrar zonas. Requisitos: MAP-5.
- [ ] T-4.6 Pruebas en dispositivo: SYNC-8 (20 reportes) y MAP-6 (modo avion).

## T-5 GPS

- [x] T-5.1 Elegir uno entre `SimpleLocation` (mapa) y `GPSTrackerService` (reporte); borrar el otro, su prueba y las dependencias de ubicacion que sobren. Requisitos: GPS-6.
- [x] T-5.2 Intervalo de 5 s, indicador de precision permanente, boton de centrado, ayuda si se niega el permiso (incluye "no volver a preguntar"), permiso tambien en la pantalla de reporte. Pruebas del modulo nativo o de su contrato. Requisitos: GPS-1..3.
- [x] T-5.3 Segundo plano: interruptor en ajustes (apagado por defecto), servicio en primer plano con notificacion y permiso `FOREGROUND_SERVICE_LOCATION`; hoy el manifest declara `ACCESS_BACKGROUND_LOCATION` sin uso. Criterio: 10 min con pantalla apagada, una posicion cada 30 s como maximo. Requisitos: GPS-4, GPS-5.

## T-6 Infraestructura y despliegue

- [x] T-6.1 `template.yaml`: versionado en `DataBucket`; topico SNS con suscripcion por correo; alarmas de error de Lambda (> 5 %) y de ingesta sin datos tres corridas seguidas (metrica propia). Requisitos: INFRA-2, INFRA-7, FIRMS-3.
- [x] T-6.2 `deploy.sh`: fijar y comprobar `sa-east-1` (D-12), verificar los tres parametros SSM (falta `openweather-api-key`); `seed_users.py` con `sa-east-1` por defecto; actualizar `infra/README.md` y `scripts/README.md`. Requisitos: INFRA-5, INFRA-6.
- [ ] T-6.3 Comprobar que Lambda, DynamoDB, S3, SSM y CloudFront estan disponibles en `sa-east-1` en la cuenta usada, y revisar el certificado por defecto de CloudFront (sin TLS minimo configurable). Requisitos: INFRA-1, SEC-4.
- [ ] T-6.4 Crear los parametros SSM, desplegar desde WSL con perfil y cuenta explicitos, `scripts/verify-deployment.sh`. Requisitos: INFRA-1,2,5.
- [ ] T-6.5 Primer administrador con `seed_users.py --admin-only --region sa-east-1`. Requisitos: USR-6.
- [ ] T-6.6 `frontend/.env` de release con las salidas del stack; el arranque falla con una URL no HTTPS. Requisitos: INFRA-4, SEC-4.
- [ ] T-6.7 Rotar las claves de los `.env` locales (`.env`, `backend/.env`, `scripts/.env`, `frontend/.env`); comprobar que ninguna esta en git ni en el APK (inspeccionar el bundle). Requisitos: INFRA-5, SEC-6.
- [x] T-6.8 Firma del APK de release con clave propia (hoy usa la de debug) y `targetSdk` segun el canal (hoy 33). Requisitos: PLAT-3.

## T-7 Rendimiento

- [ ] T-7.1 Build release en A54 con 1000 focos: arranque, arrastre, zoom, teselas nuevas, segun MAP-4. Revisar el viento dibujado como `Marker` de RN individuales; pasar a capa nativa si no cumple. Registrar mediciones en `docs/`.
- [ ] T-7.2 Latencia p95 de login y de reporte contra el stack desplegado, backend en caliente. Requisitos: AUTH-2, WIND-8.

## T-8 Pruebas de punta a punta en dispositivo

- [ ] T-8.1 Servidor local: login, focos, viento, reporte.
- [ ] T-8.2 Contra AWS: lo mismo, mas cola con modo avion y regreso de la senal, y 401 con la cola no vacia.
- [ ] T-8.3 Region de incidente: login con GPS, login sin GPS (permiso denegado), salida del borde.

## T-9 Criterio de cierre de la POC

La POC se cierra cuando T-1 a T-8 y T-10 estan hechas y existe un registro de mediciones de T-7.

## Ya cumplido (auditado, sin tarea)

AUTH-1,3,4,6,7 (servidor); USR-2,3,5; FIRMS-2; WIND-8,10 (servidor); WINDV-1; REG-2; INFRA-1; SEC-1; INC-4 (el backend no tiene region de incidente);
en la App AUTH-4,5,8 (sesion y vuelta al login); FIRMS-6; WINDV-2,3 (capas); MAP-1,3; SYNC-3,4,7 (orden, backoff y borrado tras confirmar); SEC-4,6.
Pendientes solo de medicion en AWS o dispositivo: AUTH-2, WIND-8 (p95), MAP-4, MAP-6, SYNC-8.

## Pendientes manuales (requieren AWS o dispositivo)

1. T-6.7 (primero, por seguridad): rotar las claves de `.env`, `backend/.env`, `scripts/.env` y `frontend/.env`; comprobar que no estan en git ni en el APK.
2. T-6.3 y T-6.4: confirmar disponibilidad de servicios en `sa-east-1`; crear los tres parametros SSM; `scripts/deploy.sh` desde WSL con perfil y cuenta explicitos; `scripts/verify-deployment.sh`; confirmar la suscripcion por correo de `AlarmEmail`.
3. T-6.5 y T-6.6: crear el primer administrador (`seed_users.py --admin-only --region sa-east-1`); generar `frontend/.env` de release con las salidas del stack; crear el keystore (`keytool`, ver `docs/OPCIONES_PUBLICACION_APP.md`) y compilar el release firmado.
4. T-8.1 y T-2.7: en el A54 con servidor local: login, focos, viento, reporte, brujula contra una referencia en tres rumbos (+-10 grados).
5. T-4.6, T-8.2, T-8.3: modo avion con zona descargada; cola con regreso de la senal (20 reportes en <= 10 s); 401 con cola no vacia; login sin GPS y con permiso denegado; salida del borde de la region; GPS en segundo plano 10 min con pantalla apagada.
6. T-3.5: medir el tamano de `latest.geojson` con datos de temporada alta.
7. T-7.1, T-7.2: rendimiento del mapa (1000 focos, build release) y p95 de login y reporte; registrar mediciones en `docs/`.

## Deuda conocida (fuera de la POC)

- `react-native-geolocation-service` sigue en `package.json` sin uso en JS; quitarlo cambia el autolinking nativo, hacerlo aparte (tambien `jest.config.js` y `SETUP.md`).
- `tsc --noEmit` mantiene 29 errores previos (variables sin uso y tipos).
- La estimacion de 20 KB por tesela y 2 MB de estilo (limite de 50 MB por zona) es un supuesto sin medir.
- `AuthService` puede mostrar mensajes del servidor en ingles para codigos inesperados.
- Sin cambio de contrasena por API, sin listado ni baja de usuarios, teselas propias (PMTiles) y estilo de alto contraste (ADR 0001).
- Sin ingreso manual de direccion de viento sin sensores (WIND-7).

## Matriz de trazabilidad

| Requisito | Estado | Tareas |
|---|---|---|
| AUTH-1,3,4,5,6,7,8 | probado | T-0.1, T-0.4, T-10.6, T-10.11 |
| AUTH-2 | p95 sin medir | T-7.2 |
| USR-1..5,7 | probado | T-0.1, T-10.3, T-10.4, T-10.8 |
| USR-6 | probado el script; falta crear el admin | T-6.5 |
| FIRMS-1,2,3 | probado; alarma sin desplegar | T-0.9, T-10.7, T-6.1 |
| FIRMS-4,5,6 | probado | T-4.1, T-4.2 |
| WIND-1,2,3,4,5,6,7 | probado en pruebas; falta dispositivo | T-2.1..T-2.5, T-2.7 |
| WIND-8 | probado; p95 sin medir | T-7.2 |
| WIND-9,10,11 | probado | T-10.2, T-10.10 |
| WINDV-1..4 | probado | T-1.1, T-10.1, T-10.9 |
| WINDV-5,6 | probado | T-4.1, T-2.6 |
| MAP-1,2,3 | probado | T-0.5, T-3.4 |
| MAP-4 | no medido | T-7.1 |
| MAP-5 | probado; falta dispositivo | T-4.5, T-4.6 |
| MAP-6 | no verificable | T-4.6 |
| GPS-1..3,5,6 | probado; falta dispositivo | T-5.1, T-5.2 |
| GPS-4 | probado en JS y compila; falta dispositivo | T-5.3 |
| INC-1..7 | probado | T-3.2, T-3.3, T-3.4, T-5.3 |
| SYNC-1..7,9 | probado | T-4.3, T-4.4, T-10.10..T-10.14 |
| SYNC-8 | no verificable | T-4.6 |
| REG-1..3 | probado | T-3.1, T-5 (integracion) |
| INFRA-1 | probado | T-0.8 |
| INFRA-2,5,6,7 | definido en plantilla y scripts; sin desplegar | T-6.1, T-6.2, T-6.4 |
| INFRA-3 | local probado; AWS pendiente | T-8.1, T-6.4 |
| INFRA-4 | probado | T-1.4, T-10.13, T-6.6 |
| SEC-1..5 | probado | T-10.3, T-10.5, T-10.6, T-10.9 |
| SEC-6 | probado | T-10.8, T-6.7 |
| PLAT-1,2 | probado | T-2.1 |
| PLAT-3 | configurado; sin keystore | T-6.8, T-6.6 |
