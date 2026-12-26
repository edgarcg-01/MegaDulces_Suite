/**
 * `[MCP.70]` La cajera siempre sabe si un pedido quedó cobrado en Kepler (anexo TK §18).
 *  · D-70.1: si falla el paso que guarda, se vuelve a preguntar por la marca antes de contestar «no se cobró».
 *  · D-70.3: lo que Kepler rechazaría después de confirmar y se sabe sin preguntarle, se dice antes.
 */
import { resultadoDeUnFalloAlGuardar } from './kepler-ticket-preventa-sink.adapter';
import { motivoDelRenglonSinKepler } from './ticket-kepler.armador';

describe('[MCP.70] D-70.1 un fallo al guardar no se contesta como «no se cobró» sin preguntar', () => {
  const corte = 'Connection terminated unexpectedly';

  it('Kepler sí lo guardó: contesta ya_estaba con el folio, para que el servicio lo ligue', async () => {
    expect(await resultadoDeUnFalloAlGuardar(corte, async () => '01UD1004-0004013'))
      .toEqual({ estado: 'ya_estaba', folioDigital: '01UD1004-0004013' });
  });

  it('Kepler no lo tiene: el rechazo de siempre, reintentable por ser de conexión', async () => {
    expect(await resultadoDeUnFalloAlGuardar(corte, async () => null))
      .toEqual({ estado: 'rechazado', motivos: [corte], reintentable: true });
  });

  it('un fallo que no es de conexión y no dejó nada: no reintentable, como antes', async () => {
    const r = await resultadoDeUnFalloAlGuardar('Saldo de 83400: kdil tocó 0 y kdik 1 filas; se esperaba 1 y 1', async () => null);
    expect(r).toMatchObject({ estado: 'rechazado', reintentable: false });
  });

  it('NEGATIVO: si tampoco se pudo preguntar, NO dice «no se cobró»: dice que no se sabe', async () => {
    const r = await resultadoDeUnFalloAlGuardar(corte, async () => { throw new Error('ECONNREFUSED'); });
    expect(r.estado).toBe('rechazado');
    const motivo = r.estado === 'rechazado' ? r.motivos.join(' ') : '';
    expect(motivo).toContain('No se sabe si quedó cobrado');
    expect(motivo).toContain('no se escribe otro');
  });
});

describe('[MCP.70] D-70.3 lo que Kepler rechazaría, antes de confirmar', () => {
  it('un importe que se forma con precio a dos decimales pasa', () => {
    expect(motivoDelRenglonSinKepler('83400', 3, 18.63)).toBeNull();
  });
  it('un importe que no sale a dos decimales se dice', () => {
    expect(motivoDelRenglonSinKepler('83400', 3, 10)).toContain('no se forma con un precio a dos decimales');
  });
  it('importe en 0 o cantidad inválida se dicen', () => {
    expect(motivoDelRenglonSinKepler('83400', 1, 0)).toContain('importe inválido');
    expect(motivoDelRenglonSinKepler('83400', 0, 5)).toContain('cantidad inválida');
    expect(motivoDelRenglonSinKepler('83400', 1.2345, 5)).toContain('3 decimales');
  });
});
