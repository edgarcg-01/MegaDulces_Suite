// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver requisicion-oc.spec.ts).
import { readFileSync } from 'fs';
import { join } from 'path';
import type { RequisicionDocYaEnKeplerDto } from '@megadulces/contracts';
import { docsDeFila, motivoYaEnKepler, ocsLigables, salidaDelFreno, textoDocs } from './ya-en-kepler';

/**
 * `[PQ.70]` + `[PQ.174]` Las piezas puras del freno contra el duplicado. El SQL se prueba contra una base
 * real en `database/tests/test-newdb-ya-en-kepler.js`; aquí, que el texto siga siendo el que leen las
 * pantallas y que la salida se nombre.
 */
const oc = (folio: string, x: Partial<RequisicionDocYaEnKeplerDto> = {}): RequisicionDocYaEnKeplerDto => ({
  tipo: 'oc', sucursal: '00', folio, fecha: '2026-12-07', suite: false, referencia: null, estado: 'N',
  total_ci: 1000, en_comun: 3, ligada_a: null, ...x,
});

describe('[PQ.174] el texto del freno', () => {
  it('⭐ reproduce el formato de [PQ.83] al carácter (los casos de prod del 2026-12-08)', () => {
    expect(textoDocs([oc('0001197'), oc('0001198'), oc('0001199')]))
      .toBe('OC 0001197 del 07-12 (capturada en Kepler), OC 0001198 del 07-12 (capturada en Kepler), OC 0001199 del 07-12 (capturada en Kepler)');
    expect(textoDocs([oc('0007573', { fecha: '2026-12-02', suite: true, referencia: 'RQ-2026-04045' })]))
      .toBe('OC 0007573 del 02-12 (la mandó la Suite con la RQ-2026-04045)');
    expect(textoDocs([oc('0003143', { tipo: 'requisicion', fecha: '2026-11-04', suite: true })]))
      .toBe('requisición 0003143 del 04-11 (la mandó la Suite)');
  });

  it('⛔ el principio lo lee «Lo pedido»: su expresión regular sigue sacando los documentos', () => {
    const m = /^No se envió: Kepler ya tiene (.+?)(?:, del mismo proveedor| de este proveedor en esta sucursal)/
      .exec(motivoYaEnKepler([oc('0001197')]));
    expect(m?.[1]).toBe('OC 0001197 del 07-12 (capturada en Kepler)');
  });

  it('⭐ nombra la salida: con OC ligable, ligarla; sólo con requisición, ligarla cuando sea OC', () => {
    expect(motivoYaEnKepler([oc('0001197')])).toContain('Si es la misma compra, lígala a esa OC desde la ficha.');
    expect(motivoYaEnKepler([oc('0003143', { tipo: 'requisicion' })])).toContain('espera a que en Kepler sea una OC y lígala desde la ficha');
    for (const d of [[oc('1')], [oc('2', { tipo: 'requisicion' })], [oc('3', { ligada_a: 'RQ-2026-1' })]]) {
      const m = motivoYaEnKepler(d);
      expect(m).not.toContain('no hay que hacer nada');
      expect(m).toContain('Si ésta la reemplaza, cancela aquélla en Kepler y reintenta desde la ficha.');
    }
  });

  it('⭐ si todo ya es de otra requisición, no promete una liga que no existe: ésta sobra si es la misma compra', () => {
    expect(salidaDelFreno([oc('3', { ligada_a: 'RQ-2026-04045' })]))
      .toBe('Si es la misma compra que la RQ-2026-04045, cancela ésta desde la ficha.');
    expect(salidaDelFreno([oc('3', { tipo: 'requisicion', ligada_a: 'RQ-2026-04045' })]))
      .toBe('Si es la misma compra que la RQ-2026-04045, cancela ésta desde la ficha.');
    expect(motivoYaEnKepler([oc('3', { ligada_a: 'RQ-2026-04045' })])).not.toContain('lígala');
  });

  it('el orden de la salida es el de la ficha: OC libre → requisición a mano → de otra', () => {
    const libre = oc('1'), mano = oc('2', { tipo: 'requisicion' }), deOtra = oc('3', { ligada_a: 'RQ-2026-1' });
    expect(salidaDelFreno([deOtra, mano, libre])).toBe('Si es la misma compra, lígala a esa OC desde la ficha.');
    expect(salidaDelFreno([deOtra, mano])).toBe('Si es la misma compra, espera a que en Kepler sea una OC y lígala desde la ficha.');
    expect(salidaDelFreno([])).toBe('Revisa en la ficha qué la frena.');
  });

  it('⛔ la marca que separa los documentos de la salida es la misma que busca la pantalla', () => {
    const marca = ', del mismo proveedor en esta sucursal y con productos de esta requisición. ';
    expect(motivoYaEnKepler([oc('1')])).toContain(marca);
    const pant = readFileSync(join(__dirname, '..', '..', '..', '..', '..', 'apps', 'view', 'src', 'app', 'modules', 'compras', 'requisicion-en-kepler.ts'), 'utf8');
    expect(pant).toContain(`const MARCA_SALIDA = '${marca}';`);
  });

  it('una OC ya ligada a otra requisición no es ligable; una requisición tampoco', () => {
    expect(ocsLigables([oc('1'), oc('2', { ligada_a: 'RQ-2026-03734' }), oc('3', { tipo: 'requisicion' })]).map((d) => d.folio)).toEqual(['1']);
  });

  it('docsDeFila: NULL es vacío; acepta el json como objeto o como texto y normaliza tipos', () => {
    expect(docsDeFila(null)).toEqual([]);
    const crudo = [{ tipo: 'oc', sucursal: '00 ', folio: '0001197', fecha: '2026-12-07', suite: true, referencia: 'RQ-1',
      estado: 'N', total_ci: '1234.50', en_comun: '4', ligada_a: null }];
    for (const v of [crudo, JSON.stringify(crudo)]) {
      expect(docsDeFila(v)).toEqual([{ tipo: 'oc', sucursal: '00', folio: '0001197', fecha: '2026-12-07', suite: true,
        referencia: 'RQ-1', estado: 'N', total_ci: 1234.5, en_comun: 4, ligada_a: null }]);
    }
  });
});

describe('[PQ.175] la pantalla y el servidor frenan la aprobación en el mismo 5 %', () => {
  it('approve() frena arriba de 0.05 y la pantalla usa la misma frontera', () => {
    const svc = readFileSync(join(__dirname, 'commercial-replenishment.service.ts'), 'utf8');
    expect(svc).toContain('if (cambio > 0.05) {');
    const pant = readFileSync(join(__dirname, '..', '..', '..', '..', '..', 'apps', 'view', 'src', 'app', 'modules', 'compras', 'requisicion-vigencia.ts'), 'utf8');
    expect(pant).toContain('export const CAMBIO_QUE_FRENA = 0.05;');
  });
});
