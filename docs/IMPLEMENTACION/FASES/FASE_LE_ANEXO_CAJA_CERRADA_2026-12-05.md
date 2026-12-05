# LE · Anexo — la caja cerrada: nada entra sin anuncio, nada sale sin orden

> **Pedido de Edgar, 2026-12-05:** *«mejorá el sistema de Caja General considerando los patrones ya
> medidos, y proponé uno nuevo que cierre esas inseguridades»*. Al leer la primera versión pidió dos
> cosas más: **que explique cómo se va a trabajar** (§4) y **un análisis más acertado** — esta
> versión es la segunda, y cambia la tesis, no la redacción.
>
> ⭐⭐ **Y el mismo día agregó ocho pedidos más** —reposición por caja, `/finanzas/gastos`, clave
> para sacar de CAOS, caja chica, autosupervisión, nada de pagos por fuera, arqueos sorpresa que
> bloquean, y el rezago del ingreso—: están en **§15**, cada uno con lo que ya existe en el código,
> lo que ya está medido y lo que de verdad es nuevo. **Seis de los ocho caben en las seis puertas
> de §5; dos sólo esperan que alguien decida.**
>
> **Los patrones vienen de** [`AUDITORIA_CAJA_LENTE_BANCARIA`](../../AUDITORIA_CAJA_LENTE_BANCARIA_2026-12-04.md)
> (04-dic): robo hormiga, ingreso no declarado, salidas de bóveda sin reportar, una persona sin
> supervisor. **Este anexo es el frente de SEGURIDAD de LE**; el de operación es
> [`FASE_LE_PLAN_V3`](FASE_LE_PLAN_V3_EL_MOTOR_SE_SUPERVISA_SOLO_2026-12-04.md).
>
> **Nivel de evidencia: B (base de datos) + C (fuente) + registros de producción.** Todo lo numérico
> sale de consultas de **sólo lectura** contra `pg-prod` (`system_identifier 7688376744939610156`) y
> de `kubectl logs` del 2026-12-05. ⛔ **Sin nombres de personas: el repositorio es público.**

```
EL HALLAZGO QUE ORDENA TODO (medido el 2026-12-05):

  El único control que verifica el ingreso de Caja General está APAGADO desde el 24 de noviembre.
  Lo apagó un cobro con la fecha mal tecleada en una camioneta.
  El sistema lo grita una vez por minuto desde entonces, y el grito no tiene destinatario.
  Mientras tanto pasaron por la caja 3,082,500.84 pesos de ingreso sin un solo testigo.

MÉTRICA
  (a) corridas del control que terminan bien   HOY 0 de 89 (89 minutos de vida del proceso) META 100 %
  (b) cobros esperando a ser verificados       HOY 166, por $1,787,149.11, desde el 24-nov    META 0
  (c) cobros que lo tienen trabado             HOY 3, por $61,329.10, con fecha 21 y 30-dic   META 0, y que no vuelva a trabar
  (d) alarmas del motor con destinatario       HOY 0 (25 hallazgos + el latido en rojo)       META 100 %
  (e) salidas de efectivo con orden previa     HOY 0 de 195 retiros de bóveda                 META 100 %
  (f) conteos de la bóveda                     HOY 0 en toda la historia; $0.00 en los 24 arqueos META 1 por cambio de saldo
  (g) cuentas con llave para mover la caja     HOY 12                                         META la mínima, y con vigencia

CAPA TOPE: C2 (el motor). ÁREA: Finanzas.
DUEÑO:     ⛔ sin asignar — del PM (D48, se agrupa con D41)
ESTADO:    ⬜ propuesto. De las 11 piezas de §9, CERO existen.
```

> **Unidad de todas las cifras de dinero: efectivo movido, impuestos incluidos.** Es dinero que entró
> o salió de una caja, nunca una base gravable.

---

## 1. La cadena causal, eslabón por eslabón

⛔ **Esto no es una lista de controles que faltan. Es el relato de un control que existe, funciona, y
está en el piso.** Cada eslabón está medido hoy.

| # | Eslabón | Medido el 2026-12-05 |
|---|---|---|
| 1 | Alguien cobró en una ruta de Morelia y **tecleó mal la fecha** | 3 cobros con fecha **21 y 30 de diciembre** — entre 16 y 25 días en el futuro — por **$61,329.10** |
| 2 | Ese dato llega al libro por `analytics.route_collections`, el empuje de las camionetas | las 3 filas entraron **hoy**, entre las 7:45 y las 8:42 |
| 3 | El libro tiene una regla que **prohíbe asentar dinero con fecha futura** | `cashbook_fecha_futura`. **Es un control correcto**: fechar hacia adelante es la forma clásica de esconder un faltante |
| 4 | El carril procesa **todos** los cobros pendientes **en una sola transacción** | `correrKepler()`, `libs/finance/src/lib/cashbook/cashbook-caos.carril.ts:205` |
| 5 | Y sólo sabe apartar **un** tipo de rechazo: «Kepler cambió un cobro ya asentado» | cualquier otro error hace `throw`: **tira la transacción entera**, línea 229 |
| 6 | Resultado: **una fila mala detiene a todas las buenas** | **0 asentados en 89 corridas**, una por minuto, desde que el proceso arrancó |
| 7 | Y como el carril **relee todo desde el principio cada minuto**, el veneno vuelve a envenenar | no es un retraso que se recupera solo: es un **bloqueo permanente** |
| 8 | El sistema **sí avisa**: deja su latido en rojo | `analytics.cron_runs`, `libro_kepler`, `status = error`, `cashbook_fecha_futura`, actualizado **hace segundos** |
| 9 | Y lo escribe en el registro del proceso, una vez por minuto | **89 líneas de error en 89 minutos**; ≈**17,000** desde el 24-nov si el ritmo se sostuvo |
| 10 | **Nadie lo lee** | 0 destinatarios. El latido además **sólo guarda el último estado**: no se puede saber desde cuándo falla ni por qué falló antes |
| 11 | Mientras tanto, la caja siguió operando | **166 cobros por $1,787,149.11** esperan verificación desde el 24-nov |
| 12 | Y el libro de caja registró ingresos que nada confirma | **123 movimientos por $3,082,500.84** del 24-nov al 4-dic |

⚠️ **Lo que NO está medido:** el pod del proceso tiene **89 minutos de vida**, así que los registros
anteriores se perdieron. **La causa del 24-nov al 4-dic no está determinada**; lo que sí está medido
es que en ese periodo **no se asentó un solo cobro** y que hoy falla el **100 %** de las veces.

---

## 2. Por qué pasó — y por qué volvería a pasar

⭐⭐ **La enfermedad no es que falten controles. Es qué hace este sistema cuando un control dice que
no.**

Hoy, un control que rechaza una pieza **detiene la línea entera**. No aparta la pieza mala: se apaga
con ella. Y como quien mira la línea es el mismo que la opera, nadie nota que se detuvo.

La prueba de que esto es un defecto y no una fatalidad está **en el mismo archivo**: el carril
hermano, el de la máquina de contar, hace exactamente lo contrario.

| | Carril de la máquina (`correr`) | Carril de la cobranza (`correrKepler`) |
|---|---|---|
| Aísla cada pieza | **sí**, `SAVEPOINT` por movimiento | sí, pero sólo lo usa para un caso |
| Lo que no sabe clasificar | **va a la cola y el carril sigue** | **tira todo** |
| Lo que dejaría la bóveda en negativo | va a la cola y **se detiene a propósito** (falta algo anterior) | — |
| Estado hoy | **al día**, hasta el movimiento #2091 | **error**, 89 de 89 |

⭐ **Dos carriles, el mismo archivo, la misma semana, y resultados opuestos.** Uno trata el dato raro
como información; el otro, como catástrofe. **La seguridad de la caja no se decide en la regla: se
decide en qué pasa con lo que la regla rechaza.**

De ahí salen las tres leyes del sistema nuevo:

1. **Un control que dice «no» aparta la pieza, nunca detiene la línea.** Lo rechazado va a una cola
   con su motivo y su monto, y el resto sigue.
2. **Toda alarma nace con destinatario.** Una alarma sin alguien que la cierre no es un control: es
   ruido con buena intención. Hoy hay 25 hallazgos y un latido en rojo, los 26 sin dueño.
3. **El control se vigila a sí mismo.** Si el control del ingreso no corre bien, **eso** es el
   hallazgo de mayor prioridad del día — más que cualquier diferencia que pudiera encontrar.

---

## 3. Las tres cosas que corrige de mi análisis de ayer

⛔ **Las escribo porque ayer afirmé las tres con tono de medición, y las tres estaban mal.**

| Ayer dije | Hoy medí | Por qué importa |
|---|---|---|
| «No hay ningún cruce contra un testigo externo» | **Lo hay y funciona**: 350 asientos de cobranza, y los depósitos de la máquina enlazados al libro — de los que traen fecha, **ninguno posterior al 5-nov quedó suelto** | Cambia el trabajo: no hay que construir el testigo, **hay que levantarlo del piso** |
| «El testigo no tiene latido» | **Tiene latido, cada minuto, y está en rojo** | El problema no es ciego: es **sordo**. Se arregla con un destinatario, no con un medidor nuevo |
| «La cobertura del testigo es 47 %» | **Ese número compara dos universos distintos** y no debí publicarlo: el testigo cubre cobranza de ruta y la caja registra además plaza, vecinal y cobros sin ruta (**107 movimientos, $2,820,559.47 en noviembre**) | Un número que mezcla no se arregla con una nota al pie: **se retira**. La cobertura real se mide cuando el carril vuelva a correr |

⭐ **Y un dato que sobrevive a las tres correcciones, porque es el que prueba que el cruce sirve:**
el **16 de noviembre**, con el carril sano, la cobranza de ruta y el ingreso de la caja dieron
**$214,681.57 contra $214,681.57 — diferencia cero**. Ese día es el control obligatorio de cualquier
conciliación que se construya: si un instrumento nuevo no reproduce ese cero, el instrumento está
mal.

---

## 4. La nueva forma de trabajar — el día, antes y después

⛔ **Esta sección es la que decide si el sistema sirve.** Lo anterior es el diagnóstico; esto
describe **qué hace una persona el lunes a las ocho de la mañana**. Si acá aparece trabajo nuevo, el
diseño está mal.

### 4.1 Cómo se trabaja HOY (medido el 2026-12-05, últimos 14 días)

| Qué pasa en el día | Cuánto |
|---|---|
| Pagos a proveedor capturados | **19 al día** — y **los 266 son del mismo tipo**: pago a proveedor |
| Ingresos capturados | **11 al día** |
| Personas que capturan | **4** |
| Cortes cerrados | **12 en 14 días** — casi uno diario |
| Arqueos | **12 en 14 días**, todos del mismo tipo y de la misma persona |
| Quién revisa algo de esto | **nadie** |

⭐ **Dos cosas que esta foto regala al diseño nuevo:**

1. **La salida de caja es un solo flujo**: pago a proveedor, sin excepción. O sea que la «orden
   previa» de la Puerta 3 **no es un trámite nuevo** — es amarrar la caja al pago que **ya se
   autorizó en otra pantalla**.
2. **El 69.9 % de los ingresos de cobro ya trae su ruta declarada** (249 de 356 en noviembre). Ésos
   son exactamente los que el testigo puede anunciar: **de cada diez capturas, siete se vuelven un
   clic de confirmación**.

### 4.2 El día, hora por hora

| Momento | Hoy | Con la caja cerrada |
|---|---|---|
| **Abrir** | no se abre nada; se empieza a teclear | la caja abre sola con el saldo de ayer. **Sólo los días que el motor sortea** pide contar el cajón antes de operar |
| **Llega el dinero de una ruta** | se teclea el movimiento completo: monto, ruta, documento, glosa | **ya está en la lista** de lo anunciado. Se marca **lo que llegó** y se teclea sólo la diferencia, si la hay |
| **Llega dinero que nadie anunció** | se teclea igual que todo lo demás, y nadie lo distingue | **se registra igual** — la caja nunca se detiene — pero queda como **sobrante**, con su edad a la vista |
| **Falta dinero que sí se anunció** | no se ve: lo que no se teclea no existe | aparece solo al cierre, **con ruta, monto y día** |
| **Pagar a un proveedor** | se teclea el gasto y se declara el documento en texto | se **consume la orden** que el pago ya autorizó: beneficiario y tope vienen puestos. Sin orden viva, no postea |
| **Sacar efectivo de la bóveda** | se saca y se registra; **195 veces, ninguna con orden** | con orden, y el conteo se exige cuando el saldo cambió |
| **Cerrar el día** | se cierra el corte a mano, se miran tres indicadores y se cierra igual | **lo cierra el motor**, con veredicto: *probado* o *no probado, por esto* |
| **Arqueo** | casi diario, y **quien cuenta sabe cuándo va a contar** | **menos veces**, sin aviso, y comparando **piezas contra piezas** |
| **Revisar** | nadie revisa nada | **nadie revisa nada tampoco**: sólo se contesta lo que el motor no pudo probar |

### 4.3 Qué deja de hacer la gente, y qué empieza a hacer

**Deja de hacer:**

- **Teclear siete de cada diez ingresos.** Pasan a ser una confirmación.
- **Declarar el documento de respaldo a mano.** Viene con el anuncio.
- **Cerrar el corte.** Lo cierra el motor.
- **Arquear por rutina.** Se cuenta cuando el motor lo manda, que es cuando el conteo prueba algo.
- **Mirar tres indicadores de cierre que no obligan a nada.**

**Empieza a hacer — y es todo lo nuevo que hay:**

- **Marcar lo que llegó** contra la lista de lo anunciado. Es el trabajo de la mañana.
- **Contestar un hallazgo** cuando el motor no pudo probar algo: escribir la causa. No es un reporte;
  es una frase.
- **Contar el cajón o la bóveda** el día que el motor lo pide, antes de operar.

⭐ **El saldo es negativo en trabajo humano**, y a propósito: el pedido de Edgar del 2026-12-04 fue
*«la menor cantidad de interacción humana»*. La seguridad de este anexo **no se paga con más
vigilancia**: se paga con que el dato entre amarrado desde el principio.

### 4.4 Qué pasa cuando algo no cuadra — el guion exacto

El motor **no dice «revisá esto»**. Dice tres cosas y nada más: **qué**, **de cuánto** y **qué
falta**.

| Lo que el motor encontró | Lo que la persona ve | Lo que tiene que hacer |
|---|---|---|
| Se anunció un cobro de una ruta y no llegó | *«Ruta 23, 18-nov: anunciado $20,672.00, no recibido»* | marcarlo como recibido si llegó, o escribir por qué no |
| Llegó dinero que nadie anunció | *«Sobrante $15,400.00, 3 días»* | ligarlo a su origen, o declarar que no lo tiene |
| Un testigo lleva días callado | *«La cobranza de Kepler no habla desde hace 12 días»* | **no es de la caja**: va a quien mantiene el alimentador |
| El conteo no dio | *«Faltan $340.00 en monedas de $10»* | recontar una vez, con motivo; el primer conteo **no se borra** |

⛔ **Ninguna de esas cuatro frases es un tablero.** Aparecen donde la persona ya está trabajando, y
desaparecen cuando se contestan.

### 4.5 Qué cambia para los demás

| Quién | Qué cambia |
|---|---|
| **Quien cobra en ruta o en sucursal** | **nada**. Sigue cobrando y registrando en el ERP como hoy. Su registro **es** el anuncio |
| **Quien autoriza un pago a proveedor** | **nada**. Su autorización **es** la orden que la caja consume |
| **Finanzas / Dirección** | deja de no tener nada que mirar: **recibe hallazgos con dueño**, no un reporte diario |
| **Quien mantiene los alimentadores** | empieza a enterarse de que uno se cayó **el mismo día**, no doce después |

---

## 5. El sistema nuevo — seis puertas, cada una contra un patrón medido

### Puerta 1 · Nada entra sin anuncio previo

Hoy capturar un ingreso es **crear** un hecho. Propuesto: es **confirmar un anuncio** que ya emitió
alguien que la caja no controla — la cobranza de la ruta, el conteo de la máquina, el corte de la
sucursal, el estado de cuenta.

- Anunciado y no llegado → **faltante con nombre**: ruta, monto, día.
- Llegado sin anuncio → **se registra igual** (la caja nunca se detiene) pero entra como **sobrante**,
  con su edad a la vista.
- Anunciado y llegado → entra sin que nadie teclee un peso.

⭐ **Por qué mata el robo hormiga de ingreso:** hoy, el dinero que no se registra **no existe para
nadie**. Con el anuncio, no registrarlo **lo vuelve visible**.

*Cierra: §6.2 hueco 6 de la auditoría — «el ingreso no declarado es invisible por construcción».*

### Puerta 2 · Lo que un control rechaza se aparta; la línea nunca se detiene — y la alarma tiene dueño

Es la lección de hoy, y es la que vale más que todas las demás juntas.

- Todo carril aísla **cada pieza**: lo que no se puede asentar va a la cola con su motivo y su monto,
  **y el resto entra**.
- La cola **es** la bandeja de trabajo: tres cobros con la fecha mal puesta se corrigen en minutos
  cuando se ven; hoy están invisibles y tienen parado el control de toda la caja.
- **El control se vigila a sí mismo:** si el carril del ingreso no corrió bien, ése es el hallazgo
  del día, por encima de cualquier diferencia de dinero.
- Toda alarma —hallazgo o latido en rojo— **nace con destinatario**.

*Cierra: la cadena causal completa de §1.*

### Puerta 3 · Nada sale sin orden, y la orden se quema

ADR-112 ya lo dice. Medido: **0 órdenes emitidas y 195 retiros de bóveda sin ninguna**; la tabla de
retiros de custodia tiene **0 filas**.

Toda salida consume una **orden** con beneficiario, monto tope, vigencia y folio de un solo uso. Sin
orden viva, el asiento no postea. **No la firma un supervisor: la emite el hecho que la justifica.**
Y eso es barato, porque medido en catorce días **las 266 salidas de caja son del mismo tipo: pago a
proveedor**, que ya se autoriza en otra pantalla.

*Cierra: §6 de la auditoría — «salidas de CAOS sin reportar».*

### Puerta 4 · El efectivo se cuenta en piezas, y el esperado es el cajón

El arqueo ciego está bien hecho y se respeta. Falta:

1. **Que el esperado sea el efectivo del cajón y nada más.** Hoy arrastra **$5,671,988.15** de pagos
   que nunca salieron de esa caja, y por eso **6 cortes esperan efectivo negativo**, que es
   físicamente imposible. Con ese ruido, un faltante real no se distingue del ruido.
2. **Contar la bóveda**: 0 conteos en toda la historia, **$0.00 en los 24 arqueos**.
3. **Comparar piezas contra piezas**: un faltante de morralla se esconde en un importe que cuadra.

*Cierra: §6.2 huecos 4 y 5 — robo hormiga.*

### Puerta 5 · La llave es nominal y vence

**12 cuentas pueden mover la caja hoy** (8 superadmin, 3 finanzas, 1 tesorería) aunque **una sola
persona la opera**: hace los 24 arqueos, todos del mismo tipo. El motor **ya detecta** cada entrega
de llave —25 hallazgos entre el 27-oct y el 1-dic— y **ninguno tiene dueño ni se leyó**.

*Cierra: lo que nadie había contado — la llave está repartida doce veces.*

### Puerta 6 · Cada acto dice quién

`actor` es **NULL en las 1,559 filas** de la bitácora, y **5 cambios entraron como `postgres`**,
saltando la aplicación. Sin supervisor, la huella **es** el control.

*Cierra: §2.3 de la auditoría.*

---

## 6. Falla medida → pieza que la impide → estado hoy en `main`

⛔ **Tabla obligatoria.** La derecha dice qué existe hoy en el código, no qué se piensa hacer.

| # | Falla medida | Pieza que la impide | Estado hoy |
|---|---|---|---|
| G1 | **El carril del ingreso falla 89 de 89 corridas**; 3 cobros mal fechados detienen a 166 buenos | aislar cada pieza y encolar lo rechazado — **ya está hecho en el carril hermano** | ⬜ `LE.B.1` ⚡ **urgente** |
| G2 | **26 alarmas sin destinatario**: 25 hallazgos + el latido en rojo | dueño derivado del tipo; el latido es un hallazgo más | ⬜ `LE.B.2` |
| G3 | **El latido sólo guarda el último estado**: no se sabe desde cuándo falla | historia del latido, o el hallazgo que la conserva | ⬜ `LE.B.3` |
| G4 | **166 cobros ($1,787,149.11) sin verificar** desde el 24-nov | consecuencia de G1; se mide al destrabarlo | se remide |
| G5 | El ingreso de la caja no se confirma contra el anuncio | la confirmación + cuenta de sobrantes | ⬜ `LE.B.4` |
| G6 | **0 órdenes** y 195 retiros de bóveda sin ella | `issue_order` / `sign_order` / `consume_order` | **construidas en la base, 0 usos** → ⬜ `LE.B.5` |
| G7 | **0 conteos de bóveda**; $0.00 en los 24 arqueos | `register_count` sobre `BOVEDA_CAOS` | **construida, 0 usos** → ⬜ `LE.B.6` |
| G8 | El esperado del arqueo trae $5,671,988.15 que no salieron del cajón | cuentas físicas separadas de las de contrapartida | **construido** en el libro nuevo; **el arqueo viejo no lo usa** → ⬜ `LE.B.7` |
| G9 | **12 cuentas con llave**, 25 entregas sin dueño | vigencia de la llave; el detector **ya existe y funciona** | ⬜ `LE.B.8` |
| G10 | `actor` NULL en 1,559 filas; 5 escrituras como `postgres` | `created_by_employee` y `actor_kind` | **construido** en el nuevo; **vivo** en el viejo → ⬜ `LE.B.9` |
| G11 | **211 depósitos de la máquina ($9,472,680.00) sin fecha de jornada** | jornada obligatoria al postear (I14) | **construido** en el nuevo; el enlace viejo no la exige → ⬜ `LE.B.10` |
| G12 | Lo anterior al 21-oct no es auditable (225 movimientos, $3,108,326.25) | **ninguna**: es un horizonte | **se declara**, no se arregla |

⭐ **Lo que la tabla dice de un vistazo:** **cuatro piezas ya están construidas y sin usar**, una no
tiene arreglo posible, y **la más urgente —G1— es copiar veinte líneas del carril de al lado**.

---

## 7. Qué AGRAVA este sistema, dicho antes de construirlo

| # | Lo que empeora | Cómo se contiene |
|---|---|---|
| 1 | **Encolar en vez de detener puede volver la cola un basurero**: lo rechazado deja de doler | la cola **tiene edad y monto**, y una cola vieja es parte del veredicto del día |
| 2 | Exigir anuncio puede frenar la caja cuando el testigo esté caído — y **acabamos de medir que se cae** | regla dura: lo que no tiene anuncio **entra igual**, como sobrante |
| 3 | La cuenta de sobrantes puede volverse **el nuevo Suspenso** ($5,453,170.00 es lo que pasa cuando una cuenta de paso no se vacía) | el sobrante tiene edad visible y pesa en el veredicto |
| 4 | **Más alarmas sin dueño.** Hoy hay 26 sin leer | ⛔ `LE.B.2` va **primero**. Sin destinatario no se construye nada más |
| 5 | Un faltante con nombre de ruta **señala a una persona** sin prueba de nada | el hallazgo dice monto, ruta y día, **nunca una conclusión** |
| 6 | Esto mide la caja de Oficinas; si LE cubre **las 9 sucursales**, todo se multiplica por 9 | se decide **antes** de construir, no después |

---

## 8. El orden de construcción

| # | Tramo | Sale cuando |
|---|---|---|
| **0** | ⚡ **Destrabar el carril del ingreso** (`LE.B.1`) | las 3 filas se apartan, los 166 cobros entran, el latido se pone verde |
| **1** | **Toda alarma con dueño** (`LE.B.2`, `LE.B.3`) | 0 alarmas sin destinatario, y el latido en rojo es una de ellas |
| **2** | **El ingreso se confirma** (`LE.B.4`) | lo no anunciado entra como sobrante y se ve su edad |
| **3** | **Nada sale sin orden** (`LE.B.5`) | 0 salidas sin orden viva |
| **4** | **El conteo que acusa** (`LE.B.6`, `LE.B.7`) | el esperado es el cajón, la bóveda se cuenta, las piezas se comparan |
| **5** | **La llave vence y el acto dice quién** (`LE.B.8`, `LE.B.9`, `LE.B.10`) | 0 actos sin actor |

⭐ **El tramo 0 no es una fase: es un arreglo de hoy.** Mientras no entre, todo lo demás se construye
sobre un control apagado.

---

## 9. Los items

### C0 · Dato

| Item | Qué entrega | Cómo se verifica |
|---|---|---|
| `LE.B.1` ⚡ | **El carril del ingreso aísla cada cobro**: lo que una regla rechaza va a la cola con su motivo, y los demás entran | el latido pasa a `ok` y los 166 cobros quedan asentados. **Prueba negativa:** meter un cobro con fecha futura en la prueba y verificar que **va a la cola** y que los otros **sí entran** |
| `LE.B.3` | **El latido conserva su historia**: desde cuándo falla y con qué motivo | se puede responder «lleva N días fallando» sin mirar los registros del pod |
| `LE.B.10` | **Ningún depósito de la máquina se enlaza sin jornada** | los 211 sin fecha quedan declarados; uno nuevo sin fecha se rechaza |

### C1 · Dominio

| Item | Qué entrega | Cómo se verifica |
|---|---|---|
| `LE.B.4` | **Confirmar un anuncio** reemplaza a «crear un ingreso»; lo no anunciado entra como **sobrante** con su edad | prueba negativa: registrar sin anuncio y verificar que **entra** y nace sobrante, no que se rechaza |
| `LE.B.7` | **El esperado del arqueo es el efectivo del cajón** | ningún corte espera efectivo negativo; antes/después sobre los 6 que hoy sí |

### C2 · API y base

| Item | Qué entrega | Cómo se verifica |
|---|---|---|
| `LE.B.2` | **Toda alarma nace con dueño**, y el carril en rojo es una alarma más | 0 alarmas sin destinatario; los 25 hallazgos repartidos. Prueba contra base real |
| `LE.B.5` | **Ninguna salida postea sin orden viva**: folio de un solo uso, monto tope, vigencia | prueba negativa: consumir dos veces la misma orden, y una vencida — las dos rechazadas |
| `LE.B.6` | **La bóveda se cuenta cuando su saldo cambió**, en piezas | prueba negativa: cerrar con el saldo movido y sin contar → se niega |
| `LE.B.8` | **La llave de caja vence**; entregarla es un evento con dueño | prueba contra base real; la matriz de accesos se regenera |
| `LE.B.9` | **Todo acto lleva actor**; la escritura como `postgres` queda como excepción con nombre | 0 asientos nuevos con actor nulo |

### C3 · UI — lo mínimo

| Item | Qué entrega |
|---|---|
| `LE.B.11` | el ingreso **se confirma**, no se teclea; y el sobrante y el faltante del día se ven **con su edad**, donde ya se trabaja |

⛔ **Ninguna pantalla nueva de supervisión, ningún tablero, ninguna bandeja diaria.**

---

## 10. Cuánto sube la seguridad — qué habría que romper para sacar dinero

| Maniobra | Hoy | Con la caja cerrada |
|---|---|---|
| **No registrar un cobro que llegó** | nada lo ve, y desde hace 12 días **ni siquiera el control que debía verlo** | el anuncio queda sin confirmar y aparece con ruta, monto y día |
| **Registrar de menos** | el arqueo lo vería, pero su esperado trae $5.67 M de ruido | el esperado es el cajón: la diferencia **sí acusa** |
| **Sacar efectivo de la bóveda** | 195 retiros, 0 órdenes, 0 conteos | sin orden no postea; el conteo se exige al cambiar el saldo |
| **Robo hormiga en morralla** | el importe puede cuadrar | piezas contra piezas |
| **Borrar o editar el rastro** | ya es imposible: 0 montos cambiados, 0 borrados, folios íntegros | igual, y **con actor** |
| **Esperar a que el control esté apagado** | **funciona hoy, y es gratis**: basta una fila mal fechada | el control apagado **es el hallazgo de mayor prioridad del día** |
| **Darse la llave a sí mismo** | el motor lo detecta y nadie lo lee | la llave vence y la entrega tiene dueño |

⭐⭐ **Lo que cambia de fondo:** hoy, para sacar dinero basta con **no escribirlo**, y para apagar el
control que lo notaría basta con **teclear mal una fecha**. Con esto haría falta falsificar un
testigo que vive fuera de la caja — y eso deja huella en un sistema ajeno.

---

## 11. Lo que necesita firma del PM

> Se agrupan con **D41–D47** del plan v3: mismo frente, misma firma.

| # | Decisión | Recomendación, y por qué |
|---|---|---|
| **D48** | ⚡ **¿Destrabo el carril del ingreso hoy?** | **Sí, y es lo único que pediría hacer ya.** Son veinte líneas copiadas del carril de al lado, con su prueba negativa. Mientras no entre, la caja opera sin el control que verifica el ingreso |
| **D49** | **Qué hacemos con los 3 cobros mal fechados** | **Corregir la fecha en el origen**, no en el libro. Son cobros reales con un error de captura en la calle; tocarlos en la Suite rompería el único testigo |
| **D50** | **Quién recibe las alarmas** | Hace falta **un nombre**, aunque sea el tuyo. 26 alarmas, 0 destinatarios |
| **D51** | **Cuántas de las 12 cuentas con llave se quedan, y por cuánto tiempo** | **Reducirlas y ponerles vigencia.** Es gente y es dinero: lo decidís vos |
| **D52** | **¿Se arregla el esperado del arqueo viejo o se espera al libro nuevo?** | **Arreglarlo ahora**, y contradice a D45 («lo mínimo en el libro viejo») a propósito: sin eso, el arqueo que se usa todos los días **no puede acusar nada** |

---

## 12. Lo que este sistema NO resuelve

- **El cobro que nunca se captura en su origen.** Si no se registra en la ruta, no hay anuncio que
  falte. El frente real de ese riesgo **es la ruta, no la caja**.
- **La complicidad entre quien cobra y quien recibe.** Dos personas de acuerdo pueden emitir un
  anuncio falso y confirmarlo. Contra eso sólo sirven el conteo físico y el estado de cuenta.
- **La causa del silencio del 24-nov al 4-dic**: el pod se reinició y sus registros se perdieron.
  **NO MEDIDO.**
- **Lo anterior al 21-oct** (225 movimientos, $3,108,326.25) y los **211 depósitos sin fecha**
  ($9,472,680.00): no se pueden ubicar. **NO MEDIDO.**
- **Nada de esto está probado.** De las 11 piezas, **cero existen**.
- **Nada se midió en la pantalla viva.** Tiempos, teclado y lo que ve quien opera: **NO MEDIDOS**.
- ⛔ **Nada de esto prueba que haya ocurrido un robo.** No hay un solo indicio. Lo que hay es un
  sistema que, si ocurriera, **hoy no lo vería** — y doce días con nombre y apellido en los que
  estuvo ciego.

---

## 13. Definición de Terminado

- [ ] 1. Métricas (a)–(g) **remedidas**, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla
- [ ] 4. Cada invariante nuevo **roto a propósito una vez**, rojo verificado y anotado
- [ ] 5. La Ley 3 del plan v3 («el silencio significa probado») **corregida por escrito**: el silencio
      sólo prueba mientras los controles corran, y eso se verifica
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + roadmap de `CLAUDE.md` al día
- [ ] 7. **En prod**, o escrito por qué no y qué falta

---

## 14. Bitácora

| Fecha | Qué pasó |
|---|---|
| 2026-12-05 (mañana) | Primera versión. Tesis: faltan controles. Edgar pidió **que explicara cómo se va a trabajar** y **un análisis más acertado** |
| 2026-12-05 (segunda) | Reescrito tras leer el código del carril y los registros de producción. **La tesis cambió**: no faltan controles — **el control del ingreso existe, está encendido y lleva doce días en el piso**, tumbado por tres cobros con la fecha mal tecleada, gritando una vez por minuto sin destinatario. Se retiran tres afirmaciones de la versión anterior y de la auditoría del 04-dic (§3) |

---

*Medido y escrito el 2026-12-05 contra `pg-prod` en sólo lectura y los registros de producción,
`system_identifier` 7688376744939610156. Sin nombres de personas: el repositorio es público.*

---

## 15. Los ocho pedidos del 2026-12-05 — qué ya está medido y qué falta

> **Pedido literal de Edgar, el mismo día, después de leer §1–§14:**
>
> *«necesito que tambien exista un control con reposisionces, mi idea de que toda reposiion debe ir
> en la caja de cada sucursal. revisar la nueva froma de subir gastos "/finanzas/gastos". pedir
> clave de suite para sacar dinero de caos. llevar un control de caja chica. un sistema 100%
> autosupervisable. nada de pagos por fuera, arqueos sorpresa y bloquear la caja si no pasa. evitar
> el rezago de ingreso de dinero.»*

**Lo primero que hay que decir: seis de los ocho ya tienen trabajo hecho, y tres ya están
medidos en un anexo que espera firma.** No son ocho frentes nuevos. Lo que sigue dice, pedido por
pedido, **qué existe hoy en el código, qué está medido, y qué es de verdad nuevo** — porque abrir
ocho frentes cuando hay tres construidos a medias es la forma más cara de no cerrar ninguno.

| # | El pedido | Qué hay hoy | Qué es nuevo | Puerta |
|---|---|---|---|---|
| 1 | Reposición a la caja de SU sucursal | anexo medido, espera dueño | nada de diseño: falta **decidir** | P2 |
| 2 | Revisar `/finanzas/gastos` | pantalla viva, **sin permiso** | cerrar la puerta de captura | P5 |
| 3 | Clave de la Suite para sacar de CAOS | el mecanismo **existe y nadie lo usa** | encenderlo y hacerlo obligatorio | P3 |
| 4 | Caja chica | **no existe** como concepto | el concepto entero | P2 |
| 5 | 100 % autosupervisable | §5 entera lo propone | la cobertura: **nada sin testigo** | todas |
| 6 | Nada de pagos por fuera | anexo medido, espera dueño | el bloqueo, no sólo la bandeja | P5 |
| 7 | Arqueos sorpresa que bloquean | 24 arqueos, **ninguno sorpresa** | el sorteo y el bloqueo | P4 |
| 8 | Sin rezago en el ingreso | nada | el reloj y su consecuencia | P1 |

---

### 15.1 · Toda reposición va a la caja de SU sucursal

**Esto ya está medido y escrito**, en
[`FASE_LE_ANEXO_REPOSICION_POR_CAJA`](FASE_LE_ANEXO_REPOSICION_POR_CAJA_2026-12-04.md) del 4 de
diciembre, con el alcance que pedís: anexo de LE, por caja de sucursal, las 9. **Lo único que le
falta es dueño y fecha** (su D0). No hay que diseñarlo de nuevo: hay que decidirlo.

Lo que ese anexo midió, y que vale repetir porque es el tamaño del agujero:

- De **$16,049,631.54** en 1,612 salidas de efectivo, **el 0 % dice a qué caja de sucursal
  pertenece**. No es que esté mal atribuido: no hay dónde atribuirlo.
- El motor de reposición **excluye a Caja General por una constante escrita en el código**
  (`SUCURSALES_SIN_REPOSICION` en `caja-reposicion.engine.ts:50`), y Caja General es el **54.8 %**
  del dinero. O sea que el instrumento que debería vigilar la reposición tiene apagada, por diseño,
  la caja más grande.
- 10 de 39 hojas mezclan dos sucursales en la misma hoja.

**Y lo medido hoy, 5 de diciembre, agrega el dato que faltaba:** de las 40 hojas de gasto que
existen en toda la historia, por **$1,581,415.90**, hay **sólo dos zonas**: 23 hojas de Morelia
($1,352,961.96) y 17 de Canindo ($228,453.94). **Siete de las nueve sucursales no tienen una sola
hoja.** Las 40 están en estado «pagada».

⭐ **Eso cambia la lectura.** No estamos arreglando un reparto que funciona mal: estamos poniendo en
nueve sucursales un proceso que hoy existe en dos. Es más trabajo de operación que de código, y por
eso la decisión de dueño y fecha no es un trámite.

**La regla que pedís, dicha como la va a aplicar el motor:** *ninguna reposición se asienta sin la
caja que la recibe.* No hay reposición «de la empresa»: hay reposición de la caja 07, y queda en su
cuenta `CAJA_MXN:07`, y se cuadra contra el arqueo de esa caja. Una hoja que mezcla dos sucursales
deja de poder cerrarse: se parte.

---

### 15.2 · La nueva forma de subir gastos — `/finanzas/gastos`

Revisada hoy, código y datos.

**Lo que es:** la pantalla de **captura** (`[GX.17]`), con dos caminos — «Registrar o pedir», donde
la solicitud nace en la Suite y se escribe en Kepler al firmarse; y «Tengo un folio de Kepler»,
para el gasto que ya existe allá. Es la pantalla correcta y el diseño es el correcto: el gasto nace
en la Suite y baja al ERP, no al revés.

**Lo que encontré, y es lo que hay que mirar:**

⛔ **La pantalla no pide permiso.** En `app.routes.ts:978` la ruta lleva `canActivate: []` con el
comentario *«para este tendrán acceso todos»*. El backend acota por área, pero **entrar a capturar
un gasto no requiere nada**. Medido: **60 personas distintas** capturaron **2,745 gastos** en 60
días.

Eso por sí solo no es un defecto — que todos puedan *pedir* un gasto es razonable, y es lo que
decidiste. **El defecto está en lo que pasa después:**

| Medido, últimos 60 días | |
|---|---:|
| Gastos en efectivo dados por válidos | 1,119 · **$5,123,505.16** |
| Gastos en efectivo **sin firma de autorización** (`aprobado_at` vacío) | **458 de 1,152 (40 %)** · **$1,866,344.96** |
| Gastos en efectivo que **nunca se escribieron en Kepler** | **934 de 1,152 (81 %)** |

*(Todos los montos: con impuestos — es dinero pagado, no base gravable.)*

⭐ **Leído junto, el cuadro dice esto:** cualquiera entra, captura un gasto en efectivo, y **cuatro
de cada diez se dan por buenos sin que nadie los haya firmado**. Y ocho de cada diez no llegan al
ERP, así que tampoco hay un segundo libro donde se note.

Por comparación, el mismo período: transferencia 670 gastos por $8,435,259.63, tarjeta 639 por
$1,262,693.38, cheque 39 por $976,293.69. **El efectivo es el único medio donde el pago puede
ocurrir antes de que exista la firma**, porque los otros tres dejan rastro en un tercero (el banco,
la tarjeta, el cheque) y el efectivo no deja ninguno.

**El cambio que propongo no es tocar la captura: es separar capturar de pagar.** Capturar lo sigue
haciendo cualquiera (es un pedido). **Pagar en efectivo pasa a requerir una orden**, que es la
misma puerta P3 de §5. Un gasto sin `aprobado_at` simplemente no puede generar una salida de caja.

---

### 15.3 · Pedir clave de la Suite para sacar dinero de CAOS

⭐⭐ **Esto es lo más barato de los ocho, porque el mecanismo ya está construido y nadie lo
encendió.**

El libro ya tiene `cashbook.withdrawal_orders` y la función `consume_order`: una orden de retiro con
código, que se emite antes y se consume al sacar el dinero. Existe. **Medido: se han emitido CERO
órdenes en toda la historia.**

Lo que pasa sin órdenes:

| Medido | |
|---|---:|
| Retiros de bóveda (`retiro_caos`) | 195 · **$6,317,420.00** |
| De ésos, con orden previa | **0** |
| Asientos que cayeron en **Suspenso** por no traer orden | 221 · **$5,453,170.00** |

⭐ **Esos $5,453,170.00 en Suspenso no son un error contable: son la lista de las veces que salió
dinero de la bóveda sin decir para qué.** El libro hizo lo correcto —no inventó una explicación, la
dejó en una cuenta que grita— y nadie fue a mirarla. Es exactamente el patrón de §1: el sistema
avisa, el aviso no tiene destinatario.

**Lo que pedís es encender lo que existe**, con tres cambios:

1. **Sacar dinero de CAOS exige la clave de la Suite de quien lo saca** — no un código en papel,
   no una llave física: la identidad de la persona en el sistema, en el momento. El código de la
   orden se vuelve un segundo factor, no el único.
2. **La orden se emite ANTES y por alguien distinto de quien saca.** Una persona pide, otra firma,
   la primera retira. Es lo que §5 llama cuatro ojos, aplicado a la bóveda.
3. **Suspenso deja de poder crecer.** Hoy es el vertedero de lo inexplicado; pasa a ser una cuenta
   que el cierre de jornada **no deja cerrar** si tiene saldo. Lo que no se explica, no cierra.

⚠️ **Lo que hay que mirar antes:** hay **12 cuentas** con llave para mover la caja y **sólo 4 han
escrito alguna vez** en el libro (dos de finanzas, una de superadmin, una de tesorería). Siete
cuentas de superadmin están activas y nunca escribieron. **Una llave que nadie usa es una llave que
nadie va a extrañar si se la roban.** Eso es D50, que ya estaba pendiente.

---

### 15.4 · Control de caja chica

**Medido: la caja chica no existe en el sistema.** No hay tabla, no hay cuenta, no hay concepto.

Lo único que se le parece son dos columnas del corte (`fondo_inicial`, `fondo_origen`) y, sobre
todo, esto: **114 movimientos por $421,861.02 donde «caja chica» aparece únicamente como texto
libre escrito a mano en la glosa.**

⭐ Es decir: la caja chica **se opera todos los días y el sistema no sabe que existe**. Vive en
palabras tecleadas, que no se suman, no se cuadran y no se arquean. Cuatrocientos mil pesos
moviéndose en un concepto que, para el libro, es una cadena de caracteres.

**La pieza que falta es pequeña, y encaja sin inventar nada:** la caja chica es una cuenta más del
libro, `CAJA_CHICA:<sucursal>`, con las mismas tres propiedades que toda cuenta de §5 — tiene
**dueño** (una persona con nombre, no un área), tiene **testigo** (el conteo físico de ese cajón) y
tiene **techo** (un monto máximo, por encima del cual no se repone).

Y con eso se encadena sola con 15.1: **la reposición de la caja chica es una reposición como
cualquier otra, va a la caja de su sucursal, y no se repone lo que no se comprobó.** El fondo fijo
es el mecanismo contable más viejo que existe para esto y no hay que diseñarlo: hay que declararlo.

---

### 15.5 · Un sistema 100 % autosupervisable

**Esto es la tesis entera de §2 y §5, y el hallazgo de §1 es su mejor argumento.** No lo repito;
digo lo que el pedido agrega.

«Autosupervisable» tiene dos lecturas, y conviene no confundirlas:

- **La débil:** que el sistema detecte sus propios problemas. **Eso ya lo hace**, y es justamente lo
  que falló: el motor detectó, marcó el latido en rojo y gritó una vez por minuto durante 89
  minutos de vida de proceso, y además dejó 25 hallazgos. Nada de eso tenía destinatario.
- **La fuerte, que es la que hay que construir:** que **ninguna cuenta pueda existir sin un testigo
  independiente**, y que **toda alarma nazca con dueño y con plazo**.

⭐ **La diferencia práctica: un sistema de la lectura débil se puede apagar sin que nadie lo note.
Uno de la lectura fuerte, no — porque si se apaga, una cuenta se queda sin testigo y eso es
visible.**

**La medida de cobertura que propongo**, y que es la métrica de este pedido: *qué porcentaje del
dinero vive en cuentas con testigo independiente vivo.* Hoy las 26 cuentas del libro **declaran** su
testigo, que es más de lo que tenía el libro viejo. Pero declarar no es tener:

| El testigo de… | Estado hoy |
|---|---|
| `CAJA_MXN` (arqueo ciego) | 24 arqueos, ninguno ciego, ninguno sorpresa → 15.7 |
| `BOVEDA_CAOS` (conteo de la máquina) | **0 conteos en toda la historia** |
| `COBRANZA_KEPLER` (el carril de Kepler) | **caído desde el 24-nov**; arreglado hoy en `[LE.B.1]` |
| `SUSPENSO_MXN` («debe ser 0 al cierre») | **$5,453,170.00** en 221 asientos → 15.3 |

**Tres de los cuatro testigos principales están apagados.** Esa tabla —y no un porcentaje
inventado— es la línea base de este pedido.

---

### 15.6 · Nada de pagos por fuera

**También está medido y escrito**, en
[`FASE_LE_ANEXO_GASTO_EN_EFECTIVO`](FASE_LE_ANEXO_GASTO_EN_EFECTIVO_2026-12-04.md) del 4 de
diciembre. Lo medido ahí:

- **0 de 1,033 gastos en efectivo entran al libro COMO gasto.** El tipo de origen `'gasto'` tiene
  **cero filas en toda la historia**.
- **250 de ellos, por $1,077,068.67, no llegan por ningún camino.** Ni por el libro, ni por el ERP.
- `[CG.147]` ya entregó la **bandeja de sólo lectura** que los muestra.

**Y eso es exactamente el límite de lo que hay hoy: una bandeja que mira.** Lo que pedís es que
además **impida**, y ahí sí hay algo nuevo que construir. Es la puerta P5 de §5, con la regla dicha
en una línea:

> **Una salida de efectivo que no consume una orden previa no se asienta. No hay forma de que el
> dinero salga «y después se registre».**

La frase importante es la segunda. Hoy el orden es: sale el dinero, después alguien lo captura (o
no — 250 veces no). El orden nuevo es: primero existe la orden, después sale el dinero, y el acto de
pagar **es** consumir la orden. No son dos pasos que hay que acordarse de hacer: es uno solo.

⚠️ **Y el costo hay que decirlo**, porque es real: eso hace más lento el pago urgente. Un proveedor
en la puerta con factura en mano deja de poder cobrarse al momento si no hay quien firme. La
respuesta no es una excepción («para urgencias se puede sin orden»), porque una excepción abierta es
la puerta entera; la respuesta es que **firmar sea de segundos y desde el teléfono**, y que haya más
de una persona que pueda firmar. Eso es trabajo de interfaz, no de reglas.

---

### 15.7 · Arqueos sorpresa — y qué significa «bloquear la caja»

**Medido: hay 24 arqueos, y los 24 son del tipo «intermedio». Ninguno es sorpresa.** Un arqueo
programado mide si las cuentas están bien hechas; **no mide si el dinero está.** Para eso tiene que
ser imprevisible.

Tres propiedades, y las tres hacen falta juntas:

1. **Sorteado, no agendado.** Lo decide el sistema, no una persona — si lo agenda alguien, ese
   alguien puede avisar. Que el sorteo sea del sistema además protege a quien lo recibe: nadie
   puede decir que lo eligieron a dedo.
2. **Ciego.** Quien cuenta **no ve el saldo esperado** hasta después de capturar lo que contó. Hoy
   no es ciego, y un arqueo donde se ve el número que «debería» dar mide la capacidad de teclear
   ese número.
3. **Con consecuencia.** Si no cuadra, pasa algo. Hoy no pasa nada.

#### ⭐⭐ Y acá hay una contradicción con §5 que hay que resolver de frente

El documento dice, en letras grandes, que **la caja nunca se detiene** — que lo rechazado se aparta
y la línea sigue. Vos pedís **bloquear la caja si no pasa el arqueo**. Las dos cosas no pueden ser
ciertas como están escritas.

**La resuelvo así, y es la regla que propongo:**

> **Se bloquea la SALIDA del dinero. Nunca la ENTRADA.**

Un banco al que no le cuadra la caja **deja de pagar** hasta aclararlo. Lo que **no** hace jamás es
negarse a recibir un depósito, porque el dinero que llega y no se puede registrar es el dinero que
más fácil se pierde — se queda en un cajón, sin asiento y sin testigo, que es exactamente el riesgo
que este anexo existe para cerrar.

Entonces, con el arqueo en rojo:

| | |
|---|---|
| **Sigue pudiendo** | recibir cobranza, recibir depósitos, registrar ingreso, contar, aclarar |
| **Deja de poder** | pagar en efectivo, reponer, retirar de bóveda, cerrar la jornada |
| **Se desbloquea** | con el conteo aclarado y la firma de alguien distinto de quien cuenta |

⭐ Así las dos reglas conviven sin excepción: *la línea de entrada nunca se detiene; la de salida se
detiene sola cuando el testigo dice que no.*

---

### 15.8 · Evitar el rezago en el ingreso del dinero

Medido hoy, y es peor de lo que parecía:

| Medido | |
|---|---:|
| Ingresos capturados **el mismo día** que ocurrieron | **258 de 665 (39 %)** |
| Dinero capturado el mismo día | **$4.87 M de $13.25 M (37 %)** |
| Rezago máximo observado | **16 días** |
| Cobros de ruta que llegan del ERP el mismo día | **8** — el resto tarda de 1 a 12+ días |

⭐ **Seis de cada diez pesos se registran después del día en que entraron.** Y ése es el período
exacto en el que el dinero está en una caja sin estar en ningún libro: no hay cómo notar que falta,
porque todavía no se sabe que llegó.

**Pero este número tiene una consecuencia de diseño que hay que respetar, y es incómoda:**

⛔⛔ **El aviso llega DESPUÉS que el dinero, la mayoría de las veces.** Si el sistema exigiera que
nada se registre sin su anuncio previo, estaría exigiendo que primero llegue el papel y después el
efectivo — que es al revés de como trabaja la operación real, con camionetas que vuelven de ruta
antes de que nadie capture nada.

**Entonces la puerta P1 no puede ser «sin anuncio no entra».** Tiene que ser una **conciliación de
dos vías con reloj**:

1. El dinero se **recibe siempre**, al momento, sin esperar nada. Entra a una cuenta por confirmar.
2. El anuncio llega cuando llega — antes o después, da igual.
3. **Lo que no logra casarse dentro de N días es el hallazgo**, con dueño y con plazo.

Y el rezago deja de ser un reproche para volverse un número que se publica: *cuánto dinero está hoy
en «por confirmar», y desde hace cuántos días.* Eso es una cifra que baja o sube y que alguien
mira — no una regla que la gente aprende a esquivar.

⚠️ **D53 es cuánto vale N**, y es tuya porque es una decisión de operación, no técnica. Mi
recomendación: **2 días hábiles** para la cobranza de ruta y **el mismo día** para la venta de
mostrador, que no tiene por qué viajar.

---

### 15.9 · Lo que estos ocho pedidos agregan al tablero

**Seis de los ocho entran en las seis puertas de §5 sin abrir un frente nuevo.** Los dos que agregan
piezas de verdad son la **caja chica** (15.4, que es un concepto que no existe) y el **arqueo
sorpresa** (15.7, que es un sorteo y un bloqueo que no existen).

Y **dos de los ocho no necesitan construcción ninguna: necesitan que alguien decida.** La reposición
por caja (15.1) y el gasto en efectivo (15.6) están medidos, escritos y esperando dueño desde el 4
de diciembre. **Son los dos más baratos del lote y llevan un día parados.**

| Decisión | Qué hay que decidir | Mi recomendación |
|---|---|---|
| **D53** | Cuántos días puede un ingreso estar «por confirmar» antes de ser hallazgo | **2 días hábiles** para ruta, **el mismo día** para mostrador |
| **D54** | Quién puede **firmar** una orden de salida de efectivo, y cuántos por sucursal | **al menos 2 por sucursal** — con uno solo, su ausencia para la operación |
| **D55** | El techo de cada caja chica, por sucursal | que lo proponga cada gerencia de zona y lo ratifique Finanzas |
| **D56** | Con qué frecuencia cae un arqueo sorpresa | **1 por sucursal al mes**, sorteado; y **siempre** tras un arqueo en rojo |
| **D57** | ⭐ Si la captura de `/finanzas/gastos` sigue **sin permiso** | **sí, que siga abierta** — pedir un gasto no es un privilegio; lo que se cierra es **pagar**, no capturar |

Y las dos que ya estaban esperando, que son las que de verdad destraban: **el D0 del anexo de
reposición** y **el D0 del anexo de gasto en efectivo** — dueño y fecha, nada más.

---

### 15.10 · Los items que agregan estos pedidos

Se suman a los `[LE.B.1]`–`[LE.B.11]` de §9. **Ninguno es C3 (pantalla) todavía**: la capa de abajo
no está verificada y §8 no se salta.

| Item | Qué entrega | Capa | Pedido |
|---|---|---|---|
| `[LE.B.12]` | `CAJA_CHICA:<sucursal>` como cuenta del libro, con dueño, techo y testigo | C1 | 15.4 |
| `[LE.B.13]` | La reposición exige la caja que la recibe; una hoja no cierra sin ella | C1 | 15.1 |
| `[LE.B.14]` | Emitir una orden de retiro de bóveda exige la clave de quien saca, y la firma de otro | C2 | 15.3 |
| `[LE.B.15]` | `SUSPENSO_MXN` con saldo **impide cerrar la jornada** | C1 | 15.3 |
| `[LE.B.16]` | El sorteo del arqueo: sin aviso previo, ciego, con su prueba negativa | C2 | 15.7 |
| `[LE.B.17]` | El bloqueo asimétrico: la salida se detiene, la entrada nunca | C1 | 15.7 |
| `[LE.B.18]` | Una salida de efectivo sin orden previa **no se asienta** | C1 | 15.6 |
| `[LE.B.19]` | El reloj del «por confirmar»: la edad del dinero sin casar, publicada | C2 | 15.8 |

⛔ **Y el orden no cambia respecto de §8:** `[LE.B.1]` primero —el carril del ingreso, que hoy es lo
único roto de verdad y ya está arreglado— y después estos. **Un bloqueo construido sobre un libro
que no recibe la mitad del ingreso bloquearía por una falla del instrumento, no por una falla de la
caja**, y eso enseña a saltarse el bloqueo, que es peor que no tenerlo.
