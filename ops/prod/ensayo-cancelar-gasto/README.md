# R0 de `[PGP.265]`: qué deshace Kepler al cancelar un gasto `X-A-10`

Antes de que la Suite cancele un gasto, hay que saber qué hace Kepler cuando lo cancela una persona: la póliza D,
`kdc126`, `kdcn26`, `kdxg`, el contador, `kdm6`, la cuenta por pagar y la solicitud que revive. El ODS no ve los
`DELETE` (GOTCHAS §22), así que se mide en el **Kepler vivo**, con una cancelación **real** hecha a mano. Nunca se
mide con un documento de prueba: un gasto de prueba es un documento real (GOTCHAS §94). Ficha y decisiones:
[`FASE_PGP_ANEXO_CANCELACION_DE_GASTO.md`](../../../docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_CANCELACION_DE_GASTO.md)
(D6: mide Edgar; D7: con el gasto `0010428` de la 00).

Hay dos herramientas, y **las dos sólo leen** (`default_transaction_read_only`):

- `../ensayo-pago-kepler/foto-contadores.js` dice **qué tablas** tocó Kepler. Revisa las 360 tablas, no sólo las
  242 que replica el ODS.
- `foto-del-gasto.js` dice **qué filas** tocó: las 9 escrituras del gasto (G.7) y su solicitud. Por cada fila dice
  si se borró, si nació o qué columna cambió, con el valor de antes y el de después.

Se corren desde una máquina con llave ssh a `md`. La conexión se lee en `md`, de su `~/kepler-push.env`, y no sale de
ahí: desde el 2026-12-16 cada sucursal tiene su contraseña y las copias locales no sirven.

## Cómo se mide

⛔ **Las fotos llevan importes y nombres: se guardan fuera del repo** (es público), por ejemplo en `C:\DEV\_tmp\r0-pgp265`.

0. **Francisco** revisa en el vale el paso «Pago»: el dinero no salió. El 22-dic se midió el gasto `0010428`: sin pago en
   Caja General y sin renglón en el Calendario.
1. **Edgar**, la foto de antes. Desde la carpeta de las fotos, con `R` apuntando a la raíz del repo:
   ```bash
   node "$R/ops/prod/ensayo-pago-kepler/foto-contadores.js" foto 00 > contadores-antes.json
   node "$R/ops/prod/ensayo-cancelar-gasto/foto-del-gasto.js" foto 00 0010428 > antes.json
   ```
2. **Francisco** cancela en Kepler el `X-A-10` `0010428` («Cancela gasto CFDI»). Va **en seguida**: lo que otra
   persona capture en la ventana también sale en los contadores.
3. **Edgar**, la foto de después y las dos comparaciones. La foto de después **recibe la de antes**, porque Kepler puede
   borrar los renglones y la póliza, y con ellos las cuentas y los conceptos que dicen qué acumulados mirar:
   ```bash
   node "$R/ops/prod/ensayo-pago-kepler/foto-contadores.js" foto 00 > contadores-despues.json
   node "$R/ops/prod/ensayo-cancelar-gasto/foto-del-gasto.js" foto 00 0010428 antes.json > despues.json
   node "$R/ops/prod/ensayo-pago-kepler/foto-contadores.js" comparar contadores-antes.json contadores-despues.json
   node "$R/ops/prod/ensayo-cancelar-gasto/foto-del-gasto.js" comparar antes.json despues.json
   ```
4. Después de la foto, y cuando el lazo de G.5 ya vio el gasto cancelado (cada 5 minutos, más lo que tarde el ODS):
   «Autorizar» la cancelación pedida en **Solicitudes · cancelaciones**. Es la F3 de siempre, que cancela la solicitud.
   ⚠️ **Entre el paso 2 y este, nadie presiona «Generar gasto» en el vale**: se escribiría otro gasto.
   ⛔ **Y nadie autoriza antes de que Edgar avise que la foto de después está tomada.** El 22-dic la solicitud se canceló un
   minuto después del gasto, antes de la foto, y no se vio cómo la había dejado Kepler.

## Cómo se lee

- **Cuadre de las dos herramientas.** Cada tabla que cambió en los contadores tiene que aparecer en la comparación de
  filas, con el mismo número de filas borradas, nacidas o cambiadas. Si hay una tabla en los contadores que la foto
  de filas no mira, Kepler toca algo que no sabíamos. Entonces se agrega a `foto-del-gasto.js` y se mide con la siguiente
  cancelación. Lo que no cuadre puede venir de otra persona que capturó en la ventana: se cruza contra los
  documentos nuevos de `kdm1` del mismo lapso.
- **Borrada e insertada a la vez** en los contadores, con la misma llave en las filas, es una fila que Kepler reescribió:
  no es una baja. Así salen el cargo (`kdxe`), la póliza y la cabecera del gasto.
- **`⚠️ … NO SE LEYÓ`** es un hueco, no un «sin cambios». Casi siempre es un permiso de `kepler_push` que falta.
- **`nuevas:kdc2AAMM`** son las pólizas que nacieron entre las dos fotos. Si Kepler hace una póliza de
  cancelación en lugar de borrar la D, sale ahí. Las de otras personas también salen: se reconocen por su documento.
- **Lo que necesita R1**, según la crítica independiente de la ficha:
  - las claves y los importes exactos de los acumulados que cambian;
  - el estado, saldo, total y renglones de la solicitud revivida;
  - qué pasa con la cuenta por pagar (`kdxe`) y sus aplicaciones (`kdxf`);
  - si la póliza se borra y qué número toma la siguiente (`maximo:`);
  - qué datos del gasto quedan después de cancelarlo.

Al anexo sube **la forma** (qué tabla, qué columnas, si se borra o se resta), **nunca los importes**.

## Resultado

| Fecha | Gasto | Resultado |
|---|---|---|
| 2026-12-22 | `00` / `0010428` | **Medido.** Gasto del 21-dic, sin pago, escrito por la Suite; cancelado a mano a las 23:55. Las dos herramientas cuadran, tabla por tabla. Falta la solicitud revivida (abajo). |

### Qué deshace Kepler (2026-12-22)

| Tabla | Qué le pasa |
|---|---|
| `kdm1`, el gasto | La fila queda: `c43` N → C, `c16` y `c42` a 0, `c67` con el usuario que cancela y `c69` con la hora. En los contadores, una borrada y una insertada |
| `kdm6` | Se **borran** los renglones del gasto |
| `kdxe` | La fila queda, con `c11`, `c17` y `c20` en 0 (borrada y vuelta a insertar) |
| `kdxf` | Sin cambios: no tenía aplicaciones |
| `kdxg` | Resta el importe en `c22` y en `c58` |
| Póliza D (`kdc2AAMM`) | ⛔ **No se borra.** Conserva su número y sus renglones, con `c5` y `c9` en 0, `c6` = `BAJA - XA10001-<folio>` y `c19` vacío (borrada y vuelta a insertar). No nace póliza de cancelación y el máximo no se mueve |
| `kdc126` | Resta el importe en la columna del mes y en otra más: `c74` y `c86` en la cuenta del acreedor; `c38` y `c62` en la del gasto **y en su cuenta padre** |
| `kdcn26` | Mueve `c7` en 8 filas: 4 del concepto y las 4 del concepto **vacío** (el acumulado general), éstas con el signo contrario |
| `sqliov` | Sin cambios: el folio no se recicla |
| `orglogtbl_26` | 28 renglones nuevos, de la ventana completa. Bitácora de Kepler; `kepler_push` no la puede leer |

**NO MEDIDO: cómo deja Kepler la solicitud.** La `0011537` ya estaba en `C` a las 23:56, con la marca `SUITE`, cuando se tomó la
foto de después. La F3 sólo cancela solicitudes en `A` o `N`, así que Kepler la sacó de `F`; con qué saldo y con cuántos
renglones, no se vio. Tampoco se sabe cuál de las dos
cancelaciones borró el renglón de la solicitud en `kdm6`: la F3 también los borra. R2 lo necesita.

**`kdxg` `c22` (los «cargos sin IVA» de diciembre) quedó en negativo**, porque Kepler resta ahí lo que su captura habría
sumado, y el escritor del gasto de la Suite nunca lo sumó. Medido después en el ODS: anexo §3, punto 10, y D8.

**Dos defectos del kit que salieron ese día, corregidos:** decía que la póliza se había borrado (la buscaba por `c19`, que Kepler
vacía) y que se habían borrado 4 filas de `kdcn26` (perdía el concepto vacío). Los contadores los delataron.

## R1: el ensayo del adaptador que cancela (no escribe nada)

Corre el `KeplerGastoCancelacionAdapter` **real**: el gasto, su solicitud, su cuenta por pagar, su póliza y el acumulado
del acreedor con candado; los permisos de `pgp265_cancelar_gasto.sql`; la regla del C1; y las sentencias **de verdad**,
dentro de la transacción. En el lugar del `COMMIT` revisa lo que quedó contra la tabla de arriba (`revisarCancelacionGasto`)
y hace `ROLLBACK`. Prueba contra Postgres real (CI): `database/tests/test-newdb-kepler-gasto-cancelacion.js`.

Antes, los permisos, desde `md` y con el superusuario de cada servidor. Sin ellos el ensayo contesta `apagado` y dice
cuál falta. En `md` no hay Docker ni Node: todo corre con `correr-pod.sh`, en un pod de un solo uso.

```bash
# en md, en bash: revisa un servidor sin cambiar nada; con --aplicar al final, da los permisos
read -rs CLAVE   # la contraseña del superusuario: no se ve, y no queda en el historial ni en la lista de procesos
printf '%s\n' "$CLAVE" | sh ~/ops/prod/correr-pod.sh -i --red-host -v ~/auto-deploy/repo:/repo -w /repo \
  -e NODE_PATH=/app/node_modules --entrypoint node @worker \
  ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/pgp265_cancelar_gasto.sql --servidores 05
unset CLAVE
```

`~/auto-deploy/repo` es el clon de `main` que usa el despliegue: el archivo de permisos tiene que estar ya en `main`. El
primer renglón de la salida se puede perder (kubectl se pega al pod después de que arranca); el resumen del final, no.

```bash
# en la laptop: empaquetar (adaptador real + revisión + pg, un solo .cjs)
node ops/prod/ensayo-cancelar-gasto/empaquetar.js /ruta/ensayo-cancelar-gasto.cjs
scp /ruta/ensayo-cancelar-gasto.cjs superoot@192.168.0.222:/tmp/

# en md: la URL viaja por stdin, nunca en la línea de comandos
n=05; URL=$(kubectl -n prod get secret kepler-push -o jsonpath="{.data.KEPLER_PUSH_URL_$n}" | base64 -d)
printf '%s\n%s\n' "$URL" '{"sucursal":"05","gasto":"0000123"}' \
  | sh ~/ops/prod/correr-pod.sh -i --red-host -v /tmp/ensayo-cancelar-gasto.cjs:/e.cjs --entrypoint node @worker /e.cjs
rm -f /tmp/ensayo-cancelar-gasto.cjs
```

`correr-pod.sh` devuelve el código de salida del ensayo y borra el pod. Al final escribe `pod … terminated (Error)`
siempre que el código no es 0: lo que vale es la salida del ensayo, no ese renglón.

El gasto tiene que ser uno que escribió la Suite (`c67 = SUITE`), vivo, del mes en curso y sin pagos: uno que una persona
podría pedir cancelar. Si no cumple, sale `rechazado` con su motivo, y eso también es un resultado: la regla lo frenaría.

Cómo leer la salida:
- **Verde:** `fallas: []`, los 12 `permisos` en `true` y `control.igual: true` (el gasto, la solicitud, sus renglones, la
  cuenta por pagar, la póliza, el acumulado del acreedor y el contador, como estaban). Código 1 = fallas o no llegó a
  revisar; 2 = el control falló.
- ⚠️ `resultado.estado` dice `cancelado` porque el adaptador no sabe que es un ensayo. **Lo que vale es el control.**
- ⚠️ Un aviso de que `kdxg` del acreedor ya venía en negativo es `AUD-DAT.48` (D8b), no una falla.
- ⚠️ El ensayo no lee el vale, así que cancela como si el gasto **no** hubiera sumado su cargo sin IVA (`sinIva: null`).
  Es lo correcto para un gasto anterior a D8. La resta de uno posterior la prueba `test-newdb-gasto-cargo-sin-iva.js`.
- ⛔ La salida se guarda fuera del repo, como las fotos de R0.

**2026-12-23, en una base desechable (no es un servidor de Kepler):** G.7 escribió un gasto y el `.cjs` empaquetado lo
ensayó por stdin, como en `md`. Corrió las 25 sentencias, sin fallas, con los 12 permisos y `control.igual: true`; el
bloque por mes del archivo de permisos dio la póliza del mes en curso. Falta correrlo en los 9 servidores.

**2026-12-23, los comandos de arriba, en `md`:** `correr-pod.sh` se probó con un guion que sólo cuenta los renglones que
recibe (llegaron completos, y el código de salida también), y `kepler-sql-todos.js` cargó dentro del pod con un servidor que
no existe. Ninguno de los dos se conectó a Kepler.

| Fecha | Servidor | Gasto | Resultado |
|---|---|---|---|
