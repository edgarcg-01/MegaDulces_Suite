import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  HrAgregaAListaChequeDto, HrCierraListaChequeDto, HrDecideChequeDto, HrRenglonChequeDto, HrRevierteChequeDto,
  HrSemanaChequesDto, HrVigenciaChequeDto,
  HrCambiaSueldoDto, HrHistoriaSueldoDto, HrLigaSueldoDto, HrResultadoSueldoDto, HrSueldosDto,
  HrColaNominaDto, HrCostoNominaDto, HrDecideReglaDto, HrLoteNomipaqDto, HrMapaPrenominaDto, HrReglaDecididaDto, HrPrenominaSombraDto, HrPeriodosDto, HrPersonasCostoDto, HrPuenteNominaDto, HrPuenteRegistroDto, HrResolucionDto, HrResuelveCasoDto,
} from '@megadulces/contracts';
import { HrNominaColaService } from './nomina-cola.service';
import { HrNominaChequesService } from './nomina-cheques.service';
import { HrNominaCostoService } from './nomina-costo.service';
import { HrNominaPeriodosService } from './nomina-periodos.service';
import { HrNominaPuenteService } from './nomina-puente.service';
import { HrNominaPrenominaService } from './nomina-prenomina.service';
import { HrNominaMapaService } from './nomina-mapa.service';
import { HrNominaSueldosService } from './nomina-sueldos.service';

/**
 * Fase RH · frente NE · `[NE.2.3]` — el puente entre el padrón de nómina y el de la Suite.
 *
 * ⛔⛔ **DOS claves, no una — partidas el 2026-11-25 (`[NE.2.6]` / D12), y la razón se midió:**
 * con una sola clave para los cinco verbos, el frente quedó desplegado en prod **sin poder
 * producir una fila** (las tres tablas en 0), porque la clave espera a una pantalla que a su vez
 * espera a que esta API esté probada. Un círculo. Se parte por **naturaleza del verbo**, que es
 * lo que ADR-054 pide (el permiso es una CLAVE, no una tupla):
 *
 * - `HR_NOMINA_CALENDARIO` — sólo `periodos/sincronizar`. **No toca personas**: deriva el
 *   calendario de semanas de ContPAQi, es idempotente y reporta lo que no encaja. No muestra
 *   nombres, no escribe identidad, no pide firma → **no necesita pantalla para repartirse**.
 * - `HR_NOMINA_GESTIONAR` — el puente y la cola. **Sí** escriben identidad (por empate de NOMBRE)
 *   y la cola además muestra nombres y exige firma. Ésas **siguen sin repartirse** hasta que
 *   exista la pantalla de `[NE.2.5]` (`SIN_REPARTIR` del candado de reparto): un alias equivocado
 *   liga a una persona con el sueldo de otra.
 *
 * ⚠️ Hoy **ninguna de las dos está repartida**: partir la clave es decisión técnica, repartirla es
 * de quien manda en los accesos (D12, pendiente). Esto deja la puerta construida, no abierta.
 */
@ApiTags('hr')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('hr/nomina')
export class HrNominaController {
  constructor(
    private readonly puente: HrNominaPuenteService,
    private readonly periodos: HrNominaPeriodosService,
    private readonly colaSrv: HrNominaColaService,
    private readonly cheques: HrNominaChequesService,
    private readonly costo: HrNominaCostoService,
    private readonly prenomina: HrNominaPrenominaService,
    private readonly mapaSrv: HrNominaMapaService,
    private readonly sueldos: HrNominaSueldosService,
  ) {}

  // ⭐ El único verbo del módulo que NO toca personas: por eso lleva su propia clave y puede
  //    repartirse sin pantalla. Ver el encabezado del archivo y D12.
  @Post('periodos/sincronizar')
  @RequirePermissions(Permission.HR_NOMINA_CALENDARIO)
  @ApiOperation({
    summary: 'RH · nómina — poblar hr.payroll_periods con las semanas que declara ContPAQi (sábado→viernes). Idempotente; omite y reporta lo que no cae en viernes, y lo que no puede derivar lo declara desconocido.',
  })
  sincronizaPeriodos(@Body() b?: { desde?: string }): Promise<HrPeriodosDto> {
    return this.periodos.sincroniza(b?.desde);
  }

  @Get('puente')
  @RequirePermissions(Permission.HR_NOMINA_GESTIONAR)
  @ApiOperation({
    summary: 'RH · nómina — calcular el puente contra ContPAQi SIN escribir: cuántos ligan, si cada liga ya está guardada, por qué no ligan los demás, y qué códigos ya apuntan a otra persona.',
  })
  calcula(@Query('dias') dias?: string): Promise<HrPuenteNominaDto> {
    return this.puente.calcula(dias === undefined || dias === '' ? undefined : Number(dias));
  }

  @Post('puente/registrar')
  @RequirePermissions(Permission.HR_NOMINA_GESTIONAR)
  @ApiOperation({
    summary: 'RH · nómina — registrar en hr.person_aliases los que ligan. Idempotente, y NO pisa un alias que apunta a otra persona: lo reporta como conflicto.',
  })
  registra(@Body() b?: { dias?: number }): Promise<HrPuenteRegistroDto> {
    return this.puente.registra(b?.dias);
  }

  // ── `[NE.2.5]` La cola de los que no ligaron ──────────────────────────────────────────────
  // ⚠️ Estas dos rutas SÍ devuelven nombres de personas, al revés que las de arriba: una
  //    identidad no se resuelve a ciegas. Por eso la clave sigue sin repartir.

  @Get('cola')
  @RequirePermissions(Permission.HR_NOMINA_GESTIONAR)
  @ApiOperation({
    summary: 'RH · nómina — lo que falta por ligar a mano, con el nombre de nómina, cuándo cobró y los candidatos que el puente miró y descartó. No escribe nada.',
  })
  cola(@Query('dias') dias?: string): Promise<HrColaNominaDto> {
    return this.colaSrv.cola(dias === undefined || dias === '' ? undefined : Number(dias));
  }

  @Post('cola/resolver')
  @RequirePermissions(Permission.HR_NOMINA_GESTIONAR)
  @ApiOperation({
    summary: 'RH · nómina — ligar un código a una persona a mano y FIRMADO (matched_by = manual). Idempotente; para corregir uno ya ligado hay que declarar a quién apunta hoy.',
  })
  resuelve(@Body() b: HrResuelveCasoDto): Promise<HrResolucionDto> {
    return this.colaSrv.resuelve(b);
  }

  // ── [NE.4.1] + [NE.4.2] R1 y R2 en sombra — la prenómina contra lo que RH tecleó en NomiPAQ ──
  // ⚠️ Devuelve nombres (como la cola): va con la clave de gestionar, que sigue sin repartir.

  @Get('prenomina/sombra')
  @RequirePermissions(Permission.HR_NOMINA_GESTIONAR)
  @ApiOperation({ summary: 'RH · nómina — la prenómina EN SOMBRA de una semana de pago (sábado a viernes, por su viernes; la última si no se dice): qué incidencias mandaría la Suite a NomiPAQ y en qué coincide con lo que RH tecleó. No escribe nada.' })
  prenominaEnSombra(@Query('viernes') viernes?: string): Promise<HrPrenominaSombraDto> {
    return this.prenomina.sombra(viernes || undefined);
  }

  @Get('sueldos')
  @RequirePermissions(Permission.HR_SUELDO_GESTIONAR)
  @ApiOperation({ summary: 'RH · nómina — [NE.4.4] el sueldo pactado vigente hoy de cada persona (lo que recibe a la semana, banco + efectivo, en centavos) y los que llegaron del Access sin persona. No escribe.' })
  sueldosVigentes(): Promise<HrSueldosDto> {
    return this.sueldos.listar();
  }

  @Get('sueldos/:userId')
  @RequirePermissions(Permission.HR_SUELDO_GESTIONAR)
  @ApiOperation({ summary: 'RH · nómina — [NE.4.4] la historia del sueldo de una persona: cada tramo con su vigencia, quién lo decidió y de dónde salió.' })
  historiaDeSueldo(@Param('userId') userId: string): Promise<HrHistoriaSueldoDto> {
    return this.sueldos.historia(userId);
  }

  @Post('sueldos/:userId')
  @RequirePermissions(Permission.HR_SUELDO_GESTIONAR)
  @ApiOperation({ summary: 'RH · nómina — [NE.4.4] cambiar el sueldo de una persona desde una fecha (o darle el primero): cierra el vigente el día antes y abre el nuevo, en una transacción. Exige quién lo decidió y una llave por intento: repetir no abre dos.' })
  cambiaSueldo(@Param('userId') userId: string, @Body() b: HrCambiaSueldoDto): Promise<HrResultadoSueldoDto> {
    return this.sueldos.cambiar(userId, b);
  }

  @Post('sueldos/sin-persona/:id/ligar')
  @RequirePermissions(Permission.HR_SUELDO_GESTIONAR)
  @ApiOperation({ summary: 'RH · nómina — [NE.4.4] ligar con su persona un sueldo que llegó del Access sin ella. Se rechaza si la persona ya tiene un sueldo en esas fechas; un sueldo ligado no cambia de persona.' })
  ligaSueldo(@Param('id') id: string, @Body() b: HrLigaSueldoDto): Promise<HrResultadoSueldoDto> {
    return this.sueldos.ligar(id, b?.userId);
  }

  @Get('prenomina/lote')
  @RequirePermissions(Permission.HR_NOMINA_GESTIONAR)
  @ApiOperation({ summary: 'RH · nómina — [NE.4.3] el lote de una semana de pago para NomiPAQ (por su viernes; la última si no se dice): cada renglón que la Suite mandaría, listo o detenido y por qué (regla sin confirmar, incapacidad sin folio del IMSS), y quién queda fuera. No arma el archivo ni escribe nada.' })
  loteParaNomipaq(@Query('viernes') viernes?: string): Promise<HrLoteNomipaqDto> {
    return this.prenomina.lote(viernes || undefined);
  }

  @Get('prenomina/mapa')
  @RequirePermissions(Permission.HR_NOMINA_GESTIONAR)
  @ApiOperation({ summary: 'RH · nómina — el mapa vigente de claves de NomiPAQ (qué clave le toca a cada tipo de incidencia de la Suite), con lo propuesto y lo confirmado por RH. No escribe nada.' })
  mapaDeClaves(): Promise<HrMapaPrenominaDto> {
    return this.mapaSrv.mapa();
  }

  @Post('prenomina/mapa/decidir')
  @RequirePermissions(Permission.HR_NOMINA_GESTIONAR)
  @ApiOperation({ summary: 'RH · nómina — confirma o corrige la clave de NomiPAQ de un tipo de incidencia. Firma quien decide; corregir pide motivo; repetir no cambia nada. No escribe en NomiPAQ.' })
  decideRegla(@Body() b: HrDecideReglaDto): Promise<HrReglaDecididaDto> {
    return this.mapaSrv.decide(b);
  }

  // ── [NE.3.4] R2 — el costo de nómina por mes, sucursal y área ───────────────────────────

  @Get('costo')
  @RequirePermissions(Permission.HR_NOMINA_COSTO_VER)
  @ApiOperation({ summary: 'RH · nómina — el costo de nómina (percepciones + cuotas patronales) por mes, sucursal y área, desde 2026. Dice qué sale de propuestas, qué no tiene área y qué conceptos quedaron fuera. Sólo lee.' })
  costoDeNomina(@Query('desde') desde?: string, @Query('hasta') hasta?: string): Promise<HrCostoNominaDto> {
    return this.costo.tablero(desde || undefined, hasta || undefined);
  }

  @Get('costo/personas')
  @RequirePermissions(Permission.HR_NOMINA_COSTO_VER)
  @ApiOperation({ summary: 'RH · nómina — las personas de UNA celda del tablero de costo, con sus semanas y sus recibos timbrados. La suma es la de la celda. Sólo lee.' })
  personasDelCosto(
    @Query('mes') mes: string,
    @Query('sucursal') sucursal?: string,
    @Query('area') area?: string,
    @Query('sinAsignar') sinAsignar?: string,
  ): Promise<HrPersonasCostoDto> {
    return this.costo.personas(mes, sucursal || undefined, area || undefined, sinAsignar === '1' || sinAsignar === 'true');
  }

  // ── [NE.3.3] / [PGP.172] R1 — la lista semanal de cheques de nómina ─────────────────────

  @Get('cheques')
  @RequirePermissions(Permission.HR_NOMINA_CHEQUES)
  @ApiOperation({ summary: 'RH · nómina — la lista de cheques de UNA semana de pago (la última si no se dice): lo que la Suite propone, lo confirmado y lo descartado, con el neto del recibo timbrado. No escribe nada.' })
  semanaDeCheques(@Query('pago') pago?: string): Promise<HrSemanaChequesDto> {
    return this.cheques.semana(pago || undefined);
  }

  @Post('cheques/decidir')
  @RequirePermissions(Permission.HR_NOMINA_CHEQUES)
  @ApiOperation({ summary: 'RH · nómina — confirmar o descartar el cheque de UNA persona en UNA semana. El importe lo copia el servidor del recibo; repetir no duplica; cambiar una decisión exige deshacerla primero.' })
  decideCheque(@Body() b: HrDecideChequeDto): Promise<HrRenglonChequeDto> {
    return this.cheques.decide(b);
  }

  @Post('cheques/deshacer')
  @RequirePermissions(Permission.HR_NOMINA_CHEQUES)
  @ApiOperation({ summary: 'RH · nómina — deshacer la decisión de un cheque: no se borra, queda revertida con quién, cuándo y por qué.' })
  revierteCheque(@Body() b: HrRevierteChequeDto): Promise<HrRenglonChequeDto | null> {
    return this.cheques.revierte(b);
  }

  @Get('cheques/lista')
  @RequirePermissions(Permission.HR_NOMINA_CHEQUES)
  @ApiOperation({ summary: 'RH · nómina — quién está (y estuvo) en la lista de cheques, con motivo y vigencia.' })
  listaDeCheques(): Promise<HrVigenciaChequeDto[]> {
    return this.cheques.lista();
  }

  @Post('cheques/lista/agregar')
  @RequirePermissions(Permission.HR_NOMINA_CHEQUES)
  @ApiOperation({ summary: 'RH · nómina — poner a una persona en la lista de cheques desde hoy, con motivo y nota.' })
  agregaALista(@Body() b: HrAgregaAListaChequeDto): Promise<HrVigenciaChequeDto[]> {
    return this.cheques.agregaALista(b);
  }

  @Post('cheques/lista/cerrar')
  @RequirePermissions(Permission.HR_NOMINA_CHEQUES)
  @ApiOperation({ summary: 'RH · nómina — sacar a una persona de la lista de cheques (p. ej. ya tiene cuenta): se cierra su vigencia con nota, no se borra.' })
  cierraLista(@Body() b: HrCierraListaChequeDto): Promise<HrVigenciaChequeDto[]> {
    return this.cheques.cierraLista(b);
  }
}
