import { TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import { of, throwError } from 'rxjs';
import type { BandejaDuplicados, ClaveDuplicada, GrupoDuplicado } from '@megadulces/contracts';
import { AltaClientesService } from '../alta-clientes.service';
import { AltaClientesDuplicadosComponent } from './alta-clientes-duplicados.component';

/** `[ALC.10.4.2]` «Repetidos en Kepler» con los grupos de las nueve sucursales. */
const clave = (c: string, activa: boolean): ClaveDuplicada => ({
  clave: c, nombre: `Cliente ${c}`, codigo_postal: null, saldo: null, ultima_venta: null, documentos: null, bases: 9, activa,
});
const grupo = (claves: ClaveDuplicada[], p: Partial<GrupoDuplicado> = {}): GrupoDuplicado => ({
  claves, mismo_nombre: false, pareja_clave_vieja: false, estado: 'pendiente', clave_conservar: null, claves_retirar: [], nota: null,
  decidido_por_nombre: null, decidido_el: null, activas: claves.filter((c) => c.activa).length, reabierto: false, ...p,
});
const BANDEJA: BandejaDuplicados = {
  clientes_en_kepler: 3300, migrada: true, puede_decidir: true,
  grupos: [
    grupo([clave('10045', true), clave('10226', false)]),
    grupo([clave('20001', true), clave('20002', true)]),
    grupo([clave('30001', false), clave('30002', false)]),
  ],
};

async function montar(o: { buscar?: string; decidir?: () => unknown } = {}) {
  TestBed.resetTestingModule();
  const duplicadosDeKepler = vi.fn(() => of(structuredClone(BANDEJA)));
  const decidirDuplicado = vi.fn(o.decidir ?? ((b: { estado: string; clave_conservar: string | null; nota: string | null }) => of({
    estado: b.estado, clave_conservar: b.clave_conservar, claves_retirar: [], nota: b.nota, decidido_por_nombre: 'Perla', decidido_el: '2026-12-16T18:00:00Z',
  })));
  const add = vi.fn();
  await TestBed.configureTestingModule({
    imports: [AltaClientesDuplicadosComponent],
    providers: [{ provide: AltaClientesService, useValue: { duplicadosDeKepler, decidirDuplicado } }, { provide: MessageService, useValue: { add } }],
  }).compileComponents();
  const fix = TestBed.createComponent(AltaClientesDuplicadosComponent);
  fix.componentRef.setInput('buscar', o.buscar ?? '');
  fix.componentRef.setInput('abierto', true);
  fix.detectChanges(); await fix.whenStable(); fix.detectChanges();
  return { cmp: fix.componentInstance, duplicadosDeKepler, decidirDuplicado, add };
}
const veo = (c: AltaClientesDuplicadosComponent) => c.visibles().map((g) => g.claves[0].clave);

describe('[ALC.10.4.2] Repetidos en Kepler', () => {
  it('abre en lo que cuenta para la meta; lo que ya no vende va aparte, con su conteo', async () => {
    const { cmp } = await montar();
    expect(veo(cmp)).toEqual(['10045', '20001']);
    cmp.vista.set('sin_venta');
    expect(veo(cmp)).toEqual(['30001']);
  });

  it('quien llega con una clave la ve, aunque su grupo no esté en «Por revisar»', async () => {
    expect(veo((await montar({ buscar: '10226' })).cmp)).toEqual(['10045']);
    const { cmp } = await montar({ buscar: '30002' });
    expect(cmp.vista()).toBe('todos');
    expect(veo(cmp)).toEqual(['30001']);
  });

  it('decidir quita ese grupo de la lista sin volver a pedirla toda', async () => {
    const { cmp, duplicadosDeKepler, decidirDuplicado } = await montar();
    cmp.abrirDecision(cmp.pendientes()[0]);
    cmp.conservar = '10045';
    cmp.guardar(cmp.pendientes()[0]);
    expect(decidirDuplicado).toHaveBeenCalledWith({ claves: ['10045', '10226'], estado: 'revisado', clave_conservar: '10045', nota: null });
    expect(veo(cmp)).toEqual(['20001']);
    expect(duplicadosDeKepler).toHaveBeenCalledTimes(1);
  });

  it('una decisión se puede cambiar, y parte de la que hay', async () => {
    const { cmp, decidirDuplicado } = await montar();
    cmp.noEsDuplicado(cmp.pendientes()[0]);
    const g = cmp.grupos()[0];
    expect(g.estado).toBe('no_es_duplicado');
    cmp.abrirDecision(g);
    expect(cmp.conservar).toBe(cmp.distintos);
    cmp.conservar = '10226';
    cmp.guardar(g);
    expect(decidirDuplicado).toHaveBeenLastCalledWith(expect.objectContaining({ estado: 'revisado', clave_conservar: '10226' }));
  });

  it('la retirada que sigue vendiendo se dice; la que ya no vende, no', async () => {
    const { cmp } = await montar();
    expect(cmp.retiradasQueVenden(grupo([clave('1', true), clave('2', true)], { estado: 'revisado', clave_conservar: '1' }))).toBe('2');
    expect(cmp.retiradasQueVenden(grupo([clave('1', true), clave('2', false)], { estado: 'revisado', clave_conservar: '1' }))).toBe('');
    expect(cmp.retiradasQueVenden(grupo([clave('1', true), clave('2', true)], { estado: 'no_es_duplicado' }))).toBe('');
  });

  it('⛔ NEGATIVA: si el servidor no guarda, el grupo sigue pendiente y se dice por qué', async () => {
    const { cmp, add } = await montar({ decidir: () => throwError(() => ({ status: 409, error: { message: 'A este grupo le falta la clave C1003.' } })) });
    cmp.noEsDuplicado(cmp.pendientes()[0]);
    expect(veo(cmp)).toEqual(['10045', '20001']);
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'error', detail: expect.stringContaining('C1003') }));
    expect(cmp.guardando()).toBe(false);
  });

  it('lo que no se ha pedido no se dice como «sin ventas»', async () => {
    const { cmp } = await montar();
    expect(cmp.comoVa(clave('1', true))).toBe('vende');
    expect(cmp.comoVa({ ...clave('1', false), bases: 3 })).toBe('sin venta en 90 días · sólo en 3 de 9 sucursales');
    expect(cmp.comoVa({ ...clave('1', true), ultima_venta: '2026-11-30', documentos: 7 })).toBe('vende · última venta 30/11/2026 · 7 documentos en 2 años');
  });
});
