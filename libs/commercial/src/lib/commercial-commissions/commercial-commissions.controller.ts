import { Body, Controller, Get, Logger, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import {
  RolesGuard, RequirePermissions, RequireAnyPermission, Permission, isPlatformAdminRole,
  BusinessDefinitionsService,
} from '@megadulces/platform-core';
import type { DefinicionVista } from '@megadulces/contracts';
import { CommercialCommissionsService, type SimulacionEscala, type CorridaConLineas, type DesgloseRuta, type DesgloseTickets } from './commercial-commissions.service';
import { CommissionRecalcService, type RecalcResultado } from './commission-recalc.service';
import { CommissionContrastService, type FaltoResumen, type FaltoFila } from './commission-contrast.service';
import {
  CommissionPadronService, type PadronFila, type AltaRuta, type EditarRuta, type AvisoPagadas,
} from './commission-padron.service';
import {
  CommissionBonosService, type BonoFila, type AltaBono, type EditarBono,
} from './commission-bonos.service';
import { CommissionAutoRunService, type RevisionAuto } from './commission-auto-run.service';
import {
  CommissionBeneficiariosService, type SupervisorNomina, type FijarNomina,
} from './commission-beneficiarios.service';
import {
  CommissionObjectiveService, type ObjetivoConfig, type ObjetivoResultado,
  type Criterio, type EditarCriterio, type MarcarDto, type ObjetivoMarca,
} from './commission-objective.service';
import { CommissionSolicitudesService, type SolicitudTecleada } from './commission-solicitudes.service';
import {
  CommissionCotejoService, type CotejoGuardado, type GuardarExplicacion, type GuardarPareja,
} from './commission-cotejo.service';
import {
  CommissionDestinoService, type CatalogoDeDestino, type DestinosDeLaCatorcena, type GuardarDestino,
} from './commission-destino.service';
import { CommissionRevisionService, type GuardarRevision, type RevisionDeCorrida } from './commission-revision.service';
import { CommissionGeneracionService, type GeneracionDeLaCorrida } from './commission-generacion.service';

/** Lo que `RolesGuard` deja en `request.user`: el mapa y los roles FRESCOS de DB, no los del token. */
interface ActorComisiones {
  permissions?: Record<string, boolean>;
  roles_frescos?: string[];
}

/**
 * RD.6 — Comisiones de Ruta Directa.
 *
 * VER y GESTIONAR son permisos propios, no colgados de `COMMERCIAL_ROUTE_SALES_VER`: ver
 * cuánto vendió una ruta y ver cuánto cobra su chofer son cosas distintas, y lo segundo es
 * nómina. Se reparten en la migración `20260908120200`, porque un permiso declarado en el
 * enum y no repartido deja el módulo inaccesible para todos salvo `ALL_PERMS` — pasó con
 * `FISCAL_PURCHASE_BOOK_*` en LC.6.2.
 */
@ApiTags('commercial-commissions')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/commissions')
export class CommercialCommissionsController {
  private readonly logger = new Logger(CommercialCommissionsController.name);

  constructor(
    private readonly service: CommercialCommissionsService,
    private readonly recalc: CommissionRecalcService,
    private readonly contraste: CommissionContrastService,
    private readonly objetivo: CommissionObjectiveService,
    private readonly padronSvc: CommissionPadronService,
    private readonly bonosSvc: CommissionBonosService,
    private readonly autoRunSvc: CommissionAutoRunService,
    private readonly beneficiariosSvc: CommissionBeneficiariosService,
    private readonly defs: BusinessDefinitionsService,
    private readonly solicitudesSvc: CommissionSolicitudesService,
    private readonly cotejoSvc: CommissionCotejoService,
    private readonly destinoSvc: CommissionDestinoService,
    private readonly revisionSvc: CommissionRevisionService,
    private readonly generacionSvc: CommissionGeneracionService,
  ) {}

  /**
   * `[RD.59]` La configuración del bono por objetivo: los criterios, sus pesos y su estado.
   * ⛔ Leer la configuracion es VER; cambiarla es GESTIONAR. No se mezclan: ver cuanto cobra una
   * ruta y poder mover el umbral que decide ese cobro no son la misma facultad.
   */
  @Get('objective')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  objetivoConfig(): Promise<ObjetivoConfig> {
    return this.objetivo.configuracion();
  }

  /** [RD.59] El resultado del mes por ruta: lo medido, lo marcado y lo que nadie resolvio. */
  @Get('objective/result')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  objetivoResultado(@Query('anio') anio?: string, @Query('mes') mes?: string): Promise<ObjetivoResultado> {
    const hoy = new Date();
    return this.objetivo.resultado(
      anio ? Number(anio) : hoy.getFullYear(),
      mes ? Number(mes) : hoy.getMonth() + 1,
    );
  }

  /** [RD.59] Cambiar umbral, importe, peso, comparador o encender/apagar un criterio. */
  @Patch('objective/criteria/:id')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR)
  objetivoEditar(@Param('id') id: string, @Body() cambios: EditarCriterio): Promise<Criterio> {
    return this.objetivo.editarCriterio(id, cambios);
  }

  /** [RD.59] La marca humana del criterio que nadie puede derivar. Exige motivo. */
  @Post('objective/marks')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR)
  objetivoMarcar(@Body() dto: MarcarDto): Promise<ObjetivoMarca> {
    return this.objetivo.marcar(dto);
  }

  @Get('contrast')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({
    summary: 'Libro vs motor, por ruta-periodo — lee TABLA, no calcula',
    description:
      'RD.52. Query: `anio`. Cruza el espejo del libro (`commission_run_lines` de la corrida '
      + 'viva) contra la corrida del motor guardada (`commission_engine_lines`), con veredicto y '
      + 'causa. Medido el 2026-10-08 sobre 238 ruta-periodo: **111 cuadran al peso**, 46 difieren '
      + 'menos de 5%, 22 más, y **14 el motor las tira a CERO** ($35,294) — 9 por el acantilado '
      + 'del tramo y 5 sin fuente. El veredicto vive en la vista, en un solo lugar.',
  })
  contrast(@Query('anio') anio?: string) {
    return this.contraste.leer(anio ? Number(anio) : new Date().getFullYear());
  }

  @Get('headroom')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({
    summary: 'Lo que faltó — cuánto le faltó a cada ruta para el siguiente escalón o bono',
    description:
      'RD.56. Query: `anio`. **La pregunta que el Excel no puede contestar.** El tabulador es '
      + 'ESCALONADO: quedarse corto por poco no paga "un poco menos", paga el escalón de abajo o '
      + 'CERO. Medido sobre las 238 ruta-periodo del espejo: Q13 ruta 28 vendió $189,643.22, le '
      + 'faltaron **$356.77** y cobró **$0** en vez de $4,827.96; 6 no cobraron nada estando a '
      + 'menos de $10,000 del piso ($30,264) y 29 quedaron a menos de $5,000 del siguiente escalón '
      + '($18,620). ⭐ Y 141 de 238 ya están en el TOPE: decir dónde NO hay nada que perseguir '
      + 'evita mandar a un supervisor a una ruta sin margen. Lee vista: 16 ms.',
  })
  headroom(@Query('anio') anio?: string): Promise<{ resumen: FaltoResumen[]; filas: FaltoFila[] }> {
    return this.contraste.loQueFalto(anio ? Number(anio) : new Date().getFullYear());
  }

  @Post('contrast/run')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR)
  @ApiOperation({
    summary: 'Corre el MOTOR sobre las quincenas con espejo y guarda su resultado',
    description:
      'RD.52. Body: `{ anio }` o `{ period_id }`. Llama a `computeRun` en modo **vista previa**: '
      + 'no deja corrida, no toca el espejo y no entra al libro mayor de la nómina. ⚠️ Cuesta '
      + '~12 s por quincena (lee tres fuentes de venta día por día), así que se dispara a mano y '
      + 'la pantalla lee la tabla que deja.',
  })
  contrastRun(@Body() body: { anio?: number; period_id?: string }) {
    if (body?.period_id) return this.contraste.contrastarPeriodo(body.period_id);
    return this.contraste.contrastarAnio(body?.anio ?? new Date().getFullYear());
  }

  @Get('board')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({
    summary: 'El tablero del año — lo unico que la pantalla pide al abrir',
    description:
      'RD.22. Query: `anio` (default el actual). UNA consulta sobre tablas y **cero calculo**: 27 '
      + 'quincenas con su corrida congelada, totales, compuertas y frescura. Medido contra prod: '
      + '**2.2 ms**, contra los 6,491 ms que cuesta calcular una quincena. Cada periodo trae '
      + '`estado_calculo` = calculada | sin_calcular | en_curso | futura, y la respuesta trae '
      + '`sin_calcular[]`: las quincenas que ya cerraron y todavia no tienen numero.',
  })
  board(@Query('anio') anio?: string) {
    return this.service.board(anio ? Number(anio) : new Date().getFullYear());
  }


  /**
   * `[RD.66]` Todas las versiones del tabulador, con sus escalones y el piso editable.
   * Lectura: la ve quien ve comisiones, porque explica CON QUÉ se calculó lo que está mirando.
   */
  @Get('scales')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({
    summary: 'Las versiones del tabulador, con sus escalones y desde cuándo rige cada una',
    description: 'Incluye `piso_editable`: la última fecha ya pagada o aprobada. Una escala nueva '
      + 'tiene que empezar DESPUÉS de esa fecha, porque lo pagado no se recalcula.',
  })
  scales() {
    return this.service.listScales();
  }

  /**
   * `[RD.66]` Estrena una versión. ⛔ GESTIONAR, no VER: esto cambia cuánto cobra cada chofer.
   */
  @Post('scales')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR)
  @ApiOperation({
    summary: 'Crea una VERSIÓN NUEVA del tabulador; nunca pisa la vigente',
    description: 'Body: `{ valid_from, tiers[], nombre?, share_supervisor_pct?, familia?, '
      + 'gate_field?, piso_chofer_venta? }`. Cierra la anterior DE LA MISMA FAMILIA con '
      + '`valid_to = valid_from`. **Rechaza** una fecha que alcance a un periodo ya pagado o '
      + 'aprobado, escalones con hueco o traslape, un último escalón con techo y la primera '
      + 'versión de una familia sin `gate_field`. `[RD.103.2]` La vecinal escalona por '
      + '`markup` (los escalones en %) y lleva `piso_chofer_venta`.',
  })
  createScale(
    @Body() body: {
      valid_from: string; nombre?: string; share_supervisor_pct?: number;
      tiers: { min_amount: number; max_amount: number | null; pct: number }[];
      familia?: 'ruta_directa' | 'vecinal' | 'tlmk';
      gate_field?: 'venta' | 'subtotal' | 'markup';
      piso_chofer_venta?: number | null;
    },
  ) {
    return this.service.createScaleVersion(body);
  }

  /**
   * `[RD.86]` Qué pasaría con este tabulador, **antes** de guardarlo.
   *
   * ⛔ Es `VER` y no `GESTIONAR` a propósito: **no escribe nada**. Quien puede mirar la nómina
   * puede preguntarse qué pasaría si el escalón se moviera; estrenar la versión es otro acto.
   */
  @Post('scales/simulate')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({
    summary: 'Simula un tabulador sobre la ultima quincena PAGADA -- no escribe nada',
    description:
      'RD.86. Body: `{ tiers[] }`. El tabulador es un ACANTILADO: debajo del primer escalon la '
      + 'comision es CERO, no "un poco menos" -- hoy el piso esta en $189,999.99 y 9 ruta-periodo '
      + 'caen del lado malo por $26,932.74. Reaplica los escalones propuestos sobre las lineas ya '
      + 'medidas y congeladas de la ultima corrida pagada: NO vuelve a correr el motor (costaria '
      + '~5.7 s, leeria la fuente de hoy y mezclaria dos cambios en un solo numero) y NO recalcula '
      + 'bonos ni deducciones, para que el delta conteste solo "que hace ESTE escalon". Devuelve '
      + '`caen` y `suben`: las dos caras del acantilado, con nombre propio.',
  })
  simulateScale(
    @Body() body: { tiers: { min_amount: number; max_amount: number | null; pct: number }[] },
  ): Promise<SimulacionEscala> {
    return this.service.simularEscala(body?.tiers);
  }

  @Get('universe')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({
    summary: 'El universo DERIVADO de rutas, con el veredicto de cada una',
    description:
      'RD.17. Junta el resolvedor `mv_rd_route_identity` (11 camiones, por PK y FK), la config de '
      + 'nomina y lo que de verdad vende. Cada route_code sale con su veredicto: comisiona | '
      + 'config_inactiva | fuera_no_es_camion | camion_sin_config | camion_sin_identidad | '
      + 'tipo_sin_declarar. Antes el motor iteraba la config y 9 rutas que venden ($9.37M en 2026) '
      + 'se caian sin linea y sin aviso.',
  })
  universe() {
    return this.service.listUniverse();
  }

  /**
   * `[DP.3.2]` Las preguntas de negocio de las que depende esta nómina (vecinal, TLMK, ausencias,
   * bono de asistencia, faltante…), con su respuesta vigente o «sin definir» y su dueño.
   * ⛔ Va por COMISIONES_VER y no por `GET /definitions` (DEFINICIONES_VER, sólo Dirección): quien
   * mira la nómina tiene que ver qué reglas le faltan, y sólo las de ESTE consumidor.
   */
  @Get('definitions')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({ summary: 'Las definiciones de negocio de comisiones RD, con su estado y su dueño' })
  definiciones(): Promise<DefinicionVista[]> {
    return this.defs.listar('commercial.commissions');
  }

  /**
   * `[RD.84]` El padrón EDITABLE. ⛔ No es `/universe`: aquél es el universo derivado del ERP y
   * es de sólo lectura. Éste devuelve las filas que se pueden cambiar, cada una con lo que ya
   * produjo (quincenas pagadas y monto), para que una baja no se decida a ciegas.
   */
  @Get('routes')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({ summary: 'El padron editable de rutas que comisionan' })
  padron(): Promise<PadronFila[]> {
    return this.padronSvc.listar();
  }

  @Post('routes')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR)
  @ApiOperation({
    summary: 'Da de alta una ruta en el padron',
    description:
      'RD.84. Body: `{ route_code, nomina_banco, activo_desde, zona?, chofer_nombre?, '
      + 'supervisor_nombre?, notes?, scale_id? }`. `activo_desde` es OBLIGATORIA: sin ella la '
      + 'ruta comisionaria tambien las quincenas anteriores a su alta. `scale_id` se resuelve '
      + 'solo con el tabulador vigente a esa fecha. Un codigo repetido NO crea una segunda fila: '
      + 'devuelve 409 y manda a reactivar la que ya existe, para que conserve su historia.',
  })
  altaRuta(@Body() body: AltaRuta): Promise<PadronFila> {
    return this.padronSvc.crear(body);
  }

  @Patch('routes/:id')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR)
  @ApiOperation({
    summary: 'Edita una ruta del padron — la baja es un caso de esto',
    description:
      'RD.84. Dar de baja es `{ activo: false, activo_hasta, notes }`, y las TRES son '
      + 'obligatorias juntas: sin fecha la ruta deja de comisionar tambien las quincenas que si '
      + 'trabajo (ver [RD.84.0], costaba $19,096.84 en las rutas 321/322), y sin motivo nadie '
      + 'va a poder explicar la fila dentro de seis meses. Si la vigencia toca una quincena YA '
      + 'PAGADA devuelve 409 nombrando cuales y por cuanto: se repite con `confirmar: true` '
      + 'cuando esa correccion es justamente la intencion.',
  })
  editarRuta(@Param('id') id: string, @Body() body: EditarRuta): Promise<{ fila: PadronFila; aviso: AvisoPagadas | null }> {
    return this.padronSvc.editar(id, body);
  }

  /**
   * `[RD.100]` La nómina de banco de cada supervisor del padrón, vigente hoy, con su historia.
   * `nomina_banco: null` = sin configurar: el motor declara su neto como no calculable.
   */
  @Get('supervisors')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({ summary: 'La nómina de banco vigente de cada supervisor del padrón' })
  supervisores(): Promise<SupervisorNomina[]> {
    return this.beneficiariosSvc.listar();
  }

  @Post('supervisors')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR)
  @ApiOperation({
    summary: 'Fija la nómina de banco de un supervisor a partir de una fecha (versión nueva)',
    description:
      'RD.100. Body: `{ nombre, nomina_banco, valid_from, notes? }`. Cierra la versión vigente y '
      + 'abre otra; con la misma fecha corrige la vigente. El nombre tiene que ser el supervisor '
      + 'exacto del padrón. Una fecha anterior a la versión vigente se rechaza (409).',
  })
  fijarNominaSupervisor(@Body() body: FijarNomina): Promise<SupervisorNomina[]> {
    return this.beneficiariosSvc.fijar(body);
  }

  /**
   * `[RD.85]` Los bonos quincenales de la escala VIGENTE, con lo que de verdad pagaron al lado.
   * ⛔ Los criterios del objetivo mensual no se administran acá: ver `/objective`.
   */
  @Get('bonuses')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({ summary: 'Los bonos de la escala vigente' })
  bonos(): Promise<BonoFila[]> {
    return this.bonosSvc.listar();
  }

  @Post('bonuses')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR)
  @ApiOperation({
    summary: 'Crea un bono quincenal — el primer INSERT que esta tabla tiene',
    description:
      'RD.85. Hasta hoy `commission_bonuses` tenia UPDATE y ningun INSERT: los 17 bonos vivos se '
      + 'sembraron por migracion, y crear uno exigia un despliegue. El libro pago $140,800 en '
      + 'bonos en 20 quincenas ($7,040 por quincena). `periodo` es OBLIGATORIO y sin valor por '
      + 'defecto: sin el, un bono mensual entra a las dos quincenas del mes y se paga DOS VECES '
      + '(RD.59). La escala se resuelve sola con la vigente.',
  })
  altaBono(@Body() body: AltaBono): Promise<BonoFila> {
    return this.bonosSvc.crear(body);
  }

  @Patch('bonuses/:id')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR)
  @ApiOperation({
    summary: 'Edita o APAGA un bono quincenal',
    description:
      'RD.85. Un bono se apaga (`activo:false`), no se borra: apagado conserva su configuracion '
      + 'y deja explicable la quincena que si lo pago. Un criterio del objetivo mensual se '
      + 'rechaza con su mensaje — esos viven en /objective, donde la regla de que los pesos '
      + 'sumen 100% ya esta escrita, y escribirla dos veces es como las dos se desincronizan.',
  })
  editarBono(@Param('id') id: string, @Body() body: EditarBono): Promise<BonoFila> {
    return this.bonosSvc.editar(id, body);
  }

  @Post('recalculate-from')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR)
  @ApiOperation({
    summary: 'Calcula una quincena y todas las cerradas que le siguen — el unico camino que escribe',
    description:
      'RD.22. Body: `{ period_id }`. Es el mismo acto las dos veces que hace falta: producir el '
      + 'numero de una quincena recien cerrada, y reconvertir desde el periodo en que aplica una '
      + 'escala nueva. **No toca lo pagado** (lo salta con su motivo y sigue: es un deposito que '
      + 'ocurrio, y la diferencia va como ajuste en la siguiente) ni lo aprobado (hay que anularlo '
      + 'a mano primero, para que el acto quede registrado). No aprueba ni paga: ADR-016.',
  })
  recalculateFrom(@Body() body: { period_id: string }): Promise<RecalcResultado> {
    return this.recalc.recalcularDesde(body?.period_id);
  }

  /**
   * `[RD.87]` Dispara **a mano** la misma revisión que corre a las 07:30 MX.
   *
   * ⭐ Existe para poder **ejercerla** sin esperar al día siguiente, que es la única forma de
   * verificar un automatismo antes de confiarle una quincena.
   */
  @Post('auto-run')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR)
  @ApiOperation({
    summary: 'Revisa las quincenas cerradas sin corrida y calcula las que tienen fuente completa',
    description:
      'RD.87. Deja BORRADOR: no aprueba ni paga (ADR-016). Si alguna ruta vigente no tiene '
      + 'fuente viva NO calcula y la nombra -- calcular sin dias completos no da "un numero '
      + 'aproximado", da $0, porque el tabulador es un acantilado.',
  })
  autoRun(): Promise<RevisionAuto> {
    return this.autoRunSvc.revisar('manual');
  }

  @Get('periods')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({
    summary: 'Quincenas del año, cada una con su corrida viva si la tiene',
    description: 'Query: `anio` (opcional, default todas). Cada periodo trae `run` = { run_id, status, total_a_pagar, rutas_sin_dato } o null.',
  })
  periods(@Query('anio') anio?: string) {
    return this.service.listPeriods(anio ? Number(anio) : undefined);
  }

  @Get('scale')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({
    summary: 'La escala vigente a una fecha',
    description: 'Query: `on` (YYYY-MM-DD, default hoy). El tabulador vive en la DB: cambiarlo es un INSERT con valid_from, no un deploy.',
  })
  scale(@Query('on') on?: string) {
    return this.service.getScale(on || new Date().toISOString().slice(0, 10));
  }

  @Post('preview')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({
    summary: 'Calcula el periodo SIN persistir, para cuadrarlo antes de crear la corrida',
    description: 'Body: `{ period_id }`. Devuelve el mismo payload que /compute pero con `run_id: null`.',
  })
  preview(@Body() body: { period_id: string }) {
    return this.service.computeRun(body?.period_id, { dryRun: true });
  }

  @Post('compute')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR)
  @ApiOperation({
    summary: 'Crea la corrida de UN periodo cerrado, en estado borrador',
    description:
      'Body: `{ period_id, replace? }`. Un periodo tiene UNA corrida viva; `replace` sólo funciona '
      + 'si está en `borrador` o `bloqueada`. **Rechaza un periodo que todavía corre** (una corrida '
      + 'es un valor congelado: para mirar cómo va está `/preview`) y **rechaza lo pagado y lo '
      + 'aprobado**. Para el caso normal usa `/recalculate-from`, que hace éste y los siguientes.',
  })
  compute(@Body() body: { period_id: string; replace?: boolean }) {
    return this.service.computeRun(body?.period_id, { replace: body?.replace === true });
  }

  @Get('desglose')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({
    summary: 'RD.111 — Por qué una ruta cobra lo que cobra: escalones, bonos y la venta día por día',
    description: 'Query: `route_code`, `period_id`, `scale_id` (el de la línea; sin él no hay escalones). '
      + 'Misma fuente que el motor: la suma de los días es la venta que usó la corrida, salvo que la fuente haya cambiado.',
  })
  desglose(
    @Query('route_code') routeCode: string,
    @Query('period_id') periodId: string,
    @Query('scale_id') scaleId?: string,
  ): Promise<DesgloseRuta> {
    return this.service.desgloseRuta(routeCode, periodId, scaleId?.trim() || null);
  }

  @Get('desglose/tickets')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({
    summary: 'RD.111 — Los tickets de una ruta en un día, cada uno con sus renglones',
    description: 'Query: `route_code`, `dia` (YYYY-MM-DD). La suma de los tickets es la venta del día del motor.',
  })
  desgloseTickets(@Query('route_code') routeCode: string, @Query('dia') dia: string): Promise<DesgloseTickets> {
    return this.service.desgloseTickets(routeCode, dia);
  }

  @Get('runs/:id')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({ summary: 'La corrida con su detalle por ruta y beneficiario' })
  run(@Param('id') id: string) {
    return this.service.getRun(id);
  }

  /**
   * `[RD.101]` (D6) — tres llaves, tres personas: GESTIONAR calcula, APROBAR aprueba, PAGAR
   * marca pagada. Antes las tres colgaban de GESTIONAR y el que calculaba podía aprobarse y
   * pagarse solo, lo que dejaba los cuatro pasos de la corrida en decorado.
   */
  /**
   * `[RD.C2.4]` Lo que Prevención tecleó para pagar esta catorcena (solicitudes de gasto de
   * comisiones), para el ensayo que lo pone junto a lo que la Suite habría generado. Sólo lee.
   */
  @Get('periods/:id/solicitudes-tecleadas')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({ summary: 'Las solicitudes de gasto de comisiones tecleadas en la catorcena, con sus renglones en orden' })
  solicitudesTecleadas(@Param('id', new ParseUUIDPipe()) id: string): Promise<SolicitudTecleada[]> {
    return this.solicitudesSvc.tecleadasDelPeriodo(id);
  }

  /**
   * `[RD.C2.5]` El cotejo guardado de la catorcena: la pareja de cada solicitud de la Suite y la
   * explicación vigente de cada renglón. Lo ve quien ve comisiones.
   */
  @Get('periods/:id/cotejo')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({ summary: 'Con qué solicitud tecleada se compara cada una de la Suite, y por qué difiere cada renglón' })
  cotejo(@Param('id', new ParseUUIDPipe()) id: string): Promise<CotejoGuardado> {
    return this.cotejoSvc.leer(id);
  }

  /** `[RD.C2.5]` Elige (o quita) la tecleada con la que se compara una solicitud de la Suite. Sólo agrega. */
  @Post('periods/:id/cotejo/pairings')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_CONCILIAR)
  @ApiOperation({ summary: 'Guarda la pareja de una solicitud. Body: `{ group_key, proof_id|null, idempotency_key }`' })
  cotejoPareja(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: GuardarPareja): Promise<CotejoGuardado> {
    return this.cotejoSvc.guardarPareja(id, body);
  }

  /** `[RD.C2.5]` Explica (o quita la explicación de) un renglón, con los montos con que se explicó. Sólo agrega. */
  @Post('periods/:id/cotejo/explanations')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_CONCILIAR)
  @ApiOperation({ summary: 'Guarda por qué difiere un renglón. `reason_code: null` la quita; «other» exige nota' })
  cotejoExplicacion(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: GuardarExplicacion): Promise<CotejoGuardado> {
    return this.cotejoSvc.guardarExplicacion(id, body);
  }

  /** `[RD.C2.6]` A dónde va cada solicitud de la Suite en esta catorcena: sucursal, proyecto y departamento de Kepler. */
  @Get('periods/:id/destinos')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({ summary: 'El destino vigente de cada solicitud de comisiones (sucursal, proyecto, departamento) para la catorcena' })
  destinos(@Param('id', new ParseUUIDPipe()) id: string): Promise<DestinosDeLaCatorcena> {
    return this.destinoSvc.leer(id);
  }

  @Get('periods/:id/destinos/catalogo')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({ summary: 'Proyectos y departamentos de Kepler de una sucursal, marcados contra la fecha de pago de la catorcena' })
  destinosCatalogo(@Param('id', new ParseUUIDPipe()) id: string, @Query('sucursal') sucursal: string): Promise<CatalogoDeDestino> {
    return this.destinoSvc.catalogo(id, sucursal);
  }

  @Post('periods/:id/destinos')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_IMPUTAR)
  @ApiOperation({ summary: 'Decide a dónde va una solicitud de comisiones desde esta catorcena. Sólo agrega; la anterior queda' })
  guardarDestino(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: GuardarDestino): Promise<DestinosDeLaCatorcena> {
    return this.destinoSvc.guardar(id, body);
  }

  // `[RD.C2.7]` La revisión de Prevención: se lee con la llave de ver y se asienta con la de revisar.
  // Sin su visto bueno, `approve` falla con 409 (lo frena un disparador en la base, no este controlador).
  @Get('runs/:id/revision')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({ summary: 'La revisión de Prevención de esta corrida: la vigente y el historial de la catorcena' })
  revision(@Param('id', new ParseUUIDPipe()) id: string): Promise<RevisionDeCorrida> {
    return this.revisionSvc.leer(id);
  }

  @Post('runs/:id/revision')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_REVISAR)
  @ApiOperation({ summary: 'Prevención da su visto bueno a la corrida, o la devuelve con su motivo. Sólo agrega' })
  revisar(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: GuardarRevision): Promise<RevisionDeCorrida> {
    return this.revisionSvc.registrar(id, body);
  }

  /**
   * `[RD.C1.7]` Autorizar ya es firmar (Edgar, 2026-12-21): en la MISMA transacción se encolan las solicitudes de
   * gasto de la catorcena, y después del commit se piden y firman por la puerta de Finanzas. La respuesta no las
   * espera (cada una escribe en Kepler); la pantalla pregunta cómo van.
   */
  @Post('runs/:id/approve')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_APROBAR)
  @ApiOperation({ summary: 'borrador → aprobado, y genera las solicitudes de gasto. No lo hace quien calculó ni quien revisó' })
  async approve(@Param('id', new ParseUUIDPipe()) id: string): Promise<CorridaConLineas> {
    let porPedir = 0;
    const run = await this.service.setStatus(id, 'aprobado', {
      alCambiar: async (trx) => { porPedir = await this.generacionSvc.encolar(trx, id); },
    });
    if (porPedir > 0) {
      void this.generacionSvc.procesar(id).catch((e) =>
        this.logger.error(`[RD.C1.7] no se pudieron pedir las solicitudes de la corrida ${id}: ${(e as Error)?.message ?? e}`));
    }
    return run;
  }

  @Get('runs/:id/solicitudes-generadas')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_VER)
  @ApiOperation({ summary: 'Las solicitudes de gasto que generó la autorización: pedidas, sin generar (con motivo) o fallidas' })
  solicitudesGeneradas(@Param('id', new ParseUUIDPipe()) id: string): Promise<GeneracionDeLaCorrida> {
    return this.generacionSvc.leer(id);
  }

  @Post('runs/:id/solicitudes-generadas/reintentar')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_APROBAR)
  @ApiOperation({ summary: 'Vuelve a pedir las solicitudes que fallaron. Repetir no duplica: el vale es el mismo' })
  reintentarSolicitudes(@Param('id', new ParseUUIDPipe()) id: string): Promise<GeneracionDeLaCorrida> {
    return this.generacionSvc.procesar(id, { reintentar: true });
  }

  @Post('runs/:id/pay')
  @RequirePermissions(Permission.COMMERCIAL_COMMISSIONS_PAGAR)
  @ApiOperation({ summary: 'aprobado → pagado. No se salta el paso de aprobación' })
  pay(@Param('id') id: string) {
    return this.service.setStatus(id, 'pagado');
  }

  @Post('runs/:id/void')
  @RequireAnyPermission(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR, Permission.COMMERCIAL_COMMISSIONS_APROBAR)
  @ApiOperation({ summary: 'Anula la corrida. Un borrador lo anula quien calcula; una aprobada, quien aprueba. Una pagada no se anula' })
  voidRun(@Param('id') id: string, @Req() req: { user?: ActorComisiones }): Promise<CorridaConLineas> {
    const actor = req?.user;
    const esAdmin = (actor?.roles_frescos ?? []).some((r) => isPlatformAdminRole(r));
    const puedeDesaprobar = esAdmin || actor?.permissions?.[Permission.COMMERCIAL_COMMISSIONS_APROBAR] === true;
    // `[RD.C1.7]` Con solicitudes ya pedidas, la base no deja anular (disparador `tg_commission_run_anula_solicitudes`).
    return this.service.setStatus(id, 'anulado', { puedeDesaprobar });
  }
}
