import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import type { DepositoIdentificadoDto, DepositosIdentificadosDto, DestinoDelDeposito } from '@megadulces/contracts';

import { PermissionsService } from '../../../../core/services/permissions.service';
import { FinanzasDepositosIdentificadosComponent } from './finanzas-depositos-identificados.component';

/** `[CSU.51]` R1 — **Depósitos identificados** contra la API simulada con la forma del contrato. Nombres, cuentas y cifras inventados. */
const RUTA = '/finance/bank/deposit-identification';
const venta = (sucursal: string, dia: string, importe = 100): DestinoDelDeposito => ({ tipo: 'tienda', partes: [{ sucursal, dia_venta: dia, importe }], dias_posibles: [] });
const deposito = (x: Partial<DepositoIdentificadoDto>): DepositoIdentificadoDto => ({
  id: 'a', banco: 'BBVA', cuenta: '1111', fecha: '2026-11-20', importe: 100, como_entro: '', referencia: null, dice: null, texto: '', cola: 'tiendas', destino: venta('03', '2026-11-19'), cliente_nombre: null,
  fuente: 'terminal', evidencia: null, persona: null, en_kepler: 'coincide', kepler: null, dia_imposible: false, ...x,
});
const IGUAL = deposito({});
const FALTA = deposito({ id: 'b', fecha: '2026-11-21', importe: 200.1, en_kepler: 'falta', fuente: 'persona', persona: { act_id: 'de-laura', por: 'Laura', en: '2026-11-23T15:12:00Z' } });
const DISTINTO = deposito({ id: 'c', fecha: '2026-11-18', importe: 300.2, destino: venta('06', '2026-11-17'), en_kepler: 'distinto', kepler: { documento: 'U-A-10', folio: '0000009', destino: venta('06', '2026-11-16'), cliente_nombre: null } });
const IMPOSIBLE = deposito({ id: 'd', fecha: '2026-11-17', importe: 50, en_kepler: 'capturado', fuente: 'kepler', dia_imposible: true, kepler: { documento: 'U-A-10', folio: '0000010', destino: venta('03', '2026-11-19'), cliente_nombre: null } });
const SIN_DATO = deposito({ id: 'e', importe: 10, en_kepler: 'sin_dato' });
const lista = (depositos: DepositoIdentificadoDto[], x: Partial<DepositosIdentificadosDto> = {}): DepositosIdentificadosDto => ({ desde: '2026-11-16', hasta: '2026-11-22', descarga_hasta: '2026-11-22', colas: ['tiendas'], depositos, sucursales: ['06', '03'], ...x });

function montar(query: Record<string, string> = {}, depositos: DepositoIdentificadoDto[] | null = [IGUAL, FALTA, DISTINTO, IMPOSIBLE]) {
  TestBed.configureTestingModule({
    imports: [FinanzasDepositosIdentificadosComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } }],
  });
  TestBed.inject(PermissionsService).load({ FINANCE_BANK_IDENTIFICAR_TIENDAS: true }, 'finanzas');
  const f = TestBed.createComponent(FinanzasDepositosIdentificadosComponent), c = f.componentInstance, http = TestBed.inject(HttpTestingController);
  f.detectChanges();
  const pedida = () => http.expectOne((r) => r.method === 'GET' && r.url.endsWith(`${RUTA}/identified`));
  const primera = pedida();
  if (depositos) { primera.flush(lista(depositos)); f.detectChanges(); }
  const escrita = (cual: string) => http.expectOne((r) => r.method === 'POST' && r.url.endsWith(`${RUTA}/${cual}`));
  const fila = (id: string) => { const x = c.filas().find((r) => r.id === id); if (!x) throw new Error(`no está ${id}`); return x; };
  return { f, c, http, primera, pedida, escrita, fila, texto: () => (document.body.textContent ?? '').replace(/\s+/g, ' ') };
}

describe('[CSU.51] lo identificado contra Kepler', () => {
  it('abre por lo que no coincide, y cuenta como distinto el día imposible', () => {
    const { c } = montar();
    expect(c.filas().map((x) => x.id)).toEqual(['c', 'd', 'b', 'a']);
    expect(c.tira().map((t) => [t.label, t.value])).toEqual([['No coinciden', 2], ['Falta capturar', 1], ['Coinciden', 1], ['Sólo en Kepler', 0]]);
    expect(c.respuesta()?.titulo).toBe('2 de 4 no coinciden con Kepler');
    expect(c.respuesta()?.detalle).toMatch(/\$300\.20: aquí es la venta del martes 17 y en Kepler, la del lunes 16\./);
  });

  it('lo que falta capturar no se cuenta como si coincidiera', () => {
    expect(montar({}, [IGUAL, FALTA]).c.respuesta()?.titulo).toBe('Falta 1 de 2 por capturar en Kepler');
    TestBed.resetTestingModule();
    expect(montar({}, [IGUAL]).c.respuesta()?.titulo).toBe('Ninguno es distinto en Kepler');
    TestBed.resetTestingModule();
    const { c, texto } = montar({}, []);
    expect(c.respuesta()).toBeNull();
    expect(texto()).toMatch(/Ninguno identificado en estos días/);
  });

  it('sin estado de cuenta de esos días, eso dice: no que no haya ninguno', () => {
    const { f, primera, texto } = montar({}, null);
    primera.flush(lista([], { descarga_hasta: null }));
    f.detectChanges();
    expect(texto()).toMatch(/No hay estado de cuenta de esos días/);
    expect(texto()).not.toMatch(/Ninguno identificado/);
  });

  it('de una cuenta que no se concilia no se sabe: no cuenta como faltante ni como bien', () => {
    const { c, f, texto } = montar({}, [IGUAL, SIN_DATO]);
    expect(c.tira().map((t) => [t.label, t.value])).toEqual([['No coinciden', 0], ['Falta capturar', 0], ['Coinciden', 1], ['Sólo en Kepler', 0], ['Sin dato', 1]]);
    expect(c.respuesta()?.detalle).toBe('De los que llegaron del 16 al 22 de noviembre. De 1 no se sabe: su cuenta no se concilia con Kepler todavía.');
    c.abrir(c.filas().find((x) => x.id === 'e') ?? c.filas()[0]);
    f.detectChanges();
    expect(texto()).toMatch(/En Kepler ?Sin dato ?Esta cuenta no se concilia con Kepler todavía/);
    TestBed.resetTestingModule();
    expect(montar({}, [SIN_DATO]).c.respuesta()?.titulo).toBe('No se sabe si están en Kepler');
  });

  it('la tira, la tabla y el total cuentan los mismos', () => {
    const { c } = montar();
    c.sucursal.set('03');
    expect([c.tira().reduce((s, t) => s + Number(t.value), 0), c.visibles().length, c.cuantos(), c.suma()]).toEqual([3, 3, '3 de 4', 350.1]);
    c.estado.set('falta');
    expect([c.visibles().map((x) => x.id), c.cuantos(), c.suma()]).toEqual([['b'], '1 de 4', 200.1]);
    c.quitarFiltros();
    expect([c.cuantos(), c.suma()]).toEqual(['Total de 4', 650.3]);
    c.q.set('0000009');
    expect(c.visibles().map((x) => x.id)).toEqual(['c']);
    c.q.set('');
    c.fuente.set('persona');
    expect(c.visibles().map((x) => x.id)).toEqual(['b']);
  });

  it('un enlace abre los mismos filtros, y uno inventado no filtra', () => {
    const { c, primera } = montar({ from: '2026-11-16', to: '2026-11-22', branch: '06', kepler: 'distinto', source: 'nada' });
    expect([primera.request.params.get('date_from'), primera.request.params.get('date_to')]).toEqual(['2026-11-16', '2026-11-22']);
    expect([c.sucursal(), c.estado(), c.fuente(), c.visibles().map((x) => x.id)]).toEqual(['06', 'distinto', '', ['c']]);
  });

  it('si no carga, no afirma nada', () => {
    const { c, primera, f } = montar({}, null);
    primera.flush({}, { status: 403, statusText: 'x' });
    f.detectChanges();
    expect([c.respuesta(), c.filas().length]).toEqual([null, 0]);
    expect(c.err()).toMatch(/no tiene permiso para ver los depósitos/);
  });
});

describe('[CSU.51] corregir', () => {
  const VIERNES = { tipo: 'tienda' as const, sucursal: '03', dias: [{ dia_venta: '2026-11-20' }] };

  it('dice sobre qué respuesta corrige, y una sola vez', () => {
    const { c, f, escrita, pedida, fila } = montar();
    c.abrir(fila('b'));
    f.detectChanges();
    c.guardar(fila('b'), VIERNES);
    c.guardar(fila('b'), VIERNES);
    const req = escrita('identify');
    expect(req.request.body).toEqual({ ids: ['b'], respuesta: VIERNES, corrige: 'de-laura' });
    req.flush({ act_id: 'x', guardados: ['b'], no_guardados: [] });
    expect(c.abierto()).toBeNull();
    pedida().flush(lista([IGUAL]));
  });

  it('lo que se supo solo se corrige sin respuesta anterior', () => {
    const { c, escrita, fila } = montar();
    c.guardar(fila('a'), VIERNES);
    expect(escrita('identify').request.body).toMatchObject({ corrige: null });
  });

  it('si ya está en Kepler, avisa que allá sigue igual', () => {
    const { c, f, escrita, fila } = montar();
    const avisos: unknown[] = [];
    f.debugElement.injector.get(MessageService).messageObserver.subscribe((m) => avisos.push((m as { detail?: string }).detail));
    c.guardar(fila('c'), VIERNES);
    escrita('identify').flush({ act_id: 'x', guardados: ['c'], no_guardados: [] });
    c.guardar(fila('b'), VIERNES);
    escrita('identify').flush({ act_id: 'y', guardados: ['b'], no_guardados: [] });
    expect(avisos).toEqual(['BBVA 1111, $300.20. En Kepler sigue igual.', 'BBVA 1111, $200.10.']);
  });

  it('si la respuesta que ganó es de otra área, se ve pero no se puede corregir aquí', () => {
    const { c, f, escrita, fila } = montar();
    c.abrir(fila('a'));
    f.detectChanges();
    const form = () => document.querySelectorAll('app-de-quien-es-deposito').length;
    expect(form()).toBe(1);
    c.guardar(fila('a'), VIERNES);
    escrita('identify').flush({ act_id: null, guardados: [], no_guardados: [{ id: 'a', motivo: 'ya_identificado', detalle: 'x', actual: { act_id: 'de-tere', por: 'Tere', en: new Date().toISOString(), destino: { tipo: 'cliente', sucursal: '03', cliente: 'C1' }, cliente_nombre: 'Dulcería Inventada' } }] });
    f.detectChanges();
    expect([form(), c.avisoPeek()]).toEqual([0, 'No se guardó. Tere lo puso a nombre de Dulcería Inventada, hace un momento.']);
  });

  it('salir con una corrección a medias pregunta; con el panel cerrado, no', () => {
    const { c, f, fila } = montar();
    c.abrir(fila('a'));
    f.detectChanges();
    expect(c.hasUnsavedChanges()).toBe(false);
    c.panel()?.tocado.set(true);
    expect(c.hasUnsavedChanges()).toBe(true);
    c.abierto.set(null);
    f.detectChanges();
    expect(c.hasUnsavedChanges()).toBe(false);
  });

  it('si otra persona contestó antes, el panel sigue abierto con su respuesta', () => {
    const { c, f, escrita, pedida, fila, texto } = montar();
    c.abrir(fila('a'));
    f.detectChanges();
    c.guardar(fila('a'), VIERNES);
    escrita('identify').flush({ act_id: null, guardados: [], no_guardados: [{ id: 'a', motivo: 'ya_identificado', detalle: 'x', actual: { act_id: 'de-ana', por: 'Ana', en: new Date().toISOString(), destino: venta('06', '2026-11-18'), cliente_nombre: null } }] });
    pedida().flush(lista([IGUAL]));
    f.detectChanges();
    expect(c.abierto()?.persona?.act_id).toBe('de-ana');
    expect(texto()).toMatch(/No se guardó\. Ana lo puso en .*, mié 18, hace un momento\./);
    c.guardar(c.abierto() ?? fila('a'), VIERNES);
    expect(escrita('identify').request.body).toMatchObject({ corrige: 'de-ana' });
  });

  it('quitar la respuesta es sólo de ese depósito, y si otro la cambió antes lo dice', () => {
    const { c, http, escrita, fila } = montar();
    c.abrir(fila('b'));
    c.quitar(fila('b'));
    const req = escrita('undo');
    expect(req.request.body).toEqual({ act_id: 'de-laura', ids: ['b'] });
    req.flush({ deshechos: [] });
    expect([!!c.abierto(), c.avisoPeek()]).toEqual([true, 'No se quitó: otra persona la cambió antes.']);
    // Lo que nadie dijo no se puede quitar.
    c.quitar(fila('a'));
    http.expectNone((r) => r.url.endsWith(`${RUTA}/undo`));
  });
});
