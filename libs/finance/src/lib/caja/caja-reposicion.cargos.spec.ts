import { SUCURSAL_DE_CENTRO_COMPRA_OFICINAS, warehouseName } from '@megadulces/contracts';
import knexFactory from 'knex';
import { consultasReposicion, pagosOficinasDeCrudos, type PagoOficinasCrudo } from './caja-reposicion.query';

/**
 * `[LE.6.25]` Lo que oficinas pagó a cuenta de una sucursal: el centro «COMPRA PROVEEDOR …» del catálogo
 * de la `00` dice a qué sucursal se carga. Los nombres son los de `kepler_ods.kdxv` de la `00` (prod, sólo
 * lectura, 2026-11-09): si el mapa manda un centro a otra plaza, el nombre de Kepler lo contradice aquí.
 */
// Nombre en Kepler (cortado a 30 caracteres) → la plaza que nombra, leída a mano del catálogo.
const crudo = (o: Partial<PagoOficinasCrudo> = {}): PagoOficinasCrudo => ({
  origen_ref: '00|X-D-26|1|0011', folio: '1', doc_tipo: 'X-D-26', fecha_valor: '2026-10-29',
  beneficiario: null, importe: 1, centro: 'C-001', centro_nombre: null, referencia: null, ...o,
});

const CATALOGO_00: Record<string, [string, string]> = {
  'C-002': ['COMPRA PROVEEDOR PADRE HIDALGO', 'Padre Hidalgo'], 'C-003': ['COMPRA PROVEEDOR 8ESQUINAS', '8 Esquinas'],
  'C-004': ['COMPRA PROVEEDOR LA PIEDAD ABS', 'La Piedad Abastos'], 'C-005': ['COMPRA PROVEEDOR YURECUARO', 'Yurécuaro'],
  'C-010': ['COMPRA PROVEEDOR MORELIA ABAST', 'Morelia Abastos'], 'C-011': ['COMPRA PROVEEDOR MORELIA MADER', 'Morelia Madero'],
  'C-020': ['COMPRA PROVEEDOR ZAMORA CANIND', 'Canindo'], 'C-021': ['COMPRA PORVEEDOR ZAMORA CENTRO', 'Zamora Centro'],
};

describe('[LE.6.25] el centro de compra de oficinas → la sucursal a la que se carga', () => {
  it('cada centro del catálogo de la 00 va a la plaza que su nombre en Kepler dice, y ninguno falta', () => {
    expect(Object.keys(SUCURSAL_DE_CENTRO_COMPRA_OFICINAS).sort()).toEqual(Object.keys(CATALOGO_00).sort());
    for (const [centro, [, plaza]] of Object.entries(CATALOGO_00)) {
      expect(warehouseName(SUCURSAL_DE_CENTRO_COMPRA_OFICINAS[centro]), centro).toBe(plaza);
    }
  });

  it('C-001 (CEDIS misma) no está: no es «a cuenta de otra sucursal»', () => {
    expect(SUCURSAL_DE_CENTRO_COMPRA_OFICINAS['C-001']).toBeUndefined();
  });

  it('el pago real del 29/10: C-010 → Morelia Abastos, con el importe convertido una vez', () => {
    const [c] = pagosOficinasDeCrudos([crudo({ folio: '0023691', importe: '117905.32', centro: 'C-010',
      centro_nombre: 'COMPRA PROVEEDOR MORELIA ABAST', beneficiario: 'PROVEEDOR DE PRUEBA', referencia: 'COMPRA 6267' })]);
    expect(c).toMatchObject({ sucursal: '08', importe: 117905.32, destino: 'sucursal' });
    expect(warehouseName(c.sucursal as string)).toBe('Morelia Abastos');
  });

  it('NEGATIVA: un centro que el mapa no conoce sale sin sucursal, nunca adivinada', () => {
    const [c] = pagosOficinasDeCrudos([crudo({ centro: 'C-099' })]);
    expect(c.sucursal).toBeNull();
  });
});

/**
 * `[LE.E4]` **A oficinas no se le repone, pero eso no es «no se ve».** Hasta acá la pantalla sólo
 * mostraba lo que oficinas carga a una sucursal; medido contra prod el 2026-12-07 (sólo lectura,
 * `system_identifier` 7688376744939610156), eso eran **9 de 509 pagos, $403,646.93 de $9,225,255.01
 * con impuestos** desde el 1-oct: el **95.6 % del efectivo de oficinas no tenía pantalla**.
 */
describe('[LE.E4] a quién se carga lo que paga oficinas', () => {
  it('⛔ «sin saber» NO es «gasto propio»: un C- que el mapa no conoce se DECLARA', () => {
    // Llamarlo gasto de oficinas sería afirmar lo que no se sabe (regla 11).
    const [c] = pagosOficinasDeCrudos([crudo({ centro: 'C-099' })]);
    expect(c.destino).toBe('desconocido');
    expect(c.sucursal).toBeNull();
  });

  it('C-001 es la compra del propio CEDIS: gasto de oficinas, no «sin saber»', () => {
    expect(pagosOficinasDeCrudos([crudo({ centro: 'C-001' })])[0].destino).toBe('oficinas');
  });

  it('un pago sin centro de costo es de oficinas: no hay nada que lo cargue a otro lado', () => {
    expect(pagosOficinasDeCrudos([crudo({ centro: null })])[0]).toMatchObject({ destino: 'oficinas', centro: null });
    expect(pagosOficinasDeCrudos([crudo({ centro: '   ' })])[0]).toMatchObject({ destino: 'oficinas', centro: null });
  });

  it('un centro que no empieza con C- es gasto de oficinas (nómina, gastos generales)', () => {
    expect(pagosOficinasDeCrudos([crudo({ centro: '011', centro_nombre: 'GASTOS GENERALES' })])[0].destino).toBe('oficinas');
  });

  it('⛔ el tipo de documento viaja: X-D-60 también saca efectivo de oficinas', () => {
    // Medido el 7-dic: 11 X-D-60 por $1,023,691.96 desde el 1-oct. Fijar X-D-26 los dejaba fuera.
    expect(pagosOficinasDeCrudos([crudo({ doc_tipo: 'X-D-60' })])[0].doc_tipo).toBe('X-D-60');
  });

  it('el importe se convierte UNA vez, venga texto o número', () => {
    expect(pagosOficinasDeCrudos([crudo({ importe: '1234.56' }), crudo({ importe: 1234.56 })]).map((c) => c.importe))
      .toEqual([1234.56, 1234.56]);
  });

  it('sin pagos no inventa filas', () => {
    expect(pagosOficinasDeCrudos([])).toEqual([]);
  });
});

/**
 * `[LE.E4]` **La consulta misma**, no sólo el mapeo: un recorte que no se ve en el mapeo —fijar el tipo
 * de documento, volver a pedir el centro `C-`— esconde dinero y ninguna prueba del mapeo lo nota.
 * El SQL se arma sin conexión (`toSQL()`), que es lo más cerca de la base a lo que llega una unitaria.
 */
describe('[LE.E4] el SQL de pagosOficinas no recorta lo que no debe', () => {
  const db = knexFactory({ client: 'pg' });
  const sql = () => consultasReposicion.pagosOficinas(db, 'T', '2026-12-01', '2026-12-07').toSQL().sql;

  it('⛔ no fija el tipo de documento: X-D-60 también saca efectivo de oficinas', () => {
    // Medido el 7-dic contra prod: 11 X-D-60 por $1,023,691.96 desde el 1-oct.
    const q = consultasReposicion.pagosOficinas(db, 'T', '2026-12-01', '2026-12-07').toSQL();
    expect(q.sql).not.toContain('"l"."doc_tipo" = ');   // no lo FILTRA
    expect(q.bindings).not.toContain('X-D-26');
    expect(q.sql).toContain('"l"."doc_tipo"');          // sí lo selecciona: viaja a la pantalla
  });

  it('⛔ no vuelve a pedir el centro «C-»: ahí se escondía el 95.6 % del efectivo de oficinas', () => {
    expect(sql()).not.toContain("~ '^C-'");
    expect(sql()).not.toContain("C-001");
  });

  it('un pago sin cabecera en el ODS NO se pierde: el join a kdm1 es LEFT', () => {
    expect(sql()).toContain('left join "kepler_ods"."kdm1"');
    expect(sql()).toContain('left join "kepler_ods"."kdxv"');
  });

  it('sigue siendo la caja 0011 de la 00, salidas reales y sin traspasos', () => {
    const q = consultasReposicion.pagosOficinas(db, 'T', '2026-12-01', '2026-12-07').toSQL();
    expect(q.sql).toContain('"l"."clave_banco" = ?');
    expect(q.sql).toContain('"l"."es_traspaso" = ?');
    expect(q.bindings).toContain('0011');
    expect(q.bindings).toContain('00');
    expect(q.bindings).toContain(false);
  });
});
