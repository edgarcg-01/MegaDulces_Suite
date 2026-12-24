import type { Knex } from 'knex';
import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { TenantKnexService, TenantContextService, todayMx } from '@megadulces/platform-core';
import { totalesDeCorrida, type TotalesDeCorrida } from './commission-totales.logic';
import { decidirEscalon, elegirEscalon } from './commission-escalon.logic';
import { pagoDelChofer } from './commission-piso-pago.logic';
import { rechazoDeRevision } from './commission-revision.service';
import { escalaVigente, esFamiliaTabulador, type EscalaFila, type FamiliaTabulador } from './commission-escala';

/**
 * RD.6 / **RD.17-RD.19** — Motor de comisiones de Ruta Directa.
 *
 * Reemplaza las hojas `COMISIONES`, `FORMATO DE PAGO` y `FORMATO DE SUPERVISOR` de
 * `INDICADORES RD 2026.xlsx`, que es con lo que hoy se paga cada quincena.
 *
 * ── Que cambio en RD.17-RD.19, y por que ─────────────────────────────────────────────────
 *
 * **1. El universo sale del dato, no de una lista tecleada.** Antes el bucle iteraba
 * `commission_route_config` -- 13 filas del Excel -- y todo lo que vendia fuera de ahi se
 * caia sin linea y sin aviso: medido, **9 route_code y $9,367,131 de subtotal en 2026**.
 * Ahora itera `analytics.v_rd_commission_universe`, que junta el resolvedor derivado
 * (`mv_rd_route_identity`, 11 camiones por PK y FK), la config de nomina y lo que de verdad
 * vende. Lo que no comisiona **sale igual, con su veredicto**.
 *
 * **2. ⛔ La venta NO se contaba dos veces -- se midio y la sospecha quedo REFUTADA.** Se
 * creyo que el `UNION ALL` de `v_route_sales_lines` duplicaba tickets porque no tiene guarda
 * de fecha. Medido en prod el 2026-10-07: **3 dias con dos capturas en 120 d y CERO folios
 * compartidos en 200 d** -- son el corte de sistema (el push trae el folio de apertura de .68
 * y Wincaja la venta real del dia). ⭐ Y el "arreglo" habria sido una regresion: arbitrar a
 * favor del push publicaba .68 donde hay ,075.36 en la ruta 502. **La venta se sigue
 * sumando**, que estaba bien; lo que se agrega es la procedencia (`fuentes`) y un candado que
 * vigila la duplicacion a nivel FOLIO.
 *
 * **3. El costo deja de inflar el markup.** Antes: `sum(costo)` de los dias que lo tenian
 * contra `sum(subtotal)` de **todos** los dias. Un periodo que cruza el cutover (la quincena
 * 13 contiene el 2026-06-29) inflaba el markup ~27% con el umbral del bono de PH en 25%.
 * Ahora el numerador es `subtotal_con_costo`: numerador y denominador cubren los mismos dias.
 *
 * **4. El peor caso se ORDENA, no se saca con `min()`.** El agregado anterior usaba
 * `min(costo_status)` "para declarar el caso menos bueno" y hacia lo contrario:
 * `'erp_reexpresado_cada_corrida' < 'sin_dato_en_la_fuente'` alfabeticamente. Funcionaba por
 * suerte en `subtotal_origen` y fallaba en el costo. Ahora la precedencia esta escrita.
 *
 * **5. El total es el que se paga.** La deduccion del supervisor es por PERSONA y agregada
 * sobre sus rutas; el motor la dejaba fuera de toda suma y `total_a_pagar` publicaba el
 * bruto. Ahora hay `total_deduccion` y `total_neto`, y si la deduccion no esta cargada se
 * **declara** (`sin_configurar`) en vez de leerse como cero.
 *
 * **6. Motor decide / humano aprueba sigue valiendo (ADR-016)** -- y ahora el motor ademas
 * **se niega**: una corrida que no pasa una compuerta dura nace `bloqueada`, no `borrador`.
 * Nacer borrador la deja a un clic de aprobarse.
 *
 * **7. `[RD.22]` Una corrida es un valor CONGELADO, no un derivado.** Se escribe una vez, con
 * el periodo ya cerrado, y no se vuelve a tocar: lo `pagado` no se recalcula nunca y lo
 * `aprobado` hay que anularlo a mano primero. El periodo que todavia corre **no se guarda**
 * -- se mira con la vista previa, que no deja fila. Por eso no hay cron: un reloj que despierta
 * 48 veces al dia para un hecho que ocurre 24 veces al año estaba mal planteado, y el que
 * reescribia la quincena abierta cada media hora hacia que una cifra de nomina se moviera sola.
 * Escribe un solo camino: `CommissionRecalcService.recalcularDesde()`.
 *
 * TODO lo que decide sale de la DB (`commission_scales` + `_tiers` + `_bonuses` +
 * `_route_config` + `_beneficiary_config`), nunca de un `if` aca.
 */

export interface ComputeRunOptions {
  /** No persiste: devuelve el calculo para poder cuadrarlo antes de crear la corrida. */
  dryRun?: boolean;
  /** Reemplaza la corrida viva del periodo (solo si esta en `borrador` o `bloqueada`). */
  replace?: boolean;
  /** Quien la pidio. Queda congelado en la fila: un recalculo de hace seis meses se distingue. */
  origen?: 'manual' | 'cron';
}

interface Tier { min_amount: string; max_amount: string | null; pct: string }

/** `[RD.111]` El desglose de UNA ruta en UN periodo (`desgloseRuta`). */
export interface DesgloseRuta {
  route_code: string;
  period: { id: string; anio: number; period_no: number; date_from: string; date_to: string };
  escala: {
    id: string; code: string; familia: string; base_field: string; gate_field: string;
    share_supervisor_pct: number; piso_chofer_venta: number | null;
    origen: 'linea' | 'vigente_al_cierre' | null;
    escalones: { min_amount: number; max_amount: number | null; pct: number }[];
  } | null;
  bonos: {
    nombre: string; metrica: string; comparador: string; umbral: number; monto: number;
    solo_esta_ruta: boolean; gate_venta_min: number | null;
  }[];
  dias: unknown[];
}

/** `[RD.111]` Los tickets de una ruta en un día, con sus renglones (`desgloseTickets`). */
export interface DesgloseTickets {
  route_code: string;
  dia: string;
  tickets: {
    clave: string; source: string; consecutivo: string; doc_ref: string | null; cliente: string | null;
    hora: string | null; forma_pago: string | null; venta: number; renglones: unknown[];
  }[];
}
interface Bonus {
  beneficiario: 'chofer' | 'supervisor';
  nombre: string;
  metrica: 'venta' | 'markup_pct';
  comparador: 'gt' | 'gte';
  umbral: string;
  monto: string;
  route_code: string | null;
  gate_venta_min: string | null;
}

/** Una fila del universo derivado. `comisiona` nunca cae a true por omision. */
interface RutaUniverso {
  route_code: string;
  comisiona: boolean;
  veredicto: string;
  route_kind: string | null;
  plaza_o_zona: string | null;
  nomina_banco: string | null;
  chofer_nombre: string | null;
  supervisor_nombre: string | null;
  /** `[RD.103.2]` De la fila de «Quién cobra»; sin fila, `ruta_directa` (lo que había). */
  familia: FamiliaTabulador;
}

/** `[RD.103.2]` El tabulador de una familia, ya cargado para la corrida. */
interface ReglaFamilia {
  scale: EscalaFila;
  tiers: Tier[];
  bonuses: Bonus[];
}

/** El periodo de una ruta, ya arbitrado por `v_rd_commission_base`. */
interface VentaRuta {
  route_code: string;
  subtotal: number;
  venta: number;
  /** Solo los dias que SI tienen costo. Es el numerador del markup. */
  subtotal_con_costo: number | null;
  costo: number | null;
  cogs_ruta: number | null;
  cogs_erp: number | null;
  /** Las capturas que compusieron el periodo: wincaja / push / kepler_vecinal, unidas por +. */
  fuentes: string;
  costo_veredicto: string;
  /** Dias alimentados por mas de una captura = corte de sistema, NO duplicado (medido). */
  dias_multifuente: number;
  dias: number;
  dias_con_costo: number;
  /** Dias cuyo COGS del embarque dejo SKUs sin costo unitario: COGS mas chico = markup mas alto. */
  dias_cogs_parcial: number;
}

export type GateEstado = 'pasa' | 'advierte' | 'bloquea' | 'no_medido';
export interface Gate { gate: string; estado: GateEstado; detalle: string }

export interface CommissionLine {
  route_code: string;
  beneficiario: 'chofer' | 'supervisor';
  chofer_nombre?: string | null;
  supervisor_nombre?: string | null;
  /** La plaza, congelada en la linea junto con el nombre (RD.21). */
  zona: string | null;
  subtotal: number | null;
  venta: number | null;
  costo: number | null;
  cogs_ruta: number | null;
  cogs_erp: number | null;
  markup_sobre_costo_pct: number | null;
  margen_sobre_venta_pct: number | null;
  fuentes: string | null;
  costo_veredicto: string | null;
  dias_multifuente: number;
  /**
   * `[RD.23]` **Dias con venta de ESTA ruta, contra los que trabajaron sus hermanas de plaza.**
   *
   * Medido contra el libro (Q10-Q20, 125 ruta-periodo): el motor reproduce lo pagado en 108, con
   * desviacion mediana de **0.11%**. De las **17** que difieren mas de 5%, **14 es que le faltan
   * dias a la fuente** -- no que la cuenta este mal. Y el error **no es proporcional**: el tramo
   * mas bajo arranca en $189,999.99 de venta, asi que perder dias no baja el pago, lo tira al
   * piso. La ruta 504 en Q20 tiene **5 de 12 dias** y por eso cae en `bajo_umbral`: se le pagaria
   * **$0 en vez de $1,092.46**.
   *
   * ⚠️ Por eso se DECLARA y no se corrige: el motor no puede distinguir *"el camion no salio"*
   * de *"se perdio el dia"* -- la fuente es el unico testigo de las dos cosas. Medido: marcar
   * "menos dias que la mediana de su plaza" atrapa 14 de 17, con **8 falsas alarmas** que cuadran
   * al 0.0% contra el libro porque el camion de verdad no trabajo.
   */
  dias_con_venta: number | null;
  /** La mediana de dias de las rutas que comisionan en su MISMA plaza, en ESTE periodo. */
  dias_esperados: number | null;
  pct_aplicado: number | null;
  comision: number;
  bonos: number;
  bonos_detalle: { nombre: string; monto: number; metrica: string; umbral: number }[];
  bono_veredicto: string | null;
  nomina_banco: number;
  /**
   * En la línea del **chofer**: `no_aplica` · `aplicada` · `tope_piso` (`[RD.C1.0b]`: el pago
   * llegó a cero y quedó deducción sin aplicar — lo no aplicado es
   * `nomina_banco − (comision + bonos)`). En la del **supervisor** nace `null` y el motor le
   * copia el estado por PERSONA al armar el neto.
   */
  deduccion_status: string | null;
  a_pagar: number;
  motivo_no_pago: string | null;
  /** `[RD.103.2]` La versión del tabulador con que se calculó ESTA línea (cada familia tiene la suya). */
  scale_id?: string | null;
}

/** El neto por persona: la deduccion del supervisor no es por ruta. */
export interface BeneficiarioNeto {
  beneficiario: 'chofer' | 'supervisor';
  nombre: string;
  rutas: string[];
  comision: number;
  bonos: number;
  bruto: number;
  deduccion: number;
  deduccion_status: 'aplicada' | 'sin_configurar' | 'no_aplica';
  neto: number;
}

/** Redondeo a 2 decimales, una sola vez y al final de cada monto que se persiste. */
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const n0 = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * ⚠️ **Dos consultas al grano de DIA, y el pliegue por ruta se hace en memoria.**
 *
 * No es una preferencia de estilo: unir la venta y el costo en una sola vista le quita al planner
 * el empuje del filtro de fecha dentro de `v_rd_route_daily` -- que se materializa entera en cada
 * consulta -- y el costo salta dos ordenes de magnitud. Medido contra prod:
 *
 *     venta de una quincena ...............  6,491 ms
 *     costo de una quincena ...............  1,208 ms
 *     LAS DOS EN UNA SOLA VISTA ........... >500,000 ms  (lo mato el reaper de prod)
 *
 * Al grano de dia son ~250 filas por lado: plegarlas en JS es gratis y es **predecible**, que es
 * lo que un calculo de nomina necesita. *El agregado de dos consultas rapidas no es una consulta
 * rapida.*
 *
 * `analytics.*` no lleva RLS -> el filtro de tenant va EXPLICITO.
 */
const SQL_VENTA_DIA = `
  SELECT route_code, business_date,
         subtotal::float8        AS subtotal,
         venta::float8           AS venta,
         costo_wincaja::float8   AS costo_wincaja,
         -- [RD.103.2] cantidad x kdii.c77: el costo estandar de HOY, el ultimo recurso
         costo_vecinal::float8   AS costo_vecinal,
         costo_vecinal_status,
         fuentes_dia,
         dia_multifuente
    FROM analytics.v_rd_commission_sales
   WHERE tenant_id = ? AND business_date >= ? AND business_date <= ?`;

const SQL_COSTO_DIA = `
  SELECT route_code, business_date,
         cogs_ruta::float8 AS cogs_ruta,
         cogs_erp::float8  AS cogs_erp,
         cogs_ruta_completo,
         costo_veredicto
    FROM analytics.v_rd_commission_cogs
   WHERE tenant_id = ? AND business_date >= ? AND business_date <= ?`;

/** Del peor al mejor. La precedencia esta ESCRITA: el `min()` alfabetico anterior devolvia el
 *  caso MEJOR (`erp_reexpresado_cada_corrida` < `sin_dato_en_la_fuente`) y decia lo contrario. */
const ORDEN_COSTO = ['sin_costo', 'solo_wincaja_reexpresado', 'estandar_kepler_hoy', 'una_fuente_erp',
  'una_fuente_embarque', 'dos_fuentes'] as const;

/**
 * Lo que devuelve una corrida leída dentro de la transacción: su fila tal cual más sus
 * renglones ya numerizados. Se declara así —y no con un esquema inventado— porque la fila
 * sale de un `.first()` de Knex y nadie la tipó todavía: decirlo es más honesto que fingir.
 */
export type CorridaConLineas = Record<string, unknown> & { lines: Record<string, unknown>[] };

@Injectable()
export class CommercialCommissionsService {
  private readonly logger = new Logger(CommercialCommissionsService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  // ── Catalogo ─────────────────────────────────────────────────────────────────────────

  /**
   * `[RD.22]` El tablero del año en **una sola consulta sobre tablas**. Es lo que la pantalla
   * pide al abrir, y el unico camino que recorre.
   *
   * ⭐ No toca ninguna vista y no calcula NADA. Medido contra prod: **2.2 ms** (p50 de 5
   * corridas, 27 filas), contra los **6,491 ms** que cuesta calcular UNA quincena. Esa
   * diferencia es la razon de que la pantalla solo lea: una corrida es un valor congelado que
   * ya esta escrito, no algo que se deriva cuando alguien mira.
   *
   * ⛔ Aca viajaba el latido del cron (`rd_commission_runner`) para que la pantalla vacia
   * pudiera explicarse. **Ya no hay cron que vigilar**, asi que el hueco se declara donde de
   * verdad esta: en el periodo. Una quincena que cerro y no tiene corrida sale como
   * `sin_calcular` con su fecha de cierre -- que es lo que el latido intentaba insinuar desde
   * lejos. *La ausencia se muestra en la fila a la que le falta, no en un sensor aparte.*
   */
  async board(anio: number) {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `SELECT p.id AS period_id, p.period_no,
                to_char(p.date_from, 'YYYY-MM-DD') AS date_from,
                to_char(p.date_to,   'YYYY-MM-DD') AS date_to,
                to_char(p.pay_date,  'YYYY-MM-DD') AS pay_date,
                to_char(current_date, 'YYYY-MM-DD') AS hoy,
                r.id AS run_id, r.status, r.origen,
                r.total_subtotal, r.total_comision, r.total_a_pagar,
                r.total_deduccion, r.total_neto,
                r.rutas_con_dato, r.rutas_sin_dato, r.rutas_fuera,
                r.gates, r.data_as_of, r.updated_at
           FROM commercial.commission_periods p
           LEFT JOIN commercial.commission_runs r
             ON r.period_id = p.id AND r.deleted_at IS NULL AND r.status <> 'anulado'
          WHERE p.tenant_id = ? AND p.anio = ? AND p.deleted_at IS NULL
          ORDER BY p.period_no`,
        [tenantId, anio],
      );
      // ⚠️ `to_char` en la lista de seleccion es gratis y evita el defecto de LC.16: pg devuelve
      // `date` como objeto Date y `String()` lo imprime en UTC, o sea con el DIA cambiado en
      // hora de Mexico. La pantalla recibe texto ya correcto, no un ISO que tenga que recortar.
      // Por lo mismo el "hoy" sale de `current_date` de la DB y no de `new Date()` del proceso.
      const periodos = rows.map((r: Record<string, unknown>) => ({
        ...r,
        total_subtotal: n0(r.total_subtotal), total_comision: n0(r.total_comision),
        total_a_pagar: n0(r.total_a_pagar), total_deduccion: n0(r.total_deduccion),
        total_neto: n0(r.total_neto),
        estado_calculo: this.estadoCalculo(r),
      }));

      // ⭐ El resumen del hueco, contado aca y no en la pantalla: cuantas quincenas ya cerraron
      // y todavia no tienen su numero. Es lo unico que hay que mirar al abrir -- si es 0, no
      // falta nada; si no, dice exactamente cuales y desde cual hay que recalcular.
      const sinCalcular = periodos
        .filter((p: Record<string, unknown>) => p.estado_calculo === 'sin_calcular')
        .map((p: Record<string, unknown>) => ({ period_id: p.period_id, period_no: p.period_no, date_to: p.date_to }));

      return { periodos, sin_calcular: sinCalcular };
    });
  }

  /**
   * CUATRO estados, no dos. `sin_calcular` y `en_curso` llegan los dos sin cifra y **no son lo
   * mismo**: al primero le falta que alguien lo calcule, al segundo le falta que termine el
   * periodo -- y pintarlos igual es lo que hacia que una quincena olvidada se viera normal.
   */
  private estadoCalculo(r: Record<string, unknown>): 'calculada' | 'sin_calcular' | 'en_curso' | 'futura' {
    if (r.run_id) return 'calculada';
    const hoy = String(r.hoy);
    if (String(r.date_from) > hoy) return 'futura';
    if (String(r.date_to) >= hoy) return 'en_curso';
    return 'sin_calcular';
  }

  async listPeriods(anio?: number) {
    return this.tk.run(async (trx) => {
      const q = trx('commercial.commission_periods')
        .whereNull('deleted_at')
        .orderBy([{ column: 'anio' }, { column: 'period_no' }]);
      if (anio) q.where({ anio });
      const periods = await q.select('*');
      const runs = await trx('commercial.commission_runs')
        .whereNull('deleted_at').whereNot('status', 'anulado')
        .select('period_id', 'id as run_id', 'status', 'total_a_pagar', 'total_neto',
          'rutas_sin_dato', 'rutas_fuera', 'gates', 'origen');
      const byPeriod = new Map(runs.map((x) => [x.period_id, x]));
      return periods.map((p) => ({ ...p, run: byPeriod.get(p.id) ?? null }));
    });
  }

  async getScale(onDate: string) {
    return this.tk.run(async (trx) => this.loadScale(trx, onDate));
  }


  /**
   * `[RD.66]` — **El tabulador, con sus escalones y su historia.** Lo consume la pantalla de
   * configuración, que hasta hoy no existía: los cuatro escalones que deciden cuánto cobra cada
   * chofer sólo se podían cambiar por SQL.
   *
   * Devuelve TODAS las versiones, no sólo la vigente: una escala versionada donde no se ve la
   * historia invita a creer que el porcentaje de una quincena vieja es el de hoy.
   */
  async listScales() {
    // [RD.92] Hoy en hora de Mexico: toISOString() es UTC y desde las 18:00 ya da manana.
    const hoy = todayMx();
    return this.tk.run(async (trx) => {
      const escalas = await trx('commercial.commission_scales')
        .whereNull('deleted_at')
        .orderBy('valid_from', 'desc')
        // [RD.C3.18] Las fechas salen en texto de la base: pg entrega un `date` como `Date`, y
        // `String(Date)` («Thu Jan 01…») dejaba `vigente` en falso para TODAS las versiones.
        .select('id', 'code', 'nombre',
          trx.raw(`to_char(valid_from, 'YYYY-MM-DD') AS valid_from`),
          trx.raw(`to_char(valid_to, 'YYYY-MM-DD') AS valid_to`),
          'familia', 'base_field', 'gate_field', 'share_supervisor_pct', 'piso_chofer_venta', 'notes');
      const ids = escalas.map((e: any) => e.id);
      const tiers = ids.length
        ? await trx('commercial.commission_scale_tiers')
          .whereIn('scale_id', ids).whereNull('deleted_at')
          .orderBy('min_amount')
          .select('scale_id', 'min_amount', 'max_amount', 'pct')
        : [];
      // El piso de lo editable: una escala nueva NO puede empezar antes de que termine lo ya
      // pagado o aprobado. Es la regla firmada: lo pagado no se recalcula nunca.
      const { rows } = await trx.raw(
        `SELECT max(p.date_to)::text AS ultimo_cerrado
           FROM commercial.commission_runs r
           JOIN commercial.commission_periods p ON p.id = r.period_id
          WHERE r.deleted_at IS NULL AND r.status IN ('pagado','aprobado')`);
      const tope = rows[0];
      return {
        escalas: escalas.map((e: any) => ({
          ...e,
          // La misma regla que `escalaVigente` (el motor): `valid_to` es el primer día que ya no rige.
          vigente: !!e.valid_from && e.valid_from <= hoy && (!e.valid_to || e.valid_to > hoy),
          tiers: tiers.filter((t: any) => t.scale_id === e.id),
        })),
        /** La primera fecha desde la que se puede estrenar una escala nueva. */
        piso_editable: tope?.ultimo_cerrado ?? null,
        hoy,
      };
    });
  }

  /**
   * `[RD.66]` — **Estrena una versión del tabulador. NUNCA pisa la vigente.**
   *
   * ⛔⛔ La regla, confirmada antes de escribir una línea: *editar crea una versión nueva, y lo
   * pagado no se recalcula jamás.* Por eso esto es un INSERT con `valid_from` más el cierre de
   * la anterior, y no un UPDATE de los escalones. Un UPDATE cambiaría **retroactivamente** lo
   * que ya se depositó: `loadScale()` elige la escala vigente a la fecha de cierre del periodo,
   * así que tocar los porcentajes de la escala en curso reescribe quincenas ya pagadas.
   *
   * Tres frenos, y ninguno es cosmético:
   *  1. `valid_from` POSTERIOR al último periodo pagado o aprobado.
   *  2. Los escalones cubren sin huecos ni traslapes, en orden, y el último sin techo — si no,
   *     una venta cae en ningún escalón y el motor paga cero sin decir por qué.
   *  3. Al menos un escalón: una escala vacía deja a todos en cero.
   *
   * `[RD.103.2]` La versión es de UNA familia (por omisión `ruta_directa`, lo que había) y cierra
   * sólo la vigente de esa familia. La primera vecinal declara cómo escalona (`gate_field:
   * 'markup'`) y su piso; las siguientes lo heredan si no lo mandan.
   */
  async createScaleVersion(
    body: {
      valid_from: string; nombre?: string; share_supervisor_pct?: number;
      tiers: { min_amount: number; max_amount: number | null; pct: number }[];
      familia?: FamiliaTabulador; gate_field?: 'venta' | 'subtotal' | 'markup';
      piso_chofer_venta?: number | null;
    },
    userId?: string,
  ) {
    const tenantId = this.tenantCtx.requireTenantId();
    const desde = String(body?.valid_from ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) {
      throw new ConflictException('Falta la fecha desde la que rige la escala nueva (YYYY-MM-DD).');
    }
    const familia = body?.familia ?? 'ruta_directa';
    if (!esFamiliaTabulador(familia)) {
      throw new ConflictException(`familia debe ser ruta_directa, vecinal o tlmk (llegó «${familia}»).`);
    }
    if (body?.gate_field != null && !['venta', 'subtotal', 'markup'].includes(body.gate_field)) {
      throw new ConflictException('gate_field es venta, subtotal o markup: sobre qué se elige el escalón.');
    }
    if (body?.piso_chofer_venta != null) {
      const p = Number(body.piso_chofer_venta);
      if (!Number.isFinite(p) || p < 0) {
        throw new ConflictException('El piso del chofer es una venta en pesos, cero o mayor.');
      }
    }
    // `[RD.100]` La parte del supervisor se configura desde la pantalla: se valida el rango.
    if (body?.share_supervisor_pct != null) {
      const s = Number(body.share_supervisor_pct);
      if (!Number.isFinite(s) || s < 0 || s > 100) {
        throw new ConflictException('La parte del supervisor es un porcentaje entre 0 y 100.');
      }
    }
    const tiers = [...(body?.tiers ?? [])].sort((a, b) => Number(a.min_amount) - Number(b.min_amount));
    if (!tiers.length) {
      throw new ConflictException('Una escala sin escalones deja a todas las rutas en cero.');
    }
    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i];
      if (!(Number(t.pct) >= 0)) throw new ConflictException(`El escalon ${i + 1} no tiene porcentaje.`);
      const ultimo = i === tiers.length - 1;
      if (ultimo && t.max_amount != null) {
        throw new ConflictException(
          'El ultimo escalon va SIN techo: con techo, una venta mayor no cae en ninguno y el motor paga cero.');
      }
      if (!ultimo) {
        if (t.max_amount == null) {
          throw new ConflictException(`El escalon ${i + 1} no es el ultimo y no puede ir sin techo.`);
        }
        if (Number(t.max_amount) <= Number(t.min_amount)) {
          throw new ConflictException(`El escalon ${i + 1} tiene el techo por debajo del piso.`);
        }
        if (Number(tiers[i + 1].min_amount) !== Number(t.max_amount)) {
          throw new ConflictException(
            `Entre el escalon ${i + 1} y el ${i + 2} hay un hueco o un traslape: uno termina en `
            + `${t.max_amount} y el siguiente empieza en ${tiers[i + 1].min_amount}. `
            + 'Una venta que caiga en medio no cobraria nada.');
        }
      }
    }

    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `SELECT max(p.date_to)::text AS ultimo_cerrado
           FROM commercial.commission_runs r
           JOIN commercial.commission_periods p ON p.id = r.period_id
          WHERE r.deleted_at IS NULL AND r.status IN ('pagado','aprobado')`);
      const tope = rows[0];
      if (tope?.ultimo_cerrado && desde <= tope.ultimo_cerrado) {
        throw new ConflictException(
          `La quincena que cierra el ${tope.ultimo_cerrado} ya esta pagada o aprobada. Una escala `
          + `que rija desde el ${desde} reescribiria lo que ya se deposito: la fecha mas temprana `
          + 'posible es el dia siguiente.');
      }
      const vigente = await this.loadScale(trx, desde, familia).catch(() => null);
      // La PRIMERA versión de una familia nueva no hereda nada: tiene que decir cómo escalona.
      // Con el `venta` por omisión, un tabulador escrito en % de markup se leería como pesos.
      if (!vigente && familia !== 'ruta_directa' && !body.gate_field) {
        throw new ConflictException(
          `Es la primera versión ${familia}: falta gate_field (venta, subtotal o markup).`);
      }
      const ins = await trx('commercial.commission_scales').insert({
        tenant_id: tenantId,
        code: vigente?.code ?? ({ ruta_directa: 'RD', vecinal: 'VEC', tlmk: 'TLMK' } as const)[familia],
        nombre: body.nombre ?? `Tabulador vigente desde ${desde}`,
        valid_from: desde,
        valid_to: null,
        familia,
        base_field: vigente?.base_field ?? 'subtotal',
        gate_field: body.gate_field ?? vigente?.gate_field ?? 'venta',
        piso_chofer_venta: body.piso_chofer_venta !== undefined
          ? body.piso_chofer_venta : (vigente?.piso_chofer_venta ?? null),
        share_supervisor_pct: body.share_supervisor_pct ?? vigente?.share_supervisor_pct ?? 0,
        notes: `Estrenada desde la pantalla de configuracion. Reemplaza a ${vigente?.id ?? '(ninguna)'}.`,
        created_by: userId ?? null,
        updated_by: userId ?? null,
      }).returning('id');
      const nuevaId = (ins?.[0] as any)?.id ?? ins?.[0];

      await trx('commercial.commission_scale_tiers').insert(tiers.map((t) => ({
        tenant_id: tenantId,
        scale_id: nuevaId,
        min_amount: t.min_amount,
        max_amount: t.max_amount,
        pct: t.pct,
        created_by: userId ?? null,
        updated_by: userId ?? null,
      })));

      // ⛔⛔ `[RD.85.0]` **LOS BONOS SE HEREDAN, Y ANTES NO.**
      //
      // Medido contra prod el 2026-10-20: `commission_bonuses` cuelga de `scale_id`, y el motor
      // los lee con `where({ scale_id: scale.id })`. Esta funcion copiaba los ESCALONES y no los
      // bonos, asi que la primera version nueva del tabulador nacia con **cero bonos**:
      //
      //     la unica escala que existe ....... 17 bonos, 4 escalones
      //     el libro pago en bonos ........... $140,800 en 20 quincenas = $7,040 por quincena
      //
      // O sea: cambiar un escalon —el acto para el que esta pantalla existe— habria dejado de
      // pagar **$7,040 por quincena**, en silencio. Y en silencio de verdad: sin error y sin
      // aviso, porque **"no hay bonos configurados" es indistinguible de "ningun bono se
      // cumplio"**. Es el mismo defecto que dejo el arqueo de caja ocho dias en cero.
      //
      // ⭐ Se copian TODOS los campos de negocio, incluidos `periodo` y `grupo`: sin `periodo`
      // un bono mensual entraria a las dos quincenas y se pagaria dos veces (`[RD.59]`), y sin
      // `grupo`/`peso_pct` el objetivo mensual perderia sus pesos y dejaria de sumar 100.
      let bonosHeredados = 0;
      if (vigente?.id) {
        const { rows: previos } = await trx.raw(
          `SELECT beneficiario, nombre, metrica, comparador, umbral, monto, route_code,
                  gate_venta_min, periodo, grupo, peso_pct, activo
             FROM commercial.commission_bonuses
            WHERE scale_id = ? AND deleted_at IS NULL`, [vigente.id]);
        if (previos.length) {
          await trx('commercial.commission_bonuses').insert(previos.map((b: Record<string, unknown>) => ({
            ...b, tenant_id: tenantId, scale_id: nuevaId,
            created_by: userId ?? null, updated_by: userId ?? null,
          })));
          bonosHeredados = previos.length;
        }
      }

      // La anterior se CIERRA, no se borra: las quincenas ya calculadas tienen que poder seguir
      // explicando con que porcentaje se pagaron.
      if (vigente?.id) {
        await trx('commercial.commission_scales')
          .where({ id: vigente.id })
          .update({ valid_to: desde, updated_by: userId ?? null, updated_at: trx.fn.now() });
      }
      this.logger.log(
        `[RD.66] escala ${nuevaId} desde ${desde}; cerrada ${vigente?.id ?? '-'}; `
        + `${bonosHeredados} bono(s) heredado(s)`);
      // ⚠️ `bonos_heredados` VIAJA y se pinta. Un 0 ahi no se dibuja como exito: significa que
      // la escala nueva no paga ningun bono, y quien la estrena tiene que verlo antes de que
      // llegue la quincena.
      return {
        id: nuevaId, valid_from: desde, cerro_a: vigente?.id ?? null,
        escalones: tiers.length, bonos_heredados: bonosHeredados,
      };
    });
  }

  /** El universo derivado, con el veredicto de cada ruta. Lo consume la pantalla de config. */
  async listUniverse() {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `SELECT * FROM analytics.v_rd_commission_universe
          WHERE tenant_id = ? ORDER BY comisiona DESC, veredicto, route_code`, [tenantId]);
      return rows;
    });
  }

  // ── El calculo ───────────────────────────────────────────────────────────────────────

  async computeRun(periodId: string, opts: ComputeRunOptions = {}) {
    if (!periodId) throw new BadRequestException('periodId requerido');
    const tenantId = this.tenantCtx.requireTenantId();

    return this.tk.run(async (trx) => {
      // ⛔ `to_char` en la DB, NO `String(fila.date_to).slice(0, 10)` en JS. pg entrega un `date`
      // como objeto `Date`, y `String(Date)` da "Wed Oct 07 2026 ...": el recorte devolvia
      // **"Wed Oct 07"** y la consulta de la escala moria con `invalid input syntax for type
      // date`. No era deuda latente -- el motor nunca habia calculado nada en prod, asi que la
      // primera vez que corrio de verdad (2026-10-07 20:05) fue la primera vez que se vio.
      // Es el mismo defecto de LC.16, y por eso `board()` ya traia sus fechas con `to_char`.
      const { rows: [period] } = await trx.raw(
        `SELECT id, anio, period_no,
                to_char(date_from, 'YYYY-MM-DD') AS date_from,
                to_char(date_to,   'YYYY-MM-DD') AS date_to,
                to_char(pay_date,  'YYYY-MM-DD') AS pay_date,
                -- El "hoy" sale de la DB, no de new Date(): toISOString() es UTC, asi que entre
                -- las 18:00 y la medianoche de Mexico adelanta el dia y una quincena que cierra
                -- HOY se habria dado por cerrada seis horas antes. Es [RD.1] otra vez.
                -- (sin acentos graves: esto vive dentro de un template literal de JS)
                to_char(current_date, 'YYYY-MM-DD') AS hoy
           FROM commercial.commission_periods
          WHERE id = ? AND deleted_at IS NULL`,
        [periodId],
      );
      if (!period) throw new NotFoundException(`Periodo ${periodId} no existe`);

      const from: string = period.date_from;
      const to: string = period.date_to;
      const hoy: string = period.hoy;

      // ⛔ **Una quincena que todavia corre NO se guarda**, y el freno va ACA -- antes de
      // calcular, no despues. Una corrida es un valor congelado: se escribe una vez, con el
      // periodo ya cerrado. La version anterior la guardaba como `en_curso` y la reescribia
      // cada 30 min, o sea que la fila cambiaba sola: lo contrario de lo que una cifra de
      // nomina tiene que ser.
      // ⚠️ `dryRun` SI pasa: la vista previa es justamente para mirar como va el periodo
      // abierto, y no deja fila. Poner el freno despues del calculo costaba los 8.5 s enteros
      // para terminar rechazando.
      if (!opts.dryRun && to > hoy) {
        throw new ConflictException(
          `La quincena ${period.anio}-${period.period_no} cierra el ${to} y todavia corre: `
          + 'una corrida se escribe una sola vez, con el periodo cerrado. Usa la vista previa.',
        );
      }

      const scale = await this.loadScale(trx, to);
      const [tiers, bonuses, universo, ventas, deducciones, dataAsOf] = await Promise.all([
        trx('commercial.commission_scale_tiers')
          .where({ scale_id: scale.id }).whereNull('deleted_at')
          .orderBy('min_amount').select<Tier[]>('min_amount', 'max_amount', 'pct'),
        // ⛔⛔ `[RD.59]` Los DOS filtros son obligatorios y ninguno es cosmético.
        //  · `periodo = 'quincena'`: esta corrida es quincenal, y desde RD.59 la tabla también
        //    guarda bonos MENSUALES (el objetivo). Sin el filtro, un bono del mes entraría a
        //    las dos quincenas y se pagaría DOS VECES, en silencio — medido contra prod: el
        //    motor vería 17 bonos donde hoy ve 14.
        //  · `activo`: un bono apagado existe para conservar su configuración, no para pagar.
        //    Los tres criterios del objetivo nacen apagados justamente así.
        trx('commercial.commission_bonuses')
          .where({ scale_id: scale.id, periodo: 'quincena', activo: true })
          .whereNull('deleted_at')
          .select<Bonus[]>('beneficiario', 'nombre', 'metrica', 'comparador', 'umbral', 'monto',
            'route_code', 'gate_venta_min'),
        // `[RD.84.0]` El padron VIGENTE en la quincena, no el de hoy.
        this.universo(trx, tenantId, from, to),
        this.ventaPorRuta(trx, tenantId, from, to),
        this.deducciones(trx, tenantId, to),
        this.frescura(trx, tenantId),
      ]);

      if (!tiers.length) throw new ConflictException(`La escala ${scale.code} no tiene escalones`);
      if (!universo.length) throw new ConflictException('El universo de rutas vino vacio');

      // ⭐ `[RD.103.2]` Un tabulador POR FAMILIA. Ruta Directa sigue siendo obligatoria (arriba);
      // una familia sin versión vigente NO tumba la corrida ni cae al tabulador RD: sus rutas
      // salen `sin_tabulador`, declaradas (ADR-056). Antes, una vecinal dada de alta en «Quién
      // cobra» se pagaba con el tabulador RD sin aviso.
      const reglas = new Map<FamiliaTabulador, ReglaFamilia>([['ruta_directa', { scale, tiers, bonuses }]]);
      const otras = new Set(universo.filter((u) => u.comisiona && u.familia !== 'ruta_directa').map((u) => u.familia));
      for (const familia of otras) {
        const s = await escalaVigente(trx, { familia, onDate: to });
        if (!s) continue;
        const [t, b] = await Promise.all([
          trx('commercial.commission_scale_tiers')
            .where({ scale_id: s.id }).whereNull('deleted_at')
            .orderBy('min_amount').select<Tier[]>('min_amount', 'max_amount', 'pct'),
          trx('commercial.commission_bonuses')
            .where({ scale_id: s.id, periodo: 'quincena', activo: true })
            .whereNull('deleted_at')
            .select<Bonus[]>('beneficiario', 'nombre', 'metrica', 'comparador', 'umbral', 'monto',
              'route_code', 'gate_venta_min'),
        ]);
        if (t.length) reglas.set(familia, { scale: s, tiers: t, bonuses: b });
      }

      const ventaMap = new Map(ventas.map((v) => [v.route_code, v]));
      const lines: CommissionLine[] = [];
      const fuera: { route_code: string; veredicto: string; route_kind: string | null;
        subtotal: number | null; venta: number | null }[] = [];
      // Cobertura contada en el bucle, no deducida despues: "no vendio" y "no paga" son dos
      // cosas distintas y deducirlas de las lineas ya las habia confundido una vez.
      let conDato = 0;
      let sinDato = 0;

      // ⭐ `[RD.23]` La mediana de dias por plaza: cuantos dias trabajaron las rutas HERMANAS en
      // este mismo periodo. Es el unico patron con el que comparar a una ruta sin inventar un
      // calendario -- los domingos, los puentes y los dias que la plaza entera no salio quedan
      // afuera solos, porque le pasan a todas. Se calcula por PLAZA y no global: Padre Hidalgo
      // y Canindo no comparten ni el calendario ni el sistema que los alimenta.
      const diasPorPlaza = new Map<string, number[]>();
      for (const cfg of universo) {
        if (!cfg.comisiona) continue;
        const v = ventaMap.get(cfg.route_code);
        if (!v) continue;
        const pl = cfg.plaza_o_zona ?? '—';
        if (!diasPorPlaza.has(pl)) diasPorPlaza.set(pl, []);
        (diasPorPlaza.get(pl) as number[]).push(v.dias);
      }
      const medianaDias = new Map<string, number>();
      for (const [pl, ds] of diasPorPlaza) {
        const s = [...ds].sort((a, b) => a - b);
        medianaDias.set(pl, s[Math.floor(s.length / 2)]);
      }
      const esperados = (cfg: RutaUniverso) => medianaDias.get(cfg.plaza_o_zona ?? '—') ?? null;

      for (const cfg of universo) {
        const v = ventaMap.get(cfg.route_code) ?? null;

        // ── Lo que NO comisiona sale igual, con su motivo. Antes se caia sin aparecer. ──
        if (!cfg.comisiona) {
          if (v) fuera.push({ route_code: cfg.route_code, veredicto: cfg.veredicto,
            route_kind: cfg.route_kind, subtotal: r2(v.subtotal), venta: r2(v.venta) });
          lines.push(this.emptyLine(cfg, 'chofer', cfg.veredicto, esperados(cfg), v ?? undefined));
          continue;
        }

        // Sin fuente NO es cero: es un hueco declarado. Publicar $0 se leeria como
        // "vendio nada" en vez de "no sabemos" (FASE_RD §2.4).
        if (!v) {
          sinDato++;
          lines.push(this.emptyLine(cfg, 'chofer', 'sin_dato_en_la_fuente', esperados(cfg)));
          lines.push(this.emptyLine(cfg, 'supervisor', 'sin_dato_en_la_fuente', esperados(cfg)));
          continue;
        }
        conDato++;

        const { markup, margen } = this.razones(v);
        const regla = reglas.get(cfg.familia);
        if (!regla) {
          lines.push(this.emptyLine(cfg, 'chofer', 'sin_tabulador', esperados(cfg), v, markup, margen));
          lines.push(this.emptyLine(cfg, 'supervisor', 'sin_tabulador', esperados(cfg), v, markup, margen));
          continue;
        }
        const esc = regla.scale;
        const conEscala = (l: CommissionLine): CommissionLine => ({ ...l, scale_id: esc.id });
        // [RD.103.2] Ruta Directa escalona por venta; la vecinal, por markup y con piso del chofer.
        const decision = decidirEscalon(esc, regla.tiers, v, markup);

        if (!decision.paga) {
          lines.push(conEscala(this.emptyLine(cfg, 'chofer', decision.motivo, esperados(cfg), v, markup, margen)));
          lines.push(conEscala(this.emptyLine(cfg, 'supervisor', decision.motivo, esperados(cfg), v, markup, margen)));
          continue;
        }

        const pct = decision.pct;
        const comisionTotal = decision.base * (pct / 100);
        const comisionSupervisor = comisionTotal * (Number(esc.share_supervisor_pct) / 100);
        const comisionChofer = comisionTotal - comisionSupervisor;

        const bonosChofer = this.matchBonuses(regla.bonuses, 'chofer', cfg.route_code, v.venta, markup);
        const bonosSuper = this.matchBonuses(regla.bonuses, 'supervisor', cfg.route_code, v.venta, markup);
        const sum = (bs: { monto: number }[]) => bs.reduce((s, b) => s + b.monto, 0);
        const veredictoBono = this.veredictoBono(v, bonosSuper.length > 0);
        const nomina = Number(cfg.nomina_banco ?? 0);

        const comun = {
          subtotal: r2(v.subtotal), venta: r2(v.venta),
          costo: v.costo === null ? null : r2(v.costo),
          cogs_ruta: v.cogs_ruta === null ? null : r2(v.cogs_ruta),
          cogs_erp: v.cogs_erp === null ? null : r2(v.cogs_erp),
          markup_sobre_costo_pct: markup === null ? null : r2(markup),
          margen_sobre_venta_pct: margen === null ? null : r2(margen),
          fuentes: v.fuentes, costo_veredicto: v.costo_veredicto,
          dias_multifuente: v.dias_multifuente,
          dias_con_venta: v.dias, dias_esperados: esperados(cfg),
          zona: cfg.plaza_o_zona,
          pct_aplicado: pct, motivo_no_pago: null,
          scale_id: esc.id,
        };

        // [RD.103.2] El piso es SOLO del chofer: en el libro vecinal el supervisor cobra aunque el
        // chofer quede en «NO APLICA». Bajo el piso, el chofer no cobra ni se le resta la nomina.
        if (decision.chofer_bajo_piso) {
          lines.push(conEscala(this.emptyLine(cfg, 'chofer', 'bajo_piso', esperados(cfg), v, markup, margen)));
        } else {
          // [RD.C1.0b] El piso de cero que el libro SI tiene (48 de sus 304 lineas lo tocaron) y
          // el motor no tenia. La deduccion que no cupo se publica, no se pierde.
          const pago = pagoDelChofer(comisionChofer, sum(bonosChofer), nomina);
          lines.push({
            ...comun,
            route_code: cfg.route_code, beneficiario: 'chofer', chofer_nombre: cfg.chofer_nombre,
            comision: r2(comisionChofer), bonos: r2(sum(bonosChofer)), bonos_detalle: bonosChofer,
            bono_veredicto: bonosChofer.length ? 'arbitrado' : null,  // el del chofer va por VENTA
            nomina_banco: r2(nomina),
            deduccion_status: pago.deduccion_status,
            a_pagar: pago.a_pagar,
          });
        }

        // ⚠️ La linea del supervisor trae la CONTRIBUCION de esta ruta (`nomina_banco = 0`).
        // Su deduccion es por PERSONA y agregada sobre sus rutas -- no se reparte entre rutas,
        // porque esa regla el Excel no la tiene. El neto por persona se arma abajo y ahora SI
        // entra en el total.
        lines.push({
          ...comun,
          route_code: cfg.route_code, beneficiario: 'supervisor',
          supervisor_nombre: cfg.supervisor_nombre,
          comision: r2(comisionSupervisor), bonos: r2(sum(bonosSuper)), bonos_detalle: bonosSuper,
          bono_veredicto: veredictoBono,
          nomina_banco: 0, deduccion_status: null,  // se resuelve al armar el neto por persona
          a_pagar: r2(comisionSupervisor + sum(bonosSuper)),
        });
      }

      const beneficiarios = this.netoPorPersona(lines, universo, deducciones);
      const totals = this.totales(lines, universo, beneficiarios, fuera, conDato, sinDato);
      const gates = this.compuertas(hoy, to, totals, dataAsOf, lines, beneficiarios);
      const bloquea = gates.some((g) => g.estado === 'bloquea');

      // El estado por persona vuelve a las lineas para que la pantalla no tenga que cruzarlo.
      const statusPorSuper = new Map(beneficiarios
        .filter((b) => b.beneficiario === 'supervisor').map((b) => [b.nombre, b.deduccion_status]));
      for (const l of lines) {
        if (l.beneficiario === 'supervisor' && l.supervisor_nombre) {
          l.deduccion_status = statusPorSuper.get(l.supervisor_nombre) ?? 'no_aplica';
        }
      }

      const payload = {
        period: { id: period.id, anio: period.anio, period_no: period.period_no,
          date_from: from, date_to: to, pay_date: period.pay_date },
        scale: { id: scale.id, code: scale.code, base_field: scale.base_field,
          gate_field: scale.gate_field, share_supervisor_pct: Number(scale.share_supervisor_pct) },
        // [RD.103.2] Con qué tabulador se calculó cada familia; `scale` arriba es el de Ruta Directa.
        escalas: [...reglas.entries()].map(([familia, r]) => ({
          familia, id: r.scale.id, code: r.scale.code, base_field: r.scale.base_field,
          gate_field: r.scale.gate_field, share_supervisor_pct: Number(r.scale.share_supervisor_pct),
          piso_chofer_venta: r.scale.piso_chofer_venta == null ? null : Number(r.scale.piso_chofer_venta),
        })),
        ...totals,
        data_as_of: dataAsOf,
        gates,
        beneficiarios,
        fuera,
        lines,
      };
      if (opts.dryRun) return { ...payload, run_id: null, status: 'dry-run' as const };

      // Llegar aca ya implica periodo cerrado: el freno de arriba lo garantiza. `en_curso`
      // desaparece del universo de estados que este metodo produce.
      const status = bloquea ? 'bloqueada' : 'borrador';
      const runId = await this.persist(trx, tenantId, period, scale, totals, lines,
        { ...opts, status, gates, dataAsOf });
      this.logger.log(
        `Corrida ${runId} [${status}] periodo ${period.anio}-${period.period_no} - ` +
        `${totals.rutas_con_dato} con dato / ${totals.rutas_sin_dato} sin / ${totals.rutas_fuera} fuera - ` +
        `bruto $${totals.total_a_pagar} neto $${totals.total_neto} - ` +
        `${gates.filter((g) => g.estado !== 'pasa').map((g) => `${g.gate}:${g.estado}`).join(' ') || 'todas las compuertas pasan'}`,
      );
      return { ...payload, run_id: runId, status };
    });
  }

  async getRun(runId: string) {
    return this.tk.run(async (trx) => {
      const run = await trx('commercial.commission_runs')
        .where({ id: runId }).whereNull('deleted_at').first();
      if (!run) throw new NotFoundException(`Corrida ${runId} no existe`);
      const [period, lines] = await Promise.all([
        trx('commercial.commission_periods').where({ id: run.period_id }).first(),
        trx('commercial.commission_run_lines').where({ run_id: runId }).whereNull('deleted_at')
          .orderBy([{ column: 'route_code' }, { column: 'beneficiario' }]).select('*'),
      ]);
      // ⚠️ pg devuelve `numeric` como STRING y el repo no fija `setTypeParser`. Sin esto la
      // corrida guardada se ve distinta de su vista previa (`0` -> `"0.00"`, que es truthy, y
      // `3.75` -> `"3.7500"`): la pantalla con la que se cuadra no seria la que queda.
      return { ...run, period, lines: lines.map((l) => this.numerizar(l)) };
    });
  }

  /**
   * `[RD.111]` **El desglose de UNA ruta en UN periodo**: con qué tabulador se decidió su
   * porcentaje, qué bonos tenía al alcance y la venta día por día.
   *
   * ⭐ Lee la MISMA fuente que el motor (`v_rd_commission_sales`), no la de «Ventas por ruta»:
   * aquella usa otro código de ruta y otro universo, y un desglose que no suma a la comisión
   * que explica es peor que no tenerlo. La suma de los días se compara en la pantalla contra la
   * línea congelada: si la fuente cambió desde que se calculó, se DICE, no se esconde.
   *
   * La explicación de la línea (escalón → % → parte del chofer → bonos → nómina) la arma la
   * pantalla con la línea que ya tiene y estos escalones: no hay una segunda copia de la regla.
   */
  async desgloseRuta(routeCode: string, periodId: string, scaleId: string | null): Promise<DesgloseRuta> {
    const route = this.rutaValida(routeCode);
    if (!periodId) throw new BadRequestException('period_id requerido');
    return this.tk.run(async (trx) => {
      const { rows: [period] } = await trx.raw(
        `SELECT id, anio, period_no, to_char(date_from, 'YYYY-MM-DD') AS date_from,
                to_char(date_to, 'YYYY-MM-DD') AS date_to
           FROM commercial.commission_periods WHERE id = ? AND deleted_at IS NULL`, [periodId]);
      if (!period) throw new NotFoundException(`Periodo ${periodId} no existe`);
      // ⚠️ Las líneas calculadas antes de `[RD.103.2]` no guardaron con qué tabulador se hicieron
      // (`scale_id` nulo: toda la Q21). Entonces se usa el vigente al CIERRE para la familia de la
      // ruta —el mismo que eligió el motor— y se DECLARA en `escala_origen`, porque una versión
      // insertada después con efecto retroactivo lo haría distinto.
      let escalaOrigen: 'linea' | 'vigente_al_cierre' | null = null;
      let scale: Record<string, unknown> | undefined;
      if (scaleId) {
        scale = await trx('commercial.commission_scales').where({ id: scaleId }).whereNull('deleted_at')
          .first('id', 'code', 'familia', 'base_field', 'gate_field', 'share_supervisor_pct', 'piso_chofer_venta');
        if (scale) escalaOrigen = 'linea';
      } else {
        const cfg = await trx('commercial.commission_route_config').where({ route_code: route }).whereNull('deleted_at')
          .orderBy('activo', 'desc').first('familia');
        const familia = esFamiliaTabulador(cfg?.familia) ? cfg.familia : 'ruta_directa';
        scale = await escalaVigente(trx, { familia, onDate: period.date_to }) as Record<string, unknown> | undefined;
        if (scale) escalaOrigen = 'vigente_al_cierre';
      }
      const [tiers, bonos, dias] = await Promise.all([
        scale
          ? trx('commercial.commission_scale_tiers').where({ scale_id: scale['id'] }).whereNull('deleted_at')
            .orderBy('min_amount').select<Tier[]>('min_amount', 'max_amount', 'pct')
          : Promise.resolve([] as Tier[]),
        scale
          ? trx('commercial.commission_bonuses')
            .where({ scale_id: scale['id'], periodo: 'quincena', activo: true, beneficiario: 'chofer' })
            .whereNull('deleted_at')
            .where((q: Knex.QueryBuilder) => q.whereNull('route_code').orWhere('route_code', route))
            .orderBy('umbral').select('nombre', 'metrica', 'comparador', 'umbral', 'monto', 'route_code', 'gate_venta_min')
          : Promise.resolve([]),
        trx.raw(
          `SELECT to_char(business_date, 'YYYY-MM-DD') AS dia, venta::float8 AS venta,
                  subtotal::float8 AS subtotal, tickets, fuentes_dia
             FROM analytics.v_rd_commission_sales
            WHERE route_code = ? AND business_date BETWEEN ?::date AND ?::date
            ORDER BY business_date`, [route, period.date_from, period.date_to]).then((r: { rows: unknown[] }) => r.rows),
      ]);
      const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));
      return {
        route_code: route,
        period,
        escala: scale ? {
          id: String(scale['id']), code: String(scale['code']), familia: String(scale['familia']),
          base_field: String(scale['base_field']), gate_field: String(scale['gate_field']),
          share_supervisor_pct: Number(scale['share_supervisor_pct']),
          piso_chofer_venta: num(scale['piso_chofer_venta']),
          origen: escalaOrigen,
          escalones: tiers.map((t) => ({ min_amount: Number(t.min_amount), max_amount: num(t.max_amount), pct: Number(t.pct) })),
        } : null,
        bonos: (bonos as Record<string, unknown>[]).map((b) => ({
          nombre: String(b['nombre']), metrica: String(b['metrica']), comparador: String(b['comparador']),
          umbral: Number(b['umbral']), monto: Number(b['monto']),
          solo_esta_ruta: b['route_code'] !== null, gate_venta_min: num(b['gate_venta_min']),
        })),
        dias,
      };
    });
  }

  /**
   * `[RD.111]` Los tickets de una ruta en UN día, cada uno con sus renglones — el último nivel
   * del desglose. Misma fuente y misma aritmética que `v_rd_route_daily` (por eso la suma de los
   * tickets es la venta del día que usó el motor, comprobado en la 21 y la 501 de Q22 al
   * centavo): en el envío desde la camioneta (`push`) y en Kepler vecinal el importe YA trae
   * impuestos; en Wincaja el importe es sin impuestos y la venta se le suma.
   *
   * ⚠️ El subtotal (sin IVA/IEPS) por renglón NO se calcula aquí: lo deriva la vista por día con
   * la tasa de Kepler, y copiar esa regla dejaría dos versiones. Por renglón va el importe.
   */
  async desgloseTickets(routeCode: string, dia: string): Promise<DesgloseTickets> {
    const route = this.rutaValida(routeCode);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia ?? '')) throw new BadRequestException('dia debe ser YYYY-MM-DD');
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `SELECT source, consecutivo, doc_ref, cliente, hora, forma_pago_desc,
                sku, producto, unidad, qty::float8 AS qty, precio_unitario::float8 AS precio_unitario,
                importe::float8 AS importe,
                (CASE WHEN source IN ('push', 'kepler_vecinal') THEN importe
                      ELSE importe * (1 + coalesce(iva, 0) / 100.0 + coalesce(ieps, 0) / 100.0) END)::float8 AS venta
           FROM analytics.v_route_sales_lines
          WHERE source_branch = ? AND business_date = ?::date
          ORDER BY consecutivo, sku`, [route, dia]);
      const porTicket = new Map<string, {
        clave: string; source: string; consecutivo: string; doc_ref: string | null; cliente: string | null;
        hora: string | null; forma_pago: string | null; venta: number; renglones: unknown[];
      }>();
      for (const r of rows) {
        const clave = `${r.source}|${r.consecutivo}`;
        let t = porTicket.get(clave);
        if (!t) {
          t = { clave, source: r.source, consecutivo: r.consecutivo, doc_ref: r.doc_ref, cliente: r.cliente,
            hora: r.hora, forma_pago: r.forma_pago_desc, venta: 0, renglones: [] };
          porTicket.set(clave, t);
        }
        t.venta += Number(r.venta) || 0;
        t.renglones.push({ sku: r.sku, producto: r.producto, unidad: r.unidad, qty: r.qty,
          precio_unitario: r.precio_unitario, importe: r.importe, venta: r.venta });
      }
      const tickets = [...porTicket.values()].map((t) => ({ ...t, venta: Math.round(t.venta * 100) / 100 }));
      return { route_code: route, dia, tickets };
    });
  }

  private rutaValida(routeCode: string): string {
    const r = (routeCode ?? '').trim();
    if (!/^[A-Za-z0-9-]{1,20}$/.test(r)) throw new BadRequestException('route_code inválido');
    return r;
  }

  /**
   * borrador|bloqueada -> aprobado -> pagado. No se salta pasos y no se revive lo anulado.
   *
   * ⭐ `[RD.101]` (D6) — **nadie aprueba lo que calculó.** Quien calculó es `created_by` de la
   * corrida: recalcular borra y vuelve a insertar, así que es siempre el ÚLTIMO que calculó. La
   * corrida que deja el cron (`created_by` nulo) la aprueba cualquiera con APROBAR. Vale también
   * para el god-mode: el permiso lo saltea el superadmin, esta regla no.
   *
   * `puedeDesaprobar`: anular una corrida APROBADA deshace la aprobación, y eso es de quien
   * aprueba (APROBAR), no de quien calcula. Lo resuelve el controlador desde el request.
   */
  async setStatus(
    runId: string,
    status: 'aprobado' | 'pagado' | 'anulado',
    opts: {
      puedeDesaprobar?: boolean;
      /**
       * `[RD.C1.7]` Corre en la MISMA transacción, después del cambio de estado: si falla, el cambio se deshace.
       * Al aprobar, encola las solicitudes de gasto; al anular, frena si ya hay solicitudes pedidas.
       */
      alCambiar?: (trx: Knex.Transaction, status: 'aprobado' | 'pagado' | 'anulado') => Promise<unknown>;
    } = {},
  ): Promise<CorridaConLineas> {
    const userId = this.tenantCtx.get()?.userId ?? null;
    return this.tk.run(async (trx) => {
      const run = await trx('commercial.commission_runs')
        .where({ id: runId }).whereNull('deleted_at').first();
      if (!run) throw new NotFoundException(`Corrida ${runId} no existe`);
      const permitido: Record<string, string[]> = {
        // ⭐ Una quincena que todavia corre no se aprueba ni se anula a mano: el cron la
        // reemplaza sola cada 30 min y, al cerrar el periodo, pasa a borrador con el dato
        // completo. Dejarla aprobable seria poder pagar media quincena.
        en_curso: [],
        borrador: ['aprobado', 'anulado'],
        // ⭐ Una corrida bloqueada NO se aprueba: se anula y se vuelve a calcular con el
        // motivo resuelto. Si se pudiera aprobar, la compuerta seria decorativa.
        bloqueada: ['anulado'],
        aprobado: ['pagado', 'anulado'],
        pagado: [],
        anulado: [],
      };
      if (!permitido[run.status]?.includes(status)) {
        const extra = run.status === 'bloqueada'
          ? ` Compuertas que bloquean: ${(run.gates ?? []).filter((g: Gate) => g.estado === 'bloquea').map((g: Gate) => g.gate).join(', ') || '(sin detalle)'}.`
          : '';
        throw new ConflictException(`No se puede pasar de "${run.status}" a "${status}".${extra}`);
      }
      if (status === 'aprobado' && run.created_by && run.created_by === userId) {
        throw new ForbiddenException(
          'Tú calculaste esta corrida: la aprueba otra persona. Calcula Comercial, aprueba '
          + 'Dirección, paga Finanzas.');
      }
      // ⛔⛔ `[RD.C1.3]` **Una corrida sin NETO MEDIDO no se firma.**
      //
      // El candado va sobre las LINEAS, no sobre `total_neto IS NULL`. La diferencia no es
      // estilo: la corrida del 8->21-oct publica `total_neto = 51,522.93` --identico al bruto--
      // con sus 11 lineas de supervisor en `sin_configurar` y la compuerta guardada en verde
      // (`[RD.C1.3b]`). Mirando el total, esa corrida se aprueba; mirando la linea, no. Es la
      // misma leccion de `[RD.91]`: el total es un derivado, la linea es el hecho.
      //
      // ⚠️ `tope_piso` NO bloquea: ahi la deduccion SI se midio y lo que no cupo esta declarado.
      if (status === 'aprobado') {
        const sinMedir: { nombre: string | null }[] = await trx('commercial.commission_run_lines')
          .where({ run_id: runId }).whereNull('deleted_at')
          .where('deduccion_status', 'sin_configurar')
          .distinct({ nombre: 'beneficiario_nombre' });
        if (sinMedir.length) {
          const quienes = sinMedir.map((x) => x.nombre).filter(Boolean) as string[];
          throw new ConflictException(
            `No se puede aprobar: el neto no está medido. Falta la deducción de `
            + `${sinMedir.length} persona(s)`
            + `${quienes.length ? `: ${quienes.join(' · ')}` : ''}. `
            + 'Cárgala en «Quién cobra» y vuelve a calcular la corrida.');
        }
      }
      if (status === 'anulado' && run.status === 'aprobado' && !opts.puedeDesaprobar) {
        throw new ForbiddenException(
          'La corrida ya está aprobada: anularla deshace la aprobación y eso lo hace quien aprueba '
          + '(COMMERCIAL_COMMISSIONS_APROBAR).');
      }
      const patch: Record<string, unknown> = { status, updated_at: trx.fn.now(), updated_by: userId };
      if (status === 'aprobado') { patch.approved_at = trx.fn.now(); patch.approved_by = userId; }
      if (status === 'pagado') { patch.paid_at = trx.fn.now(); patch.paid_by = userId; }
      // `[RD.C1.6]` Sin el visto bueno de Prevención, el disparador de la base rechaza el paso a
      // `aprobado` (o si aprueba quien revisó). Su texto ya está en llano: se devuelve tal cual, como 409.
      try {
        await trx('commercial.commission_runs').where({ id: runId }).update(patch);
      } catch (e) {
        const motivo = rechazoDeRevision(e);
        if (motivo) throw new ConflictException(motivo);
        throw e;
      }
      if (opts.alCambiar) await opts.alCambiar(trx as Knex.Transaction, status);
      return this.getRunInTrx(trx, runId);
    });
  }

  // ── Internos ─────────────────────────────────────────────────────────────────────────

  /** La de Ruta Directa salvo que se pida otra familia: es la que la corrida exige (`[RD.103.2]`). */
  private async loadScale(
    trx: Knex | Knex.Transaction, onDate: string, familia: FamiliaTabulador = 'ruta_directa',
  ): Promise<EscalaFila> {
    const scale = await escalaVigente(trx, { familia, onDate });
    if (!scale) throw new NotFoundException(`No hay escala de comision ${familia} vigente al ${onDate}`);
    return scale;
  }

  /** El universo DERIVADO. `analytics.*` no lleva RLS -> filtro de tenant explicito. */
  /**
   * `[RD.84.0]` El universo **vigente en el periodo**, no el de hoy.
   *
   * ⛔ **El defecto que esto cierra, medido contra prod el 2026-10-20.** La vista resuelve
   * `comisiona = (está en config AND activo)` — **sin fecha** — y este método la consumía sin
   * pasarle el periodo. Con la baja de las rutas 321/322 ya aplicada (`activo_hasta =
   * 2026-07-15`), recalcular las quincenas en que SÍ eran Ruta Directa daba:
   *
   *     el libro les pagó ........ 5 quincenas con pago, $19,096.84
   *     el motor, hoy ............                   $0.00
   *
   * O sea: **una baja correcta reescribía la historia**. Y `recalculate-from` es el único
   * camino que el módulo tiene para escribir, así que no era hipotético.
   *
   * ⭐ **La regla vive acá y no en la vista**, a propósito: una vista no toma parámetros, y
   * congelarle una fecha adentro la volvería mentira para los otros ocho consumidores — que
   * preguntan por el universo **de hoy**, que es lo correcto para ellos.
   *
   * ⚠️ `activo = false` **sin** `activo_hasta` no comisiona en ningún periodo: una baja sin
   * fecha es una baja de la que no sabemos desde cuándo, y pagar sobre un «no sabemos» es lo
   * que ADR-056 prohíbe. Es además el comportamiento que ya había.
   */
  private async universo(
    trx: Knex.Transaction, tenantId: string, from: string, to: string,
  ): Promise<RutaUniverso[]> {
    const { rows } = await trx.raw(
      `SELECT u.route_code, u.route_kind, u.plaza_o_zona,
              u.nomina_banco, u.chofer_nombre, u.supervisor_nombre,
              -- [RD.103.2] la familia la declara la fila de «Quién cobra», no el código (D-V2)
              COALESCE(c.familia, 'ruta_directa') AS familia,
              v.vigente AS comisiona,
              -- El veredicto sigue a la vigencia DEL PERIODO. Sin esto, la 321 saldría
              -- 'config_inactiva' en una quincena que sí comisionó, y la pantalla publicaría
              -- un motivo de exclusión para una línea que SÍ paga.
              CASE WHEN v.vigente THEN 'comisiona'
                   WHEN u.veredicto = 'comisiona' THEN 'config_inactiva'
                   ELSE u.veredicto END AS veredicto
         FROM analytics.v_rd_commission_universe u
         LEFT JOIN commercial.commission_route_config c
                ON c.tenant_id = u.tenant_id
               AND c.route_code = u.route_code
               AND c.deleted_at IS NULL
         CROSS JOIN LATERAL (
           SELECT (c.route_code IS NOT NULL
                   AND (c.activo_desde IS NULL OR c.activo_desde <= ?::date)
                   AND (c.activo
                        OR (c.activo_hasta IS NOT NULL AND c.activo_hasta >= ?::date))
                  ) AS vigente
         ) v
        WHERE u.tenant_id = ? ORDER BY u.route_code`, [to, from, tenantId]);
    return rows as RutaUniverso[];
  }

  /**
   * El periodo de cada ruta. Dos consultas al grano de dia y el pliegue aca (ver `SQL_VENTA_DIA`).
   *
   * ⭐ El pliegue hace **dos cosas que el agregado anterior hacia mal**:
   *  · `subtotal_con_costo` suma SOLO los dias que tienen costo, para que el markup tenga
   *    numerador y denominador sobre el mismo universo. Medido en prod: con la forma vieja la
   *    quincena 13 publica markups de **368%, 302%, 550%** en PH -- el ledger del embarque
   *    arranca el 15-jul y el periodo es de junio, asi que un COGS de dos dias se divide contra
   *    el subtotal de doce. El umbral del bono del supervisor de PH es 25%.
   *  · el peor veredicto de costo se elige por `ORDEN_COSTO`, no por `min()` alfabetico.
   */
  private async ventaPorRuta(trx: any, tenantId: string, from: string, to: string): Promise<VentaRuta[]> {
    const [venta, costo] = await Promise.all([
      trx.raw(SQL_VENTA_DIA, [tenantId, from, to]),
      trx.raw(SQL_COSTO_DIA, [tenantId, from, to]),
    ]);
    // El costo del dia, indexado para el pliegue. Clave: ruta + fecha.
    const k = (r: string, d: unknown) => `${r}|${String(d).slice(0, 10)}`;
    const costoDia = new Map<string, any>();
    for (const c of costo.rows) costoDia.set(k(c.route_code, c.business_date), c);

    const acc = new Map<string, VentaRuta>();
    for (const v of venta.rows) {
      // ⛔ `[RD.96]` El acumulador del PEOR veredicto arranca en el MEJOR (`dos_fuentes`). Arrancaba
      // en `sin_costo` —que ES el peor— y la regla de abajo sólo lo cambia por uno todavía peor:
      // quedaba `sin_costo` para siempre. Q21 lo publicaba en 22 de 22 renglones con la fuente
      // diciendo dos_fuentes / una_fuente_embarque en todos sus días.
      const cur = acc.get(v.route_code) ?? {
        route_code: v.route_code, subtotal: 0, venta: 0, subtotal_con_costo: 0,
        costo: 0, cogs_ruta: 0, cogs_erp: 0,
        fuentes: '', costo_veredicto: ORDEN_COSTO[ORDEN_COSTO.length - 1], dias: 0, dias_con_costo: 0,
        dias_cogs_parcial: 0, dias_multifuente: 0, _fuentes: new Set<string>(),
      } as VentaRuta & { _fuentes: Set<string> };
      const c = costoDia.get(k(v.route_code, v.business_date));
      // Precedencia del costo del DIA: la cuenta del camion, el ERP, y al final el inestable.
      // [RD.103.2] La vecinal no tiene embarque ni ERP de ruta: su costo es cantidad x kdii.c77.
      const costoDelDia = c?.cogs_ruta ?? c?.cogs_erp ?? v.costo_wincaja ?? v.costo_vecinal ?? null;

      cur.dias++;
      cur.subtotal += Number(v.subtotal) || 0;
      cur.venta += Number(v.venta) || 0;
      if (v.dia_multifuente) cur.dias_multifuente++;
      if (v.fuentes_dia) for (const f of String(v.fuentes_dia).split('+')) (cur as any)._fuentes.add(f);
      if (costoDelDia !== null && costoDelDia !== undefined) {
        cur.dias_con_costo++;
        cur.subtotal_con_costo = (cur.subtotal_con_costo ?? 0) + (Number(v.subtotal) || 0);
        cur.costo = (cur.costo ?? 0) + Number(costoDelDia);
      }
      if (c?.cogs_ruta != null) cur.cogs_ruta = (cur.cogs_ruta ?? 0) + Number(c.cogs_ruta);
      if (c?.cogs_erp != null) cur.cogs_erp = (cur.cogs_erp ?? 0) + Number(c.cogs_erp);
      if (c && c.cogs_ruta_completo === false) cur.dias_cogs_parcial++;
      // Un día vecinal con SKUs sin costo estándar: el costo sale chico y el markup alto, igual
      // que el COGS parcial del embarque. Se cuenta igual para que el veredicto lo declare.
      if (!c && v.costo_wincaja == null && v.costo_vecinal_status === 'estandar_kepler_incompleto') {
        cur.dias_cogs_parcial++;
      }
      // El PEOR veredicto del periodo, por orden escrito.
      const vd = c?.costo_veredicto
        ?? (v.costo_wincaja != null ? 'solo_wincaja_reexpresado'
          : v.costo_vecinal != null ? 'estandar_kepler_hoy' : 'sin_costo');
      if (ORDEN_COSTO.indexOf(vd) < ORDEN_COSTO.indexOf(cur.costo_veredicto as never)) {
        cur.costo_veredicto = vd;
      }
      acc.set(v.route_code, cur);
    }
    return [...acc.values()].map((r) => {
      const f = [...((r as any)._fuentes as Set<string>)].sort();
      delete (r as any)._fuentes;
      return {
        ...r,
        fuentes: f.join('+'),
        subtotal_con_costo: r.dias_con_costo ? r.subtotal_con_costo : null,
        costo: r.dias_con_costo ? r.costo : null,
        cogs_ruta: r.cogs_ruta || null,
        cogs_erp: r.cogs_erp || null,
      };
    });
  }

  /**
   * La deduccion vigente por persona. Si la tabla esta vacia, el mapa queda vacio: declarado.
   *
   * ⛔ `[RD.100]` Ya NO filtra por la escala. La nomina de banco es de la PERSONA, no del
   * tabulador: con el filtro, estrenar una version nueva del tabulador dejaba a todos los
   * supervisores en `sin_configurar` sin que nadie tocara su nomina. Si dos filas quedaran
   * vigentes a la vez, gana la de `valid_from` mas reciente (se recorre en orden ascendente).
   */
  private async deducciones(trx: Knex.Transaction, tenantId: string, onDate: string): Promise<Map<string, number>> {
    const rows: { beneficiario: string; nombre: string; nomina_banco: string }[] =
      await trx('commercial.commission_beneficiary_config')
        .where({ tenant_id: tenantId }).whereNull('deleted_at')
        .where('valid_from', '<=', onDate)
        .andWhere((b: any) => b.whereNull('valid_to').orWhere('valid_to', '>', onDate))
        .orderBy('valid_from', 'asc')
        .select('beneficiario', 'nombre', 'nomina_banco');
    // ⚠️ Se arma explicitamente: `new Map(rows.map(...))` sobre un knex sin tipar infiere
    // `Map<unknown, unknown>` y el error sale recien en el consumidor, dos metodos mas abajo.
    const out = new Map<string, number>();
    for (const r of rows) out.set(`${r.beneficiario}|${r.nombre}`, Number(r.nomina_banco));
    return out;
  }

  /**
   * Hasta cuando llega el dato. Se deriva del carril que de verdad alimenta la venta de ruta
   * (`route_push_lines`), no de un reloj: una corrida se tiene que poder DEFENDER, y para eso
   * hace falta saber contra que ventana se calculo.
   */
  private async frescura(trx: any, tenantId: string): Promise<string | null> {
    const { rows } = await trx.raw(
      `SELECT max(business_date)::text AS d FROM analytics.route_push_lines WHERE tenant_id = ?`,
      [tenantId]);
    return rows[0]?.d ?? null;
  }

  /**
   * `[RD.86]` — **Qué pasaría con este tabulador, ANTES de guardarlo.**
   *
   * ── Por qué ──────────────────────────────────────────────────────────────────────────────
   * El tabulador es un **acantilado**: debajo del primer escalón `pickTier()` devuelve `null` y
   * la comisión es **$0**, no «un poco menos». Medido contra prod: hoy el piso está en
   * **$189,999.99**, y **9 ruta-periodo del contraste** caen del lado malo por **$26,932.74**.
   * Mover un escalón a ciegas no cambia un porcentaje: **apaga depósitos enteros**.
   *
   * ── Cómo se simula, y por qué así ────────────────────────────────────────────────────────
   * ⭐ Se reaplica el tabulador propuesto sobre **las líneas de la última corrida pagada**, que
   * ya tienen su `venta` y su `subtotal` medidos y congelados. **No se vuelve a correr el
   * motor**: eso cuesta ~5.7 s, leería la fuente de hoy y mezclaría dos cambios —el del
   * tabulador y el del dato— en un solo número. Acá **sólo se mueve el tabulador**.
   *
   * ⛔ **Y por eso la simulación NO toca bonos ni deducciones**: se dejan como quedaron. Si
   * también se recalcularan, el delta dejaría de responder *«¿qué hace ESTE escalón?»*. La
   * respuesta declara `base` para que quien la lee sepa sobre qué quincena está mirando.
   */
  async simularEscala(
    tiersPropuestos: { min_amount: number; max_amount: number | null; pct: number }[],
  ): Promise<SimulacionEscala> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!tiersPropuestos?.length) throw new BadRequestException('tiers requerido');
    const tiers: Tier[] = [...tiersPropuestos]
      .sort((a, b) => Number(a.min_amount) - Number(b.min_amount))
      .map((t) => ({
        min_amount: String(t.min_amount),
        max_amount: t.max_amount === null ? null : String(t.max_amount),
        pct: String(t.pct),
      }));

    return this.tk.run(async (trx) => {
      const { rows: [run] } = await trx.raw(
        `SELECT r.id, p.anio, p.period_no,
                to_char(p.date_from,'YYYY-MM-DD') date_from,
                to_char(p.date_to,'YYYY-MM-DD') date_to
           FROM commercial.commission_runs r
           JOIN commercial.commission_periods p ON p.id = r.period_id
          WHERE r.tenant_id = ? AND r.deleted_at IS NULL AND r.status = 'pagado'
          ORDER BY p.date_to DESC LIMIT 1`, [tenantId]);
      if (!run) {
        // ⛔ No se devuelve una simulación vacía: un cero acá se leería como «no cambia nada».
        throw new ConflictException(
          'No hay ninguna quincena pagada sobre la cual simular. Sin una base medida, cualquier '
          + 'número que devolviera sería inventado.');
      }

      const { rows: lineas } = await trx.raw(
        `SELECT route_code, beneficiario_nombre, venta, subtotal, pct_aplicado, comision,
                motivo_no_pago
           FROM commercial.commission_run_lines
          WHERE run_id = ? AND deleted_at IS NULL AND beneficiario = 'chofer'
          ORDER BY route_code`, [run.id]);

      const filas: SimulacionFila[] = lineas.map((l: Record<string, unknown>) => {
        const venta = Number(l.venta) || 0;
        const subtotal = Number(l.subtotal) || 0;
        const tier = this.pickTier(tiers, venta);
        const pctNuevo = tier ? Number(tier.pct) : null;
        const comisionHoy = Number(l.comision) || 0;
        const comisionNueva = pctNuevo === null ? 0 : (subtotal * pctNuevo) / 100;
        return {
          route_code: l.route_code,
          beneficiario_nombre: l.beneficiario_nombre ?? null,
          venta, subtotal,
          pct_hoy: l.pct_aplicado === null ? null : Number(l.pct_aplicado),
          pct_nuevo: pctNuevo,
          comision_hoy: Number(comisionHoy.toFixed(2)),
          comision_nueva: Number(comisionNueva.toFixed(2)),
          delta: Number((comisionNueva - comisionHoy).toFixed(2)),
          // ⭐ Las dos caras del acantilado, con nombre propio. Un delta negativo grande y
          // «se queda sin escalón» se leen distinto, y se arreglan distinto.
          cae_del_acantilado: pctNuevo === null && (l.pct_aplicado !== null),
          sube_al_escalon: pctNuevo !== null && l.pct_aplicado === null,
          motivo_no_pago: l.motivo_no_pago ?? null,
        };
      });

      const suma = (f: (x: SimulacionFila) => number) => Number(
        filas.reduce((s, x) => s + f(x), 0).toFixed(2));
      return {
        base: {
          anio: run.anio, period_no: run.period_no,
          date_from: run.date_from, date_to: run.date_to, rutas: filas.length,
        },
        total_hoy: suma((f) => f.comision_hoy),
        total_nuevo: suma((f) => f.comision_nueva),
        delta: suma((f) => f.delta),
        caen: filas.filter((f) => f.cae_del_acantilado).length,
        suben: filas.filter((f) => f.sube_al_escalon).length,
        filas,
      };
    });
  }

  /** min inclusivo, max exclusivo, `max IS NULL` = sin techo (FASE_RD §4.6). */
  private pickTier(tiers: Tier[], gate: number): Tier | null {
    return elegirEscalon(tiers, gate);
  }

  /**
   * ⭐ Las dos razones, cada una con su nombre, y el markup con numerador y denominador sobre
   * LOS MISMOS DIAS. El motor anterior dividia el subtotal de 14 dias entre el costo de los
   * que lo tenian: en la quincena que cruza el cutover de las camionetas (2026-06-29, dentro
   * del periodo 13) eso inflaba la razon ~27% contra un umbral de bono de 25%.
   */
  private razones(v: VentaRuta): { markup: number | null; margen: number | null } {
    const sub = v.subtotal_con_costo;
    if (!v.costo || v.costo <= 0 || sub === null || sub <= 0) return { markup: null, margen: null };
    return {
      markup: (sub / v.costo - 1) * 100,
      margen: ((sub - v.costo) / sub) * 100,
    };
  }

  /**
   * Sobre que descansa el bono del supervisor. NO lo suprime: lo declara (ADR-056).
   *
   * ⚠️ La parcialidad tiene DOS formas y las dos inflan el markup en la misma direccion:
   * dias sin costo (el numerador ya se corrige en `razones()`) y, dentro de un dia, SKUs
   * vendidos sin costo unitario -- ahi el COGS sale mas chico y el markup mas alto, que es
   * justo el lado que paga.
   */
  private veredictoBono(v: VentaRuta, pago: boolean): string | null {
    if (!pago) return v.costo === null ? 'sin_metrica_no_paga' : null;
    if (v.dias_con_costo < v.dias || v.dias_cogs_parcial > 0) return 'fuente_parcial';
    if (v.costo_veredicto === 'dos_fuentes') return 'arbitrado';
    if (v.costo_veredicto === 'solo_wincaja_reexpresado') return 'fuente_inestable';
    return 'fuente_unica';
  }

  private matchBonuses(
    all: Bonus[], beneficiario: 'chofer' | 'supervisor', routeCode: string,
    venta: number, markup: number | null,
  ) {
    const out: { nombre: string; monto: number; metrica: string; umbral: number }[] = [];
    for (const b of all) {
      if (b.beneficiario !== beneficiario) continue;
      if (b.route_code !== null && b.route_code !== routeCode) continue;
      if (b.gate_venta_min !== null && !(venta > Number(b.gate_venta_min))) continue;
      const valor = b.metrica === 'venta' ? venta : markup;
      if (valor === null) continue; // sin metrica no se paga: no se asume que alcanzo
      const umbral = Number(b.umbral);
      const pasa = b.comparador === 'gt' ? valor > umbral : valor >= umbral;
      if (pasa) out.push({ nombre: b.nombre, monto: Number(b.monto), metrica: b.metrica, umbral });
    }
    return out;
  }

  /**
   * El neto POR PERSONA. La deduccion del supervisor se aplica aca, una vez, sobre la suma de
   * sus rutas -- que es como funciona -- y no se reparte entre rutas para no inventar una regla
   * que el Excel no tiene. Si no esta configurada, el neto sale **declarado incompleto**.
   */
  private netoPorPersona(
    lines: CommissionLine[], universo: RutaUniverso[], deducciones: Map<string, number>,
  ): BeneficiarioNeto[] {
    const esperado = new Set<string>();
    for (const u of universo) {
      if (!u.comisiona) continue;
      if (u.supervisor_nombre) esperado.add(`supervisor|${u.supervisor_nombre}`);
    }
    const acc = new Map<string, BeneficiarioNeto>();
    for (const l of lines) {
      if (l.motivo_no_pago) continue;
      const nombre = l.beneficiario === 'chofer' ? l.chofer_nombre : l.supervisor_nombre;
      if (!nombre) continue;
      const key = `${l.beneficiario}|${nombre}`;
      const cur = acc.get(key) ?? {
        beneficiario: l.beneficiario, nombre, rutas: [], comision: 0, bonos: 0,
        bruto: 0, deduccion: 0, deduccion_status: 'no_aplica' as const, neto: 0,
      };
      cur.rutas.push(l.route_code);
      cur.comision += l.comision;
      cur.bonos += l.bonos;
      // El chofer ya trae su deduccion restada en la linea; el supervisor no tiene ninguna.
      cur.bruto += l.a_pagar;
      acc.set(key, cur);
    }
    const out: BeneficiarioNeto[] = [];
    for (const [key, b] of acc) {
      if (b.beneficiario === 'supervisor') {
        const d = deducciones.get(key);
        if (d !== undefined) { b.deduccion = d; b.deduccion_status = 'aplicada'; }
        else if (esperado.has(key)) { b.deduccion = 0; b.deduccion_status = 'sin_configurar'; }
      }
      b.comision = r2(b.comision); b.bonos = r2(b.bonos); b.bruto = r2(b.bruto);
      b.deduccion = r2(b.deduccion);
      b.neto = r2(b.bruto - b.deduccion);
      out.push(b);
    }
    return out.sort((a, b) => a.beneficiario.localeCompare(b.beneficiario) || a.nombre.localeCompare(b.nombre));
  }

  /**
   * `[RD.50]` El cuerpo vive en `commission-totales.logic.ts`, **sin Nest y sin alias**, para
   * que `ts-node` pueda cargarlo y el candado compare sus claves contra las columnas REALES de
   * `commission_runs`. Cada clave de esto entra tal cual al `INSERT` de `persist()`: cuando
   * `dias_multifuente` salio de aca sin tener columna, el motor fallo el 100% de las veces
   * durante dias y nadie lo vio, porque los dobles de knex no devuelven un `42703`.
   */
  private totales(
    lines: CommissionLine[], universo: RutaUniverso[],
    beneficiarios: BeneficiarioNeto[], fuera: unknown[],
    conDato: number, sinDato: number,
  ) {
    return totalesDeCorrida(lines, universo, beneficiarios, fuera, conDato, sinDato);
  }

  /**
   * Las compuertas. Una corrida que no las pasa **nace bloqueada**, no borrador.
   * Un gate sin prueba negativa es una intencion: las rompe `test-newdb-rd-commission-base.js`.
   */
  private compuertas(
    hoy: string, to: string, totals: ReturnType<CommercialCommissionsService['totales']>,
    dataAsOf: string | null, lines: CommissionLine[],
    beneficiarios: Pick<BeneficiarioNeto, 'beneficiario' | 'nombre' | 'deduccion_status'>[],
  ): Gate[] {
    const g: Gate[] = [];

    // 1. No se paga una quincena que no cerro.
    g.push(to > hoy
      ? { gate: 'periodo_cerrado', estado: 'bloquea', detalle: `la quincena cierra el ${to}` }
      : { gate: 'periodo_cerrado', estado: 'pasa', detalle: `cerro el ${to}` });

    // 2. ⭐ Traslape: la venta contada dos veces infla la BASE y la COMPUERTA del escalon.
    // 2. ⛔ Esta compuerta nacio BLOQUEANDO por "venta contada dos veces" y la premisa quedo
    //    REFUTADA al medirla (2026-10-07): 3 dias con dos capturas en 120 d y CERO folios
    //    compartidos en 200 d -- son el corte de sistema, no un duplicado. Bloquear por eso
    //    habria frenado la nomina de la quincena del corte sin que hubiera nada que arreglar.
    //    Queda como AVISO: una quincena que cruza un cambio de sistema merece una mirada, y la
    //    duplicacion de verdad la vigila el candado a nivel folio.
    g.push(totals.dias_multifuente > 0
      ? { gate: 'corte_de_sistema', estado: 'advierte',
        detalle: `${totals.dias_multifuente} dia(s) alimentados por mas de una captura: la quincena cruza un cambio de sistema` }
      : { gate: 'corte_de_sistema', estado: 'pasa', detalle: 'una sola captura por dia' });

    // 3. Cobertura. Bloquea solo si no hay NADA: si faltan rutas, se advierte -- hay tres sin
    //    fuente desde hace meses (321 el 2026-06-02, 322 el 07-01, 505 el 09-10) y bloquear
    //    por eso dejaria la nomina parada para siempre.
    if (totals.rutas_con_dato === 0) {
      g.push({ gate: 'cobertura', estado: 'bloquea', detalle: 'ninguna ruta tiene dato en el periodo' });
    } else if (totals.rutas_sin_dato > 0) {
      g.push({ gate: 'cobertura', estado: 'advierte',
        detalle: `${totals.rutas_sin_dato} de ${totals.rutas_con_dato + totals.rutas_sin_dato} rutas sin fuente` });
    } else {
      g.push({ gate: 'cobertura', estado: 'pasa', detalle: `${totals.rutas_con_dato} rutas con dato` });
    }

    // 4. Frescura: si el carril no llego al ultimo dia, falta venta que si ocurrio.
    if (!dataAsOf) {
      g.push({ gate: 'frescura', estado: 'no_medido', detalle: 'route_push_lines no devolvio fecha' });
    } else if (dataAsOf < to) {
      g.push({ gate: 'frescura', estado: 'bloquea',
        detalle: `el dato llega al ${dataAsOf} y la quincena cierra el ${to}` });
    } else {
      g.push({ gate: 'frescura', estado: 'pasa', detalle: `dato hasta ${dataAsOf}` });
    }

    // 5. Bonos que descansan en un costo no arbitrado. Advierte: suprimirlos cambiaria pagos
    //    por decision del motor, y eso lo decide un humano (ADR-016).
    const flojos = lines.filter((l) => l.bonos > 0
      && l.bono_veredicto && l.bono_veredicto !== 'arbitrado');
    g.push(flojos.length
      ? { gate: 'bono_arbitrado', estado: 'advierte',
        detalle: `${flojos.length} bono(s) sobre costo ${[...new Set(flojos.map((l) => l.bono_veredicto))].join('/')}` }
      : { gate: 'bono_arbitrado', estado: 'pasa', detalle: 'ningun bono descansa en costo flojo' });

    // 7. ⭐ `[RD.23]` **Cobertura de DIAS por ruta** — la causa de 14 de los 17 descuadres medidos
    //    contra el libro, y la unica que el motor puede ver desde adentro.
    //
    //    ⚠️ **AVISA, no bloquea, y esta decidido con medicion, no por prudencia.** Marcar "menos
    //    dias que la mediana de su plaza" sobre Q10-Q20 da: 14 atrapadas · 8 falsas alarmas · 3
    //    que se escapan · 100 limpias. Las 8 falsas cuadran al **0.0%** contra el libro -- el
    //    camion de verdad no salio (Q11/505 con 4 dias, Q19/505 con 1). Bloquear la nomina con
    //    36% de falsos positivos la frena por nada una de cada tres veces, y una compuerta que
    //    grita en falso ensena a ignorar el tablero.
    //
    //    ⛔ Y no se puede afilar desde aca: el motor no distingue *"no salio"* de *"se perdio el
    //    dia"* porque la fuente es el UNICO testigo de las dos. Lo que falta para que bloquee sin
    //    falsos positivos es depurar el padron -- 505 lleva 28 dias sin dato, 322 lleva 99 y 321
    //    lleva 128, y las tres siguen declaradas `comisiona = true`.
    const cortas = lines.filter((l) => l.beneficiario === 'chofer'
      && l.dias_con_venta !== null && l.dias_esperados !== null
      && l.dias_con_venta < l.dias_esperados);
    g.push(cortas.length
      ? { gate: 'cobertura_dias', estado: 'advierte',
        detalle: `${cortas.length} ruta(s) con menos dias que sus hermanas de plaza: `
          + cortas.map((l) => `${l.route_code} ${l.dias_con_venta} de ${l.dias_esperados}`).join(' · ')
          + '. Puede ser que el camion no salio, o que la fuente perdio el dia: el motor no los distingue' }
      : { gate: 'cobertura_dias', estado: 'pasa', detalle: 'cada ruta tiene los dias de su plaza' });

    // 6. Deduccion sin cargar: el neto saldria igual al bruto sin que nadie lo haya decidido.
    //    ⛔ `[RD.91]` Se lee de los BENEFICIARIOS, que es donde se resuelve, y no de las lineas:
    //    las del supervisor nacen con `deduccion_status = null` y el motor les copia el estado
    //    DESPUES de llamar a esta funcion. Contando lineas, la compuerta pasaba siempre -- Q21
    //    salio «todas las deducciones resueltas» con las 11 lineas en `sin_configurar`.
    const sinDed = beneficiarios.filter((b) => b.deduccion_status === 'sin_configurar').map((b) => b.nombre);
    g.push(sinDed.length
      ? { gate: 'deduccion_configurada', estado: 'advierte',
        detalle: `sin deduccion cargada: ${sinDed.join(' · ')}. El neto queda sin medir` }
      : { gate: 'deduccion_configurada', estado: 'pasa', detalle: 'todas las deducciones resueltas' });

    return g;
  }

  /**
   * ⚠️ `esperados` es obligatorio aunque sea null: es justo en la linea SIN pago donde la
   * cobertura de dias hace falta. `bajo_umbral` dice *"vendio poco"* y la ruta 504 de Q20 vendio
   * normal -- lo que le falta son 7 dias de los 12 que trabajaron sus hermanas. Sin este dato al
   * lado, el motivo es cierto sobre el mecanismo y enganoso sobre la causa.
   */
  private emptyLine(
    cfg: RutaUniverso, beneficiario: 'chofer' | 'supervisor', motivo: string,
    esperados: number | null,
    v?: VentaRuta, markup?: number | null, margen?: number | null,
  ): CommissionLine {
    return {
      route_code: cfg.route_code, beneficiario,
      chofer_nombre: beneficiario === 'chofer' ? cfg.chofer_nombre : undefined,
      supervisor_nombre: beneficiario === 'supervisor' ? cfg.supervisor_nombre : undefined,
      subtotal: v ? r2(v.subtotal) : null,
      venta: v ? r2(v.venta) : null,
      zona: cfg.plaza_o_zona,
      costo: v && v.costo !== null ? r2(v.costo) : null,
      cogs_ruta: v && v.cogs_ruta !== null ? r2(v.cogs_ruta) : null,
      cogs_erp: v && v.cogs_erp !== null ? r2(v.cogs_erp) : null,
      markup_sobre_costo_pct: markup === null || markup === undefined ? null : r2(markup),
      margen_sobre_venta_pct: margen === null || margen === undefined ? null : r2(margen),
      fuentes: v ? v.fuentes : null,
      costo_veredicto: v ? v.costo_veredicto : null,
      dias_multifuente: v ? v.dias_multifuente : 0,
      dias_con_venta: v ? v.dias : null,
      dias_esperados: esperados,
      pct_aplicado: null, comision: 0, bonos: 0, bonos_detalle: [], bono_veredicto: null,
      nomina_banco: 0, deduccion_status: null, a_pagar: 0, motivo_no_pago: motivo,
    };
  }

  /** `numeric` llega como string desde pg: la corrida guardada tiene que leerse igual que su preview. */
  private numerizar(l: Record<string, unknown>) {
    const NUM = ['subtotal', 'venta', 'costo', 'cogs_ruta', 'cogs_erp', 'markup_sobre_costo_pct',
      'margen_sobre_venta_pct', 'pct_aplicado', 'comision', 'bonos',
      'nomina_banco', 'a_pagar'];
    const out = { ...l };
    for (const k of NUM) if (k in out) out[k] = n0(out[k]);
    return out;
  }

  private async persist(
    trx: any, tenantId: string, period: any, scale: any,
    // `[RD.50]` Tipado EXACTO, no `Record<string, number>`. El tipo laxo es parte de por qué
    // `dias_multifuente` pudo entrar al `INSERT` sin que nada chistara: cualquier objeto de
    // numeros pasaba. Ahora el compilador vigila la forma, y el candado de DB vigila que esa
    // forma tenga columnas (`test-newdb-rd-commission-persist.js`) -- hacen falta los dos.
    totals: TotalesDeCorrida, lines: CommissionLine[],
    ctx: { replace?: boolean; origen?: string; status: string; gates: Gate[]; dataAsOf: string | null },
  ): Promise<string> {
    const userId = this.tenantCtx.get()?.userId ?? null;
    const viva = await trx('commercial.commission_runs')
      .where({ period_id: period.id }).whereNull('deleted_at').whereNot('status', 'anulado').first();
    if (viva) {
      // ⛔⛔ **Lo pagado no se edita. Nunca, ni con `replace`.** Una corrida `pagado` no es un
      // calculo: es el registro de un deposito que ya ocurrio. Si la escala cambia con efecto
      // sobre una quincena ya pagada, la diferencia entra como ajuste en la siguiente -- no se
      // reescribe la historia para que cuadre con la regla nueva, porque entonces el historial
      // dejaria de coincidir con lo que de verdad se le deposito a la gente.
      if (viva.status === 'pagado') {
        throw new ConflictException(
          `La corrida del periodo ${period.anio}-${period.period_no} ya esta PAGADA y no se `
          + 'recalcula. Si la escala cambio, la diferencia va como ajuste en la quincena siguiente.',
        );
      }
      // Una `aprobado` tampoco se pisa en silencio: alguien la firmo. Se anula a mano primero,
      // que deja el acto registrado, y recien ahi se vuelve a calcular.
      if (viva.status === 'aprobado') {
        throw new ConflictException(
          `La corrida del periodo ${period.anio}-${period.period_no} esta APROBADA. `
          + 'Anúlala primero: recalcular sobre una firma seria borrarla sin dejar rastro.',
        );
      }
      if (!ctx.replace) {
        throw new ConflictException(
          `El periodo ${period.anio}-${period.period_no} ya tiene una corrida ${viva.status}. ` +
          `Usa replace=true (solo si esta en borrador o bloqueada).`,
        );
      }
      if (!['borrador', 'bloqueada'].includes(viva.status)) {
        throw new ConflictException(`No se reemplaza una corrida "${viva.status}": anúlala primero.`);
      }
      await trx('commercial.commission_run_lines').where({ run_id: viva.id }).del();
      await trx('commercial.commission_runs').where({ id: viva.id }).del();
    }

    const [ins] = await trx('commercial.commission_runs')
      .insert({
        tenant_id: tenantId, period_id: period.id, scale_id: scale.id, status: ctx.status,
        ...totals,
        gates: JSON.stringify(ctx.gates),
        data_as_of: ctx.dataAsOf,
        origen: ctx.origen ?? 'manual',
        created_by: userId, updated_by: userId,
        notes: 'RD.19 - total_a_pagar es el BRUTO; total_neto resta la deduccion por persona '
             + 'del supervisor, que es agregada sobre sus rutas y no por ruta.',
      })
      .returning('id');
    const runId = ins.id || ins;

    await trx('commercial.commission_run_lines').insert(
      lines.map((l) => ({
        tenant_id: tenantId, run_id: runId, route_code: l.route_code, beneficiario: l.beneficiario,
        // ⭐ El nombre y la plaza se CONGELAN en la linea (RD.21). La tabla no los guardaba y el
        // payload los traia de la config, que cambia: con la pantalla leyendo solo esta tabla,
        // un recibo de hace seis meses mostraria a quien maneja la ruta HOY.
        beneficiario_nombre: l.beneficiario === 'chofer' ? l.chofer_nombre : l.supervisor_nombre,
        zona: l.zona ?? null,
        dias_multifuente: l.dias_multifuente,
        // `[RD.23]` La cobertura se CONGELA aca por la misma razon que el nombre y la plaza:
        // derivarla despues la contaria contra la fuente de hoy, que para entonces ya se reparo.
        dias_con_venta: l.dias_con_venta,
        dias_esperados: l.dias_esperados,
        subtotal: l.subtotal, venta: l.venta, costo: l.costo,
        cogs_ruta: l.cogs_ruta, cogs_erp: l.cogs_erp,
        markup_sobre_costo_pct: l.markup_sobre_costo_pct,
        margen_sobre_venta_pct: l.margen_sobre_venta_pct,
        venta_arbitro: l.fuentes, costo_veredicto: l.costo_veredicto,
        subtotal_origen: l.fuentes, costo_status: l.costo_veredicto, // columnas RD.6
        pct_aplicado: l.pct_aplicado, comision: l.comision, bonos: l.bonos,
        bonos_detalle: JSON.stringify(l.bonos_detalle), bono_veredicto: l.bono_veredicto,
        nomina_banco: l.nomina_banco, deduccion_status: l.deduccion_status,
        a_pagar: l.a_pagar, motivo_no_pago: l.motivo_no_pago,
        scale_id: l.scale_id ?? null,
        created_by: userId, updated_by: userId,
      })),
    );
    return runId;
  }

  private async getRunInTrx(trx: any, runId: string) {
    const run = await trx('commercial.commission_runs').where({ id: runId }).first();
    const lines = await trx('commercial.commission_run_lines').where({ run_id: runId })
      .orderBy([{ column: 'route_code' }, { column: 'beneficiario' }]).select('*');
    return { ...run, lines: lines.map((l: Record<string, unknown>) => this.numerizar(l)) };
  }
}

/**
 * `[RD.86]` Lo que un tabulador propuesto le haría a la última quincena pagada.
 *
 * ⚠️ `base` no es decoración: dice **sobre qué quincena** se simuló. Un delta sin su base no se
 * puede citar — es el mismo defecto que un porcentaje sin denominador.
 */
export interface SimulacionEscala {
  base: { anio: number; period_no: number; date_from: string; date_to: string; rutas: number };
  total_hoy: number;
  total_nuevo: number;
  delta: number;
  /** Rutas que HOY cobran y con el tabulador propuesto quedarían **sin escalón**, o sea en $0. */
  caen: number;
  /** Rutas que hoy no alcanzan ningún escalón y con el propuesto sí. */
  suben: number;
  filas: SimulacionFila[];
}

export interface SimulacionFila {
  route_code: string;
  beneficiario_nombre: string | null;
  venta: number;
  subtotal: number;
  pct_hoy: number | null;
  pct_nuevo: number | null;
  comision_hoy: number;
  comision_nueva: number;
  delta: number;
  cae_del_acantilado: boolean;
  sube_al_escalon: boolean;
  motivo_no_pago: string | null;
}
