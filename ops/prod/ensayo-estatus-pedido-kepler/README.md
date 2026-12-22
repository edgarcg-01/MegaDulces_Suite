# Ensayo de surtido, checado y embarcado de un pedido TELEMARK en Kepler (`[GP.12.0e]` · `[TLS.R1]`)

Corre los adaptadores **reales** de GP.12 (`KeplerPedidoSurtidoAdapter`, `KeplerPedidoChecadoAdapter`,
`KeplerPedidoEmbarcadoAdapter`) contra el Kepler de una sucursal. Lee el pedido con candado (`FOR UPDATE NOWAIT`),
decide con la regla y pregunta los permisos de `kepler_push` a las tablas **reales**. Las sentencias se ejecutan sobre
**copias temporales** de la cabecera y los renglones (`_h`/`_l`), y el `COMMIT` se convierte en `ROLLBACK`. Así se
prueban la llave, la regla, los permisos y las filas que toca cada sentencia **sin escribir nada en `md.*`**.

**Por qué no timbra** (lo pidió Edgar el 2026-12-18): las copias temporales no llevan los disparadores de Kepler, así
que ninguna rutina de Kepler se ejecuta. Además, el `COMMIT` se deshace. Basta con que una de las dos protecciones
quede en pie para que nada se escriba (ver «Cómo se probó»).

Es el mismo empaquetado que `ensayo-autorizacion-kepler` y las mismas copias que `kepler-pedido-*.ensayo.spec.ts`
(decisión D-K2 del anexo ST mientras no exista la copia de `md_01`). Tiene que correr **desde `md`**, porque Kepler
sólo acepta a `kepler_push` desde ahí.

## Antes

1. **Los permisos de GP.12.0e:** `ops/prod/kepler-grants/gp120e_estatus_pedido.sql`. Lo corre el PM, porque pide la
   contraseña de superusuario. Sin ellos, el ensayo termina en «todavía no le da a la Suite el permiso», con la lista
   de columnas que faltan, y **eso también es un resultado**.
2. **`kepler_push` debe poder crear tablas temporales** (permiso `TEMP` sobre la base; en Postgres viene por omisión).
   Si no puede, el ensayo truena en `CREATE TEMP TABLE` y no toca nada.
3. **Hora:** fuera del horario del almacén. El candado sobre el pedido dura milisegundos, pero si alguien lo tiene
   abierto en Kepler, el ensayo sale rechazado (`could not obtain lock`, `reintentable: true`) y no espera.

## Cómo se corre

Una etapa por corrida. Sin `folio`, el ensayo toma el TELEMARK abierto más reciente que esté en el estatus que la
etapa necesita: `AUTORIZADO` para surtido, `SURTIDO` para checado y `CHECADO` para embarcado.

```bash
node ops/prod/ensayo-estatus-pedido-kepler/empaquetar.js /tmp/ensayo-estatus.cjs      # no lleva credenciales
scp /tmp/ensayo-estatus.cjs superoot@192.168.0.222:/tmp/ensayo-estatus-gp12.cjs
for etapa in surtido checado embarcado; do
  { echo "$KEPLER_PUSH_URL_01"; echo "{\"sucursal\":\"01\",\"etapa\":\"$etapa\"}"; } \
    | ssh superoot@192.168.0.222 'docker run --rm -i --network host -v /tmp/ensayo-estatus-gp12.cjs:/e.cjs:ro mirror.gcr.io/library/node:22-alpine node /e.cjs'
done
ssh superoot@192.168.0.222 'rm -f /tmp/ensayo-estatus-gp12.cjs'
```

`$KEPLER_PUSH_URL_01` sale del maestro (`%USERPROFILE%\kepler-push-secretos\kepler-push.env`, generado por
`ops/prod/kepler-push-secretos.js`) de quien administra el secreto. Entra por stdin: nunca en la línea de comandos,
nunca en el chat ni en el repo. Para un pedido en particular:
`{"sucursal":"01","etapa":"checado","serie":1,"folio":"<folio>"}`.

## Cómo se lee

- `PEDIDO` y `ANTES`: el pedido elegido, su estatus, el canal y la huella (md5) de la cabecera y de los renglones.
- `resultado.estado = "escrito"` con `deshecho: true`: el adaptador llegó hasta el final y su `COMMIT` se deshizo.
  ⚠️ El adaptador escribe en el registro «→ SURTIDO en Kepler»; aquí eso quiere decir «en las copias».
- `tras_en_las_copias`: cómo quedaron las copias. `c11` es el estatus nuevo; `iguales` tiene que ser igual a
  `renglones` (la columna de la etapa copiada de la anterior).
- `sentencias`: cada sentencia con sus filas; los `UPDATE` van contra `_h`/`_l`, nunca contra `md.`.
- `rechazado` con «todavía no le da a la Suite el permiso…»: falta GP.12.0e (paso 1).
- `NO MEDIDO: la NN no tiene un TELEMARK abierto en …`: no hubo pedido que ensayar. No es verde.
- La última línea es el **control**: la huella del pedido **real**, después, tiene que ser la **misma** que antes. Si
  cambió, sale con código 2 y hay que avisar ya a quien administra Kepler.

## Cómo se probó (local, 2026-12-18)

Contra un Postgres 16 desechable que imita la forma de Kepler: `md.kdm1`/`md.kdm2` con columnas de texto, un rol con
sólo los GRANT de GP.12.0e, un disparador que deja una fila en `md.timbres` si algo actualiza `md.kdm1` de verdad, y
tres pedidos TELEMARK (AUTORIZADO, SURTIDO y CHECADO).

| Caso | Resultado |
|---|---|
| surtido · checado · embarcado | ✅ `escrito`, `deshecho: true`, las copias quedan en SURTIDO / CHECADO / EMBARCADO (`c43 = A`), `iguales = renglones = 2`, control IGUAL, `timbres = 0` |
| Rol sin los GRANT de GP.12.0e | ✅ rechazado con las columnas que faltan; control IGUAL |
| Sucursal sin pedidos en el estatus | ✅ `NO MEDIDO`, salida 0 |
| Etapa mal escrita | ✅ error claro, salida 1 |
| Pedido con candado de otra sesión | ✅ `could not obtain lock`, `reintentable: true`; control IGUAL |
| Copia rota: el `COMMIT` pasa | control IGUAL: las sentencias iban a las copias |
| Copia rota: escribe en `md.*`, el `ROLLBACK` queda | control IGUAL, `timbres = 0` |
| Copia rota: escribe en `md.*` **y** el `COMMIT` pasa | ⛔ control **CAMBIARON**, salida 2, `timbres = 1`: el control sí detecta una escritura |

Con eso no queda medido el Kepler real: los tipos de sus columnas, sus disparadores y si `kepler_push` tiene `TEMP`.
Eso lo dice la corrida en `md`.

## Resultado

| Fecha | Servidor | Etapa | Pedido | Resultado |
|---|---|---|---|---|
| — | 01 | surtido · checado · embarcado | — | ⬜ pendiente: lo corre quien tiene el maestro y la llave de `md` |
