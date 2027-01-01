import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  DecideProductPriceChangeDto,
  ProductPriceChangeActionResultDto,
  ProductPriceChangeDetailDto,
  ProductPriceChangeListDto,
  ProductPriceChangePlanDto,
  ProductPriceChangeStatus,
  ProductPriceEvidenceDto,
  ProductPriceReviewListDto,
  ProductPriceStateDto,
  ProposeProductPriceChangeDto,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** `[CPK.1.4]` Cambios de costo y precio de un producto: `/api/commercial/product-price-changes` (R1 C2). */
@Injectable({ providedIn: 'root' })
export class CambiosPrecioService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/product-price-changes`;

  lista(f: { status?: ProductPriceChangeStatus | null; product_code?: string | null; limit?: number }): Observable<ProductPriceChangeListDto> {
    let p = new HttpParams().set('limit', String(f.limit ?? 200));
    if (f.status) p = p.set('status', f.status);
    if (f.product_code) p = p.set('product_code', f.product_code);
    return this.http.get<ProductPriceChangeListDto>(this.base, { params: p });
  }

  detalle(id: string): Observable<ProductPriceChangeDetailDto> {
    return this.http.get<ProductPriceChangeDetailDto>(`${this.base}/${encodeURIComponent(id)}`);
  }

  estado(codigo: string): Observable<ProductPriceStateDto> {
    return this.http.get<ProductPriceStateDto>(`${this.base}/product/${encodeURIComponent(codigo)}`);
  }

  /** `[CPK.1.9.5]` Lo que hoy conviene revisar, leído de Kepler. */
  porRevisar(): Observable<ProductPriceReviewListDto> {
    return this.http.get<ProductPriceReviewListDto>(`${this.base}/review`);
  }

  vistaPrevia(dto: ProposeProductPriceChangeDto): Observable<ProductPriceChangePlanDto> {
    return this.http.post<ProductPriceChangePlanDto>(`${this.base}/preview`, dto);
  }

  proponer(dto: ProposeProductPriceChangeDto): Observable<ProductPriceChangeActionResultDto> {
    return this.http.post<ProductPriceChangeActionResultDto>(this.base, dto);
  }

  subirEvidencia(archivo: File): Observable<ProductPriceEvidenceDto> {
    const fd = new FormData();
    fd.append('file', archivo, archivo.name);
    return this.http.post<ProductPriceEvidenceDto>(`${this.base}/evidence`, fd);
  }

  aprobar(id: string, dto: DecideProductPriceChangeDto = {}): Observable<ProductPriceChangeActionResultDto> {
    return this.http.post<ProductPriceChangeActionResultDto>(`${this.base}/${encodeURIComponent(id)}/approve`, dto);
  }

  rechazar(id: string, dto: DecideProductPriceChangeDto): Observable<ProductPriceChangeActionResultDto> {
    return this.http.post<ProductPriceChangeActionResultDto>(`${this.base}/${encodeURIComponent(id)}/reject`, dto);
  }

  cancelar(id: string, dto: DecideProductPriceChangeDto): Observable<ProductPriceChangeActionResultDto> {
    return this.http.post<ProductPriceChangeActionResultDto>(`${this.base}/${encodeURIComponent(id)}/cancel`, dto);
  }
}
