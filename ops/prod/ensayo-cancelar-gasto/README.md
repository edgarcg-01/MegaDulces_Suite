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

Se corren desde una máquina con llave ssh a `md`, igual que `foto-contadores.js`. La conexión sale del maestro
`~/kepler-push-secretos/kepler-push.env` y viaja por stdin.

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

## Cómo se lee

- **Cuadre de las dos herramientas.** Cada tabla que cambió en los contadores tiene que aparecer en la comparación de
  filas, con el mismo número de filas borradas, nacidas o cambiadas. Si hay una tabla en los contadores que la foto
  de filas no mira, Kepler toca algo que no sabíamos. Entonces se agrega a `foto-del-gasto.js` y se mide con la siguiente
  cancelación. Lo que no cuadre puede venir de otra persona que capturó en la ventana: se cruza contra los
  documentos nuevos de `kdm1` del mismo lapso.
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
| — | `00` / `0010428` | Pendiente: lo mide Edgar (D6). |
