import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { MiradaAlAviso, PgListenService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { PARAMETROS_PROPUESTOS, planearPasada } from '@megadulces/contracts';
import type { CarrilDeSucursal, PlanDePasada } from '@megadulces/contracts';

import { CustomerLedgerService } from './customer-ledger.service';
import { armarBandeja, leerBandeja } from './autorizacion-pedidos.service';
import { AutorizacionDecisionService } from './autorizacion-decision.service';
import { AvisoAutorizacionAutomaticaService } from './aviso-autorizacion-automatica.service';

/**
 * `[GP.A.3.a]` **El carril por evento de la autorización de pedidos TELEMARK.**
 *
 * Hasta el 2026-12-03 la regla se calculaba y **nadie la ejecutaba**: `decidirAutorizacion` sólo se
 * llamaba desde `armarBandeja` —una lectura— y el único camino que escribe era el `POST` del panel, que
 * exige usuario con sesión. *Cifra: 550 decisiones del 24-nov al 3-dic, **ninguna automática**.*
 *
 * ── El orden, de `FASE_GP_ANEXO_AUTORIZACION_PEDIDOS.md` §5f ───────────────────────────────────────
 *  1. **SANEAR** los restos de centavos en Kepler, para que los dos sistemas vean la misma cartera.
 *  2. **DECIDIR** con la regla, sobre la cartera ya saneada.
 *  3. **EJECUTAR** lo que la regla manda autorizar, hasta el tope del día.
 *
 * Este bloque construye **el carril y el plan** (pasos de disparo y decisión). Las dos escrituras las
 * engancha `GP.A.3.b`/`GP.R.4` en el mismo lugar, donde hoy está `ejecutar`.
 *
 * ── Por qué por evento y no por reloj ──────────────────────────────────────────────────────────────
 * Edgar, 2026-11-10: «ningún cron». Se copia el patrón canónico del repo (`MiradaAlAviso` +
 * `PgListenService`, como `CarteraPorEventoService` y `ExistenciaPorEventoService`), no se inventa uno.
 *
 * **Tres disparos, ninguno un reloj:**
 *  · `caja_fuente` — la ingesta avisa cada cambio real en `kepler_ods.kdm1`: ahí nace un pedido CREADO.
 *  · `cartera_sucia` — cambió la cartera de un cliente (un cobro, una nota, un ajuste). Sin esto, un
 *    pedido detenido por deuda no pasaría nunca aunque el cliente pague (Edgar, 2026-11-20).
 *  · la mirada al arrancar — `NOTIFY` no se persiste: lo emitido mientras nadie escucha se pierde.
 *
 * ── ⛔⛔ Por que TODA consulta sale por `TenantKnexService` y no por la conexion cruda ────────────
 * `commercial.kepler_push_switch` y `finance.order_authorizations` tienen **RLS forzado**
 * (`tenant_id = current_tenant_id()`). Una consulta por el pool crudo no trae `app.tenant_id`, asi que
 * **devuelve cero filas sin error**. Medido en prod el 2026-12-03, a los 30 s de encender: la primera
 * pasada dijo «no hay ningun carril de autorizacion configurado» con **nueve** renglones en la tabla.
 *
 * ⭐ **Y las dos consultas se habian ejercido contra prod antes de empujar — con `psql` como
 * `postgres`, que es superusuario y SALTA el RLS.** Probar un SQL con una conexion de otros permisos
 * que la que lo va a correr no lo prueba: lo absuelve. Por eso aqui ya no se inyecta `KNEX_NEW_DB`:
 * lo que no esta no se puede usar por error.
 *
 * ⛔ **Nace APAGADO.** Sin `AUTORIZACION_POR_EVENTO=encendida` el carril no se engancha a nada. Un
 * carril que llega encendido a prod decide sobre dinero sin que nadie lo haya pedido.
 */
@Injectable()
export class AutorizacionPorEventoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AutorizacionPorEventoService.name);
  private mirada: MiradaAlAviso | null = null;
  private readonly cortar: Array<() => void> = [];
  private avisos = 0;
  private corriendo = false;

  constructor(
    private readonly listen: PgListenService,
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly cartera: CustomerLedgerService,
    private readonly decision: AutorizacionDecisionService,
    private readonly aviso: AvisoAutorizacionAutomaticaService,
  ) {}

  onModuleInit(): void {
    if (process.env['AUTORIZACION_POR_EVENTO'] !== 'encendida') {
      this.logger.log('[GP.A.3.a] carril por evento APAGADO (falta AUTORIZACION_POR_EVENTO=encendida)');
      return;
    }
    if (process.env['WORKER'] !== 'true') {
      this.logger.log('[GP.A.3.a] no escucho: este proceso no es el worker (WORKER distinto de true)');
      return;
    }
    this.mirada = new MiradaAlAviso(
      ESPERA_AUTORIZACION_MS,
      () => this.firma(),
      () => this.pasada().then(() => undefined),
      (e) => this.logger.error(`[GP.A.3.a] la pasada falló: ${(e as Error)?.message} — se reintenta al próximo aviso`),
    );
    for (const canal of [CANAL_KDM1, CANAL_CARTERA]) {
      try {
        this.cortar.push(this.listen.escuchar(canal, () => { this.avisos++; this.mirada?.avisar(); }));
        this.logger.log(`[GP.A.3.a] escuchando ${canal}`);
      } catch (e: unknown) {
        // Se declara: sin este canal el carril pierde uno de sus disparos y hay que saberlo.
        this.logger.error(`[GP.A.3.a] NO pude escuchar ${canal}: ${(e as Error)?.message} — ese disparo queda muerto`);
      }
    }
    this.cortar.push(this.listen.alConectar(() => this.mirada?.avisar()));
    this.mirada.avisar(); // lo que pasó mientras el proceso estuvo abajo
  }

  onModuleDestroy(): void {
    for (const c of this.cortar.splice(0)) c();
    this.mirada?.detener();
  }

  /**
   * La firma barata: si no cambió, no hay nada que hacer. `caja_fuente` avisa por CUALQUIER documento
   * de `kdm1` —ventas, caja, compras—, así que sin firma la pasada correría por cosas que no le tocan.
   *
   * Mira las tres cosas que pueden cambiar el plan: cuántos pedidos TELEMARK esperan, cuántas veces ya
   * decidió la Suite hoy (el tope) y cómo están los interruptores.
   */
  private async firma(): Promise<string> {
    const r = await this.tenantCtx.run({ tenantId: TENANT, roleName: 'system' },
      () => this.tk.run(async (trx) => ((await trx.raw(FIRMA_SQL)).rows as Array<Record<string, unknown>>)[0] ?? {}));
    return `${r['pedidos'] ?? '?'}|${r['ultimo'] ?? '?'}|${r['decisiones'] ?? '?'}|${r['carril'] ?? '?'}`;
  }

  /**
   * Una pasada: lee los carriles, arma la bandeja de cada sucursal que puede trabajar y planea.
   *
   * ⛔ **Una sucursal por lectura, no todas juntas.** La bandeja completa cuesta ~26 s contra prod
   * (medido el 2026-11-23) porque recorre la cartera de todos los clientes; por sucursal son ~200 ms.
   */
  async pasada(): Promise<PlanDePasada[]> {
    if (this.corriendo) {
      this.logger.log('[GP.A.3.a] ya hay una pasada corriendo: ésta se salta (la próxima la recoge)');
      return [];
    }
    this.corriendo = true;
    try {
      return await this.tenantCtx.run({ tenantId: TENANT, roleName: 'system' }, () => this.correr());
    } finally {
      this.corriendo = false;
    }
  }

  private async correr(): Promise<PlanDePasada[]> {
    const carriles = await this.carriles();
    // Donde NO hay nada que hacer no se lee la bandeja: una sucursal apagada y sin restos no cuesta.
    if (!carriles.length) {
      this.logger.log('[GP.A.3.a] no hay ningún carril de autorización configurado: nada que recorrer');
      return [];
    }
    const planes: PlanDePasada[] = [];
    for (const carril of carriles) {
      try {
        planes.push(await this.planDe(carril));
      } catch (e: unknown) {
        // Una sucursal que falla no tumba a las demás; se declara cuál y por qué.
        this.logger.error(`[GP.A.3.a] ${carril.sucursal}: la pasada falló (${(e as Error)?.message})`);
      }
    }
    for (const p of planes) {
      if (p.desacuerdo_carril) this.logger.error(`[GP.A.3.a] ${p.sucursal}: ⛔ ${p.desacuerdo_carril}`);
      if (p.sanear.length || p.autorizar.length || p.aplazados) {
        this.logger.log(
          `[GP.A.3.a] ${p.sucursal}: sanear ${p.sanear.length} cliente(s) · autorizar ${p.autorizar.length}`
          + `${p.aplazados ? ` (${p.aplazados} aplazado(s) por el tope)` : ''} · esperan a una persona ${p.esperan_persona}`);
      } else if (p.motivo) {
        this.logger.debug(`[GP.A.3.a] ${p.sucursal}: ${p.motivo}`);
      }
      await this.ejecutar(p);
    }
    return planes;
  }

  /** El plan de UNA sucursal, con la misma lectura y la misma regla que la bandeja de la pantalla. */
  private async planDe(carril: CarrilDeSucursal): Promise<PlanDePasada> {
    return this.tk.run(async (trx) => {
      const fuente = await this.cartera.fuenteCartera(trx);
      const freshness = await this.cartera.freshness(trx, fuente);
      const lectura = await leerBandeja(trx, TENANT, fuente.rel, carril.sucursal, freshness, PARAMETROS_PROPUESTOS);
      return planearPasada(armarBandeja(lectura, PARAMETROS_PROPUESTOS), carril);
    });
  }

  /** Los renglones del interruptor, tal como los ve la regla (la misma tabla, la misma consulta). */
  private async carriles(): Promise<CarrilDeSucursal[]> {
    const rows = await this.tk.run(async (trx) => (await trx.raw(CARRILES_SQL, [TENANT])).rows);
    return (rows as Array<Record<string, unknown>>).map((r) => ({
      sucursal: String(r['sucursal']),
      encendida: r['encendida'] === true,
      tope_dia: r['tope_dia'] == null ? null : Number(r['tope_dia']),
    }));
  }

  /**
   * `[GP.A.3.b]` **Ejecutar el plan.** La autorización ya se escribe; el saneo (`GP.R.4`) todavía no, y
   * mientras no esté **se declara** en vez de callarse (ADR-056).
   *
   * ⛔ **Por qué autorizar sin el saneo NO es autorizar sobre cartera sucia.** El orden de §5f pone el
   * saneo primero porque es lo que destraba a los clientes que **Kepler** frena por centavos. Para
   * *nuestra* decisión no cambia nada: la regla ya ignora los restos de hasta $10 (D-R1), así que lo
   * que manda autorizar lo manda con o sin saneo. Lo que falta sin `GP.R.4` es el otro lado — que la
   * pantalla de Kepler deje de frenar a esos 31 clientes — y por eso el renglón del saneo sigue
   * saliendo en el registro con su cifra, para que no se olvide que está pendiente.
   *
   * ⛔ **Nada de esto escribe si falta un candado.** Son cuatro, y los cuatro viven fuera de aquí:
   * `AUTORIZACION_POR_EVENTO` (que el carril corra), `KEPLER_AUTORIZACION_PEDIDOS` (que el adaptador
   * escriba en el ERP), el interruptor de la sucursal y su **tope del día**, hoy opcional (D-A16). `planearPasada` ya
   * dejó `p.autorizar` vacío si alguno falta; aquí no se vuelve a decidir, se ejecuta.
   */
  private async ejecutar(p: PlanDePasada): Promise<void> {
    if (p.sanear.length) {
      // ⬜ `GP.R.4`. Se dice con su cifra: un pendiente que no se nombra se vuelve invisible.
      this.logger.warn(
        `[GP.A.3.a] ${p.sucursal}: ⬜ el saneo NO se ejecuta todavía (falta GP.R.4): `
        + `${p.sanear.length} cliente(s) con $${p.sanear.reduce((s, c) => s + c.pesos, 0).toFixed(2)} que Kepler sigue cobrando`);
    }
    if (!p.autorizar.length) return;

    let escritos = 0;
    for (const ped of p.autorizar) {
      try {
        const r = await this.decision.autorizarAutomatico(ped.sucursal, ped.serie, ped.folio);
        if (r.escrito) {
          escritos++;
          this.logger.log(`[GP.A.3.b] ${ped.sucursal}: autorizado solo ${ped.serie}-${ped.folio.trim()} · ${ped.cliente_nombre ?? ped.cliente} · ${r.motivo}`);
        } else {
          // No es una falla: casi siempre es un candado haciendo su trabajo. Se dice cuál.
          this.logger.log(`[GP.A.3.b] ${ped.sucursal}: ${ped.serie}-${ped.folio.trim()} NO se autorizó (${r.corte ?? 'kepler'}): ${r.motivo}`);
        }
      } catch (e: unknown) {
        // Un pedido que revienta no se lleva a los demás ni a la pasada.
        this.logger.error(`[GP.A.3.b] ${ped.sucursal}: ${ped.serie}-${ped.folio.trim()} falló: ${(e as Error)?.message}`);
      }
    }

    // `[GP.A.3.c]` El aviso va DESPUÉS de escribir y lee de la base lo que falta avisar, no lo que
    // acabamos de hacer: si el correo se cae, la pasada siguiente lo recoge sin que nadie lo recuerde.
    if (escritos) await this.aviso.avisarPendientes();
  }
}

/** El tenant único de la suite; el worker no viene de una petición y no hereda contexto. */
const TENANT = '00000000-0000-0000-0000-00000000d01c';

/** La ingesta avisa aquí cada cambio real en `kepler_ods.kdm1`: ahí nace un pedido CREADO. */
export const CANAL_KDM1 = 'caja_fuente';
/** `[CXC.21]` Cambió la cartera de un cliente: hay que volver a mirar sus pedidos detenidos. */
export const CANAL_CARTERA = 'cartera_sucia';

/**
 * Lo que se espera tras el primer aviso antes de mirar. `caja_fuente` da ~15 avisos en 90 s en horario
 * hábil (medido el 2026-11-10); juntarlos en una pasada vale más que correr quince veces. 30 s también
 * deja margen a que `cartera_sucia` termine de recalcular la cuenta que acaba de cambiar: decidir sobre
 * una cartera a medio recalcular es el defecto que §5f cierra.
 */
export const ESPERA_AUTORIZACION_MS = 30_000;

/** Los interruptores de autorización, por sucursal. Sin renglón = apagada (la regla lo trata igual). */
export const CARRILES_SQL = `
  SELECT sucursal, encendida, tope_dia
    FROM commercial.kepler_push_switch
   WHERE tenant_id = ? AND tipo = 'autorizacion'
   ORDER BY sucursal`;

/**
 * La firma. ⛔ No mira el reloj ni la hora: si lo hiciera, cambiaría sola y la pasada correría siempre,
 * que es justo lo que la firma existe para evitar.
 */
export const FIRMA_SQL = `
  SELECT (SELECT count(*) FROM kepler_ods.kdm1 k
           WHERE k.c2 = 'U' AND k.c3 = 'D' AND k.c4 = 40 AND k.c1 = k.sucursal
             AND k.c27 = 'TELEMARK' AND k.c11 = 'CREADO' AND coalesce(k.c43, '') <> 'C') AS pedidos,
         (SELECT coalesce(max(k.c9)::text, '-') FROM kepler_ods.kdm1 k
           WHERE k.c2 = 'U' AND k.c3 = 'D' AND k.c4 = 40 AND k.c1 = k.sucursal
             AND k.c27 = 'TELEMARK' AND k.c11 = 'CREADO' AND coalesce(k.c43, '') <> 'C') AS ultimo,
         (SELECT count(*) FROM finance.order_authorizations) AS decisiones,
         (SELECT coalesce(string_agg(s.sucursal || ':' || s.encendida || ':' || coalesce(s.tope_dia::text, '-'), ',' ORDER BY s.sucursal), '-')
            FROM commercial.kepler_push_switch s WHERE s.tipo = 'autorizacion') AS carril`;
