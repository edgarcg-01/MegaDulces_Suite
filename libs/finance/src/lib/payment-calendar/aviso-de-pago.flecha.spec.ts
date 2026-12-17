import type { AvisoDePago } from '@megadulces/contracts/finance/aviso-de-pago';
import { htmlDelAviso } from './aviso-de-pago.html';

/**
 * La flecha de cada nota aplicada (U+21B3) sale como un cuadro vacío en el PDF: la fuente del servidor no la tiene.
 * Visto en el estado de cuenta de clientes en prod (2026-12-17), que usa el mismo renderizador y la misma fuente;
 * aquí se dibuja con CSS y el carácter queda en el texto.
 */
const AVISO = {
  pago_id: 'p1', emisor: null, proveedor: { codigo: null, nombre: 'PROVEEDOR', rfc: null }, fecha_pago: '2026-12-17',
  importe: 900, rastreo: null, origen: null, destino: null, comprobante_id: null, contacto: null, avisos: [], faltantes: [],
  se_puede: true, motivo: null,
  facturas: [{ referencia: 'F-1', documento: 'X-A-20 0000683', uuid: null, metodo: 'PUE', fecha: '2026-12-01', total: 1000,
    pagado: 900, descuento: 50, notas: [{ nombre: 'Nota de crédito', documento: 'X-D-55 0000131', referencia: null, fecha: '2026-12-02', importe: 50 }] }],
} as unknown as AvisoDePago;

describe('aviso de pago: la flecha de la nota se dibuja, no depende de la fuente', () => {
  it('cada renglón aplicado lleva la flecha dibujada', () => {
    const h = htmlDelAviso(AVISO).replace(/<style>[\s\S]*?<\/style>/, '');
    expect(h.match(/<span class="fl">↳<\/span> /g)).toHaveLength(2);
    expect(h).not.toMatch(/<td[^>]*>↳/);
  });
  it('el estilo esconde el carácter y dibuja la esquina', () => {
    expect(htmlDelAviso(AVISO)).toMatch(/\.fl\{[^}]*border-left[^}]*font-size:0/);
  });
});
