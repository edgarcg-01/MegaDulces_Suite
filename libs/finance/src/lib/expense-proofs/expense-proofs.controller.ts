import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Param, Post, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, RequireAnyPermission, Permission, isPlatformAdminRole } from '@megadulces/platform-core';
// `[GX.30]` La forma del borde HTTP, compartida con el frontend (ADR-052).
import type {
  ReaperturaDecidida, ReaperturaPendiente, SolicitudReaperturaCreada,
} from '@megadulces/contracts';
import { ExpenseProofsService, CreateExpenseProofDto, ListExpenseProofsQuery, type RespuestaPorAprobar, type RespuestaDelDia, type ProofFile, type ResultadoBusquedaGastos, type RespuestaEsperanKepler } from './expense-proofs.service';
// `[GX.49]` La forma de la solicitud que devuelve el lookup exacto.
import type { SolicitudKepler } from './expense-proofs.service';
// `[GX.41]` El vale que Kepler asigna por la caja «Solicita»: la forma vive en el contrato.
import type { CanceladaResuelta, ComprobacionEnLaCola, EstadoKeplerDelGasto, ValeAsignado } from '@megadulces/contracts';
// `[GX.115]` borrar y restaurar un vale repetido.
import type { ResultadoDeBorrado, ValeBorrado } from '@megadulces/contracts';
// `[GX.116]` editar un vale mientras nadie lo aprueba.
import type { EdicionDeVale, ResultadoDeEdicion } from '@megadulces/contracts';
// `[GX.71]` Quién ve el historial de TODOS: una regla, la misma que usa la pantalla.
import { leerFiltroHistorial, puedeVerHistorialDeTodos } from '@megadulces/contracts';
import type { CalendarioDelMes } from './calendario-gastos';
import { filtroExpedienteDesdeQuery } from './expediente-filtro';

interface AuthedRequest { user?: { sub?: string; username?: string; full_name?: string; role_name?: string; permissions?: Record<string, boolean> }; }

/**
 * `[GX.65.4a]` Las DOS identidades de quien decide (nombre y username), no el texto combinado:
 * el vale pudo guardarse con cualquiera de las dos, y comparar una sola dejaría pasar al dueño.
 */
const quienDecide = (req?: AuthedRequest) => ({ username: req?.user?.username, full_name: req?.user?.full_name });
const quienAbreExpediente = (req?: AuthedRequest) => ({
  ...quienDecide(req), role_name: req?.user?.role_name, permissions: req?.user?.permissions,
});

const PERMISOS_EXPEDIENTE = [
  Permission.FINANCE_EXPENSES_VER,
  Permission.FINANCE_EXPENSES_CAPTURAR,
  Permission.FINANCE_EXPENSES_COMPROBAR,
  Permission.FINANCE_EXPENSES_HISTORIAL_TODOS,
] as const;

/**
 * GX.7 — Solicitud de autorización de gastos (reembolso). Captura + adjuntos
 * (cualquiera con acceso a egresos) y validación/rechazo (gestión de finanzas).
 * `[PGP.79]` Lo único que escribe a Kepler es `approve`: autoriza la solicitud (`kdm1.c43 N→A`)
 * después de guardar la firma, y sólo con `KEPLER_GASTO_AUTORIZACION=encendida`. Lo demás no.
 */
@ApiTags('finance-expense-proofs')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/expenses/proofs')
export class ExpenseProofsController {
  constructor(private readonly svc: ExpenseProofsService) {}

  /**
   * El historial de gasto de TODA la empresa, sin acotar por persona.
   *
   * `[GX.26]` **Sólo god-mode**, por pedido del usuario (2026-09-25). Antes bastaba
   * `FINANCE_EXPENSES_VER` — 25 personas, de las cuales 9 eran cuentas de administración.
   *
   * ⛔ El recorte va **acá**, no sólo escondiendo la pestaña en la UI. Esta ruta devuelve
   * los expedientes de todos: si el candado viviera sólo en el front, cualquiera con `_VER`
   * la seguiría pudiendo pedir a mano y el «recorte» sería una decoración.
   *
   * ⚠️ El decorador de permiso NO alcanza para expresar «sólo god-mode»: `RolesGuard` deja
   * pasar a admin/superadmin **y** a quien tenga la clave, así que la clave sola abre la
   * puerta. Por eso el rol se comprueba explícito. Se conserva `_VER` como primer filtro:
   * quien no lo tiene se va antes, en el guard.
   *
   * ⚠️ Quien sólo captura NO pierde nada: `GET /mine` le sigue dando lo suyo, acotado por
   * su token.
   *
   * `[GX.71]` Además del rol de plataforma, abre la llave `FINANCE_EXPENSES_HISTORIAL_TODOS`,
   * que se da **por persona** (primera: Mayra Gutiérrez, 2026-10-07). `_VER` sigue sin alcanzar.
   * La regla vive en `puedeVerHistorialDeTodos` (contrato), la misma que decide la pestaña.
   */
  @Get()
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_HISTORIAL_TODOS)
  @ApiOperation({ summary: '[GX.26/GX.71] Historial de gasto de toda la empresa + KPIs. Sólo god-mode (admin/superadmin) o quien tenga FINANCE_EXPENSES_HISTORIAL_TODOS (por persona): devuelve los expedientes de todas las personas. Lo propio se pide por /mine.' })
  list(
    @Query('status') status?: string,
    @Query('folio_solicitud') folio_solicitud?: string,
    @Query('search') search?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
    @Query('dia') dia?: string,
    @Req() req?: AuthedRequest,
  ): ReturnType<ExpenseProofsService['list']> {
    if (!puedeVerHistorialDeTodos(req?.user, isPlatformAdminRole)) {
      throw new ForbiddenException('el historial de toda la empresa es sólo para administradores de la plataforma o con el permiso «Ver el historial de gastos de TODOS»; lo tuyo está en /mine');
    }
    const q: ListExpenseProofsQuery = { status, folio_solicitud, search, from, to, dia, limit: limit ? Number(limit) : undefined };
    return this.svc.list(q);
  }

  @Get('departamentos')
  @RequirePermissions(Permission.FINANCE_EXPENSES_VER)
  @ApiOperation({ summary: 'Catálogo canónico de departamentos (dimensión dpto del ERP, deduplicada).' })
  departamentos() {
    return this.svc.departamentos();
  }

  @Get('search-solicitudes')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR)
  @ApiOperation({ summary: 'Busca la SOLICITUD (XA1501) contra la que se sube el comprobante. Folio por valor numérico (los últimos dígitos bastan) o beneficiario. Acotado a las áreas del usuario; sin áreas, sólo folio exacto.' })
  searchSolicitudes(@Query('q') q: string, @Query('limit') limit?: string, @Req() req?: AuthedRequest) {
    return this.svc.searchSolicitudes(q, limit ? Number(limit) : undefined, req?.user);
  }

  /**
   * `[GX.49]` Abrir UN vale concreto, desde «Subir evidencia». **No es el buscador**: pide
   * folio Y sucursal, devuelve a lo sumo una fila, y por eso puede saltarse el filtro de HOY
   * que el buscador sí aplica. Sin eso, un vale de ayer no se podía abrir.
   */
  @Get('solicitud-exacta')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR)
  @ApiOperation({ summary: '[GX.49] La solicitud de Kepler por folio + sucursal exactos, de cualquier fecha. Para abrir un vale asignado, no para buscar.' })
  solicitudExacta(@Query('folio') folio: string, @Query('sucursal') sucursal: string, @Req() req?: AuthedRequest): Promise<SolicitudKepler[]> {
    return this.svc.solicitudExacta(folio, sucursal, req?.user);
  }

  // `[GX.71]` HISTORIAL_TODOS también abre lo propio: quien ve el historial de todos ve el suyo.
  @Get('mine')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR, Permission.FINANCE_EXPENSES_HISTORIAL_TODOS)
  @ApiOperation({ summary: 'Lo que capturó ESTE usuario. Ruta propia: abrir la bandeja completa a quien sólo captura le daría los comprobantes de toda la empresa.' })
  async mine(@Query('limit') limit?: string, @Query('search') search?: string, @Query('dia') dia?: string, @Req() req?: AuthedRequest):
    Promise<Awaited<ReturnType<ExpenseProofsService['list']>> & { asignados: ValeAsignado[]; asignados_truncados: boolean }> {
    const actor = req?.user?.full_name || req?.user?.username || '';
    // Sin actor NO se cae a sin-filtro: eso devolveria la bandeja completa de la
    // empresa a quien solo captura. Se devuelve vacio.
    // `[GX.39]` `etapas_de_la_pagina` vacio, no con ceros por etapa: cero vales no es
    // «cero por ejercer», es que no hay nada que contar.
    if (!actor) return { kpis: { total: 0, recibidas: 0, validadas: 0, rechazadas: 0, en_revision: 0 }, etapas_de_la_pagina: {}, abiertos_truncados: false, cerrados_truncados: false, rows: [], asignados: [], asignados_truncados: false };
    // [GX.25] `search` para que el historial propio tambien se pueda buscar. NO hay filtro
    // de fecha a proposito: el historial es de TODAS las fechas (pedido del usuario), a
    // diferencia del buscador de folios, que solo muestra las solicitudes de hoy.
    /**
     * `[GX.41]` Ademas de lo que capturo, **lo que Kepler le asigno por la caja «Solicita»**.
     * Va con el `username`, NO con `actor`: `actor` es `full_name || username` (lo que se le
     * muestra a una persona) y la caja de Kepler trae el usuario. Pasarle `actor` dejaria sin
     * vales a todo el que tenga nombre completo cargado, y en silencio.
     */
    const [propio, asignados] = await Promise.all([
      this.svc.list({ mine: actor, search, dia, limit: limit ? Number(limit) : undefined }),
      // `[GX.95]` La búsqueda también filtra lo asignado, y el corte del tope viaja declarado.
      this.svc.valesAsignados(req?.user?.username, 50, search),
    ]);
    // `[PGP.123]` G.14: a sus vales validados sin gasto, lo que necesita «Generar gasto» (la misma respuesta que la cola).
    // `[PGP.122.23]` Y a cada vale, cómo va su cancelación (si se le ofrece cancelar, la pedida, la cancelada).
    const rows = await this.svc.conCancelacion(await this.svc.conGastoKepler(propio.rows), quienDecide(req));
    return { ...propio, rows, asignados: asignados.vales, asignados_truncados: asignados.truncado };
  }

  @Get('resumen')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR)
  @ApiOperation({ summary: '[GX.14] Resumen de lo que pidió ESTE usuario (12 meses o el mes en curso). Recortado por su alcance; sin alcance devuelve medido=false con el motivo, nunca ceros.' })
  resumen(@Query('periodo') periodo?: string, @Req() req?: AuthedRequest) {
    // Cualquier valor que no sea 'mes' cae en los 12 meses: un periodo inválido no debe
    // tumbar la pantalla, y 12m es el que contesta la pregunta «cómo vengo».
    return this.svc.resumenDelSolicitante(periodo === 'mes' ? 'mes' : '12m', req?.user);
  }

  @Get('por-aprobar')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[GX.17] Lo que espera luz verde, agrupado por fecha y por departamento. Mismo permiso que aprobar/validar/rechazar: quien no puede firmar tampoco necesita la bandeja.' })
  porAprobar(@Query('limit') limit?: string): Promise<RespuestaPorAprobar> {
    return this.svc.porAprobar(limit ? Number(limit) : undefined);
  }

  /**
   * `[GX.88]` El buscador de gastos: vales de cualquier fecha y estado, y solicitudes de Kepler
   * que nunca se subieron. SOLO para quien aprueba: deja ver el gasto de toda la empresa, que
   * es exactamente lo que `COMPROBAR` ya concede en el Expediente (`[GX.59]`).
   */
  @Get('buscar')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[GX.88] Busca en todos los vales (folio, proveedor, quién lo levantó, quién lo cerró, quién lo pidió en Kepler) y en las solicitudes de Kepler sin vale desde que se usa la Suite. Sólo quien aprueba.' })
  buscar(@Query('q') q?: string, @Query('limit') limit?: string): Promise<ResultadoBusquedaGastos> {
    return this.svc.buscarGastos(q ?? '', limit ? Number(limit) : undefined);
  }

  @Get('esperan-kepler')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[GX.96] Los vales revisados que esperan a Kepler (autorizar la solicitud o generar el gasto), con los días de espera, y los hallazgos: solicitudes canceladas después de generar su gasto. Sólo quien aprueba.' })
  esperanKepler(@Query('limit') limit?: string): Promise<RespuestaEsperanKepler> {
    return this.svc.esperanKepler(limit ? Number(limit) : undefined);
  }

  @Get('del-dia')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[GX.20] Los levantamientos de gasto de UN dia (captura, hora de Mexico), partidos en Aprobar / Ejercer / Todos. Sin `fecha` devuelve hoy. Trae el rail de dias con sus pendientes y lo que espera firma FUERA del dia: acotar por dia no puede esconder trabajo.' })
  delDia(@Query('fecha') fecha?: string, @Query('limit') limit?: string): Promise<RespuestaDelDia> {
    return this.svc.delDia(fecha, limit ? Number(limit) : undefined);
  }

  /**
   * `[GX.27]` El mes del historial: cuántos levantamientos hubo cada día y cuánto sumaron.
   *
   * ⚠️ El **alcance** lo decide esta ruta, no el cliente. `alcance=todos` es el calendario de
   * toda la empresa y por lo tanto **god-mode**, la misma regla que `[GX.26]` puso en la
   * colección: si acá se resolviera por un parámetro, el recorte de allá sería inútil —
   * bastaría pedir el calendario para saber cuánto gastó cada área.
   *
   * Cualquier otro valor cae en «lo mío», que es lo que todos pueden ver de sí mismos.
   */
  @Get('calendario')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR, Permission.FINANCE_EXPENSES_HISTORIAL_TODOS)
  @ApiOperation({ summary: '[GX.27/GX.71] Calendario del mes (YYYY-MM): por día, cuántos levantamientos y cuánto sumaron. `alcance=todos` es de toda la empresa y exige god-mode o FINANCE_EXPENSES_HISTORIAL_TODOS; cualquier otro valor devuelve lo del propio usuario. `[GX.78]` `estado` (lista separada por comas), `sucursal` y `persona` sólo achican lo que se ve; un valor ilegible es 400.' })
  calendario(
    @Query('mes') mes?: string,
    @Query('alcance') alcance?: string,
    @Req() req?: AuthedRequest,
    // `[GX.78]` Van DESPUÉS de `req` a propósito: los llamadores existentes (y sus pruebas)
    // pasan `(mes, alcance, req)` y no tienen por qué enterarse del filtro.
    @Query('estado') estado?: string,
    @Query('sucursal') sucursal?: string,
    @Query('persona') persona?: string,
  ): Promise<CalendarioDelMes> {
    // `[GX.71]` La MISMA regla que `GET /`: si divergieran, el calendario contaría por área lo
    // que la colección niega.
    if (alcance === 'todos' && !puedeVerHistorialDeTodos(req?.user, isPlatformAdminRole)) {
      throw new ForbiddenException('el calendario de toda la empresa es sólo para administradores de la plataforma o con el permiso «Ver el historial de gastos de TODOS»');
    }
    // `[GX.78]` Un filtro ilegible es 400, no «sin filtro»: devolvería el mes entero mientras la
    // pantalla cree que filtró.
    const leido = leerFiltroHistorial({ estado, sucursal, persona });
    if (!leido.ok) throw new BadRequestException(leido.motivo);
    const filtro = leido.filtro;
    if (alcance === 'todos') return this.svc.calendarioMes(mes, { filtro });
    const actor = req?.user?.full_name || req?.user?.username || '';
    // Sin actor NO se cae a sin-filtro: eso devolvería el calendario de la empresa entera a
    // quien sólo pidió el suyo. Se acota a un nombre que no existe → mes vacío, declarado.
    return this.svc.calendarioMes(mes, { mine: actor || '\u0000sin-actor', filtro });
  }

  @Get('status-by-folio')
  @RequirePermissions(Permission.FINANCE_EXPENSES_VER)
  @ApiOperation({ summary: '(C) Mapa folio_solicitud → estado, para el indicador en Solicitudes.' })
  statusByFolio() {
    return this.svc.statusByFolio();
  }

  @Get('proof-by-folio')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR)
  @ApiOperation({ summary: 'Estado del expediente de UN folio (para saber en qué momento está la captura). Accesible al capturista. `sucursal` desambigua: el folio de Kepler es único por plaza, no global.' })
  proofByFolio(@Query('folio') folio: string, @Query('sucursal') sucursal?: string) {
    return this.svc.proofByFolio(folio || '', sucursal);
  }

  // GX.9 — la bandeja de lo capturado en campo que todavía no se liga a un folio Kepler.
  // Va ANTES de ':id' o la ruta paramétrica se la traga (misma trampa que las de arriba).
  @Get('sin-folio')
  @RequirePermissions(Permission.FINANCE_EXPENSES_VER)
  @ApiOperation({ summary: 'Capturas de campo SIN casar (folio_solicitud IS NULL) + KPIs.' })
  sinFolio(@Query('search') search?: string, @Query('limit') limit?: string) {
    return this.svc.sinFolio({ search, limit: limit ? Number(limit) : undefined });
  }

  /**
   * `[GX.59]` — **El Expediente: los vales de TODOS, agrupados por persona.**
   *
   * Pedido del usuario (2026-10-01): *«todos aquellos que tengan el poder de autorizar gastos
   * podrán ver los vales de todos»*.
   *
   * ## ⚠️ Esto ensancha a propósito lo que `[GX.26]` había cerrado
   * `GET /` (el historial de toda la empresa) quedó en **god-mode** el 2026-09-25, por pedido
   * del mismo usuario. Esta ruta **no lo toca**: es otra superficie, con otro permiso, y el
   * permiso elegido es el que ya tiene quien firma — `FINANCE_EXPENSES_COMPROBAR`, el mismo
   * que guarda `/finanzas/aprobacion-gastos`.
   *
   * **Medido antes de abrirla (local, 2026-10-01): 2 personas** (rol `tesoreria`) además de
   * los 12 de god-mode. ⛔ La medición es de la base LOCAL; prod no se alcanza desde acá, así
   * que el número de allá **está sin medir** y hay que verlo antes del redeploy.
   *
   * ⛔ El recorte vive en el guard, no en la pantalla: esta ruta devuelve el gasto de todas
   * las personas, y si el candado estuviera sólo en el front cualquiera la pediría a mano.
   */
  // Va ANTES de ':id' o la ruta paramétrica se la traga (misma trampa que las de arriba).
  @Get('expediente')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[GX.59/GX.72] Expediente: los vales de todas las personas, agrupados por usuario (nombre + username), con el veredicto del protocolo. Para quien autoriza gastos. Filtros opcionales: `desde`/`hasta` (AAAA-MM-DD, día de México en que se levantó el vale, inclusive) y `departamento` (exacto, o `__sin__` para los que no traen). Un filtro inválido da 400, nunca se ignora.' })
  expediente(
    @Query('limit') limit?: string,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('departamento') departamento?: string,
  ): ReturnType<ExpenseProofsService['expedientePorUsuario']> {
    return this.svc.expedientePorUsuario(limit ? Number(limit) : undefined,
      filtroExpedienteDesdeQuery({ desde, hasta, departamento }));
  }

  // Va después de las rutas GET estáticas: declarada antes, ':id' se tragaría
  // 'departamentos', 'status-by-folio' y 'proof-by-folio'.
  /**
   * `[GX.68]` **El expediente con sus archivos — y con el ALCANCE de quien lo abre.**
   *
   * Hasta acá exigía `FINANCE_EXPENSES_VER` y nada más: era el **único read del módulo** que
   * no aceptaba `CAPTURAR` ni `COMPROBAR`. Medido en la base local: **11 roles tienen
   * `CAPTURAR` sin `VER` = 76 usuarios**, o sea que justo quien levanta el vale recibía 403
   * al abrir su propia evidencia (y el visor se lo mostraba como «puede ser la conexión»).
   *
   * ⛔ Abrirlo a `CAPTURAR` **a secas** le daría los comprobantes de toda la empresa a esas
   * 76 personas. Por eso el permiso abre la puerta y el SERVICIO pone el alcance: sin `VER`
   * ni `COMPROBAR`, el vale tiene que ser suyo. Es el mismo criterio que `GET /mine`.
   *
   * ⚠️ El alcance va en el servicio y no acá porque depende de la FILA (de quién es el vale),
   * y un guard sólo sabe si la puerta se abre, no qué hay del otro lado.
   *
   * ⚠️ NO es el mismo alcance que `alcanceDelUsuario()` (`FINANCE_EXPENSES_VER_ALL` + áreas):
   * ése recorta qué SOLICITUDES de Kepler se pueden buscar. Acá la pregunta es de quién es
   * este vale. Dos preguntas distintas, dos reglas.
   */
  /**
   * `[GX.115]` El historial de vales borrados. Quien aprueba ve todos; el dueño, los suyos (lo decide el servicio).
   * ⛔ Va ANTES de `:id`: si no, Nest lo toma como el id «borrados».
   */
  @Get('borrados')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR, Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[GX.115] Vales borrados (repetidos), con quién, cuándo y por qué. Aprobador: todos; dueño: los suyos.' })
  borrados(@Req() req?: AuthedRequest): Promise<ValeBorrado[]> {
    return this.svc.borrados(quienDecide(req), esAprobadorDeGastos(req));
  }

  @Get(':id')
  @RequireAnyPermission(...PERMISOS_EXPEDIENTE)
  @ApiOperation({
    summary: 'Detalle de una solicitud con los adjuntos re-firmados (el visor de la evidencia).',
    description: 'Con FINANCE_EXPENSES_VER o _COMPROBAR abre cualquiera; con sólo _CAPTURAR, '
      + 'únicamente los que esa persona levantó o comprobó. Un vale ajeno da 403 con su motivo.',
  })
  detail(@Param('id') id: string, @Req() req?: AuthedRequest): ReturnType<ExpenseProofsService['detail']> {
    return this.svc.detail(id, quienAbreExpediente(req));
  }

  @Get(':id/evidencia-pdf')
  @RequireAnyPermission(...PERMISOS_EXPEDIENTE)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'PDF de un adjunto del vale con el mismo acceso que su expediente.' })
  async evidenciaPdf(@Param('id') id: string, @Query('archivo') archivo: string, @Req() req?: AuthedRequest): Promise<StreamableFile> {
    const { stream, length } = await this.svc.evidenciaPdf(id, archivo, quienAbreExpediente(req));
    return new StreamableFile(stream, { type: 'application/pdf', disposition: 'attachment', length });
  }

  /**
   * `[GX.29]` El capturista PIDE que le reabran su vale ya aprobado, para agregar la
   * evidencia definitiva cuando el vale se aprobo con prefactura o cotizacion.
   *
   * ⚠️ Sin permiso especial: es su propio vale, y el servicio comprueba que lo sea. Gatearlo
   * con `_VER` dejaria afuera a los ~140 que solo capturan, que son justo quienes piden.
   */
  /**
   * `[GX.87]` Agregar evidencia a un vale ya capturado, con su porqué. No cambia el estado.
   * Quién: el dueño del vale (lo comprueba el servicio) o quien aprueba (`COMPROBAR` o rol de
   * plataforma, lo decide acá el token). El permiso del decorador sólo deja entrar a quien
   * trabaja con gastos; la cerradura de verdad es la del servicio.
   */
  @Post(':id/evidencia-adicional')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR, Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[GX.87] Agrega evidencia a un vale con su porqué, sin cambiar su estado.' })
  agregarEvidenciaAdicional(@Param('id') id: string, @Body() body: { files?: ProofFile[]; motivo?: string },
    @Req() req?: AuthedRequest): Promise<{ id: string; agregados: number; files: ProofFile[] }> {
    const esAprobador = req?.user?.permissions?.[Permission.FINANCE_EXPENSES_COMPROBAR] === true
      || isPlatformAdminRole(req?.user?.role_name);
    return this.svc.agregarEvidenciaAdicional(id, body ?? {}, quienDecide(req), esAprobador);
  }

  @Post(':id/reapertura')
  @ApiOperation({ summary: '[GX.29] Solicita reabrir un vale aprobado para agregar evidencia. Decide quien lo aprobo.' })
  solicitarReapertura(@Param('id') id: string, @Body() body: { motivo?: string }, @Req() req?: AuthedRequest): Promise<SolicitudReaperturaCreada> {
    const actor = req?.user?.full_name || req?.user?.username || '';
    return this.svc.solicitarReapertura(id, actor, body?.motivo || '');
  }

  /** `[GX.29]` Lo que ESTA persona tiene que decidir: solo los vales que ella aprobo. */
  @Get('reaperturas/pendientes')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[GX.29] Solicitudes de reapertura que le toca decidir a quien pregunta.' })
  reaperturasPendientes(@Req() req?: AuthedRequest): Promise<ReaperturaPendiente[]> {
    const actor = req?.user?.full_name || req?.user?.username || '';
    return this.svc.reaperturasPendientes(actor);
  }

  /** `[GX.29]` La decision. Solo quien aprobo el vale puede tomarla (lo valida el servicio). */
  @Post('reaperturas/:id/decidir')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[GX.29] Autoriza o niega una reapertura. Al autorizar, el vale vuelve a la bandeja del dia con vuelta+1.' })
  decidirReapertura(@Param('id') id: string, @Body() body: { aprueba?: boolean; nota?: string }, @Req() req?: AuthedRequest): Promise<ReaperturaDecidida> {
    const actor = req?.user?.full_name || req?.user?.username || '';
    return this.svc.decidirReapertura(id, actor, body?.aprueba === true, body?.nota);
  }

  @Post('upload')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR)
  @ApiOperation({ summary: 'Sube UN archivo (comprobante/solicitud/evidencia) al bucket y devuelve su referencia.' })
  upload(@Body() body: { file_base64?: string; role?: string; live?: boolean; captured_at?: string }) {
    // [GX.14] `live` viaja con el archivo: es lo que después distingue una foto tomada en
    // el momento de un archivo cualquiera. Es una declaración del cliente, no una prueba
    // — el límite está escrito en `aporte-solicitante.contract.ts`, no escondido.
    return this.svc.uploadFile(body?.file_base64 || '', body?.role || '', { live: body?.live === true, captured_at: body?.captured_at });
  }

  // `[GX.32]` Acá vivía `POST /validate-photo`, la vista previa del cuadre por visión.
  // Se retiró con la visión: su ÚNICA pantalla era la captura de gastos. ⚠️ El endpoint
  // homónimo de `expense-comprobaciones` es otro módulo y sigue en pie.

  @Post()
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR)
  @ApiOperation({ summary: 'Alta de la solicitud de reembolso (con los archivos ya subidos).' })
  create(@Body() body: CreateExpenseProofDto, @Req() req: AuthedRequest) {
    return this.svc.create(body, req?.user?.full_name || req?.user?.username);
  }

  // MOMENTO 3 — el capturista sube la evidencia DESPUÉS de aprobar (gasto comprobable).
  @Post(':id/evidence')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR)
  @ApiOperation({ summary: '[GX.32] Sube la evidencia de un gasto ya APROBADO y comprobable. Queda en revision: la mira una persona.' })
  addEvidence(@Param('id') id: string, @Body() body: CreateExpenseProofDto, @Req() req: AuthedRequest) {
    return this.svc.addEvidence(id, body, req?.user?.full_name || req?.user?.username);
  }

  // MOMENTO 2 — el aprobador aprueba la solicitud capturada. Mismo permiso que validar.
  @Post(':id/approve')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: 'Aprueba la solicitud capturada (con reclasificación opcional). Comprobable → aprobada (falta evidencia); no comprobable → validada. Auditado.' })
  approve(@Param('id') id: string,
    @Body() body: { clasificacion?: string; comprobacion_nota?: string;
                    provisional?: boolean; comprobante_esperado_at?: string;
                    /** `[GX.116]` D2: cuántas ediciones vio quien firma. */
                    ediciones_vistas?: number },
    @Req() req: AuthedRequest): Promise<{ id: string; status: string }> {
    return this.svc.approve(id, req?.user?.full_name || req?.user?.username, body, quienDecide(req));
  }

  // Validar el gasto lo hace UNA persona (Tesorería). FINANCE_FINDINGS_GESTIONAR lo
  // tienen 27 usuarios porque cubre TODA la bandeja de hallazgos de finanzas; el permiso
  // del dominio es FINANCE_EXPENSES_COMPROBAR, que hoy tiene exactamente una.
  // admin/superadmin siguen pasando por el god-mode del RolesGuard.
  @Post(':id/validate')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: 'Valida el expediente de gasto (con reclasificación opcional). Auditado.' })
  validate(@Param('id') id: string, @Body() body: { clasificacion?: string; comprobacion_nota?: string }, @Req() req: AuthedRequest) {
    return this.svc.validate(id, req?.user?.full_name || req?.user?.username, body, quienDecide(req));
  }

  // `[PGP.123]` G.14 — «Generar gasto» (X-A-10) de un vale validado, con un clic (D1/D2 de Edgar, 2026-11-21): lo pide
  // quien pidió el vale o quien aprueba. El decorador deja entrar a quien trabaja con gastos; la cerradura de verdad (dueño
  // o aprobador) es la del servicio. Si no toca (apagado, otro mes, otro importe…) contesta el estado con su motivo.
  @Post(':id/reintentar-gasto')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR, Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[PGP.123] G.14 Genera el gasto (X-A-10) de un vale validado en Kepler (quien lo pidió o quien aprueba); devuelve cómo quedó, con su motivo si no tocaba.' })
  generarGasto(@Param('id') id: string, @Body() body: { lectura_comparada?: boolean } | undefined, @Req() req: AuthedRequest): Promise<EstadoKeplerDelGasto | null> {
    const esAprobador = req?.user?.permissions?.[Permission.FINANCE_EXPENSES_COMPROBAR] === true
      || isPlatformAdminRole(req?.user?.role_name);
    // G.16: «Ya lo comparé · Generar» (DG12): la persona dice que comparó el comprobante con la solicitud.
    return this.svc.generarGasto(id, quienDecide(req), esAprobador, { lecturaComparada: body?.lectura_comparada === true });
  }

  // `[PGP.123]` G-AUD.16 — El gasto (X-A-10) de un vale, para su panel desde cualquier pantalla (antes sólo desde la cola).
  // Sólo lee; el mismo alcance de quien trabaja con gastos.
  @Get(':id/gasto-kepler')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR, Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[PGP.123] G-AUD.16 El gasto (X-A-10) de un vale validado: folio, póliza y qué le falta. Sólo lee.' })
  gastoKepler(@Param('id') id: string): Promise<ComprobacionEnLaCola | null> {
    return this.svc.gastoKeplerDe(id);
  }

  // `[PGP.123]` G.UI.1e — Cerrar el caso de una cancelada en Kepler: «Ya lo revisé» (con nota) o ligarla a su recaptura.
  // El mismo permiso que firmar; quien capturó el vale no cierra el suyo.
  @Post(':id/cancelada/revisar')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[PGP.123] G.UI.1e «Ya lo revisé»: cierra el caso de un vale cuya solicitud Kepler canceló, con lo que se hizo.' })
  revisarCancelada(@Param('id') id: string, @Body() body: { nota?: string }, @Req() req: AuthedRequest): Promise<CanceladaResuelta> {
    return this.svc.revisarCancelada(id, body?.nota, quienDecide(req));
  }

  @Post(':id/cancelada/ligar')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[PGP.123] G.UI.1e Liga el vale de una solicitud cancelada a su recaptura (la que propone la pista).' })
  ligarCancelada(@Param('id') id: string, @Body() body: { folio?: string }, @Req() req: AuthedRequest): Promise<CanceladaResuelta> {
    return this.svc.ligarCancelada(id, body?.folio, quienDecide(req));
  }

  // GX.9 — ligar una captura de campo con su solicitud Kepler. Mismo permiso que aprobar:
  // decidir a qué folio pertenece un gasto es una decisión sobre el dinero, no captura.
  @Post(':id/match')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: 'Casa una captura sin folio con su solicitud XA1501; re-corre el cuadre contra el importe de Kepler.' })
  match(@Param('id') id: string, @Body() body: { folio?: string }, @Req() req: AuthedRequest) {
    return this.svc.match(id, body?.folio || '', req?.user?.full_name || req?.user?.username);
  }

  @Post(':id/reject')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: 'Rechaza la solicitud (con motivo). Auditado.' })
  reject(@Param('id') id: string, @Body() body: { motivo?: string }, @Req() req: AuthedRequest) {
    return this.svc.reject(id, req?.user?.full_name || req?.user?.username, body?.motivo, quienDecide(req));
  }

  /**
   * `[GX.115]` Borra un vale repetido (queda `rechazada` + quién, cuándo y por qué; la fila queda). Lo pueden el dueño y quien
   * aprueba: el decorador deja entrar a quien trabaja con gastos y la cerradura de verdad es la del servicio.
   */
  @Post(':id/borrar')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR, Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[GX.115] Borra un vale repetido que nadie ha revisado (con motivo). No borra la fila: la deja rechazada y marcada como borrada.' })
  borrar(@Param('id') id: string, @Body() body: { motivo?: string } | undefined, @Req() req?: AuthedRequest): Promise<ResultadoDeBorrado> {
    return this.svc.borrar(id, body?.motivo, quienDecide(req), esAprobadorDeGastos(req));
  }

  /**
   * `[GX.116]` Edita un vale en «Espera firma»: concepto, forma de pago, su detalle y archivos, con su porqué. Sólo su
   * dueño (D3); el decorador deja entrar a quien trabaja con gastos y la cerradura de verdad es la del servicio.
   */
  @Post(':id/editar')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR, Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[GX.116] Edita lo que aportó quien capturó el vale (concepto, forma de pago, detalle, archivos) mientras nadie lo aprueba. Con motivo; queda en la bitácora.' })
  editar(@Param('id') id: string, @Body() body: EdicionDeVale | undefined, @Req() req?: AuthedRequest): Promise<ResultadoDeEdicion> {
    return this.svc.editar(id, body, quienDecide(req));
  }

  /** `[GX.115]` Restaura un vale borrado (vuelve a «Espera firma»), si no hay otro vivo de la misma solicitud. */
  @Post(':id/restaurar')
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR, Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[GX.115] Restaura un vale borrado a «recibida», salvo que ya haya otro vivo de su solicitud.' })
  restaurar(@Param('id') id: string, @Req() req?: AuthedRequest): Promise<ResultadoDeBorrado> {
    return this.svc.restaurar(id, quienDecide(req), esAprobadorDeGastos(req));
  }
}

/** `[GX.115]` Quien aprueba gastos: `COMPROBAR` o rol de plataforma. La misma vara que `[GX.87]` y `[PGP.123]` G.14. */
function esAprobadorDeGastos(req?: AuthedRequest): boolean {
  return req?.user?.permissions?.[Permission.FINANCE_EXPENSES_COMPROBAR] === true || isPlatformAdminRole(req?.user?.role_name);
}
