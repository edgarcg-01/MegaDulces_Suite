import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ContactosDelProveedor, GuardarContactoDto, PapelContacto } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[PQ.3.32]` Los contactos del proveedor en su ficha: `/api/compras/proveedores/contactos`. Leer pide las llaves de Citas
 * (ver o agendar); corregir, `COMPRAS_CITAS_AGENDAR` (DC67).
 */
@Injectable({ providedIn: 'root' })
export class ContactosProveedorService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/compras/proveedores/contactos`;

  leer(codigo: string): Observable<ContactosDelProveedor> {
    return this.http.get<ContactosDelProveedor>(`${this.base}/${encodeURIComponent(codigo)}`);
  }

  guardar(codigo: string, papel: PapelContacto, dto: GuardarContactoDto): Observable<ContactosDelProveedor> {
    return this.http.put<ContactosDelProveedor>(`${this.base}/${encodeURIComponent(codigo)}/${papel}`, dto);
  }
}
