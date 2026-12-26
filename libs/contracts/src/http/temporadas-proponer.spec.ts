import {
  aniosQueSePuedenProponer, fechasParaCopiar, fuenteDePropuesta, planDePropuesta, proponerFechasTemporada, validarFechasTemporada,
  type FechasPropuestas, type FechasTemporada, type TemporadaResumen,
} from './temporadas.contract';

/**
 * `[PQ.99.2]` Proponer el año siguiente: la copia de fechas (ficha D2 y D3) y el aviso del calendario.
 *
 * Los valores esperados salen del CALENDARIO IMPRESO (testigo), no del código: el tercer domingo de junio es el
 * 21-jun-2026, 20-jun-2027, 18-jun-2028, 15-jun-2031 y 20-jun-2032. La siembra de PQ.94 trae el Día del Padre de
 * 2025 (25-may al 15-jun, remate 16-jun) y de 2026 (31-may al 21-jun, remate 22-jun): copiar 2025 tiene que dar
 * exactamente la de 2026.
 */
const f = (sale_from: string, sale_to: string, clearance_from: string | null = null, buy_by: string | null = null, cutoff: string | null = null): FechasPropuestas =>
  ({ sale_from, sale_to, buy_by, cutoff, clearance_from });
const de = (year: number, x: FechasPropuestas) => ({ ...x, year });
const ok = (r: ReturnType<typeof proponerFechasTemporada>): FechasPropuestas => {
  if (!r.ok) throw new Error(`se esperaba una propuesta y dijo: ${r.motivo}`);
  return r.fechas;
};

describe('[PQ.99.2] fecha fija: cada fecha avanza un año desde su propio año', () => {
  it('San Valentín 2026 da lo mismo en 2027', () => {
    expect(ok(proponerFechasTemporada(de(2026, f('2026-01-05', '2026-02-14', '2026-02-15')), 'fija', 2027)))
      .toEqual(f('2027-01-05', '2027-02-14', '2027-02-15'));
  });

  it('una venta que cruza diciembre conserva el cruce (y la compra del año anterior también)', () => {
    const r = ok(proponerFechasTemporada(de(2026, f('2026-12-26', '2027-01-06', '2027-01-07', '2026-12-01')), 'fija', 2027));
    expect(r).toEqual(f('2027-12-26', '2028-01-06', '2028-01-07', '2027-12-01'));
  });

  it('el 29-feb pasa al 28-feb', () => {
    expect(ok(proponerFechasTemporada(de(2028, f('2028-02-01', '2028-02-29', '2028-03-01')), 'fija', 2029)))
      .toEqual(f('2029-02-01', '2029-02-28', '2029-03-01'));
  });

  it('si al pasar el 29-feb la copia rompe una regla, no se propone y dice por qué', () => {
    const r = proponerFechasTemporada(de(2028, f('2028-02-01', '2028-02-28', '2028-02-29')), 'fija', 2029);
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.motivo).toBe('El remate empieza después de que termina la venta.');
  });

  it('si faltó un año, 2028 se copia de 2026 con dos años de diferencia', () => {
    expect(ok(proponerFechasTemporada(de(2026, f('2026-01-05', '2026-02-14', '2026-02-15')), 'fija', 2028)))
      .toEqual(f('2028-01-05', '2028-02-14', '2028-02-15'));
  });
});

describe('[PQ.99.2] fecha móvil: manda el fin de la venta (el Día del Padre) y las demás guardan su distancia', () => {
  it('Día del Padre 2026 da 30-may, 20-jun y 21-jun en 2027', () => {
    expect(ok(proponerFechasTemporada(de(2026, f('2026-05-31', '2026-06-21', '2026-06-22')), 'movil', 2027)))
      .toEqual(f('2027-05-30', '2027-06-20', '2027-06-21'));
  });

  it('copiar la siembra de 2025 da exactamente la siembra de 2026 (testigo: la migración de PQ.94)', () => {
    expect(ok(proponerFechasTemporada(de(2025, f('2025-05-25', '2025-06-15', '2025-06-16')), 'movil', 2026)))
      .toEqual(f('2026-05-31', '2026-06-21', '2026-06-22'));
  });

  it('de 2031 a 2032 cae el 20-jun, no el 13 (lo que daría «+364 días»)', () => {
    const r = ok(proponerFechasTemporada(de(2031, f('2031-05-25', '2031-06-15', '2031-06-16')), 'movil', 2032));
    expect(r.sale_to).toBe('2032-06-20');
    expect(r).toEqual(f('2032-05-30', '2032-06-20', '2032-06-21'));
  });

  it('si faltó un año, 2028 se copia de 2026: tercer domingo de junio de 2028 = 18-jun', () => {
    expect(ok(proponerFechasTemporada(de(2026, f('2026-05-31', '2026-06-21', '2026-06-22')), 'movil', 2028)))
      .toEqual(f('2028-05-28', '2028-06-18', '2028-06-19'));
  });

  it('si alguien corrigió el fin de la venta al segundo domingo, se copia la corrección', () => {
    expect(ok(proponerFechasTemporada(de(2026, f('2026-05-24', '2026-06-14', '2026-06-15')), 'movil', 2027)).sale_to).toBe('2027-06-13');
  });

  it('un quinto domingo que no existe el otro año se vuelve el último del mes', () => {
    // 31-may-2026 es el quinto domingo de mayo; mayo de 2028 tiene cuatro (7, 14, 21 y 28).
    expect(ok(proponerFechasTemporada(de(2026, f('2026-05-10', '2026-05-31', '2026-06-01')), 'movil', 2028)).sale_to).toBe('2028-05-28');
  });

  it('una venta móvil que cruza diciembre se ancla en el año de su propio fin de venta', () => {
    // 10-ene-2027 es el segundo domingo de enero (3, 10); en enero de 2028 los domingos son 2, 9, 16…: el segundo, el 9.
    // La venta empezaba 21 días antes: 19-dic-2027.
    expect(ok(proponerFechasTemporada(de(2026, f('2026-12-20', '2027-01-10')), 'movil', 2027))).toEqual(f('2027-12-19', '2028-01-09'));
  });
});

describe('[PQ.99.2] D3: copia todo lo que traiga el año anterior; lo vacío se queda vacío', () => {
  it('la compra y el corte viajan recorridos', () => {
    expect(ok(proponerFechasTemporada(de(2026, f('2026-10-20', '2026-12-24', '2026-12-26', '2026-09-30', '2026-12-15')), 'fija', 2027)))
      .toEqual(f('2027-10-20', '2027-12-24', '2027-12-26', '2027-09-30', '2027-12-15'));
  });

  it('nada vacío se inventa', () => {
    const r = ok(proponerFechasTemporada(de(2026, f('2026-04-01', '2026-04-30')), 'fija', 2027));
    expect([r.buy_by, r.cutoff, r.clearance_from]).toEqual([null, null, null]);
  });

  it('no se copia hacia atrás ni al mismo año', () => {
    expect(proponerFechasTemporada(de(2026, f('2026-04-01', '2026-04-30')), 'fija', 2026).ok).toBe(false);
    expect(proponerFechasTemporada(de(2026, f('2026-04-01', '2026-04-30')), 'fija', 2025).ok).toBe(false);
  });
});

describe('[PQ.99.2] toda propuesta cumple las reglas de la tabla (propiedades, con semilla fija)', () => {
  // Generador determinista: la misma corrida siempre (una prueba que cambia sola no prueba nada).
  let semilla = 20261219;
  const azar = (n: number) => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla % n; };
  const dia = (y: number, desde: number) => new Date(Date.UTC(y, 0, 1 + desde)).toISOString().slice(0, 10);

  it('con fechas al azar (incluido el cruce de diciembre y el 29-feb): o cumple las reglas, o dice por qué no', () => {
    let propuestas = 0;
    let rechazadas = 0;
    for (let i = 0; i < 3000; i++) {
      const y = 2024 + azar(6);
      const ini = azar(366);
      const largo = azar(70);
      const desde = de(y, f(dia(y, ini), dia(y, ini + largo),
        azar(2) ? dia(y, ini + largo + 1 + azar(5)) : null,
        azar(2) ? dia(y, ini - azar(60)) : null,
        azar(2) ? dia(y, ini + azar(largo + 1)) : null));
      if (validarFechasTemporada(desde, y)) continue; // sólo fuentes que la tabla aceptaría
      const regla = azar(2) ? 'fija' : 'movil';
      const r = proponerFechasTemporada(desde, regla, y + 1 + azar(2));
      if (r.ok) {
        propuestas += 1;
        expect(validarFechasTemporada(r.fechas, Number(r.fechas.sale_from.slice(0, 4)))).toBeNull();
      } else {
        rechazadas += 1;
        expect(r.motivo.length).toBeGreaterThan(0);
      }
    }
    // La gran mayoría se propone; si de pronto casi todo se rechazara, la función estaría rota aunque «cumpla».
    expect(propuestas).toBeGreaterThan(rechazadas * 5);
  });

  it('en fecha móvil el fin de la venta cae en el mismo día de la semana', () => {
    for (let i = 0; i < 500; i++) {
      const y = 2024 + azar(6);
      const ini = azar(300);
      const desde = de(y, f(dia(y, ini), dia(y, ini + 7 + azar(40))));
      const r = proponerFechasTemporada(desde, 'movil', y + 1);
      if (!r.ok) continue;
      expect(new Date(`${r.fechas.sale_to}T00:00:00Z`).getUTCDay()).toBe(new Date(`${desde.sale_to}T00:00:00Z`).getUTCDay());
    }
  });
});

describe('[PQ.99.2] de qué año se copia', () => {
  const filas = [de(2025, f('2025-01-05', '2025-02-14')), de(2026, f('2026-01-06', '2026-02-14')), de(2028, f('2028-01-05', '2028-02-14'))];

  it('del último año anterior que exista, sin mirar si es propuesta o confirmada', () => {
    expect(fechasParaCopiar(filas, 2027)?.year).toBe(2026);
    expect(fechasParaCopiar(filas, 2029)?.year).toBe(2028);
  });

  it('nunca de un año igual o posterior; sin año anterior, null', () => {
    expect(fechasParaCopiar(filas, 2026)?.year).toBe(2025);
    expect(fechasParaCopiar(filas, 2025)).toBeNull();
    expect(fechasParaCopiar([], 2027)).toBeNull();
  });
});

describe('[PQ.99.2] de dónde salen las fechas (lo que dice la fila creada)', () => {
  it('fecha fija, uno y dos años', () => {
    expect(fuenteDePropuesta({ year: 2026, sale_to: '2026-02-14' }, 'fija', 2027)).toBe('copiadas de 2026 con «Proponer 2027»: cada fecha, un año después');
    expect(fuenteDePropuesta({ year: 2026, sale_to: '2026-02-14' }, 'fija', 2028)).toBe('copiadas de 2026 con «Proponer 2028»: cada fecha, 2 años después');
  });

  it('fecha móvil: dice qué domingo manda', () => {
    expect(fuenteDePropuesta({ year: 2026, sale_to: '2026-06-21' }, 'movil', 2027))
      .toBe('copiadas de 2026 con «Proponer 2027»: la venta termina el tercer domingo de junio, y las demás fechas guardan su distancia');
  });
});

describe('[PQ.99.2] el aviso del calendario: qué año falta proponer y qué se propondría', () => {
  const TEMPORADAS: Array<[string, string, 'fija' | 'movil', Record<number, FechasPropuestas>]> = [
    ['sv', 'San Valentín', 'fija', { 2025: f('2025-01-05', '2025-02-14', '2025-02-15'), 2026: f('2026-01-05', '2026-02-14', '2026-02-15') }],
    ['nino', 'Día del Niño', 'fija', { 2025: f('2025-04-01', '2025-04-30', '2025-05-01'), 2026: f('2026-04-01', '2026-04-30', '2026-05-01') }],
    ['madres', 'Día de las Madres', 'fija', { 2025: f('2025-04-15', '2025-05-10', '2025-05-11'), 2026: f('2026-04-15', '2026-05-10', '2026-05-11') }],
    ['padre', 'Día del Padre', 'movil', { 2025: f('2025-05-25', '2025-06-15', '2025-06-16'), 2026: f('2026-05-31', '2026-06-21', '2026-06-22') }],
    ['patrias', 'Fiestas Patrias', 'fija', { 2025: f('2025-08-15', '2025-09-16', '2025-09-17'), 2026: f('2026-08-15', '2026-09-16', '2026-09-17') }],
    ['muertos', 'Día de Muertos y Halloween', 'fija', { 2025: f('2025-09-01', '2025-11-02', '2025-11-03'), 2026: f('2026-09-01', '2026-11-02', '2026-11-03') }],
    ['navidad', 'Navidad y posadas', 'fija', { 2025: f('2025-10-20', '2025-12-24', '2025-12-26'), 2026: f('2026-10-20', '2026-12-24', '2026-12-26') }],
  ];
  // El mismo año de 2026 pasado a 2027 en TODAS sus fechas (ninguna de estas cruza diciembre).
  const a2027 = (x: FechasPropuestas): FechasPropuestas => {
    const m = (d: string | null) => (d ? `2027${d.slice(4)}` : null);
    return { sale_from: `2027${x.sale_from.slice(4)}`, sale_to: `2027${x.sale_to.slice(4)}`, buy_by: m(x.buy_by), cutoff: m(x.cutoff), clearance_from: m(x.clearance_from) };
  };
  const momento = (hoy: string, x: FechasPropuestas) => (hoy < x.sale_from ? 'por_iniciar' : hoy <= x.sale_to ? 'en_venta' : 'terminada');
  const vista = (hoy: string, extra: Record<string, Record<number, FechasPropuestas>> = {}, quitar: string[] = []) => ({
    hoy,
    temporadas: TEMPORADAS.filter(([id]) => !quitar.includes(id)).map(([id, name, date_rule, porAnio]): TemporadaResumen => ({
      id, key: id, name, date_rule, productos: { confirmados: 0, descartados: 0 },
      fechas: Object.entries({ ...porAnio, ...(extra[id] ?? {}) })
        .map(([y, x]): FechasTemporada => ({
          id: `${id}-${y}`, year: Number(y), ...x, status: 'propuesta', proposal_source: null, confirmed_by_name: null, confirmed_at: null,
          momento: momento(hoy, x),
        }))
        .sort((a, b) => b.year - a.year),
    })),
  });

  it('se puede proponer el año en curso o el siguiente', () => {
    expect(aniosQueSePuedenProponer('2026-12-19')).toEqual([2026, 2027]);
  });

  it('hoy (19-dic-2026, Navidad en venta y las demás terminadas): falta 2027 en las 7, con lo que se propondría', () => {
    const p = planDePropuesta(vista('2026-12-19'));
    expect(p?.year).toBe(2027);
    expect(p?.temporadas.length).toBe(7);
    expect(p?.temporadas.every((t) => t.desde_anio === 2026 && t.motivo === null)).toBe(true);
    expect(p?.temporadas.find((t) => t.season_id === 'padre')?.fechas).toEqual(f('2027-05-30', '2027-06-20', '2027-06-21'));
    expect(p?.temporadas.find((t) => t.season_id === 'sv')?.fechas).toEqual(f('2027-01-05', '2027-02-14', '2027-02-15'));
  });

  it('si ya se propusieron 3, el aviso cuenta las 4 que faltan', () => {
    const tres = { sv: { 2027: f('2027-01-05', '2027-02-14') }, nino: { 2027: f('2027-04-01', '2027-04-30') }, madres: { 2027: f('2027-04-15', '2027-05-10') } };
    expect(planDePropuesta(vista('2026-12-19', tres))?.temporadas.map((t) => t.season_id)).toEqual(['padre', 'patrias', 'muertos', 'navidad']);
  });

  it('con todas las de 2027 por delante, no hay aviso', () => {
    const todas = Object.fromEntries(TEMPORADAS.map(([id, , , porAnio]) => [id, { 2027: a2027(porAnio[2026]) }]));
    expect(planDePropuesta(vista('2027-01-02', todas))).toBeNull();
  });

  it('cuando una temporada de 2027 ya terminó y no tiene nada por delante, el aviso pasa a 2028', () => {
    const todas = Object.fromEntries(TEMPORADAS.map(([id, , , porAnio]) => [id, { 2027: a2027(porAnio[2026]) }]));
    const p = planDePropuesta(vista('2027-02-20', todas));
    expect(p?.year).toBe(2028);
    expect(p?.temporadas.length).toBe(7);
    expect(p?.temporadas.every((t) => t.fechas !== null)).toBe(true);
  });

  it('si en 2027 una temporada todavía no tiene 2027, ese es el que falta (va tarde), sólo para ella', () => {
    const casi = Object.fromEntries(TEMPORADAS.filter(([id]) => id !== 'patrias').map(([id, , , porAnio]) => [id, { 2027: a2027(porAnio[2026]) }]));
    const p = planDePropuesta(vista('2027-03-01', casi));
    expect(p?.year).toBe(2027);
    expect(p?.temporadas.map((t) => t.season_id)).toEqual(['patrias']);
  });

  it('una temporada sin ningún año dice que no tiene de dónde copiar', () => {
    const v = vista('2026-12-19');
    const sinFechas = { ...v, temporadas: [...v.temporadas, { id: 'reyes', key: 'reyes', name: 'Reyes', date_rule: 'fija' as const, fechas: [], productos: { confirmados: 0, descartados: 0 } }] };
    const r = planDePropuesta(sinFechas)?.temporadas.find((t) => t.season_id === 'reyes');
    expect(r?.fechas).toBeNull();
    expect(r?.motivo).toBe('No tiene un año anterior de dónde copiar.');
  });

  const reyes: TemporadaResumen = { id: 'reyes', key: 'reyes', name: 'Reyes', date_rule: 'fija', fechas: [], productos: { confirmados: 0, descartados: 0 } };

  it('una temporada sin ningún año no ata el aviso al año en curso: pasa a 2027 con las 7 que sí se pueden proponer', () => {
    const v = vista('2026-12-20');
    const p = planDePropuesta({ ...v, temporadas: [...v.temporadas, reyes] });
    expect(p?.year).toBe(2027);
    expect(p?.temporadas.filter((t) => t.fechas).map((t) => t.season_id)).toEqual(['sv', 'nino', 'madres', 'padre', 'patrias', 'muertos', 'navidad']);
    expect(p?.temporadas.find((t) => t.season_id === 'reyes')?.motivo).toBe('No tiene un año anterior de dónde copiar.');
  });

  it('si ninguna de las que faltan se puede proponer, no hay aviso', () => {
    const todas = Object.fromEntries(TEMPORADAS.map(([id, , , porAnio]) => [id, { 2027: a2027(porAnio[2026]) }]));
    const v = vista('2027-01-02', todas);
    expect(planDePropuesta({ ...v, temporadas: [...v.temporadas, reyes] })).toBeNull();
  });
});
