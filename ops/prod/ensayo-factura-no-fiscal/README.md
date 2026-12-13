# Ensayo de la factura no fiscal `UD1201` contra el Kepler vivo (`[CSU.40]`)

Corre el `KeplerFacturaNoFiscalSinkAdapter` **real** contra el Kepler de la sucursal y termina en `ROLLBACK`: no escribe
nada. El único paso que escribe (`confirmar`) se cambia por revisar las tablas temporales
(`kepler-factura-no-fiscal-sink.revision.ts`) y preguntarle a Kepler si `kepler_push` tiene cada permiso que ese paso
usa, incluida la tabla de pólizas **del mes del ticket**.

> ⛔⛔ **Es la única forma de probar la escritura contra el Kepler vivo antes del canario.** Nunca se prueba escribiendo
> de verdad «para luego cancelar» ([`GOTCHAS.md` §94](../../../docs/GOTCHAS.md)).

**Por qué existe:** el ensayo de CSU.39 es un `.spec.ts` de vitest, y en `md` —la única máquina que el `pg_hba.conf` de
Kepler acepta— no hay `node` ni el repo. Además no mandaba `cutKey`, y desde CSU.44 el worker la manda siempre: el camino
de producción (leer la apertura en `kdpv_folio_caja`) quedaba sin ensayar.

## Cómo se corre

1. Los permisos, primero en seco y luego de verdad (no encienden nada; pide la contraseña de superusuario):
   ```bash
   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/csu39_factura_no_fiscal.sql --servidores 03
   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/csu39_factura_no_fiscal.sql --servidores 03 --aplicar
   ```
2. Empaquetar (el archivo no lleva credenciales) y subirlo:
   ```bash
   node ops/prod/ensayo-factura-no-fiscal/empaquetar.js /tmp/ensayo-fnf.cjs
   scp /tmp/ensayo-fnf.cjs superoot@192.168.0.222:/tmp/ensayo-fnf-csu40.cjs
   ```
3. Elegir un ticket que la pantalla ofrezca como «Se puede convertir» y su **clave de corte**, leída del ODS (no de este
   Kepler: si el ensayo la calculara con la función del escritor, la comparación no podría fallar). Para un cierre
   histórico es `historico:<caja>:<fecha de la apertura>:<apertura>`; con corte documental,
   `corte:<caja>:<fecha>:<apertura>:<folio del corte>`.
4. Correrlo en `md`. La conexión sale del secreto a una variable y entra por la entrada estándar, nunca en la línea de
   comandos:
   ```bash
   URL=$(kubectl -n prod get secret kepler-push -o jsonpath='{.data.KEPLER_PUSH_URL_03}' | base64 -d)
   { echo "$URL"; echo '{"sucursal":"03","caja":1,"folio":"0020447","cutKey":"historico:1:2026-03-13:73"}'; } \
     | docker run --rm -i --network host -v /tmp/ensayo-fnf-csu40.cjs:/e.cjs:ro mirror.gcr.io/library/node:22-alpine node /e.cjs
   # [CSU.46] un ticket con nombre lleva además la clave de su cliente (kdm1.c10): ,"cliente":"20876"
   rm -f /tmp/ensayo-fnf-csu40.cjs
   ```
5. Leer la salida. **Verde** (código 0) = `"estado": "escrito"`, `fallas: []` y `revisado` con la factura, sus renglones y
   la póliza cuadrada. La última línea es el **control**: el ticket (estado, saldo, pendiente), el último folio `UD1201`
   y las facturas de la Suite sobre ese ticket quedaron **IGUAL** que antes. Si dice DISTINTOS sale con código 2: avisar
   a quien administra Kepler.
6. Las **negativas**, que tienen que salir rechazadas con su motivo: un ticket pagado con otro medio (`0020667` del
   13-mar: «Kepler ya no comprueba el pago completo en efectivo») y el mismo ticket bueno con una clave de corte ajena
   («Kepler ya no confirma que el ticket pertenezca al corte seleccionado»).

## Corridas

| Fecha | Estado de Kepler 03 | Resultado |
|---|---|---|
| 2026-12-06 | **antes de los permisos** | Rojo, como se esperaba: «permiso denegado a la tabla kdpv_folio_caja». Control IGUAL (ticket `A`, saldo 179.10 con impuestos, último folio `0000548`, 0 facturas de la Suite) |
| 2026-12-06 | **permisos aplicados** (como `sa`, una transacción, comprobación `false` → `true`) | **Verde**, código 0: `UD1201-0000549` del ticket `1-0020447` (13-mar, $179.10 con impuestos), 2 renglones, póliza 291 de `kdc22603` cuadrada — cargo `115` $179.10; abonos `401-001` $172.13 y `205-001` $6.97 (el IVA que muestra la pantalla). Control IGUAL: el último folio sigue en `0000548` |
| 2026-12-06 | ídem | Negativas en rojo con su motivo: `0020667` (pagó $10.98 con otro medio) → «Kepler ya no comprueba el pago completo en efectivo»; `0020447` con la apertura 74 → «Kepler ya no confirma que el ticket pertenezca al corte seleccionado» |
| 2026-12-07 | **el canario real** en la 03, con tope 1 | `UD1201-0000549` del ticket `1-0020447`, escrita por la pasada del worker: igual a una factura hecha a mano y a lo que predijo el ensayo. Sin tope, los otros 277 tickets del día en 3 minutos, 0 rechazados; 278 facturas, 278 tickets cerrados y 278 pólizas cuadradas contra Kepler |
| 2026-12-07 | **01, 02, 05 y 06, con los permisos recién aplicados** (como `sa`, verificación `false` → `true` en 01, 02, 04, 05, 06, 07 y 08) | **Verde** en las cuatro tiendas que tienen un ticket convertible, con el escritor de `#720` (preparar y escribir): 01 `1-0010283` $21.00 con impuestos; 02 `4-0028999` (cierre histórico) y `3-0063578` (corte documental); 05 `4-0017458`; 06 `3-0001029`. Cuenta de ventas `401-001` en todas. Control IGUAL en las cinco. Negativa: `3-0063578` de la 02 con la apertura 396 → «Kepler ya no confirma que el ticket pertenezca al corte seleccionado». **No ensayadas: 04, 07 y 08**, que hoy no tienen ningún ticket convertible |
| 2026-12-13 | **08, ticket con nombre (`[CSU.46]`), antes del permiso de `kduj`** | El ensayo no mandaba el `cliente` y habría probado el ticket como CONTADO; se agregó `cliente` a la entrada. Ticket `4-0011135` (cliente 20876, corte `corte:4:2026-12-09:78:0000347`): **rojo, como se esperaba**: «permiso denegado a la tabla kduj» (`kepler_push` lee `kdud` y no `kduj`). Control IGUAL (ticket `N`, saldo 1,142.75, pendiente 12, último folio `0000889`, 0 facturas de la Suite). Falta aplicar `csu46_tickets_con_nombre.sql` en la 08 |
| 2026-12-13 | **08, `csu46_tickets_con_nombre.sql` aplicado** (como `sa` desde md, porque el `pg_hba` de la 08 no deja entrar a `sa` desde la laptop; comprobación `false` → `true`) | **Verde** con los dos tickets de Francisco, uno por cuenta de ventas: `4-0011135` (cliente 20876) → `UD1201-0000890`, 8 renglones, póliza en `kdc22612`: cargo `115` $1,142.75; abonos `401-004` $1,058.10 y `205-002` $84.65 · `9-0000173` (cliente 20771) → 4 renglones, póliza en `kdc22611`: cargo `115` $6,021.83; abonos `401-003` $5,725.43 y `205-002` $296.40. `fallas: []` y control IGUAL en las dos. **Negativas en rojo con su motivo:** `4-0011135` confirmado para 20771 → «es de 20876 y se confirmó para 20771: no se factura a nombre de otro»; sin cliente → «es de 20876, no de CONTADO». ⚠️ Que `205-002` sea la subcuenta que usa una conversión hecha a mano para estos clientes lo dice el testigo `csu38` de Francisco; aquí no se volvió a medir |

⚠️ El 2026-12-07 el paquete volvió a no armar: `platform-core-minimo.ts` nunca se había commiteado y el escritor se partió en dos funciones de platform-core (`#720`); `empaquetar.js` lo dijo antes de entregar el archivo. Y el 2026-12-06 dos corridas intermedias fallaron por el arnés, no por el escritor: el paquete salió sin `planFacturaNoFiscal` (se mudó a platform-core y esbuild no avisa; `empaquetar.js` ahora lo comprueba, y esa comprobación se rompió a propósito una vez) y dos consultas del ensayo asumían los tipos del ODS (en el Kepler vivo `kdm2.c24` es `double precision` y `kdc2AAMM.c2` es la fecha, no la cuenta).

## Después del ensayo verde: el canario

Tres candados siguen cerrados y cada uno es una decisión: `KEPLER_FACTURA_NO_FISCAL_ESCRITURA=encendida` en el secreto
`kepler-push` (con `kubectl patch`, **nunca** recreándolo: tiene llaves que su archivo maestro no), el renglón
`factura_no_fiscal` de la 03 en `commercial.kepler_push_switch` (nace apagado y con tope 1) y la clave
`FINANCE_CORTES_CONVERTIR` (D7). Con tope 1 se convierte **un** ticket, se compara la foto antes/después contra la de
Kepler y se le da «Baja de factura directa» en Kepler antes de subir el tope.
