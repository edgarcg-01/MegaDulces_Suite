# Ensayo de la orden de entrada (`X-A-40`) contra el Kepler vivo, con ROLLBACK (`[PQ.112.6]`)

Convierte un vale `X-A-37` abierto en su orden de entrada **como lo hace Kepler**, dentro de una transacción
que termina en `ROLLBACK`: no escribe nada. Todavía no hay escritor en la Suite (E4 de la recepción por escaneo,
anexo R §9b); esto mide, antes de construirlo, que Kepler acepta el documento armado con las reglas del testigo
y qué permisos faltan.

**Las reglas salen del testigo** (anexo R §3b, y el par vale `0001206` → orden `0001068` de la 01, medido en el ODS
el 2026-12-16): la cabecera cambia sólo `c4`, `c6`, `c31`, `c37`, `c39`, `c63` y `c69`; el renglón, `c4`, `c6`,
la liga `c19`–`c23`, `c24 = c9` y `c26 = c13`; el kardex sale entero del renglón y su cabecera, con `c17` = la
existencia antes (`kdil` `c4 + c8 − c9`) y `c30 = 'E'`; el vale queda en `F` con saldo y pendiente en cero.

**Existencia y costo** (desde que la 01 tiene `kepler-grants/pq1126_orden_entrada_existencia.sql`, 2026-12-16), con
las reglas de §3g sin reinicio: `kdil.c8` y `kdik.c5` suben la cantidad cruda, `kdik.c8` el importe a costo,
`kdik.c16` queda en el costo de esta entrada y `kdil.c6`/`kdik.c14` en su fecha. Si el último movimiento del producto
es de otro mes, avisa `REINICIO POSIBLE`: la regla del reinicio por periodo NO está medida y el ensayo no la
reproduce. Los controles negativos son lo que NO se dio (`kdik.c15`, `kdil.c4`): tienen que rebotar por permiso.

## Cómo se corre

Desde `md`, porque `pg_hba` de Kepler sólo acepta `kepler_push` desde ahí. La conexión sale del secreto
`kepler-push` y no se imprime. El vale y la sucursal están escritos en `ensayo.sql` (hoy `0001208` de la 01):
se cambian ahí, y el vale tiene que estar en `N`.

```bash
scp ops/prod/ensayo-orden-entrada-kepler/ensayo.sql superoot@192.168.0.222:/tmp/ensayo-xa40.sql
scp ops/prod/ensayo-orden-entrada-kepler/correr.sh  superoot@192.168.0.222:/tmp/correr-xa40.sh
ssh superoot@192.168.0.222 'sh /tmp/correr-xa40.sh; rm -f /tmp/correr-xa40.sh'
```

Verde = `KDM1 insertadas 1`, los renglones y su kardex leídos de vuelta, `EXISTENCIA … cuadra` en cada renglón,
los dos `CONTROL NEGATIVO` en «rebotó por permiso», y `CONTROL (otra conexión)` idéntico a `ANTES` (contador, vale,
`kdil`, `kdik`), con cero órdenes y cero kardex ligados al vale.

## El ensayo del escritor real (`ensayo.ts`, E4a)

`ensayo.sql` probó la huella; `ensayo.ts` corre la pieza que usará el worker
(`libs/commercial/src/lib/commercial-receiving/kepler-orden-entrada.ts`), no una copia: la escribe, la llama otra vez
(tiene que contestar «ya existía, la capturó SUITE» sin escribir), corre los dos controles negativos, hace `ROLLBACK` y
compara una foto tomada con otra conexión antes y después. `md` no tiene node ni docker: corre dentro del pod `api`.

```bash
node ops/prod/ensayo-orden-entrada-kepler/empaquetar.js /tmp/ensayo-xa40.cjs        # no lleva credenciales
scp /tmp/ensayo-xa40.cjs superoot@192.168.0.222:/tmp/ensayo-xa40.cjs
ssh superoot@192.168.0.222 'P=$(kubectl -n prod get pod -l app=api -o name | head -1); kubectl -n prod cp /tmp/ensayo-xa40.cjs ${P#pod/}:/tmp/ensayo-xa40.cjs;
  { kubectl -n prod get secret kepler-push -o jsonpath="{.data.KEPLER_PUSH_URL_01}" | base64 -d; echo; echo "{\"sucursal\":\"01\",\"serie\":1,\"folio\":\"<vale>\",\"recibidos\":\"todo\"}"; } \
  | kubectl -n prod exec -i ${P#pod/} -- node /tmp/ensayo-xa40.cjs; kubectl -n prod exec ${P#pod/} -- rm -f /tmp/ensayo-xa40.cjs; rm -f /tmp/ensayo-xa40.cjs'
```

Necesita un vale **abierto (`N`) de este mes**: con uno de otro mes el escritor frena por el reinicio de periodo y no
escribe (eso también se ve en `RESULTADO`). Sale con 0 si todo fue como se esperaba, 2 si la foto cambió (avisar a
quien administra Kepler) y 3 si algo falló.

## Resultado

| Fecha | Resultado |
|---|---|
| 2026-12-16 (3ª, `ensayo.ts`) | 01, vale `0001210` (7 renglones, todos en piezas), salió con 3 **sin escribir nada**: el escritor frenó, como está diseñado, porque un producto no se movía desde septiembre (reinicio posible). Los dos controles negativos rebotaron por permiso, pero Kepler contesta «permiso denegado» en español y el ensayo sólo reconocía «permission denied»: corregido. Tras el `ROLLBACK`, la foto de otra conexión, igual a la de antes. El otro vale abierto del día (`0001209`) también frena. **El escritor real no ha escrito todavía contra Kepler:** hace falta un vale abierto cuyos productos se hayan movido todos en el mes. |
| 2026-12-16 (2ª) | 01 **verde con existencia y costo**, mismo vale, tras aplicar `pq1126`. La existencia subió exactamente lo recibido (cuadra); entradas y su valor subieron crudos; el costo quedó igual al anterior porque la entrada llegó al mismo costo (no distingue promedio de última entrada); fecha de la última entrada al día de la orden. Controles negativos `kdik.c15` y `kdil.c4`: rebotaron. Tras el `ROLLBACK`, `kdil` y `kdik` idénticos a antes. Avisó `REINICIO POSIBLE` (último movimiento en noviembre). Indicio contra un reinicio **mensual**: el 83006 de la 01 entró el 16-dic con un movimiento previo en noviembre y sus entradas acumuladas siguen muy por encima de esa entrada, o sea que diciembre no lo reinició. **NO MEDIDO:** cuál es el periodo (la foto del 31-dic lo dirá), una entrada a costo distinto, varios renglones, unidad mayor que la base. |
| 2026-12-16 | 01 **verde**, vale `0001208` (1 renglón, PAQ). Folio del contador `0001069` (el siguiente libre); cabecera, renglón y kardex insertados y leídos con la liga `A-37-1-0001208`; el vale pasó a `F` con saldo 0; existencia previa hallada en `kdil`. Controles negativos: `kdil.c8` y `kdik.c16` rebotaron por permiso. Tras el `ROLLBACK`, contador, vale, órdenes y kardex como antes. **NO MEDIDO:** existencia y costo (sin permiso), el reinicio por periodo de los acumulados, una orden de varios renglones y una en unidad mayor que la base. |
