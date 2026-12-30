#!/usr/bin/env node
/* eslint-disable no-console */
'use strict';
/**
 * `[CGP-D.1.1]` — Arma DESDE CERO la base donde se prueba el corte de Caja General.
 *
 * ── Por qué existe, y por qué no se arregló el arranque genérico ─────────────────────────────
 * El job `caja-db` usaba `dev:bootstrap-vacia`, que repite TODA la historia de migraciones
 * (~1,000) y salta las que fallan. La primera corrida (38678099685) se detuvo en una migración de
 * rutas que no tiene nada que ver con caja, por un tope de 120 saltos. Ese script depende de cada
 * migración nueva de cualquier módulo: se va a seguir rompiendo. Éste depende sólo de caja.
 *
 * ── Qué hace ────────────────────────────────────────────────────────────────────────────────
 *  1. Aplica las MIGRACIONES REALES que crean o alteran el núcleo del corte (el libro, el
 *     desglose, la secuencia, los cortes y su desglose, la vista de saldo), en orden, más la de
 *     origen del tenant (`current_tenant_id()`). No usa un esquema escrito a mano: eso probaría
 *     una copia, no lo que corre en prod.
 *  2. Si una migración pide algo AJENO que no existe:
 *       · una tabla o vista → se crea VACÍA con las columnas del snapshot de prod
 *         (`docs/esquema-bd-prod-columnas.csv`), como tabla: sólo tiene que existir con su forma;
 *       · una función → se aplica la migración que la crea;
 *       · un schema → se crea.
 *  3. ⛔ NUNCA salta una migración. Si algo no se puede resolver, se detiene y dice qué. Saltar es
 *     lo que vuelve poco confiable al arranque genérico: una migración saltada se registra como
 *     aplicada sin haber corrido, y la prueba pasa contra un esquema que no es el de prod.
 *
 * Todo lo que hizo queda en `public._caja_test_base`, para que una prueba o una persona sepa
 * sobre qué tipo de base está parada.
 *
 * ⛔ ESTA BASE NO ES PROD: valida estructura, reglas, RLS y permisos del corte. No mide datos.
 *
 * Uso (sólo contra un Postgres local y VACÍO):
 *     node database/tests/caja/preparar-base-caja.js --url postgresql://postgres:postgres@127.0.0.1:5432/postgres_platform
 */
const fs = require('fs');
const path = require('path');
const { classify } = require('../../../libs/platform-core/src/lib/provenance/target-guard.js');

const REPO = path.resolve(__dirname, '..', '..', '..');
const DIR = path.join(REPO, 'database', 'migrations-newdb');
const CSV = path.join(REPO, 'docs', 'esquema-bd-prod-columnas.csv');

/** La migración que crea `tenants` y `current_tenant_id()`: el piso de toda tabla con RLS. */
const ORIGEN = '20260526000001_init_tenants_and_extensions.js';
/** Las tablas y la vista que son el corte. Una migración que las crea o altera, entra. */
// `[CG.199]` `cash_signature_requests`: el pedido de firma por teléfono. El alta del movimiento la
// lee con candado (`[CG.202]`), así que sin ella el servicio real del alta no se puede ejercer.
const NUCLEO = ['cash_ledger_cut_denominations', 'cash_ledger_cuts', 'cash_ledger_denominations',
  'cash_ledger_sequences', 'v_cash_ledger_balance', 'cash_ledger', 'cash_signature_requests'];
/**
 * Lo que LEE el servicio del corte fuera del núcleo (`contar`, `cerrar`, `saldo`): las dos piernas
 * de la bóveda (CAOS) y el reparto cajón/bóveda. Sin esto la base sirve para probar las reglas de
 * la tabla, pero no el servicio real. Se trae la migración REAL que crea cada objeto.
 */
const LEE_EL_SERVICIO = ['analytics.caos_cash_movements', 'analytics.v_caja_reparto_movimiento', 'finance.caos_cash_links',
  // `[CGP-L.10]` Donde late el sensor del corte abierto: sin la tabla, el latido no se puede probar.
  'analytics.cron_runs',
  // [CGP-L.6] Lo que lee y escribe la atribución de CAOS: el grano de cada depósito (con RLS forzado,
  // la escritura sin tenant fallaba en silencio) y lo aprendido de los enlaces.
  'finance.caos_deposito_grano', 'analytics.v_caos_link_patterns',
  // `[CGS.10]` La bitácora del libro de caja se apoya en el historial GENÉRICO (`VP.3.1`), no en
  // uno propio: la migración `20261021110252` **aborta a propósito** si no lo encuentra —
  // «no se inventa otro»— y sin esta línea el job `CGP-D.1` quedaba rojo con
  // `finance.cash_ledger_cuts does not exist`, porque la cadena se cortaba antes de crear nada.
  //
  // ⚠️ Se trae la TABLA y la FUNCIÓN: la guarda comprueba las dos
  // (`to_regprocedure('analytics.log_master_data_change()')` y `to_regclass(...)`), y traer sólo
  // una deja el mismo rojo con otro mensaje.
  'analytics.master_data_history',
  // `[CGS.15]` La llave de emergencia y `[CGS.22]` el conteo físico de la caja fuerte. No tocan el
  // núcleo por nombre, así que no entraban solas: el 2026-10-21 sus pruebas salían NO MEDIDO en
  // `caja-db` («la migración no está aplicada en esta base») aunque en prod ya estaban vivas.
  'finance.cash_ledger_llaves', 'finance.caos_conteos_fisicos',
  // `[CGS.41]` El arqueo completo de la caja (lo que contaba Control, jubilado el 2026-10-22).
  'finance.cash_arqueos',
  // `[CGP-D.1.4]` El EXPEDIENTE de Control, que el servicio consulta en vivo (`caja-control.service.ts`,
  // `caja-verdad-diferencia.query.ts`, `hoja-gastos.service.ts`). No entraba por ninguna otra línea, y su
  // ausencia no se notaba al ARMAR la base: la migración del arqueo (`20261022112834`) pregunta
  // `to_regclass('analytics.v_caja_control_movimientos') IS NOT NULL` y, si no está, SIGUE sin ella.
  // El rojo aparecía después, al correr el servicio: `relation ... does not exist`, la transacción
  // quedaba abortada y 34 consultas más caían en cascada.
  // — *Medido el 2026-12-30 sobre el job `caja-db`: 20 de 153 pruebas en rojo, 8 archivos; el patrón
  //   dominante era `{ ingresos: 0, gastos: 0 }` donde la prueba sembró 1500.*
  'analytics.v_caja_control_movimientos',
  // `[CGS.59]` Sus cheques y papeles, uno por renglón, con el trigger que exige que el importe del
  // arqueo sea la suma de sus renglones: sin esta línea el arqueo de la prueba no se puede guardar.
  'finance.cash_arqueo_documentos',
  // `[CGS.60]` Los cheques y papeles con que se hace un movimiento, y la vista del reparto con su
  // tercera parte (`en_documentos`): sin esta línea el alta con cheque no se puede ejercer.
  'finance.cash_ledger_documentos',
  // `[CGA-A.50]` El retiro de CAOS en custodia. Su migración también cambia el candado de
  // `caos_cash_links` (un retiro, muchos gastos): sin esta línea `test-newdb-caja-custodia` sale
  // NO MEDIDO y el trigger que lo reemplaza nunca se ejerce.
  'finance.caos_retiro_custodia',
  // `[LE.0.0]` El reparto automático de depósitos (`CG.58`): su regla «cada peso, una explicación»
  // se prueba contra el libro, y sin la tabla la migración de LE.0.0 sale sin hacer nada.
  'finance.caos_ingreso_atribucion',
  // `[LE.6.19]` La hoja de zona que Caja paga en un acto (regla 13: el pago se ejerce contra esta base).
  'finance.expense_sheets',
  // `[RE.53]` `[PQ.148]` Las equivalencias del proveedor: `aprender-alias.servicio-real` corre en este job
  // desde el 2026-10-29 y SIN la tabla fallaba sus 3 pruebas («relation … does not exist»), escondidas
  // por el `| tee` del paso (medido en la corrida 45495471825 de `main`, 2026-11-24).
  'commercial.supplier_item_aliases',
  /**
   * ⛔ `[CGP-D.1.4]` Lo que leen los specs que el job AGREGÓ a su lista sin agregar su tabla acá.
   * Medido el 2026-12-16 en la corrida 49886350830: el job lleva rojo desde su PRIMER run (9-dic)
   * con **26 de 153** pruebas en rojo, y éstas son las tres relaciones que faltaban:
   *
   *   · `finance.expense_comprobaciones`        -> `alcance-gastos.servicio-real` (6 rojas). No decía
   *     «does not exist»: el spec comprobaba la tabla, avisaba por `console.warn` y seguía igual, así
   *     que salía como «Cannot read properties of undefined (reading 'requireTenantId')».
   *
   * Es el mismo caso que `commercial.supplier_item_aliases` arriba, y por la misma razón: agregar
   * un spec a la lista del job no agrega lo que ese spec lee.
   *
   * ⛔ `finance.v_caja_movimientos_pendientes` NO ENTRA, y no es un olvido: `[CGP-L.13]` prueba en este
   * mismo job lo que hace el sensor cuando la bandeja NO está. Las dos suites que la necesitan
   * (`cash-ledger.descuadre-real` y `caos-ingreso-recon.libro-real`) la montan y la retiran ellas,
   * como dueño de la base: `libs/finance/src/lib/caja/bandeja-de-prueba.ts`.
   */
  'finance.expense_comprobaciones',
  // `[CGP-D.1.6]` El área del gasto: `alcance-gastos.servicio-real` la siembra y el servicio la cruza.
  'finance.expense_areas',
  // `[CGP-D.1.6]` Los documentos de tesorería que lee la hoja de zona (`caja-reposicion.query.ts`). Su
  // migración sale sin crear nada si no están `kepler_ods.kdm1` y `kdb1`: por eso van en `ODS_DE_KEPLER`.
  'analytics.bank_movement_legs',
  // `[CGP-D.1.6]` El catálogo de conceptos de Kepler: el alta de un movimiento RECHAZA la cuenta que no
  // está ahí. Nace vacío; quien da de alta siembra su par en `kepler_ods.kdco`.
  'analytics.v_kepler_conceptos'];
/**
 * `[CGA-A.55]` Migraciones que ALTERAN una tabla de `LEE_EL_SERVICIO` con REGLAS (no con datos).
 * De esas tablas sólo se trae la migración que las crea; una regla agregada después no entraba, y
 * su prueba salía NO MEDIDO para siempre. Lista explícita a propósito: traer «todo lo que altere
 * `caos_cash_links`» arrastra migraciones de DATOS de prod (`cga_a10`, `a18`, `a24`, `a31`) que
 * abortan en una base vacía, como abortaba `[CGS.52]`.
 */
const REGLAS_SOBRE_LO_QUE_LEE = ['20261026110741_cga_a55_billetes_por_enlace_de_retiro.js',
  // `[CGP-D.1.6]` `[CS.1]` CAOS manda los retiros en NEGATIVO y prod quitó el `CHECK (total >= 0)` con que
  // nació la tabla. Sin ésta, sembrar un retiro como lo manda la máquina lo rechaza la base.
  '20260925140300_caos_total_allow_negative.js',
  // `[CGP-D.1.6]` La comprobación de gastos con lo que le agregó la validación por foto y el estado
  // «corrección»: sin ellas `alcance-gastos.servicio-real` no puede ni listar (`revision_nota`).
  '20260813120000_expense_comprob_revision.js',
  '20260820130000_expense_comprob_correccion.js',
  // `[CGA-A.37]` el candado «Σ por cobro ≤ su monto» del reparto, y `[LE.0.0]` «cada peso, una explicación».
  '20261020110022_caos_atribucion_cobro_partido.js',
  '20261027101810_le00_baja_atribuciones_dobles_de_caos.js',
  // `[LE.0.0a]` el candado por movimiento en los tres caminos que explican un depósito (entraba sola
  // por su trigger sobre `cash_ledger`; explícita para que no dependa de eso), y `[LE.0.0e]` la
  // función de denominaciones de A.55, que no toca ninguna tabla y por eso nunca entraría sola.
  '20261027105608_le00a_una_explicacion_sin_carrera.js',
  '20261027110325_le00e_caos_denom_valor_sin_signo_de_pregunta.js',
  // `[LE.1]` El libro de partida doble: esquema propio (`cashbook`), no toca el núcleo del corte.
  '20261027111930_le1_cashbook_libro_de_partida_doble.js',
  // `[LE.1.9]` Conteos, hallazgos y excepciones del libro (mismo esquema propio).
  '20261027120749_le19_cashbook_conteos_hallazgos_y_excepciones.js',
  // `[LE.4.8]` La alerta de permisos de caja: triggers sobre las cuatro tablas de `identity`, que
  // aquí llegan vacías desde el snapshot (sin políticas ni triggers propios: basta su forma).
  '20261027132017_le48_cashbook_alerta_de_permisos_de_caja.js',
  // `[LE.4.9]` En la caja firma un puesto: lee `identity.users` y `identity.position_responsibilities`.
  '20261027162407_le49_cashbook_firma_de_caja_por_puesto.js',
  // `[LE.1.14]` Las órdenes con código (V2): sin ellas el caso del código en el carril sale NO MEDIDO.
  '20261102134515_le114_cashbook_ordenes_con_codigo.js',
  // `[LE.2.9]` Una orden de pago se asienta como el gasto de su documento.
  '20261102141233_le29_orden_de_pago_se_asienta_como_gasto.js',
  // `[LE.4.10]` La orden que espera la firma de Tesorería (la Ventanilla paga contra esto).
  '20261102143213_le410_orden_por_firmar_y_vale_una_vez.js',
  // `[LE.6.8]` La responsabilidad «lleva el depósito de la reposición» (D35): la Ventanilla la lee.
  '20261104152834_le68_responsabilidad_lleva_el_deposito.js',
  // `[LE.1.15]` `[LE.2.10]` Los catálogos firmados (tope, usuarios de la máquina) y la regla del tope.
  '20261104173710_le115_catalogos_y_tope_del_cajon.js',
  // `[LE.6.19]` Las reglas de la hoja de zona: cerrar y pagar, el conteo del cajón y el pago en un acto
  // (cerrada → pagada sin aprobación). Sin ellas `hoja-gastos.servicio-real` sale NO MEDIDO.
  '20261030133058_cga_a65_hoja_cerrar_y_pagar.js',
  '20261030140503_cga_a65_hoja_cajon_con_conteo.js',
  '20261106102659_le619_hoja_de_zona_se_paga_en_un_acto.js',
  // `[PQ.148]` El código del proveedor como segunda llave de `supplier_item_aliases` (columna e índice).
  '20261124210829_pq148_alias_por_codigo_del_proveedor.js',
  // `[LE.E2]` Una caja chica por sucursal. Entra por el titular: ABRE `accounts_holder_kind_check`
  // a `'sucursal'`, que es el que usa `CUENTA.cajaSucursal`. ⛔ Sin esta migración, `open_account`
  // rechaza la caja de una sucursal y `apertura-caja-chica.servicio-real` no puede ejercer NADA.
  // Deriva del catálogo de sucursales, así que el catálogo va antes (y llega vacío del snapshot:
  // la migración lo dice y sigue, «cajas de sucursal: 0 → 0»).
  // ⚠️ `20261206233950_le_e3_…` NO entra: aborta a propósito cuando el catálogo no trae ni una
  //    sucursal, y acá llega vacío. Lo que E3 cambia (la caja de sucursal no lleva piezas) queda
  //    NO MEDIDO en esta base, y se declara.
  '20261001230000_erp_branch_catalog.js',
  '20261206201714_le_e2_una_caja_por_sucursal.js'];
/**
 * `[LE.6.19]` Tablas que el servicio LEE y ninguna migración del conjunto pide: la hoja de zona busca el
 * depósito de su reposición en el banco al contestar. Llegan vacías desde el snapshot (basta su forma),
 * con SELECT para `app_runtime`, como en prod.
 */
const SOLO_LEE_EL_SERVICIO = ['finance.bank_accounts', 'finance.bank_movements',
  // `[LE.6.28]` Los vales de Aprobación de gastos: `SQL_VALE` decide con ellos si un pago está firmado, y
  // su prueba lo corre TAL CUAL (siembra vales dentro de una transacción que se deshace).
  'finance.expense_proofs',
  // `[CGP-D.1.6]` El nombre de la cuenta que se fotografía al dar de alta un movimiento.
  'finance.kepler_accounts'];
/**
 * `[CAH.2.2]` Caja de ahorro: lo que su servicio lee además del libro. El padrón (`hr.savings_*`) y la
 * vista del desglose del recibo, por sus migraciones REALES. Van por nombre porque ninguna de las dos
 * se encuentra sola: el padrón se crea con `createTable` de knex (no con un `CREATE TABLE` literal) y
 * la vista se crea sólo si ya existen las tablas de nómina, que no vienen de ninguna migración (ver
 * `ODS_DE_NOMINA`). Sin esto, registrar y deshacer la semana nunca corrieron contra una base.
 */
// `[CAH.1.4p]` Y las reglas del préstamo (cah04) y el préstamo mismo (cah17), que pedir lee y escribe.
// `[CAH.1.1c]` Y la baja del socio (cah18): el cobro de préstamos lee `hr.savings_withdrawals` para la compensación.
// `[CAH.1.5]` Y el cierre del ciclo (cah19): el libro y el cobro de préstamos leen lo entregado en un cierre.
// `[CAH.1.6]` Y la liga del estado de cuenta del ahorrador (cah20).
// `[CAH.1.7]` Y la baja y el cierre en efectivo (cah21).
// `[CAH.1.8]` Y la liga con el banco de la baja y del cierre (cah22).
const CAJA_DE_AHORRO = ['20261210141228_nomina_detalle_por_concepto_ods.js', '20261211085313_cah04_reglas_caja_de_ahorro.js',
  '20261214122725_cah10_padron_de_ahorradores.js', '20261226153509_cah17_prestamo.js', '20261229140000_cah18_baja_del_socio.js',
  '20261229180000_cah19_cierre_de_ciclo.js', '20261229200000_cah20_liga_del_estado_de_cuenta.js',
  '20261229220000_cah21_efectivo_de_baja_y_cierre.js', '20261230100000_cah22_liga_de_baja_y_cierre_al_banco.js'];
/**
 * `[CAH.2.2]` Las tablas de nómina de ContPAQi y la vista del padrón de nómina NO las crea ninguna
 * migración del repo: las pone el sincronizador. Acá se levantan vacías con SÓLO las columnas que leen
 * las dos vistas de caja de ahorro, con el tipo medido en prod el 2026-12-16 (por los tipos que publican
 * `v_nomina_detalle_concepto` y `v_nomina_empleado`), y `v_nomina_empleado` con la MISMA definición que
 * tiene en prod. Los permisos también son los de prod medidos ese día: `app_runtime` tiene USAGE de
 * `contpaqi_ods` y SELECT de las dos vistas, y NO tiene USAGE de `contpaqi_nom`.
 * ⛔ Van ANTES de las migraciones: la del desglose sale sin crear la vista si no las encuentra.
 */
const ODS_DE_NOMINA = [
  `CREATE SCHEMA IF NOT EXISTS contpaqi_nom`,
  `CREATE SCHEMA IF NOT EXISTS contpaqi_ods`,
  `CREATE TABLE contpaqi_nom.add_nomina (
     _repo text NOT NULL, guiddocument uuid NOT NULL, numempleadorec text, fechapago timestamp,
     fechainicialpago timestamp, fechafinalpago timestamp, tiponomina text, periodicidadpago text)`,
  `CREATE TABLE contpaqi_nom.add_nomina_detalle (
     _repo text NOT NULL, guiddocument uuid NOT NULL, tipodetalle text, tipodetalledesc text, clave text,
     concepto text, importe numeric(18,6), importegravado numeric(18,6), importeexento numeric(18,6),
     _synced_at timestamptz)`,
  `CREATE TABLE contpaqi_nom.nom_nom10001 (
     codigoempleado text, nombrelargo text, estadoempleado text, fechaalta timestamp, fechabaja timestamp,
     formapago text, rfc text, cuentapagoelectronico text)`,
  `CREATE VIEW contpaqi_ods.v_nomina_empleado AS
     SELECT codigoempleado AS employee_code, nombrelargo AS full_name, estadoempleado AS status,
            fechaalta AS hired_at, fechabaja AS terminated_at, formapago AS payment_form,
            md5(upper(btrim(rfc))) AS rfc_hash,
            btrim(COALESCE(cuentapagoelectronico, ''::text)) <> ''::text AS tiene_cuenta_bancaria
       FROM contpaqi_nom.nom_nom10001 e`,
  `GRANT USAGE ON SCHEMA contpaqi_ods TO app_runtime`,
  `GRANT SELECT ON contpaqi_ods.v_nomina_empleado TO app_runtime`,
];
/**
 * `[CGP-D.1.4]` El ODS de Control (el sistema de arqueo), que **no lo crea ninguna migración del repo**:
 * lo pone el sincronizador, igual que la nómina de arriba. Sobre él se define
 * `analytics.v_caja_control_movimientos`, que el servicio del corte consulta en vivo.
 *
 * Acá se levanta vacía con las **53 columnas** que tiene en prod y **su tipo medido el 2026-12-30**
 * (`information_schema.columns` de `caja_general_ods.arqueo_movimientos`). Los tipos importan: Control
 * guarda las piezas de cada denominación y los dólares como **texto**, y la vista los lee con
 * `nullif(btrim(...),'')::numeric` justamente por eso — ponerlas como `numeric` acá haría pasar una
 * prueba que en prod se cae con basura en la columna.
 *
 * Los permisos son los de prod medidos el mismo día: `app_runtime` tiene USAGE del schema y SELECT de
 * la tabla (`has_schema_privilege` y `has_table_privilege`, los dos `true`).
 *
 * ⛔ Va ANTES de las migraciones: `20261013090034` crea la vista con `FROM caja_general_ods.arqueo_movimientos`
 *    y sin la tabla no puede. Y la del arqueo (`20261022112834`) **no avisa**: pregunta
 *    `to_regclass(...) IS NOT NULL` y sigue sin ella, así que la base se armaba «bien» y el rojo salía
 *    recién al correr el servicio.
 */
const ODS_DE_CONTROL = [
  `CREATE SCHEMA IF NOT EXISTS caja_general_ods`,
  `CREATE TABLE caja_general_ods.arqueo_movimientos (
     source_caja text, id numeric, id2 numeric, folio text, arqueo numeric,
     adeposito boolean, deposito numeric, movimientoprincipal numeric, movimientosecundario numeric,
     almacen text, movimientofecha text, movimientohora text, caja text, capturo text,
     b1000 text, b500 text, b200 text, b100 text, b50 text, b20 text, totalbilletes numeric,
     m100 text, m20 text, m10 text, m5 text, m2 text, m1 text,
     m50c text, m20c text, m10c text, m5c text, centavos text, totalmonedas numeric,
     totalefectivo numeric, totalcredito numeric, totalcheques numeric, totaltarjeta numeric,
     dolares text, dolarestipocambio numeric, totaldolares numeric, movimientototal numeric,
     observaciones text, impreso boolean, finalizado boolean, revisado boolean,
     revisadox text, revisadofyh text, cancelado boolean, canceladox text, canceladofyh text,
     _row_hash text, _synced_at timestamptz, _shipped_at timestamptz)`,
  `GRANT USAGE ON SCHEMA caja_general_ods TO app_runtime`,
  `GRANT SELECT ON caja_general_ods.arqueo_movimientos TO app_runtime`,
];
/**
 * `[CGP-D.1.6]` Las tablas del ODS de Kepler sobre las que se arman `analytics.bank_movement_legs`
 * (`kdm1`, `kdb1`) y `analytics.v_kepler_conceptos` (`kdco`). Tampoco las crea una migración del repo:
 * las pone la ingesta. Llegan vacías, con la forma del snapshot de prod, y van ANTES de las migraciones
 * por la misma razón que `ODS_DE_CONTROL`.
 */
const ODS_DE_KEPLER = ['kepler_ods.kdm1', 'kepler_ods.kdb1', 'kepler_ods.kdco'];
/**
 * ⭐⭐ `[CGP-D.1.6]` **La zona horaria de prod** (`ops/k3s/52-pg-prod.deployment.yaml`: `timezone=America/Mexico_City`).
 *
 * El contenedor del CI nace en UTC, y ésa era la causa de 16 de las 20 rojas: la jornada del corte se
 * mide con `(?::date) AT TIME ZONE 'America/Mexico_City'` (`enJornadaLibro`), y Postgres convierte esa
 * fecha con la zona DE LA SESIÓN. En UTC la jornada empieza seis horas antes, los movimientos caen en
 * el día siguiente y el corte suma cero.
 * — *Medido el 2026-12-29 con el mismo código y dos bases iguales: 20 rojas en UTC, 4 en hora de México.*
 *
 * ⚠️ Va como ajuste de la BASE y no del cliente porque así está en prod: ninguna conexión la fija.
 */
const ZONA_DE_PROD = 'America/Mexico_City';
/** `[CGP-D.1.6]` El orden de schemas de `app_runtime` en prod (`20260603140000`): `users` es `identity.users`. */
const SEARCH_PATH_DE_PROD = 'identity, catalog, field_ops, scoring, commercial, logistics, public';
const MAX_REMEDIOS = 200;
/** Los GRANT de prod a `app_runtime` sobre tablas que llegan vacías del snapshot y una prueba escribe. */
/** `[RE.53]` `[PQ.148]` Schemas creados por el remedio cuyo `USAGE` tiene `app_runtime` en prod (ver abajo). */
// `[CAH.2.2]` `hr`: medido el 2026-12-16, `has_schema_privilege('app_runtime','hr','USAGE')` = true.
const USO_DE_SCHEMA_DE_PROD = ['commercial', 'hr'];
const GRANTS_DE_PROD = {
  // `[LE.6.28]` La prueba de la firma del vale siembra vales como `app_runtime` (y los deshace).
  'finance.expense_proofs': 'SELECT, INSERT',
  'identity.role_permissions': 'SELECT, INSERT, UPDATE, DELETE',
  'identity.user_permissions': 'SELECT, INSERT, UPDATE, DELETE',
  'identity.user_roles': 'SELECT, INSERT, UPDATE, DELETE',
  'identity.users': 'SELECT, INSERT, UPDATE, DELETE',
  'identity.position_responsibilities': 'SELECT, INSERT, UPDATE, DELETE',
  'identity.user_responsibilities': 'SELECT, INSERT, UPDATE, DELETE',
};
/**
 * `[LE.4.9]` Columnas que prod tiene y el snapshot (`esquema-bd-prod-columnas.csv`, 2026-10-06) no:
 * se agregan al molde apenas se crea, con el tipo medido en prod el 2026-10-27. Sin esto la
 * migración de la firma por puesto no puede ni crear su trigger (`UPDATE OF position_code`).
 */
const COLUMNAS_POSTERIORES_AL_SNAPSHOT = {
  'identity.users': [['position_code', 'varchar(50)'], ['kind', `varchar(20) NOT NULL DEFAULT 'interno'`]],
  // `[LE.6.28]` La hora de la firma (`[CGA-A.62]`, 28/10), medida en prod el 2026-11-10.
  'finance.expense_proofs': [['aprobado_at', 'timestamptz']],
};

/**
 * `[CGP-D.1.2]` Migraciones que, ADEMÁS de cambiar la estructura del corte, corrigen FILAS DE PROD
 * medidas a mano, y abortan a propósito si esas filas no están. En esta base vacía las filas nunca
 * están: la migración corre entera (columnas, candados, guardia) y al llegar a su plan de datos
 * aborta. Como knex aplica el lote en UNA transacción, ese aborto deshacía TODO el núcleo y el job
 * quedaba rojo con `finance.cash_ledger_cuts does not exist` en cada suite (desde e059ad6be,
 * 2026-10-23, cuando entró `[CGS.52]`).
 *
 * ⛔ Esto NO es saltar: la migración CORRE, su SQL de estructura se aplica y queda registrada. Sólo
 * se acepta el aborto EXACTO que dice «no hay ninguna de las filas de prod que se midieron»
 * (cero, no «otro número»): el aborto llega por un `throw` de JS después de un SELECT que salió
 * bien, así que la transacción no queda envenenada y nada del plan de datos llegó a escribirse.
 * Cualquier otro aborto (una cifra distinta, otro conteo, un error de SQL) sigue deteniendo todo.
 * Lo que no se midió se DECLARA: queda en `_caja_test_base` como `datos_de_prod_no_medidos`.
 */
const CORRIGEN_FILAS_DE_PROD = {
  '20261023095246_cgs52_recalcular_cortes_con_el_conteo_fisico_y_el_libro_atado.js':
    /^\[CGS\.52\] hay 0 cortes del \d{4}-\d{2}-\d{2} al \d{4}-\d{2}-\d{2}, se midieron \d+ -- migracion abortada, sin tocar ninguna fila\.$/,
};

// ── utilidades ──────────────────────────────────────────────────────────────────────────────
function argumentos(argv) {
  const o = { url: '' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--url') o.url = argv[++i];
    else { console.error(`Argumento desconocido: ${argv[i]}`); process.exit(2); }
  }
  return o;
}

/** Quita comentarios JS y SQL: una tabla mencionada en un comentario no es una dependencia. */
function sinComentarios(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
    .replace(/--[^\n]*/g, ' ');
}

/**
 * ¿La migración CREA o ALTERA una pieza del núcleo? Leerla no cuenta: una vista que hace
 * `FROM finance.cash_ledger` es de otro módulo, y traerla arrastra su historia entera (así se
 * metía `20260925120000`, que redefine `analytics.erp_collections`).
 */
function tocaNucleo(codigo) {
  return NUCLEO.some((t) => [
    `(CREATE|ALTER)\\s+(TABLE|VIEW|OR\\s+REPLACE\\s+VIEW|MATERIALIZED\\s+VIEW)\\s+(IF\\s+(NOT\\s+)?EXISTS\\s+)?finance\\.${t}\\b`,
    `CREATE\\s+(UNIQUE\\s+)?INDEX[^;(]*\\bON\\s+finance\\.${t}\\b`,
    `CREATE\\s+(CONSTRAINT\\s+)?TRIGGER[^;]*?\\bON\\s+finance\\.${t}\\b`,
    `COMMENT\\s+ON\\s+(TABLE|COLUMN|VIEW)\\s+finance\\.${t}\\b`,
    `(hasColumn|hasTable)\\(\\s*['"]${t}['"]`,
    `withSchema\\(\\s*['"]finance['"]\\s*\\)\\.(alterTable|createTable|table)\\(\\s*['"]${t}['"]`,
  ].some((p) => new RegExp(p, 'i').test(codigo)));
}

/** El snapshot de columnas de prod, agrupado por `schema.tabla`. */
function cargarSnapshot() {
  if (!fs.existsSync(CSV)) throw new Error(`No existe ${CSV}: sin el snapshot no se pueden crear las tablas ajenas.`);
  const lineas = fs.readFileSync(CSV, 'utf8').split(/\r?\n/).filter(Boolean);
  const cab = lineas.shift().split(',');
  const i = (k) => cab.indexOf(k);
  const tablas = new Map();
  for (const l of lineas) {
    const c = l.split(',');   // el snapshot no trae comas dentro de los campos que se usan acá
    const clave = `${c[i('schema')]}.${c[i('table')]}`;
    if (!tablas.has(clave)) tablas.set(clave, []);
    tablas.get(clave).push({
      orden: Number(c[i('ordinal')]), columna: c[i('column')], tipo: c[i('data_type')],
      udt: c[i('udt')], largo: c[i('maxlen')],
    });
  }
  return tablas;
}

function tipoSql(col) {
  if (col.tipo === 'ARRAY') return `${col.udt.replace(/^_/, '')}[]`;
  if (col.tipo === 'USER-DEFINED') return col.udt === 'vector' ? 'text' : col.udt;   // pgvector no hace falta acá
  if (col.tipo === 'character varying' && col.largo) return `varchar(${col.largo})`;
  if (col.tipo === 'character' && col.largo) return `char(${col.largo})`;
  return col.tipo;
}

/** La migración más vieja que crea la función `schema.nombre`. */
function creadorDeFuncion(nombreCalificado, archivos) {
  const [schema, nombre] = nombreCalificado.includes('.') ? nombreCalificado.split('.') : ['public', nombreCalificado];
  const rx = new RegExp(`FUNCTION\\s+(${schema}\\.)?${nombre}\\s*\\(`, 'i');
  return archivos.find((f) => rx.test(fs.readFileSync(path.join(DIR, f), 'utf8'))) || null;
}

/**
 * La migración más vieja que crea la tabla o vista `schema.nombre`.
 * ⚠️ Hay migraciones que guardan el nombre en una constante (`const VISTA = 'analytics.x'` y
 * después `CREATE OR REPLACE VIEW ${VISTA}`): buscar sólo el nombre literal no las encuentra.
 * `[CGP-L.6]` Y otras guardan sólo el nombre (`const TABLA = 'caos_deposito_grano'`) y escriben
 * `CREATE TABLE finance.${TABLA}`: con eso tampoco se encontraba la tabla de granos de CAOS.
 */
function creadorDeRelacion(schema, nombre, archivos) {
  const crea = '(CREATE\\s+(OR\\s+REPLACE\\s+)?(MATERIALIZED\\s+)?(TABLE|VIEW)\\s+(IF\\s+NOT\\s+EXISTS\\s+)?)';
  const literal = new RegExp(`${crea}${schema}\\.${nombre}\\b`, 'i');
  const constante = new RegExp(`const\\s+([A-Za-z_]\\w*)\\s*=\\s*['"]${schema}\\.${nombre}['"]`, 'g');
  const corta = new RegExp(`const\\s+([A-Za-z_]\\w*)\\s*=\\s*['"]${nombre}['"]`, 'g');
  return archivos.find((f) => {
    const src = sinComentarios(fs.readFileSync(path.join(DIR, f), 'utf8'));
    if (literal.test(src)) return true;
    const nombres = [...src.matchAll(constante)].map((m) => m[1]);
    if (nombres.some((c) => new RegExp(`${crea}\\$\\{${c}\\}`, 'i').test(src))) return true;
    const cortos = [...src.matchAll(corta)].map((m) => m[1]);
    return cortos.some((c) => new RegExp(`${crea}${schema}\\.\\$\\{${c}\\}`, 'i').test(src));
  }) || null;
}

// ── principal ───────────────────────────────────────────────────────────────────────────────
async function main() {
  const o = argumentos(process.argv.slice(2));
  const destino = classify(o.url);
  if (destino.kind !== 'local') {
    console.error(`⛔ RECHAZADO: "${destino.host}" no es un Postgres local (${destino.kind}). Esta base se arma desde cero y sólo en local.`);
    process.exit(2);
  }

  const knex = require('knex')({ client: 'pg', connection: { connectionString: o.url }, pool: { min: 0, max: 2 } });
  try {
    const previas = await knex.raw(`SELECT to_regclass('public.knex_migrations') AS t`);
    if (previas.rows[0].t) {
      const n = await knex('knex_migrations').count('* as n').first();
      if (Number(n.n) > 0) {
        console.error(`⛔ La base ya tiene ${n.n} migraciones aplicadas: esto arma una base DESDE CERO. Usá una base vacía.`);
        process.exit(2);
      }
    }

    const todos = fs.readdirSync(DIR).filter((f) => f.endsWith('.js')).sort();
    const nucleo = todos.filter((f) => tocaNucleo(sinComentarios(fs.readFileSync(path.join(DIR, f), 'utf8'))));
    // ⭐ El schema `finance` lo crea en prod una migración vieja (la de Maat), y ahí viven sus
    // permisos: el `GRANT USAGE` a `app_runtime`. Sin ella el rol de prod no puede escribir ni una
    // fila, aunque tenga los GRANT de cada tabla (CG.158). Se trae la migración REAL que creó el
    // schema, no un permiso escrito a mano. Lo encontró la suite, no la lectura del código.
    const creadorDeSchema = todos.find((f) =>
      /CREATE\s+SCHEMA\s+(IF\s+NOT\s+EXISTS\s+)?finance\b/i.test(sinComentarios(fs.readFileSync(path.join(DIR, f), 'utf8'))));
    if (!creadorDeSchema) throw new Error('ninguna migración crea el schema finance: no se puede reproducir su permiso.');
    const conjunto = new Set([ORIGEN, creadorDeSchema, ...nucleo]);
    for (const obj of LEE_EL_SERVICIO) {
      const [s, n] = obj.split('.');
      const creador = creadorDeRelacion(s, n, todos);
      if (!creador) throw new Error(`ninguna migración crea ${obj}, que lee el servicio del corte.`);
      conjunto.add(creador);
    }
    for (const f of REGLAS_SOBRE_LO_QUE_LEE) {
      if (!todos.includes(f)) throw new Error(`la migración de reglas ${f} no existe en ${DIR}.`);
      conjunto.add(f);
    }
    for (const f of CAJA_DE_AHORRO) {
      if (!todos.includes(f)) throw new Error(`la migración de caja de ahorro ${f} no existe en ${DIR}.`);
      conjunto.add(f);
    }
    const snapshot = cargarSnapshot();

    // `[CGP-L.6]` `dev_ro`, el rol de sólo lectura, también: varias migraciones le dan GRANT (la de los
    // granos de CAOS, entre ellas) y sin el rol la migración se cae. Acá basta con que exista: sin login.
    await knex.raw(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
          CREATE ROLE app_runtime WITH LOGIN PASSWORD 'app_runtime';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
          CREATE ROLE dev_ro NOLOGIN;
        END IF;
      END $$`);
    await knex.raw(`CREATE TABLE IF NOT EXISTS public._caja_test_base (
      id serial PRIMARY KEY, tipo text NOT NULL, nombre text NOT NULL, detalle text,
      at timestamptz NOT NULL DEFAULT now())`);
    const anotar = (tipo, nombre, detalle) =>
      knex('public._caja_test_base').insert({ tipo, nombre, detalle: detalle || null });

    console.log(`[caja-test-base] ${destino.db} @ ${destino.host}`);
    console.log(`   núcleo del corte: ${nucleo.length} migraciones + la de origen del tenant`);

    // `[CAH.2.2]` La nómina de ContPAQi, antes de migrar (ver `ODS_DE_NOMINA`).
    for (const sql of ODS_DE_NOMINA) await knex.raw(sql);
    for (const t of ['contpaqi_nom.add_nomina', 'contpaqi_nom.add_nomina_detalle', 'contpaqi_nom.nom_nom10001', 'contpaqi_ods.v_nomina_empleado']) {
      await anotar('molde_del_sincronizador', t, 'sólo las columnas que leen las vistas, con el tipo medido en prod el 2026-12-16');
    }

    // `[CGP-D.1.4]` El ODS de Control, antes de migrar (ver `ODS_DE_CONTROL`): sobre él se define
    // `analytics.v_caja_control_movimientos`, y sin la tabla su migración no puede crear la vista.
    for (const sql of ODS_DE_CONTROL) await knex.raw(sql);
    await anotar('molde_del_sincronizador', 'caja_general_ods.arqueo_movimientos',
      'las 53 columnas de prod con su tipo medido el 2026-12-30; las denominaciones y los dólares son TEXTO, como en Control');

    // `[CGP-D.1.6]` Lo que prod fija en el servidor y en el rol, acá en ESTA base (no en el clúster, que
    // puede ser compartido). Rige para las conexiones nuevas: las de las suites.
    await knex.raw(`DO $$ BEGIN
      EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), '${ZONA_DE_PROD}');
      EXECUTE format('ALTER ROLE app_runtime IN DATABASE %I SET search_path TO ${SEARCH_PATH_DE_PROD}', current_database());
    END $$`);
    await anotar('ajuste_de_prod', 'timezone', ZONA_DE_PROD);
    await anotar('ajuste_de_prod', 'app_runtime.search_path', SEARCH_PATH_DE_PROD);

    // `[CGP-D.1.6]` El ODS de Kepler, antes de migrar (ver `ODS_DE_KEPLER`).
    await knex.raw(`CREATE SCHEMA IF NOT EXISTS kepler_ods`);
    for (const t of ODS_DE_KEPLER) {
      const cols = snapshot.get(t);
      if (!cols) throw new Error(`${t} no está en el snapshot de prod (ver ODS_DE_KEPLER).`);
      await knex.raw(`CREATE TABLE ${t} (${cols.sort((a, b) => a.orden - b.orden).map((c) => `"${c.columna}" ${tipoSql(c)}`).join(', ')})`);
      await anotar('molde_del_sincronizador', t, 'vacía, con las columnas del snapshot de prod');
    }

    const moldes = [];
    const traidas = [];
    const sinFilasDeProd = [];   // `[CGP-D.1.2]` se rehace en cada intento: el lote anterior se deshizo entero
    for (let intento = 0; ; intento++) {
      if (intento > MAX_REMEDIOS) throw new Error(`más de ${MAX_REMEDIOS} remedios: algo se repite, revisar.`);
      sinFilasDeProd.length = 0;
      const lista = [...conjunto].sort();
      const fuente = {
        getMigrations: async () => lista,
        getMigrationName: (m) => m,
        getMigration: async (m) => {
          const mod = require(path.join(DIR, m));
          const vacio = CORRIGEN_FILAS_DE_PROD[m];
          if (!vacio) return mod;
          return {
            ...mod,
            up: async (k) => {
              try {
                await mod.up(k);
              } catch (e) {
                const msg = String((e && e.message) || e);
                if (!vacio.test(msg)) throw e;
                sinFilasDeProd.push(`${m}: ${msg}`);
              }
            },
          };
        },
      };
      try {
        await knex.migrate.latest({ migrationSource: fuente, tableName: 'knex_migrations', schemaName: 'public' });
        break;
      } catch (e) {
        const msg = String(e.message || e);
        const mig = (msg.match(/migration file "([^"]+)"/) || [])[1] || '(desconocida)';

        const fn = msg.match(/function ([\w.]+)\(/);
        if (fn) {
          const creador = creadorDeFuncion(fn[1], todos);
          if (!creador || conjunto.has(creador)) {
            throw new Error(`${mig} pide la función ${fn[1]} y no hay migración que la cree fuera del conjunto.\n   ${msg.split('\n').pop()}`);
          }
          conjunto.add(creador); traidas.push(creador);
          await anotar('migracion_traida', creador, `crea ${fn[1]}, que pide ${mig}`);
          continue;
        }

        const sch = msg.match(/schema "([\w]+)" does not exist/);
        if (sch) {
          await knex.raw(`CREATE SCHEMA IF NOT EXISTS ${sch[1]}`);
          await anotar('schema', sch[1], `lo pidió ${mig}`);
          continue;
        }

        const rel = msg.match(/relation "([\w.]+)" does not exist/);
        if (rel) {
          let [schema, nombre] = rel[1].includes('.') ? rel[1].split('.') : [null, rel[1]];
          if (!schema) {
            const candidatos = [...snapshot.keys()].filter((k) => k.endsWith(`.${nombre}`));
            if (candidatos.length !== 1) throw new Error(`${mig} pide "${nombre}" sin schema y el snapshot tiene ${candidatos.length} candidatos.`);
            [schema, nombre] = candidatos[0].split('.');
          }
          const cols = snapshot.get(`${schema}.${nombre}`);
          if (cols) {
            const defs = cols.sort((a, b) => a.orden - b.orden).map((c) => `"${c.columna}" ${tipoSql(c)}`).join(', ');
            await knex.raw(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
            await knex.raw(`CREATE TABLE ${schema}.${nombre} (${defs})`);
            moldes.push(`${schema}.${nombre}`);
            await anotar('tabla_vacia', `${schema}.${nombre}`, `desde el snapshot de prod; la pidió ${mig}`);
            for (const [col, tipo] of COLUMNAS_POSTERIORES_AL_SNAPSHOT[`${schema}.${nombre}`] || []) {
              if (cols.some((c) => c.columna === col)) continue;   // el snapshot ya la trae: manda el snapshot
              await knex.raw(`ALTER TABLE ${schema}.${nombre} ADD COLUMN ${col} ${tipo}`);
              await anotar('columna_posterior_al_snapshot', `${schema}.${nombre}.${col}`, `${tipo} (medido en prod)`);
            }
            continue;
          }
          const creador = creadorDeRelacion(schema, nombre, todos);
          if (creador && !conjunto.has(creador)) {
            conjunto.add(creador); traidas.push(creador);
            await anotar('migracion_traida', creador, `crea ${schema}.${nombre}, que pide ${mig}`);
            continue;
          }
          throw new Error(`${mig} pide ${schema}.${nombre}: no está en el snapshot ni hay migración que la cree.`);
        }

        throw new Error(`se detiene en ${mig}:\n   ${msg.split('\n').filter((l) => !/^\s+at /.test(l)).slice(-6).join('\n   ')}`);
      }
    }

    const aplicadas = await knex('knex_migrations').count('* as n').first();
    console.log(`\n══ LISTO: ${aplicadas.n} migraciones aplicadas, ninguna saltada.`);
    if (traidas.length) console.log(`   traídas por dependencia (${traidas.length}): ${traidas.join(', ')}`);
    for (const s of sinFilasDeProd) {
      const [mig, ...resto] = s.split(': ');
      await anotar('datos_de_prod_no_medidos', mig, resto.join(': '));
    }
    if (sinFilasDeProd.length) {
      console.log(`   ⚠️ NO MEDIDO — corrección de filas de prod sin sus filas (${sinFilasDeProd.length}; la estructura SÍ se aplicó):`);
      for (const s of sinFilasDeProd) console.log(`      · ${s}`);
    }
    for (const t of SOLO_LEE_EL_SERVICIO) {
      if ((await knex.raw('SELECT to_regclass(?) IS NOT NULL AS t', [t])).rows[0].t) continue;
      const cols = snapshot.get(t);
      if (!cols) throw new Error(`el servicio lee ${t} y no está en el snapshot de prod.`);
      const [schema] = t.split('.');
      const defs = cols.sort((a, b) => a.orden - b.orden).map((c) => `"${c.columna}" ${tipoSql(c)}`).join(', ');
      await knex.raw(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
      await knex.raw(`CREATE TABLE ${t} (${defs})`);
      await knex.raw(`GRANT USAGE ON SCHEMA ${schema} TO app_runtime`);
      await knex.raw(`GRANT SELECT ON ${t} TO app_runtime`);
      moldes.push(t);
      await anotar('tabla_vacia', t, 'desde el snapshot de prod; la lee el servicio (sin migración que la pida)');
      // `[LE.6.28]` Lo que prod agregó después del snapshot, igual que en los moldes que pide una migración.
      for (const [col, tipo] of COLUMNAS_POSTERIORES_AL_SNAPSHOT[t] || []) {
        if (cols.some((c) => c.columna === col)) continue;   // el snapshot ya la trae: manda el snapshot
        await knex.raw(`ALTER TABLE ${t} ADD COLUMN ${col} ${tipo}`);
        await anotar('columna_posterior_al_snapshot', `${t}.${col}`, `${tipo} (medido en prod)`);
      }
    }
    if (moldes.length) console.log(`   tablas ajenas vacías desde el snapshot (${moldes.length}): ${moldes.join(', ')}`);
    // `[LE.4.8]` Una tabla del snapshot nace sin GRANT. Las que una prueba escribe COMO `app_runtime`
    // llevan los de prod (medidos el 2026-10-27: SELECT, INSERT, UPDATE y DELETE en las cuatro de
    // permisos): sin eso la alerta de permisos sólo se probaría como superusuario, que salta la RLS.
    for (const t of Object.keys(GRANTS_DE_PROD).filter((x) => moldes.includes(x))) {
      await knex.raw(`GRANT USAGE ON SCHEMA ${t.split('.')[0]} TO app_runtime`);
      await knex.raw(`GRANT ${GRANTS_DE_PROD[t]} ON ${t} TO app_runtime`);
      await anotar('grant_de_prod', t, `app_runtime: ${GRANTS_DE_PROD[t]}`);
    }
    // `[RE.53]` `[PQ.148]` Schemas que aquí crea el remedio y en prod tienen `USAGE` para `app_runtime`
    // (medido 2026-11-24: `has_schema_privilege('app_runtime','commercial','USAGE')` = true). Sin esto
    // `app_runtime` no llega ni a leer `commercial.supplier_item_aliases`, aunque la migración de la tabla
    // le dé sus GRANT. La migración que crea `commercial` en prod no se trae: arrastra una FK a
    // `public.stores` que la base vacía no puede cumplir.
    for (const s of USO_DE_SCHEMA_DE_PROD) {
      if (!(await knex.raw('SELECT to_regnamespace(?) IS NOT NULL AS s', [s])).rows[0].s) continue;
      await knex.raw(`GRANT USAGE ON SCHEMA ${s} TO app_runtime`);
      await anotar('grant_de_prod', s, 'app_runtime: USAGE del schema (medido en prod)');
    }
    // `[CGP-D.1.6]` Las empresas viven en `identity` y `public.tenants` es la vista de compatibilidad: lo
    // mismo que hace `20260603140000` en prod, sólo para esta tabla. Esa migración no se trae entera
    // porque también mueve `users` y `role_permissions`, que acá ya llegan a `identity` desde el snapshot.
    await knex.raw(`CREATE SCHEMA IF NOT EXISTS identity`);
    await knex.raw(`ALTER TABLE public.tenants SET SCHEMA identity`);
    await knex.raw(`CREATE VIEW public.tenants AS SELECT * FROM identity.tenants`);
    await knex.raw(`GRANT USAGE ON SCHEMA identity TO app_runtime`);
    await knex.raw(`GRANT SELECT, INSERT, UPDATE, DELETE ON identity.tenants, public.tenants TO app_runtime`);
    await anotar('grant_de_prod', 'identity.tenants', 'app_runtime: SELECT, INSERT, UPDATE, DELETE (20260603140000)');
    console.log('   ⛔ Esta base NO es prod: valida estructura y reglas del corte, no datos.');
  } finally {
    await knex.destroy();
  }
}

main().catch((e) => {
  console.error(`\n⛔ ${e.message}`);
  process.exit(1);
});
