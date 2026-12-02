/**
 * `[ICR.Z1.3]` + `[ICR.Z0.8]` Las reglas puras del conteo por nivel y del mapa.
 *
 * ⭐ El cruce de DOS implementaciones del pliegue: `capturasVivasConNivel` (aquí, todas las vueltas
 * a la vez) contra `InventoryCountService.capturasVivas` (por vuelta, la que recompone `count_N`).
 * Si una cambia y la otra no, el nivel «visitado» dejaría de ser lo que quedó en el folio.
 */
import { InventoryCountService, type CapturaDeConteo } from './inventory-count.service';
import { capturasVivasConNivel, estadoDeNiveles, faltaParaCerrar, type CapturaConNivel } from './niveles-del-rack';
import { planDelMapa, presentacionDeLaCaptura, type CapturaDelMapa } from './mapa-del-conteo';
import type { ProductPresentation } from '@megadulces/contracts';

const ANA = 'a'; const BETO = 'b';
let t = 0;
const cap = (o: Partial<CapturaConNivel> & { scan_uuid: string }): CapturaConNivel => ({
  item_id: 'i1', slot: 'count_1', aisle_id: 'R', applied_by: ANA, applied_at: new Date(1_000 + ++t), quantity_native: 1,
  capture_kind: 'add', undoes_scan_uuid: null, bin_id: 'N1', ...o,
});

describe('[ICR.Z1.3] el pliegue con nivel = el pliegue del servicio', () => {
  const casos: Record<string, CapturaConNivel[]> = {
    'add suma en dos niveles': [cap({ scan_uuid: 's1', bin_id: 'N1' }), cap({ scan_uuid: 's2', bin_id: 'N2' })],
    'replace corrige la identidad entera': [cap({ scan_uuid: 's1', bin_id: 'N1' }), cap({ scan_uuid: 's2', bin_id: 'N2', capture_kind: 'replace' })],
    'undo saca sólo lo propio': [
      cap({ scan_uuid: 's1', bin_id: 'N1' }), cap({ scan_uuid: 's2', bin_id: 'N2', applied_by: BETO }),
      cap({ scan_uuid: 'u1', capture_kind: 'undo', undoes_scan_uuid: 's1', quantity_native: null }),
      cap({ scan_uuid: 'u2', capture_kind: 'undo', undoes_scan_uuid: 's2', quantity_native: null }), // ajena: no saca
    ],
    'NULL reemplaza (pantalla vieja)': [cap({ scan_uuid: 's1', capture_kind: null }), cap({ scan_uuid: 's2', capture_kind: null, bin_id: null })],
    'otro rack y otra vuelta no se tocan': [cap({ scan_uuid: 's1' }), cap({ scan_uuid: 's2', aisle_id: 'R2', capture_kind: 'replace' }), cap({ scan_uuid: 's3', slot: 'count_2', capture_kind: 'replace' })],
  };
  const svc = new InventoryCountService({} as never, {} as never, {} as never);
  const delServicio = (filas: CapturaConNivel[], slot: string) =>
    [...(svc as unknown as { capturasVivas: (f: CapturaDeConteo[], s: string) => Map<string, CapturaDeConteo[]> })
      .capturasVivas(filas as unknown as CapturaDeConteo[], slot).values()].flat().map((c) => c.scan_uuid).sort();

  for (const [nombre, filas] of Object.entries(casos)) {
    it(nombre, () => {
      const mio = capturasVivasConNivel(filas);
      for (const slot of ['count_1', 'count_2']) {
        expect(mio.filter((c) => c.slot === slot).map((c) => c.scan_uuid).sort()).toEqual(delServicio(filas, slot));
      }
    });
  }
});

describe('[ICR.Z1.3] el estado de los niveles y lo que falta para cerrar', () => {
  const niveles = [{ bin_id: 'N1', code: 'TC061', nivel: 1 }, { bin_id: 'N2', code: 'TC062', nivel: 2 }, { bin_id: 'N3', code: 'TC063', nivel: 3 }];
  it('una captura viva gana sobre un vacío', () => {
    expect(estadoDeNiveles(niveles, new Set(['N1']), new Set(['N1', 'N2'])).map((n) => n.estado)).toEqual(['contado', 'vacio', 'pendiente']);
  });
  it('pendientes, contradicciones y ajenos', () => {
    const r = faltaParaCerrar(niveles, new Set(['N1']), new Set(['N2']), new Set(['N1', 'X9']));
    expect(r.pendientes.map((n) => n.code)).toEqual(['TC063']);
    expect(r.contradicen.map((n) => n.code)).toEqual(['TC061']);
    expect(r.ajenos).toEqual(['X9']);
    expect(faltaParaCerrar(niveles, new Set(['N1']), new Set(['N2']), new Set(['N3'])).pendientes).toEqual([]);
  });
});

describe('[ICR.Z0.8] la presentación sale de la escalera, nunca se adivina', () => {
  const esc: ProductPresentation[] = [
    { peldano: 1, rotulo: 'PZA', factor: 1, fuente: 'base', codigos: [], es_caja: false },
    { peldano: 2, rotulo: 'CJA', factor: 12, fuente: 'capturado', codigos: [], es_caja: true },
  ];
  it('sin unidad o factor 1 → la base; por rótulo; por factor; nada casa → null', () => {
    expect(presentacionDeLaCaptura(esc, null, null)?.peldano).toBe(1);
    expect(presentacionDeLaCaptura(esc, 'PIEZA', 1)?.peldano).toBe(1);
    expect(presentacionDeLaCaptura(esc, 'cja', 12)?.peldano).toBe(2);
    expect(presentacionDeLaCaptura(esc, 'CAJA', 12)?.peldano).toBe(2);
    expect(presentacionDeLaCaptura(esc, 'BULTO', 30)).toBeNull();
    expect(presentacionDeLaCaptura(esc, 'BULTO', null)).toBeNull();
  });
  it('una unidad sin peldaño no se agrega: se dice', () => {
    const c: CapturaDelMapa = { ...cap({ scan_uuid: 's1', bin_id: 'N1' }), product_id: 'P', unit: 'BULTO', unit_factor: null };
    const plan = planDelMapa({
      capturas: [c],
      ubicaciones: [{ bin_id: 'N1', code: 'TC061', zona: 'T', estado: 'activa', aisle_id: 'R', rack_code: 'TC06' }],
      asignaciones: [], racks: [], nivelesVacios: [], escaleras: new Map([['P', esc]]),
    });
    expect(plan.agregar).toEqual([]);
    expect(plan.no_agregables).toEqual([{ product_id: 'P', bin_id: 'N1', bin_code: 'TC061', motivo: 'unidad_sin_presentacion', unidad: 'BULTO' }]);
  });
  it('⛔ encontrado en el rack SIN nivel no propone quitar (no se sabe en qué nivel estaba)', () => {
    const c: CapturaDelMapa = { ...cap({ scan_uuid: 's1', bin_id: null }), product_id: 'P', unit: null, unit_factor: 1 };
    const d: CapturaDelMapa = { ...cap({ scan_uuid: 's2', bin_id: 'N1', item_id: 'i2' }), product_id: 'Q', unit: null, unit_factor: 1 };
    const plan = planDelMapa({
      capturas: [c, d],
      ubicaciones: [{ bin_id: 'N1', code: 'TC061', zona: 'T', estado: 'activa', aisle_id: 'R', rack_code: 'TC06' }],
      asignaciones: [{ id: 'A1', product_id: 'P', bin_id: 'N1', presentacion: 1, papel: 'exhibicion_tienda' }],
      racks: [{ aisle_id: 'R', pass: 1, status: 'done', closed_empty: false }], nivelesVacios: [], escaleras: new Map(),
    });
    expect(plan.quitar).toEqual([]);
  });
});
