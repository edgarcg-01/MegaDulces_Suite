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
| 2026-12-23 | Las nueve (`00`–`08`), Postgres 16.4, `solo_lectura: "on"`; ninguna consulta falló. Falta el Concentrador (`[CPK.0.3]`) | 28 aspectos: 24 iguales en las nueve y 4 distintos, los cuatro por el nombre de la publicación. El detalle está abajo |

**Lo que sale del 2026-12-23**, igual en las nueve salvo donde se dice:

- **Motivo:** `kdpv_bitacora_precios.c9` es `varchar(100)`. Caben los 80 caracteres que hoy acepta la Suite y quedan 20
  para la marca y el folio.
- **Disparadores y reglas:** ninguno en las cuatro tablas. La base no recalcula ni escribe nada por su cuenta: lo que la
  Suite no escriba (precio, bitácora, volumen), no se escribe.
- **Permisos de `kepler_push`:** sólo `SELECT` sobre `kdii`. Sobre `kdpv_prov_prod`, `kdpv_prod_util` y
  `kdpv_bitacora_precios` no tiene ninguno, **ni de lectura**: el archivo de permisos de R2 lleva también `SELECT`.
- **⚠️ `kdii.c77`, el costo de la unidad base, es texto** (`varchar(30)`); `c78` y `c79` son `numeric(15,2)`. En el espejo
  del ODS todos sus valores son números o vacíos, pero con cero, uno o dos decimales, y algunos sin el cero de la izquierda
  (`.01`). El escritor compara y relee el valor como número, no como texto.
- **Decimales:** markups `c87`–`c89` a 4 y precios `c90`–`c92` a 2; la lista del proveedor, a 2; en volumen, `c6` a 4 y
  `c4`, `c5` y `c7` a 2; los precios de la bitácora, a 4. Lo que traiga más decimales Postgres lo redondea sin avisar.
- **Nulos:** las 129 columnas son `NOT NULL`, todas con valor por omisión (`''`, `0` o `1800-01-01`).
- **Llaves primarias:** `kdii` (`c1`), `kdpv_prov_prod` (`c1, c2`), `kdpv_prod_util` (`c1, c2, c3`) y
  `kdpv_bitacora_precios` (`c1, c2, c3, c4`). No hay otra restricción.
- **Replicación:** las cuatro tablas salen en una publicación: `ods_pub` en la `00` y `ods_pub_pilot` en las demás. Es la
  única diferencia. El kit no mide si el cambio llega al ODS ni cuánto tarda (N4, en el canario).
- **`md.kdlogmov`** existe en las nueve.
