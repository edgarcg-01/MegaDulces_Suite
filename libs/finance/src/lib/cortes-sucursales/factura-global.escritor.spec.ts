/**
 * `[CSU.GL.3.1]` El escritor de la factura global contra un Kepler simulado en 127.0.0.1 que habla su protocolo. Lo esperado sale de
 * la captura del 2026-12-14 (qué conexión, qué página, qué turnos y en qué orden), no de este código. Nada de esto toca un
 * Kepler real: el alta de verdad se ensaya en una copia (condición de Edgar, anexo TF §8i).
 */
import { createServer, type Server, type Socket } from 'node:net';
import {
  atributo, atributoDeCampo as a, campoKepler as v, desenmarcar, enmarcar, escribirMensaje, hijoKepler as hijo, leerMensaje, valorKepler as valor,
  type ConsultaKepler, type KHijo, type KMensaje, type KNodo,
} from '@megadulces/platform-core';

import { armarDias, type HechosTicketFacturaGlobal } from './factura-global';
import { encabezadoFacturaGlobal } from './factura-global.encabezado';
import {
  concluirFacturaGlobal, llaveDeTicket, pedirFacturaGlobal, prepararFacturaGlobal, ticketsDeLaGlobal,
  type ContextoFacturaGlobal, type GlobalEnKepler, type GlobalPreparada, type PeticionFacturaGlobal, type RespuestaFacturaGlobal,
} from './factura-global.escritor';
import { pedidoDe } from './factura-global.pedido';

const DIA = '2026-12-14';
const folio = (n: number) => String(n).padStart(7, '0');

interface Ticket { caja: string; folio: string; estado: string; precio: number; cliente?: string }
/** Un Kepler de mentira: su base y su servidor leen lo mismo, y `DocNew` la cambia. */
class KeplerFalso {
  tickets: Ticket[] = [];
  globales: GlobalEnKepler[] = [];
  contador = 122;
  cajaAbierta = '';
  /** Qué hace con el alta: contestar que sí, rechazarla, callarse (la haya escrito o no) o contestar basura. */
  alta: 'ok' | 'rechaza' | 'escribe y calla' | 'calla' | 'sin ok' = 'ok';
  configuracion = '1';
  antesDeConfigurar: () => void = () => undefined;
  conexiones: { servicio: string; pagina: string; turnos: KMensaje['comandos'][] }[] = [];
  consultas = 0;
  private srv!: Server;
  private enchufes: Socket[] = [];
  puerto = 0;

  readonly pg: ConsultaKepler = {
    query: async (sql, params = []) => {
      this.consultas++;
      const filas = (rows: object[]) => ({ rows: rows as Record<string, unknown>[], rowCount: rows.length });
      if (/c4 = 6 AND h\.c9/.test(sql)) return filas(this.globales);
      if (/c4 = 10/.test(sql)) return filas(this.tickets.filter((t) => (params[2] as string[]).includes(t.estado)).map(({ caja, folio: f }) => ({ caja, folio: f })));
      if (/sqliov/.test(sql)) return filas(params[0] === 'KFUD0601.04' ? [{ c4: `${this.contador}` }] : []);
      if (/max\(c6/.test(sql)) return filas([{ m: this.contador }]);
      throw new Error(`consulta no esperada: ${sql}`);
    },
  };

  async abrir(): Promise<void> {
    this.srv = createServer((c) => {
      this.enchufes.push(c);
      let buf = Buffer.alloc(0);
      let con: KeplerFalso['conexiones'][number] | undefined;
      c.on('error', () => undefined);
      c.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        const r = desenmarcar(new Uint8Array(buf));
        if (!r) return;
        buf = Buffer.alloc(0);
        let m: KMensaje;
        if (con) {
          // Los turnos que siguen llevan sólo comandos: se les pone una cabecera vacía para leerlos.
          m = leerMensaje(Buffer.concat([escribirMensaje({ servicio: '', marcas: [0, 0], cabecera: [], comandos: [] }), r.mensaje]));
        } else {
          m = leerMensaje(r.mensaje);
          con = { servicio: m.servicio, pagina: atributo({ nombre: '', valor: '', hijos: m.cabecera }, 'page') ?? '', turnos: [] };
          this.conexiones.push(con);
        }
        con.turnos.push(m.comandos);
        const hijos = m.comandos.flatMap((x) => this.contestar(x.nodo, con!.turnos.length === 1));
        if (hijos.includes(null)) return;
        c.write(enmarcar(escribirMensaje({ servicio: '', marcas: [0, 0], cabecera: hijos as KHijo[], comandos: [] }).slice(4)));
      });
    });
    await new Promise<void>((ok) => this.srv.listen(0, '127.0.0.1', () => ok()));
    this.puerto = (this.srv.address() as { port: number }).port;
  }
  cerrar(): void { this.srv.close(); }
  /** Cierra sin contestar, como se midió en la 08 (`cobro-docnew.escritor.ts`). */
  cortar(): void { for (const c of this.enchufes) c.end(); }

  private contestar(n: KNodo, primero: boolean): (KHijo | null)[] {
    const args = n.hijos.map((h) => (h.tipo === 'elm' ? h.nodo : undefined));
    const x = (i: number) => args[i]?.valor ?? '';
    if (n.nombre === 'open') return primero ? [] : [null];
    if (n.nombre === 'sp' && x(0) === 'k_doctosPrv') return [v('ok', '1', [a('code', '1'), a('mssg', 'connected')]), v('dat')];
    if (n.nombre === 'sp') {
      const t = this.tickets.find((q) => q.caja === x(6) && q.folio === x(7));
      if (!t) return [];
      const doc = `UD10${t.caja.padStart(2, '0')}-${t.folio}`;
      return [v(x(1), '', [
        v('k_moneda', 'PESOS'), v('k_fecha', DIA.replace(/-/g, '/')), v('k_clave', t.cliente ?? 'CONTADO'), v('k_monto', String(t.precio)), v('k_paridad', '1'), v('k_status', t.estado), v('k_docto', doc),
        v('k_mov', '', [v('r0', '', [v('k_parte', 'P1'), v('k_precio', String(t.precio)), v('k_iva', '0'), v('k_moneda', 'PESOS'), v('k_folPrv', t.folio), v('k_Q', '1'), v('k_QO', '1'), v('k_paridad', '1')])]),
      ])];
    }
    if (n.nombre === 'search') {
      const [alias, , , , ...resto] = x(0).split(',');
      if (alias.startsWith('dat2')) return [v(alias, '', [a('m16', '99'), v('ok', '1')])];
      if (alias.startsWith('cc')) return [v(alias, '', [a('c80', `9${resto[4].replace(/'/g, '')}`), v('ok', '1')])];
      const [, caja, apertura] = resto.map((q) => q.replace(/'/g, ''));
      return [v(alias, '', [a('z3', apertura), a('z4', caja === this.cajaAbierta ? '1' : '0'), v('ok', '1')])];
    }
    if (n.nombre === 'xsp' && x(1) === 'ObtenConfiguracion') {
      this.antesDeConfigurar();
      return [v('ok', '1'), v('resLib', '', [v('ok', this.configuracion)])];
    }
    if (n.nombre === 'xsp' && x(1) === 'DocNew') return this.darDeAlta(args[3]!);
    return [];
  }

  private darDeAlta(f: KNodo): (KHijo | null)[] {
    if (this.alta === 'rechaza') return [v('resLib', '', [v('ok', '0'), v('errStr', 'El certificado venció')])];
    if (this.alta === 'calla') return [null];
    const nuevo = folio(++this.contador);
    const lineas = hijo(f, 'k_mov')?.hijos ?? [];
    const folios = new Set(lineas.map((h) => (h.tipo === 'elm' ? valor(h.nodo, 'k_folPrv') : '')));
    // `[CSU.GL.6.2]` Como la consulta de verdad: la global dice qué tickets tomó (la caja, del ticket de ese folio).
    this.globales.push({ folio: nuevo, total: Number(valor(f, 'k_monto')).toFixed(2), tickets: folios.size, llaves: this.tickets.filter((t) => folios.has(t.folio)).map(llaveDeTicket) });
    for (const t of this.tickets) t.estado = 'F';
    if (this.alta === 'escribe y calla') return [null];
    if (this.alta === 'sin ok') return [v('resLib')];
    return [v('resLib', '', [
      v('KDMX', '', [v('CFDI', '', [v('resLibFEPr', '', [v('PACs', 'configuración que nadie debe ver')]), v('resLibFE', '', [v('tfd:TimbreFiscalDigital', '', [a('UUID', '00000000-aaaa-bbbb-cccc-000000000001')])])])]),
      v('resDoc', '', [v('ok', '1'), v('folio', nuevo), v('npoliza', '197')]), v('ok', '1'),
    ])];
  }
}

let k: KeplerFalso;
const ctx = (): ContextoFacturaGlobal => ({
  kepler: k.pg,
  sesion: { host: '127.0.0.1', puerto: k.puerto, usuario: 'SUITE', contrasena: 'P', rol: 'ROL', nombreUsuario: 'Suite' },
  encabezado: { nombreSucursal: 'PRUEBA', almacen: { codigo: '1', nombre: 'ALMACEN' }, cliente: { nombre: 'PUBLICO', agente: { codigo: '1', nombre: 'V' } }, regimenes: { '616': 'Sin obligaciones fiscales' } },
  hoy: '2026-12-15',
});
const peticion = (fuera: Ticket[] = []): PeticionFacturaGlobal => ({
  sucursal: '04', dia: DIA, fuera, tickets: k.tickets.filter((t) => !fuera.includes(t)).map((t) => ({ caja: t.caja, folio: t.folio, importe: t.precio })),
});
const preparada = async (p = peticion()): Promise<GlobalPreparada> => {
  const r = await prepararFacturaGlobal(ctx(), p);
  if (!r.ok) throw new Error(r.motivo);
  return r.valor;
};
const nombres = (c: KMensaje['comandos']) => c.map((x) => x.nodo.nombre).join(' ');
const altas = () => k.conexiones.flatMap((c) => c.turnos).filter((t) => t.some((x) => x.nodo.nombre === 'xsp' && x.nodo.hijos.some((h) => h.tipo === 'elm' && h.nodo.valor === 'DocNew'))).length;

beforeEach(async () => {
  k = new KeplerFalso();
  k.tickets = [1, 2, 3].map((n) => ({ caja: n === 3 ? '4' : '3', folio: folio(n), estado: 'N', precio: 10 * n }));
  await k.abrir();
});
afterEach(() => k.cerrar());

describe('[CSU.GL.3.1] preparar la global: sólo pregunta', () => {
  it('usa la conexión de consultas de la ventana, con sus turnos, y arma lo que suman los tickets', async () => {
    const g = await preparada();
    expect(k.conexiones.map((c) => [c.servicio, c.pagina])).toEqual([['Servicio7', 'md_FE4doc_prvGl.kpl']]);
    expect(k.conexiones[0].turnos.map(nombres)).toEqual(['open open sp exec', `${Array(3).fill('sp search search').join(' ')} exec`, 'search search exec']);
    expect([g.totales.total, g.renglones, g.folioPrevisto]).toEqual([60, 3, '0000123']);
    expect(altas()).toBe(0);
  });

  it('cientos de tickets van por partes y se juntan como si fuera un turno', async () => {
    k.tickets = Array.from({ length: 120 }, (_, n) => ({ caja: String(1 + (n % 3)), folio: folio(n + 1), estado: 'N', precio: 1 }));
    const g = await preparada();
    const pedidos = k.conexiones[0].turnos.slice(1, -1).map((t) => t.filter((x) => x.nodo.nombre === 'sp').map((x) => x.nodo.hijos.map((h) => (h.tipo === 'elm' ? h.nodo.valor : ''))));
    expect(pedidos.map((t) => [t.length, t[0][1], t[t.length - 1][1]])).toEqual([[50, 'dat0', 'dat49'], [50, 'dat50', 'dat99'], [20, 'dat100', 'dat119']]);
    // El almacén sólo viaja con el primer ticket de TODOS, como en la pantalla.
    expect(pedidos.flat().map((x) => x[8]).join('')).toBe('1');
    expect([g.renglones, g.totales.total]).toEqual([120, 120]);
  });

  it.each<[string, () => void, RegExp]>([
    ['el día ya tiene global', () => { k.globales = [{ folio: '0000100', total: '5.00', tickets: 1 }]; }, /ya tiene global en Kepler \(0000100\)/],
    ['Kepler tiene un ticket que la Suite no conoce', () => { k.tickets.push({ caja: '3', folio: folio(9), estado: 'A', precio: 1 }); }, /1 ticket de ese día que todavía no llega a la Suite \(3-0000009\)/],
    ['un ticket ya no está por facturar', () => { k.tickets[1].estado = 'F'; }, /1 ticket ya no está por facturar en Kepler \(3-0000002\)/],
    ['una caja sigue abierta', () => { k.cajaAbierta = '4'; }, /la caja 4 sigue abierta/],
    ['un ticket cambió de importe', () => { k.tickets[0].precio = 11; }, /facturaría 11\.00 y la Suite esperaba 10\.00/],
  ])('se niega si %s', async (_n, cambio, motivo) => {
    const p = peticion();
    cambio();
    expect(await prepararFacturaGlobal(ctx(), p)).toEqual({ ok: false, motivo: expect.stringMatching(motivo) });
  });

  it('un ticket que la regla deja fuera puede seguir por facturar en Kepler: se sabe de él y no entra', async () => {
    k.tickets[2].estado = 'A';
    expect((await preparada(peticion([k.tickets[2]]))).totales.total).toBe(30);
  });

  it('si el servidor no contesta, se dice y no se arma nada', async () => {
    const p = peticion();
    k.cerrar();
    // El mensaje de la red no llega a quien la pidió: va aparte, para la historia.
    expect(await prepararFacturaGlobal({ ...ctx(), sesion: { ...ctx().sesion, puerto: 1 } }, p)).toMatchObject({ ok: false, motivo: expect.stringMatching(/^Kepler no contestó al abrir[^:]*$/), detalle: expect.stringMatching(/./) });
  });
});

describe('[CSU.GL.3.1] pedir la global', () => {
  it('apagada no abre ni una conexión', async () => {
    const g = await preparada();
    k.conexiones = [];
    expect(await pedirFacturaGlobal(ctx(), g, { encendida: false })).toMatchObject({ estado: 'apagada' });
    expect(k.conexiones).toHaveLength(0);
  });

  it('el ensayo corre todo menos el alta', async () => {
    const g = await preparada();
    expect(await pedirFacturaGlobal(ctx(), g, { encendida: true, ensayo: true })).toMatchObject({ estado: 'ensayada' });
    expect([altas(), k.globales.length]).toEqual([0, 0]);
  });

  it('encendida: configuración, otra revisión y el alta, UNA vez, sin reinicio de por medio; devuelve folio, póliza y UUID', async () => {
    const g = await preparada();
    k.conexiones = [];
    const r = await pedirFacturaGlobal(ctx(), g, { encendida: true });
    // [CSU.GL.5.2] La respuesta falsa de Kepler no trae el CFDI timbrado: lo dice, sin valores.
    expect(r).toEqual({ estado: 'alta', folio: '0000123', uuid: '00000000-aaaa-bbbb-cccc-000000000001', poliza: '197', comprobante: { ok: false, falla: 'la respuesta no trae XMLsat' } });
    expect(k.conexiones.map((c) => [c.servicio, c.pagina, c.turnos.map(nombres).join(' | ')])).toEqual([
      ['Servicio80', 'md_fac_glob.kpl', 'xsp exec | xsp exec'],
      ['Servicio7', 'md_FE4doc_prvGl.kpl', `open open sp exec | ${Array(3).fill('sp search search').join(' ')} exec | search search exec`],
    ]);
    expect(altas()).toBe(1);
    expect(concluirFacturaGlobal(g, r, k.globales)).toEqual({ estado: 'escrita', folio: '0000123', uuid: '00000000-aaaa-bbbb-cccc-000000000001', poliza: '197', total: 60, avisos: [], sin_xml: 'la respuesta no trae XMLsat' });
  });

  it.each<[string, () => void, RegExp]>([
    ['alguien la timbró en Kepler mientras tanto', () => { k.globales = [{ folio: '0000123', total: '60.00', tickets: 3 }]; }, /ya tiene global/],
    ['un ticket se facturó aparte', () => { k.tickets[0].estado = 'F'; }, /ya no está por facturar/],
    ['el folio avanzó', () => { k.contador++; }, /cambiaron desde que se preparó/],
    ['Kepler no da la configuración', () => { k.configuracion = '0'; }, /no dio la configuración/],
  ])('no la manda si %s', async (_n, cambio, motivo) => {
    const g = await preparada();
    k.antesDeConfigurar = cambio;
    expect(await pedirFacturaGlobal(ctx(), g, { encendida: true })).toMatchObject({ estado: 'sin_enviar', motivo: expect.stringMatching(motivo) });
    expect(altas()).toBe(0);
  });

  it('un rechazo de Kepler llega con su motivo', async () => {
    const g = await preparada();
    k.alta = 'rechaza';
    const r = await pedirFacturaGlobal(ctx(), g, { encendida: true });
    expect(r).toEqual({ estado: 'rechazada', error: 'El certificado venció' });
    expect(concluirFacturaGlobal(g, r, k.globales)).toEqual({ estado: 'rechazada', error: 'El certificado venció' });
  });

  it('una respuesta sin resultado es incierta, no un éxito', async () => {
    const g = await preparada();
    k.alta = 'sin ok';
    expect(await pedirFacturaGlobal(ctx(), g, { encendida: true })).toMatchObject({ estado: 'incierta' });
  });

  it.each([['escribe y calla', 'escrita'], ['calla', 'en_duda']] as const)('si Kepler %s, lo que pasó lo dice su base: %s', async (alta, estado) => {
    const g = await preparada();
    k.alta = alta;
    const pedida = pedirFacturaGlobal(ctx(), g, { encendida: true });
    await vi.waitFor(() => expect(altas()).toBe(1));
    k.cortar();
    const r = await pedida;
    expect(r).toMatchObject({ estado: 'incierta' });
    expect(concluirFacturaGlobal(g, r, k.globales)).toMatchObject({ estado });
  });
});

describe('[CSU.GL.3.1] concluir: la base de Kepler es el testigo', () => {
  const g = { peticion: { sucursal: '04', dia: DIA, fuera: [], tickets: [1, 2].map((n) => ({ caja: '3', folio: folio(n), importe: 5 })) }, totales: { subtotal: 10, descuento: 0, neto: 10, ieps: 0, iva: 0, total: 10 } };
  const alta: RespuestaFacturaGlobal = { estado: 'alta', folio: '0000123', uuid: 'U', poliza: '1' };
  const incierta: RespuestaFacturaGlobal = { estado: 'incierta', motivo: 'sin respuesta' };
  const buena = { folio: '0000123', total: '10.00', tickets: 2, llaves: g.peticion.tickets.map(llaveDeTicket) };

  it.each<[string, RespuestaFacturaGlobal, GlobalEnKepler[], object]>([
    ['dijo que sí y no está', alta, [], { estado: 'en_duda', motivo: expect.stringMatching(/no está/) }],
    ['dijo que sí y está otra', alta, [{ ...buena, folio: '0000124' }], { estado: 'en_duda' }],
    ['quedó con otros tickets u otro total', alta, [{ ...buena, tickets: 1, total: '9.00' }], { estado: 'escrita', avisos: [expect.stringMatching(/1 tickets y se pidieron 2/), expect.stringMatching(/9\.00 y se pidió por 10\.00/)] }],
    ['quedó sin timbre', { ...alta, uuid: null }, [buena], { estado: 'escrita', avisos: [expect.stringMatching(/falta comprobar que se timbró/)] }],
    ['quedaron dos', alta, [buena, { ...buena, folio: '0000124' }], { estado: 'escrita', avisos: [expect.stringMatching(/2 globales vivas/)] }],
    ['la rechazó pero ahí está', { estado: 'rechazada', error: 'x' }, [buena], { estado: 'en_duda' }],
    ['no contestó y está con los mismos tickets', incierta, [buena], { estado: 'escrita', folio: '0000123', uuid: null }],
    ['no contestó y la que está es de otros tickets', incierta, [{ ...buena, tickets: 7, llaves: [1, 2, 3, 4, 5, 6, 7].map((n) => `4|${folio(n)}`) }], { estado: 'en_duda', motivo: expect.stringMatching(/con otros tickets/) }],
    ['no contestó y no aparece', incierta, [], { estado: 'en_duda', motivo: expect.stringMatching(/No aparece en Kepler/) }],
    ['nunca se mandó', { estado: 'sin_enviar', motivo: 'm' }, [], { estado: 'sin_enviar', motivo: 'm' }],
  ])('%s', (_n, r, enKepler, esperado) => {
    expect(concluirFacturaGlobal(g, r, enKepler)).toMatchObject(esperado);
  });
});

describe('[CSU.GL.3.1] qué tickets se piden', () => {
  const cierres = JSON.stringify([{ fecha: DIA, apertura: '1', folios: 1, folio: '0000050' }]);
  const h = (c: Partial<HechosTicketFacturaGlobal>): HechosTicketFacturaGlobal => ({
    sucursal: '04', fecha: DIA, caja: 3, apertura: '1', folio: folio(1), facturado: false, devuelto: false, globales: [], facturas: null, notas: null,
    tickets: 1, total: '10', cubierto: '0', tomado: '0', exceso: '0', falta: '10', cierres, ...c,
  });
  it('entra lo que falta de cada ticket; el que ya tiene su factura se nombra aparte', () => {
    const dia = [h({}), h({ folio: folio(2), facturado: true, cubierto: '4', falta: '6' }), h({ folio: folio(3), facturado: true, cubierto: '10', falta: '0', devuelto: true })];
    expect(ticketsDeLaGlobal(dia)).toEqual({ ok: true, tickets: [{ caja: '3', folio: folio(1), importe: 10 }, { caja: '3', folio: folio(2), importe: 6 }], fuera: [{ caja: '3', folio: folio(3) }] });
  });
  it('[CSU.GL.4] lo que la pantalla enseña (y manda al confirmar) es lo mismo que se pide: si no, nunca se podría timbrar', () => {
    const dia = [h({ total: '10.10', falta: '10.10' }), h({ folio: folio(2), facturado: true, total: '10', cubierto: '4.33', falta: '5.67' }), h({ folio: folio(3), facturado: true, cubierto: '10', falta: '0' })];
    const r = ticketsDeLaGlobal(dia);
    const [enPantalla] = armarDias(dia, []);
    expect(enPantalla.estado).toBe('por_timbrar');
    expect(r.ok && [r.tickets.length, pedidoDe(r.tickets).amount]).toEqual([enPantalla.deben.tickets, enPantalla.deben.importe]);
  });
  it('se niega si una caja no ha cerrado o si ya hay global', () => {
    expect(ticketsDeLaGlobal([h({}), h({ caja: 4, cierres: null })])).toEqual({ ok: false, motivo: 'Falta el corte de la caja 4' });
    expect(ticketsDeLaGlobal([h({ globales: ['0000100'], falta: '0' })])).toMatchObject({ ok: false, motivo: expect.stringMatching(/0000100 ya tomó/) });
  });
  it('un día con puros tickets ya facturados no tiene qué pedir', () => {
    expect(ticketsDeLaGlobal([h({ facturado: true, cubierto: '10', falta: '0' })])).toMatchObject({ ok: false, motivo: expect.stringMatching(/no tiene tickets/) });
  });
});

describe('[CSU.GL.3.1] el encabezado sale de los catálogos de Kepler', () => {
  const fila = { nombre: 'PRUEBA', almacen: 'ALMACEN', cliente: 'PUBLICO', correo: '', agente: '1', agente_nombre: 'V', regimen: 'Sin obligaciones fiscales', descuentos: '' };
  it('completo', () => {
    expect(encabezadoFacturaGlobal('04', [fila])).toEqual({ ok: true, valor: { ...ctx().encabezado, cliente: { nombre: 'PUBLICO', correo: undefined, agente: { codigo: '1', nombre: 'V' } } } });
  });
  it.each<[string, Record<string, unknown>[], RegExp]>([
    ['no hay', [], /0 encabezados/], ['hay dos', [fila, fila], /2 encabezados/],
    ['falta el vendedor', [{ ...fila, agente_nombre: null }], /falta: agente_nombre/], ['el cliente tiene descuento', [{ ...fila, descuentos: '0 / 5' }], /tiene descuento/],
  ])('se niega si %s', (_n, filas, motivo) => {
    expect(encabezadoFacturaGlobal('04', filas)).toMatchObject({ ok: false, motivo: expect.stringMatching(motivo) });
  });
});
