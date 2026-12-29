import { Injectable, inject } from '@angular/core';
import { CopiaDePrecios } from '@megadulces/ui-web/campo';
import { environment } from '../../environments/environment';
import { GuardadoDb } from './guardado.db';

/** Los precios de la sucursal, guardados en el equipo. Las reglas son las del checador del vendedor (`CopiaDePrecios`). */
@Injectable({ providedIn: 'root' })
export class PreciosRutaService extends CopiaDePrecios {
  protected override readonly offline = inject(GuardadoDb);
  protected override readonly base = environment.apiUrl;
}
