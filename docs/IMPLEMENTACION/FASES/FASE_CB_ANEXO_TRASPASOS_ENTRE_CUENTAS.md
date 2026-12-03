# Fase CB · Anexo TR — Traspasos entre cuentas propias: del banco a Kepler sin teclearlos

> Anexo de [`FASE_CB_CONCILIACION_BANCARIA.md`](FASE_CB_CONCILIACION_BANCARIA.md). Es el carril que §11 (`[CB.81]`)
> dejó vacío: *«Traspaso entre cuentas — sin carril: medir primero cuántos faltan de verdad»*. Ya está medido.
> Método: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).

```
OBJETIVO: que cada traspaso entre cuentas propias que el banco ya movió llegue a Kepler (N-A-26) desde la Suite,
          cazado en la descarga del banco, sin que nadie lo teclee.
MÉTRICA:  traspasos de la descarga que Kepler tiene — HOY (2026-12-01, noviembre): 69 de 108 (63.9 %); faltan 39
          ($18,390,000), todos del 21 al 30-nov; atraso mediano de la captura 5 días (0 a 11).
          → META: 100 % de los traspasos con evidencia, en Kepler el mismo día que se sube la descarga; 0 tecleados.
CAPA TOPE: C3
ÁREA:      Finanzas (Tesorería)
DUEÑO:     Francisco
ESTADO:    🔨 (C0 ✅ medido · C1 🧪 · C2/C3 ⬜) — pedido por Francisco el 2026-12-01; DTR1–4 firmadas por él el mismo
          día (escribe sola, barre el historial, evidencia + PDF de soporte, corte del tecleo hoy); falta que el PM lo
          ratifique y encienda la escritura en prod
```

---

## 1. Qué problema resuelve

Francisco, 2026-12-01: *«traspasos interbancarios escritos desde la suite y cazados en automático; revisa los estados
de cuenta y los traspasos entre cuentas propias»*, con dos capturas de Kepler («Transferencia bancaria»): Santander
1604 → Santander 2169 (mismo banco) y BanBajío 3660 → Santander 2169 (entre bancos).

**Lo medido (prod, sólo lectura, identidad del clúster verificada):**

| Hecho | Cifra | Fuente |
|---|---|---|
| El documento | `N-A-26` «Transferencia bancaria», **sólo en la sucursal `00`**; origen `kdm1.c45`, destino `c47`, importe `c16`, fecha del banco `c9`, día que se tecleó `c68`, referencia `c11` = `TE` + `DDMMAA`, comentario `c24` | `kepler_ods.kdm1` |
| Lo que deja en Kepler | `kdm1` + **una póliza E** de dos renglones en la cuenta `102` (abono y cargo, el importe, `c15–c19` = el documento) + **`kdc126` fila `102`**, en sus dos juegos de columnas: medido sin captura, `kdc126` cuadra **al centavo** con la suma de las pólizas de la `102` *incluyendo* los traspasos (oct y nov; sin ellos le faltan $18–27 M al mes). Ningún renglón en `kdm5`, `kdm6`, `kdxe`, `kdxf` ni `kdxg`; `kdb1` no guarda saldos | `kdc22611`, `kdc126` y las demás, buscando el folio en la fila entera |
| Quién los teclea | **un solo usuario de Kepler**, todos; con erratas en el comentario («TRSAPASO», «CTRAS», «ETNRE») | `kdm1.c67` |
| Atraso de la captura | mediana **5 días** en noviembre, 3–9 de julio a octubre; enero a abril se capturaron **120 a 200 días** después | `c68 − c9` |
| **Mayo** | el banco movió **106** traspasos ($18.9 M); Kepler tiene **0** (no están con otro documento: buscado por concepto y por `c47`) | `bank_movements` vs `kdm1` |
| Junio | 159 en el banco, 21 en Kepler; abril 119 contra 74 | ídem |
| Ene–nov, todo | **1,534** traspasos en el banco, **389 ($58.1 M) sin `N-A-26`**; fuera de abr–jun faltan 7–21 por mes | `bank_movements` (categoría `traspaso_entre_cuentas`) |
| Hoy | el último `N-A-26` se tecleó el **23-nov**; desde el 21-nov hay 39 traspasos en el banco que Kepler no tiene | la descarga contra `kdm1` |

Lo que cuesta: los saldos por cuenta de Kepler están mal mientras falta un traspaso (el dinero salió de una y entró en
otra, y Kepler no lo sabe), la conciliación banco ↔ Kepler los marca como movimientos sin documento, y una persona
gasta su tiempo tecleando lo que el banco ya dijo.

---

## 2. Cómo se reconoce un traspaso en la descarga (medido por banco)

Todos los bancos **nombran la otra cuenta** del traspaso y casi todos repiten una **llave** en las dos piernas:

| Banco · lado | Cómo nombra la otra cuenta | La llave que repite la otra pierna |
|---|---|---|
| Santander, entra | `counterparty_account`: la CLABE (SPEI) o su número interno con el de la cuenta adentro (Enlace) | `tracking_key` (SPEI) · `reference` igual en las dos (Enlace) |
| BanBajío, sale (SPEI) | «Cuenta Beneficiario: CLABE» | «Clave de Rastreo: BB…» = el `tracking_key` de quien recibe |
| BanBajío, entra (SPEI) | «Cuenta Ordenante: CLABE» | «Clave de Rastreo: …» de quien manda |
| BanBajío ↔ BanBajío | «para deposito en la cuenta …» / «de la cuenta …» | — |
| Banorte, sale (SPEI) | «CTA/CLABE: …» | «CVE RASTREO: …» |
| Banorte ↔ Banorte | «A LA CUENTA …» / «DE LA CUENTA …» | el folio del día |
| BBVA ↔ BBVA | «CUENTA: …» | el folio («TRASPASO CUENTAS PROPIAS/ 0061110006») |
| BBVA, sale (SPEI) | — | el folio, que quien recibe trae al final de su clave de rastreo |

⚠️ La CLABE que cita el banco no siempre es la registrada (la plaza cambia: 535 contra 496); banco y número de cuenta sí.
⚠️ Las mismas formas («TRASPASO … DE LA CUENTA: …», «Entrega de Recursos … de la cuenta …», «TRANSFERENCIA ENLACE»)
traen también pagos de clientes y a proveedores del mismo banco: lo que cita una cuenta **ajena** no entra.
⚠️ SPEI devueltos: BanBajío «Devolución de SPEI», BBVA «SPEI DEVUELTO» con la misma referencia. El 13-nov, la 3660 de
la captura mandó **dos** de $45,000 y uno regresó.

**Control de ruido (placebo).** Con la evidencia de arriba, las entradas corridas 7 y 14 días casan **0 pares con
llave** y 3 y 1 con cita (traspasos semanales del mismo importe entre las mismas cuentas), contra 108 reales. Por
importe y fecha solos el placebo casa 14–23: por eso **un par sin evidencia nunca se escribe**.

---

## 3. Las capas

### C0 · Dato
| # | Item | Estado | Verificado contra |
|---|---|---|---|
| CB.91 | Medición: el documento, sus tablas, quién y cuándo los teclea, lo que falta por mes (§1) | ✅ 2026-12-01 | Kepler tecleado a mano (`kdm1`, póliza) contra la descarga y el libro del banco |

Sin vista ni tabla nueva: el detector lee `finance.bank_statement_lines`, `finance.bank_accounts`, `kepler_ods.kdb1`
(CLABE y clave de tesorería) y `analytics.kepler_bank_movements` (los `N-A-26`). Regla 1: nada se copia.

### C1 · Dominio
| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| CB.92 | `emparejarTraspasos` (`contpaqi/traspasos.ts`) es EL emparejador (ADR-056): acepta `citadas` y `llaves` opcionales; sin ellos el resultado es idéntico (la póliza de ContPAQi no cambia). `bank/traspasos-entre-cuentas/citas.ts`: la cuenta propia en una CLABE (con otra plaza), un número de cuenta o un número interno; la cuenta ajena; las llaves; la devolución | 🧪 2026-12-01 | `traspasos.spec.ts` (+7, 24 en total) y `citas.spec.ts` (16) |
| CB.93 | `detector.ts`: qué renglones entran (cita propia, o concepto propio/genérico sin cuenta ajena) + 2ª pasada (la pareja que no se dice, como el SPEI de BBVA); devoluciones por llave; pareo; liga con el `N-A-26` (mismo origen, destino, importe al centavo, ±3 días). Estados: `en_kepler` · `falta_en_kepler` (con evidencia) · `por_confirmar` (sin evidencia) · `cuenta_sin_kepler`; piernas sueltas con motivo (`otra_cuenta_sin_descarga`, `devuelta`…) y lo `solo_en_kepler`. `traspasos.query.ts` lo lee | 🧪 2026-12-01 | `detector.spec.ts` (16) · 14 mutantes, 14 rojos · `test-newdb-cb93-traspasos-entre-cuentas.js` contra prod 12/0/0 |

| CB.99 | **El historial, del libro de Tesorería** (antes de la descarga de cada cuenta, `bank_movements` sin lo que la descarga sincronizó). Tesorería escribe la cuenta con su etiqueta («TRASPASO A BB 4166», «ENTRE CTAS 366») → `etiquetasCitadas`, con la regla de la póliza (`cuentasQueNombra`); o sólo el banco («TRASPASO A BB») → `bancosCitados`, que acota y no decide; su marca TE/TI dice «es traspaso». Cobertura por cuenta y mes (el libro tiene huecos). **Cuándo escribe sola** (`alcanzaParaEscribir`): nombra la cuenta o comparte llave; sólo banco o sólo marca → `por_confirmar`. Nuevo estado **`kepler_con_otra_cuenta`**: Kepler tiene un `N-A-26` suelto del mismo importe y día con UNA cuenta distinta → no se escribe (sería el dinero dos veces), se corrige en Kepler | 🧪 2026-12-01 | `detector.spec.ts` (+8), `citas.spec.ts` (+3), 67 en total; **21 mutantes, 21 rojos**; contra prod 17/0/0 |

**Lo que dijo la prueba contra prod (noviembre, 252 ms):** los dos traspasos de las capturas salen `en_kepler` con su
folio (0001324, 4 días de atraso; 0001316, 10 días) y el SPEI devuelto del 13-nov sale `devuelta`. Hasta el 20-nov (el
último día que Kepler tiene), **69 de 69** pares con evidencia tienen su `N-A-26`; los **76** `N-A-26` del mes quedan
todos explicados (69 en par, 6 cuya otra cuenta no tenía descarga antes del 9-nov, 1 de una cuenta sin descarga).
**39 faltan en Kepler ($18,390,000)**, del 23 al 30-nov. 0 por confirmar.

**El historial (CB.99, ene–oct, 412 ms):** 1,427 traspasos; 1,123 ya en Kepler; **184 se escriben solos ($29,870,500)**;
117 por confirmar; 3 con Kepler de otra cuenta; 297 piernas sueltas (sobre todo por los meses que el libro no tiene).

| Clase de evidencia | Meses que Kepler tiene completos (ene–mar, jul–oct) | ¿Escribe sola? |
|---|---|---|
| Nombra la cuenta (CLABE, número o etiqueta) o comparte llave | **1,020 de 1,039 con su `N-A-26` y las mismas cuentas (98.2 %)**; los 19 restantes se nombran entre sí en las dos piernas (Kepler no los tiene) | sí |
| Sólo nombra el banco («A BB» / «DE BTE») | 7 de 9 | no: por confirmar |
| Sólo la marca TE/TI de Tesorería | 3 de 12; el placebo de +7 días fabrica 8 por cada 82 | no: por confirmar |

**Mayo** (Kepler: 0) es el mes del libro sin etiquetas: 59 de sus 99 pares tienen sólo «TRASPASO ENTRE CTAS» en las dos
piernas. Quedan por confirmar; si Tesorería sube la descarga del banco de abril a junio, salen con CLABE y rastreo y se
escriben solos. Huecos del libro medidos: 2169 sin mayo; 1604 sin abril ni mayo; 3660 sin abril, junio, septiembre ni
octubre; 4885 sin febrero, marzo ni mayo; 1621 sin mayo; 5565 sin mayo ni de septiembre en adelante.

**Los 3 con Kepler de otra cuenta** (el banco con las dos piernas nombrándose; Kepler con una cuenta distinta):
22-abr 4176→6721 $5,000 (Kepler 4176→5712) · 28-oct 6586→4176 $60,000 (Kepler 6586→5712) · 30-oct 4885→6586 $5,000
(Kepler 5712→6586). Se corrigen en Kepler; la Suite no los escribe.

### C2 · API
| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| CB.94 | **Armador del `N-A-26`** (puro): de un traspaso que se escribe, lo que se pisa de la plantilla en `kdm1` —`c6` folio, `c9` y `c18` fecha del banco, `c11` `TE`+`DDMMAA` (como hoy), `c16` y `c42` el importe, `c24` el comentario con la evidencia en corto, `c45`/`c47` las claves, `c48` «SUITE», `c26` la marca `SUITE TR-<hash>` (idempotencia), `c67` «SUITE», `c68`/`c69` la captura— más la póliza E (abono y cargo a la `102`) y lo que suma a `kdc126` fila `102` (los dos juegos). RFC y beneficiario NO los pone la Suite: vienen de la plantilla, como hoy. Fail-closed: estado distinto de «falta» (o «por confirmar» ya confirmado), sin las dos claves, importe ≤ 0, otro año, fecha futura | 🧪 2026-12-01 (`traspaso-kepler.armador.ts`, 8 pruebas, 7 mutantes rojos; en seco sobre prod: **223 de 223** traspasos por escribir se arman, $48,260,500, 223 marcas distintas) | no | — |
| CB.95 | **Escritor `KeplerTraspasoSinkAdapter`**, hermano de `KeplerPagoSinkAdapter` ([PGP.106]): clona un `N-A-26` que Kepler ya aceptó (`KEPLER_TRASPASO_TEMPLATE_FOLIO_00`), `reservarFolioKepler` (`N-A-26`, serie 1), póliza `MAX+1` del mes, `kdc126`, todo en una transacción. **Antes de escribir, contra el Kepler VIVO**: (1) la marca `c26` ya existe → era nuestro, se liga; (2) un `N-A-26` de las mismas cuentas, importe y ±3 días que el ODS no conocía → se liga, no se escribe. Candados: `KEPLER_TRASPASO_ESCRITURA=encendida` · `KEPLER_PUSH_URL_00` · plantilla · `GRANT` sobre `kdm1`, `kdc126` y **las 12 tablas de pólizas de 2026** (`kdc22601`…`kdc22612`: el barrido escribe en meses pasados y Kepler da el permiso tabla por tabla) | 🧪 2026-12-01 (`kepler-traspaso-sink.adapter.ts` + `.revision.ts`; arnés local con COMMIT 15/15; **falta el ensayo desde `md`**) | **sí** | ⛔ ensayo desde `md` (`KEPLER_ENSAYO=1`, termina en ROLLBACK) con un traspaso de cada mes, y la primera escritura real comparada antes/después |
| CB.96 | **La pasada automática y su bitácora.** Tabla nueva `finance.bank_transfer_kepler_writes` (`tenant_id` + auditoría, RLS): reclama el par ANTES de escribir, guarda el folio, la póliza y la **evidencia congelada** (las dos piernas como llegaron, la evidencia, la versión del detector). La pasada escucha `bancos_movimientos` en el worker (sin reloj, como `[PGP.213]`) y una vez al arrancar: barre 2026 en orden de fecha y escribe lo que `alcanzaParaEscribir` + lo confirmado por una persona. `DISABLE_TRASPASOS_KEPLER` la apaga | 🧪 2026-12-01 (mig `20261201141144`; `traspasos-kepler.service.ts`, `.pasada.ts` 15 pruebas, `.aviso.service.ts`; arnés con la migración real y `app_runtime` bajo RLS 21/21) | **sí** | la pasada contra un Postgres con el molde de Kepler (como PGP.210/213), con escritura doble y con el ODS atrasado |
| CB.96b | **El PDF de soporte documental** (DTR3): `GET /finance/bank/traspasos/:id/soporte.pdf`, armado de la evidencia congelada (HTML → PDF con `shared/chromium-pdf`): folio y fecha de Kepler, origen → destino, importe, las dos piernas del banco tal como llegaron (fecha, hora, concepto, referencia, rastreo, cuenta de la contraparte), la evidencia en palabras, de qué archivo o mes del libro salió cada pierna, y quién y cuándo lo escribió. Siempre el mismo: sale del registro congelado, no de lo vivo | 🧪 2026-12-01 (`soporte-traspaso.html.ts`; PDF real generado en el arnés y revisado) | no | el PDF de un traspaso de la descarga y uno del libro |
| CB.96c | `GET /finance/bank/traspasos?date_from&date_to` (el detector + la bitácora) y `POST /finance/bank/traspasos/:clave/confirmar` (una persona confirma uno «por confirmar»: lo escribe la siguiente pasada). Claves `FINANCE_BANK_TRASPASOS_VER` y `FINANCE_BANK_TRASPASOS_CONFIRMAR`, repartidas a tesorería y finanzas (regla 20) | 🧪 2026-12-01 (`traspasos-kepler.controller.ts`; contrato en `libs/contracts`; POST confirmar ejercido con el cuerpo de la pantalla contra Postgres real) | GET no · POST sí | el POST con el payload de la pantalla contra una base real |

### C3 · UI
| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| CB.97 | Bancos › Contra Kepler › **Traspasos** (hermana de Comisiones, CB.62.5). Arriba lo que pide decisión: los «por confirmar» (un clic cada uno) y los «Kepler con otra cuenta» (se corrigen en Kepler); después lo que la Suite ya escribió sola (folio, PDF) y lo que está por escribirse; abajo las piernas sueltas con su motivo en palabras («la 2169 no tiene mayo en la Suite: sube su estado de cuenta»). Sin jerga: «nombra la cuenta», «la clave de rastreo coincide» | 🧪 2026-12-01 (`bancos-traspasos.component.ts`; 0 fallas nuevas; `nx build view` verde; **sin validación visual**) | — |
| CB.98 | **Los meses que el libro no tiene**: la pantalla dice qué cuenta y qué mes faltan para cerrar sus piernas sueltas (2169 mayo, 1604 abril–mayo, 3660 abril/junio/septiembre/octubre…), y la descarga del banco de esos meses entra por la carga que ya existe (CB.58). Al subirla, la siguiente pasada escribe sola lo que ahora tiene evidencia | 🧪 2026-12-01 (sección «Cuentas que la Suite no ve este mes» de la misma pantalla, con liga a Estados de cuenta) | — |

⛔ Antes de CB.97: skill `diseno`, las cinco preguntas por escrito y la revisión de diseño del plan (§ al final).

---

## 3a. `[CB.97]` La pantalla, diseñada antes de escribirla (skill `diseno` §0a, 2026-12-01)

| # | Paso | Lo escrito |
|---|---|---|
| 1 | **Propósito** | *¿Qué traspasos entre mis cuentas movió el banco que Kepler todavía no tiene, y qué me toca decidir?* — el acto que cierra es **confirmar** lo que la evidencia no alcanza para escribir solo y **corregir en Kepler** lo que tiene con otra cuenta. Lo demás lo hace la pasada sola |
| 2 | **Quién entra** | Medido en `analytics.ui_usage` (30 días, `/api/finance/bank*`): `finanzas_operativo` (Tesorería) 2,017 llamadas en 20 días, `finanzas` 2,093 en 15, `contabilidad` 747 en 11, `superadmin`, `direccion` 157. Quien confirma: `FINANCE_BANK_GESTIONAR` (Tesorería, Finanzas, Contabilidad…); quien sólo ve: `FINANCE_BANK_VER` |
| 3 | **El estado real** | Noviembre: 112 traspasos, 73 en Kepler, 39 faltan ($18.39 M). Ene–oct: 184 se escriben solos, **117 por confirmar** (mayo, el libro sin cuentas), **3 con otra cuenta en Kepler**. La escritura nace apagada hasta que Edgar la enciende. ⭐ El cuello que la persona ve primero: lo que pide su decisión |
| 4 | **Nivel 0, en orden** | (1) La respuesta: «N de M traspasos ya están en Kepler · faltan K ($X)» y, en una línea, si la Suite los está escribiendo o qué falta para encenderla (texto, no `title`). (2) **Para decidir**: los «por confirmar» con su botón «Confirmar» cada uno, y los «Kepler con otra cuenta» con el folio a corregir. (3) La franja de cifras (escritos por la Suite · por escribir · ya en Kepler · piernas sueltas), cada una filtra la lista. (4) La lista del periodo, **lo más nuevo primero** |
| 5 | **Qué no ve** | Las formas genéricas sin pareja (se cuentan, no se listan: son pagos o cobros) · las llaves crudas y la regla interna (van al panel) · el historial fuera del periodo (cambia el periodo arriba, como el resto de Bancos) |
| 6 | **Mapa de desglose** | «ya en Kepler» → filtro de la lista → cada fila trae el folio. «escritos por la Suite» → filtro → fila con folio y PDF. «por escribir» → filtro. «por confirmar» / «con otra cuenta» → la sección Para decidir. «piernas sueltas» → sección plegada con el motivo de cada una. Fila → panel lateral (side-peek): las dos piernas tal como llegaron (fecha, hora, concepto, referencia, rastreo, cuenta contraparte, de dónde se leyó), la evidencia en palabras, el documento de Kepler y el PDF. Todo sale de `GET finance/bank/traspasos` (una llamada) y del PDF |
| 7 | **Accesibilidad** | El folio de Kepler EN la fila; el **PDF de soporte** desde la fila y desde el panel (documento fuente, Edgar 2026-11-04); búsqueda por cuenta, importe, folio o texto del banco; filas con teclado (Enter abre el panel); el estado escrito, nunca sólo color; botones a 44 px en táctil |
| 8 | **Ligas** | De dónde viene: la descarga o el libro (Bancos › Estados de cuenta) — cada pierna lo dice; a dónde va: el `N-A-26` de Kepler (folio) y su PDF. «Meses que la Suite no ve» lleva a Estados de cuenta para subirlos |
| 9 | **¿Le toca?** | Bancos › Contra Kepler, junto a Conciliación, Cuadre y Comisiones (el mismo oficio: lo que el banco movió y Kepler no tiene). No otra pantalla |
| 10 | **La maqueta** | abajo |
| 11 | **Criterios** | `check:pantalla -- finanzas` sin falla NUEVA; `app-load-state` (cargando ≠ vacío ≠ error); dato con su edad; 44 px al dedo; nada se sale a 390 px; ningún estado sólo por color; Confirmar se apaga en el primer clic |
| 12 | **Lo que la pantalla NO resuelve** | Encender la escritura (Edgar: variables + permisos en Kepler) · los meses que el libro no tiene (Tesorería sube el estado) · la CLABE de la 4166 que Kepler no tiene · corregir el `N-A-26` equivocado (se hace en Kepler) |

```
┌ Traspasos entre tus cuentas (?) ─────────────────────────────────────────────┐
│ 73 de 112 ya están en Kepler · faltan 39 ($18,390,000.00)                    │
│ La Suite los escribe sola con cada carga del banco · [PDF de cada uno]        │
│   — o —  La escritura en Kepler está apagada: falta KEPLER_TRASPASO_… (Edgar) │
├ Para decidir (4) ─────────────────────────────────────────────────────────────┤
│ 28/11  1604 → 2169   $77,123.45  sólo coinciden importe y día   [Confirmar]   │
│ 28/10  6586 → 4176   $60,000.00  Kepler lo tiene 6586 → 5712 (folio 0001216): │
│                                  corrígelo en Kepler                          │
├───────────────────────────────────────────────────────────────────────────────┤
│ Escritos por la Suite 39 │ Por escribir 0 │ Ya en Kepler 73 │ Sueltas 8        │
│ [Todos][Por escribir][Escritos][En Kepler]           [buscar cuenta, importe] │
│ Fecha  De → a       Importe        Evidencia               Kepler       PDF   │
│ 30/11  1463 → 2169  $290,000.00    la CLABE de origen      0001362      [▤]   │
│ …                                                                             │
├ ▸ Piernas sin pareja (8) · ▸ Meses que la Suite no ve (3 cuentas) ─────────────┤
└───────────────────────────────────────────────────────────────────────────────┘
```

Primario = cuántos faltan en Kepler · secundario = lo que pide decisión · terciario = la lista y su evidencia.

---

## 4. Decisiones

| # | Decisión | Quién | Firmada | Estado |
|---|---|---|---|---|
| DTR1 | ¿La Suite escribe sola o con un botón? | Francisco | **Escribe sola** (2026-12-01). Lo que «se escribe solo» es lo que `alcanzaParaEscribir` (cuenta nombrada o llave: 98.2 % medido); lo demás queda por confirmar con un clic. ⚠️ Es la excepción a G.14 de Edgar en PGP.123 («nada escribe solo»): **Edgar la ratifica al encender `KEPLER_TRASPASO_ESCRITURA`** | ✅ Francisco · ⬜ Edgar |
| DTR2 | ¿Se barre el historial? | Francisco | **Sí, todo** (2026-12-01): ene–oct, 184 solos ($29.9 M) + los por confirmar cuando alguien los confirme. Toca meses pasados de Kepler (`kdc22604`…, `kdc126` de esos meses): **se avisa a Contabilidad** antes de encenderlo | ✅ |
| DTR3 | ¿Qué dice el documento? | Francisco | **La evidencia del banco leída + un PDF de soporte documental** (2026-12-01). El comentario (`c24`) dice la evidencia en corto; el PDF (CB.96b) trae las dos piernas del banco tal como llegaron, la evidencia en palabras y el folio | ✅ |
| DTR4 | ¿Desde qué día deja de teclearlos la persona? | Claude, por encargo de Francisco | **Desde hoy, 1-dic-2026.** Son 2 personas con atraso; lo que no tecleen la Suite lo barre al encenderse (el barrido cubre todo 2026), y el candado contra Kepler vivo evita el duplicado si alguno se teclea. ⚠️ Si el escritor no se enciende en prod en 10 días hábiles, se revisa | ✅ |

---

## 4b. ⭐ Lo que falta para encender (Edgar) — todo lo demás está hecho

La escritura nace **apagada**: con el PR desplegado, la pantalla ya muestra lo que falta en Kepler y deja confirmar, y
la pasada del worker no reclama nada hasta que estén los tres candados. En orden:

1. **Mergear el PR** (CI verde) y, **antes de soltar**, aplicar la migración `20261201141144_cb96_bitacora_traspasos_kepler`
   con `apply-one-migration-prod.js` (crea una tabla; nada más). Soltar y verificar `/api/health`.
2. ✅ **Permisos en Kepler 00 — YA ESTÁN, medidos el 2026-12-03 y no hubo que aplicar nada.** Los cinco objetos
   (`kdm1` INSERT, `kdc126` UPDATE de `c38`, `sqliov` UPDATE de `c4`, las pólizas) y **las doce tablas
   `kdc22601`…`kdc22612`** devuelven `t` para `kepler_push`. ⛔ **Y el instrumento del README no sirve desde una
   laptop:** `kepler-sql-todos.js` se conecta directo a `192.168.9.95` y el `pg_hba.conf` de esa base **no tiene
   línea para `192.168.0.115`** — ni con `postgres` ni con `sa`, con cifrado («the server does not support SSL
   connections») o sin él. Se mide **desde `md`**, que sí está autorizado:
   ```bash
   ssh superoot@192.168.0.222 'docker run --rm -i -e PGPASSWORD=… --network host \
     mirror.gcr.io/library/postgres:16-alpine psql -h 192.168.9.95 -U sa -d md_00 -At \
     -c "SELECT has_table_privilege('"'"'kepler_push'"'"','"'"'md.kdm1'"'"','"'"'INSERT'"'"')"'
   ```
   ⚠️ Volver a correr el `.sql` en enero, por las tablas de pólizas del año nuevo (el `DO $$` sólo alcanza
   a las que existen).
3. **Ensayo desde `md`** (termina en ROLLBACK): [`ops/prod/ensayo-traspaso-kepler/README.md`](../../../ops/prod/ensayo-traspaso-kepler/README.md),
   dos corridas (hoy y una fecha de mayo). Verde = `escrito`, `fallas: []`, control = 0.
4. **Avisar a Contabilidad**: el barrido escribe en los meses pasados de 2026 (pólizas y `kdc126` de esos meses).
5. **Encender**: dos líneas en la sección `00` del maestro del secreto `kepler-push` (`ops/prod/kepler-push-secretos.js`),
   recrear el secreto y `kubectl -n prod rollout restart deployment/worker`:
   ```
   KEPLER_TRASPASO_ESCRITURA=encendida
   KEPLER_TRASPASO_TEMPLATE_FOLIO_00=0001324
   ```
6. **Mirar la primera pasada** en el registro del worker: `traspasos a Kepler: N candidatos · N escritos · N ligados · 0 rechazados`.
   Medido el 2026-12-01: ~223 por escribir (184 de ene–oct, 39 de noviembre). En Bancos › Contra Kepler › Traspasos
   cada uno sale con su folio y su PDF.

Apagar: `KEPLER_TRASPASO_ESCRITURA` distinto de `encendida` (deja de escribir) o `DISABLE_TRASPASOS_KEPLER=true` (ni lee).

---

## 5. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| La lista de tablas del `N-A-26` | Francisco + Sistemas | `kdm1` y la póliza están medidos; `kdc126` (acumulado de la `102`) sólo se ve comparando antes y después | Una captura real en Kepler con la foto de `kdc126` antes y después (como cerró PGP las suyas) |
| Cuentas sin descarga | Tesorería | 5565 no tiene descarga; 1621 casi nada; la 2169 empieza el 9-nov | Subir la descarga diaria (CB.63); lo que no la tiene sale como `otra_cuenta_sin_descarga`, nunca como «falta» |
| CLABE de la 4166 | Sistemas | Kepler guarda su número interno, no su CLABE: los SPEI que la citan por CLABE no la reconocen (la pareja sí la cita, y entra por la 2ª pasada) | Registrar la CLABE en `kdb1.c3` o en `bank_accounts` |

---

## 6. Definición de Terminado

- [ ] 1. Métrica remedida: traspasos de la descarga en Kepler, antes 69/108 (63.9 %) → después
- [x] 2. C0 y C1 verificadas contra Kepler tecleado a mano (testigo independiente); C2/C3 ⬜
- [x] 3. El POST confirmar ejercido contra Postgres real (migración real, `app_runtime` bajo RLS) con el cuerpo de la pantalla; la pasada escribió contra un Kepler local con la estructura del ODS. ⚠️ Contra el Kepler VIVO, sólo el ensayo de `md` (paso 3 de §4b)
- [x] 4. Compuertas nuevas rotas a propósito: 36 mutantes, 36 rojos; placebo en la prueba contra prod; el candado de arranque del módulo con su negativa
- [x] 5. Primitivo compartido: `emparejarTraspasos` es el único emparejador para ContPAQi y Kepler. ⚠️ Deuda con nombre: `bank/traspasos-sin-pareja.ts` (CB.69, el Cierre) sigue con su propio pareo por importe ±3 días → migrar al detector
- [ ] 6. Tracker + log + roadmap
- [ ] 7. En prod

---

## 7. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-01 | Pedido con dos capturas de Kepler. C0 medido; C1 (CB.92–93) en código y probado contra prod. Decisiones DTR1–4 planteadas | Francisco + Claude |
