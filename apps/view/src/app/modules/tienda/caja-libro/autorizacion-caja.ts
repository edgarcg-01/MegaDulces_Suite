/**
 * `[PDV.QR]` DH — La caja de tienda pide la autorización de quien supervisa: el código del QR de su teléfono o su PIN.
 * `[RD.CAJA.5]` La comprobación vive en la biblioteca común (`@megadulces/ui-web/caja`), que comparte con la caja de ruta;
 * aquí sólo queda cómo llama esta app a la central.
 */
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import type { LlavesDeAutorizacion, PedirAutorizacion, RespuestaAutorizacion } from '@megadulces/contracts/pos/autorizacion-caja';
import { AutorizadorCaja, leerLlaves } from '@megadulces/ui-web/caja';
import { environment } from '../../../../environments/environment';
import { uuidV4 } from '../../../core/utils/uuid';

export {
  claveLlaves, CLAVE_USADOS, comprobarSinRed, conAutorizacion, leerLlaves, SIN_VALIDAR, sinValidar, verificarFirmaWeb,
  type Autorizado, type LlavesGuardadas, type Sello, type VerificarFirma,
} from '@megadulces/ui-web/caja';

@Injectable({ providedIn: 'root' })
export class AutorizacionCajaService extends AutorizadorCaja {
  constructor() {
    const http = inject(HttpClient), url = `${environment.apiUrl}/commercial/pos/approvals`;
    super({
      llaves: (suc: string) => firstValueFrom(http.get<LlavesDeAutorizacion>(url + '/keys', { params: { warehouse_code: suc }, headers: { 'ngsw-bypass': 'true' } }).pipe(timeout(8000))),
      autorizar: (p: PedirAutorizacion) => firstValueFrom(http.post<RespuestaAutorizacion>(url, p).pipe(timeout(5000))),
    }, uuidV4);
  }

  /** `[PDV.DIS]` ¿Aquí se puede pedir a distancia? Lo dice la central al bajar las llaves; lo que no se sabe, es que no. */
  aDistancia(suc: string | null): boolean {
    let alm: Storage | undefined;
    try { alm = globalThis.localStorage; } catch { return false; }
    return !!suc && leerLlaves(alm, suc)?.a_distancia === true;
  }
}
