import { describirLote, tipoContradiceLaZona } from './warehouse-locations-bulk.service';

/**
 * `[UB.2]` Lo que la captura masiva **no tenía que preguntar y no tenía que esconder**.
 *
 * Medido en prod (`commercial.location_capture_batches`) el 2026-11-30, en sólo lectura:
 *
 * | zona + tipo               | lotes | deshechos | creadas | retiradas |
 * |---------------------------|------:|----------:|--------:|----------:|
 * | coherentes (B+surtido, T+tienda_*) | 12 | 1 | 1,109 | 374 |
 * | contradictorios (B+tienda_*, T+surtido) | 5 | **5** | 580 | **580** |
 * | sin tipo (B+null)         |     1 |         1 |     180 |       180 |
 *
 * O sea: **las 5 capturas con la zona y el tipo peleados se tiraron las 5, enteras**, y entre ésas
 * y la que no declaró tipo salen 760 de las 1,134 ubicaciones retiradas. Ninguna ubicación
 * incoherente vive hoy (0 de 796): el sistema las dejó nacer y la gente las borró a mano.
 */
describe('[UB.2] captura masiva · la zona ya dice qué tipo cabe', () => {
  it('CONTROL: una pareja coherente no reclama nada, en las dos zonas', () => {
    expect(tipoContradiceLaZona('B', 'surtido')).toBeNull();
    expect(tipoContradiceLaZona('B', 'reserva')).toBeNull();
    expect(tipoContradiceLaZona('T', 'tienda_piso')).toBeNull();
    expect(tipoContradiceLaZona('T', 'tienda_cabecera')).toBeNull();
  });

  it('las 5 parejas que prod tiró enteras ahora se rechazan', () => {
    for (const [zona, tipo] of [
      ['B', 'tienda_piso'],
      ['B', 'tienda_cabecera'],
      ['T', 'surtido'],
      ['T', 'reserva'],
    ] as const) {
      const motivo = tipoContradiceLaZona(zona, tipo);
      expect(motivo, `${zona} + ${tipo} tenía que reclamar`).toBeTruthy();
      // El reclamo dice a dónde ir, no sólo que está mal.
      expect(motivo).toContain('Ahí van:');
    }
  });

  it('el reclamo nombra la zona del tipo y la del rango, para que se vea cuál de las dos cambiar', () => {
    const m = tipoContradiceLaZona('B', 'tienda_piso') ?? '';
    expect(m).toContain('Tienda · piso');
    expect(m).toContain('tienda (T…)');
    expect(m).toContain('bodega (B…)');
    expect(m).toContain('Surtido (lugar fijo)');
    expect(m).toContain('Reserva (excedente)');
  });

  it('recepción, cuarentena y merma NO tienen zona escrita: no se les inventa una', () => {
    for (const tipo of ['recepcion', 'cuarentena', 'merma']) {
      expect(tipoContradiceLaZona('B', tipo)).toBeNull();
      expect(tipoContradiceLaZona('T', tipo)).toBeNull();
    }
  });

  it('sin tipo o sin zona no se reclama nada (no hay con qué comparar)', () => {
    expect(tipoContradiceLaZona('B', null)).toBeNull();
    expect(tipoContradiceLaZona(null, 'tienda_piso')).toBeNull();
    expect(tipoContradiceLaZona('B', '')).toBeNull();
  });
});

describe('[UB.2] historial de capturas · la descripción lleva el tipo', () => {
  const rango = {
    tipo: 'tienda_cabecera',
    rango: { zona: 'B', rack_desde: 1, rack_hasta: 2, nivel_desde: 1, nivel_hasta: 6, pasillo_desde: 'D', pasillo_hasta: 'H' },
  };

  it('CONTROL: lo que ya decía sigue diciéndolo', () => {
    const d = describirLote('rango', rango);
    expect(d).toContain('Bodega');
    expect(d).toContain('pasillos D–H');
    expect(d).toContain('racks 01–02');
    expect(d).toContain('niveles 1–6');
  });

  it('el tipo se ve: era lo único que distinguía al lote que se deshizo del que se quedó', () => {
    expect(describirLote('rango', rango)).toContain('Tienda · cabecera');
  });

  it('dos lotes del mismo rango con distinto tipo ya NO se leen igual', () => {
    const bueno = describirLote('rango', { ...rango, tipo: 'surtido' });
    const malo = describirLote('rango', rango);
    expect(bueno).not.toEqual(malo);
  });

  it('sin tipo se DECLARA, no se calla (ADR-056): ese lote creó 180 ubicaciones y se deshizo entero', () => {
    expect(describirLote('rango', { ...rango, tipo: null })).toContain('Sin tipo');
  });

  it('el archivo se describe igual que antes', () => {
    expect(describirLote('archivo', { archivo: 'ubicaciones-PH.xlsx', renglones: 412 })).toBe('Archivo ubicaciones-PH.xlsx (412 renglones)');
  });
});
