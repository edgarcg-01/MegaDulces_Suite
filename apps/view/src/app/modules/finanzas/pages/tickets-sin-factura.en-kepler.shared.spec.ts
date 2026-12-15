import type { DiaSinFacturaDto, DiaTicketsSinFacturaDto, EnKeplerUd1201 } from '@megadulces/contracts';
import { EN_KEPLER, avanceDeLaConversion, avanceDelDia, etiquetaDeConversion, renglonDia, respuestaDelDia, resumenTickets } from './tickets-sin-factura.shared';

/**
 * `[CSU.47]` C3 — **La pestaña dice lo que Kepler dio de baja** (anexo TF §8j). El caso real: la 01 del 11-dic, con 366
 * escritas de las que Contabilidad dio de baja 60 (la global de la noche ya cubría esos tickets) y 180 que no se escribieron.
 */
const DIA_11: DiaSinFacturaDto = {
  fecha: '2026-12-11', por_clase: {}, conversion: { escrito: 366, rechazado: 180 }, en_kepler: { viva: 306, de_baja: 60 },
};

describe('[CSU.47] la tira y el día', () => {
  it('«Escritas por la Suite» ya no cuenta las 60 que Kepler dio de baja, y las dice aparte', () => {
    expect(resumenTickets({ por_clase: {}, dias: [DIA_11] })).toMatchObject({ escritas: 306, deBaja: 60, ligaRota: 0, noSeEscribieron: 180 });
  });
  it('el renglón del día lo dice igual', () => {
    expect(renglonDia(DIA_11).conversion).toBe('306 escritas · 60 dadas de baja en Kepler · 180 no se escribieron');
  });
  it('el folio de otro ticket tampoco cuenta y pide revisarse; la que no tiene dato de Kepler sí cuenta', () => {
    const d: DiaSinFacturaDto = { fecha: '2026-12-11', por_clase: {}, conversion: { escrito: 3 }, en_kepler: { viva: 1, sin_ver: 1, liga_rota: 1 } };
    expect(resumenTickets({ por_clase: {}, dias: [d] })).toMatchObject({ escritas: 2, deBaja: 0, ligaRota: 1 });
    expect(renglonDia(d).conversion).toBe('2 escritas · 1 por revisar en Kepler');
  });
  it('un día sin dato de Kepler cuenta como antes', () => {
    const d: DiaSinFacturaDto = { fecha: '2026-12-11', por_clase: {}, conversion: { escrito: 4 } };
    expect(resumenTickets({ por_clase: {}, dias: [d] })).toMatchObject({ escritas: 4, deBaja: 0 });
    expect(renglonDia(d).conversion).toBe('4 escritas');
  });
});

describe('[CSU.47] la etiqueta de una conversión', () => {
  it('escrita: la de Kepler; la dada de baja no se pinta de verde', () => {
    expect(etiquetaDeConversion({ estado: 'escrito', en_kepler: 'de_baja' })).toEqual({ label: 'Dada de baja en Kepler', sev: 'secondary', nota: null });
    expect(etiquetaDeConversion({ estado: 'escrito', en_kepler: 'viva' })).toEqual({ label: 'Escrita', sev: 'success', nota: null });
    expect(etiquetaDeConversion({ estado: 'escrito', en_kepler: 'sin_ver' }).nota).toBe('Sin dato de Kepler');
    expect(etiquetaDeConversion({ estado: 'escrito', en_kepler: 'liga_rota' }).sev).toBe('danger');
  });
  it('sin dato de Kepler, o sin escribir: la de la bitácora', () => {
    expect(etiquetaDeConversion({ estado: 'escrito' })).toEqual({ label: 'Escrita', sev: 'success', nota: null });
    expect(etiquetaDeConversion({ estado: 'rechazado' })).toEqual({ label: 'No se escribió', sev: 'danger', nota: null });
  });
  it('ninguna etiqueta de Kepler usa palabras de sistema', () => {
    for (const e of Object.values(EN_KEPLER)) expect(`${e.label} ${e.nota ?? ''}`).not.toMatch(/ODS|réplica|kdm1|c43|todavía/i);
  });
});

/** El día como lo manda `dia()`: sólo lo que leen el avance y la respuesta. */
const CONF = { encendida: true, motivos: [], tope_dia: null, escritas_hoy: 0, sucursales_v1: ['01'] };
const conv = (estado: string, en_kepler?: EnKeplerUd1201) => ({ estado, folio: estado === 'escrito' ? '0004139' : null, ...(en_kepler ? { en_kepler } : {}) });
const veces = <T>(n: number, f: () => T): T[] => Array.from({ length: n }, f);
const diaDe = (x: { tickets?: unknown[]; ya?: unknown[]; encolar?: number }) => ({
  sucursal: '01', nombre: 'Padre Hidalgo', mes_contable: '2026-12', configuracion: CONF, configuracion_con_nombre: null,
  por_encolar: { tickets: x.encolar ?? 0, importe: 0 }, tickets: x.tickets ?? [], ya_convertidos: x.ya ?? [],
}) as unknown as DiaTicketsSinFacturaDto;

describe('[CSU.47] el avance y la respuesta del día', () => {
  it('el avance del 11-dic de Padre Hidalgo: 306 escritas, 60 dadas de baja y 180 que no se escribieron', () => {
    const d = diaDe({
      tickets: veces(180, () => ({ clase: 'convertible', conversion: conv('rechazado') })),
      ya: [...veces(306, () => ({ conversion: conv('escrito', 'viva') })), ...veces(60, () => ({ conversion: conv('escrito', 'de_baja') }))],
    });
    expect(avanceDelDia(d)).toBe('En la conversión: 306 escritas · 60 dadas de baja en Kepler · 180 no se escribieron.');
  });
  it('la de otro ticket se dice aparte, y la que no tiene dato de Kepler cuenta como escrita', () => {
    const d = diaDe({ ya: [{ conversion: conv('escrito', 'liga_rota') }, { conversion: conv('escrito', 'sin_ver') }] });
    expect(avanceDelDia(d)).toBe('En la conversión: 1 escrita · 1 por revisar en Kepler.');
  });
  it('sin lo que dijo Kepler, el avance cuenta como antes', () => {
    expect(avanceDeLaConversion(['escrito', 'escrito'], CONF)).toBe('En la conversión: 2 escritas.');
  });
  it('el ticket cuya factura se dio de baja no «ya está en la conversión»: se dice qué le pasó', () => {
    const d = diaDe({ tickets: [{ clase: 'convertible', conversion: conv('escrito', 'de_baja') }] });
    expect(respuestaDelDia(d)).toBe('Nada por convertir: 1 ticket tiene su factura dada de baja en Kepler y se revisa con Contabilidad.');
  });
  it('junto a uno en la conversión y uno con el folio de otro ticket', () => {
    const d = diaDe({ tickets: [
      { clase: 'convertible', conversion: conv('pendiente') },
      { clase: 'convertible', conversion: conv('escrito', 'liga_rota') },
    ] });
    expect(respuestaDelDia(d)).toBe('Nada por convertir: 1 ticket ya está en la conversión; 1 ticket tiene en Kepler el folio de otro ticket y se revisa en Kepler.');
  });
});
