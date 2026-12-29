import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { defer, of, throwError } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { marcaDeAgua, problemasDelEvento, textoParaHuella, huecos, type EventoCaja, type RespuestaLoteCaja } from '@megadulces/contracts/pos/protocolo-caja';
import type { EmbarqueDeRuta } from '@megadulces/contracts/pos/ruta-directa';
import type { VerificadorSnapshotItem } from '@megadulces/contracts';
import { buscarEnCatalogo, aBuscable, productosPorCodigo } from '@megadulces/ui-web';
import { AlmacenEnMemoria, sha256Hex } from '@megadulces/ui-web/caja';
import { ConnectivityService, PermissionsService } from '@megadulces/ui-web/campo';
import { DatosRutaService } from '../datos/datos-ruta.service';
import { PreciosRutaService } from '../datos/precios-ruta.service';
import { SesionService } from '../sesion/sesion.service';
import { ALMACEN_DE_LA_CAJA } from './almacen-de-la-caja';
import { CamionRutaService } from './camion-ruta.service';
import { RespaldoRutaService } from './respaldo-ruta.service';
import { VentaRutaService } from './venta-ruta.service';

/** Catálogo inventado: ningún precio ni nombre es del negocio. */
export const PRODUCTOS: VerificadorSnapshotItem[] = [
  { c: 'A1', b: ['7501000000011', '7501000000012'], bu: ['PZA', 'CJA'], n: 'Paleta de prueba', u: [{ u: 'PZA', p: 10, s: 5, f: 1 }, { u: 'CJA', p: 90, s: 5, f: 10 }], t: [0, 8] },
  { c: 'B2', b: ['7501000000028', '7501000000099'], bu: ['PZA', 'PZA'], n: 'Chicle de prueba', u: [{ u: 'PZA', p: 5.5, s: 5, f: 1 }], t: [16, 0] },
  { c: 'C3', b: ['7501000000099'], bu: ['PZA'], n: 'Mazapán de prueba', u: [{ u: 'PZA', p: 7, s: 5, f: 1 }], t: [0, 8] },
  { c: 'G4', b: ['7501000000042'], bu: ['KG'], n: 'Gomita a granel de prueba', u: [{ u: 'KG', p: 80, s: 5, f: 1 }], t: [0, 8] },
  { c: 'S5', b: ['7501000000059'], bu: ['PZA'], n: 'Sin impuestos', u: [{ u: 'PZA', p: 9, s: 5, f: 1 }] },
  { c: 'P6', b: ['7501000000066'], bu: ['PZA'], n: 'Promo', u: [{ u: 'PZA', p: 9, s: 5, f: 1 }], t: [0, 8], pm: 1 },
  { c: 'Z7', b: ['7501000000073'], bu: ['PZA'], n: 'Sin precio', u: [{ u: 'PZA', p: 0, s: 5, f: 1 }], t: [0, 8] },
];
const CLIENTES = [
  { id: 'c1', code: '101', name: 'Abarrotes Uno', whatsapp: '4431234567' },
  { id: 'c2', code: '102', name: 'Dulcería Dos', whatsapp: null },
];

/**
 * La central de mentira: recibe un lote con las reglas del protocolo (huella, cadena, un consecutivo por evento, repetir no
 * duplica). `falla`: el estado HTTP con el que contesta; `pierde`: guarda y la respuesta se pierde en el camino.
 */
export class CentralDePrueba {
  readonly equipos = new Map<string, { sucursal: string; label: string }>();
  readonly eventos = new Map<number, EventoCaja>();
  embarques: EmbarqueDeRuta[] = [];
  falla = 0; pierde = 0; llamadas = 0;
  async recibir(id: string, evs: EventoCaja[]): Promise<RespuestaLoteCaja> {
    this.llamadas++;
    if (this.falla) throw { status: this.falla };
    const caja = this.equipos.get(id), resultados: RespuestaLoteCaja['resultados'] = [];
    for (const e of JSON.parse(JSON.stringify(evs)) as EventoCaja[]) {
      const no = (motivo: any) => resultados.push({ event_id: e.event_id, seq: e.seq, estado: 'rechazado', motivo });
      if (!caja) { no('dispositivo_no_registrado'); continue; }
      if (problemasDelEvento(e).length || (await sha256Hex(textoParaHuella(e))) !== e.hash) { no('mal_formado'); continue; }
      if (e.warehouse_code !== caja.sucursal) { no('sucursal_distinta'); continue; }
      const ya = this.eventos.get(e.seq);
      if (ya) { if (ya.hash === e.hash) resultados.push({ event_id: e.event_id, seq: e.seq, estado: 'duplicado' }); else no('seq_ocupado'); continue; }
      const antes = this.eventos.get(e.seq - 1);
      if (antes && antes.hash !== e.prev_hash) { no('cadena_rota'); continue; }
      this.eventos.set(e.seq, e);
      resultados.push({ event_id: e.event_id, seq: e.seq, estado: 'nuevo' });
    }
    if (this.pierde > 0) { this.pierde--; throw { status: 0 }; }
    const s = [...this.eventos.keys()];
    return { device_id: id, marca: marcaDeAgua(s), max: Math.max(0, ...s), huecos: huecos(s), resultados };
  }
}

export interface Mundo { supervisor: { pin: string; username: string } | null; central: CentralDePrueba; permisos: string[]; almacen: AlmacenEnMemoria; offline: ReturnType<typeof signal<boolean>>; usuario: string; conCopia: boolean; demora: number; clientesFallan: boolean }
export const mundo = (): Mundo => ({ supervisor: { pin: '480913', username: 'SUPER1' }, central: new CentralDePrueba(), permisos: [], almacen: new AlmacenEnMemoria(), offline: signal(false), usuario: 'vende21', conCopia: true, demora: 0, clientesFallan: false });

export function proveedores(m: Mundo) {
  const bs = PRODUCTOS.map((p) => aBuscable(p, []));
  const copia = signal<unknown>(null);
  const estado = { sucursal: '01', generado: new Date().toISOString() };
  return [
    provideRouter([]),
    { provide: ALMACEN_DE_LA_CAJA, useValue: m.almacen },
    RespaldoRutaService, CamionRutaService,
    { provide: PermissionsService, useValue: { has: (p: string) => m.permisos.includes(p) } },
    { provide: HttpClient, useValue: {
      get: (url: string) => (url.endsWith('/route/loads') ? (m.offline() ? throwError(() => ({ status: 0 })) : of({ ruta: '21', embarques: m.central.embarques, generated_at: '', data_as_of: new Date().toISOString() }))
        : url.endsWith('/route/trucks') ? (m.offline() ? throwError(() => ({ status: 0 })) : of(['21', '22'])) : url.endsWith('/keys') ? (m.offline() ? throwError(() => ({ status: 0 })) : of({ warehouse_code: '01', llaves: [], hay_pin: !!m.supervisor, generated_at: new Date().toISOString() })) : m.offline() ? throwError(() => ({ status: 0 })) : of([...m.central.equipos.values()].map((e) => ({ label: e.label })))),
      post: (url: string, b: any) => defer(async () => {
        if (m.offline()) throw { status: 0 };
        if (url.endsWith('/approvals')) {
          if (m.central.falla) throw { status: m.central.falla };
          if (!m.supervisor) return { ok: false, motivo: 'sin_configurar', mensaje: 'Nadie de esta sucursal ha registrado su teléfono ni su PIN.' };
          return b.pin === m.supervisor.pin ? { ok: true, id: b.id, metodo: 'pin', username: m.supervisor.username, nombre: 'Supervisor de prueba' } : { ok: false, motivo: 'pin_malo', mensaje: 'Ese PIN no es de nadie que autorice en esta sucursal.' };
        }
        if (url.endsWith('/events')) return m.central.recibir(decodeURIComponent(url.split('/').at(-2)!), b.events);
        m.central.equipos.set(b.device_id, { sucursal: b.warehouse_code, label: b.label });
        return { nuevo: true };
      }),
    } },
    { provide: SesionService, useValue: { user: () => ({ username: m.usuario }) } },
    { provide: ConnectivityService, useValue: { offline: m.offline } },
    { provide: DatosRutaService, useValue: {
      sucursal: async () => { if (m.offline()) throw new Error('red'); return { id: 's', code: '01', name: 'Padre Hidalgo' }; }, rutas: async () => ['Ruta 21'],
      clientes: async () => { if (m.clientesFallan) throw new Error('red'); return { data: CLIENTES, total: 2 }; },
    } },
    { provide: PreciosRutaService, useValue: {
      copia, bajandoCopia: signal(false),
      asegurarCopia: async () => { copia.set(m.conCopia ? estado : null); return { copia: m.conCopia ? estado : null, fallo: null }; },
      ultimaCopia: async () => (m.conCopia ? estado : null),
      productosEnCopia: async (c: string) => { if (m.demora) await new Promise((r) => setTimeout(r, m.demora)); return productosPorCodigo(bs, c).map((b) => b.item); },
      buscarEnCopia: async (_s: string, t: string, n: number) => buscarEnCatalogo(bs, t, n),
    } },
  ];
}

/** El equipo ya dado de alta en la central, como lo entrega Sistemas. */
export async function registrado(m: Mundo, sucursal = '01'): Promise<void> {
  const id = crypto.randomUUID();
  m.central.equipos.set(id, { sucursal, label: 'Ruta 21' });
  await m.almacen.guardarIdentidad({ device_id: id, warehouse_code: sucursal, label: 'Ruta 21', registrada: true });
}

/** Abre la caja como si se acabara de prender el equipo: lo guardado sigue, la memoria no. */
export async function prender(m: Mundo): Promise<VentaRutaService> {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [...proveedores(m), VentaRutaService] });
  const v = TestBed.inject(VentaRutaService);
  await v.iniciar();
  return v;
}
