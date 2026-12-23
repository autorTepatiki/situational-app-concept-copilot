# Especificacion v2: Fire Monitoring (POC)

Reemplaza a `../fire-monitoring-app/` (v1) para el alcance de la POC. La v1 queda como historial y no se edita.
Fase 2 (tracks, fotos, navegacion, biblioteca) sigue en `../fire-monitoring-app-fase2/` y no se toca.

## Cambios respecto a v1

1. **Un solo contrato de API**: `docs/api/openapi.yaml`. `design.md` ya no repite endpoints ni cuerpos. Se eliminan
   `/auth/login`, `/auth/refresh`, `DELETE /users/{id}`, `/fires/incident-region` y los parametros `incidentRegionOnly` / `incidentRegion`.
2. **IDs de requisito con nombre** (`AUTH-2`, `WIND-4`, `INC-3`) en lugar de numeros. Los numeros de v1 no coincidian con los de `tasks.md`.
   La tabla de equivalencias esta al final de `requirements.md`.
3. **Una politica por tema**: region de incidente (INC), convencion de viento (WIND), sincronizacion (SYNC). Donde v1 se contradecia, v2 elige una y
   lo registra en `design.md` como decision `D-n`.
4. **Criterios medibles**: cada meta numerica tiene dispositivo, red y modo de ejecucion en la tabla "Condiciones de prueba".
5. **Tareas renumeradas** con estado real y matriz de trazabilidad (`tasks.md`).

## Decisiones

Confirmadas por el responsable del proyecto:

| ID | Decision |
|---|---|
| D-3 | Norte verdadero, con declinacion aplicada en el dispositivo |
| D-4 | `direccion = rumbo verdadero del dispositivo`; se elimina la resta del rumbo de referencia |
| D-5 | Filtro de 50 km en el cliente (falta medir el tamano de `latest.geojson`, tarea T-3.5) |
| D-9 | Tope de 500 reportes en la cola |
| D-11 | Solo Android; iOS fuera de la POC |
| D-12 | Region AWS `sa-east-1` |

Tambien confirmadas: D-6 (GPS al iniciar sesion: posicion nueva, ultima conocida, region guardada, y si no hay ninguna, sin region con aviso) y D-7 (cache en SQLite).

Confirmadas tras la auditoria: D-15 (`wind` usa un modulo compartido de clima en proceso, con cache de 5 min en memoria sobre la tabla existente) y D-16 (limitador de login fail-closed, 503).

No quedan decisiones pendientes.

## Auditoria contra el codigo

`audit-backend.md` y `audit-frontend.md` contienen la evidencia por requisito (archivo y linea). `tasks.md` resume el estado y la trazabilidad.
Estado final: backend 609 y frontend 530 pruebas pasan. Antes de las correcciones eran 364 y 246. Los defectos de la auditoria en backend, infraestructura, scripts y cola de sincronizacion se corrigieron (ver "Correcciones aplicadas" en `tasks.md`). La construccion nueva (sensores reales, region de incidente, SQLite, GPS en segundo plano) tambien esta hecha; quedan solo las verificaciones y el despliegue que requieren AWS o dispositivo (ver "Pendientes manuales" en `tasks.md`).

## Brechas detectadas que v2 no resuelve (fuera de la POC, anotadas)

- No hay endpoint de cambio ni de restablecimiento de contrasena. Se hace con script de operador.
- No hay listado ni baja de usuarios.
- Origen de teselas propio (PMTiles) y estilo de alto contraste: pendiente para produccion (ADR 0001).



