import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type { ColaDeDeposito, DepositoNoGuardadoDto, DepositoPorIdentificarDto, DepositosPorIdentificarDto, DestinoDelDeposito, RespuestaRecienteDto, ResultadoDeIdentificarDto } from '@megadulces/contracts';

import { PermissionsService } from '../../../../core/services/permissions.service';
import { FinanzasDepositosPorIdentificarComponent } from './finanzas-depositos-por-identificar.component';

/** `[CSU.51]` R1 — **Depósitos por identificar** contra la API simulada con la forma del contrato. Nombres, cuentas y cifras inventados. */
const RUTA = '/finance/bank/deposit-identification';
const deposito = (x: Partial<DepositoPorIdentificarDto>): DepositoPorIdentificarDto => ({
  id: 'a', banco: 'BBVA', cuenta: '1111', fecha: '2026-11-20', importe: 100, como_entro: 'Efectivo en ventanilla', referencia: '1', dice: null, texto: '', cola: 'tiendas',
  puede_ser_de_otro: false, pista: null, pasado: null, ...x,
});
const A = deposito({}), B = deposito({ id: 'b', referencia: '2', importe: 200.1 }), C = deposito({ id: 'c', cuenta: '2222', referencia: '3', importe: 300.2, puede_ser_de_otro: true });
const lista = (x: Partial<DepositosPorIdentificarDto> = {}): DepositosPorIdentificarDto => ({
  desde: '2026-11-16', hasta: '2026-12-14', descarga_hasta: '2026-12-12', atrasadas: [], colas: [{ cola: 'tiendas', faltan: 3 }], cola: 'tiendas', depositos: [A, B, C], solos: 40, por_persona: 5,
  sucursales: ['03', '06'], ultimos: [], ...x,
});
const GESTORA = { FINANCE_BANK_IDENTIFICAR_TIENDAS: true }, TELEMARKETING = { FINANCE_BANK_IDENTIFICAR_CLIENTES: true }, TESORERIA = { FINANCE_BANK_IDENTIFICAR_RESTO: true };
const JUEVES = { tipo: 'tienda' as const, sucursal: '06', dias: [{ dia_venta: '2026-11-19' }] };

function montar({ permisos = GESTORA, query = {}, datos = lista() }: { permisos?: Record<string, boolean>; query?: Record<string, string>; datos?: DepositosPorIdentificarDto | null } = {}) {
  TestBed.configureTestingModule({
    imports: [FinanzasDepositosPorIdentificarComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } }],
  });
  TestBed.inject(PermissionsService).load(permisos, 'finanzas');
  const f = TestBed.createComponent(FinanzasDepositosPorIdentificarComponent), c = f.componentInstance, http = TestBed.inject(HttpTestingController);
  f.detectChanges();
  const pedida = () => http.expectOne((r) => r.method === 'GET' && r.url.endsWith(RUTA));
  const escrita = (cual: string) => http.expectOne((r) => r.method === 'POST' && r.url.endsWith(`${RUTA}/${cual}`));
  const primera = pedida();
  if (datos) { primera.flush(datos); f.detectChanges(); }
  const el = f.nativeElement as HTMLElement;
  const marcar = (...ids: string[]) => { c.marcar(c.filas().filter((x) => ids.includes(x.id))); f.detectChanges(); };
  return { f, c, http, el, primera, pedida, escrita, marcar, texto: () => (el.textContent ?? '').replace(/\s+/g, ' ') };
}
const guardado = (x: Partial<ResultadoDeIdentificarDto>): ResultadoDeIdentificarDto => ({ act_id: 'acto', guardados: [], no_guardados: [], ...x });
const EN_OTRA: DestinoDelDeposito = { tipo: 'tienda', partes: [{ sucursal: '03', dia_venta: '2026-11-19', importe: 200.1 }], dias_posibles: [] };
const yaEstaba = (id: string, destino: DestinoDelDeposito = EN_OTRA, cliente_nombre: string | null = null): DepositoNoGuardadoDto => ({
  id, motivo: 'ya_identificado', detalle: 'x', actual: { act_id: `de-laura-${id}`, por: 'Laura', en: new Date(Date.now() - 125_000).toISOString(), destino, cliente_nombre },
});
const clic = (x: Partial<RespuestaRecienteDto>): RespuestaRecienteDto => ({ act_id: 'clic', ids: ['a'], importe: 100, destino: EN_OTRA, pasado_a: null, cliente_nombre: null, en: '2026-12-14T15:00:00Z', ...x });

describe('[CSU.51] qué lista abre cada quien', () => {
  it.each<[string, Record<string, boolean>, ColaDeDeposito]>([
    ['la gestora, las sucursales', GESTORA, 'tiendas'],
    ['telemarketing, los clientes', TELEMARKETING, 'telemarketing'],
    ['Tesorería, lo demás', TESORERIA, 'tesoreria'],
  ])('%s', (_, permisos, cola) => {
    const { primera } = montar({ permisos, datos: null });
    expect(primera.request.params.get('queue')).toBe(cola);
    expect(primera.request.params.has('date_from')).toBe(false);
  });

  it('la dirección no abre una lista ajena', () => {
    const { primera } = montar({ query: { queue: 'tesoreria', from: '2026-11-20', to: '2026-11-21' }, datos: null });
    expect(['queue', 'date_from', 'date_to'].map((k) => primera.request.params.get(k))).toEqual(['tiendas', '2026-11-20', '2026-11-21']);
  });

  it('con una sola lista no se pinta para cambiar de lista; Tesorería ve las tres', () => {
    expect(montar().el.querySelector('app-metric-strip')).toBeNull();
    TestBed.resetTestingModule();
    const tres = lista({ cola: 'tesoreria', colas: [{ cola: 'tiendas', faltan: 3 }, { cola: 'telemarketing', faltan: 2 }, { cola: 'tesoreria', faltan: 3 }] });
    const { c, http, el } = montar({ permisos: TESORERIA, datos: tres });
    expect(c.listas().map((l) => [l.label, l.value])).toEqual([['Sucursales', 3], ['Clientes', 2], ['Lo demás', 3]]);
    expect(el.querySelector('app-metric-strip')).not.toBeNull();
    c.verLista('tiendas');
    expect(http.expectOne((r) => r.url.endsWith(RUTA)).request.params.get('queue')).toBe('tiendas');
  });

  it('al pedir otros días, las listas no enseñan los números de los días de antes', () => {
    const tres = lista({ cola: 'tesoreria', colas: [{ cola: 'tiendas', faltan: 3 }, { cola: 'telemarketing', faltan: 2 }, { cola: 'tesoreria', faltan: 3 }] });
    const { c, pedida } = montar({ permisos: TESORERIA, datos: tres });
    const valores = () => c.listas().map((l) => l.value);
    c.verDias({ desde: '2026-11-01', hasta: '2026-11-10' });
    expect(valores()).toEqual(['…', '…', '…']);
    pedida().flush({}, { status: 500, statusText: 'x' });
    expect(valores()).toEqual(['—', '—', '—']);
    c.cargar();
    pedida().flush({ ...tres, colas: tres.colas.map((x) => ({ ...x, faltan: 1 })) });
    expect(valores()).toEqual([1, 1, 1]);
  });

  it('«Ver identificados» abre los días que se están viendo', () => {
    const { el } = montar();
    expect([...el.querySelectorAll('a')].find((a) => /Ver identificados/.test(a.textContent ?? ''))?.getAttribute('href')).toBe('/finanzas/depositos-identificados?from=2026-11-16&to=2026-12-14');
  });
});

describe('[CSU.51] lo que dice arriba', () => {
  it('cuántos, por cuánto y hasta qué día hay estado de cuenta', () => {
    const { c } = montar();
    expect(c.respuesta()).toEqual({ titulo: 'Te tocan 3 depósitos por $600.30', detalle: 'De los que llegaron del 16 de noviembre al 12 de diciembre. Otros 45 ya están identificados.' });
  });

  it('con una cuenta atrasada lo dice, y no promete que no falta ninguno', () => {
    const atrasadas = [{ banco: 'BBVA', cuenta: '2222', hasta: '2026-11-30' }];
    expect(montar({ datos: lista({ atrasadas }) }).c.respuesta()?.detalle).toMatch(/identificados\. El estado de cuenta de BBVA 2222 llega al 30 de noviembre\.$/);
    TestBed.resetTestingModule();
    const r = montar({ datos: lista({ atrasadas, depositos: [] }) }).c.respuesta();
    expect(r?.titulo).toBe('No te falta ninguno de los que ya están aquí');
    expect(r?.detalle).toMatch(/BBVA 2222 llega al 30 de noviembre/);
  });

  it('sin estado de cuenta no dice que no falta nada', () => {
    const { c } = montar({ datos: lista({ desde: '2026-12-14', descarga_hasta: null, depositos: [], solos: 0, por_persona: 0 }) });
    expect(c.respuesta()).toEqual({ titulo: 'No hay estado de cuenta de esos días', detalle: 'Falta la descarga del banco del lunes 14 de diciembre.' });
  });

  it('sin pendientes lo dice, y no deja el panel ni la búsqueda', () => {
    const { c, el } = montar({ datos: lista({ depositos: [] }) });
    expect(c.respuesta()).toEqual({ titulo: 'No te falta ninguno', detalle: 'Los 45 que llegaron del 16 de noviembre al 12 de diciembre ya están identificados.' });
    expect([el.querySelector('aside'), el.querySelector('#dp-q')]).toEqual([null, null]);
  });

  it('si la lista no carga, no hay cifra: hay un error y se puede volver a intentar', () => {
    const { c, f, primera, pedida, texto } = montar({ datos: null });
    primera.flush({ message: 'x' }, { status: 500, statusText: 'x' });
    f.detectChanges();
    expect([c.respuesta(), !!c.err()]).toEqual([null, true]);
    expect(texto()).not.toMatch(/No te falta ninguno/);
    c.cargar();
    pedida().flush(lista());
    expect(c.err()).toBeNull();
  });

  it('el saldo de la cuenta no aparece', () => expect(montar().texto()).not.toMatch(/saldo/i));
});

describe('[CSU.51] encontrar y marcar', () => {
  it('el pie suma lo que se ve, y la cuenta avisa si también depositan clientes', () => {
    const { c } = montar();
    expect([c.cuentas().map((x) => [x.cuenta, x.n]), c.cuantos(), c.sumaVisible(), c.comparte()]).toEqual([[['BBVA 1111', 2], ['BBVA 2222', 1]], '3 de 3', 600.3, false]);
    c.verCuenta('BBVA 2222');
    expect([c.cuantos(), c.sumaVisible(), c.comparte()]).toEqual(['1 de 3', 300.2, true]);
    c.verCuenta('');
    c.q.set('200.10');
    expect(c.visibles().map((x) => x.id)).toEqual(['b']);
  });

  it('cambiar de cuenta suelta lo marcado: nadie contesta de algo que no ve', () => {
    const { c, marcar } = montar();
    marcar('a', 'b');
    expect(c.sumaMarcada()).toBe(300.1);
    c.verCuenta('BBVA 2222');
    expect(c.marcados()).toEqual([]);
  });

  it('si la cuenta elegida se queda sin depósitos, se ven todas', () => {
    const { c, marcar, escrita } = montar();
    c.verCuenta('BBVA 2222');
    marcar('c');
    c.identificar(JUEVES);
    escrita('identify').flush(guardado({ guardados: ['c'] }));
    expect([c.cuenta(), c.visibles().map((x) => x.id)]).toEqual(['', ['a', 'b']]);
  });

  it('al recargar deja de estar marcado lo que otra persona ya identificó', () => {
    const { c, marcar, pedida } = montar();
    marcar('a', 'b');
    c.cargar();
    pedida().flush(lista({ depositos: [B, C] }));
    expect(c.marcados().map((x) => x.id)).toEqual(['b']);
  });
});

describe('[CSU.51] identificar', () => {
  it('un clic manda una sola vez, y lo guardado sale de la lista sin esperar la recarga', () => {
    const { c, f, marcar, escrita, http, pedida } = montar();
    marcar('a', 'b');
    c.identificar(JUEVES);
    c.identificar(JUEVES);
    const req = escrita('identify');
    expect(req.request.body).toEqual({ ids: ['a', 'b'], respuesta: JUEVES });
    req.flush(guardado({ guardados: ['a', 'b'] }));
    f.detectChanges();
    expect([c.filas().map((x) => x.id), c.marcados(), c.aviso()]).toEqual([['c'], [], null]);
    pedida().flush(lista({ depositos: [C] }));
    http.verify();
  });

  it('si el servidor falla, todo sigue marcado para intentarlo otra vez', () => {
    const { c, marcar, escrita } = montar();
    marcar('a');
    c.identificar(JUEVES);
    escrita('identify').flush({ message: 'x' }, { status: 500, statusText: 'x' });
    expect([c.marcados().map((x) => x.id), c.filas().length, c.guardando()]).toEqual([['a'], 3, false]);
  });

  it('un lote a medias: dice quién ganó, deja marcado lo incompleto y corrige sobre la respuesta que se vio', () => {
    const { c, f, marcar, escrita, pedida, texto } = montar();
    marcar('a', 'b', 'c');
    c.identificar(JUEVES);
    escrita('identify').flush(guardado({
      guardados: ['a'],
      no_guardados: [yaEstaba('b'), { id: 'c', motivo: 'invalido', detalle: 'La venta no puede ser posterior al depósito.', actual: null }],
    }));
    f.detectChanges();
    pedida().flush(lista({ depositos: [C] }));
    f.detectChanges();
    expect(c.marcados().map((x) => x.id)).toEqual(['c']);
    expect(texto()).toMatch(/No se guardaron 2.*BBVA 1111, \$200\.10\. Laura lo puso en .*, jue 19, hace 2 min\..*BBVA 2222, \$300\.20\. La venta no puede ser posterior al depósito\./);
    // «Corregir» sólo donde hay una respuesta que corregir.
    expect([...f.nativeElement.querySelectorAll('[role=alert] .dp-caso button')].length).toBe(1);
    c.corregir('b', 'de-laura-b', JUEVES);
    const req = escrita('identify');
    expect(req.request.body).toEqual({ ids: ['b'], respuesta: JUEVES, corrige: 'de-laura-b' });
    // Corregir uno no se lleva lo que falta por ver del otro.
    req.flush(guardado({ guardados: ['b'] }));
    expect(c.aviso()?.casos.map((x) => x.id)).toEqual(['c']);
    c.continuar();
    expect(c.aviso()).toBeNull();
  });

  it('lo que contestó otra área se ve, pero no se ofrece corregirlo: el servidor lo negaría', () => {
    const { c, marcar, escrita } = montar();
    marcar('b');
    c.identificar(JUEVES);
    escrita('identify').flush(guardado({ no_guardados: [yaEstaba('b', { tipo: 'cliente', sucursal: '03', cliente: 'C1' }, 'Dulcería Inventada')] }));
    const caso = c.aviso()?.casos[0];
    expect(caso?.texto).toBe('Laura lo puso a nombre de Dulcería Inventada, hace 2 min.');
    expect(caso?.sobre).toBeNull();
  });

  it('una nota a medias pregunta antes de salir; lo que es un clic, no', () => {
    const { c, f, marcar } = montar();
    marcar('a');
    expect(c.hasUnsavedChanges()).toBe(false);
    c.panel()?.tipo.set('cliente');
    c.panel()?.escribirNota('Es de la dulcería');
    f.detectChanges();
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    expect([c.hasUnsavedChanges(), e.defaultPrevented]).toEqual([true, true]);
  });

  it('pasar a otra lista queda en «Lo último que hiciste» y se puede deshacer', () => {
    const { c, f, marcar, escrita, pedida, http } = montar();
    marcar('c');
    c.pasarlos({ a: 'telemarketing', nota: 'Es de la dulcería' });
    const req = escrita('pass');
    expect(req.request.body).toEqual({ ids: ['c'], a: 'telemarketing', nota: 'Es de la dulcería' });
    req.flush(guardado({ act_id: 'pase', guardados: ['c'] }));
    // Lo recuerda el servidor: al día siguiente sigue ahí.
    pedida().flush(lista({ depositos: [A, B], ultimos: [clic({ act_id: 'pase', ids: ['c'], importe: 300.2, destino: null, pasado_a: 'telemarketing' }), clic({ act_id: 'venta', ids: ['x', 'y'], importe: 90 })] }));
    f.detectChanges();
    expect(c.recientes().map((r) => [r.act_id, r.que, r.importe])).toEqual([['pase', 'Pasado a telemarketing', 300.2], ['venta', '8 Esquinas, jue 19 (2)', 90]]);
    c.deshacer(c.recientes()[0]);
    c.deshacer(c.recientes()[0]);
    const undo = escrita('undo');
    expect(undo.request.body).toEqual({ act_id: 'pase' });
    undo.flush({ deshechos: ['c'] });
    // Ya no está aunque la lista no haya recargado: otro clic diría que fue otra persona.
    expect(c.recientes().map((r) => r.act_id)).toEqual(['venta']);
    http.expectNone((r) => r.url.endsWith(`${RUTA}/undo`));
    pedida().flush(lista());
    expect(c.filas().length).toBe(3);
  });
});

describe('[CSU.51] el pago de un cliente que está en otra lista', () => {
  const ajeno = deposito({ id: 'z', importe: 850, cuenta: '3333' });
  const buscar = (cola: ColaDeDeposito, permisos: Record<string, boolean>) => {
    const m = montar({ permisos, datos: lista({ cola, colas: [{ cola, faltan: 3 }], depositos: [A, B, C].map((d) => ({ ...d, cola })) }) });
    m.c.q.set('850');
    m.f.detectChanges();
    vi.advanceTimersByTime(450);
    return m;
  };
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('telemarketing lo encuentra por su importe exacto y lo marca con los suyos', () => {
    const { c, f, http, texto } = buscar('telemarketing', TELEMARKETING);
    const req = http.expectOne((r) => r.url.endsWith(`${RUTA}/search`));
    expect(req.request.params.get('amount')).toBe('850.00');
    req.flush({ importe: 850, total: 1, depositos: [ajeno] });
    f.detectChanges();
    expect(texto()).toMatch(/Hoy en la lista de las sucursales ?BBVA 3333, vie 20 nov ?\$850\.00 ?Es de mi cliente/);
    c.esDeMiCliente(c.enOtraLista()[0]);
    expect(c.marcados().map((x) => x.id)).toEqual(['z']);
    // Lo marcado se puede quitar, aunque se busque otra cosa.
    c.q.set('');
    f.detectChanges();
    expect(c.enOtraLista().map((x) => x.id)).toEqual(['z']);
    expect(texto()).toMatch(/\$850\.00 ?Quitar/);
    c.esDeMiCliente(c.enOtraLista()[0]);
    expect([c.marcados(), c.enOtraLista()]).toEqual([[], []]);
    c.esDeMiCliente({ ...ajeno, cuenta_t: 'BBVA 3333', concepto: '' });
    // Recargar su lista no suelta lo que trajo de otra.
    c.cargar();
    http.expectOne((r) => r.url.endsWith(RUTA)).flush(lista({ cola: 'telemarketing', colas: [{ cola: 'telemarketing', faltan: 0 }], depositos: [] }));
    expect(c.marcados().map((x) => x.id)).toEqual(['z']);
  });

  it('si esa búsqueda falla, lo dice', () => {
    const { c, http } = buscar('telemarketing', TELEMARKETING);
    http.expectOne((r) => r.url.endsWith(`${RUTA}/search`)).flush({}, { status: 500, statusText: 'x' });
    expect([c.enOtraLista(), c.avisoOtraLista()]).toEqual([[], 'No se pudo buscar en las otras listas. Vuelve a escribir el importe.']);
  });

  it('dice si no hay ninguno, y cuántos hay si no caben', () => {
    const { c, http } = buscar('telemarketing', TELEMARKETING);
    const contesta = (total: number, depositos: DepositoPorIdentificarDto[]) => http.expectOne((r) => r.url.endsWith(`${RUTA}/search`)).flush({ importe: 850, total, depositos });
    // Mientras busca, calla: «ninguno» todavía no es cierto.
    expect(c.avisoOtraLista()).toBe('');
    contesta(0, []);
    expect(c.avisoOtraLista()).toBe('En las otras listas no hay ninguno de $850.00 en los últimos 62 días.');
    c.q.set('850.');
    TestBed.tick();
    http.expectNone((r) => r.url.endsWith(`${RUTA}/search`));
    c.q.set('');
    TestBed.tick();
    c.q.set('850');
    TestBed.tick();
    vi.advanceTimersByTime(450);
    contesta(34, [ajeno]);
    expect(c.avisoOtraLista()).toBe('En las otras listas hay 34 de $850.00. Se ven 1.');
  });

  it('con su lista vacía telemarketing todavía puede buscar', () => {
    const { el } = montar({ permisos: TELEMARKETING, datos: lista({ cola: 'telemarketing', colas: [{ cola: 'telemarketing', faltan: 0 }], depositos: [] }) });
    expect(el.querySelector('#dp-q')).not.toBeNull();
  });

  it('la gestora no busca en las listas de otros', () => {
    const { http } = buscar('tiendas', GESTORA);
    http.expectNone((r) => r.url.endsWith(`${RUTA}/search`));
  });
});
