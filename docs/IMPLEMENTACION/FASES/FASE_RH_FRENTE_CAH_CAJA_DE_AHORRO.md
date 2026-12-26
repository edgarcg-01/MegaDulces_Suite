<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — está en `docs/IMPLEMENTACION/FASES/FASE_RH_FRENTE_CAH_CAJA_DE_AHORRO.INDICE.md`, que NO se versiona.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Si falta, generalo con `npm run docs:indices`.

<!-- INDICE-AUTO:FIN -->
# Fase RH · frente CAH — La caja de ahorro sale del Excel

> **Frente de la fase RH**, no una fase nueva. El tablero tiene **14 fases 🔨** y creció **+9 en 30
> días** (medido 2026-12-10 con `node .claude/skills/pm/tablero.js`): abrir una fase más sería
> empeorar justo lo que el método quiere frenar. La caja de ahorro **es** RH —se descuenta de la
> nómina, se le paga a una persona del padrón y la lleva el mismo equipo— y comparte el padrón,
> `hr.*` y el frente [`NE`](FASE_RH_FRENTE_NE_NOMINA.md). Por eso cuelga de RH y **no agrega fila al
> roadmap**.
>
> ⛔⛔ **Este repositorio es PÚBLICO.** Acá no entran importes de dinero, saldos, sueldos, nombres de
> personas ni cuentas bancarias. Conteos, porcentajes y la mecánica, sí. Las cifras del fondo y el
> padrón de ahorradores van al **anexo privado** (`ANEXO_CAH_LEVANTAMIENTO`, fuera del repo), igual
> que en NE.

```
OBJETIVO: que el ahorro y los préstamos del personal dejen de llevarse en un libro de Excel que
          imputa los descuentos en vez de registrarlos, y pasen a un libro con saldo por persona
          que cuadre contra el banco.
MÉTRICA:  descuentos semanales REGISTRADOS (con quién, cuándo y contra qué documento), sobre el
          total de descuentos del ciclo
          PARTIDA (2026-12-10, sobre el libro de Excel): 0 % — las 50 columnas de semana de las
               dos rejillas (≈19,400 celdas) no se capturan: una fórmula las da por hechas si la
               fecha de la semana ya pasó
          HOY (2026-12-10, con [CAH.0.1] ya en prod): 100 % DEL DATO QUE LLEGA, hasta el 23-oct —
               149 ahorradores, cada descuento con su recibo, su semana y su importe, y el
               conjunto cuadrando contra el pasivo contable con razón 1.0033 (§1.3)
          ⚠️ LO QUE FALTA NO ES CAPTURA, ES INGESTA: el desglose no se sincroniza desde el
               30-oct (hecho 30), así que las últimas ~6 semanas del ciclo no están. La métrica
               no se declara cumplida hasta que la ingesta se reanude.
          META: 100 % del ciclo, con el saldo de cada persona recorrible hasta su documento
          ⭐ CÓMO (corregido el 2026-12-10, §1.2): el descuento NO hay que capturarlo. Ya está
               registrado en el recibo de nómina, con concepto e importe por persona; lo que
               faltaba era publicarlo por vista. La métrica se cumple DERIVANDO, no tecleando.

          2ª métrica (ya medible en prod hoy, y es la que vale dinero):
          dispersiones de caja de ahorro bien CLASIFICADAS en el banco
          PARTIDA (2026-12-10, pg-prod sólo lectura, clúster 7688376744939610156): 35 % —
               34 movimientos de 2026 dicen «caja de ahorro» y sólo 12 están en la categoría
               `caja_ahorro`; 21 están como `nomina` y 1 como `cobranza`
          HOY (2026-12-10, después de aplicar la migración, leído del mismo clúster):
               ✅ 100 % — los 34 están en `caja_ahorro`, 22 de ellos con
               `category_reason = 'CAH.0.0…'`, y 0 movimientos cayeron en `caja_ahorro` sin
               decirlo su concepto (control de falso positivo)
          META: alcanzada; la sostiene la regla `priority 56` con su prueba negativa
CAPA TOPE: C0 (no se sube de capa hasta que el ahorrador tenga llave y el saldo de arranque tenga
           testigo)
ÁREA:      RH
DUEÑO:     <por asignar — PM>
ESTADO:    🔨 (R0 ✅ en prod; el resto del frente espera las decisiones D1…D7 y el padrón)
```

---

## 0. Ficha — antes de la primera línea de código

| | |
|---|---|
| **Acto** | Registrar el ahorro, el préstamo y la entrega de cada ahorrador en un libro con saldo propio que cuadre contra el banco. |
| **Quién** | **RH** da de alta, cambia la cuota y da de baja (oficina, escritorio) · **Tesorería** aplica la semana y paga la entrega (oficina) · **Contabilidad** registra el pasivo · **el ahorrador** consulta su estado de cuenta (teléfono, sin capacitación). Cuántas personas por papel: **NO MEDIDO** (D4). |
| **Cuándo** | El ciclo corre de enero a diciembre, en 50 semanas de viernes a viernes. **La única ventana limpia de arranque es la semana 1 del ciclo**: entrar a mitad obliga a cargar saldos de arranque persona por persona. |
| **Tamaño** | **Grande** por §A.5: toca más de un módulo (RH, Finanzas, Contabilidad), escribe dinero, lo usa gente fuera del equipo, es irreversible para el ahorrador y necesita migración de saldos. → ficha firmada antes de código. |
| **Datos** | El descuento **no existe hoy como dato**: se imputa. La fuente real futura es la nómina (frente NE, hoy en Access). Testigos externos: el **estado de cuenta del banco** (lo que se dispersó y lo que se depositó) y el **pasivo contable** de caja de ahorro en ContPAQi. |
| **Heredado** | `cashbook` (libro de partida doble, LE.1): ya tiene cuentas con `holder_kind='empleado'`, asientos con consecutivo sin huecos y cadena de hashes, idempotencia por evento y autorización a cuatro ojos · `hr.*` y el padrón de NE · `finance.bank_*` y las reglas de clasificación de CB · el armador contable de CP8. |
| **Decisiones** | D1–D7 de §5. Lo que este frente **no** puede resolver solo: la llave del ahorrador (la debe NE/RH) y la regla de interés (la debe Dirección). |
| **Rebanadas** | R1 saldo y libro · R2 descuento semanal · R3 préstamo · R4 entrega de fin de ciclo · R5 estado de cuenta del ahorrador. |
| **Pruebas** | Un ciclo completo simulado en copia con el padrón real y una semana de descuentos; reverso de una semana aplicada; una baja a mitad de ciclo; un préstamo que se salda antes de tiempo. Simulacro con RH **antes** del arranque del ciclo. |
| **Firma de Edgar** | **pendiente** |

### 0.1 Ficha de `[CAH.1.1b]` — el envío semanal al fondo (tamaño **grande**, firmada por Edgar el 2026-12-16)

Medido en prod antes de escribirla (sólo lectura, 2026-12-16): desde febrero, lo que sale al fondo cada semana es
**exactamente el ahorro (056)** de esa semana, sin los abonos al préstamo (057); desde noviembre la salida ya no es una
transferencia sino un **cheque cobrado en efectivo** cuyo concepto no dice caja de ahorro y que Finanzas tiene clasificado
como nómina; y hay semanas sin salida encontrada (un mes entero sin estado de cuenta cargado y algunas sueltas).

| | |
|---|---|
| **Acto** | Tesorería registra que lo retenido de una semana ya salió al fondo: une la semana registrada con su salida del banco, y el fondo deja de deberla. |
| **Quién** | Tesorería registra (con la llave de registrar la semana, `HR_CAJA_AHORRO_ASENTAR`: mismo papel y mismo flujo). RH lo ve en Socios; Finanzas, en el cuadre. Deshacerlo: pide una persona y firma otra. |
| **Cuándo** | Cada semana, cuando entra el estado de cuenta (la salida llega del mismo día del pago a unos días después). |
| **Tamaño** | **Grande** por §A.5 (dos papeles, escribe dinero y cambia un dato que otra pieza ya lee; con duda se toma el de arriba). Sin veda: no es un evento en vivo. |
| **Datos** | La semana registrada en el libro y el estado de cuenta del Santander (`finance.bank_movements`), que es el testigo externo. Sin tabla nueva: el asiento `envio_fondo_ahorro` va al libro y lleva en `meta.movimiento` el movimiento del banco que lo atestigua. |
| **Heredado** | La regla pura del asiento (`envioAlFondoDeCajaAhorro`), el evento en el catálogo del libro, la clasificación del banco `[CAH.0.0]`, la pantalla de semanas y la reversa de dos firmas de `[CAH.1.3]`. |
| **Decisiones** | **D1 ⬜ abierta** — ¿quién presta, el fondo o la empresa? Hasta contestarla, el envío se une **sólo contra el ahorro** y lo del préstamo se dice «sin envío conocido», nunca diferencia; frena `[CAH.1.4]` y se contesta antes del ensayo. **D2 ✅** la Suite **propone** la salida (importe exacto del ahorro, de 0 a 10 días después del pago) y Tesorería la confirma; con dos salidas posibles, elige Tesorería; la Suite nunca la une sola. **D3 ✅** sólo semanas ya registradas en la Suite, del ensayo en adelante; no se rellena 2026 hacia atrás. **D4 ✅** reclasificar el cheque unido como caja de ahorro en Finanzas, en rebanada aparte (R3). |
| **Rebanadas** | **R1** dominio y API: la propuesta pura, la lectura de semanas con su envío, registrar y deshacer el envío, el libro que cuenta lo enviado en su suma cero, y prueba contra Postgres real · **R2** pantalla: el envío por semana en Caja de ahorro y «Enviado al banco» medido en Socios · **R3** la reclasificación en Finanzas (D4) · **Proceso**: un paso nuevo en el guion del ensayo `[CAH.4.1]`. |
| **Pruebas** | Contra base real, cada una con su mutación en rojo: une un envío, el doble clic no duplica, un cheque a dos semanas se rechaza, importe distinto, movimiento de entrada, anterior al pago, dos cheques del mismo importe no se proponen solos, semana sin registrar, deshacer y volver a registrar, la semana con envío no se deshace por debajo, el libro cuadra con lo enviado y otro tenant. Testigo: el estado de cuenta del Santander. |
| **Firma de Edgar** | ✅ 2026-12-16: «sí, firmo D2 a D4 y grande; arranca R1». D1 queda abierta. |

---

## 1. Qué problema resuelve

El libro vigente es un `.xlsx` de 5 hojas (`DESCUENTO`, `PRESTAMO`, `RETIRO`, `ESTADO DE MOV`,
`ENTREGA`) con ~30,300 celdas con fórmula. **Medido el 2026-12-10 leyendo el XML del archivo**, no
estimado:

| # | Hecho | Qué significa |
|---|---|---|
| 1 | Las **50 columnas de semana** de las dos rejillas son `IF(fecha_de_corte >= fecha_de_la_semana, cuota, 0)` | **El descuento no se registra: se supone.** Una incapacidad, una baja, una semana sin saldo o un descuento parcial son invisibles por construcción |
| 2 | **7 fórmulas clave apuntan a columnas con 0 celdas con dato** (interés por persona, % de participación, % de interés del préstamo, cantidad entregada, saldo bancario acumulado, ingresos y egresos por semana) | Interés 0, saldo que no acumula y resumen semanal en ceros **en cuanto el archivo recalcule**. Hoy la pantalla muestra el valor en caché de cuando las fórmulas apuntaban bien |
| 3 | **91 de 240 rótulos** del archivo no los muestra ninguna celda; varias cabeceras guardan el índice del texto en vez del texto | Se perdieron en pantalla conceptos del negocio: tasa anual/semestral/mensual/semanal/diaria, disponible, diferencia, aval activo, inactivo por incapacidad |
| 4 | La columna rotulada **SUCURSAL** del padrón contiene 154 fórmulas de importe, y las otras cuatro hojas leen la sucursal de ahí | Un rótulo que dice algo distinto de lo que muestra, propagado a todo el libro (ley 12) |
| 5 | **0 validaciones, 0 protecciones de hoja** en las 5 hojas; el estatus se compara contra el texto literal `"SI AHORRA"` | Un acento o un espacio pone el ahorro activo de una persona en cero, sin aviso |
| 6 | **0 registros de quién y cuándo**: ningún abono tiene folio, fecha de captura ni autor; cancelar es borrar el renglón | Ley 3: lo asentado no se edita ni se borra. Hoy sí |
| 7 | Las capacidades no concuerdan entre hojas (`$B$4:$B$200`, `$B$4:$B$158`, `$A$5:$A$163`, `A2:A1000`, `O2:P4461` para los mismos datos) | A partir de cierta persona, existe para unas hojas y no para otras, en silencio |

### 1.1 Lo que el banco ya sabe — y lo que no (pg-prod, sólo lectura, 2026-12-10)

Medido con `database/scripts/medir-caja-de-ahorro.js` sobre el clúster `7688376744939610156`, con
el estado de cuenta de 2026 cargado completo (68,910 movimientos, 1-ene → 10-dic). Sin importes,
porque el repo es público; están en el chat de la sesión y en el anexo privado.

| # | Hecho medido | Qué significa |
|---|---|---|
| 8 | **34 movimientos de 2026 dicen «caja de ahorro», y los 34 son SALIDAS. Entradas: 0** | El banco ve salir el dinero y **nunca verlo entrar** — el ahorro entra por descuento de nómina. El único registro del ingreso es el Excel, que lo imputa. **No hay testigo externo del lado que entra** |
| 9 | **Sólo 12 de los 34 (35 %) están en la categoría `caja_ahorro`**; 21 quedaron como `nomina` y 1 como `cobranza` | La caja de ahorro carga a un **pasivo** y la nómina no: el 65 % del dinero se está contabilizando por la cuenta equivocada (ley 12 y CP8) |
| 10 | Los 12 bien clasificados son de **enero a junio**; los 21 mal clasificados, de **abril a octubre** | La regla de clasificación existe (hay 1 regla que nombra el concepto) y **dejó de atrapar**. Nadie se enteró |
| 11 | Las dispersiones son **semanales y llevan el número de semana en el concepto** (`N4`, `N10`, `NOM 43`…), y cubren **30 semanas distintas**, del 12-ene al 30-oct | Hay un testigo externo semanal, con llave natural: **la semana**. Es exactamente lo que el libro necesita para cuadrar (ley 4) |
| 12 | Nada después del **30-oct**: faltan las últimas ~6 semanas del ciclo, y ~20 semanas del ciclo no aparecen en el banco | **NO MEDIDO** si no se dispersaron, si salieron por otra cuenta o si el concepto cambió de texto. Es el primer item de C0 |
| 13 | `cashbook` está **vivo en prod**: 44 cuentas y 1,031 asientos (15-oct → 10-dic), ya con cuentas por **sucursal** y por **ruta**, y el `CHECK` de la tabla **ya admite `holder_kind='empleado'`** | El libro que este frente necesita no hay que construirlo ni modificarlo: hay que **usarlo** |
| 14 | `hr.employees`, `hr.person_aliases` y `hr.payroll_periods` están en **0 filas**; el padrón que sí existe es `hr.person_site_profiles` (387 personas, 186 activas) y `identity.users` (1,299) | La llave del ahorrador **todavía no existe en `hr`**. Era el bloqueo que se daba por insalvable — hasta el hecho 20 |

### 1.2 Lo que apareció al buscar el testigo del saldo (pg-prod, sólo lectura, 2026-12-10)

> Esta tanda se midió para contestar una sola pregunta: **¿existe en algún sistema el saldo por
> persona, o sólo en el Excel?** La respuesta cambió el orden del frente, así que va entera.

| # | Hecho medido | Por qué importa |
|---|---|---|
| 15 | ContPAQi tiene **4 cuentas contables afectables** de caja de ahorro: el pasivo `CAJA DE AHORRO EMPLEADOS` (SAT 205.02), la cuenta bancaria del fondo (102.01) y dos de préstamo (107.05 y 205.02) | El circuito **sí está contabilizado**, y con la estructura correcta: pasivo para lo que se le debe a la gente, activo para lo prestado |
| 16 | El libro mayor del pasivo cubre **107 meses** (2018-01 → 2026-12) sin huecos | Hay serie histórica completa para contrastar cualquier saldo de arranque que RH entregue |
| 17 | ⛔ **El pasivo NO acumula: de marzo a noviembre de 2026, cargos = abonos al peso, todos los meses.** Y su `saldo_ini` es **por EJERCICIO**, no por mes (un valor por año, constante en los doce; cambia de año a año) | **El pasivo contable mide el FLUJO, no el fondo.** Lo que entra sale el mismo mes. Descarta la opción (b) de D7 como árbitro del saldo: no se puede cuadrar un acumulado contra una cuenta que se salda sola |
| 18 | ⛔ **La contabilidad no sabe de quién es cada peso**: 36–50 líneas de póliza **por mes** para ~188 personas; `referencia` viene vacía en 918 de 927 líneas de 2025-2026 y `concepto` en **927 de 927** | El detalle por persona **no está en la contabilidad**. Las líneas son totales por póliza de nómina |
| 19 | El fondo **se salda cada año**: los saldos iniciales de ejercicio son residuos de cuatro cifras frente a un flujo anual de siete, y en **diciembre de 2026 ya se están registrando las entregas** | Confirma que el ciclo es **anual y cierra en diciembre**. Es el dato que le pone fecha a D6: la ventana para arrancar en la Suite es el ciclo nuevo |
| 20 | ⭐⭐ **El descuento por persona SÍ existe en prod**: `contpaqi_nom.add_nomina_detalle`, **2,060,165 filas** con `clave`, `concepto` e `importe` por línea de recibo, unida a `add_nomina` (288,424 recibos) que trae `numempleadorec` y las fechas del periodo | **R1 deja de estar bloqueado.** El saldo por persona no hay que capturarlo ni cargarlo del Excel: se **deriva** del recibo de nómina, que es el documento donde el descuento realmente ocurre (ley 1) |
| 21 | El padrón de nómina existe y está publicado: `contpaqi_ods.v_nomina_empleado`, **1,741 personas**, de ellas **188 en estado `A`** — contra **186 activas** en el padrón de asistencia | La llave del ahorrador es `employee_code`. No hay que esperar a que `hr.employees` se llene, y los dos padrones coinciden en orden de magnitud (⚠️ que calcen **persona por persona** está **NO MEDIDO**) |
| 22 | ⚠️ Lo que falta no es el dato sino **la vista**: las únicas dos vistas publicadas (`v_nomina_empleado`, `v_nomina_pago_periodo`) exponen el total de deducciones, **nunca el desglose por concepto**; y la cuenta de sólo lectura **no puede leer `contpaqi_nom.*`** (los 129 objetos dan `leer=NO`) | Es exactamente el trabajo que la ley 1 manda: publicar por vista, sin importer. Es `[CAH.0.1]` |
| 23 | ⛔ Las PK del ODS de nómina incluyen `_repo` (`add_nomina (guiddocument, _repo)`), o sea que trae **más de un repositorio de ContPAQi** — y las dos vistas hermanas **no lo exponen** | Unir sólo por el guid **duplicaría** cada recibo presente en dos repos. Y que las vistas hermanas estén mezclando empresas queda **NO MEDIDO**: desde ellas no se puede ver |
| 24 | ⚠️ `add_nomina_detalle` pesa **590 MB** y **no tiene índice por `guiddocument`** (su PK es `(iddetalle, _repo)`) | Recorrer el desglose entero es un seq scan. El índice que lo arregla es un `CREATE INDEX CONCURRENTLY` sobre 590 MB: no entra en una migración (skill `entrega` §5), va aparte y fuera de horario hábil |

### 1.3 Lo que se midió **con la vista ya aplicada en prod** (2026-12-10)

| # | Hecho medido | Por qué importa |
|---|---|---|
| 25 | ⭐⭐ **La caja de ahorro tiene código propio en el recibo**: `056 Caja de ahorro` (141,553 líneas, 611 personas, 2017→2026) y `057 Préstamo caja de ahorro` (51,108 líneas, 391 personas) | El ahorro y el préstamo **ya vienen separados en el documento**. No hay que inferir nada: el concepto los distingue, con código estable desde 2017 |
| 26 | ⭐⭐ **El saldo por persona se recorre hoy**: en 2026 hay **149 ahorradores** con descuento `056`, con su fecha y su importe por semana | Es la métrica del frente, cumplida por derivación. Ya se puede decir cuánto lleva ahorrado cada persona y contra qué línea de qué recibo |
| 27 | ⭐⭐ **CUADRE DE TRES VÍAS, CERRADO**: la suma de los descuentos `056` de un repositorio contra los **abonos del pasivo contable** del mismo periodo (ene–oct 2026) da **razón 1.0033** — 0.33 % de diferencia | El testigo es **independiente**: sale de la contabilidad, no de la nómina. Ley 4 cumplida: la suma, el documento de cada persona y un testigo externo. ⛔⛔ **CORREGIDO el 2026-12-11 (hecho 53)**: ese 1.0033 estaba inflado por una semana cargada dos veces; la razón real es **0.9801**, y el otro repositorio da **0.9807**. |
| 28 | ⛔⛔ **El ODS trae TRES repositorios y sumar sin filtrarlos DUPLICA**: `12677b5d` y `1c7bf869` traen **las mismas 149 personas** con importes casi iguales (149 de 149 difieren menos de $2,000; promedio de diferencia, tres cifras), y `d112b0ed` está congelado en nov-2025. Sumar los dos vivos da **razón 2.64** contra el testigo; filtrar uno da **1.0033** | ⭐ **Afinado el mismo día por §1.4 (hechos 32–34)**: sí son **dos bases de empresa distintas** —no comparten ni un `guiddocument`— pero con **los mismos recibos re-llaveados**, y la tercera es copia congelada de una de ellas. ⛔ **Toda suma sobre esta vista filtra por `source_repo` o miente por el doble.** `12677b5d` es el que cuadra |
| 29 | ⛔⛔ **Las dos vistas hermanas no exponen `_repo`** (`v_nomina_empleado`, `v_nomina_pago_periodo`), así que **suman los tres repositorios sin que se pueda ver** | Cualquier importe sacado de `v_nomina_pago_periodo` está inflado y **no hay forma de notarlo desde la vista**. Es un defecto que excede este frente: queda declarado acá y va a `AUDITORIA_BASE_INICIAL.md` |
| 30 | ⛔⛔ **La sincronización del desglose está DETENIDA desde el 30-oct-2026**: las **2,217,735** filas tienen el **mismo** `_synced_at`, y el último pago con desglose es del **23-oct**. La cabecera, en cambio, llega al **4-dic**: hay **1,278 recibos sin desglose** | 41 días sin sincronizar. ⚠️ **Y el banco se corta el mismo día** (hecho 12, nada después del 30-oct): dos fuentes distintas, la misma fecha. Ya no parece casualidad — apunta a la ingesta, no al negocio |
| 31 | ⚠️ Mi primer cuadre dio **163 % de diferencia** porque el filtro `concept ~* 'CAJA DE AHORRO'` **también atrapa «Préstamo caja de ahorro»**, y porque sumaba los dos repositorios | Queda escrito como lección, no como anécdota: es el mismo modo de fallar que `[CAH.0.0]` —el texto parecido no es el mismo concepto—, y lo destapó el testigo externo, no la lectura del SQL |

### 1.4 Qué son los tres repositorios, y cuál manda (`[CAH.0.1c]`, pg-prod sólo lectura, 2026-12-10)

| # | Hecho medido | Por qué importa |
|---|---|---|
| 32 | ⭐⭐ **Son copias, probado por llave y no por parecido**: de los **5,112** pares (persona, fecha de pago) con descuento `056` en 2026, **5,108 están en los dos repositorios vivos** y **4,986** con el importe **idéntico**. Sólo 4 pares existen en uno solo | Cierra la duda de si eran dos nóminas distintas (dos razones sociales pagando a la misma gente). No lo son: **es el mismo recibo, dos veces** |
| 33 | ⛔⛔ **`12677b5d` y `1c7bf869` no comparten NI UN `guiddocument`** (92,068 y 103,064 documentos, intersección **0**), mientras que los **92,014** de `d112b0ed` son **exactamente los mismos** que los de `1c7bf869` | Son **dos bases de empresa de ContPAQi** con los mismos recibos re-llaveados, más una **copia congelada** (último pago 2025-11-07). Por eso deduplicar por `guiddocument` **no sirve**: hay que elegir repositorio |
| 34 | **Cobertura**: los dos vivos llegan al 2026-10-23; `12677b5d` arranca el **2017-12-29** (212 documentos en 2017) y `1c7bf869` el **2017-01-06** (11,277). En 2026, `12677b5d` trae **9,490** documentos contra **9,296** | El vigente es el **más completo en lo reciente** y el **más pobre en 2017**. ⛔ Antes del 2017-12-29 el dato por esta vía **no existe**: se declara NO MEDIDO, no se rellena con la otra empresa |
| 35 | ⚠️ **Diferencia medida y NO explicada**: entre los dos repositorios vivos hay **2.3 %** de diferencia en el ahorro de 2026 — 122 pares con importe distinto y 194 documentos de más en `12677b5d` | Es lo que separa el **1.0033** del **0.9807** contra el mismo testigo. Ninguno de los dos cuadra exacto: queda anotado para que nadie lo descubra dos veces |
| 36 | ⛔⛔ **`VERDAD_ABSOLUTA` §40.8 midió bien y concluyó mal**: decía que ContPAQi «dejó de guardar cada pago tres veces el 2026-10-30». Los **tres** repositorios tienen el mismo `_synced_at` —**2026-10-30**— y la cabecera de **uno** siguió llegando hasta el 4-dic | La triplicación **no se cortó: se cortó la ingesta de las copias**. Creer lo contrario lleva a sumar el dato nuevo tal cual, y en cuanto la ingesta se repare vuelve el doble. Corregido en `VERDAD_ABSOLUTA` §40.8b |

⚠️ **NO MEDIDO, declarado:** cuál de los tres alimenta la cabecera después del 2026-10-30. Las
vistas hermanas no exponen `_repo` (hecho 29), así que no se puede saber sin exponer la columna.

---

**Y ya no es un problema sólo de RH: el dinero de la caja de ahorro ya cruza la Suite y descuadra.**
Medido antes, por otras sesiones, y citado acá sin importes (están en los docs internos):

- **Caja General**: un paquete de caja de ahorro contado en un arqueo *se fue sin registro* y es la
  mayor parte de la diferencia de un corte (`FASE_CGS_SUPERVISION_DE_CAJA.md`, CGS.51, 2026-10-22).
- **Contabilidad**: ese mismo dinero entró clasificado como «115 ABONO A CLIENTES»
  (`FASE_CGS…`, CGS.43), cuando la caja de ahorro **carga a un pasivo** y el armador de CP8 hoy
  sólo acepta gasto `52*` y la rechazaría (`FASE_CP8_ATERRIZAJE.md` §Los demás egresos).
- **Bancos**: en el libro de bancos que se está retirando, la caja de ahorro comparte código con la
  compra de vehículos y los pagos a personas (`FASE_CB_CONCILIACION_BANCARIA.md` §0, ADR sobre el
  workbook de bancos).
- **`VERDAD_ABSOLUTA.md`**: el renglón de caja de ahorro de matriz 00 figura **«sin testigo de
  origen»**.

> **La conclusión, dicha como conclusión:** la caja de ahorro es hoy el único dinero de la empresa
> que **se mueve por tres sistemas y no tiene libro propio en ninguno**. No es un Excel que molesta:
> es un pasivo con el personal cuyo saldo por persona no se puede recorrer hasta su documento.
>
> ⭐⭐ **Corregido el mismo día, por la tanda §1.2:** «no se puede recorrer» describía dónde se
> había buscado, no lo que hay. **El documento existe**: es el recibo de nómina, y su desglose por
> concepto está en prod con 2 M de líneas (hecho 20). Lo que falta es publicarlo por vista. El
> frente no arranca cargando saldos de un Excel en blanco: arranca **derivando** el saldo del
> documento donde el descuento realmente ocurrió.

---

### 1.5 Dónde cabe el ahorro en `cashbook` (`[CAH.0.3]`, pg-prod sólo lectura, 2026-12-10)

| # | Hecho medido |
|---|---|
| 37 | `cashbook` tiene **44 cuentas** en prod, de clases `fisica`, `por_rendir`, `puente`, `sistema`, `transito` y `contrapartida`, con titular `ninguno`, `sucursal` o `ruta`. **Ninguna con `holder_kind` de empleado**: la fábrica `CUENTA.custodia`, que ya existe en el contrato y lo usa, **nunca se ejerció en prod** |
| 38 | La restricción, leída del catálogo: `cashbook_cuenta_fisica_no_negativa` obliga a que una cuenta de clase `fisica`, `custodia` o `transito` **no admita saldo negativo**, y `cashbook_saldo_no_negativo` lo vuelve a exigir sobre el saldo. ⭐ Eso confirma el hallazgo con el que se abrió el item: **el ahorro y el préstamo no caben en la misma cuenta** |
| 39 | `holder_kind` es **`text` sin enumeración ni `CHECK` de valores** (sólo `cashbook_cuenta_titular`, que exige que el titular esté puesto si y sólo si la clase de titular no es «ninguno»). El valor «empleado» es admisible **sin migración** |
| 40 | **No hay endpoint para crear una cuenta.** El patrón de la casa es abrirla **cuando la regla la necesita**, con `cashbook.open_account(jsonb)`, desde la forma que publica el contrato (`CUENTA.*`). Las fijas viven en `CUENTAS_FIJAS`; las de ruta y las de custodia nacen solas |
| 41 | El universo no es el padrón: **149 ahorradores en 2026**, pero sólo **102** con descuento en octubre, **28** dejaron de aparecer antes de julio y **88 de los 149** siguen activos en el padrón de nómina. Los códigos de los 149 pasan el `CHECK` de forma del código de cuenta y **ninguno choca** con las 44 cuentas vivas |
| 42 | ⛔ **Una cuenta de `cashbook` es INMUTABLE**: no se corrige ni se borra, ni como `postgres`. Lo único que se le puede hacer es cerrarla |

> **La decisión que sale de 41 + 42, y que no es de Edgar:** **no se siembra nada.** Una migración
> que abriera las 149 cuentas dejaría **61 cuentas inmutables de personas que ya no trabajan acá**,
> y lo haría antes de que exista el acto que las usa. Las cuentas **nacen en el alta** (`CAH.1.1`),
> una por persona, cuando el acto la necesita — que es como ya nacen las de ruta y las de custodia.
> Lo que este item entrega es **la forma**, no las filas.

---

### 1.6 Dónde vive una regla con vigencia (`[CAH.0.4]`, pg-prod sólo lectura + ensayo con rollback, 2026-12-11)

| # | Hecho medido |
|---|---|
| 43 | **Nueve** tablas de la base ya llevan vigencia, con **tres convenciones de nombre distintas** (`valid_from/valid_to` ×6, `starts_on/ends_on` ×2, `vigente_desde/vigente_hasta` ×1). No hay primitivo compartido: cada frente inventó el suyo (ley 9, deuda con nombre) |
| 44 | ⛔ **Ninguna de las nueve impide que dos reglas valgan a la vez**: restricciones `EXCLUDE` en toda la base, **cero**. Las dos que tienen un único con fecha lo tienen sobre *(tenant, código, inicio)*, que **no** impide el solape — dos filas con distinto inicio y sin fin conviven, y nada dice cuál rige |
| 45 | `btree_gist` —lo que un `EXCLUDE` así necesita— está **en la imagen y sin instalar** (1.8, PostgreSQL 18.7) |
| 46 | El aplicador de migraciones corre como `postgres`, y **sólo `postgres` puede crear en `hr`**: la migración sí puede crear la tabla. El esquema tiene 26 tablas, todas con `tenant_id` y RLS forzado |
| 47 | ⭐ **Ensayado en prod dentro de una transacción que terminó en `ROLLBACK`**: el `EXCLUDE` rechazó el solape nombrándose, otro plazo entró sin problema y una sucesión cerrada (una regla termina, la siguiente empieza al día siguiente) también. Al deshacer **no quedó ni la tabla ni la extensión** |
| 48 | ⚠️ **`FORCE ROW LEVEL SECURITY` no alcanza a un superusuario.** Se midió porque el código decía lo contrario: con una fila de otro tenant y RLS forzado, `postgres` la cuenta igual. `FORCE` somete al **dueño** sólo cuando el dueño no es superusuario. Importa para cualquier control que cuente filas desde una migración |

> **La decisión, y es de diseño:** la tabla **nace vacía y eso es lo correcto**. Los valores son
> **D3**, que Dirección no firmó. Lo que no depende de D3 —la forma y el invariante— entra ahora;
> cuando D3 llegue son filas, no una migración de estructura. Y **la tasa no viaja sola**: lleva
> obligatoriamente su base (`del_plazo`, `semanal` o `anual`), porque un 3 % sin decir sobre qué
> son tres reglas distintas (ley 2).
>
> ⛔ **Lo que queda afuera a propósito**: la **cuota semanal**, que es del ahorrador y cambia
> persona por persona (es un acto de `CAH.1.1`, no una regla del fondo), y el **interés de cierre
> de ciclo**, cuya *forma* es desconocida — puede no ser una tasa sino un reparto. No se adivina.

---

### 1.7 El grano del descuento, y la llave que no sirve (`[R2]`, pg-prod sólo lectura, 2026-12-11)

| # | Hecho medido |
|---|---|
| 49 | **El descuento es semanal de verdad, no por calendario**: el periodo del recibo dura siete días corridos y **empieza en sábado** (una sola excepción en todo 2026). El libro de Excel lo llamaba «de viernes a viernes»: la semana del recibo va de sábado a viernes |
| 50 | ⭐ **La llave natural del descuento es única**: *(recibo, persona, concepto)* no se repite ni una vez en todo el repositorio. El concepto de ahorro aparece a lo sumo una vez por recibo |
| 51 | ⛔⛔ **…y aun así no alcanza.** En 2026 hay **122 casos** de una persona con **dos recibos** con descuento en la misma semana. Los dos traen **el mismo importe, el mismo tipo de nómina y la misma fecha de pago**: no son dos descuentos, es el mismo recibo dos veces. Asentar uno por recibo le cobraría doble a 122 personas |
| 52 | **Caen todas en una sola semana**, la del 13 de junio: esa semana tiene **402 recibos para 201 personas** —el doble exacto—, y los dos ejemplares comparten hasta la marca de carga. Fue una carga repetida, no un reproceso ni una corrección. Abierto como `AUD-DAT.41`, que excede a este frente |
| 53 | ⛔⛔ **Eso invalida la cifra con la que se cerró `[CAH.0.1]`.** La razón **1.0033** contra el pasivo contable estaba inflada por esa semana: descontándola da **0.9801**, y el otro repositorio da **0.9807**. Los dos **coinciden**, y la diferencia del 2.3 % que D8 declaraba sin explicar **era este defecto** |
| 54 | La ventaja de cobertura de `12677b5d` **sí sobrevive** al descuento: 10,539 recibos únicos de 2026 contra 9,271. O sea que sigue siendo el más completo, pero **no el que mejor cuadra** |

> **Lo que esto le cambia a R2, y es la razón de medir antes de escribir:** el descuento **no se asienta por
> recibo**. Se asienta por **(persona, semana, concepto)**, tomando un solo importe cuando el repositorio trae
> el recibo repetido. Si dos ejemplares de la misma semana trajeran importes distintos, eso **no se promedia ni
> se elige**: se detiene y se declara, porque ahí ya no hay forma de saber cuál es el bueno.

---

### 1.8 La llave de la semana y la regla que detiene (`[CAH.1.2]`, pg-prod sólo lectura, 2026-12-11)

| # | Hecho medido |
|---|---|
| 55 | ⛔⛔ **Los periodos del ODS se solapan: `period_from` NO identifica la semana.** En toda la historia hay **5 semanas de calendario con dos periodos distintos**; la de 2026 es 2026-03-07..03-13 (171 renglones, 138 personas) con un tramo de **4 días** adentro, 2026-03-10..03-13 (1 renglón, 1 persona). Hoy **nadie está en los dos**, pero con `period_from` como llave quien cayera en ambos recibiría **dos descuentos en una sola semana**. Por eso la llave es **el sábado de la semana de calendario**, no el inicio del periodo. |
| 56 | ⭐⭐ **En qué se diferencian las copias, exactamente**: de los **471 grupos** *(persona, semana, concepto)* con más de un renglón, **los 471** coinciden en importe, fecha de pago, tipo de nómina, periodicidad y periodo. Lo único que cambia es `payroll_doc`, y en **470 de 471** también `synced_at`. O sea: **siempre es el mismo recibo recargado**, nunca dos recibos distintos. |
| 57 | **No es una semana, son tres y siete personas**: duplicadas al 100 % las semanas **2023-06-03**, **2023-06-10** y **2026-06-13**; sueltas, 3 personas en 2020-06-06 y 1 en cada una de 2024-01-06, 01-13 y 01-27. Corrige el alcance que `AUD-DAT.41` dio por «una semana». |
| 58 | ⭐ **En nueve años no hay un solo grupo con importes distintos** (0 de 471). La regla que detiene **puede** dar rojo —probada por mutación— y el dato de hoy **no la dispara**: no es una compuerta ciega ni una que frene la operación. |
| 59 | **El dinero del descuento no lleva desglose de impuestos**: `amount_taxed` y `amount_exempt` son **0 en los 7,220 renglones** de 2026; el importe es **siempre positivo** (056: $100 a $2,000 · 057: $8 a $1,154.84) y **ningún renglón trae más de dos decimales**. Convertir a centavos no redondea nada (ley 2). |
| 60 | ✅ **La función, ejercida contra el dato real**: `derivarSemanaDeAhorro` corrió sobre los **60,457 renglones** de `12677b5d` (435 semanas, 2018-01-13 a 2026-10-17) y produjo **59,986 asientos, 471 copias descartadas, 0 conflictos** y **$19,952,565.80**. Un **testigo SQL independiente**, que no comparte una línea de código, da **los mismos tres números al centavo** (ADR-059). |

### 1.9 Cómo escribe el libro, y las dos trampas que tiene (`[CAH.1.2]` C2, pg-prod sólo lectura, 2026-12-11)

| # | Hecho medido |
|---|---|
| 61 | ⭐⭐ **La llave de idempotencia YA EXISTE y no hubo que inventar nada** (ley 9): `cashbook.entries` tiene un índice único por *(tenant, event_kind, event_ref, event_version)*. Si llega el mismo hecho con la misma huella, `_post` **devuelve el asiento que ya estaba**; si llega con otra, falla con `cashbook_evento_cambio` y obliga a reversar y versionar. El frente sólo aporta el `event_ref`: `cah:<persona>:<semana>:<concepto>`. |
| 62 | ⛔⛔ **Sin `event_hash` esa llave se vuelve un tragadero.** `_post` compara `event_hash IS NOT DISTINCT FROM`: con los dos en `NULL` concluye «es el mismo hecho» y **devuelve el asiento viejo sin un solo error**. Un importe corregido se perdería y el saldo quedaría mal sin que nadie se entere. Está probado contra la base real, no leído. |
| 63 | ⚠️ **La semana NO manda la fecha del asiento.** El `business_date` es **siempre la jornada abierta**: mandar otra falla con `cashbook_jornada_cerrada` («el ajuste va al día abierto»). La semana viaja en `value_at`, en el `event_ref` y en `meta.grano`. Hoy en prod la única jornada abierta es **2026-10-27**, y los **1,048 asientos** del libro están ahí. |
| 64 | **La contrapartida del fondo no lleva migración**: se abre al usarse, como `EGRESO:`. Meterla en `CUENTAS_FIJAS` habría roto la prueba de paridad, que exige que esa lista sea idéntica a lo que siembra la migración `20261027111930` — y esa migración ya se aplicó. |
| 65 | ⬜ **D4 está firmada pero todavía NO es un dato** (ley 5): `cashbook.authorization_rules` está **vacía**, así que hoy ningún acto pide firma por umbral. Los que la piden siempre son `ajuste`, `faltante`, `sobrante`, `apertura` y `reversa`; `caja_ahorro_semana` no es uno, y es correcto —es derivado, no discrecional—, pero **la entrega de fin de ciclo y el préstamo sí van a necesitar su renglón** cuando existan. Queda declarado, no hecho. |

### 1.10 El orquestador: dónde puede vivir y a quién se le da la llave (`[CAH.1.2]` C2b, pg-prod sólo lectura, 2026-12-11)

| # | Hecho medido |
|---|---|
| 66 | ⭐⭐ **El acto no cabe en `hr` ni en `finance`, y no es una excepción: es dónde la ley 10 lo pone.** Necesita `derivarSemanaDeAhorro` (nómina) y `semanaDeCajaDeAhorro` (libro), y los límites de Nx lo prohíben **en las dos direcciones** — medido en `eslint.config.js`: `scope:hr` sólo depende de `hr|platform|shared` y `scope:finance` sólo de `finance|platform|shared`. `scope:api` **sí** puede con las dos. Por eso el orquestador es `apps/api/src/modules/caja-de-ahorro/`. |
| 67 | **El nombre del ahorrador ya existe y es único**: `contpaqi_ods.v_nomina_empleado` trae **1,744 filas, 1,744 códigos distintos y 0 sin nombre**. Y de las **578** personas con un 056/057 en el repositorio vigente, **0** quedan sin ficha. O sea que la cuenta del libro puede nombrarse con el nombre de la persona sin inventar nada ni duplicar renglones al unir. |
| 68 | ⭐ **La ventana se lee por `period_from`, nunca por `period_to`**, y `[sábado, sábado+6]` es *exactamente* el conjunto de fechas cuyo sábado es ése. Es la consecuencia directa del hecho 55: con `period_to` las dos variantes de la semana del 2026-03-07 (`03-07..03-13` y `03-10..03-13`) caerían juntas por casualidad, no por regla, y en otras semanas se partirían. |
| 69 | ⭐⭐ **D4 se puede repartir hoy, y los roles existen con gente viva.** Medido por las **tres vías** (rol de la ficha ∪ `user_roles`, menos los `user_permissions` en NIEGA): `tesoreria` **2**, `recursos_humanos` **3**, `contabilidad` **6**, `direccion` **4**. `tesoreria` **ya tiene** `FINANCE_CAJA_VER/GESTIONAR/AUTORIZAR`. Simulado el reparto sin escribir: `HR_CAJA_AHORRO_VER` alcanzaría **19** personas y `HR_CAJA_AHORRO_ASENTAR` **12**. |
| 70 | ⚠️ **De esos 12, diez son `superadmin`** — un rol que el guard admite **por su nombre** (ADR-054), así que ya podían hacerlo todo. El reparto nuevo agrega **2 personas** (tesorería), no doce. Que `superadmin` tenga 10 personas vivas es un hecho del padrón que **excede a este frente** y no se arregla acá: se declara. |
| 71 | ⛔ **La deuda que impide llamar «entregado» al módulo (ley 13): no existe el acto que REVIERTE una semana asentada** (`[CAH.1.3]`). Hasta que exista, deshacer exige un reverso a mano en el libro. No bloquea el reparto —el asiento dice lo que el recibo dice— pero sí bloquea el cierre. |
| 73 | ✅ **El "NO MEDIDO" de C2 quedó cerrado por el CI**: `caja-de-ahorro-semana.libro-real.spec.ts` **corrió contra Postgres real y pasó — 6 casos, 102 ms** (run `48842920872`, job `CGP-D.1`). Ese job sigue rojo por lo suyo (8 de 24 archivos), y **ninguno de mis 6 casos** está entre los fallos. |
| 74 | ⭐ **El reparto, aplicado y medido en prod** (lote `1419`): `HR_CAJA_AHORRO_VER` la alcanzan **19** personas vivas y `HR_CAJA_AHORRO_ASENTAR` **12**, por las tres vías — exactamente lo que la simulación previa había dicho. La migración se niega a terminar si alguna llave no la alcanza nadie **o si las dos las alcanza la misma gente**: partirlas sólo sirve si menos gente escribe que la que mira. |
| 75 | ⚠️ **Por qué el vigía frenó el despliegue, y por qué estuvo bien**: el log de `md` del 2026-12-11 13:14:09 dice `NO_MEDIDO — hay migraciones de las que no se pudo extraer ningún objeto (p.ej. sólo GRANT o sólo INSERT): no se puede probar que el código no dependa de ellas. FRENA`. Esta migración es ese caso **a propósito** (sólo `UPDATE` sobre `role_permissions`). El titular del vigía —«el código necesita esquema que prod no tiene»— **no es lo que midió**: conviene leer el detalle antes de buscar una tabla que falta. |
| 72 | ⚠️ **Dos rojos del árbol que NO son de este frente, medidos para no atribuírmelos**: `tsc -p apps/api/tsconfig.app.json` da **1 error**, `sinTeorico` en `inventory-count.service.ts` (commit `909b83976`, `[ICR.R2d]`), y el build de la imagen de ese commit **está verde**; y `eslint` marca `Circular dependency between "api" and "finance"` en `bank-capture.binding.module.ts`, archivo **idéntico a `origin/main`** que yo no toqué. Los dos son deuda del repo. |

### 1.11 Lo que la pantalla tiene que decir, medido antes de maquetarla (`[CAH.1.2]` C3, pg-prod sólo lectura, 2026-12-11)

| # | Hecho medido |
|---|---|
| 76 | ⛔⛔ **El cuello de esta pantalla NO es la lista, es que el dato dejó de llegar.** El último recibo con caja de ahorro es de la semana del **2026-10-17** y su `_synced_at` es del **2026-10-30**: a hoy, **42 días**. Una bandeja de 26 semanas que arranca ahí **se lee como «ya no falta nada»**, que es justo el defecto que la ley 12 prohíbe. Por eso la pantalla arranca con el aviso y el contrato lleva `ultimaSemanaConDato` y `datoRecibidoEl`: sin esos dos campos, un cero y un «sin dato» son indistinguibles. Es `AUD-DAT.40`, que excede al frente |
| 77 | **El universo que la pantalla NO muestra, con su cifra**: hay **435 semanas** con dato (2018-01-13 → 2026-10-17), **60,457 renglones** y **578 personas**; la ventana es de **26 semanas** y se declara en pantalla («se muestran las semanas desde el…»). Las últimas ocho semanas van de **112 a 120 personas** y de **$62,352.81 a $69,041.21** por semana |
| 78 | ⭐ **En nueve años, 0 semanas con conflicto de importe** — y **7 semanas con el recibo recargado, 471 copias**, que la derivación descarta sola. O sea que el estado «Detenida» existe, puede dar rojo (probado por mutación en C1) y **hoy no lo dispara nadie**: la pantalla no puede quedarse sin probar ese estado sólo porque el dato no lo ofrezca |
| 79 | **Nadie se queda sin nombre**: de las **578 personas** con 056/057, **0** faltan en `contpaqi_ods.v_nomina_empleado`. La fila puede decir el nombre y no el número de empleado (regla 18) sin caer en un hueco |
| 80 | ⚠️ **Lo que tarda, medido con `EXPLAIN (ANALYZE, BUFFERS)`**: la lista de semanas **778 ms** y una semana **~490 ms** (3 pasadas: 486 / 492 / 495). Las dos las domina un `Parallel Seq Scan` sobre `add_nomina_detalle` que descarta **719,093 filas**: no hay índice por `(clave, _repo)`. ⛔ **No se creó acá**: un índice no se mete de paso en una rebanada de interfaz, y el de 100 MB ya se había declinado en `[CAH.0.5]`. Lo que cabría es uno **parcial** (`WHERE clave IN ('056','057')`, ~60 k filas), y es un item aparte |
| 81 | ✅ **La pantalla, ejercida**: `check:pantalla -- rh` la tipa con **0 errores semánticos** (eso incluye la plantilla, que `tsc` no ve) y dice **«cumple las 13 reglas»**, con **0 fallas NUEVAS** en el módulo. Sus **26 pruebas** (11 de la pantalla + 15 de cómo se dice la semana) se verificaron en rojo por **cinco mutaciones**: el universo de la cifra (sumar todas las semanas, no sólo las pendientes) · el permiso (dar el botón a todos) · el doble clic (quitar el guardia) · el vacío (una sola pista para «sin dato» y «nadie ahorró») · el texto que avisa que no se deshace |
| 82 | ⛔⛔ **Y aun así la pantalla tiró el build de `main`, porque esas dos compuertas son ciegas a un ELEMENTO desconocido.** Escribí `<p-confirmDialog />` donde el selector es `<p-confirmdialog />` (así lo escriben las **45** veces que el repo lo usa; mi forma, **0**). `NG8001` mató `construir (api)` y `construir (worker)` de `9797cf162`. **Medido por mutación el mismo día**: con `<p-esto-no-existe />` puesto en el archivo, `check:templates-types` da **verde** con `--files=`, **verde** con `--all`, y sólo lista los 30 errores de tipo que el árbol ya traía — `ngc --noEmit` **no emitió un solo diagnóstico de plantilla** (hecho 83). `check:pantalla` menos: su paso «tipa» es `ts.createProgram`, TypeScript puro. ⭐ **El único instrumento que lo ve es el build del CI, o sea después del push**, y el control barato que lo habría cazado es contar con `grep` cómo escribe el repo ese selector. Arreglado en `94ea907bb` |
| 83 | ⛔⛔ **Corrección del 82, y es peor que lo que decía: en este checkout `check:templates-types` NO REVISA NINGUNA PLANTILLA.** Afirmé que `ngc` typechequea las plantillas y no ve un elemento desconocido; **no aislé el mecanismo y la afirmación era falsa**. Medido corriendo `ngc -p apps/view/tsconfig.app.json --noEmit` **crudo**, sin la compuerta de por medio, con **dos** defectos puestos en el mismo archivo —`enPalabras(123)` (error de tipo en la plantilla) y `<p-esto-no-existe />`—: devuelve **30 errores, todos con código `TS`, cero con código `NG`**, y **ninguno de los dos míos**. O sea que mientras el programa tenga errores de TypeScript, la fase de chequeo de plantillas **no llega a correr**: la compuerta es **verde por aborto**. ⭐ **El candidato a causa, medido**: `pdfjs-dist@6.5.438` está en `package.json` y **no está instalado** en `node_modules` de este checkout → `TS2307` en 2 archivos de Finanzas. **No está comprobado** que instalarlo destrabe el chequeo: excluir los 4 archivos de un `tsconfig` de prueba dejó 3 `TS2307` vivos (llegan por import) y el resultado no cambió. Es decisión de Edgar correr `npm install` en el árbol compartido con cuatro sesiones trabajando |
| 84 | ⭐⭐ **Cierre del 83, con el `npm install` ya corrido (autorizado por Edgar, 2026-12-11): la dependencia faltante era UNA causa, no LA causa — y el chequeo sigue ciego.** `pdfjs-dist@6.5.438` quedó instalado y sus `TS2307` **desaparecieron: 0**. Hasta ahí la hipótesis del 83 era correcta. **Y no alcanzó.** `ngc -p apps/view/tsconfig.app.json --noEmit` crudo, con `<p-esto-no-existe />` sembrado en la pantalla: **26 errores, todos `TS`, cero `NG`**, y el defecto sembrado **no aparece**. La compuerta `check:templates-types --all`, con el mismo defecto vivo: **roja (exit 1), 28 errores, cero `NG`**, y tampoco lo nombra — mientras su propio rótulo dice «error(es) de tipo **en plantillas**» y **ninguno de los 28 está en una plantilla**. Lo que aborta hoy es otra cosa: otra sesión está escribiendo `calendario-compras.service.ts` (modificado en el árbol) y dos archivos **ya commiteados** le importan `CalendarioComprasService`, que hoy no exporta → 2 `TS2305` + 24 en cascada; más 2 de `libs/commercial` en `api` (`sinTeorico`, `pushToKeplerForzado`). ⭐ **La lección, que es estructural y no de una dependencia: CUALQUIER error de TypeScript en el programa aborta la fase de plantillas, y en un checkout compartido por ~8 sesiones casi siempre hay uno.** Instalar lo que faltaba no destrabó el chequeo: quitó una causa y destapó la siguiente. Mientras eso no cambie, un elemento desconocido en una plantilla **sólo lo caza el CI, después del push**. ⚠️ Dos efectos del install que hay que saber: (a) cambió `package-lock.json` **269 líneas** (entra `@napi-rs/canvas`, sale `@napi-rs/nice`) — **lo devolví**, porque no era lo autorizado y pega a todos; `node_modules` conserva `pdfjs-dist` y el árbol quedó idéntico (**189** entradas antes y después); (b) la compuerta necesitó `--max-old-space-size=6144`: con el default la mató un `SIGKILL` (137) |
| 85 | ✅ **La pantalla y sus dos endpoints están EN PRODUCCIÓN, verificado contra la API viva (2026-12-11).** `/api/health` sirve `8921f400a`, y ese commit **contiene los cinco** de `[CAH.1.2]` (`9797cf162`, `c43d0f85b`, `94ea907bb`, `42f5aaee9`, `bec579a57`), con el selector ya en minúscula (`<p-confirmdialog />`, línea 201 del componente **leído del commit que sirve prod**, no del árbol). Los endpoints contestan: `GET /api/rh/caja-de-ahorro/semanas` → **401** «Falta header Authorization», `GET …/semana/2026-10-17` → **401**, y `GET …/esto-no-existe` → **404**. ⭐ El 404 del inventado es lo que hace válido el 401 de los dos reales: **el instrumento puede dar las dos respuestas**. ⚠️ Mi primera medición dio **404 en los tres** y era mía, no del despliegue: probé `/api/caja-de-ahorro/…` cuando el `@Controller` dice `rh/caja-de-ahorro`. ⬜ **Esto NO cierra el item** (ley 15): nadie la usó todavía con su papel, en su equipo y con datos reales, y las personas con las llaves nuevas **tienen que volver a entrar** porque los permisos viajan en el JWT |
| 86 | ⭐⭐ **El reverso NO había que inventarlo: el libro ya lo trae entero, y con dientes.** Medido en prod el 2026-12-11 (sólo lectura, clúster `7688376744939610156`), leyendo las funciones y las restricciones, no el código de la Suite: `cashbook.entries.reverses_entry_id` con **`UNIQUE`** (un asiento se revierte **una** vez) · `CHECK cashbook_reversa_con_motivo`, que exige **motivo y autorizador** —o sea que **una reversa sin firma de otra persona no se puede asentar, lo impide la base**— · `cashbook.authorize_request`, que rechaza al que firma lo suyo (`cashbook_autoriza_quien_registra`, B10/B43), la reversa de una reversa y la segunda reversa del mismo asiento · y `cashbook._espejo`, que arma las líneas contrarias **a partir del asiento original**: el importe contrario no lo calcula la Suite. ⚠️ Y el dato que importa para el riesgo: **0 reversas de 1,062 asientos** en prod. El mecanismo existe y **nunca se ejerció en producción**; por eso `[CAH.1.3]` escribe 7 casos contra Postgres real en vez de confiar en que está bien |
| 87 | ⛔⛔ **Un defecto que sólo aparece leyendo la función de la base, y que habría roto el acto a las 72 horas.** Toda solicitud del libro **vence** (hoy 72 h), y `cashbook.create_request`, si encuentra el mismo `request_id` con el mismo contenido, **devuelve la solicitud vieja sin mirar si venció**. Con una llave derivada sólo del asiento —que es lo que la idempotencia pide— la secuencia era: se pide la reversa → nadie firma en 72 h → vence → volver a pedirla devuelve **esa misma solicitud vencida** → firmarla falla con `cashbook_solicitud_vencida` **para siempre**, y el asiento queda imposible de revertir desde el sistema. Justo lo que este item vino a arreglar. **El arreglo**: la llave cuenta también **cuántos intentos murieron** (rechazados o vencidos). Mientras la solicitud está viva el número no cambia y pedir dos veces sigue sin duplicar; cuando muere, sube y la siguiente petición es una solicitud nueva con su propio rastro. Verificado por mutación en los dos lados (quitarle el contador pone en rojo una prueba de `libs/hr` y otra de la API) |
| 88 | ✅ **C1 y C2 de `[CAH.1.3]`, ejercidos.** C1 puro (`libs/hr/src/lib/caja-de-ahorro/reverso-de-semana.ts`): **15 pruebas**, con **5 mutaciones verificadas en rojo** (que «a medias» se lea como «deshecha» —sería declarar devuelto lo que no se devolvió—, que la llave deje de ser determinista, que ignore los intentos muertos, que el dinero por revertir cuente el universo equivocado, y que la llave pierda la variante del uuid y Postgres la rechace). C2 (`apps/api/src/modules/caja-de-ahorro/`): **17 pruebas** más —40 en el archivo—, con **5 mutaciones en rojo**, entre ellas la que importa de verdad: **que el servicio calcule los importes contrarios**. No los calcula y no los manda; si algún día alguien «ayuda» haciéndolo, esa prueba se pone roja. Y **7 casos contra Postgres real** en `caja-de-ahorro-semana.libro-real.spec.ts`, que **ya está en la lista que corre el job `CGP-D.1`** (verificado leyendo el `ci.yml` de `origin/main`, no el del árbol compartido, que está 3,611 líneas atrasado): el saldo vuelve al valor anterior, quien pidió no puede firmar, no hay segunda reversa, no hay reversa sin motivo, no hay reversa de reversa, la misma llave no crea dos solicitudes y la misma llave con otro motivo falla. ⬜ Falta C3 y el reparto de las dos llaves en prod |
| 89 | ✅ **C3 de `[CAH.1.3]`: deshacer vive en la misma pantalla que registrar, y la pantalla dejó de prometer lo que no era.** El bloque nuevo sólo aparece en una semana que **ya está en el libro** (`asentados > 0`): para el resto no se pide siquiera el reverso, que serían ~490 ms de más sobre una lectura que ya tarda eso. Lo que se muestra es el estado en palabras —`Registrada`, `Espera otra firma`, `Deshecha`, `A medias`—, el **motivo** y **quién la pidió**, que es justo lo que quien firma tiene que leer. ⛔⛔ Y el botón de firmar **no se le muestra a quien pidió**: la base lo rechaza siempre (`cashbook_autoriza_quien_registra`), así que ofrecerlo sería un callejón; con `pedidaPor` en nulo sí se deja intentar, porque esconderlo dejaría la semana sin salida y el guardia real es el servidor. **Pedir no mueve un peso y no se confirma** (su fricción es escribir el motivo); **firmar sí mueve dinero y se confirma**, diciendo cuánto vuelve atrás. ⛔ Se corrigió una afirmación falsa que `[CAH.1.2]` había dejado en prod: la confirmación de registrar decía «no se puede deshacer desde aquí», y con el reverso construido eso dejó de ser cierto — ahora dice que deshacerlo pide dos firmas de dos personas distintas. **La prueba de `main` que exigía la frase vieja se cambió a propósito**, con la razón escrita al lado: una prueba que exige una mentira es peor que no tenerla. Medido: **30 pruebas** en la pantalla y **28** en el módulo puro, con **7 mutaciones verificadas en rojo**. |
| 90 | ⛔⛔ **`check:pantalla` NUNCA mira la plantilla, y eso corrige el diagnóstico anterior.** Medido el 2026-12-12 sembrando defectos a propósito en esta misma pantalla: con `<p-esto-no-existe />` dijo **«tipa (0 errores semanticos)»**, y con `{{ metodoQueNoExisteEnLaClase(r) }}` también. No es que aborte por los rojos de otro: `tipaBien()` (`scripts/check-pantalla.js:234`) usa **`ts.createProgram`, TypeScript pelado**, y TypeScript no mira la plantilla de un componente de Angular — es una cadena dentro del decorador. Son **dos cegueras distintas en dos instrumentos distintos**: `check-template-types.js` sí usa `ngtsc` y sí vería el defecto, pero hoy aborta antes con 26 errores de `compras` que son **trabajo sin commitear de otra sesión** (`calendario-compras.service.ts`, `M` en `git status`, dejó de exportar `CalendarioComprasService`) — no se tocó. Lo que quedó como instrumento es montar el componente en vitest: la llamada al método inexistente **tumbó 17 de 30 pruebas**, pero el elemento inexistente **no tumbó ninguna**, porque Angular lo dice por `NG0304` en `console.error` y no falla. Se agregó un caso que lee ese canal y exige que esté callado: con él, el elemento inexistente y un binding inventado **sí dan rojo**. |
| 91 | ⭐⭐ **El reparto de las dos llaves del reverso sale de D4, que ya estaba firmada, no de una decisión nueva.** D4 (Edgar, 2026-12-11) dice textual: «Tesorería aplica la semana y paga · **la autorización de lo que mueve dinero la firma Finanzas**». Una reversa mueve dinero, así que `HR_CAJA_AHORRO_REVERTIR` → `tesoreria` y `HR_CAJA_AHORRO_AUTORIZAR_REVERSA` → `finanzas`. Medido en prod el 2026-12-12 por las tres vías, **antes** de aplicar nada: hoy las dos llaves las alcanzan **0 personas**, y después del reparto serían **12 que pueden pedir y 15 que pueden firmar** — pero sólo **3 pueden firmar sin poder pedir** (carmen_rodriguez, johana_tafoya, lucia_garcia), porque `superadmin` alcanza a 10 personas que quedan de los dos lados y dos personas de `finanzas` también son de `tesoreria`. ⛔⛔ **Ese 3 es el único número que distingue «repartido» de «repartido y utilizable»**: si las dos llaves cayeran en la misma gente, cada cuenta por separado daría verde —12 piden, 12 firman— y ninguna reversa se podría completar jamás, porque la base rechaza que firme quien registró. La migración lo verifica y aborta; la prueba negativa, calculada: repartiendo FIRMAR a `tesoreria` quedan **0** y aborta. ⚠️ Simulada **leyendo**, no corriendo: el rol de prod de esta laptop es de sólo lectura y `mig.up()` no puede escribir desde acá. |
| 92 | ✅ **Las dos llaves del reverso están repartidas en producción (2026-12-12, lote 1428, 0.3 s).** Verificado **leyendo prod por otro camino**, no por la salida de la migración: `HR_CAJA_AHORRO_REVERTIR` la alcanzan **12** personas y `HR_CAJA_AHORRO_AUTORIZAR_REVERSA` **15**, por las tres vías; una llave inventada da **0**, que es la prueba de que la cuenta puede dar rojo. Los números salieron **idénticos** a la simulación leída de antes, lo cual vale como control del método, no sólo del resultado. ⛔⛔ El número que importa no es ninguno de esos dos: **3 personas pueden firmar lo que pide tesorería** (johana_tafoya, carmen_rodriguez, lucia_garcia). Las otras 12 que «pueden firmar» o bien también pueden pedir (`superadmin`, 10 personas, y 2 de `finanzas` que además son de `tesoreria`), y la base rechaza que firme quien registró. ⬜ Las 15 personas **tienen que volver a entrar**: el JWT trae los permisos. ⬜ Y sigue sin cerrarse por la ley 15: nadie lo ha recorrido todavía con su papel, en su equipo y con datos reales. |
| 93 | ⭐⭐ **El desglose del recibo VOLVIÓ A FLUIR, y eso corrige el hecho que este mismo documento tenía escrito.** Medido el 2026-12-12 sobre el repositorio vigente: el último pago es del **2026-12-04** y se sincronizó el **2026-12-12 a las 15:14**, o sea **8 días de atraso, no 42**. Lo destrabó `[AUD-DAT.40]` R1. La pantalla se corrige sola —declara la fecha que lee, no una constante—; lo que estaba viejo era el hecho escrito. |
| 94 | **96 personas siguen ahorrando hoy**, y entre ellas llevan **$7,233,008.52** descontados a lo largo de **181 semanas en promedio**; la más antigua empezó el **2018-01-19**. El padrón se achica solo: **144 personas en enero de 2026 contra 105 en diciembre**. Nadie dio de alta ni de baja a ninguna: el recibo es quien las nombra. |
| 95 | ⛔ **La cuota NO es fija, y cambia sin que nadie la capture.** De las 160 personas con descuento en los últimos 12 meses, **83 tienen una sola cuota**, **74 tienen entre 2 y 3 distintas** y **3 tienen más de 3**. Casi la mitad del padrón cambió de cuota en el año, y el cambio llegó por el recibo. Capturar la cuota en la Suite sería capturar un dato que ya se deriva (D1 firmada). |
| 96 | ⛔ **El recibo ve entrar el dinero y nunca lo ve salir.** Los únicos conceptos de caja de ahorro en la nómina son `056` (ahorro) y `057` (préstamo), **los dos deducción** (`detail_kind` 004). No existe un concepto de devolución: cuando a alguien se le entrega su ahorro, eso **no pasa por la nómina**. Un libro armado sólo con el recibo crece para siempre. |
| 97 | ⛔⛔ **El dinero NO se queda en Mega Dulces, y por eso no hay testigo contable del saldo de nadie.** La cuenta `2140290000` CAJA DE AHORRO EMPLEADOS lleva **$15,278,315.95 de abonos contra $15,202,885.05 de cargos** desde 2018: su saldo vivo es **$75,430.90**, no quince millones. Se descarga **contra el banco** (`1020100000` SANTANDER 65503932169: 47 movimientos y $2,443,387.07 sólo en 2026). La contabilidad descuenta y transfiere; el saldo por persona **no está en ningún libro de la empresa**. El Excel es el único. |
| 98 | ⛔ **No existe ningún acto que cierre una cuenta del libro.** `cashbook` tiene `open_account` y no tiene `close_account`. Hay **9 cuentas cerradas**, todas `fisica`/`sucursal`, todas el **2026-12-06** y todas con `updated_by` nulo: las cerró una migración, no una persona. La baja de `[CAH.1.1]` no tiene pieza del sistema sobre la cual montarse. |
| 99 | ⛔ **Las cuentas ya nacen al asentar, y eso contradice lo que este documento decía en §1.5.** `asentarSemana` llama `cashbook.open_account` por persona **antes** de asentar, porque `cashbook._post` no abre nada: falla con `cashbook_cuenta_inexistente`. O sea que la cuenta de un ahorrador nace **la primera vez que se asienta su semana**, no en un alta. Lo que `[CAH.1.1]` tenía que entregar ahí ya está entregado. |
| 100 | **El módulo sólo sabe contestar por SEMANA.** Los 6 endpoints publicados son de semana; **ninguno es por persona**. Nadie puede contestar «¿cuánto llevo ahorrado?», que es la pregunta del ahorrador y la razón de ser del Excel. Y el libro tiene **0 asientos** de caja de ahorro: `[CAH.1.2]` está en producción **sin que nadie lo haya usado todavía**. |
| 101 | ⭐⭐ **Lo que sale del Santander NO es la entrega a una persona: es la transferencia semanal AL fondo.** Medido el 2026-12-12 sobre `STDR 2169` (la cuenta que la Suite ya liga a `1020100000`): **34 movimientos** en 2026, todos de salida, **$1,735,953.71**, y cada concepto lleva el número de nómina — «NOM 2 CAJA DE AHORRO RH», «N14 CAJA DE AHORRO RRHH», «NOMINA 42 CAJA DE AHORRO». En enero la suma de los 4 movimientos da **$238,340.70 contra $238,340.70 descontados: diferencia exacta de $0.00**. Uno de los 34 es del préstamo, por separado. |
| 102 | ⛔ **Y por eso D5, tal como se firmó, describe el movimiento equivocado.** La entrega del ahorro a quien se da de baja **la hace el fondo**, con dinero que ya salió de Mega Dulces: no pasa por ninguna cuenta nuestra y el estado de cuenta del Santander **no puede atestiguarla**. Lo que ese estado de cuenta sí atestigua es el paso anterior. El testigo elegido es bueno; el acto al que se le colgó, no. |
| 103 | ⭐⭐ **El flujo completo, medido, son TRES pasos y el libro sólo tiene el primero.** (1) el descuento semanal: `AHORRO:persona +m` contra `FONDO_CAJA_AHORRO −m` — es `[CAH.1.2]`, ya en prod; (2) **el envío semanal al fondo**: `FONDO_CAJA_AHORRO +m` contra `BANCO:STDR 2169 −m` — **no existe**, y es el único de los tres con testigo bancario propio; (3) la entrega a la persona: `AHORRO:persona −m` contra el fondo — tampoco existe, y **no tiene testigo nuestro**. Sin el paso 2, `FONDO_CAJA_AHORRO` crece para siempre y el cuadre de tres vías nunca cierra. |
| 104 | **La convención de signos del libro está medida, no supuesta.** Leyendo asientos reales de prod: `retiro_caos` pone la cuenta física en **−1,391,000** y su contrapartida en **+1,391,000**; `deposito_caos` al revés. En el código, `gasto` desde custodia hace `EGRESO +m` contra `CUSTODIA −m`, y `chequeDevuelto` —el único caso donde el dinero sale del banco— hace `BANCO −m`. O sea: **de donde sale el valor va en negativo**. Las piezas que los tres pasos necesitan **ya existen** (`CUENTA.cajaDeAhorro`, `CUENTA.banco`, `CUENTA.fondoDeCajaAhorro`): no hay que inventar ninguna (ley 9). |
| 105 | ⭐ **El testigo bancario está vivo y es específico, pero incompleto.** `STDR 2169` tiene movimientos hasta el **2026-12-10** (2 días de atraso) y 7,481 en 2026. Pero de los meses de 2026, sólo **enero cuadra exacto**: en mayo y noviembre el estado de cuenta **no trae ningún** movimiento de caja de ahorro, y en febrero trae 1 donde la nómina tuvo 4. No se midió por qué — puede ser el concepto, puede ser el archivo. ⛔ El cuadre del paso 2 tiene que declarar el mes que no puede comprobar, nunca darlo por bueno. |
| 106 | ⛔⛔ **«Cuánto lleva ahorrado cada quien» no es lo que el dato dice: es lo DESCONTADO.** Los dos únicos conceptos de caja de ahorro del recibo son `056` (45,452 renglones, $15,234,059.61) y `057` (15,855, $5,263,970.26), y los dos son **deducción** (`detail_kind` `004`): el recibo ve entrar y **nunca ve salir**. No existe un concepto de devolución. A quien ya retiró su ahorro, la suma lo sigue contando como si lo tuviera. Medido en prod el 2026-12-12. |
| 107 | ⛔⛔ **«Cuánto debe de préstamo» NO se puede derivar, ni del recibo ni de la contabilidad.** `057` es el **abono semanal**, nunca el adeudo; el **otorgamiento** del préstamo no está en el recibo (0 renglones, y el catálogo sí tiene percepciones — `001` sueldos 180,825, `038` otros ingresos 66,869 —, así que no es una limitación de la vista: no está). Y la cuenta contable global `1040640000` lleva **3,095 movimientos con sólo 20 referencias distintas**, o sea que tampoco se reparte por persona. Sumar los `057` de alguien dice cuánto **pagó**, jamás cuánto debe. |
| 108 | **Hay gente que abonó un préstamo sin haber ahorrado nunca.** En el padrón aparecen personas con `057` y **cero** `056` (una con 28 semanas de abono y $10,554.50). El préstamo es independiente del ahorro, lo que refuerza el hecho 107: lo abonado no se puede leer contra lo descontado. |
| 109 | ⭐ **Los dos caminos de `[CAH.1.1]` dan lo mismo, medido contra prod.** El agregado en SQL (el padrón: 579 personas en 2,008 ms) y el módulo puro (la ficha de una persona) coinciden en los **8 campos** para las 12 personas de la muestra (las 4 más grandes, 4 del medio, las 4 más chicas). El umbral del estado vive en `estadoPorDiasSinDescuento` y **sólo ahí**: escribirlo a mano en el agregado pone el control en rojo. |
| 110 | ⚠️ **NO MEDIDO con dato real: el guardia del tercer decimal.** El agregado rechaza un importe con un tercer decimal con valor, igual que `aCentavos`. Quitarle el guardia **no cambia ningún resultado**, porque en prod hay **0 filas** con más de dos decimales en 61,307. El guardia existe para el día que aparezca una; hoy no se puede ejercer. |


### 1.12 Las reglas SÍ se podían leer del libro (`[CAH.1.6]`, el `.xlsx` celda por celda, 2026-12-14)

> ⛔⛔ **Esta sección corrige el hecho 2 y la premisa de D3.** El 10-dic se midió que «7 fórmulas
> clave apuntan a columnas con 0 celdas con dato» y de ahí se concluyó que *«lo vigente no se puede
> leer del archivo»*. **La conclusión era falsa.** El archivo se llama `FORMATO CAJA DE AHORRO.xlsx`
> y lo es: una **plantilla en blanco**. Las celdas de las personas están vacías porque todavía no hay
> personas; las **fórmulas que definen las reglas están completas y se leen**. Dirección no tiene que
> inventar las reglas: tiene que **ratificar** las que el libro ya aplica.

| # | Hecho medido | Qué significa |
|---|---|---|
| 111 | ⭐⭐ **La tasa del préstamo está escrita y es de dos niveles.** `BJ = IF(C="SI", D × $BR$4, D × $BR$5)`, donde `C = IF(B=0,"NO","SI")` —o sea «¿tiene número de ahorrador?»— y `D` es el plazo en semanas. `BR4 = {=BT4/BU4}` resuelve a **0.004**; `BR5` es un literal: **0.008** | **0.4 % por semana para el socio, 0.8 % para quien no lo es**, multiplicado por el plazo. La tasa no es por persona: es por **condición y plazo** |
| 112 | La tabla de plazos `BT4:BT7` está completa: **0.04 · 0.06 · 0.08 · 0.10** para 10, 15, 20 y 25 semanas | Es el mismo 0.4 % semanal en los cuatro: `0.04/10 = 0.06/15 = 0.08/20 = 0.10/25 = 0.004`. La regla es una sola, no cuatro |
| 113 | El préstamo cobra **interés simple y por adelantado**: `BK = BI × BJ` (interés sobre el importe, no sobre saldos) y `BM = BI + BK + BL`, donde `BL` es el **cobro del cheque** | El abono semanal es `BM / plazo`. Saldar antes no debería cobrar las semanas que no corrieron — eso es `[CAH.1.4]`, y el libro no lo resuelve |
| 114 | ⭐⭐ **El rendimiento del ahorro NO es una tasa pactada**: `BM = 'RETIRO'!$P$13`, y esa columna se rotula **DIFERENCIAS** — la diferencia entre el saldo bancario y lo ahorrado | Es **lo que el banco pagó de más**. Por eso el cierre de ciclo **no se puede calcular sin el estado de cuenta**, y cada peso repartido se recorre hasta su movimiento |
| 115 | **El reparto es a prorrata**: `BI = BH × 100% / $BP$3` es el % de participación de cada quien (su ahorro activo entre el total del fondo) y `BL = BM × BK` su parte del rendimiento | Cada quien se lleva su ahorro más lo que le toca según cuánto puso. `BN = BL + BG` = ahorro más interés |
| 116 | **La entrega descuenta el préstamo**: `G = H − SUMIFS(PRESTAMO!$BH, por número de ahorrador)`, y `I = IF(G<0, −G, 0)` recoge el caso contrario | A entregar = ahorro activo − lo que debe. Quien debe más de lo que ahorró **no recibe nada y queda con saldo en contra**: un estado que el frente no tenía previsto |
| 117 | ⭐⭐ **El libro tiene padrón con estatus y el módulo no.** La columna `ESTATUS` toma `SI AHORRA`, `NO AHORRA`, `INACTIVO POR INCAPACIDAD`, `FUERA DE CAJA`, `AUTORIZADO`; y la columna `No.` es el **número de ahorrador**, del que depende hasta la tasa (hecho 111) | **El reemplazo no puede hacer algo que hacía lo reemplazado.** El módulo deriva tres estados de «días sin descuento»; ninguno lo decide una persona |
| 118 | ⛔⛔ **Las cinco hojas son los cinco actos del fondo**: `DESCUENTO` (quién ahorra y cuánto, 50 semanas), `PRESTAMO` (otorgar y cobrar, con pagos realizados y faltantes), `RETIRO` (sacar a alguien antes del cierre), `ESTADO DE MOV` (el libro diario: ingreso, egreso, banco emisor y receptor, número de cheque), `ENTREGA` (el cierre del ciclo) | De los cinco, el módulo sólo cubre una parte de `DESCUENTO`. **Y de los 14 items de este plan, ninguno da de alta a nadie**: §7 C2 lista la *prueba* `CAH.2.1` «Alta/baja/cuota del ahorrador», la prueba de un acto que el plan nunca planeó construir |
| 119 | ⛔⛔ **Hoy nadie puede entrar ni salir de la caja, medido en prod.** Los 8 endpoints publicados: 4 escriben y **los 4 son de semana**. Tablas de padrón o membresía en toda la base: **0**. Cuentas de empleado abiertas en el libro: **0** | Alguien «está» porque su recibo trajo un `056`; «se fue» porque dejaron de descontarle 90 días. Nadie firma nada, nadie dice por qué, y la baja de empleo **no toca la caja** |
| 120 | ⛔ **La cuenta del libro se abre como EFECTO COLATERAL.** `asentarSemana` llama a `cashbook.open_account` por cada persona de la semana, sin que nadie lo autorice — y una cuenta del libro es **inmutable** | Contradice la decisión tomada en `[CAH.0.3]` de no sembrar 149 cuentas porque 61 serían de gente que ya no trabaja aquí: el alta automática no tiene ese cuidado |

> ⭐ **La premisa que causó el hueco, en una línea.** Casi todos los items dicen *«derivado del
> recibo»*. Bajo esa premisa el alta sobra por construcción: si el recibo ya sabe quién ahorra y
> cuánto, inscribir a alguien no hace falta. **Un sistema que deriva puede decir qué pasó; no puede
> decir qué debe pasar.** El recibo baja de fuente de verdad a **testigo**: lo que verifica que
> nómina descontó lo que el fondo dictó.

## 2. Qué NO incluye

- **No construye un libro nuevo.** El libro es `cashbook` (ley 9: se busca antes de crear otra
  pieza). Si `cashbook` no sirviera para esto, es una decisión escrita, no una tabla nueva.
- **No mueve la nómina.** Eso es el frente NE. Este frente consume el descuento; no lo calcula.
- **No escribe en Kepler ni en ContPAQi.** La póliza del pasivo la arma CP8 cuando el libro exista.
- **No reemplaza el Excel a mitad de ciclo** salvo que D6 lo decida con su carga de saldos.
- **No toca CORS, credenciales ni el `.env`** (regla del repo).
- **No incluye préstamos a terceros ni avales fuera del padrón**: el libro vigente menciona «AVAL
  ACTIVO» y no se midió qué es (D5).

---

## 3. El universo y el trabajo

| | |
|---|---|
| **Universo** | El molde del libro admite **155 ahorradores, 196 préstamos, 50 semanas, 999 movimientos de banco**: ésa es la capacidad del formato, **no** el padrón |
| **Trabajo** | Cuántas personas ahorran de verdad y cuántos préstamos vivos hay: **NO MEDIDO** — el archivo entregado es la plantilla en blanco (todas las celdas de dato en 0 y `#DIV/0!`). Se mide con el libro del ciclo vivo, que **todavía no se entregó**. Lo que **sí** está medido es el lado del banco: **34 dispersiones en 30 semanas de 2026** (§1.1), que acotan el fondo por abajo |
| **Lo que se puede arreglar hoy, sin esperar nada** | La clasificación bancaria: **22 movimientos de 34** están en la categoría equivocada. No necesita padrón, ni libro, ni decisión de negocio |

---

## 4. Lo que creíamos y cayó

| # | Lo que se decía | Lo que se midió (2026-12-10) |
|---|---|---|
| 1 | «Es un Excel de RH, aparte del sistema» | Su dinero ya aparece en Caja General, en bancos y en contabilidad, y ahí descuadra |
| 2 | «El libro lleva el registro de los descuentos» | No los lleva: los deduce de la fecha. 0 % registrado |
| 3 | «Está funcionando» | Funciona **en caché**. Las fórmulas y los valores guardados ya no dicen lo mismo: hay 7 que apuntan a columnas vacías |
| 4 | «Hay que programar un libro de ahorro» | El libro ya existe **y está vivo** en prod: `cashbook`, 1,031 asientos desde el 15-oct, y su `CHECK` ya admite cuentas con titular **empleado** |
| 5 | «El banco no sabe nada de esto» | Sabe de las salidas: 34 movimientos en 30 semanas de 2026, con el número de semana en el concepto. Lo que **no** tiene es una sola entrada |
| 6 | «La categoría `caja_ahorro` lo resuelve» | Existe desde CB, y hoy atrapa el 35 %. Una categoría sin compuerta no es una garantía |

---

## 5. Decisiones a firmar

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D1** | **De dónde sale el descuento semanal** | (a) de la nómina, cuando NE la mude del Access · (b) una captura semanal en la Suite, hecha por RH, mientras NE llega · (c) de una carga desde el libro actual | **(b)**. NE está ⬜ con capa tope C0 y `hr.employees` en 0 filas: amarrar la caja de ahorro a NE es amarrarla a algo sin fecha. Con (b) el libro nace registrado desde la semana 1 y, cuando NE llegue, el descuento pasa a venir de la nómina **sin cambiar el libro** — ✅ **FIRMADA por Edgar el 2026-12-11, con la recomendación corregida**: el descuento **se deriva del recibo, nadie captura**. Lo que queda abierto no es la fuente sino **quién se hace cargo de que la ingesta vuelva** (`AUD-DAT.40`). |
| **D2** | **Dónde vive el saldo de cada ahorrador** | (a) una cuenta por ahorrador en `cashbook` (`class='custodia'`, `holder_kind='empleado'`) · (b) tablas propias en `hr.*` | **(a)**. Trae gratis lo que el Excel no tiene: consecutivo sin huecos, cadena de hashes, autorización a cuatro ojos, idempotencia por evento y la prohibición de editar lo asentado. 155 cuentas × 50 semanas son ~7,750 asientos al año: irrelevante para el candado por tenant |
| **D3** | **La regla de interés y los plazos** | ⭐⭐ **CORREGIDO el 2026-12-14 (hechos 111–116): las reglas SÍ se leen del archivo.** El libro aplica **0.4 % semanal al socio y 0.8 % a quien no lo es**, por el plazo (10/15/20/25 → 4/6/8/10 %), interés **simple y por adelantado** más el cobro del cheque; y el rendimiento del ahorro **no es una tasa**, es la diferencia entre el saldo bancario y lo ahorrado, repartida a prorrata. La premisa anterior —«apuntan a celdas vacías, no se puede leer»— era falsa: el archivo es un **FORMATO**, una plantilla sin personas | **Dirección RATIFICA** lo medido, no lo inventa, y entra como dato con vigencia (ley 5) en `hr.savings_loan_terms` — con una columna para la condición (socio / no socio), que hoy la tabla no tiene. Lo que el libro **no** dice y sigue siendo suyo: **quién puede ser socio**, **cuánto se puede pedir prestado** y **si hace falta aval** |
| **D4** | **Quién hace cada acto** | — | Decisión de Edgar: quién da de alta, quién autoriza un préstamo, quién aplica la semana y quién paga. El permiso es una llave por acto (ley 8) y el módulo no se entrega hasta que esté repartido en prod — ✅ **FIRMADA por Edgar el 2026-12-11**: RH da de alta, cambia la cuota y da de baja · Tesorería aplica la semana y paga · **la autorización de lo que mueve dinero la firma Finanzas**, porque Tesorería y RH son **una sola persona cada una** y el libro exige dos personas distintas. |
| **D5** | **Por dónde sale el dinero** de quien se da de baja, y contra qué testigo se comprueba | ✅ **FIRMADA 2026-12-12 (Edgar) — y corregida por lo medido ese mismo día** | Lo firmado: «la entrega se registra como salida del libro contra el banco, con el estado de cuenta del Santander como testigo». ⛔ La medición posterior (hechos 101–103) muestra que ese movimiento **es el envío semanal al fondo, no la entrega**. Entonces la decisión se aplica **al paso 2**, que es el que el banco sí atestigua, y la entrega (paso 3) se construye **declarando que no tiene testigo nuestro**. Queda abierto para Edgar: **quién confirma que el fondo le pagó a la persona** |
| **D6** | **Cuándo arranca** | (a) con el ciclo nuevo, desde la semana 1 · (b) a mitad de ciclo, cargando saldos | **(a)**, y ahora con fecha: el hecho 19 muestra que **el ciclo cierra en diciembre y las entregas de 2026 ya se están registrando**, así que la ventana es **enero**. ⭐ Y la objeción que hacía cara la opción (b) **se cayó**: con `[CAH.0.1]` publicada no hay que cargar saldos a mano ni pedirle el Excel a nadie — el saldo de cualquier corte se **deriva** de los recibos. Si Edgar prefiere (b), ya es viable; (a) sigue siendo más limpio porque arranca en cero — ✅ **FIRMADA por Edgar el 2026-12-11**: arranca en **enero**, con la semana 1 del ciclo nuevo. |
| **D7** | **Contra qué se cuadra** (sin árbitro no hay código) | (a) el estado de cuenta del banco · (b) el pasivo contable de ContPAQi · (c) los dos | ⭐⭐ **Reescrita el 2026-12-10 con la medición en la mano**, porque la primera redacción ofrecía una opción que no existe. Los tres controles de la ley 4 quedan así: **la suma** = los asientos del libro en `cashbook`; **el documento de cada persona** = su línea de recibo en `[CAH.0.1]`, que es donde el descuento ocurre; **el testigo externo** = las dos cosas a la vez, cada una para lo suyo — el **banco** arbitra lo que SALE (dispersiones y entregas, ya clasificadas por `[CAH.0.0]`) y el **pasivo contable** arbitra el FLUJO del mes, nunca el acumulado (hecho 17: se salda solo). ⛔ **Ninguno de los dos puede arbitrar el saldo del fondo**: eso lo arbitra la suma de los recibos. Lo que Edgar firma ya no es «contra qué», sino **quién manda cuando el recibo y el banco difieren** |
| **D8** | **Cuál repositorio del ODS de nómina es el oficial** (nuevo, 2026-12-10) | (a) `12677b5d` · (b) `1c7bf869` · (c) preguntarle a Contabilidad cuál empresa de ContPAQi es la viva | **(a) `12677b5d`**, por tres razones medidas: cuadra **1.0033** contra el testigo contable (el otro da 0.9807), trae **más documentos en 2026** (9,490 contra 9,296) y la contabilidad que sirve de testigo es de **una sola empresa**. ⛔ Su límite: arranca el **2017-12-29**; antes de esa fecha el dato se declara NO MEDIDO. ⚠️ Y el **2.3 %** que separa a los dos (hecho 35) sigue sin explicación: (c) la cerraría de verdad y cuesta una pregunta ⛔⛔ **Reescrita el 2026-12-11: el 2.3 % YA está explicado y mi argumento principal se cayó.** Era una semana cargada dos veces en `12677b5d` (hechos 51–53). Descontándola, los dos repositorios cuadran igual (0.9801 y 0.9807), así que **«cuadra mejor» deja de ser razón**. La recomendación **sigue siendo (a) `12677b5d`**, pero ahora por un solo motivo: **cobertura** —10,539 recibos únicos de 2026 contra 9,271—. Y se suma una condición: **cualquier suma sobre ese repositorio tiene que deduplicar por (persona, semana, concepto)**. |

---

## 6. El orden

> ⛔⛔ **Reordenado el 2026-12-14.** El orden anterior tenía cinco rebanadas y **ninguna era el
> alta**: se construyó sobre la premisa de que el recibo es la fuente de verdad sobre quién ahorra
> y cuánto (hecho 118). Bajo esa premisa el alta sobra por construcción, y el resultado medido es
> una caja de ahorro **de la que nadie puede entrar ni salir** (hechos 119–120). El alta pasa al
> frente porque es lo que hace existir a todo lo demás: sin socio no hay cuota que verificar, sin
> cuota no hay semana que contrastar, y sin número de ahorrador no hay ni tasa de préstamo.

| orden | rebanada | por qué va ahí |
|---|---|---|
| 0 | ✅ **R0 · Que el banco lo llame por su nombre** (C0, esfuerzo S) — **en prod el 2026-12-10** | 22 de 34 movimientos estaban en la categoría equivocada |
| 1 | ✅ **R1 · El saldo y el libro** (C0) — **en prod** | El descuento por persona ya existía; lo que faltaba era publicarlo y hacerlo barato |
| 2 | ✅ **R2 · El descuento semanal** (C1→C3) — **en prod**, con su reverso | El acto que ocurre 50 veces al año |
| 3 | ⭐⭐ **R2b · El padrón: inscribir, cuota, suspender, dar de baja** (C1→C3) — `CAH.1.0a`–`CAH.1.0d` | **La que faltaba.** Convierte el frente de «leer un fondo» en «ser el fondo»: el fondo dicta la cuota y el recibo pasa a **verificarla**. Nada de lo de abajo es auditable sin esto |
| 4 | **R3 · El préstamo** (C1→C3) | Ya no espera a D3: las tasas están medidas (hechos 111–113). Espera a que Dirección ratifique, y al número de ahorrador de R2b, del que depende la tasa |
| 5 | **R4 · El cierre de ciclo y la entrega** (C1→C3) | Una vez al año, y es cuando el dinero sale. Necesita el estado de cuenta: el rendimiento es la diferencia contra el banco (hecho 114) |
| 6 | **R5 · El estado de cuenta del ahorrador** (C3) | Lo que vuelve innecesario preguntarle a RH. Va al final porque sólo tiene sentido si lo de arriba es verdad |

---

## 7. Las capas

### C0 · Dato
| # | Item | Estado | Verificado contra |
|---|---|---|---|
| CAH.0.0 | **R0 · La regla que clasifica**: que un movimiento cuyo concepto diga «caja de ahorro» no pueda quedar en `nomina`, y reclasificar los 22 de 2026 que hoy lo están. Con **prueba negativa** | ✅ **PROD (2026-12-10)** — migración `20261210132729_bank_rules_caja_de_ahorro.js` aplicada con `aplicar-migracion.sh`, lote `1398`, 0.8 s; regla por concepto en `priority 56`, arriba de cobranza (61/70) y nómina (90). Candado `bank-classify-caja-ahorro.spec.ts` (17 casos con los conceptos reales de prod, 5 negativas, **17/17 en verde**; mutación a `priority 145` verificada **en rojo**: 4 casos caen). ⭐ El motor lee las reglas **de la tabla** (`descarga-en-movimientos.query.ts`), así que la API que ya corría tomó la regla sin esperar despliegue | Lo verificado **después** de aplicar, leyendo prod (clúster `7688376744939610156`): los **34** movimientos del circuito están en `caja_ahorro`, **22** con `category_reason = 'CAH.0.0…'` —el mismo número que el predicado había predicho **sin escribir** (21 de `nomina` + 1 de `cobranza`)— y **0** movimientos quedaron en `caja_ahorro` sin decirlo su concepto. El «BONO POR AHORRO DE GASTO» no calza |
| CAH.0.1 | **R1 · El desglose del recibo, por persona y por concepto, publicado por vista** — `contpaqi_ods.v_nomina_detalle_concepto` sobre `contpaqi_nom.add_nomina_detalle` unida a `add_nomina` por `(guiddocument, _repo)` | ✅ **PROD (2026-12-10)** — migración `20261210141228`, lote `1399`, 1.3 s. **2,217,735 líneas**, de 2017-01-06 al 2026-10-23. Expone `source_repo` a propósito (hecho 23) y **no filtra por concepto** | ⭐⭐ **Cuadre de tres vías CERRADO** (hecho 27): descuentos `056` del repo `12677b5d`, ene–oct 2026, contra los **abonos del pasivo contable** del mismo periodo → **razón 1.0033**. El testigo es independiente: sale de la contabilidad, no de la nómina |
| CAH.0.1b | **Medir el HOY real** con la vista ya publicada | ✅ **medido 2026-12-10**: **149 ahorradores** en 2026 con descuento `056`; el ahorro y el préstamo vienen **separados por código desde 2017** (`056` / `057`); el saldo de cada persona se recorre hasta su línea de recibo | El pasivo contable del mismo periodo (hecho 27) |
| CAH.0.1c | ⛔⛔ **Declarar cuál repositorio manda** y hacerlo cumplir: toda suma sobre la vista filtra por `source_repo`, o duplica | ✅ **en `main`** (`c0e8c1ad3`, 2026-12-11) — la declaración vive en `libs/hr/src/lib/nomina/repo-de-nomina.ts` (`REPO_NOMINA_VIGENTE = 12677b5d`, con su evidencia y su límite desde 2017-12-29) y el candado en `scripts/check-nomina-repo.js`. Por qué ese y no el otro: §1.4, hechos 32–35 | ✅ **Prueba negativa, verificada en rojo tres veces contra el árbol real**: (1) sin la lista de excepciones marca el archivo que hoy agrega sin filtrar; (2) un archivo nuevo que suma sin filtrar lo marca; (3) el mismo archivo, filtrando, pasa. Más 12 casos de autoprueba (4 que marcan, 8 que no) y 8 pruebas unitarias, de las que la del «manda exactamente uno» se verificó roja con dos vigentes. ⛔ **Deuda con nombre**: es una regla de negocio escrita en el código — pasa a catálogo con vigencia cuando se firme **D8** |
| CAH.0.2 | **Llave del ahorrador**: cada ahorrador apunta a una persona del padrón, no a un nombre | ⭐ **destrabado 2026-12-10** — la llave es `employee_code` de `contpaqi_ods.v_nomina_empleado` (1,741 personas, 188 en estado `A`). **Ya no espera a `hr.employees` ni a NE C0** | ⚠️ **NO MEDIDO**: que esas 188 calcen **persona por persona** con las 186 activas de `hr.person_site_profiles`. Los `person_code` de asistencia son numéricos y **ligan 0 con `identity.users`** por username y por nombre: la liga entre los tres padrones es trabajo aparte, y lo que no ligue se declara |
| CAH.0.3 | **La forma de las dos cuentas** del ahorrador en `cashbook` — una de ahorro (`custodia`, nunca negativa) y una de préstamo (`por_rendir`, sí negativa) — publicadas como fábricas del contrato, para que el acto del alta las abra | 🧪 **probado contra base real** (CI del commit `e292002b4`, 2026-12-10): `caja-de-ahorro-cuentas.libro-real.spec.ts` corrió **5 ✓** y el log del propio Postgres trae el rechazo con su nombre — `new row for relation "accounts" violates check constraint "cashbook_cuenta_fisica_no_negativa"`. Más 10 pruebas de forma, verificadas en rojo por mutación. ⛔ **No se siembran las 149** (hechos 41–42): las cuentas nacen en el alta. ⚠️ El job que lo corre (`CGP-D.1`) está **rojo por deuda ajena** desde antes (26 fallas en `caja/` y `caos/`): el verde de esta rebanada hay que leerlo adentro del log, no en el semáforo | Cumplido: abrir la cuenta de ahorro con saldo negativo permitido **falla en la base** |
| CAH.0.4 | **Catálogo de reglas con vigencia**: el plazo del préstamo y su tasa como dato con dueño, fecha de inicio y fecha de fin (ley 5) | ✅ **PROD (2026-12-11, lote 1413)** — `hr.savings_loan_terms`, vacía, con el invariante que a las nueve tablas con vigencia de esta base les falta: **dos reglas no pueden valer a la vez para el mismo plazo** (`EXCLUDE` con `btree_gist`). La migración **se prueba a sí misma**: intenta el solape a propósito y falla si la base lo acepta. Ensayada en prod con `ROLLBACK` (hecho 47). ⬜ Las **filas** esperan a **D3** | Cumplido en el ensayo: dos vigencias que se tocan para el mismo plazo son rechazadas; una sucesión cerrada entra |
| CAH.0.5 | **El índice que hace barata la vista** | ✅ **el índice, en PROD** (`add_nomina_numempleado_repo_idx`, 2.1 MB, creado como `postgres` fuera del aplicador en 1.1 s) · ✅ la migración `20261210164940`, que **lo registra y no lo crea**, aplicada (lote 1403) | ⭐⭐ **La medición corrigió el item**: el índice que esta fila pedía —`add_nomina_detalle (guiddocument, _repo)`— **no entraba en el plan**, porque el lado de la cabecera ya tenía el suyo (`add_nomina_pkey` es justo esas dos columnas). Lo caro eran **60,457 pinchazos a la cabecera** para tirar el 99 % por empleado. El índice que los quita es el de la **cabecera por empleado**, y cuesta 2.1 MB, no 100. Medido con `EXPLAIN (ANALYZE, BUFFERS)`: el saldo de una persona pasa de **1,272 ms a ~285 ms**, y el plan ahora abre por los **483 documentos** de la persona. ⚠️ El reloj está sesgado (el «antes» corrió con caché más fría): **la evidencia dura es el cambio de plan**. ✅ Prueba negativa contra prod: la migración da verde con el índice puesto y **rojo** tanto si falta como si está `INVALID` |
| CAH.0.6 | ⭐⭐ **Las tres tablas del padrón** — `hr.savings_members` (quién es socio, con su número), `hr.savings_member_quotas` (cuánto ahorra, con vigencia) y `hr.savings_member_periods` (en qué estado está, con vigencia). Son tres y no una porque inscribir, cambiar la cuota y suspender son tres actos con tres autoridades | 🔨 migración escrita | **Cuatro candados, los cuatro probados en rojo dentro de la propia migración**: el número de ahorrador no se repite · una persona no puede estar inscrita dos veces a la vez · dos cuotas no pueden valer a la vez · dos estados no pueden valer a la vez. Y una baja sin motivo la rechaza la base |

⛔ **Lo que se decidió NO indexar, con su motivo** (`[CAH.0.5]`, que un recorte es una
afirmación): `add_nomina_detalle (guiddocument, _repo)` son **100 MB** y lo único que quitarían
hoy es el recorrido de las 2.06 M filas del detalle — **~280 ms en una consulta que todavía
ningún código llama**, porque la pantalla no existe. Se decide cuando exista y se mida la mezcla
real. Y `(clave, _repo)` tampoco: los conceptos `056`/`057` son el ~9 % de las filas y el
planificador seguiría prefiriendo el recorrido completo; si duele, la opción barata es un índice
**parcial** sobre esos dos conceptos (~6 MB), medido antes.

⛔ Sin importer: nada se copia de Kepler ni del Excel por un carril automático. El arranque es una
**carga única verificada** (como el histórico de asistencia de RH), con su testigo y su acta.

### C1 · Dominio
| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| CAH.1.0a | ⭐⭐ **Inscribir a un ahorrador**: número de ahorrador, cuota semanal, desde qué semana y quién lo autorizó (hechos 117–120) | 🔨 C1 + C2 en `main` | Dos altas no pueden tomar el mismo número; un alta sin cuota o sin autoridad es rechazada; la cuenta del libro se abre **dentro del alta**, no como efecto colateral de asentar |
| CAH.1.0b | **Cambiar la cuota**, con vigencia y autor: dos cuotas no pueden valer a la vez para la misma persona | 🔨 C1 + C2 en `main` | `EXCLUDE` como el de `savings_loan_terms`; la semana asentada usa la cuota vigente **de esa semana**, no la de hoy |
| CAH.1.0c | **Suspender y reanudar** (incapacidad): la persona sigue siendo socia y el sistema deja de esperarle descuento | 🔨 C1 + C2 en `main` | Una semana sin descuento dentro de una suspensión **no** se marca; fuera de ella, sí |
| CAH.1.0d | ⭐ **El recibo como TESTIGO, no como fuente**: la semana marca cuando el descuento difiere de la cuota dictada | 🔨 C1 + C2 en `main` · ⚠️ **hasta el 2026-12-16 el C2 era ciego**: buscaba el recibo por el día de pago igual al sábado, y en prod se paga en viernes. Corregido y medido contra base real en `[CAH.2.1]`. Queda una diferencia declarada: el contraste juzga si era socio por el sábado de la semana, y registrar, por el día de pago; quien se inscribe a media semana sale marcado «no es socio» en su primera semana | Cuota $500 y recibo $300 → la semana sale marcada con los dos importes; iguales → limpia. Es el control que invierte la flecha (hecho 118) |
| CAH.1.0e | ⭐⭐ **Inscribirse parte de la lista de nómina, y la inscripción la recaba Servicios al Personal** (Edgar, 2026-12-23). El alta escoge a la persona de la nómina vigente que no es socia (A y R; ~230 en prod), no sólo de quien ya trae descuento; a quien ya ahorra se le propone su último descuento como cuota (los 95 de las últimas 4 semanas). El servidor rechaza a quien la nómina tiene de baja (`baja_en_nomina`). La persona que inscribe recibe `VER` + `PADRON` por persona | 🔨 C1→C3 en `main` + migración `20261223203014` | `caja-de-ahorro.nomina-real.spec.ts` contra Postgres real (la baja no entra a la lista ni se inscribe, y no escribe nada; la de reingreso sí) · `caja-de-ahorro-padron-nomina.spec.ts` (8 casos; en ROJO al ignorar la lista de nómina). ⛔ `terminated_at` de la vista de empleados viene lleno en las 1,750 filas: lo vigente se lee por `status` |
| CAH.1.1 | **El estado de cada ahorrador**, derivado del recibo (hechos 94–95, 99–100) | 🔨 | C1 + C2 en `main`: `GET rh/caja-de-ahorro/ahorradores` y `…/ahorrador/:empleado`, los dos de sólo lectura. El padrón se agrega en la base (61,307 filas crudas = 15.2 MB) y la ficha corre el módulo puro; el umbral vive en un solo lugar y los dos caminos coinciden en los 8 campos (hecho 109). ⛔ Ningún campo se llama «saldo» y no hay ninguno de deuda (hechos 106–108). Falta **C3**. |
| CAH.1.1b | **El envío semanal al fondo**, contra el movimiento del Santander (paso 2 del hecho 103) — ficha en §0.1 | 🔨 **R1, C1 + C2** (2026-12-16): la propuesta pura en `libs/hr` (`envio-al-fondo.ts`: registrado, propuesto, varios candidatos, sin envío y nada que enviar; los seis motivos de rechazo) · `GET rh/caja-de-ahorro/envios` (cada semana registrada con su ahorro, su préstamo aparte, su envío o sus salidas candidatas, y hasta qué día llega el estado de cuenta) · `POST …/semana/:sabado/envio` (une la semana con la salida elegida; un candado por movimiento y otro por semana, y repetirlo no duplica) · `POST …/envio/reversa` y `…/reversa/autorizar` (pedir y firmar) · deshacer una semana con envío vivo se frena (`semana_con_envio`) · el libro cuenta lo enviado en la suma cero y dice «enviado al banco» medido. 🔨 **R2, C3** (2026-12-16): en «Caja de ahorro», la columna «Envío al fondo» con palabra y sin color (Enviado · Por confirmar · Elegir salida · Sin envío · Falta estado de cuenta · Nada que enviar), la cifra «Esperan su envío» (sólo lo que alguien puede resolver; «Sin dato» si la lectura falla) y, al abrir una semana registrada, su envío: la salida única ya elegida, la lista para elegir cuando hay varias, «Registrar envío» con confirmación, y «Deshacer envío» pedido por una persona y firmado por otra (quien lo pidió no ve «Firmar»); mientras la semana tenga su envío, deshacerla no se ofrece. En «Socios», con al menos un envío registrado, «Enviado al banco» muestra lo enviado y lo retenido pasa a «Retenido sin enviar»; sin envío sigue «Sin dato». El envío dice quién pidió deshacerlo y por qué. ⚠️ **Sin validación visual**: en prod no hay semanas registradas, así que la sección no aparece hasta el ensayo `[CAH.4.1]`, donde se mira. ⬜ R3 reclasificación (D4) · ⬜ D1 | `FONDO_CAJA_AHORRO` deja de crecer, y cada envío se casa con su movimiento del banco o se declara sin casar. **MEDIDA** en `caja-db` (`caja-de-ahorro.envio-real.spec.ts`, 8 casos), con siete mutaciones en rojo: sin filtro de tenant al leer el movimiento, sin mirar si el movimiento ya se usó, sin la guardia de la semana con envío (dos formas), el libro sin contar el envío, la ventana del SQL cortada en el último pago y las semanas deshechas que siguen contando. ⚠️ Una mutación queda verde a propósito: ensanchar la ventana del SQL no cambia nada, porque el SQL sólo preselecciona y la ventana la decide el módulo puro (probado en `envio-al-fondo.spec.ts`). ⚠️ El candado por movimiento no tiene prueba de concurrencia: se declara. **R2**, en vitest: `caja-de-ahorro-envio-formato.spec.ts` (7), `rh-caja-de-ahorro.envio.spec.ts` (8) y `rh-caja-de-ahorro-padron.envio.spec.ts` (2), con nueve mutaciones en rojo (la salida única sin elegir, elegir la primera de varias, el doble clic, ofrecer deshacer la semana con envío, «Firmar» para quien pidió, la lectura caída como cero, buscar envíos sin semanas registradas, Socios que ignora el envío y «sin envío» sin estado de cuenta) |
| CAH.1.1c | **La baja**: entregar el ahorro y cerrar la cuenta (paso 3) | ⬜ | Lo entregado sale del libro y la cuenta cerrada no admite un asiento más; la pantalla dice que el pago lo hace el fondo y que la Suite no lo atestigua |
| CAH.1.2 | **Asentar la semana**: un asiento por ahorrador y semana, **derivado del recibo** (D1 firmada), idempotente por *(persona, semana, concepto)*; reaplicar no duplica | 🔨 **C1 listo** (`libs/hr/src/lib/caja-de-ahorro/semana-de-ahorro.ts`): la derivación como función pura, con la llave por **sábado de calendario** (hecho 55) y la regla que **detiene la semana entera** ante cualquier diferencia que no sea el `guiddocument`. **23 pruebas corriendo con la config del propio proyecto** (`libs/hr/vitest.config.ts`), verificadas en rojo por **tres mutaciones** (elegir el primer importe · asentar por recibo · usar `period_from` como semana). Ejercida contra los 60,457 renglones reales y cuadrada al centavo contra un testigo SQL (hecho 60). · 🔨 **C2 en código**: el asiento es una **regla más del libro** (`semanaDeCajaDeAhorro` en `libs/finance/src/lib/cashbook/reglas.ts`), no una pieza paralela — la cuenta de la persona contra `FONDO_CAJA_AHORRO`, con `event_ref` *(persona, semana, concepto)* y **huella obligatoria** (hechos 61–62). **9 pruebas** más, dos mutaciones en rojo. ⚠️ **NO MEDIDO hasta que corra el CI**: el spec contra Postgres real (`caja-de-ahorro-semana.libro-real.spec.ts`) no se puede ejercer desde la laptop —el rol de prod es de sólo lectura— y se lee en el job `CGP-D.1`. · ✅ **C2 completo**: el orquestador `apps/api/src/modules/caja-de-ahorro/` (hecho 66: no cabe en `hr` ni en `finance`), con `GET semana/:sabado` que **no escribe** y `POST semana/:sabado/asentar`. **14 pruebas** con un doble que **aplica la ventana de verdad** —si no, cambiar `period_from` por `period_to` sólo tumbaría la prueba que mira el texto del SQL—, verificadas en rojo por **tres mutaciones** (la ventana · no leer los `event_ref` previos · saltarse el conflicto). Las **dos llaves repartidas en prod el 2026-12-11** (migración `20261211122006`, lote `1419`, 0.7 s: `ASENTAR` sólo en `tesoreria` + `superadmin`, verificado leyendo `role_permissions`, no la salida de la migración), partidas desde el principio por lo que midió `[NE.2.6]`. ✅ **C3 en código** (`apps/view/src/app/modules/rh/pages/rh-caja-de-ahorro.component.ts`): bandeja de 26 semanas, la más nueva primero, con el aviso del dato detenido arriba de todo (hecho 76), el detalle persona por persona al lado y el acto **Registrar la semana** detrás de confirmación —que dice que no se puede deshacer, porque `[CAH.1.3]` no existe—. Quien no tiene `HR_CAJA_AHORRO_ASENTAR` **no ve el botón**. Declarada `bandeja` en `scripts/tipos-de-pantalla.json`, en el menú de RH **y** en el de Finanzas. 11 pruebas de pantalla + 15 de redacción, con sus mutaciones en rojo (hecho 81). 🚀 **En prod desde el 2026-12-11** (commit `8921f400a`): los dos endpoints contestan 401 sin credencial y un inventado da 404 (hecho 85). ⬜ **No cierra**: nadie la usó con su papel (ley 15). ⬜ Para cerrar el módulo falta `[CAH.1.3]` (hecho 71). — criterio corregido por el hecho 51: la llave **no es el recibo**, porque el ODS trae una semana repetida | Reaplicar la misma semana deja un solo asiento (prueba negativa) **y** una semana con el recibo duplicado asienta **una sola vez**; si los dos ejemplares difirieran en importe, se detiene y lo declara |
| CAH.1.3 | **Revertir una semana** mal aplicada con un asiento contrario, nunca borrando | 🔨 **C1 + C2 + C3 listos** — y sin mecanismo nuevo: el reverso ya vivía en el libro, con sus cuatro candados dentro de Postgres (hecho 86). C1 decide qué se puede revertir hoy, en qué estado está la semana entera (`a medias` se nombra, no se promedia) y con qué llave se pide cada reversa; C2 agrega el **lote por semana** —120 asientos no se piden de a uno (ley 13)— con dos llaves nuevas, `HR_CAJA_AHORRO_REVERTIR` y `HR_CAJA_AHORRO_AUTORIZAR_REVERSA`, partidas porque **la base exige dos PERSONAS distintas**, no dos permisos. 32 pruebas, 10 mutaciones en rojo y 7 casos contra Postgres real (hecho 88). C3 pone el acto en la **misma pantalla** donde se registra, no se lo muestra a quien pidió la reversa y corrigió una promesa que `[CAH.1.2]` había dejado falsa en prod (hecho 89). El defecto del vencimiento, hallado leyendo la función de la base, está en el hecho 87; la ceguera de `check:pantalla` ante las plantillas, en el 90. ✅ Las dos llaves **ya están repartidas en prod** (migración `20261212092736`, derivada de D4; lote 1428, hechos 91 y 92): 12 pueden pedir, 15 firmar y **3 pueden firmar lo que pide tesorería**. ⬜ Falta que esas personas **vuelvan a entrar** (el JWT trae los permisos) y que una de tesorería y una de finanzas recorran el acto en prod con datos reales (ley 15): hasta eso, 🚀, no ✅. ⚠️ **Corrección del 2026-12-16 (`[CAH.2.2]`)**: de esos casos contra Postgres real, **6 de 13 estaban en rojo en el CI desde el día en que entraron** (job `caja-db`, que no frena el sello, así que nadie lo vio). La prueba firmaba con alguien sin el puesto que firma caja, y el libro lo rechaza (`CASHBOOK_FIRMA_POR_PUESTO`); y los rechazos se buscaban en minúsculas en un mensaje que Postgres escribe en MAYÚSCULAS (el código en minúsculas viaja en `constraint`). El servicio tenía el mismo error de lectura: firmar sin el puesto y «quien pidió no firma» salían como **error 500**, y en prod 12 de las 15 personas con la llave de firmar no tienen ese puesto. Arreglado en el servicio y probado de punta a punta en `[CAH.2.2]`. La prueba del libro se corrigió el mismo día **con autorización de Edgar** (ley 16): quien pide y quien firma tienen el puesto de tesorería, los rechazos se comparan por `constraint`, y el doble reverso se intenta en un savepoint, porque el error abortaba la transacción y el saldo ya no se podía leer (un tercer defecto, que tapaban los otros dos). 13 de 13 contra Postgres real; quitarle el puesto pone 3 en rojo y cambiar un código pone 1 | El saldo vuelve al valor anterior y los dos asientos quedan |
| CAH.1.2b | ⛔ **Registrar la semana frena si el recibo descuenta a alguien que no está inscrito** (hallado al escribir el guion de `[CAH.4.1]`, 2026-12-15; Edgar: «haz CAH.1.2b y empújalo», el mismo día): antes, `asentarSemana` asentaba a todos los del recibo y les abría su cuenta, sin mirar el padrón | 🧪 probado (2026-12-15) · se cierra con el paso 5 del ensayo | Con alguien descontado y sin inscribir, la semana entera queda detenida y lo dice por nombre; inscrito, entra. **Hecho:** la regla es `sinSerSociosAlPagar` en `libs/hr` (era socio **el día del pago**, con alta y baja inclusivas; basta una membresía no borrada que lo cubra). `verSemana` devuelve `sinInscribir` (nombre, lo descontado, día de pago) y `puedeAsentarse` en falso; `asentarSemana` responde 422 `descontados_sin_inscribir` **antes de escribir una línea o abrir una cuenta**; la bandeja la marca «Detenida». La pantalla muestra «Falta inscribir» con liga a Socios y apaga el botón diciendo por qué. Pruebas: 8 de la regla, 9 del servicio, 4 de la pantalla; 7 mutaciones, todas en rojo. Ejercida contra prod en sólo lectura con el rol de la laptop (sin superusuario): la consulta corre en milisegundos. ⚠️ **Consecuencia que se ve al soltar:** con el padrón vacío, **todas** las semanas salen «Detenida» hasta que RH inscriba |
| CAH.1.4 | **Préstamo**: alta con plazo y tasa vigentes, abono semanal, saldo pendiente, saldo anticipado | ⬜ | Un préstamo saldado antes de tiempo no cobra las semanas que faltan |
| CAH.1.5 | **Cierre de ciclo**: interés por persona según D3 y lo que se entrega, descontando el préstamo vivo | ⬜ | La suma de lo entregado + lo retenido = el fondo, al peso |


⭐⭐ **`libs/hr/src/lib/caja-de-ahorro/padron.ts` (C1, en `main`)** — funciones puras: `inscribir`,
`cambiarCuota`, `cambiarEstado` (suspender y reanudar son el mismo acto con dos destinos), `darDeBaja`,
y las tres lecturas a una fecha (`cuotaVigenteA`, `estadoVigenteA`, `eraSocioA`). Cada vigencia nueva
cierra la anterior **el día antes**: ni hueco ni solape, que es lo que el `EXCLUDE` de `CAH.0.6` exige.

⭐⭐ **`contrastarRecibo` es el control que invierte la flecha** (`CAH.1.0d`): seis marcas, y la que más
importa es **`no_es_socio`** — un descuento de caja de ahorro a alguien que nadie inscribió. Hoy ese caso
le abre una cuenta **inmutable** del libro sin que nadie lo autorice (hecho 119).

**30 casos, y la prueba puede dar rojo**: se mutaron tres cosas a propósito y las tres pusieron la batería
en rojo — que el no-socio pase como «cuadra» (2 rojos), que el alta acepte autoridad vacía (1) y que la
cuota nueva pueda empezar el mismo día que la vigente (1). Restaurado, 30 verdes.

⭐⭐ **C2 del padrón, en `main` (commit `a8fe0909d`, 2026-12-14)** — seis endpoints bajo
`/caja-de-ahorro/padron`: el padrón vigente (que además nombra a **quienes descuentan sin ser
socios**), inscribir, cambiar cuota, suspender o reanudar, dar de baja y el contraste de una semana.
El alta abre las **dos cuentas del libro dentro de la misma transacción** —que es el criterio de
`CAH.1.0a`—, rechaza a quien no está en la nómina (`no_esta_en_nomina`) y a quien ya es socio
(`ya_es_socio`). La cuota viaja en centavos con su moneda y declara que es una **retención neta**:
no lleva impuestos ni los causa (ley 2). Medido antes de empujar: `tsc` de `apps/api` en **0
errores**; los 4 hallazgos de `eslint` del servicio son la dependencia circular preexistente,
verificados idénticos contra la versión de `origin/main`.

⭐ **Una sola llave para los cuatro actos** (`HR_CAJA_AHORRO_PADRON`): son la misma decisión —la
membresía— y partirla dejaría a una persona sin poder corregir lo que ella misma dio de alta. No es
el caso del reverso, donde las dos llaves están partidas porque **la base** exige dos personas
distintas. La reparte la migración `20261214140936` a `recursos_humanos` y `superadmin`, que es
literal lo que dice **D4** (firmada el 2026-12-11). Esa migración lleva dos controles, y el segundo
es el que ninguna cuenta sola puede dar: que alguien la alcance, y que **todo el que administre el
padrón pueda además verlo** —`PADRON` sin `VER` es escribir a ciegas—. Simulado contra prod en sólo
lectura antes de aplicarla (clúster `7688376744939610156`): **13 personas** administrarían y las 13
ya tienen `VER`, así que los dos controles pasarían.

⬜ **Hueco declarado, no arreglado**: las 4 claves `HR_CAJA_AHORRO_*` que ya existían **no tienen
entrada** en `permission-meta.ts`, así que en `/admin/roles` se ven con su clave cruda. La nueva sí
la tiene.

### C2 · API
| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| CAH.2.1 | Alta/baja/cuota del ahorrador | 🔨 **C2 + C3 en prod**: los seis endpoints (`a8fe0909d`) y la pantalla «Socios de caja de ahorro» (`878922020`), y el aviso corregido con la lista «por inscribir» (2026-12-14). ✅ La llave está repartida en prod, ⬜ nadie la recorrió con su papel. **El alta ya corre contra base real** (`[CAH.2.2]`, 2026-12-16): con lo que manda la pantalla y como `app_runtime`, numera 1 y 2, abre las dos cuentas del libro y frena la segunda alta de la misma persona. 🧪 **Cuota, estado, baja, reingreso y contraste, contra base real** (2026-12-16, `caja-de-ahorro.padron-real.spec.ts`, 11 casos, como `app_runtime`). La prueba halló **cuatro defectos**, ya corregidos: (1) el contraste buscaba el recibo por `paid_on = sábado`, y en prod se paga en **viernes** (todos los renglones del 056 de 2026): no encontraba ninguno y marcaba a todo socio «sin descuento»; ahora lee la misma ventana con la que se registra (`period_from`). (2) y (3) Un cambio de cuota o de estado con fecha dentro de una vigencia ya cerrada cerraba la vigencia abierta con un fin anterior a su inicio, y la base respondía con un **500**; ahora es 422 y dice desde cuándo rige la vigente. (4) Una baja antes del último cambio, lo mismo; ahora es 422 `baja_antes_del_ultimo_cambio`. Y el doble clic, forzado con un candado, ya no puede chocar contra el `EXCLUDE`: el acto toma la fila del socio y el segundo intento recibe «la cuota nueva es igual a la vigente». Cinco mutaciones en rojo. En prod hay 0 socios y ninguna pantalla llama al contraste, así que ninguno de los cuatro le pegó a nadie | sí | ⛔ obligatoria — **el alta, MEDIDA** en `caja-db` (`caja-de-ahorro.servicio-real.spec.ts`); **cuota, estado, baja y contraste, MEDIDOS** en el mismo paso (`caja-de-ahorro.padron-real.spec.ts`) |
| CAH.2.2 | Aplicar y revertir la semana | 🧪 **probado contra Postgres real** (2026-12-16): el servicio REAL, como `app_runtime` y con lo que manda la pantalla, en 12 casos: el alta, el freno de quien no está inscrito (ni una línea, ni su cuenta), inscrita el día del pago sí cuenta, registrar (la copia de otro repositorio de nómina no entra), **el segundo intento no duplica** (contado en el libro), el recibo que cambió después de registrar (409, no entra nada), la reversa pedida dos veces (no duplica), la firma de quien la pidió (422), la de quien no tiene el puesto (**403 con su frase, antes 500**), la de quien sí (todo vuelve a cero) y otro tenant (no ve lo del primero; sin jornada, 422 con su nombre). Rojo con cuatro mutaciones del servicio. La base de prueba ahora trae el padrón y la nómina del ODS (`preparar-base-caja.js`). ⚠️ El job `caja-db` **no frena el sello**: si se pone rojo, avisa pero no detiene el despliegue | sí | ⛔ obligatoria — **MEDIDA**, en `caja-db` (paso «Caja de ahorro · servicio real»), incluido el segundo intento |
| CAH.2.3 | Préstamo: alta, abono, saldo | ⬜ | sí | ⛔ obligatoria |
| CAH.2.4 | Lectura: saldo por persona y del fondo, con su recorrido hasta el asiento | 🔨 **C1 + C2** (2026-12-16; ficha con el «sí» de Edgar el mismo día): `GET rh/caja-de-ahorro/libro` (cada persona con cuentas, el fondo y los tres controles de la ley 4: la cuenta contra sus asientos vivos, la suma cero de personas y fondo, y lo registrado contra lo que el recibo descontó esas semanas) y `GET rh/caja-de-ahorro/libro/:empleado` (cada movimiento con el acumulado, quién deshizo la semana y por qué, y el recibo del que salió). Los controles, puros en `libs/hr` (`libro-del-ahorrador.ts`). ⛔ **Ningún campo se llama «saldo»**: es lo registrado en la Suite; el libro todavía no ve la entrega (`[CAH.1.1c]`), el rendimiento, el otorgamiento del préstamo (`[CAH.1.4]`) ni el envío al banco (`[CAH.1.1b]`), y esas ausencias viajan como `false` para que la pantalla las diga. La suma cero se declara «no aplica» en cuanto el fondo tenga otro movimiento que las semanas. 🔨 **C3** (2026-12-16): en «Socios», la columna «Ahorro registrado» con la señal «No cuadra con el recibo» en la fila; arriba, «Registrado en la Suite» (ahorro, abonado al préstamo, retenido de nómina y «Enviado al banco: Sin dato») y el cuadre en palabras, que dice «No aplica» en vez de pintar verde; en la ficha del socio, sus movimientos en dos listas —ahorro y abonos al préstamo—, cada una con su acumulado, lo que se deshizo y por qué, y el recibo de cada semana, con «Lo que debe del préstamo: Sin dato». Si esta lectura falla, la lista de socios sigue y la columna dice «—». ⬜ Mirarla viva con un socio que tenga semanas (hoy, 0 socios en prod) | no | **MEDIDA** en `caja-db` (`caja-de-ahorro.libro-real.spec.ts`, 7 casos: libro vacío, dos semanas, el recorrido, el recibo que cambió, la semana deshecha, quien no se inscribió y otro tenant); seis mutaciones en rojo. La pantalla, en vitest (`rh-caja-de-ahorro-padron.libro.spec.ts`, 10 casos, y `caja-de-ahorro-libro-formato.spec.ts`, 12): seis mutaciones en rojo, entre ellas leer `value()` de una lectura en error, que tumbaba la pantalla entera |

### C3 · Interfaz
No se planea en detalle hasta que C0 tenga árbitro. Las cuatro pantallas previstas, con su tipo:
**Ahorradores** (lista de trabajo, RH) · **La semana** (acto único: aplicar/revertir, Tesorería) ·
**Préstamos** (lista de trabajo + detalle) · **Mi caja de ahorro** (consulta, teléfono, para una
persona sin capacitación). Cada una pasa por las cinco preguntas y por la skill `diseno`.

⭐⭐ **C3 del padrón: «Socios de caja de ahorro»** (`/rh/caja-de-ahorro/socios`, tipo `catalogo`).
Lo primero que se ve no es la lista, son **las personas a las que el recibo les descuenta sin estar
inscritas**: a cada una, registrar la semana le abre una cuenta **inmutable** del libro que nadie
autorizó, y hasta ahora no había dónde verlo. Después los socios, el suspendido primero y el resto
por nombre; las bajas quedan a un clic, con su conteo. La fila abre la ficha al lado, y ahí viven
los tres cambios: la cuota, suspender o reanudar, y dar de baja —separada, abajo y con
confirmación—. ⛔ Esa confirmación dice lo que la Suite **no** hace: no le entrega su ahorro, lo
paga el fondo y acá no queda registrado.

El número de socio **lo asigna el servidor** al inscribir (Edgar, 2026-12-15; ver la corrección de abajo).
La cuota se teclea en
pesos, acepta lo que sale de copiar una celda y viaja en centavos; dice su periodo y que es sin
impuestos.

**27 pruebas** del módulo de decisiones (`caja-de-ahorro-padron-formato.ts`) y **13 de pantalla**,
con tres mutaciones verificadas en rojo: que el número reutilice el de quien se dio de baja, que
las bajas se vean siempre y que una cuota de cero pase. ⭐ Dos defectos los encontró el
instrumento, no la lectura: la búsqueda traía a quien tiene la clave `E12` al teclear «1» (ahora
la clave y el número se buscan **exactos**; el nombre, por parte), y un `TS4104` de `p-table` con
`readonly` que `check:pantalla` dio por «tipa, 0 errores» y sólo vio `ngc`.

Se miró en producción el 2026-12-14, en escritorio y a 390 px, como superusuario: carga, el aviso, el
estado vacío y el alta. ⬜ Nadie la recorrió con su papel (ley 15). El modo oscuro se miró el 2026-12-15 (escritorio, alta y
390 px): ningún texto queda bajo el contraste mínimo y ninguna superficie se queda clara. La
llave `HR_CAJA_AHORRO_PADRON` **ya está repartida en prod** (la migración `20261214140936` la aplicó
otra sesión el mismo día; lectura: RH y superadmin la tienen); quien ya tenía sesión abierta debe
volver a entrar.

⛔⛔ **Corrección del aviso (2026-12-14, la vio Edgar en la primera revisión).** El aviso contaba
a quien el recibo le descontó caja de ahorro **en toda su historia**, con gente que ya no trabaja aquí:
unas cinco veces el trabajo real. Defecto mío de universo (ley 12): el número no decía de qué periodo
era. Ahora mira **las últimas cuatro semanas**, ancladas en la última con descuento (no en hoy: el
recibo llega días después), **dice ese periodo** («entre el 14 de noviembre y el 11 de diciembre») y
se abre a **la lista de esas personas**, cada una con «Inscribir», que abre el alta con su clave y,
como cuota, **su último descuento** (retención neta, sin impuestos). La fecha y quién lo autorizó se
repiten de la alta anterior de la sesión; la fecha **no** se inventa del primer descuento, porque el
recibo no prueba desde cuándo es socia. El SQL se ejerció contra prod en sólo lectura antes de
escribirlo: dio el mismo conteo y la misma ventana que la medición independiente, y la exclusión de
inscritos se probó con un padrón simulado (socio vigente fuera; dado de baja y borrado, dentro).
Pruebas: 44 de decisiones y 20 de pantalla, con cuatro mutaciones en rojo (aviso sin periodo, alta
sin cuota propuesta, recordar lo tecleado aunque el alta falle, «Inscribir» sin la llave).

⭐ **El número de socio ya no se pide (Edgar, 2026-12-15).** En el libro la columna `No.` sólo decía
«es socio» —de ahí salía la tasa del préstamo (hecho 111)—, y eso ya lo dice el padrón; a la persona la
identifica su clave de nómina. Ahora el servidor lo asigna al inscribir: el más alto que haya existido en
el tenant más uno, contando bajas y borrados, así que no se reutiliza. Las altas del tenant van de una en
una con un candado de la transacción, tomado antes de leer nada: dos altas a la vez no toman el mismo
número, y el doble clic sobre la misma persona frena en «ya es socio». Consecuencia: quien tenía
número en el Excel no lo conserva. El candado y la consulta se ejercieron contra prod en sólo lectura
(con un padrón simulado da el siguiente correcto y no cuenta a otro tenant). Pruebas: 5 del servicio y
una de pantalla (el alta no tiene el campo ni lo manda), con cuatro mutaciones en rojo.

### C4 · Proceso
| # | Item | Estado |
|---|---|---|
| CAH.4.1 | Ensayo con RH, Tesorería y Finanzas, con el padrón real y una semana completa — **guion abajo** | 🔨 guion escrito (2026-12-15) · ✅ D9: en producción (Edgar, 2026-12-15) · ⬜ la fecha, de Edgar |
| CAH.4.2 | Interruptor por si hay que volver al Excel durante el primer mes | ⬜ |
| CAH.4.3 | Apagado del Excel, con acta de qué saldo quedó como verdad y quién lo firmó | ⬜ |

#### `[CAH.4.1]` El guion del ensayo

> Para quien lo corre y para quien participa. Lo escribió Claude el 2026-12-15, a pedido de Edgar
> («arranca con el guion del ensayo»). Dónde se corre es **D9**, abajo; los pasos son los mismos en
> cualquiera de las dos opciones, salvo donde se indica.

**Para qué.** Que cada papel haga su acto **con su cuenta, en su equipo y con datos reales** antes de
la semana 1 de enero (D6), y que lo que falle se arregle antes y no en vivo (método §A.3b, nivel 3).
Las piezas ya están probadas por la máquina; lo que nunca se ha probado es **la gente usándolas**: el
alta contra la base real, registrar una semana y deshacerla entre dos personas.

**Quién.** RH (inscribe) · Tesorería (registra la semana y pide deshacerla) · Finanzas (firma
deshacerla; D4) · Claude o Sistemas mirando, sin tocar nada · Edgar aprueba por escrito al final.

**Cuándo.** A más tardar dos días antes de registrar la semana 1 de enero (D-2 del método). La fecha
y la hora las pone Edgar con RH, Tesorería y Finanzas.

**Antes de empezar** (lo prepara Claude y lo confirma en voz alta):

1. La migración `20261215141110_cah15` aplicada: le da `HR_CAJA_AHORRO_VER` al puesto **finanzas**.
   Sin ella, de quienes pueden firmar sin poder pedir, sólo una persona podía abrir la pantalla donde
   se firma (medido el 2026-12-15; la migración se niega a aplicarse si alguien queda escribiendo a
   ciegas).
2. Las tres personas **salen y vuelven a entrar** a la Suite: el permiso viaja en la sesión.
3. Se anota el commit que sirve `/api/health`: la aprobación es de ese commit.
4. RH trae la lista de socios del fondo (la columna `ESTATUS` del libro): es el testigo de a quién se
   inscribe. La lista «por inscribir» de la Suite dice a quién le descuenta el recibo, que no es lo
   mismo.
5. ✅ **Registrar frena si falta inscribir a alguien** (`[CAH.1.2b]`, hecho el 2026-12-15): si el
   recibo de la semana descuenta a alguien que no era socio el día del pago, la semana no entra y la
   pantalla dice a quién falta inscribir. Antes, registrar le abría su cuenta del libro —que no se
   borra— a quien cayera en el recibo. Se confirma que el commit anotado en el punto 3 ya lo trae.
6. ⛔ **La fecha «desde» del alta decide si la semana del ensayo entra.** Una persona cuenta como
   socia en una semana sólo si su alta es **del día de pago de esa semana o de antes**. Si RH inscribe
   con «desde» en enero, la semana de diciembre del ensayo seguirá «Detenida» y los pasos 6 a 9 no se
   pueden correr. Para cada socio se escribe la fecha real en que entró al fondo, la que dice el libro;
   si el libro no la tiene, una anterior al día de pago de la semana del ensayo, y se anota que fue así.

**Los pasos.** Cada uno dice qué se hace, qué se tiene que ver y qué cuenta como falla. Se cronometra
cada papel.

| # | Quién | Qué hace | Qué tiene que ver | Falla si… |
|---|---|---|---|---|
| 1 | RH | Abre **Socios de caja de ahorro** | El aviso con su periodo y la lista «Por inscribir» | no carga, o el aviso no dice de qué semanas es |
| 2 | RH | En cada persona que sí es socia según el libro: **Inscribir** en su fila, escribe *desde qué día* y *quién lo autorizó*, y **Inscribir** | El diálogo trae la clave y, como cuota, su último descuento; al guardar, «Inscrito como socio N…» y la persona pasa a la lista de socios. La segunda persona ya trae la fecha y la autoridad de la primera | pide un dato que el sistema ya sabe, o la cuota propuesta no es la del libro (anotar cuál) |
| 3 | RH | Intenta inscribir **otra vez** a alguien ya inscrito, y una clave que no existe | «… ya está inscrito con el número …» y «… no aparece en la nómina …»; no se guarda nada | se guarda, o el mensaje no dice qué pasó |
| 4 | RH | Al terminar, vuelve a mirar el aviso | Ya no lo cuenta quien quedó inscrito; los que quedan son los que el libro dice que **no** son socios | sigue contando a alguien inscrito |
| 5 | Tesorería | Abre **Caja de ahorro** y la semana más nueva | «Lo que se registraría», persona por persona, con su nombre y su importe. Si alguien del recibo no está inscrito, el bloque «Falta inscribir» lo nombra, el botón queda apagado con «Primero hay que inscribirlas en Socios.» y «Ir a Socios» lleva a la lista; con todos inscritos, el bloque no aparece | aparece alguien sin nombre, un importe que no cuadra con el recibo, o el botón encendido con alguien en «Falta inscribir» |
| 6 | Tesorería | **Sólo en la opción (b):** **Registrar la semana** y confirma | «Van al libro N movimientos por $…»; la semana queda registrada | el importe confirmado no es el que mostraba |
| 7 | Tesorería | **(b):** intenta registrar **otra vez** la misma semana (y antes, en el paso 6, el doble clic) | El botón dice «Ya está registrada.»; el doble clic del paso 6 no registró dos veces | entra un solo movimiento dos veces |
| 8 | Tesorería | **(b):** **Deshacer esta semana**, con un motivo («ensayo del 2026-12-…») | La semana queda «Espera otra firma»; a ella no se le muestra el botón de firmar | se deshace sin firma, o le aparece el botón de firmar |
| 9 | Finanzas | **(b):** abre la misma semana y **Firmar y deshacer**, y confirma | «Vuelven atrás N movimientos por $…», el mismo importe del paso 6; la semana queda «Deshecha» | no puede abrir la pantalla, o el importe no es el del paso 6 |
| 10 | Claude | Lee el libro en sólo lectura | Cada cuenta de caja de ahorro en cero; cada movimiento con su contrario | queda un peso fuera de cero |

**Lo que este ensayo NO cubre** (se declara, no se calla): la baja con entrega del ahorro
(`[CAH.1.1c]`, no existe), el envío al fondo contra el banco (`[CAH.1.1b]`) y los préstamos
(`[CAH.1.4]`), que siguen en el Excel hasta que existan.

**Aprobado** cuando los diez pasos dieron lo que dicen (en la opción (c), del 1 al 5 y el 10), con los
tiempos anotados, y Edgar lo firma por escrito con el commit que corrió. Sin firma, se mueve la fecha
del arranque o se recorta el alcance.

##### D9 · Dónde se corre el ensayo — decisión de Edgar (`[MET.PRECEDENTE.20]`)

> ✅ **Decidido por Edgar el 2026-12-15: opción (b), en producción** («sí, D9 en producción»). Se
> registra y se deshace la semana más reciente de diciembre en el mismo ensayo. Queda pendiente la fecha.

No existe una copia de la Suite que la gente pueda abrir desde su equipo: en el clúster sólo viven
`prod` e `ingesta` (método §A.3b). Las opciones, con lo que cuesta cada una:

| | Opción | Cubre | Cuesta |
|---|---|---|---|
| (a) | Montar una copia de la Suite | todo, sin tocar lo vivo | infraestructura nueva en `md`, que ya anda justo de memoria; no llega antes de enero |
| **(b)** | **En producción, con la semana más reciente de diciembre: se registra y se deshace en el mismo ensayo** | los diez pasos, con las tres personas | quedan en el libro, para siempre, los movimientos y sus contrarios de esa semana, con el motivo «ensayo». El saldo vuelve a cero; la historia no se borra (el libro no borra) |
| (c) | En producción, sin escribir en el libro: RH inscribe de verdad y Tesorería sólo mira lo que se registraría | pasos 1 a 5 | registrar y deshacer entre dos personas se haría por primera vez con la semana 1 de enero, con Claude mirando |

**Recomendación: (b).** Es lo que el método manda mientras no haya copia —el simulacro en producción,
cancelado con una acción del propio sistema—, y es la única opción que ensaya **deshacer**, que es
justo la red de la semana 1: si la red falla, que falle en el ensayo y no con la primera semana real.
El costo son movimientos de ensayo que quedan a la vista con su motivo y suman cero. Inscribir a los
socios (pasos 1 a 4) es el acto real en las dos opciones de producción, no un ensayo: lo que RH
inscribe ahí se queda.

---

## 8. Riesgos y bloqueos

| bloqueo | dueño | causa | qué lo destraba |
|---|---|---|---|
| ~~El HOY del ciclo vivo no está medido~~ | PM | ~~El archivo entregado es la plantilla en blanco~~ | ✅ **Dejó de depender de RH el 2026-12-10**: con `[CAH.0.1]` el ciclo vivo se mide desde los recibos. Pedir el libro sigue sirviendo para **contrastar**, no para arrancar |
| ⛔⛔ **La ingesta del desglose de nómina lleva 41 días detenida** (hecho 30), y el banco se corta **el mismo día** (hecho 12) | Plataforma / ingesta | Las 2,217,735 filas comparten `_synced_at` del **30-oct-2026**; la cabecera sí avanza (llega al 4-dic), así que hay **1,278 recibos sin desglose** | **Es lo primero que hay que destrabar**, y excede este frente: sin ingesta, el saldo por persona se queda clavado en octubre. Que dos fuentes distintas se corten el mismo día es la pista |
| ~20 semanas del ciclo no aparecen en el banco, y nada después del 30-oct | Tesorería | Probablemente **la misma causa** que el renglón de arriba, no un hecho del negocio | Reabrir con la ingesta al día; recién entonces tiene sentido buscar semanas faltantes |
| ⛔⛔ Las vistas hermanas de nómina **suman los tres repositorios sin exponerlo** (hecho 29) | Plataforma | `v_nomina_empleado` y `v_nomina_pago_periodo` no traen `_repo` | Todo importe sacado de ellas está inflado y **no se puede notar desde la vista**. Va a `AUDITORIA_BASE_INICIAL.md` como hallazgo propio |
| ~~El ingreso del ahorro no tiene testigo externo~~ | PM | ~~Entra por descuento de nómina: el banco sólo ve la salida~~ | ✅ **Resuelto por medición**: el testigo del ingreso es **el recibo de nómina**, que es el documento donde el descuento ocurre (hecho 20). El banco nunca iba a verlo, y eso ya no es una falta |
| ~~El ahorrador no tiene llave~~ | RH / NE | ~~`hr.employees` sigue en 0 filas~~ | ✅ **Dejó de bloquear**: la llave es `employee_code` (hecho 21). `hr.employees` sigue en 0 y **ya no importa para este frente** |
| ⚠️ Los tres padrones no están ligados entre sí | RH | `person_code` (asistencia) liga **0** con `identity.users`; que `employee_code` calce con ellos está **NO MEDIDO** | Trabajo propio, en `[CAH.0.2]`. No bloquea C0 del frente: la caja de ahorro se liga por `employee_code`, que es el del documento |
| La tasa vigente no se puede leer del archivo | Dirección | Las fórmulas que la aplican apuntan a celdas vacías | D3 por escrito |
| La ventana de arranque | PM | El ciclo corre de enero a diciembre | D6 antes del arranque del ciclo nuevo |

---

## 9. DoD (las 7)

- [ ] Ficha de §0 firmada por Edgar
- [ ] HOY medido con su testigo (CAH.0.1)
- [ ] Capas C0→C3 recorridas por rebanada, cada una verificada antes de abrir la siguiente
- [ ] Pruebas negativas por cada compuerta (reaplicar la semana, revertir, baja a mitad de ciclo)
- [ ] Permiso por acto repartido en prod
- [ ] Usado por su papel, en su equipo, con datos reales (CAH.4.1)
- [ ] Lo NO MEDIDO declarado en el doc, nunca pintado como cero

---

## 10. Bitácora

| fecha | qué | dónde |
|---|---|---|
| 2026-12-23 | **`[CAH.1.0e]` el padrón estaba en cero a nueve días del arranque, y la persona que inscribe no tenía llave.** Medido en prod (sólo lectura): 0 socios, 0 asientos de caja de ahorro en el libro, 95 personas con descuento en las últimas 4 semanas, y en 30 días 72 lecturas de las pantallas y **ninguna escritura**. Como desde `[CAH.1.2b]` una semana con alguien sin inscribir no entra, **ninguna semana podía registrarse**. Edgar decidió que inscribirse parte de la lista de nómina y que las inscripciones las recaba Servicios al Personal: el alta escoge de la nómina vigente y propone la cuota a quien ya ahorra; la persona recibe `VER` + `PADRON` por persona. Lo que apareció al medir: `terminated_at` viene lleno en todas las filas de la vista de empleados (lo vigente es `status` A/R), y el alta dejaba inscribir a una baja. | `caja-de-ahorro.service.ts`, `rh-caja-de-ahorro-padron.component.ts`, migración `20261223203014` |
| 2026-12-16 | **`[CAH.1.1b]` R1: la semana se une con la salida del banco que la mandó al fondo.** Ficha grande firmada (§0.1), con D1 abierta. Lo que la medición puso en el diseño: desde noviembre la salida es un cheque cobrado en efectivo que no dice qué es, así que **la Suite propone y una persona confirma** (D2), y un cheque que cabe en dos semanas deja a las dos esperando la elección. El préstamo no se busca en el banco hasta contestar D1. Lo que el diseño cerró por adelantado: la cuenta de banco del libro **sí admite** la salida (`allows_negative`), así que el riesgo de «sin fondo no gasta» queda descartado; y el movimiento del banco entra en la huella del asiento, de modo que volver a registrar la misma semana con otro cheque, sin deshacer antes, lo rechaza el libro. ⚠️ El filtro de tenant de las lecturas del banco se escribió explícito además de RLS, porque la base de prueba no tiene RLS en esas tablas y sin él la prueba de otro tenant no podía dar rojo. | `libs/hr/src/lib/caja-de-ahorro/envio-al-fondo.ts`, `caja-de-ahorro.service.ts`, `caja-de-ahorro.envio-real.spec.ts`, §0.1 |
| 2026-12-11 | **`[CAH.1.2]` C2: el asiento entra al libro, y el libro ya tenía la idempotencia hecha.** Se midió `cashbook` antes de escribir (§1.9, hechos 61–65) y la medición ahorró dos piezas: la **llave de idempotencia ya existe** como índice único de `entries`, y la contrapartida **no necesita migración** porque se abre al usarse. Lo que sí apareció es una trampa que ninguna lectura del código muestra: **sin `event_hash` el libro se traga un importe corregido en silencio**, y por eso la regla la manda siempre y hay una prueba contra la base real que lo ejerce a propósito. Otra: **el `business_date` es siempre la jornada abierta**, así que la semana vive en `value_at` y en la llave, no en la fecha del asiento. De paso se quitó `llaveDeAsiento` de `libs/hr`: había quedado **la misma llave definida en dos lugares y con dos formatos distintos** (`CAH:…` y `cah:…`), que es como empieza un peso contado dos veces (ley 9) — la identidad la define el libro. | `reglas.ts`, `identidad.ts`, `libro-efectivo.contract.ts`, §1.9 |
| 2026-12-11 | **`[CAH.1.2]` las dos llaves EN PROD, y el "NO MEDIDO" de C2 cerrado por el CI.** Migración `20261211122006` aplicada (lote `1419`, 0.7 s) y verificada **leyendo `role_permissions`**, no la salida de la propia migración: `ASENTAR` quedó sólo en `tesoreria` y `superadmin`; `VER`, en los cuatro papeles de D4. Alcance medido por las tres vías: **19 ven, 12 asientan** — igual que la simulación previa (hechos 74). Y el spec contra Postgres real de C2 **corrió y pasó: 6 casos, 102 ms** (hecho 73), así que la advertencia que el commit anterior dejó abierta ya no está abierta. ⚠️ El vigía había frenado el despliegue por `NO_MEDIDO`, no por falta de esquema, y eso **estuvo bien**: una migración que sólo hace `UPDATE` no permite probar que el código no dependa de ella, y la compuerta se niega a adivinar (hecho 75). ⬜ Sigue faltando C3, y para **cerrar** el módulo, `[CAH.1.3]`: sin el reverso, una semana asentada no se deshace desde el sistema (ley 13). | migración `20261211122006`, §1.10 |
| 2026-12-11 | **`[CAH.1.2]` C2 completo: la semana entra al libro, y el acto no cabía en ninguna de las dos librerías.** El orquestador vive en `apps/api/src/modules/caja-de-ahorro/` porque necesita las dos mitades y los límites de Nx lo prohíben **en las dos direcciones** (hecho 66): no es una excepción al límite, es dónde el límite lo pone. Dos verbos y **dos llaves** (`VER` sólo lee lo que se asentaría; `ASENTAR` escribe), partidas desde el principio por lo que ya costó `[NE.2.6]` —desplegado en prod y **sin poder producir una fila** porque una sola clave gateaba cinco verbos—, y **repartidas en prod** con la migración `20261211122006`: `ASENTAR` a tesorería, que es quien D4 nombra. ⭐ Lo que la medición agregó al diseño: el nombre del ahorrador **ya existe y es único** (hecho 67), la ventana va por `period_from` y no por `period_to` (hecho 68) y el reparto suma **2 personas**, no doce, porque diez de las doce ya eran `superadmin` (hecho 70). ⛔ Y lo que **no** se tapó: no existe todavía el acto que revierte una semana asentada (hecho 71), así que el módulo **no está entregado** aunque funcione. De paso se midieron dos rojos del árbol para **no** atribuírmelos (hecho 72). | `apps/api/src/modules/caja-de-ahorro/`, `permissions.ts`, migración `20261211122006`, §1.10 |
| 2026-12-11 | **`[CAH.1.2]` C1: la semana se deriva del recibo, y la llave NO es `period_from`.** Se midió antes de escribir (§1.8, hechos 55–60) y la medición corrigió dos cosas de mi propio plan: los periodos del ODS **se solapan**, así que la llave pasó a ser el **sábado de calendario**; y el defecto de carga no es «una semana» sino **tres semanas enteras y siete personas sueltas** entre 2020 y 2026. La regla quedó más estricta de lo que el plan decía: dos renglones son el mismo recibo recargado **sólo si coinciden en todo menos el `guiddocument`**; cualquier otra diferencia **detiene la semana entera**, y una semana no se asienta a medias. Probada por **tres mutaciones** —una de ellas destapó que mis pruebas **no cubrían la llave**, y se agregó la que faltaba—, y **corrida con la config del propio proyecto**: la primera vez el spec importaba de `vitest` y con `globals: true` **no habría cargado**, o sea que habría reportado 0 casos en vez de rojo; lo frenó `check-spec-vivo.js` en el push y **ejercida contra los 60,457 renglones reales**, cuadrando al centavo con un testigo SQL. De paso se corrigió `repo-de-nomina.ts`: su razón nº 1 para elegir `12677b5d` (**«cuadra 1.0033»**) **se cayó** —era el defecto, no calidad— y el **2.3 %** que ese archivo declaraba «medido, no entendido» **queda explicado**. | `libs/hr/src/lib/caja-de-ahorro/`, `repo-de-nomina.ts`, §1.8 |
| 2026-12-11 | ⛔⛔ **Corrección del hallazgo anterior, y agranda el agujero** (hecho 83). Dije que `check:templates-types` «no ve un elemento desconocido». **Falso, y lo afirmé sin aislar el mecanismo**: corriendo `ngc --noEmit` crudo, con un error de TIPO y un elemento inexistente puestos a la vez en el mismo archivo, devuelve **30 errores, todos `TS`, cero `NG`, ninguno de los dos míos**. La compuerta que el repo tiene para «los tipos DENTRO de las plantillas» hoy, en este checkout, **no revisa ni una plantilla**: es verde por aborto. El candidato a causa está medido —`pdfjs-dist` declarado en `package.json` y ausente de `node_modules`, que produce `TS2307`— pero **no comprobado**: excluir esos archivos de un `tsconfig` de prueba dejó 3 `TS2307` vivos y el resultado fue el mismo. Queda **para Edgar**, porque la prueba es `npm install` sobre el árbol compartido con cuatro sesiones adentro | esta sesión |
| 2026-12-11 | ⛔ **C3 tiró el build de `main`, y lo que importa es qué no lo vio** (hecho 82). Un selector de PrimeNG mal escrito —`p-confirmDialog` por `p-confirmdialog`— dejó a `main` sin poder desplegar hasta `94ea907bb`. **Dicho como corrección**: reporté «tipa con 0 errores semánticos» y «cumple las 13 reglas» como si eso cubriera la plantilla, y **no la cubre**. Lo medí después por mutación: ni `check:pantalla` ni `check:templates-types` —ni con `--all`— ven un elemento desconocido. ⭐ Queda **declarado, no resuelto**: para esta familia de defectos el único instrumento es el build del CI. El sustituto barato, de diez segundos, es contar con `grep` cómo escribe el repo la etiqueta antes de usarla por primera vez. ⚠️ **Y un segundo daño del mismo tramo, ya reparado** (`c43d0f85b`): el commit de C3 borró la declaración de `comercial-customers` que otra sesión había agregado entre mi `fetch` y mi `push` — mi control contaba **archivos**, y una reversión DENTRO de un archivo compartido no cambia esa cuenta | esta sesión |
| 2026-12-11 | **C3 en código: la pantalla de la semana** (§1.11, hechos 76–81). Antes de la primera línea de plantilla se midió qué tiene que decir, y lo medido **cambió qué va arriba**: el cuello no es la lista de semanas sino que **el recibo lleva 42 días sin llegar** (hecho 76), así que una bandeja corta se leería como «ya no falta nada». Tipo `bandeja`, una sola pregunta y sin «y»: *¿qué semanas faltan por registrar?*. La cifra «Falta registrar» suma **sólo lo pendiente** —ni lo registrado ni lo detenido—, y eso tiene su prueba. ⛔ **Lo que no promete**: el botón confirma diciendo que **no se puede deshacer desde aquí**, porque `[CAH.1.3]` no existe. ⚠️ **Declarado, no resuelto**: la lista tarda **778 ms** y una semana **~490 ms**, las dos por un recorrido completo de `add_nomina_detalle` (hecho 80); el índice parcial que lo arreglaría **no se creó en una rebanada de interfaz**. **Miré**: `check:pantalla -- rh` (tipa 0, cumple las 13 reglas, 0 NUEVAS), las 26 pruebas en verde y sus mutaciones en rojo | esta sesión |
| 2026-12-11 | **D1, D4 y D6 firmadas, y la medición C0 de R2 tumbó la cifra con la que cerré `[CAH.0.1]`.** Antes de escribir una línea se midió el grano del descuento (§1.7, hechos 49–54). Lo central: la llave *(recibo, persona, concepto)* **es única y aun así no sirve**, porque la semana del 13-jun está **cargada dos veces** en el repositorio —402 recibos para 201 personas, ejemplares idénticos hasta en la marca de carga—. ⛔⛔ **Dicho como corrección**: publiqué que el descuento cuadra **1.0033** contra el pasivo contable y **esa cifra estaba inflada por ese defecto**; la razón real es **0.9801**, y el otro repositorio da **0.9807**. Los dos coinciden, y **el 2.3 % que D8 declaraba sin explicar era esto**. La recomendación de D8 sigue en pie pero por cobertura, no por cuadre. Abierto `AUD-DAT.41`, que excede al frente | esta sesión |
| 2026-12-11 | **`[CAH.0.4]` en código, sin aplicar — la regla deja de ser un número en una celda.** Se midió prod (§1.6, hechos 43–48) y apareció algo que excede al frente: **nueve tablas llevan vigencia y ninguna impide que dos reglas valgan a la vez** (cero `EXCLUDE` en toda la base). Esta nace con ese invariante puesto, y **la migración se prueba a sí misma**: intenta el solape dentro de un savepoint y se niega a aplicarse si la base lo acepta. Ensayada entera contra prod en una transacción que terminó en `ROLLBACK`: ni la tabla ni la extensión quedaron. ⚠️ **Dicho como corrección**: escribí que con `FORCE RLS` el dueño no vería filas de otros tenants y **es falso para un superusuario** — se midió, da 1 con RLS forzado, y el código quedó con la premisa corregida. La tabla **nace vacía**: los valores son D3 | esta sesión |
| 2026-12-11 | **`[CAH.0.3]` medido: la base rechaza la cuenta prohibida.** Se leyó el CI del commit `e292002b4`. El spec contra Postgres real **corrió y pasó (5 ✓, 57 ms)**, y el log del servidor deja la prueba con el nombre de la restricción. Con eso la afirmación del item deja de ser mi lectura del `CHECK` y pasa a ser una medición: **el ahorro y el préstamo no caben en la misma cuenta**. ⚠️ **Dicho como corrección**: al cerrar el tramo anterior declaré el spec como NO MEDIDO «hasta que corra el CI» — ya había corrido. ⛔ **Y un hallazgo que no es del frente**: el job `CGP-D.1` viene **rojo en TODOS los commits de `main`** que se miraron (10 de 10), con 26 fallas en `caja/` y `caos/` que no son de esta rebanada. Un rojo permanente convierte a ese job en un instrumento que ya no avisa: cualquier rebanada que registre ahí su prueba queda legible sólo abriendo el log | esta sesión |
| 2026-12-10 | **`[CAH.0.3]` en código, sin empujar — y la base confirmó el hallazgo.** Se midió `cashbook` en prod (sólo lectura): §1.5, hechos 37–42. Lo central: el `CHECK` que obliga a **dos** cuentas está medido en el catálogo (38), el titular «empleado» ya es admisible y la fábrica que lo usa **nunca se ejerció en prod** (37, 39), y **no hay endpoint de alta de cuentas** — el patrón de la casa es abrirlas desde la regla que las necesita (40). ⭐ **Decisión tomada y anunciada, no elevada**: no se siembran las 149 cuentas, porque **61 serían de gente que ya no trabaja acá** y una cuenta es inmutable (41–42). Quedan las dos fábricas en el contrato (+10 pruebas de forma) y el spec contra Postgres real registrado en el CI, con su **prueba negativa**: abrir la cuenta de ahorro admitiendo saldo negativo tiene que fallar. ⚠️ Ese spec **todavía no corrió**: sin `CAJA_TEST_DB_URL` se declara NO MEDIDO, no verde. ⛔ Nota de método: la primera escritura de este bloque duplicó medio documento porque el texto trae un `$` pegado a un acento grave y `String.replace` lo lee como «insertá todo lo anterior»; se restauró desde `origin/main` y se rehízo con reemplazo por función | esta sesión |
| 2026-12-10 | **`[CAH.0.5]`: el índice en prod, y el item corregido por la medición.** Antes de construir se midió con `EXPLAIN (ANALYZE, BUFFERS)`, y el índice que el plan pedía resultó **no entrar en el plan de la consulta**: el lado de la cabecera ya tenía el suyo. Lo caro eran los **60,457 pinchazos** a la cabecera por consulta. Creado `add_nomina_numempleado_repo_idx` como `postgres`, fuera del aplicador, con `lock_timeout` alto: **1.1 s, 2.1 MB**, válido, sin transacciones viejas en el camino ni restos `INVALID`. El saldo de una persona pasó de **1,272 ms a ~285 ms** y el plan ahora abre por los 483 documentos de la persona. ⚠️ **Dicho como corrección**: predije «decenas de milisegundos» y no fue — le había atribuido 4 ms al recorrido del detalle, pero esos 4 ms eran sólo su I/O; el CPU de recorrer 2.06 M filas es lo que queda. Por eso el índice de 100 MB **no se creó**: se decide con una pantalla real que medir. La migración `20261210164940` **verifica y no crea** (el rol de la api no es dueño de `contpaqi_nom`, y el `lock_timeout` de 15 s del aplicador dejaría el índice `INVALID`), y se probó contra prod en verde y en sus dos rojos | esta sesión |
| 2026-12-10 | **`[CAH.0.1c]` probado, sin empujar — y una «verdad absoluta» corregida.** Se midió prod (sólo lectura) para contestar cuál de los tres repositorios manda, y la respuesta cambió el diagnóstico: §1.4, hechos 32–36. Lo central: **son copias probadas por llave** (5,108 de 5,112 pares persona-fecha están en los dos repositorios vivos, 4,986 con el importe idéntico), `12677b5d` y `1c7bf869` **no comparten ni un `guiddocument`** (dos bases de empresa, mismos recibos re-llaveados) y `d112b0ed` es copia congelada de `1c7bf869`. Queda la declaración en `libs/hr/src/lib/nomina/repo-de-nomina.ts` (+8 pruebas), el candado `scripts/check-nomina-repo.js` (12 casos de autoprueba, **verificado en rojo tres veces contra el árbol real**) enganchado al push y al CI, y **D8** abierta con recomendación. ⭐⭐ Y se corrigió `VERDAD_ABSOLUTA` §40.8, que decía que ContPAQi «dejó de triplicar el 2026-10-30»: los tres repositorios tienen el mismo `_synced_at` de ese día — **no se cortó la triplicación, se cortó la ingesta de las copias** (§40.8b) | esta sesión |
| 2026-12-10 | Análisis estructural del libro vigente (5 hojas, ~30,300 fórmulas) leyendo el XML: 0 % de descuentos registrados, 7 fórmulas a columnas vacías, 91 rótulos perdidos, 0 validaciones. Frente propuesto, estado ⬜, sin fila en el roadmap | esta sesión |
| 2026-12-10 | **R0 en código** (`[CAH.0.0]`, commit `eecbee5f2` en `origin/main` — el commit se armó fuera del árbol compartido, así que el SHA local no es el que quedó publicado): migración `20261210132729` con la regla por concepto en `priority 56` y el `UPDATE` de los 22, más el candado con 17 casos y 5 pruebas negativas. **Causa raíz medida**: la regla específica de caja de ahorro exige `code ^613$` y la genérica de nómina (`code ^610$`, `priority 90`) no mira el concepto y se evalúa 60 puestos antes — el mismo defecto de colocación que `[CB.52.1]` | esta sesión |
| 2026-12-10 | **`[CAH.0.1]` en prod, y el cuadre de tres vías cerrado** (§1.3, hechos 25–31). Migración `20261210141228` aplicada (lote `1399`, 1.3 s): la vista trae **2,217,735** líneas. La caja de ahorro resultó tener **código propio** en el recibo desde 2017 (`056` ahorro, `057` préstamo), hay **149 ahorradores** en 2026 y el saldo de cada uno se recorre hasta su línea. **El cuadre contra el pasivo contable da razón 1.0033.** ⚠️ Tres cosas que no se declaran como éxito: la ingesta del desglose lleva **41 días detenida** (y el banco se corta el mismo día), las vistas hermanas **suman los tres repositorios sin exponerlo**, y mi primer cuadre dio 163 % porque el filtro de texto atrapaba también el préstamo — lo destapó el testigo externo, no leer el SQL | esta sesión |
| 2026-12-10 | **R1 arrancada, y el bloqueo que la detenía resultó falso** (`[CAH.0.1]`). Se midió prod (sólo lectura) para contestar «¿el saldo por persona existe en algún sistema o sólo en el Excel?». Resultado en §1.2, hechos 15–24. Lo central: el pasivo contable **se salda cada mes** y su `saldo_ini` es del ejercicio, así que mide flujo y no fondo (descarta una opción de D7); la contabilidad **no sabe de quién es cada peso** (36–50 líneas/mes para ~188 personas, `concepto` vacío en 927 de 927); pero **`contpaqi_nom.add_nomina_detalle` tiene 2,060,165 líneas de recibo con concepto e importe por persona**, y el padrón de nómina está publicado con 1,741 personas. Escrita la migración que lo publica por vista, con el join por `(guiddocument, _repo)` porque el ODS trae más de un repositorio. **Sin aplicar** | esta sesión |
| 2026-12-10 | **R0 aplicado en prod y verificado leyendo prod** (`[CAH.0.0]`). `sh ops/prod/aplicar-migracion.sh database/migrations-newdb/20261210132729_bank_rules_caja_de_ahorro.js` → identidad del clúster verificada (`7688376744939610156`), lote `1398`, 0.8 s, y la migración imprimió lo que había predicho: «regla 56 en su lugar · 22 movimientos reclasificados». **El testigo independiente** —una lectura aparte, con el mismo instrumento de la medición de partida— dice: los 34 del circuito en `caja_ahorro`, 22 con `category_reason = 'CAH.0.0…'`, **0** falsos positivos, y la regla 56 colocada entre `comision_bancaria` (55) y `ingreso_devolucion` (60). ⭐ **No hubo que esperar al despliegue**: el motor compila las reglas desde `finance.bank_classify_rules` en cada descarga, así que la API que ya corría (`55999372c`) la toma sola. La 2ª métrica del frente pasó de **35 % a 100 %** | esta sesión |
| 2026-12-10 | **Medido en pg-prod, sólo lectura** (clúster `7688376744939610156`, cuenta sin permiso de escritura), con `database/scripts/medir-caja-de-ahorro.js`: 34 movimientos de caja de ahorro en 2026, **todos salidas, 0 entradas**, en 30 semanas distintas (12-ene → 30-oct); **sólo 12 clasificados** como `caja_ahorro`, 21 como `nomina` y 1 como `cobranza`; `cashbook` vivo con 1,031 asientos y `holder_kind='empleado'` permitido; `hr.employees` en 0 filas. De ahí salen la 2ª métrica y la rebanada R0 | esta sesión |
