# ICR · Anexo · Preconteo sellado de la bodega dentro del 13+13 (2026-12-07)

> **Estado:** propuesta para firma de Edgar. **No entra al inventario del 8-dic**: ese día no se suelta nada a
> producción y el folio no admite capturas anteriores a su apertura (§2). Para el 8 sólo hay medidas de operación
> (§7).
>
> **Pedido literal (Edgar, 2026-12-07):** *«agreguemos un apartado en el cual podamos hacer una pre-captura del
> almacén para que optimice el trabajo y designar gente más capacitada para contar la misma»*, y después *«que se
> agregue al 13+13 o se plantee pre-capturar la bodega»*.
>
> Sale de: [especificación 13+13](FASE_ICR_ESPECIFICACION_INVENTARIO_13-13.md) (§2 el flujo, §4 las reglas) y del
> diseño previo del «preconteo de cajas selladas» ([capa 3](FASE_ICR_ANEXO_CAPA3_USUARIOS_E_INTERFACES_2026-12-01.md),
> pantalla P1-pre; [investigación](FASE_ICR_ANEXO_INVESTIGACION_CUADRE_A_CERO_2026-12-01.md), «T-1 día»), que nunca
> se construyó.

---

## 1. Qué resuelve

La bodega es la parte más lenta y más difícil de contar: cajas cerradas, tarimas, estibas altas y presentaciones
(caja, paquete o pieza) que se confunden. El día del inventario compite por tiempo y por gente con el piso de venta,
y hoy le puede tocar a cualquiera.

El pedido son dos piezas que se pueden construir por separado:

| Pieza | Qué es | Qué gana |
|---|---|---|
| **A · Zonas reservadas** | El capitán reserva la bodega a personas con nombre; el sistema sólo les da a ellas las ubicaciones de bodega | La bodega la cuenta gente capacitada, no quien caiga |
| **B · Preconteo sellado** | La bodega se cuenta **un día antes**, cada ubicación se sella, y el día del inventario sólo se confirma que el sello sigue intacto | El día del inventario la bodega ya está contada: la gente va al piso |

**Cuánto tiempo ahorra: NO MEDIDO.** No se sabe qué parte del trabajo vive en la bodega (§2). Se mide el 8 (§6).

## 2. Qué hay hoy (leído en el código y en los planes, 2026-12-07)

- **Nadie puede designar quién cuenta qué.** La cola de anaqueles (`inventory-rack-queue.service.ts`, `takeNext`)
  entrega el siguiente anaquel libre a quien lo pida: primero la vuelta, después el pasillo con menos gente, después
  el orden de recorrido. La asignación por pasillo existe en la base (`inventory_count_assignments.aisle_id`), pero
  **la cola no la lee**. Tampoco hay «tomar este anaquel»: sólo «dame el siguiente», «ayudar», «soltar» y «terminé».
- **En La Piedad la bodega no tiene ubicaciones.** Era una sola de un nivel (medido el 2026-12-06) y el 2026-12-07,
  a pedido de Edgar, se borró (estaba vacía). No se puede precontar ni sellar por partes, ni repartir entre varias
  personas, hasta que se dibuje (PB.1).
- **El folio no admite un antes, y es a propósito.** Leído en `openCount` (2026-12-07): la foto de Kepler
  (`expected_qty`) y la hora de corte (`cut_at`) se escriben **en la misma transacción**, así que *«foto y hora son
  el mismo instante por construcción»*; el folio nace congelando movimientos y las capturas sólo caben después.
  Precontar un día antes **exige cambiar ese invariante** (§3b).
- **La bodega ya es un tipo de ubicación.** Cada nivel del croquis lleva su tipo para el inventario
  (`warehouse_bins.inventory_class`: `venta`, `bodega`, `anden`, `danado`…). La reserva se monta sobre eso, no sobre
  un concepto nuevo.
- **La asignación «por pasillo» que existe no sirve para esto.** `inventory_count_assignments.aisle_id` apunta a la
  tabla vieja de pasillos 2D (`warehouse_aisles`), no a los anaqueles del croquis (`warehouse_bins`) que reparte la
  cola. Reusarla mezclaría dos mapas.
- **Kepler ya tiene su propia pre-captura** (`N-A-44`, hojas que se acumulan antes del acta), que La Piedad usa por
  zona todo el año. No se reutiliza: sería un segundo camino de captura (ADR-056), y no es ciego.

## 3. Cómo encaja en el 13+13, paso por paso

El 13+13 no cambia de reglas. El preconteo es **un conteo más, hecho antes**, que pasa por los mismos filtros que
cualquier otro: reparto contra Kepler, recuento ciego, muestra y barrido.

| Paso del 13+13 | Qué cambia con el preconteo |
|---|---|
| **0 · Antes de abrir** | La bodega se parte en **ubicaciones con etiqueta** (tarima o estiba, cada una con su nivel en el croquis). Se crea una ubicación aparte, **«Recibido después»**, para lo que llegue entre el preconteo y el corte. El capitán reserva «Bodega» a sus personas (pieza A) |
| **−1 · Preconteo (un día antes)** | *Nuevo.* Las personas reservadas cuentan cada ubicación de bodega con la misma pantalla «Contar», a ciegas, nivel por nivel. Al cerrarla, la ubicación se **sella** (cinta o film) con folio, ubicación, fecha y firma |
| **−1b · Muestra del preconteo (el mismo día)** | *Nuevo.* La muestra 13+13 de quien preconteó se sortea **al cerrar el preconteo**, y la recuenta gente de fuera antes de sellar. Si sale escalado, se recuenta lo suyo **antes de sellar**: el error se encuentra un día antes y no el día del inventario |
| **1 · Conteo** | Cada ubicación preconteada aparece como **«Confirma el sello»**. Sello intacto: se cierra en un toque y vale el preconteo. Sello roto: se cuenta normal y lo nuevo **reemplaza** al preconteo. «Recibido después» se cuenta normal |
| **2 · Reparto** | Igual: el total del producto en **todas** sus ubicaciones, bodega incluida, contra Kepler a la hora de corte. El sello garantiza que esa ubicación no se movió entre el preconteo y el corte |
| **3 · Recuento** | Igual. Si un producto de bodega cae a recuento, el recontador cuenta todas sus ubicaciones: abre el sello, cuenta, y la ubicación se vuelve a sellar |
| **4 · Muestra** | Lo preconteado ya tuvo su muestra el día anterior (−1b). Las demás personas, igual |
| **5 · Barrido** | Las ubicaciones de bodega entran al sorteo como cualquier otra |
| **6 · Búsqueda** | Igual |
| **8 · Acta** | La condición 1 («todos los anaqueles cerrados») incluye cada ubicación preconteada **con el sello confirmado** o recontada |

### ⛔ El sello NO lleva la cantidad

El diseño previo (P1-pre) escribía la cantidad en la cinta. **Se cambia:** quien confirma el sello, quien recuenta
y quien hace la muestra o el barrido pasarían frente a esa cinta, y verla les rompe la ceguera (regla 6 del 13+13:
*quien recuenta no vio el primer conteo*). El sello lleva folio, ubicación, fecha y firma; la cantidad vive sólo en
el sistema.

## 3b. Cómo afecta a la estructura y al plan (análisis del 2026-12-07, leído en el código)

### La pieza A (bodega reservada) es chica y no toca ninguna regla del 13+13

| Dónde | Qué cambia | Riesgo |
|---|---|---|
| **Base** | La asignación del contador (`inventory_count_assignments`) gana una columna: los tipos de ubicación reservados a esa persona (`reserved_classes`, por ejemplo `{bodega}`). **Una fila por persona**, como hoy: los ~20 lugares que leen esa tabla no ven a nadie dos veces | Bajo. Migración aditiva, una columna nula |
| **La cola** (`takeNext`) | Un anaquel con algún nivel de un tipo reservado **sólo se entrega a quien lo tiene reservado**; a esa persona se le entregan **primero**. Lo demás, igual | Medio: es la consulta de la carrera (`FOR UPDATE … SKIP LOCKED`). Se prueba contra base real con dos personas pidiendo a la vez |
| **Armar el equipo** | En «Asignar quién cuenta», junto a cada contador, «Reservar: Bodega» | Bajo |
| **Supervisor** | Ve la reserva, quién la tiene y cuánto le falta; puede **quitar la reserva** si las personas reservadas no llegan | Bajo |
| **Modelo 13+13** | Nada: no decide quién toma qué anaquel. Muestra, recuento, barrido y acta, iguales | — |

**Lo que la reserva puede romper, y cómo se cubre:**
- *Nadie reservado llega* → los anaqueles de bodega se quedan libres y el acta no cierra. El panel lo dice
  («Bodega reservada: 4 anaqueles sin tomar») y el supervisor quita la reserva.
- *Un contador sin reserva se queda sin anaqueles* mientras la bodega espera: en un 13+13 eso lo **termina**
  (se sortea su muestra). Es correcto —ya no le toca nada—, pero la respuesta le dice por qué: «Lo que queda está
  reservado».
- *La ayuda por niveles* («Unirme») en un anaquel reservado: sólo para otra persona reservada.

### La pieza B (preconteo sellado) cambia el corazón del folio

El folio nace con foto y corte en el mismo instante. Hay dos maneras de dejar contar antes:

| Opción | Qué es | Veredicto |
|---|---|---|
| **B1 · Folio en dos tiempos** | El folio se abre el día anterior **en preconteo**: sin foto, sin congelar, y sólo acepta capturas en ubicaciones reservadas. El día del inventario el capitán **corta**: en ese instante se toma la foto de Kepler, se congela y empieza el conteo general. Las capturas del preconteo ya están en el mismo folio, por el mismo camino | ✅ **Recomendada.** Un solo camino de captura |
| **B2 · Folio de preconteo aparte** | Un folio el día anterior y, al abrir el real, se copian sus capturas | ❌ Es un segundo camino de captura y una copia de datos (reglas 2 y ADR-056) |

**Lo que B1 obliga a cambiar** (cada renglón es trabajo y es riesgo):

| Pieza | Cambio |
|---|---|
| Abrir el folio (`openCount`) | Partir «abrir» de «cortar»: la foto y `cut_at` se mueven al acto de cortar. Las capturas del preconteo crean sus renglones antes de la foto; la foto los **completa** con el teórico, no los duplica |
| Capturar (`submitCount`) | En preconteo, sólo ubicaciones reservadas y sólo personas reservadas |
| La cola | En preconteo, sólo los anaqueles reservados |
| Acta de corte | Lee `cut_at`: ya separa corte de apertura, no cambia |
| Motor 13+13 | Las capturas anteriores al corte entran como hechos igual que las demás. Tres cosas nuevas: (1) la **muestra del preconteo** se sortea al terminar el preconteo, no al final del día; (2) el **alto temprano** no cuenta los veredictos del preconteo (si no, los primeros cinco serían de bodega y pausarían la cola del día por algo que ya se arregló); (3) «confirma el sello» es una forma de cerrar un nivel, como «vacío confirmado» |
| Simulador y catálogo de escenarios (O4, O7) | Escenarios nuevos: sello roto, recibido después, reservado ausente, recuento que abre un sello |

**Dos efectos sobre el plan que reducen la ganancia, y hay que decirlos:**
- **El recuento abre sellos.** El recuento dirigido necesita la foto del corte, así que sólo pasa el día del
  inventario. Todo producto de bodega que no cuadre con Kepler se recuenta y su sello se abre. En Yurécuaro se habrían
  recontado alrededor de **uno de cada cinco productos**; qué parte de ellos vive en bodega: **NO MEDIDO**.
- **El preconteo necesita gente de fuera el día anterior**: la muestra 13+13 y el barrido de bodega se hacen antes
  de sellar. Si no, se sellaría lo que nadie ha verificado.

**Y uno que mejora el plan:** quien preconteó termina con su muestra resuelta el día anterior. El día del inventario
es gente capacitada **libre**: puede confirmar sellos de otros y recontar (nunca lo suyo). Por eso se propone
(D-PB7) que quien preconteó no cuente anaqueles el día del inventario: el modelo trata «terminó» como definitivo, y así
no hace falta una segunda muestra por persona.

### El orden que sale de esto

1. **A primero**, sola: chica, no toca reglas, y sirve el próximo inventario aunque B no se haga nunca.
2. **La medición del 8** (PB.5) decide si B vale lo que cuesta.
3. **B sólo con firma**: toca el invariante foto = corte, el motor y el simulador. Esfuerzo **M a L**, no M.

## 4. Las reglas nuevas, que se suman a las ocho del 13+13

1. Nadie confirma un sello de una ubicación que él mismo preconteó.
2. El sello no lleva cantidad.
3. Una ubicación sólo se sella con **0 por subir** en el teléfono y con la muestra de quien la contó resuelta.
4. Entre el preconteo y el corte, nada sale de una ubicación sellada sin romper el sello; un sello roto obliga a
   contar de nuevo. El piso se surte desde la bodega **antes** de sellar.
5. Lo que se recibe después del preconteo va a «Recibido después», sin abrir, y se cuenta el día.

## 5. Las zonas reservadas (pieza A), en detalle

- **Quién reserva:** el capitán, al armar el equipo del folio («Bodega: dos personas con nombre»).
- **Qué hace la cola:** a una persona reservada le da primero las ubicaciones de su zona; a quien no está reservado,
  nunca se las da. Cuando la zona se acaba, la persona reservada sigue con el resto como cualquiera.
- **Qué ve el supervisor:** la zona reservada, quién la tiene y cuánto le falta.
- **Sin el preconteo también sirve:** el día del inventario la bodega la cuentan las personas reservadas, en el
  mismo turno que el piso. Por eso va primero.

## 6. Qué se mide el 8 para decidir con datos

El 8 no tiene preconteo, pero deja lo necesario para saber si vale la pena:

- **Tiempo por ubicación de bodega contra el piso**: de la apertura al cierre de cada anaquel, en minutos.
- **Exactitud de la bodega contra el piso**: errores de la muestra 13+13 en renglones de bodega contra los de piso.
- **Qué parte del total de renglones vive en la bodega.**

Si la bodega no es ni más lenta ni menos exacta que el piso, el preconteo (pieza B) no se construye y queda sólo la
pieza A.

## 7. Para el 8, sin código

- Partir la bodega en ubicaciones con etiqueta, si se alcanza antes de abrir el folio.
- La bodega la cuentan las personas capacitadas, **de palabra**. Si alguien no capacitado recibe un anaquel de
  bodega, el supervisor se lo **suelta** desde su panel (eso sí existe) y lo recibe el siguiente que pida.
- Descartado: usar el orden de recorrido para que la bodega le toque a alguien en particular. En cuanto todos los
  pasillos tienen gente, la cola le da la bodega a cualquiera.
- El preconteo sellado **no es posible el 8** (§2).

## 8. Los items

| Item | Qué | Capa | Tamaño | Depende de |
|---|---|---|---|---|
| `[ICR.PB.1]` | La bodega partida en ubicaciones con etiqueta en el croquis de cada tienda, más «Recibido después» | Operación + croquis | S | — |
| `[ICR.PB.2]` | Bodega reservada por tipo de ubicación (§3b, pieza A): la columna en la asignación, la cola que la respeta, «Reservar» al armar el equipo y la reserva en el panel con «Quitar reserva». Con prueba contra base real: nadie sin reserva recibe un anaquel reservado, dos personas a la vez, y la negativa (quitar el filtro pone la prueba en rojo) | C0–C3 | S | PB.1 en la tienda (en código, no) |
| `[ICR.PB.3]` | ✅ Leído el 2026-12-07: foto y corte son el mismo instante por construcción (`openCount`). Precontar exige el folio en dos tiempos (§3b, B1) | C0 | — | — |
| `[ICR.PB.4]` | 🔨 **En local: backend `11f2807f6` y pantalla `3c1355fff` (§10).** Preconteo con el folio en dos tiempos (B1): abrir sin foto, cortar con foto, capturas sólo en lo reservado; la muestra y el barrido del preconteo antes de sellar; «Confirma el sello» en «Contar»; el alto temprano sin los veredictos del preconteo; los escenarios nuevos en el simulador | C0–C3 | M–L | PB.2, PB.5 y firma |
| `[ICR.PB.5]` | La medición del 8 (§6): tiempo y exactitud de bodega contra piso | Medición | S | El 8 |

## 9. Decisiones de Edgar

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| D-PB1 | **Cuándo** | después del 8 · nunca | Después del 8: primero A (zonas reservadas); B (preconteo) sólo si la medición del 8 lo justifica (§6) |
| D-PB2 | **Quién reserva** | capitán · supervisor | El capitán, al armar el equipo |
| D-PB3 | **Quién confirma el sello el día** | quien preconteó · otra persona | Otra persona: así la confirmación es un testigo, no un trámite |
| D-PB4 | **Cuántos días antes** | uno · dos o más | Uno: menos tiempo para que se rompan sellos o se mueva mercancía |
| D-PB5 | **La muestra del preconteo** | el mismo día del preconteo · el día del inventario | El mismo día: si hay error, se arregla antes de sellar |
| D-PB6 | **El sello sin cantidad** (cambia el diseño previo) | sin cantidad · con cantidad | Sin cantidad: con cantidad se rompe la ceguera del recuento |
| D-PB7 | **Quien preconteó, ¿cuenta anaqueles el día del inventario?** | no · sí | No: confirma sellos de otros y recuenta (nunca lo suyo). Así su muestra es una sola y el modelo no cambia |
| D-PB8 | **¿Qué tipos de ubicación se pueden reservar?** | sólo bodega · cualquiera | Cualquiera (bodega, andén, dañado…): el mecanismo es el mismo y el capitán elige |

## 10. Construido (2026-12-07) y cómo cambia la operación

> Pedido de Edgar: *«necesito que ya se construya la pre-captura de bodega y se analice como involucra la
> operatividad actual»*. Está **en código y probado contra una base local** (commits `11f2807f6` backend y `3c1355fff` pantalla, sin empujar).
> **No se usa el 8**: no se suelta ese día y la prueba contra prod quedó NO MEDIDA (abajo).

### Qué hace el sistema

1. **Abrir en preconteo.** Un 13+13 total se abre «en preconteo»: el folio existe, pero sin foto de Kepler, sin
   hora de corte y **sin congelar la tienda**. Se vende y se recibe normal.
2. **Sólo cuenta la bodega, y sólo quien la tiene reservada.** La cola le da a esas personas únicamente anaqueles
   cuyos niveles son **todos** de bodega. Quien no tiene reserva ve «este inventario está en preconteo». Una captura
   fuera de la bodega, o sin decir el nivel, se rechaza. El sistema no manda recuentos todavía: no hay contra qué.
3. **Cortar.** El día del inventario el capitán corta: en ese instante se toma la foto de Kepler, se congela y empieza
   el conteo general. Lo preconteado conserva lo que se contó, y su teórico es el del corte (no el del día anterior).
4. **Revisar el sello.** Cada anaquel preconteado espera a que **otra persona** diga si su sello sigue intacto. Quien
   lo contó no puede revisarlo. **Intacto**: vale lo contado. **Roto**: lo contado se borra y el anaquel vuelve a la
   cola para contarse otra vez.
5. **El acta no se firma** mientras quede un sello sin revisar.

### Cómo cambia el trabajo de cada quien

| Quién | Hoy | Con preconteo |
|---|---|---|
| **Capitán, día anterior** | — | Abre el folio en preconteo y reserva la bodega a 2 o 3 personas. Antes de que se selle, pide que se surta el piso desde la bodega |
| **Contadores de bodega, día anterior** | — | Cuentan la bodega y sellan cada anaquel al cerrarlo (cinta o etiqueta, sin cantidad) |
| **Almacén y recibo, entre el preconteo y el corte** | Reciben a la bodega | ⛔ **Nada entra ni sale de la bodega sellada.** Lo que llegue va a la ubicación «Recibido después» (PB.1). Lo que el piso necesite se surte **antes** de sellar |
| **Capitán, día del inventario** | Abre el folio | **Corta**: así arranca el día |
| **Supervisores o recontadores, día del inventario** | — | Revisan los sellos, uno por uno: intacto o roto. En La Piedad serían hasta 28 anaqueles |
| **Contadores del día** | Cuentan todo | Cuentan el piso. La bodega sólo se toca si un sello estaba roto |

### Lo que la prueba encontró y hay que decidir

- ⚠️ **La muestra de quien preconteó se hace el día del inventario, no antes de sellar** (D-PB5 recomendaba antes).
  Para muestrear hay que abrir anaqueles sellados. Opciones: (a) revisar todos los sellos **antes** de soltar la
  muestra, o (b) hacer la muestra el día anterior (es más código: el motor hoy no reparte sin corte). Recomendación: (a).
- ⚠️ **Un recuento dirigido sobre un producto de bodega también abre el sello.** Es normal: el sello sólo protege
  hasta que alguien lo revisa.
- ⚠️ **Quien preconteó ya terminó su trabajo cuando empieza el día** (D-PB7). Si un sello sale roto, su anaquel sigue
  reservado a la bodega y nadie del día la tiene: **la cola lo deja sin dueño**. El capitán tiene que reservar la
  bodega a alguien del día, o usar «Quitar reserva». La pantalla todavía no lo avisa.
- ✅ **Anaqueles mixtos (piso y bodega en el mismo anaquel): en La Piedad no hay.** Medido en prod, sólo lectura: 91
  anaqueles, 28 de bodega pura (pasillos BA a BF) y ninguno mixto. Si otra tienda los tiene, esos se cuentan el día.
- ✅ **La foto del corte es rápida.** El libro de La Piedad se lee en una fracción de segundo.

### Lo que falta para usarlo

1. ~~La pantalla~~ **hecha** (`3c1355fff`): casilla «Contar la bodega un día antes» en «Abrir folio», «Cortar y empezar el inventario» y «Sellos por revisar» en el panel 13+13. Sin validación visual.
2. **PB.1 en la tienda**: la ubicación «Recibido después» y la etiqueta de cada anaquel de bodega.
3. **La prueba contra prod.** Edgar la autorizó (en una transacción que se revierte), pero el usuario de base de datos
   de esta laptop es **de sólo lectura por diseño** y no puede escribir en ninguna tabla. Correrla pide la credencial
   de `md`. Es decisión de Edgar: no se cambia una credencial por cuenta propia.
4. **Empujar, aplicar la migración en prod y soltar.** Nada de esto el 8.

## 11. Plan de mejoras: la bodega a la par y los equipos por pasillo (2026-12-19)

> Pedido de Edgar, 2026-12-19: *«la precaptura puede funcionar a la par que la captura siempre y cuando se autorice
> que inicie el conteo, y [cuando] terminen la pre-captura en bodega se dividen. […] que tengas preparado lo de
> equipos por pasillo para que no se vayan todos a un solo pasillo.»* Y enseguida: *«no hagas nada aún, sólo
> documéntalo para hacer un plan de mejoras.»* Esta sección es ese plan: **no hay código nuevo**.

### Qué hace hoy el sistema (leído en el código el 2026-12-19, sin correrlo)

⚠️ Nivel C: se leyó `inventory-rack-queue.service.ts` (`takeNext`) y `preconteo.it.spec.ts`. La corrida contra la base
local se interrumpió a pedido de Edgar, así que nada de esto quedó ejercido hoy.

| Lo que pide Edgar | Hoy | Dónde |
|---|---|---|
| **La bodega a la par del conteo, una vez autorizado** | ✅ **Ya pasa sin preconteo.** Un 13+13 con la bodega reservada (sin «Contar la bodega un día antes») arranca con todos: quien tiene la reserva recibe primero la bodega, y nadie más la recibe. El resto cuenta el piso al mismo tiempo | `condicionDeReserva` y `primeroLoReservado` en `takeNext` |
| **Con preconteo, el corte es la autorización** | ✅ Al cortar empiezan todos. Un anaquel de bodega que quedó a medias sigue con quien lo tenía | `cortarPreconteo` (cuenta `anaqueles_a_medias`) |
| **Al terminar la bodega, se dividen por los pasillos** | ◐ **Sin preconteo, sí:** quien acaba su bodega sigue con el piso como cualquiera (§5). **Con preconteo, no:** quien termina la bodega el día anterior queda «terminado» para siempre (D-PB7) y el día del inventario no recibe anaqueles | `terminar13`; la prueba 5 de `preconteo.it.spec.ts` espera `terminado` |
| **Que no se vayan todos a un pasillo** | ◐ Existe desde el 2-dic (`[ICR.Z1.28]`, `b51e73d84`, después de Yurécuaro): la cola manda al pasillo (zona + pasillo) con **menos gente contando en ese momento**, y dentro, el orden del recorrido. **Ninguna prueba lo ejerce**, y sólo sirve si el croquis tiene pasillos | el `ORDER BY` de `takeNext` |
| **Equipos fijos por pasillo** | ⬜ Hay un reparto de equipos parejos por pasillo (`inventory-team.service.ts`, PA.3), pero **la cola no lo usa**: reparte por menos gente, no por equipo asignado | comentario de cabecera de `inventory-rack-queue.service.ts` |

### Lo que cambia el pedido

- **D-PB7 cambia de «no» a «sí»**: quien preconteó la bodega, al terminar, **se suma al conteo del día** cuando se
  autoriza el inicio (el corte). Hoy el modelo trata «terminó» como definitivo, y eso es lo que hay que cambiar.
- **Lo que pesa:** la muestra 13+13. Lo preconteado no lleva muestra (`[ICR.PB.6]`: su garantía es el sello), pero lo
  que esa persona cuente el día **sí** la necesita. Hay que decidir cómo se sortea la muestra de quien vuelve a contar.

### Las mejoras, en orden

| # | Mejora | Capa | Tamaño | Necesita |
|---|---|---|---|---|
| M1 | **Prueba contra base real del reparto por pasillo** (`[ICR.Z1.28]`): 3 pasillos y 6 personas → nadie se amontona; quien termina la bodega va al pasillo con menos gente; y la negativa (quitar el orden por pasillo la pone en rojo). Sólo prueba, sin cambiar la cola | C4 | S | — |
| M2 | **Quien preconteó se suma al día (D-PB7 = sí):** en el recuento de diferencias, quien acaba la bodega **espera el corte** en vez de terminar, y al hacerse el corte su teléfono recibe piso solo. El 13+13 anterior conserva D-PB7 = no | C1–C3 | M | ✅ Construido el 2026-12-24 (`[ICR.PB.7]`; Edgar: «agreguemos lo que faltan»). La prueba 5 de `preconteo.it.spec.ts` no cambió: es del 13+13 anterior |
| M3 | **Equipos por pasillo:** en «Quién cuenta», opcional: cada pasillo con sus contadores (`assigned_aisles`). La cola entrega primero el pasillo propio, luego los que no tienen equipo y al final los de otros. Es orden, no candado: nadie se queda parado | C0–C3 | M | ✅ Construido el 2026-12-24 (`[ICR.PB.8]`). No revive la Fase PA.3, que era un segundo repartidor y se retiró en `[ICR.T0]` |
| M4 | **El panel 13+13 dice cuánta gente hay en cada pasillo**, para que el capitán vea el reparto | C3 | S–M | **Hecho el 2026-12-24**: «Gente por pasillo» en el panel |
| M5 | **Los defectos de la pantalla de la pre-captura** (ver «Pre-captura de bodega, captura por captura», 2026-12-18): la casilla se ofrece con 0 anaqueles de bodega; interruptores aplastados; no hay pre-captura en folio de prueba; el aviso que tapa «Quién cuenta»; la caja vacía; el campo que corta su texto; «Sí, está roto» bajo la barra | C3 | M | **Hecho el 2026-12-24** (`[ICR.FL.M5]`), salvo la pre-captura en folio de prueba: la prueba de `preconteo` no se toca sin decisión de Edgar |
| M6 | **El croquis de cada sucursal con pasillos y niveles de bodega marcados.** Sin pasillos, M1–M4 no reparten nada; sin niveles de bodega, no hay qué precontar | Operación | — | Cada sucursal, antes de su inventario |
| M7 | **La bodega precapturada no se vuelve a abrir el día del inventario, salvo sello roto** (ver abajo) | C1–C2 | M | Decisión de Edgar |

### ⛔ La bodega precapturada sí se vuelve a tocar, y casi toda (medido el 2026-12-20)

Edgar, 2026-12-20: *«si se pre-captura la bodega, en teoría la misma ya no se debería tocar, ¿o sí?»*

En teoría no: se cuenta, se sella, y el día sólo se revisa el sello. **Pero el diseño de hoy la vuelve a abrir en tres
casos:**

1. **Sello roto.** Es correcto: el sello avisa que algo se movió.
2. **La muestra 13+13 de quien preconteó se hace el día del inventario**, porque el motor no sortea sin corte (§
   «Lo que la prueba encontró»). Para muestrear hay que abrir anaqueles sellados.
3. **El recuento dirigido y el tercer conteo cuentan todas las ubicaciones del producto** (§ fase 3), bodega incluida.

**Cuánto pesa el tercero, medido con La Piedad (`INV-2026-00027`, sólo lectura).** Esa sucursal no precapturó, así que
es lo que habría pasado con sus mismos recuentos:
- 418 de 2,122 productos (20 %) tenían algo en un nivel de bodega.
- De 699 recuentos dirigidos, 203 (29 %) eran de productos que también viven en bodega; del tercer conteo, 45 de 95.
- **51 de los 55 niveles de bodega con producto se habrían vuelto a abrir.** La precaptura casi no habría ahorrado nada.

⚠️ La clase «bodega» de cada nivel es la de hoy (`warehouse_bins.inventory_class`, sin fecha de cuándo se marcó), no
necesariamente la del 8-dic.

**Lo que propone M7:**
- **El recuento no abre un sello intacto:** recuenta las ubicaciones de venta y toma la de bodega del preconteo,
  porque el sello garantiza que no se movió. Si la diferencia no se explica sin la bodega, el capitán decide abrirla
  (una acción, no algo automático).
- **La muestra de quien preconteó se hace el día anterior, antes de sellar** (D-PB5 en su versión original). Es más
  código: el motor hoy no sortea sin corte.
- **Sin las dos, la precaptura no cumple su promesa.**

**Lo que no cambia y la operación tiene que cumplir** (§ regla 4): entre el preconteo y el corte nada entra ni sale de la
bodega sellada. El piso se surte **antes** de sellar, y lo que llegue va a «Recibido después».

### M8 · Registrar lo que sale de la bodega, en vez de prohibirlo (propuesta de Edgar, 2026-12-20)

Edgar, 2026-12-20: *«podemos pre-capturar entre ese día y ayer. Y algo que nos funcionaría en caducidades y hoy sería
registrar lo que sale de bodega.»*

Leído como: la precaptura se hace desde el día anterior hasta el mismo día, antes del corte. En vez de prohibir que algo
salga de la bodega precapturada, **se registra cada salida** (al surtir el piso), y la bodega al corte es la
**precaptura − las salidas registradas + lo recibido después**.

| | Hoy (sello) | Con el registro de salidas |
|---|---|---|
| Surtir el piso después de precapturar | Prohibido: rompe el sello y obliga a recontar | Permitido: se escanea el producto y la cantidad que sale |
| Ventana para precapturar | Un día; más días, más sellos rotos (D-PB4) | Puede ser más larga, porque lo que sale queda escrito |
| El sello | Es la garantía | Sigue como testigo: un sello roto sin salida registrada es la señal de alarma |
| Caducidades | — | Si la salida lee la caducidad del lote (ya se captura al recibir en el andén), dice qué caducidad pasó al piso y qué queda en bodega cerca de vencer |

**Lo que hay que saber antes de decidir:**
- **Cuánto sale de la bodega al piso en un día: NO MEDIDO.** Kepler no lo distingue (bodega y piso son el mismo
  almacén) y la Suite no lo registra hoy. De eso depende cuántas capturas de salida haría el almacenista.
- **Es un documento nuevo de la Suite, no un dato del ERP.** Lleva sus estados (ley 3), su permiso repartido (ley 8) y
  una pantalla de captura para el almacenista.
- **El riesgo:** una salida que nadie registra no se ve. Por eso el sello se queda: romperlo sin registrar es lo que se
  revisa.
- **Tamaño: grande.** Es después del 29 y necesita el «sí» de Edgar.

**Contestado por Edgar, 2026-12-20:** **siempre**; lo registra **el almacenista**; **con caducidad desde el inicio**.
Y acota: *«dejemos nuestro enfoque ahora únicamente en registrar las salidas de bodega, para llevar un control.»*
O sea: **primero sólo el registro.** Usarlo en el inventario (precaptura − salidas) y mover lotes de caducidad quedan
para después.

**El registro es un submódulo propio de Almacén, no una parte del inventario** (Edgar, 2026-12-20: *«no debe ser
únicamente del inventario, debe ser un sub-módulo, y nosotros considerarlo»*). Su ficha, lo construido y cómo se probó
viven en [**fase SDB · Salidas de bodega**](FASE_SDB_SALIDAS_DE_BODEGA.md). Aquí queda sólo cómo lo **considera** el
inventario, que es su rebanada `[SDB.2]`: la bodega al corte = precaptura − salidas registradas + lo recibido después,
con el sello como testigo. Se diseña junto con M7, después del 29.

### Para el 26 al 29, sin código (veda)

- Se usa la **reserva de bodega sin «Contar la bodega un día antes»** (opción C de la sesión del 2026-12-18): la bodega
  se cuenta el mismo día, a la par, y quien la termina sigue con el piso.
- El reparto por pasillo funciona sólo donde el croquis tenga pasillos (M6). Lo que hay que revisar en cada sucursal
  antes de su fecha: que el croquis tenga sus pasillos y sus niveles de bodega.

## Bitácora

| Fecha | Qué | Quién |
|---|---|---|
| 2026-12-07 | Propuesta escrita a pedido de Edgar, sobre el análisis del mismo día. Cambia el diseño previo: el sello ya no lleva la cantidad, y la muestra del preconteo se hace antes de sellar | Claude, pedido por Edgar |
| 2026-12-07 | Análisis de impacto (§3b), leído en el código: la foto y el corte del folio son el mismo instante (PB.3 cerrado); la bodega ya es un tipo de ubicación; la asignación «por pasillo» apunta a otro mapa. Edgar: «empecemos a generarlo». **Pieza A, backend, en local:** la columna de la reserva, la cola y la ayuda por niveles que la respetan, y la ruta para reservar. Probado contra base real: 6 de 6 con control y 5 mutaciones en rojo; las pruebas vecinas de la cola, la ayuda, los niveles y el 13+13, 55 de 55. Falta la pantalla | Claude, pedido por Edgar |
| 2026-12-07 | **Pieza A, pantalla, en local:** en «Quién cuenta», sólo para el inventario total, el campo «Bodega reservada para»; sus opciones son los contadores ya elegidos, se guarda después de ellos y cambiarlo también pregunta antes de descartar. Probado: 13 de 13 en las reglas de la pantalla; las 5 pruebas de la página que cargan el componente quedan NO MEDIDAS en esta máquina (le falta una dependencia; las corre el CI). Sin validación visual. Falta la reserva en el panel del supervisor con «Quitar reserva», y aplicar la migración antes de soltar la pantalla | Claude, pedido por Edgar |
| 2026-12-07 | **Pieza A, panel del supervisor, en local:** en el panel 13+13, «Personas» dice quién cuenta la bodega, y «Quitar reserva» la suelta para quien siga contando (sólo con la llave de asignar y el folio vivo; quien ya terminó no vuelve a recibir anaqueles, y el panel lo dice). Probado: 17 de 17 con 4 mutaciones en rojo; una de ellas quedó verde la primera vez y la prueba se apretó. Sin validación visual. Ese mismo día, a pedido de Edgar, se borró en prod la única ubicación de bodega de La Piedad Abastos (BA011, vacía y sin referencias): el 8 la bodega se cuenta de palabra (§7) | Claude, pedido por Edgar |
| 2026-12-07 | Empujado en `8e6ac6785` (pedido de Edgar) y migración `20261207103703` aplicada en prod: la columna y su restricción existen y ningún contador tiene reserva. La pantalla llega a prod cuando alguien suelte; no el 8. Sin reserva la cola no cambia | Claude, pedido por Edgar |
| 2026-12-07 | **PB.4, backend, en local** (`11f2807f6`, pedido de Edgar: «que ya se construya»): abrir en preconteo, cortar y revisar el sello; §10 con cómo cambia la operación. Probado contra base local: 5 de 5, y la negativa (sin la regla de la reserva) pone 4 en rojo. La corrida contra prod, autorizada por Edgar, quedó NO MEDIDA: el usuario de la laptop es de sólo lectura. Medido en prod: La Piedad, 28 de 91 anaqueles de bodega pura y ninguno mixto | Claude, pedido por Edgar |
| 2026-12-19 | §11, plan de mejoras a pedido de Edgar: la bodega a la par del conteo una vez autorizado, quien termina la bodega se suma a los pasillos (D-PB7 pasa a «sí»), y los equipos por pasillo. Leído en el código, sin correrlo y sin código nuevo | Claude, pedido por Edgar |
| 2026-12-24 | M2 y M3 de §11 construidos: quien termina la bodega se suma a los pasillos, y equipos por pasillo. Diez pruebas contra Postgres real, con un control por cada arreglo. Sin ensayo con gente. No reabrir la bodega sellada y restar las salidas de bodega siguen sin construir: les falta una definición de Edgar | Claude, pedido por Edgar |
| 2026-12-20 | M8: el registro de salidas se construyó y pasó a submódulo propio de Almacén, con su [fase SDB](FASE_SDB_SALIDAS_DE_BODEGA.md); el inventario lo considera en `[SDB.2]` | Claude, pedido por Edgar |
