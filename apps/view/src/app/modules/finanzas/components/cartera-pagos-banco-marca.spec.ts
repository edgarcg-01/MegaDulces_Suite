import { describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { CobroClienteDto, CobrosDeClienteDto } from '@megadulces/contracts';

import { AuthService } from '../../../core/services/auth.service';
import { CobrosClientesApi } from '../cobros-clientes.service';
import { CarteraPagosBancoComponent } from './cartera-pagos-banco.component';
import { enKeplerDelCliente } from './cartera-pagos-banco';

/** `[CAU.8.6]` Cartera › detalle del cliente › Pagos del banco: lo que ya está en Kepler se ve con quién lo escribió. */
const kep = (folio: string, facturas = ['0000951']) =>
  ({ sucursal: '06', folio, cliente: 'C1001', total: 1500, fecha_pago: '2026-12-09', forma_pago: '03', facturas });
const dep = (o: Partial<CobroClienteDto>): CobroClienteDto => ({
  renglon_banco: 'L1', fecha_banco: '2026-12-08', importe: 1500, evidencia: 'MD06C1001', estado: 'lista', motivo: null, por: 'codigo',
  sucursal: '06', cliente: 'C1001', cliente_nombre: 'ABARROTES LUPITA', cuentas: [{ sucursal: '06', cliente: 'C1001', nombre: 'ABARROTES LUPITA' }],
  factura: { folio: '0000951', fecha: '2026-12-01', saldo: 1500 }, forma_pago: '03', testigo: 'sin_cobro',
  cobro_kepler: null, registro: null, registrable: true, bloqueo: null,
  ...o,
});
const suite = dep({ renglon_banco: 'S', fecha_banco: '2026-12-10', testigo: 'coincide', registrable: false,
  registro: { estado: 'escrito', folio: '0000700', nota: null }, cobro_kepler: kep('0000700') });
const mano = dep({ renglon_banco: 'M', fecha_banco: '2026-12-05', testigo: 'coincide', registrable: false, cobro_kepler: kep('0000671') });
const falta = dep({ renglon_banco: 'F', fecha_banco: '2026-12-11' });

describe('[CAU.8.6] lo ya en Kepler del cliente', () => {
  it('trae sólo lo que ya está en Kepler, lo más nuevo arriba', () => {
    expect(enKeplerDelCliente([mano, falta, suite]).map((x) => x.renglon_banco)).toEqual(['S', 'M']);
  });

  it('⭐ en la ficha se ve cada depósito ya en Kepler con quién lo escribió y su folio, y el pendiente dice que falta', async () => {
    const d: CobrosDeClienteDto = { sucursal: '06', cliente: 'C1001', desde: '2026-11-12', hasta: '2026-12-11', dias: 30,
      renglones: [suite, mano, falta], registro_activo: ['06'], sin_timbre: [], open_invoices: [] };
    TestBed.configureTestingModule({
      imports: [CarteraPagosBancoComponent],
      providers: [
        { provide: CobrosClientesApi, useValue: { delCliente: () => of(d) } },
        { provide: AuthService, useValue: { user: signal({ permissions: {} }) } },
      ],
    });
    const f = TestBed.createComponent(CarteraPagosBancoComponent);
    f.componentRef.setInput('sucursal', '06');
    f.componentRef.setInput('cliente', 'C1001');
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    const hechos = [...el.querySelectorAll('[data-testid="pago-en-kepler"]')].map((li) => li.textContent ?? '');
    expect(hechos).toHaveLength(2);
    expect(hechos[0]).toContain('lo escribió la Suite');
    expect(hechos[0]).toContain('0000700');
    expect(hechos[1]).toContain('capturado a mano');
    expect(hechos[1]).toContain('0000671');
    expect(el.textContent).toContain('Falta en Kepler');
  });
});
