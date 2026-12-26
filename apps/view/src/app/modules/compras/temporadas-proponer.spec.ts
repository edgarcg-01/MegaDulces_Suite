import type {
  FechasTemporada, MomentoTemporada, PlanDePropuesta, PropuestaDeTemporada, PropuestaPlaneada, TemporadaResumen,
} from '@megadulces/contracts';
import {
  etiquetaProponer, fuentesDePropuesta, lineaDeFechas, otraPropuesta, proponibles, textoFaltaProponer, textoMovil, textoPropuesta,
} from './temporadas-proponer';

/**
 * `[PQ.99.2]` Cómo se dice «Proponer el año» en la pantalla. Los textos esperados están escritos a mano (los de la
 * maqueta de la ficha firmada el 2026-12-19), no copiados de lo que el código devuelve.
 */
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const dia = (s: string | null | undefined) => {
  if (!s) return '—';
  const [, m, d] = s.split('-').map(Number);
  return `${d} ${MESES[m - 1]}`;
};

const fecha = (id: string, year: number, sale_from: string, momento: MomentoTemporada, extra: Partial<FechasTemporada> = {}): FechasTemporada => ({
  id, year, sale_from, sale_to: sale_from, buy_by: null, cutoff: null, clearance_from: null,
  status: 'propuesta', proposal_source: null, confirmed_by_name: null, confirmed_at: null, momento, ...extra,
});
const temporada = (name: string, fechas: FechasTemporada[] = []): TemporadaResumen => ({
  id: name, key: name, name, date_rule: 'fija', fechas, productos: { confirmados: 0, descartados: 0 },
});
const plan = (n: number, sinFechas = 0): PlanDePropuesta => ({
  year: 2027,
  temporadas: Array.from({ length: n }, (_, i): PropuestaPlaneada => ({
    season_id: `s${i}`, temporada: `T${i}`, date_rule: 'fija', desde_anio: i < sinFechas ? null : 2026,
    fechas: i < sinFechas ? null : { sale_from: '2027-01-05', sale_to: '2027-02-14', buy_by: null, cutoff: null, clearance_from: '2027-02-15' },
    motivo: i < sinFechas ? 'No tiene un año anterior de dónde copiar.' : null,
  })),
});
const res = (temporada: string, resultado: PropuestaDeTemporada['resultado'], sale_from: string | null = null, motivo: string | null = null): PropuestaDeTemporada => ({
  season_id: temporada, temporada, resultado, desde_anio: sale_from ? 2026 : null, motivo,
  fechas: sale_from ? { sale_from, sale_to: sale_from, buy_by: null, cutoff: null, clearance_from: null } : null,
});

describe('el aviso y el botón', () => {
  it('dice cuántas temporadas faltan, en singular y en plural', () => {
    expect(textoFaltaProponer(plan(7))).toBe('Falta proponer 2027 en 7 temporadas.');
    expect(textoFaltaProponer(plan(1))).toBe('Falta proponer 2027 en 1 temporada.');
  });
  it('el botón del diálogo cuenta sólo las que se pueden proponer', () => {
    expect(proponibles(plan(7, 2)).length).toBe(5);
    expect(proponibles(null)).toEqual([]);
    expect(etiquetaProponer(7)).toBe('Proponer las 7');
    expect(etiquetaProponer(1)).toBe('Proponer 1 temporada');
  });
});

describe('lineaDeFechas', () => {
  it('la venta y el remate; la compra y el corte sólo si el año anterior los traía', () => {
    expect(lineaDeFechas({ sale_from: '2027-01-05', sale_to: '2027-02-14', buy_by: null, cutoff: null, clearance_from: '2027-02-15' }, dia))
      .toBe('5 ene al 14 feb · remate 15 feb');
    expect(lineaDeFechas({ sale_from: '2027-01-05', sale_to: '2027-02-14', buy_by: '2026-12-15', cutoff: '2027-02-07', clearance_from: null }, dia))
      .toBe('5 ene al 14 feb · comprar antes del 15 dic · corte 7 feb');
  });
});

describe('textoPropuesta (la línea después de proponer)', () => {
  it('todas creadas: cuántas y cuál empieza primero (la maqueta de la ficha)', () => {
    const r = { year: 2027, temporadas: [res('Día del Niño', 'creada', '2027-04-01'), res('San Valentín', 'creada', '2027-01-05'), res('Navidad y posadas', 'creada', '2027-10-20')] };
    expect(textoPropuesta(r, dia)).toBe('Quedaron propuestas 3 temporadas de 2027. La primera en empezar es San Valentín, el 5 ene: confirma sus fechas antes.');
  });
  it('repetir: nada nuevo, y lo dice', () => {
    const r = { year: 2027, temporadas: [res('San Valentín', 'ya_existia'), res('Día del Padre', 'ya_existia')] };
    expect(textoPropuesta(r, dia)).toBe('Todas las temporadas ya tenían 2027: no se creó nada.');
  });
  it('mezcla: lo creado, lo que ya estaba y lo que no se pudo, con su motivo', () => {
    const r = { year: 2027, temporadas: [
      res('San Valentín', 'creada', '2027-01-05'), res('Día del Padre', 'ya_existia'), res('Fiestas Patrias', 'ya_existia'),
      res('Reyes', 'sin_anio_anterior', null, 'No tiene un año anterior de dónde copiar.'),
    ] };
    expect(textoPropuesta(r, dia)).toBe('Quedaron propuestas 1 temporada de 2027. La primera en empezar es San Valentín, el 5 ene: confirma sus fechas antes. '
      + '2 ya tenían 2027. 1 no se pudo proponer: Reyes (No tiene un año anterior de dónde copiar).');
  });
  it('ninguna creada pero alguna falló: no dice «no se creó nada» como si todo estuviera bien', () => {
    const r = { year: 2027, temporadas: [res('Día del Padre', 'ya_existia'), res('Bisiesto', 'invalida', null, 'El remate empieza después de que termina la venta.')] };
    expect(textoPropuesta(r, dia)).toBe('No se propuso ninguna temporada de 2027. 1 ya tenía 2027. 1 no se pudo proponer: Bisiesto (El remate empieza después de que termina la venta).');
  });
});

describe('otraPropuesta (la línea extra de la fila: confirmar 2027 mientras 2026 sigue en venta)', () => {
  const n26 = fecha('n26', 2026, '2026-10-20', 'en_venta', { status: 'confirmada' });
  const n27 = fecha('n27', 2027, '2027-10-20', 'por_iniciar');
  it('Navidad 2026 en venta y 2027 propuesta: la fila ofrece 2027', () => {
    expect(otraPropuesta([n27, n26], n26)?.id).toBe('n27');
  });
  it('si la fila ya muestra 2027 (la próxima), no la repite', () => {
    expect(otraPropuesta([n27, fecha('n26', 2026, '2026-10-20', 'terminada')], n27)).toBeNull();
  });
  it('2027 ya confirmada, o una propuesta que ya terminó: no hay nada que ofrecer', () => {
    expect(otraPropuesta([fecha('n27', 2027, '2027-10-20', 'por_iniciar', { status: 'confirmada' }), n26], n26)).toBeNull();
    expect(otraPropuesta([fecha('v25', 2025, '2025-01-05', 'terminada'), n26], n26)).toBeNull();
  });
});

describe('fuentesDePropuesta (una sola línea mentiría para la fecha móvil)', () => {
  const fija = 'copiadas de 2026 con «Proponer 2027»: cada fecha, un año después';
  const movil = 'copiadas de 2026 con «Proponer 2027»: la venta termina el tercer domingo de junio, y las demás fechas guardan su distancia';
  it('agrupa por origen, con los nombres; lo confirmado no cuenta', () => {
    const sv = temporada('San Valentín');
    const padre = temporada('Día del Padre');
    const nino = temporada('Día del Niño');
    const nav = temporada('Navidad y posadas');
    const g = fuentesDePropuesta([
      { t: sv, f: fecha('a', 2027, '2027-01-05', 'por_iniciar', { proposal_source: fija }) },
      { t: padre, f: fecha('b', 2027, '2027-05-30', 'por_iniciar', { proposal_source: movil }) },
      { t: nino, f: fecha('c', 2027, '2027-04-01', 'por_iniciar', { proposal_source: fija }) },
      { t: nav, f: fecha('d', 2026, '2026-10-20', 'en_venta', { status: 'confirmada', proposal_source: 'siembra' }) },
      { t: temporada('Sin fechas'), f: null },
    ]);
    expect(g).toEqual([
      { fuente: fija, temporadas: ['San Valentín', 'Día del Niño'] },
      { fuente: movil, temporadas: ['Día del Padre'] },
    ]);
  });

  it('la línea del otro año de una fila también dice de dónde sale, con su año', () => {
    const nav = temporada('Navidad y posadas');
    const g = fuentesDePropuesta([
      { t: nav, f: fecha('d', 2026, '2026-10-20', 'en_venta', { status: 'confirmada', proposal_source: 'siembra' }),
        otra: fecha('e', 2027, '2027-10-20', 'por_iniciar', { proposal_source: fija }) },
      { t: temporada('San Valentín'), f: fecha('a', 2027, '2027-01-05', 'por_iniciar', { proposal_source: fija }), otra: null },
    ]);
    expect(g).toEqual([{ fuente: fija, temporadas: ['Navidad y posadas 2027', 'San Valentín'] }]);
  });
});

describe('textoMovil (calendario impreso)', () => {
  it('Día del Padre 2027: el 20-jun es el tercer domingo de junio', () => {
    expect(textoMovil('2027-06-20')).toBe('la venta termina el tercer domingo de junio');
  });
  it('el 28-may-2028 es el cuarto domingo de mayo', () => {
    expect(textoMovil('2028-05-28')).toBe('la venta termina el cuarto domingo de mayo');
  });
});
