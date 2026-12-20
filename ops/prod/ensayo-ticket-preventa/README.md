# Ensayo del ticket de la preventa contra el Kepler vivo (`[MCP.40.2.3]`)

Corre el escritor **real** del ticket de la preventa (`KeplerTicketPreventaSinkAdapter.escribir`, anexo TK de MCP, ADR-132)
contra el Kepler de la 01 y termina en `ROLLBACK`: **no escribe nada**, ni el ticket ni los contadores. El único paso que
escribe (`confirmar`) se cambia por revisar lo armado (`revisarEscrituraTicket`).

> ⛔⛔ **Este ensayo es la ÚNICA forma de probar la escritura contra el Kepler vivo.** Nunca se prueba escribiendo de verdad
> «para luego cancelar» ([`GOTCHAS.md` §94](../../../docs/GOTCHAS.md)).

**Por qué desde `md`:** `pg_hba.conf` de Kepler sólo acepta a `kepler_push` desde el servidor `md`, y en `md` no hay `node` ni
el repo: el ensayo se empaqueta en un archivo y corre en un contenedor que se borra al terminar. En `md` no se instala nada.

## Qué revisa

Todo `escribir()` corre de verdad: la caja abierta (bloqueada), la marca, la plantilla, el cliente, las fichas y los saldos
(bloqueados), la cuenta del tope del día (los tickets que la Suite ya escribió hoy en la caja, bajo el candado de la
apertura), **los dos folios del contador** (`KFUD1004.01` y `KFUD1201.01`), el plan, los clones en tablas temporales, la
cuenta de ventas del cliente y la póliza. Antes del `ROLLBACK`, la revisión dice:

1. **lo armado es lo planeado**: ticket (llave, marca `PD-`, estado `N`, saldo = total, `SUITE`, la apertura), renglones,
   kárdex, cartera, el cierre que hará la factura, la factura y su póliza cuadrada;
2. **nada choca con una llave única del `md` real** (lee los índices únicos de cada tabla); una tabla sin llave única se
   declara en `avisos`;
3. **no hay disparadores ni reglas** en lo que se toca (el escritor suma el saldo a mano: uno lo contaría dos veces), ni
   columnas `GENERATED ALWAYS`;
4. **los permisos** que la escritura de verdad pide y el ensayo no ejerce (`has_*_privilege`): los `INSERT`, los `UPDATE` por
   columna y `kdc126`.

## Cómo se corre

0. Los permisos primero (si no, el ensayo se detiene en el primer «permiso denegado» y lo nombra):
   ```bash
   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/mcp40_ticket_preventa.sql --servidores 01            # revisa
   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/mcp40_ticket_preventa.sql --servidores 01 --aplicar  # aplica
   ```
1. Empaquetar en la máquina de trabajo (el archivo no lleva credenciales) y subirlo:
   ```bash
   node ops/prod/ensayo-ticket-preventa/empaquetar.js /tmp/ensayo-ticket.cjs
   scp /tmp/ensayo-ticket.cjs superoot@192.168.0.222:/tmp/ensayo-ticket-mcp40.cjs
   ```
   El empaquetador comprueba que cada función que el escritor pide a platform-core viaje en el paquete; si falta una, sale con
   1 y la nombra.
2. Correrlo. La conexión entra por la **entrada estándar**, nunca en la línea de comandos. Con la caja 4 abierta hoy (lo normal,
   a una hora acordada con la cajera: la transacción retiene el contador y la apertura menos de un segundo):
   ```bash
   { echo "$KEPLER_PUSH_URL_01"; } \
     | ssh superoot@192.168.0.222 'docker run --rm -i --network host -v /tmp/ensayo-ticket-mcp40.cjs:/e.cjs:ro mirror.gcr.io/library/node:22-alpine node /e.cjs'
   ```
   De noche, con la caja ya cortada, se agrega la segunda línea `{"apertura":"ultima"}`: ensaya contra la última apertura y lo
   **declara** en `avisos` (lo único que no se ejerce es el candado «caja abierta hoy»). Con `"pedido"` se ensaya otro pedido
   (la forma de `EntregaTicket`); sin él, el de la prueba en vivo del 2026-12-05 (cliente 10449, ruta 1V001, $21.64) con la
   marca `PD-2026-99999`.
   ```bash
   ssh superoot@192.168.0.222 'rm -f /tmp/ensayo-ticket-mcp40.cjs'
   ```
3. Leer la salida:
   - `antes` y `despues`: las dos últimas aperturas de la caja, los dos contadores y los tickets con la marca;
   - `revision.fallas: []` y la línea `VERDE` es verde; `revision.avisos` es lo que no se pudo comprobar, dicho;
   - la última línea es el **control**: los tickets con la marca en Kepler tienen que ser **0**. Si no lo son, sale con
     código 2 y hay que avisar a quien administra Kepler.

## Probado antes de llegar a `md`

`database/scripts/mcp40-ensayo-local.js` reconstruye la 01 en un Postgres local, crea un `kepler_push` que **sólo** tiene los
permisos de `mcp40_ticket_preventa.sql` y corre **este mismo paquete** como ese rol. Medido el 2026-12-06 (44 de 44):

| Caso | Resultado |
|---|---|
| El paquete, con sólo esos permisos | verde, nada escrito (control 0, los contadores intactos) |
| Sin el `INSERT` de `kdue` | rojo: «sin permiso: INSERT md.kdue» |
| Una fila de cartera que choca con una llave única | rojo: «1 fila(s) de _tu ya existen en md.kdue según …» |
| Un disparador en `kdil` | rojo: «md.kdil tiene el disparador o regla …» |
| Caja cortada, sin `ultima` | rojo: «La caja 4 no está abierta en Kepler» |
| Caja cortada, con `ultima` | verde, y declara que el candado de la caja no se ejerció |
| La escritura de verdad como ese `kepler_push` | igual a lo que escribió Kepler en todas las tablas |
| Con el ticket de la Suite ya escrito hoy y tope 1, otro pedido | rojo: «es el tope del día (1)», nada escrito |
| Con tope 2: un segundo pedido, y luego un tercero | el segundo escribe (0004013); el tercero, rojo |

Lo que esa prueba no ve es lo que sólo tiene el `md` real: sus llaves, disparadores y permisos verdaderos. Eso es lo que este
ensayo existe para medir.

## Resultado en `md`

| Fecha | Resultado |
|---|---|
| 2026-12-06 01:14 | Sin los permisos: se detiene antes de tocar nada con «permiso denegado a la tabla kdpv_folio_caja». Medido con `has_*_privilege` como `kepler_push`: faltaban 11 de 31 (`kdij`, `kdil`, `kdik`, `kdpv_folio_caja` y la lectura de la póliza de octubre). |
| 2026-12-06 01:40 | Permisos aplicados en la 01 (`mcp40_ticket_preventa.sql`, autorizado por Edgar; «aplicado y comprobado»; la póliza de enero `kdc22701` todavía no existe: se vuelve a correr cuando Kepler la cree). Ensayo: **VERDE** (`fallas: []`, código 0), de madrugada con `{"apertura":"ultima"}` contra la apertura 143 (cerrada). Armó y deshizo el ticket `01UD1004-0004013`, la factura `UD1201-0003462` y la póliza 4742 en `kdc22612`, $21.64 con impuestos. Control: 0 tickets con la marca y los dos contadores iguales antes y después (4013 / 3462). Ningún choque con las llaves únicas del `md` real (revisadas: `kdm1` 3, `kdm2` 1, `kdij` 1, `kdue` 6, `kdc22612` 1), sin disparadores ni reglas, y los 19 permisos que el escritor pide en `true`. **NO ejercido:** el candado «caja abierta hoy» (el ensayo lo declara en `avisos`): falta una corrida de día con la caja 4 abierta. |

## Ensayo de abrir la caja de la ruta (`[MCP.71]`)

`ensayo-apertura.ts` corre el que abre la caja, también con `ROLLBACK`. Se hace con la caja **cerrada**: antes de abrir o
después del corte. Se empaqueta igual, con el archivo como segundo dato:

```bash
node ops/prod/ensayo-ticket-preventa/empaquetar.js /tmp/ensayo-apertura.cjs ensayo-apertura.ts
```

Antes necesita `ops/prod/kepler-grants/mcp71_apertura_caja.sql`. Las dos líneas de entrada y cómo termina están arriba en el
propio archivo. Si dice ALTO, los turnos cambiaron durante el ensayo: revisa si alguien abrió la caja en Kepler.
