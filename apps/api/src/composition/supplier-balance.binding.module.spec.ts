import 'reflect-metadata';
import { NotFoundException } from '@nestjs/common';
import { SUPPLIER_BALANCE_PORT } from '@megadulces/contracts';
import { SupplierBalanceAdapter, SupplierBalanceBindingModule } from './supplier-balance.binding.module';

/**
 * `[PQ.3.9]` El puerto de saldo del proveedor: la ficha de Revisión recibe los MISMOS totales del estado de cuenta (ECA)
 * que ve Tesorería, «no es acreedor» como `null`, y cualquier otro error sube (la ficha lo declara, nunca cero).
 */
const ESTADO = {
  totales: { importe: 5000, aplicado: 3500, pendiente: 1500.5, vencido: 300, pagos_sin_aplicar: 100, saldo: 1400.5 },
  calendario: { medido: true, programado: 800, documentos: 2, sin_programar: 700.5 },
  documentos: [{}, {}, {}],
  al: '2026-11-29',
};

describe('[PQ.3.9] SupplierBalanceAdapter (SUPPLIER_BALANCE_PORT ← ECA)', () => {
  it('pide sólo lo pendiente y entrega los totales tal cual', async () => {
    const eca = { estadoCuenta: vi.fn(async () => ESTADO) };
    const s = await new SupplierBalanceAdapter(eca as never).saldoDelProveedor('CB025');
    expect(eca.estadoCuenta).toHaveBeenCalledWith('CB025', { pendientes: true });
    expect(s).toEqual({ pendiente: 1500.5, vencido: 300, pagos_sin_aplicar: 100, saldo: 1400.5, programado: 800, documentos_pendientes: 3, al: '2026-11-29' });
  });

  it('si el Calendario de Pagos no se pudo leer, lo programado es null (no cero)', async () => {
    const eca = { estadoCuenta: vi.fn(async () => ({ ...ESTADO, calendario: { medido: false, programado: 0, documentos: 0, sin_programar: 0 } })) };
    expect((await new SupplierBalanceAdapter(eca as never).saldoDelProveedor('CB025'))?.programado).toBeNull();
  });

  it('«No hay acreedor X en Kepler» (404) = no es acreedor: null', async () => {
    const eca = { estadoCuenta: vi.fn(async () => { throw new NotFoundException('No hay acreedor ZZ9 en Kepler.'); }) };
    expect(await new SupplierBalanceAdapter(eca as never).saldoDelProveedor('ZZ9')).toBeNull();
  });

  it('cualquier otro error SUBE (la ficha lo declara no medido)', async () => {
    const eca = { estadoCuenta: vi.fn(async () => { throw new Error('Kepler no contesta'); }) };
    await expect(new SupplierBalanceAdapter(eca as never).saldoDelProveedor('CB025')).rejects.toThrow(/Kepler no contesta/);
  });

  it('el módulo es global y exporta el token del puerto, ligado al adaptador', () => {
    expect(Reflect.getMetadata('__module:global__', SupplierBalanceBindingModule)).toBe(true);
    expect(Reflect.getMetadata('exports', SupplierBalanceBindingModule)).toContain(SUPPLIER_BALANCE_PORT);
    const providers = Reflect.getMetadata('providers', SupplierBalanceBindingModule) as unknown[];
    expect(providers).toContainEqual({ provide: SUPPLIER_BALANCE_PORT, useExisting: SupplierBalanceAdapter });
  });
});
