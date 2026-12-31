import { Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { warehouseName } from '@megadulces/contracts';
import { ESCALA_A_DIRECCION_S, VIGENCIA_SOLICITUD_S, type ActoADistancia } from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { CommercialPushService } from '../commercial-push/commercial-push.service';
import { aQuienAvisar, type AvisoPendiente, type PuedeEnSucursal } from './pos-a-distancia';

const QUE: Record<ActoADistancia, string> = {
  apertura: 'abrir turno', corte: 'hacer el corte', quitar: 'quitar un producto', bajar: 'quitar una pieza', cancelar: 'cancelar un ticket', devolver: 'devolver un ticket',
};
const ICONO = '/assets/icons/icon-192x192.png';

/**
 * `[PDV.DIS]` DL — El aviso que suena en el teléfono. Dice la sucursal y qué se pide; el importe no, porque se lee con el
 * teléfono bloqueado. Es sólo el timbre: la solicitud vive en la base y se ve en la pantalla aunque no haya sonado.
 *
 * No hay reloj propio. La caja que espera pregunta cada dos segundos, y con esa pregunta se avisa a Dirección al cumplirse el
 * minuto: si la caja ya no espera, a nadie se le molesta. Lo ya avisado se recuerda en memoria; si la API reinicia, a lo más
 * el teléfono recibe el mismo aviso otra vez, y su `tag` lo reemplaza.
 */
@Injectable()
export class PosADistanciaAvisos {
  private readonly log = new Logger(PosADistanciaAvisos.name);
  private readonly dichas = new Map<string, { pedidaMs: number; ids: Set<string>; escalada: boolean }>();
  constructor(private readonly push: CommercialPushService) {}

  /** Sólo al pedirla y al cruzar el minuto: las demás preguntas de la caja no cuestan nada más. */
  toca(id: string): boolean {
    const d = this.dichas.get(id);
    return !d || (!d.escalada && Date.now() - d.pedidaMs >= ESCALA_A_DIRECCION_S * 1000);
  }

  leer(trx: Knex.Transaction, tenantId: string, id: string, puedeEn: PuedeEnSucursal): Promise<AvisoPendiente | null> { return aQuienAvisar(trx, tenantId, id, puedeEn); }

  /** Se llama fuera de la transacción y sin esperarla: si el aviso falla, la solicitud sigue viva. */
  async mandar(id: string, a: AvisoPendiente): Promise<void> {
    for (const [k, v] of this.dichas) if (Date.now() - v.pedidaMs > 2 * VIGENCIA_SOLICITUD_S * 1000) this.dichas.delete(k);
    const d = this.dichas.get(id) ?? { pedidaMs: Date.now() - a.edad_s * 1000, ids: new Set<string>(), escalada: false };
    d.escalada = a.edad_s >= ESCALA_A_DIRECCION_S;
    const nuevos = a.ids.filter((u) => !d.ids.has(u));
    for (const u of nuevos) d.ids.add(u);
    this.dichas.set(id, d);
    let sonaron = 0;
    await Promise.all(nuevos.map(async (u) => {
      try {
        sonaron += (await this.push.sendToUser(u, {
          title: 'Solicitud de caja', body: `${warehouseName(a.warehouse_code)}: ${QUE[a.acto]}. Vence en unos minutos.`, url: '/tienda/solicitudes-caja', tag: 'caja-' + id, icon: ICONO, abre: true,
          ttlS: Math.max(1, Math.ceil(VIGENCIA_SOLICITUD_S - a.edad_s)),
        })).sent;
      } catch (e) { this.log.warn(`[PDV.DIS] no salió el aviso de la solicitud ${id}: ${(e as Error)?.message}`); }
    }));
    if (nuevos.length) this.log.log(`[PDV.DIS] solicitud ${id}: ${nuevos.length} por avisar, ${sonaron} teléfonos con aviso, a los ${Math.round(a.edad_s)} s de pedida`);
  }

  /** Quien tenga la contraseña podría registrar su propio teléfono: al dueño le suena en los que ya tenía. */
  async otroTelefono(userId: string, etiqueta: string): Promise<void> {
    try {
      await this.push.sendToUser(userId, {
        title: 'Registraste otro teléfono', body: `Ahora se autoriza en la caja con: ${etiqueta}. Si no fuiste tú, avisa a Prevención.`, url: '/tienda/autorizar', tag: 'caja-telefono', icon: ICONO, abre: true, ttlS: 86_400,
      });
    } catch (e) { this.log.warn(`[PDV.DIS] no salió el aviso de otro teléfono: ${(e as Error)?.message}`); }
  }
}
