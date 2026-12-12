/**
 * `[CAH.1.3]` — las pruebas del reverso de una semana.
 *
 * ⭐ Lo que estas pruebas tienen que poder dar en ROJO: que `mixta` se confunda con `revertida`
 * (sería declarar devuelto lo que no se devolvió), que la llave deje de ser determinista (pedir
 * dos veces crearía dos solicitudes y el libro firmaría dos reversas del mismo asiento), y que
 * el dinero por revertir cuente el universo equivocado.
 */
import { planDeReverso, llaveDeReverso, motivoDeReverso, type AsientoDeLaSemana } from './reverso-de-semana';

const a = (p: Partial<AsientoDeLaSemana> & { entryId: string }): AsientoDeLaSemana => ({
  empleado: '001', nombre: 'Quien Sea', concepto: '056', centavos: '10000',
  yaRevertido: false, reversaPedida: false, intentosMuertos: 0, ...p,
});

describe('[CAH.1.3] el plan de reverso de una semana', () => {
  it('una semana sin asientos no está asentada, y eso NO es «revertida»', () => {
    const p = planDeReverso([]);
    expect(p.estado).toBe('sin_asentar');
    expect(p.centavosPorRevertir).toBe('0');
    expect(p.centavosRevertidos).toBe('0');
  });

  it('todos los asientos vivos: la semana está asentada y todo se puede pedir', () => {
    const p = planDeReverso([a({ entryId: 'e1' }), a({ entryId: 'e2', centavos: '25000' })]);
    expect(p.estado).toBe('asentada');
    expect(p.porPedir.map((x) => x.entryId)).toEqual(['e1', 'e2']);
    expect(p.porAutorizar).toHaveLength(0);
    expect(p.centavosPorRevertir).toBe('35000');
  });

  it('todos pedidos y ninguno firmado: la semana espera la firma de otra persona', () => {
    const p = planDeReverso([a({ entryId: 'e1', reversaPedida: true }), a({ entryId: 'e2', reversaPedida: true })]);
    expect(p.estado).toBe('reversa_pedida');
    expect(p.porPedir).toHaveLength(0);
    expect(p.porAutorizar).toHaveLength(2);
    // El dinero sigue contando como «por revertir»: pedir no devuelve nada.
    expect(p.centavosPorRevertir).toBe('20000');
    expect(p.centavosRevertidos).toBe('0');
  });

  it('todos revertidos: la semana está revertida y el dinero ya se devolvió', () => {
    const p = planDeReverso([a({ entryId: 'e1', yaRevertido: true }), a({ entryId: 'e2', yaRevertido: true })]);
    expect(p.estado).toBe('revertida');
    expect(p.centavosPorRevertir).toBe('0');
    expect(p.centavosRevertidos).toBe('20000');
  });

  it('⛔ uno revertido y otro no es MIXTA, nunca «revertida»', () => {
    const p = planDeReverso([a({ entryId: 'e1', yaRevertido: true }), a({ entryId: 'e2' })]);
    expect(p.estado).toBe('mixta');
    expect(p.centavosPorRevertir).toBe('10000');
    expect(p.centavosRevertidos).toBe('10000');
  });

  it('⛔ algunos pedidos y otros no también es MIXTA: la semana no está «pedida» entera', () => {
    const p = planDeReverso([a({ entryId: 'e1', reversaPedida: true }), a({ entryId: 'e2' })]);
    expect(p.estado).toBe('mixta');
    expect(p.porPedir.map((x) => x.entryId)).toEqual(['e2']);
    expect(p.porAutorizar.map((x) => x.entryId)).toEqual(['e1']);
  });

  it('un asiento ya revertido NO vuelve a pedirse, aunque también tuviera solicitud', () => {
    const p = planDeReverso([a({ entryId: 'e1', yaRevertido: true, reversaPedida: true })]);
    expect(p.porPedir).toHaveLength(0);
    expect(p.porAutorizar).toHaveLength(0);
    expect(p.yaRevertidos).toHaveLength(1);
  });

  it('el dinero se suma con BigInt: 120 asientos de un peso no pierden un centavo', () => {
    const muchos = Array.from({ length: 120 }, (_, i) => a({ entryId: 'e' + i, centavos: '999999999999' }));
    expect(planDeReverso(muchos).centavosPorRevertir).toBe((999999999999n * 120n).toString());
  });
});

describe('[CAH.1.3] la llave con la que se pide cada reversa', () => {
  it('es la MISMA para el mismo asiento: pedir dos veces no crea dos solicitudes', () => {
    expect(llaveDeReverso('11111111-2222-3333-4444-555555555555'))
      .toBe(llaveDeReverso('11111111-2222-3333-4444-555555555555'));
  });

  it('es DISTINTA para asientos distintos', () => {
    expect(llaveDeReverso('a')).not.toBe(llaveDeReverso('b'));
  });

  it('⛔ cambia cuando un intento MURIÓ: si no, una solicitud vencida bloquearía el asiento para siempre', () => {
    const e = '11111111-2222-3333-4444-555555555555';
    expect(llaveDeReverso(e, 1)).not.toBe(llaveDeReverso(e, 0));
    expect(llaveDeReverso(e, 2)).not.toBe(llaveDeReverso(e, 1));
    // y sigue siendo estable mientras el número no cambie
    expect(llaveDeReverso(e, 1)).toBe(llaveDeReverso(e, 1));
  });

  it('sin intentos muertos es la misma que pedir el intento 0: no rompe lo ya pedido', () => {
    expect(llaveDeReverso('e9')).toBe(llaveDeReverso('e9', 0));
  });

  it('es un uuid válido, versión 5 y variante RFC 4122 — si no, Postgres la rechaza', () => {
    for (const id of ['a', 'b', '11111111-2222-3333-4444-555555555555', '']) {
      expect(llaveDeReverso(id)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });
});

describe('[CAH.1.3] el motivo', () => {
  it('vacío, espacios o ausente no sirven: la base los rechaza igual', () => {
    for (const m of ['', '   ', '\t\n', null, undefined]) expect(motivoDeReverso(m)).toBeNull();
  });

  it('devuelve el texto limpio', () => {
    expect(motivoDeReverso('  se asentó la semana equivocada  ')).toBe('se asentó la semana equivocada');
  });
});
