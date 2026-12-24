import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { HrCandidatoFichaDto, HrCasilleroDto } from '@megadulces/contracts';
import { HR_HOY_NOTA_NO_CONTESTO } from '@megadulces/contracts';
import { ReclutamientoService } from '../reclutamiento.service';
import { RhCandidatoFichaComponent } from './rh-candidato-ficha.component';

/**
 * `[RH.17.7]` R2.b–d · el pulido de la ficha: «¿Qué pasó?», «Rechazar…», Llamar/WhatsApp, «Le falta» y el detalle
 * plegado. Lo que se defiende: cada botón nuevo manda EXACTAMENTE lo mismo que su par de «Hoy» (`planDe`), nada sale
 * antes de los 5 s ni tras «Deshacer», y quien sólo ve no tiene con qué escribir.
 * Los valores esperados están escritos a mano desde `planDe` (`hoy-formato.ts`) y `reclutamiento.service.ts`.
 */
const ID = 'c0000000-0000-4000-8000-000000000001';
const OTRO = 'c0000000-0000-4000-8000-000000000002';
const CASILLEROS: HrCasilleroDto[] = [{ key: 'cv', label: 'Currículum vitae', obligatorio: true }, { key: 'ine', label: 'INE', obligatorio: true }];
function ficha(o: Partial<HrCandidatoFichaDto> = {}): HrCandidatoFichaDto {
  return {
    id: ID, full_name: 'Ana Prueba', phone: '(351) 123-4567', phone_key: '3511234567', city_branch: 'Zamora', ciudad: 'Zamora', position_interest: 'Cajera',
    stage: 'filtro_inicial', stage_raw: 'filtro_inicial', source: 'portal', traffic_light: null, has_cv: true, no_rehire: false, is_spam: false,
    created_at: '2026-10-01T15:00:00Z', last_activity_at: null, deleted_at: null, deletion_reason: null,
    email: null, legacy_portal_id: null, job_posting_id: null, origin: null, bot_state: null, commute_time: '20 min', availability: 'Inmediata',
    previous_employer: 'Tienda Ejemplo', desired_salary: '9,000', rfc: null, nss: null, relative_in_company: null, rehire_note: null, cv_url: null,
    cv_back_url: null, cv_format: null, license_url: null, documents: [], documentos_faltantes: ['ine'], requested_documents: [],
    application: null, aptitude_rubric: null, aptitude_eval: null, portal_data: {}, no_rehire_reason: null, no_rehire_by_name: null,
    no_rehire_at: null, spam_reason: null, spam_by_name: null, spam_at: null, merged_into_id: null, absorbidos: [],
    transiciones: [], eventos: [], mismo_telefono: [], ...o,
  };
}
type Llamada = [metodo: string, ...args: unknown[]];

describe('[RH.17.7] R2 · ficha pulida', () => {
  let fix: ComponentFixture<RhCandidatoFichaComponent>;
  let llamadas: Llamada[];
  const c = () => fix.componentInstance;
  const el = () => fix.nativeElement as HTMLElement;
  const texto = () => (el().textContent ?? '').replace(/\s+/g, ' ');
  /** Un botón por el principio de su texto, dentro de un contenedor (para no confundir «No contestó» con el motivo de rechazo). */
  const boton = (t: string, dentro = '.cf') => [...el().querySelectorAll(`${dentro} button`)]
    .find((b) => b.textContent?.replace(/\s+/g, ' ').trim().startsWith(t)) as HTMLButtonElement | undefined;
  const pulsar = (t: string, dentro?: string) => { const b = boton(t, dentro); expect(b, `botón «${t}»`).toBeTruthy(); b!.click(); fix.detectChanges(); };
  const escrituras = () => llamadas.filter(([m]) => m !== 'ficha');

  async function render(f: HrCandidatoFichaDto, gestiona = true) {
    llamadas = [];
    const anota = (m: string, r: () => unknown) => vi.fn((...a: unknown[]) => { llamadas.push([m, ...a]); return r(); });
    const api = {
      evento: anota('evento', () => of({})), moverEtapa: anota('moverEtapa', () => of(f)), ficha: anota('ficha', () => of(f)),
      crearLiga: anota('crearLiga', () => of({ url: 'https://suite/liga/t', expires_at: '2026-10-20T00:00:00Z', mensaje: 'm', whatsapp_url: null })),
    };
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({ imports: [RhCandidatoFichaComponent], providers: [{ provide: ReclutamientoService, useValue: api }] }).compileComponents();
    fix = TestBed.createComponent(RhCandidatoFichaComponent);
    fix.componentRef.setInput('ficha', f);
    fix.componentRef.setInput('casilleros', CASILLEROS);
    fix.componentRef.setInput('gestiona', gestiona);
    fix.detectChanges();
    await fix.whenStable();
  }
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ «No contestó»: nada sale antes de guardar; luego EXACTAMENTE el contacto que cuenta los intentos de «Hoy»', async () => {
    await render(ficha());
    pulsar('No contestó', 'section[aria-label="Qué pasó"]');
    expect(escrituras()).toEqual([]);                                   // ⛔ 5 s para deshacer
    expect(boton('Deshacer')).toBeTruthy();
    await c().guardarYa();
    expect(escrituras()).toEqual<Llamada[]>([['evento', ID, { event_type: 'contacto', channel: 'llamada', note: HR_HOY_NOTA_NO_CONTESTO }]]);
    expect(HR_HOY_NOTA_NO_CONTESTO).toBe('No contestó');
  });

  it('⭐ «Le interesa» anota el contacto y NO mueve de etapa (para eso está «Pasar a»)', async () => {
    await render(ficha());
    pulsar('Le interesa', 'section[aria-label="Qué pasó"]');
    await c().guardarYa();
    expect(escrituras()).toEqual<Llamada[]>([['evento', ID, { event_type: 'contacto', channel: 'llamada', note: 'Le interesa' }]]);
  });

  it('«Agendé entrevista» pide día y hora; guarda la entrevista sin mover de etapa, aunque esté en Filtro', async () => {
    await render(ficha());
    pulsar('Agendé entrevista', 'section[aria-label="Qué pasó"]');
    const dia = c().dias[0].value;
    c().hora.set('11:00');
    pulsar('Agendar');
    await c().guardarYa();
    expect(escrituras()).toEqual<Llamada[]>([['evento', ID, { event_type: 'entrevista', channel: 'llamada', note: `Entrevista agendada: ${dia} 11:00` }]]);
  });

  it('⭐ «Rechazar…» + «Sueldo»: Rechazado y luego la nota, igual que «Ya no le interesa» de «Hoy»', async () => {
    await render(ficha({ stage: 'entrevista_rh', stage_raw: 'entrevista_rh' }));
    pulsar('Sueldo', '.cf-motivos');
    await c().guardarYa();
    expect(escrituras()).toEqual<Llamada[]>([
      ['moverEtapa', ID, 'rechazado', false],
      ['evento', ID, { event_type: 'nota', channel: 'portal', note: 'Se cerró: Sueldo' }],
    ]);
  });

  it('⛔ «Rechazar…» sin motivo no llama a nada (el botón de «otro motivo» está apagado)', async () => {
    await render(ficha());
    expect(boton('Rechazar con este motivo')!.disabled).toBe(true);
    c().otroMotivo.set('ab');
    fix.detectChanges();
    expect(boton('Rechazar con este motivo')!.disabled).toBe(true);
    c().rechazar('   ');
    await c().guardarYa();
    expect(escrituras()).toEqual([]);
  });

  it('⛔ «Deshacer» antes de los 5 s: no sale nada', async () => {
    await render(ficha());
    pulsar('No contestó', 'section[aria-label="Qué pasó"]');
    pulsar('Deshacer');
    await c().guardarYa();
    expect(escrituras()).toEqual([]);
    expect(texto()).toContain('Deshecho: no se guardó nada.');
  });

  it('⛔ un doble clic en «No contestó» guarda una sola vez', async () => {
    await render(ficha());
    const b = boton('No contestó', 'section[aria-label="Qué pasó"]')!;
    b.click(); fix.detectChanges(); b.click(); fix.detectChanges();
    await c().guardarYa();
    expect(escrituras().length).toBe(1);
  });

  it('⛔ al cambiar de persona con algo pendiente, se guarda en la persona CORRECTA y no pisa la ficha nueva', async () => {
    await render(ficha());
    const nueva = vi.fn();
    c().actualizada.subscribe(nueva);
    pulsar('No contestó', 'section[aria-label="Qué pasó"]');
    fix.componentRef.setInput('ficha', ficha({ id: OTRO, full_name: 'Otra Prueba' }));
    fix.detectChanges();
    await c().guardarYa();
    expect(escrituras()).toEqual<Llamada[]>([['evento', ID, { event_type: 'contacto', channel: 'llamada', note: 'No contestó' }]]);
    expect(nueva).not.toHaveBeenCalled();
  });

  it('⭐ Llamar y WhatsApp arriba, con las ligas de «Hoy»; sin teléfono no se pintan', async () => {
    await render(ficha(), false);
    const ligas = [...el().querySelectorAll('.cf-contacto a')].map((a) => a.getAttribute('href'));
    expect(ligas).toEqual(['tel:3511234567', 'https://wa.me/523511234567']);
    await render(ficha({ phone: null }));
    expect(el().querySelector('.cf-contacto')).toBeNull();
  });

  it('⛔ NEGATIVA — quien sólo ve: sin «¿Qué pasó?», sin «Rechazar…», sin botones en «Le falta»', async () => {
    await render(ficha(), false);
    expect(el().querySelector('section[aria-label="Qué pasó"]')).toBeNull();
    expect(texto()).not.toContain('Rechazar…');
    expect(boton('Deshacer')).toBeUndefined();
    expect(el().querySelector('.cf-falta button')).toBeNull();
    expect(texto()).toContain('Documentos: faltan 1 obligatorio(s)');   // pero sí ve qué falta
  });

  it('en la papelera: ni «¿Qué pasó?» ni «Le falta» ni «Más»; sólo «Restaurar»', async () => {
    await render(ficha({ deleted_at: '2026-10-05T00:00:00Z', deletion_reason: 'manual' }));
    expect(el().querySelector('section[aria-label="Qué pasó"]')).toBeNull();
    expect(el().querySelector('section[aria-label="Le falta"]')).toBeNull();
    expect(texto()).not.toContain('Más acciones');
    expect(boton('Restaurar')).toBeTruthy();
  });

  it('«Le falta»: un renglón por cosa; «Crear liga» crea la del cuestionario y abre su sección', async () => {
    await render(ficha());
    const renglones = [...el().querySelectorAll('.cf-falta li > span:first-child')].map((s) => s.textContent?.trim());
    expect(renglones).toEqual(['Documentos: faltan 1 obligatorio(s)', 'Cuestionario: sin contestar', 'Entrevista STAR: el encargado no la contesta', 'Psicométricas: sin capturar']);
    pulsar('Crear liga', '.cf-falta');
    expect(escrituras()).toEqual<Llamada[]>([['crearLiga', ID, 'liderazgo']]);
    expect((el().querySelector('details[aria-label="Cuestionario de liderazgo"]') as HTMLDetailsElement).open).toBe(true);
  });

  it('para la llamada: 5 datos a la vista y «Ver todos sus datos (10 más)» con exactamente 10', async () => {
    await render(ficha());
    const visibles = [...el().querySelectorAll('section[aria-label="Datos"] > .cf-datos dt')].map((d) => d.textContent);
    expect(visibles).toEqual(['Teléfono', 'Disponibilidad', 'Tiempo de traslado', 'Sueldo que pide', 'Empresa anterior']);
    expect(texto()).toContain('Ver todos sus datos (10 más)');
    expect(el().querySelectorAll('.cf-mas-datos dt').length).toBe(10);
  });

  // ── Lo que encontró la auditoría de diseño (2026-12-24) ──
  it('⛔ rechazar y apretar «Pasar a» antes de los 5 s: primero se guarda el rechazo y DESPUÉS el paso (gana lo último)', async () => {
    await render(ficha({ stage: 'entrevista_rh', stage_raw: 'entrevista_rh' }));
    pulsar('Sueldo', '.cf-motivos');
    await new Promise((r) => setTimeout(r, 500));             // pasa el freno de doble clic, sigue dentro de los 5 s
    fix.detectChanges();
    pulsar('Pasar a Aptitudes y Entrevista Técnica');
    await new Promise((r) => setTimeout(r, 0));
    expect(escrituras()).toEqual<Llamada[]>([
      ['moverEtapa', ID, 'rechazado', false],
      ['evento', ID, { event_type: 'nota', channel: 'portal', note: 'Se cerró: Sueldo' }],
      ['moverEtapa', ID, 'aptitudes', false],
    ]);
    expect(llamadas.filter(([m]) => m === 'ficha')).toEqual([]);  // no relee: una lectura vieja no pisa la ficha nueva
  });

  it('ya rechazado (sin «no apto»): el desplegable dice «Marcar no apto…», no «Rechazar…», y no hay «Le falta»', async () => {
    await render(ficha({ stage: 'rechazado', stage_raw: 'rechazado' }));
    const resumenes = [...el().querySelectorAll('.cf-desp > summary')].map((s) => s.textContent?.trim());
    expect(resumenes).toContain('Marcar no apto…');
    expect(resumenes).not.toContain('Rechazar…');
    expect(el().querySelector('section[aria-label="Le falta"]')).toBeNull();
  });
});
