# Fase FC · Anexo FCO — Flotilla bajo control: la ruta del dinero, el taller y el expediente

```
OBJETIVO: que cada peso, cada servicio de taller y cada documento de la flotilla quede amarrado a su
          unidad, a su viaje cuando aplique y a su USO (entrega, traspaso, recolección, venta en ruta
          y preventa, administrativo, prestación), y se controle contra un presupuesto y contra lo que
          esa operación produjo — sin vale amarillo ni autorreporte.
MÉTRICA:  gasto de flotilla (conceptos de §3) CONFIRMADO a una unidad — HOY (2026-12-04, 90 días):
          0 % de $2,651,257 (2,463 renglones; 727 sólo «sugeridos» por el motor de FCU)
          → META: ≥ 95 % del mes cerrado, 2 meses seguidos, para <fecha que fija el PM en D2>.
          De frente (§9): viáticos liquidados con evidencia del GPS HOY 0 de 418 renglones ·
          servicios de taller con orden cerrada (factura + garantía) HOY 1 registro contra 142
          renglones de Kepler · unidades y choferes con documentos vigentes cargados HOY 0 de 58 y 0 de 27.
CAPA TOPE: C3
ÁREA:      Logística (con Finanzas: paga; Logística: dice de qué unidad y de qué viaje)
DUEÑO:     <lo asigna el PM — D2>
ESTADO:    ⏸️ PROPUESTO — reabre la fase FC si el PM firma D1. Nada de esto está en código.
```

> **Medido con:** `pg-prod` (`system_identifier` 7688376744939610156), usuario nominal de **sólo
> lectura** (`transaction_read_only = on`), 2026-12-04; ventana de gasto 2026-09-05 → 2026-12-03.
> Pantalla viva: la vista y la API locales contra prod en sólo lectura, con **toda escritura
> bloqueada** (no-GET → 403), recorridas como 5 personas reales con sus permisos efectivos.
> Los guiones quedaron fuera del repo (`C:\DEV\_tmp\logistica-auditoria\`).

---

## 1. El pedido

Lo trajo Francisco el 2026-12-04, de las **primeras opiniones de los operadores** al usar el módulo,
más lo que él agregó:

| # | Lo que se pidió (cita, resumida) | Efecto en este anexo |
|---|---|---|
| 1 | «Deficiencias en el catálogo de vehículos» | Frente F4: ficha única (la de FCU) abierta desde Flotilla; sede y tipo |
| 2 | «La falta de un archivo digital tanto de vehículos, contratos, choferes, licencias, tarjetas de circulación, certificados físico-mecánicos y de emisiones, certificado médico, bitácoras» | Frente F4: expediente con vencimientos |
| 3 | «Conexión entre proveedores con el catálogo de proveedores» | F3: el taller sale del catálogo, no de texto libre |
| 4 | «El mantenimiento, y se le da seguimiento, como diagnóstico, aceptar la cotización y se cierra con la factura y garantía, contacto con las agencias o talleres» | Frente F3: orden de servicio de taller |
| 5 | «Es un área renuente a la transformación digital que se nos está yendo» | §6 (por qué FCU no despegó) y frente F0: la primera impresión |
| 6 | «La ruta del dinero: gasolina, mantenimiento, permisos, comidas, viáticos, talachas, para un control presupuestado; hoy salen de la manga o en un vale amarillo» | Frentes F1 y F5 |
| 7 | «Las hojas de liquidación de viáticos y comidas son una vacilada, con una firma del jefe que no amarra con la operación sino con un reporte autodidacta de cada chofer o ayudante» | Frente F2: la liquidación sale del GPS y de la guía; la firma, sólo para excepciones |
| 8 | «Amarrar la logística de recolección de mercancía, o entregas de pedidos, ventas de rutas a bordo con combustible, preventa vs efectividad, traslados administrativos, y prestaciones como combustible» | El gasto se clasifica **por uso** (§3) y cada uso se mide contra lo que produjo (F5); la prestación sale del costo operativo (D12) |

---

## 2. En una pantalla

| Hecho (medido 2026-12-04) | Cifra |
|---|---|
| Viajes de Kepler (guía de embarque) en 60 días, 9 sucursales | **2,036** |
| Embarques registrados en la Suite en el mismo periodo | **13** (0.6 %); **0 cerrados** desde junio |
| Viajes de Kepler de los últimos 30 días ya ligados a una unidad de Flotilla (`erp_shipment_trips.vehicle_id`) | **1,071 de 1,081** — el viaje→unidad ya está resuelto |
| Gasto de flotilla en Kepler, 90 días (conceptos de §3, sin comisiones ni apoyos) | **$2,651,257** en 2,463 renglones (~$884 K y ~820 renglones al mes) |
| De ese gasto, confirmado a una unidad | **0 renglones** (727 sólo sugeridos) |
| Preventa, 30 días: visitas → con pedido | 3,219 → 2,529 (**78.6 %**), 11 vendedores; de 690 sin venta, 391 con motivo. Pedido → entregado: **NO MEDIDO** |
| Unidades con alias para que el motor sugiera | **14 de 58** (sólo las de la hoja de Transportes) |
| Unidades vivas en Flotilla · choferes y ayudantes | 58 · 27 |
| Documentos de unidades o choferes guardados en la Suite | **0** — no existe dónde guardarlos (ni en Logística ni en `hr`) |
| Unidades con fecha de vencimiento del seguro | 3 de 58 |
| Unidades con sede · color · odómetro capturados | **no existe el campo** · 0 de 58 · 0 de 58 |
| Choferes con licencia · teléfono · usuario de la Suite | 0 · 0 · 0 de 27 |
| Mantenimientos registrados en la Suite | **1** (2026-12-02) contra 142 renglones de mantenimiento en Kepler en 90 días |
| Viáticos pagados en 90 días (conceptos 027 y 128) | 418 renglones, $162,794; **0** liquidados desde *Pagos de viaje* (0 de 35 operaciones completas el 3-dic) |
| Alertas del GPS generadas · atendidas | 36,015 · **0, nunca** (86 % «sin señal») |

---

## 3. La ruta del dinero, medida

Fuente: `analytics.v_fleet_expense_lines` (la vista de FCU sobre los gastos X-A-10 de Kepler, sin
cancelados), agrupada por **el concepto de Kepler**. ⭐ **Kepler ya separa el gasto por USO**: hay un
concepto de combustible para ventas (078), otro para traspasos (514), otro para recolección en
proveedores (121) y otro para lo administrativo (038). Ventana 2026-09-05 → 2026-12-03.

| Uso | Conceptos de Kepler | Renglones | Importe | Sugeridos | Confirmados | Se mide contra (F5) |
|---|---|---:|---:|---:|---:|---|
| Venta en ruta y preventa (vendedores) | 078 combustible ventas | 791 | $902,767 | 30 | **0** | la venta de su ruta; visitas → pedidos (78.6 %) → entregados (NO MEDIDO) |
| De la unidad: taller, llantas, trámites | 267 · 240 · 076 · 024 · 099 · 255 · 068 · 156 · 188 · 022 · 045 · 025 · 044 · 300 · 101 · 135 · 309 | 196 | $748,142 | 25 | **0** | km del GPS de la unidad; presupuesto por unidad (FCU) |
| Traspaso entre sucursales | 514 combustible · 027 viáticos | 694 | $324,679 | 385 | **0** | cajas traspasadas por viaje (guía de embarque tipo traspaso) |
| Recolección en proveedores, flota propia | 121 combustible · 122 casetas | 311 | $268,418 | 233 | **0** | valor comprado que se recogió; contra el flete de un tercero |
| Entrega de pedidos a clientes | 123 casetas · 128 viáticos | 351 | $245,932 | 50 | **0** | paradas y valor entregado (hoy *Costos* publica 3.5 % del valor movido) |
| Traslados administrativos | 038 combustible | 109 | $142,296 | 4 | **0** | presupuesto fijo por persona o unidad; km del GPS |
| Recolección por flete de terceros | 050 · 124 | 11 | $19,023 | 0 | **0** | lo mismo que la recolección propia: es su comparativo |
| **Total del gasto de flotilla** | | **2,463** | **$2,651,257** | **727** | **0** | |
| *(aparte)* Comisiones: 054 arrastre · 075 logísticas TLMKT | | 489 | $343,386 | — | — | pago a personas (EMB) |
| *(aparte)* Apoyos al colaborador: 174 transporte · 093 licencia | | 17 | $11,615 | — | — | prestación (D12) |

⚠️ **Declarado:**
- No se verificó si `importe` lleva IVA (dice `importe` y nada más; regla de montos: hasta
  verificarlo, la pantalla dirá «importe de Kepler, IVA sin verificar»).
- El universo es **toda la flota**: el 078 de los vendedores es el 34 % del total y FCU sólo cubre las
  14 unidades de Transportes.
- **Combustible como prestación: NO MEDIDO.** No tiene concepto propio en Kepler. Si existe, hoy va
  mezclado en el 038 o el 078 y se lee como costo de operación (D12).
- La captura de tickets de combustible del vendedor (`commercial.route_tickets`) está **muerta**:
  4 tickets en total, el último el 2026-07-17, sin litros. El combustible de ventas sólo se puede
  amarrar por el encabezado del gasto en Kepler.

**La prueba de que el control es posible con lo que ya existe** — diésel (la unidad viene escrita
en el encabezado del gasto, idéntica en los 90 días) contra los km del GPS de esa unidad:

| Unidad | Diésel (90 d) | Cargas | Km por GPS | Diésel por km |
|---|---:|---:|---:|---:|
| International 3 (Rudo) | $65,723 | 89 | 9,100 | **$7.22** |
| International 2 (Lerma) | $64,208 | 98 | 10,743 | $5.98 |
| Hino 500 | $50,023 | 77 | 8,597 | $5.82 |
| International 1 (Caja Seca) | $39,544 | 68 | 10,892 | **$3.63** |

Cuatro camiones parecidos y el doble de gasto por km entre el primero y el último. Puede ser carga,
ruta o fuga: **hoy nadie lo ve**. Es exactamente el aviso que pide el frente F5.

---

## 4. Lo que creíamos y cayó

| # | Lo que se decía | Lo que midió prod el 2026-12-04 |
|---|---|---|
| 1 | «El costo por unidad (FCU) ya controla el gasto de la flota» | En prod desde el 26-oct (migraciones `20261026161917/18` aplicadas): **0** asignaciones confirmadas, **0** capturas de nómina administrativa, **0** lecturas de odómetro, 3 de 58 con vencimiento del seguro. El presupuesto sí se cargó (196 renglones, 14 unidades) |
| 2 | «*Pagos de viaje* ya calcula los viáticos» | Calcula (tarifas EMB.28: café $25, desayuno/comida/cena $100, carga $30), pero **0 de 35** operaciones del 3-dic están completas y los 418 renglones de viáticos de 90 días se pagaron por el camino viejo |
| 3 | «Flotilla tiene el catálogo de unidades» | El alta pide 9 datos de los ~40 que guarda `logistics.vehicles`; la única unidad con capacidad y rendimiento es **`DEMO-001`** (de prueba, en prod desde el 27-may). La ficha completa de FCU existe pero Flotilla no la abre (FCU.3.3 quedó a medias) |
| 4 | «El mantenimiento se registra en Flotilla» | 1 registro en la Suite contra 142 renglones de Kepler; el taller es texto libre (`vehicle_maintenance.vendor`) |
| 5 | «El motor de FCU sugiere la unidad de cada gasto» | Sugiere sólo para las **14** unidades con alias; las otras 44 (los vendedores, el 078) no tienen alias: de 900 renglones de combustible de ventas y administrativo sugiere 34. Donde sí hay alias (traspaso y recolección) sugiere más de la mitad |
| 6 | (de esta misma sesión) «$3.58 M de gasto de flotilla en 90 días», después «$2.17 M» | **$2.65 M**. La primera se sacó buscando palabras en el texto y se coló en otros conceptos; la segunda no traía el combustible de traspasos (514) ni el de recolección (121). La de §3 es por concepto y por uso |
| 7 | «El vendedor captura su ticket de combustible por ruta» (`route_tickets`, con litros y OCR) | 4 tickets en total, el último el 2026-07-17 |

---

## 5. El universo y el trabajo (son dos números distintos)

- **Universo:** 58 unidades, 27 choferes y ayudantes, ~820 renglones de gasto de flota al mes,
  ~1,000 viajes al mes, ~1,070 visitas de preventa al mes, 43 unidades con GPS que reportan km diario.
- **Trabajo recurrente que el anexo le pide a una persona:** confirmar la unidad de ~820 renglones al
  mes (el uso ya viene en el concepto: no se le pregunta a nadie). ⛔ Hecho uno por uno **no va a pasar** (es lo que ya no pasó con FCU, §4.1). Por eso el diseño
  es **sugerir y confirmar en lote**: el encabezado ya trae la unidad en buena parte (ej. «DISEL HINO
  500…»), el viaje ya trae su unidad (1,071 de 1,081), y la persona sólo resuelve lo ambiguo.
- **Trabajo de una sola vez:** cargar los documentos vigentes de 58 unidades y 27 choferes.
- **Trabajo por evento:** ~47 servicios de taller al mes (142 en 90 días).

---

## 6. Por qué FCU no despegó (hipótesis, a confirmar con la operación)

Hechos medidos, la causa todavía no:

1. **No tiene quien confirme.** La llave `LOGISTICS_COSTO_UNIDAD_GESTIONAR` la tienen el coordinador
   de embarques, el auxiliar administrativo de Logística, la jefatura de CEDIS y una supervisora; en
   39 días ninguno confirmó un renglón. ¿Lo sabían? ¿Es su trabajo? → D2.
2. **FC se pausó 11 días después de abrirse** (2026-11-06, junto con MX, DP y TOR, cuando regía el
   tope de 4 fases 🔨). Nadie la acompañó en la operación.
3. **La primera impresión del módulo es de ceros** (§11): el operador entra a Logística y lo primero
   que ve es «Margen operativo $0»; a un área que ya desconfía, eso le confirma que «el sistema no sirve».
4. **Pide capturar sin devolver nada.** Lo que los operadores pidieron (expediente con vencimientos,
   seguimiento de taller con garantía) es justo lo que **les ahorra** algo. Por eso F3 y F4 no son
   adorno: son lo que compra la adopción de F1 y F2.

---

## 7. Decisiones a firmar (el PM)

| # | Decisión | Opciones | Recomendación (y por qué) |
|---|---|---|---|
| **D1** | ¿Cómo entra este trabajo? | a) reabrir FC con este anexo · b) fase nueva | **a)**. Mismo dominio y mismo esquema (reusa FCU completo); no suma una fase a un tablero que creció **+8 en 30 días** (15 🔨). |
| **D2** | Dueño de la fase, dueño de la operación (quién confirma) y fecha de cierre | — | **Le toca al PM**: sin dueño ni fecha la fase cae sola a ⏸️ (`caducidad.js`). Se sugiere que confirme gasto quien **sabe qué camión salió**: el auxiliar administrativo de Logística, con la jefatura de CEDIS para las excepciones. |
| **D3** | ¿De quién es el gasto de flotilla? | Logística · Finanzas · las dos | **Las dos, partido por la mitad que conoce cada una**: Logística dice unidad y viaje; Finanzas paga con lo que ya tiene (solicitud de gasto PGP.122, comprobación PGP.123, efectivo por el Calendario). |
| **D4** | ¿Dónde vive el taller? | a) cola «Taller de flotilla» en la Mesa de Servicio · b) módulo propio en Logística | **a)**. La Mesa ya tiene **dictamen formal** (autorizado / no, con motivo), **órdenes de servicio hijas**, **evidencia adjunta** y SLA (MS, MSP). Logística sólo muestra el historial por unidad. Inventar otra bandeja repite el caso de las 8 bandejas de ADR-056. |
| **D5** | ¿Dónde viven los documentos (tarjeta de circulación, póliza, verificación, físico-mecánico, licencia, médico, contratos)? | a) primitivo nuevo en `libs/`: documento con tipo, vigencia y a quién pertenece (unidad o persona) · b) columnas sueltas en `vehicles` y `drivers` | **a)**. Medido: **no existe expediente en ninguna parte de la Suite** (`hr` sólo guarda asistencia). Los archivos ya se guardan en el almacén de objetos (firmas de asistencia, adjuntos de la Mesa); falta el **documento con vigencia**, que también le sirve a RH. |
| **D6** | ¿Contra qué se presupuesta el combustible de un viaje? | a) km del GPS × $/km histórico de la unidad · b) km × rendimiento × precio capturado | **a)**. No pide capturar precio ni litros (Kepler no trae litros); el $/km sale de §3 y se recalcula solo. b) queda para cuando haya litros. |
| **D7** | Viáticos: ¿la liquidación sale calculada y se retira la hoja de papel? | sí · sí con transición · no | **Sí, con un mes en paralelo**: tarifa de EMB × horario de salida y regreso del GPS (`vehicle_day_summary.first_move_at / last_stop_at`) × quiénes viajaron (guía). La firma del jefe **sólo para lo que se sale de la regla**, con motivo. ⚠️ El tratamiento fiscal del viático sin comprobante (EMB §7) lo decide Contabilidad. |
| **D8** | ¿Se acaba el vale amarillo? | a) ninguna salida de efectivo para flotilla sin solicitud ligada a unidad (y viaje si aplica) · b) sólo para montos > X | **a) en Caja General** (ya rige «ninguna salida sin orden», ADR-112); en las cajas de sucursal, **preguntar** antes: cambia la rutina de personas. |
| **D9** | Universo | a) toda la flota (58) · b) sólo Transportes (14 de FCU) | **a)**. El combustible de ventas (078) es el 34 % del gasto y sus unidades no tienen alias. |
| **D11** | ¿De dónde sale el **uso** de cada peso (entrega, traspaso, recolección, venta y preventa, administrativo, de la unidad)? | a) del concepto de Kepler, con un uso por omisión para cada unidad · b) que alguien lo capture | **a)**. Kepler ya lo separa (§3): clasificarlo no le pide nada a nadie. Lo que no cuadre (una unidad de ventas cargando diésel de traspaso) es una **excepción visible**, no una captura. |
| **D12** | Combustible como **prestación** | a) separarlo del costo de operación (concepto propio en Kepler o marca en la Suite) y presupuestarlo por persona · b) dejarlo dentro del 038/078 | **a)**. Una prestación es compensación, no costo de mover mercancía: mezclada infla el $/km y esconde lo que se le da a cada persona. Hoy **no se puede medir** (§3). El concepto en Kepler y el tratamiento fiscal los deciden Contabilidad y RH; el PM decide si entra. |
| **D10** | Repartir los permisos (regla 20) | — | Medido: el **coordinador de embarques** no tiene `LOGISTICS_FLEET_VER` ni `LOGISTICS_SHIPMENTS_GESTIONAR` (le ofrecen «Nuevo embarque» y cae en «Acceso denegado»); el rol `chofer` tiene **0 usuarios**. Quién ve y quién confirma qué es de personas → PM. |

---

## 8. Qué NO incluye

- **No escribe en Kepler** (la escritura Suite→Kepler está apagada): la unidad y el viaje se amarran
  **en la Suite**.
- **Sin importers ni copias de tablas**: el gasto se lee en vivo de `kepler_ods` por la vista de FCU;
  lo único propio es la confirmación, el documento y la orden de servicio.
- No calcula nómina ni cambia cómo se paga la comisión (eso es EMB).
- No concilia litros (FC.0.7–FC.0.9): Kepler no trae litros; el control es por $/km (D6).
- No hace una app nueva para el chofer: la evidencia del viaje sale **del GPS y de la guía**, no de
  lo que el chofer reporte.
- No toca CORS, credenciales ni el proveedor de GPS.
- No decide el tratamiento fiscal de los viáticos (Contabilidad).

---

## 9. El orden

| Orden | Frente | Por qué va ahí (dinero × esfuerzo) |
|---|---|---|
| **F0** | Arreglos de la auditoría (§11) | Poco esfuerzo; quitan la primera impresión de ceros y dos defectos que pierden o duplican trabajo. Van **aunque D1 no se firme**. |
| **F1** | La ruta del dinero: cada renglón con su unidad, su viaje y su uso | **$2.65 M / 90 días** sin amarrar; reusa la vista, la tabla de confirmación y la pantalla de FCU. Lo nuevo: alias para las 58, confirmación en lote, el viaje y el uso (D11). |
| **F2** | Viáticos sin autorreporte | $163 K / 90 días, y es donde el pedido nombra el problema de control (firma que no amarra con la operación). Reusa tarifas de EMB y horarios del GPS. |
| **F3** | Taller por la Mesa de Servicio | $654 K / 90 días con 39 talleres y sin garantía registrada. Esfuerzo medio: la Mesa ya tiene dictamen, órdenes y adjuntos. |
| **F4** | Expediente con vencimientos y ficha única | El riesgo no está medido en pesos (multa, unidad detenida, accidente con póliza vencida) → **NO MEDIDO**; es lo que más pidieron los operadores y lo que más rápido les devuelve algo. Pide un primitivo nuevo (D5). |
| **F5** | Presupuesto y rendimiento **por uso**, con avisos | Necesita F1 y F2 confirmados. Cada uso contra lo que produjo (§3, última columna): venta de la ruta y efectividad de la preventa, cajas traspasadas, valor recolectado contra flete de tercero, paradas entregadas; y el aviso de $/km fuera de rango entre unidades parecidas. |

---

## 10. Las capas

⛔ Sólo C0 se planea en detalle: C1–C3 se detallan cuando su capa de abajo tiene árbitro.

### C0 · Dato

| # | Frente | Item | Estado | Verificado contra |
|---|---|---|---|---|
| FCO.0.1 | F1 | Alias para las **58** unidades (hoy 14): de la placa de Kepler, del `transporte_code` de sus viajes y de los encabezados que ya las nombran | ⬜ | renglones sugeridos sube de 727 a ≥ 70 % de 2,463 (90 días), con muestra de 40 revisada a ojo |
| FCO.0.2 | F1 | El renglón de gasto se amarra **también al viaje** cuando el texto o la fecha+unidad lo permiten (`erp_shipment_trips`, que ya trae unidad en 1,071 de 1,081) | ⬜ | ningún renglón amarrado a dos viajes; Σ por viaje = Σ por unidad del día |
| FCO.0.3 | F1 | Separar en la vista los conceptos de §3 por grupo, con su unidad de medida y la declaración de IVA verificada (testigo: el documento X-A-10 en Kepler) | ⬜ | Σ por concepto = Kepler, mismo periodo, al peso |
| FCO.0.4 | F2 | Horario por unidad y día desde el GPS (`vehicle_day_summary`) + quiénes viajaron (guía) → la evidencia del viático | ⬜ | 20 viajes contra la bitácora de papel del mismo día |
| FCO.0.5 | F3 | Verificar que una categoría de la Mesa acepte el campo **unidad** y **km**, y que el taller salga de `catalog.suppliers` | ⬜ | las 39 razones sociales de talleres de 90 días: cuántas están en el catálogo (NO MEDIDO hoy) |
| FCO.0.6 | F4 | Documento con tipo, vigencia, dueño (unidad o persona), archivo y auditoría, en `libs/` (D5); `tenant_id` + audit fields | ⬜ | un documento vencido aparece como vencido, nunca como vigente |
| FCO.0.7 | F4 | Sede y tipo (ligera / pesada) de cada unidad; estado tomado del GPS (en ruta, detenida, sin señal) en vez de «Disponible» a mano | ⬜ | hoy 55 dicen «Disponible» y 40 de ellas rodaron ayer u hoy: después, cero contradicciones con el GPS |
| FCO.0.8 | F1 | El **uso** de cada renglón sale de su concepto (tabla de §3, en datos, no en código) y cada unidad lleva un uso por omisión (ventas, reparto, traspaso, recolección, administrativa) (D11) | ⬜ | Σ por uso = Σ por concepto de Kepler, mismo periodo; cero renglones de los conceptos de §3 sin uso |
| FCO.0.9 | F5 | Preventa: visita → pedido (`commercial.vendor_visits.had_order`) → **entregado** (pedido de Kepler con su embarque o factura) por vendedor y ruta | ⬜ | visitas → pedido cuadra con el 78.6 % medido; el paso pedido → entregado se mide por primera vez y se declara su cobertura |
| FCO.0.10 | F5 | Lo que produjo cada uso: venta por ruta (venta en ruta), cajas por guía de traspaso, valor recibido por recolección (recepciones de compras), paradas por entrega | ⬜ | cada cifra contra su testigo del mismo ERP y grano (ADR-059) |
| FCO.0.11 | F1 | Prestación de combustible separada del costo de operación (D12): concepto propio en Kepler o marca en la Suite | ⬜ | después de D12; hasta entonces la pantalla dice «prestación: NO MEDIDA» |

### C1 · Dominio (a detallar cuando C0 tenga árbitro)

- FCO.1.1 (F1) Confirmación en lote: lo que tiene una sola unidad posible se propone confirmado; la persona resuelve lo ambiguo y lo que «no es de flota».
- FCO.1.2 (F2) Liquidación de viáticos = tarifa EMB × horario GPS × personas de la guía; diferencia contra lo pagado en Kepler, con motivo.
- FCO.1.3 (F3) Estados de la orden de taller: diagnóstico → cotización → dictamen → en servicio → factura → garantía (con vigencia en días y km).
- FCO.1.4 (F4) Vencimientos: avisos a 30, 15 y 0 días; una unidad con póliza o verificación vencida se marca y no se asigna a un viaje sin motivo.
- FCO.1.5 (F5) Presupuesto por viaje (km GPS × $/km de la unidad + casetas de la ruta + viático por regla) y aviso de $/km fuera de rango contra unidades parecidas.
- FCO.1.6 (F5) Rendimiento por uso: combustible ÷ venta de la ruta (venta en ruta), costo por pedido entregado y efectividad de la preventa, costo por caja traspasada, costo de recolección propia contra flete de tercero, costo por parada entregada; administrativo y prestación, contra su presupuesto.

### C2 · API y C3 · UI

Se detallan al abrir cada capa. Reglas que ya aplican: todo endpoint que escribe se ejerce contra base
real con el payload de la pantalla; la ficha de la unidad es **una sola** (la de FCU, abierta desde
Flotilla); el permiso propio se **reparte** en prod antes de decir entregado (regla 20).

---

## 11. Arreglos de la auditoría (frente F0) y observaciones de diseño UI — revisión del plan (2026-12-04)

**Evidencia:** nivel A (pantalla viva contra prod en sólo lectura, 1440×900 y 390×844) + nivel B +
nivel C. Lo no medido va al final. Escala: 🔴 afirma algo falso, esconde lo que importa o pierde/duplica
trabajo · 🟠 dentro de la fase · 🟡 mejora.

| # | Sev | Observación y costo | Ley | Criterio de aceptación |
|---|---|---|---|---|
| FCO.R.1 | 🔴 | La página de entrada de Logística (*Dashboard Operativo*) publica **margen, flete, volumen y costo en $0** a 42 px: los calcula sobre 14 embarques de la Suite y 0 gastos, mientras Kepler lleva 2,036 viajes en 60 días. Es lo primero que ven los 5 puestos medidos | Veracidad (ADR-056: cero no es «sin dato») | Sin datos, cada tarjeta dice «sin embarques de la Suite en el periodo», nunca $0; la fuente de los viajes es Kepler |
| FCO.R.2 | 🔴 | *Guías de entrega* suma las comisiones como texto (`"180.00"+"120.00"+"0.00"` → `"180.00120.000.00"`) y el formato de moneda truena (`logistica-guides.component.ts:215`) | Veracidad | La suma convierte a número; prueba con la guía `GUIA-2026-00011` = $300.00 |
| FCO.R.3 | 🔴 | *Nueva unidad*: **Esc, la X y «Cancelar» con datos tecleados cierran sin preguntar** y al reabrir la placa ya no está (3 de 3); **dos clics en el mismo cuadro mandan 2 altas**. *Corregido el 2026-12-05 con la línea base medida:* el doble clic NO crea dos unidades —la base tiene índice único en `(tenant_id, plate)` y 0 placas repetidas en 99—; la 2ª vuelve como «Ya existe vehicle con placa» junto a «Unidad creada». Con clics de persona (0–300 ms) o toques (50–150 ms) sale una sola | Respeto (estado sucio, idempotencia visual) | Esc, X y «Cancelar» preguntan «¿Descartar?» si hay algo tecleado; guardar ignora el segundo clic |
| FCO.R.4 | 🔴 | *Mis entregas* dice «No tienes shipments asignados» a todos: busca la ficha por usuario (0 de 27 choferes ligados) y lee los 14 embarques de la Suite, no Kepler | Veracidad | Declara el motivo como ya lo hace la *Guía de reparto* («sin ficha de chofer»), o lee los viajes de Kepler |
| FCO.R.5 | 🟠 | «Nuevo embarque» se le ofrece al coordinador de embarques y lo manda a «Acceso denegado» | Alcance | El botón se ve sólo con `LOGISTICS_SHIPMENTS_GESTIONAR`, o D10 le reparte la llave |
| FCO.R.6 | 🟠 | Tiempos de carga: Costos **10.6 s** (`erp-shipments/costs/filtros` 5.6 s), Reportes 8.8 s, Dashboard 6 s; en prod, abrir el cierre de un viaje promedia **9.2 s** (máx 44 s, 37 aperturas) | Respeto (< 500 ms por consulta) | Cada consulta citada < 500 ms, medida antes y después |
| FCO.R.7 | 🟠 | 36,015 alertas del GPS, **0 atendidas nunca**; a la 1 a. m. el primer pliegue de *Rastreo* son 10 «Sin señal» de unidades estacionadas y el mapa queda abajo | Comprensión (carga) | «Sin señal» fuera de horario no alerta; el mapa en el primer pliegue |
| FCO.R.8 | 🟠 | El número de unidades cambia de pantalla en pantalla: 58 (Flotilla), 57 (rastreadores), 44 (Rastreo), 40 «vinculados», 24 (Kepler en noviembre) | Comprensión | Cada conteo dice qué universo cuenta |
| FCO.R.9 | 🟡 | Botones de icono sin nombre accesible: 26 en Flotilla, 28 en Configuración, 11 en Liquidaciones; el bote de basura junto al lápiz en cada fila | Accesibilidad · Poka-yoke | `aria-label` en cada botón; borrar separado de editar |
| FCO.R.10 | 🟡 | Jerga y anglicismos: «registrados en el tenant», «data», «shipments», «Revenue», «Overview»; *Costos* explica su cifra con `kdm2.c62`, `doctype 8` y «COGS» | Comprensión | Texto en español de operación; el detalle técnico, en la ayuda |
| FCO.UI.1 | 🔴 | (para F1–F5) Todo monto dice si lleva IVA; hasta verificarlo: «importe de Kepler, IVA sin verificar» | Regla de montos | `npm run check:montos` sin fallas nuevas |
| FCO.UI.2 | 🟠 | (F4) Flotilla abre **la misma ficha** de FCU; ninguna unidad se da de alta sin sede ni tipo | Sencillez | Un solo formulario de unidad en todo el repo |
| FCO.UI.3 | 🟠 | (F1) La confirmación es **en lote** y empieza por lo que el sistema ya sabe; contar clics para los ~820 renglones de un mes real | Interacción mínima | ≤ 1 clic por renglón ambiguo, 0 por renglón con unidad única |

**NO MEDIDO:** modo oscuro, `forced-colors`, recorrido completo con teclado y con lector de pantalla,
44 px al dedo en el Fold. **Medido y pasa:** contraste de las etiquetas de estado en claro
(«Disponible» 4.57:1, «Falta…» 4.52:1 — apenas sobre 4.5), sin desborde horizontal a 390 px en la
*Guía de reparto*.

---

## 12. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| La fase no tiene dueño ni fecha | PM | FC está ⏸️ desde el 2026-11-06 | D1 + D2 |
| Nadie confirma gasto (lo que ya le pasó a FCU) | PM | sin responsable operativo nombrado | D2, y la confirmación en lote (FCO.UI.3) |
| El viático sin comprobante tiene tratamiento fiscal propio | Contabilidad | EMB §7 | antes de retirar la hoja de papel (D7) |
| Las cajas de sucursal cambian de rutina sin vale | PM | personas | D8 |

---

## 13. Definición de Terminado

- [ ] 1. Métrica de la cabecera **remedida** (antes 0 % de $2,651,257), antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla
- [ ] 4. Toda compuerta nueva **rota a propósito una vez**, rojo verificado
- [ ] 5. El documento con vigencia vive en `libs/` y lo puede usar RH (ADR-056)
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + roadmap de `CLAUDE.md` al día
- [ ] 7. **En prod**, con las llaves **repartidas**, o escrito por qué no y qué falta

---

## 14. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-04 | Auditoría del módulo de Logística como jefe de operación (pantalla viva + prod en sólo lectura); los operadores dan sus primeras opiniones y se pide la ruta del dinero. Se propone este anexo para reabrir FC. Items fuera del tracker hasta que el PM firme D1 | Francisco (con Claude) |
| 2026-12-04 | Francisco agrega amarrar recolección, entregas, venta en ruta, preventa contra efectividad, traslados administrativos y prestaciones: el gasto se clasifica **por uso** (§3), entran los conceptos 514 y 121 (la cifra pasa de $2.17 M a $2.65 M) y las decisiones D11–D12 | Francisco (con Claude) |
