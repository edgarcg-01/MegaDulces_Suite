import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mundo, prender, type Mundo } from './prueba-caja-ruta';

/** Precios inventados: pieza $10.00, caja $90.00, chicle $5.50, granel $80.00 el kilo. Los importes esperados van a mano. */
const PZA = '7501000000011', CJA = '7501000000012', CHICLE = '7501000000028', GRANEL = '7501000000042';
let m: Mundo;
type Ev = { kind: string; actor: string; authorized_by: string | null; payload: Record<string, any> };
const eventos = async () => (await m.almacen.desdeElUltimo([])) as unknown as Ev[];
const de = async (kind: string) => (await eventos()).filter((e) => e.kind === kind);
beforeEach(() => { localStorage.clear(); m = mundo(); });
/** Abre con $400.00 de fondo (dos de $200). */
async function vendiendo() { const v = await prender(m); if (v.vista() === 'empezar') await v.empezarDia({ '200': 2 }); return v; }
type V = Awaited<ReturnType<typeof vendiendo>>;
const vender = async (v: V, codigos: string[], paga: number | string) => {
  for (const c of codigos) await v.leer(c);
  if (typeof paga === 'number') await v.cobrarEfectivo(paga); else await v.cobrarTransferencia(paga);
  expect(v.vista()).toBe('cobrado'); v.siguienteVenta();
};
const sinDisco = () => { const o = m.almacen.agregar.bind(m.almacen); (m.almacen as any).agregar = () => Promise.reject(new Error('disco lleno')); return () => { (m.almacen as any).agregar = o; }; };

describe('[RD.CAJA.3] quitar con motivo', () => {
  it('quita el renglón: sale del total, queda tachado con su motivo y va al libro sin decir que alguien autorizó', async () => {
    const v = await vendiendo(); await v.leer(PZA); await v.leer(CJA);
    v.pedirQuitar(0); expect(v.totalSin(v.porQuitar()!)).toBe(90);
    await v.quitar('El cliente ya no lo quiere');
    expect(v.vista()).toBe('vender'); expect(v.totales().total).toBe(90);
    expect(v.lineas()[0].quitado).toEqual({ motivo: 'El cliente ya no lo quiere', quien: 'VENDE21' });
    const [e] = await de('renglon_quitado');
    expect(e).toMatchObject({ actor: 'VENDE21', authorized_by: null, payload: { accion: 'quitar', motivo: 'El cliente ya no lo quiere', autorizacion: 'sin_supervisor', folio: 'P-000001', renglon: { cantidad: 1, importe_con_impuestos: 10 } } });
  });
  it('baja de 5 a 2: al libro van las 3 que salieron, no las 5', async () => {
    const v = await vendiendo(); await v.leer('5*' + PZA); v.pedirQuitar(0, 2);
    expect(v.totalSin(v.porQuitar()!)).toBe(20); await v.quitar('Se escaneó de más');
    expect(v.lineas()[0]).toMatchObject({ cantidad: 2, quitado: null }); expect(v.totales().total).toBe(20);
    expect((await de('renglon_quitado'))[0].payload['renglon']).toMatchObject({ cantidad: 3, precio_con_impuestos: 10, importe_con_impuestos: 30 });
  });
  it('a granel baja el peso', async () => {
    const v = await vendiendo(); await v.leer('1.5*' + GRANEL); v.pedirCantidad(0, v.lineas()[0]); v.ponerCantidad(1);
    await v.quitar('Se escaneó de más'); expect(v.totales().total).toBe(80); expect((await de('renglon_quitado'))[0].payload['renglon'].cantidad).toBe(0.5);
  });
  it('el «−»: recién escaneado corrige sin motivo; pasados los 15 segundos lo pide', async () => {
    const v = await vendiendo(); await v.leer('3*' + PZA);
    v.menos(0); await vi.waitFor(() => expect(v.lineas()[0].cantidad).toBe(2)); expect(v.vista()).toBe('vender');
    const ahora = Date.now(); vi.spyOn(Date, 'now').mockReturnValue(ahora + 16_000);
    try { await v.leer(CHICLE); v.menos(0); expect(v.vista()).toBe('quitar'); expect(v.porQuitar()).toMatchObject({ indice: 0, quedan: 1 }); expect(v.lineas()[0].cantidad).toBe(2); } finally { vi.restoreAllMocks(); }
  });
  it('sin motivo no quita; dos toques anotan uno; si no se guarda, el ticket sigue igual', async () => {
    const v = await vendiendo(); await v.leer(PZA); await v.leer(CHICLE); v.pedirQuitar(0);
    await v.quitar(''); expect(await de('renglon_quitado')).toHaveLength(0);
    const volver = sinDisco(); await v.quitar('Se escaneó de más'); expect(v.totales().total).toBe(15.5); expect(v.vista()).toBe('quitar'); expect(v.aviso()?.tipo).toBe('error'); volver();
    await Promise.all([v.quitar('Se escaneó de más'), v.quitar('Se escaneó de más')]);
    expect(await de('renglon_quitado')).toHaveLength(1); expect(v.totales().total).toBe(5.5);
  });
  it('lo quitado sigue quitado al apagar y prender', async () => {
    const v = await vendiendo(); await v.leer(PZA); await v.leer(CHICLE); v.pedirQuitar(0); await v.quitar('Se escaneó de más');
    expect((await prender(m)).totales().total).toBe(5.5);
  });
});

describe('[RD.CAJA.3] cancelar el ticket', () => {
  it('queda en el libro con su importe, no cuenta como venta y sigue el siguiente folio', async () => {
    const v = await vendiendo(); await v.leer(PZA); await v.leer(CHICLE); v.pedirCancelar(); await v.quitar('El cliente ya no lo quiere');
    expect((await de('ticket_cancelado'))[0].payload).toMatchObject({ folio: 'P-000001', total_con_impuestos: 15.5, autorizacion: 'sin_supervisor', motivo: 'El cliente ya no lo quiere' });
    expect(v.lineas()).toEqual([]); expect(v.folio()).toBe('P-000002'); expect(v.guardadas()).toBe(0); expect((await prender(m)).lineas()).toEqual([]);
  });
  it('un ticket que otra ventana ya cobró no se cobra otra vez', async () => {
    const v = await vendiendo(); await v.leer(PZA); const w = await prender(m); await w.cobrarEfectivo(10);
    await v.cobrarEfectivo(10); expect(await de('ticket_cerrado')).toHaveLength(1); expect(v.aviso()?.texto).toContain('No se cobró otra vez');
  });
  it('un ticket que otra ventana ya cobró no se cancela', async () => {
    const v = await vendiendo(); await v.leer(PZA);
    const clave = Object.keys(localStorage).find((k) => k.includes('ticket-en-curso'))!, guardado = localStorage.getItem(clave)!;
    const almacen = m.almacen; // la otra ventana: mismo libro, mismo ticket
    localStorage.setItem(clave, guardado); m = { ...m, almacen }; const w = await prender(m); await w.cobrarEfectivo(10);
    v.pedirCancelar(); await v.quitar('El cliente ya no lo quiere');
    expect(await de('ticket_cancelado')).toHaveLength(0); expect(v.aviso()?.texto).toContain('ya estaba cobrado');
  });
});

describe('[RD.CAJA.3] devolver', () => {
  it('efectivo: regresa lo cobrado, queda pendiente del supervisor y el ticket no se devuelve dos veces', async () => {
    const v = await vendiendo(); await vender(v, [PZA, CHICLE], 50);
    v.verTickets(); const t = v.tickets()[0]; v.pedirDevolver(t); expect(v.vista()).toBe('devolver');
    await v.devolver(''); expect(await de('ticket_devuelto')).toHaveLength(0);
    await Promise.all([v.devolver('El cliente lo regresa'), v.devolver('El cliente lo regresa')]);
    const d = await de('ticket_devuelto');
    expect(d).toHaveLength(1); expect(d[0]).toMatchObject({ authorized_by: null, payload: { folio: 'P-000001', efectivo: 15.5, total_con_impuestos: 15.5, autorizacion: 'pendiente_supervisor' } });
    expect(v.aviso()?.texto).toContain('Regresa $15.50 en efectivo'); expect(v.devueltos()).toHaveLength(1);
    v.porDevolver.set(t); await v.devolver('El cliente lo regresa');
    expect(await de('ticket_devuelto')).toHaveLength(1); expect(v.aviso()?.texto).toContain('ya se devolvió');
  });
  it('transferencia: dice que no se regrese efectivo', async () => {
    const v = await vendiendo(); await vender(v, [CJA], 'ABC123456'); v.pedirDevolver(v.tickets()[0]); await v.devolver('Se cobró mal');
    expect((await de('ticket_devuelto'))[0].payload['efectivo']).toBe(0); expect(v.aviso()?.texto).toContain('No regreses efectivo');
  });
  it('si no se guarda, avisa que todavía no se regrese el dinero', async () => {
    const v = await vendiendo(); await vender(v, [PZA], 10); v.pedirDevolver(v.tickets()[0]); const volver = sinDisco();
    await v.devolver('Se cobró mal'); expect(v.aviso()?.texto).toContain('No regreses el dinero'); expect(v.vista()).toBe('devolver'); volver();
  });
});

describe('[RD.CAJA.3] el corte', () => {
  it('lo esperado es fondo + efectivo − devuelto; ni la transferencia ni lo cancelado cuentan', async () => {
    const v = await vendiendo();                                  // fondo 400.00
    await vender(v, [CJA], 100);                                  // + 90.00 en efectivo
    await vender(v, [PZA, PZA], 20);                              // + 20.00, que se devuelve
    await vender(v, [CJA], 'ABC123456');                          // transferencia: 0
    await v.leer(PZA); v.pedirCancelar(); await v.quitar('El cliente ya no lo quiere'); // cancelado: 0
    v.pedirDevolver(v.tickets().find((t) => t.total === 20)!); await v.devolver('El cliente lo regresa');
    v.abrirCorte(); expect(v.vista()).toBe('corte');
    v.contar({ '200': 2, '50': 1, '20': 1 });                     // cuenta 470.00: faltan 20.00
    await v.entregarCorte();
    expect((await de('corte'))[0]).toMatchObject({ actor: 'VENDE21', payload: { cajera: 'VENDE21', contado: 470, esperado: 490, diferencia: -20, denominations: { '200': 2, '50': 1, '20': 1 } } });
    expect(v.vista()).toBe('entregado'); expect(v.turno()).toBeNull(); expect(v.corte()?.contado).toBe(470);
  });
  it('con un ticket sin cobrar no abre el corte', async () => {
    const v = await vendiendo(); await v.leer(PZA); v.abrirCorte(); expect(v.vista()).toBe('vender'); expect(v.aviso()?.texto).toContain('sin cobrar');
    await v.entregarCorte(); expect(await de('corte')).toHaveLength(0);
  });
  it('dos toques entregan un corte; si no se guarda, el día y el conteo siguen', async () => {
    const v = await vendiendo(); v.abrirCorte(); v.contar({ '200': 2 }); v.ir('entregar'); const volver = sinDisco();
    await v.entregarCorte(); expect(v.vista()).toBe('entregar'); expect(v.turno()).not.toBeNull(); expect(v.conteo()).toEqual({ '200': 2 }); volver();
    await Promise.all([v.entregarCorte(), v.entregarCorte()]); expect(await de('corte')).toHaveLength(1);
  });
  it('apagar a medio conteo no lo pierde; el del día anterior no se hereda', async () => {
    const v = await vendiendo(); v.contar({ '500': 3 });
    const w = await prender(m); expect(w.conteo()).toEqual({ '500': 3 }); await w.entregarCorte();
    const x = await prender(m); expect(x.vista()).toBe('empezar'); expect(x.corte()?.contado).toBe(1500);
    await x.empezarDia({}); expect(x.conteo()).toEqual({}); expect((await prender(m)).conteo()).toEqual({});
  });
  it('cerrado el día no entra producto, no se cobra y lo de ayer no se devuelve', async () => {
    const v = await vendiendo(); await vender(v, [PZA], 10); const t = v.tickets()[0]; await v.entregarCorte();
    await v.leer(PZA); expect(v.lineas()).toEqual([]); expect(v.aviso()?.texto).toContain('no está abierto');
    v.porDevolver.set(t); await v.devolver('Se cobró mal'); expect(await de('ticket_devuelto')).toHaveLength(0); expect(v.aviso()?.texto).toContain('ya se cerró');
  });
  it('avisa si el día abierto es de otra fecha', async () => {
    const v = await vendiendo(); expect(v.diaViejo()).toBeNull();
    v.turno.update((t) => ({ ...t!, abierto_at: '2026-01-05T23:30:00-06:00' })); expect(v.diaViejo()).toBe('05/01/2026');
  });
});

describe('[RD.CAJA.5] quien supervisa recibe', () => {
  const conDevuelto = async () => { const v = await vendiendo(); await vender(v, [PZA], 10); await vender(v, [CHICLE], 5.5); for (const t of [...v.tickets()]) { v.pedirDevolver(t); await v.devolver('Se cobró mal'); } v.abrirCorte(); v.contar({ '200': 2 }); return v; };
  const corte = async () => (await de('corte')).at(-1)!;

  it('con su PIN: queda quién recibió, de qué ruta es y qué mercancía vio', async () => {
    const v = await conDevuelto(); const [uno] = v.tickets(); v.marcarVista(uno.ticket_id);
    await v.recibirCorte('480913'); expect(v.vista()).toBe('entregado');
    expect(await corte()).toMatchObject({ authorized_by: 'SUPER1', payload: { canal: 'ruta', ruta: 'Ruta 21', autorizacion: 'pin' } });
    expect((await corte()).payload['devoluciones'].map((d: any) => [d.folio, d.recibida]).sort()).toEqual([['P-000001', false], ['P-000002', true]]);
    expect(v.corte()?.recibio).toBe('SUPER1');
  });
  it.each([['123456', 'no es de nadie'], ['7501', 'no es un PIN'], [PZA, 'no es un PIN'], ['MDA1ROTO', 'no se leyó completo']])('«%s» no recibe nada', async (t, dice) => {
    const v = await conDevuelto(); await v.recibirCorte(t); expect(v.aviso()?.texto).toContain(dice); expect(await de('corte')).toHaveLength(0); expect(v.turno()).not.toBeNull();
  });
  it('sin señal, un PIN de seis números pasa y queda «sin comprobar»; un producto escaneado no', async () => {
    const v = await conDevuelto(); m.offline.set(true); await v.recibirCorte(PZA); expect(await de('corte')).toHaveLength(0);
    await v.recibirCorte('111222'); expect(await corte()).toMatchObject({ authorized_by: null, payload: { autorizacion: 'pin_sin_validar' } }); expect(v.corte()?.recibio).toContain('sin comprobar');
  });
  it('con la sesión vencida un PIN no pasa: no es lo mismo que no tener señal', async () => {
    const v = await conDevuelto(); m.central.falla = 401; await v.recibirCorte('111222'); expect(await de('corte')).toHaveLength(0);
  });
  it('sin quien reciba se cierra, y lo dice: nadie vio la mercancía aunque se haya marcado', async () => {
    m.supervisor = null; const v = await conDevuelto(); v.marcarVista(v.tickets()[0].ticket_id);
    await v.recibirCorte('480913'); expect(v.aviso()?.texto).toContain('Nadie de esta sucursal'); expect(await de('corte')).toHaveLength(0);
    await v.entregarCorte(); expect(await corte()).toMatchObject({ authorized_by: null, payload: { autorizacion: 'pendiente_supervisor' } });
    expect((await corte()).payload['devoluciones'].every((d: any) => d.recibida === false)).toBe(true); expect(v.corte()?.recibio).toBeNull();
  });
  it('dos toques al recibir entregan un solo corte', async () => { const v = await conDevuelto(); await Promise.all([v.recibirCorte('480913'), v.recibirCorte('480913')]); expect(await de('corte')).toHaveLength(1); });
});
