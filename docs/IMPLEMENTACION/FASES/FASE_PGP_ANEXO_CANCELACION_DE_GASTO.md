# PGP · Anexo — Cancelar desde la Suite lo que la Suite escribió en Kepler

> **Pedido de Edgar, 2026-12-01:** *«hagamos un apartado de cancelación de solicitudes/aprobaciones.
> todo lo que sea necesario. desde suite y que se borre en ambos sistemas»*.
> **Disparador:** el vale `0011069` (00 CEDIS, $845.07, ACEROS LA PIEDAD) — *«fue de prueba y ahora
> sí necesita pagarse bien»*.
>
> Frente de **PGP** (ya 🔨). No abre fase: el tablero creció +12 en 90 días y esto es el tramo que le
> falta al ciclo del gasto que PGP ya construyó.

---

## 1. ⛔ La premisa a corregir antes de empezar: en Kepler cancelar NO es borrar

El pedido dice «que se borre en ambos sistemas». Medido en el ODS (9 sucursales, 180 días, **339
X-A-10 cancelados**), Kepler **no borra el documento**: lo deja en su lugar, marcado y en ceros.

| Qué | Qué le hace Kepler al cancelar | Medido |
|---|---|---|
| Cabecera `kdm1` | `c43` → `C`, y **total, saldo e IVA a 0** | **339 de 339** en los tres campos |
| Renglones `kdm6` | los **BORRA** (el ODS no ve el DELETE: GOTCHAS §22) | en el Kepler vivo de la 05, 20 de 20 gastos cancelados sin renglones |
| Cargo en la CxP `kdxe` | **queda la fila**, con importe y saldo en **0** | 336 de 340 |
| Folio | **no se recicla ni se reusa**: el documento cancelado sigue visible | 339 visibles |

**Entonces el apartado debe decir «cancelado», no «borrado», y dejar rastro en los dos lados.** En
la Suite tampoco conviene un DELETE: el vale es el expediente (comprobante, firma, historial, el
CFDI ligado). Borrarlo deja a Kepler con su documento y a la empresa sin la evidencia de por qué se
canceló. **Propuesta: el vale pasa a `cancelado` con su motivo y su autor, y se puede volver a
generar; nada se borra de la base.**

## 2. Lo que YA existe (no se construye de nuevo)

| Pieza | Qué cubre | Dónde |
|---|---|---|
| Cancelación de la **solicitud** (`X-A-15`) | F3/`[PGP.122.6]`, con su sentencia pura y el `DELETE` de `kdm6` (`[PGP.122.8]`, empujado como `054b5616c`) | `solicitud-kepler.cancelacion.ts` |
| Escritura del **gasto** (`X-A-10`) | las 9 escrituras, en una transacción | `kepler-gasto-sink.adapter.ts` |
| «Generar otra vez» | regenerar un gasto **cancelado**, con confirmación | G-AUD.14 |
| El paso **Pago** | dice si el dinero salió (`kdxe.c20`) | G-PAG.1 |

⛔ **El hueco exacto:** la cancelación de la solicitud se **niega** cuando hay un gasto `X-A-10`
vivo —dice textualmente *«ése se cancela en Kepler, como hoy»*— y cuando la solicitud está en `F`.
El vale `0011069` está en los dos casos a la vez. **Lo que falta es cancelar el GASTO.**

## 3. C0 — lo medido hoy (ODS, sólo lectura, 2026-12-01)

1. **Cancelar un gasto es práctica corriente:** 339 en 180 días (≈ 1.9 por día hábil), en las 9
   sucursales; **273 son de la 00**, y ahí lo hicieron 9 personas distintas.
2. ⚠️ **La solicitud NO vuelve sola a «autorizada».** De los 339 gastos cancelados, su `X-A-15`
   quedó en **`F` 182 veces (54 %)**, `C` 101, `A` 56 y `N` 1. No es una regla de Kepler: son tres
   prácticas distintas de las personas. **Esto decide si el vale se puede regenerar o no** (el
   candado G.5 pide `A`), y es la decisión **D1**.
3. El cargo del gasto cancelado **queda en la CxP con importe y saldo en 0** (336 de 340).
   ⛔ **Las 4 excepciones son deuda fantasma, no ruido.** Los cuatro tienen el cargo **abierto por su
   importe completo y CERO pagos aplicados**: el documento está cancelado y el acreedor sigue
   apareciendo con el dinero a deber. Suman **$632.63 con impuestos**:

   | Sucursal | Gasto | Acreedor | Cargo abierto | Pagos aplicados | Origen |
   |---|---|---|---:|---:|---|
   | 03 | `0000079` | GNFC002 | $340.00 | 0 | `0EZP` |
   | 00 | `0008186` | GB004 | $218.54 | 0 | `0FINSC` |
   | 00 | `0008078` | GB004 | $66.04 | 0 | `0FINSC` |
   | 00 | `0008129` | GB004 | $8.05 | 0 | `0FINSC` |

   Los cuatro los canceló una persona, no la Suite. **Consecuencia para el motor: dejar el cargo en
   cero no se asume, se VERIFICA** — es una `esperadas` de C1, no un efecto colateral esperado.
4. ⚠️ **Cancelar un gasto YA pagado pasa:** **13 de 339** (3.8 %) tienen aplicaciones de pago en
   `kdxf` por **$38,344.55 con impuestos**. Es una **cota superior** (el ODS no ve los DELETE de
   Kepler: GOTCHAS §22), pero basta para que el candado de negocio no sea hipotético.
5. **Cancelar es, la mayoría de las veces, para REHACER:** **192 de 339 (57 %)** terminaron con otro
   gasto vivo sobre la misma solicitud. Por eso «dejar la solicitud lista para rehacerlo» es el
   camino principal, no el excepcional.
6. **Ningún gasto escrito por la Suite se ha cancelado jamás** (0 de 339): el de Edgar sería el
   primero. Hoy la Suite tiene **20 vales** con gasto escrito, todos `seen_in_ods`.
7. **Controles del instrumento** (si dieran cero, la medición estaría rota): de los **7,082** gastos
   vivos, **6,386** tienen aplicaciones en `kdxf`; de los **7,095**, **778** tienen su cargo abierto.
   Las dos lecturas miden.
8. **El mapa de `kdxf`, medido** (no hay columna de naturaleza): `c4/c5/c6` = el documento que
   **paga**; `c7/c8/c9` = el documento **pagado** (`c7=10` es el `X-A-10`); `c2` = acreedor;
   `c10` = importe aplicado. Filtrar `c7='A'` es un error de tipo: `c7` es numérico.
9. **NO MEDIDO (necesita el Kepler VIVO, desde `md`):** si al cancelar el gasto Kepler deshace la
   **póliza D** (`kdc2AAMM`), los acumulados (`kdc126`, `kdcn26`), el cargo del acreedor (`kdxg`) y
   el contador (`KFXA1001.NN`). El ODS no puede contestarlo: no ve los DELETE. **Sin esta medición
   no se escribe una línea del motor** — es el primer trabajo del frente.

## 4. Las decisiones que necesita firmar el PM

| # | Decisión | Lo medido | Recomendación |
|---|---|---|---|
| **D1** | Al cancelar el gasto, ¿qué pasa con su solicitud? | 182 quedan en `F`, 101 en `C`, 56 vuelven a `A`; y **57 % se rehicieron** | **Que la elija quien cancela, con dos botones**: «Cancelar el gasto y dejar la solicitud lista para rehacerlo» o «Cancelar los dos». Sin elección, el vale queda irregenerable en el 54 % de los casos |
| **D1-b** | ⛔ ¿Qué es «lista para rehacerlo»? | volver a `A` **no alcanza**: de las 56 que volvieron, **8 tienen el saldo en 0** (regenerar daría un gasto en ceros); y 22 de las 182 en `F` todavía tienen saldo vivo | La condición es **estado `A` Y saldo > 0**, las dos. El motor restituye el saldo o declara que no pudo; **nunca deja la solicitud en `A` con saldo 0** |
| **D2** | ¿Quién puede cancelar? | la cancelación en Kepler la hacen 9 personas distintas sólo en la 00 | El permiso que ya firma (`FINANCE_EXPENSES_COMPROBAR`, hoy 1 persona en Tesorería), **no una clave nueva** (regla 20) |
| **D3** | ¿Se borra el vale en la Suite? | el vale guarda comprobante, CFDI, firma e historial | **No**: pasa a `cancelado` con motivo y autor. Borrar pierde la evidencia y Kepler conserva su documento igual |
| **D4** | ¿Hasta dónde llega el apartado? | el ciclo es solicitud → gasto → **pago** | Fase 1: **gasto** (el hueco). Fase 2: solicitud (ya existe, falta encenderla). ⛔ El **pago** (`X-D-26`) NO entra todavía: cancelar un pago mueve dinero en bancos y pide el cuadre de los tres libros (GOTCHAS §95) |
| **D5** | ¿Con qué se prueba antes de encender? | el canario de CB.62.4 destapó 5 defectos de frontera, 4 disfrazados de motivo legítimo | Ensayo con `ROLLBACK` en las 9 + **canario en la 05** con un vale de $1, y el tope por sucursal como en el resto de PGP |

## 5. El plan, por capas (método §C0→C3)

| Capa | Trabajo | Cierra cuando |
|---|---|---|
| **C0** | Medir en el **Kepler vivo** qué deshace una cancelación de `X-A-10`: póliza, `kdc126`, `kdcn26`, `kdxg`, contador y los renglones. Con los contadores de `pg_stat_user_tables`, como en `[PGP.122.8]` | hay una tabla «qué toca / qué deja» verificada en un documento real, no deducida |
| **C1** | Motor puro `gasto-kepler.cancelacion.ts`, hermano del de la solicitud: regla + sentencias con `esperadas`, fail-closed (no cancela lo que no lleva su marca, ni lo ya pagado) | pruebas con sus mutantes en rojo |
| **C2** | Adaptador contra Kepler en UNA transacción, endpoint con D2, bitácora, bandera + interruptor por sucursal | ensayo `ROLLBACK` verde en las 9 |
| **C3** | El apartado en la pantalla: cancelar con motivo, confirmación, y qué queda (los dos botones de D1) | `diseno` + `check:pantalla` sin fallas nuevas |

⛔ **Dos candados de negocio, en C1** — los dos salen de lo medido arriba, no de la prudencia:

1. **No se cancela un gasto cuyo cargo ya tiene pagos aplicados** (`kdxe.c20 < c11`): ahí el dinero
   ya salió y deshacerlo descuadra la CxP. Pasa: **13 de 339**, $38,344.55. Se mide con la misma
   lectura de G-PAG.1.
2. **El cargo en cero se VERIFICA, no se asume.** Cuatro cancelaciones dejaron $632.63 vivos en la
   CxP de dos acreedores. La sentencia que cancela lleva su `esperadas` sobre `kdxe`, y si el cargo
   no quedó en cero, **la transacción entera se deshace y el vale lo dice**.

## 6. Lo inmediato: el vale 0011069 no espera al frente

Hoy la Suite **no puede** cancelarlo (es justo el hueco). El camino que existe, en orden:

1. **Finanzas cancela en Kepler** el `X-A-10` `0010009` de la 00 (es lo que ya hacen 9 personas ahí).
2. **Y deja su solicitud `0011069` en `A`**, no en `F` — si no, la Suite no puede regenerar el gasto
   (candado G.5) y el vale queda atascado.
3. El lazo con el ODS marca el vale como `cancelled` y la Suite ofrece **«Generar otra vez»**
   (G-AUD.14): ahí se genera con la fecha y los datos correctos, y el gasto queda listo para pagarse.

⚠️ **Mientras tanto el cargo de $845.07 sigue abierto en la CxP del acreedor GC006**: si Finanzas lo
paga antes de cancelarlo, se paga el documento de prueba.
