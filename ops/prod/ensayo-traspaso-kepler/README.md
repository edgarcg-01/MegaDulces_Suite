# Ensayo del traspaso `N-A-26` contra el Kepler vivo (`[CB.95]`)

Corre el `KeplerTraspasoSinkAdapter` **real** contra el Kepler de oficinas (`00`) y termina en `ROLLBACK`: no escribe
nada. El único paso que escribe (`confirmar`) se cambia por revisar las tablas temporales
(`kepler-traspaso-sink.revision.ts`): el documento con el folio del contador, la póliza E de dos renglones en la `102`,
la fila `102` de `kdc126` y los permisos que pide escribir de verdad.

> ⛔⛔ **Este ensayo es la ÚNICA forma de probar la escritura contra el Kepler vivo.** Nunca se prueba escribiendo de
> verdad «para luego cancelar» ([`GOTCHAS.md` §94](../../../docs/GOTCHAS.md)).

**Por qué desde `md`:** `pg_hba.conf` de Kepler sólo acepta a `kepler_push` desde `md`. En `md` no hay `node` ni el
repo: el ensayo se empaqueta en un archivo y corre en un contenedor que se borra al terminar (como
[`ensayo-pago-kepler`](../ensayo-pago-kepler/README.md)).

## Cómo se corre

1. Los permisos, primero en seco y luego de verdad (no encienden nada):
   ```bash
   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/cb95_traspasos.sql --servidores 00
   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/cb95_traspasos.sql --servidores 00 --aplicar
   ```
2. Empaquetar en la máquina de trabajo (el archivo no lleva credenciales) y subirlo:
   ```bash
   node ops/prod/ensayo-traspaso-kepler/empaquetar.js /tmp/ensayo-traspaso.cjs
   scp /tmp/ensayo-traspaso.cjs superoot@192.168.0.222:/tmp/ensayo-traspaso-cb95.cjs
   ```
3. Elegir la **plantilla**: un `N-A-26` vivo, de serie 1, no cancelado, de `00` (p. ej. el `0001324`, el de la captura con
   que se pidió el módulo). Es el mismo valor que va en `KEPLER_TRASPASO_TEMPLATE_FOLIO_00`.
4. Correrlo dos veces: con la fecha de hoy y con una de un **mes pasado** (prueba el permiso de esa tabla de pólizas,
   que es lo que pide el barrido del historial). La conexión entra por la entrada estándar, nunca en la línea de comandos:
   ```bash
   for f in "" '"fecha":"2026-05-12",'; do
     { echo "$KEPLER_PUSH_URL_00"; echo "{${f}\"plantilla\":\"0001324\",\"origen\":\"1604\",\"destino\":\"2169\",\"importe\":0.01}"; } \
       | ssh superoot@192.168.0.222 'docker run --rm -i --network host -v /tmp/ensayo-traspaso-cb95.cjs:/e.cjs:ro mirror.gcr.io/library/node:22-alpine node /e.cjs'
   done
   ssh superoot@192.168.0.222 'rm -f /tmp/ensayo-traspaso-cb95.cjs'
   ```
5. Leer la salida. **Verde** = `"resultado": {"estado": "escrito", …}`, `fallas: []` y `revisado` con el documento, los dos
   renglones y `kdc126_102`. La última línea es el **control**: los documentos con la marca del ensayo en Kepler tienen que
   ser **0** (si no, sale con código 2: avisar a quien administra Kepler).

## Después del ensayo verde: encender

El worker ya lee el secreto `kepler-push` (`ops/k3s/42-worker.deployment.yaml`, `envFrom`), el mismo de donde saca
`KEPLER_PUSH_URL_00` para el pago a proveedor. Se agregan dos líneas al **archivo maestro** de ese secreto (fuera del
repo, `ops/prod/kepler-push-secretos.js`), en la sección del `00`, y se vuelve a crear el secreto como dice su runbook §9:

```
KEPLER_TRASPASO_ESCRITURA=encendida
KEPLER_TRASPASO_TEMPLATE_FOLIO_00=0001324
# KEPLER_PUSH_URL_00 ya está (PGP.106)
```

Luego `kubectl -n prod rollout restart deployment/worker`.

Antes: la migración `20261201141144_cb96_bitacora_traspasos_kepler` aplicada (`apply-one-migration-prod.js`), y avisar a
Contabilidad: el barrido escribe en los meses pasados de 2026 (pólizas y `kdc126` de esos meses). La primera pasada corre
al arrancar el worker; el registro dice `traspasos a Kepler: N candidatos · N escritos · …`. Para apagar:
`KEPLER_TRASPASO_ESCRITURA` distinto de `encendida` (o `DISABLE_TRASPASOS_KEPLER=true`, que además deja de leer).

## Probado antes de llegar aquí (fuera de `md`)

| Fecha | Dónde | Resultado |
|---|---|---|
| 2026-12-01 | Postgres local con la estructura de `kepler_ods` y filas reales del ODS (fuera del repo) | El adaptador real **con COMMIT**: documento con el folio del contador (`KFNA2601.00` 1326 → 1327), póliza E 1A/2C en la `102`, `kdc126` +importe en cargo y abono de los dos juegos; segunda vez = «ya estaba» por la marca; uno tecleado después de la réplica se liga; mayo (sin ningún `N-A-26` de base) se escribe; apagado y plantilla inexistente cortan. 15/15 |
| 2026-12-01 | Ídem + la migración real y el servicio como `app_runtime` bajo RLS | La pasada escribe los 43 de noviembre que faltaban y liga 1, sin rechazos ni marcas repetidas; la segunda pasada no escribe nada; confirmar con el cuerpo de la pantalla; el PDF de soporte. 21/21 |

⚠️ Lo que el Postgres local NO prueba y sí este ensayo: los tipos reales de las columnas de `md` (el local las tiene como
`text`/`numeric`/`timestamp`), los permisos de `kepler_push` y el contador vivo.
