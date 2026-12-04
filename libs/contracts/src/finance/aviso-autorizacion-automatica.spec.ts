/**
 * `[GP.A.3.c]` Pruebas del aviso a Crédito y cobranza, en su parte pura: a quién le toca y qué dice.
 *
 * Cada guarda lleva su **control negativo**. La que más importa es la de `sin_correo`: el defecto que
 * este módulo existe para no cometer es **entregar cero y verse entregado**.
 */

import { armarAvisoAutomatico, destinatariosDelAviso } from './aviso-autorizacion-automatica.contract';
import type { PedidoAutorizadoSolo } from './aviso-autorizacion-automatica.contract';

const ped = (o: Partial<PedidoAutorizadoSolo> = {}): PedidoAutorizadoSolo => ({
  id: 'a1', sucursal: '08', serie: 1, folio: '0004706 ', cliente: 'C1013',
  cliente_nombre: 'BERONICA SERVIN LEYVA', importe_con_iva: 1234.5,
  cuando: '2026-12-03T18:30:00.000Z', limite: 50000, comprometido: 6563.44,
  estado: 'escrito', avisado_at: null, visto_at: null, visto_by: null, ...o,
});

describe('[GP.A.3.c] a quién le llega el correo', () => {
  it('toma el correo de quien lo tiene capturado, en minúsculas y sin repetir', () => {
    const d = destinatariosDelAviso([
      { username: 'a', nombre: 'Ana', email: 'Ana@megadulces.com.mx' },
      { username: 'b', nombre: 'Beto', email: 'ana@megadulces.com.mx' },
    ]);
    expect(d.correos).toEqual(['ana@megadulces.com.mx']);
  });

  it('⭐⭐ quien NO tiene correo no desaparece: sale por su nombre en `sin_correo`', () => {
    // El caso real: medido en prod el 2026-12-03, las dos personas de Crédito y cobranza están así.
    const d = destinatariosDelAviso([
      { username: 'gloria_vera', nombre: 'Gloria Anzbeth Vera Sánchez', email: null },
      { username: 'paula_alanis', nombre: 'Paula Lissett Alanis Chavez', email: '' },
    ]);
    expect(d.correos).toEqual([]);
    expect(d.sin_correo).toEqual(['Gloria Anzbeth Vera Sánchez', 'Paula Lissett Alanis Chavez']);
  });

  it('⛔ CONTROL NEGATIVO: con todos los correos capturados, `sin_correo` queda vacío', () => {
    const d = destinatariosDelAviso([{ username: 'a', nombre: 'Ana', email: 'ana@megadulces.com.mx' }]);
    expect(d.sin_correo).toEqual([]);
  });

  it('⛔ un correo mal escrito NO cuenta como destinatario: cuenta como «sin correo»', () => {
    const d = destinatariosDelAviso([{ username: 'a', nombre: 'Ana', email: 'ana(arroba)megadulces' }]);
    expect(d.correos).toEqual([]);
    expect(d.sin_correo).toEqual(['Ana']);
  });

  it('⭐ el parámetro `extra` deja avisar HOY, sin esperar a que alguien capture 12 correos', () => {
    const d = destinatariosDelAviso(
      [{ username: 'gloria_vera', nombre: 'Gloria', email: null }],
      ['credito@megadulces.com.mx', '  Cobranza@megadulces.com.mx  '],
    );
    expect(d.correos).toEqual(['cobranza@megadulces.com.mx', 'credito@megadulces.com.mx']);
    // ⛔ Y aun así se sigue diciendo quién no lo tiene: el parámetro es un parche, no un arreglo.
    expect(d.sin_correo).toEqual(['Gloria']);
  });

  it('⛔ basura en el parámetro no se cuela como destinatario', () => {
    const d = destinatariosDelAviso([], ['', '   ', 'no-es-un-correo']);
    expect(d.correos).toEqual([]);
  });

  it('quien no tiene nombre capturado sale por su usuario, no como vacío', () => {
    const d = destinatariosDelAviso([{ username: 'superoot', nombre: null, email: null }]);
    expect(d.sin_correo).toEqual(['superoot']);
  });
});

describe('[GP.A.3.c] qué dice el aviso', () => {
  it('⛔ el asunto dice cuántos, cuánto y CON IVA (todo monto dice si lleva impuestos)', () => {
    const a = armarAvisoAutomatico([ped({ importe_con_iva: 1000 }), ped({ id: 'a2', importe_con_iva: 500 })]);
    expect(a.asunto).toContain('2 pedidos');
    expect(a.asunto).toContain('con IVA');
    expect(a.asunto).toContain('1,500.00');
  });

  it('con un solo pedido el asunto habla en singular', () => {
    expect(armarAvisoAutomatico([ped()]).asunto).toContain('1 pedido');
  });

  it('⭐ el renglón trae lo que hace falta para decidir si se regresa: cliente, importe y contra qué límite pasó', () => {
    const a = armarAvisoAutomatico([ped()]);
    expect(a.texto).toContain('BERONICA SERVIN LEYVA');
    expect(a.texto).toContain('C1013');
    expect(a.texto).toContain('1,234.50');
    expect(a.texto).toContain('50,000.00');   // el límite
    expect(a.texto).toContain('6,563.44');    // lo que ya debía
    expect(a.texto).toContain('1-0004706');   // el folio, sin los espacios de Kepler
  });

  it('⛔ un límite que la regla no vio se dice «sin dato», NO se dibuja como cero (ADR-056)', () => {
    const a = armarAvisoAutomatico([ped({ limite: null })]);
    expect(a.texto).toContain('sin dato');
    expect(a.texto).not.toMatch(/límite \$0\.00/);
  });

  it('⛔ el aviso dice que se puede REGRESAR: un aviso sin acción es sólo ruido', () => {
    expect(armarAvisoAutomatico([ped()]).texto).toContain('regresar');
  });

  it('la liga a la pantalla entra si la hay, y no inventa una si no', () => {
    expect(armarAvisoAutomatico([ped()], 'https://x/finanzas/por-autorizar').texto).toContain('https://x/finanzas/por-autorizar');
    expect(armarAvisoAutomatico([ped()]).html).not.toContain('<a href');
  });

  it('⛔ el nombre del cliente se ESCAPA: un «&» en el padrón no puede romper el correo', () => {
    const a = armarAvisoAutomatico([ped({ cliente_nombre: 'DULCES <A&B> "SA"' })]);
    expect(a.html).toContain('DULCES &lt;A&amp;B&gt; &quot;SA&quot;');
    expect(a.html).not.toContain('<A&B>');
  });

  it('un cliente sin nombre en el padrón sale por su clave, no en blanco', () => {
    expect(armarAvisoAutomatico([ped({ cliente_nombre: null })]).texto).toContain('C1013');
  });

  it('⛔ el asunto nombra TODAS las sucursales de la tanda, no sólo la primera', () => {
    const a = armarAvisoAutomatico([ped({ sucursal: '08' }), ped({ id: 'a2', sucursal: '01' })]);
    expect(a.asunto).toContain('01, 08');
    expect(a.asunto).toContain('sucursales');
  });
});
