import { deMesPasado, mesEnMexico } from './tickets-sin-factura.pasada';

/**
 * `[OPS.MEM.5]` El mes de cada póliza se saca sin crear un formateador por renglón. Crearlo adentro tumbaba la API: «Pólizas
 * escritas» lo pedía hasta dos veces por póliza, y con 30 mil pólizas eran ~780 MB fuera del tope de Node (medido el 2026-12-29).
 */
describe('[OPS.MEM.5] el mes en México, sin un formateador por póliza', () => {
  afterEach(() => vi.restoreAllMocks());

  it('mil pólizas no crean ningún formateador', () => {
    const creados = vi.spyOn(Intl, 'DateTimeFormat');
    // `toLocale…String` con zona crea uno por dentro y no pasa por el constructor: también se vigila.
    const porFecha = [
      vi.spyOn(Date.prototype, 'toLocaleDateString'), vi.spyOn(Date.prototype, 'toLocaleString'), vi.spyOn(Date.prototype, 'toLocaleTimeString'),
    ];
    for (let i = 0; i < 1_000; i++) deMesPasado('2026-11-30', new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString());
    expect(creados).not.toHaveBeenCalled();
    for (const e of porFecha) expect(e).not.toHaveBeenCalled();
  });

  it('el mes cambia a la medianoche de México, no a la de UTC', () => {
    expect(mesEnMexico('2026-12-01T05:59:59.000Z')).toBe('2026-11');
    expect(mesEnMexico('2026-12-01T06:00:00.000Z')).toBe('2026-12');
    expect(mesEnMexico('2027-01-01T05:59:59.000Z')).toBe('2026-12');
    expect(mesEnMexico('2027-01-01T06:00:00.000Z')).toBe('2027-01');
  });
});
