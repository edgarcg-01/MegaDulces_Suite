import { describe, expect, it } from 'vitest';
import type { CommissionBoardRow, CommissionGate, CommissionLine } from '../comercial.service';
import {
  aPagar, aQuienSePaga, avisosDeRevision, contraLaAnterior, diaLargo, nominaAplicada, pasosDeLaCatorcena, quienCobra, rangoLargo, zonasDeChoferes,
} from './comisiones-catorcena.logic';

/**
 * `[RD.C3.16]` La catorcena como la maqueta. Testigo: la catorcena 25 de 2026 tal como está en prod
 * (renglones, motivos y compuertas leídos el 2026-12-21). Los nombres se cambian por iniciales.
 */
const L = (p: Partial<CommissionLine>): CommissionLine => ({
  route_code: '0', beneficiario: 'chofer', beneficiario_nombre: 'X', zona: 'Canindo',
  subtotal: 0, venta: 0, costo: null, cogs_ruta: null, cogs_erp: null, markup_sobre_costo_pct: null,
  margen_sobre_venta_pct: null, fuentes: null, costo_veredicto: null, dias_multifuente: 0,
  dias_con_venta: 12, dias_esperados: 12, pct_aplicado: null, comision: 0, bonos: 0, bonos_detalle: [],
  bono_veredicto: null, nomina_banco: 0, deduccion_status: null, a_pagar: 0, motivo_no_pago: null, ...p,
});

const Q25: CommissionLine[] = [
  L({ route_code: '501', beneficiario_nombre: 'V.Z.', subtotal: 216256.72, comision: 8650.27, bonos: 200, nomina_banco: 5000, a_pagar: 3850.27 }),
  L({ route_code: '505', beneficiario_nombre: null, subtotal: 183941.99, comision: 6713.15, nomina_banco: 5000, a_pagar: 1713.15 }),
  L({ route_code: '1V002', zona: 'La Piedad y Padre Hidalgo', beneficiario_nombre: 'M.G.', subtotal: 87726.64, motivo_no_pago: 'bajo_piso' }),
  L({ route_code: '2V001', zona: 'Morelia, Michoacán', beneficiario_nombre: 'J.G.', subtotal: 274493.55, comision: 6873.32, nomina_banco: 4413.08, a_pagar: 2460.24 }),
  L({ route_code: '321', zona: 'Morelia, Michoacán', beneficiario_nombre: 'J.G.', motivo_no_pago: 'config_inactiva' }),
  L({ route_code: '322', zona: 'Morelia, Michoacán', beneficiario_nombre: 'E.M.', motivo_no_pago: 'config_inactiva' }),
  L({ route_code: '22', zona: 'Padre Hidalgo', beneficiario_nombre: 'E.F.', subtotal: 161476.44, motivo_no_pago: 'bajo_umbral', costo_veredicto: 'solo_wincaja_reexpresado' }),
  L({ route_code: '21', zona: 'Padre Hidalgo', beneficiario_nombre: 'V.U.', subtotal: 221410.73, comision: 8856.43, bonos: 1000, nomina_banco: 3484.96, a_pagar: 6371.47 }),
  L({ route_code: '1V001', zona: null, beneficiario_nombre: null, motivo_no_pago: 'fuera_no_es_camion' }),
  L({ route_code: '1V005', zona: null, beneficiario_nombre: null, motivo_no_pago: 'tipo_sin_declarar' }),
  L({ route_code: '501', beneficiario: 'supervisor', beneficiario_nombre: 'F.M.', a_pagar: 2762.57, comision: 2762.57 }),
  L({ route_code: '505', beneficiario: 'supervisor', beneficiario_nombre: 'F.M.', a_pagar: 2278.29, comision: 2278.29 }),
  L({ route_code: '22', beneficiario: 'supervisor', zona: 'Padre Hidalgo', beneficiario_nombre: 'A.V.', a_pagar: 0, motivo_no_pago: 'bajo_umbral' }),
];
const GATES: CommissionGate[] = [
  { gate: 'periodo_cerrado', estado: 'pasa', detalle: 'cerro el 2026-12-16' },
  { gate: 'bono_arbitrado', estado: 'advierte', detalle: '5 bono(s) sobre costo fuente_unica' },
  { gate: 'deduccion_configurada', estado: 'advierte', detalle: 'sin deduccion cargada: A · B · C · D. El neto queda sin medir' },
];
const money = (n: number) => '$' + n.toFixed(2);

describe('avisosDeRevision', () => {
  const avisos = avisosDeRevision(Q25, GATES, money, (d) => d.replace('fuente_unica', 'una sola fuente de costo'));
  const titulos = avisos.map((a) => a.titulo);

  it('los cinco de la maqueta, más el bono, en este orden', () => {
    expect(titulos).toEqual([
      'Ruta 505 · Canindo — no tiene chofer en el padrón',
      'Ruta 1V002 · La Piedad y Padre Hidalgo — M.G. queda bajo el piso',
      'Ruta 22 · Padre Hidalgo — no cobra: quedó bajo el umbral',
      'Rutas 321 y 322 · Morelia — su configuración está inactiva',
      'Supervisores — $5040.86 sin camino de pago',
      'Bonos sobre una sola fuente de costo',
    ]);
  });

  it('cada aviso trae el botón que lo resuelve, y ninguno inventado', () => {
    const porClave = Object.fromEntries(avisos.map((a) => [a.clave, a.acciones]));
    expect(porClave['sin-chofer-505']).toEqual([{ texto: 'Asignar chofer', ruta: '/comercial/comisiones/quien-cobra', query: { alta: '505' } }]);
    expect(porClave['umbral-22']).toEqual([{ texto: 'Ver su venta', desglose: '22' }]);
    expect(porClave['supervisores']).toEqual([{ texto: 'Ver a quién se le paga', ancla: 'cmx-a-quien' }]);
    const textos = avisos.flatMap((a) => a.acciones.map((x) => x.texto));
    expect(textos).not.toContain('Detener la ruta');
    expect(textos).not.toContain('Pagar así');
  });

  it('dice lo que no se sabe: la deducción sin cargar deja el neto sin medir', () => {
    const s = avisos.find((a) => a.clave === 'supervisores')!;
    expect(s.explica).toContain('A 4 no se les ha cargado su deducción');
  });

  it('una ruta bajo el umbral dice cuánto vendió, y no culpa a Wincaja por un solo día', () => {
    expect(avisos.find((a) => a.clave === 'umbral-22')!.explica).toMatch(/^Vendió .+ sin impuestos\.$/);
  });

  it('lo que no entra al cálculo no es aviso', () => {
    expect(avisos.flatMap((a) => a.rutas)).not.toContain('1V001');
    expect(avisos.flatMap((a) => a.rutas)).not.toContain('1V005');
  });

  it('sin nada raro, no hay avisos', () => {
    expect(avisosDeRevision([Q25[0]], [GATES[0]], money, (d) => d)).toEqual([]);
  });
});

describe('zonasDeChoferes', () => {
  const zonas = zonasDeChoferes(Q25);
  it('una tabla por zona y tipo: ruta directa primero, sin las rutas que no entran', () => {
    expect(zonas.map((z) => z.titulo)).toEqual([
      'Choferes de Canindo · ruta directa',
      'Choferes de Padre Hidalgo · ruta directa',
      'Choferes de La Piedad y Padre Hidalgo · vecinal',
      'Choferes de Morelia · vecinal',
    ]);
    expect(zonas.flatMap((z) => z.lineas.map((l) => l.route_code))).not.toContain('321');
  });
  it('el total de la zona suma sólo a quien cobra, en centavos', () => {
    const c = zonas[0];
    expect(c.aPagar).toBe(5563.42);
    expect(c.comisionYBonos).toBe(15563.42);
    expect(c.nomina).toBe(10000);
    const ph = zonas[1];
    expect(ph.aPagar).toBe(6371.47);
    expect(ph.nomina).toBe(3484.96); // la 22 no cobra: su nómina no se resta
  });
});

describe('las cifras de arriba', () => {
  it('a pagar y quién cobra', () => {
    expect(aPagar(Q25)).toBe(19435.99); // 3,850.27 + 1,713.15 + 2,460.24 + 6,371.47 + 2,762.57 + 2,278.29
    // La ruta 505 cobra y no tiene chofer: no es una persona. Contada como persona, prod decía «16 personas»
    // en la catorcena 25, que son 15 (visto en pantalla el 2026-12-21).
    expect(quienCobra(Q25)).toEqual({ personas: 4, choferes: 3, supervisores: 1, rutas: 4, sinNombre: 1 });
  });
  it('la nómina en el piso sólo descuenta lo ganado', () => {
    expect(nominaAplicada({ nomina_banco: 5000, deduccion_status: 'tope_piso', comision: 1200, bonos: 0 })).toBe(1200);
  });
  it('contra la anterior: lo mismo con lo mismo, del tablero', () => {
    const b = (n: number, run: boolean, pagar: number | null, sub: number | null) =>
      ({ period_id: 'p' + n, period_no: n, run_id: run ? 'r' + n : null, total_a_pagar: pagar, total_subtotal: sub }) as CommissionBoardRow;
    const board = [b(23, true, 69596.31, 2831598.58), b(24, true, 65573.95, 2706784.01), b(25, true, 89626.18, 3032556.76)];
    const c = contraLaAnterior(board, 'p25')!;
    expect(c.periodo).toBe(24);
    expect(c.delta).toBe(24052.23);
    expect(Math.round(c.pct! * 10) / 10).toBe(36.7);
    expect(Math.round(c.subtotalPct! * 10) / 10).toBe(12);
    expect(contraLaAnterior(board, 'p23')).toBeNull();
  });
});

describe('pasosDeLaCatorcena', () => {
  const aqui = (p: ReturnType<typeof pasosDeLaCatorcena>) => p.find((x) => x.estado === 'aqui')?.n;
  it('el paso que toca según el estado', () => {
    expect(aqui(pasosDeLaCatorcena('borrador', 'sin_revisar', null, false))).toBe(2);
    expect(aqui(pasosDeLaCatorcena('borrador', 'devuelta', null, false))).toBe(2);
    expect(aqui(pasosDeLaCatorcena('borrador', 'visto_bueno', null, false))).toBe(3);
    expect(aqui(pasosDeLaCatorcena('aprobado', 'visto_bueno', false, false))).toBe(4);
    expect(aqui(pasosDeLaCatorcena('aprobado', 'visto_bueno', true, false))).toBe(5);
    expect(aqui(pasosDeLaCatorcena(null, 'sin_leer', null, true))).toBe(1);
    expect(pasosDeLaCatorcena('pagado', 'visto_bueno', true, false).every((p) => p.estado === 'hecho')).toBe(true);
  });
});

describe('las fechas en palabras', () => {
  it('dice el día de la semana sin pasar por la zona horaria', () => {
    // El 1 de enero de 2026 fue jueves: el 19 de diciembre cae en sábado (la maqueta decía viernes, mal).
    expect(diaLargo('2026-12-19')).toBe('sábado 19 de diciembre');
    expect(diaLargo('2027-01-02')).toBe('sábado 2 de enero');
    expect(diaLargo(null)).toBe('sin fecha');
  });
  it('el rango dice el mes una vez, o dos si cruza', () => {
    expect(rangoLargo({ date_from: '2026-12-03', date_to: '2026-12-16' })).toBe('del 3 al 16 de diciembre');
    expect(rangoLargo({ date_from: '2026-11-26', date_to: '2026-12-09' })).toBe('del 26 de noviembre al 9 de diciembre');
  });
});

describe('[RD.C3.17] lo mínimo: qué necesita a una persona y a quién se le paga', () => {
  const avisos = avisosDeRevision(Q25, GATES, money, (d) => d);
  it('de los seis avisos de la catorcena 25, sólo la ruta sin chofer necesita a una persona', () => {
    expect(avisos.filter((a) => a.decide).map((a) => a.clave)).toEqual(['sin-chofer-505']);
    expect(avisos.filter((a) => !a.decide)).toHaveLength(5);
  });
  it('una ruta que el motor no pudo calcular también se decide', () => {
    const [a] = avisosDeRevision([L({ route_code: '9', motivo_no_pago: 'sin_costo' })], [], money, (d) => d);
    expect(a.decide).toBe(true);
  });
  it('la lista de a quién se le paga suma lo mismo que «A pagar»', () => {
    const filas = aQuienSePaga(Q25);
    expect(filas.map((f) => f.rutas)).toEqual(['501', '505', '2V001', '21', '501 · 505']);
    const suma = filas.reduce((s, f) => s + Math.round(f.aPagar * 100), 0) / 100;
    expect(suma).toBe(aPagar(Q25));
    expect(filas.find((f) => f.rutas === '505')?.nombre).toBe('');
    expect(filas.at(-1)).toMatchObject({ nombre: 'F.M.', esSupervisor: true, aPagar: 5040.86, linea: null });
  });
});
