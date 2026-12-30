import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { CobroClienteDto } from '@megadulces/contracts';

import type { CobroSinTimbreDto } from '@megadulces/contracts';
import { quienEnKepler, sinTimbreFueraDelControl } from './bancos-cobros-clientes';
import { DIAS_DEL_CONTROL } from '../../components/cartera-escritas-suite';
import { MarcaKeplerComponent, TEXTO_MARCA_KEPLER } from '../../../../shared/components/marca-kepler/marca-kepler.component';

/** `[CAU.8.6]` Cobros de clientes: cada depósito dice quién lo escribió en Kepler (versión 5 de la reestructura de Crédito). */
const cobro = (o: Partial<CobroClienteDto>): CobroClienteDto => ({
  renglon_banco: 'L1', fecha_banco: '2026-12-08', importe: 1500, evidencia: 'MD06C1001', estado: 'lista', motivo: null, por: 'codigo',
  sucursal: '06', cliente: 'C1001', cliente_nombre: 'ABARROTES LUPITA', cuentas: [{ sucursal: '06', cliente: 'C1001', nombre: 'ABARROTES LUPITA' }],
  factura: { folio: '0000951', fecha: '2026-12-01', saldo: 1500 }, forma_pago: '03', testigo: 'sin_cobro',
  cobro_kepler: null, registro: null, registrable: true, bloqueo: null,
  ...o,
});
const enKepler = { sucursal: '06', folio: '0000671', cliente: 'C1001', total: 1500, fecha_pago: '2026-12-09', forma_pago: '03', facturas: ['0000951'] };

describe('[CAU.8.6] quién lo escribió en Kepler', () => {
  it('lo escrito por la Suite dice «la Suite» con su folio, aunque Kepler ya muestre el cobro', () => {
    expect(quienEnKepler(cobro({ registro: { estado: 'escrito', folio: '0000700', nota: null }, cobro_kepler: enKepler })))
      .toEqual({ quien: 'suite', folio: '0000700' });
  });
  it('un cobro en Kepler sin registro de la Suite es «capturado a mano», con el folio de Kepler', () => {
    expect(quienEnKepler(cobro({ cobro_kepler: enKepler }))).toEqual({ quien: 'mano', folio: '0000671' });
  });
  it('si la Suite cedió porque alguien ya lo había capturado, es «a mano»', () => {
    expect(quienEnKepler(cobro({ registro: { estado: 'cedido', folio: '0000671', nota: null } }))).toEqual({ quien: 'mano', folio: '0000671' });
  });
  it('sin cobro en Kepler es «falta», también si la Suite lo rechazó, lo dejó en duda o está apagada', () => {
    expect(quienEnKepler(cobro({}))).toEqual({ quien: 'falta', folio: null });
    for (const estado of ['rechazado', 'en_duda', 'apagado', 'escribiendo'] as const) {
      expect(quienEnKepler(cobro({ registro: { estado, folio: null, nota: null } })).quien).toBe('falta');
    }
  });
});

describe('[CAU.8.6] la marca', () => {
  it('dice en palabras quién lo escribió, con el folio, y no sólo con color', () => {
    const f = TestBed.configureTestingModule({ imports: [MarcaKeplerComponent] }).createComponent(MarcaKeplerComponent);
    f.componentRef.setInput('quien', 'mano');
    f.componentRef.setInput('folio', '0000671');
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    expect(el.textContent).toContain(TEXTO_MARCA_KEPLER.mano);
    expect(el.textContent).toContain('0000671');
    expect(el.querySelector('.mk')?.getAttribute('data-quien')).toBe('mano');
  });
  it('los cuatro textos son distintos y ninguno está vacío', () => {
    const t = Object.values(TEXTO_MARCA_KEPLER);
    expect(t).toHaveLength(4);
    expect(new Set(t).size).toBe(4);
    expect(t.every((x) => x.trim().length > 0)).toBe(true);
  });
});

describe('[CAU.8.6] sin timbre: una sola vez en la pantalla', () => {
  const st = (horas: number): CobroSinTimbreDto => ({
    renglon_banco: 'H' + horas, fecha_banco: '2026-11-01', sucursal: '06', folio: '0000700', cliente: 'C1001', cliente_nombre: 'ABARROTES LUPITA',
    factura: 'UD0601-0000951', importe: 1500, forma_pago: '03', registrado_en: '2026-11-01T17:00:00.000Z', horas,
  });
  it('los que caben en los días del control no se repiten abajo; los más viejos sí, porque el control ya no los ve', () => {
    const orilla = (DIAS_DEL_CONTROL - 1) * 24;
    expect(sinTimbreFueraDelControl([st(48), st(orilla - 1), st(orilla), st(800)]).map((s) => s.horas)).toEqual([orilla, 800]);
  });
  it('el control lee 30 días', () => { expect(DIAS_DEL_CONTROL).toBe(30); });
});
