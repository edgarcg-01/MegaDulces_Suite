# La nota de crédito del SAT (`X-D-55`), escrita por la Suite en Kepler (`[ECA.11]` R0)

Plan: [`FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.md`](../../../docs/IMPLEMENTACION/FASES/FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.md)
§8.7 y §8.15. Código: `libs/finance/src/lib/creditor-statements/` — el armador (`nota-kepler.armador.ts`), el escritor
(`kepler-nota-sink.adapter.ts`, **apagado y sin quién lo llame**) y su revisión (`kepler-nota-sink.revision.ts`).
Permisos: [`../kepler-grants/eca11_nota_sat.sql`](../kepler-grants/eca11_nota_sat.sql).

> ⛔⛔ **Este ensayo es la ÚNICA forma de probar la escritura contra el Kepler vivo.** Nunca se prueba escribiendo de
> verdad «para luego cancelar» ([`GOTCHAS.md` §94](../../../docs/GOTCHAS.md)). Edgar condicionó R1 («Aplicar en
> Kepler») a ver este ensayo antes de la primera nota real (2026-12-10).

## Antes: el ensayo en una copia (lo corre quien desarrolla, sin `md`)

`database/scripts/eca11-ensayo-local.js` reconstruye en un Postgres local el estado de la 00 justo antes de que una
persona capturara cada nota testigo, corre el escritor real con COMMIT como un `kepler_push` que sólo tiene el archivo
de permisos, y compara cada tabla, columna por columna, contra lo que escribió Kepler. También arma y corre ESTE
paquete contra la copia.

```bash
LOCAL_PG_URL=<Postgres de Docker en localhost, base postgres> node database/scripts/eca11-ensayo-local.js \
  --notas <folios X-D-55 de la 00> --plantilla <folio>
```

| Fecha | Resultado |
|---|---|
| 2026-12-13 | **12 de 14 notas de diciembre ensayadas, 412 comprobaciones, 0 diferencias** (las otras 2 no sirven de testigo: una sin póliza y una de forma B). Diferencias declaradas: `c24` (`UUID …`), `c67` (`SUITE`), y lo que la persona escribe a mano y la Suite no (`c25`/`c26`, y `c22` cuando lo dejó vacío). La primera corrida encontró cinco cosas que el armador hacía distinto de Kepler y se corrigieron midiendo las 385 notas: `c25`/`c26` heredados de la plantilla, `c81`/`c84` en cero (son «»), `kdxe.c9` (los días, = `kdm1.c17`), el nombre (el del catálogo, no el del último documento) y `kdxf.c3` (la mayor entre la fecha de la nota y la de la factura). |
| 2026-12-14 | **La entrada para `md`, ensayada.** `preparar-entrada.js` encontró 8 notas del SAT de la 00 que sirven (de 222 grupos `C1`–`C4`: las demás ya tienen algo rebajado en Kepler, más de una nota, captura de menos o no caben en el saldo). Con la más reciente (diciembre, una factura) y la plantilla del día, en una copia del estado de hoy: el paquete sale VERDE como `kepler_push` con sólo el archivo de permisos, control igual, 0 notas escritas; numeraría el folio y la póliza siguientes. Negativas en rojo: un peso más que el saldo (D6), un UUID que el motor no ve y una sucursal sin plantilla (sin archivo). |

## El ensayo contra el Kepler vivo (desde `md`): no escribe nada

Corre el `KeplerNotaSinkAdapter` REAL —el acreedor, las facturas con su saldo de hoy, la nota plantilla, el renglón
base de la póliza, `kdc126`, el contador `KFXD5501.NN` con su candado y el número de póliza D— y cambia el único paso
que escribe (`confirmar`) por la revisión + `ROLLBACK`. Sólo corre desde `md` (el `pg_hba` de Kepler acepta a
`kepler_push` ahí); en `md` no hay `node` ni el repo, por eso se empaqueta en un solo archivo.

1. Los permisos, una vez (primero revisa sin cambiar nada):
   ```bash
   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/eca11_nota_sat.sql --servidores 00
   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/eca11_nota_sat.sql --servidores 00 --aplicar
   ```
2. La entrada, en la máquina de trabajo y el mismo día del ensayo (los saldos cambian): una nota real del SAT que
   Kepler todavía no tiene, sobre facturas abiertas. La saca el motor de ECA.10 leyendo prod en sólo lectura, con su
   plantilla y su concepto. Antes de llevarla a `md`, se ensaya con el paquete en una copia del estado de hoy:
   ```bash
   node ops/prod/ensayo-nota-kepler/preparar-entrada.js --salida /tmp/nota-eca11.json   # --lista enseña las candidatas
   LOCAL_PG_URL=<Postgres de Docker en localhost, base postgres> \
     node database/scripts/eca11-ensayo-local.js --entrada /tmp/nota-eca11.json        # «La entrada está lista para md»
   ```
   ⚠️ El JSON lleva datos reales (UUID, RFC, importes): sólo en `/tmp`, nunca al repo.
3. Empaquetar (el archivo no lleva credenciales) y copiar los dos a `md`:
   ```bash
   node ops/prod/ensayo-nota-kepler/empaquetar.js /tmp/ensayo-nota.cjs
   scp /tmp/ensayo-nota.cjs superoot@192.168.0.222:/tmp/ensayo-nota-eca11.cjs
   scp /tmp/nota-eca11.json superoot@192.168.0.222:/tmp/nota-eca11.json
   ```
4. Correrlo en `md`. La conexión entra por la **entrada estándar**, nunca en la línea de comandos. La forma del JSON
   (la escribe el paso 2):
   ```bash
   n=00; URL=$(kubectl -n prod get secret kepler-push -o jsonpath="{.data.KEPLER_PUSH_URL_$n}" | base64 -d)
   printf '%s\n%s\n' "$URL" "$(cat /tmp/nota-eca11.json)" \
     | docker run --rm -i --network host -v /tmp/ensayo-nota-eca11.cjs:/e.cjs:ro mirror.gcr.io/library/node:22-alpine node /e.cjs
   rm -f /tmp/ensayo-nota-eca11.cjs /tmp/nota-eca11.json
   ```
   ```json
   {"sucursal":"00","plantilla":"<X-D-55 de una persona>","serie":"1","acreedor":"C…","timbrado":"YYYY-MM-DD","concepto":"C-…",
    "nota":{"uuid":"…","rfcEmisor":"…","serie":"…","folio":"…","tipoRelacion":"01","vigente":true,"moneda":"MXN","total":0,"iva":0,"ieps":0},
    "facturas":[{"tipo":20,"subtipo":1,"folio":"…","aplicado":0}]}
   ```
5. Leer la salida. Verde = `resultado.estado: "ensayado_con_rollback"`, `fallas: []`, los permisos todos `true` y
   `control.igual: true` (contador, notas con el UUID, notas de la Suite, máximo y filas de la póliza D del mes, saldos
   de las facturas, `kdxg` del acreedor y las cuentas de `kdc126`: como estaban). La última línea cuenta las notas con
   ese UUID en Kepler después del ensayo: tiene que ser **0**. Código 1 = fallas; 2 = el control falló (avisar a quien
   administra Kepler).

## Cómo se elige la plantilla (`KEPLER_NOTA_TEMPLATE_FOLIO_NN`)

Una `X-D-55` viva, `c31 = 'Not'`, capturada por una persona, de forma A, leída entera. Lo que el armador no decide se
copia de ella, y en las 385 notas medidas sólo cambian entre una y otra:

- `c19` y `c20` (no se sabe qué guardan): vacíos en 351 y 377 de 385. **Elegir una con los dos vacíos**; si no, la
  revisión lo avisa.
- Las fechas vacías (`c18`, `c41`, `c91`, `c101`, `c188`, `c191`, `c195`, `c197`, y `kdxe.c10`): `1800-01-01 00:00:00`
  en 262 y `1800-01-01 06:36:36` en 123. Las dos formas las escriben personas; la Suite copia la de la plantilla.
