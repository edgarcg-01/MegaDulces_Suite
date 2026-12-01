# `[CB.62]` Anexo — El represamiento de las comisiones de terminal

> **Abierto por Edgar el 2026-12-01** («sube el tope diario a 20 y abre el represamiento»).
> Todas las cifras de este documento se midieron ese día en prod (`192.168.0.222:5434`,
> `system_identifier 7688376744939610156`), en **sólo lectura**.
> ⛔ **Falta lo que no inventa Claude: dueño y fecha de cierre comprometida.** Sin los dos, la fase
> cae a ⏸️ sola (`node .claude/skills/pm/caducidad.js`).

---

## 1. El cuello, en una frase

**La Suite ya sabe escribir las comisiones y no deja ninguna a medias; lo que está represado es casi
todo captura manual que quedó sin terminar, más una espera de la sucursal que el sistema mide con una
vara sola para nueve sucursales que no se parecen.**

## 2. Lo medido hoy

**El universo.** La descarga del banco trae **1,488 cargos** de comisión e IVA en noviembre, por
**$174,290.87**. La pantalla mira una ventana de 15 días (16–30 nov) y ahí ve **800 cargos**, de los
que **492 no están resueltos**: 218 a medias, 222 esperando a la sucursal y 52 por revisar.

**El trabajo manual que esto reemplaza.** Finanzas captura del orden de **300 gastos y 1,500 pagos
al mes** a mano (medido ago–nov; noviembre va en 190 y 931 con el mes sin cerrar).

### 2.1 ⭐ La Suite no deja nada a medias; la captura manual sí

Gastos a un acreedor banco (`GB%`) fechados en noviembre, con el **saldo del cargo por pagar**
(`kdxe.c20`, el hecho — ⛔ no la suma de `kdxf`, que el ODS no ve menguar con los DELETE):

| Quién lo capturó | Gastos | Siguen con saldo | Saldo |
|---|---:|---:|---:|
| Finanzas, a mano | 187 | **46** (25 %) | $130,294.52 |
| La Suite | 15 | **0** | — |

⚠️ **Universo declarado:** son todos los gastos a acreedor banco, no sólo comisiones de terminal
(entran cuotas de manejo de cuenta y otras). Lo que la tabla sostiene es la **proporción**, no el monto
como «comisiones sin pagar».

### 2.2 «Esperando a la sucursal»: la vara es una sola y las sucursales no se parecen

Días entre el depósito en el banco y la **captura** de su `U-A-5` en Kepler (`c68 − c9`), noviembre:

| Sucursal | Depósitos | Mediana | p90 | El peor |
|---|---:|---:|---:|---:|
| Padre Hidalgo | 396 | 3 | 7 | 23 |
| La Piedad Abastos | 138 | 5 | **15** | 21 |
| 8 Esquinas | 231 | 2 | 5 | 16 |
| Zamora Centro | 112 | 0 | 1 | 9 |
| Canindo | 169 | 5 | 7 | 16 |
| (06) | 242 | 1 | 5 | 14 |
| (07) | 216 | 2 | 5 | 8 |
| (08) | 264 | 3 | **13** | 16 |

⛔ **`DIAS_DE_ESPERA` es 10 para las nueve.** Con p90 de 15 y 13, en La Piedad y en la 08 el sistema
llama «por revisar» a lo que en esas sucursales es la espera normal, y en Zamora Centro (p90 = 1)
espera diez días por algo que allí nunca tarda más de uno. **Parte de los 52 «por revisar» es eso**:
el instrumento, no el trabajo.

### 2.3 El tope diario ya frenó trabajo, y por una razón que no se ve

El 29-nov la sucursal Padre Hidalgo **se topó** y un día de venta por **$504.54** quedó sin escribir.
⛔ **El contador es COMPARTIDO con PGP**: ese día hubo 3 solicitudes de comisiones **y 2 de vales de
gasto**, y el adapter cuenta todas las `X-A-15` con marca `SUITE SG-%` del día. El tope decía
«5 de 5 solicitudes» sin decir que dos eran de otro proceso.

Volumen real por sucursal y día (20-nov a 1-dic): **el máximo es 5** solicitudes de la Suite, de todos
los procesos juntos. El tope de 20 (`[CB.62.10]`) no es riesgo en el día a día; es el margen para los
días de puesta al día.

---

## 3. Lo que hay que decidir (D1…D4)

| # | Decisión | Recomendación |
|---|---|---|
| **D1** | **El día que Finanzas dejó a medias, ¿lo termina la Suite?** Hoy el candado 2 lo frena entero: si una comisión ya es renglón de un gasto de Finanzas, el día no se escribe. El escritor ya sabe retomar **su propio** gasto (`gastoPropio` en `entregasDelDia`), no el de otro. | **Sí, pero sólo los PAGOS** que faltan, nunca un gasto encima de otro: el gasto es de Finanzas y se respeta; lo que falta son los `X-D-26`. Es el montón más grande y el único enteramente mecánico. ⛔ Exige un canario: un día real revisado documento por documento. |
| **D2** | **La vara de la espera, ¿por sucursal?** | **Sí: la p90 de cada sucursal, medida y re-medida, no una constante.** Deja de llamar «por revisar» a la espera normal de La Piedad y deja de esperar diez días en Zamora Centro. La constante única ya está midiendo mal hoy. |
| **D3** | **El tope compartido con PGP, ¿se separa?** Un día de puesta al día puede consumir el cupo que `solicitud_gasto` le deja a los vales en las sucursales con tope 10 (03, 04, 05). | **Contar por tipo**, no sólo por marca: el contador debe mirar el acreedor (`GB%` = comisiones). Es un cambio de una línea en el `WHERE` del adapter y quita el acoplamiento entre dos procesos que no tienen nada que ver. |
| **D4** | **La ventana de 15 días de la pantalla, ¿se amplía?** Lo anterior al 16-nov no se ve, y la descarga sólo tiene noviembre. | **Primero cargar la descarga de octubre** y volver a medir: hoy no se sabe si hay represamiento antes de noviembre o si está todo resuelto. Es `[CB.62.1]`, que sigue abierta. |

---

## 4. Los items

| # | Capa | Qué | Criterio |
|---|---|---|---|
| CB.62.10 | C2 | ✅ **El tope sube de 5 a 20** (migración `20261201103848`). ⚠️ Sólo hace UPDATE: la compuerta del despliegue la clasifica NO_MEDIDO, hay que **aplicarla a mano antes de mergear** | Los 8 renglones en 20; un día que antes se topaba, escrito |
| CB.62.11 | C2 | **Terminar los pagos que faltan de un gasto de Finanzas** (D1). No escribe gasto encima: sólo los `X-D-26` que faltan, con su `kdxf` y su póliza | Canario de un día real revisado documento por documento + prueba negativa de cada candado |
| CB.62.12 | C0/C1 | **La espera se mide por sucursal** (D2): `DIAS_DE_ESPERA` deja de ser constante y sale de la p90 de cada una | El «por revisar» baja y ninguna espera normal entra ahí; la cifra se re-mide, no se fija a mano |
| CB.62.13 | C2 | **El tope cuenta por tipo** (D3): comisiones y vales dejan de compartir cupo | Una sucursal en su tope de comisiones sigue pudiendo escribir vales |
| CB.62.14 | C0 | **La descarga de octubre** (es `[CB.62.1]`) y volver a medir el represamiento con dos meses | Día de venta y sucursal ≥ 95 % de lo asignado |

## 5. Lo que este anexo NO resuelve

- **El pago sigue siendo de Finanzas.** La Suite escribe el pago en Kepler, pero quien mueve el dinero
  es el banco: nada de esto adelanta un peso, sólo deja de pedir que alguien lo teclee.
- **Cuánto baja el porcentaje de conciliación** cuando el pase de identidad (`[CB.62.7]`) suelte los 48
  renglones mal casados: **NO MEDIDO** hasta correr el motor en seco.
- **Si hay represamiento antes de noviembre**: la descarga sólo tiene ese mes (D4).
- **Las cuotas fijas sin depósito** (renta de terminal, afiliación): fuera de alcance desde `[CB.62]`.
