import { describe, it, expect } from 'vitest';
import type { FilaRevision, ListaRevision } from '@megadulces/contracts';
import {
  agendarRevision, categoriaEnPalabras, categoriasDeEntrada, filtrarRevision, pisoEnPalabras, ventanaEnPalabras, historiaEnPalabras, mesEnPalabras, periodicidadEnPalabras, pesoEnPalabras, plazoEnPalabras,
  proveedorEnPalabras, respuestaRevision, saldoDeCartera, situacionAparte, ultimaEnPalabras,
} from './revision-proveedores';

/** `[PQ.3.9]` Revisión · C3 — lo que la pantalla dice, sin Angular. La periodicidad y la situación las calcula la API. */
const NBSP = ' ';

const fila = (o: Partial<FilaRevision> = {}): FilaRevision => ({
  supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba', compra_pct: 12.34, periodo: 'quarter', origen: 'peso', nota: null,
  situacion: 'por_programar', reunion: null, ultima_hecha: null, proxima: null, acuerdos_abiertos: 0, ...o,
});

const lista = (proveedores: FilaRevision[], o: Partial<ListaRevision> = {}): ListaRevision => ({
  hoy: '2026-11-29',
  periodos: {
    quarter: { periodo: 'quarter', desde: '2026-10-01', hasta: '2026-12-31', etiqueta: 'oct–dic 2026', dias_restantes: 32 },
    semester: { periodo: 'semester', desde: '2026-07-01', hasta: '2026-12-31', etiqueta: 'jul–dic 2026', dias_restantes: 32 },
    year: { periodo: 'year', desde: '2026-01-01', hasta: '2026-12-31', etiqueta: '2026', dias_restantes: 32 },
  },
  peso: { measured: true, note: null, umbral_pct: 80 },
  conteos: {
    por_programar: proveedores.filter((p) => p.situacion === 'por_programar').length,
    sin_minuta: proveedores.filter((p) => p.situacion === 'sin_minuta').length,
    agendada: proveedores.filter((p) => p.situacion === 'agendada').length,
    hecha: proveedores.filter((p) => p.situacion === 'hecha').length,
    a_pedido: proveedores.filter((p) => p.periodo === 'on_request').length,
    no_medido: proveedores.filter((p) => p.periodo === null).length,
  },
  proveedores,
  ...o,
});

describe('[PQ.3.9] Revisión · en palabras', () => {
  it('el proveedor por nombre o por clave', () => {
    expect(proveedorEnPalabras(fila())).toBe('Dulcería de Prueba');
    expect(proveedorEnPalabras(fila({ supplier_name: '  ' }))).toBe('Clave PRV01');
  });

  it('el peso: con un decimal y espacio que no se parte; sin compra; no medido', () => {
    expect(pesoEnPalabras(fila())).toBe(`12.3${NBSP}%`);
    expect(pesoEnPalabras(fila({ compra_pct: 0.04 }))).toBe(`Menos de 0.1${NBSP}%`);
    expect(pesoEnPalabras(fila({ compra_pct: 0 }))).toBe('Sin compra en 12 meses');
    expect(pesoEnPalabras(fila({ compra_pct: null }))).toBe('Peso no medido');
  });

  it('la periodicidad dice de dónde sale', () => {
    expect(periodicidadEnPalabras(fila())).toBe('Trimestral · por su peso');
    expect(periodicidadEnPalabras(fila({ periodo: 'semester', origen: 'fijada' }))).toBe('Semestral · la fijó la gerencia');
    expect(periodicidadEnPalabras(fila({ periodo: 'on_request', origen: 'peso' }))).toBe('A pedido · por su peso');
    expect(periodicidadEnPalabras(fila({ periodo: null, origen: 'no_medido' }))).toBe('Sin saber: no se midió la compra');
  });

  it('la última revisión: el día de México, o «Nunca»', () => {
    expect(ultimaEnPalabras(fila())).toBe('Nunca');
    expect(ultimaEnPalabras(fila({ ultima_hecha: '2026-11-10T16:00:00Z' }))).toMatch(/^Última: mar 10 nov/);
    // 02:00Z del 1-dic es el 30-nov en México.
    expect(ultimaEnPalabras(fila({ ultima_hecha: '2026-12-01T02:00:00Z' }))).toMatch(/30 nov/);
  });

  it('lo que va junto a la situación, sin repetirla', () => {
    const r = (situacion: 'agendada' | 'por_confirmar' | 'realizada') => ({ id: 'r1', starts_at: '2026-12-04T16:00:00Z', situacion });
    expect(situacionAparte(fila())).toBeNull();
    expect(situacionAparte(fila({ situacion: 'agendada', reunion: r('agendada') }))).toMatch(/^el vie 4 dic/);
    expect(situacionAparte(fila({ situacion: 'agendada', reunion: r('por_confirmar') }))).toMatch(/^por confirmar, el vie 4 dic/);
    expect(situacionAparte(fila({ situacion: 'hecha', reunion: r('realizada') }))).toMatch(/^el vie 4 dic/);
    expect(situacionAparte(fila({ situacion: 'sin_minuta' }))).toBe('falta su minuta en Citas');
    expect(situacionAparte(fila({ periodo: 'on_request', situacion: null, proxima: r('agendada') }))).toMatch(/^Agendada el vie 4 dic/);
  });

  it('la respuesta: cuántas faltan del periodo y cuándo cierra', () => {
    const xs = [fila(), fila({ supplier_code: 'B', situacion: 'por_programar' }), fila({ supplier_code: 'C', situacion: 'agendada' }),
      fila({ supplier_code: 'D', situacion: 'hecha' }), fila({ supplier_code: 'E', periodo: 'on_request', situacion: null })];
    expect(respuestaRevision(lista(xs))).toBe('Faltan 2 de 4 revisiones de negocio del periodo: el trimestre oct–dic 2026 cierra en 32 días. 1 agendada · 1 hecha.');
    const ya = [fila({ situacion: 'hecha' }), fila({ supplier_code: 'B', situacion: 'sin_minuta' })];
    expect(respuestaRevision(lista(ya))).toBe('Las 2 revisiones de negocio del periodo ya están hechas o agendadas: el trimestre oct–dic 2026 cierra en 32 días. 1 pasó sin minuta · 0 agendadas · 1 hecha.');
    // El número manda el verbo: «Falta 1», «La revisión … ya está», «2 pasaron».
    const una = [fila(), fila({ supplier_code: 'B', situacion: 'hecha' })];
    expect(respuestaRevision(lista(una))).toMatch(/^Falta 1 de 2 revisiones de negocio del periodo:/);
    expect(respuestaRevision(lista([fila({ situacion: 'hecha' })]))).toMatch(/^La revisión de negocio del periodo ya está hecha o agendada:/);
    const dosSin = [fila({ situacion: 'sin_minuta' }), fila({ supplier_code: 'B', situacion: 'sin_minuta' })];
    expect(respuestaRevision(lista(dosSin))).toMatch(/ 2 pasaron sin minuta · 0 agendadas · 0 hechas\.$/);
    expect(respuestaRevision(lista([]))).toBe('Ningún proveedor tiene revisión periódica.');
    expect(respuestaRevision(lista([], { peso: { measured: false, note: 'x', umbral_pct: 80 } }))).toMatch(/No se pudo medir la compra/);
  });

  it('filtrar: por vista, por la cifra elegida y por el buscador (sin acentos), sin reordenar', () => {
    const xs = [fila({ supplier_code: 'A', supplier_name: 'Dulcería Ácida' }), fila({ supplier_code: 'B', supplier_name: 'Botanas', situacion: 'hecha' }),
      fila({ supplier_code: 'C', supplier_name: 'Chicles', periodo: 'on_request', situacion: null }),
      fila({ supplier_code: 'D', supplier_name: 'Dulces', periodo: null, origen: 'no_medido', situacion: null })];
    const l = lista(xs);
    expect(filtrarRevision(l, { vista: 'periodicas', situacion: null, q: '' }).map((x) => x.supplier_code)).toEqual(['A', 'B']);
    expect(filtrarRevision(l, { vista: 'periodicas', situacion: 'hecha', q: '' }).map((x) => x.supplier_code)).toEqual(['B']);
    expect(filtrarRevision(l, { vista: 'a_pedido', situacion: null, q: '' }).map((x) => x.supplier_code)).toEqual(['C']);
    expect(filtrarRevision(l, { vista: 'no_medido', situacion: null, q: '' }).map((x) => x.supplier_code)).toEqual(['D']);
    expect(filtrarRevision(l, { vista: 'periodicas', situacion: null, q: 'acida' }).map((x) => x.supplier_code)).toEqual(['A']);
  });

  it('el enlace a Citas lleva clave, nombre y el tipo «revisión de negocio»', () => {
    expect(agendarRevision(fila())).toEqual({ agendar: 'PRV01', nombre: 'Dulcería de Prueba', tipo: 'business_review' });
  });

  it('el saldo dice de quién es: negativo es a favor de Mega Dulces', () => {
    expect(saldoDeCartera(1400.5)).toEqual({ etiqueta: 'Saldo por pagar', monto: '$1,400.50' });
    expect(saldoDeCartera(-12345.67)).toEqual({ etiqueta: 'Saldo a favor de Mega Dulces', monto: '$12,345.67' });
    expect(saldoDeCartera(0)).toEqual({ etiqueta: 'Saldo por pagar', monto: '$0.00' });
  });

  it('meses, historia y plazo en palabras', () => {
    expect(mesEnPalabras('2026-11')).toBe('nov 2026');
    expect(historiaEnPalabras([{ sucursal: '02', desde: '2025-10' }, { sucursal: '08', desde: '2026-09' }])).toBe('02 desde oct 2025 · 08 desde sep 2026');
    expect(plazoEnPalabras({ measured: true, plazo_dias: 30, base_plazo: 'factura', estado: 'confirmado' })).toBe('30 días desde la factura');
    expect(plazoEnPalabras({ measured: true, plazo_dias: 0, base_plazo: null, estado: 'sin_confirmar' })).toBe('De contado (sin confirmar)');
    expect(plazoEnPalabras({ measured: true, plazo_dias: null, base_plazo: null, estado: 'sin_plazo' })).toBe('Sin plazo capturado.');
    expect(plazoEnPalabras({ measured: true, plazo_dias: null, base_plazo: null, estado: 'interno' })).toMatch(/interno/);
    expect(plazoEnPalabras({ measured: true, plazo_dias: null, base_plazo: null, estado: 'sin_ficha' })).toMatch(/no tiene ficha viva/);
  });
});

describe('[PQ.3.30] Revisión · el lado venta en palabras', () => {
  const ventana = { tipo: 'en_curso' as const, desde: '2026-10-01', hasta: '2026-11-29', etiqueta: 'oct–dic 2026, a la fecha', kepler_desde: '2026-09-30',
    motivo: 'El trimestre jul–sep 2026 no está completo en Kepler: la última sucursal empezó a vender ahí el 30 sep 2026.' };

  it('el periodo: cuál, sus días, por qué no es el cerrado y hasta cuándo hay venta', () => {
    expect(ventanaEnPalabras({ ventana, al: '2026-11-28' })).toBe('Oct–dic 2026, a la fecha: del 1 oct 2026 al 29 nov 2026. '
      + 'El trimestre jul–sep 2026 no está completo en Kepler: la última sucursal empezó a vender ahí el 30 sep 2026. Con venta hasta el 28 nov 2026.');
    expect(ventanaEnPalabras({ ventana: { ...ventana, tipo: 'cerrado', etiqueta: 'oct–dic 2026', desde: '2026-10-01', hasta: '2026-12-31', motivo: null }, al: null }))
      .toBe('Oct–dic 2026: del 1 oct 2026 al 31 dic 2026. Su línea no vendió en el periodo.');
  });

  it('la categoría de Kepler: el par, o lo que haya, o que no tiene', () => {
    expect(categoriaEnPalabras({ tipo: 'DULCES', grupo: 'GOMITAS' })).toBe('DULCES › GOMITAS');
    expect(categoriaEnPalabras({ tipo: 'DULCES', grupo: null })).toBe('DULCES');
    expect(categoriaEnPalabras({ tipo: null, grupo: null })).toBe('Sin categoría en Kepler');
  });

  it('de entrada, las categorías que juntan el 80 %, al menos 3 (si hay)', () => {
    const v = (...xs: number[]) => xs.map((venta) => ({ venta }));
    expect(categoriasDeEntrada(v(50, 25, 15, 7, 3))).toBe(3);
    expect(categoriasDeEntrada(v(30, 20, 15, 15, 10, 5, 5))).toBe(4); // 30+20+15+15 = 80 %: el 80 % exacto ya junta
    expect(categoriasDeEntrada(v(95, 3, 1, 1))).toBe(3);
    expect(categoriasDeEntrada(v(100))).toBe(1);
    expect(categoriasDeEntrada([])).toBe(0);
  });

  it('dónde se vende: la sucursal por nombre; las rutas con cuántas son', () => {
    expect(pisoEnPalabras({ nombre: 'Padre Hidalgo', rutas: null })).toBe('Padre Hidalgo');
    expect(pisoEnPalabras({ nombre: 'Rutas de reparto', rutas: 6 })).toBe('Rutas de reparto (6)');
  });
});
