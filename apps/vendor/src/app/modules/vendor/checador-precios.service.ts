import { Injectable, inject } from '@angular/core';
import { CopiaDePrecios } from '@megadulces/ui-web/campo';
import { environment } from '../../../environments/environment';
import { OfflineDatabaseService } from '../../core/services/offline-database.service';

export { TIMEOUT_EN_LINEA_MS } from '@megadulces/ui-web/campo';
export type { ClaveDeCodigo, HalladoEnCopia } from '@megadulces/ui-web/campo';

/**
 * `[VTK.17]` Checador de precios del vendedor: en línea primero, copia del teléfono después. Cómo se consulta y cuándo vence la
 * copia vive en `libs/ui-web/src/campo/copia-de-precios.ts` (`[RD.CAJA.9]`); aquí, dónde la guarda esta app.
 */
@Injectable({ providedIn: 'root' })
export class ChecadorPreciosService extends CopiaDePrecios {
  protected override readonly offline = inject(OfflineDatabaseService);
  protected override readonly base = environment.apiUrl;
}
