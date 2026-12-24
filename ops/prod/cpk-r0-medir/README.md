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

En `md` no hay Docker ni Node: [`correr-pod.sh`](../correr-pod.sh) corre el `.cjs` en un pod de un solo uso con la
imagen del `worker`, le pasa la entrada, devuelve su código de salida y lo borra. Las direcciones salen del secreto
`kepler-push` y van por la entrada, una línea `<nombre> <url>` por servidor; nunca en la línea de comandos.

```bash
# en la laptop: empaquetar (no lleva credenciales)
node ops/prod/cpk-r0-medir/empaquetar.js /ruta/cpk-r0.cjs
scp /ruta/cpk-r0.cjs superoot@192.168.0.222:/tmp/cpk-r0.cjs

# en md
for n in 00 01 02 03 04 05 06 07 08; do
  printf '%s %s\n' "$n" "$(kubectl -n prod get secret kepler-push -o jsonpath="{.data.KEPLER_PUSH_URL_$n}" | base64 -d)"
done | sh ~/ops/prod/correr-pod.sh -i --red-host -v /tmp/cpk-r0.cjs:/e.cjs --entrypoint node @worker /e.cjs \
  > ~/cpk-r0-$(TZ=America/Mexico_City date +%F).json
rm -f /tmp/cpk-r0.cjs
```

Una sucursal sin dirección en el secreto queda «sin dato», no desaparece de la comparación. Si no se midió ningún
servidor, sale con código 1.

⛔ El JSON se guarda fuera del repo, que es público: lleva el código de los disparadores de Kepler.

Para medir también el Concentrador (D8, `[CPK.0.3]`), se agrega una línea `concentrador <url>` a la entrada.

## Cómo se lee

En la terminal sale una línea por servidor y un resumen de la comparación:

```
01: medido · <n> columnas · <n> disparadores
00: no se pudo conectar: <el error de Postgres>
comparación: 28 aspectos · <n> iguales en todos · <n> distintos entre servidores · <n> con algún servidor sin dato
```

El JSON trae dos partes.

- **`servidores.<nombre>`**: lo medido en cada uno. Cada consulta trae sus filas o su propio `error`. Si una falla,
  las demás siguen.
- **`comparacion`**: cada tabla × aspecto (columnas, llaves, índices, disparadores, permisos, columnas que
  `kepler_push` puede actualizar, replicación). Agrupa los servidores por su huella.
  - **`iguales: false`** quiere decir que hay más de un grupo: ese aspecto difiere entre sucursales, y R2 no puede
    dar por hecho que escribir en una es igual que escribir en otra.
  - **`iguales: null`** quiere decir que no se sabe: los que contestaron coinciden, pero falta alguno (o faltan todos).
    Sólo `true` dice que todos contestaron y son iguales.
  - **`sin_dato`** lista los servidores que no contestaron. Nunca se cuentan como iguales.
  - Los disparadores se comparan por su definición (momento, evento y condición) y el `md5` de su función. El
    código completo está en `servidores.<nombre>.disparadores[].fuente`.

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
