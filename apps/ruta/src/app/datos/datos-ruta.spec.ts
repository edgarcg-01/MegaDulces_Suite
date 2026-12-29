import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { SesionService } from '../sesion/sesion.service';
import { DatosRutaService } from './datos-ruta.service';
import { GuardadoDb } from './guardado.db';

const disco = new Map<string, unknown>();
let quien = 'vende21';
const armar = () => {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
    { provide: SesionService, useValue: { user: () => ({ username: quien }) } },
    { provide: GuardadoDb, useValue: { guardarClientes: async (d: string, x: unknown) => { disco.set(d, structuredClone(x)); }, getClientes: async (d: string) => disco.get(d) } }] });
  return { d: TestBed.inject(DatosRutaService), red: TestBed.inject(HttpTestingController) };
};
const pedir = (contesta: (r: ReturnType<HttpTestingController['expectOne']>) => void) => {
  const { d, red } = armar(), p = d.clientes(); contesta(red.expectOne((q) => q.url.endsWith('/commercial/customers') && q.params.get('mine') === 'true')); return p;
};
beforeEach(() => { disco.clear(); quien = 'vende21'; });

describe('[RD.CAJA.9] los clientes, también sin señal', () => {
  const llega = { data: [{ id: 'c1', code: '101', name: 'Abarrotes Uno', whatsapp: '4431234567', credit_limit: 5000, address: 'Calle 1' }], total: 1 };
  it('sin señal contesta con los últimos que bajó esa persona', async () => {
    await pedir((r) => r.flush(llega)); const g = await pedir((r) => r.error(new ProgressEvent('error')));
    expect(g).toEqual({ data: [{ id: 'c1', code: '101', name: 'Abarrotes Uno', whatsapp: '4431234567' }], total: 1 });
  });
  it('no guarda en el equipo lo que la caja no usa', async () => { await pedir((r) => r.flush(llega)); expect(JSON.stringify([...disco])).not.toMatch(/credit_limit|Calle/); });
  it('no enseña los clientes de otra persona', async () => { await pedir((r) => r.flush(llega)); quien = 'otro'; await expect(pedir((r) => r.error(new ProgressEvent('error')))).rejects.toBeTruthy(); });
});
