// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga: compuerta spec-vivo).
import { armarIcs, doblarIcs, escaparIcs, instanteIcs, type EventoIcs } from './ics';

const base: EventoIcs = {
  uid: 'reunion-1@megadulces', secuencia: 0, metodo: 'REQUEST', estado: 'CONFIRMED',
  inicio: '2026-12-03T16:00:00Z', fin: '2026-12-03T17:00:00Z', sello: '2026-12-02T20:00:00.123Z',
  titulo: 'Reunión con Dulcería de Prueba', descripcion: 'Temas:\n1) Precios; 2) Exhibición, enero', lugar: 'Oficina, sala 2',
  organizador: { nombre: 'Ana Compras', correo: 'ana@ejemplo.mx' },
  asistentes: [{ nombre: 'Luis "El Ejecutivo"', correo: 'luis@proveedor.mx' }],
};
const renglones = (ics: string) => ics.split('\r\n');

describe('[PQ.3.12] iCalendar (RFC 5545)', () => {
  it('instantes en UTC y texto escapado', () => {
    expect(instanteIcs('2026-12-03T10:00:00-06:00')).toBe('20261203T160000Z');
    expect(escaparIcs('a\\b;c,d\ne')).toBe('a\\\\b\\;c\\,d\\ne');
  });

  it('dobla a 75 BYTES sin partir una letra (la «ñ» son dos)', () => {
    const largo = `SUMMARY:${'ñ'.repeat(100)}`;
    const doblado = doblarIcs(largo);
    for (const r of doblado.split('\r\n')) expect(Buffer.byteLength(r, 'utf8')).toBeLessThanOrEqual(75);
    expect(doblado.split('\r\n').slice(1).every((r) => r.startsWith(' '))).toBe(true);
    expect(doblado.replace(/\r\n /g, '')).toBe(largo);
  });

  it('una invitación: CRLF, método, UID, secuencia, organizador y el invitado que puede responder', () => {
    const ics = armarIcs(base);
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.includes('\n') && !/[^\r]\n/.test(ics)).toBe(true);
    const r = renglones(ics.replace(/\r\n /g, ''));
    expect(r).toContain('METHOD:REQUEST');
    expect(r).toContain('UID:reunion-1@megadulces');
    expect(r).toContain('SEQUENCE:0');
    expect(r).toContain('DTSTART:20261203T160000Z');
    expect(r).toContain('DTSTAMP:20261202T200000Z');
    expect(r).toContain('DESCRIPTION:Temas:\\n1) Precios\\; 2) Exhibición\\, enero');
    expect(r).toContain('ORGANIZER;CN="Ana Compras":mailto:ana@ejemplo.mx');
    // Las comillas del nombre no caben en un parámetro: se vuelven espacio.
    expect(r).toContain('ATTENDEE;CN="Luis  El Ejecutivo";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:luis@proveedor.mx');
  });

  it('«agregar a mi calendario» (PUBLISH): sin organizador ni invitados', () => {
    const ics = armarIcs({ ...base, metodo: 'PUBLISH', organizador: null });
    expect(ics).toContain('METHOD:PUBLISH');
    expect(ics).not.toContain('ATTENDEE');
    expect(ics).not.toContain('ORGANIZER');
  });

  it('NEGATIVAS: invitación sin organizador, cancelación sin CANCELLED, fin antes del inicio, correo inválido', () => {
    expect(() => armarIcs({ ...base, organizador: null })).toThrow(/organizador/);
    expect(() => armarIcs({ ...base, metodo: 'CANCEL' })).toThrow(/CANCELLED/);
    expect(() => armarIcs({ ...base, fin: base.inicio })).toThrow(/termina después/);
    expect(() => armarIcs({ ...base, asistentes: [{ nombre: 'x', correo: 'sin-arroba' }] })).toThrow(/Correo inválido/);
    expect(() => armarIcs({ ...base, secuencia: -1 })).toThrow(/secuencia/);
  });

  it('la cancelación lleva su estado y los invitados ya no responden', () => {
    const ics = armarIcs({ ...base, metodo: 'CANCEL', estado: 'CANCELLED', secuencia: 2 });
    expect(ics).toContain('STATUS:CANCELLED');
    expect(ics).toContain('SEQUENCE:2');
    expect(ics.replace(/\r\n /g, '')).toContain('RSVP=FALSE');
  });
});
