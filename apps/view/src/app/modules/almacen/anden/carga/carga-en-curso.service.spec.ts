import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, Subject } from 'rxjs';
import type { CargaAbierta, CierreDeCarga, ConteoDeCarga, LecturaEnCarga, LeerEnCargaRequest, ResultadoDeCarga } from '@megadulces/contracts';
import { AuthService } from '../../../../core/services/auth.service';
import { ReceivingLoadService } from '../../receiving-load.service';
import { CargaEnCursoService } from './carga-en-curso.service';

/** Un servidor de mentiras con la regla de la llave: la misma lectura no suma dos veces, y deshacer la quita. */
class Servidor {
  vivas = new Map<string, LecturaEnCarga>();
  deshechas = new Set<string>();
  llamadas: string[] = [];
  /** A qué carga fue cada lectura. */
  cargas: string[][] = [];
  /** Lo que contesta la siguiente llamada en vez de atenderla; `perdida` = la atiende y la respuesta no vuelve. */
  falla: Array<{ status?: number; error?: unknown; perdida?: boolean }> = [];
  /** Mientras haya uno, las respuestas esperan. */
  espera: Subject<void> | null = null;
  /** Alguien ya terminó una vez. */
  revelada = false;
  /** Los embarques que no cierran. */
  noCierra: string[] = [];

  private responder<T>(nombre: string, f: () => T): Observable<T> {
    return new Observable<T>((o) => {
      this.llamadas.push(nombre);
      const dar = (): void => {
        const x = this.falla.shift();
        if (x && !x.perdida) return o.error(x);
        const r = f();
        if (x) return o.error({ status: 0 });
        if (r instanceof Error) return o.error(r.cause);
        o.next(r);
        o.complete();
      };
      if (!this.espera) { dar(); return undefined; }
      const s = this.espera.subscribe(dar);
      return () => s.unsubscribe();
    });
  }

  leer(d: LeerEnCargaRequest): Observable<LecturaEnCarga> {
    this.cargas.push(d.session_ids);
    return this.responder(`leer ${d.barcode}×${d.line_qty ?? d.qty}`, () => {
      const ya = this.vivas.get(d.client_uuid);
      if (ya) return { ...ya, repeated: true };
      const qty = d.line_qty ?? d.qty ?? 1;
      const l: LecturaEnCarga = {
        client_uuid: d.client_uuid, barcode: d.barcode, sku: `S${d.barcode}`, name: `Producto ${d.barcode}`, qty, unit: 'CJA',
        line_qty: qty * 10, line_unit: 'PAQ', by_hand: d.line_qty != null, repeated: false,
      };
      this.vivas.set(d.client_uuid, l);
      return l;
    });
  }
  deshacer(d: { client_uuid: string }): Observable<LecturaEnCarga> {
    return this.responder('deshacer', () => {
      const l = this.vivas.get(d.client_uuid);
      if (!l) return new Error('no está', { cause: { status: 404, error: {} } }) as never;
      this.vivas.delete(d.client_uuid);
      this.deshechas.add(d.client_uuid);
      return l;
    });
  }
  conteo(): ConteoDeCarga {
    const ls = [...this.vivas.values()];
    const products = [...new Set(ls.map((l) => l.sku))].map((sku) => {
      const suyas = ls.filter((l) => l.sku === sku);
      const n = (k: 'qty' | 'line_qty') => suyas.reduce((s, l) => s + l[k], 0);
      return { sku, name: suyas[0].name, by_unit: [{ unit: 'CJA', qty: n('qty') }], line_qty: n('line_qty'), line_unit: 'PAQ', last_at: 't' };
    });
    return { products, last: ls.at(-1) ?? null, revealed: this.revelada };
  }
  private revision(): string { return `${this.vivas.size}.${this.deshechas.size}`; }
  terminar(): Observable<ResultadoDeCarga> {
    return this.responder('terminar', () => {
      this.revelada = true;
      return {
        revision: this.revision(), matched: 1, differences: [], crossed: [],
        arrived: ['s1', 's2'].map((id) => ({ session_id: id, folio: id, shipment: `000${id}` })), not_arrived: [],
      };
    });
  }
  cerrar(d: { session_ids: string[]; revision: string }): Observable<CierreDeCarga> {
    return this.responder(`cerrar ${d.session_ids.join('+')} ${d.revision}`, () => {
      if (d.revision !== this.revision()) return new Error('cambió', { cause: { status: 409, error: { error: 'conteo_cambio' } } }) as never;
      const de = (id: string) => ({ session_id: id, folio: id, shipment: `000${id}` });
      return {
        closed: d.session_ids.filter((i) => !this.noCierra.includes(i)).map(de), failed: this.noCierra.map((i) => ({ ...de(i), reason: 'Falta autorizar un lote' })),
        not_arrived: [], to_report: [], claimed: 0, not_stocked: [],
      };
    });
  }
  contado(): Observable<ConteoDeCarga> { return this.responder('contado', () => this.conteo()); }
  recontar(d: { sku: string }): Observable<ConteoDeCarga> {
    return this.responder('recontar', () => {
      for (const [k, l] of this.vivas) if (l.sku === d.sku) this.vivas.delete(k);
      return this.conteo();
    });
  }
}

const ABIERTA: CargaAbierta = {
  session_ids: ['s1', 's2'], warehouse_code: '07', warehouse_name: 'Morelia Madero', origin: '08', origin_name: 'Morelia Abastos',
  products: [], last: null, revealed: false,
};
const total = (s: CargaEnCursoService) => s.productos().reduce((n, p) => n + p.by_unit.reduce((m, u) => m + u.qty, 0), 0);

describe('[PQ.190] la cola de lecturas de la carga', () => {
  let srv: Servidor;
  const user = signal<{ sub: string } | null>({ sub: 'ana' });
  const tic = async (ms = 0) => { await vi.advanceTimersByTimeAsync(ms); };
  const nuevo = (): CargaEnCursoService => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: ReceivingLoadService, useValue: srv }, { provide: AuthService, useValue: { user } }],
    });
    return TestBed.inject(CargaEnCursoService);
  };
  const entrar = (): CargaEnCursoService => { const s = nuevo(); s.entrar(ABIERTA); return s; };

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    user.set({ sub: 'ana' });
    srv = new Servidor();
  });
  afterEach(() => vi.useRealTimers());

  it('una ráfaga sube de a una, en orden, y todas cuentan', async () => {
    const s = entrar();
    srv.espera = new Subject();
    for (const c of ['1', '2', '1']) s.leer(c);
    expect(srv.llamadas).toEqual(['leer 1×1']);
    for (let i = 0; i < 3; i++) { srv.espera.next(); await tic(); }
    expect(srv.llamadas).toEqual(['leer 1×1', 'leer 2×1', 'leer 1×1']);
    expect(total(s)).toBe(3);
    expect(s.pendientes()).toBe(0);
    expect(s.ultima()?.lectura?.sku).toBe('S1');
  });

  it('sin señal se guarda en el equipo, lo dice, y al volver sube sin repetirse', async () => {
    const s = entrar();
    srv.falla = [{ status: 0 }];
    s.leer('1');
    await tic();
    expect(s.sinRed()).toBe(true);
    expect(s.pendientes()).toBe(1);
    srv.falla = [{ status: 0 }];
    s.leer('2');
    await tic();
    expect(s.aviso()?.tipo).toBe('guardada');
    expect(s.ultima()).toMatchObject({ barcode: '2', lectura: null });
    await tic(5_000);
    expect(s.sinRed()).toBe(false);
    expect(srv.vivas.size).toBe(2);
    expect(total(s)).toBe(2);
  });

  it('la respuesta se pierde: el reintento no suma otra y la pantalla queda igual que el servidor', async () => {
    const s = entrar();
    srv.falla = [{ perdida: true }];
    s.leer('1');
    await tic();
    expect(srv.vivas.size).toBe(1);
    await tic(5_000);
    expect(srv.vivas.size).toBe(1);
    expect(total(s)).toBe(1);
  });

  it('salir y volver a entrar con una respuesta perdida: lo que ya venía contado no se suma otra vez', async () => {
    const s = entrar();
    srv.falla = [{ perdida: true }];
    s.leer('1');
    await tic();
    s.salir();
    s.entrar({ ...ABIERTA, ...srv.conteo() });
    await tic();
    expect(s.pendientes()).toBe(0);
    expect(total(s)).toBe(1);
  });

  it('recargar la página a media subida no pierde ni duplica', async () => {
    const s = entrar();
    srv.falla = [{ perdida: true }];
    s.leer('1');
    s.leer('2');
    await tic();
    const otra = nuevo();
    await tic();
    expect(otra.carga()?.origin_name).toBe('Morelia Abastos');
    otra.retomar();
    await tic(5_000);
    expect(srv.vivas.size).toBe(2);
    expect(total(otra)).toBe(2);
    expect(otra.pendientes()).toBe(0);
    expect(s).not.toBe(otra);
  });

  it('lo guardado es de quien lo leyó: otra persona en el mismo equipo no lo ve ni lo sube', async () => {
    const s = entrar();
    srv.falla = [{ status: 0 }];
    s.leer('1');
    await tic();
    user.set({ sub: 'beto' });
    TestBed.tick();
    await tic(6_000);
    expect(s.pendientes()).toBe(0);
    expect(s.carga()).toBeNull();
    expect(srv.vivas.size).toBe(0);
    user.set({ sub: 'ana' });
    TestBed.tick();
    await tic(6_000);
    expect(srv.vivas.size).toBe(1);
  });

  it('varias iguales: queda UNA lectura con su cantidad, y se deshace entera', async () => {
    const s = entrar();
    s.leer('1');
    await tic();
    s.cambiarCantidad(s.ultima()!, 20);
    await tic();
    expect([...srv.vivas.values()].map((l) => l.qty)).toEqual([20]);
    expect(total(s)).toBe(20);
    expect(s.ultima()?.qty).toBe(20);
    s.deshacer(s.ultima()!);
    await tic();
    expect(srv.vivas.size).toBe(0);
    expect(total(s)).toBe(0);
    expect(s.aviso()?.tipo).toBe('quitada');
  });

  it('varias iguales con la red cayéndose a la mitad: ni la vieja ni la nueva se cuentan dos veces', async () => {
    for (const corte of [[{ perdida: true }], [null, { perdida: true }], [{ status: 0 }]] as const) {
      srv = new Servidor();
      const s = entrar();
      s.leer('1');
      await tic();
      srv.falla = corte.map((x) => x ?? undefined) as never;
      s.cambiarCantidad(s.ultima()!, 20);
      await tic();
      await tic(5_000);
      expect([...srv.vivas.values()].map((l) => l.qty)).toEqual([20]);
      expect(total(s)).toBe(20);
    }
  });

  it('con la señal lenta, lo que se toca es lo último que se leyó y no lo anterior', async () => {
    const s = entrar();
    s.leer('1');
    await tic();
    srv.espera = new Subject();
    s.leer('2');
    // Todavía no contesta: lo de arriba ya es la segunda caja.
    expect(s.ultima()).toMatchObject({ barcode: '2', lectura: null });
    expect(s.ultimaEnCola()).toBe(true);
    s.deshacer(s.ultima()!);
    for (let i = 0; i < 3; i++) { srv.espera.next(); await tic(); }
    expect([...srv.vivas.values()].map((l) => l.barcode)).toEqual(['1']);
    expect(total(s)).toBe(1);
  });

  it('con la señal lenta, guardar 5 y luego 20 iguales deja 20 y no 25', async () => {
    const s = entrar();
    srv.espera = new Subject();
    s.leer('1');
    s.cambiarCantidad(s.ultima()!, 5);
    expect(s.ultima()).toMatchObject({ barcode: '1', qty: 5 });
    s.cambiarCantidad(s.ultima()!, 20);
    for (let i = 0; i < 5; i++) { srv.espera.next(); await tic(); }
    expect([...srv.vivas.values()].map((l) => l.qty)).toEqual([20]);
    expect(total(s)).toBe(20);
    expect(s.ultima()?.qty).toBe(20);
  });

  it('cambiar la cantidad de una ya guardada la enseña con su equivalente sin esperar', async () => {
    const s = entrar();
    s.leer('1');
    await tic();
    srv.espera = new Subject();
    s.cambiarCantidad(s.ultima()!, 20);
    expect(s.ultima()?.lectura).toMatchObject({ qty: 20, line_qty: 200 });
    s.cambiarCantidad(s.ultima()!, 5);
    for (let i = 0; i < 5; i++) { srv.espera.next(); await tic(); }
    expect([...srv.vivas.values()].map((l) => l.qty)).toEqual([5]);
    expect(total(s)).toBe(5);
  });

  it('se rechaza una caja a la que ya se le cambió la cantidad: queda UNA por resolver, la de la cantidad', async () => {
    const s = entrar();
    const no = { status: 404, error: { error: 'codigo_desconocido' } };
    srv.espera = new Subject();
    s.leer('9');
    s.cambiarCantidad(s.ultima()!, 5);
    srv.falla = [no, undefined as never, no];
    for (let i = 0; i < 4; i++) { srv.espera.next(); await tic(); }
    expect(s.porResolver().map((p) => p.op.qty)).toEqual([5]);
  });

  it('se rechaza una caja que ya se había deshecho: no queda nada por resolver', async () => {
    const s = entrar();
    srv.espera = new Subject();
    s.leer('9');
    s.deshacer(s.ultima()!);
    srv.falla = [{ status: 404, error: { error: 'codigo_desconocido' } }];
    for (let i = 0; i < 3; i++) { srv.espera.next(); await tic(); }
    expect(s.porResolver()).toEqual([]);
    expect(s.pendientes()).toBe(0);
  });

  it('lo leído mientras se recuenta no lo tapa la respuesta', async () => {
    const s = entrar();
    s.leer('1');
    await tic();
    srv.espera = new Subject();
    s.recontar('S1')!.subscribe();
    s.leer('2');
    srv.espera.next();
    await tic();
    expect(s.ultima()).toMatchObject({ barcode: '2' });
    srv.espera.next();
    await tic();
    expect(s.productos().map((p) => p.sku)).toEqual(['S2']);
  });

  it('quitar uno por resolver no borra lo que se está contestando del otro', async () => {
    const s = entrar();
    const no = { status: 404, error: { error: 'codigo_desconocido' } };
    srv.falla = [no];
    s.leer('8');
    await tic();
    srv.falla = [no];
    s.leer('9');
    await tic();
    const [nueve, ocho] = s.porResolver();
    s.quitar(ocho);
    expect(s.aviso()).toMatchObject({ tipo: 'rechazada', pendiente: nueve });
    s.quitar(nueve);
    expect(s.aviso()).toBeNull();
  });

  it('si lo contado no se pudo leer se sabe por qué, y se puede volver a pedir', async () => {
    const guardado = { carga: { session_ids: ['s1'], warehouse: '07', origin: '08', origin_name: 'Morelia Abastos' }, cola: [], porResolver: [] };
    localStorage.setItem('md.carga-traspaso.ana', JSON.stringify(guardado));
    const s = nuevo();
    srv.falla = [{ status: 500 }];
    s.retomar();
    await tic();
    expect([s.leido(), s.errorConteo()]).toEqual([false, { status: 500 }]);
    s.releer();
    await tic();
    expect([s.leido(), s.errorConteo()]).toEqual([true, null]);
  });

  it('sin señal, la cantidad y el deshacer se aplican en el equipo', async () => {
    const s = entrar();
    srv.falla = [{ status: 0 }];
    s.leer('1');
    await tic();
    srv.falla = [{ status: 0 }];
    s.leer('2');
    await tic();
    s.cambiarCantidad(s.ultima()!, 5);
    expect(s.ultima()?.qty).toBe(5);
    expect(s.pendientes()).toBe(2);
    s.deshacer(s.ultima()!);
    expect(s.pendientes()).toBe(1);
    await tic(5_000);
    expect(srv.llamadas.filter((l) => l.startsWith('leer 2'))).toEqual([]);
    expect(srv.vivas.size).toBe(1);
  });

  it('deshacer una cantidad que aún no sube deshace la lectura que sí estaba', async () => {
    const s = entrar();
    s.leer('1');
    await tic();
    const primera = s.ultima()!;
    srv.falla = [{ status: 0 }];
    s.leer('2');
    await tic();
    s.cambiarCantidad(primera, 20);
    const nueva = s.ultima()!;
    expect(nueva).toMatchObject({ barcode: '1', qty: 20, lectura: { qty: 20, line_qty: 200 } });
    s.deshacer(nueva);
    await tic(5_000);
    expect([...srv.vivas.values()].map((l) => l.barcode)).toEqual(['2']);
    expect(total(s)).toBe(1);
  });

  it('lo que no suma queda por resolver, no detiene la fila y no se tira solo', async () => {
    const s = entrar();
    srv.falla = [{ status: 404, error: { error: 'codigo_desconocido' } }];
    s.leer('9');
    s.leer('1');
    await tic();
    expect(s.porResolver().map((p) => [p.op.barcode, p.razon])).toEqual([['9', 'desconocido']]);
    expect(total(s)).toBe(1);
    expect(nuevo().porResolver()).toHaveLength(1);
    s.quitar(s.porResolver()[0]);
    expect(s.porResolver()).toEqual([]);
  });

  it('la cantidad a mano va en la unidad pedida y dos toques no la suman dos veces', async () => {
    const s = entrar();
    srv.falla = [{ status: 409, error: { error: 'contar_a_mano', name: 'Cacahuate', unidad_del_renglon: 'KG' } }];
    s.leer('5');
    await tic();
    const p = s.porResolver()[0];
    s.resolver(p, 12.5);
    s.resolver(p, 12.5);
    await tic();
    expect([...srv.vivas.values()].map((l) => [l.qty, l.by_hand])).toEqual([[12.5, true]]);
    expect(s.porResolver()).toEqual([]);
    // Ya dice cuánto es: «varias iguales» no la multiplica.
    s.cambiarCantidad(s.ultima()!, 3);
    await tic();
    expect([...srv.vivas.values()].map((l) => l.qty)).toEqual([12.5]);
  });

  it('sin señal por mucho rato sigue esperando: no es un rechazo, y sube cuando vuelve', async () => {
    const s = entrar();
    srv.falla = Array.from({ length: 12 }, () => ({ status: 0 }));
    s.leer('1');
    for (let i = 0; i < 11; i++) await tic(5_000);
    expect([s.pendientes(), s.porResolver().length, s.sinRed()]).toEqual([1, 0, true]);
    await tic(10_000);
    expect([s.pendientes(), total(s), s.sinRed()]).toEqual([0, 1, false]);
  });

  it('una falla del servidor se reintenta cinco veces y luego espera a la persona, sin perder la lectura', async () => {
    const s = entrar();
    srv.falla = Array.from({ length: 5 }, () => ({ status: 500 }));
    s.leer('1');
    for (let i = 0; i < 6; i++) await tic(5_000);
    expect(s.pendientes()).toBe(0);
    expect(s.porResolver()).toHaveLength(1);
    s.resolver(s.porResolver()[0]);
    await tic();
    expect(total(s)).toBe(1);
  });

  it('la carga se cerró en otro equipo: se dice, la lectura no se pierde y ya no se lee más', async () => {
    const s = entrar();
    srv.falla = [{ status: 409, error: { error: 'carga_cerrada' } }];
    s.leer('1');
    await tic();
    expect(s.cerrada()).toBe(true);
    expect(s.porResolver()[0].razon).toBe('cerrada');
    s.leer('2');
    expect(s.pendientes()).toBe(0);
  });

  it('cada 20 segundos se ve lo que contó quien ayuda, y una lectura a la mitad no se pinta doble', async () => {
    const s = entrar();
    srv.vivas.set('x', { client_uuid: 'x', barcode: '7', sku: 'S7', name: 'Otro', qty: 2, unit: 'CJA', line_qty: 20, line_unit: 'PAQ', by_hand: false, repeated: false });
    await tic(20_000);
    expect(total(s)).toBe(2);
    // El refresco va en camino cuando entra una lectura: se suelta el refresco, no la lectura.
    srv.espera = new Subject();
    await tic(20_000);
    expect(srv.llamadas.at(-1)).toBe('contado');
    s.leer('1');
    srv.espera.next();
    await tic();
    expect(total(s)).toBe(3);
  });

  it('lo contado que ya trae la lectura en camino no la suma dos veces', async () => {
    const s = entrar();
    const contado = new Subject<ConteoDeCarga>();
    srv.contado = () => contado;
    await tic(20_000);
    expect(contado.observed).toBe(true);
    srv.espera = new Subject();
    s.leer('1');
    // El servidor ya la guardó: lo contado contesta con ella antes que su propia respuesta.
    contado.next({ products: [{ sku: 'S1', name: 'Producto 1', by_unit: [{ unit: 'CJA', qty: 1 }], line_qty: 10, line_unit: 'PAQ', last_at: 't' }], last: null });
    srv.espera.next();
    await tic();
    expect(s.pendientes()).toBe(0);
    expect(total(s)).toBe(1);
  });

  it('recontar pone el producto en cero, y con algo por mandar no se deja', async () => {
    const s = entrar();
    s.leer('1');
    s.leer('2');
    await tic();
    s.recontar('S1')!.subscribe();
    await tic();
    expect(s.productos().map((p) => p.sku)).toEqual(['S2']);
    srv.falla = [{ status: 0 }];
    s.leer('2');
    await tic();
    expect(s.recontar('S2')).toBeNull();
  });

  it('salir deja la carga, y lo que faltaba mandar llega a SU carga sin ensuciar la siguiente', async () => {
    const s = entrar();
    srv.falla = [{ status: 0 }];
    s.leer('1');
    await tic();
    s.salir();
    s.entrar({ ...ABIERTA, session_ids: ['z9'], origin: '03', origin_name: 'Delicias' });
    await tic(5_000);
    expect(srv.vivas.size).toBe(1);
    expect(srv.cargas).toEqual([ABIERTA.session_ids, ABIERTA.session_ids]);
    expect(total(s)).toBe(0);
  });

  // ── Terminar y cerrar (R3) ───────────────────────────────────────────────

  const contada = async (): Promise<CargaEnCursoService> => { const s = entrar(); s.leer('1'); await tic(); srv.llamadas = []; return s; };
  const enElEquipo = () => JSON.parse(localStorage.getItem('md.carga-traspaso.ana') ?? 'null')?.carga ?? null;

  it('⭐ no se termina con algo por mandar ni por resolver (DT27); con todo guardado, sí', async () => {
    const s = entrar();
    srv.espera = new Subject();
    s.leer('1');
    s.terminar();
    srv.falla = [{ status: 404, error: { error: 'codigo_desconocido' } }];
    srv.espera.next(); await tic();
    srv.espera = null;
    expect(s.sinResolver()).toHaveLength(1);
    s.terminar();
    expect(srv.llamadas.filter((x) => x === 'terminar')).toEqual([]);
    s.quitar(s.sinResolver()[0]);
    s.terminar();
    await tic();
    expect(s.resultado()?.arrived).toHaveLength(2);
    expect([s.terminando(), s.revelada()]).toEqual([false, true]);
  });

  it('con una lectura guardada en el equipo y sin señal tampoco se termina', async () => {
    const s = entrar();
    srv.falla = [{ status: 0 }];
    s.leer('1');
    await tic();
    expect(s.pendientes()).toBe(1);
    s.terminar();
    expect(srv.llamadas).not.toContain('terminar');
  });

  it('lo que quedó por resolver de OTRA carga no detiene a ésta', async () => {
    const s = entrar();
    srv.falla = [{ status: 404, error: { error: 'codigo_desconocido' } }];
    s.leer('9');
    await tic();
    s.entrar({ ...ABIERTA, session_ids: ['otra'] });
    expect([s.porResolver().length, s.sinResolver().length]).toEqual([1, 0]);
    s.terminar();
    await tic();
    expect(s.resultado()).not.toBeNull();
  });

  it('⭐ una caja leída mientras se buscan las diferencias cuenta, y esas diferencias no se enseñan', async () => {
    const s = await contada();
    srv.espera = new Subject();
    s.terminar();
    s.leer('2');
    expect(srv.llamadas).toEqual(['terminar']); // la lectura espera: si cayera en medio, la respuesta ya no sería la de lo contado
    srv.espera.next(); await tic();
    expect(s.resultado()).toBeNull();
    expect(s.revelada()).toBe(true);
    srv.espera.next(); await tic();
    expect(total(s)).toBe(2);
  });

  it('dos toques piden las diferencias una vez', async () => {
    const s = await contada();
    srv.espera = new Subject();
    s.terminar(); s.terminar();
    expect(srv.llamadas).toEqual(['terminar']);
  });

  it('⭐ leer una caja con las diferencias a la vista las quita: ya no son las de esta carga', async () => {
    const s = await contada();
    s.terminar(); await tic();
    s.leer('2');
    expect(s.resultado()).toBeNull();
    await tic();
    expect(total(s)).toBe(2);
  });

  it('si no se pudo terminar se sabe por qué, se sigue contando y se puede repetir', async () => {
    const s = await contada();
    srv.falla = [{ status: 0 }];
    s.terminar(); await tic();
    expect([s.resultado(), s.terminando(), (s.falla() as { status: number }).status]).toEqual([null, false, 0]);
    s.terminar(); await tic();
    expect([s.falla(), !!s.resultado()]).toEqual([null, true]);
  });

  it('el que no contesta nunca no deja la cola detenida', async () => {
    const s = await contada();
    srv.espera = new Subject();
    s.terminar();
    s.leer('2');
    await tic(90_000);
    srv.espera = null;
    await tic(20_000);
    expect(s.terminando()).toBe(false);
    expect(total(s)).toBe(2);
  });

  it('la carga se cerró en otro equipo: al terminar se dice', async () => {
    const s = await contada();
    srv.falla = [{ status: 409, error: { error: 'carga_cerrada' } }];
    s.terminar(); await tic();
    expect(s.cerrada()).toBe(true);
  });

  it('recontar desde las diferencias vuelve a contar y recuerda cuál, hasta leer una caja suya', async () => {
    const s = await contada();
    s.terminar(); await tic();
    s.recontar('S1')!.subscribe(() => s.seguirContando({ sku: 'S1', name: 'Producto 1' }));
    await tic();
    expect([s.resultado(), s.porRecontar()?.sku, total(s)]).toEqual([null, 'S1', 0]);
    s.leer('2'); await tic();
    expect(s.porRecontar()?.sku).toBe('S1');
    s.leer('1'); await tic();
    expect(s.porRecontar()).toBeNull();
  });

  it('quien ya estaba contando sabe que alguien vio lo embarcado; otra carga empieza de nuevo a ciegas', async () => {
    const s = await contada();
    srv.revelada = true;
    await tic(20_000);
    expect(s.revelada()).toBe(true);
    srv.revelada = false;
    s.entrar({ ...ABIERTA, session_ids: ['otra'] });
    expect(s.revelada()).toBe(false);
  });

  it('⭐ cierra con la revisión que se vio, una sola vez, y ya no guarda la carga en el equipo', async () => {
    const s = await contada();
    s.cerrar(); // sin ver las diferencias no se cierra
    s.terminar(); await tic();
    expect(enElEquipo()).not.toBeNull();
    srv.espera = new Subject();
    s.cerrar(); s.cerrar();
    srv.espera.next(); await tic();
    srv.espera = null;
    expect(srv.llamadas.filter((x) => x.startsWith('cerrar'))).toEqual(['cerrar s1+s2 1.0']);
    expect(s.cierre()?.closed).toHaveLength(2);
    expect(s.carga()).not.toBeNull(); // el resumen sigue a la vista
    expect(enElEquipo()).toBeNull();
    srv.llamadas = [];
    s.retomar();
    await tic(60_000);
    expect(s.cierre()).not.toBeNull();
    expect(srv.llamadas).toEqual([]); // ya no hay nada que preguntar de ella
    s.salir();
    expect([s.carga(), s.cierre(), s.resultado()]).toEqual([null, null, null]);
  });

  it('si se sale mientras se buscan las diferencias, la respuesta que llega tarde no deja nada abierto', async () => {
    const s = await contada();
    srv.espera = new Subject();
    s.terminar();
    s.salir();
    srv.espera.next(); await tic();
    expect([s.resultado(), s.terminando()]).toEqual([null, false]);
  });

  it('⭐ si entra otra persona mientras se cierra, no ve lo que cerró la anterior', async () => {
    const s = await contada();
    s.terminar(); await tic();
    srv.espera = new Subject();
    s.cerrar();
    user.set({ sub: 'beto' });
    TestBed.tick();
    srv.espera.next(); await tic();
    expect([s.carga(), s.resultado(), s.cierre(), s.cerrando()]).toEqual([null, null, null, false]);
    expect(localStorage.getItem('md.carga-traspaso.beto')).toBeNull();
  });

  it('⭐ si uno no cerró, la carga se conserva y reintentar manda la misma revisión', async () => {
    const s = await contada();
    s.terminar(); await tic();
    srv.noCierra = ['s2'];
    s.cerrar(); await tic();
    expect([s.cierre()?.closed.length, s.cierre()?.failed.length]).toEqual([1, 1]);
    // Si se recarga, lo ya cerrado no se vuelve a pedir: con él adentro, el servidor contesta «ya se cerró».
    expect([s.carga()?.session_ids, enElEquipo().session_ids]).toEqual([['s1', 's2'], ['s2']]);
    srv.noCierra = [];
    s.cerrar(); await tic();
    expect(srv.llamadas.filter((x) => x.startsWith('cerrar'))).toEqual(['cerrar s1+s2 1.0', 'cerrar s1+s2 1.0']);
    expect([s.cierre()?.closed.length, s.cierre()?.failed.length, enElEquipo()]).toEqual([2, 0, null]);
  });

  it('alguien contó después: no cierra, y se dice', async () => {
    const s = await contada();
    s.terminar(); await tic();
    srv.vivas.set('de-otra-persona', srv.vivas.values().next().value!);
    s.cerrar(); await tic();
    expect(s.cierre()).toBeNull();
    expect((s.falla() as { error: { error: string } }).error.error).toBe('conteo_cambio');
    expect(s.resultado()).not.toBeNull();
  });

  it('salir a media búsqueda de diferencias suelta la cola, y la respuesta tardía no se mete en otra carga', async () => {
    const s = await contada();
    const tarde = new Subject<void>();
    srv.espera = tarde;
    s.terminar();
    s.salir();
    srv.espera = null;
    srv.revelada = false;
    s.entrar({ ...ABIERTA, session_ids: ['otra'] });
    tarde.next(); await tic();
    expect([s.resultado(), s.revelada(), s.terminando()]).toEqual([null, false, false]);
    const antes = total(s);
    s.leer('2'); await tic();
    expect(total(s)).toBe(antes + 1);
  });
});
