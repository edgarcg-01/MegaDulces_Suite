import { Injectable, Logger, Optional } from '@nestjs/common';

import { ChecadoKeplerService } from './checado-kepler.service';
import { EmbarcadoKeplerService } from './embarcado-kepler.service';
import { SurtidoKeplerService } from './surtido-kepler.service';

/** Una etapa con su pasada. `pasada` ausente = el servicio no está en este módulo: se salta. */
export interface EtapaConPasada {
  etapa: 'surtido' | 'checado' | 'embarcado';
  pasada?: (tenantId: string) => Promise<unknown>;
}

export interface ResultadoEnOrden {
  corridas: string[];
  fallidas: string[];
}

/**
 * `[GP.12.6]` Corre las pasadas UNA DESPUÉS DE OTRA, en el orden en que Kepler avanza el pedido (surtido → checado →
 * embarcado). Una que falla no frena a las siguientes: cada bandeja es independiente y lo que no se escribió sigue
 * `pendiente` para la próxima. Función pura respecto de Kepler: sólo llama a lo que le pasan.
 */
export async function pasadasEnOrden(etapas: readonly EtapaConPasada[], tenantId: string, logger: Pick<Logger, 'error'>): Promise<ResultadoEnOrden> {
  const r: ResultadoEnOrden = { corridas: [], fallidas: [] };
  for (const e of etapas) {
    if (!e.pasada) continue;
    try {
      await e.pasada(tenantId);
      r.corridas.push(e.etapa);
    } catch (err) {
      r.fallidas.push(e.etapa);
      logger.error(`[GP.12.6] la pasada de ${e.etapa} → Kepler falló: ${(err as Error)?.message}`);
    }
  }
  return r;
}

/**
 * `[GP.12.6]` — **Lo que no se pudo escribir en Kepler se reintenta solo, por EVENTO.**
 *
 * Antes cada etapa corría su pasada sólo cuando entraba algo nuevo de ESA etapa: un CHECADO que Kepler no aceptó a las
 * 13:00 esperaba al siguiente checado, aunque el almacén siguiera surtiendo y cargando. Ahora cualquiera de los tres
 * actos (cerrar una ola, terminar un checado, terminar una carga) corre las TRES pasadas, en orden, haya o no entrado
 * algo nuevo.
 *
 * ⛔⛔ No hay `@Cron` y no debe haberlo (regla de Edgar, 2026-11-10: «ningún importer y ningún cron»; CANON.6). El anexo
 * ST §14.2 proponía un reloj de 5 min; se cambió por el evento, igual que `[ALC.7.17]`. El hueco que queda: lo que falla
 * en el ÚLTIMO acto del día espera al primero del día siguiente, y mientras tanto se ve en «Por capturar en Kepler».
 *
 * Lo que NO cambia: interruptor y tope por sucursal, sólo lo `pendiente` (lo rechazado y lo dudoso siguen pidiendo a una
 * persona), y el reclamo por fila que impide que dos pasadas escriban el mismo pedido (`pasadaDeBandeja`).
 *
 * Dentro de un mismo proceso, un disparo que llega con otra vuelta corriendo no arranca una segunda en paralelo: deja
 * pedida UNA vuelta más, que corre al terminar la actual (así un renglón que entró a media vuelta no espera al siguiente
 * acto). Entre procesos, el reclamo por fila ya evita escribir dos veces.
 */
@Injectable()
export class KeplerPasadasService {
  private readonly logger = new Logger(KeplerPasadasService.name);
  private readonly enCurso = new Map<string, Promise<void>>();
  private readonly otraVuelta = new Set<string>();

  constructor(
    @Optional() private readonly surtido?: SurtidoKeplerService,
    @Optional() private readonly checado?: ChecadoKeplerService,
    @Optional() private readonly embarcado?: EmbarcadoKeplerService,
  ) {}

  etapas(): EtapaConPasada[] {
    return [
      { etapa: 'surtido', pasada: this.surtido ? (t) => this.surtido!.pasada(t) : undefined },
      { etapa: 'checado', pasada: this.checado ? (t) => this.checado!.pasada(t) : undefined },
      { etapa: 'embarcado', pasada: this.embarcado ? (t) => this.embarcado!.pasada(t) : undefined },
    ];
  }

  /**
   * Dispara las tres pasadas sin que quien llama espere (su acto ya quedó guardado y no puede caerse por Kepler).
   * Devuelve la promesa de la vuelta en curso para las pruebas; quien llama la ignora (`void`).
   */
  correr(tenantId: string, motivo: string): Promise<void> {
    const actual = this.enCurso.get(tenantId);
    if (actual) {
      this.otraVuelta.add(tenantId);
      return actual;
    }
    const vuelta = (async () => {
      try {
        do {
          this.otraVuelta.delete(tenantId);
          const r = await pasadasEnOrden(this.etapas(), tenantId, this.logger);
          if (r.fallidas.length) this.logger.warn(`[GP.12.6] tras ${motivo}: fallaron ${r.fallidas.join(', ')}; lo pendiente sigue en su bandeja`);
        } while (this.otraVuelta.has(tenantId));
      } finally {
        this.enCurso.delete(tenantId);
      }
    })();
    this.enCurso.set(tenantId, vuelta);
    return vuelta;
  }

  /** Espera la vuelta en curso del tenant, si hay, SIN pedir otra (a diferencia de `correr`). Para pruebas y cierres. */
  esperar(tenantId: string): Promise<void> {
    return this.enCurso.get(tenantId) ?? Promise.resolve();
  }
}
