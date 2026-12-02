import 'reflect-metadata';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import type { CobroLlegada, CorteRow, CortesSucursalesResponse } from '@megadulces/contracts';
import { CortesSucursalesController } from './cortes-sucursales.controller';
import { CortesSucursalesService } from './cortes-sucursales.service';
import { anexoDeLaRespuesta } from './llegada-del-corte';

/**
 * `[CSU.33]` La lista de cortes no espera a la llegada. Medido en prod el 2026-11-30: la consulta del mes tardaba
 * 1.6–1.9 s, y el anexo FB (llegada al banco + venta del turno) era 0.44–0.52 s de eso. Con `llegada=aparte` la lista
 * sale sin el anexo y `GET …/llegada` lo da por separado, con los MISMOS cortes y la MISMA regla. Datos inventados.
 */
const lleg = (estado: CobroLlegada['estado']): CobroLlegada => ({
  estado, cuenta: '1111', renglones: [], caja_general: [], cuenta_bancos: 'CUENTA A', libro_hasta: '2026-11-25', total_deposito: 1000,
});
const corte = (folio: string, p: Partial<CorteRow> = {}): CorteRow => ({
  clave: `03-UD2301-${folio}`, sucursal: '03', folio, cobros: [], llegada: null, venta_turno: null, venta_sin_forma_de_pago: null, ...p,
}) as unknown as CorteRow;
const respuesta = (): CortesSucursalesResponse => ({
  periodo: { from: '2026-11-01', to: '2026-11-30' },
  cortes: [
    corte('0000011', { cobros: [{ doc_prefix: 'UA0501', folio: '0000501', monto: 700, llegada: null }] as CorteRow['cobros'] }),
    corte('0000012', { cobros: [{ doc_prefix: 'UA0501', folio: '0000501', monto: 300, llegada: null }, { doc_prefix: 'UA0501', folio: '0000502', monto: 200, llegada: null }] as CorteRow['cobros'] }),
  ],
  llegada: null, venta_sin_forma_de_pago: null,
}) as unknown as CortesSucursalesResponse;

/** El servicio con la base y el anexo de mentira: se prueba el armado, no las consultas (esas tienen sus pruebas). */
function servicio() {
  const svc = new CortesSucursalesService({} as never, {} as never, {} as never);
  const s = svc as unknown as { cortesDelPeriodo: (q: unknown) => Promise<unknown>; anexarFacturaAlBanco: (...a: unknown[]) => Promise<void> };
  const base = vi.spyOn(s, 'cortesDelPeriodo').mockImplementation(async () => ({ resp: respuesta(), tenantId: 'T', periodo: { from: '2026-11-01', to: '2026-11-30' }, vacia: false }));
  const anexar = vi.spyOn(s, 'anexarFacturaAlBanco').mockImplementation(async (_t: unknown, resp: unknown) => {
    const r = resp as CortesSucursalesResponse;
    for (const c of r.cortes) {
      for (const b of c.cobros) b.llegada = lleg(b.folio === '0000501' ? 'en_banco' : 'banco_sin_libro');
      c.llegada = { estado: 'llego', llego: 1, por_saber: 0, sin_conciliar: 0, puente: 0, sin_deposito: 0, edad_dias: null };
      c.venta_sin_forma_de_pago = c.folio === '0000012' ? 90 : null;
    }
    r.llegada = { aplicado: 1200, llego: 1000, por_saber: 200, sin_conciliar: 0, puente: 0, sin_deposito: 0, cortes: { llego: 2, por_saber: 0, sin_conciliar: 0, parcial: 0, sin_deposito: 0 } };
    r.venta_sin_forma_de_pago = { cortes: 1, monto: 90 };
  });
  return { svc, base, anexar };
}

describe('[CSU.33] la lista, con la llegada aparte', () => {
  it('⭐ con llegada=aparte la lista NO espera al anexo: sale sin él y lo dice (llegada_aparte)', async () => {
    const { svc, anexar } = servicio();
    const r = await svc.list({ month: '2026-11', llegada: 'aparte' });
    expect(anexar).not.toHaveBeenCalled();
    expect(r.llegada_aparte).toBe(true);
    expect(r.llegada).toBeNull();
    expect(r.cortes[0].cobros[0].llegada).toBeNull();
  });
  it('⛔ sin la opción, la de siempre: con el anexo y sin la bandera (las facturas y Caja General la usan así)', async () => {
    const { svc, anexar } = servicio();
    const r = await svc.list({ month: '2026-11' });
    expect(anexar).toHaveBeenCalledTimes(1);
    expect(r.llegada_aparte).toBeUndefined();
    expect(r.llegada?.llego).toBe(1000);
    // Cualquier otro valor tampoco la aparta: sólo «aparte».
    expect((await svc.list({ month: '2026-11', llegada: 'si' })).llegada_aparte).toBeUndefined();
  });
  it('«llegada» arma los MISMOS cortes por el MISMO camino y devuelve sólo el anexo', async () => {
    const { svc, base, anexar } = servicio();
    const a = await svc.llegada({ month: '2026-11' });
    expect(base).toHaveBeenCalledWith({ month: '2026-11' });
    expect(anexar).toHaveBeenCalledTimes(1);
    expect(Object.keys(a.cortes)).toEqual(['03-UD2301-0000011', '03-UD2301-0000012']);
    expect(a.cortes['03-UD2301-0000012'].cobros).toEqual({ 'UA0501|0000501': lleg('en_banco'), 'UA0501|0000502': lleg('banco_sin_libro') });
    expect(a.cortes['03-UD2301-0000012'].venta_sin_forma_de_pago).toBe(90);
    expect(a.llegada?.por_saber).toBe(200);
    expect(a.venta_sin_forma_de_pago).toEqual({ cortes: 1, monto: 90 });
  });
  it('⛔ un periodo sin sucursales en el alcance no mide nada: el anexo sale vacío y sin medir, no en ceros', async () => {
    const { svc, base, anexar } = servicio();
    base.mockImplementationOnce(async () => ({ resp: { ...respuesta(), cortes: [] }, tenantId: 'T', periodo: { from: '2026-11-01', to: '2026-11-30' }, vacia: true }));
    const a = await svc.llegada({ month: '2026-11' });
    expect(anexar).not.toHaveBeenCalled();
    expect(a).toEqual({ periodo: { from: '2026-11-01', to: '2026-11-30' }, cortes: {}, llegada: null, venta_sin_forma_de_pago: null });
  });
});

describe('[CSU.33] anexoDeLaRespuesta: sólo lo que el anexo le pone a la respuesta', () => {
  it('por corte (clave): su llegada, su venta del turno y la llegada de cada depósito (doc_prefix|folio); lo no medido, null', () => {
    const r = respuesta();
    r.cortes[0].cobros[0].llegada = lleg('en_banco');
    const a = anexoDeLaRespuesta(r);
    expect(a.cortes['03-UD2301-0000011']).toEqual({ llegada: null, venta_turno: null, venta_sin_forma_de_pago: null, cobros: { 'UA0501|0000501': lleg('en_banco') } });
    expect(a.cortes['03-UD2301-0000012'].cobros['UA0501|0000502']).toBeNull();
    expect(a.llegada).toBeNull();
    // No lleva nada de la lista (montos, arqueo, totales): eso ya lo tiene la pantalla.
    expect(Object.keys(a)).toEqual(['periodo', 'cortes', 'llegada', 'venta_sin_forma_de_pago']);
    expect(Object.keys(a.cortes['03-UD2301-0000011'])).toEqual(['llegada', 'venta_turno', 'venta_sin_forma_de_pago', 'cobros']);
  });
});

describe('[CSU.33] el controlador pasa la opción y abre la ruta', () => {
  it('la lista lee cuatro parámetros (el cuarto, «llegada») y se los pasa al servicio', async () => {
    const list = vi.fn(async () => ({}));
    const llegada = vi.fn(async () => ({}));
    const ctl = new CortesSucursalesController({ list, llegada } as never);
    await ctl.list('2026-11', undefined, undefined, 'aparte');
    expect(list).toHaveBeenCalledWith({ month: '2026-11', from: undefined, to: undefined, llegada: 'aparte' });
    await ctl.llegada(undefined, '2026-11-01', '2026-11-15');
    expect(llegada).toHaveBeenCalledWith({ month: undefined, from: '2026-11-01', to: '2026-11-15' });
    const args = (m: string) => Object.keys(Reflect.getMetadata(ROUTE_ARGS_METADATA, CortesSucursalesController, m) ?? {}).length;
    expect(args('list')).toBe(4);
    expect(args('llegada')).toBe(3);
  });
});
