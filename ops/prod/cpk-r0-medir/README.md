# Lo que hay en vivo en Kepler sobre las tablas del precio (`[CPK.0.2]`)

Mide, en **sólo lectura** y desde `md`, lo que R2 de la Fase CPK necesita saber antes de escribir un precio en Kepler
([`FASE_CPK`](../../../docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md) §2.8, N2). Lo mide sobre
cuatro tablas del esquema `md`: `kdii`, `kdpv_prov_prod`, `kdpv_prod_util` y `kdpv_bitacora_precios`.

- **Tipos, longitudes y nulos de cada columna.** Por ejemplo, cuánto cabe en `kdpv_bitacora_precios.c9`, adonde va el
  motivo.
- **Llaves, restricciones e índices.**
- **Disparadores**, con el código de su función y su `md5`, para saber si son los mismos en todos los servidores.
- **Reglas** (`pg_rules`).
- **Permisos de `kepler_push`**, tabla por tabla y **columna por columna** (`UPDATE` e `INSERT`).
- **Replicación hacia el ODS**: en qué publicación lógica sale cada tabla. El ODS llega por suscripciones
  ([`RUNBOOK_REPLICACION_LOGICA.md`](../../../docs/IMPLEMENTACION/RUNBOOK_REPLICACION_LOGICA.md)), así que una
  tabla sin publicación no llega al ODS.
- **Si existe `md.kdlogmov`**, la bitácora que la forma de Kepler dejó de escribir.

⛔ No lee ningún renglón de las tablas: sólo el catálogo de Postgres (`pg_catalog`). No usa `information_schema`,
porque esconde las columnas de las tablas sobre las que el usuario no tiene permiso. La sesión se abre en sólo lectura
(`solo_lectura: "on"` en la salida lo prueba) y cada consulta tiene un tiempo máximo de 15 s. Kepler sólo acepta a
`kepler_push` desde `md`, así que se empaqueta y se corre allá, como
[`ensayo-autorizacion-kepler`](../ensayo-autorizacion-kepler/README.md).

## Antes

Nada. No pide permisos nuevos: `has_column_privilege` y `pg_catalog` responden aunque `kepler_push` no tenga `SELECT`
sobre la tabla. Un servidor que no contesta, o sin renglón de `pg_hba` para `md`, queda con su error y los demás se
miden igual.

## Cómo se corre

Desde la máquina que tiene las variables `KEPLER_PUSH_URL_00` … `KEPLER_PUSH_URL_08` y la llave de `md`. Las
direcciones van por la entrada, una línea `<nombre> <url>` por servidor; nunca en la línea de comandos.

```bash
node ops/prod/cpk-r0-medir/empaquetar.js /tmp/cpk-r0.cjs        # no lleva credenciales
scp /tmp/cpk-r0.cjs superoot@192.168.0.222:/tmp/cpk-r0.cjs
for s in 00 01 02 03 04 05 06 07 08; do v="KEPLER_PUSH_URL_$s"; [ -n "${!v}" ] && echo "$s ${!v}"; done \
  | ssh superoot@192.168.0.222 'docker run --rm -i --network host -v /tmp/cpk-r0.cjs:/e.cjs:ro mirror.gcr.io/library/node:22-alpine node /e.cjs' \
  > cpk-r0-$(TZ=America/Mexico_City date +%F).json
ssh superoot@192.168.0.222 'rm -f /tmp/cpk-r0.cjs'
```

Para medir también el Concentrador (D8, `[CPK.0.3]`), se agrega una línea `concentrador <url>` a la entrada.

## Cómo se lee

En la terminal sale una línea por servidor y un resumen de la comparación:

```
01: medido · <n> columnas · <n> disparadores
00: no se pudo conectar: <el error de Postgres>
comparación: 28 aspectos · <n> distintos entre servidores · <n> con algún servidor sin dato
```

El JSON trae dos partes.

- **`servidores.<nombre>`**: lo medido en cada uno. Cada consulta trae sus filas o su propio `error`. Si una falla,
  las demás siguen.
- **`comparacion`**: cada tabla × aspecto (columnas, llaves, índices, disparadores, permisos, columnas que
  `kepler_push` puede actualizar, replicación). Agrupa los servidores por su huella.
  - **`iguales: false`** quiere decir que hay más de un grupo: ese aspecto difiere entre sucursales, y R2 no puede
    dar por hecho que escribir en una es igual que escribir en otra.
  - **`sin_dato`** lista los servidores que no contestaron. Nunca se cuentan como iguales.
  - Los disparadores se comparan por su `md5`. El código completo está en `servidores.<nombre>.disparadores[].fuente`.

Lo que se busca primero:

| Pregunta de R2 | Dónde |
|---|---|
| ¿Cabe el motivo en la bitácora? | `columnas`, `kdpv_bitacora_precios`, `c9`: el `tipo` dice la longitud |
| ¿Hay un disparador que recalcule el precio o escriba en otra tabla al guardar? | `disparadores` de `kdii` y `kdpv_prod_util`: `definicion` y `fuente` |
| ¿Qué columnas puede escribir `kepler_push` hoy? | `columnas`, `puede_update` / `puede_insert` |
| ¿Es igual en las nueve sucursales? | `comparacion`, `iguales` |
| ¿Lo que escriba llega al ODS? | `publicaciones` por tabla |

## Resultado

| Fecha | Servidores | Resultado |
|---|---|---|
| — | — | Sin correr. Lo corre Edgar desde `md`. |
