# Requisitos v2: Fire Monitoring (POC)

## Alcance

App movil React Native para brigadistas forestales: ver focos de calor (NASA FIRMS), reportar viento medido con el dispositivo, ver
el viento reportado por otros y por una API meteorologica, y operar sin red. Backend serverless en AWS (Lambda Function URL, DynamoDB, S3 + CloudFront).

Fuera de alcance (Fase 2): tracks GPX, fotos, navegacion por tracks, biblioteca de tracks, APRS/LoRa.
Plataforma de la POC: solo Android (decision D-11, confirmada). iOS queda fuera de alcance.

Fuente de verdad del contrato HTTP: `docs/api/openapi.yaml`. Estos requisitos no repiten rutas ni cuerpos.

## Glosario

- **App**: aplicacion React Native.
- **API**: las cuatro Lambdas con Function URL: auth, users, wind, weather.
- **Region_Config**: parametros por pais embebidos en la app (bbox, zona horaria, idioma, unidades) y `backend/ingest/regions.json` (bbox de ingesta).
- **Region_Incidente**: circulo de 50 km de radio alrededor de un centro. El centro sale del GPS al iniciar sesion o lo define el usuario.
- **Cola**: reportes de viento guardados en el dispositivo y pendientes de envio.
- **Rumbo verdadero**: grados 0 a 359 en sentido horario desde el norte geografico.
- **Direccion del viento**: rumbo verdadero desde el cual sopla el viento (convencion meteorologica; la misma de `wind.deg` de OpenWeatherMap).

## Condiciones de prueba

Toda meta numerica se mide con estas condiciones. Si no se indica otra, aplica la columna "Referencia".

| Elemento | Referencia |
|---|---|
| Dispositivo | Samsung Galaxy A54 (Android 14), build **release**. Compatibilidad minima: emulador Android API 26. |
| Red "buena" | 4G con >= 10 Mbps y latencia <= 100 ms |
| Red "debil" | 1 Mbps y latencia 300 ms (perfil de emulador o limitador de red) |
| Sin red | Modo avion |
| Backend | Desplegado en AWS, invocacion en caliente (se descarta la primera tras 15 min de inactividad). La latencia de "arranque en frio" se mide aparte y no tiene meta. |
| Estadistica | 30 mediciones por escenario, descartar 3 mediciones de calentamiento y usar p95; no se eliminan atipicos. |
| Datos | FIRMS de prueba con 1000 focos en el viewport; cola de 20 reportes |

## Requisitos

### AUTH: Autenticacion

- AUTH-1: La API ofrece `POST /login` con usuario y contrasena.
- AUTH-2: Con credenciales validas devuelve token JWT (HS256) en <= 2 s, p95, medido contra el stack desplegado (red buena, backend en caliente).
- AUTH-3: Con credenciales invalidas devuelve 401 sin indicar si fallo el usuario o la contrasena.
- AUTH-4: El token dura 24 h y vale para todos los servicios. No hay renovacion de token en la POC: al vencer o ante un 401, la App vuelve a la pantalla de login.
- AUTH-5: La App guarda el token en el almacen seguro del sistema (Keychain/Keystore) y nunca la contrasena. La sesion sobrevive al reinicio de la App.
- AUTH-6: Las contrasenas se guardan con bcrypt de 10 o mas rondas.
- AUTH-7: El login tiene limite propio por usuario normalizado y por IP de origen. En una ventana fija de 15 minutos se permiten como maximo 5 intentos fallidos por usuario y 20 intentos fallidos por IP; al excederse responde 429 con `Retry-After` y bloquea durante 15 minutos. Si el limitador no puede consultar su tabla (error de DynamoDB o de red), el login responde 503 y no deja pasar (fail-closed, decision D-16).
- AUTH-8: Un 401 con la cola de reportes no vacia no borra la cola. Ver SYNC-6.

### USR: Usuarios

- USR-1: Solo un administrador crea usuarios (`POST /users`). Campos obligatorios: `username` (3 a 50 caracteres ASCII `[A-Za-z0-9_]`; Unicode se rechaza), `password` (8 a 72 **bytes** UTF-8), `role` (`brigadista` o `admin`). Un cuerpo que no es un objeto, o un campo de tipo incorrecto, responde 400, nunca 500.
- USR-2: `GET /users/{id}`: admin cualquiera; un usuario solo el propio.
- USR-3: `PUT /users/{id}`: admin cualquiera; un usuario solo puede cambiar su propio `username` y nunca su rol.
- USR-4: `username` es unico y la unicidad la garantiza la base (escritura condicional o transaccion con un item de reserva del nombre), no una lectura previa. Si existe responde 409, tambien con dos altas simultaneas.
- USR-5: El rol se relee de la base en cada peticion, no del token.
- USR-6: El primer administrador se crea con `backend/auth/seed_users.py --admin-only`, ejecutado por un operador con credenciales AWS. La contrasena se pide por consola (minimo 12 caracteres). `--test-users` solo se usa contra el servidor local.
- USR-7: No hay baja, listado ni cambio de contrasena por API en la POC.

### FIRMS: Focos de calor

- FIRMS-1: Una Lambda programada ingiere FIRMS cada 30 min (`ScheduleMinutes`, valores permitidos 10, 15, 20, 30 o 60), consulta por defecto `VIIRS_NOAA21_NRT` y `VIIRS_NOAA20_NRT`, convierte a GeoJSON (RFC 7946), redondea latitud y longitud a 4 decimales y deduplica cuando la hora de adquisicion difiere en menos de 30 minutos, y publica `fires/{REGION_CODE}/latest.geojson` en S3 con `Cache-Control: max-age=300`.
- FIRMS-2: La ingesta filtra solo por el bbox del pais (Region_Config). **No** filtra por Region_Incidente (ver INC-4).
- FIRMS-3: Una fila CSV invalida se descarta individualmente, se registra como aviso y no impide procesar el resto. Una corrida con al menos una fuente valida y sin detecciones conserva `latest.geojson` anterior. Si todas las fuentes fallan, no sobrescribe `latest.geojson` y emite alarma.
- FIRMS-4: La App descarga el archivo por CloudFront al abrir y cada 5 min mientras esta en primer plano. Tras recibir un archivo nuevo, actualiza el mapa en <= 5 s.
- FIRMS-5: La App guarda el ultimo archivo recibido (completo, del pais) y su hora de descarga. Sin red muestra ese archivo con la hora de actualizacion visible.
- FIRMS-6: Cada foco tocado muestra hora de deteccion, confianza y brillo. El GeoJSON minimo conserva las propiedades `source`, `acq_utc`, `confidence` y `brightness_k`.

### WIND: Reporte de viento

- WIND-1: La App usa acelerometro y magnetometro mediante una unica interfaz (`SensorService`).
- WIND-2: Al iniciar un reporte, la App muestra instrucciones: sostener el dispositivo horizontal y apuntar el borde superior **hacia donde viene el viento** (de cara al viento).
- WIND-3: Calibracion: si la precision del magnetometro es baja, la App pide el movimiento en ocho. La calibracion solo se confirma con inclinacion <= 15 grados; con mas, muestra aviso y bloquea la confirmacion.
- WIND-4: `direccion = rumbo verdadero del borde superior del dispositivo`, promedio circular de 3 s con filtro paso bajo, redondeado a entero 0 a 359 (decision D-3, D-4). La App aplica la declinacion magnetica en el dispositivo. No se resta ningun rumbo de referencia.
- WIND-5: `calibration.referenceHeading` registra el rumbo al confirmar la calibracion y `calibration.timestamp` su hora. Son datos de auditoria; no entran en el calculo.
- WIND-6: La velocidad la ingresa el usuario en km/h, entre 0 y 200. La API siempre trabaja en km/h; las unidades de Region_Config solo cambian lo que se muestra.
- WIND-7: Si el dispositivo no tiene magnetometro o acelerometro, o se niega el acceso, el reporte de viento queda deshabilitado con un mensaje que lo explica. No hay ingreso manual de direccion en la POC, porque el contrato exige `calibration` y no distingue mediciones manuales.
- WIND-8: `POST /wind/reports` guarda el reporte con la identidad tomada del token, nunca de campos ni headers del cliente. Responde en <= 2 s, p95, con `reportId`, `confirmationCode`, `receivedAt`.
- WIND-9: Timestamps en segundos Unix UTC. El backend rechaza con 400 los futuros (> 300 s), los anteriores a 7 dias y los valores en milisegundos (> 10^11).
- WIND-10: `clientReportId` es obligatorio. Reenviar el mismo identificador no duplica el reporte y devuelve el mismo `reportId` y `confirmationCode` (`receivedAt` puede diferir). Si se reutiliza con contenido distinto, la API devuelve el reporte original confirmado y nunca reemplaza ni crea un segundo reporte.
- WIND-11: Los reportes se borran a los 7 dias de su **recepcion** (TTL calculado con la hora del servidor, no con el `timestamp` del cliente).

### WINDV: Consulta de viento

- WINDV-1: `GET /wind/reports?bbox=&hours=` devuelve `userReports` y `apiData` (clima) de las ultimas `hours` horas (por defecto 6) dentro del bbox, hasta 100 celdas geohash de precision 4.
- WINDV-2: La App consulta el bbox del viewport (recortado a `WIND_QUERY_MAX_DEGREES`) al mover el mapa (espera de 800 ms) y cada 5 min.
- WINDV-3: Datos de brigadistas y de la API meteorologica son capas distintas, con simbolos distintos.
- WINDV-4: Proveedor meteorologico: OpenWeatherMap, con cache de 5 min en el backend (memoria del contenedor mas tabla DynamoDB compartida, decision D-15). Si la clave falta o el proveedor falla, `apiData` vuelve vacio, la respuesta es 200 y ese resultado no se cachea; la App muestra solo reportes de brigadistas.
- WINDV-5: La App guarda la ultima respuesta por bbox y hora; sin red la muestra con su hora de actualizacion.
- WINDV-6: La flecha apunta hacia donde va el viento: rotacion = `(direccion + 180) mod 360`. El detalle tocado muestra reportante, hora, velocidad y direccion en texto ("del NE, 45 grados").

### MAP: Mapa

- MAP-1: Mapa base MapLibre con estilo configurable (`MAP_STYLE_URL`; POC: OpenFreeMap "liberty").
- MAP-2: Capas independientes con interruptor: focos, viento de brigadistas, viento de API, posicion propia, borde de Region_Incidente. La visibilidad se guarda entre sesiones.
- MAP-3: Con mas de 1000 focos cargados (despues del filtro de region), la App los agrupa con contador.
- MAP-4: Rendimiento, build release en A54 con 1000 focos: vista inicial en <= 3 s desde el arranque en frio con red buena y mapa ya descargado; arrastrar y hacer zoom sin cuadros de mas de 33 ms (p95); teselas nuevas visibles en <= 1 s con red buena.
- MAP-5: Descarga offline: el usuario descarga la zona visible con boton; maximo 3000 teselas y 50 MB por descarga, zoom 6 a 14, minimo util 11; User-Agent propio. Las zonas se pueden listar y borrar. No hay cache LRU de 500 MB.
- MAP-6: Sin red, las zonas descargadas se ven sin conexion (verificado en modo avion).

### GPS: Ubicacion

- GPS-1: La App pide permiso de ubicacion en el primer uso. Si se niega, sigue funcionando sin posicion propia y muestra como activarlo.
- GPS-2: En primer plano solicita una posicion con intervalo de 5 s; se omiten las actualizaciones de menos de 10 m de desplazamiento.
- GPS-3: Boton para centrar el mapa en la posicion propia; indicador de precision (metros).
- GPS-4: Seguimiento en segundo plano: opcional, desactivado por defecto, con interruptor en ajustes, servicio en primer plano con notificacion visible. Criterio: con el interruptor activo y la pantalla apagada 10 min, al menos una posicion cada 30 s en el A54. La posicion en segundo plano **no se envia** al backend; solo alimenta INC-6.
- GPS-5: La ubicacion solo sale del dispositivo dentro de un reporte de viento (y en `GET` solo como bbox).
- GPS-6: Un unico servicio de ubicacion (se retira `GPSTrackerService` o `SimpleLocation`; ver tarea T-GPS-1).

### INC: Region de incidente

- INC-1: Al iniciar sesion con exito, la App pide una posicion (espera maxima 10 s). Centro = esa posicion. El login nunca se bloquea por falta de GPS.
- INC-2: Si no hay posicion en esos 10 s: (1) usa la ultima conocida de hace menos de 30 min; (2) si no, la region guardada de la sesion anterior; (3) si no hay ninguna, no hay Region_Incidente: el mapa se centra en el centro del pais (Region_Config), muestra todos los focos del pais y un aviso persistente "Sin region de incidente" con acciones "Usar mi ubicacion" y "Elegir en el mapa".
- INC-3: Radio fijo de 50 km (Haversine). La region (centro, radio, hora, usuario) se guarda en el dispositivo y sobrevive al reinicio. Solo cambia en un inicio de sesion con posicion valida, por aceptacion del aviso INC-6, o por eleccion manual.
- INC-4: Donde se filtra (decision D-5): los focos se filtran en la App por distancia <= 50 km sobre el archivo del pais; el viento se pide con el bbox que circunscribe exactamente el circulo calculado con latitud ± 50/111.195 km y longitud ± 50/(111.195*cos(latitud)); la App descarta lo que quede a mas de 50 km. El backend no conoce la region de incidente.
- INC-5: El mapa abre centrado en la region y dibuja su borde. Sin red usa la region guardada y los datos cacheados.
- INC-6: Si la posicion queda a mas de 5 km fuera del borde (> 55 km del centro), la App ofrece mover el centro. Si el usuario rechaza, no vuelve a preguntar por 30 min. Con el seguimiento en segundo plano activo, el aviso se muestra al volver a primer plano.
- INC-7: Cambiar de region vuelve a filtrar los datos cacheados sin pedir red.

### SYNC: Cola y sincronizacion (decision D-8, D-9)

- SYNC-1: La App detecta el regreso de la conexion en <= 5 s (NetInfo) y al volver a primer plano; muestra indicador de conexion.
- SYNC-2: Sin red o ante un error reintentable, el reporte se guarda en la Cola con un `clientReportId` generado en el dispositivo. Tope: 500 reportes; al llegar, se rechazan los nuevos con aviso visible. Nunca se descarta uno silenciosamente. La migracion desde AsyncStorage a SQLite bloquea temporalmente el envio y avisa si no puede completarse; conserva la cola original. Si SQLite no puede escribir, se deshabilita temporalmente el envio de nuevos reportes y se muestra una advertencia persistente.
- SYNC-3: Al detectar conexion, envia en orden cronologico por `capturedAt` (timestamp de medicion), uno por vez. Un reporte fallido no bloquea a los siguientes.
- SYNC-4: Reintentos por reporte: espera 1, 2, 4, 8 ... s, tope de 5 min. Errores de red, timeout y 5xx no tienen tope de intentos. Caduca a los 7 dias y queda marcado como "vencido".
- SYNC-5: Un 4xx distinto de 401 y 429 es fallo definitivo: el reporte queda visible como "No enviado" con acciones Reintentar y Descartar; Descartar requiere confirmacion. El 429 respeta `Retry-After`.
- SYNC-6: Un 401 pausa la Cola, lleva a login y reanuda al volver a iniciar sesion. Los reportes de otro usuario se conservan y no se envian con un token ajeno.
- SYNC-7: Se elimina de la Cola solo tras recibir la confirmacion, y el cambio se persiste de inmediato (por reporte, no al final del ciclo).
- SYNC-8: Tiempo: con la Cola en <= 20 reportes, red buena y backend en caliente, el ultimo reporte se confirma en <= 10 s desde que se detecta la conexion. Con colas mayores no hay meta de tiempo; la App muestra progreso (n de m).
- SYNC-9: Estado visible: pendiente, enviando, completo, no enviado, vencido.

### REG: Configuracion regional

- REG-1: Region_Config define codigo de pais, bbox, centro por defecto del mapa, zona horaria, idioma y unidades (temperatura, velocidad del viento, distancia). Argentina (`ARG`) usa bbox `[-73.6,-55.1,-53.6,-21.8]`, centro `[-38.4161,-63.6167]`, zona horaria `America/Argentina/Buenos_Aires`, idioma español e interfaz en español, velocidad del viento en km/h y distancia en km.
- REG-2: Cambiar de pais en el backend se hace con `RegionCode` o `BboxOverride` al desplegar. En la App, con una entrada nueva en Region_Config y una nueva compilacion. No hay cambio de region en caliente en la POC.
- REG-3: Las unidades de Region_Config se aplican solo a lo mostrado.

### INFRA: Infraestructura y configuracion

- INFRA-1: Lambdas Python 3.12 con Function URL, sin API Gateway, desplegadas con SAM (`scripts/deploy.sh`). Codigo compartido y dependencias en `CommonLayer`.
- INFRA-2: Datos en DynamoDB con cifrado en reposo; S3 con versionado y cifrado; CloudFront delante de S3.
- INFRA-3: Entornos: **local** (`backend/scripts/local_server.py`, `adb reverse`, HTTP permitido solo en builds debug) y **poc-aws** (un stack, HTTPS). No hay dev/staging separados en la POC.
- INFRA-4: La App recibe, al compilar, `AUTH_FUNCTION_URL`, `USERS_FUNCTION_URL`, `WIND_FUNCTION_URL`, `WEATHER_FUNCTION_URL`, `FIRMS_CLOUDFRONT_URL`, `MAP_STYLE_URL` (las seis en `frontend/.env.example`). Los valores son las salidas del stack, salvo `MAP_STYLE_URL` (la del proveedor de teselas). Un build release con cualquiera de las seis vacia o no HTTPS no arranca.
- INFRA-5: Secretos en SSM Parameter Store (SecureString): `/fireaware/firms-map-key`, `/fireaware/jwt-secret`, `/fireaware/openweather-api-key`. Se crean a mano antes del primer despliegue (`infra/README.md`) y `deploy.sh` comprueba que los tres existan. Ningun secreto va en el repositorio, en el bundle de la App ni en `frontend/.env`.
- INFRA-6: Region AWS `sa-east-1` (decision D-12, confirmada). `deploy.sh` exige perfil y cuenta explicitos.
- INFRA-7: Alarmas por correo (SNS): error de Lambda > 5 %, ingesta FIRMS sin datos 3 corridas seguidas.

### SEC: Seguridad

- SEC-1: Toda ruta salvo `POST /login` exige `Authorization: Bearer <jwt>` (las Function URL son publicas).
- SEC-2: Toda entrada se valida en el backend (tipos, rangos, longitudes, enumeraciones, coordenadas).
- SEC-3: Cubo de fichas por usuario, compartido por users, wind y weather: capacidad 100, recarga 100 por minuto (en un minuto se admiten hasta 100 de rafaga mas la recarga); 429 con `Retry-After`. Cada peticion de la App cuenta una vez, tambien las que `wind` hace internamente a `weather` (decision D-15). Ante cualquier falla de consulta (error de DynamoDB o de red) el limitador de la API deja pasar (fail-open, deliberado); el de login no (AUTH-7).
- SEC-4: Todo el trafico por HTTPS (TLS 1.2+). Los builds release rechazan URLs no HTTPS.
- SEC-5: Todo error usa el formato plano `{error, message, field?}` de `openapi.yaml`: `error` es un codigo corto estable, `message` siempre esta presente y `field` solo en validaciones. El 429 declara `retry_after` en el esquema. Todas las respuestas aplicables documentan tambien 500 y, cuando corresponde, 503.
- SEC-6: Los logs no contienen contrasenas, tokens ni claves.
- SEC-7: Antes de descargar o usar teselas se muestra un aviso de privacidad. OpenFreeMap se usa solamente como proveedor POC. El origen de teselas propio o contratado sera requisito antes de produccion.

### PLAT: Plataforma

- PLAT-1: React Native con TypeScript. Android 8.0 (API 26) o superior. iOS fuera de la POC. Codigo nativo propio < 10 % del repositorio de la App.
- PLAT-2: Los sensores se acceden mediante una interfaz unica (`SensorService`) para aislar el codigo nativo (ver WIND-1).
- PLAT-3: El APK de distribucion se firma con una clave propia (no la de debug) y el `targetSdk` cumple lo que exija el canal de distribucion elegido.

## Equivalencias v1 a v2

| v1 | v2 |
|---|---|
| 1.1-1.6 | AUTH-1..5 |
| 2.1-2.5 | USR-1..4 |
| 3.1-3.7 | FIRMS-1..6 |
| 4.1-4.9, 13.1-13.7 | WIND-1..11, SYNC-2 |
| 5.1-5.6 | WINDV-1..6 |
| 6.1-6.8, 15.1-15.6 | MAP-1..4, WINDV-6, FIRMS-6 |
| 7.1-7.7, 14.1-14.7 | MAP-5..6, SYNC-1..9, FIRMS-5, WINDV-5 |
| 8.1-8.7 | GPS-1..4 |
| 9.1-9.6 | PLAT-1..2 |
| 10.1-10.5 | REG-1..3 |
| 11.1-11.7 | INC-1..7 |
| 12.1-12.6 | INFRA-1..3 |
| 16.1-16.12 | AUTH-6,7; SEC-1..6; USR-3; INFRA-4 |
| 17-20 | Fase 2 |


