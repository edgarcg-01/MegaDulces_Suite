import { readFileSync } from 'fs';
import { posicionDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'path';
import { BadRequestException } from '@nestjs/common';
import { InventoryCountService } from './inventory-count.service';
import { croquisDeRacks, InventoryTeamService, REPARTO_LO_HACE_LA_COLA } from './inventory-team.service';

/**
 * `[ICR.T0]` — **Saltarse una regla del conteo exige un motivo ESCRITO.**
 *
 * `advance-pass {forzar:true}` avanzaba de fase con productos sin contar y sólo dejaba un
 * `logger.warn`; cancelar un folio desde su detalle no mandaba motivo. Acá se fija la regla pura
 * (qué cuenta como motivo) y que se rechaza ANTES de tocar la base. Lo que se guarda y dónde lo
 * ejerce `inventory-motivo-y-reparto.it.spec.ts` contra Postgres real.
 */
const ID = '11111111-1111-4111-8111-111111111111';

describe('ICR.T0 · qué cuenta como motivo', () => {
  const m = (x: unknown, min = 10) => InventoryCountService.motivoEscrito(x, min, 'probar');

  it('⛔ NEGATIVA: sin motivo, vacío o sólo espacios → 400', () => {
    for (const x of [undefined, null, '', '     ', '\n\t ', 42, {}]) {
      expect(() => m(x)).toThrow(BadRequestException);
    }
  });

  it('⛔ NEGATIVA: más corto que el mínimo → 400, y el mensaje dice el mínimo', () => {
    expect(() => m('corto')).toThrow(/al menos 10 caracteres/);
    // Los espacios de las orillas no cuentan: «   corto   » sigue siendo «corto».
    expect(() => m('   corto       ')).toThrow(BadRequestException);
  });

  it('el motivo que alcanza vuelve recortado y en una sola línea (cada salto pasa a UN espacio)', () => {
    expect(m('  se fue la luz\n en   bodega  ')).toBe('se fue la luz  en   bodega');
  });

  it('cuenta como el Andén: trim().length, SIN juntar los espacios de en medio', () => {
    // «a    b» son 6 para el Andén; si el servidor juntara espacios serían 3 y lo rechazaría.
    expect(InventoryCountService.motivoEscrito('a    b', 4, 'probar')).toBe('a    b');
    expect(InventoryCountService.motivoEscrito('  ab c  ', 4, 'probar')).toBe('ab c');
    expect(() => InventoryCountService.motivoEscrito('  ab  ', 4, 'probar')).toThrow(BadRequestException);
  });

  it('el mínimo es el que se pide: 4 alcanza para cancelar (el Andén ya pedía ≥ 4) y no para avanzar', () => {
    expect(InventoryCountService.MOTIVO_MINIMO_CANCELAR).toBe(4);
    expect(InventoryCountService.MOTIVO_MINIMO_AVANCE).toBe(10);
    expect(m('dupl', InventoryCountService.MOTIVO_MINIMO_CANCELAR)).toBe('dupl');
    expect(() => m('dupl', InventoryCountService.MOTIVO_MINIMO_AVANCE)).toThrow(BadRequestException);
  });

  it('⛔ NEGATIVA: un motivo desmedido se rechaza, no se trunca en silencio', () => {
    expect(() => m('x'.repeat(501))).toThrow(/500/);
    expect(m('x'.repeat(500))).toHaveLength(500);
  });
});

describe('ICR.T0 · el rechazo llega ANTES de tocar el folio', () => {
  const armar = () => {
    const run = vi.fn(async () => {
      throw new Error('no debió abrir transacción');
    });
    const svc = new InventoryCountService({ run } as never, { get: () => null } as never, {} as never);
    return { svc, run };
  };

  it('⛔ forzar SIN motivo → 400 y ni una consulta', async () => {
    const { svc, run } = armar();
    await expect(svc.advancePass(ID, { forzar: true })).rejects.toThrow(BadRequestException);
    await expect(svc.advancePass(ID, { forzar: true, motivo: '   ' })).rejects.toThrow(BadRequestException);
    expect(run).not.toHaveBeenCalled();
  });

  it('⛔ una fase esperada inválida → 400 antes de tocar la base', async () => {
    const { svc, run } = armar();
    await expect(svc.advancePass(ID, { desde_fase: 0 })).rejects.toThrow(BadRequestException);
    await expect(svc.advancePass(ID, { desde_fase: 1.5 })).rejects.toThrow(BadRequestException);
    expect(run).not.toHaveBeenCalled();
  });

  it('CONTROL: sin forzar no se pide motivo (el camino normal no cambió)', async () => {
    const { svc, run } = armar();
    await expect(svc.advancePass(ID)).rejects.toThrow('no debió abrir transacción');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('⛔ cancelar SIN motivo → 400, también con la llave de reconciliar (antes sólo la acotada)', async () => {
    const { svc, run } = armar();
    await expect(svc.cancel(ID)).rejects.toThrow(BadRequestException);
    await expect(svc.cancel(ID, '', { soloSiEstaAbandonado: false })).rejects.toThrow(BadRequestException);
    await expect(svc.cancel(ID, 'no', { soloSiEstaAbandonado: true })).rejects.toThrow(BadRequestException);
    expect(run).not.toHaveBeenCalled();
  });

  it('CONTROL: con motivo, cancelar sí abre la transacción', async () => {
    const { svc, run } = armar();
    await expect(svc.cancel(ID, 'folio duplicado')).rejects.toThrow('no debió abrir transacción');
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('ICR.T0 · el controlador pasa el motivo al servicio', () => {
  const fuente = readFileSync(join(__dirname, 'inventory-count.controller.ts'), 'utf8');
  it('advance-pass manda `motivo` del body (antes el body era sólo {forzar})', () => {
    const i = fuente.indexOf("@Post(':id/advance-pass')");
    expect(i).toBeGreaterThan(0);
    const bloque = fuente.slice(i, posicionDe(fuente, '@ContadorPuede()', i));
    expect(bloque).toContain('motivo: body?.motivo');
    expect(bloque).toContain('desde_fase: body?.desde_fase');
  });
});

describe('ICR.T0 · el tablero de equipos sobre los racks reales', () => {
  it('un renglón por pasillo, en el orden en que llega el recorrido; dentro, en orden de recorrido', () => {
    const g = croquisDeRacks([
      { id: 'a', code: 'TB01', name: 'x', zona: 'T', pasillo: 'B' },
      { id: 'b', code: 'TB02', name: 'x', zona: 'T', pasillo: 'B' },
      { id: 'c', code: 'TA01', name: 'x', zona: 'T', pasillo: 'A' },
      { id: 'd', code: 'TB03', name: 'x', zona: 'T', pasillo: 'B' },
      { id: 'e', code: 'BA01', name: 'x', zona: 'B', pasillo: 'A' },
    ]);
    expect(g.map((r) => [r.id, r.grid_row, r.grid_col])).toEqual([
      ['a', 0, 0],
      ['b', 0, 1],
      ['c', 1, 0],
      ['d', 0, 2],
      ['e', 2, 0], // misma letra de pasillo, otra zona: otro renglón
    ]);
    expect(g.every((r) => r.span_rows === 1 && r.span_cols === 1)).toBe(true);
  });

  it('sin racks, tablero vacío (no inventa celdas)', () => {
    expect(croquisDeRacks([])).toEqual([]);
  });

  it('⛔ generar y aplicar por rack responden 409 SIN abrir transacción (el reparto lo hace la cola)', async () => {
    const run = vi.fn();
    const svc = new InventoryTeamService({ run } as never, { get: () => null } as never);
    await expect(svc.generate(ID, { counter_ids: [ID] })).rejects.toMatchObject({
      status: 409,
      response: { code: 'REPARTO_POR_COLA', message: REPARTO_LO_HACE_LA_COLA },
    });
    await expect(svc.setTeams(ID, { teams: [{ aisle_id: ID, counter_ids: [ID] }] })).rejects.toMatchObject({ status: 409 });
    expect(run).not.toHaveBeenCalled();
  });

  it('⛔ el servicio ya no lee ni valida contra el catálogo muerto', () => {
    const fuente = readFileSync(join(__dirname, 'inventory-team.service.ts'), 'utf8');
    const codigo = fuente.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(codigo).not.toContain("'commercial.warehouse_aisles'");
    expect(codigo).toContain('commercial.v_warehouse_racks');
  });
});
