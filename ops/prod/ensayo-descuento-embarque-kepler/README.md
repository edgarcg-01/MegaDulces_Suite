# Ensayo del descuento de un embarque en el Kepler vivo del origen (`[PQ.189]`)

Corre las piezas **reales** (`libs/commercial/src/lib/commercial-receiving/kepler-descuento-embarque.ts`) contra el
Kepler de la sucursal que embarcó, en una sola transacción:

1. `leerFoto`: el pendiente vivo de cada renglón, sólo lectura (aquí se frena DT13, antes de escribir nada).
2. `aplicarDescuento` contra esa foto: bloquea el `U-D-41` (renglones y luego encabezado, como la pantalla de Kepler,
   con `lock_timeout` de 5 s), comprueba que siga en `N` o `R` y que vaya al destino, y escribe cada `kdm2.c24` y el
   estado `c42`/`c43` con sus guardas.
3. `aplicarDescuento` **otra vez con la misma foto**, como si el COMMIT hubiera salido y la respuesta no: tiene que
   contestar «ya aplicado» **sin un solo UPDATE**. Es la prueba de que repetir no descuenta dos veces.

**Después hace `ROLLBACK`**: se prueban el permiso, los tipos de las columnas, la llave, los `rowCount` y la repetición
sin escribir nada. Es la segunda de las dos escrituras de la recepción
(anexo T.5 §10.2); la primera, la `U-A-50` en el destino, no se puede ensayar así (va por el servidor de aplicación de
Kepler, no por SQL) y por eso su primera vez es el canario.

## Antes

1. El permiso en la 08: `ops/prod/kepler-grants/pq189_descuento_embarque.sql` (pide la contraseña de superusuario; lo
   corre Edgar). Sin él, el ensayo termina en «permission denied» y eso también es un resultado.
2. Un embarque de la 08 a la 07 que **siga en camino** (`kdm1.c43 = 'N'`): serie y folio, del ODS o de la pantalla del
   Andén. El ensayo bloquea sus renglones unos milisegundos.

## Cómo se corre

```bash
node ops/prod/ensayo-descuento-embarque-kepler/empaquetar.js /tmp/ensayo-descuento.cjs      # no lleva credenciales
scp /tmp/ensayo-descuento.cjs superoot@192.168.0.222:/tmp/ensayo-descuento-pq189.cjs
{ echo "$KEPLER_PUSH_URL_08"; echo '{"origen":"08","serie":2,"folio":"<folio>","destino":"07","recibidos":"todo"}'; } \
  | ssh superoot@192.168.0.222 'docker run --rm -i --network host -v /tmp/ensayo-descuento-pq189.cjs:/e.cjs:ro mirror.gcr.io/library/node:22-alpine node /e.cjs'
ssh superoot@192.168.0.222 'rm -f /tmp/ensayo-descuento-pq189.cjs'
```

`recibidos`: `"todo"` (todo lo pendiente de cada renglón: el embarque quedaría `F`) o una lista en unidad base, por
ejemplo `[{"renglon":1,"recibidoBase":24}]` (quedaría `R`).

## Cómo se lee

- `ANTES`: el encabezado (`c43`, `c42`, `c10`), cada renglón con su pendiente y si `kepler_push` tiene los permisos.
- `foto`: lo recibido con el pendiente de cada renglón (`pendienteAntes`).
- `resultado.ok = true` con `estado` `R` o `F`: llegó hasta el final; `deshecho: true`, su escritura se deshizo.
- `REPETIR: ya aplicado, 0 UPDATE`: la segunda vuelta reconoció lo escrito y no escribió. Si dice `⛔`, sale con
  código 3: la Suite descontaría dos veces, y el interruptor no se enciende.
- `sentencias`: cada sentencia con sus filas. Cada `UPDATE` tiene que dar **1**.
- La última línea es el **control**: el embarque después del ensayo tiene que estar **igual** que antes. Si cambió,
  sale con código 2 y hay que avisar a quien administra Kepler.
- `lanzo: permission denied`: falta el permiso del paso 1. `ok: false` con un motivo (cancelado, cerrado, otro destino,
  DT13): la Suite no lo escribiría, y el motivo dice por qué. Si sale en `foto`, no se habría escrito nada en el destino.

## Probado antes de llegar aquí (2026-12-13)

Contra un Postgres local con los tipos de Kepler medidos en el ODS (`kdm1.c4`/`c5`/`c42` numeric, `c6`/`c43` text;
`kdm2.c7` numeric, `c9`/`c24` **double precision**), con este mismo `GRANT` aplicado y este mismo paquete: sólo
`SELECT` → «permission denied» al escribir y control igual; parcial → `R`, dos `UPDATE` de 1 fila; `"todo"` → `F`,
cuatro `UPDATE` de 1 fila; **en los dos, repetir → «ya aplicado», 0 `UPDATE`**; un embarque que Kepler ya recibió en
parte (`R`, pendiente 20 de 48) con un vale de 48 → la foto lo frena por DT13, y con un vale de 20 → pasa y repetir no
escribe; DT13, destino sin TI y embarque `F` → rechazados sin `UPDATE`; un `c24` que no se lee exacto (`0.1 + 0.2` en
double) → «pendiente ilegible», sin `UPDATE`. NO MEDIDO: el Kepler real de la 08.

## Resultado

| Fecha | Servidor | Embarque | Resultado |
|---|---|---|---|
| | 08 Morelia Abastos | | |
