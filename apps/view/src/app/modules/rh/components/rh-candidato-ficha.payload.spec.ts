import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { HrCandidatoFichaDto, HrCasilleroDto, HrDocumentoDto } from '@megadulces/contracts';
import { HR_AVANCE_SIN_MINIMOS } from '@megadulces/contracts';
import { ReclutamientoService } from '../reclutamiento.service';
import { RhCandidatoFichaComponent } from './rh-candidato-ficha.component';

/**
 * `[RH.17.7]` R2.a · la PRUEBA DE ORO de la ficha del candidato: qué método del servicio se llama y con qué argumentos
 * EXACTOS, por cada acción que ya existía. Se escribió antes del pulido y corrió en verde sobre el código de prod
 * (`3229dd7ab`); el pulido no la cambia.
 *
 * ⛔ La tabla esperada está escrita a mano desde `reclutamiento.service.ts` (el testigo), no copiada de una corrida.
 * Lo que NO cubre: `subirDocumento` (pasa por FileReader; lo cubre la prueba existente del expediente sólo en texto).
 */
const ID = 'c0000000-0000-4000-8000-000000000001';
const OTRO = 'c0000000-0000-4000-8000-000000000002';
const CASILLEROS: HrCasilleroDto[] = [
  { key: 'cv', label: 'Currículum vitae', obligatorio: true },
  { key: 'ine', label: 'INE', obligatorio: true },
  { key: 'licencia', label: 'Licencia de manejo', obligatorio: false },
];
const doc = (o: Partial<HrDocumentoDto>): HrDocumentoDto => ({
  llave: 'k-cv', slot: 'cv', file_name: 'cv.pdf', content_type: 'application/pdf', url: 'https://firmada/k', en_bucket: true, origen: 'suite',
  recibido_en: null, subido_por_nombre: 'rh', vigente: true, retired_at: null, retired_by_name: null, retire_reason: null, ...o,
});
function ficha(o: Partial<HrCandidatoFichaDto> = {}): HrCandidatoFichaDto {
  return {
    id: ID, full_name: 'Ana Prueba', phone: '3511234567', phone_key: '3511234567', city_branch: 'Zamora', ciudad: 'Zamora', position_interest: 'Cajera',
    stage: 'entrevista_rh', stage_raw: 'entrevista_rh', source: 'portal', traffic_light: null, has_cv: true, no_rehire: false, is_spam: false,
    created_at: '2026-10-01T15:00:00Z', last_activity_at: null, deleted_at: null, deletion_reason: null,
    email: 'ana@prueba.test', legacy_portal_id: null, job_posting_id: null, origin: null, bot_state: null, commute_time: null, availability: null,
    previous_employer: null, desired_salary: null, rfc: null, nss: null, relative_in_company: null, rehire_note: null, cv_url: null,
    cv_back_url: null, cv_format: null, license_url: null, documents: [doc({})], documentos_faltantes: ['ine'], requested_documents: [],
    application: null, aptitude_rubric: null, aptitude_eval: null, portal_data: {}, no_rehire_reason: null, no_rehire_by_name: null,
    no_rehire_at: null, spam_reason: null, spam_by_name: null, spam_at: null, merged_into_id: null, absorbidos: [],
    transiciones: [], eventos: [], mismo_telefono: [], ...o,
  };
}

type Llamada = [metodo: string, ...args: unknown[]];

describe('[RH.17.7] R2.a · lo que la ficha le pide al servidor (prueba de oro)', () => {
  let fix: ComponentFixture<RhCandidatoFichaComponent>;
  let llamadas: Llamada[];
  let api: Record<string, ReturnType<typeof vi.fn>>;

  const c = () => fix.componentInstance;
  const boton = (t: string) => [...(fix.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement | undefined;
  const pulsar = (t: string) => { const b = boton(t); expect(b, `botón «${t}»`).toBeTruthy(); b!.click(); fix.detectChanges(); };
  /** Sólo las que ESCRIBEN (ficha y conversación son lecturas). */
  const escrituras = () => llamadas.filter(([m]) => m !== 'ficha' && m !== 'conversacion' && m !== 'casilleros');

  async function render(f: HrCandidatoFichaDto) {
    llamadas = [];
    const anota = (m: string, r: () => unknown) => vi.fn((...a: unknown[]) => { llamadas.push([m, ...a]); return r(); });
    const devuelve = () => of(ficha());
    api = {
      moverEtapa: anota('moverEtapa', devuelve), noApto: anota('noApto', devuelve), noRecontratable: anota('noRecontratable', devuelve),
      spam: anota('spam', devuelve), aPapelera: anota('aPapelera', devuelve), restaurar: anota('restaurar', devuelve),
      evento: anota('evento', () => of({})), editar: anota('editar', devuelve), psicometricas: anota('psicometricas', devuelve),
      crearLiga: anota('crearLiga', () => of({ url: 'https://suite/liga/t', expires_at: '2026-10-20T00:00:00Z', mensaje: 'm', whatsapp_url: null })),
      pedirDocumentos: anota('pedirDocumentos', () => of({ solicitados: ['ine'], enviado: true, motivo: 'enviado', mensaje: 'm', ultimo_mensaje_en: null })),
      retirarDocumento: anota('retirarDocumento', devuelve),
      fusionar: anota('fusionar', () => of({ conservado: ID, absorbido: OTRO, rellenados: [] })),
      ficha: anota('ficha', devuelve), conversacion: anota('conversacion', () => of({ total: 0, limite: 400, sin_telefono: false, mensajes: [] })),
    };
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({ imports: [RhCandidatoFichaComponent], providers: [{ provide: ReclutamientoService, useValue: api }] }).compileComponents();
    fix = TestBed.createComponent(RhCandidatoFichaComponent);
    fix.componentRef.setInput('ficha', f);
    fix.componentRef.setInput('casilleros', CASILLEROS);
    fix.componentRef.setInput('gestiona', true);
    fix.detectChanges();
    await fix.whenStable();
  }
  afterEach(() => TestBed.resetTestingModule());

  it('«Pasar a» la siguiente: moverEtapa(ID, siguiente, false)', async () => {
    await render(ficha());
    pulsar('Pasar a Aptitudes y Entrevista Técnica');
    expect(escrituras()).toEqual<Llamada[]>([['moverEtapa', ID, 'aptitudes', false]]);
  });

  it('[RH.27.1] sin lo mínimo + «Pasarlo de todos modos»: la segunda va con confirm', async () => {
    await render(ficha());
    api['moverEtapa'].mockImplementation((...a: unknown[]) => {
      llamadas.push(['moverEtapa', ...a]);
      return a[2] ? of(ficha()) : throwError(() => new HttpErrorResponse({ status: 409, error: { code: HR_AVANCE_SIN_MINIMOS, motivos: ['Sin CV.'] } }));
    });
    pulsar('Pasar a Aptitudes y Entrevista Técnica');
    pulsar('Pasarlo de todos modos');
    expect(escrituras()).toEqual<Llamada[]>([['moverEtapa', ID, 'aptitudes', false], ['moverEtapa', ID, 'aptitudes', true]]);
  });

  it('«No apto para el puesto»: noApto(ID, motivo sin espacios de más)', async () => {
    await render(ficha());
    pulsar('No apto para el puesto');
    c().motivo.set('  sin experiencia  ');
    fix.detectChanges();
    pulsar('Marcar como no apto');
    expect(escrituras()).toEqual<Llamada[]>([['noApto', ID, 'sin experiencia']]);
  });

  it('«No recontratable»: noRecontratable(ID, true, motivo)', async () => {
    await render(ficha());
    pulsar('No recontratable');
    c().motivo.set('abandonó el puesto');
    fix.detectChanges();
    pulsar('Marcar como no recontratable');
    expect(escrituras()).toEqual<Llamada[]>([['noRecontratable', ID, true, 'abandonó el puesto']]);
  });

  it('«Spam»: spam(ID, true, motivo)', async () => {
    await render(ficha());
    pulsar('Spam');
    c().motivo.set('no es real');
    fix.detectChanges();
    pulsar('Enviar a spam');
    expect(escrituras()).toEqual<Llamada[]>([['spam', ID, true, 'no es real']]);
  });

  it('«Papelera» → «Cerrar seguimiento» y → «Mandar a la papelera»', async () => {
    await render(ficha());
    pulsar('Papelera');
    pulsar('Cerrar seguimiento');
    pulsar('Papelera');
    pulsar('Mandar a la papelera');
    expect(escrituras()).toEqual<Llamada[]>([['aPapelera', ID, 'cierre_seguimiento'], ['aPapelera', ID, 'manual']]);
  });

  it('en la papelera, «Restaurar»: restaurar(ID)', async () => {
    await render(ficha({ deleted_at: '2026-10-05T00:00:00Z', deletion_reason: 'manual' }));
    pulsar('Restaurar');
    expect(escrituras()).toEqual<Llamada[]>([['restaurar', ID]]);
  });

  it('«Registrar» una nota: evento(ID, {event_type, channel, note recortada})', async () => {
    await render(ficha());
    c().nuevoEvento = { event_type: 'nota', channel: 'llamada', note: '  quedó de llamar  ' };
    c().registrar();
    expect(escrituras()).toEqual<Llamada[]>([['evento', ID, { event_type: 'nota', channel: 'llamada', note: 'quedó de llamar' }]]);
  });

  it('⛔ «Registrar» una nota vacía: no llama a nada', async () => {
    await render(ficha());
    c().nuevoEvento = { event_type: 'nota', channel: null, note: '   ' };
    c().registrar();
    expect(escrituras()).toEqual([]);
  });

  it('«Corregir» datos: editar(ID, los 5 campos)', async () => {
    await render(ficha());
    pulsar('Corregir');
    c().guardarEdicion();
    expect(escrituras()).toEqual<Llamada[]>([['editar', ID,
      { full_name: 'Ana Prueba', phone: '3511234567', email: 'ana@prueba.test', city_branch: 'Zamora', position_interest: 'Cajera' }]]);
  });

  it('psicométricas: psicometricas(ID, sólo lo que cambió)', async () => {
    await render(ficha());
    c().abrirPsico();
    c().psico.integritest = 'recomendado';
    c().guardarPsico();
    expect(escrituras()).toEqual<Llamada[]>([['psicometricas', ID, { integritest: 'recomendado' }]]);
  });

  it('las tres ligas: crearLiga(ID, cv | liderazgo | aptitudes)', async () => {
    await render(ficha());
    pulsar('Mandar liga para subir su CV');
    pulsar('Mandar liga del cuestionario');
    pulsar('Mandar entrevista STAR al encargado');
    expect(escrituras()).toEqual<Llamada[]>([['crearLiga', ID, 'cv'], ['crearLiga', ID, 'liderazgo'], ['crearLiga', ID, 'aptitudes']]);
  });

  it('«Pedir documentos por WhatsApp»: pedirDocumentos(ID, en el orden de los casilleros)', async () => {
    await render(ficha());
    pulsar('Pedir documentos por WhatsApp');
    c().alternarPedido('licencia', true);
    fix.detectChanges();
    pulsar('Pedir documentos');
    expect(escrituras()).toEqual<Llamada[]>([['pedirDocumentos', ID, ['ine', 'licencia']]]);
  });

  it('«Retirar» un documento: retirarDocumento(ID, llave, motivo)', async () => {
    await render(ficha());
    pulsar('Retirar');
    c().motivo.set('ilegible');
    fix.detectChanges();
    pulsar('Retirar documento');
    expect(escrituras()).toEqual<Llamada[]>([['retirarDocumento', ID, 'k-cv', 'ilegible']]);
  });

  it('«Fusionar aquí»: fusionar(ID, el otro)', async () => {
    await render(ficha({ mismo_telefono: [{ id: OTRO, full_name: 'Ana', created_at: '2026-10-01T00:00:00Z', no_rehire: false }] }));
    pulsar('Fusionar aquí');
    pulsar('Sí, fusionar');
    expect(escrituras()).toEqual<Llamada[]>([['fusionar', ID, OTRO]]);
  });
});
