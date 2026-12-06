> ⛔⛔ **REEMPLAZADO el 2026-12-06 por el [plan v4 — «una cuenta por cada caja»](FASE_LE_PLAN_V4_UNA_CUENTA_POR_CADA_CAJA_2026-12-06.md)**,
> que recoge lo de acá, suma las 9 cajas de sucursal con fondo fijo (pedido de Edgar) y la
> configuración del equipo de efectivo leída ese día. Este documento queda como **historia**: lo
> que dice del motor sigue siendo cierto, pero el orden de trabajo vigente es el del v4.

# LE · Plan v3 — el motor se supervisa solo

> **Pedido de Edgar, 2026-12-04:** *«quiero que reestructures todo pensando en la menor cantidad de
> interacción humana y considerando que no hay un supervisor: el motor se debe supervisar solo»*, y
> acto seguido *«genera el nuevo plan»*.
>
> **Este documento reestructura el plan vigente de LE.** Gana sobre
> [`FASE_LE_LIBRO_DE_EFECTIVO`](FASE_LE_LIBRO_DE_EFECTIVO.md) §0b (el plan de seis tramos del
> 2026-11-04) donde se contradigan, y **deroga por nombre** las reglas de banco que exigen personas
> que la empresa no tiene (§3). Absorbe el anexo «la caja que se supervisa sola» del mismo día, que
> queda retirado: su tesis está acá, corregida por lo que se midió después.
>
> Reemplaza también §4 y §6.3 de
> [`AUDITORIA_CAJA_LENTE_BANCARIA_2026-12-04`](../../AUDITORIA_CAJA_LENTE_BANCARIA_2026-12-04.md),
> que pedían un tercero que contara y alguien que autorizara.
>
> ⭐ **Anexo del 2026-12-06 — [el registro único de irregularidades](FASE_LE_ANEXO_REGISTRO_DE_IRREGULARIDADES_2026-12-06.md).**
> No cambia este plan: lo extiende con las 23 irregularidades **clasificadas por tiempo** (pasadas,
> actuales, futuras: se cubren con mecanismos distintos), la bandeja de hallazgos para **los dos
> libros** y el catálogo de operaciones. ⚠️ **Y re-mide la cabecera de arriba:** el 2026-12-06 el
> Suspenso era **$5,601,320.00** — **+$148,150.00 en dos días** — con los demás indicadores clavados.

```
OBJETIVO: que la caja pruebe sola que está bien, y que interrumpa a una persona sólo cuando
          encontró algo que no puede resolver.

MÉTRICA (todo medido el 2026-12-04 contra pg-prod en sólo lectura, system_identifier 7688376744939610156)
  (a) días del libro nuevo CERRADOS            HOY 0 — la jornada del 27-oct sigue abierta, 38 días
                                               META 5 cierres seguidos, cada uno con conteo físico
  (b) cortes con veredicto del motor           HOY 0 de 45 (el campo «autorizado» nunca se usó)
                                               META 100 %
  (c) hallazgos abiertos SIN dueño             HOY 25 de 25 (del 27-oct al 1-dic)   META 0
  (d) saldo en Suspenso                        HOY $5,453,170.00                     META 0 al cierre
  (e) movimientos que entran por un acto de    HOY 419 de 419 en 14 días (≈30 al día, 3 personas)
      una persona                              META sólo los que ningún testigo puede derivar
  (f) conteos registrados en el libro nuevo    HOY 0 de 834 asientos                 META 1 por cierre

CAPA TOPE: C2 (el motor). La pantalla casi no cambia: ésa es la idea.
ÁREA:      Finanzas
DUEÑO:     ⛔ sin asignar — del PM (D41)
ESTADO:    ⬜ propuesto. Ninguna pieza de este plan existe todavía.
```

> **Unidad de todas las cifras de dinero de este documento: efectivo movido, impuestos incluidos.**
> Es dinero que entró o salió de una caja, nunca una base gravable.

---

## 1. La foto del 2026-12-04, que nadie había mirado junta

El plan vigente supone que el libro nuevo «recibe los hechos automáticos pero no opera» (H13,
4-nov). **Un mes después eso sigue siendo cierto, y de una forma que conviene decir con precisión.**

| Qué se midió | Resultado |
|---|---|
| Asientos en el libro nuevo (`cashbook.entries`) | **834**, con **34 días distintos de registro**; el último, **hoy** |
| Partida doble real | **sí**: 1,674 líneas, y `v_descuadre_interno` da **0 filas** |
| De qué fuentes | cobranza de Kepler 350 · depósitos de la máquina 282 · retiros 195 · otros 7 |
| Quién los escribió | **los 834, un servicio**. Ninguna persona |
| Jornada contable | **una sola: 2026-10-27, abierta**, desde hace **38 días** |
| El cajón del libro nuevo (`CAJA_MXN`) | **$0.00** |
| La solicitud de apertura, por $57,571.00 | **pendiente**, creada el 27-oct, **venció el 30-oct** y sigue pendiente |
| Conteos registrados | **0** · Órdenes de retiro emitidas: **0** · Asientos autorizados: **0 de 834** |
| Hallazgos abiertos | **25**, todos de tipo «permiso», **ninguno con dueño**; el último es del **1-dic** |
| Suspenso | **$5,453,170.00**, en una cuenta cuyo testigo declarado es *«debe ser 0 al cierre»* |
| Mientras tanto, el libro viejo | **419 movimientos capturados en 14 días**, 12 cortes cerrados, **0 autorizados** |

⭐⭐ **El motor que Edgar pide ya está construido y encendido: lo que no está es operando.** No hace
falta inventar un supervisor — hace falta quitarle las trabas al que ya existe, y las trabas son
precisamente las que piden una segunda persona.

**El primer eslabón, con nombre:** la apertura del libro nuevo quedó esperando una firma (D6: Jefe
de Tesorería, suplente Dirección). Nadie la dio. La solicitud venció a los tres días y, como nadie
llama a la función que las vence, sigue viva en «pendiente» 35 días después. Sin apertura no hay
saldo en el cajón; sin saldo en el cajón no se cierra un día; sin un día cerrado no existen los
cinco cierres limpios que el plan exige para publicar la Ventanilla.

⚠️ **No afirmo que esa firma sea la única causa.** La Ventanilla tampoco tiene ruta publicada (D34,
D40), así que nadie podría haber operado el libro nuevo aunque estuviera abierto. Lo que sí está
medido es que **el primer eslabón de la cadena depende de una persona que no existe**, y que ese
eslabón lleva 38 días sin moverse.

---

## 2. Las cuatro leyes del motor que se supervisa solo

### Ley 1 — El control viaja con el hecho, no con el reloj

⛔ **Cero crons nuevos.** Regla vigente del proyecto: el dato se mantiene **por evento** —disparador,
cola, `NOTIFY`—, nunca por barrido nocturno; un barrido sólo vale como árbitro que alarma, que debe
encontrar cero, y con fecha de retiro escrita.

No es una restricción incómoda: es la arquitectura correcta para un supervisor. Un vigilante que
pasa cada hora deja 59 minutos de hueco; una invariante evaluada dentro de la transacción no deja
ninguno. Y el libro ya lo hace bien: **18 invariantes** en la base y **siete disparadores** en el
libro viejo. Este plan **extiende ese patrón**; no inventa otro.

⭐ **La prueba de que la ley hace falta está en la mesa:** `expire_requests()` y `expire_orders()`
existen en la base y **ningún código las llama**. Por eso una solicitud vencida hace 35 días sigue
diciendo «pendiente». Una regla que depende de que alguien pase a barrer no se cumple: se evalúa
cuando alguien lee o escribe esa solicitud, o no se cumple nunca.

### Ley 2 — El testigo reemplaza al supervisor

Un supervisor humano es caro, intermitente y puede ser cómplice. Un **testigo que la caja no
controla** no tiene ninguno de esos defectos. Y ya está puesto: de las 26 cuentas del libro nuevo,
**todas las que guardan dinero declaran su testigo** —la cobranza de Kepler, el conteo de la
máquina, el estado de cuenta—. Medido: **419 de 419** movimientos capturados en 14 días vienen de un
origen declarado; **ninguno se teclea desde cero**.

### Ley 3 — El silencio significa probado

⛔ **Nada de reportes diarios ni tableros de revisión**: eso es pedir un supervisor otra vez, ahora
disfrazado de pantalla. El motor **no avisa cuando todo está bien**. Cuando habla dice **qué**, **de
cuánto** y **qué falta** — nunca «revisá esto».

### Ley 4 — Lo que no se puede probar se DECLARA, y se arrastra

Un día que no cuadró **no se bloquea** —la caja tiene que seguir operando— pero **nace marcado**, y
la marca viaja con el saldo al día siguiente. La cadena del fondo inicial ya garantiza eso en el
libro viejo (43 enlazados, 0 rotos) y el encadenado por hash lo garantiza en el nuevo.

---

## 3. Lo que se deroga, regla por regla

⛔ **Esto es una decisión de riesgo y la firma el PM (D42).** Lo que se quita no es protección real:
es protección **nominal**, medida en cero. Lo que sí se pierde está dicho en §7.

| Regla vigente | Qué exigía | Lo medido | Qué la reemplaza |
|---|---|---|---|
| **B9 Segregación** | quien registra ≠ autoriza ≠ cuenta ≠ concilia | una persona crea 43 de 45 cortes, cierra 44 y hace los 23 arqueos | el **testigo externo** es el segundo par de ojos; el acto de una sola persona queda sellado y no se puede borrar |
| **B10 Cuatro ojos** | segunda firma arriba de $10,000 (D3) | **0 de 45 cortes**; la única solicitud del libro nuevo lleva 35 días vencida | el acto **ocurre** y nace marcado «declarado por una sola persona», con hallazgo que nadie puede cerrar en silencio |
| **B11 (parte «por un tercero»)** | arqueo sorpresa hecho por otra persona | **0 de 23** arqueos; los 23 son del mismo tipo | **el sorteo del motor**: se pierde la independencia, se conserva la imprevisibilidad, que es lo que el control compra |
| **D6** | nombrar quién autoriza y quién arquea | nunca firmó nadie, en 38 días | derogada: no hay a quién nombrar |
| **D13 / D22** | 2 arqueos sorpresa al mes, por el jefe de finanzas | 0; y los dos que tienen el puesto **operan la caja** | el sorteo (D43) |
| **LE.X.2 · X.3 · X.6** | nombrar la segunda persona, su calendario, y que Tesorería deje de operar | sin avance | se retiran del plan |
| **Métrica (c)** del plan maestro | 100 % de cortes autorizados por una segunda persona | 0 de 45 | **100 % de cortes con veredicto del motor** |
| **§4.6, la autorización como compuerta** | lo pendiente no mueve saldo hasta que alguien firma | es lo que tiene el libro detenido | la máquina de estados **se conserva**; autorizar **por regla** pasa a ser el camino normal y la firma humana, la excepción |

**Lo que NO se deroga**, aunque también hable de personas:

- **B30 / D12** (revisión del código de caja por otra persona): es control de ingeniería, no de caja,
  y ahí sí hay cuatro devs.
- **I15** (nadie firma lo propio): se conserva tal cual. El día que haya dos personas, vuelve a
  morder sin cambiar nada.
- **B20** (sin cierre de ayer no se opera hoy): se conserva; lo que cambia es **quién cierra**.

---

## 4. Falla medida → pieza que la impide → estado en el código

⛔ **Esta tabla es obligatoria y es la que evita que un plan nuevo se lea como «esto resuelve lo de
antes».** Cada falla viene de una medición ya publicada; la columna de la derecha dice qué existe
hoy en `main`, no qué se piensa hacer.

| # | Falla medida | Pieza que la impide | Estado hoy |
|---|---|---|---|
| F1 | El libro viejo no es de partida doble (1,812 montos positivos, 0 contrapartidas) | el libro nuevo, con `post_entry` e I1–I3 | **construido y corriendo** — 834 asientos, descuadre 0 |
| F2 | `origen_uuid` vacío en 1,815 de 1,815: la evidencia es texto | `event_ref` + `event_hash` + `request_id` (I11, I12) | **construido** |
| F3 | La bitácora no sabe quién (actor NULL en 1,559) | `created_by_employee` y `actor_kind` en cada asiento | **construido** en el nuevo; **vivo** en el viejo |
| F4 | 6 cortes esperan efectivo negativo; $5,671,988.15 de pagos que no salieron del cajón | cuentas físicas con I9 (no negativas) | **construido**: el cajón del libro nuevo no puede ir a negativo |
| F5 | 33 movimientos sin corte y 1 con fecha futura | la jornada (I14) | **construido** |
| F6 | Los tres indicadores del cierre informan y no frenan | `findings` + `close_day` | **construido**, sin usar |
| F7 | 0 de 45 cortes autorizados | **se deroga** y se reemplaza por el veredicto | ⬜ `LE.S.3` |
| F8 | Una persona crea, cierra y arquea | testigo externo + huella indeleble | ⬜ `LE.S.4` |
| F9 | 0 conteos sorpresa en 23 arqueos | sorteo del motor; `counts.blind` ya existe | ⬜ `LE.S.5` |
| F10 | La bóveda nunca se contó (0 filas, en 23 arqueos figura en $0.00) | `register_count` sobre `BOVEDA_CAOS`, cuyo testigo ya está declarado | **construido**, 0 usos → ⬜ `LE.S.6` |
| F11 | 0 de 1,033 gastos en efectivo entran al libro como gasto; 250 por ninguna vía ($1,077,068.67) | el evento de gasto con su documento | ⬜ — es el anexo [gasto en efectivo](FASE_LE_ANEXO_GASTO_EN_EFECTIVO_2026-12-04.md), `LE.GE.*` |
| F12 | El ingreso no declarado es invisible desde el libro | el cruce contra `COBRANZA_KEPLER` | **parcial**: la cuenta existe y recibe 350 asientos; **nadie compara** |
| F13 | **La jornada lleva 38 días abierta; 0 días cerrados** | el cierre **por evento** | ⬜ `LE.S.1` |
| F14 | **Una solicitud vencida hace 35 días sigue «pendiente»** | evaluar el vencimiento al leer o escribir | ⬜ `LE.S.2` |
| F15 | **25 hallazgos abiertos, ninguno con dueño** | dueño derivado del tipo + acumulación visible | ⬜ `LE.S.7` |
| F16 | **Suspenso en $5,453,170.00** | es consecuencia de F11 y F13, no una falla propia | se mide al cerrar el primer día |
| F17 | Lo anterior al 21-oct no es auditable (225 movimientos, $3,108,326.25) | **ninguna**: es un horizonte | **se declara**, no se arregla |

⭐ **Lo que esta tabla dice de un vistazo:** de 17 fallas medidas, **ocho ya tienen su pieza
construida y apagada**. El trabajo que queda no es construir un motor, es **encenderlo y quitarle
las dos trabas humanas** (F13, F14).

---

## 5. Qué AGRAVA esta estructura, dicho antes de construirla

| # | Lo que empeora | Cómo se contiene |
|---|---|---|
| 1 | **Un cierre automático puede sellar días que nadie contó**, y entonces los «5 cierres limpios» se cumplirían vacíos | el criterio de salida cambia: **5 cierres limpios *con conteo físico***, no 5 cierres |
| 2 | Quitar el cuatro ojos deja sin cubrir **la complicidad de dos personas** | hoy el riesgo medido es de **una sola**; cuando haya dos, I15 vuelve a aplicarse sin tocar nada |
| 3 | El sorteo lo cuenta **la misma persona que opera**: mide imprevisibilidad, no independencia | se dice en el plan y no se vende como lo que no es |
| 4 | «Publicar el hallazgo donde la persona ya trabaja» puede volverse un tablero por la puerta de atrás | regla dura: **ninguna pantalla nueva**; si el motor necesita que alguien mire todos los días, falló |
| 5 | El libro nuevo escribe solo desde hace 38 días **sin que nadie lea lo que levanta** | `LE.S.7` antes que `LE.S.5`: primero que el hallazgo tenga destinatario, después que haya más hallazgos |
| 6 | El libro nuevo tiene **una sola cuenta de cajón**, y el [anexo de reposición por caja](FASE_LE_ANEXO_REPOSICION_POR_CAJA_2026-12-04.md) del mismo día propone que LE cubra **las 9 sucursales** (hoy §8 del plan maestro dice «sólo Oficinas») | si eso se firma, el motor necesita **9 cuentas físicas con su testigo**, y el cierre, el sorteo y el veredicto se multiplican por 9. **Se decide antes de construir `LE.S.8`**, no después |

---

## 6. El orden — reemplaza los seis tramos de §0b.2

| # | Tramo | Qué entrega | Sale cuando |
|---|---|---|---|
| **1** | **Destrabar la apertura** | el libro nuevo abre sin esperar una firma: con el conteo del cajón, y lo que no se cuente se declara | `CAJA_MXN` deja de ser $0.00 |
| **2** | **El día se cierra solo** | el primer hecho de un día nuevo cierra el anterior con su veredicto y abre el siguiente | 5 cierres seguidos, cada uno con su conteo |
| **3** | **El hallazgo tiene dueño** | cada hallazgo nace con destinatario derivado de su tipo; los 25 de hoy se reparten | 0 hallazgos sin dueño |
| **4** | **El veredicto del corte** | `probado` / `no_probado` con causa, calculado, nunca tecleado | los cortes nuevos salen con veredicto |
| **5** | **El conteo que el motor ordena** | sorteo determinista al abrir; ese día se cuenta **antes** de operar; la bóveda se cuenta cuando su saldo cambió | la frecuencia pactada se cumple sola |
| **6** | **Que lo que se captura entre al libro nuevo** | los ≈30 movimientos diarios dejan de vivir sólo en el libro viejo | Suspenso baja y el cierre cuadra contra los testigos |

⭐ **El orden no es por tamaño: es por dependencia.** Nada de lo demás se puede medir mientras no
exista un día cerrado, y ningún hallazgo sirve mientras no tenga a quién llegarle.

---

## 7. Los items

### C0 · Dato

| Item | Qué entrega | Cómo se verifica |
|---|---|---|
| `LE.S.1` | **La apertura deja de esperar una firma**: el asiento de apertura se postea contra `APERTURA_MXN` con el conteo del cajón, marcado «declarado, sin segunda firma» | `CAJA_MXN` distinto de $0.00 y el asiento trae su marca. **Prueba negativa:** intentar abrir sin conteo y verificar que nace declarado, no en silencio |
| `LE.S.2` | **El vencimiento se evalúa en el acto**, no por barrido: toda lectura o escritura de una solicitud u orden vence primero lo vencido | la solicitud del 27-oct queda `vencida`. **Prueba negativa:** autorizar una vencida y verificar el rechazo |

### C1 · Dominio

| Item | Qué entrega | Cómo se verifica |
|---|---|---|
| `LE.S.3` | **El veredicto del día y del corte**: `probado` / `no_probado` + causa, contra los testigos ya declarados por cada cuenta | un día que cuadra y uno que no, los dos probados |
| `LE.S.4` | **La huella del acto de una sola persona**: lo que hoy pediría segunda firma se registra y se sella, y el sello no se puede quitar | prueba negativa: intentar borrar o editar el sello |
| `LE.S.5` | **El sorteo del conteo**, determinista y reproducible (del día y el folio, no de un azar que nadie pueda repetir) | misma entrada, mismo resultado; la frecuencia medida sale la pactada (D43) |
| `LE.S.6` | **El conteo de la bóveda se exige cuando su saldo cambió** desde el último | prueba negativa: cerrar sin contar con el saldo movido, y que se niegue |

### C2 · API y base — donde vive el supervisor

| Item | Qué entrega | Cómo se verifica |
|---|---|---|
| `LE.S.7` | **El hallazgo nace con dueño** derivado de su tipo, y los 25 abiertos se reparten | 0 hallazgos sin dueño; prueba contra base real |
| `LE.S.8` | **El día se cierra por evento**: el primer hecho de un día nuevo cierra el anterior, con veredicto, dentro de la misma transacción | prueba con dos días seguidos; **ningún cron** |
| `LE.S.9` | **El cierre que no pudo probarse arrastra su marca** al día siguiente | prueba: un día `no_probado` y el saldo del siguiente lo trae |
| `LE.S.10` | **Lo que se captura entra al libro nuevo** en el mismo acto, sin doble captura | prueba contra base real con el payload de la pantalla |

### C3 · UI — casi no cambia, y es a propósito

| Item | Qué entrega |
|---|---|
| `LE.S.11` | el corte y el día muestran **su veredicto en una palabra**, y la causa sólo si falló |
| `LE.S.12` | el día del sorteo, la caja **pide contar antes de operar**; los demás días **no dice nada** |

⛔ **Ninguna pantalla de revisión, ningún tablero de supervisión, ninguna bandeja diaria.**

---

## 8. Cuánta interacción humana se quita

| | Hoy (medido) | Con el motor solo |
|---|---|---|
| Cierres de día que esperan a una persona | 1 por día, **y ocurre 0 veces en 38 días** | **0** — los hace el motor |
| Cortes que alguien debería autorizar | 45, autorizados **0** | **0** — el veredicto lo calcula el motor |
| Firmas que destraban el libro | 1, **pendiente desde hace 38 días** | **0** |
| Arqueos por rutina | **12 en 14 días**, todos del mismo tipo, la misma persona | **menos**, y sin aviso previo |
| Revisar que un movimiento tenga respaldo | a ojo, o nunca | **0** — no entra sin su liga |
| Momentos en que el sistema interrumpe | — | **sólo cuando no pudo probar algo** |

⭐ **El rediseño no agrega trabajo: lo cambia de lugar.** Hoy se arquea casi a diario y eso **no
prueba nada**, porque quien cuenta sabe cuándo va a contar. Con el sorteo se cuenta **menos veces** y
cada conteo **sí prueba**.

---

## 9. Lo que necesita firma del PM

> Entran a §9 del plan maestro como **D41–D47** cuando se firmen.

| # | Decisión | Recomendación, y por qué |
|---|---|---|
| **D41** | **Dueño y fecha de cierre** | Sin los dos cae a ⏸️ sola. Entra como **reestructura de LE**, no como fase nueva: el tablero ya trae 69 items de LE con **3 en prod y 32 probados sin aterrizar** |
| **D42** | **Derogar B9, B10, B11 (tercero), D6, D13 y D22** (§3) | **Sí.** No se pierde protección real: las seis están medidas en cero, y una de ellas tiene el libro detenido hace 38 días. Es la decisión de riesgo de este plan y es tuya |
| **D43** | **Cada cuánto cae el conteo sorteado** | **1 de cada 10 aperturas** para empezar, y ajustar con lo medido. Es dinero y tiempo de alguien |
| **D44** | **La banda de tolerancia** del arqueo | ⛔ **No la invento.** Se mide con el libro nuevo operando; con el esperado de hoy, cualquier umbral sería un número inventado |
| **D45** | **¿Cuánto más se invierte en el libro viejo?** | **Lo mínimo.** El libro viejo está congelado por D33 y sus fallas estructurales ya están resueltas en el nuevo. Lo único que justifica tocarlo es lo que detiene un daño hoy. ⚠️ Esto **cambia** lo que propuse esta mañana: llenar `origen_uuid` hacia atrás en el libro viejo es trabajo sobre un libro que se va a retirar |
| **D46** | **Quién atiende lo que el motor sí levanta** | Hace falta **un nombre**, aunque sea el tuyo. Hoy hay 25 hallazgos abiertos y 0 destinatarios: un hallazgo sin dueño es un hallazgo que nadie cierra |
| **D47** | **Los 25 hallazgos de permiso ya abiertos** | **Repartirlos y cerrarlos uno por uno.** Son llaves de caja entregadas entre el 27-oct y el 1-dic; el motor las detectó bien y nadie las leyó |

---

## 10. Lo que este plan NO resuelve

- **El ingreso que nunca se registra en su origen.** Si el cobro no se captura antes de llegar a la
  caja, ningún control de la caja lo ve. Hoy está mitigado —419 de 419 movimientos vienen de un
  origen declarado— pero **el frente real es el cobro, no la caja**.
- **El conteo físico sigue siendo humano.** El motor decide cuándo y verifica el resultado; contar
  billetes no lo hace el software.
- **La complicidad de dos personas.** Hoy el riesgo medido es de una sola, y contra eso sí protege.
- **Lo anterior al 21-oct** (225 movimientos, $3,108,326.25) no es auditable y no lo va a ser.
- **Nada de esto está probado.** Es un plan: de los 12 items, **cero existen**.
- **Nada se midió en la pantalla viva** (nivel B + C). Tiempos, recorrido con teclado y lo que ve
  quien opera están **NO MEDIDOS**.

---

## 11. Definición de Terminado

- [ ] 1. Métricas (a)–(f) **remedidas**, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla
- [ ] 4. Cada invariante nuevo **roto a propósito una vez**, rojo verificado y anotado
- [ ] 5. Las reglas derogadas **tachadas en §2 del plan maestro**, no borradas, con la fecha y D42
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + roadmap de `CLAUDE.md` al día
- [ ] 7. **En prod**, o escrito por qué no y qué falta

---

## 12. Bitácora

| Fecha | Qué pasó |
|---|---|
| 2026-12-04 | Plan escrito sobre mediciones del mismo día. Hallazgo que lo ordena: el libro nuevo está encendido (834 asientos, 8 de ellos hoy) y detenido en la jornada del 27-oct por una apertura que espera una firma. Absorbe y retira el anexo «la caja que se supervisa sola» del mismo día |

---

*Medido y escrito el 2026-12-04 contra `pg-prod` en sólo lectura, `system_identifier`
7688376744939610156. Sin nombres de personas: el repositorio es público.*
