import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { of } from 'rxjs';

import type { SolicitudAlta } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { AltaClientesService } from '../alta-clientes.service';
import { ComercialAltaClientesComponent } from './comercial-alta-clientes.component';

/**
 * `[ALC.7.7]` **La acción de la fila no puede ofrecer dar de alta lo que Kepler ya tiene.**
 *
 * `[ALC.7.6]` invirtió la pantalla —la Suite da de alta, ligar es la excepción— y al hacerlo dejó
 * «Ligar» sólo para la ficha que la propia Suite ya había escrito. La otra excepción, que es la
 * mayoría de la bandeja, se perdió: cuando Kepler ya tiene una ficha con ese RFC en esa sucursal,
 * el botón ofrecía «Dar de alta», que escribe una SEGUNDA ficha del mismo cliente — y nada río
 * abajo lo frena: `bloqueoDeEscritura` mira estado, permiso, hallazgos, interruptor, conexiones y
 * tope, nunca las coincidencias.
 *
 * *Medido en prod el 2026-12-09, antes del arreglo: las 3 solicitudes «lista para Kepler» tenían su
 * coincidencia en su propia sucursal (claves 10842, 10839, 10838) y el botón decía «Dar de alta» en
 * las 3. El interruptor `cliente` estaba encendido en las nueve, con tope de 10 al día.*
 */
const BASE = {
  id: '11111111-1111-1111-1111-111111111111', folio: 'ALC-00110', origen: 'constancia', branch: '03',
  tipo_persona: 'moral', rfc: 'TCI121023F10', curp: null, nombre_fiscal: 'EXHIBIDORA DE PRUEBA',
  regimen_capital: null, nombre_comercial: null, regimen_fiscal: '601', codigo_postal_fiscal: '59300',
  uso_cfdi: 'G01', forma_pago: '01', ficha: { nombre: 'EXHIBIDORA DE PRUEBA' },
  vendedor_code: null, grupo_code: null, zona_code: '10000',
  credito_solicitado: 0, plazo_dias: 0, descuento_pct: 0, comentarios: null, credito: null,
  constancia_key: null, constancia_emitida_el: null, customer_id: null, ubicacion: null,
  erp_customer_code: null, ligada_el: null, creada_por: null, creada_por_nombre: null,
  creada_el: '2026-12-08T10:00:00.000Z', coincidencias_kepler: [],
  credito_decidido_por_quien_la_creo: false, kepler: null, lectura_documento: null,
} as unknown as SolicitudAlta;

const solicitud = (x: Partial<SolicitudAlta>): SolicitudAlta => ({ ...BASE, ...x }) as SolicitudAlta;

const COINCIDENCIA = { clave: '10839', nombre: 'EXHIBIDORA DE PRUEBA', rfc: 'TCI121023F10', sucursales: ['03'], coincide_rfc: true };

async function montar(puedeCapturar: boolean, solicitudes: SolicitudAlta[]) {
  await TestBed.configureTestingModule({
    imports: [ComercialAltaClientesComponent],
    providers: [
      provideRouter([]),
      { provide: AltaClientesService, useValue: { catalogos: () => of({ branch: null, sucursales: [], zonas: [], grupos: [], vendedores: [], regimenes: [], usos_cfdi: [], formas_pago: [], sugeridos: {} }), bandeja: () => of({ solicitudes, conteo: { credito_por_aprobar: 0, lista_para_kepler: solicitudes.length, ligada: 0 }, puede_aprobar_credito: false }) } },
      { provide: MessageService, useValue: { add: () => undefined } },
      { provide: PermissionsService, useValue: { has: (p: string) => puedeCapturar && p === Permission.COMMERCIAL_ALTA_CLIENTES } },
    ],
  }).compileComponents();
  const fix = TestBed.createComponent(ComercialAltaClientesComponent);
  fix.detectChanges();
  return fix.componentInstance;
}

describe('[ALC.7.7] la acción que ofrece la fila', () => {
  it('⛔ con una ficha de Kepler con el mismo RFC, NO ofrece dar de alta otra', async () => {
    const s = solicitud({ estado: 'lista_para_kepler', coincidencias_kepler: [COINCIDENCIA] });
    const cmp = await montar(true, [s]);
    expect(cmp.accion(s)).not.toBe('Dar de alta');
    expect(cmp.accion(s)).toBe('Ligar');
  });

  it('sin coincidencia, la Suite la da de alta: ése es el camino de todos los días', async () => {
    const s = solicitud({ estado: 'lista_para_kepler', coincidencias_kepler: [] });
    const cmp = await montar(true, [s]);
    expect(cmp.accion(s)).toBe('Dar de alta');
  });

  it('ya escrita por la Suite: falta ligarla', async () => {
    const s = solicitud({
      estado: 'lista_para_kepler',
      kepler: { clave: '10850', escrita_el: '2026-12-09T10:00:00.000Z', intentada_el: '2026-12-09T09:59:00.000Z', intentada_por_nombre: 'Caja', servidores: [] },
    });
    const cmp = await montar(true, [s]);
    expect(cmp.accion(s)).toBe('Ligar');
  });

  it('quien sólo consulta no recibe ninguna de las dos', async () => {
    const s = solicitud({ estado: 'lista_para_kepler', coincidencias_kepler: [COINCIDENCIA] });
    const cmp = await montar(false, [s]);
    expect(cmp.accion(s)).toBe('Ver ficha');
  });

  it('el KPI no promete ligar y ofrecer dar de alta a la vez', async () => {
    const s = solicitud({ estado: 'lista_para_kepler', coincidencias_kepler: [COINCIDENCIA] });
    const cmp = await montar(true, [s]);
    const kpi = cmp.kpis().find((k) => k.label === 'Por dar de alta en Kepler');
    expect(kpi?.sub).toContain('lígalas');
    expect(cmp.accion(s)).toBe('Ligar');
  });

  it('una cancelada con el mismo RFC no engorda el conteo del KPI', async () => {
    const viva = solicitud({ estado: 'lista_para_kepler', coincidencias_kepler: [COINCIDENCIA] });
    const muerta = solicitud({ id: '22222222-2222-2222-2222-222222222222', estado: 'cancelada', coincidencias_kepler: [COINCIDENCIA] });
    const cmp = await montar(true, [viva, muerta]);
    expect(cmp.conCoincidencia()).toBe(1);
  });
});
