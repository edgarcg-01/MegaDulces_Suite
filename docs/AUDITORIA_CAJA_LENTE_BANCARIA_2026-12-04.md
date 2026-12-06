# Caja General juzgada como un banco — seguridad del dinero y limpieza de las transacciones

> **Pedido de Edgar, 2026-12-04:** *«evalúa cómo funciona Caja y evalúalo desde cómo funciona un
> sistema de banco, muy enfocados en la seguridad del dinero y transacciones limpias»*.
>
> **Nivel de evidencia: B (base de datos) + C (fuente).** Todo lo numérico sale de consultas de sólo
> lectura contra `pg-prod` (`system_identifier 7688376744939610156`) el 2026-12-04; lo estructural, de
> leer el código. **No se midió en la pantalla viva** (nivel A), así que nada de lo que sigue afirma
> cómo se ve ni cuánto tarda.
>
> **La lente, documentada:** cómo funciona de verdad una ventanilla bancaria —custodias con dueño,
> lotes por `posting date`, el descuadre como asiento, la reversa como contra-asiento— está en
> [`REFERENCIA_VENTANILLA_BANCARIA.md`](REFERENCIA_VENTANILLA_BANCARIA.md) (2026-12-06), con sus
> fuentes y con la estructura de datos que esas reglas obligan (§13).
>
> ⚠️ **Al 2026-12-06 se midió el sistema COMPLETO** ([ingeniería inversa](INGENIERIA_INVERSA_CAJA_GENERAL_2026-12-06.md))
> y apareció lo que esta auditoría no podía ver: **existe un segundo libro**, `cashbook`, con partida
> doble real y descuadre cero. El veredicto de abajo sigue valiendo para `cash_ledger`; lo que cambia
> es que **el libro correcto ya existe al lado, apagado**.
>
> **Universo:** `finance.cash_ledger`, 1,815 movimientos del 2026-09-25 al 2026-12-10.
> **Unidad:** todos los importes son **efectivo movido, impuestos incluidos** — es dinero que entró o
> salió de la caja, no una base gravable.

---

## El veredicto, en una línea

**El dinero está bien defendido; lo que falla es la PRUEBA de cada movimiento, no el movimiento.**
Un banco firmaría la mitad estructural de esto y rechazaría la otra: hay inmutabilidad real y
bitácora con el antes, pero **no hay partida doble** y la evidencia que respalda el 90 % de las
salidas es **una cadena de texto, no una liga verificable**.

---

## 1. Lo que un banco aprobaría — y es bastante

No se dice por cortesía: cada punto está medido, y varios son mejores de lo que suele verse.

| Control bancario | Qué se midió | Resultado |
|---|---|---|
| **El importe es inmutable** | cambios de `monto` en la bitácora | **0, en toda la historia registrada** |
| **Nada se borra** | operaciones `DELETE` en la bitácora | **0** — sólo `UPDATE` |
| **Serie de folios íntegra** | folios nulos / repetidos | **0 y 0**, sobre 1,815 movimientos |
| **Folio atómico bajo concurrencia** | el SQL que lo asigna | `INSERT … ON CONFLICT DO UPDATE … RETURNING` dentro de la transacción: correcto |
| **Segregación de funciones** | firmados por quien los capturó | **0** — quien captura nunca es quien firma |
| **La firma no la declara el cliente** | `caja-firma.engine.ts` | la calcula el **servidor** y valida que el PNG sea un PNG (ADR-076) |
| **Sin doble cobro** | (fecha, monto, beneficiario, glosa) repetidos | **0 grupos** |
| **Sin fecha retocada** | manuales con fecha ≠ día de captura | **0** |
| **Defensas en la base, no sólo en la app** | disparadores sobre `cash_ledger` | **7**, todos `BEFORE` en el evento correcto |
| **Bitácora con el valor anterior** | forma del campo `diff` | guarda **antes y después** por campo |
| **Concurrencia en las piezas críticas** | arqueo, custodia, firma, cortes | `pg_advisory_xact_lock` y `forUpdate` donde corresponde |

Los siete disparadores, por nombre, porque son el corazón del asunto:
`congelado` · `exige_llave` · `folio_no_desaparece` · `no_entra_a_corte_firmado` · `un_solo_libro` ·
`caos_retira_atribucion` · `master_data_history`.

⭐ **Un banco llama a esto «controles preventivos en la capa de datos», y es la forma correcta**: no
dependen de que la aplicación se porte bien.

---

## 2. Lo que un banco rechazaría

### 2.1 🔴 No hay partida doble, aunque el ADR diga que sí

ADR-112 define el libro como «de partida doble». **No lo es.** Lo medido:

- `gasto` 1,155 movimientos · `ingreso` 657
- **1,812 montos positivos, 0 negativos, 0 en cero**
- **cero** columnas de contrapartida, debe o haber

O sea: el signo lo lleva un campo de texto (`tipo`), y cada movimiento vive solo. **Sin contrapartida
no existe el descuadre**, y el descuadre es justamente lo que en un banco delata un error antes de
que nadie lo busque. Hoy, un movimiento clasificado al revés no rompe nada: simplemente queda mal.

### 2.2 🔴 La evidencia del 90 % de las salidas es texto libre

De 1,155 gastos vivos, **1,040 no tienen firma**. Antes de alarmarse hay que decir lo que el propio
sistema considera respaldo — y con **su** criterio el resultado es tranquilizador:

| De los 1,040 sin firma | Cuántos |
|---|---:|
| tienen documento declarado | 1 |
| **tienen origen declarado** | **1,039** |
| tienen motivo escrito | 0 |
| **sin ninguna evidencia** | **0** |
| *CONTROL de conservación* | *1,040 == 1,040 ✅* |

**Ninguna salida está huérfana.** Pero acá está el problema bancario: esa evidencia es
`origen_ref`, una **cadena de texto** del estilo `01-005|U-A-5|0000008|0011`. Y la liga fuerte que
existe para esto en la misma tabla, `origen_uuid`, está **vacía en 1,815 de 1,815**, mientras
`origen_tipo` y `origen_ref` se llenan en 1,810.

Un banco no acepta «dice que viene de un documento»: acepta **la liga verificable al documento**. Con
una cadena de texto nadie puede comprobar por máquina que ese documento exista, que sea de ese monto,
ni que no esté ya pagado — y por eso mismo **no hay idempotencia real**: nada impide que el mismo
hecho entre dos veces por caminos distintos.

### 2.3 🟡 La bitácora sabe el QUÉ, no el QUIÉN

`analytics.master_data_history` guarda 1,559 cambios de `cash_ledger`, con antes y después. Pero:

- **`actor` es NULL en las 1,559 filas.** Lo único que queda es el rol de base de datos.
- De esas, **5 se hicieron como `postgres`**, no como la aplicación: alguien escribió en el libro
  saltando la app. Las revisé una por una — mismo instante, mismo corte, cambio de `registrado` a
  `en_corte`: fue **una corrección en lote**, no algo disperso ni sospechoso. Pero el camino existe.

En un banco, «un cambio cuyo autor no consta» es un hallazgo por sí solo, aunque el cambio sea
inocente.

### 2.4 🟡 Lo anterior al 21 de octubre no es auditable

La bitácora empezó el **2026-10-21**. Antes de esa fecha hay **225 movimientos editados sin un solo
rastro**, por $3,108,326.25. **Huecos posteriores a esa fecha: cero** — o sea que no es un defecto
vivo, es un horizonte. Pero conviene decirlo con todas sus letras: **de ese dinero no se puede
reconstruir qué cambió ni quién lo cambió.**

### 2.5 🟡 Dinero fuera de todo cierre, y una fecha en el futuro

- **33 movimientos ($347,178.50) sin corte asignado**, y no son sólo los de esta semana: van **desde
  el 25 de septiembre**. Dinero que nunca entró a un cierre no fue cuadrado por nadie.
- **1 movimiento con fecha 2026-12-10**, seis días en el futuro, por $1,060.00. Existe un
  `caja-fecha-futura-scanner` y aun así está ahí.

### 2.6 🟡 El control de respaldo informa, pero no frena

El cierre de corte ya calcula tres indicadores excelentes —gastos sin respaldo, manuales con otra
fecha, y **editados después del cierre**—. Están bien pensados. Lo que no hacen es **impedir el
cierre**: se muestran y el corte se cierra igual. En un banco, un control que no tiene consecuencia
es un reporte, no un control.

---

## 3. La pregunta que más importaba: ¿tocaron el dinero después de cerrar?

Encontré **50 movimientos editados después de que su corte cerrara**, en 6 cortes, por $913,018.63.
Con la lente bancaria eso es alarma máxima, así que lo perseguí hasta el fondo. Lo que cambió:

| Campo | Veces |
|---|---:|
| `declared_doc_ref` | 17 |
| `updated_by` | 17 |
| `estado` | 5 |
| `corte_id` | 5 |
| **`monto`** | **0** |

**Montos cambiados tras el cierre: cero.** Lo que se hizo fue **declarar el documento de respaldo**
de movimientos que ya existían — o sea, *agregar* evidencia, no alterar dinero. De los 50, 22 son
posteriores a la bitácora y tienen rastro completo; los otros 28 caen antes del 21-oct y se declaran
**no auditables**.

⭐ **Conclusión: no hay indicio de manipulación.** El libro se corrigió hacia arriba en calidad de
prueba, nunca en importe.

---

## 4. Qué haría falta, en orden de lo que más protege

| # | Qué | Por qué primero |
|---|---|---|
| 1 | **Llenar `origen_uuid`** y exigirlo en todo movimiento que venga de un documento | Es la pieza que convierte la evidencia de texto en evidencia verificable, y la única base posible para idempotencia. La columna **ya existe**: está vacía |
| 2 | **Que el `actor` de la bitácora sea la persona**, no el rol de base | Un cambio sin autor no sirve para auditar a nadie, y hoy es el 100 % |
| 3 | **Dar consecuencia a los tres indicadores del cierre** (al menos: exigir motivo escrito para cerrar con pendientes) | El control ya está calculado; falta que cueste algo ignorarlo |
| 4 | **Resolver los 33 sin corte** y cerrar el camino que los deja fuera | Dinero de hace dos meses que nadie cuadró |
| 5 | **Decidir qué significa «partida doble»** en ADR-112: o el libro la implementa, o el ADR se corrige | Hoy el documento afirma un control que no existe, y eso es peor que no tenerlo: se confía en él |
| 6 | **Cerrar el paso de escritura como `postgres`**, o registrarlo como excepción con nombre | Son 5 casos benignos, pero es la puerta que un banco cierra primero |

---

## 5. Lo que NO se midió, dicho de frente

- **Nada en la pantalla viva** (nivel A): ni tiempos, ni recorrido con teclado, ni qué ve el cajero.
- **No se probó ningún camino de escritura**: no se ejerció un alta, una cancelación ni un cierre
  contra base real. Todo lo de arriba es observación del estado, no prueba del comportamiento.
- **No se auditó `caos`** (Caja Fuerte) ni los arqueos, salvo de pasada: tienen sus propias tablas y
  merecen su propia vuelta.
- **El horizonte de auditoría empieza el 2026-10-21.** Todo juicio sobre lo anterior es ciego.

---

## 6. Segunda pregunta: ¿y contra el ROBO? (una persona sola, sin supervisor)

> **Pedido de Edgar, el mismo día:** *«¿ya nos cuidamos de robos hormiga, robos, ingresos no
> declarados, movimientos o salidas de CAOS sin reportar? pensando en que no hay un supervisor de
> caja actualmente y sólo hay una persona controlándola pero nadie la supervisa»*.

⛔ **Esto no es el expediente de nadie.** Lo que sigue mide **controles**, no personas, y por eso no
lleva nombres: el riesgo existiría igual con cualquiera en el puesto. El supuesto de partida —una
sola persona sin supervisión— **está confirmado por los datos**.

### 6.1 Lo que SÍ frena un robo, y es más de lo que parece

| Control bancario | Qué se midió | Resultado |
|---|---|---|
| ⭐ **Arqueo a ciegas** | el flujo de `contar()` | **real**: el conteo **se sella antes** de revelar el esperado, y la pantalla lo usa |
| **Recontar deja rastro** | regla de `recontar()` | una sola vez, **con motivo**, y el primer conteo **no se borra** |
| **La caja no se puede «reiniciar»** | fondo inicial contra el contado del día anterior | **43 enlazados, 0 rotos**: el cierre de un día es el arranque del siguiente |
| **El corte no se puede inflar** | totales del corte contra el libro | cuadran exacto en los revisados |
| **El importe es inmutable** | §1 | nunca se cambió un monto |

⭐ **El arqueo ciego merece un párrafo**, porque es el control exacto contra el robo hormiga y está
bien hecho: el código **revirtió a propósito** la versión anterior, donde la persona veía la
diferencia mientras tecleaba. El comentario que lo explica vale citarlo: *«ver la diferencia
converger a cero mientras se teclea convierte el arqueo en una transcripción del esperado. Se
contaba hasta que diera.»* Eso es pensar como un banco.

### 6.2 Lo que NO frena un robo

| # | Hueco | Lo medido |
|---|---|---|
| 1 | 🔴 **Nadie autoriza un corte. Nunca.** | **0 de 45**. El campo existe en la tabla y jamás se usó. Observados: 0. Respondidos: 0 |
| 2 | 🔴 **La misma persona crea, cierra y arquea** | crea **43 de 45**, cierra **44 de 45**, y hace **los 23 arqueos** |
| 3 | 🔴 **Cero conteos sorpresa** | los 23 arqueos son del mismo tipo (`intermedio`); ninguno es sorpresa, y **ninguno lo hizo un tercero** |
| 4 | 🔴 **La bóveda nunca se ha contado** | `caos_conteos_fisicos`: **0 filas en toda la tabla**; y en los 23 arqueos la caja fuerte figura en **$0.00**, las 23 veces |
| 5 | 🔴 **El «esperado» no es el efectivo del cajón** | en los cortes con esperado negativo hay **$5,671,988.15** de pagos a proveedor que **nunca salieron de esa caja**; **6 cortes** esperan efectivo **negativo**, que es físicamente imposible |
| 6 | 🔴 **El ingreso no declarado es invisible por construcción** | lo que no se registra no está en el libro, y **no hay ningún cruce contra un testigo externo** |

⭐⭐ **El hueco 5 es el que desarma a los demás.** Un arqueo sólo sirve si el «esperado» es *lo que
debería estar en el cajón*. Hoy incluye pagos que salieron por otro lado, y por eso **las diferencias
son enormes y erráticas en ambos sentidos** — de más de un millón para abajo y para arriba. Con un
ruido así, **un faltante real no se distingue del ruido**: el instrumento mide, pero no discrimina.

⭐⭐ **Y el hueco 6 es el más grande de todos, aunque no tenga cifra.** Un robo hormiga competente
**no toca el libro**: no registra el ingreso. Contra eso, ningún control interno del libro alcanza —
sólo un cruce contra algo que el cajero no controle (Kepler, el estado de cuenta, el testigo físico
de Control). Ese cruce **hoy no existe** para Caja General.

### 6.3 La respuesta corta

**No, todavía no estamos cubiertos.** El sistema está bien construido para que **el dinero
registrado no se pueda alterar**, y eso ya está ganado. Lo que falta es lo que protege de la
**persona que opera**, y son tres cosas, en este orden:

1. **Un tercero que cuente sin avisar.** Es el control más barato y el que más disuade. El sistema
   ya tiene el tipo «sorpresa» con testigo: **falta usarlo**.
2. **Que el esperado diga el efectivo del cajón** y nada más. Sin eso, el arqueo no puede acusar.
3. **Contar la bóveda.** Nunca se ha hecho.

Y después, lo que cierra la puerta de verdad: **cruzar el ingreso contra un testigo que la caja no
controle**.

### 6.4 Lo que NO se midió de esta parte

- **El ingreso no declarado no se midió**, y no se puede medir desde el libro: haría falta cruzar
  contra Kepler, el banco o el testigo de Control (Access). Queda declarado, no estimado.
- **No se revisó CAOS a fondo** (retiros de custodia, enlaces y depósitos de grano): `caos_cash_links`
  y `caos_deposito_grano` tienen movimiento y merecen su propia vuelta.
- **Nada de esto prueba que haya ocurrido un robo.** No se encontró un solo indicio: lo que se
  encontró es que, **si ocurriera, el sistema hoy no lo vería**.

---

*Medido y escrito el 2026-12-04, contra prod en sólo lectura.*
