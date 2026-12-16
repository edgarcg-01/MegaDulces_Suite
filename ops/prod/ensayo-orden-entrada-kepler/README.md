# Ensayo de la orden de entrada (`X-A-40`) contra el Kepler vivo, con ROLLBACK (`[PQ.112.6]`)

Convierte un vale `X-A-37` abierto en su orden de entrada **como lo hace Kepler**, dentro de una transacción
que termina en `ROLLBACK`: no escribe nada. Todavía no hay escritor en la Suite (E4 de la recepción por escaneo,
anexo R §9b); esto mide, antes de construirlo, que Kepler acepta el documento armado con las reglas del testigo
y qué permisos faltan.

**Las reglas salen del testigo** (anexo R §3b, y el par vale `0001206` → orden `0001068` de la 01, medido en el ODS
el 2026-12-16): la cabecera cambia sólo `c4`, `c6`, `c31`, `c37`, `c39`, `c63` y `c69`; el renglón, `c4`, `c6`,
la liga `c19`–`c23`, `c24 = c9` y `c26 = c13`; el kardex sale entero del renglón y su cabecera, con `c17` = la
existencia antes (`kdil` `c4 + c8 − c9`) y `c30 = 'E'`; el vale queda en `F` con saldo y pendiente en cero.

**Lo que NO escribe:** existencia ni costo (`kdil.c8`, `kdik.c8`, `kdik.c16`). `kepler_push` no tiene permiso, y
el ensayo lo prueba con dos controles negativos que tienen que rebotar.

## Cómo se corre

Desde `md`, porque `pg_hba` de Kepler sólo acepta `kepler_push` desde ahí. La conexión sale del secreto
`kepler-push` y no se imprime. El vale y la sucursal están escritos en `ensayo.sql` (hoy `0001208` de la 01):
se cambian ahí, y el vale tiene que estar en `N`.

```bash
scp ops/prod/ensayo-orden-entrada-kepler/ensayo.sql superoot@192.168.0.222:/tmp/ensayo-xa40.sql
scp ops/prod/ensayo-orden-entrada-kepler/correr.sh  superoot@192.168.0.222:/tmp/correr-xa40.sh
ssh superoot@192.168.0.222 'sh /tmp/correr-xa40.sh; rm -f /tmp/correr-xa40.sh'
```

Verde = `KDM1 insertadas 1`, los renglones y su kardex leídos de vuelta, los dos `CONTROL NEGATIVO` en
«rebotó por permiso» **mientras no se den esos permisos**, y en `CONTROL (otra conexión)` el contador y el vale
como estaban, con cero órdenes y cero kardex ligados al vale.

## Resultado

| Fecha | Resultado |
|---|---|
| 2026-12-16 | 01 **verde**, vale `0001208` (1 renglón, PAQ). Folio del contador `0001069` (el siguiente libre); cabecera, renglón y kardex insertados y leídos con la liga `A-37-1-0001208`; el vale pasó a `F` con saldo 0; existencia previa hallada en `kdil`. Controles negativos: `kdil.c8` y `kdik.c16` rebotaron por permiso. Tras el `ROLLBACK`, contador, vale, órdenes y kardex como antes. **NO MEDIDO:** existencia y costo (sin permiso), el reinicio por periodo de los acumulados, una orden de varios renglones y una en unidad mayor que la base. |
