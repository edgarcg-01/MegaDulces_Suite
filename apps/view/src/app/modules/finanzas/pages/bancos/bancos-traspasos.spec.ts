import type { TraspasoConEscrituraDto, TraspasosKeplerDto } from '@megadulces/contracts';

import {
  cifrasDeTraspasos, confirmable, estadoEnPalabras, evidenciaCorta, filasDeTraspasos, lineaDeEscritura, mesEnPalabras, paraDecidir,
  respuesta,
} from './bancos-traspasos';

/**
 * `[CB.97]` La lógica de Bancos › Traspasos. Puro.
 * ⭐ CONTROL: un traspaso escrito por la Suite dice su folio y cuenta como «ya en Kepler».
 */
const pierna = (etiqueta: string) => ({ cuenta_id: etiqueta, etiqueta, clave_kepler: etiqueta, renglon_id: `r${etiqueta}`, concepto: `TRASPASO ${etiqueta}`, hora: null });
const t = (clave: string, fecha: string, estado: TraspasoConEscrituraDto['estado'], extra: Partial<TraspasoConEscrituraDto> = {}): TraspasoConEscrituraDto => ({
  clave, fecha, origen: pierna('1604'), destino: pierna('2169'), importe: 1000, dias: 0, evidencia: 2, llave: true,
  evidencias: ['entrada_nombra_cuenta', 'llave_compartida'], fuente: 'descarga', estado, kepler: null, escritura: null, ...extra,
});
const escritura = (estado: NonNullable<TraspasoConEscrituraDto['escritura']>['estado'], folio: string | null = null) => ({
  id: 'x', estado, folio, poliza: null, tabla_poliza: null, nota: null, intentos: 1, escrito_en: null, confirmado_por: null, confirmado_en: null, con_soporte: true,
});
const dto = (traspasos: TraspasoConEscrituraDto[], encendida = true): TraspasosKeplerDto => ({
  desde: '2026-11-01', hasta: '2026-11-30',
  configuracion: { encendida, motivos: encendida ? [] : ['KEPLER_TRASPASO_ESCRITURA no está «encendida»'], barre_desde: '2026-01-01' },
  resumen: { renglones_leidos: 0, piernas: 0, genericas_sin_pareja: 0, traspasos: traspasos.length, en_kepler: 0, falta_en_kepler: 0, importe_falta_en_kepler: 0,
    por_confirmar: 0, kepler_con_otra_cuenta: 0, sueltas: 3, devueltas: 0, solo_en_kepler: 0, atraso_mediano: null, escritos_por_la_suite: 0, por_escribir: 0, rechazados: 0 },
  traspasos, sueltas: [], solo_en_kepler: [], meses_sin_banco: [],
});

describe('Bancos › Traspasos (CB.97)', () => {
  it('CONTROL: escrito por la Suite = folio y «ya en Kepler»', () => {
    const x = t('a', '2026-11-23', 'falta_en_kepler', { escritura: escritura('escrito', '0001329') });
    expect(estadoEnPalabras(x)).toEqual({ texto: 'Escrito por la Suite · 0001329', tono: 'ok' });
    expect(respuesta(dto([x]))).toEqual({ enKepler: 1, total: 1, faltan: 0, importeFaltan: 0 });
  });

  it('la respuesta cuenta lo que falta y su importe; lo de otra cuenta no «falta», se corrige', () => {
    const d = dto([
      t('a', '2026-11-23', 'en_kepler', { kepler: { sucursal: '00', folio: '0001300', fecha: '2026-11-23', capturado: null, dias_de_atraso: null } }),
      t('b', '2026-11-24', 'falta_en_kepler', { importe: 1500.5 }),
      t('c', '2026-11-25', 'por_confirmar', { importe: 200, evidencias: [] }),
      t('d', '2026-11-26', 'kepler_con_otra_cuenta'),
    ]);
    expect(respuesta(d)).toEqual({ enKepler: 1, total: 4, faltan: 2, importeFaltan: 1700.5 });
  });

  it('para decidir: los por confirmar sin bitácora y los de otra cuenta, lo más nuevo primero', () => {
    const d = dto([
      t('a', '2026-05-12', 'por_confirmar', { evidencias: [] }), t('b', '2026-05-13', 'por_confirmar', { evidencias: [] }),
      t('c', '2026-05-14', 'por_confirmar', { evidencias: [], escritura: escritura('confirmado') }),
      t('d', '2026-10-28', 'kepler_con_otra_cuenta'),
    ]);
    const p = paraDecidir(d);
    expect(p.porConfirmar.map((x) => x.clave)).toEqual(['b', 'a']);
    expect(p.otraCuenta.map((x) => x.clave)).toEqual(['d']);
  });

  it('filtros y búsqueda: varias palabras = todas; importe con o sin comas; lo más nuevo primero', () => {
    const d = dto([
      t('a', '2026-11-20', 'falta_en_kepler', { importe: 530000 }),
      t('b', '2026-11-21', 'en_kepler', { importe: 45000, origen: pierna('3660') }),
      t('c', '2026-11-22', 'falta_en_kepler', { importe: 45000, escritura: escritura('escrito', '0001340') }),
    ]);
    expect(filasDeTraspasos(d, 'todos', '').map((x) => x.clave)).toEqual(['c', 'b', 'a']);
    expect(filasDeTraspasos(d, 'escritos', '').map((x) => x.clave)).toEqual(['c']);
    expect(filasDeTraspasos(d, 'en_kepler', '').map((x) => x.clave)).toEqual(['c', 'b']);
    expect(filasDeTraspasos(d, 'por_escribir', '').map((x) => x.clave)).toEqual(['a']);
    expect(filasDeTraspasos(d, 'todos', '$530,000').map((x) => x.clave)).toEqual(['a']);
    expect(filasDeTraspasos(d, 'todos', '3660 45000').map((x) => x.clave)).toEqual(['b']);
    expect(filasDeTraspasos(d, 'todos', '0001340').map((x) => x.clave)).toEqual(['c']);
  });

  it('⛔ confirmable sólo lo que de verdad pide a una persona', () => {
    expect(confirmable(t('a', '2026-05-12', 'por_confirmar', { evidencias: ['marcado_por_tesoreria'] }))).toBe(true);
    expect(confirmable(t('a', '2026-05-12', 'por_confirmar', { evidencias: [], escritura: escritura('confirmado') }))).toBe(false);
    expect(confirmable(t('a', '2026-05-12', 'falta_en_kepler'))).toBe(false);
    expect(confirmable(t('a', '2026-05-12', 'kepler_con_otra_cuenta'))).toBe(false);
  });

  it('la línea de escritura dice lo que sabe el servidor: encendida, o qué falta', () => {
    expect(lineaDeEscritura(dto([], true))).toMatch(/escribe sola/);
    expect(lineaDeEscritura(dto([], false))).toMatch(/apagada.*KEPLER_TRASPASO_ESCRITURA/);
  });

  it('por escribir avisa sólo si la escritura está apagada', () => {
    const x = [t('b', '2026-11-24', 'falta_en_kepler')];
    expect(cifrasDeTraspasos(dto(x, false)).find((c) => c.drill === 'por_escribir')).toMatchObject({ value: 1, tone: 'warn' });
    expect(cifrasDeTraspasos(dto(x, true)).find((c) => c.drill === 'por_escribir')).toMatchObject({ value: 1, tone: 'default' });
  });

  it('la evidencia en palabras, y el mes por nombre', () => {
    expect(evidenciaCorta(t('a', '2026-11-20', 'falta_en_kepler'))).toBe('la entrada nombra la cuenta de origen · las dos traen la misma clave de rastreo o referencia');
    expect(evidenciaCorta(t('a', '2026-11-20', 'por_confirmar', { evidencias: [] }))).toBe('sólo coinciden importe y día');
    expect(mesEnPalabras('2026-05')).toBe('mayo 2026');
  });
});
