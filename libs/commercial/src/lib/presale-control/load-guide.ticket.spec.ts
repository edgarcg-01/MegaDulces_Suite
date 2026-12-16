/** `[MCP.61]` La guía en el rollo de 80 mm dice lo mismo que la carta: mismos datos, importes, texto que se firma y firmas. */
import { htmlGuiaCarga, htmlGuiaTicket, type LoadGuideSnapshot } from './load-guide.pdf';
import { papelDe } from './load-guide.service';

const snap: LoadGuideSnapshot = {
  version: 1, empresa: 'Mega Dulces', folio: 'GDC-2026-90001', sucursal: '01', sucursal_nombre: 'Sucursal Prueba', ruta: 'RUTA PRUEBA',
  repartidor: 'Vendedor Prueba', fecha: '2026-12-15', impresa_en: '2026-12-15T20:00:00.000Z', impresa_por: 'Cajera Prueba', total: 2530.15,
  pedidos: [
    { code: 'PD-2026-90038', cliente: 'ABARROTES <b>PRUEBA</b>', cliente_code: '4', entrega: '2026-12-14', folio_digital: '01UD1003-0002097', document_total: 1564.75, total: 1700.12 },
    { code: 'PD-2026-90039', cliente: null, cliente_code: null, entrega: '2026-12-15', folio_digital: null, document_total: null, total: 965.4 },
  ],
};
const plano = (h: string): string => h.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('[MCP.61] guía de carga en ticket', () => {
  it('⭐ trae todo lo que trae la carta, también lo que se firma', () => {
    const t = plano(htmlGuiaTicket(snap, { reimpresion: false, sello: 'S' })), c = plano(htmlGuiaCarga(snap, { reimpresion: false }));
    for (const x of ['GDC-2026-90001', 'RUTA PRUEBA', 'Vendedor Prueba', 'Cajera Prueba', '15/12/2026', 'PD-2026-90038', '01UD1003-0002097', '$1,564.75', '14/12/2026',
      'PD-2026-90039', 'se elige al entregar', '$965.40', 'Total a liquidar', '$2,530.15', 'me comprometo a entregar al cajero el importe cobrado', 'sale en otra guía',
      'Nombre y firma de quien recibe la carga', 'Nombre y firma de quien entrega (caja)']) {
      expect(c).toContain(x);
      expect(t).toContain(x);
    }
    expect(t).not.toContain('$1,700.12');
  });
  it('mide 72 mm útiles, va en negro y escapa lo que viene de la base', () => {
    const h = htmlGuiaTicket(snap, { reimpresion: false, sello: 'S' });
    expect(h).toContain('width:72mm');
    expect(h.match(/#[0-9a-f]{3,6}/gi)?.every((x) => ['#fff', '#000'].includes(x))).toBe(true);
    expect(h).not.toContain('<b>PRUEBA</b>');
  });
  it('NEGATIVO: la primera no dice REIMPRESIÓN; la copia sí', () => {
    expect(htmlGuiaTicket(snap, { reimpresion: false, sello: 'S' })).not.toContain('REIMPRESIÓN');
    expect(htmlGuiaTicket(snap, { reimpresion: true, sello: 'S' })).toContain('REIMPRESIÓN');
  });
  it('el papel: sin pedirlo, carta; un valor desconocido se rechaza', () => {
    expect([undefined, '', 'letter', 'ticket'].map(papelDe)).toEqual(['carta', 'carta', 'carta', 'ticket']);
    expect(() => papelDe('a4')).toThrow(/paper/);
  });
});
