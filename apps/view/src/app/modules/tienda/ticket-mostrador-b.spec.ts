/**
 * `[PDV.TKT]` La opción B del ticket (Edgar, 2026-12-18). Lo esperado es el ticket que Edgar vio impreso en la Star ese día,
 * hecho a mano:
 *   · 4 PZA PALOMITA a 58.49 (escalón desde 3; lista 59.41) = 233.96
 *   · 2 PAQ CACAHUATE a 75.16, IEPS 8 % = 150.32; IEPS 150.32 × 8 ÷ 108 = 11.13
 *   total 384.28 · sin impuestos 373.15 · efectivo 500.00 · cambio 115.72 · ahorro 3.68 · 6 artículos
 */
import type { LineaCaja } from './caja-motor';
import { anchoChico, aPc850, bloquesTicketMostrador, escPosDeBloques, impuestoDe, type Bloque, type DatosTicketMostrador } from './ticket-mostrador';

const ln = (o: Partial<LineaCaja>): LineaCaja => ({
  codigo: '00038', nombre: 'PALOMITA JUMBO QUESO 800GR FROCKITAS', unidad: 'PZA', lista: 59.41, escalera: [], ivaPct: 0, iepsPct: 0,
  granel: false, cantidad: 1, quitado: null, presentaciones: [], ...o,
});

const datos = (o: Partial<DatosTicketMostrador> = {}): DatosTicketMostrador => ({
  folio: 'P-000001', fecha: '2026-12-18', sucursal: '06', sucursalNombre: 'Yurécuaro', cajero: 'SUPEROOT',
  cliente: { id: 'alta-1', clave: '25019', nombre: 'ABARROTES DE PRUEBA', rfc: 'XAXX010101000' },
  lineas: [
    ln({ cantidad: 4, escalera: [{ desde: 3, precio: 58.49 }] }),
    ln({ codigo: '83522', nombre: 'CACAHUATE 1KG / KURUMAYA', unidad: 'PAQ', lista: 75.16, cantidad: 2, iepsPct: 8 }),
    ln({ codigo: '00999', nombre: 'QUITADO', lista: 50, quitado: { motivo: 'Se escaneó de más', quien: 'SUP' } }),
  ],
  pagos: [{ forma: 'Efectivo', recibido: 500, referencia: null, cambio: 115.72 }],
  caja: 'Caja 1', ahora: new Date('2026-12-18T15:37:00Z'), marca: 'TICKET DE PRÁCTICA',
  pie: 'Práctica: no es comprobante ni venta en Kepler.', fiscal: null, urlFactura: null, ...o,
});

const textos = (bs: Bloque[]) => bs.filter((b): b is Extract<Bloque, { t: 'texto' }> => b.t === 'texto');
const de = (bs: Bloque[], estilo: string) => textos(bs).filter((b) => b.estilo === estilo).map((b) => b.texto);

describe('[PDV.TKT] la opción B del ticket de mostrador', () => {
  it('cada renglón cabe en su letra: 42 en la A, 56 en la chica, 21 en la marca', () => {
    expect(anchoChico(42)).toBe(56);
    const bs = bloquesTicketMostrador(datos({ lineas: [ln({ nombre: 'P'.repeat(120), cantidad: 4, escalera: [{ desde: 3, precio: 58.49 }] })] }));
    for (const b of textos(bs)) {
      const max = b.estilo === 'chico' ? 56 : b.estilo === 'marca' ? 21 : 42;
      expect(b.texto.length, b.texto).toBeLessThanOrEqual(max);
    }
  });

  it('las partidas y los totales son los del ticket que vio Edgar, sin el renglón quitado', () => {
    const bs = bloquesTicketMostrador(datos());
    const normal = de(bs, 'normal');
    // En columnas (Edgar): código y descripción; cantidad, P.U., impuesto con su tasa e importe.
    expect(de(bs, 'negrita')).toContain('CÓD.  DESCRIPCIÓN');
    expect(de(bs, 'negrita')).toContain('  CANT         P.U.  IMPUESTO      IMPORTE');
    expect(normal).toContain('00038 PALOMITA JUMBO QUESO 800GR FROCKITAS');
    expect(normal).toContain('  4 PZA     x 58.49  IVA 0%        $233.96');
    expect(normal).toContain('83522 CACAHUATE 1KG / KURUMAYA');
    expect(normal).toContain('  2 PAQ     x 75.16  IEPS 8%       $150.32');
    expect(de(bs, 'chico')).toContain('    Mayoreo desde 3: antes $59.41 c/u');
    expect(normal).toContain('6 artículos');
    expect(normal).toContain('Subtotal sin impuestos             $373.15');
    expect(normal).toContain('IEPS 8% incluido                    $11.13');
    expect(normal.some((r) => r.startsWith('IVA'))).toBe(false);
    expect(normal).toContain('Efectivo                           $500.00');
    expect(de(bs, 'grande')).toEqual(['TOTAL                              $384.28', 'Cambio                             $115.72']);
    expect(textos(bs).some((b) => b.texto.includes('QUITADO'))).toBe(false);
  });

  it('el folio va en código de barras; sin página para facturar NO hay QR y la factura se pide en caja', () => {
    const bs = bloquesTicketMostrador(datos());
    expect(bs).toContainEqual({ t: 'barras', dato: 'P-000001' });
    expect(bs.some((b) => b.t === 'qr')).toBe(false);
    expect(de(bs, 'chico')).toContain('Pídela en caja con el folio P-000001.');
  });

  it('con página para facturar, el QR va justo antes de «¿Necesitas factura?»', () => {
    const bs = bloquesTicketMostrador(datos({ urlFactura: 'https://ejemplo.invalid/f?t=abc' }));
    const i = bs.findIndex((b) => b.t === 'qr');
    expect(i).toBeGreaterThan(0);
    expect(bs[i + 1]).toMatchObject({ t: 'texto', texto: '¿Necesitas factura?' });
  });

  it('sin datos fiscales dice qué falta, no lo inventa', () => {
    const chico = de(bloquesTicketMostrador(datos()), 'chico');
    expect(chico).toContain('[RAZÓN SOCIAL DEL EMISOR]');
    expect(chico).toContain('RFC [RFC] - Régimen [RÉGIMEN]');
    expect(chico).toContain('Sucursal Yurécuaro - [DOMICILIO, CP]');
  });
});

describe('[PDV.TKT] cada producto dice sus impuestos', () => {
  it('IVA, IEPS o los dos, con su tasa', () => {
    expect(impuestoDe({ ivaPct: 16, iepsPct: 0 })).toBe('IVA 16%');
    expect(impuestoDe({ ivaPct: 0, iepsPct: 8 })).toBe('IEPS 8%');
    expect(impuestoDe({ ivaPct: 16, iepsPct: 8 })).toBe('IVA16 IEPS8');
    expect(impuestoDe({ ivaPct: 0, iepsPct: 0 })).toBe('IVA 0%');
  });
  it('en los totales, IVA e IEPS por separado, cada uno con su tasa', () => {
    const bs = bloquesTicketMostrador(datos({ lineas: [ln({ nombre: 'CHICLE', lista: 11.6, ivaPct: 16 }), ln({ nombre: 'CHOCOLATE', lista: 10.8, iepsPct: 8 })] }));
    const n = de(bs, 'normal');
    expect(n).toContain('IVA 16% incluido                     $1.60');
    expect(n).toContain('IEPS 8% incluido                     $0.80');
  });
});

describe('[PDV.TKT] la opción B en las órdenes de la impresora', () => {
  const tiene = (bytes: Uint8Array, seq: number[]) => {
    for (let i = 0; i + seq.length <= bytes.length; i++) if (seq.every((v, k) => bytes[i + k] === v)) return true;
    return false;
  };
  const bytes = escPosDeBloques(bloquesTicketMostrador(datos()));

  it('usa la tabla PC850 y los acentos salen con ella', () => {
    expect([...bytes.slice(0, 9)]).toEqual([0x1b, 0x61, 0, 0x1d, 0x21, 0, 0x1b, 0x74, 2]);
    expect(aPc850('Régimen PRÁCTICA')).toEqual([0x52, 0x82, 0x67, 0x69, 0x6d, 0x65, 0x6e, 0x20, 0x50, 0x52, 0xb5, 0x43, 0x54, 0x49, 0x43, 0x41]);
    expect(tiene(bytes, aPc850('Régimen'))).toBe(true);
  });

  it('el folio en CODE128 con su texto, y sin la orden del QR', () => {
    expect(tiene(bytes, [0x1d, 0x6b, 73, 10, ...aPc850('{BP-000001')])).toBe(true);
    expect(tiene(bytes, [0x1d, 0x28, 0x6b])).toBe(false);
  });

  it('el doble alto lleva aire arriba y abajo (los totales ya no quedan pegados)', () => {
    expect(tiene(bytes, [0x1b, 0x4a, 14, 0x1b, 0x45, 1, 0x1d, 0x21, 0x01, ...aPc850('TOTAL')])).toBe(true);
    expect(tiene(bytes, [0x1d, 0x21, 0, 0x1b, 0x45, 0, 0x1b, 0x4a, 10])).toBe(true);
  });

  it('termina con el avance y el corte que se midieron', () => {
    expect([...bytes.slice(-3)]).toEqual([0x1d, 0x56, 0x01]);
  });
});
