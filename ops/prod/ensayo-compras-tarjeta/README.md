# Las compras con la tarjeta, escritas por la Suite en Kepler (`[CB.112]`)

Plan: [`FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md`](../../../docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md).
Código: `libs/finance/src/lib/bank/compras-tarjeta/` (`compras-tarjeta.armador.ts` arma, `compras-tarjeta.motor.ts`
confirma y encadena). Prueba contra Postgres real: `database/tests/test-newdb-cb112-compras-tarjeta.js`.

## ⛔ Lo que este ensayo prueba, y lo que no

La Suite no escribe estos documentos: encadena a los tres escritores de comisiones (solicitud `X-A-15`, gasto
`X-A-10`, pago `X-D-26`). **La cadena entera no se puede ensayar con `ROLLBACK`**: cada escritor abre y cierra su
transacción, y el gasto clona una solicitud que tiene que existir viva (ver `../ensayo-comisiones-kepler/README.md`).
Lo que sí se ensaya, cada pieza con su escritor REAL y el paso que escribe cambiado por su revisión + `ROLLBACK`:

| | Qué | Por qué |
|---|---|---|
| A | **La solicitud de una compra real**, tal como la arma la Suite (`entregasDeLaCompra`) | Es lo nuevo: acreedor del comercio, conceptos de combustible y casetas, el reparto, forma de pago tarjeta, la factura |
| B | **El pago «TARJETA» desde la cuenta de la tarjeta**, contra una cuenta por pagar que ya está abierta en ese Kepler | La cuenta de la tarjeta tiene que resolver a UNA cuenta de tesorería en `kdb1`; la plantilla, la póliza E, los acumulados |
| C | **Los permisos** de `kepler_push` sobre lo que toca el gasto | El gasto no se ensaya: lo prueba el canario |

## 1 · Elegir la compra y armar su entrega (laptop, sólo lectura)

La entrada es lo que entregaría el motor si una persona confirmara **sin cambios** la propuesta de la Suite: una compra
de la sucursal `por_confirmar`, sin nada pendiente, con su factura única y sin freno de la norma fiscal. Se arma con el
mismo código (`leerComprasTarjeta` → `leerFacturaRecibida` → `entregasDeLaCompra`) y se guarda como
`{ sucursal, solicitud, pago, gasto }` en un JSON **sin credenciales**.

## 2 · Correrlo desde `md`

```bash
node ops/prod/ensayo-compras-tarjeta/empaquetar.js /tmp/ensayo-cb112.cjs
scp /tmp/ensayo-cb112.cjs entrada-cb112.json superoot@192.168.0.222:/tmp/
ssh superoot@192.168.0.222 'export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
  s() { kubectl -n prod get secret kepler-push -o "jsonpath={.data.$1}" | base64 -d; }
  { s KEPLER_PUSH_URL_00; echo; cat /tmp/entrada-cb112.json; echo
    printf "{\"solicitud\":\"%s\",\"pago\":\"%s\"}\n" "$(s KEPLER_SOLGASTO_TEMPLATE_FOLIO_00)" "$(s KEPLER_PAGO_TEMPLATE_FOLIO_00)"
  } | docker run --rm -i --network host -v /tmp/ensayo-cb112.cjs:/e.cjs:ro mirror.gcr.io/library/node:22-alpine node /e.cjs
  rm -f /tmp/ensayo-cb112.cjs /tmp/entrada-cb112.json'
```

La URL se lee del secreto **en `md`** y entra por la entrada estándar: nunca en la línea de comandos ni en pantalla.

- **Verde:** `fallas: []` y `control.intacto: true` (el contador de solicitudes como estaba, y nada con la marca
  `SUITE SG-0E0E0E12` ni con la referencia `ENSAYO-CB112`).
- ⚠️ Los escritores escriben en su log «Solicitud … → Kepler» y «Pago … → Kepler» porque no saben que es un ensayo.
  **Lo que vale es el control.**

## 3 · Resultado

| Fecha | Sucursal | Compra | A | B | C | Control |
|---|---|---|---|---|---|---|
| 2026-12-07 | 00 | una de $703.15 con IVA (combustible, concepto 078 → 611-006), del 5-dic | ✅ Kepler la acepta entera: forma de pago `04`, referencia con serie y folio de la factura, renglón AMPARA, comentario con los últimos 4 de la tarjeta | ✅ la cuenta 4166 resuelve a una cuenta de tesorería; póliza E del mes (cargo 201, abono 102), saldo de la CxP a 0, acumulados | ✅ 17 de 17 | ✅ intacto |

⚠️ **Para Contabilidad, y lo dirá el canario:** el pago carga la **201**; en los gastos que Finanzas captura a estos
comercios, la cuenta por pagar va muchas veces a la **203** (medido en C0: 136 de 240). La póliza del gasto que escriba
la Suite es la que dice si las dos cuentas casan.

## 4 · Lo que sigue: el canario

Una compra real, escrita de verdad, revisada documento por documento (así se probó el primer `X-A-10` de la Suite,
PGP.123). Antes: **DTJ3** (Finanzas deja de capturar las compras de esa cuenta desde una fecha), y en este orden:
`KEPLER_COMPRAS_TARJETA=encendida` en el secreto `kepler-push` con `kubectl patch` (⛔ nunca recrearlo), el renglón
`compras_tarjeta` de la sucursal en `commercial.kepler_push_switch` con `tope_dia = 1`, la fecha en
`finance.bank_accounts.compras_tarjeta_kepler_desde`, y una persona que confirme UNA compra.
