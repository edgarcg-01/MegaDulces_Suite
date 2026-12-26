import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MARCA_RECHAZO_PREVIO } from '@megadulces/contracts';
import { bannerKepler, docsDelFreno, rechazoPorCorregir } from './requisicion-en-kepler';
import type { RequisitionDetail } from './compras.service';

/** `[PQ.202]` La ficha dice qué corregir cuando un duplicado frenó una compra que Kepler ya había rechazado. */
const FRENO = 'No se envió: Kepler ya tiene requisición 0000279 del 22-12 (la mandó la Suite con la RQ-2026-05248), '
  + 'del mismo proveedor en esta sucursal y con productos de esta requisición. Si es la misma compra que la RQ-2026-05248, cancela ésta desde la ficha.';
const RECHAZO = 'la ficha de Kepler no dice cuántas piezas trae la caja de 17456';
const rq = (x: Partial<RequisitionDetail> = {}) => ({
  estado: 'approved', source_type: 'supplier', kepler_folio: null, oc_folio: null,
  kepler_error: `${FRENO}${MARCA_RECHAZO_PREVIO}${RECHAZO}`, lines: [], ...x,
}) as unknown as RequisitionDetail;

describe('[PQ.202] el rechazo previo en la ficha', () => {
  it('⭐ lo dice, con la frase cerrada, y el duplicado se sigue reconociendo', () => {
    expect(rechazoPorCorregir(rq())).toBe(`${RECHAZO}.`);
    expect(docsDelFreno(rq().kepler_error)).toContain('requisición 0000279');
  });

  it('NEGATIVA: sin rechazo previo, o ya resuelta, no dice nada', () => {
    for (const x of [{ kepler_error: FRENO }, { kepler_error: null }, { kepler_error: RECHAZO },
      { kepler_folio: '0000300' }, { oc_folio: '0001303' }, { estado: 'cancelled' }]) {
      expect(rechazoPorCorregir(rq(x as Partial<RequisitionDetail>))).toBeNull();
    }
  });

  it('un rechazo sin duplicado lo dice el aviso de siempre, una sola vez', () => {
    const r = rq({ kepler_error: RECHAZO });
    expect(bannerKepler(r, 'Aprobada')?.texto).toContain(RECHAZO);
    expect(rechazoPorCorregir(r)).toBeNull();
  });

  it('sale en los dos lugares: junto a las salidas y en el diálogo de mandarla', () => {
    const src = readFileSync(join(__dirname, 'pages', 'compras-requisicion-detalle.component.ts'), 'utf8');
    expect(src.split('@if (porCorregir(r); as motivo)').length - 1).toBe(2);
    expect(src.indexOf('header="Mandar a Kepler de todos modos"')).toBeLessThan(src.lastIndexOf('@if (porCorregir(r); as motivo)'));
  });

  it('⭐ a quien no puede mandarla le dice a quién pedírselo, en lugar del botón', () => {
    const src = readFileSync(join(__dirname, 'pages', 'compras-requisicion-detalle.component.ts'), 'utf8');
    const desde = src.indexOf('@if (sinSalida(r) && canForzar)');
    const sino = src.indexOf('} @else if (sinSalida(r)) {', desde);
    expect(desde).toBeGreaterThan(-1);
    expect(sino).toBeGreaterThan(desde);
    const fin = src.indexOf('</div>', sino);
    expect(fin, 'el recorte no halló el cierre').toBeGreaterThan(sino);
    const sinLlave = src.slice(sino, fin);
    expect(sinLlave).toContain('pídele a un administrador que la mande');
    expect(sinLlave).not.toContain('abrirForzar()');
  });
});
