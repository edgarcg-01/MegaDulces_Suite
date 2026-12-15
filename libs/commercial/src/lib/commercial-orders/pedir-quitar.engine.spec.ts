/**
 * `[MCP.56]` Reglas puras de «Pedir quitar»: cuándo puede pedirlo el vendedor y qué motivo se acepta.
 */
import { MOTIVOS_CORREGIR, MOTIVOS_PEDIR_QUITAR } from '@megadulces/contracts';
import { MotivoInvalido, bloqueoParaPedirQuitar, motivoDePeticion, type SurtidoDelPedido } from './justificantes.engine';

const POL = 'hasta_que_empiece_el_surtido' as const;
const empezado: SurtidoDelPedido = { started_at: '2026-12-15T16:00:00Z', started_by_name: 'Surtidor', finished_at: null, finished_by_name: null };
const revisado: SurtidoDelPedido = {
  ...empezado, finished_at: '2026-12-15T16:20:00Z', finished_by_name: 'Surtidor',
  reviewed_at: '2026-12-15T16:42:00Z', reviewed_by_name: 'Cajera Prueba',
};

describe('[MCP.56] bloqueoParaPedirQuitar', () => {
  it('sin surtir: no se pide, se quita con «Modificar»', () => {
    expect(bloqueoParaPedirQuitar([], null, POL)).toMatch(/Modificar/);
  });
  it('con la política «permitir» siempre se corrige: tampoco se pide', () => {
    expect(bloqueoParaPedirQuitar([empezado], empezado, 'permitir')).toMatch(/Modificar/);
  });
  it('surtiendo o surtido, sin revisar: sí se pide', () => {
    expect(bloqueoParaPedirQuitar([empezado], empezado, POL)).toBeNull();
    expect(bloqueoParaPedirQuitar([{ ...empezado, finished_at: '2026-12-15T16:20:00Z' }], null, POL)).toBeNull();
  });
  it('otra parte del grupo empezó y ésta no: sí se pide (no se puede corregir)', () => {
    expect(bloqueoParaPedirQuitar([empezado], null, POL)).toBeNull();
  });
  it('la caja ya revisó ESTE pedido: ya no, y dice quién y a qué hora', () => {
    expect(bloqueoParaPedirQuitar([revisado], revisado, POL)).toMatch(/^Ya lo revisó la caja \(Cajera Prueba, 10:42\)/);
  });
});

describe('[MCP.56] motivoDePeticion', () => {
  it('los motivos son los de «Corregir» que quitan', () => {
    expect(MOTIVOS_PEDIR_QUITAR.map((m) => m.key)).toEqual(['quitar', 'cantidad', 'producto', 'otro']);
    for (const m of MOTIVOS_PEDIR_QUITAR) expect(MOTIVOS_CORREGIR).toContainEqual(m);
  });
  it('clave y nota, recortadas; sin nota = null', () => {
    expect(motivoDePeticion({ reason_code: ' quitar ', note: '  ya tiene ' }, MOTIVOS_PEDIR_QUITAR)).toEqual({ reason: 'quitar', reason_note: 'ya tiene' });
    expect(motivoDePeticion({ reason_code: 'producto' }, MOTIVOS_PEDIR_QUITAR)).toEqual({ reason: 'producto', reason_note: null });
  });
  it('sin motivo, uno que no es de quitar o uno inventado: MotivoInvalido', () => {
    expect(() => motivoDePeticion({}, MOTIVOS_PEDIR_QUITAR)).toThrow(MotivoInvalido);
    expect(() => motivoDePeticion({ reason_code: 'agregar' }, MOTIVOS_PEDIR_QUITAR)).toThrow(/no está en la lista/);
    expect(() => motivoDePeticion({ reason_code: 'xyz' }, MOTIVOS_PEDIR_QUITAR)).toThrow(MotivoInvalido);
    expect(() => motivoDePeticion({ reason_code: 'quitar', note: 5 }, MOTIVOS_PEDIR_QUITAR)).toThrow(/texto/);
  });
});
