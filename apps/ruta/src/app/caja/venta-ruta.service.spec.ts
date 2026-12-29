import { beforeEach, describe, expect, it } from 'vitest';
import { mundo, prender, type Mundo } from './prueba-caja-ruta';

const PZA = '7501000000011', CJA = '7501000000012', CHICLE = '7501000000028', VARIOS = '7501000000099', GRANEL = '7501000000042';
let m: Mundo;
const eventos = async () => (await m.almacen.desdeElUltimo([])) as unknown as { kind: string; payload: Record<string, any>; }[];
const tickets = async () => (await eventos()).filter((e) => e.kind === 'ticket_cerrado');
beforeEach(() => { localStorage.clear(); m = mundo(); });
async function vendiendo() { const v = await prender(m); if (v.vista() === 'empezar') await v.empezarDia({ '200': 2 }); return v; }

describe('[RD.CAJA.2] el día y la venta', () => {
  it('empieza el día, vende, cobra y da el cambio; queda en el libro', async () => {
    const v = await prender(m);
    expect(v.vista()).toBe('empezar');
    await v.empezarDia({ '200': 2 });
    expect(v.vista()).toBe('vender');
    expect((await eventos())[0].payload).toMatchObject({ practica: true, fondo: 400 });
    await v.leer(PZA); await v.leer(PZA); await v.leer(CJA);
    expect(v.totales().total).toBe(110);
    await v.cobrarEfectivo(200);
    expect(v.vista()).toBe('cobrado');
    expect(v.cobrada()).toMatchObject({ folio: 'P-000001', total: 110, recibido: 200, cambio: 90, entrega: { medio: 'qr' } });
    expect(await tickets()).toHaveLength(1);
    expect(v.guardadas()).toBe(1);
    v.siguienteVenta();
    expect(v.lineas()).toEqual([]); expect(v.folio()).toBe('P-000002');
  });
  it('dos toques seguidos en «Cobrar» asientan una sola venta', async () => {
    const v = await vendiendo(); await v.leer(PZA);
    await Promise.all([v.cobrarEfectivo(10), v.cobrarEfectivo(10)]);
    expect(await tickets()).toHaveLength(1);
  });
  it('no cobra de menos, ni transferencia sin referencia, ni un ticket vacío', async () => {
    const v = await vendiendo();
    await v.cobrarEfectivo(100); expect(await tickets()).toHaveLength(0);
    await v.leer(PZA); await v.cobrarEfectivo(9); expect(v.aviso()?.texto).toContain('Faltan');
    await v.cobrarTransferencia(''); expect(await tickets()).toHaveLength(0);
    await v.cobrarTransferencia('ABC123456'); expect(await tickets()).toHaveLength(1);
    expect(v.cobrada()).toMatchObject({ forma: 'Transferencia', cambio: 0 });
  });
  it('si el equipo no guarda, no dice «cobrado» y el ticket sigue', async () => {
    const v = await vendiendo(); await v.leer(PZA); v.ir('cobrar');
    const original = m.almacen.agregar.bind(m.almacen);
    (m.almacen as any).agregar = () => Promise.reject(new Error('disco lleno'));
    await v.cobrarEfectivo(10);
    expect(v.vista()).toBe('cobrar'); expect(v.cobrada()).toBeNull(); expect(v.lineas()).toHaveLength(1); expect(v.aviso()?.tipo).toBe('error');
    (m.almacen as any).agregar = original;
    await v.cobrarEfectivo(10); expect(await tickets()).toHaveLength(1);
  });
  it('nada queda registrado en la central: la caja nunca sale de práctica', async () => {
    await vendiendo();
    expect(await m.almacen.identidad()).toMatchObject({ warehouse_code: '01', registrada: false });
  });
});

describe('[RD.CAJA.2] se apaga el equipo', () => {
  it('a media venta: vuelve el mismo ticket, con su folio y su cliente', async () => {
    const v = await vendiendo(); await v.leer(PZA); await v.leer(CHICLE);
    v.elegirCliente(v.clientes()[1]);
    const folio = v.folio();
    const w = await prender(m);
    expect(w.vista()).toBe('vender'); expect(w.folio()).toBe(folio);
    expect(w.lineas().map((l) => l.codigo)).toEqual(['A1', 'B2']); expect(w.cliente()?.nombre).toBe('Dulcería Dos');
    expect(w.aviso()?.texto).toContain('Se recuperó');
    await w.cobrarEfectivo(20); expect(await tickets()).toHaveLength(1);
  });
  it('justo después de cobrar: lo ya asentado no vuelve ni se cobra otra vez', async () => {
    const v = await vendiendo(); await v.leer(PZA);
    const clave = Object.keys(localStorage).find((k) => k.includes('ticket-en-curso'))!, guardado = localStorage.getItem(clave)!;
    await v.cobrarEfectivo(10);
    localStorage.setItem(clave, guardado);
    const w = await prender(m);
    expect(w.lineas()).toEqual([]); expect(w.folio()).toBe('P-000002'); expect(await tickets()).toHaveLength(1);
  });
  it('sin señal al prender vende igual, y se imprime', async () => {
    await vendiendo(); m.offline.set(true);
    const w = await prender(m);
    expect(w.vista()).toBe('vender'); await w.leer(PZA); await w.cobrarEfectivo(10);
    expect(w.cobrada()?.entrega).toEqual({ medio: 'papel', termina: null });
  });
  it('sin precios guardados no deja vender y dice qué hacer', async () => { m.conCopia = false; const v = await prender(m); expect(v.vista()).toBe('detenida'); expect(v.motivoDetenida()).toContain('Conéctate'); });
  it('el día abierto de otra persona no se toca', async () => { await vendiendo(); m.usuario = 'otro'; const w = await prender(m); expect(w.vista()).toBe('detenida'); expect(w.motivoDetenida()).toContain('VENDE21'); });
});

describe('[RD.CAJA.2] lo que lee el lector', () => {
  it.each([['7509999999999', 'No se encontró'], ['7501000000059', 'impuestos'], ['7501000000066', 'promoción'], ['7501000000073', 'no tiene precio'], ['1.5*' + PZA, 'sin decimales']])('%s no entra y dice por qué', async (c, dice) => {
    const v = await vendiendo(); await v.leer(c);
    expect(v.lineas()).toEqual([]); expect(v.aviso()?.texto).toContain(dice);
  });
  it('un código de dos productos se elige en pantalla', async () => { const v = await vendiendo(); await v.leer(VARIOS); expect(v.vista()).toBe('buscar'); expect(v.hallados()?.length).toBe(2); expect(v.aviso()?.texto).toContain('varios'); });
  it('a granel pide el peso, y pregunta si parecen gramos', async () => {
    const v = await vendiendo(); await v.leer(GRANEL); expect(v.vista()).toBe('cantidad');
    v.ponerCantidad(850); expect(v.aviso()?.texto).toContain('gramos'); expect(v.lineas()).toEqual([]);
    v.ponerCantidad(0.85); expect(v.totales().total).toBe(68);
  });
  it('dos lecturas seguidas entran las dos, en orden', async () => { m.demora = 15; const v = await vendiendo(); await Promise.all([v.leer(PZA), v.leer(CHICLE)]); expect(v.lineas().map((l) => l.codigo)).toEqual(['A1', 'B2']); });
  it('lo que se escanea mientras se guarda un cobro no se pierde en silencio', async () => {
    const v = await vendiendo(); await v.leer(PZA);
    const cobro = v.cobrarEfectivo(10), lectura = v.leer(CHICLE);
    await Promise.all([cobro, lectura]);
    const enTicket = v.lineas().some((l) => l.codigo === 'B2'), avisado = v.aviso()?.texto.includes('no entró');
    expect(enTicket || avisado).toBe(true); expect((await tickets())[0].payload['total_con_impuestos']).toBe(10);
  });
});

describe('[RD.CAJA.2] corregir y cantidad', () => {
  it('recién escaneado se quita y queda anotado', async () => {
    const v = await vendiendo(); await v.leer(PZA); await v.leer(PZA); await v.corregir(0);
    expect(v.lineas()[0].cantidad).toBe(1); expect((await eventos()).some((e) => e.kind === 'renglon_quitado')).toBe(true);
  });
  // [RD.CAJA.3] En el paso 2 bajar estaba prohibido; ahora se puede, con motivo.
  it('la cantidad sube sola; para bajarla pide el motivo y mientras no cambia', async () => {
    const v = await vendiendo(); await v.leer(PZA); v.pedirCantidad(0, v.lineas()[0]);
    v.ponerCantidad(5); expect(v.lineas()[0].cantidad).toBe(5);
    v.pedirCantidad(0, v.lineas()[0]); v.ponerCantidad(2); expect(v.lineas()[0].cantidad).toBe(5);
    expect(v.vista()).toBe('quitar'); expect(v.porQuitar()).toEqual({ que: 'renglon', indice: 0, quedan: 2 });
  });
});

describe('[RD.CAJA.2] cliente y WhatsApp', () => {
  it('se le pregunta una vez y el equipo lo recuerda', async () => {
    const v = await vendiendo(); expect(v.clientes()[0].permiso).toBeNull();
    v.responderPermiso(v.clientes()[0], true); await v.leer(PZA); await v.cobrarEfectivo(10);
    expect(v.cobrada()?.entrega).toEqual({ medio: 'whatsapp', termina: '4567' });
    expect((await prender(m)).clientes()[0].permiso).toBe(true);
  });
  it('cliente nuevo: revisa el número y no manda sin permiso', async () => {
    const v = await vendiendo();
    expect(v.clienteNuevo('', '', false)).toContain('nombre'); expect(v.clienteNuevo('Tienda', '123', true)).toContain('10 dígitos');
    expect(v.clienteNuevo('Tienda', '4431112233', false)).toBeNull(); await v.leer(PZA); await v.cobrarEfectivo(10);
    expect(v.cobrada()?.entrega).toEqual({ medio: 'qr' });
  });
  it('si no cargan los clientes, lo dice y se puede vender', async () => { m.clientesFallan = true; const v = await vendiendo(); expect(v.clientesFallo()).toBe(true); await v.leer(PZA); await v.cobrarEfectivo(10); expect(await tickets()).toHaveLength(1); });
});
