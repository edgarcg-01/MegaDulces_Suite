import { motivoSinVenta, vacioSinVenta } from './mkt-vistas';

describe('[MKT.58] vacioSinVenta: sin plantilla NO es «todos vendieron»', () => {
  it('sin plantilla en el canal lo dice', () => {
    expect(vacioSinVenta(null, { vecinal: 0, camionetas: 0 }, '')).toBe('No hay plantilla de rutas para este canal en la Suite: aquí sólo aparece quien vendió.');
    expect(vacioSinVenta('ruta', { vecinal: 9, camionetas: 0 }, '')).toMatch(/^No hay plantilla/);
  });
  it('con plantilla y nadie sin venta: todos vendieron, con cuántos puestos', () => {
    expect(vacioSinVenta('preventa', { vecinal: 9, camionetas: 13 }, '')).toBe('Toda la plantilla de rutas vendió en su canal (9 puestos).');
    expect(vacioSinVenta(null, { vecinal: 9, camionetas: 13 }, '')).toMatch(/22 puestos/);
  });
  it('sin dato de plantilla (API anterior o no leída) no afirma nada; la búsqueda manda', () => {
    expect(vacioSinVenta(null, null, '')).toBe('Sin dato de la plantilla de rutas.');
    expect(vacioSinVenta(null, { vecinal: 9, camionetas: 13 }, 'gloria')).toBe('Nadie de la plantilla coincide con «gloria».');
  });
});

/** `[MKT.58]` Cómo se dice un puesto de ruta que no salió en su canal: «sin venta» sólo si no hubo ni un ticket. */
describe('[MKT.58] motivoSinVenta', () => {
  it('sin ningún ticket', () => {
    expect(motivoSinVenta({ estado: 'sin_venta', canal: 'ruta', otros_canales: [], tickets_otros: 0 })).toBe('No registró ninguna venta en el periodo');
  });
  it('vendió por otro canal: dice dónde y cuánto, con nombres que la gente usa', () => {
    expect(motivoSinVenta({ estado: 'otro_canal', canal: 'preventa', otros_canales: ['credito', 'mayoreo', 'mostrador'], tickets_otros: 69 }))
      .toBe('No vendió en vecinal; sí en crédito, telemarketing, mostrador (69 tickets)');
    expect(motivoSinVenta({ estado: 'otro_canal', canal: 'ruta', otros_canales: ['preventa'], tickets_otros: 1 }))
      .toBe('No vendió por camioneta; sí en vecinal (1 ticket)');
  });
});
