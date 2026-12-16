import type { CorteLlegada, CorteRow } from '@megadulces/contracts';
import { PLAZO_DE_CAPTURA } from '@megadulces/contracts';
import {
  agruparCortesPorDia, camposBuscablesDeCorte, celdaLlegada, etiquetaFiltro, fraseDelCorte, fraseDelPeriodo, resumenDelFiltro,
} from './finanzas-cortes-sucursales.component';

/**
 * `[CSU.49]` R1 — el rótulo dice la verdad (anexo FB §16). «Sin depósito · N días» afirmaba algo del dinero y medía la
 * captura: en oct–nov, el 76 % de lo marcado ya estaba en el banco. Aquí se cuida que la pantalla no vuelva a decirlo y que
 * la lista, los filtros, la frase y el día cuenten los mismos cortes con el mismo plazo.
 *
 * Fechas contadas en el calendario: HOY es martes 15-dic-2026. Lunes 7 = 6 días hábiles; martes 8 = 5; viernes 11 = 2.
 */
const HOY = '2026-12-15';
const SIN_FUERA: ReadonlySet<string> = new Set();
const lleg = (p: Partial<CorteLlegada>): CorteLlegada => ({
  estado: 'sin_deposito', llego: 0, por_saber: 0, sin_conciliar: 0, puente: 0, sin_deposito: 0, edad_dias: null, ...p,
});
const corte = (folio: string, fecha: string, saldo: number, llegada: CorteLlegada): CorteRow => ({
  clave: `07-UD2301-${folio}`, sucursal: '07', sucursal_nombre: 'Sucursal Siete', documento: `UD2301-${folio}`, folio, fecha,
  referencia: 'Caja 1-1', caja: '1', turno: '1', monto: 1000, cobrado: 1000 - saldo, saldo, estado_cobro: saldo === 1000 ? 'sin_cobro' : 'parcial',
  cobros: [], cobros_cancelados: [], devoluciones: [], devoluciones_total: 0, arqueo: null, cuadre: 'cuadra', diferencia: 0,
  sin_cuadrar: false, llegada, venta_turno: null, venta_sin_forma_de_pago: null,
} as unknown as CorteRow);

const LUNES_7 = corte('0000001', '2026-12-07', 1000, lleg({ sin_deposito: 1000, edad_dias: 6 }));
const MARTES_8 = corte('0000002', '2026-12-08', 1000, lleg({ sin_deposito: 1000, edad_dias: 5 }));
const VIERNES_11 = corte('0000003', '2026-12-11', 1000, lleg({ sin_deposito: 1000, edad_dias: 2 }));
const A_MEDIAS = corte('0000004', '2026-12-07', 400, lleg({ estado: 'parcial', llego: 600, sin_deposito: 400, edad_dias: 6 }));
const LUNES_14 = corte('0000005', '2026-12-14', 1000, lleg({ sin_deposito: 1000, edad_dias: 1 }));
const TODOS = [LUNES_7, MARTES_8, VIERNES_11, A_MEDIAS, LUNES_14];
const ctx = { hoy: HOY, plazo: PLAZO_DE_CAPTURA, llegadaMedida: true, ventaMedida: true, donde: null, diasConFuera: SIN_FUERA };
const frase = () => fraseDelPeriodo(TODOS, ctx).map((t) => t.texto).join('');

describe('[CSU.49] el rótulo habla de la captura, no del dinero', () => {
  it('la pastilla: «Sin capturar en Kepler», con días hábiles, y ámbar sólo pasado el plazo', () => {
    expect(celdaLlegada(LUNES_7, HOY, PLAZO_DE_CAPTURA)).toEqual({ label: 'Sin capturar en Kepler · 6 días hábiles', sev: 'warn' });
    expect(celdaLlegada(MARTES_8, HOY, PLAZO_DE_CAPTURA)).toEqual({ label: 'Sin capturar en Kepler · 5 días hábiles', sev: 'secondary' });
    expect(celdaLlegada(LUNES_14, HOY, PLAZO_DE_CAPTURA)).toEqual({ label: 'Sin capturar en Kepler · 1 día hábil', sev: 'secondary' });
  });
  it('lo que falta de un corte a medias se llama igual: «Falta capturar», no «Falta depositar»', () => {
    expect(celdaLlegada(A_MEDIAS, HOY, PLAZO_DE_CAPTURA)).toEqual({ label: 'Falta capturar $400.00', sev: 'warn' });
    expect(fraseDelCorte(A_MEDIAS)).toBe('Falta capturar en Kepler $400.00 de $1,000.00. $600.00 sí llegaron.');
  });
  it('sin la edad del servidor, la pantalla la cuenta con la misma regla', () => {
    expect(celdaLlegada({ ...LUNES_7, llegada: lleg({ sin_deposito: 1000 }) }, HOY, PLAZO_DE_CAPTURA)?.label).toBe('Sin capturar en Kepler · 6 días hábiles');
  });
  it('⛔ ningún texto de la pantalla dice que falta el depósito', () => {
    const textos = [frase(), ...TODOS.flatMap((c) => [celdaLlegada(c, HOY, PLAZO_DE_CAPTURA)!.label, fraseDelCorte(c)!]), etiquetaFiltro('vencido', PLAZO_DE_CAPTURA)];
    for (const t of textos) expect(t).not.toMatch(/sin dep[oó]sito|falta depositar/i);
  });
  it('quien buscaba «sin depósito» lo sigue encontrando, y «sin capturar» también', () => {
    const buscable = camposBuscablesDeCorte(LUNES_7).filter(Boolean).join(' ');
    expect(buscable).toContain('sin capturar');
    expect(buscable).toContain('sin depósito');
  });
});

describe('[CSU.49] un solo plazo en toda la pantalla', () => {
  it('la frase, el filtro y el día cuentan los mismos cortes: los 2 del lunes 7', () => {
    expect(frase()).toContain('saldo sin capturar en Kepler por $4,400.00, 2 con más de 5 días hábiles.');
    expect(resumenDelFiltro(TODOS, 'vencido', HOY, PLAZO_DE_CAPTURA, SIN_FUERA)).toEqual({ cortes: 2, monto: 1400 });
    expect(etiquetaFiltro('vencido', PLAZO_DE_CAPTURA)).toBe('Con saldo de más de 5 días hábiles');
    const dias = agruparCortesPorDia(TODOS, [], HOY);
    expect(dias.map((d) => [d.fecha, d.pendientes, d.vencidos])).toEqual([
      ['2026-12-14', 1, 0], ['2026-12-11', 1, 0], ['2026-12-08', 1, 0], ['2026-12-07', 2, 2],
    ]);
  });
  it('negativa: con los 3 días corridos de antes, el viernes 11 también salía marcado', () => {
    const corridos = TODOS.filter((c) => (Date.parse(HOY) - Date.parse(c.fecha)) / 86_400_000 > 3);
    expect(corridos).toHaveLength(4);
    expect(resumenDelFiltro(TODOS, 'vencido', HOY, PLAZO_DE_CAPTURA, SIN_FUERA).cortes).toBe(2);
  });
});
