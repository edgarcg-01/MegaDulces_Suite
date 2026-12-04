# Terminar en Kepler el gasto de comisiones que Finanzas dejó a medias (`[CB.62.11b]`)

Plan: [anexo del represamiento](../../../docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_REPRESAMIENTO_COMISIONES_2026-12-01.md).
Código: `libs/finance/src/lib/bank/comisiones-kepler/terminar-gasto-de-finanzas.ts` (la decisión, pura) y
`comisiones-kepler.escritor.service.ts` → `terminarDeFinanzas()`.
Pedido por Edgar el 2026-12-01 y autorizado el 2026-12-02 («averigua, escribe y suelta»).

## Qué es, en una frase

Finanzas captura el gasto `X-A-10` de las comisiones de la terminal y a veces **no alcanza a registrar los
pagos**: la cuenta por pagar queda abierta y el dinero sigue figurando como deuda con el banco. Esto escribe
**sólo los `X-D-26` que faltan**, aplicados contra esa CxP.

⛔ **No toca `kdm1` ni `kdm6` del gasto.** No se escribe nada encima de lo que capturó otra persona.

## ⛔⛔ Lo que hay que hacer ANTES, y no es técnico

**Avisarle a Finanzas.** Si capturan el mismo pago a mano mientras esto corre, el pago se duplica y la CxP
queda en negativo. **El software no puede impedirlo**: el candado mira el ODS, que replica el Kepler de cada
sucursal con minutos de retraso. Esto se avisa, no se programa.

## 1 · Ver qué se pagaría, sin escribir

Desde la laptop, sólo lectura (la sesión entera fuerza `default_transaction_read_only`):

```bash
npx esbuild ops/prod/ensayo-terminar-finanzas/que-se-pagaria.ts --bundle --platform=node \
  --tsconfig=tsconfig.base.json --external:pg --external:knex --outfile=<scratchpad>/pagaria.cjs
NODE_PATH=node_modules DATABASE_URL=<url de sólo lectura> node <scratchpad>/pagaria.cjs [dias]
```

Imprime, por gasto: sus pagos con cuenta e importe, y si la suma **cierra la CxP**. Medido el 2026-12-02 con
ventana de 40 días: **27 gastos · $16,145.77**, y los 27 dicen `= saldo de la CxP`.

⭐ **El pool de cargos sale de `leerPropuesta`, no de una consulta propia de este ensayo.** No es un detalle:
la primera medición de D1 usó un `~` escrito a mano que **no veía `COM. VTA. NAL. AMEX`** (singular, con
puntos) y por eso 14 gastos parecían traer un renglón sin cargo. Era el instrumento. **Un ensayo que arma su
propio universo mide su universo, no el del sistema.**

## 2 · Encender, en este orden

1. **Avisarle a Finanzas** (arriba). Sin esto no se sigue.
2. La bandera en el secreto `kepler-push`, con `kubectl patch` (⛔ **nunca** recrear el secreto desde un
   archivo: borra llaves que su maestro no tiene), y después `rollout restart deployment/api deployment/worker`:
   `KEPLER_COMISIONES_TERMINAR_FINANZAS=encendida`.
   ⭐ Es **distinta** de `KEPLER_COMISIONES_TERMINAL`, a propósito: encender que la Suite escriba sus propias
   comisiones no debe encender, de paso, pagar el documento de otra persona.
3. El renglón de la sucursal en `commercial.kepler_push_switch` (`tipo = 'comisiones_terminal'`) tiene que estar
   `encendida` — es el mismo interruptor que usa `generar`, y **el mismo tope del día**: esta puerta no
   lo deroga. El tope cuenta los días de comisiones que la Suite ya escribió hoy en esa sucursal, con la
   misma consulta para los dos caminos, así que lo que escriba aquí consume el presupuesto de allá.
4. El `GRANT` del pago en el Kepler de esa sucursal ya existe desde `[CB.62.4]`
   ([`cb62_comisiones_terminal.sql`](../kepler-grants/cb62_comisiones_terminal.sql)).

## 3 · El canario: UN gasto, revisado documento por documento

```bash
# en seco primero — decide y no escribe, y NO necesita el dial encendido
POST /api/finance/bank/comisiones-kepler/terminar-finanzas  { "dry_run": true, "solo": ["08/0000444"] }
# y recién entonces, de verdad, ese mismo gasto
POST /api/finance/bank/comisiones-kepler/terminar-finanzas  { "solo": ["08/0000444"] }
```

Pide `FINANCE_BANK_GESTIONAR` — el mismo permiso con el que Bancos ya escribe.

**Verde** = la respuesta trae `estado: 'escrito'` con sus folios, y en Kepler:

- hay **un `X-D-26` por cargo del banco**, cada uno con su `kdm5`, su póliza E y su `kdxf` contra el gasto;
- el saldo de la CxP del gasto (`kdxe.c20`) quedó en **0.00**;
- el `X-A-10` de Finanzas **no cambió**: ni su cabecera ni sus renglones;
- la foto de contadores (`node ops/prod/ensayo-pago-kepler/foto-contadores.js`, genérica) sólo se movió en lo
  que explican esos pagos.

**Rojo o dudoso:** apagar la bandera y **no reintentar** hasta entender. El renglón de
`finance.bank_commission_kepler_days` dice en qué paso se quedó, y los pagos ya escritos están anotados uno a
uno — el reintento no los repite.

⛔ Sin `solo`, el endpoint toma **todos** los gastos terminables de la ventana. Para el canario, `solo` siempre.
