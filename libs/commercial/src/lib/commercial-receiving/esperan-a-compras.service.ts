import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import { CAPTURISTA_SUITE, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { DIAS_DEL_CONTROL, type EsperaACompras, type EsperanAComprasResponse } from '@megadulces/contracts';
import { AvisoAComprasService } from './aviso-a-compras.service';
import { anotarEvento, avisadasACompras, EVENTOS, llaveDeDetenida, llaveDeDistinta, queEspera } from './avisos-de-la-orden';
import { comoSeLlaman, enQueFueDistinta, leerContraLoPedido, llegoDistinta } from './contra-lo-pedido';
import { LE_TOCA } from './estado-de-la-orden';
import type { Fichas } from './lo-que-se-espera';
import { leerOrdenes, type Orden } from './ordenes-de-la-sucursal';

/** De una recepción que llegó distinta se avisa sólo si se acaba de cerrar: lo viejo ya no se puede reclamar. */
const DIAS_PARA_AVISAR_DISTINTA = 3;
/** La campana pregunta cada pocos minutos desde cada equipo de Compras: la cuenta se guarda un minuto. */
const CUENTA_MS = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const esperaACompras = (o: Orden): boolean => o.estado === 'detenida' && !!o.motivo && LE_TOCA[o.motivo] === 'compras';

/**
 * `[PQ.112.23]` **Lo que la recepción le dejó a Compras** (DR46, Edgar 2026-12-31), además de los reclamos contra el vale:
 *  · las órdenes detenidas que le tocan, leídas de su estado: salen solas de la lista cuando Kepler o la respuesta las mueven;
 *  · lo que alguien avisó (faltó mercancía, llegó distinta, un camión sin orden), hasta que Compras lo marca atendido.
 *
 * `revisar` corre al final de la pasada de la orden de entrada y avisa una sola vez por orden y motivo. Sólo de las sucursales
 * que ya reciben en la Suite: en las demás, Compras no espera nada de aquí.
 */
@Injectable()
export class EsperanAComprasService {
  private readonly logger = new Logger(EsperanAComprasService.name);
  private readonly cuenta = new Map<string, { n: number; hasta: number }>();

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    @Optional() private readonly aviso?: AvisoAComprasService,
  ) {}

  /** `GET commercial/receiving/claims/waiting` */
  async casos(): Promise<EsperanAComprasResponse> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const casos: EsperaACompras[] = [];
      for (const sucursal of await this.sucursales(trx)) {
        const ordenes = await leerOrdenes(trx, tenantId, sucursal);
        for (const o of ordenes.filter(esperaACompras)) {
          casos.push({
            id: `${sucursal}:${o.folio}`, clase: o.motivo === 'entro_con_otra' ? 'entro_con_otra' : 'detenida', sucursal, oc_folio: o.folio,
            proveedor_nombre: o.proveedor_nombre, motivo: o.motivo, texto: queEspera(o), desde: o.desde ?? `${o.doc_date}T18:00:00.000Z`, aviso_de: null,
          });
        }
      }
      const { rows } = await trx.raw(
        `SELECT e.id, e.kind, e.sucursal, e.oc_folio, e.detail, e.created_by, to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS desde
           FROM ${EVENTOS} e
          WHERE (e.kind IN ('truck_without_order', 'arrived_different')
                 -- Con su vale, lo que no llegó ya es un reclamo por producto: no se dice dos veces.
                 OR (e.kind = 'closed_missing' AND NOT EXISTS (
                       SELECT 1 FROM commercial.receiving_claims c JOIN commercial.purchase_entry_kepler_writes w ON w.id = c.entry_write_id
                        WHERE w.sucursal = e.sucursal AND w.oc_folio = e.oc_folio)))
            AND NOT EXISTS (SELECT 1 FROM ${EVENTOS} r WHERE r.replies_to = e.id)
          ORDER BY e.created_at`);
      type E = { id: string; kind: string; sucursal: string; oc_folio: string | null; detail: { proveedor?: string; texto?: string }; created_by: string; desde: string };
      const eventos = rows as E[];
      const seLlama = await comoSeLlaman(trx, eventos.map((e) => e.created_by));
      for (const e of eventos) {
        casos.push({
          id: e.id, clase: e.kind === 'truck_without_order' ? 'camion_sin_orden' : e.kind === 'arrived_different' ? 'llego_distinta' : 'no_llegaron', sucursal: e.sucursal, oc_folio: e.oc_folio,
          proveedor_nombre: e.detail.proveedor ?? null, motivo: null, texto: e.detail.texto ?? '', desde: e.desde, aviso_de: e.created_by === CAPTURISTA_SUITE ? null : seLlama(e.created_by),
        });
      }
      casos.sort((a, b) => a.desde.localeCompare(b.desde));
      this.cuenta.set(tenantId, { n: casos.length, hasta: Date.now() + CUENTA_MS });
      return { casos };
    });
  }

  /** Cuántos hay, para la campana. */
  async cuantos(): Promise<number> {
    const guardada = this.cuenta.get(this.tenantCtx.requireTenantId());
    return guardada && guardada.hasta > Date.now() ? guardada.n : (await this.casos()).casos.length;
  }

  /** `POST commercial/receiving/claims/waiting/:id/attended` — un aviso, no una orden detenida: ésa sale sola. Repetirlo no falla. */
  async atender(id: string): Promise<{ ok: true }> {
    if (!UUID.test(id)) throw new BadRequestException('Una orden detenida sale de la lista cuando se resuelve: no se marca atendida.');
    const tenantId = this.tenantCtx.requireTenantId();
    const quien = this.tenantCtx.get()?.username;
    if (!quien) throw new BadRequestException('No se sabe quién atiende: vuelve a entrar.');
    await this.tk.run(async (trx) => {
      const e = await trx(EVENTOS).where({ id }).whereIn('kind', ['truck_without_order', 'arrived_different', 'closed_missing']).first('id', 'sucursal', 'oc_folio');
      if (!e) throw new NotFoundException('Ese aviso no existe.');
      if (await trx(EVENTOS).where({ replies_to: id }).first('id')) return;
      await anotarEvento(trx, { tenantId, sucursal: e.sucursal, ocFolio: e.oc_folio, clase: 'attended', responde: id, llave: `attended:${id}`, quien });
    }).catch((e: unknown) => {
      if ((e as { code?: string })?.code === '23505') throw new ConflictException('Alguien más lo atendió en este momento.');
      throw e;
    });
    this.cuenta.delete(tenantId);
    return { ok: true };
  }

  /** Avisa a Compras de lo que se detuvo y de lo que se acaba de cerrar distinto a lo pedido. Nunca detiene la pasada. */
  async revisar(tenantId: string): Promise<number> {
    let avisos = 0;
    for (const sucursal of await this.tk.run(tenantId, (trx) => this.sucursales(trx))) {
      const nuevos = await this.tk.run(tenantId, async (trx) => {
        const r: Array<{ sucursal: string; ocFolio: string; titulo: string; mensaje: string }> = [];
        const fichas: Fichas = new Map();
        const ordenes = await leerOrdenes(trx, tenantId, sucursal, fichas);
        const de = (o: Orden): string => `${o.proveedor_nombre ? `${o.proveedor_nombre}, ` : ''}OC ${o.folio}`;
        for (const o of ordenes.filter(esperaACompras)) {
          const nuevo = await anotarEvento(trx, {
            tenantId, sucursal, ocFolio: o.folio, clase: 'stopped', llave: llaveDeDetenida(sucursal, o), quien: CAPTURISTA_SUITE,
            detalle: { motivo: o.motivo, con: o.con, proveedor: o.proveedor_nombre, texto: queEspera(o) },
          });
          if (nuevo) r.push({ sucursal, ocFolio: o.folio, titulo: 'una orden no avanza', mensaje: `${de(o)}. ${queEspera(o)}` });
        }
        const limite = new Date(Date.now() - DIAS_PARA_AVISAR_DISTINTA * 86_400_000).toISOString();
        const recientes = ordenes.filter((o) => o.estado === 'completada' && o.closed_at != null && o.closed_at > limite);
        const ya = await avisadasACompras(trx, sucursal, recientes);
        const contra = await leerContraLoPedido(trx, tenantId, sucursal, recientes.filter((o) => !ya.has(o.folio)), fichas);
        for (const o of recientes) {
          const c = contra.get(o.folio);
          if (!c || !llegoDistinta(c)) continue;
          const texto = `Llegó distinta a lo pedido: ${enQueFueDistinta(c)}.`;
          const nuevo = await anotarEvento(trx, {
            tenantId, sucursal, ocFolio: o.folio, clase: 'arrived_different', llave: llaveDeDistinta(sucursal, o.folio), quien: CAPTURISTA_SUITE,
            detalle: { ...c, proveedor: o.proveedor_nombre, texto },
          });
          if (nuevo) r.push({ sucursal, ocFolio: o.folio, titulo: 'llegó distinto a lo pedido', mensaje: `${de(o)}. ${texto}` });
        }
        return r;
      });
      for (const n of nuevos) if (this.aviso) await this.aviso.avisarCaso(tenantId, n);
      avisos += nuevos.length;
    }
    if (avisos) { this.cuenta.delete(tenantId); this.logger.log(`[PQ.112.23] ${avisos} aviso(s) nuevo(s) a Compras`); }
    return avisos;
  }

  /** Las que ya reciben en la Suite. */
  private async sucursales(trx: Knex): Promise<string[]> {
    const { rows } = await trx.raw(
      `SELECT DISTINCT sucursal FROM commercial.receiving_scan_lines WHERE created_at > now() - make_interval(days => ?::int) ORDER BY 1`, [DIAS_DEL_CONTROL]);
    return (rows as Array<{ sucursal: string }>).map((r) => r.sucursal);
  }
}
