# Fase BT — Bono de tienda por tres métricas del mostrador

> El método que la gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> ⛔ El repo es público: **ni montos, ni metas, ni cifras de venta van en este documento.** Viven en el plan privado
> de Francisco y, al construir, en el dato (ley 5). Aquí se escriben las reglas, no sus valores.

```
OBJETIVO: que el bono mensual de una tienda se calcule en la Suite con las tres métricas del mostrador, listo para aprobar
MÉTRICA:  meses de bono de la 05 Zamora Centro calculados y aprobados en la Suite — HOY: 0 (2026-12-18) → META: el cierre de enero de 2027 aprobado en la Suite a más tardar el 2027-02-03
CAPA TOPE: C4
ÁREA:      Comercial (tiendas)
DUEÑO:     Francisco (negocio) · desarrollo: Claude
ESTADO:    ⬜ ficha revisada con la crítica de Codex (2026-12-18); espera el «sí» de Edgar
```

---

## 0. Ficha — antes de la primera línea de código

| | |
|---|---|
| **Acto** | Liquidar cada mes el bono de una tienda con sus tres métricas de mostrador medidas por la Suite |
| **Quién** | **Encargada** de la tienda: ve el avance y confirma la plantilla al cierre (celular o PC de la tienda) · **Jefe de zona**: ve el avance y revisa el cierre · **Vendedora de vecinal** y **auxiliar de marketing de la zona**: ven el avance y su parte · **Francisco**: pone metas y reparto, y aprueba · **RH**: acusa recibo del cierre aprobado y registra el pago de nómina. Una tienda (la 05) al arrancar |
| **Cuándo** | El avance se usa desde el **2027-01-01**. El primer cierre (enero) se aprueba entre el **1 y el 3 de febrero**. La prueba dura enero–marzo y se revisa en abril. No es un evento con gente a la vez |
| **Tamaño** | **Grande.** ¿Dos papeles o más? sí (seis) · ¿escribe o maneja dinero? sí (bono en nómina) · ¿cambia una regla que otra pieza lee? no: no toca Tráfico, la conciliación ni Comisiones · ¿módulo nuevo o tres papeles o más? sí · ¿evento con gente a la vez? no |
| **Datos** | §2. Tickets y partidas de `kepler_ods.kdm1`⋈`kdm2` (U-D-10 del piso), sólo mostrador según una clasificación de vendedores que es dato; día completo por el cuadre del corte de caja por turno; venta vecinal de la vista mensual que ya existe; plantilla de `hr.v_site_punches`; metas y reparto, dato nuevo con dueño, vigencia y versión |
| **Heredado** | §3. Tráfico mide distinto y no se toca; `v_pos_ticket_sales` no sirve de testigo tal como está; el cuadre corte = tickets del turno (CSU.27) sí; el cambio de estado compartido (`platform-core/state-machine`) se reusa; de Comisiones sólo el índice de corrida vigente y la separación de quién calcula y quién aprueba |
| **Decisiones** | F1–F4 de Francisco firmadas el 2026-12-18; F5 pendiente. E1–E7 de Edgar con recomendación (§4). Lo que esto no resuelve: el ISR del bono y cómo entra a la nómina (RH) |
| **Rebanadas** | **R1 «¿Vamos a llegar?»** (para el 2027-01-01; la usan primero la encargada y el jefe de zona) · **R2 «Cierre del bono»** (para el 2027-02-01; la usa primero Francisco con el cierre de enero) · R3 «Aviso del lunes», fuera hasta que se pida. Detalle en §5 |
| **Pruebas** | Catálogo de §6, con su control por familia. Recalcular abril–noviembre de 2026 como si el bono hubiera existido, contra una cuenta a mano de Francisco. Ensayo de R1 con la encargada y el jefe de zona antes del 2027-01-01 |
| **Firma de Edgar** | pendiente |

---

## 1. Qué problema resuelve

Francisco armó el 2026-12-17 un plan para la 05 con tres métricas del mostrador (tickets por día, partidas por
ticket y valor por partida) y un bono mensual repartido entre la plantilla, la vendedora de vecinal, el jefe de zona y
auxiliar de marketing de la zona. Lo aprobó el 2026-12-18 y pidió que la Suite lo mida y lo calcule sola.

Hoy no se puede:

- **La pantalla que existe mide otra cosa.** Tienda › Análisis de ventas › Tráfico toma tickets y partidas de
  `analytics.store_live_tickets`, que en la 05 incluye los tickets de la ruta vecinal que cobra en la caja, y su
  valor por partida divide la venta de **todos los canales** (crédito incluido) entre las partidas del mostrador
  (`weekly-analytics.service.ts:899-906`, la deuda ya está declarada ahí). Medido en prod el 2026-12-18 sobre cuatro
  semanas: cuenta más tickets y más partidas por ticket que la medición del plan. Su historia en la 05 empieza el
  2026-06-11.
- **No hay dónde poner una meta.** El barrido de `FASE_PU_SPRINT0_DONDE_VIVE_LA_META.md` no encontró ninguna meta
  fijada por una persona en la base.
- **Sin la Suite, el cálculo del bono sería una hoja de cálculo**, y todo vive en la Suite.

---

## 2. Datos — de dónde sale cada uno (medido el 2026-12-18, prod, sólo lectura, `system_identifier` verificado)

| Dato | Fuente | Unidad | Testigo |
|---|---|---|---|
| Ticket de piso | `kdm1` con `c2='U' AND c3='D' AND c4=10`, `btrim(c1)` = la sucursal (piso, no ruta), `coalesce(c43,'') <> 'C'`, `c16 > 0` | ticket | el corte de su caja y turno (fila «Día completo») |
| Clase del ticket | vendedor `c12` contra la clasificación de vendedores de BT (dato con vigencia por sucursal y clave, E5). Llave normalizada de los dos lados (`btrim`), una sola fila por llave. Un vendedor sin clase es **«sin clase»**, nunca mostrador por defecto | mostrador · vendedor en caja · sin clase | la clase se congela con el mes: renombrar una cuenta en Kepler no mueve meses cerrados |
| Partida | SKU distinto del ticket en `kdm2`, con el SKU normalizado antes de excluir `00001`/`00002`. Un ticket con cabecera y sin renglones se declara, no cuenta como ticket de cero partidas | SKU distinto | en la 05 renglones = SKU distintos (medido en Kepler y en Wincaja) |
| Importe de la partida | `kdm2.c13` | **centavos**, MXN con IVA e IEPS | cuadre **por documento**: Σ renglones contra `kdm1.c16`; el residuo de cada ticket se reporta, no se compensa con otro |
| Día completo | cada caja y turno (`c5`, `c80`) con tickets tiene su corte, y el corte cuadra con sus tickets: la igualdad de CSU.27 (`libs/finance/src/lib/cortes-sucursales/llegada-del-corte.ts`, `SQL_VENTA_TURNO`). Cajas esperadas: las que vendieron en los 7 días anteriores. Los huecos de folio quedan como alarma, no como prueba | día cerrado · en curso · sin datos · sin operación (declarado) | el corte lo cierra el cajero: es otro documento del mismo turno |
| Venta de la ruta vecinal del mes y su base | la vista mensual vecinal que ya existe (`20261006250000_vecinal_monthly_desde_cabecera.js` y sucesoras); el mes y el promedio de septiembre a noviembre salen del **mismo** universo | centavos, MXN con IVA e IEPS | se contrasta contra la cabecera del mes antes de R2 |
| Plantilla y días trabajados | `hr.v_site_punches` (ya une sitio, enrolamiento y fecha real, y excluye enrolamientos ignorados). Se resuelve a la persona de nómina; un PIN sin persona o repetido entre relojes es **pendiente** y frena la confirmación. Días = fechas locales distintas con checada | persona y día | la encargada confirma la lista al cierre (F3). ⚠️ Falta confirmar qué reloj es el de la 05 (§8) |
| Metas, montos y reparto | dato nuevo: plan de metas por sucursal, con dueño, vigencia y versión | por métrica: umbral y monto; por papel: porcentaje | lo aprueba Francisco; nadie lo escribe en el código |

**Unidades y redondeo.** El día es `kdm1.c9` (fecha de negocio de Kepler); el mes, calendario de México. Todo dinero
viaja en centavos enteros, el mismo contrato que nómina (`libs/hr/src/lib/nomina/recibo.ts`, `Centavos`), y se
convierte una sola vez al mostrarlo. El bono es nómina (MXN, sin IVA); las métricas de venta van con IVA e IEPS, y la
pantalla lo dice. Una métrica se compara contra su meta **con la precisión con que se muestra** (tickets por día a un
decimal, partidas a dos, valor por partida al centavo): lo que la encargada ve es lo que paga. El reparto entre
personas usa el mayor residuo con un orden fijo: las partes suman exactamente la bolsa ganada.

**Aislamiento por tenant.** `kepler_ods` es de un solo tenant; la vista de BT toma la sucursal de
`commercial.warehouses` (con RLS), así que otro tenant no ve filas. Las tablas nuevas llevan `tenant_id` UUID NOT
NULL, auditoría, RLS con `USING` y `WITH CHECK`, `SET LOCAL` del tenant en la transacción, índices únicos y llaves
foráneas que incluyen `tenant_id`, y pruebas con `app_runtime` y dos tenants (ley 8).

---

## 3. Lo heredado — qué existe y qué podría chocar

| Pieza | Qué hace hoy | Qué hace esta fase |
|---|---|---|
| Tráfico (`libs/commercial/src/lib/commercial-analytics/weekly-analytics.service.ts`, `apps/view/.../tienda/analisis/`) | KPIs por sucursal para todas las tiendas; su ruta exige `STORE_ANALYTICS_VER` (`app.routes.ts:2711`) | **No se toca.** BT tiene su propia ruta y su propia llave; Análisis muestra el acceso sólo a quien la tiene |
| `analytics.v_pos_ticket_sales` (`20261111094100_canon63_v_pos_ticket_sales.js`) | tickets por sucursal × cajero × día; la lee la conciliación del corte. Exige cajero no vacío y **no** excluye cancelados ni importes en cero | **No se toca ni se usa de testigo**: sus predicados son otros y dos diferencias pueden compensarse en el total del día |
| Cuadre del corte (CSU.27, `llegada-del-corte.ts`) | corte = tickets del turno menos devoluciones, medido en noviembre en casi todos los cortes de 8 sucursales | **es el testigo** de día completo |
| Ritmo de tienda (`apps/api/src/modules/store/store.service.ts:538`) | une `kdm1`⋈`kdm2` y excluye `00001`/`00002` antes de normalizar el SKU, y cuenta renglones | se toma el join; el filtro se corrige en la pieza de BT (normalizar primero, SKU distinto) |
| Cambio de estado compartido (`libs/platform-core/src/lib/state-machine/cambiar-estado.ts`) | bloquea la fila, lee el mapa de transiciones por tenant y guarda quién y por qué | **se reusa** para el cierre (E3). Ojo: repetir el mismo estado todavía aplica `set`; la firma congelada lleva su propia guarda |
| Comisiones de ruta (`libs/commercial/src/lib/commercial-commissions/`) | corrida quincenal; `setStatus` lee sin bloquear y actualiza por id sin exigir el estado anterior | **no se copia** su cambio de estado. Sí se toma su índice de corrida vigente y la separación de quién calcula y quién aprueba |
| Clasificación de venta existente (`trade.catalogs.route_kind`, `v_kepler_sales_lines.canal`/`es_vecinal`) | tipifica rutas y canales; su `ELSE 'mostrador'` mete a un vendedor desconocido en mostrador | no se reusa para el bono por ese `ELSE`; se contrasta contra la clasificación de BT |
| Incentivos de Mercadotecnia (`commercial.mkt_incentives`) | pago por caja, unidad, monto o cliente de un SKU | no se mezcla: otro acto y otro grano |
| Asistencia (`hr.v_site_punches`, fase RH) | checadas por sitio con fecha real | se lee; no se escribe nada en `hr.*` |

---

## 4. Decisiones

### De Francisco

| # | Decisión | Estado |
|---|---|---|
| F1 | Las metas y el reparto del plan valen de enero a marzo de 2027 | ✅ 2026-12-18 |
| F2 | Si la vendedora de vecinal no cumple su condición (su venta de ruta del mes no baja de su promedio de septiembre a noviembre), su parte no se paga ni se reparte | ✅ 2026-12-18 |
| F3 | Plantilla = quien checó en el reloj de la tienda en el mes, por días trabajados (la encargada lleva 2 partes, cada persona más 1); la encargada confirma la lista al cierre | ✅ 2026-12-18 |
| F4 | Las cifras se congelan al aprobar: si Kepler trae algo tarde, el bono aprobado no cambia | ✅ 2026-12-18 |
| F5 | Quién acusa recibo y registra el pago del lado de RH | pendiente. **Recomendación:** una persona de RH en la Suite; si RH no tiene cuenta, Francisco con el folio de nómina como evidencia |

Las reglas de cálculo ya firmadas en el plan: cada métrica gana su parte de la bolsa por separado; la de tickets sólo
paga si las partidas por ticket no bajan de la base medida (que no se parta un ticket en dos); la de valor por partida
sólo paga si también se ganan las partidas.

### De Edgar — pendientes, con recomendación

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| E1 | Dónde vive | (a) fase corta BT con cierre comprometido · (b) anexo de otra fase | **(a)**, cierre el **2027-04-10** (después de pagar marzo). Ninguna fase en curso es de tiendas: Tráfico (TDA) no tiene fila y RD es de ruta |
| E2 | La medición diaria del mostrador | (a) vista nueva `analytics.v_store_counter_daily` (`security_invoker`) · (b) extender `v_pos_ticket_sales` | **(a)**: la vieja la lee la conciliación, su grano es el cajero y sus predicados son otros |
| E3 | El documento del cierre | (a) tablas propias con `cambiarEstado` de `platform-core` · (b) generalizar `commission_runs` | **(a)**: tablas y reglas propias sobre la máquina compartida, con su mapa de transiciones y su disparador registrados. Generalizar Comisiones arrastra su cambio de estado sin bloqueo |
| E4 | Llaves de permiso, una por acto (ley 8) | ver avance · configurar plan · confirmar plantilla · revisar · aprobar · cancelar · acusar y registrar pago | ver: encargada, jefe de zona, vendedora de vecinal y marketing de la zona; configurar, aprobar y cancelar: Francisco; confirmar plantilla: encargada; revisar: jefe de zona; acusar y pagar: según F5. La API aplica el alcance por sucursal |
| E5 | La clase de cada vendedor | (a) clasificación como dato con vigencia por sucursal y clave, sembrada con el filtro «PISO» y corregida por su dueño · (b) leer el nombre de Kepler en cada cálculo | **(a)**: el nombre cambia y movería meses cerrados. Un vendedor sin clase avisa y no cuenta como mostrador |
| E6 | Quién ve el monto por persona | (a) cada quien ve el del equipo y el suyo; el desglose, sólo encargada, jefe de zona y Francisco · (b) todos ven todo | **(a)**. Es de personas: si Edgar lo prefiere, lo firma Francisco |
| E7 | La entrega a RH | (a) la Suite entrega con un identificador estable y RH acusa recibo en la Suite · (b) un archivo que se manda por fuera | **(a)**: reenviar usa el mismo identificador; cancelar un cierre ya enviado exige que RH registre el retiro antes de liberar el sustituto |

---

## 5. Rebanadas y capas

### R1 «¿Vamos a llegar?» — para el 2027-01-01 · lee, y guarda el plan

| # | Capa | Item | Verificado contra |
|---|---|---|---|
| BT.0.1 | C0 | Vista diaria por sucursal y clase: tickets, partidas, importe de renglones en centavos, total de cabeceras, residuo por documento y estado del día (cerrado, en curso, sin datos, sin operación) | cuadre corte = tickets por caja y turno (CSU.27); Σ renglones = `c16` por documento; abril–noviembre de 2026 contra la medición del plan |
| BT.0.3 | C0 | Clasificación de vendedores como dato, sembrada desde `kduv` con el filtro «PISO» y llave normalizada; aviso de vendedor sin clase | contraste con `v_kepler_sales_lines.canal` y lista revisada por Francisco |
| BT.1.1 | C1 | Plan de metas como dato: sucursal, vigencia, dueño, versión y estado (borrador → vigente → cerrado). Lo vigente no se edita: un cambio es otra versión desde una fecha. Los porcentajes suman 100. El traslape de vigencias lo frena la base (restricción de exclusión), no una consulta previa | casos que la cumplen y la rompen; dos altas a la vez |
| BT.1.2 | C1 | Cálculo puro: medición del mes + versión del plan → qué métrica gana, bolsa ganada, reparto por papel, en centavos y con la precisión de la pantalla | cuenta a mano de Francisco para abril–noviembre de 2026; pruebas de propiedades (el reparto suma exacto) |
| BT.2.1 | C2 | Avance del mes: por métrica, valor al día, meta, lo que falta por día y el bono si el mes cerrara hoy, con «medido hasta» y los días que no están cerrados declarados (nunca como cero) | contra BT.0.1 |
| BT.2.2 | C2 | Guardar el plan (Francisco), idempotente, con quién y cuándo | contra base real en el CI, con `app_runtime` y dos tenants |
| BT.3.1 | C3 | Pantalla «Metas» en Tienda, con su ruta y su llave: arriba, «¿vamos a llegar?» por métrica; luego lo que falta por día y el bono proyectado; cargando, vacío y error distintos; en el celular de la encargada (skill `diseno`) | la cuenta de la encargada y la del jefe de zona, en su equipo |
| BT.4.1 | C4 | La encargada y el jefe de zona la usan con sus cuentas antes del 2027-01-01; el lunes 2027-01-05 Francisco compara contra su cuenta a mano | lo que vieron |

### R2 «Cierre del bono» — para el 2027-02-01 · escribe

| # | Capa | Item | Verificado contra |
|---|---|---|---|
| BT.0.2 | C0 | Plantilla del mes desde `hr.v_site_punches` del reloj de la tienda, resuelta a la persona de nómina; pendientes declarados | lista que confirma la encargada |
| BT.1.3 | C1 | El cierre del mes es una máquina de estados sobre `cambiarEstado`: calculado → plantilla confirmada (encargada) → revisado (jefe de zona) → aprobado (Francisco) → enviado a RH → recibido (acuse de RH) → pagado (con el folio de nómina). Cancelado con motivo antes de enviado; después de enviado, sólo con el retiro registrado por RH. Un cierre vigente por tenant, sucursal y mes (índice único). Lo cancelado se rehace con otro documento (ley 3) | cada transición y cada camino prohibido |
| BT.1.4 | C1 | Aprobar firma **una versión**: la evidencia congelada al revisar (versión del plan, medición, base y resultado de F2, plantilla y reparto por persona) lleva su huella; al aprobar se valida bajo bloqueo y, si cambió algo, se rechaza y se pide revisar de nuevo (F4) | escenario de recálculo contra aprobación |
| BT.1.5 | C1 | Reparto por persona: plantilla por partes y días (F3); vecinal con su condición (F2); jefe de zona y marketing, parte completa; mayor residuo con orden fijo | cuenta a mano |
| BT.1.6 | C1 | No se calcula un mes con un día que no está cerrado: frena y dice qué día, qué caja y qué turno | escenarios de día incompleto |
| BT.2.3 | C2 | Calcular, confirmar plantilla, revisar, aprobar, enviar, acusar recibo, registrar pago, cancelar y retirar: cada acto por un solo método del servidor, idempotente por llave, y en **una** transacción la transición, el historial, la evidencia congelada y la bandeja de avisos (ley 6). El aviso por tickets tardíos se deduplica | contra base real en el CI; doble clic; dos personas a la vez; caída después de enviar |
| BT.3.2 | C3 | Pantalla del cierre: el veredicto primero («listo para aprobar» o qué lo frena), la evidencia y el desglose según E6; la entrega a RH por persona | la cuenta de cada papel, en su equipo |
| BT.4.2 | C4 | Cierre real de enero, del 1 al 3 de febrero | el cierre aprobado y el acuse de RH |

---

## 6. Pruebas y simulación

Catálogo de escenarios, cada uno con su respuesta declarada. Cada familia tiene su control: el mismo escenario sin la
falla tiene que pasar.

| Escenario | Respuesta |
|---|---|
| El mes cumple las tres metas | paga la bolsa completa, repartida por papel |
| Sólo se cumplen las partidas | paga sólo esa parte, con el mismo reparto |
| Se cumplen los tickets, pero las partidas quedan bajo su base | no paga tickets |
| Se cumple el valor por partida sin las partidas | no paga valor |
| Una métrica queda justo en la meta con la precisión de la pantalla | paga |
| La vendedora de vecinal queda bajo su promedio | su parte no se paga ni se reparte; las demás sí (F2) |
| Una persona entra o sale a medio mes | cobra por sus días (F3) |
| Un PIN sin persona, o el mismo PIN en dos relojes | pendiente; **frena** la confirmación de la plantilla |
| Faltan los últimos folios de un turno (los presentes son seguidos) | el corte no cuadra: día incompleto, **frena** |
| Una caja esperada sin tickets ni corte ese día | día sin datos, **frena** (salvo «sin operación» declarado) |
| Un folio cancelado entre dos vivos | no es hueco: no frena |
| Un ticket con cabecera y sin renglones | se declara; no entra como cero partidas |
| Una diferencia de un ticket que otro ticket compensa en el día | se reporta por documento |
| Se renombra un vendedor en Kepler y se recalcula un mes cerrado | el mes no cambia (clase congelada) |
| Un vendedor sin clase cobra en la caja | **avisa**; no cuenta como mostrador |
| Cambia una checada o un ticket entre revisar y aprobar | la aprobación se rechaza; se revisa de nuevo |
| Kepler trae tickets de un mes ya aprobado | el cierre no cambia (F4); **avisa** una vez |
| Doble clic en aprobar, o dos personas aprueban a la vez | un solo cambio de estado |
| Dos cálculos del mismo mes con llaves distintas | un solo cierre vigente |
| Cancelar y enviar a RH a la vez | uno gana; el otro se rechaza |
| RH recibió el envío y se perdió la respuesta | reenviar usa el mismo identificador; no hay dos entregas |
| Cancelar un cierre ya enviado | sólo con el retiro de RH registrado; después, otro documento |
| Dos planes con vigencias traslapadas guardados a la vez | la base rechaza uno |
| Tres personas con partes iguales de una bolsa que no divide exacto | las partes suman la bolsa al centavo |
| No hay plan vigente para la sucursal | la pantalla lo dice; nada sale en cero |

Escala: una tienda, del orden de cien a doscientos tickets por día; no hace falta prueba de volumen. Simulacro con
gente: el ensayo de BT.4.1 con las cuentas reales de la encargada y el jefe de zona, antes del 2027-01-01.

---

## 7. Qué NO incluye

- Otras tiendas: se construye por sucursal, pero sólo se configura la 05.
- Cambiar Tráfico, la conciliación del corte, Incentivos de Mercadotecnia o Comisiones.
- Pagar: la Suite entrega el cierre aprobado a RH; el ISR y la nómina son de RH.
- La historia de 2025 de la 05 (Wincaja por FDW, sin permiso para leerla) y los meses antes del 2026-03-17.
- Escribir en Kepler o en `hr.*`.
- El aviso del lunes (R3), hasta que se pida.

---

## 8. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| Sin el «sí» de Edgar no hay código | Edgar | fase grande, maneja dinero | firma de la ficha y de E1–E7 |
| Falta confirmar qué reloj checador es el de la 05 | RH / Edgar | `site_code` no trae el código de sucursal | confirmar el reloj; sin eso R2 no arranca |
| Quién acusa y paga del lado de RH (F5) | Francisco | no hay papel de RH definido para esto | F5 |
| Cuentas de la Suite de la vendedora de vecinal y de marketing de la zona | Francisco | NO MEDIDO | medir sus usuarios y repartir la llave de ver (E4) |
| Frescura de `kepler_ods` y de los cortes de la 05 | Claude | NO MEDIDO para esta pantalla | medir el atraso antes de R1 y mostrar «medido hasta» |
| Frecuencia en la 05 de los casos de la crítica (cortes que no cuadran, vendedores renombrados, PIN repetidos) | Claude | NO MEDIDO | medirla en C0 antes de construir R1 |
| Llegar al 2027-01-01 | Edgar | la firma tiene que llegar antes del 2026-12-22 | si no llega, enero se mide a mano y la Suite empieza con el cierre de enero |

---

## 9. Definición de Terminado

- [ ] Ficha firmada por Edgar
- [ ] R1 usada por la encargada y el jefe de zona con sus cuentas, en su equipo
- [ ] La medición cuadra contra los cortes por turno y contra la cuenta a mano de abril–noviembre de 2026
- [ ] Llaves de permiso repartidas en prod
- [ ] R2: cierre de enero aprobado en la Suite y con acuse de RH
- [ ] Catálogo de §6 en el CI, con sus controles
- [ ] Antes y después de la métrica de la fase, con la misma consulta
- [ ] Bitácora y lecciones

## Bitácora

- **2026-12-18** — Ficha escrita a pedido de Francisco, tras aprobar el plan de la 05 y las decisiones F1–F4.
- **2026-12-18** — Crítica de Codex en sólo lectura: 9 hallazgos (4 altos, 5 medios). Claude comprobó en el código los
  que se podían comprobar sin base: los filtros de `v_pos_ticket_sales`, el cambio de estado sin bloqueo de
  Comisiones, la existencia de `cambiarEstado`, `hr.v_site_punches`, la vista mensual vecinal, el contrato de
  centavos de nómina y la llave del shell de Análisis. Cambió: el testigo de día completo (de folios seguidos al cuadre
  del corte por turno), el testigo de tickets (ya no `v_pos_ticket_sales`), la clasificación de vendedores como dato
  congelado por mes, la plantilla por `hr.v_site_punches`, el dinero en centavos con redondeo y reparto exactos, la
  máquina del cierre (acuse y pago de RH, retiro antes de sustituir, aprobación de una versión, un cierre vigente por
  mes) sobre `cambiarEstado`, las llaves por acto y la ruta propia. Nuevas: F5 y E7. Queda NO MEDIDA la frecuencia de
  esos casos en la 05.
