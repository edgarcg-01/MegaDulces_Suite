import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import type {
  AccionDecisionPedido, BandejaAutorizacion, LimitesSinCapturar, PedidoAutorizadoSolo, PedidoPorAutorizar, PedidosPasaronSolos, ResultadoDecisionPedido,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[GP.A.4]` La bandeja «Por autorizar» de Crédito y cobranza (anexo EA de GP, §3.6) y `[GP.A.5]` la decisión que
 * toma sobre un pedido. Servicio propio para no mezclarlo con el de Cartera.
 */
@Injectable({ providedIn: 'root' })
export class AutorizacionPedidosService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/finance/receivables/autorizacion-pedidos`;
  private readonly decisionUrl = `${environment.apiUrl}/finance/autorizacion-pedidos`;

  /**
   * `[GP.A.3.e]` Los clientes de credito sin limite en Kepler: la razon #1 por la que el motor dice que no.
   * Solo LEE: la Suite no escribe el padron de clientes (D1-b), asi que no hay un metodo para capturarlo.
   */
  limitesSinCapturar(): Observable<LimitesSinCapturar> {
    return this.http.get<LimitesSinCapturar>(`${this.decisionUrl}/limites-sin-capturar`);
  }
  bandeja(sucursal?: string): Observable<BandejaAutorizacion> {
    const params = sucursal ? new HttpParams().set('sucursal', sucursal) : undefined;
    return this.http.get<BandejaAutorizacion>(this.url, { params });
  }

  /**
   * `[GP.A.5]` Autorizar o rechazar el pedido. El motivo es obligatorio: queda en la bitácora con quién y cuándo.
   * Autorizar escribe `kdm1.c11` en Kepler; rechazar no lo toca (el pedido sigue CREADO) y sólo deja dicho por qué.
   */
  decidir(p: Pick<PedidoPorAutorizar, 'sucursal' | 'serie' | 'folio'>, accion: AccionDecisionPedido, motivo: string): Observable<ResultadoDecisionPedido> {
    const folio = encodeURIComponent(p.folio.trim());
    return this.http.post<ResultadoDecisionPedido>(`${this.decisionUrl}/${p.sucursal}/${p.serie}/${folio}`, { accion, motivo });
  }

  /**
   * `[GP.A.3.c]` Lo que la Suite autorizó **sola** y Crédito y cobranza todavía no acusó.
   *
   * ⭐ Es el canal **principal** del aviso, no un respaldo del correo: medido el 2026-12-03, 12 de las
   * 14 personas que pueden autorizar no tienen correo capturado, así que un aviso sólo por correo
   * entregaría cero justo a quien le toca.
   */
  automaticos(): Observable<PedidoAutorizadoSolo[]> {
    return this.http.get<PedidoAutorizadoSolo[]>(`${this.decisionUrl}/automaticos`);
  }

  /** `[GP.A.3.f]` Lo que pasó solo en los últimos días, visto o no, con su estado de hoy en Kepler y su factura. */
  historialAutomaticos(dias = 30): Observable<PedidosPasaronSolos> {
    return this.http.get<PedidosPasaronSolos>(`${this.decisionUrl}/automaticos/historial`, { params: new HttpParams().set('dias', dias) });
  }

  /** El acuse: «ya los miré». Sin `ids` acusa toda la tanda pendiente. */
  acusarAutomaticos(ids?: string[]): Observable<{ vistos: number }> {
    return this.http.post<{ vistos: number }>(`${this.decisionUrl}/automaticos/visto`, ids?.length ? { ids } : {});
  }
}
