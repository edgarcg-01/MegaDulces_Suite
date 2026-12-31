import { compararConGps } from './revision-gps.contract';

/**
 * `[EMB.MAS-AYUDANTES]` La revisión con GPS recalcula el viático con el horario del GPS. Los ayudantes
 * extra (del 3 en adelante) también cobran viático: si no se cuentan, el viático del GPS sale por menos
 * personas que el de la guía y la pantalla muestra una diferencia que no existe.
 *
 * Cifras a mano con la regla de la beta: llegar después de las 15:00 da comida (100); salir antes de las
 * 7:00, además desayuno (100). Chofer + ayudantes 1 y 2 + 2 extras = 5 personas. Montos inventados.
 */

const TARIFAS = { cafe: 50, desayuno: 100, comida: 100, cena: 100 };
const TRES = { driver: true, helper1: true, helper2: true };
const cap = (over = {}) => ({ salida: '08:00', llegada: '17:30', duerme_fuera: false, km: 100, viaticos: 500, ...over });
const gps = (over = {}) => ({ salida: '08:20', llegada: '17:40', duerme_fuera: false, km: 110, km_metodo: 'odometro' as const, puntos: 300, ...over });

describe('[EMB.MAS-AYUDANTES] compararConGps con ayudantes extra', () => {
  it('con 2 extras, el viático del GPS es el de las cinco personas (comida 100 × 5 = 500) y coincide', () => {
    expect(compararConGps(cap(), gps(), TARIFAS, TRES, 2)).toEqual({ estado: 'coincide', diferencias: [], viaticos_gps: 500 });
  });

  it('CONTROL: sin contar a los extras saldría 300 contra los 500 de la guía (la diferencia falsa que se evita)', () => {
    expect(compararConGps(cap(), gps(), TARIFAS, TRES).viaticos_gps).toBe(300);
  });

  it('NEGATIVA: una diferencia real de horario se dice con los montos de las cinco personas', () => {
    // Capturado 06:50 → desayuno + comida = 200 × 5 = 1000; GPS 07:05 → sólo comida = 100 × 5 = 500.
    const r = compararConGps(cap({ salida: '06:50' }), gps({ salida: '07:05' }), TARIFAS, TRES, 2);
    expect(r.estado).toBe('difiere');
    expect(r.diferencias).toEqual(['Viáticos: con el horario del GPS serían $500.00 en vez de $1000.00 (cambia desayuno).']);
    expect(r.viaticos_gps).toBe(500);
  });

  it('REGRESIÓN: con 0 extras da lo mismo que antes (comida 100 × 3 = 300)', () => {
    expect(compararConGps(cap({ viaticos: 300 }), gps(), TARIFAS, TRES, 0)).toEqual({ estado: 'coincide', diferencias: [], viaticos_gps: 300 });
  });
});
