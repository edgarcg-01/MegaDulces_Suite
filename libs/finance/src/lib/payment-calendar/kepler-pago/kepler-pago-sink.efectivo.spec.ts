/**
 * `[PGP.254]` **El quinto candado, probado donde se escribe.** El escritor del pago en efectivo ya
 * revisa el dial antes de llamar (`PagoDeGastoEnEfectivoService`); esto prueba que el ADAPTER lo revisa
 * también, porque un permiso que se verifica en un solo lugar se salta con el próximo camino nuevo.
 *
 * Sin base de datos ni red: el rechazo ocurre antes de pedir la conexión al servidor de Kepler.
 */
import { KeplerPagoSinkAdapter, type EntregaPagoKepler } from './kepler-pago-sink.adapter';

class AdapterDePrueba extends KeplerPagoSinkAdapter {
  constructor(private readonly vars: Record<string, string | undefined>) { super(); }
  protected override get env(): Record<string, string | undefined> { return this.vars; }
}

const entrega = (o: Partial<EntregaPagoKepler> = {}): EntregaPagoKepler => ({
  sucursal: '04', fecha: '2026-12-03', hora: '00:00', referencia: 'GASTO 0000142', acreedor: 'GG004',
  importe: 30, origen: { bank: '', account_label: '' }, destino: null, efectivo: true,
  facturas: [{ tipo: 10, subtipo: 1, folio: '0000142', aplicado: 30 }], ...o,
});

const ENCENDIDA = { KEPLER_PAGO_ESCRITURA: 'encendida', KEPLER_PUSH_URL_04: 'postgres://nadie@127.0.0.1:1/nada', KEPLER_PAGO_TEMPLATE_FOLIO_04: '0000123' };

describe('[PGP.254] el adapter no escribe en efectivo si la sucursal no está en el dial', () => {
  it('con el dial vacío rechaza, y lo dice nombrando la variable', async () => {
    const r = await new AdapterDePrueba(ENCENDIDA).entregar(entrega());
    expect(r).toEqual({ estado: 'rechazado', motivo: expect.stringContaining('KEPLER_PAGO_EFECTIVO_SUCURSALES') });
  });

  it('con OTRA sucursal encendida, la mía sigue rechazada', async () => {
    const r = await new AdapterDePrueba({ ...ENCENDIDA, KEPLER_PAGO_EFECTIVO_SUCURSALES: '05' }).entregar(entrega());
    expect(r.estado).toBe('rechazado');
  });

  it('⛔ y la escritura general apagada manda primero: el efectivo no la saltea', async () => {
    const r = await new AdapterDePrueba({ KEPLER_PAGO_EFECTIVO_SUCURSALES: '04' }).entregar(entrega());
    expect(r).toEqual({ estado: 'rechazado', motivo: expect.stringContaining('KEPLER_PAGO_ESCRITURA') });
  });

  /** Lo que pasó, en una cadena: el motivo del rechazo o el error que se llevó la llamada. */
  const correr = async (a: KeplerPagoSinkAdapter, e: EntregaPagoKepler): Promise<string> => {
    try { return JSON.stringify(await a.entregar(e)); } catch (err) { return (err as Error).message; }
  };

  it('⭐ el control: con el dial de ESA sucursal encendido, el candado deja pasar y la que se queja es la conexión', async () => {
    const r = await correr(new AdapterDePrueba({ ...ENCENDIDA, KEPLER_PAGO_EFECTIVO_SUCURSALES: '04' }), entrega());
    // Ya no es el dial: llegó hasta intentar hablar con el Kepler de la 04, que en la prueba no existe.
    expect(r).not.toContain('KEPLER_PAGO_EFECTIVO_SUCURSALES');
    expect(r).toMatch(/ECONNREFUSED|connect/i);
  });

  it('un pago que NO es en efectivo nunca mira ese dial', async () => {
    const r = await correr(new AdapterDePrueba(ENCENDIDA), entrega({ efectivo: false, origen: { bank: 'BANORTE', account_label: '1234' } }));
    expect(r).not.toContain('KEPLER_PAGO_EFECTIVO_SUCURSALES');
  });
});
