/**
 * `[PDV.VAL]` R1a — El código del QR de factura (anexo de la factura por QR, §4b). El valor de la huella sale del vector
 * de prueba de SHA-256 del estándar (FIPS 180-2: «abc»), no del código que se prueba.
 */
import { actoTicketCerrado } from './actos-caja';
import { esTokenFactura, huellaTokenFactura, ligaFactura, nuevoTokenFactura } from './token-factura';

describe('[PDV.VAL] R1a el código del QR de factura', () => {
  it('son 16 bytes al azar en base64url sin relleno: 22 caracteres', () => {
    const t = nuevoTokenFactura();
    expect(t).toHaveLength(22);
    expect(esTokenFactura(t)).toBe(true);
    // 16 bytes de 0xFF → «_____________________w» (base64url, sin «=»).
    expect(nuevoTokenFactura((n) => new Uint8Array(n).fill(0xff))).toBe('_____________________w');
  });

  it('NEGATIVA: no se repite ni sale del folio (mil códigos, mil distintos)', () => {
    expect(new Set(Array.from({ length: 1000 }, () => nuevoTokenFactura())).size).toBe(1000);
  });

  it('NEGATIVA: la forma del código se revisa antes de buscarlo', () => {
    for (const t of ['', 'P-000001', 'a'.repeat(21), 'a'.repeat(23), 'a'.repeat(21) + '+', 'a'.repeat(21) + '=']) expect(esTokenFactura(t), t).toBe(false);
  });

  it('la huella es SHA-256 en hexadecimal (vector del estándar)', async () => {
    expect(await huellaTokenFactura('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('sin página para facturar no hay liga; con ella, <base>/factura/t/<código>', () => {
    const t = nuevoTokenFactura((n) => new Uint8Array(n).fill(0xff));
    expect(ligaFactura(t)).toBeNull();
    expect(ligaFactura(t, 'https://ejemplo.invalid/')).toBe('https://ejemplo.invalid/factura/t/_____________________w');
    expect(ligaFactura('P-000001', 'https://ejemplo.invalid')).toBeNull();
    expect(ligaFactura(null, 'https://ejemplo.invalid')).toBeNull();
  });

  it('al libro viaja sólo la huella, nunca el código en claro', async () => {
    const t = nuevoTokenFactura();
    const h = await huellaTokenFactura(t);
    const a = actoTicketCerrado('C', 't1', 'P-000001', [], 0, [], null, h);
    expect(a.payload['factura_token_sha256']).toBe(h);
    expect(JSON.stringify(a.payload)).not.toContain(t);
    expect(actoTicketCerrado('C', 't1', 'P-000001', [], 0, []).payload).not.toHaveProperty('factura_token_sha256');
  });
});
