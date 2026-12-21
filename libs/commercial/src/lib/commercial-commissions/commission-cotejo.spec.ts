import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { BadRequestException } from '@nestjs/common';
import { MOTIVOS_DIFERENCIA, normalizarExplicacion, type GuardarExplicacion } from './commission-cotejo.service';

const MIG = resolvePath(__dirname, '../../../../../database/migrations-newdb/20261220185908_rd_commission_cotejo_de_solicitudes.js');
const base = (o: Partial<GuardarExplicacion> = {}): GuardarExplicacion => ({
  group_key: 'ZONA|ruta_directa', row_key: 'r:101', route_code: '101',
  suite_amount: 1000, typed_amount: 900, reason_code: 'rounding',
  idempotency_key: '11111111-2222-4333-8444-555555555555', ...o,
});

describe('[RD.C2.5] explicar un renglón: lo que se acepta', () => {
  it('los motivos del servicio son los mismos que el CHECK de la migración, en el mismo orden', () => {
    const texto = readFileSync(MIG, 'utf8');
    const m = /const MOTIVOS = \[([^\]]+)\]/.exec(texto);
    expect(m, 'la migración ya no declara MOTIVOS').not.toBeNull();
    const deLaMigracion = m![1].split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean);
    expect(deLaMigracion).toEqual([...MOTIVOS_DIFERENCIA]);
  });

  it('normaliza montos a centavos y la nota vacía a null', () => {
    const e = normalizarExplicacion(base({ suite_amount: 1000.005, note: '   ' }));
    expect(e.suite_amount).toBe(1000.01);
    expect(e.note).toBeNull();
    expect(e.line_no).toBeNull();
  });

  it('«otra razón» sin decir cuál se rechaza; con nota pasa', () => {
    expect(() => normalizarExplicacion(base({ reason_code: 'other', note: '' }))).toThrow(BadRequestException);
    expect(normalizarExplicacion(base({ reason_code: 'other', note: 'se le pagó en efectivo' })).note).toBe('se le pagó en efectivo');
  });

  it('un motivo que no existe se rechaza', () => {
    expect(() => normalizarExplicacion(base({ reason_code: 'porque_si' as never }))).toThrow(BadRequestException);
  });

  it('quitar la explicación (motivo null) es válido', () => {
    expect(normalizarExplicacion(base({ reason_code: null })).reason_code).toBeNull();
  });

  it('sin llave de idempotencia, o con una que no es UUID, se rechaza', () => {
    expect(() => normalizarExplicacion(base({ idempotency_key: 'abc' }))).toThrow(BadRequestException);
  });

  it('un renglón negativo o con decimales se rechaza', () => {
    expect(() => normalizarExplicacion(base({ line_no: -1 }))).toThrow(BadRequestException);
    expect(() => normalizarExplicacion(base({ line_no: 1.5 }))).toThrow(BadRequestException);
  });
});
