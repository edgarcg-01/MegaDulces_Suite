import type { Knex } from 'knex';
import { Permission } from '@megadulces/contracts/authz/permissions';
import {
  CAJA_CONFIRMAR_UMBRAL_DIAS,
  diaCorto,
  parseHHMM,
  resumenEjercicioPendiente,
  type BusinessCalendar,
  type MeDesgloseItem,
  type MeFlujo,
  type MeVeredicto,
  warehouseName,
} from '@megadulces/contracts';
import { SQL_ANTICIPOS_MAS_DE_90 } from './anticipos-sin-factura.sql';
import { SQL_TEMPORADAS_EN_VENTANA, TEMPORADAS_VENTANA_DIAS } from './temporadas-por-confirmar.sql';
import { branchKeySql, cajaColaDelLibroSql, ejercicioNoEsDePruebaSql, obligacionNoEsDePruebaSql } from '@megadulces/platform-core';

/**
 * `[SN.7]` — El registro de BANDEJAS de trabajo pendiente que alimenta `GET /users/me/work`.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────
 * La landing mostraba a qué proyectos podés ENTRAR. No decía qué te toca HACER. Este registro es
 * la lista de colas de trabajo que la suite ya construyó (y que ya tienen su pantalla), con su
 * conteo de pendientes al momento y la ruta que las resuelve.
 *
 * ── ⚠️ `[SN.15]` Corrección de una medición vencida ─────────────────────────────────────────
 * Acá decía —y la landing publicaba— que las tres tablas de asignación nominal estaban en CERO
 * filas (medición del 2026-09-10). **Era falso.** Medido de nuevo el 2026-09-11 contra prod:
 * `finance.recon_tasks` 15 abiertas · `commercial.supervisor_tasks` 2 · `inventory_count_
 * assignments` 18 · `trade.daily_assignments` 119 → **151 tareas vivas sobre 38 de 118 personas**.
 * La frase «Nadie te asignó trabajo hoy» mentía para un tercio del padrón.
 *
 * Lo asignado se mudó a `me-tasks.ts`, que es donde vive la tercera pregunta. Este archivo se
 * queda con las otras dos, y **la regla que las separa** (`work/task.contract.ts`) es:
 *
 *   > El PERMISO decide si podés ABRIRLO; la RESPONSABILIDAD decide si es TUYO; la TAREA dice que
 *   > alguien te lo asignó. **Una cola sin `assigned_to` no es una tarea: es una bandeja.**
 *
 * Por eso `conteos-asignados` YA NO ESTÁ ACÁ: su fila trae `assigned_by`, o sea que alguien te la
 * repartió — es una tarea. Lo que queda es:
 *   · `'mio'`     — trabajo propio que esta persona EMPEZÓ (nadie se lo asignó): su borrador.
 *   · `'bandeja'` — cola COMPARTIDA que abre su permiso. Nadie la repartió.
 *
 * ── Reglas duras ────────────────────────────────────────────────────────────────────────────
 *  1. `anyOf` DEBE ser el permiso que gatea `ruta`. Si no, el número lleva a un rebote — el mismo
 *     defecto que `landing-guards.spec.ts` encontró en tres destinos. Lo verifica el **bloque 4 de
 *     `database/tests/test-newdb-me-context.js`** contra `app.routes.ts`.
 *     ⚠️ Acá decía "y `me-work.spec.ts`": ese archivo NO EXISTE, y `libs/trade` no tiene runner de
 *     pruebas (sólo `lint`), así que crearlo habría sido una prueba huérfana más — la Fase VP contó
 *     21. Los candados de este registro viven todos en el smoke, que sí corre en `run-all-tests.js`.
 *  2. Un conteo es información: sólo se cuenta la bandeja cuyo permiso tiene la persona.
 *  3. Lo que no se pudo contar se DECLARA (`no_medido` con motivo), nunca baja a 0 — un cero
 *     dibujado se lee igual que "estás al día" (ADR-056).
 *  4. Una bandeja en 0 NO se pinta. La pantalla no tiene cajas vacías.
 *  5. `responsabilidad` es la MISMA clave que `identity.responsibilities` (catálogo de `[OR.1b]`).
 *     Eran dos vocabularios para las mismas ocho colas (`cuadre` acá, `almacen.cuadre` allá) sin
 *     mapeo en código; sin esta columna, el día que `[OR.3]` enrute no va a poder cruzar.
 *
 * Conexión: `KNEX_CONNECTION` bypassa RLS (igual que `ReportsService`/`CommercialMapService`), así
 * que el aislamiento es por filtro `tenant_id` EXPLÍCITO en cada conteo. No usar TenantKnexService.
 */

export type AlcancePendiente = 'mio' | 'bandeja';

/**
 * Las claves de `identity.responsibilities` (`[OR.1b]`). Las 8 primeras corresponden 1:1 con las
 * bandejas y lo verifica el candado; las dos de conciliación las agrega `[SN.17]` y pertenecen a
 * ciclos, no a bandejas — por eso el candado de biyección las excluye explícitamente.
 */
export type ResponsabilidadKey =
  | 'finanzas.hallazgos'
  | 'finanzas.acciones'
  | 'almacen.cuadre'
  | 'compras.reabasto'
  | 'almacen.conteo'
  | 'tienda.caducidades'
  | 'logistica.flota'
  | 'comercial.thot'
  | 'finanzas.caja'
  | 'finanzas.conciliacion_ingresos'
  | 'finanzas.conciliacion_egresos'
  | 'sistemas.salud_datos'
  | 'finanzas.cartera'
  | 'compras.entradas'
  | 'servicio.atender'
  /** `[PVI.17]` Las dos puertas donde una propuesta de presupuesto se vuelve un hecho. */
  | 'finanzas.presupuesto'
  /**
   * `[PGP.3]` Las dos puertas del pago a proveedor: **prepararlo** (Tesorería) y **autorizar el
   * día** (Dirección). Son dos pasos distintos de la misma responsabilidad, igual que
   * `finanzas.presupuesto`, y van en dos bandejas porque el conteo de uno esconde al del otro.
   */
  | 'finanzas.pagos'
  /** `[AB.32]` Lo que pidieron las sucursales desde Autoabasto, por aprobar (mig `20261026084306`). */
  | 'compras.requisiciones_sucursal'
  /** `[PGP.124]` Anticipos de mercancía con más de 90 días y sin factura contra qué aplicarse. */
  | 'compras.anticipos'
  /** `[PQ.132]` Temporadas en venta (o a 45 días) con las fechas propuestas (mig `20261120111847`). */
  | 'compras.temporadas';

/**
 * `[SN.15]` Lo que cada conteo necesita saber de quién pregunta.
 *
 * `sucursales` viene de `ScopeService` (dimensión `warehouse`, ADR-050) y son **códigos**
 * (`'00'..'06'`, `'MD-30'`), que es lo que guarda la ficha — las tablas guardan el uuid del
 * almacén, así que el filtro pasa por `commercial.warehouses`.
 *
 * ⛔ `null` significa **"no acotar"**, y cubre dos casos que NO se deben confundir con "nada":
 * alcance `all`, y una ficha sin sucursal (`resolvable: false`). Medido en prod: el **74%** de
 * quienes ven la bandeja de reabasto no tienen `warehouse_code`. Si a esa gente se le acotara a
 * `[]`, vería **0** y leería "estoy al día" — el default disfrazado que ADR-056 prohíbe. Un array
 * vacío nunca llega acá: se convierte en `null` y la fila se rotula "de toda la red".
 */
export interface MedirCtx {
  tenantId: string;
  userId: string;
  sucursales: string[] | null;
}

/**
 * `[SN.12]` Lo que una bandeja reporta. El `total` solo no alcanza para ordenar: el orden por
 * volumen pone 1,865 descuadres arriba y 5 alertas de flota abajo, cuando un vehículo sin señal
 * probablemente urge más. `mas_viejo_at` es el segundo dato —cuándo entró el pendiente más
 * antiguo— y es lo que convierte una lista en una prioridad. `null` = no se pudo medir; se
 * DECLARA, no se asume "reciente" (ADR-056).
 */
export interface MedidaCola {
  total: number;
  mas_viejo_at: string | null;
  /** `[SN.29]` Entradas contra salidas, de la misma pasada. */
  flujo: MeFlujo;
}

/**
 * `[SN.29]` Lo que una bandeja necesita declarar para que su flujo se pueda medir en UNA consulta.
 *
 * El registro pasa de entregar una consulta YA filtrada al estado abierto, a entregar la consulta
 * BASE más el predicado del estado. Es lo que permite contar, en la misma pasada, las que están
 * abiertas y las que ya salieron — sin una segunda consulta por bandeja (serían 6 más por request,
 * y `workFor` cuenta en serie).
 */
export interface EjesCola {
  /** Columna de estado (`'status'`, `'estado'`, o `'f.status'` cuando hay JOIN). */
  estadoCol: string;
  /**
   * Valor que significa «abierto» (`'nuevo'`, `'pending_approval'`, `'open'`, `'draft'`).
   *
   * `[SN.32]` **`null` = abierto es «`estadoCol` está vacía»**, no «el estado es NULL». Es el
   * segundo patrón real de la casa: `analytics.db_health_alerts` no tiene columna de estado
   * abierto/cerrado —su `status` es `warn|critical`, o sea la GRAVEDAD— y lo que marca la salida
   * es `resolved_at IS NULL`. Ahí `estadoCol` y `cierre` son la MISMA columna, y eso es correcto.
   *
   * ⛔ Se generaliza el helper en vez de escribirle una medición a mano a esa bandeja: los cinco
   * contadores tienen que significar lo mismo en todas las colas. Cada `medir` propio es una
   * oportunidad de que `entradas_7d` cuente una cosa acá y otra allá, sin que nadie lo note.
   */
  estadoAbierto: string | null;
  /** Columna de entrada. La misma que ordenaba antes (`'created_at'`, `'f.created_at'`). */
  fecha: string;
  /**
   * Columna que marca la SALIDA del estado abierto.
   *
   * ⛔ `null` = esta fuente no puede contestar cuántas salieron, y entonces `cerradas_30d` viaja
   * `null` — **nunca 0**, que es la afirmación contraria («nadie cerró ninguna»). Hoy ninguna de
   * las seis está en ese caso, pero la rama existe porque `logistics.fleet_alerts` sí carece de
   * `updated_at` y estuvo a un `??  0` de mentir.
   *
   * ⚠️ Se declara por bandeja porque la columna precisa NO es siempre `updated_at`, y dos de las
   * candidatas obvias están MUERTAS (medido en prod, 30 días): `commercial_actions.approved_at`
   * devuelve 0 con 376 filas cerradas, y `fleet_alerts.acknowledged_at` devuelve 0 con 10,339.
   * Elegir «la que suena bien» habría declarado congeladas dos colas sanas.
   */
  cierre: string | null;
  /**
   * `[SN.36]` Predicado SQL extra que se exige **sólo del lado ABIERTO**, nunca del cerrado.
   *
   * ── Por qué no alcanza con filtrar la consulta base ──────────────────────────────────────
   * `finance.findings` es una bandeja que un detector **reconfirma cada día**: si un cliente deja
   * de tener saldo vencido, su hallazgo **no se cierra** — simplemente deja de refrescarse y
   * queda en `nuevo` para siempre. Medido en prod el 2026-09-22: de las **680** filas en `nuevo`
   * de `cxc_cliente_vencido`, **40 no las vio el detector hoy** (la más rezagada del 25-ago). Son
   * casos que ya no existen y que inflarían la cola un 6%.
   *
   * ⛔ Poner ese filtro en la consulta BASE rompería `cerradas_30d`: un hallazgo que alguien
   * triageó deja de refrescarse por definición, así que el filtro lo excluiría y la cola saldría
   * **`congelada` siempre**, incluso trabajándola a diario. Sería exactamente la mentira que
   * `[SN.29]` fue a matar, con el signo invertido.
   *
   * ⛔ Y tampoco se filtra por «`last_seen` de los últimos N días»: el día que el detector no
   * corra, **todas** quedan rezagadas y la cola publica **0** — el cero disfrazado de ADR-056.
   * El predicado correcto ancla en la ÚLTIMA PASADA del propio detector (`max(last_seen)`): si no
   * corrió, el número se queda quieto en vez de desaparecer.
   *
   * `undefined` = sin predicado extra, que es el caso de las nueve bandejas anteriores.
   */
  abiertaExtra?: { sql: string; args: readonly (string | number)[] };
}

export interface BandejaDef {
  id: string;
  label: string;
  detalle: string;
  ruta: string;
  icono: string;
  alcance: AlcancePendiente;
  /** La misma cola en el catálogo de `[OR.1b]`. Un solo vocabulario para las dos mitades. */
  responsabilidad: ResponsabilidadKey;
  /**
   * `true` si la tabla tiene columna de sucursal y el conteo SE ACOTA cuando la ficha lo permite.
   * La pantalla lo usa para rotular honestamente: acotado, o "de toda la red".
   * Medido en la mig `20260911140000`: sólo 3 de las 8 colas tienen eje, y de esas, 2 ya filtran
   * por persona — así que la única que gana algo real acá es el reabasto.
   */
  acotablePorSucursal: boolean;
  /** Cualquiera de estas claves abre la bandeja. Debe coincidir con el guard de `ruta`. */
  anyOf: readonly Permission[];
  /**
   * `[SN.18]` Si está presente, la bandeja **NO se cuenta ni se muestra**, y el texto dice por qué.
   *
   * Se apaga acá en vez de borrar la entrada a propósito: una bandeja retirada sigue teniendo su
   * ruta, su permiso y su responsabilidad, y el día que la fuente sea confiable se prende quitando
   * una línea. Borrarla perdería el mapeo y el motivo — y el motivo es lo que evita que alguien la
   * vuelva a agregar dentro de tres meses sin saber por qué se había quitado.
   *
   * ⛔ Retirar la bandeja **no le quita el acceso a nadie**: la pantalla sigue abierta por su
   * puerta en el espacio que la aloja.
   */
  retirada?: string;
  /**
   * `[SN.29]` **Cuántos días puede esperar el más viejo antes de contar como atrasado.**
   *
   * Es POLÍTICA, no medición, y por eso cada valor lleva su motivo pegado abajo. Se cambia en una
   * línea y no hay que tocar nada más — igual que el umbral de un feed en `CRON_JOBS`.
   *
   * ⛔ **Obligatorio en toda bandeja viva.** Sin umbral, `veredictoDe` no puede emitir `atrasada`
   * y la cola se pinta `al_dia` para siempre: el `cfg ? classify : 'ok'` que la Fase VP encontró
   * dando verde incondicional a las matvistas del sell-out. El bloque 4g del smoke lo vigila, con
   * su prueba negativa.
   *
   * `[MS.3.8]` `null` SÓLO si la bandeja declara `plazoHabil` (su plazo no es de días sino de minutos
   * hábiles y vive en la configuración del tenant). El bloque 4g exige una de las dos cosas: nunca ninguna.
   */
  umbral_dias: number | null;
  /**
   * `[MS.3.8]` **Plazo en MINUTOS HÁBILES leído de la configuración del tenant.** Es la forma de la cola de
   * tickets sin asignar: su plazo es de una hora, no de días (`diasDesde` trunca a días y jamás vería la
   * diferencia entre 5 min y 23 h), y tiene que ajustarse sin desplegar. Devuelve el plazo Y el calendario
   * con el que se mide la espera: una hora de las 19:30 a las 20:30 no cuenta, nadie estaba trabajando.
   *
   * ⛔ Si no se puede leer la configuración, **lanza**: `workFor` lo declara en `no_medido`. Inventar un
   * plazo por defecto aquí sería el `cfg ? classify : 'ok'` al revés — un veredicto sin sustento.
   */
  plazoHabil?: (knex: Knex, tenantId: string) => Promise<{ minutos: number; calendario: BusinessCalendar }>;
  medir: (knex: Knex, ctx: MedirCtx) => Promise<MedidaCola>;
  /**
   * `[SN.33]` **Opcional: nombrar las filas que forman el total.**
   *
   * Sólo se declara donde el QUÉ importa más que el CUÁNTO y el total es chico por naturaleza.
   * ⛔ No se agrega «porque se puede»: desglosar una cola de miles mudaría su pantalla a la
   * portada, y la regla de `[SN.7]` es que acá va el número y el enlace.
   *
   * Recibe `tope` y devuelve a lo sumo esas filas. **Cuántas quedaron fuera NO se calcula acá**:
   * lo hace `workFor` restando contra el `total` que `medir` ya midió, que es el único número que
   * puede decirlo exacto. Recortar sin declararlo haría que «eso es todo» y «eso es lo que cabe»
   * se lean igual.
   */
  desglosar?: (knex: Knex, ctx: MedirCtx, tope: number) => Promise<MeDesgloseItem[]>;
}

/**
 * `[SN.33]` Cuántas filas del desglose se pintan antes de resumir con «+N más».
 *
 * 8 no es un número redondo: la cola de salud llegó a **7** abiertas el día que se midió y su
 * régimen de 30 días fueron 764 entradas con 759 salidas, o sea que vive entre 0 y una decena.
 * Un tope de 8 muestra el caso normal entero y sólo recorta cuando de verdad hay una cascada —
 * que es justo cuando el detalle importa menos que el hecho de que se cayó todo.
 */
export const TOPE_DESGLOSE = 10;

/*
 * `[SN.39]` **Por qué 10 y ya no 8.** El 8 salía de la cola de salud, que vive entre 0 y una
 * decena — sigue siendo cierto y 10 la cubre mejor. Lo que obligó a moverlo es otra medición: el
 * desglose de entradas es **una fila por sucursal y hay NUEVE**, así que con tope 8 se caía una —
 * y al ordenar por lo que falta, la que se caía era `08`, **la que mejor va (78%)**. Un desglose
 * que existe para que cada auxiliar vea SU porcentaje y le esconde una sucursal entera no cumple
 * su único trabajo. Dos renglones más no le cuestan nada a las otras dos bandejas.
 */

/**
 * `[SN.39]` **Cuántos días atrás se le pide comprobante a una entrada de mercancía.**
 *
 * 90 días. El histórico completo son **12,634 entradas desde agosto-2024 con 2.33% de cobertura**:
 * arrastrarlo entero pondría doce mil renglones en la portada de cinco personas, por papeles que
 * ya no existen. Noventa días es lo que todavía se puede ir a buscar al archivero — y es la misma
 * ventana con la que se midió el 78% de `08` y el 37.5% de `01`, o sea la que ya usan.
 *
 * ⚠️ Vive ACÁ ARRIBA y no junto a su bandeja: el `detalle` la interpola en un template literal, y
 * el array `BANDEJAS` se construye al cargar el módulo. Declarada después, sería un `const` en
 * zona muerta temporal y el import entero reventaría con `ReferenceError`.
 */
const ENTRADAS_VENTANA_DIAS = 90;

/**
 * `[CC.10]` El recorte de la bandeja de abonos sin ligar. Mismo motivo que arriba para vivir
 * acá: el `detalle` los interpola y `BANDEJAS` se arma al cargar el módulo.
 *
 * **45 días y $10,000.** Medido en prod el 2026-09-24: sin recorte son **5,244 abonos por
 * $118,935,974.22** —el backlog completo, que no es trabajo de hoy—; con él, **1,838 por
 * $63,971,506.77**, que es el flujo del mes y sí se puede drenar. Bajar el monto o ampliar la
 * ventana convierte la bandeja en un número que nadie mira, que es cómo murió `[SN.18]`.
 */
const COBRANZA_VENTANA_DIAS = 45;
const COBRANZA_MIN_MONTO = 10000;

/**
 * Cuenta y fecha la cola en UNA sola pasada (`count(*)` + `min(<fecha>)`). Dos consultas por
 * bandeja duplicarían el trabajo de las ocho sin comprar nada: el filtro es el mismo.
 * `columnaFecha` se declara por bandeja porque en una cola con JOIN importa cuál de las dos
 * fechas es la que le habla a la persona.
 */
async function medirCola(knex: Knex, q: Knex.QueryBuilder, ejes: EjesCola): Promise<MedidaCola> {
  const { estadoCol, estadoAbierto, fecha, cierre, abiertaExtra } = ejes;
  /*
   * `[SN.29]` Los cinco contadores salen de UNA pasada con `FILTER`. Medido contra prod: la
   * consulta combinada cuesta 157-285 ms **incluyendo los ~154 ms de latencia a Railway**, o sea
   * lo mismo que la de dos contadores que reemplaza. La alternativa —una segunda consulta por
   * bandeja— habría sumado seis viajes en serie a la primera pantalla que todos abren.
   */
  /*
   * `[SN.32]` El predicado de «abierta» se arma una vez y se reusa en los cuatro contadores que
   * lo necesitan. Con `estadoAbierto: null` la pregunta deja de ser «¿el estado es tal?» y pasa a
   * ser «¿la columna de cierre está vacía?» — ver `EjesCola.estadoAbierto`.
   */
  const BASE_AB = estadoAbierto === null ? '?? is null' : '?? = ?';
  const CERRADA = estadoAbierto === null ? '?? is not null' : '?? <> ?';
  // La comparación va inline (y no contra un `porNulo` precalculado) porque es la que hace que
  // TypeScript estreche `estadoAbierto` a `string` en la rama que sí lo usa como binding.
  const baseAb: string[] = estadoAbierto === null ? [estadoCol] : [estadoCol, estadoAbierto];

  /*
   * `[SN.36]` El predicado extra se AÑADE al lado abierto y **no toca `CERRADA`**. Ver
   * `EjesCola.abiertaExtra`: lo que distingue «ya no aplica» de «alguien lo cerró» es
   * precisamente que el primero sigue en el estado abierto — si el mismo filtro pesara de los dos
   * lados, `cerradas_30d` daría 0 siempre y la cola se declararía congelada trabajándose a diario.
   */
  const ABIERTA = abiertaExtra ? `(${BASE_AB}) and (${abiertaExtra.sql})` : BASE_AB;
  const argsAb: (string | number)[] = abiertaExtra
    ? [...baseAb, ...abiertaExtra.args]
    : baseAb;

  const row = await q
    .clearSelect()
    .select(
      knex.raw(`count(*) filter (where ${ABIERTA}) as n`, argsAb),
      knex.raw(`min(??) filter (where ${ABIERTA}) as viejo`, [fecha, ...argsAb]),
      knex.raw(
        `count(*) filter (where ${ABIERTA} and ?? > now() - interval '7 days') as e7`,
        [...argsAb, fecha],
      ),
      knex.raw(`count(*) filter (where ?? > now() - interval '30 days') as e30`, [fecha]),
      cierre
        ? knex.raw(
            `count(*) filter (where ${CERRADA} and ?? > now() - interval '30 days') as c30`,
            // ⛔ `baseAb`, NO `argsAb`: `CERRADA` no lleva el predicado extra, así que tampoco
            // puede llevar sus bindings — con `argsAb` sobrarían y knex tiraría «Expected N».
            [...baseAb, cierre],
          )
        : // ⛔ `null`, NO `0`: la fuente no puede contestarlo. Son afirmaciones opuestas.
          knex.raw('null::int as c30'),
    )
    .first<{
      n: string | number;
      viejo: Date | string | null;
      e7: string | number | null;
      e30: string | number | null;
      c30: string | number | null;
    }>();

  const viejo = row?.viejo ?? null;
  /** `null` se preserva; sólo se convierte a número lo que de verdad vino. */
  const num = (v: string | number | null | undefined): number | null =>
    v === null || v === undefined ? null : Number(v);

  return {
    total: Number(row?.n ?? 0),
    mas_viejo_at: viejo ? new Date(viejo).toISOString() : null,
    flujo: { entradas_7d: num(row?.e7), entradas_30d: num(row?.e30), cerradas_30d: num(row?.c30) },
  };
}

export const BANDEJAS: readonly BandejaDef[] = [
  // ── Trabajo propio: lo empezó esta persona, nadie se lo asignó ─────────────────────────────
  {
    id: 'caducidades-mias',
    label: 'Revisiones de caducidad a tu nombre',
    detalle: 'hojas de revisión que iniciaste y no has enviado',
    ruta: '/tienda/caducidades',
    icono: 'pi pi-clock',
    alcance: 'mio',
    responsabilidad: 'tienda.caducidades',
    // La tabla tiene `warehouse_id`, pero ya filtra por `responsible_user_id`: acotar por sucursal
    // no quitaría ni una fila y sí sugeriría una precisión que no aporta.
    acotablePorSucursal: false,
    // Es TU borrador y lo empezaste vos: una hoja de revisión abierta más de dos días ya perdió
    // el momento de la visita que la originó.
    umbral_dias: 2,
    anyOf: [Permission.COMMERCIAL_EXPIRY_VER, Permission.COMMERCIAL_EXPIRY_CAPTURAR],
    medir: (knex, { tenantId, userId }) =>
      medirCola(
        knex,
        knex('commercial.expiry_reviews').where({
          tenant_id: tenantId,
          responsible_user_id: userId,
        }),
        { estadoCol: 'status', estadoAbierto: 'draft', fecha: 'created_at', cierre: 'submitted_at' },
      ),
  },

  // ── Colas compartidas ──────────────────────────────────────────────────────────────────────
  {
    id: 'cuadre',
    label: 'Descuadres por revisar',
    detalle: 'caja, inventario y cruce · sin clasificar todavía',
    // `[SM.9]` La pantalla se mudó a Finanzas. La CLAVE de responsabilidad se queda
    // como `almacen.cuadre` a propósito: está persistida en `identity.responsibilities`
    // y repartida a roles reales en prod (migs 20260911140000/220000, 20260918120000).
    // Renombrarla es una migración de datos, no un cambio de ruta — y el prefijo no es
    // la ubicación de la pantalla sino el nombre con el que ya se reparte el trabajo.
    ruta: '/finanzas/cuadre',
    icono: 'pi pi-exclamation-triangle',
    alcance: 'bandeja',
    responsabilidad: 'almacen.cuadre',
    acotablePorSucursal: false, // medido: la tabla NO tiene ninguna columna de ruteo
    // El cuadre de caja e inventario es semanal: un descuadre que cruza la semana ya no se puede
    // contrastar contra el turno que lo produjo.
    umbral_dias: 7,
    anyOf: [Permission.RECONCILIATION_VER],
    /*
     * ⚠️ **Esta cola sale `congelada` en prod, y no es un error de la regla.** Medido el
     * 2026-09-14: 2,409 abiertas de **2,409 filas totales** — ni una sola ha salido de `nuevo`
     * desde el 8-jul. `updated_at` es la única columna de cierre que la tabla tiene (no hay
     * `resolved_at`) y da 0 en 30 días. El veredicto lo va a decir en pantalla en vez de
     * publicar «2,409 pendientes» como si alguien los estuviera trabajando.
     */
    medir: (knex, { tenantId }) =>
      medirCola(knex, knex('reconciliation.discrepancies').where({ tenant_id: tenantId }), {
        estadoCol: 'status',
        estadoAbierto: 'nuevo',
        fecha: 'created_at',
        cierre: 'updated_at',
      }),
  },
  {
    id: 'finanzas-hallazgos',
    label: 'Hallazgos de finanzas sin triage',
    detalle: 'detectados por Maat · nadie los ha confirmado ni descartado',
    ruta: '/finanzas/hallazgos',
    icono: 'pi pi-flag',
    alcance: 'bandeja',
    responsabilidad: 'finanzas.hallazgos',
    acotablePorSucursal: false,
    /*
     * `[SN.18]` RETIRADA por decisión de Edgar (2026-09-12): *"por el momento quitemos hallazgos
     * como fuente principal, ya que falla mucho y no es confiable"*. Lo medido lo respalda:
     *
     *  · **82,377 en `nuevo`**, con el más viejo del **7-jul-2026** — 67 días sin que nadie
     *    confirme ni descarte. Una cola que nadie trabaja no es trabajo pendiente, es ruido.
     *  · Dominaba el titular: **82,377 de 82,569 = el 99.8%** de lo que la pantalla reportaba como
     *    pendiente para un auxiliar de finanzas. Las demás bandejas eran invisibles al lado.
     *  · La fuente tiene un defecto medido: **281 filas con el `periodo` corrupto** (`"Wed Sep"`,
     *    por `String(fecha).slice(0,7)` sobre un `Date` en `maat-detector.service.ts`), y esos
     *    hallazgos ni siquiera llegan a generar tarea de conciliación.
     *
     * ⛔ **Nadie pierde acceso**: la pantalla sigue abierta por su puerta en «Auditoría, Prevención
     * y Control». Lo que se retira es el CONTEO de la landing, no el módulo.
     *
     * Para volver a prenderla: borrar esta línea. Antes, arreglar el detector y triagear la cola.
     */
    retirada:
      'La fuente no es confiable todavía: 82,377 sin triage desde julio y 281 periodos corruptos.',
    umbral_dias: 7,
    anyOf: [Permission.FINANCE_AI_CHAT],
    medir: (knex, { tenantId }) =>
      medirCola(knex, knex('finance.findings').where({ tenant_id: tenantId }), {
        estadoCol: 'status',
        estadoAbierto: 'nuevo',
        fecha: 'created_at',
        cierre: 'updated_at',
      }),
  },
  {
    id: 'maat-acciones',
    label: 'Acciones de finanzas por aprobar',
    detalle: 'propuestas de Maat esperando una decisión humana',
    ruta: '/finanzas/pagos-control',
    icono: 'pi pi-check-square',
    alcance: 'bandeja',
    responsabilidad: 'finanzas.acciones',
    acotablePorSucursal: false,
    // Una propuesta de pago que espera tres días ya no sirve para decidir: el vencimiento, el
    // saldo y el tipo de cambio con los que se calculó se movieron.
    umbral_dias: 3,
    anyOf: [Permission.FINANCE_AI_CHAT],
    /*
     * ⚠️ También sale `congelada`, y también es cierto. Medido: 192 abiertas de 198 filas; las
     * únicas 6 que salieron se decidieron **todas el 6-ago** (3 ejecutadas, 3 rechazadas) y no ha
     * habido una más en 39 días. ⛔ `decided_at` existe y sería la columna semánticamente exacta,
     * pero da **0 en 30 días** igual que `updated_at`: acá las dos coinciden porque no hay nada
     * que contar. Se usa `updated_at`, que es la que no depende de que el flujo escriba bien.
     */
    medir: (knex, { tenantId }) =>
      medirCola(knex, knex('finance.proposed_actions').where({ tenant_id: tenantId }), {
        estadoCol: 'estado',
        estadoAbierto: 'pending_approval',
        fecha: 'created_at',
        cierre: 'updated_at',
      }),
  },
  {
    id: 'thot-acciones',
    label: 'Acciones comerciales por aprobar',
    detalle: 'propuestas de Thot esperando curación',
    ruta: '/comercial/thot-curation',
    icono: 'pi pi-check-square',
    alcance: 'bandeja',
    responsabilidad: 'comercial.thot',
    acotablePorSucursal: false,
    // La acción comercial se propone contra la semana de venta que la disparó: pasada esa
    // ventana, curarla es archivar, no decidir.
    umbral_dias: 7,
    anyOf: [Permission.COMMERCIAL_THOT_GESTIONAR],
    /*
     * ⛔ **`approved_at` está MUERTA y habría declarado congelada una cola sana.** Medido en prod:
     * 376 filas salieron de `pending_approval` en 30 días y `approved_at > now()-30d` devuelve
     * **0** — nunca se escribe (o sólo en la rama de aprobación, que no es por donde salen). Es
     * el caso exacto por el que la columna de cierre se declara por bandeja y se verifica contra
     * el dato, en vez de elegir «la que suena bien».
     */
    medir: (knex, { tenantId }) =>
      medirCola(knex, knex('commercial.commercial_actions').where({ tenant_id: tenantId }), {
        estadoCol: 'status',
        estadoAbierto: 'pending_approval',
        fecha: 'created_at',
        cierre: 'updated_at',
      }),
  },
  {
    id: 'compras-hallazgos',
    label: 'Hallazgos de reabastecimiento',
    detalle: 'agotados y bajo reorden detectados en el barrido nocturno',
    ruta: '/compras/hallazgos',
    icono: 'pi pi-flag',
    alcance: 'bandeja',
    responsabilidad: 'compras.reabasto',
    /*
     * La ÚNICA cola que gana algo real con el acotado: 21,940 abiertos repartidos en 9 almacenes
     * (`00` 5,621 · `MD-30` 2,813 · `01` 2,709 · `06` 2,429 · `03` 2,249 …). Para quien tiene
     * sucursal en su ficha, el número pasa de "toda la red" a lo suyo.
     */
    acotablePorSucursal: true,
    // El barrido es nocturno: un agotado que sobrevive dos barridos es venta perdida, no cola.
    umbral_dias: 2,
    anyOf: [Permission.COMPRAS_HALLAZGOS_VER],
    medir: (knex, { tenantId, sucursales }) => {
      const q = knex('commercial.replenishment_findings as f').where({ 'f.tenant_id': tenantId });
      if (sucursales) {
        /*
         * La tabla guarda el uuid del almacén y la ficha guarda el código: el puente es
         * `warehouses`. ⚠️ Pero NO se une por `w.code`, sino por la LLAVE CANÓNICA (`[RE.23]`):
         * las 7 sucursales Kepler guardan `'00'..'06'` en `code`, y las de Morelia guardan
         * `'MD-30'`/`'MD-32'` con el código de 2 dígitos en `wincaja_source_branch`. Medido en
         * prod: la ficha de esas 2 personas dice `'30'`/`'32'`, así que `whereIn('w.code', …)`
         * les habría devuelto **0** teniendo 2,813 y 1,944 hallazgos — el cero disfrazado exacto
         * que esta fase existe para no dibujar.
         */
        q.join('commercial.warehouses as w', function () {
          this.on('w.id', '=', 'f.warehouse_id').andOn('w.tenant_id', '=', 'f.tenant_id');
        }).whereRaw(
          `(${branchKeySql('w')}) IN (${sucursales.map(() => '?').join(', ')})`,
          sucursales,
        );
      }
      return medirCola(knex, q, {
        estadoCol: 'f.status',
        estadoAbierto: 'open',
        fecha: 'f.created_at',
        cierre: 'f.resolved_at',
      });
    },
  },
  {
    id: 'flota-alertas',
    label: 'Alertas de flota abiertas',
    detalle: 'sin señal o exceso de velocidad · sin acuse',
    ruta: '/logistica/rastreo',
    icono: 'pi pi-bell',
    alcance: 'bandeja',
    responsabilidad: 'logistica.flota',
    acotablePorSucursal: false,
    // Sin señal o exceso de velocidad son hechos del día de operación: al día siguiente ya no hay
    // a quién preguntarle qué pasó.
    umbral_dias: 1,
    anyOf: [Permission.LOGISTICS_FLEET_VER],
    /*
     * ⛔ Esta tabla **no tiene `updated_at`** — fue la que obligó a que `cierre` pudiera ser
     * `null` y a que `cerradas_30d` viaje `null` en vez de `0`. Sí tiene `resolved_at`, y es la
     * correcta: 7,202 resueltas en 30 días. ⚠️ `acknowledged_at` da **0** con 10,339 filas
     * cerradas: nadie acusa recibo, las cierra el propio scanner. La cola se drena, pero por
     * máquina — el veredicto mide la cola, no el esfuerzo humano, y no debe afirmar lo segundo.
     */
    medir: (knex, { tenantId }) =>
      medirCola(knex, knex('logistics.fleet_alerts').where({ tenant_id: tenantId }), {
        estadoCol: 'status',
        estadoAbierto: 'open',
        fecha: 'created_at',
        cierre: 'resolved_at',
      }),
  },
  {
    id: 'caja-por-confirmar',
    label: 'Movimientos de caja por confirmar',
    detalle: 'lo que Kepler registró en la caja desde el primer corte del libro y todavía no se aplicó',
    ruta: '/finanzas/caja-general',
    icono: 'pi pi-wallet',
    alcance: 'bandeja',
    responsabilidad: 'finanzas.caja',
    acotablePorSucursal: false,
    /*
     * `[CG.21]` **3 días.** Medido sobre 673 movimientos que llevan la fecha del hecho en el
     * texto: la captura va **4.7 días** detrás del dinero en promedio, sólo el **11 %** entra el
     * mismo día y el peor caso fueron **34**. El umbral se pone POR DEBAJO del promedio actual a
     * propósito — la bandeja existe para bajarlo, así que calibrarlo en 5 sería declarar sano
     * justo el rezago que esta fase vino a eliminar.
     * `[CGA-A.49]` El número vive en `contracts`: la bandeja pinta la antigüedad con el mismo.
     */
    umbral_dias: CAJA_CONFIRMAR_UMBRAL_DIAS,
    anyOf: [Permission.FINANCE_CAJA_VER],
    /*
     * ⛔ **No usa `medirCola`, y no es capricho.** La fuente es una VISTA que por construcción sólo
     * tiene lo pendiente: no hay columna de estado que filtrar ni fecha de cierre que mirar. Las
     * salidas se cuentan del otro lado, en el libro.
     *
     * ⚠️⚠️ **El guard de tenant es el corazón de este bloque.** `medir` recibe el knex crudo, y
     * `finance.v_caja_movimientos_pendientes` filtra por `current_tenant_id()`: si la sesión no
     * trae tenant, la vista devuelve **0 filas sin error** y la bandeja publicaría "al día" sobre
     * una cola llena. Es exactamente el default disfrazado de ADR-056, y acá saldría con cara de
     * buena noticia. Preguntarlo primero convierte ese cero mudo en un `no_medido` declarado —
     * `workFor` atrapa el throw y lo reporta como lo que es: no se pudo medir.
     */
    medir: async (knex) => {
      const g = await knex.raw('select current_tenant_id() as t');
      if (!g.rows?.[0]?.t) {
        throw new Error(
          'La bandeja de caja se mide con RLS y la sesión no trae tenant: contar acá devolvería 0 '
          + 'sin error, y un 0 falso se lee como "al día".',
        );
      }
      /*
       * Los cinco contadores en UNA pasada, igual que `medirCola`. `e7`/`e30` son la ENTRADA (qué
       * tanto documento nuevo fecha Kepler) y `c30` el DRENAJE (cuánto se confirmó): dos lados de
       * la misma cola, y sin el segundo no se puede distinguir una bandeja que crece de una que
       * simplemente es grande.
       *
       * ⭐ **La ventana de 45 días no es cosmética.** Medido en prod el 2026-09-22: sin ella esta
       * bandeja publica **12,160 pendientes con el más viejo en 2025-01-01**, porque
       * `finance.cash_ledger` está vacío y entonces "sin aplicar" es todo lo que Kepler registró
       * desde que hay ODS. El número es cierto y la lectura es falsa: diría que la persona lleva
       * veinte meses de atraso sobre un libro que no existía. Lo anterior a la ventana es una
       * decisión de migración histórica, no trabajo del día, y se declara en la pantalla
       * (`fuera_de_ventana`), no acá.
       *
       * ⛔⛔ `[CGA-A.49]` **Y LOS 45 DÍAS QUEDARON VIEJOS CUANDO EL LIBRO ARRANCÓ.** Medido el
       * 2026-10-20: esta bandeja publicaba **1,782 pendientes por $16,182,680.78** —toda la era
       * Control, que el Access ya había saldado— contra **106** de la bandeja real. La
       * responsable veía diecisiete veces su trabajo. Ahora la cola es `cajaColaDelLibroSql`, la
       * MISMA del aviso horario y de la bandeja: desde el primer corte, hasta hoy, sin lo ya
       * capturado desde la caja fuerte. El rezago de la era Control lo publica la bandeja aparte.
       */
      // Una sola pasada sobre la cola (con `FILTER`), no cuatro subconsultas. Medido el 2026-10-20
      // contra prod: ~9 ms (la versión de 45 días tardaba ~29 ms), mismo resultado que cuatro pasadas.
      const r = await knex.raw(`
        select count(*)                                                    as n,
               min(v.fecha_valor)                                          as viejo,
               count(*) filter (where v.fecha_valor > now()::date - 7)     as e7,
               count(*) filter (where v.fecha_valor > now()::date - 30)    as e30,
               (select count(*) from finance.cash_ledger
                 where origen_tipo is not null and deleted_at is null and estado <> 'cancelado'
                   and created_at > now() - interval '30 days')            as c30
          from finance.v_caja_movimientos_pendientes v
         where ${cajaColaDelLibroSql('v')}`);
      const row = r.rows?.[0] ?? {};
      const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
      return {
        total: Number(row.n ?? 0),
        mas_viejo_at: row.viejo ? new Date(row.viejo).toISOString() : null,
        flujo: { entradas_7d: num(row.e7), entradas_30d: num(row.e30), cerradas_30d: num(row.c30) },
      };
    },
  },
  {
    /**
     * ⭐⭐ `[CGS.1]` — **Los arqueos que esperan la segunda llave.**
     *
     * Pedido de Edgar (2026-10-20): *«que todas las mañanas le llegue una notificación a María
     * Gutiérrez, a su puesto, que tiene que revisar el arqueo de caja general y autorizar»*.
     *
     * ⛔ **No es una notificación nueva: es la bandeja que faltaba.** El puesto `tesoreria` —el de
     * `maria_gutierrez`— ya es responsable **principal** de `finanzas.caja` en
     * `identity.position_responsibilities`. Lo que no existía es la cola de lo que le toca
     * autorizar, así que la responsabilidad estaba declarada y no apuntaba a nada.
     *
     * ── Lo que esto hace visible, medido en prod el 2026-10-20 ──────────────────────────────
     *
     * **7 cortes cerrados, CERO autorizados**, del 12 al 19-oct. `carmen_rodriguez` los abrió y
     * los cerró todos; nadie ejerció la segunda llave — con diferencias de hasta **−$208,594.59**
     * que, por eso mismo, nadie miró.
     *
     * ⭐ **Y no era desidia: el puesto no podía.** `tesoreria` tenía `FINANCE_CAJA_VER` y
     * `GESTIONAR`, y **`FINANCE_CAJA_AUTORIZAR` en `null`**. Autorizar sólo podían `direccion` (2
     * personas) y `superadmin` (8), ninguno supervisor de caja. *Una responsabilidad sin el
     * permiso que la ejerce es un reclamo, no un proceso.*
     *
     * ── ⛔ Por qué `closed_by <> userId` NO es un filtro cosmético ───────────────────────────
     *
     * `cut_doble_llave_chk` prohíbe en la BASE que quien cerró autorice. Si la bandeja contara
     * también los cortes que vos cerraste, te pediría todas las mañanas un trabajo que el servidor
     * te va a rechazar con 403 — y una bandeja que no se puede vaciar se deja de mirar. Acá el
     * `userId` no acota por dueño: acota por **lo que esta persona puede efectivamente resolver**.
     *
     * ⚠️ Efecto declarado: para `carmen_rodriguez`, que cerró los 7, esta bandeja sale en **0**.
     * No es que esté al día — es que no es suya. La distinción la hace el permiso: ella no tiene
     * `AUTORIZAR`, así que la bandeja ni se le ofrece.
     */
    id: 'caja-por-autorizar',
    label: 'Arqueos de caja por autorizar',
    detalle: 'cortes cerrados que esperan la segunda llave · no puedes autorizar los que abriste, cerraste o en los que capturaste',
    // `[CGS.26]` A Arqueos, que es donde se revisa y desde el 2026-10-21 donde se autoriza u observa.
    ruta: '/finanzas/caja-general/arqueos',
    icono: 'pi pi-verified',
    alcance: 'bandeja',
    responsabilidad: 'finanzas.caja',
    acotablePorSucursal: false,
    /**
     * **1 día**, y el umbral lo fijó Edgar, no yo: *«todas las mañanas»*. Un corte que se cerró
     * ayer se autoriza hoy; a las 24 h ya está atrasado.
     *
     * ⚠️ Es el umbral más duro de las nueve bandejas, y a propósito: las otras acumulan trabajo
     * que se puede repartir, ésta es una firma que tarda un minuto y es la única revisión que
     * tiene el efectivo. Medido: los 7 cortes llevan entre 1 y 8 días sin ella.
     */
    umbral_dias: 1,
    anyOf: [Permission.FINANCE_CAJA_AUTORIZAR],
    /**
     * ⚠️ No usa `medirCola`: sus ejes son un par estado/cierre y acá el «cierre» de la cola es
     * `authorized_at`, mientras `estado` sigue diciendo `cerrado`. Forzarlo pediría declarar que
     * `autorizado` es el estado abierto, que es justo al revés.
     *
     * ⛔ `tenant_id` va EXPLÍCITO. `finance.cash_ledger_cuts` tiene RLS y este `knex` es el crudo:
     * sin el filtro, una sesión sin tenant devolvería 0 filas **sin error** y la bandeja publicaría
     * «al día» sobre siete cortes sin firmar. Es el mismo cero mudo que `caja-por-confirmar`
     * documenta arriba, y acá saldría con cara de buena noticia.
     */
    medir: async (knex, { tenantId, userId }) => {
      /**
       * Los ejes de esta cola, declarados aunque no pase por `medirCola`. ⛔ No es ceremonia: el
       * candado de `test-newdb-me-context.js` los exige **porque una cola sin eje de cierre
       * calcula `cerradas_30d` por el `else` del helper sin que nadie lo haya decidido**. Acá se
       * deciden, y se USAN en la consulta de abajo — si fueran un comentario, la declaración
       * podría quedar vieja sin que nada lo note.
       */
      const ejes = {
        estadoCol: 'estado', estadoAbierto: 'cerrado',
        fecha: 'closed_at', cierre: 'authorized_at',
      } as const;
      const row = await knex('finance.cash_ledger_cuts')
        .where({ tenant_id: tenantId, [ejes.estadoCol]: ejes.estadoAbierto })
        .whereNull(ejes.cierre)
        // La doble llave: lo que cerró esta persona no lo puede autorizar ella.
        .whereRaw('(closed_by IS NULL OR closed_by <> ?)', [userId])
        .select(
          knex.raw('count(*) as n'),
          knex.raw('min(??) as viejo', [ejes.fecha]),
          knex.raw("count(*) filter (where ?? >= now() - interval '7 days') as e7", [ejes.fecha]),
          knex.raw("count(*) filter (where ?? >= now() - interval '30 days') as e30", [ejes.fecha]),
          knex.raw("count(*) filter (where ?? >= now() - interval '30 days') as c30", [ejes.cierre]),
        )
        .first<{ n: string; viejo: Date | null; e7: string; e30: string; c30: string }>();
      const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
      return {
        total: Number(row?.n ?? 0),
        mas_viejo_at: row?.viejo ? new Date(row.viejo).toISOString() : null,
        flujo: { entradas_7d: num(row?.e7), entradas_30d: num(row?.e30), cerradas_30d: num(row?.c30) },
      };
    },
  },
  {
    id: 'salud-datos',
    label: 'Fuentes de datos con falla',
    detalle: 'bases, réplicas y feeds que dejaron de actualizarse · sin resolver',
    ruta: '/admin/db-health',
    icono: 'pi pi-database',
    alcance: 'bandeja',
    responsabilidad: 'sistemas.salud_datos',
    acotablePorSucursal: false,
    /*
     * `[SN.32]` **1 día.** Medido en prod el 2026-09-22 sobre las **758 alertas resueltas** en los
     * últimos 30 días: la mediana de vida es **0.5 h** y el percentil 90 **11.8 h** — o sea que
     * una alerta viva más de un día ya está fuera del régimen normal, no es «todavía fresca».
     * El promedio (8.06 h) y el máximo (30 días) muestran de dónde sale la diferencia: casi todas
     * se resuelven solas en el siguiente ciclo del feed, y las pocas que no, se quedan meses.
     *
     * ⚠️ Con este umbral la bandeja **nace `atrasada`**, y eso es correcto: hoy hay 6 abiertas y
     * la más vieja lleva desde el 12-sep. Subirlo para que se vea al día sería el
     * `cfg ? classify : 'ok'` de la Fase VP con otro sombrero.
     */
    umbral_dias: 1,
    anyOf: [Permission.USUARIOS_GESTIONAR],
    /*
     * ⛔ **La pantalla ya existe** (`[DBH.1]`, `/admin/db-health`: frescura por fuente + bandeja +
     * motor). Acá no se recalcula nada: se lee la MISMA tabla que esa pantalla publica, para que
     * el número de la portada y el de la pantalla no puedan discrepar.
     *
     * ⛔ `status` es **`warn|critical`**, o sea la GRAVEDAD, no el estado: lo que abre y cierra es
     * `resolved_at`. Por eso `estadoCol` y `cierre` son la misma columna y `estadoAbierto` va
     * `null`. Tomar `status` como estado habría contado las críticas como «abiertas» y las de
     * aviso como «cerradas» — un número verosímil y falso.
     *
     * ⚠️ El filtro por `tenant_id` es EXPLÍCITO porque este knex bypassa RLS (ver la cabecera).
     * Desde `[DBH.4]` el barrido corre bajo un solo tenant —el de plataforma—, así que en la
     * práctica es una sola familia de filas; el filtro queda igual, que es lo que hace el resto
     * del registro.
     *
     * ⚠️ Lo que esta cola NO ve, y se dice: las fuentes en `unknown` (no configuradas o no
     * alcanzables desde este backend) **no abren alerta** por decisión del scanner. No son falla
     * comprobada; salen declaradas en la pantalla, no contadas acá.
     *
     * ⚠️ **Deuda heredada de `medirCola`, medida acá porque acá se nota:** `entradas_7d` cuenta
     * sólo las que entraron en 7 días **y siguen abiertas**, mientras `entradas_30d` cuenta todas
     * las que entraron. En una cola que drena en 0.5 h de mediana eso se lee raro —medido contra
     * prod: **4 en 7 días contra 762 en 30**—, cuando las entradas reales de 7 días fueron 188.
     * No se corrige acá: la asimetría es del helper compartido y moverla cambiaría el flujo de las
     * nueve bandejas, que es otro commit y otra medición.
     */
    medir: (knex, { tenantId }) =>
      medirCola(knex, knex('analytics.db_health_alerts').where({ tenant_id: tenantId }), {
        estadoCol: 'resolved_at',
        estadoAbierto: null,
        fecha: 'first_seen_at',
        cierre: 'resolved_at',
      }),
    /*
     * `[SN.33]` **Un renglón por fuente, porque acá el QUÉ es la información.**
     *
     * Pedido de Edgar (2026-09-22): *«tienes que desglosarlo»*. Un «7» le dice a Sistemas cuánto,
     * no qué — y no es lo mismo que fallen dos réplicas de Wincaja a que falle el reconciliador
     * del ODS, que es el que decide si la venta publicada está completa.
     *
     * ⛔ **El orden es gravedad y después antigüedad, NO antigüedad sola.** Medido el 22-sep: las
     * dos más viejas (10 d) son de Wincaja y las dos que nacieron hoy son `cdc_reconcile` y la
     * foto de inventario — ordenar sólo por fecha manda al fondo lo que se rompió hace una hora.
     *
     * ⛔ La gravedad **no se deriva acá**: sale de `status`, que es lo único que esa columna
     * significa (`warn|critical`). Un `CASE` propio sería una segunda opinión sobre un dato que la
     * fuente ya emitió — y cuando un CASE mezcla dos preguntas, la precedencia le miente a una
     * (ADR-057).
     *
     * ⚠️ Una consulta MÁS por request, y sólo para esta bandeja. Se paga porque su cola vive entre
     * 0 y una decena de filas y el índice `idx_db_health_alerts_tenant_open` la cubre; ninguna otra
     * bandeja declara `desglosar` justamente para que esto no se vuelva N consultas.
     */
    desglosar: async (knex, { tenantId }, tope) => {
      const filas = await knex('analytics.db_health_alerts')
        .where({ tenant_id: tenantId })
        .whereNull('resolved_at')
        .orderByRaw(`case when status = 'critical' then 0 else 1 end`)
        .orderBy('first_seen_at', 'asc')
        .limit(tope)
        .select('source_key', 'source_label', 'status', 'first_seen_at', 'note');

      const items: MeDesgloseItem[] = filas.map((f) => ({
        id: String(f.source_key),
        // La etiqueta de la fuente es la que se lee; la clave técnica queda de respaldo, no de
        // texto por defecto: «wincaja_feed» no le dice nada a nadie fuera de Sistemas.
        label: String(f.source_label || f.source_key),
        // ⛔ Sin `?? 'warn'`: si algún día la fuente deja de declarar gravedad, se dice, no se
        // inventa la más benigna.
        nivel: f.status === 'critical' || f.status === 'warn' ? f.status : null,
        desde: f.first_seen_at ? new Date(f.first_seen_at).toISOString() : null,
        nota: f.note ? String(f.note) : null,
      }));
      return items;
    },
  },

  // ── `[SN.36]` Crédito y Cobranza ───────────────────────────────────────────────────────────
  /*
   * Las dos bandejas leen `finance.findings` y **no la vista viva de cartera**, y eso es una
   * decisión medida, no una comodidad:
   *
   *   · El agregado sobre `analytics.customer_receivables` cuesta **1,336 ms** de `Execution
   *     Time` (7,542 páginas) sólo para los contadores — más que todo el presupuesto de la
   *     portada, que la casa fija en **menos de 1 segundo**. Es una vista sobre `kepler_ods.kdue`:
   *     no hay índice que la salve, se materializa entera cada vez.
   *   · Contar los hallazgos cuesta **28 ms**.
   *   · Y no son dos verdades distintas: el detector calcula los hallazgos **desde esa misma
   *     vista**, a las 08:30 MX. Lo que se lee acá es esa cuenta, ya pagada.
   *
   * ⚠️ **El corte de $2,000 viaja en la etiqueta.** El detector sólo emite hallazgo cuando el
   * vencido del cliente supera `MIN_VENCIDO`, así que esta cola dice **680** donde la vista viva
   * dice **980 clientes con algún documento vencido**. No es un error: son dos preguntas. Por eso
   * el `detalle` nombra el piso — un número sin su corte al lado es el que después nadie puede
   * cuadrar contra la pantalla.
   *
   * ⛔ **NO se enlaza a `/finanzas/hallazgos`**, aunque sea la tabla de origen: esa bandeja está
   * `retirada` por `[SN.18]` con 82 mil filas sin triage, y mandar a Crédito y Cobranza ahí sería
   * darle la aguja y el pajar. El destino es `/finanzas/cartera`, que es donde se ve el saldo del
   * cliente, su aging y su teléfono — o sea donde se cobra.
   */
  {
    id: 'cartera-vencida',
    label: 'Clientes con saldo vencido por cobrar',
    detalle: 'más de $2,000 vencidos · confirmados en la última corrida del detector',
    ruta: '/finanzas/cartera',
    icono: 'pi pi-credit-card',
    alcance: 'bandeja',
    responsabilidad: 'finanzas.cartera',
    acotablePorSucursal: false,
    /*
     * **7 días.** Una cuenta vencida que lleva una semana sin que nadie la toque dejó de ser
     * gestión de cobranza y pasó a ser riesgo de incobrable.
     *
     * ⚠️ La bandeja **nace `congelada`**, y es cierto: medido en prod el 2026-09-22, de los 680
     * hallazgos abiertos hay **0 triageados en 30 días** y 351 llevan más de un mes. Es lo que
     * pasa cuando una cola existe y nadie la tiene a cargo — que es justo lo que esta entrega
     * corrige. Subir el umbral para que se vea al día sería el `cfg ? classify : 'ok'` de la
     * Fase VP con otro sombrero.
     */
    umbral_dias: 7,
    anyOf: [Permission.FINANCE_RECEIVABLES_VER],
    /*
     * ⚠️ `mas_viejo_at` sale de `created_at`, que es **cuándo el detector vio esto por primera
     * vez**, no cuándo venció la factura. Son fechas distintas y la diferencia es grande: el
     * detector arrancó el 23-ago-2026, así que ningún hallazgo puede verse más viejo que eso
     * aunque el documento detrás venza desde 2025. La antigüedad REAL de la deuda viaja por
     * cliente en el desglose, que es donde se puede decir sin promediar dos cosas distintas.
     */
    medir: (knex, { tenantId }) =>
      medirCola(
        knex,
        knex('finance.findings').where({ tenant_id: tenantId, rule_key: 'cxc_cliente_vencido' }),
        {
          estadoCol: 'status',
          estadoAbierto: 'nuevo',
          fecha: 'created_at',
          // El triage de `/finanzas/hallazgos` escribe acá al confirmar o descartar.
          cierre: 'updated_at',
          abiertaExtra: ultimaPasadaDe(tenantId, 'cxc_cliente_vencido'),
        },
      ),
    desglosar: (knex, { tenantId }, tope) =>
      desglosarHallazgoCxc(knex, tenantId, 'cxc_cliente_vencido', tope),
  },
  {
    id: 'cartera-sobre-limite',
    label: 'Clientes que ya pasaron su línea de crédito',
    detalle: 'su saldo supera el límite de Kepler · revisar antes de venderles a crédito',
    ruta: '/finanzas/cartera',
    icono: 'pi pi-ban',
    alcance: 'bandeja',
    responsabilidad: 'finanzas.cartera',
    acotablePorSucursal: false,
    /*
     * **3 días**, más corto que el de vencido a propósito: acá el daño no es el saldo que ya
     * existe sino el pedido de mañana. Un cliente sobre su línea que sigue comprando agranda el
     * problema todos los días; uno vencido sólo envejece.
     */
    umbral_dias: 3,
    anyOf: [Permission.FINANCE_RECEIVABLES_VER],
    medir: (knex, { tenantId }) =>
      medirCola(
        knex,
        knex('finance.findings').where({ tenant_id: tenantId, rule_key: 'cxc_sobre_limite' }),
        {
          estadoCol: 'status',
          estadoAbierto: 'nuevo',
          fecha: 'created_at',
          cierre: 'updated_at',
          abiertaExtra: ultimaPasadaDe(tenantId, 'cxc_sobre_limite'),
        },
      ),
    /*
     * ⛔ **Esta NO se desglosa, y es una decisión.** La de vencido sí, porque ahí el desglose ES
     * el trabajo: ocho nombres con su monto son la lista de a quién llamar hoy. Acá la acción no
     * nace de una lista sino del mostrador —«¿le vendo a crédito a éste?»— y ese momento ocurre
     * en `/finanzas/cartera` con el cliente delante, no leyendo la portada. Un segundo desglose
     * sumaría ocho renglones a la landing sin cambiar ninguna decisión.
     */
  },

  /**
   * `[CC.10]` **El dinero que entró al banco y Kepler no registró.**
   *
   * La pestaña «Abonos sin cobro» de `/finanzas/cobranza` existía desde CC.6 y **sólo se veía si
   * alguien se acordaba de abrirla**: sin bandeja, sin aviso, sin nadie a cargo.
   *
   * ── ⛔ POR QUÉ CUENTA EN VIVO Y NO DESDE `finance.findings` ──────────────────────────────
   * Las dos bandejas de cartera de arriba cuentan hallazgos. Ésta **no**, y es a propósito:
   *
   *  · **Volumen medido:** son **5,244 abonos sin explicar por $118,935,974.22** en el
   *    histórico. La bandeja `/finanzas/hallazgos` ya fue **retirada** (`[SN.18]`) por acumular
   *    **82,377 filas en `nuevo` sin triage**. Volcar esto ahí sería reconstruir el cementerio.
   *  · ⭐ **Y la razón de fondo:** acá **el trabajo cierra el item solo**. Ligar el abono lo saca
   *    de la cuenta. Un hallazgo exigiría además un triage manual («confirmar / descartar») que
   *    **duplica** la acción real — y es justo el paso que en los 82 mil nadie dio nunca.
   *
   * ── El recorte, y lo que deja afuera ────────────────────────────────────────────────────
   * Últimos `${COBRANZA_VENTANA_DIAS}` días y **≥ $${COBRANZA_MIN_MONTO}**: es el flujo del mes,
   * no el backlog histórico. Medido en prod: **1,838 abonos por $63,971,506.77** dentro del
   * recorte, contra 5,244 sin él.
   *
   * ⚠️ **Sólo cuenta `recon_status = 'pending'`.** Los **`unmatched`** —donde el conciliador de
   * `[CB]` ya miró y no encontró— quedan fuera: son **136 abonos por $3,911,556.33** en la misma
   * ventana. No es que no sean trabajo; es que son OTRO trabajo (investigación, no ligado), y
   * `medirCola` mide un solo estado abierto. Queda declarado, no disfrazado.
   */
  {
    id: 'cobranza-abonos-sin-ligar',
    label: 'Depósitos de cobranza sin ligar a un cobro',
    detalle: `últimos ${COBRANZA_VENTANA_DIAS} días · el dinero entró al banco y Kepler no lo tiene aplicado`,
    ruta: '/finanzas/cobranza',
    icono: 'pi pi-link',
    alcance: 'bandeja',
    responsabilidad: 'finanzas.cartera',
    acotablePorSucursal: false,
    /*
     * **3 días.** Un depósito sin ligar no envejece solo: mientras no se aplique, el cliente
     * sigue apareciendo como deudor en la cartera y cobranza lo llama por algo que ya pagó.
     */
    umbral_dias: 3,
    anyOf: [Permission.FINANCE_COLLECTIONS_VER],
    medir: (knex, { tenantId }) =>
      medirCola(
        knex,
        knex('finance.bank_movements as m')
          .join('finance.movement_categories as c', 'c.id', 'm.category_id')
          .where('m.tenant_id', tenantId)
          .where('c.code', 'cobranza')
          .where('m.amount_in', '>', COBRANZA_MIN_MONTO)
          .whereNull('m.deleted_at')
          .whereRaw(`m.movement_date >= current_date - ${COBRANZA_VENTANA_DIAS}`),
        {
          estadoCol: 'm.recon_status',
          estadoAbierto: 'pending',
          fecha: 'm.movement_date',
          // `updated_at` lo mueve `writeReconMatch` al ligar: el cierre es la acción real.
          cierre: 'm.updated_at',
        },
      ),
    /*
     * ⛔ **No se desglosa.** El desglose sirve cuando la lista ES el trabajo (como en cartera
     * vencida: ocho nombres a quién llamar). Acá cada renglón es un depósito anónimo —el banco
     * no dice quién pagó— así que una lista de importes en la portada no decide nada: el trabajo
     * es abrir la pantalla, ver el candidato y ligarlo.
     */
  },

  // ── `[AB.32]` Compras: lo que pidieron las sucursales ──────────────────────────────────────
  /*
   * La sucursal manda lo que le falta desde Autoabasto («Enviar a Compras», `[AB.29]`) y le tiene
   * que LLEGAR a alguien. Medido el 2026-10-23 (FASE_AB §16.13): crear, aprobar o rechazar una
   * requisición no avisaba a nadie, y 590 traspasos aprobados llevaban una semana parados sin que
   * nadie lo viera. Decisión del PM (2026-10-26): le llega a la jefa de Compras, POR PERSONA — la
   * responsabilidad se reparte en `user_responsibilities` (mig `20261026084306`), no por puesto,
   * porque hay dos personas con el puesto y sólo una aprueba (738 de 739 traspasos en 30 días).
   */
  {
    id: 'requisiciones-de-sucursal',
    label: 'Requisiciones de sucursal por aprobar',
    detalle: 'una sucursal pidió lo que le falta desde Autoabasto · apruébala o recházala con motivo',
    ruta: '/compras/requisiciones',
    icono: 'pi pi-inbox',
    alcance: 'bandeja',
    responsabilidad: 'compras.requisiciones_sucursal',
    // La aprueba Compras para toda la red: no hay eje de sucursal que acotar para quien la recibe.
    acotablePorSucursal: false,
    /*
     * **1 día.** Política, no medición: la sucursal la manda porque YA le falta, y cada día que
     * espera es venta que no ocurre. La mediana de aprobación de un traspaso hoy es 46 h (§16.13):
     * nace `atrasada` si se trabaja al ritmo de hoy, y eso es lo que tiene que verse.
     */
    umbral_dias: 1,
    /*
     * `COMPRAS_REQUISICIONES_VER`: es el permiso que gatea `/compras/requisiciones` (regla dura 1 de
     * este registro). Aprobar o rechazar lo sigue gateando el servidor con `_AUTORIZAR`.
     */
    anyOf: [Permission.COMPRAS_REQUISICIONES_VER],
    medir: (knex, { tenantId }) =>
      medirCola(knex, knex('commercial.purchase_requisitions').where({ tenant_id: tenantId, requested_by_branch: true }), {
        estadoCol: 'estado',
        estadoAbierto: 'pending_approval',
        fecha: 'created_at',
        /*
         * ⚠️ `updated_at` como cierre, igual que otras colas: salir de `pending_approval` (aprobar o
         * rechazar) la mueve. Pasado eso también la mueven ordenar o recalcular, así que
         * `cerradas_30d` puede contar de más una requisición tocada dos veces — se acepta: el
         * veredicto se apoya en la antigüedad de la más vieja, que es exacta.
         */
        cierre: 'updated_at',
      }),
  },

  // ── `[SN.39]` Compras: el comprobante de las entradas ──────────────────────────────────────
  {
    id: 'entradas-sin-comprobante',
    label: 'Entradas de mercancía sin comprobante',
    detalle: `órdenes de entrada de los últimos ${ENTRADAS_VENTANA_DIAS} días · falta subir el documento`,
    ruta: '/compras/entradas',
    icono: 'pi pi-file-import',
    alcance: 'bandeja',
    responsabilidad: 'compras.entradas',
    acotablePorSucursal: true,
    /*
     * **7 días.** La entrada se comprueba con el papel que llegó con la mercancía; si pasó una
     * semana, el papel ya no está en el mostrador y aparece el reclamo al proveedor sin respaldo.
     *
     * ⚠️ Nace `atrasada` en casi toda la red, y es correcto: medido el 2026-09-22, siete de las
     * nueve sucursales tienen la entrada sin comprobante más vieja desde **junio**.
     */
    umbral_dias: 7,
    /*
     * ⚠️ `COMPRAS_ENTRADAS_GESTIONAR`, **no `_VER`**: la ruta la gatea con `permissionGuard(
     * GESTIONAR)`, no con el `anyPermissionGuard` de las pantallas de captura. Poner `_VER` acá
     * mandaría a `direccion` —que tiene `VER: true` y `GESTIONAR: false`— a un rebote.
     */
    anyOf: [Permission.COMPRAS_ENTRADAS_GESTIONAR],
    /*
     * ⛔ **La cola es «sin comprobante», no «todas las entradas».** El `LEFT JOIN … IS NULL` es lo
     * que la hace trabajo pendiente; contar entradas sería contar la operación del ERP, que no es
     * de nadie.
     *
     * ⛔ **Ventana de 90 días, y no es pereza.** El histórico completo son 12,634 entradas desde
     * agosto-2024 con **2.33%** de cobertura: arrastrar dos años pondría 12 mil en la portada de
     * cinco personas y ninguno de esos papeles existe ya. Lo que se puede subir hoy es lo reciente.
     *
     * ⛔ **No hay columna de cierre y se DECLARA.** Una entrada no «se cierra»: aparece su
     * comprobante en otra tabla. `cierre: null` hace que `cerradas_30d` viaje `null` —nunca 0—, y
     * el veredicto se apoya en el ritmo de entrada y la antigüedad, no en un cero inventado que
     * diría «nadie la trabaja» cuando en `08` subieron el 78%.
     *
     * ⛔ El puente a sucursal es por la LLAVE CANÓNICA (`[RE.23]`), igual que reabasto. Acá además
     * `erp_goods_receipts` YA guarda `sucursal` como código de 2 dígitos, así que el join a
     * `warehouses` existe sólo para traducir la ficha, que puede decir `'MD-30'`.
     */
    medir: (knex, { tenantId, sucursales }) => {
      const q = knex('analytics.erp_goods_receipts as r')
        .leftJoin('finance.goods_receipt_proofs as p', function () {
          this.on('p.tenant_id', '=', 'r.tenant_id')
            .andOn('p.sucursal', '=', 'r.sucursal')
            .andOn('p.folio', '=', 'r.folio');
        })
        .where({ 'r.tenant_id': tenantId })
        .whereRaw(`r.receipt_date >= current_date - ${ENTRADAS_VENTANA_DIAS}`);
      if (sucursales) {
        q.join('commercial.warehouses as w', function () {
          this.on('w.id', '=', 'r.warehouse_id').andOn('w.tenant_id', '=', 'r.tenant_id');
        }).whereRaw(
          `(${branchKeySql('w')}) IN (${sucursales.map(() => '?').join(', ')})`,
          sucursales,
        );
      }
      return medirCola(knex, q, {
        // El «estado» es si existe el comprobante: `p.folio IS NULL` = abierta.
        estadoCol: 'p.folio',
        estadoAbierto: null,
        fecha: 'r.receipt_date',
        cierre: null,
      });
    },
    /*
     * ⭐ **El desglose ES el pedido.** Edgar (2026-09-22): *«cada auxiliar de compras debe ver el
     * porcentaje que subió en su sucursal»*. Una fila por sucursal con `subidas de total · %`.
     *
     * ⛔ Y es lo que hace la bandeja útil HOY, con las fichas como están: ninguno de los cinco
     * auxiliares tiene `warehouse_code`, y su rol declara `warehouse: all` (`[ID.8c]`), así que el
     * conteo NO se acota y la fila dice «de toda la red». Con el desglose por sucursal, cada uno
     * encuentra la suya igual. Cuando la ficha tenga sucursal, la fila se acota sola y el desglose
     * queda en un renglón — el suyo.
     *
     * ⛔ **`nivel: null` en todas, a propósito.** No hay meta de cobertura registrada en ningún
     * lado, así que pintar rojo/amarillo exigiría inventar un umbral acá — que es exactamente el
     * `cfg ? classify : 'ok'` que ADR-076 prohíbe, con el signo invertido. El porcentaje se
     * publica y habla solo; el semáforo llega cuando haya meta.
     *
     * ⚠️ Ordena por lo que FALTA, no por el porcentaje: el renglón que pide trabajo es el que
     * tiene más papeles pendientes, y `00` sola son 2,509 de los 3,442.
     */
    desglosar: async (knex, { tenantId }, tope) => {
      const filas = await knex('analytics.erp_goods_receipts as r')
        .leftJoin('finance.goods_receipt_proofs as p', function () {
          this.on('p.tenant_id', '=', 'r.tenant_id')
            .andOn('p.sucursal', '=', 'r.sucursal')
            .andOn('p.folio', '=', 'r.folio');
        })
        .where({ 'r.tenant_id': tenantId })
        .whereRaw(`r.receipt_date >= current_date - ${ENTRADAS_VENTANA_DIAS}`)
        .groupBy('r.sucursal')
        .orderByRaw('count(*) filter (where p.folio is null) desc')
        .limit(tope)
        .select(
          'r.sucursal',
          knex.raw('count(*)::int as total'),
          knex.raw('count(p.folio)::int as con'),
          knex.raw('count(*) filter (where p.folio is null)::int as faltan'),
          knex.raw('min(r.receipt_date) filter (where p.folio is null) as mas_vieja'),
        );

      return filas.map((f) => {
        const total = Number(f.total) || 0;
        const con = Number(f.con) || 0;
        // ⛔ Sin filas no hay porcentaje: `null`, no 0%. «Nadie subió nada» y «no hubo entradas»
        // son afirmaciones distintas y el `0%` las confunde.
        const pct = total > 0 ? Math.round((con / total) * 1000) / 10 : null;
        return {
          id: String(f.sucursal),
          label: `Sucursal ${f.sucursal}`,
          nivel: null,
          desde: f.mas_vieja ? new Date(f.mas_vieja).toISOString() : null,
          nota:
            pct === null
              ? 'sin entradas en la ventana'
              : `${con} de ${total} subidas · ${pct}% · faltan ${f.faltan}`,
        };
      });
    },
  },

  // ── `[MS.3.8]` Mesa de Servicio: lo que nadie ha tomado ────────────────────────────────────
  {
    id: 'servicio-sin-asignar',
    label: 'Solicitudes de servicio sin asignar',
    detalle: 'tickets de la Mesa de Servicio que nadie ha tomado · el plazo cuenta sólo el horario hábil',
    ruta: '/servicio/bandeja',
    icono: 'pi pi-inbox',
    alcance: 'bandeja',
    responsabilidad: 'servicio.atender',
    // La cola es la misma para todo el que atiende: no hay eje de sucursal que acotar.
    acotablePorSucursal: false,
    /*
     * ⛔ **Sin `umbral_dias` a propósito**: el plazo es de MINUTOS HÁBILES y se lee de
     * `servicedesk.settings.unassigned_alert_minutes` (arranca en 60; ajustable en
     * `/servicio/configuracion`). Es política, no medición: nadie había fijado cuánto es demasiado esperar
     * un ticket sin dueño, y 1 hora fue la decisión de Sistemas del 2026-10-02 para empezar a medir.
     * Cuando haya una semana de datos se recalibra con el tablero de la bandeja, no a ojo.
     */
    umbral_dias: null,
    plazoHabil: async (knex, tenantId) => {
      const s = await knex('servicedesk.settings')
        .where({ tenant_id: tenantId })
        .first('business_days', 'business_start', 'business_end', 'tz', 'unassigned_alert_minutes');
      if (!s) throw new Error('la Mesa de Servicio no está configurada para este tenant');
      const hhmm = (v: unknown): string => String(v).slice(0, 5);
      return {
        minutos: Number(s.unassigned_alert_minutes),
        calendario: {
          tz: String(s.tz),
          days: (s.business_days as number[]).map(Number),
          startMin: parseHHMM(hhmm(s.business_start)),
          endMin: parseHHMM(hhmm(s.business_end)),
        },
      };
    },
    // Misma clave que la ruta: `anyPermissionGuard(SERVICIO_ATENDER, SERVICIO_COORDINAR)`.
    anyOf: [Permission.SERVICIO_ATENDER, Permission.SERVICIO_COORDINAR],
    /*
     * La cola es lo MISMO que el alcance «Sin asignar» de la bandeja del servicio: `status = 'nuevo'` y
     * `assigned_to IS NULL`. Es la única definición — si la bandeja cuenta una cosa y Mi trabajo otra, la
     * persona hace clic y no encuentra lo que le dijeron.
     *
     * ⚠️ `cierre: 'assigned_at'`: lo que SALE de «sin asignar» es que alguien lo toma o se lo asignan.
     * `updated_at` no sirve (lo mueve cada nota y cada cambio de estado, y contaría como «salida» un ticket
     * que lleva semanas en proceso). Un ticket cancelado sin haberse asignado nunca no cuenta como salida:
     * es raro y sub-cuenta (nunca sobre-cuenta), que es el lado seguro para `se_acumula`.
     */
    medir: async (knex, { tenantId, userId }) => {
      /*
       * `[MS.7.18]` **Sólo las colas a las que esta persona pertenece.** Desde `[MS.7.6]` quien atiende ve los tickets de SU
       * cola y no los de toda la empresa; si este número siguiera contando todo, el conteo de TI incluiría los de
       * Mantenimiento (o los confidenciales de RH) y la persona haría clic en «sin asignar» para encontrar menos de lo que
       * le dijeron. Sigue siendo la MISMA definición que el alcance «Sin asignar» de la bandeja: mismas colas, mismo filtro.
       *
       * ⛔ Sin ninguna cola NO se devuelve 0: «0 por asignar» se leería «estás al día» cuando en realidad la persona no puede ver
       * ninguna bandeja. Se declara que no se pudo medir y por qué (cae a `no_medido`, ADR-056).
       */
      const colas = (await knex('servicedesk.queue_members').where({ tenant_id: tenantId, user_id: userId, active: true }).pluck('queue_id')) as string[];
      if (!colas.length) {
        throw new Error('no perteneces a ninguna cola de la Mesa de Servicio (la coordinación de la cola te agrega): no se puede medir lo que te toca repartir');
      }
      return medirCola(
        knex,
        knex('servicedesk.requests').where({ tenant_id: tenantId, is_test: false }).whereNull('deleted_at').whereIn('queue_id', colas),
        {
          estadoCol: 'status',
          estadoAbierto: 'nuevo',
          fecha: 'created_at',
          cierre: 'assigned_at',
          abiertaExtra: { sql: 'assigned_to is null', args: [] },
        },
      );
    },
  },
  /*
   * `[PVI.17]` ── Las dos puertas donde una propuesta de presupuesto se vuelve un hecho ───────
   *
   * ── Por qué entran acá y no se quedan en su módulo ─────────────────────────────────────────
   * `PendingApprovalsService` (`[TES.17]`) ya arma esta bandeja y la pinta **dentro de
   * `/presupuesto`**. Eso la deja donde el destinatario no está: por ADR-076 la torre de control
   * de Dirección es «Mi trabajo», no una pantalla por módulo — un tablero aparte sería la 12ª
   * landing. Que el número viva en el módulo obliga a entrar al módulo para enterarse de que hay
   * algo que firmar, que es justo lo que una portada existe para evitar.
   *
   * ⭐ **Son DOS entradas y no una.** Medido en prod el 2026-10-09: 0 ejercicios en `pendiente` y
   * 156 obligaciones en `propuesta`. Con un solo contador el 156 se come al 0 — y el 0 es el que
   * dice que *nadie mandó un presupuesto a aprobar*, que es un problema distinto y más grave que
   * tener cola. Es la misma razón por la que `[TES.17]` publica `por_cola[]`.
   *
   * ⛔ Y **el 0 no se va a pintar**: la regla 4 del registro dice que una bandeja en 0 no se
   * muestra. Se declara igual, porque el día que alguien envíe un ejercicio la cola existe y
   * aparece sola; sin la entrada, ese envío sería invisible para siempre (`[SN.30]`).
   */
  {
    id: 'presupuesto-ejercicios',
    label: 'Ejercicios de presupuesto por aprobar',
    detalle: 'presupuestos enviados a firma: sin aprobar no se hacen vigentes ni materializan sus partidas',
    ruta: '/presupuesto',
    icono: 'pi pi-verified',
    alcance: 'bandeja',
    responsabilidad: 'finanzas.presupuesto',
    acotablePorSucursal: false,
    /*
     * 7 días = un ciclo de revisión. Un ejercicio fiscal se lee, no se despacha: no es la misma
     * urgencia que una propuesta de pago. Es política, y se cambia acá en una línea.
     */
    umbral_dias: 7,
    // ⚠️ La ruta `/presupuesto` la gatea `permissionGuard(PRESUPUESTOS_VER)`, y el registro exige
    // que `anyOf` intersecte con el guard o el número lleva a un rebote. Firmar pide además
    // `PRESUPUESTOS_APROBAR` (hoy `direccion` y `superadmin`); por eso el rótulo dice «por
    // aprobar» y no «esperando TU firma»: con `alcance: 'bandeja'` es una cola COMPARTIDA, y
    // quien la mira sin poder firmarla igual necesita ver que está trabada.
    anyOf: [Permission.PRESUPUESTOS_VER],
    medir: (knex, { tenantId }) =>
      medirCola(
        knex,
        // `ejercicioNoEsDePruebaSql`: el duplicado `is_test` es copia byte a byte del real.
        knex('budget.budgets').where({ tenant_id: tenantId }).whereRaw(ejercicioNoEsDePruebaSql('budget.budgets')),
        {
          estadoCol: 'status',
          estadoAbierto: 'pendiente',
          /*
           * ⚠️ `updated_at` es un PROXY y hay que saberlo: ninguna de las dos tablas guarda
           * *cuándo entró a la cola*. Es la fecha del último toque, no la del envío a firma.
           * Se usa igual porque es la mejor disponible y porque el umbral de 7 días tolera el
           * error; lo que no se hace es publicar «lleva 12 días esperando» como medición.
           */
          fecha: 'updated_at',
          /*
           * `authorized_at` SÍ sirve acá: es `NULL`able y **sin default** (verificado contra el
           * esquema de prod), y está vacía en los 3 ejercicios, los 3 en `borrador`. O sea que
           * la escribe la transición, no el INSERT — al revés que su homónima de la tabla de
           * obligaciones, ver abajo.
           */
          cierre: 'authorized_at',
        },
      ),
    /*
     * `[PVI.17]` **Qué le pasa a ESTE ejercicio, en el renglón, antes de abrirlo.**
     *
     * El registro pide desglosar «sólo donde el QUÉ importa más que el CUÁNTO y el total es chico
     * por naturaleza». Un ejercicio de presupuesto es el caso extremo: son 2 o 3 al año, y lo que
     * decide si se firma hoy o se devuelve **no es cuántos hay, es qué les falta**.
     *
     * Las dos cosas que se dicen acá son las que la pantalla del módulo ya contesta, traídas al
     * momento en que cambian una decisión —el de firmar— en vez de obligar a entrar a buscarlas:
     *
     *   · **qué lados le faltan** para poder declarar un resultado (`ladosFaltantes`, la misma
     *     regla de `libs/contracts` que usa la pantalla: medido en prod, los 3 ejercicios tienen
     *     `ingreso` y `gasto` y **ninguno** tiene `costo_ventas`, así que ninguno puede restar);
     *   · **cuántos supuestos de crecimiento no tienen procedencia registrada** (medido: 4 canales
     *     con número en `PRE-2027-002` y `growth_provenance` NULL en los 3 ejercicios).
     *
     * ⚠️ Dice «sin procedencia registrada», NO «sin respaldo». `growth_provenance` en NULL
     * significa que la fila es anterior a `[PVI.3]` o que el autopiloto todavía no la escribió —
     * no que alguien haya decidido a dedo. Son dos afirmaciones distintas y sólo una es medible.
     *
     * ⛔ Hoy devuelve VACÍO, porque la cola está vacía. Eso no es un defecto del desglose: es el
     * estado real. Dirección puede aprobar y no tiene nada que aprobar.
     */
    desglosar: async (knex, { tenantId }, tope) => {
      const filas = await knex('budget.budgets as b')
        .leftJoin('budget.budget_lines as l', 'l.budget_id', 'b.id')
        .leftJoin('budget.sales_plan_settings as s', 's.budget_id', 'b.id')
        .where({ 'b.tenant_id': tenantId, 'b.status': 'pendiente' })
        .whereRaw(ejercicioNoEsDePruebaSql('b'))
        .groupBy('b.id', 'b.folio', 'b.name', 'b.fiscal_year', 'b.updated_at', 's.growth_by_channel', 's.growth_provenance')
        .orderBy('b.updated_at', 'asc')
        .limit(tope)
        .select(
          'b.id',
          'b.folio',
          'b.name',
          'b.fiscal_year',
          'b.updated_at',
          's.growth_by_channel',
          's.growth_provenance',
          knex.raw(`array_remove(array_agg(distinct l.line_type), null) as tipos`),
        );

      return filas.map((f) => {
        // La regla de QUÉ se afirma vive en `libs/contracts` y está probada ahí. Acá sólo se le
        // entrega lo que la consulta trajo: este archivo no tiene runner de pruebas, así que una
        // copia local de la regla sería una regla sin candado.
        const r = resumenEjercicioPendiente({
          tipos: (f.tipos as string[]) ?? [],
          crecimiento: (f.growth_by_channel ?? null) as Record<string, number> | null,
          procedencia: (f.growth_provenance ?? null) as Record<string, unknown> | null,
        });

        return {
          id: String(f.id),
          label: `${f.folio ?? 'sin folio'} · ${f.name ?? `Ejercicio ${f.fiscal_year}`}`,
          /*
           * ⛔ `null` cuando no falta nada: la gravedad la declara el hecho, no el renglón. Pintar
           * `warn` en un ejercicio completo haría que el color dejara de significar algo.
           */
          nivel: r.hay_pendiente ? ('warn' as const) : null,
          // ⚠️ `updated_at` es el mismo PROXY que usa `medir`: es el último toque, no el envío a
          // firma. Las dos fechas tienen que salir de la misma columna o el renglón contradice al
          // contador que lo encabeza.
          desde: f.updated_at ? new Date(f.updated_at).toISOString() : null,
          nota: r.nota,
        };
      });
    },
  },

  /**
   * `[PU.22]` El estimado de ingresos que Finanzas subió y Dirección no ha puesto vigente. Mientras espera, los topes de
   * pago siguen saliendo del estimado anterior, o de ninguno si ya se acabó. Hay uno a la vez: el desglose sobra.
   */
  {
    id: 'ingresos-estimado',
    label: 'Estimado de ingresos por poner vigente',
    detalle: 'estimados que subió Finanzas: hasta ponerlos vigentes, el tope de pago no los usa',
    ruta: '/presupuesto/ingresos',
    icono: 'pi pi-chart-line',
    alcance: 'bandeja',
    responsabilidad: 'finanzas.presupuesto',
    acotablePorSucursal: false,
    umbral_dias: 2,
    // La ruta pide `PRESUPUESTOS_VER`; ponerlo vigente, además, `PRESUPUESTOS_APROBAR` (igual que los ejercicios, arriba).
    anyOf: [Permission.PRESUPUESTOS_VER],
    medir: (knex, { tenantId }) =>
      medirCola(knex, knex('budget.income_forecasts').where({ tenant_id: tenantId }), {
        estadoCol: 'status', estadoAbierto: 'draft', fecha: 'created_at', cierre: 'updated_at',
      }),
  },
  {
    id: 'presupuesto-obligaciones',
    label: 'Obligaciones de gasto por autorizar',
    detalle: 'sin autorizar NO entran al Calendario de pagos: no se les puede asignar día ni reservar capacidad',
    ruta: '/presupuesto',
    icono: 'pi pi-file-check',
    alcance: 'bandeja',
    responsabilidad: 'finanzas.presupuesto',
    acotablePorSucursal: false,
    /*
     * 3 días, el mismo criterio que `maat-acciones` y por la misma razón medida: una propuesta de
     * pago que espera tres días ya no sirve para decidir, porque el vencimiento y el saldo con
     * los que se calculó se movieron. Acá además tienen `original_due_date`.
     */
    umbral_dias: 3,
    anyOf: [Permission.PRESUPUESTOS_VER],
    medir: (knex, { tenantId }) =>
      medirCola(
        knex,
        knex('budget.expense_obligations')
          .where({ tenant_id: tenantId })
          // ⛔ `NOT EXISTS` de dos saltos, no `JOIN`: la tabla no tiene `budget_id` y un `JOIN`
          //    también se comería las obligaciones SIN partida, que no son de prueba. Hoy son 0
          //    (medido) y por eso el defecto sería invisible. El predicado vive en `libs/`.
          .whereRaw(obligacionNoEsDePruebaSql()),
        {
          estadoCol: 'status',
          estadoAbierto: 'propuesta',
          fecha: 'created_at',
          /*
           * ⛔⛔ **`cierre: null` — y es un hallazgo, no una omisión.**
           *
           * La columna que suena bien es `authorized_at`, y **miente**. Medido contra prod el
           * 2026-10-09, esquema y datos:
           *
           *     authorized_at  NOT NULL DEFAULT now()   ← no puede valer NULL jamás
           *     312 de 312 filas la traen llena
           *     312 de 312 siguen en status 'propuesta'
           *     authorized_by  vacío en las 312
           *     authorized_at = created_at en 312 de 312
           *
           * Es una marca de creación con el nombre de una autorización. Quien derive «cuántas
           * están autorizadas» de `authorized_at IS NOT NULL` obtiene **el 100 %**.
           *
           * Usarla de `cierre` no rompería el número HOY —`CERRADA` también exige
           * `status <> 'propuesta'`, y ninguna salió— pero haría que la cola se declarara sana
           * por una columna que no mide lo que dice. `null` ⇒ `cerradas_30d: null`, que es «esta
           * fuente no puede contestarlo», **nunca 0**, que es «nadie cerró ninguna» (ADR-056).
           *
           * ⚠️ El arreglo de fondo —que la transición escriba la fecha y el autor— es del módulo
           * de presupuestos, no de este registro, y queda declarado acá para que se pueda buscar.
           */
          cierre: null,
        },
      ),
  },
  /*
   * `[PGP.3]` **Las dos puertas del pago a proveedor, y van separadas por lo que se midió.**
   *
   * Medido en prod el 2026-10-22 (`system_identifier 7688376744939610156`): el Calendario de
   * Pagos llevaba **13 pagos armados, 10 pendientes y 0 ejecutados**, con **6 lotes en `draft`
   * desde el 16-oct**. Parecía que faltaba la firma de Dirección. **No era eso:** los 10 pagos
   * estaban **sin preparar** —sin método, sin cuenta de origen, sin destino— y `releaseLot()`
   * rechaza el día entero si queda uno solo así. La firma habría devuelto 400.
   *
   * ⭐ **Por eso son dos bandejas y no una.** Con un solo contador «pagos del calendario
   * pendientes», el 10 de Tesorería tapa el 0 de Dirección, y lo que hay que ver es
   * justamente **de quién es el paso**. Es el mismo motivo por el que `[PVI.17]` partió
   * presupuesto en dos.
   */
  {
    id: 'pagos-por-preparar',
    label: 'Pagos sin preparar',
    detalle: 'sin método, cuenta de origen y destino, el día NO se puede autorizar completo',
    ruta: '/finanzas/calendario-pagos',
    icono: 'pi pi-pencil',
    alcance: 'bandeja',
    responsabilidad: 'finanzas.pagos',
    acotablePorSucursal: false, // la tabla no tiene columna de sucursal: el pago la hereda de sus facturas
    /*
     * 2 días. No es el plazo del pago sino el de la PREPARACIÓN: el pago ya tiene día asignado,
     * y si llega sin preparar a la víspera, el lote entero se cae. Los 6 lotes muertos llevaban
     * 6 días cuando se midió, o sea tres veces este umbral sin que nadie lo supiera.
     */
    umbral_dias: 2,
    /*
     * ⚠️ `FINANCE_PAYMENTS_VER` y no `_GESTIONAR`, y no es laxitud: **`anyOf` tiene que ser el
     * permiso que gatea `ruta`** (regla dura 1 de este registro, y el bloque 4 del smoke lo
     * verifica contra `app.routes.ts`). `/finanzas/calendario-pagos` la gatea `_VER`; declarar
     * `_GESTIONAR` mandaría a la persona a una pantalla que su guard rebota.
     * Quién ve esta cola lo decide la RESPONSABILIDAD (`[SN.30]`), que se reparte a cuatro
     * puestos, no los 30 usuarios con `_VER`. Y actuar lo sigue gateando el servidor.
     */
    anyOf: [Permission.FINANCE_PAYMENTS_VER],
    medir: (knex, { tenantId }) =>
      medirCola(knex, knex('finance.payment_allocations').where({ tenant_id: tenantId }), {
        estadoCol: 'status',
        estadoAbierto: 'pending',
        fecha: 'created_at',
        /*
         * ⛔ **`cierre: null`, y es un hallazgo, no una omisión.** Ninguna columna marca «se
         * preparó»: `prepare()` escribe `payment_method`, `bank_account_id` y `updated_at`, y
         * `updated_at` también se mueve al reprogramar, al sumarle una factura o al cancelar.
         * Usarla diría «se prepararon N en 30 días» contando cosas que no son eso. `null` viaja
         * como «esta fuente no puede contestarlo», nunca como 0 (ADR-056).
         */
        cierre: null,
        /*
         * La misma condición que `isPrepared()` exige en `payment-calendar.service.ts`: un pago
         * pendiente **con método** ya no es trabajo de esta cola aunque siga pendiente. Si el
         * predicado se relajara, la bandeja contaría también lo que ya está listo y nadie
         * distinguiría el trabajo real.
         */
        abiertaExtra: { sql: 'payment_method is null', args: [] },
      }),
  },
  {
    id: 'pagos-por-autorizar',
    /*
     * ⚠️ «sin autorizar», **no «esperando tu firma»**: la responsabilidad `finanzas.pagos` la
     * tienen también los tres puestos que PREPARAN, y para ellos «tu firma» sería falso — firma
     * Dirección. El rótulo describe el estado del día, que es cierto para todos los que lo leen.
     */
    label: 'Días de pago sin autorizar',
    detalle: 'con todos sus pagos ya preparados · sin autorizar, Caja General no dispersa nada',
    ruta: '/finanzas/calendario-pagos',
    icono: 'pi pi-verified',
    alcance: 'bandeja',
    responsabilidad: 'finanzas.pagos',
    acotablePorSucursal: false,
    /*
     * 1 día. Un día de pago se autoriza para ESE día: pasadas 24 h, o se dispersó tarde o hubo
     * que reprogramarlo. Es el umbral más corto del registro, y corresponde.
     */
    umbral_dias: 1,
    /** Mismo motivo que la cola de arriba: `anyOf` es el permiso del guard de la ruta. */
    anyOf: [Permission.FINANCE_PAYMENTS_VER],
    medir: (knex, { tenantId }) =>
      medirCola(knex, knex('finance.payment_calendar_lots').where({ tenant_id: tenantId }), {
        estadoCol: 'status',
        estadoAbierto: 'draft',
        fecha: 'created_at',
        /** `released_at` la escribe `releaseLot()` y sólo ella: acá sí mide lo que dice. */
        cierre: 'released_at',
        /*
         * ⛔⛔ **Sólo se cuentan los días que de verdad se PUEDEN autorizar.**
         *
         * `releaseLot()` rechaza el día si alguno de sus pagos pendientes está sin preparar o sin
         * orden. Contar un lote así diría «tenés 6 días esperando tu firma» y los 6 botones
         * devolverían 400 — un aviso que manda a la persona a chocarse contra una pared, que es
         * peor que no avisar. Los 6 lotes medidos el 2026-10-22 caen todos acá: esta bandeja sale
         * en **0**, y el 10 de «sin preparar» es el que dice dónde está el trabajo.
         */
        abiertaExtra: {
          sql: `not exists (
                  select 1 from finance.payment_allocations a
                   where a.lot_id = finance.payment_calendar_lots.id
                     and a.status = 'pending'
                     and (a.payment_method is null or a.priority_rank is null))`,
          args: [],
        },
      }),
  },
  /*
   * `[PGP.124]` **El anticipo que pasó 90 días sin factura contra qué aplicarse.**
   *
   * Medido en prod el 2026-11-14: en 12 meses Kepler aplicó **cero** anticipos de mercancía que ya
   * tuvieran más de 90 días. Pasado ese plazo el dinero se queda ahí. Hoy hay 21 así ($3.39 M):
   * 13 tienen factura abierta en su sucursal y se aplican al pagarla (`[PGP.120]`, no son de esta
   * cola); **8 no tienen contra qué** ($1.20 M, el más viejo del 2-mar-2026). Para esos alguien le
   * tiene que pedir al proveedor la factura o el reembolso, y nadie lo hace.
   *
   * ⭐ Va a Compras (comprador y Coordinación de Compras, D9), que es quien trata con el proveedor. Va
   * a su puerta (`/compras/anticipos`, `[PGP.123]`).
   */
  {
    id: 'anticipos-sin-factura',
    label: 'Anticipos sin factura, con más de 90 días',
    detalle: 'el proveedor no tiene factura abierta en esa sucursal · pedirle la factura o el reembolso',
    ruta: '/compras/anticipos',
    icono: 'pi pi-wallet',
    alcance: 'bandeja',
    responsabilidad: 'compras.anticipos',
    // Casi todos son de Matriz (los 8 de hoy) y lo pide Compras para toda la red.
    acotablePorSucursal: false,
    /*
     * **30 días** contados desde que el anticipo cumplió 90. Es el tiempo razonable para que un
     * proveedor mande la factura o devuelva el dinero después de que se le pide. Nace `atrasada`, y
     * es correcto: el más viejo cumplió 90 días el 31-may-2026.
     */
    umbral_dias: 30,
    /** El permiso del guard de `/compras/anticipos` (regla 1 de este registro). */
    anyOf: [Permission.COMPRAS_OBLIGACIONES_VER],
    medir: (knex, { tenantId }) =>
      medirCola(knex, knex.from(knex.raw(SQL_ANTICIPOS_MAS_DE_90, [tenantId])), {
        estadoCol: 'estado',
        estadoAbierto: 'sin_factura',
        /* El día que cumplió 90 días: desde ahí es trabajo de alguien. */
        fecha: 'entro',
        /*
         * ⛔ `cierre: null` porque la fuente no puede contestar cuántas salieron. Un anticipo que se
         * aplica o se reembolsa deja de tener remanente y **desaparece** de la tabla derivada; Kepler
         * no guarda cuándo. `null` viaja como «no se puede medir», nunca como 0.
         */
        cierre: null,
      }),
    /*
     * El desglose: son pocos por naturaleza (8 hoy, ~3 nuevos al mes, como mucho los 21 de más de 90
     * días) y lo que importa es **a qué proveedor llamar**. Por eso el orden es el dinero, como en la
     * cartera. ⚠️ Entran también los remanentes chicos ($76 y $1 hoy): son anticipos sin aplicar
     * igual que los demás, y quedan al final.
     */
    desglosar: async (knex, { tenantId }, tope) => {
      const filas = await knex
        .from(knex.raw(SQL_ANTICIPOS_MAS_DE_90, [tenantId]))
        .joinRaw('LEFT JOIN catalog.suppliers s ON btrim(s.code) = anticipos.proveedor AND s.tenant_id = ?::uuid', [tenantId])
        .where('anticipos.estado', 'sin_factura')
        .orderBy('anticipos.a_favor', 'desc')
        .limit(tope)
        .select('anticipos.sucursal', 'anticipos.proveedor', 'anticipos.folio', 'anticipos.a_favor', 'anticipos.fecha', 's.name as nombre');
      return filas.map((f: { sucursal: string; proveedor: string; folio: string; a_favor: string | number; fecha: Date | string | null; nombre: string | null }) => ({
        id: `${f.sucursal}:${f.proveedor}:${f.folio}`,
        label: f.nombre || f.proveedor,
        // Kepler no declara gravedad del anticipo: no se inventa una (`MeDesgloseItem.nivel`).
        nivel: null,
        desde: f.fecha ? new Date(f.fecha).toISOString() : null,
        nota: `${PESOS.format(Number(f.a_favor))} · anticipo ${f.folio} · ${warehouseName(f.sucursal)}`,
      }));
    },
  },
  /*
   * `[PQ.132]` **La temporada en venta (o a 45 días de estarlo) con las fechas sin confirmar.**
   *
   * Medido en prod el 2026-11-20: las 14 temporada-año de Temporadas siguen en `propuesta` diez días después
   * de que la pantalla entró a prod, y Navidad 2026 lleva un mes en venta así. Lo propuesto no frena nada
   * (PQ.94): sólo lo confirmado llega al pedido. Nadie lo confirmaba porque nada se lo pedía a nadie.
   *
   * ⭐ Va a quien confirma (D47): Coordinación de Compras y Dirección, con la clave nueva
   * `compras.temporadas` (mig `20261120111847`). `compras.reabasto` no servía: no la tiene `direccion`.
   */
  {
    id: 'temporadas-por-confirmar',
    label: 'Temporadas por confirmar',
    detalle: `en venta o a ${TEMPORADAS_VENTANA_DIAS} días o menos, con las fechas propuestas · lo propuesto no llega al pedido`,
    ruta: '/compras/temporadas',
    icono: 'pi pi-calendar',
    alcance: 'bandeja',
    responsabilidad: 'compras.temporadas',
    // La temporada es de toda la red: no hay sucursal que acotar.
    acotablePorSucursal: false,
    /*
     * **7 días** desde que entró a la cola. Es política: una semana basta para revisar dos fechas, y con la
     * ventana de 45 días deja más de un mes para que la confirmación llegue antes de la venta.
     * ⚠️ Hoy nace **`congelada`**, no `atrasada`: `veredictoDe` mira primero las salidas, y en 30 días nadie
     * confirmó ninguna (0 de 14). Es la verdad: Navidad 2026 entró el 10-nov ya en venta y nadie la tocó.
     */
    umbral_dias: 7,
    /*
     * ⛔ GESTIONAR y no VER, aunque la ruta acepte las dos (`anyPermissionGuard`): sólo GESTIONAR confirma,
     * y una bandeja que quien la recibe no puede vaciar se deja de mirar. El guard la acepta (regla 1).
     */
    anyOf: [Permission.COMPRAS_TEMPORADAS_GESTIONAR],
    medir: (knex, { tenantId }) =>
      medirCola(knex, knex.from(knex.raw(SQL_TEMPORADAS_EN_VENTANA, [tenantId, tenantId])), {
        estadoCol: 'status',
        estadoAbierto: 'propuesta',
        fecha: 'entro',
        /* Confirmar escribe `confirmed_at` (`confirmarFechas`, la única puerta): es la salida exacta. */
        cierre: 'confirmed_at',
        /*
         * ⛔ «La venta no terminó» pesa SÓLO del lado abierto (`[SN.36]`): una propuesta cuya venta ya pasó
         * dejó de ser trabajo, pero una confirmada que terminó su venta sigue siendo una salida de los
         * últimos 30 días. Con el corte en la base, `cerradas_30d` caía a 0 al terminar la venta y la cola
         * se declaraba `congelada` trabajándose.
         */
        abiertaExtra: { sql: 'vigente', args: [] },
      }),
    /*
     * El desglose: son pocas por naturaleza (siete temporadas al año, rara vez más de dos en la ventana) y lo
     * que importa es CUÁL. El orden es la venta que empieza primero. La nota dice además cuántos productos
     * lleva confirmados, que es la otra mitad de lo que se le pide a quien confirma (D47).
     */
    desglosar: async (knex, { tenantId }, tope) => {
      const filas = await knex
        .from(knex.raw(SQL_TEMPORADAS_EN_VENTANA, [tenantId, tenantId]))
        // Las mismas que cuenta `medir`: propuestas y con la venta sin terminar (el `abiertaExtra` de arriba).
        .where('temporadas.status', 'propuesta')
        .where('temporadas.vigente', true)
        .orderBy('temporadas.venta_desde', 'asc')
        .limit(tope)
        .select('temporadas.id', 'temporadas.temporada', 'temporadas.year', 'temporadas.venta_desde', 'temporadas.venta_hasta',
          'temporadas.en_venta', 'temporadas.entro', 'temporadas.productos_confirmados');
      return filas.map((f: { id: string; temporada: string; year: number; venta_desde: string; venta_hasta: string; en_venta: boolean; entro: Date | string | null; productos_confirmados: number }) => ({
        id: f.id,
        label: `${f.temporada} ${f.year}`,
        // Temporadas no declara gravedad: no se inventa una (`MeDesgloseItem.nivel`).
        nivel: null,
        desde: f.entro ? new Date(f.entro).toISOString() : null,
        nota: `${f.en_venta ? 'en venta' : 'empieza la venta'} del ${diaCorto(f.venta_desde)} al ${diaCorto(f.venta_hasta)} · ` +
          `${Number(f.productos_confirmados) === 1 ? '1 producto confirmado' : `${Number(f.productos_confirmados)} productos confirmados`}`,
      }));
    },
  },
];

/**
 * `[SN.36]` El predicado de frescura de una regla de `finance.findings`.
 *
 * El ancla es `max(last_seen)` **de la propia regla**, no `current_date`, por la razón que explica
 * `EjesCola.abiertaExtra`: un hallazgo que el detector dejó de confirmar sigue en `nuevo` para
 * siempre (40 de 680 el día que se midió), pero si el ancla fuera el día de hoy, **el día que el
 * detector no corra la cola publicaría 0** en vez de quedarse quieta.
 */
function ultimaPasadaDe(tenantId: string, regla: string): EjesCola['abiertaExtra'] {
  return {
    sql: `last_seen >= (select max(last_seen)::date from finance.findings
                         where tenant_id = ? and rule_key = ?)`,
    args: [tenantId, regla],
  };
}

/**
 * `[SN.36]` Los clientes de arriba, por dinero.
 *
 * ⛔ **El orden es el importe, no la fecha.** En cobranza el renglón que importa es el grande:
 * medido el 22-sep, los dos primeros (`TLMKT Morelia Abastos` y `TLMKT Canindo Abastos`) suman
 * **$22.1 M de los $52.7 M vencidos** — ordenar por antigüedad los mandaría al fondo detrás de
 * cuentas de tres cifras. Es la contracara de `salud-datos`, donde el orden sí es la gravedad:
 * la regla no es «siempre por fecha», es **por lo que decide a quién llamar primero**.
 *
 * ⛔ `nivel` sale de `severity`, que el detector ya emitió. No se recalcula acá (ADR-057).
 *
 * ⚠️ `desde` se DERIVA: `last_seen - dias_max` es la fecha de vencimiento más vieja del cliente,
 * tal como el detector la midió. Es una resta sobre dos datos suyos, no una fecha inventada —
 * pero si `dias_max` no viene, va `null`, **nunca `now()`**, que leería «vencido hoy».
 */
async function desglosarHallazgoCxc(
  knex: Knex,
  tenantId: string,
  regla: string,
  tope: number,
): Promise<MeDesgloseItem[]> {
  const filas = await knex('finance.findings')
    .where({ tenant_id: tenantId, rule_key: regla, status: 'nuevo' })
    .whereRaw(
      `last_seen >= (select max(last_seen)::date from finance.findings
                      where tenant_id = ? and rule_key = ?)`,
      [tenantId, regla],
    )
    .orderBy('importe', 'desc')
    .limit(tope)
    .select(
      'id',
      'severity',
      'importe',
      'last_seen',
      knex.raw(`entity->>'nombre' as nombre`),
      knex.raw(`entity->>'cliente_code' as cliente_code`),
      knex.raw(`entity->>'sucursal' as sucursal`),
      knex.raw(`(evidencia->>'dias_max')::int as dias_max`),
    );

  return filas.map((f) => {
    const dias = f.dias_max == null ? null : Number(f.dias_max);
    const visto = f.last_seen ? new Date(f.last_seen) : null;
    const desde =
      visto && dias != null && Number.isFinite(dias)
        ? new Date(visto.getTime() - dias * 86400000).toISOString()
        : null;
    const monto = f.importe == null ? null : Number(f.importe);
    return {
      /*
       * ⛔ El id lleva la SUCURSAL, no sólo el código de cliente. Medido al ejercerlo contra
       * prod: `JUAN PABLO FONSECA GUTIÉRREZ` (`C1015`) sale **dos veces** —$1,079,287 en la
       * sucursal 00 y $1,072,286 en la 01—, que es correcto: son dos carteras distintas del
       * mismo cliente. Con el código solo, los dos renglones compartirían clave y la lista los
       * colapsaría en pantalla. El detector ya usa ese par como `dedup_key`.
       */
      id: `${f.sucursal ?? '?'}:${f.cliente_code ?? f.id}`,
      // El código del cliente queda de respaldo, no de texto por defecto: «30-73» no le dice
      // nada a quien va a llamar por teléfono.
      label: String(f.nombre || f.cliente_code || f.id),
      nivel: f.severity === 'critical' || f.severity === 'warn' ? f.severity : null,
      desde,
      nota:
        monto == null
          ? null
          : `${PESOS.format(monto)}${f.sucursal ? ` · sucursal ${f.sucursal}` : ''}`,
    };
  });
}

/** Sin decimales: en una lista de ocho renglones los centavos sólo estorban al comparar. */
const PESOS = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  maximumFractionDigits: 0,
});

/** ¿Esta persona puede abrir esta bandeja? God-mode ve todas; el resto, por clave exacta. */
export function puedeVerBandeja(
  b: BandejaDef,
  permisos: Record<string, boolean> | null | undefined,
  esAdmin: boolean,
): boolean {
  if (esAdmin) return true;
  const p = permisos ?? {};
  return b.anyOf.some((k) => p[k] === true);
}
