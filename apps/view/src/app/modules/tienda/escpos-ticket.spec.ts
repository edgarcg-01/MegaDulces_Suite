import { describe, expect, it } from 'vitest';
import { AVANCE_ANTES_DEL_CORTE, CORTE, aPc437, sinEscapeHtml, ticketEscPos } from './escpos-ticket';

/** `[PDV.AGT]` R1 — el ticket ESC/POS. Los bytes esperados salen de la tabla PC437 de la hoja de la impresora, no del código. */
describe('escpos-ticket', () => {
  it('pasa el español a PC437 (á=A0, é=82, í=A1, ó=A2, ú=A3, ñ=A4, Ñ=A5, ¿=A8, ¡=AD) y deja el ASCII tal cual', () => {
    expect(Array.from(aPc437('áéíóúñÑ¿¡'))).toEqual([0xa0, 0x82, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0xa8, 0xad]);
    expect(Array.from(aPc437('TOTAL 1,250.00\n'))).toEqual(Array.from(new TextEncoder().encode('TOTAL 1,250.00\n')));
  });

  it('lo acentuado que no está en la tabla sale sin acento, el «…» como «...» y lo desconocido como «?», nunca basura', () => {
    expect(new TextDecoder().decode(aPc437('ÁÍÓÚ'))).toBe('AIOU');
    expect(new TextDecoder().decode(aPc437('PALOMITA…'))).toBe('PALOMITA...');
    expect(new TextDecoder().decode(aPc437('€✓'))).toBe('??');
    for (const b of aPc437('Ñandú ÁÉ €… ¢°')) expect(b === 0x0a || b >= 0x20).toBe(true);
  });

  it('quita el escape de HTML que trae el cuerpo del navegador', () => {
    expect(sinEscapeHtml('A &amp; B &lt;x&gt;')).toBe('A & B <x>');
    expect(sinEscapeHtml('&amp;lt;')).toBe('&lt;');
  });

  it('termina con avance y el corte simple GS V 1; nunca «avanza y corta» GS V 66 (no imprime en la BSC10 LAN)', () => {
    const b = ticketEscPos('MEGA DULCES\nTOTAL 10.00   \n\n');
    expect(Array.from(b.slice(-3))).toEqual(Array.from(CORTE));
    const antes = Array.from(b.slice(-3 - AVANCE_ANTES_DEL_CORTE - 1, -3));
    expect(antes.every((x) => x === 0x0a)).toBe(true);
    expect(AVANCE_ANTES_DEL_CORTE).toBeGreaterThan(4);
    for (let i = 0; i + 2 < b.length; i++) expect(b[i] === 0x1d && b[i + 1] === 0x56 && b[i + 2] === 0x42).toBe(false);
  });

  it('no reinicia la impresora (sin ESC @) y el texto va completo, en orden', () => {
    const b = ticketEscPos('UNO\nDOS');
    for (let i = 0; i + 1 < b.length; i++) expect(b[i] === 0x1b && b[i + 1] === 0x40).toBe(false);
    const txt = new TextDecoder().decode(b);
    expect(txt.indexOf('UNO\nDOS\n')).toBeGreaterThan(0);
  });
});
