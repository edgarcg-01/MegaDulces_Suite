import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { KNEX_NEW_DB, latirCron, PgListenService, TenantContextService } from '@megadulces/platform-core';
import type { Knex } from 'knex';
import { CANAL_FUENTE_KEPLER } from '../goods-receipt-proofs/entradas-por-aviso';
import { CANAL_BANCOS } from './aviso-bancos';
import { ComisionesKeplerEscritorService } from './comisiones-kepler/comisiones-kepler.escritor.service';
import { FinanceBankService } from './finance-bank.service';
import {
  decidirCorrida, decidirEscrituraDeComisiones, decidirTerminarDeFinanzas, diasDelAutomatismo, firmaVacia,
  huellaNoMedida, motivosAgrupados, periodosAEvaluar, periodosDelAviso, textoFirma,
  type FirmaPeriodo,
} from './bank-recon-aviso.engine';

const MEGA = '00000000-0000-0000-0000-00000000d01c';

/** Con qué identidad firma la máquina lo que concilia; separable de lo que hizo una persona. */
const SVC_RECON = { id: '00000000-0000-0000-0000-0000000000cb', username: 'svc_conciliacion_bancos' };

/**
 * `[CB.53]` — **La conciliación corre cuando llega el dato, no cuando suena un reloj.**
 *
 * Pedido de Edgar, 2026-10-19: *«nada de crons»*. Hasta hoy el motor de conciliación
 * (`runMatch`) sólo corría **apretando un botón**: medido el 2026-10-21, el último pareo era de
 * la tarde anterior y octubre llevaba **62.9 % casado** contra el **89.1 %** de septiembre — no
 * porque el motor falle, sino porque nadie lo había vuelto a correr.
 *
 * ── Por qué un oyente y no un `@Cron` (lo que ya midió `[CG.197]` para Caja General) ────────
 *
 *     retraso        reloj: hasta su intervalo   ·  evento: segundos tras el cambio
 *     cuándo trabaja reloj: N veces al día       ·  evento: sólo si la fuente cambió
 *     costo          el mismo, haya o no cambios ·  sólo por cambio real
 *
 * ── El carril ya existe y ya corre en producción ────────────────────────────────────────────
 * `feeds-ingest` emite `pg_notify('caja_fuente', …)` cuando su UPSERT toca `kepler_ods.kdm1` o
 * `kdb1` — **las dos tablas de las que deriva `analytics.kepler_bank_movements`**, que es el
 * lado Kepler de la conciliación. No hay que construir el disparador: hay que subirse a él.
 *
 * ⭐ **Y acá, a diferencia de Caja, no hay que esperar ningún refresh:**
 * `kepler_bank_movements` es una **VISTA viva** (verificado en prod), no una matvista. Cuando
 * llega el aviso, el dato ya está. Caja tuvo que escuchar el aviso POSTERIOR al refresh porque
 * lee `mv_caja_movimientos`; ese problema no existe de este lado.
 *
 * ── Lo que cuesta una corrida, medido en prod (2026-10-21, sólo lectura) ────────────────────
 *   lado Kepler (ventana ±45 días):  2.41 s en frío · 1.01 s caliente · 12,429 filas
 *   lado banco (un periodo):         0.45 s · 3,943 filas
 * Por eso el aviso **no corre el motor directo**: espera a que la ráfaga de avisos termine
 * (`quiet`) y usa la firma del periodo para no repetir trabajo idéntico.
 *
 * ── ⚠️ El hueco, declarado (no lo descubras de nuevo) ───────────────────────────────────────
 * `caja_fuente` se dispara por los DOCUMENTOS (`kdm1`/`kdb1`). **La carga del estado de cuenta
 * no emite ningún aviso**, y tampoco lo hace el carril que escribe las pólizas `kdc2*` (entra
 * por hash y no avisa — es el mismo hueco `[CG.198]` de Caja). En la práctica eso se tapa solo
 * porque cada corrida re-evalúa el periodo ENTERO, no sólo lo nuevo: un estado de cuenta
 * cargado a las 10:00 lo recoge el primer aviso de Kepler que llegue después. Pero **no está
 * garantizado por construcción**, y ésa es la deuda: emitir el aviso también al terminar el
 * import del estado de cuenta.
 *
 * ⭐ **Cerrado en `[CB.60b]` (2026-11-11):** la descarga que entra a `bank_movements` y la carga del libro emiten
 * `pg_notify('bancos_movimientos')` dentro de su transacción (`aviso-bancos.ts`), y este oyente escucha los DOS canales.
 *
 * ⛔⛔ **Corregido en `[CB.60b]` (2026-11-11): este oyente NO escuchaba `caja_fuente`.** El texto de arriba lo
 * dice, pero el código escuchaba `caja_movimientos` (`CANAL_CAJA`), que el disparador de
 * `analytics.bank_movement_legs` emite SÓLO cuando entra una pierna de una cuenta de EFECTIVO: los documentos de
 * banco nunca lo disparaban. Medido en prod el día que se prendió: nueve piernas nuevas en 25 minutos, cero
 * corridas y cero líneas suyas en el log. Ahora escucha `caja_fuente` (`CANAL_FUENTE_KEPLER`, el mismo de RE.69).
 *
 * ⛔ Y `caja_fuente` suena unas 15 veces cada 90 s en horario hábil (medido por RE.69): una espera de silencio
 * que se reinicia con cada aviso no correría nunca de día. El primer aviso agenda UNA mirada, los de en medio se
 * absorben, y la firma decide si hay algo que conciliar.
 */
@Injectable()
export class BankReconPorAvisoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BankReconPorAvisoService.name);
  private dejarDeEscuchar: (() => void)[] = [];
  private corriendo = false;
  /** Firma del último periodo procesado, por periodo. Vacío = todavía no corrió ninguno. */
  private readonly ultimaFirma = new Map<string, string>();
  private pendiente: NodeJS.Timeout | null = null;
  /**
   * `[CB.79]` Periodos que nombró un aviso de Bancos y todavía no se miran. Se suman a la ventana en la siguiente
   * mirada: un periodo viejo que recibe datos se concilia solo, sin el botón «Conciliar».
   */
  private readonly avisados = new Set<string>();

  constructor(
    @Inject(KNEX_NEW_DB) private readonly knex: Knex,
    private readonly tenantCtx: TenantContextService,
    private readonly listen: PgListenService,
    private readonly bank: FinanceBankService,
    /**
     * `[CB.62.20]` Para escribir en Kepler las comisiones que ya están listas, al llegar el dato.
     * ⚠️ Los dos servicios viven en `FinanceBankModule`, así que la inyección resuelve (#414: una
     * firma inyectada que el módulo no provee tira la API en prod con el CI en verde).
     */
    private readonly comisiones: ComisionesKeplerEscritorService,
  ) {}

  /**
   * ⛔ Opt-in explícito: **apagado salvo que valga exactamente `'true'`**, igual que el
   * autollenado de Caja y por la misma razón: `runMatch` **escribe** (`bank_recon_matches` y el
   * `recon_status` de cada movimiento). Un default encendido haría que desplegar fuera, por sí
   * solo, empezar a conciliar.
   */
  private get habilitado(): boolean {
    return String(process.env.ENABLE_BANK_RECON_AVISO ?? '').trim() === 'true';
  }

  /**
   * `[CB.62.20]` **El dial de escribir las comisiones solo.** Opt-in explícito y SEPARADO del de
   * conciliar: conciliar escribe en tablas nuestras, esto escribe en el **ERP vivo**. Son dos
   * permisos distintos y se piden aparte.
   */
  private get comisionesAuto(): boolean {
    return String(process.env.ENABLE_COMISIONES_AUTO ?? '').trim() === 'true';
  }

  /**
   * `[CB.62.24]` **El dial de terminar solos los gastos que capturó Finanzas.** Separado del
   * anterior: `generar` arma documentos nuestros, esto escribe pagos contra documentos de otra área.
   */
  private get terminarAuto(): boolean {
    return String(process.env.ENABLE_COMISIONES_TERMINAR_AUTO ?? '').trim() === 'true';
  }

  /** `[CB.62.24]` Días hacia atrás del automatismo. El default de la propuesta (14) no alcanzaba el atraso. */
  private get comisionesDias(): number {
    return diasDelAutomatismo(process.env.COMISIONES_AUTO_DIAS);
  }

  /** Segundos de silencio antes de correr: colapsa la ráfaga de avisos en una sola corrida. */
  private get quietMs(): number {
    const v = Number(String(process.env.BANK_RECON_AVISO_QUIET_S ?? '').trim());
    return Number.isFinite(v) && v > 0 ? Math.min(v, 600) * 1000 : 60_000;
  }

  /**
   * Se engancha al aviso del carril. **Siempre se escucha, aun apagado**: así el log puede decir
   * «llegó un aviso y no corrí porque estoy apagado», que es la distinción que `[CG.195]` vino a
   * arreglar — un motor callado es indistinguible de uno roto.
   */
  onModuleInit(): void {
    /**
     * ⛔ **SÓLO EL WORKER ESCUCHA.** El mismo binario corre en el worker y en los pods de `api`
     * (medido en prod: **2 pods de `api` vivos** el 2026-10-21). Tres procesos suscritos al
     * mismo aviso son **tres corridas simultáneas** del mismo periodo, y desde afuera se ven
     * igual que una — es textual el defecto que `[CP.8.31]` dejó escrito para el cuadre de
     * ContPAQi. `WORKER` es el marcador que el propio repo ya usa (`QueueService.isWorker()`) y
     * está puesto únicamente en el worker.
     *
     * Se dice en el log en vez de callar: si mañana nadie concilia, la primera pregunta va a ser
     * «¿quién estaba escuchando?».
     */
    if (process.env.WORKER !== 'true') {
      this.logger.log(`no escucho ${CANAL_FUENTE_KEPLER} ni ${CANAL_BANCOS}: este proceso no es el worker (WORKER≠true)`);
      return;
    }
    try {
      // Kepler (los documentos) y Bancos (la descarga y el libro): cualquiera de los dos lados mueve la firma.
      // [CB.79] El aviso de Bancos dice QUÉ periodos cambiaron: se anotan para mirarlos aunque estén fuera de la ventana.
      this.dejarDeEscuchar = [
        this.listen.escuchar(CANAL_FUENTE_KEPLER, () => { this.programar(); }),
        this.listen.escuchar(CANAL_BANCOS, (payload) => {
          for (const p of periodosDelAviso(payload)) this.avisados.add(p);
          this.programar();
        }),
      ];
      this.logger.log(
        `escuchando ${CANAL_FUENTE_KEPLER} y ${CANAL_BANCOS} (sin reloj) · ${this.habilitado ? `ACTIVO, mira a los ${this.quietMs / 1000}s del primer aviso` : 'APAGADO: no va a conciliar'}`,
      );
      // NOTIFY no se persiste: lo avisado mientras el worker estaba abajo se perdió. Una mirada al arrancar lo
      // recoge (sin firma previa, corre); si nada cambió, la firma lo dice y no repite trabajo.
      this.programar();
    } catch (e: unknown) {
      // ⛔ No tumba el arranque del worker: hay 50 trabajos más en este proceso. Se DICE, y el
      // latido se queda viejo, que es como db-health se entera.
      this.logger.error(
        `no se pudo escuchar ${CANAL_FUENTE_KEPLER} ni ${CANAL_BANCOS}: ${(e as Error)?.message} — la conciliación NO va a correr sola`,
      );
    }
  }

  onModuleDestroy(): void {
    for (const dejar of this.dejarDeEscuchar) dejar();
    this.dejarDeEscuchar = [];
    if (this.pendiente) clearTimeout(this.pendiente);
    this.pendiente = null;
  }

  /**
   * Agenda UNA mirada a `quiet` del primer aviso; los que llegan mientras está agendada se absorben. Diez avisos
   * seguidos siguen siendo una mirada. ⛔ No reinicia el reloj con cada aviso: `caja_fuente` suena cada pocos
   * segundos de día, y una espera de silencio no llegaría nunca.
   */
  private programar(): void {
    if (this.pendiente) return;
    this.pendiente = setTimeout(() => {
      this.pendiente = null;
      void this.correr().catch((e: unknown) => {
        this.logger.error(`corrida por aviso falló: ${(e as Error)?.message}`);
      });
    }, this.quietMs);
    // `unref` para no sostener el proceso vivo sólo por este temporizador.
    this.pendiente.unref?.();
  }

  /** Expuesto para el candado y para un disparo a mano; no hay endpoint nuevo. */
  async correr(hoyMxOverride?: string): Promise<void> {
    const hoy = hoyMxOverride ?? new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    // [CB.79] La ventana, más lo que nombraron los avisos de Bancos desde la última mirada (se toman y se vacían),
    // más los periodos con movimientos que el motor todavía no evaluó (el atraso que dejaba el botón «Conciliar»).
    const avisados = Array.from(this.avisados);
    this.avisados.clear();
    const atrasados = this.habilitado ? await this.periodosConPendientes() : [];
    const periodos = Array.from(new Set(periodosAEvaluar(hoy).concat(avisados, atrasados)));
    for (const period of periodos) {
      const motivo = await this.correrPeriodo(period);
      // Un avisado que no se miró porque había otra corrida en curso no se pierde: vuelve a la lista.
      if (motivo === 'ya_corriendo' && avisados.includes(period)) this.avisados.add(period);
    }
  }

  /**
   * `[CB.79]` Periodos de los últimos 12 meses con movimientos que el motor nunca evaluó: siguen en `pending` (el motor
   * deja todo lo que evalúa en `matched` o `unmatched`). Mismo universo que el motor: sin factoraje y sin renglones en
   * cero. Medido en prod el 2026-11-17: mayo y junio enteros (11,022, nunca se conciliaron) y 105 de agosto; octubre y
   * noviembre en 0, que es el control (el aviso los acababa de revisar). A lo más 6 por mirada, del más nuevo al más viejo.
   */
  private async periodosConPendientes(): Promise<string[]> {
    try {
      const filas = await this.knex.transaction(async (trx) => {
        await trx.raw("select set_config('app.tenant_id', ?, true)", [MEGA]);
        return trx('finance.bank_movements as bm')
          .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
          .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
          .where('bm.tenant_id', MEGA).whereNull('bm.deleted_at').where('bm.recon_status', 'pending')
          .whereRaw(`COALESCE(mc.group_key,'sin_clasificar') <> 'factoraje'`)
          .whereRaw('(bm.amount_in > 0 OR bm.amount_out > 0)')
          .whereRaw("st.period >= to_char(current_date - interval '12 months', 'YYYY-MM')")
          .distinct('st.period').orderBy('st.period', 'desc').limit(6) as Promise<{ period: string }[]>;
      });
      return filas.map((f) => f.period);
    } catch (e: unknown) {
      // Si no se pudo medir el atraso, la ventana y los avisos siguen funcionando: se dice y se sigue.
      this.logger.warn(`no pude leer los periodos con movimientos sin evaluar: ${(e as Error)?.message}`);
      return [];
    }
  }

  /** Devuelve `'corrio'` o el motivo por el que no corrió. */

  /**
   * `[CB.62.20]` **Escribe en Kepler las comisiones que ya están listas, al llegar el dato.**
   *
   * Pedido por Edgar el 2026-12-03, después de medir que de 622 cargos de la ventana sólo **20**
   * estaban listos y nadie los había escrito: el goteo diario no necesita que alguien vigile.
   *
   * ⛔ **Alcanza sólo a los días `lista`** — documentos que la Suite arma de cero, con sus cinco
   * diales, su interruptor por sucursal y su tope del día. **Terminar los gastos de FINANZAS sigue
   * pidiendo que una persona apriete** (Edgar, el mismo día): ahí se paga el documento de otra área
   * y el duplicado por captura simultánea no lo atrapa ningún candado.
   *
   * ⛔ **Nunca rompe la conciliación.** Si esto falla, el pareo ya quedó escrito y es lo que importa:
   * el error se DECLARA en el log y en el latido, no se propaga.
   */
  private async escribirComisiones(corrioElMotor: boolean): Promise<void> {
    const d = decidirEscrituraDeComisiones({ auto: this.comisionesAuto, corrioElMotor });
    if (!d.correr) {
      // ⭐ Se dice también cuando NO corre: un motor callado es indistinguible de uno roto ([CG.195]).
      this.logger.log(`[CB.62.20] no escribo comisiones — ${d.motivo}: ${d.detalle}`);
      return;
    }
    const t0 = Date.now();
    try {
      const r = await this.tenantCtx.run(
        { tenantId: MEGA, userId: SVC_RECON.id, username: SVC_RECON.username },
        () => this.comisiones.generar(this.comisionesDias),
      );
      const noEscritos = r.candidatos - r.escritos;
      // `[CB.62.29]` El motivo se PUBLICA, no se tira: «16 no, con su motivo en el resultado» mandaba a medir
      // prod a mano para saber algo que el propio proceso ya había decidido.
      const porQue = motivosAgrupados(r.resultados);
      this.logger.log(`[CB.62.20] comisiones (${this.comisionesDias} días): ${r.escritos} de ${r.candidatos} escritos en Kepler` +
        (noEscritos ? ` · ${noEscritos} no — ${porQue || 'sin motivo declarado'}` : ''));
      await latirCron(this.knex, {
        jobKey: 'comisiones_kepler_auto',
        label: 'Comisiones: la Suite las escribe al llegar el dato, no por reloj',
        tenantId: MEGA,
        rowsAffected: r.escritos,
        durationMs: Date.now() - t0,
        note: `${r.escritos}/${r.candidatos} escritos${porQue ? ` · ${porQue}` : ''}`,
        // Cero es legítimo: lo normal es que no haya ningún día listo, porque el depósito de la
        // sucursal llega después que el cargo del banco (medido: de 0 a 5 días).
        ceroEsOk: 'ningún día listo: el depósito de la sucursal se captura días después del cargo',
      });
    } catch (e: unknown) {
      this.logger.error(`[CB.62.20] la escritura de comisiones falló (la conciliación YA quedó escrita): ${(e as Error)?.message ?? e}`);
    }
    await this.terminarGastosDeFinanzas(corrioElMotor);
  }

  /**
   * `[CB.62.24]` **Termina solos los gastos de comisión que capturó Finanzas y dejó sin pagar.**
   *
   * Pedido por Edgar el 2026-12-04: *«ya nada de botones»*. Hasta ayer esto exigía que una persona
   * apretara, y medido ese día nadie lo había apretado nunca: **10 gastos sanos, $10,229.91**,
   * esperando sólo su `X-D-26`.
   *
   * ⛔ Va **después** de `generar` y en su propio `try`: si falla, ni la conciliación ni las
   * comisiones propias se pierden. Y tiene dial propio — apagar esto no apaga `generar`.
   */
  private async terminarGastosDeFinanzas(corrioElMotor: boolean): Promise<void> {
    const d = decidirTerminarDeFinanzas({ auto: this.terminarAuto, corrioElMotor });
    if (!d.correr) {
      this.logger.log(`[CB.62.24] no termino gastos de Finanzas — ${d.motivo}: ${d.detalle}`);
      return;
    }
    const t0 = Date.now();
    try {
      const r = await this.tenantCtx.run(
        { tenantId: MEGA, userId: SVC_RECON.id, username: SVC_RECON.username },
        () => this.comisiones.terminarDeFinanzas({ dias: this.comisionesDias }),
      );
      const noEscritos = r.candidatos - r.escritos;
      const porQue = motivosAgrupados(r.resultados);
      this.logger.log(`[CB.62.24] gastos de Finanzas (${this.comisionesDias} días): ${r.escritos} de ${r.candidatos} terminados` +
        (noEscritos ? ` · ${noEscritos} no — ${porQue || 'sin motivo declarado'}` : ''));
      await latirCron(this.knex, {
        jobKey: 'comisiones_terminar_finanzas_auto',
        label: 'Comisiones: la Suite paga sola el gasto que Finanzas dejó a medias',
        tenantId: MEGA,
        rowsAffected: r.escritos,
        durationMs: Date.now() - t0,
        note: `${r.escritos}/${r.candidatos} terminados${porQue ? ` · ${porQue}` : ''}`,
        ceroEsOk: 'ningún gasto de Finanzas pendiente de pago: es el estado deseable',
      });
    } catch (e: unknown) {
      this.logger.error(`[CB.62.24] terminar los gastos de Finanzas falló (lo anterior YA quedó escrito): ${(e as Error)?.message ?? e}`);
    }
  }

  private async correrPeriodo(period: string): Promise<string> {
    const t0 = Date.now();
    const firma = await this.firmaDe(period);
    const decision = decidirCorrida({
      habilitado: this.habilitado,
      corriendo: this.corriendo,
      firma,
      ultimaFirma: this.ultimaFirma.get(period) ?? '',
    });
    if (!decision.correr) {
      this.logger.log(`${period}: no corro — ${decision.motivo}: ${decision.detalle}`);
      return decision.motivo;
    }

    this.corriendo = true;
    try {
      this.logger.log(`${period}: conciliando — ${decision.detalle}`);
      /**
       * ⛔ **SIN ESTE SCOPE NO HAY TENANT Y NADA FUNCIONA.** Esto corre por un aviso de Postgres,
       * nunca dentro de un request, así que no hay `TenantContextInterceptor` que haya fijado el
       * contexto. `runMatch` pide `requireTenantId()` y `TenantKnexService` inyecta
       * `app.tenant_id` leyéndolo de acá. Sin el scope, la lectura no devuelve error: devuelve
       * CERO filas, que se lee como «no había nada que conciliar».
       */
      const r = await this.tenantCtx.run(
        { tenantId: MEGA, userId: SVC_RECON.id, username: SVC_RECON.username },
        () => this.bank.runMatch(period),
      );
      this.ultimaFirma.set(period, textoFirma(firma));
      const casados = Number((r as Record<string, unknown>)?.['matched'] ?? 0);
      await latirCron(this.knex, {
        jobKey: 'bank_recon_aviso',
        label: 'Bancos: la conciliación corre al llegar el dato, no por reloj',
        tenantId: MEGA,
        rowsAffected: casados,
        durationMs: Date.now() - t0,
        note: `${period} · ${decision.detalle}`,
        /**
         * Cero es un resultado legítimo acá, y hay que decir por qué o el latido lo marca
         * `error`: llegó dato nuevo y ninguno encontró pareja TODAVÍA. Es lo normal cuando el
         * movimiento del banco entra días antes de que Kepler capture el documento (mediana
         * 2–5 días, máximo 19 medido en octubre).
         */
        ceroEsOk: 'dato nuevo sin pareja todavía: el lado Kepler se captura días después',
      });
      this.logger.log(`${period}: listo en ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      await this.escribirComisiones(true);
      return 'corrio';
    } finally {
      this.corriendo = false;
    }
  }

  /**
   * La firma del periodo: barata a propósito (dos agregados), porque corre en cada aviso y el
   * motor completo cuesta ~3 s. Mira los DOS lados — un estado de cuenta recién cargado mueve la
   * firma aunque Kepler no se haya movido.
   */
  private async firmaDe(period: string): Promise<FirmaPeriodo> {
    const [yy, mm] = period.split('-').map(Number);
    const ini = `${period}-01`;
    const fin = mm >= 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
    try {
      const kep = await this.knex('analytics.kepler_bank_movements')
        .where('tenant_id', MEGA).whereNotNull('account_label')
        .andWhere('fecha_efectiva', '>=', ini).andWhere('fecha_efectiva', '<', fin)
        .whereRaw('signo <> 0')
        .first<{ filas: string; ultima: Date | null; centavos: string | null }>(
          this.knex.raw(`count(*)::text AS filas, max(fecha_efectiva) AS ultima,
                         coalesce(round(sum(abs(importe)) * 100), 0)::text AS centavos`),
        );
      /**
       * ⛔ `[CB.60b]` El lado banco se cuenta CON el tenant fijado. Esto corre por un aviso, fuera de un request:
       * no hay tenant, y `bank_movements` tiene RLS FORZADO (en prod la app corre como `app_runtime`). Sin el
       * `set_config`, la cuenta daba CERO siempre — medido en prod el 2026-11-11, primera corrida: firma
       * `…|0|` con 5,978 movimientos en octubre —, así que ninguna descarga ni carga del libro movía la firma y el
       * aviso de Bancos terminaba en «firma igual, no corro». Kepler sí se ve: su vista no filtra por RLS.
       */
      const banco = await this.knex.transaction(async (trx) => {
        await trx.raw("select set_config('app.tenant_id', ?, true)", [MEGA]);
        return trx('finance.bank_movements as bm')
          .join('finance.bank_statements as st', 'st.id', 'bm.statement_id')
          .where('bm.tenant_id', MEGA).where('st.period', period).whereNull('bm.deleted_at')
          .first<{ filas: string; ultimo: Date | null }>(
            trx.raw(`count(*)::text AS filas, max(bm.updated_at) AS ultimo`),
          );
      });
      /**
       * `[CB.62.30]` El tercer lado de la firma: **la configuración de escritura**.
       *
       * ⛔ Medido en prod el 2026-12-04: con los dos lados del dato quietos, abrir el tope diario de las 8
       * sucursales de 1 a 20 no despertó al motor ni una vez en 11 minutos — el oyente evaluaba cada minuto
       * y contestaba siempre `sin_cambios`. Los 140 cargos listos ($20,077.34) se quedaron esperando a que
       * alguien subiera un estado de cuenta, y sólo entraron al reiniciar el pod, que borra la firma de
       * memoria. ⭐ **Un motor que sólo mira el dato ignora que acaban de darle permiso para escribirlo.**
       *
       * Se firma el CONTENIDO, no `updated_at`: un cambio que no toque esa columna movería igual la huella.
       * Son ~90 filas de configuración, así que el costo es el de los otros dos agregados.
       */
      /**
       * ⛔⛔ `[CB.62.32]` **CON el tenant fijado**, igual que el lado banco y por la misma razón — que estaba
       * escrita doce líneas más arriba y no se aplicó acá. `commercial.kepler_push_switch` tiene RLS, esto
       * corre por un aviso (sin request, o sea sin tenant) y la app es `app_runtime`: medido en prod el
       * 2026-12-04, como `postgres` da **144 filas**, como `app_runtime` sin tenant da **0**, y con tenant
       * vuelve a dar 144. Sin el `set_config`, `string_agg` devolvía NULL y la huella era siempre
       * `md5('') = d41d8cd98f00b204e9800998ecf8427e` — una constante, o sea CB.62.30 sin efecto: el motor
       * seguía sin despertar y el log lo decía a la vista, en el sexto campo de la firma.
       * ⭐ Probar la consulta como `postgres` la ABSUELVE en vez de probarla: salta el RLS.
       */
      const cfg = await this.knex.transaction(async (trx) => {
        await trx.raw("select set_config('app.tenant_id', ?, true)", [MEGA]);
        return trx('commercial.kepler_push_switch').first<{ huella: string | null }>(
          trx.raw(`md5(coalesce(string_agg(
               sucursal || ':' || tipo || ':' || encendida::text || ':' || coalesce(tope_dia, -1)::text,
               '|' ORDER BY tipo, sucursal), '')) AS huella`),
        );
      });

      const huella = String(cfg?.huella ?? '');
      if (huellaNoMedida(huella)) {
        // ⛔ Se DICE. Una huella de cero filas es constante, y una firma con un campo constante deja al
        //    motor exactamente como estaba antes de [CB.62.30]: dormido, sin error y sin que se note.
        this.logger.warn(`${period}: la huella de la configuración no se pudo medir (cero filas: ¿RLS sin tenant?); ` +
          'el motor vuelve a depender sólo del dato — [CB.62.30] queda sin efecto');
      }
      const iso = (v: Date | null | undefined): string => (v ? new Date(v).toISOString() : '');
      return {
        kepFilas: Number(kep?.filas ?? 0),
        kepUltima: iso(kep?.ultima),
        kepCentavos: Number(kep?.centavos ?? 0),
        bancoFilas: Number(banco?.filas ?? 0),
        bancoUltimo: iso(banco?.ultimo),
        cfgHuella: huella,
      };
    } catch (e: unknown) {
      // Una firma que no se pudo medir NO se finge igual a la anterior: eso dejaría al motor
      // dormido para siempre. Se devuelve la vacía, que decide `sin_datos` y lo dice en el log.
      this.logger.warn(`${period}: no pude medir la firma: ${(e as Error)?.message}`);
      return firmaVacia;
    }
  }
}
