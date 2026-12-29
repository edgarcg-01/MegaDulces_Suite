import { Injectable, computed, inject, signal } from '@angular/core';
import type { HrAsistenciaResponse, HrCierreDto, HrIncidenciaDto, HrPersonaDirectorioDto, HrRelojEstadoDto, HrSiteDto } from '@megadulces/contracts';
import { PermissionsService } from '../../core/services/permissions.service';
import { Permission } from '../../core/constants/permissions';
import {
  RhService, SEMANAS_POR_ANIO, etiquetaSemana, fechaCorta, hoyEnMexico, juevesDeLaSemana, rhError, semanaFiscal, sumarDias,
} from './rh.service';
import { faltasDelPeriodo, rebasados } from './reporte-formato';

export type AtajoPeriodo = 'hoy' | 'esta' | 'pasada';

/**
 * `[RH.35.1]` Lo más largo que calcula el servidor de una vez (`TOPE_DIAS_REPORTE` de
 * `libs/hr/.../attendance-report.service.ts`, contando los dos extremos). Un rango más largo se recorta a sus últimos
 * días y se dice; si no, el servidor contestaba «pídelo por partes» y la pantalla se quedaba en error.
 */
export const TOPE_DIAS_RANGO = 120;

/** Días de `desde` a `hasta`, contando los dos. */
export function diasDelRango(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86400000) + 1;
}

/**
 * Fase RH · `[RH.1.7c]` — lo que comparten las pestañas de Asistencia (Checadas, Tolerancia, Faltas, Incidencias,
 * Relojes): la plaza, el periodo, los filtros y la asistencia ya calculada. En Mega Talento las tres primeras son el
 * MISMO componente y no se desmonta al cambiar de pestaña; aquí son páginas hermanas (el patrón `app-page-tabs` de la
 * Suite), así que el estado vive en un servicio para que cambiar de pestaña no pierda la plaza ni vuelva a pedir el
 * cálculo.
 */
@Injectable({ providedIn: 'root' })
export class RhAsistenciaEstado {
  private readonly api = inject(RhService);
  private readonly perms = inject(PermissionsService);

  readonly hoy = signal(hoyEnMexico());
  readonly sitios = signal<HrSiteDto[]>([]);
  readonly sitio = signal<string | null>(null);
  readonly modoHoy = signal(false);
  readonly jueves = signal(juevesDeLaSemana(hoyEnMexico()));
  readonly soloPromotoras = signal(false);
  /**
   * `[RH.35.1]` (David, 2026-12-29: «que el usuario pueda escoger rango de fechas») Un rango libre, del … al …; null = la
   * semana de nómina de `jueves`, como siempre. Vale en todas las vistas: el servidor ya parte cualquier rango en semanas
   * de jueves a miércoles (cada persona trae `semanas[]`), así que la bolsa de tolerancia se sigue aplicando por semana.
   */
  readonly rangoLibre = signal<{ desde: string; hasta: string } | null>(null);
  /** `[RH.35.1]` Se pidió un rango de más de `TOPE_DIAS_RANGO` días y se recortó a los últimos: la pantalla lo dice. */
  readonly rangoRecortado = signal(false);

  // ── Filtros de la vista: se conservan al cambiar de pestaña, como en Mega Talento ──
  /** Departamentos elegidos ENTEROS (siguen enteros aunque la semana traiga a alguien nuevo). */
  readonly departamentos = signal<string[]>([]);
  /** `[RH.13.5]` Personas sueltas, por código (de esta plaza: se limpian al cambiarla). Una sola = su tabla día por día. */
  readonly elegidas = signal<string[]>([]);
  readonly buscar = signal('');
  readonly soloIrregulares = signal(false);
  /** Una persona elegida en «Buscar en todas las plazas»: su ficha se abre en cuanto llega su plaza. */
  readonly fichaPendiente = signal<string | null>(null);

  readonly datos = signal<HrAsistenciaResponse | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly relojes = signal<HrRelojEstadoDto[]>([]);
  /** Separa «no hay relojes» de «no se pudo leer» (p. ej. un 403): lo segundo no se pinta. */
  readonly relojesMedidos = signal(false);
  /** Incidencias por calificar del periodo; null = no se pudo leer (sin permiso): no se pinta un cero. */
  readonly pendientes = signal<number | null>(null);
  /** `[RH.18.7]` Las capturadas por calificar de la semana: la tabla las pinta (punteadas) en su día. */
  readonly pendientesLista = signal<HrIncidenciaDto[]>([]);
  /** Semanas cerradas que toca el periodo; null = no se pudo leer. */
  readonly cierres = signal<HrCierreDto[] | null>(null);
  /**
   * `[RH.6.4]` Saldo del banco de horas extra de cada quien al último día del periodo (el mismo número de la pestaña
   * Horas extra). null = no se pudo leer: la columna dice «—», nunca un cero.
   */
  readonly saldosHE = signal<Map<string, number> | null>(null);
  readonly directorio = signal<HrPersonaDirectorioDto[] | null>(null);
  readonly directorioError = signal(false);
  /** Las plazas ya se leyeron con éxito (separa «todavía no sé» y «no se pudo leer» de «no hay ninguna»). */
  readonly sitiosLeidos = signal(false);
  /**
   * La Suite no tiene ni una plaza de checado activa: no hay nada que medir. Las pestañas que calculan NO pintan su
   * «nadie faltó», «0 personas» ni ceros: el marco lo declara una vez (ley 0). Medido el 2026-11-11 en prod: 0 plazas
   * porque el corte de asistencia no ha ocurrido, y seis pestañas afirmaban un resultado.
   */
  readonly sinPlazas = computed(() => this.sitiosLeidos() && !this.sitios().length);

  readonly juevesActual = computed(() => juevesDeLaSemana(this.hoy()));
  readonly esSemanaActual = computed(() => this.jueves() >= this.juevesActual());
  /** `[RH.35.1]` Ya no hay periodo más adelante: la flecha «siguiente» se apaga. */
  readonly alFinal = computed(() => {
    const r = this.rangoLibre();
    return r && !this.modoHoy() ? r.hasta >= this.hoy() : this.esSemanaActual() && !this.modoHoy();
  });
  /** El rango que se pide: hoy, el rango libre o la semana de nómina, recortado a hoy (lo que no ha pasado no se mide). */
  readonly rango = computed(() => {
    const hoy = this.hoy();
    if (this.modoHoy()) return { desde: hoy, hasta: hoy };
    const libre = this.rangoLibre();
    if (libre) return { desde: libre.desde, hasta: libre.hasta > hoy ? hoy : libre.hasta };
    const desde = this.jueves();
    const fin = sumarDias(desde, 6);
    return { desde, hasta: fin > hoy ? hoy : fin };
  });
  /**
   * `[RH.35.1]` Las semanas de nómina (su jueves) que toca el periodo en pantalla. Con la semana de siempre es una sola;
   * con un rango libre, todas las que cruza. De aquí salen el cierre y lo que espera calificación.
   */
  readonly semanasDelPeriodo = computed(() => {
    if (this.modoHoy()) return [this.juevesActual()];
    const libre = this.rangoLibre();
    if (!libre) return [this.jueves()];
    const out: string[] = [];
    for (let j = juevesDeLaSemana(libre.desde); j <= libre.hasta && j <= this.juevesActual(); j = sumarDias(j, 7)) out.push(j);
    return out;
  });
  readonly atajo = computed<AtajoPeriodo | null>(() => {
    if (this.modoHoy()) return 'hoy';
    if (this.rangoLibre()) return null;
    if (this.jueves() === this.juevesActual()) return 'esta';
    if (this.jueves() === sumarDias(this.juevesActual(), -7)) return 'pasada';
    return null;
  });
  /** `[RH.6.4]` La semana fiscal del periodo en pantalla («Semana 47»). */
  readonly semanaFiscal = computed(() => semanaFiscal(this.modoHoy() ? this.hoy() : this.jueves()));
  /** `[RH.6.4]` Las últimas 52 semanas de nómina para elegir una sin dar 30 clics de flecha (Mega Talento 8dd5521). */
  readonly semanasElegibles = computed(() => {
    const actual = this.juevesActual();
    const anioHoy = semanaFiscal(actual).anio;
    return Array.from({ length: SEMANAS_POR_ANIO }, (_, k) => {
      const j = sumarDias(actual, -7 * k);
      const sf = semanaFiscal(j);
      return { value: j, label: `Semana ${sf.numero}${sf.anio !== anioHoy ? ' de ' + sf.anio : ''} · ${etiquetaSemana(j)}${k === 0 ? ' (actual)' : ''}` };
    });
  });
  readonly etiquetaPeriodo = computed(() => {
    if (this.modoHoy()) return `hoy, ${fechaCorta(this.hoy())}`;
    const libre = this.rangoLibre();
    return libre ? `${fechaCorta(libre.desde)} – ${fechaCorta(libre.hasta)}` : etiquetaSemana(this.jueves());
  });
  readonly nombreSitio = computed(() => this.sitios().find((s) => s.code === this.sitio())?.name ?? this.sitio() ?? '');
  readonly relojesSitio = computed(() => this.relojes().filter((r) => r.sucursalId === this.sitio()));

  /**
   * El estado de cierre de la semana en pantalla. `[RH.18.11]` Vive aquí (antes en el marco) porque lo leen dos lugares:
   * el marco pinta el aviso que pide algo (terminó y no se cerró) o lo cerrado, y la fila de modos dice en una línea
   * cuándo se puede cerrar la semana en curso. Sin cierres leídos (sin permiso) no se afirma nada.
   */
  readonly cierreSemana = computed<{ texto: string; tono: 'warn' | 'mute' | 'curso'; link: string | null; desde: string } | null>(() => {
    if (!this.sitio() || !this.datos()) return null;
    const semanas = this.semanasDelPeriodo();
    if (semanas.length > 1) return this.cierreDelRango(semanas);
    const jueves = semanas[0];
    if (jueves >= this.juevesActual()) {
      return { texto: `se puede cerrar desde el ${fechaCorta(sumarDias(jueves, 7))}`, tono: 'curso', link: null, desde: jueves };
    }
    const c = this.cierres();
    if (c === null) return null;
    const vigente = c.find((x) => x.vigente && x.period_start === jueves);
    if (vigente) {
      return { texto: `Semana cerrada para prenómina${vigente.closed_by_name ? ' por ' + vigente.closed_by_name : ''}. Lo que pasó a prenómina es la foto de ese día; si algo cambió después, se reabre en Incidencias.`, tono: 'mute', link: null, desde: jueves };
    }
    const p = this.pendientes();
    const falta = p ? ` Para cerrarla falta calificar ${p} incidencia${p === 1 ? '' : 's'}.` : '';
    return { texto: `La semana del ${fechaCorta(jueves)} ya terminó y no está cerrada.${falta}`, tono: 'warn', link: p ? 'Calificarlas' : 'Cerrar la semana', desde: jueves };
  });

  /**
   * `[RH.35.1]` Un rango que cruza varias semanas: se cierra semana por semana, así que el aviso nombra la PRIMERA que
   * terminó y sigue abierta (el botón lleva a ésa) y cuántas más faltan. Sin cierres leídos no se afirma nada.
   */
  private cierreDelRango(semanas: string[]): { texto: string; tono: 'warn' | 'mute' | 'curso'; link: string | null; desde: string } | null {
    const actual = this.juevesActual();
    const terminadas = semanas.filter((j) => j < actual);
    if (!terminadas.length) return { texto: `se puede cerrar desde el ${fechaCorta(sumarDias(actual, 7))}`, tono: 'curso', link: null, desde: actual };
    const c = this.cierres();
    if (c === null) return null;
    const abiertas = terminadas.filter((j) => !c.some((x) => x.vigente && x.period_start === j));
    if (!abiertas.length) {
      return { texto: `Las ${terminadas.length} semanas terminadas de este rango están cerradas para prenómina.`, tono: 'mute', link: null, desde: terminadas[0] };
    }
    const p = this.pendientes();
    const falta = p ? ` En el rango falta calificar ${p} incidencia${p === 1 ? '' : 's'}.` : '';
    const primera = abiertas[0];
    const texto = abiertas.length === 1
      ? `La semana del ${fechaCorta(primera)} ya terminó y no está cerrada.${falta}`
      : `${abiertas.length} semanas de este rango terminaron y no están cerradas; la primera es la del ${fechaCorta(primera)}.${falta}`;
    return { texto, tono: 'warn', link: p ? 'Calificarlas' : 'Cerrar la semana', desde: primera };
  }
  /** Quien checa sin estar ligado a su persona sale con el nombre del reloj (no es un nombre real). */
  readonly sinLigar = computed(() => (this.datos()?.personas ?? []).filter((p) => !p.registrado).length);

  // ── Lo que cuentan las pestañas ──
  /** En una sucursal sin hora límite no se mide tolerancia: no hay número que dar (null, no un cero). */
  readonly nRebasados = computed(() => (this.datos()?.mideRetardo === false ? null : rebasados(this.datos()).usables.length));
  readonly nFaltas = computed(() => faltasDelPeriodo(this.datos(), this.hoy()).length);

  readonly puedeVerIncidencias = computed(() => this.perms.hasAny(
    Permission.HR_ATTENDANCE_VER, Permission.HR_INCIDENTS_CAPTURAR, Permission.HR_INCIDENTS_CALIFICAR,
    Permission.HR_INCIDENTS_AUDITAR, Permission.HR_PERIOD_CLOSE,
  ));

  private clave = '';
  private seq = 0;

  /** Lee los sitios (una vez) y se asegura de que la asistencia que se ve sea la de la plaza y el periodo actuales. */
  iniciar(): void {
    this.hoy.set(hoyEnMexico());
    if (this.sitios().length) { this.asegurar(); return; }
    this.api.sitios().subscribe({
      next: (s) => {
        const activos = s.filter((x) => x.is_active);
        this.sitios.set(activos);
        this.sitiosLeidos.set(true);
        if (!this.sitio() && activos.length) this.sitio.set(activos[0].code);
        this.asegurar();
      },
      error: (e) => this.error.set(rhError(e, 'No se pudieron leer los sitios de checado.')),
    });
  }

  /** Pide el cálculo sólo si cambió la plaza, el periodo o planta/promotoras (o si se fuerza). */
  asegurar(forzar = false): void {
    const site = this.sitio();
    if (!site) return;
    const { desde, hasta } = this.rango();
    const clave = [site, desde, hasta, this.soloPromotoras() ? 'p' : 'n'].join('|');
    if (!forzar && clave === this.clave && (this.datos() || this.loading())) return;
    // `[RH.14.8]` Otra plaza, otro periodo u otro grupo: lo de antes NO se queda pintado bajo la etiqueta nueva mientras
    // llega lo nuevo (se leían los totales de la semana pasada con «Semana del …» de la actual). Recalcular lo mismo
    // (`forzar` con la misma clave, p. ej. después de guardar un horario) sí conserva la tabla.
    if (clave !== this.clave) { this.datos.set(null); this.pendientes.set(null); this.pendientesLista.set([]); this.cierres.set(null); }
    this.clave = clave;
    this.cargar(site, desde, hasta);
  }

  private cargar(site: string, desde: string, hasta: string): void {
    const mi = ++this.seq;
    this.loading.set(true);
    this.error.set(null);
    this.api.estadoRelojes().subscribe({
      next: (r) => { this.relojes.set(r); this.relojesMedidos.set(true); },
      error: () => this.relojesMedidos.set(false),
    });
    this.leerIncidencias(site, mi);
    this.leerNombresPorConfirmar(site, mi);
    this.saldosHE.set(null);
    this.api.bancoHorasExtra(site, undefined, hasta).subscribe({
      next: (b) => { if (mi === this.seq) this.saldosHE.set(new Map(b.personas.map((p) => [p.codigo, p.saldoMin]))); },
      error: () => { if (mi === this.seq) this.saldosHE.set(null); },
    });
    this.api.asistencia({ site_code: site, date_from: desde, date_to: hasta, only_promoters: this.soloPromotoras() }).subscribe({
      next: (d) => { if (mi !== this.seq) return; this.datos.set(d); this.loading.set(false); },
      error: (e) => {
        if (mi !== this.seq) return;
        this.datos.set(null);
        this.error.set(rhError(e, 'No se pudo calcular la asistencia.'));
        this.loading.set(false);
      },
    });
  }

  /** Lo que espera en Incidencias y si la semana está cerrada (para la pestaña y el aviso del cierre). */
  private leerIncidencias(site: string, mi: number): void {
    if (!this.puedeVerIncidencias()) return;
    // `[RH.35.1]` Las semanas completas que toca el periodo (una, salvo con rango libre): la tabla pinta lo capturado
    // en cada día del rango y el cierre se mide por semana.
    const semanas = this.semanasDelPeriodo();
    const semana = { desde: semanas[0], hasta: sumarDias(semanas[semanas.length - 1], 6) };
    this.api.incidencias({ site_code: site, date_from: semana.desde, date_to: semana.hasta, statuses: 'capturada' }).subscribe({
      next: (l) => { if (mi === this.seq) { this.pendientes.set(l.length); this.pendientesLista.set(l); } },
      error: () => { if (mi === this.seq) { this.pendientes.set(null); this.pendientesLista.set([]); } },
    });
    this.api.estadoCierre(site, semana.desde, semana.hasta).subscribe({
      next: (c) => { if (mi === this.seq) this.cierres.set(c); },
      error: () => { if (mi === this.seq) this.cierres.set(null); },
    });
  }

  /** `[RH.14.4]` Cuántas personas de la plaza tienen el apodo del reloj como nombre; null = no se pudo leer (no es 0). */
  readonly nombresPendientes = signal<number | null>(null);

  private leerNombresPorConfirmar(site: string, mi: number): void {
    if (!this.perms.hasAny(Permission.HR_ATTENDANCE_VER, Permission.HR_DEVICES_GESTIONAR)) { this.nombresPendientes.set(null); return; }
    this.api.nombresPorConfirmar(site).subscribe({
      next: (r) => { if (mi === this.seq) this.nombresPendientes.set(r.total); },
      error: () => { if (mi === this.seq) this.nombresPendientes.set(null); },
    });
  }

  /** Después de corregir nombres: sólo el contador. */
  refrescarNombres(): void {
    const site = this.sitio();
    if (site) this.leerNombresPorConfirmar(site, this.seq);
  }

  /** Después de calificar o cerrar en Incidencias: el contador y el aviso, sin recalcular la asistencia. */
  refrescarIncidencias(): void {
    const site = this.sitio();
    if (site) this.leerIncidencias(site, this.seq);
  }

  /** Incidencias navega por semanas con sus propias flechas: esto deja el estado en la misma semana. */
  irASemana(jueves: string): void {
    if (!this.modoHoy() && !this.rangoLibre() && jueves === this.jueves()) return;
    this.modoHoy.set(false);
    this.salirDelRango();
    this.jueves.set(jueves > this.juevesActual() ? this.juevesActual() : jueves);
    this.asegurar();
  }

  /**
   * `[RH.35.1]` Del … al …, en el orden que se toquen. Lo que no ha pasado no se pide; un rango de una semana de
   * nómina exacta vuelve a ser «la semana» (con su número, su cierre y sus flechas de 7 días); uno de más de
   * `TOPE_DIAS_RANGO` días se recorta a sus últimos días y se avisa.
   */
  elegirRango(a: string, b: string): void {
    const hoy = this.hoy();
    let desde = a <= b ? a : b;
    let hasta = a <= b ? b : a;
    if (hasta > hoy) hasta = hoy;
    if (desde > hoy) desde = hoy;
    if (juevesDeLaSemana(desde) === desde && sumarDias(desde, 6) === hasta) { this.irASemana(desde); return; }
    const recortar = diasDelRango(desde, hasta) > TOPE_DIAS_RANGO;
    if (recortar) desde = sumarDias(hasta, -(TOPE_DIAS_RANGO - 1));
    this.modoHoy.set(false);
    this.rangoRecortado.set(recortar);
    this.rangoLibre.set({ desde, hasta });
    // El jueves sigue a la semana del último día: la lista de semanas y la pestaña Incidencias abren en ésa.
    this.jueves.set(juevesDeLaSemana(hasta));
    this.asegurar();
  }

  private salirDelRango(): void {
    this.rangoLibre.set(null);
    this.rangoRecortado.set(false);
  }

  setSitio(s: string): void {
    if (s === this.sitio()) return;
    this.sitio.set(s);
    this.limpiarFiltros();
    this.datos.set(null);
    this.asegurar();
  }

  setPromotoras(v: boolean): void {
    if (v === this.soloPromotoras()) return;
    this.soloPromotoras.set(v);
    this.limpiarFiltros();
    this.asegurar();
  }

  irA(a: AtajoPeriodo): void {
    this.hoy.set(hoyEnMexico());
    this.modoHoy.set(a === 'hoy');
    this.salirDelRango();
    this.jueves.set(a === 'pasada' ? sumarDias(this.juevesActual(), -7) : this.juevesActual());
    this.asegurar();
  }

  moverSemana(dias: number): void {
    // `[RH.35.1]` Con un rango libre las flechas lo recorren entero: del 1 al 10 de dic pasa al 21 al 30 de nov.
    const libre = this.modoHoy() ? null : this.rangoLibre();
    if (libre) {
      const largo = diasDelRango(libre.desde, libre.hasta);
      let desde = sumarDias(libre.desde, dias < 0 ? -largo : largo);
      let hasta = sumarDias(libre.hasta, dias < 0 ? -largo : largo);
      if (hasta > this.hoy()) { hasta = this.hoy(); desde = sumarDias(hasta, -(largo - 1)); }
      if (desde === libre.desde) return;
      this.rangoLibre.set({ desde, hasta });
      this.jueves.set(juevesDeLaSemana(hasta));
      this.asegurar();
      return;
    }
    this.modoHoy.set(false);
    const j = sumarDias(this.jueves(), dias);
    this.jueves.set(j > this.juevesActual() ? this.juevesActual() : j);
    this.asegurar();
  }

  limpiarFiltros(): void {
    this.departamentos.set([]);
    this.elegidas.set([]);
    this.buscar.set('');
    this.soloIrregulares.set(false);
  }

  /** «Ver solo a esta persona». */
  verSolo(codigo: string): void {
    this.departamentos.set([]);
    this.elegidas.set([codigo]);
  }

  /** «Ver a todos»: toda la plaza otra vez (la búsqueda y «Solo irregulares» se quedan como estaban). */
  verATodos(): void {
    this.departamentos.set([]);
    this.elegidas.set([]);
  }

  /** El directorio de todas las plazas se baja una vez, la primera vez que alguien busca. */
  cargarDirectorio(): void {
    if (this.directorio() || this.directorioError()) return;
    this.api.directorio().subscribe({
      next: (d) => this.directorio.set(d),
      error: () => this.directorioError.set(true),
    });
  }

  /** Elegida en «Buscar en todas las plazas»: va a su plaza (y a su vista de planta o promotoría) y abre su ficha. */
  irAPersona(p: HrPersonaDirectorioDto): void {
    this.limpiarFiltros();
    if (p.promotora !== this.soloPromotoras()) this.soloPromotoras.set(p.promotora);
    if (p.site_code !== this.sitio()) { this.sitio.set(p.site_code); this.datos.set(null); }
    this.fichaPendiente.set(p.codigo);
    this.asegurar();
  }
}
