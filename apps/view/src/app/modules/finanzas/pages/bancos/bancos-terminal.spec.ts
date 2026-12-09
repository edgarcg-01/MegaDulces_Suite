import { describe, expect, it } from 'vitest';
import type { CobrosTerminalKeplerDto, CorteCobradoDeMasDto, DiaDetenidoDto, EscrituraCobroTerminalDto } from '@megadulces/contracts';

import {
  cifras, cobrosDeLaTiendaEnPalabras, cobrosDobles, conteos, cortesDeMas, cortesDeMasParaLaTienda, cortesQueCorrigeLaSuite, depositosEnPalabras, estadoEnPalabras, filasDetenidos, filasEscrituras, lineaDeConfiguracion, motivoEnPalabras, paraAtender,
  rangoDelPeriodo, respuesta, sucursal, trabajoDeLaPestana, vistaPorDefecto,
} from './bancos-terminal';

/**
 * `[CB.104]` La lógica de Bancos › Contra Kepler › Cobros de tarjeta. ⛔ Folios, cuentas e importes: de MENTIRA (repo
 * público). Cada regla lleva su CONTROL y su NEGATIVA.
 */
const esc = (p: Partial<EscrituraCobroTerminalDto>): EscrituraCobroTerminalDto => ({
  id: 'e1', renglon_banco: 'L1', movimiento: null, sucursal: '05', cuenta: 'BCO9001', fecha_banco: '2026-11-29', dia_venta: '2026-11-28',
  importe_con_impuestos: 900.25, referencia: 'SUITE-DT-0123456789a', estado: 'escrito', folio: '0000777', poliza: 4242, nota: null, intentos: 1,
  siguiente_intento: null, escrito_en: '2026-11-30T18:00:00.000Z', actualizado_en: '2026-11-30T18:00:00.000Z', ...p,
});
const dia = (p: Partial<DiaDetenidoDto>): DiaDetenidoDto => ({
  sucursal: '05', dia: '2026-11-20', motivo: 'sin_combinacion', detalle: 'la tarjeta del día suma 1000.00 y ninguna combinación la iguala',
  depositos: 17, renglones_son: 'candidatos', importe_con_impuestos: null, tarjeta_del_dia_con_impuestos: 1000, renglones: [], ...p,
});
const datos = (p: Partial<CobrosTerminalKeplerDto> = {}): CobrosTerminalKeplerDto => ({
  desde: '2026-11-01', hasta: '2026-11-30', medido: true, motivo: null,
  configuracion: [{ sucursal: '05', encendida: false, motivos: ['apagada'] }, { sucursal: '07', encendida: false, motivos: ['apagada'] }],
  resumen: { depositos: 40, con_dia_probado: 6, escritos_por_la_suite: 0, cedidos_a_la_tienda: 0, rechazados: 0, en_duda: 0, por_escribir: 0 },
  escrituras: [], detenidos: [], vigia: { vigilados: 0, fuera_de_la_ventana: 0, cobros_dobles: [], cortes_cobrados_de_mas: [] },
  ...p,
});

describe('[CB.104] la sucursal se nombra, nunca se numera', () => {
  it('el código pasa por el resolvedor de la Suite (un nombre, no «05»)', () => {
    expect(sucursal('05')).not.toBe('05');
    expect(sucursal('05').length).toBeGreaterThan(2);
  });
});

describe('[CB.104] motivoEnPalabras: qué detuvo el día y quién lo destraba', () => {
  it('lo que pide a una persona: un corte que no está en Kepler o que debe menos', () => {
    expect(motivoEnPalabras('corte_no_existe').arreglo).toBe('persona');
    expect(motivoEnPalabras('corte_debe_menos').arreglo).toBe('persona');
  });
  it('lo que se destraba solo, lo que no tiene arreglo hoy y lo que no falta', () => {
    expect(motivoEnPalabras('descarga_incompleta').arreglo).toBe('solo');
    expect(motivoEnPalabras('cajas_abiertas').arreglo).toBe('solo');
    for (const m of ['sin_combinacion', 'varias_combinaciones', 'demasiadas_combinaciones', 'deposito_en_dos_dias'] as const) {
      expect(motivoEnPalabras(m).arreglo).toBe('nadie');
      expect(motivoEnPalabras(m).quien).toMatch(/detalle del banco/);
    }
    expect(motivoEnPalabras('la_tienda_ya_lo_tecleo').arreglo).toBe('nada');
  });
});

describe('[CB.104] estadoEnPalabras', () => {
  it('escrito y cedido dicen su folio', () => {
    expect(estadoEnPalabras(esc({}))).toEqual({ texto: 'Escrito por la Suite · 0000777', tono: 'ok' });
    expect(estadoEnPalabras(esc({ estado: 'cedido', folio: '0000500' })).texto).toContain('0000500');
  });
  it('un rechazo con reintento avisa; sin reintento pide a alguien y dice por qué', () => {
    expect(estadoEnPalabras(esc({ estado: 'rechazado', siguiente_intento: '2026-11-30T19:15:00.000Z' })).tono).toBe('warn');
    const r = estadoEnPalabras(esc({ estado: 'rechazado', siguiente_intento: null, nota: 'el corte cambió' }));
    expect(r.tono).toBe('bad');
    expect(r.texto).toContain('el corte cambió');
  });
});

describe('[CB.104] paraAtender: sólo lo que pide a una persona', () => {
  it('CONTROL: un rechazo sin reintento, uno en duda y un día con corte que no existe entran', () => {
    const a = paraAtender(datos({
      escrituras: [esc({ id: 'a', estado: 'rechazado', siguiente_intento: null }), esc({ id: 'b', estado: 'en_duda' })],
      detenidos: [dia({ motivo: 'corte_no_existe' })],
    }));
    expect(a.rechazos.map((e) => e.id)).toEqual(['a']);
    expect(a.enDuda.map((e) => e.id)).toEqual(['b']);
    expect(a.dias).toHaveLength(1);
  });
  it('NEGATIVA: un rechazo que se reintenta solo, un escrito y los días sin arreglo de una persona no entran', () => {
    const a = paraAtender(datos({
      escrituras: [esc({ estado: 'rechazado', siguiente_intento: '2026-11-30T19:15:00.000Z' }), esc({})],
      detenidos: [dia({ motivo: 'sin_combinacion' }), dia({ motivo: 'la_tienda_ya_lo_tecleo' }), dia({ motivo: 'descarga_incompleta' })],
    }));
    expect(a).toEqual({ rechazos: [], enDuda: [], dias: [] });
  });
});

describe('[CB.104] lo que no se midió se dice, nunca como cero', () => {
  it('sin bitácora: los cobros dobles son null (no se sabe), no una lista vacía', () => {
    expect(cobrosDobles(datos({ vigia: { vigilados: null, fuera_de_la_ventana: null, cobros_dobles: null, cortes_cobrados_de_mas: null } }))).toBeNull();
    expect(cobrosDobles(datos())).toEqual([]);
  });
  it('sin bitácora, la franja dice «no medido» en vez de 0', () => {
    const c = cifras(datos({
      resumen: { depositos: 40, con_dia_probado: 6, escritos_por_la_suite: null, cedidos_a_la_tienda: null, rechazados: null, en_duda: null, por_escribir: null },
      vigia: { vigilados: null, fuera_de_la_ventana: null, cobros_dobles: null, cortes_cobrados_de_mas: null },
    }));
    const escritos = c.find((x) => x.label === 'Escritos por la Suite');
    expect(escritos?.value).toBe('—');
    expect(escritos?.state).toBe('no_medido');
    expect(c.find((x) => x.label === 'Cobros dobles')?.state).toBe('no_medido');
    expect(respuesta(datos({ resumen: { ...datos().resumen, escritos_por_la_suite: null } })).escritos).toBeNull();
  });
  it('CONTROL: medido, la franja lleva el número; un cobro doble sale en rojo', () => {
    const c = cifras(datos({ vigia: { vigilados: 1, fuera_de_la_ventana: 0, cobros_dobles: [{
      renglon_banco: 'L1', movimiento: null, sucursal: '05', fecha_banco: '2026-11-29', dia_venta: '2026-11-28', importe_con_impuestos: 900.25,
      folio_suite: '0000777', cobros_de_la_tienda: [{ sucursal: '05', folio: '0000901', importe_con_impuestos: 900.25 }], regla: 'mismo_importe', detalle: '…',
    }], cortes_cobrados_de_mas: [] } }));
    expect(c.find((x) => x.label === 'Escritos por la Suite')?.value).toBe(0);
    expect(c.find((x) => x.label === 'Cobros dobles')).toMatchObject({ value: 1, tone: 'bad' });
  });
});

describe('[CB.104] lineaDeConfiguracion: dónde escribe la Suite, por nombre', () => {
  it('apagada en todas lo dice, con cuántas', () => {
    const l = lineaDeConfiguracion(datos());
    expect(l.encendida).toBe(false);
    expect(l.texto).toContain('apagada en las 2 sucursales');
  });
  it('encendida en una la nombra (nunca el código) y cuenta las apagadas', () => {
    const l = lineaDeConfiguracion(datos({ configuracion: [{ sucursal: '05', encendida: true, motivos: [] }, { sucursal: '07', encendida: false, motivos: ['x'] }] }));
    expect(l.encendida).toBe(true);
    expect(l.texto).toContain(sucursal('05'));
    expect(l.texto).not.toMatch(/\b05\b/);
    expect(l.texto).toContain('apagada en la otra');
  });
});

describe('[CB.104] las listas: vista, búsqueda, lo más nuevo primero', () => {
  const d = datos({
    escrituras: [
      esc({ id: 'viejo', renglon_banco: 'L1', fecha_banco: '2026-11-10', folio: '0000101' }),
      esc({ id: 'nuevo', renglon_banco: 'L2', fecha_banco: '2026-11-29', folio: '0000102', importe_con_impuestos: 1234.56 }),
      esc({ id: 'cedido', renglon_banco: 'L3', estado: 'cedido', folio: '0000500' }),
      esc({ id: 'duda', renglon_banco: 'L4', estado: 'en_duda', folio: null }),
    ],
    detenidos: [dia({ dia: '2026-11-05' }), dia({ dia: '2026-11-25', motivo: 'corte_no_existe', renglones_son: 'del_dia', depositos: 2, importe_con_impuestos: 77.7, tarjeta_del_dia_con_impuestos: 77.7 })],
  });
  it('cada vista trae lo suyo, lo más nuevo primero', () => {
    expect(filasEscrituras(d, 'escritos', '').map((e) => e.id)).toEqual(['nuevo', 'viejo']);
    expect(filasEscrituras(d, 'cedidos', '').map((e) => e.id)).toEqual(['cedido']);
    expect(filasEscrituras(d, 'otros', '').map((e) => e.id)).toEqual(['duda']);
    expect(filasDetenidos(d, '').map((x) => x.dia)).toEqual(['2026-11-25', '2026-11-05']);
    expect(conteos(d)).toEqual({ escritos: 2, cedidos: 1, otros: 1, detenidos: 2 });
  });
  it('la búsqueda casa folio, importe (con o sin centavos) y motivo, sin importar acentos', () => {
    expect(filasEscrituras(d, 'escritos', '0000102').map((e) => e.id)).toEqual(['nuevo']);
    expect(filasEscrituras(d, 'escritos', '1234.56').map((e) => e.id)).toEqual(['nuevo']);
    expect(filasEscrituras(d, 'escritos', '1235').map((e) => e.id)).toEqual(['nuevo']);
    expect(filasDetenidos(d, 'esta en kepler').map((x) => x.dia)).toEqual(['2026-11-25']);
    expect(filasEscrituras(d, 'escritos', 'nada-que-exista')).toEqual([]);
  });
  it('la vista por defecto: con algo escrito, lo escrito; sin nada escrito, los días detenidos', () => {
    expect(vistaPorDefecto(d)).toBe('escritos');
    expect(vistaPorDefecto(datos({ detenidos: [dia({})] }))).toBe('detenidos');
  });
});

describe('[CB.104] el número de la pestaña y el rango del periodo', () => {
  it('trabajoDeLaPestana: cobros dobles + lo que pide a una persona; sin bitácora, null (sin número, nunca 0)', () => {
    expect(trabajoDeLaPestana(datos())).toEqual({ dobles: 0, atender: 0 });
    expect(trabajoDeLaPestana(datos({ detenidos: [dia({ motivo: 'corte_no_existe' }), dia({ motivo: 'sin_combinacion' })] }))).toEqual({ dobles: 0, atender: 1 });
    expect(trabajoDeLaPestana(datos({ vigia: { vigilados: null, fuera_de_la_ventana: null, cobros_dobles: null, cortes_cobrados_de_mas: null } }))).toBeNull();
  });
  it('rangoDelPeriodo: el mes entero si ya terminó; hasta hoy si no; null si el periodo no es YYYY-MM', () => {
    expect(rangoDelPeriodo('2026-11', '2026-12-07')).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' });
    expect(rangoDelPeriodo('2026-12', '2026-12-07')).toEqual({ desde: '2026-12-01', hasta: '2026-12-07' });
    expect(rangoDelPeriodo('2024-02', '2026-12-07')).toEqual({ desde: '2024-02-01', hasta: '2024-02-29' });
    expect(rangoDelPeriodo('noviembre', '2026-12-07')).toBeNull();
  });
});

describe('[CB.104] los depósitos de un día detenido: del día o candidatos (medido en vivo: los candidatos no se suman)', () => {
  it('«probó el día» cuenta los días probados aunque la tienda ya los haya tecleado, y nunca los candidatos', () => {
    const r = respuesta(datos({
      resumen: { ...datos().resumen, con_dia_probado: 3 },
      detenidos: [
        dia({ motivo: 'la_tienda_ya_lo_tecleo', renglones_son: 'del_dia', depositos: 2, importe_con_impuestos: 50 }),
        dia({ motivo: 'corte_no_existe', renglones_son: 'del_dia', depositos: 1, importe_con_impuestos: 20 }),
        dia({ motivo: 'sin_combinacion', renglones_son: 'candidatos', depositos: 17 }),
        dia({ motivo: 'descarga_incompleta', renglones_son: 'ninguno', depositos: 0 }),
      ],
    }));
    expect(r.probados).toBe(3 + 2 + 1);
    expect(r.yaTecleados).toBe(2);
  });
  it('en palabras: los candidatos se dicen como candidatos; sin depósitos, una raya', () => {
    expect(depositosEnPalabras(dia({ renglones_son: 'candidatos', depositos: 17 }))).toBe('17 candidatos');
    expect(depositosEnPalabras(dia({ renglones_son: 'candidatos', depositos: 1 }))).toBe('1 candidato');
    expect(depositosEnPalabras(dia({ renglones_son: 'del_dia', depositos: 2, importe_con_impuestos: 50 }))).toBe('2');
    expect(depositosEnPalabras(dia({ renglones_son: 'ninguno', depositos: 0 }))).toBe('—');
  });
  it('la búsqueda casa la tarjeta del POS del día', () => {
    const d = datos({ detenidos: [dia({ dia: '2026-11-05', tarjeta_del_dia_con_impuestos: 4321.09 }), dia({ dia: '2026-11-06' })] });
    expect(filasDetenidos(d, '4321.09').map((x) => x.dia)).toEqual(['2026-11-05']);
  });
});

describe('[CB.103.6] el corte cobrado de más (la tienda aplicó su efectivo encima de la tarjeta de la Suite)', () => {
  const corte = (p: Partial<CorteCobradoDeMasDto>): CorteCobradoDeMasDto => ({
    sucursal: '05', corte: '0000101', referencia: 'Caja 1-50', dia_venta: '2026-11-28', importe_con_impuestos: 1000, aplicado_con_impuestos: 1500,
    de_mas_con_impuestos: 500, tarjeta_suite_con_impuestos: 500, folios_suite: ['0000777'],
    cobros_de_la_tienda: [{ documento: 'U-A-5', folio: '0000903', aplicado_con_impuestos: 1000, referencia: 'EFECTIVO' }],
    correccion: { por: 'tienda', motivo: 'la corrección automática está apagada en esta sucursal' }, ...p,
  });
  const con = (c: CorteCobradoDeMasDto[] | null) => datos({ vigia: { vigilados: 1, fuera_de_la_ventana: 0, cobros_dobles: c === null ? null : [], cortes_cobrados_de_mas: c } });
  it('CONTROL: lo más nuevo primero y, el mismo día, el más grande primero', () => {
    const r = cortesDeMas(con([corte({ corte: 'A', dia_venta: '2026-11-27', de_mas_con_impuestos: 900 }), corte({ corte: 'B', de_mas_con_impuestos: 100 }), corte({ corte: 'C', de_mas_con_impuestos: 300 })]));
    expect(r?.map((x) => x.corte)).toEqual(['C', 'B', 'A']);
  });
  it('NEGATIVA: sin bitácora es null (no se sabe), nunca una lista vacía', () => {
    expect(cortesDeMas(con(null))).toBeNull();
    expect(cortesDeMas(datos())).toEqual([]);
  });
  it('lo que aplicó la tienda, en una línea con su documento, folio e importe', () => {
    const txt = cobrosDeLaTiendaEnPalabras(corte({}));
    expect(txt).toMatch(/^U-A-5 0000903 por \$1,000\.00$/);
    expect(cobrosDeLaTiendaEnPalabras(corte({ cobros_de_la_tienda: [] }))).toBe('—');
  });
  it('el número de la pestaña lo cuenta como algo que atender; sin cortes de más no cambia', () => {
    expect(trabajoDeLaPestana(con([corte({}), corte({ corte: '0000102' })]))).toEqual({ dobles: 0, atender: 2 });
    expect(trabajoDeLaPestana(con([]))).toEqual({ dobles: 0, atender: 0 });
  });
  const suite = { por: 'suite' as const, motivo: null };
  it('[CB.103.7] CONTROL: lo que corrige la Suite sola no es trabajo de nadie: fuera de la lista y del número', () => {
    const d = con([corte({ corte: 'A', correccion: suite }), corte({ corte: 'B' }), corte({ corte: 'C', correccion: suite })]);
    expect(cortesDeMasParaLaTienda(d)?.map((x) => x.corte)).toEqual(['B']);
    expect(cortesQueCorrigeLaSuite(d)).toBe(2);
    expect(trabajoDeLaPestana(d)).toEqual({ dobles: 0, atender: 1 });
  });
  it('[CB.103.7] NEGATIVA: sin bitácora sigue siendo null (no se sabe) y la Suite no corrige nada', () => {
    expect(cortesDeMasParaLaTienda(con(null))).toBeNull();
    expect(cortesQueCorrigeLaSuite(con(null))).toBe(0);
  });
  it('[CB.103.7] NEGATIVA: un corte sin el campo (API vieja) se queda con la tienda, nunca se da por corregido', () => {
    const viejo = corte({}) as Partial<CorteCobradoDeMasDto>; delete viejo.correccion;
    const d = con([viejo as CorteCobradoDeMasDto]);
    expect(cortesDeMasParaLaTienda(d)).toHaveLength(1);
    expect(cortesQueCorrigeLaSuite(d)).toBe(0);
  });
});
