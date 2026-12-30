import { ChangeDetectionStrategy, Component, DestroyRef, DoCheck, ElementRef, HostListener, OnInit, ViewChild, inject, signal, computed, effect, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { DialogModule } from 'primeng/dialog';
import { CheckboxModule } from 'primeng/checkbox';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import type {
  PaymentCalendarAllocation, PaymentCalendarAllocationItem, PaymentCalendarDaySummary, PaymentCalendarWeek, PaymentCalendarWeekDay,
  PagoSugerido, PagosAtrasadosDia, PayableEvidenceQuery, PayableEvidenceRow, PaymentObligationSource, PaymentOriginAccount,
  DiscountReason, PaymentCalendarDiscountLine, PaymentCalendarEnsayoKepler, PaymentCalendarItemDiscountBody, PaymentCalendarItemDiscountResult,
} from '@megadulces/contracts';
import { warehouseName, DISCOUNT_REASONS, DISCOUNT_REASON_LABEL, bancoCanonico, bancoSinCuentaNuestra, destinoSinClabe, origenesParaDestino, origenPropuesto } from '@megadulces/contracts';
import { textoValidacion, validadoParaKepler } from '@megadulces/contracts/finance/validacion-pago';
import { avisoPagadasCanceladas, avisosFiscales, pagadasCanceladasDe, textoCfdi, textoMetodo, type AvisoFiscal, type CfdiDelRenglon } from '@megadulces/contracts/finance/cfdi-factura';
import { textoPolizaEgreso } from '@megadulces/contracts/finance/momento-poliza';
import { cierreCompleto, faltaParaCerrar, nombreTipoPagoKepler, sinComprobantePorque, textoCierre, type CierreKeplerPago, type PagoKeplerDelCierre } from '@megadulces/contracts';
import { folioDelCheque } from '@megadulces/contracts';
import { EVIDENCIA_REFS_POR_CONSULTA } from '@megadulces/contracts';
// `[PGP.262]` El mínimo del motivo lo dicta el contrato: el botón se habilita con la misma cuenta que acepta el servidor.
import { MIN_MOTIVO_AUNQUE_SALIO } from '@megadulces/contracts';
import { PagosComprobantesService } from '../pagos-comprobantes.service';
import type { CreditoPorSucursal, SupplierCreditRow, SupplierPaymentHabit, SupplierUnappliedCreditRow } from '@megadulces/contracts';
import { anteriorAlCorte, bloqueadaPorCorte, type CorteSueltaRow } from '@megadulces/contracts';
// `[PGP.257]` Liberar a mano una factura «por confirmar» y bloquear su copia de Oficinas.
import {
  diaYMes, leerLlaveDeObligacion, type CorteLiberacionRow,
} from '@megadulces/contracts';
// `[PGP.266]` La factura que Caja General ya pagó en efectivo y Kepler todavía debe: no se programa otra vez.
import { pagadaCompletaEnCaja, textoPagadaEnCaja, type PagadaEnCajaRow } from '@megadulces/contracts';
import { environment } from '../../../../environments/environment';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { EntityInspectorComponent } from '../../../shared/components/entity-inspector/entity-inspector.component';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { agruparObligaciones, allocationKey, fechaCorta, obligationKey, moverEnOrden, sugerirArmado, vencimiento, type ArmadoGrupo, type ObligationGroup } from './calendario-pagos-grupos';
import { cuenta, cubiertoDe, faltaDescuento, faltaLista, leerPesos, lineasDe, pctDeTasa, prontoCapturado, proponerAnticipos, round2, type AnticipoOfrecido, type ModoDescuento, type MotivoDescuento } from './calendario-pagos-descuento';
import { disponibleDeAnticipo, llaveAnticipo, tipoDeAcreedor, type AnticipoRow } from '@megadulces/contracts';
// `[PGP.157]` El nombre de la base de un anticipo (la 00 es Oficinas, no CEDIS).
import { nombreDeBase } from '@megadulces/contracts';
// `[PGP.129]` Los anticipos que Compras pidió para el día (D13) y la cotización a un clic.
import { anticiposDelDia, PERMISOS_PEDIR_ANTICIPO, type AnticipoSolicitadoRow } from '@megadulces/contracts';
import { PedirAnticipoDialogComponent, diaInicialDelAnticipo, type AnticipoPedido } from '../components/pedir-anticipo-dialog.component';
import { AvisoProveedorDialogComponent } from '../components/aviso-proveedor-dialog.component';
import { ContactosCobranzaDialogComponent } from '../components/contactos-cobranza-dialog.component';
import { CalendarioLiberarCorteDialogComponent } from '../components/calendario-liberar-corte-dialog.component';
import { NoEraEstaSalidaDialogComponent, type PagoRegresado } from '../components/no-era-esta-salida-dialog.component';
import { SuficienciaCuentasPeekComponent } from '../components/suficiencia-cuentas-peek.component';
import { avisoDelOrigen, lineaDeLaSemana, type AvisoDelOrigen } from './calendario-pagos-suficiencia';
import type { PaymentCalendarSuficiencia } from '@megadulces/contracts';
import type { PaymentCalendarRebote } from '@megadulces/contracts';
import { abrirPestanaParaPdf, cerrarPestanaDePdf, entregarUrl } from '../../../shared/util/abrir-pdf';
import { firstValueFrom } from 'rxjs';
import { PagosTabsComponent } from '../pagos-tabs.component';
import { SemanaPickerComponent } from '../../../shared/components/semana-picker/semana-picker.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { ComprobantesEnBloqueComponent } from '../components/comprobantes-en-bloque.component';
import { ComprobantesEnBloqueStore } from '../comprobantes-en-bloque.store';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { avisoAnticipoDelPago } from './calendario-pagos-anticipo';
import { notaAplicable } from './calendario-pagos-credito';
import { borrarAMedias, claveAMedias, guardarAMedias, leerAMedias, limpiarVencidos, VERSION_A_MEDIAS, type PagoAMedias } from './preparar-pago-a-medias';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import type { DebeMenosDelPago, FacturaQueDebeMenos, PaymentCalendarAjusteAlSaldo, PaymentCalendarBandeja, PaymentCalendarEscrituraKepler, PaymentCalendarPartido, PaymentCalendarPrepararEnTransferencias, PaymentCalendarReprogramado, PrepararEnPartesBody } from '@megadulces/contracts';
import { ETAPAS, ETAPA_NOMBRE, autorizado as estaAutorizado, avisoDeSaldadas, diasDeAtraso, etapaDelPago, etapaInicial, salioDelBanco, type EtapaPago } from './calendario-pagos-etapa';
import { avisoDeTope, excesoDeTope, MAX_PARTES_POR_PAGO } from '@megadulces/contracts';
import type { CoberturaDelProgramaHttp, CuentaQueFrena, VencidosConMotivo } from '@megadulces/contracts';

type ReprogramReason = 'cuenta_erronea' | 'falla_sistema_banco' | 'pago_devuelto' | 'presupuesto_recortado' | 'otro';

/**
 * `[PGP.11]` La única acción que el veredicto ofrece: la que destraba el paso en el que el día
 * está parado. Es una unión cerrada a propósito — `runVerdict()` tiene que seguir siendo
 * exhaustiva, y agregar un paso sin su acción tiene que romper la compilación, no pasar de largo.
 */
type VerdictActionKind = 'armar' | 'proponer' | 'ordenar' | 'autorizar' | 'pagar' | 'cerrar' | 'rebote' | 'mover' | 'exceso' | 'saldadas' | 'etapa';
/** `[PGP.114]` `etapa`: a qué etapa de la bandeja lleva la acción `etapa`. */
interface VerdictAction { kind: VerdictActionKind; label: string; icon: string; etapa?: EtapaPago }
/** `[PGP.15]` El veredicto: «bien» y «falta» no llevan tono (lo dice la frase); sólo lo que está mal. */
interface Verdict { tone: 'ok' | 'bad' | 'muted'; say: string; why: string | null; action: VerdictAction | null }
/**
 * `[PGP.73]`/`[PGP.91]` El pronto pago que se juega al mover un pago. `monto` incluye lo `capturado`
 * (que viaja con el pago); lo estimado es `monto − capturado`. Cada parte con su propio cierre.
 */
interface ProntoAlMover { monto: number; cierra: string; deja: boolean; capturado: number; cierraEst: string; cierraCap: string }
/** `[PGP.15]` Lo último que esta persona eligió en «Para los N pagos» (sólo una comodidad por navegador). */
const PREF_PREPARAR = 'pgp.preparar.ultimo';

/**
 * `[TBL.1]` Por debajo de esto, el alto de los paneles NO se re-escribe. Ver `fijarAlto()`:
 * tapa la oscilación medida de 16 px y el ancho de una barra de Windows (~15 px).
 */
const ALTO_HISTERESIS_PX = 24;
/** El MISMO formato que antes daba `toLocaleString('es-MX', { currency: 'MXN', maximumFractionDigits: 2 })`, armado una vez. */
const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 });

interface Obligation {
  obligation_source: PaymentObligationSource; obligation_id: string; beneficiary: string; concept: string;
  classification: string; subtype: string | null; area_code: string | null;
  original_due_date: string | null; negotiated_date: string | null;
  original_amount: number; reserved_amount: number; paid_amount: number; available_amount: number;
  is_critical: boolean; critical_reason: string | null; status: string;
  /** `[TP.16.3]` Sucursal (almacén = centro de costo); null en gastos, compromisos y captura manual. */
  branch_code: string | null;
  /** `[TP.16.4]` Id del proveedor (sólo facturas de proveedor): la llave del pago es el id, no el nombre. */
  payee_id: string | null;
  /**
   * `[TP.20.4]` La ventana de pronto pago de esta factura: hasta cuándo conviene pagarla y cuánto
   * se gana si se paga antes. ⚠️ La fecha es **observada, no pactada** — sale de los pagos que de
   * hecho obtuvieron descuento. `sin_medir` significa que no hay observaciones suficientes, que
   * **no es lo mismo** que «este proveedor no da descuento».
   */
  pronto_fecha_limite?: string | null;
  pronto_beneficio?: number | null;
  /**
   * `[PGP.7]` La tasa observada. Era la última columna por la que había que ir a Pronto pago:
   * el beneficio en pesos dice cuánto se gana, pero no si conviene adelantar el dinero — para
   * eso hace falta el %. `null` = sin observaciones suficientes, que **no** es 0 %.
   */
  pronto_tasa?: number | null;
  pronto_estado?: 'capturable' | 'por_vencer' | 'fuera_de_ventana' | 'sin_medir';
  /**
   * `[TP.20.5]` **El ref de la ficha de esta factura.** Lo arma el backend, que es el único que
   * conoce la clave natural del documento de Kepler. Viene `null` en los orígenes que no tienen
   * documento detrás (un gasto presupuestado, un compromiso financiero) y en una obligación
   * capturada a la que nadie le anotó el folio del ERP: ahí no hay ficha que abrir y el nombre
   * **no se pinta como enlace**, que es la única forma honesta de decirlo.
   */
  entity_ref?: string | null;
  /**
   * `[PGP.12]` **La referencia del proveedor** — lo que `/compras/obligaciones` ya muestra en su
   * columna «Referencia» (`0-F-2525`, `30-1402`). Verificada contra las 38 obligaciones que
   * Compras capturó a mano: **38 de 38 exactas**, control placebo **0 de 38**.
   *
   * ⚠️ Es captura LIBRE en el ERP: 92.6 % de los documentos traen algo, y entre ese algo hay
   * `LPA`, `DAMASO`, `S/R`, `jmea`. Por eso la columna se rotula **«Referencia»** y nunca
   * «Factura del proveedor»: en 2,705 documentos no es una factura. `null` = el ERP no trae nada,
   * que se pinta como raya y no como vacío ambiguo.
   */
  doc_ref?: string | null;
  /** `[PGP.12]` El código del acreedor en Kepler (`CNFR001`, `AE002`). Buscable; no se pinta solo. */
  payee_code?: string | null;
}
interface PaymentAccount { id: string; bank_name: string; account_number: string | null; clabe: string | null; alias: string | null; payment_reference: string | null; es_favorita: boolean }
/**
 * `[PGP.46]` Una solicitud de alta de cuenta **esperando aprobación**: lo que alguien capturó al
 * preparar un pago y todavía nadie revisó. ⛔ No es una cuenta del catálogo — el catálogo está
 * aprobado y éste no —, y por eso se pinta distinto y con quién la capturó.
 */
interface SolicitudCuenta {
  id: string; supplier_id: string; status: string;
  proposed_bank_name: string | null; proposed_clabe: string | null;
  requested_by: string | null; requested_at: string | null;
}

/**
 * `[TP.17.2]` La lista de obligaciones viaja con su TOTAL. El endpoint tiene un techo (1,000 por
 * omisión) y sin este dato la pantalla no puede distinguir «hay mil» de «te muestro mil de tres mil»
 * — que es la diferencia entre informar y mentir (ADR-056).
 */
interface ObligationPage { rows: Obligation[]; total: number; limit: number; offset: number }

const CLASSIFICATION_LABEL: Record<string, string> = {
  compromiso_financiero: 'Compromiso financiero', gasto: 'Gasto', proveedor_mercancia: 'Proveedor',
};
// [PGP.14] UN nombre por estado. El mismo hecho se llamaba «Ejecutado» (etiqueta), «Marcado como
// pagado» (tarjeta) y «Marcar pagado» (boton). Es lo que Caja General MARCA, no lo que el banco
// confirma: por eso «Marcado pagado» y no «Pagado».
// [PGP.15] Sin tono por estado: el estado lo dicen la palabra y el icono (estadoTexto/estadoIcono).
const LOT_LABEL: Record<string, string> = {
  draft: 'En armado', scheduled: 'En armado', in_prep: 'En preparación', released: 'Autorizado',
  executing: 'En dispersión', closed: 'Cerrado',
};
const METHOD_LABEL: Record<string, string> = {
  transferencia: 'Transferencia', cheque: 'Cheque', efectivo: 'Efectivo', cargo_automatico: 'Cargo automático',
};
/** `[PGP.234]` Cómo sale una parte de un pago partido; `[PGP.263]` también en efectivo. */
type MetodoDeParte = 'transferencia' | 'cheque' | 'efectivo';
/** Una parte en «Preparar pago»: su importe y de dónde sale; un cheque, su número y su nombre; el efectivo, su caja. */
interface ParteDePago { amount: number | string; origin: string | null; metodo: MetodoDeParte; numero: string; nombre: string; caja?: string }
const REPROGRAM_REASON_OPTS: { label: string; value: ReprogramReason }[] = [
  { label: 'Cuenta bancaria errónea', value: 'cuenta_erronea' },
  { label: 'Falla del sistema del banco', value: 'falla_sistema_banco' },
  { label: 'El pago se devolvió', value: 'pago_devuelto' },
  { label: 'Presupuesto recortado', value: 'presupuesto_recortado' },
  { label: 'Otro', value: 'otro' },
];
/**
 * Misma regla que `isPrepared()` del backend (`payment-calendar.service.ts`), que es quien la hace
 * cumplir al autorizar: método, origen (salvo efectivo) y destino (transferencia).
 */
function isPrepared(a: PaymentCalendarAllocation): boolean {
  if (!a.payment_method) return false;
  if (a.payment_method !== 'efectivo' && !a.bank_account_id) return false;
  if (a.payment_method === 'transferencia' && !(a.destination_account_text ?? '').trim()) return false;
  return true;
}

/**
 * Fase TP.3 — Calendario de Pagos (ADR-064). Consumidor: asigna obligaciones YA autorizadas
 * (Compras/Presupuestos/Finanzas) a un día, dentro de la capacidad que Presupuestos fija.
 * Vive en /finanzas (NO subordinado a Tesorería — Tesorería es una de las responsables).
 *
 * `[TP.16]` (Francisco, 2026-10-16): se ve la SEMANA completa (lunes a domingo) con presupuesto,
 * comprometido y disponible de cada día y sus documentos; cada día abre «Ordenar y pagar»: orden,
 * método, cuenta de ORIGEN y DESTINO (lo que pide el layout del banco). Dos firmas: Tesorería
 * prepara, Gerencia/Dirección autoriza, y dispersa quien corresponda a la cuenta de origen de
 * cada pago: Tesorería lo que sale de banco o factoraje, Caja General lo que sale de la caja
 * (`[PGP.33]`; medido, el 87.3 % del dinero sale de banco).
 */
@Component({
  selector: 'app-finanzas-calendario-pagos',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PagosTabsComponent, CalendarioLiberarCorteDialogComponent, NoEraEstaSalidaDialogComponent, CommonModule, FormsModule, RouterLink, ButtonModule, TableModule, InputTextModule, SelectModule, DialogModule, CheckboxModule, ToastModule, TooltipModule, LoadStateComponent, EntityInspectorComponent, ContextHelpComponent, SidePeekComponent, MetricStripComponent, ComprobantesEnBloqueComponent, SegmentedComponent, PedirAnticipoDialogComponent, SemanaPickerComponent, AvisoProveedorDialogComponent, ContactosCobranzaDialogComponent, SuficienciaCuentasPeekComponent],
  providers: [MessageService, ComprobantesEnBloqueStore],
  template: `
    <!-- [TP.20.3] Las cuatro pantallas de Pagos son un ciclo, no cuatro reportes sueltos. -->
    <app-pagos-tabs />
    <div class="surf-page in cal-page">
      <app-entity-inspector [(ref)]="inspect" />
      <p-toast></p-toast>
      <!-- [PGP.138] Pedir anticipo desde el Calendario: el diálogo compartido con Anticipos (una sola interfaz del flujo). -->
      @if (puedeProgramarAnticipo()) {
        <app-pedir-anticipo-dialog modo="programar" [(visible)]="anticipoVisible" [fechaInicial]="fechaDelDia()" (pedido)="anticipoPedido($event)" />
      }
      <!-- ⛔ [PGP.52] REDISEÑO: una columna y un paso a la vez. Edgar (2026-11-03), tras tres rondas de
           parches: «sigue siendo un asco, necesito un rediseño a una más simple». Medido en su captura:
           ~70 controles y ~60 cifras en la primera pantalla, CINCO preguntas contestadas a la vez (la
           semana, el día, qué agregar, qué conviene pagar, cómo sale cada pago) en dos paneles que se
           peleaban el ancho, y cada pago en hasta 4 líneas. La causa: enseñaba TODO el proceso cuando
           la persona está en UN paso, y una lista de 1,000 facturas que nadie recorre («el 80% es el
           buscador», Edgar).
           Ahora, en este orden: la semana · el veredicto del día con su UN botón · el buscador (la
           lista aparece al buscar o con «Ver todas») · los pagos del día, UN renglón por pago. Lo que
           no decide nada en el renglón (factura, RFC, pronto pago, notas) vive en su desglose. -->
      <h1 class="sr-only">Pagos</h1>

      <!-- ⭐ [PGP.114] REDISEÑO: CADA PAGO AVANZA SOLO. Edgar (2026-11-10): «haremos una a una, así que necesito
           se rediseñe el módulo». Se autoriza el PAGO, no el día ([PGP.113]), así que la pantalla entra por la
           ETAPA: «¿qué pagos esperan algo de mí?». Medido ese día: ningún día se autorizó nunca (un pago sin
           preparar frenaba al día entero) y de 173 «pendientes», 56 ya los había pagado Kepler.
           La tabla, el desglose y los diálogos son los MISMOS en las dos vistas; «Por día» es donde se ARMA. -->
      <div class="pg-modo">
        <app-segmented [options]="MODOS" [value]="modo()" (valueChange)="cambiarModo($event)" ariaLabel="Ver los pagos por etapa o por día" />
        @if (modo() === 'etapa') { <app-context-help topic="calendario-de-pagos" /> }
        <!-- [PGP.142] D14 (Francisco, 2026-11-17): el anticipo VIVE en el Calendario. Se pide aquí con sus papeles
             (OC de Kepler, cotización, cuenta) para el día que se está viendo, y aparece en la franja de ese día.
             Lo ven Compras y quien programa pagos: la misma lista de permisos que exige el servidor.
             [PGP.142] Quien autoriza (Dirección) no lo ve aquí: tiene «Programar anticipo» de [PGP.138] (ADR-120),
             en este mismo lugar. Cada quien, UNA entrada al anticipo en el Calendario, no dos. -->
        @if (puedePedirAnticipo() && !puedeProgramarAnticipo()) {
          <button pButton type="button" class="pg-pedir-ant p-button-sm p-button-outlined p-button-secondary" (click)="pedirAnt.abrir(diaParaAnticipo())">
            <span class="pi pi-wallet" aria-hidden="true"></span>&nbsp;Pedir anticipo
          </button>
        }
        <!-- [PGP.138] Programar un anticipo en el día que se ve: sólo Dirección (Edgar, 2026-11-17), nunca en un día que
             ya pasó ni en uno ya soltado (las condiciones que tenía dentro de «Agregar facturas»).
             [PGP.155.2] A un clic y donde Compras tiene «Pedir anticipo»: cada rol lo encuentra en el mismo lugar.
             En la barra del día partía el renglón a 1440 px (+12 px, «Comprobantes PDF» abajo): medido. -->
        @if (modo() === 'dia' && selectedDay() && puedeAgregar() && puedeProgramarAnticipo() && !diaPasado()) {
          <button pButton type="button" class="pg-pedir-ant pg-prog-ant p-button-sm p-button-outlined p-button-secondary" aria-haspopup="dialog" (click)="anticipoVisible.set(true)">
            <span class="pi pi-wallet" aria-hidden="true"></span>&nbsp;Programar anticipo
          </button>
        }
      </div>
      <app-pedir-anticipo-dialog #pedirAnt (pedido)="alPedirAnticipo($event)" />
      <!-- [PGP.194] El aviso de pago al proveedor (su desglose y la transferencia), desde el renglón de un pago pagado. -->
      <app-aviso-proveedor-dialog #avisoProv />
      <!-- [PGP.261] A quién de cobranza se le avisa: los proveedores del día, en una sola captura. -->
      <app-contactos-cobranza-dialog #contactosCob />
      <!-- [PGP.218] El desglose de «qué cuenta se queda corta»: se abre desde su línea en la barra de la semana. -->
      <app-suficiencia-cuentas-peek [open]="panelCuentas()" (openChange)="panelCuentas.set($event)" [suficiencia]="suficiencia()" [error]="suficienciaError()" (reintentar)="reintentarSuficiencia()" />

      @if (modo() === 'etapa') {
        <section class="pg-bandeja" aria-labelledby="pg-bandeja-h">
          <h2 class="sr-only" id="pg-bandeja-h">Pagos por etapa</h2>
          <app-load-state [loading]="cargandoBandeja() && !bandeja()" [error]="bandejaError()" [skeletonRows]="5" (retry)="loadBandeja()">
            <app-segmented class="pg-etapas" [options]="opcionesEtapa()" [value]="etapaSel()" (valueChange)="elegirEtapa($event)" ariaLabel="Etapa de los pagos" />
            <div class="pg-vd pg-vd-etapa">
              <div class="pg-vd-main" role="status" aria-live="polite">
                <div class="pg-vd-txt">
                  <p class="pg-vd-say">{{ fraseEtapa().say }}</p>
                  @if (fraseEtapa().why) { <p class="pg-vd-why">{{ fraseEtapa().why }}</p> }
                </div>
                <!-- [PGP.114] Los de días que ya pasaron, juntos: un diálogo, no uno por renglón (en la pantalla viva eran 58 «Mover» seguidos). -->
                @if (atrasadosDeEtapa().length > 1) {
                  <button pButton type="button" class="pg-vd-cta p-button-sm p-button-outlined p-button-secondary" [disabled]="saving()" (click)="moverAtrasados()">
                    <span class="pi pi-calendar" aria-hidden="true"></span>&nbsp;Mover los {{ atrasadosDeEtapa().length }} de días pasados
                  </button>
                }
                <!-- [PGP.146] Auditoría 2026-11-18 (Q.4): lo que dice «salió del banco» o «falta la descarga» se resuelve en
                     Bancos › Estados de cuenta; UN acceso por vista, no uno por renglón. -->
                @if (pideEstadosDeCuenta()) {
                  <a pButton class="pg-vd-cta p-button-sm p-button-text p-button-secondary" routerLink="/finanzas/bancos" [queryParams]="{ view: 'estados' }">
                    <span class="pi pi-building-columns" aria-hidden="true"></span>&nbsp;Estados de cuenta
                  </a>
                }
              </div>
            </div>
            <ng-container *ngTemplateOutlet="bloquePagos; context: { $implicit: null }" />
          </app-load-state>
        </section>
      }

      @if (modo() === 'dia') {
      <!-- ── LA SEMANA ─────────────────────────────────────────────────── -->
      <nav class="pg-top" aria-label="Días por pagar">
        <div class="pg-week">
          <span class="pg-week-nav">
            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary pg-ico" (click)="shiftWeek(-1)" aria-label="Semana anterior"><span class="pi pi-angle-left" aria-hidden="true"></span></button>
            <!-- [PGP.176] La semana se toca y abre dos meses (el brinco largo en 3 clics), y su etiqueta sale de la fecha
                 elegida, no de la respuesta: con diez clics seguidos ya no se queda en la semana de origen. -->
            <app-semana-picker [fecha]="selectedDate()" (elegir)="saltarA($event)" />
            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary pg-ico" (click)="shiftWeek(1)" aria-label="Semana siguiente"><span class="pi pi-angle-right" aria-hidden="true"></span></button>
            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary pg-hoy" [disabled]="selectedDate() === todayIso" (click)="goToday()">Hoy</button>
            <app-context-help topic="calendario-de-pagos" />
          </span>
          <!-- [PGP.14] Sin semana cargada no hay resumen: un cero dibujado donde no hubo medición (ADR-056).
               [PGP.52] Sólo lo libre: «sin preparar» y «sin tope» ya los dice cada día de la tira. -->
          <!-- [PGP.62] Sin «$X libres de $Y esta semana»: es la suma de lo libre que ya dice cada día de la tira. -->

          <!-- [PGP.48] Los pagos que se quedaron en un día que ya pasó apartan el saldo de sus facturas. -->
          @if (atrasadosError()) {
            <span class="pg-atr is-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>No se pudo revisar si quedaron pagos en días pasados.</span>
          } @else if (atrasados().length) {
            <button type="button" class="pg-atr" (click)="irAlDia(atrasados()[0].date)">
              <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
              <span><b>{{ pagos(atrasadosPagos()) }}</b> por <b class="comm-num">{{ moneyShort(atrasadosMonto()) }}</b> siguen en {{ atrasados().length === 1 ? 'un día que ya pasó' : dias(atrasados().length) + ' que ya pasaron' }} ({{ atrasadosRango() }})@if (atrasadosSalidos()) { · {{ atrasadosSalidos() === 1 ? 'otro ya salió' : 'otros ' + atrasadosSalidos() + ' ya salieron' }} del banco }@if (porQueSiguen(); as p) { · {{ p }} }</span>
              <i class="pi pi-angle-right" aria-hidden="true"></i>
            </button>
          }
          <!-- [PGP.233] La acción que destraba la lista de vencidos no está en esta pantalla: es subir la descarga de una
               cuenta. Se nombra sólo cuando de verdad frena pagos, y lleva a Bancos, que es donde se arregla. -->
          @if (cuentaQueFrena(); as c) {
            <a class="pg-atr" routerLink="/finanzas/bancos">
              <i class="pi pi-clock" aria-hidden="true"></i>
              <span>{{ textoCuentaQueFrena(c) }}</span>
              <i class="pi pi-angle-right" aria-hidden="true"></i>
            </a>
          }
          <!-- [PGP.232] El gancho a la cobertura del programa, que vive entera en /finanzas/salidas-banco. Sólo si hay un
               pago grande fuera: lo chico se cuenta allá, no interrumpe acá. -->
          @if (grandesFuera(); as c) {
            <a class="pg-atr" routerLink="/finanzas/salidas-banco">
              <i class="pi pi-arrow-right-arrow-left" aria-hidden="true"></i>
              <span>{{ textoGrandesFuera(c) }}</span>
              <i class="pi pi-angle-right" aria-hidden="true"></i>
            </a>
          }
          <!-- [PGP.218] DCR9 (Francisco, 2026-11-25): «que el cargo se contemple antes de hacer el programa». UNA línea, con el
               patrón de la de arriba y sólo si alguna cuenta se queda corta para lo preparado y los cargos que el banco cobra
               solo en 7 días; abre el desglose. Lo que no se pudo saber se dice: un silencio se leería como «alcanza». -->
          @if (lineaCuentas(); as lc) {
            <!-- También con error: abre el desglose, que dice qué falló y trae «Reintentar» (app-load-state). -->
            <button type="button" class="pg-atr" [class.is-nm]="lc.tipo === 'quieta'" aria-haspopup="dialog" (click)="panelCuentas.set(true)">
              <i class="pi" [class.pi-building-columns]="!suficienciaError()" [class.pi-exclamation-triangle]="suficienciaError()" aria-hidden="true"></i>
              <span>{{ lc.texto }}</span>
              <i class="pi pi-angle-right" aria-hidden="true"></i>
            </button>
          }
        </div>
        <app-load-state class="pg-days-ls" [loading]="loadingWeek() && !week()" [error]="weekError()" [skeletonRows]="1" (retry)="loadWeek()">
          <!-- inert y no sólo pointer-events: con Tab + Enter se elegía un día de la semana vieja mientras llegaba la nueva. -->
          <div class="pg-days" [class.is-en-camino]="semanaEnCamino()" [attr.aria-busy]="semanaEnCamino() || null" [attr.inert]="semanaEnCamino() ? '' : null">
            @for (d of week()?.days ?? []; track d.date) {
              <button type="button" class="pg-day"
                      [class.is-sel]="d.date === selectedDate()" [class.is-nocap]="!d.summary.capacity_defined"
                      [class.is-vacio]="!d.summary.capacity_defined && !d.allocations.length"
                      [attr.aria-current]="d.date === selectedDate() ? 'true' : null"
                      [attr.aria-label]="dayAria(d)" (click)="openDay(d.date)">
                <span class="pg-day-t">
                  <span class="pg-day-n">{{ dayShort(d.date) }}@if (d.date === todayIso) { <span class="pg-t"> · hoy</span> }</span>
                  <span class="pg-day-amt" [class.cal-neg]="(d.summary.remaining_amount ?? 0) < 0">
                    @if (!d.summary.capacity_defined) { @if (d.allocations.length) { <span class="pg-day-l">sin tope fijado</span> } }
                    @else if ((d.summary.remaining_amount ?? 0) < 0) { <span class="pg-day-l">excede </span><span class="comm-num">{{ moneyShort(-(d.summary.remaining_amount ?? 0)) }}</span> }
                    @else { <span class="comm-num">{{ moneyShort(d.summary.remaining_amount) }}</span><span class="pg-day-l"> libre</span> }
                  </span>
                </span>
                <span class="pg-day-b">
                  @if (d.allocations.length) {
                    {{ pagos(d.allocations.length) }}
                    <!-- [PGP.19] Un resumen por día: ámbar = falta algo, rojo = algo está mal, siempre con su palabra. -->
                    <!-- [PGP.115] Por la etapa de cada pago, la misma de la bandeja: lo que Kepler ya pagó no «falta». -->
                    @if (dayFailed(d) > 0) { · <b class="cal-bad-txt">{{ dayFailed(d) === 1 ? '1 rebotó' : dayFailed(d) + ' rebotaron' }}</b> }
                    @else if (dayUnprepared(d) > 0) { · <b class="cal-warn-txt">faltan {{ dayUnprepared(d) }}</b> }
                    @else if (dayEtapa(d, 'autorizar') > 0) { · {{ dayEtapa(d, 'autorizar') }} por autorizar }
                    @else if (dayEtapa(d, 'pagar') > 0) { · {{ dayEtapa(d, 'pagar') }} por pagar }
                    @else if (dayEtapa(d, 'pagado') === d.allocations.length) { · pagados }
                    @else if (d.summary.lot_status === 'closed') { · cerrado }
                    @else if (d.summary.lot_status === 'released' || d.summary.lot_status === 'executing') { · autorizado }
                    @else { · listos }
                  } @else if (d.summary.capacity_defined) { sin pagos } @else { <!-- [PGP.74] En el día vacío va aquí: al lado del nombre no cabía en 8rem («fijad» cortado, la tira se desplazaba). -->sin tope fijado }
                </span>
              </button>
            }
          </div>
        </app-load-state>
      </nav>

      <main class="pg-lot" #payPanel>
        @if (selectedDay(); as day) {

          <!-- ── EL VEREDICTO: qué pasa, el UN botón que lo resuelve, y en qué paso va el día ── -->
          <div class="pg-vd" [class.is-bad]="verdict().tone === 'bad'">
            <h2 class="sr-only">{{ dayLong(day.date) }}@if (day.date === todayIso) { · hoy }</h2>
            <div class="pg-vd-main" role="status" aria-live="polite">
              <div class="pg-vd-txt">
                <p class="pg-vd-say">@if (verdict().tone === 'bad') { <i class="pi pi-times-circle pg-vd-ico" aria-hidden="true"></i> }{{ verdict().say }}</p>
                @if (verdict().why) { <p class="pg-vd-why">{{ verdict().why }}</p> }
              </div>
              @if (verdict().action; as act) {
                <!-- [PGP.77] Chico, y en lo que está mal sin relleno: el aviso ya dice qué pasa; el botón no tiene que gritarlo otra vez. -->
                <button pButton type="button" class="pg-vd-cta p-button-sm" [class.p-button-outlined]="verdict().tone === 'bad'" [class.p-button-secondary]="verdict().tone === 'bad'"
                        [disabled]="saving()" [loading]="saving()" (click)="runVerdict(act.kind)">
                  <span class="pi" [ngClass]="act.icon" aria-hidden="true"></span>&nbsp;{{ act.label }}
                </button>
              }
            </div>
            <!-- [PGP.63] Con pagos, el tope y el paso viajan al encabezado de «Pagos del día» (su contexto, y
                 ese renglón estaba casi vacío): el veredicto queda en dos renglones. Al ARMAR se quedan aquí,
                 porque ahí el tope decide qué cabe. -->
            @if (!pagosPrimero()) { <ng-container *ngTemplateOutlet="topeYPaso; context: { $implicit: day }" /> }
            @if (isReleased()) {
              <!-- [PGP.125] Lo que dice el servidor, no una frase fija: «apagada» dejó de ser cierto el 2026-11-14. -->
              @if (notaEscrituraKepler(); as nk) {
                <p class="pg-note"><i class="pi pi-info-circle" aria-hidden="true"></i><span><b>{{ nk.titulo }}</b> {{ nk.detalle }}</span></p>
              }
            }
          </div>

          <!-- ⛔ [PGP.60] Con el día ya armado, LOS PAGOS DEL DÍA van aquí, pegados al veredicto que los
               nombra: medido el 2026-11-04, 104 de 109 pagos armados esperaban PREPARAR y, en una captura
               de 1,250 px, el primero aparecía cortado en el borde de abajo, debajo de 8 grupos de pronto
               pago y del buscador. El pronto pago sigue siendo lo primero que se AGREGA (PGP.53). -->
          <!-- ⭐ [PGP.66] Opción B de Edgar (2026-11-04: «todo está muy compactado y junto… ¿cómo se vería con
               ventanas o paneles laterales?»): la pantalla es SÓLO el día. El pronto pago y agregar facturas son
               botones en la barra de los pagos que abren su panel lateral (su regla del 29-oct: lo secundario =
               botón + ventana; el 95-100 % de la pantalla es la tarea). -->
          <ng-container *ngTemplateOutlet="bloquePagos; context: { $implicit: day }" />

          <!-- ── [PGP.53] PRONTO PAGO: lo primero que se paga, con su porqué, por el día en que cierra ──
               Era una línea plegada bajo el buscador («Conviene pagar: 37 acreedores…»). Edgar: es la
               prioridad, se recomienda firme y se dice por qué. Grupo = día en que cierra el descuento;
               renglón = a quién, cuánto, cuánto gana y qué %; el porqué, en su desglose.
               [PGP.66] Vive en su panel lateral; sólo se pinta abierto. -->
          <app-side-peek [open]="panelPronto()" (openChange)="panelPronto.set($event)" [width]="760" title="Pronto pago"
                         [subtitle]="'Si se paga a tiempo, en los próximos 7 días se ganan ' + money(quePagarGana())">
          @if (panelPronto() && verDeuda() && (quePagar().length || quePagarError())) {
            <!-- [PGP.70] Sin el título «Paga primero el pronto pago»: repetía el del panel. El panel ya se llama
                 «Pronto pago» y su subtítulo dice cuánto se gana en los 7 días que siguen a HOY (PGP.41). -->
            <section class="pg-pp" aria-label="Pronto pago">
              @if (quePagarError()) {
                <p class="pg-add-nm">No se pudo calcular el pronto pago. No es que no haya descuentos por ganar.</p>
              } @else {
                <!-- [PGP.62] En UNA línea. El origen del % («lo que pasó, no un acuerdo») ya lo dice el porqué de cada acreedor al abrirlo. -->
                <p class="pg-pp-why">
                  @if (prontoUrgente().acreedores) {
                    {{ acreedores(prontoUrgente().acreedores) }} cierran hoy o mañana: se pierden <b class="comm-num">{{ money(prontoUrgente().gana) }}</b> si no se pagan.
                  } @else {
                    El siguiente descuento cierra el {{ dayShort(prontoGrupos()[0].cierra) }}.
                  }
                  @if (prontoNoCabe()) { Si no cabe todo, primero el de mayor %. }
                </p>
                @for (g of prontoVisibles(); track g.cierra) {
                  <div class="pg-pp-gr">
                    <button type="button" class="pg-pp-gh" [class.is-urge]="g.dias <= 1" [attr.aria-expanded]="prontoAbierto(g)" (click)="togglePronto(g)">
                      <i class="pi" [class.pi-angle-down]="prontoAbierto(g)" [class.pi-angle-right]="!prontoAbierto(g)" aria-hidden="true"></i>
                      <!-- [PGP.65] Cerrado dice lo que hace («ver los 7 acreedores»): Edgar no encontró a los acreedores
                           cuando el grupo nació cerrado (PGP.64); la flecha sola no avisaba que el renglón se abre. -->
                      <span class="pg-pp-n">{{ prontoCierraDice(g.dias, g.cierra) }} <span class="pg-pp-d">·
                        @if (prontoAbierto(g)) { {{ acreedores(g.filas.length) }} }
                        @else { <span class="pg-pp-ver">ver {{ g.filas.length === 1 ? 'el acreedor' : 'los ' + g.filas.length + ' acreedores' }}</span> }</span></span>
                      <span class="comm-num pg-pp-i">{{ money(g.importe) }}</span>
                      <span class="comm-num pg-pp-g">+{{ money(g.gana) }}</span>
                      <span class="pg-pp-p"></span>
                      <span class="pg-pp-a"></span>
                    </button>
                    @if (prontoAbierto(g)) {
                      <ul class="pg-pp-l">
                        @for (r of g.filas; track r.proveedor_code) {
                          <li>
                            <div class="pg-pp-r">
                              <button type="button" class="pg-pp-go" [attr.aria-expanded]="prontoPorQue() === r.proveedor_code"
                                      (click)="prontoPorQue.set(prontoPorQue() === r.proveedor_code ? null : r.proveedor_code)"
                                      [attr.aria-label]="'Por qué conviene pagarle a ' + r.proveedor_nombre">
                                <span class="pg-pp-n">{{ r.proveedor_nombre }}</span>
                                <span class="comm-num pg-pp-i">{{ money(r.importe) }}</span>
                                <span class="comm-num pg-pp-g">+{{ money(r.gana) }}</span>
                                <span class="comm-num pg-pp-p">{{ pct(r.tasa) }}</span>
                              </button>
                              <button pButton type="button" class="p-button-sm p-button-text p-button-secondary pg-pp-a" (click)="tomarSugerido(r)"
                                      [attr.aria-label]="'Ver las facturas de ' + r.proveedor_nombre + ' para agregarlas al ' + dayShort(day.date)">Agregar</button>
                            </div>
                            @if (prontoPorQue() === r.proveedor_code) {
                              <div class="pg-pp-x">
                                <p>Si le pagas a más tardar el <b>{{ dayLong(r.cierra) }}</b>, ganas <b class="comm-num">{{ money(r.gana) }}</b>: el {{ pct(r.tasa) }} de sus {{ facturas(r.facturas) }}.@if (day.date > r.cierra) { <b>Pagado el {{ dayShort(day.date) }} ya no gana: cierra antes.</b> }</p>
                                @if (r.pagos_con_descuento) {
                                  <p>Lo sabemos porque en el último año le pagamos {{ r.pagos_con_descuento }} veces con ese descuento, normalmente a {{ dias(r.dias_tipicos ?? 0) }} de la factura.</p>
                                }
                                @if (r.vence_la_mas_vieja && r.vence_la_mas_vieja < todayIso) {
                                  <p>Además ya está vencida: su factura más vieja venció el {{ shortDate(r.vence_la_mas_vieja) }}.</p>
                                }
                                <p>@if (r.se_puede_preparar_hoy) { Tiene cuenta para transferir. } @else { No tiene cuenta para transferir: la CLABE se captura al prepararlo. }</p>
                              </div>
                            }
                          </li>
                        }
                      </ul>
                    }
                  </div>
                }
                <!-- [PGP.61] Los demás días, en UNA línea que dice qué hay adentro (plegar no es esconder). -->
                @if (prontoResto().dias) {
                  <button type="button" class="pg-pp-mas" [attr.aria-expanded]="prontoVerTodos()" (click)="prontoVerTodos.set(!prontoVerTodos())">
                    <i class="pi" [class.pi-angle-down]="prontoVerTodos()" [class.pi-angle-right]="!prontoVerTodos()" aria-hidden="true"></i>
                    @if (prontoVerTodos()) { Ver sólo los 3 días que cierran primero }
                    @else { {{ prontoResto().dias === 1 ? '1 día más' : prontoResto().dias + ' días más' }} · {{ acreedores(prontoResto().acreedores) }} · <span class="comm-num">{{ money(prontoResto().importe) }}</span> · ganas <span class="comm-num">{{ money(prontoResto().gana) }}</span> }
                  </button>
                }
              }
            </section>
          }
          </app-side-peek>

          <!-- ── AGREGAR: el buscador; la lista, sólo cuando se pide ──
               [PGP.66] En su panel lateral (botón «Agregar facturas» o la tecla /); sólo se pinta abierto. -->
          <app-side-peek [open]="panelAgregar()" (openChange)="panelAgregar.set($event)" [width]="720"
                         [title]="'Agregar facturas al ' + dayShort(day.date)"
                         [subtitle]="diaPasado() ? 'Día pasado: agrega sólo lo que ya se pagó ese día' : ''">
          @if (panelAgregar() && puedeAgregar()) {
            <section class="pg-add" aria-label="Agregar facturas">
              <div class="pg-add-bar">
                <span class="pg-buscar">
                  <span class="pi pi-search" aria-hidden="true"></span>
                  <input id="pg-buscar" pInputText type="search" autocomplete="off" class="pg-buscar-in"
                         [ngModel]="busqueda()" (ngModelChange)="alEscribir($event)" (keydown.enter)="buscarYa()" (keydown.escape)="limpiarBusqueda($event)"
                         placeholder="Proveedor, folio o monto — ej. delicias 396 248"
                         aria-label="Buscar facturas por proveedor, folio, monto o referencia. Varias palabras, en cualquier orden." aria-describedby="pg-buscar-dice" />
                  <kbd class="pg-kbd" aria-hidden="true">/</kbd>
                </span>
                <span id="pg-buscar-dice" class="pg-add-n" aria-live="polite">
                  @if (buscando()) { Buscando… }
                  @else if (obligationsError()) { No se pudo leer la deuda }
                  @else if (busquedaAplicada()) { @if (obligationsTruncated()) { {{ obligations().length | number }} de {{ obligationsTotal() | number }} facturas } @else { {{ facturas(obligacionesProgramables().length) }} } con «{{ busquedaAplicada() }}» }
                </span>
              </div>
              @if (avisoAlta(); as av) {
                <p class="pg-alta" role="status"><i class="pi pi-check" aria-hidden="true"></i>{{ av }}</p>
              }
              @if (anticiposError()) {
                <!-- [PGP.139] Sin esta lectura no aparece el aviso de anticipo: se dice, no se calla. -->
                <p class="pg-qp-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No se pudieron leer los anticipos sin aplicar: el aviso de anticipo de cada proveedor no aparece. No es que no haya.
                  <button type="button" class="pg-link" (click)="loadAnticipos()">Reintentar</button></p>
              }
              @if (creditosError()) {
                <p class="pg-qp-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No se pudo leer el crédito a favor de los acreedores: los avisos de «a favor sin aplicar» no aparecen. No es que no haya.</p>
              }

              @if (!listaAbierta()) {
                <!-- [PGP.52] Sin búsqueda, en lugar de 1,000 renglones: tres caminos, cada uno con su cuenta. -->
                <p class="pg-add-links">
                  @if (obligationsError()) {
                    <span class="pg-add-nm">No se pudo leer la deuda. <button type="button" class="pg-link" (click)="loadObligations()">Reintentar</button></span>
                  } @else {
                    <button type="button" class="pg-link" (click)="verLista.set(true)"><i class="pi pi-list" aria-hidden="true"></i>Ver todas las facturas por pagar (<span class="comm-num">{{ obligationsTotal() | number }}</span>)</button>
                  }
                  @if (obligacionesEnRevision().length) {
                    <button type="button" class="pg-link" (click)="verLista.set(true); verRevision.set(true)"><i class="pi pi-lock" aria-hidden="true"></i>{{ obligacionesEnRevision().length }} por confirmar</button>
                  }
                  <!-- [PGP.155.2] «Programar un anticipo» ya no vive aquí: un anticipo no es una factura, y escondido
                       en «Agregar facturas» costaba 3 clics y un enlace de 13 px (recorrido visual). Está junto a
                       «Por etapa / Por día», donde Compras tiene «Pedir anticipo»: sigue siendo UNA entrada ([PGP.142]). -->
                </p>
              } @else {
                <!-- ── LA LISTA: con búsqueda o con «Ver todas». Tiene su propio alto y su propio scroll. ── -->
                <div class="pg-lista" id="pg-add-b">
                  <div class="pg-drawer-h">
                    <p-select appendTo="body" [options]="classificationOpts" [(ngModel)]="classificationFilter" (onChange)="loadObligations()" optionLabel="label" optionValue="value" placeholder="Todos los tipos" [showClear]="true" size="small" class="cal-sel" ariaLabel="Tipo de obligación" />
                    <p-select appendTo="body" [options]="ordenOpts" [(ngModel)]="ordenSel" (onChange)="onOrden()" optionLabel="label" optionValue="value" size="small" class="cal-sel" ariaLabel="Orden de la lista" />
                    <label class="cal-check"><p-checkbox [(ngModel)]="onlyCritical" [binary]="true" (onChange)="loadObligations()" />Críticos</label>
                    @if (!busquedaAplicada()) {
                      <span class="pg-add-n">@if (obligationsTruncated()) { {{ obligations().length | number }} de {{ obligationsTotal() | number }}, {{ ordenDice() }} } @else { {{ obligationsTotal() | number }} por pagar }</span>
                    }
                    <span class="pg-lista-acts">
                      <a pButton class="p-button-sm p-button-text p-button-secondary" routerLink="/compras/obligaciones" [queryParams]="{ tab: 'entregas' }">
                        <span class="p-button-icon p-button-icon-left pi pi-inbox" aria-hidden="true"></span><span class="p-button-label">Entregas de Compras</span>
                      </a>
                      <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="cerrarLista()"><span class="pi pi-times" aria-hidden="true"></span>&nbsp;Cerrar la lista</button>
                    </span>
                  </div>
                  <!-- [PGP.15] Con una búsqueda, cada proveedor y sucursal es UN pago: se agrega entero de un clic. -->
                  @if (gruposBusqueda().length) {
                    <div class="pg-grupos" role="group" aria-label="Proveedores encontrados">
                      @for (g of gruposBusqueda().slice(0, 5); track g.key) {
                        <div class="pg-grupo">
                          <span class="pg-dr-main">
                            <span class="cal-benef">{{ g.beneficiary }}</span>
                            <span class="pg-sub"><span class="cal-suc">{{ branchLabel(g.branch) }}</span> {{ facturas(g.count) }} · van en un solo pago
                              @if (excedeTope(g.total); as exceso) { · <b class="cal-bad-txt">no cabe: excede lo libre del día por {{ money(exceso) }}</b> }</span>
                          </span>
                          <span class="pg-dr-amt comm-num">{{ money(g.total) }}</span>
                          <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [disabled]="saving() || grupoAgregado(g)"
                                  [attr.aria-label]="'Agregar al ' + dayLong(selectedDate()) + ' las ' + g.count + ' facturas de ' + g.beneficiary + ' ' + branchLabel(g.branch)" (click)="agregarGrupo(g)">
                            @if (grupoAgregado(g)) { <span class="pi pi-check" aria-hidden="true"></span>&nbsp;En el día } @else { {{ g.count === 1 ? 'Agregar la factura' : 'Agregar las ' + g.count }} }
                          </button>
                        </div>
                      }
                      @if (gruposBusqueda().length > 5) {
                        <p class="pg-drawer-n">Y {{ gruposBusqueda().length - 5 }} proveedores más: afina la búsqueda, o agrega sus facturas abajo una por una.</p>
                      }
                    </div>
                  }
                  @if (evidenciaPendientes() > 0) {
                    @if (evidenciaFallo()) {
                      <p class="pg-ev-est is-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>No se pudo buscar el archivo de {{ evidenciaPendientes() | number }} {{ evidenciaPendientes() === 1 ? 'renglón' : 'renglones' }}: ahí no se sabe si hay factura.
                        <button type="button" class="pg-ev-retry" (click)="reintentarEvidencias()">Reintentar</button></p>
                    } @else {
                      <p class="pg-ev-est">Buscando el archivo de {{ evidenciaPendientes() | number }} {{ evidenciaPendientes() === 1 ? 'renglón' : 'renglones' }}…</p>
                    }
                  }
                  <div class="pg-dr-hd" aria-hidden="true"><span>Proveedor y documento</span><span>Vencimiento</span><span class="r">Importe</span><span></span></div>
                  <div class="pg-drawer-b">
                    <app-load-state [loading]="loadingObligations()" [error]="obligationsError()" errorTitle="No se pudo leer la deuda" (retry)="loadObligations()" [skeletonRows]="4">
                      <!-- ⛔ [PGP.15] Textos precalculados (filasDeuda) y pintado por tandas (deudaVisible): abrir
                           la lista congelaba la pantalla 15.9 s con 954 renglones. -->
                      @for (f of filasDeuda().slice(0, deudaVisible()); track f.o.obligation_id) {
                        <div class="pg-dr-row">
                          <span class="pg-dr-main">
                            <span class="cal-benef">{{ f.o.beneficiary }}@if (f.o.is_critical) { <span class="pg-crit"><i class="pi pi-flag" aria-hidden="true"></i>crítico</span> }</span>
                            <span class="pg-sub"><span class="cal-suc">{{ f.sucursal }}</span>
                              @if (f.o.entity_ref) {
                                <button type="button" class="cal-reflink" (click)="inspect.set(f.o.entity_ref!)" [attr.aria-label]="f.tituloFicha">{{ f.o.concept }}</button>
                              } @else { {{ f.o.concept }} }
                              @if (f.o.doc_ref) { <span class="cal-ref">{{ f.o.doc_ref }}</span> }
                              @if (evidenciaDe(f.o); as e) {
                                <!-- [PGP.21] La factura, para no ir a buscarla. [PGP.52] Sin el «RFC deducido»: es la
                                     procedencia de cómo se encontró, y la ficha y el PDF la dicen; el renglón no. -->
                                @if (e.evidencia === 'pdf') {
                                  <button type="button" class="pg-ev pg-ev-pdf" [attr.aria-label]="'Ver la factura de ' + f.o.beneficiary + ' ' + f.o.concept" (click)="abrirFactura(e)">
                                    <i class="pi pi-file-pdf" aria-hidden="true"></i>Ver la factura
                                  </button>
                                } @else if (e.evidencia === 'uuid') {
                                  <span class="pg-ev pg-ev-uuid"><i class="pi pi-id-card" aria-hidden="true"></i>sin archivo; hay UUID</span>
                                } @else {
                                  <span class="pg-ev pg-ev-no"><i class="pi pi-info-circle" aria-hidden="true"></i>sin factura: {{ e.motivo }}</span>
                                }
                                @if (rfcDeducido(e) && e.rfc_discrepa) {
                                  <span class="pg-ev pg-ev-dis"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>RFC en disputa: Kepler dice {{ e.rfc_discrepa }}, sus comprobantes {{ rfcDeducido(e) }}</span>
                                }
                              }
                            </span>
                            @if (f.pronto || f.credito || f.anticipo || f.adelanto || f.suelta || f.enCaja) {
                              <span class="pg-sub pg-sub-2">
                                <!-- [PGP.266] Caja General pagó una parte: el importe de la derecha ya es sólo lo que falta. -->
                                @if (f.enCaja; as c) { <span class="pg-pronto-no"><i class="pi pi-wallet" aria-hidden="true"></i>{{ c }}</span> }
                                <!-- [PGP.113] Por qué se puede programar aunque sea de antes del corte. -->
                                @if (f.suelta; as s) { <span class="pg-pronto-no"><i class="pi pi-lock-open" aria-hidden="true"></i>{{ s }}</span> }
                                <!-- [PGP.257] El motivo de quien la desbloqueó, a un clic y completo (con 500 letras el renglón medía media pantalla). -->
                                @if (f.motivoDesbloqueo; as m) { <details class="pg-lib-motivo"><summary>Motivo</summary>{{ m }}</details> }
                                @if (f.pronto; as p) { <span class="cal-pp" [class.cal-pp-urge]="p.urge"><i class="pi" [class.pi-bolt]="p.urge" [class.pi-tag]="!p.urge" aria-hidden="true"></i>{{ p.texto }}</span> }
                                <!-- [PGP.14][PGP.17] El crédito a favor que nadie aplicó: abre su desglose. -->
                                @if (f.credito; as c) {
                                  <button type="button" class="pg-favor pg-favor-btn" [attr.aria-label]="'Ver los descuentos de ' + f.o.beneficiary" (click)="abrirCreditos(f.o.payee_code, f.o.beneficiary)">
                                    <i class="pi pi-replay" aria-hidden="true"></i>{{ c }}<i class="pi pi-angle-right" aria-hidden="true"></i>
                                  </button>
                                }
                                <!-- [PGP.139] El anticipo de ESTA sucursal (el crédito de arriba suma todas): se aplica en el pago. -->
                                @if (f.anticipo; as an) { <span class="pg-pronto-no"><i class="pi pi-wallet" aria-hidden="true"></i>{{ an }}</span> }
                                <!-- [PGP.16] Lo que cuesta pagarla antes de su vencimiento. -->
                                @if (f.adelanto; as a) { <span class="pg-pronto-no"><i class="pi pi-clock" aria-hidden="true"></i>{{ a }}</span> }
                              </span>
                            }
                          </span>
                          <span class="pg-dr-due">{{ f.vence }}</span>
                          <span class="pg-dr-amt comm-num">{{ f.importe }}</span>
                          <span class="pg-dr-acts">
                            <button type="button" class="pg-icobtn" [disabled]="saving() || agregando().has(f.o.obligation_id)" [attr.aria-label]="f.ariaAgregar" (click)="quickAdd(f.o)"><span class="pi" [class.pi-plus]="!agregando().has(f.o.obligation_id)" [class.pi-check]="agregando().has(f.o.obligation_id)" aria-hidden="true"></span></button>
                            <button type="button" class="pg-icobtn" [disabled]="saving()" [attr.aria-label]="f.ariaOtro" (click)="quickAddDialog(f.o)"><span class="pi pi-sliders-h" aria-hidden="true"></span></button>
                          </span>
                        </div>
                      } @empty {
                        <p class="cal-empty">Sin facturas con estos filtros. Las de proveedor llegan aquí cuando Finanzas acepta una entrega en <a routerLink="/compras/obligaciones" [queryParams]="{ tab: 'entregas' }">Entregas de Compras</a>.</p>
                      }
                      @if (deudaVisible() < filasDeuda().length) {
                        <p class="pg-drawer-n">Mostrando {{ deudaVisible() | number }} de {{ filasDeuda().length | number }}…</p>
                      }
                    </app-load-state>
                  </div>
                  <!-- [PGP.13] ⛔ Lo que NO se puede programar: de sucursal, antes del 1-oct. Plegado con su cuenta y total. -->
                  @if (obligacionesEnRevision().length) {
                    <button type="button" class="pg-rev-h" [attr.aria-expanded]="verRevision()" (click)="verRevision.set(!verRevision())">
                      <span class="pi pi-lock" aria-hidden="true"></span>
                      <span class="pg-rev-t"><b>{{ facturas(obligacionesEnRevision().length) }} por confirmar · <span class="comm-num">{{ money(revisionTotal()) }}</span>@if (obligationsTruncated()) { <span class="pg-rev-u"> · entre las {{ obligations().length | number }} listadas</span> }</b>
                        <!-- [PGP.113] El motivo depende de si ya se midió cuáles nunca registró Oficinas; si no se pudo, se dice y todas quedan bloqueadas. -->
                        <span>
                          @if (corteSueltasError()) { De sucursal, antes del 1-oct: pueden estar pagadas desde Oficinas. No se pudo revisar cuáles nunca registró Oficinas, así que todas siguen bloqueadas. }
                          @else if (corteSueltas() === null) { De sucursal, antes del 1-oct: pueden estar pagadas desde Oficinas. Revisando cuáles nunca registró… }
                          @else {
                            De sucursal, antes del 1-oct: Oficinas tiene una copia o un pago por su importe, o ya llevan aplicada una nota, devolución o ajuste. Las desbloquea Tesorería o Finanzas.
                            @if (corteLiberacionesError()) { No se pudieron leer las desbloqueadas: siguen bloqueadas. }
                            @if (obligacionesSueltas()) { Ya se pueden programar {{ facturas(obligacionesSueltas()) }} de antes del corte que Oficinas nunca registró. }
                          }
                        </span></span>
                      <span class="pi pg-chev" [class.pi-angle-down]="verRevision()" [class.pi-angle-right]="!verRevision()" aria-hidden="true"></span>
                    </button>
                    @if (verRevision()) {
                      <div class="pg-rev-list" [class.pg-rev-lib]="puedeLiberar()">
                        @for (o of obligacionesEnRevision(); track o.obligation_id) {
                          <div class="pg-dr-row is-locked">
                            <span class="pg-dr-main">
                              <span class="cal-benef">{{ o.beneficiary }}</span>
                              <span class="pg-sub"><span class="cal-suc">{{ branchLabel(o.branch_code) }}</span> {{ o.concept }}@if (o.doc_ref) { <span class="cal-ref">{{ o.doc_ref }}</span> } · {{ classLabel(o.classification) }}</span>
                            </span>
                            <span class="pg-dr-due">{{ venceTxt(o) }}</span>
                            <span class="pg-dr-amt comm-num">{{ money(o.available_amount) }}</span>
                            <span class="pg-dr-acts">
                              <!-- [PGP.257] Neutro: el color de acción es del botón principal del diálogo, no de cada renglón (regla 5). -->
                              @if (puedeLiberar()) {
                                <button pButton type="button" class="p-button-sm p-button-text p-button-secondary pg-liberar" (click)="dlgLiberar().abrir(o)" [attr.aria-label]="'Desbloquear la factura de ' + o.beneficiary + ' ' + o.concept"><span class="pi pi-lock-open" aria-hidden="true"></span>Desbloquear…</button>
                              } @else {
                                <span class="pi pi-lock" role="img" aria-label="Bloqueada: no se puede programar"></span>
                              }
                            </span>
                          </div>
                        }
                      </div>
                    }
                  }
                  <!-- [PGP.266] Lo que Caja General ya pagó en efectivo: no se programa, y aquí se dice con qué folio salió. -->
                  @if (pagadasEnCajaError()) {
                    <p class="pg-drawer-n">No se pudo leer lo que Caja General ya pagó en efectivo. Esas facturas no salen en la lista ni se pueden programar.</p>
                  }
                  @if (pagadasEnCajaVisibles().length) {
                    <button type="button" class="pg-rev-h" [attr.aria-expanded]="pagadasEnCajaAbiertas()" (click)="verPagadasEnCaja.set(!pagadasEnCajaAbiertas())">
                      <span class="pi pi-lock" aria-hidden="true"></span>
                      <span class="pg-rev-t"><b>{{ facturas(pagadasEnCajaVisibles().length) }} {{ pagadasEnCajaVisibles().length === 1 ? 'ya pagada' : 'ya pagadas' }} en caja · <span class="comm-num">{{ money(pagadasEnCajaTotal()) }}</span></b>
                        <span>Caja General las pagó en efectivo y falta su pago en Kepler: no se vuelven a pagar. Si el egreso fue un error, Caja General lo cancela y la factura se libera.</span></span>
                      <span class="pi pg-chev" [class.pi-angle-down]="pagadasEnCajaAbiertas()" [class.pi-angle-right]="!pagadasEnCajaAbiertas()" aria-hidden="true"></span>
                    </button>
                    @if (pagadasEnCajaAbiertas()) {
                      <div class="pg-rev-list">
                        @for (p of pagadasEnCajaVisibles(); track p.entity_ref) {
                          <div class="pg-dr-row is-locked">
                            <span class="pg-dr-main">
                              <span class="cal-benef">{{ p.proveedor }}</span>
                              <span class="pg-sub"><span class="cal-suc">{{ branchLabel(p.sucursal) }}</span>
                                <button type="button" class="cal-reflink" (click)="inspect.set(p.entity_ref)" [attr.aria-label]="'Ver la ficha completa de ' + p.proveedor + ' ' + p.folio">{{ p.folio }}</button></span>
                              <span class="pg-sub pg-copia-bloq">{{ textoEnCaja(p) }}</span>
                            </span>
                            <span class="pg-dr-due"></span>
                            <span class="pg-dr-amt comm-num">{{ money(p.pagado) }}</span>
                            <span class="pg-dr-acts"><span class="pi pi-lock" role="img" aria-label="Ya pagada: no se programa"></span></span>
                          </div>
                        }
                      </div>
                    }
                  }
                  <!-- [PGP.257] Las copias de Oficinas de una factura desbloqueada: decididas, no «por confirmar»; se ven con su porqué. -->
                  @if (copiasNoAgendables().length) {
                    <button type="button" class="pg-rev-h" [attr.aria-expanded]="verCopias()" (click)="verCopias.set(!verCopias())">
                      <span class="pi pi-lock" aria-hidden="true"></span>
                      <span class="pg-rev-t"><b>{{ copiasNoAgendables().length === 1 ? '1 copia de Oficinas que no se agenda' : copiasNoAgendables().length + ' copias de Oficinas que no se agendan' }} · <span class="comm-num">{{ money(copiasNoAgendablesTotal()) }}</span></b>
                        <span>Se pagan por su factura de sucursal, que se desbloqueó.</span></span>
                      <span class="pi pg-chev" [class.pi-angle-down]="verCopias()" [class.pi-angle-right]="!verCopias()" aria-hidden="true"></span>
                    </button>
                    @if (verCopias()) {
                      <div class="pg-rev-list">
                        @for (o of copiasNoAgendables(); track o.obligation_id) {
                          <div class="pg-dr-row is-locked">
                            <span class="pg-dr-main">
                              <span class="cal-benef">{{ o.beneficiary }}</span>
                              <span class="pg-sub"><span class="cal-suc">{{ branchLabel(o.branch_code) }}</span> {{ o.concept }}@if (o.doc_ref) { <span class="cal-ref">{{ o.doc_ref }}</span> } · {{ classLabel(o.classification) }}</span>
                              @if (textoCopiaBloqueada(o); as t) { <span class="pg-sub pg-copia-bloq">{{ t }}</span> }
                            </span>
                            <span class="pg-dr-due">{{ venceTxt(o) }}</span>
                            <span class="pg-dr-amt comm-num">{{ money(o.available_amount) }}</span>
                            <span class="pg-dr-acts"><span class="pi pi-lock" role="img" aria-label="No se agenda"></span></span>
                          </div>
                        }
                      </div>
                    }
                  }
                </div>
              }
            </section>
          } @else if (panelAgregar()) {
            <!-- [ECA.9] Se llega aquí con «Agendar» y el día ya se liberó: se dice, no se abre un panel vacío. -->
            <p class="pg-qp-nm"><i class="pi pi-lock" aria-hidden="true"></i> El {{ dayShort(day.date) }} ya se liberó: no se le agregan facturas. Elige otro día de la semana para programar@if (busqueda()) { «{{ busqueda() }}» }.</p>
          }
          </app-side-peek>

        }
      </main>
      }

            <ng-template #topeYPaso let-day>
              <div class="pg-vd-row2">
                @if (day.summary.capacity_defined) {
                  <!-- [PGP.15] La tira de métricas compartida (Q.1), compacta y sin conteo animado. -->
                  <app-metric-strip [contenedor]="false" class="pg-cap-ms" [items]="capKpis(day)" ariaLabel="El tope del día" density="compact" [instant]="true" />
                } @else {
                  <span class="pg-cap-say">Sin tope fijado</span>
                }
                <!-- [PGP.52] El avance, en UNA línea: eran cinco pasos con su número y su texto. -->
                <span class="pg-paso">{{ pasoTexto() }}@if (day.lot_folio) { · folio <span class="comm-num">{{ day.lot_folio }}</span> }</span>
              </div>
            </ng-template>

          <!-- ── LOS PAGOS DEL DÍA: un renglón por pago ──
               [PGP.60] Se escribe UNA vez y se pinta en uno de dos lugares según el paso del día (no con
               CSS order: el teclado seguiría el orden viejo del DOM). -->
          <ng-template #bloquePagos let-day>
          <section class="pg-sec pg-pagos" aria-labelledby="pg-pagos-h">
            <div class="pg-sec-h">
              <!-- [PGP.114] La misma tabla en las dos vistas: con día (Por día) o sin él (la etapa de la bandeja). -->
              <!-- [PGP.114] En la etapa, el título y su cuenta ya los dicen la tira y la frase (eran tres veces «11 pagos · $2.3M», visto en la pantalla viva): sólo para lector de pantalla. -->
              <h3 class="pg-sec-t" [class.sr-only]="!day" id="pg-pagos-h">@if (day) { Pagos del día } @else { {{ ETAPA_NOMBRE[etapaSel()] }} }
                @if (allocations().length) { <span class="pg-sec-n">{{ pagos(allocations().length) }}@if (!day) { · <span class="comm-num">{{ money(totalVisible()) }}</span> } @else if (!day.summary.capacity_defined) { · <span class="comm-num">{{ money(dayTotal(day)) }}</span> }</span> }
                <!-- [PGP.62] Sin «pronto pago: gana $X · deja pasar $Y» aquí: «Por qué hoy» lo dice en cada renglón. -->
                <!-- [PGP.35] Lo que el ERP ya no debe. Con el día excedido ya lo dice el veredicto. -->
                @if (day && saldadasDelDia().length && !day.summary.exceeded) {
                  <span class="pg-sec-saldada"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i><span class="comm-num">{{ money(saldadasDelDiaTotal()) }}</span> ya no se deben</span>
                }
                <!-- [PGP.96] Lo que Kepler ya pagó de este día: no es un aviso, es el cierre. -->
                @if (day && conciliadosDelDia().length) {
                  <span class="pg-sec-cierre"><i class="pi pi-check-circle" aria-hidden="true"></i>{{ pagos(conciliadosDelDia().length) }} por <span class="comm-num">{{ money(conciliadosTotal()) }}</span> pagados en Kepler</span>
                }
              </h3>
              @if (!day) {
                <!-- [PGP.114] Buscar dentro de la etapa: proveedor, sucursal, folio, referencia o importe, sin acentos y en cualquier orden. -->
                <span class="pg-sec-tope pg-buscar-etapa">
                  <label class="sr-only" for="pg-buscar-etapa">Buscar en {{ ETAPA_NOMBRE[etapaSel()] }}</label>
                  <input pInputText id="pg-buscar-etapa" type="search" class="p-inputtext-sm" aria-keyshortcuts="/" placeholder="Proveedor, folio, referencia o importe"
                         [ngModel]="buscarPago()" (ngModelChange)="buscarPago.set($event ?? '')" />
                </span>
              }
              @if (day && pagosPrimero()) { <span class="pg-sec-tope"><ng-container *ngTemplateOutlet="topeYPaso; context: { $implicit: day }" /></span> }
              <span class="pg-sec-acts">
                <!-- [PGP.66] Lo secundario, como botón con su cifra: abre su panel lateral. -->
                @if (day && verDeuda() && (quePagar().length || quePagarError())) {
                  <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [attr.aria-expanded]="panelPronto()" (click)="abrirPronto()">
                    <span class="pi pi-bolt" aria-hidden="true"></span>&nbsp;Pronto pago@if (prontoUrgente().acreedores) { · {{ prontoUrgente().acreedores }} cierran hoy o mañana }
                  </button>
                }
                @if (day && puedeAgregar()) {
                  <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [attr.aria-expanded]="panelAgregar()" aria-keyshortcuts="/" (click)="abrirAgregar()">
                    <span class="pi pi-plus" aria-hidden="true"></span>&nbsp;Agregar facturas <kbd class="pg-kbd" aria-hidden="true">/</kbd>
                  </button>
                }
                @if (day && allocations().length) {
                  <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [loading]="printing()" (click)="printPreliminar()"><span class="pi pi-file-pdf" aria-hidden="true"></span>&nbsp;Preliminar para autorizar</button>
                }
                @if (day?.lot_folio) {
                  <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [loading]="printing()" (click)="printEjecucion()"><span class="pi pi-print" aria-hidden="true"></span>&nbsp;Instrucción de ejecución</button>
                }
                <!-- [PGP.113] Lo que ya salió del banco con su comprobante se marca junto; cada uno está autorizado. -->
                @if (porMarcar().length > 1 && (!day || verdict().action?.kind !== 'pagar')) {
                  <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [disabled]="saving()" (click)="abrirPagar(null)"><span class="pi pi-check" aria-hidden="true"></span>&nbsp;Marcar los {{ porMarcar().length }} pagados</button>
                }
              </span>
              <!-- [PGP.72][PGP.261] Todos los PDF del banco juntos, sin ir a «Pagos a proveedor»: cada uno sigue el mismo camino que
                   soltarlo en el renglón de su pago (D1, DA5); el que no se reconoce solo se elige ahí mismo. -->
              <app-comprobantes-en-bloque [puede]="canGestionar()" />
            </div>

            <!-- [PGP.129] D13: los anticipos que Compras pidió para ESTE día (en hoy, también los de días pasados que nadie
                 programó), con sus papeles: OC de Kepler, cuenta y cotización. Finanzas los agrega con un clic, por el
                 mismo camino que «Agregar facturas» (respeta el tope y el día autorizado). -->
            @if (day && anticiposDelDiaSel().length) {
              <div class="pg-ant" role="group" aria-labelledby="pg-ant-h">
                <p class="pg-ant-h" id="pg-ant-h"><i class="pi pi-wallet" aria-hidden="true"></i> Anticipos pedidos para este día
                  <span class="pg-sec-n">{{ anticiposDelDiaSel().length }} · <span class="comm-num">{{ money(totalAnticiposDia()) }}</span></span></p>
                @for (s of anticiposDelDiaSel(); track s.obligation_id) {
                  <div class="pg-prop-row pg-ant-row">
                    <span class="pg-prop-main">
                      <span class="cal-benef">{{ s.proveedor_nombre }}</span>
                      <span class="pg-sub"><span class="cal-suc">{{ branchLabel(s.sucursal) }}</span> {{ ocsDeAnticipo(s) }} ·
                        <span [class.pg-ant-warn]="cuentaPendiente(s)">{{ cuentaDeAnticipo(s) }}</span>@if (s.atrasado) { · <b>pedido para el {{ shortDate(s.fecha_deseada) }}</b> } · pidió {{ s.creado_por }}</span>
                    </span>
                    <span class="pg-prop-amt comm-num">{{ money(s.disponible) }}</span>
                    <span class="pg-ant-acts">
                      @if (s.tiene_cotizacion) {
                        <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="verCotizacionAnticipo(s)"
                                [attr.aria-label]="'Ver la cotización del anticipo de ' + s.proveedor_nombre"><i class="pi pi-file" aria-hidden="true"></i>&nbsp;Cotización</button>
                      }
                      @if (puedeAgregar()) {
                        <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [disabled]="saving() || agregando().has(s.obligation_id)"
                                (click)="agregarAnticipo(s)" [attr.aria-label]="'Agregar al ' + dayShort(day.date) + ' el anticipo de ' + s.proveedor_nombre + ' por ' + money(s.disponible)">Agregar</button>
                      }
                    </span>
                  </div>
                }
              </div>
            } @else if (day && anticiposPedidosError()) {
              <p class="pg-ant-err"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No se pudieron leer los anticipos pedidos para este día.
                <button pButton type="button" class="p-button-sm p-button-text" (click)="cargarAnticiposPedidos()">Reintentar</button></p>
            }

            <!-- [PGP.114] A los que faltan de lo que se ve (la etapa o el día), salvo los de días que ya pasaron: ésos se mueven. -->
            @if (porPrepararAplicables().length > 0 && (!day || etapaSel() === 'preparar' || modo() === 'dia')) {
              <!-- [PGP.13][PGP.15][PGP.49] Método y origen a los que faltan, de una vez; el destino sale de la
                   cuenta favorita de cada proveedor. Sólo en el paso de preparar. -->
              <div class="pg-applyall">
                <span class="pg-aa-lb">{{ porPrepararAplicables().length === 1 ? 'El pago sin preparar' : 'Los ' + porPrepararAplicables().length + ' sin preparar' }}:</span>
                <!-- [PGP.75] El método y la CLABE vienen del historial de cada proveedor (se ven en su renglón);
                     lo único que se decide aquí es de qué cuenta sale el día: la cuenta de origen NO se propone
                     por proveedor (decisión medida, FASE_PGP «Lo que NO se va a autorrellenar»). -->
                <span class="pg-aa-f"><label for="pg-bulk-method">Método</label>
                  <p-select appendTo="body" inputId="pg-bulk-method" [options]="methodOpts" [(ngModel)]="bulkMethod" optionLabel="label" optionValue="value" placeholder="El de su historial" [showClear]="true" size="small" class="cal-sel" /></span>
                @if (bulkMethod !== 'efectivo') {
                  <span class="pg-aa-f"><label for="pg-bulk-origin">Sale de</label>
                    <p-select appendTo="body" inputId="pg-bulk-origin" [options]="originOpts()" [(ngModel)]="bulkOriginId" optionLabel="label" optionValue="id" placeholder="Elegir cuenta…" [filter]="true" filterBy="label" size="small" class="cal-sel" /></span>
                }
                <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [disabled]="!puedeAplicar() || saving()" [loading]="saving()" (click)="aplicarATodos()">{{ porPrepararAplicables().length === 1 ? 'Aplicar' : 'Aplicar a los ' + porPrepararAplicables().length }}</button>
                @if (!bulkMethod) {
                  <span class="pg-aa-n">{{ resumenSugerencias() }}</span>
                }
                <!-- [PGP.62] Sin el renglón «El destino sale de la cuenta favorita…»: al aplicar, el aviso nombra a los que no tienen. -->
              </div>
            }

            <!-- [PGP.261] Para avisarles hace falta a quién: se captura una vez por proveedor, no pago por pago. -->
            @if (day && canGestionar() && porTransferencia()) {
              <div class="pg-applyall">
                <span class="pg-aa-lb">{{ porTransferencia() === 1 ? '1 pago por transferencia' : porTransferencia() + ' pagos por transferencia' }}:</span>
                <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" aria-haspopup="dialog" (click)="contactosCob.abrir(day.date, dayShort(day.date))"><span class="pi pi-address-book" aria-hidden="true"></span>&nbsp;Contactos de cobranza</button>
              </div>
            }

            @if (!allocations().length) {
              @if (!day) {
                <!-- [PGP.114] La etapa vacía, o la búsqueda que no encontró nada (no es lo mismo). -->
                <p class="cal-empty">@if (buscarPago().trim()) { Ningún pago de «{{ ETAPA_NOMBRE[etapaSel()] }}» coincide con «{{ buscarPago() }}». } @else { No hay pagos en «{{ ETAPA_NOMBRE[etapaSel()] }}». }</p>
              } @else if (armadoCargando()) {
                <p class="cal-empty">Calculando la propuesta con toda la deuda…</p>
              } @else if (armado(); as arm) {
                @if (arm.length) {
                  <!-- [PGP.15] La propuesta ya está hecha al entrar. [PGP.42] Sin tope, nada viene marcado. -->
                  <div class="pg-prop" role="group" aria-label="Propuesta para este día">
                    @if (armadoSinTope()) {
                      <p class="pg-prop-why">Propuesta: lo vencido o que vence este día y lo que pierde descuento, <b>un pago por proveedor y sucursal</b>. Presupuestos no fijó el tope, así que no se marca nada solo: marca lo que entra y guárdalo arriba.</p>
                    } @else {
                      <p class="pg-prop-why">Propuesta: lo vencido o que vence este día y lo que pierde descuento, <b>un pago por proveedor y sucursal</b>, hasta donde alcance el tope. Quita lo que no quieras pagar hoy.</p>
                    }
                    @for (g of armadoCaben(); track g.key) {
                      <label class="pg-prop-row">
                        <p-checkbox [binary]="true" [ngModel]="armadoOn().has(g.key)" (onChange)="toggleArmado(g.key)" [ariaLabel]="'Incluir ' + g.beneficiary + ' ' + branchLabel(g.branch)" />
                        <span class="pg-prop-main">
                          <span class="cal-benef">{{ g.beneficiary }}</span>
                          <!-- [PGP.38] Lo que entra por descuento todavía no vence: no se dice «venció». -->
                          <span class="pg-sub"><span class="cal-suc">{{ branchLabel(g.branch) }}</span> {{ facturas(g.items.length) }} ·
                            @if (g.motivo === 'pronto_pago') { <b>no vence todavía</b> · se adelanta para ganar <span class="comm-num">{{ money(g.gana) }}</span> antes del {{ shortDate(g.oldest) }} }
                            @else { la más vieja venció el {{ shortDate(g.oldest) }}@if (g.gana > 0) { · además gana <span class="comm-num">{{ money(g.gana) }}</span> si sale hoy } }
                            @if (creditoDeGrupo(g); as c) { · <span class="pg-favor"><i class="pi pi-replay" aria-hidden="true"></i>trae {{ money(c.a_favor) }} a favor sin aplicar: revisa si se descuenta de este pago</span> }
                          </span>
                        </span>
                        <span class="pg-prop-amt comm-num">{{ money(g.total) }}</span>
                      </label>
                    }
                    <!-- [PGP.15] Lo que NO cabe, en UNA línea con su cuenta y su total, desglosable. -->
                    @if (armadoFuera().length) {
                      <button type="button" class="pg-rev-h pg-fuera-h" [attr.aria-expanded]="verFuera()" (click)="verFuera.set(!verFuera())">
                        <span class="pi" [class.pi-angle-down]="verFuera()" [class.pi-angle-right]="!verFuera()" aria-hidden="true"></span>
                        <span class="pg-rev-t"><b>{{ pagos(armadoFuera().length) }} más, vencidos, no caben en el tope · <span class="comm-num">{{ money(armadoFueraTotal()) }}</span></b>
                          <span>El primero que no cabe es el de {{ armadoFuera()[0].beneficiary }} por {{ money(armadoFuera()[0].total) }}.</span></span>
                      </button>
                      @if (verFuera()) {
                        @for (g of armadoFuera(); track g.key) {
                          <div class="pg-prop-row is-off">
                            <span class="pi pi-minus pg-fuera-i" aria-hidden="true"></span>
                            <span class="pg-prop-main">
                              <span class="cal-benef">{{ g.beneficiary }}</span>
                              <span class="pg-sub"><span class="cal-suc">{{ branchLabel(g.branch) }}</span> {{ facturas(g.items.length) }} ·
                                @if (g.motivo === 'pronto_pago') { <b>no vence todavía</b> } @else { la más vieja venció el {{ shortDate(g.oldest) }} }</span>
                            </span>
                            <span class="pg-prop-amt comm-num">{{ money(g.total) }}</span>
                          </div>
                        }
                      }
                    }
                  </div>
                } @else {
                  <p class="cal-empty">No hay facturas vencidas ni por vencer para este día. Si hay que pagar algo, agrégalo con «Agregar facturas».</p>
                }
              } @else {
                <p class="cal-empty">Sin pagos este día.</p>
              }
            } @else {
              <!-- [PGP.52] UN renglón por pago: quién, cómo sale, cuánto y su acción. El resto vive en el desglose (›).
                   [PGP.114] Sin arrastrar para ordenar: el orden del día sólo servía para autorizar el día completo
                   (y fallaba 1 de cada 4 veces); ahora cada pago se autoriza solo. -->
              <p-table [value]="allocations()" size="small" dataKey="id" [expandedRowKeys]="abiertos()" class="surf-table surf-table--plain surf-table--sticky pg-prep">
                <ng-template #header>
                  <tr>
                    <th class="pg-c-tg"><span class="sr-only">Desglose</span></th>
                    <!-- [PGP.114] El folio llega al AUTORIZAR el pago: mientras ninguno lo tenga, la columna no le quita ancho a «A quién». -->
                    <th class="pg-c-ord" [class.is-folio]="!!day && hayFolio()" [class.is-dia]="!day">@if (day) { Folio } @else { Día }</th>
                    <th class="pg-c-ben">A quién</th>
                    <th class="pg-c-amt">Importe</th>
                    <th class="pg-c-why">Por qué hoy</th>
                    <th class="pg-c-how">Cómo sale</th>
                    <!-- [PGP.114] «Por autorizar» lleva tres acciones (Autorizar · Cambiar · quitar): con 9.5rem se cortaban. -->
                    <th class="pg-c-act" [class.is-ancha]="accionesAnchas()"><span class="sr-only">Acciones</span></th>
                  </tr>
                </ng-template>
                <ng-template #body let-a let-i="rowIndex" let-expanded="expanded">
                  <!-- [PGP.191] El PDF de la transferencia se suelta sobre el renglón de SU pago (Francisco, 2026-11-21). -->
                  <tr [class.is-bad]="a.status === 'failed'" [class.is-corte]="a.id === corteDelTope()" [class.is-soltar]="soltandoSobre() === a.id"
                      (dragover)="alArrastrarSobre($event, a)" (dragleave)="alSalirDelRenglon($event, a)" (drop)="alSoltarEnRenglon($event, a)">
                    <td class="pg-c-tg">
                      <button type="button" class="pg-tg" [attr.aria-expanded]="expanded" [attr.aria-label]="(expanded ? 'Ocultar el detalle de ' : 'Ver el detalle de ') + allocationTitle(a)" (click)="toggleAbierto(a.id)">
                        <span class="pi" [class.pi-angle-down]="expanded" [class.pi-angle-right]="!expanded" aria-hidden="true"></span>
                      </button>
                    </td>
                    <td class="pg-c-ord">
                      @if (day) {
                        <span class="comm-num pg-ordn">{{ a.folio || '—' }}</span>
                      } @else if (diaDelPago(a); as dd) {
                        <!-- [PGP.114] El día del pago abre ese día (su tope y sus vecinos); si ya pasó, cuánto hace. -->
                        <button type="button" class="cal-reflink pg-dia" (click)="verDia(a)" [attr.aria-label]="'Ver el ' + dayLong(diaDe(a)) + ' en la vista por día'">{{ dd.dia }}</button>
                        @if (dd.atraso) { <span class="pg-atraso">{{ dd.atraso }}</span> }
                      }
                    </td>
                    <td class="pg-c-ben">
                      <!-- [PGP.60] La línea de corte: desde este pago, lo acumulado ya no cabe en el tope. -->
                      @if (a.id === corteDelTope()) { <span class="pg-corte"><i class="pi pi-arrow-down" aria-hidden="true"></i>Desde aquí ya no cabe en el tope del día</span> }
                      <span class="pg-ben"><span class="cal-benef">{{ allocationTitle(a) }}</span>@if (a.transferencia; as t) {<span class="pg-transf"> · {{ palabraDeParte(a) }} {{ t.parte }} de {{ t.de }}</span>}@if (a.payment_method === 'cheque' && a.payee_name_text) {<span class="pg-transf"> · a nombre de {{ a.payee_name_text }}</span>}<span class="pg-ben-d"> · {{ itemsBranches(a) }} · {{ itemsResumen(a) }}</span></span>
                      <!-- [PGP.139] El anticipo sin aplicar de este proveedor en esta sucursal, sin desplegar el pago: se aplica aquí. -->
                      @if (anticipoDelPago(a); as an) {
                        <!-- Sin regla CSS nueva: el bloque de estilos de esta pantalla está en su tope (34 kB). -->
                        <span class="pg-sub pg-sub-2"><i class="pi pi-wallet" aria-hidden="true"></i> {{ an.texto }}
                          @if (an.it) {
                            <button type="button" class="pg-saldada-btn" [disabled]="saving() || loadingWeek()"
                                    [attr.aria-label]="'Aplicar el anticipo sin aplicar de ' + allocationTitle(a) + ' en ' + an.sucursal + ': ' + money(an.libre)"
                                    (click)="aplicarAnticipo(a, an.it)">Aplicar</button>
                          }
                        </span>
                      }
                      <!-- [PGP.141] Notas de crédito aplicables de este proveedor en esta sucursal: «Ver» abre su desglose. -->
                      @if (notasDelPago(a); as nc) {
                        <span class="pg-sub pg-sub-2"><i class="pi pi-replay" aria-hidden="true"></i> {{ nc.texto }}
                          <button type="button" class="pg-saldada-btn" (click)="abrirCreditos(nc.code, allocationTitle(a))"
                                  [attr.aria-label]="'Ver las notas de crédito de ' + allocationTitle(a)">Ver</button>
                        </span>
                      }
                      <!-- [PGP.158][PGP.163] El aviso fiscal sin abrir el pago (la bandeja de Maat no la revisa nadie):
                           PUE fuera de su mes, factura cancelada en el SAT, efectivo no deducible. El detalle, por factura, al abrirlo. -->
                      @if (avisoDelPago(a); as af) {
                        <span class="pg-sub pg-sub-2 pg-fis"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ af }}</span>
                      }
                      <!-- [PGP.147] La factura ya debe menos de lo que el pago le lleva (caso Mondelez): en rojo, con el
                           documento de Kepler que bajó el saldo; el detalle por factura, en el desglose. Sin regla CSS nueva. -->
                      @if (deMas(a); as dm) {
                        <span class="pg-sub pg-sub-2 pg-it-sald"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ textoDeMas(dm) }}
                          <!-- [PGP.148] Bajarlo a lo que se debe: sólo sin autorizar y sin salida del banco (el servidor lo vuelve a revisar).
                               Auditoría 2026-11-18: el nombre accesible EMPIEZA con el texto visible (WCAG 2.5.3) y la cifra no cuenta
                               facturas con descuento (el servidor no las toca); sin el «Ver» de al lado: el ‹ del renglón ya abre el desglose. -->
                          @if (facturasEditables(a)) {
                            @if (bajarA(a, dm); as meta) {
                              <button type="button" class="pg-saldada-btn" [disabled]="saving()" (click)="ajustarAlSaldo(a)"
                                      [attr.aria-label]="'Bajar a ' + money(meta) + ': el pago de ' + allocationTitle(a) + ', a lo que sus facturas deben hoy en Kepler'">Bajar a {{ money(meta) }}</button>
                            }
                          }
                        </span>
                      }
                    </td>
                    <!-- [PGP.74] El importe va al lado de a quién: a 2,135 px quedaba a ~1,700 px del nombre y el ojo
                         cruzaba la pantalla para leer cada pago (auditoría externa, 2026-11-04). -->
                    <td class="pg-c-amt comm-num" data-l="Importe">{{ money(a.amount_assigned) }}</td>
                    <td class="pg-c-why" data-l="Por qué hoy">
                      @if (porQueHoy(a); as q) { <span [class.pg-why-f]="q.fuerte">{{ q.texto }}</span> } @else { <span class="pg-why-n">—</span> }
                    </td>
                    <td class="pg-c-how" data-l="Cómo sale">
                      <!-- [PGP.191] Lo que pasa con el PDF soltado aquí, dicho en el mismo renglón (con texto, no sólo color). -->
                      @if (soltandoSobre() === a.id) {
                        <span class="pg-comp is-drop"><i class="pi pi-file-pdf" aria-hidden="true"></i>Suelta el PDF para ligarlo a este pago</span>
                      } @else if (comprobanteRenglon().get(a.id); as cr) {
                        <span class="pg-comp" [class.is-ok]="cr.estado === 'ligado'" [class.is-bad]="cr.estado === 'no'" role="status">
                          <i class="pi" [class.pi-spin]="cr.estado === 'leyendo'" [class.pi-spinner]="cr.estado === 'leyendo'" [class.pi-check-circle]="cr.estado === 'ligado'" [class.pi-times-circle]="cr.estado === 'no'" aria-hidden="true"></i>{{ cr.texto }}
                        </span>
                      }
                      <!-- [PGP.192] Sólo donde explica algo: lo pagó su PDF sin autorización y Kepler espera al banco. No en todo lo
                           ejecutado sin autorizar: medido el 2026-11-21, eran los 207 de 207 desde octubre (ruido, no aviso). -->
                      @if (retenidoSinAutorizar(a)) {
                        <span class="pg-comp is-bad"><i class="pi pi-exclamation-circle" aria-hidden="true"></i>Salió sin autorizar: Kepler lo registra cuando el estado de cuenta muestre la salida</span>
                      }
                      @if (pagadoEnKepler(a); as c) {
                        <!-- [PGP.96] Kepler ya lo pagó: se dice con qué documento, y su PDF a un clic. Antes decía
                             «Ya no se debe: quítalo del día», que en un día pasado era la instrucción equivocada. -->
                        <span class="pg-cierre">
                          <i class="pi pi-check-circle" aria-hidden="true"></i>
                          <span>{{ textoCierre(c) }}</span>
                          @if (c.pagos[0]; as p) {
                            <span class="pg-cierre-d">· {{ nombreTipo(p.tipo) }} <span class="comm-num">{{ p.doc_prefix }}-{{ p.folio }}</span>@if (p.cuenta_nombre || p.cuenta) { · {{ p.cuenta_nombre || p.cuenta }} }@if (c.pagos.length > 1) { · y {{ c.pagos.length - 1 }} más }</span>
                          }
                          @if (pdfDelCierre(c); as p) {
                            <button type="button" class="pg-saldada-btn" (click)="abrirComprobante(p)"
                                    [attr.aria-label]="'Ver el comprobante PDF del pago ' + p.doc_prefix + '-' + p.folio + ' de ' + allocationTitle(a)"><i class="pi pi-file-pdf" aria-hidden="true"></i> PDF</button>
                          }
                          <!-- [PGP.100] Lo que le falta para cerrarse, con su nombre: no es lo mismo que falte el PDF que el pago en Kepler. -->
                          @if (faltaCierre(a); as fc) { @if (!fc.sin_medir) { <span class="pg-falta"><i class="pi pi-exclamation-circle" aria-hidden="true"></i>{{ fc.texto }}</span> } }
                        </span>
                      } @else if (salida(a); as s) {
                        <!-- [PGP.146] La descarga del banco ya muestra su salida (uno a uno): el dinero salió; falta marcarlo y su
                             pago en Kepler. Se marca solo cuando la cuenta «usa el banco». -->
                        <span class="pg-cierre">
                          <i class="pi pi-check-circle" aria-hidden="true"></i>
                          <span>Salió del banco el {{ dayShortMes(s.fecha) }}</span>
                          <span class="pg-cierre-d">· {{ s.cuenta }} · <span class="comm-num">{{ money(s.importe) }}</span></span>
                          <span class="pg-falta"><i class="pi pi-exclamation-circle" aria-hidden="true"></i>falta marcarlo y su pago en Kepler</span>
                        </span>
                      } @else if (avisoDeSaldadas(a)) {
                        <!-- [PGP.35][PGP.48] Lo que el ERP ya no debe, dicho corto; el porqué está en el desglose.
                             [PGP.220] Nunca en un pago ya pagado: su factura dejó de deberse porque se pagó (decía «quítalo del día»
                             en 289 de 322 pagados; Effem, 2026-11-26). Lo pagado sigue abajo: cómo salió y si está cerrado. -->
                        <span class="pg-saldada">
                          <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                          @if (noSePuedePagar(a)) { Ya no se debe: quítalo del día }
                          @else if (a.status === 'pending' && !autorizadoFila(a)) {
                            <span>{{ a.kepler_saldadas }} de {{ a.items.length }} facturas ya no se deben</span>
                            <button type="button" class="pg-saldada-btn" [disabled]="saving()" (click)="quitarSaldadas(a)"
                                    [attr.aria-label]="'Quitar del pago de ' + allocationTitle(a) + ' las ' + a.kepler_saldadas + ' facturas que el ERP ya no debe'">Quitar {{ a.kepler_saldadas === 1 ? 'ésa' : 'esas ' + a.kepler_saldadas }}</button>
                          } @else { {{ a.kepler_saldadas }} de {{ a.items.length }} ya no se deben: marcarlo va a fallar }
                        </span>
                      } @else if (comoSale(a); as cs) {
                        <span class="pg-how">
                          @if (cs.texto) { <span class="pg-how-t">{{ cs.texto }}</span> }
                          @else if (sugerencias().get(a.id); as sg) {
                            <!-- [PGP.75] Lo que el historial propone, con su procedencia: todavía no está guardado. -->
                            <span class="pg-how-t pg-sug" [title]="sg.porque"><i class="pi pi-history" aria-hidden="true"></i>{{ sg.texto }}</span>
                          }
                          <!-- [PGP.165] El cheque sale impreso del pago, junto a su número: importe al centavo, letra y fecha los pone el servidor. -->
                          @if (canGestionar() && chequeImprimible(a)) {
                            <button type="button" class="pg-saldada-btn" [disabled]="printing()" (click)="imprimirCheque(a)"
                                    [attr.aria-label]="'Imprimir el cheque ' + a.reference_text + ' de ' + allocationTitle(a)"><i class="pi pi-print" aria-hidden="true"></i> Imprimir cheque</button>
                            <!-- [PGP.168.1] Las 2 hojas de póliza (original y copia, media carta) que van detrás del cheque. -->
                            <button type="button" class="pg-saldada-btn" [disabled]="printing()" (click)="imprimirPoliza(a)"
                                    [attr.aria-label]="'Imprimir la póliza del cheque ' + a.reference_text + ' de ' + allocationTitle(a)"><i class="pi pi-file" aria-hidden="true"></i> Póliza</button>
                          }
                          <!-- [PGP.114] En la etapa no se repite lo que dice la etapa («Preparado · por autorizar» en «Por autorizar»). -->
                          @if (day || a.status !== 'pending' || !!cs.falta || etapa(a) !== 'autorizar') {
                          <span class="pg-st" [class.is-bad]="a.status === 'failed'" [class.is-todo]="a.status === 'pending' && !!cs.falta">
                            <i class="pi" [ngClass]="estadoIcono(a)" aria-hidden="true"></i>{{ estadoTexto(a) }}
                          </span>
                          }
                          <!-- [PGP.104] Lo que prueba que se pagó (F2): la salida del estado de cuenta + su comprobante. El porqué va en el desglose. -->
                          @if (a.validacion; as v) { @if (autorizadoFila(a) || a.status === 'executed') {
                            <span class="pg-val" [class.is-ok]="v.estado === 'validado'"><i class="pi" [class.pi-check-circle]="v.estado === 'validado'" [class.pi-exclamation-circle]="v.estado !== 'validado'" aria-hidden="true"></i>{{ textoValidacion(v.estado) }}</span>
                          } }
                          <!-- [PGP.109] La póliza de egreso de lo ya pagado: PUE al pagar, PPD cuando llega el REP (Contabilidad). -->
                          @if (a.poliza; as po) {
                            <span class="pg-val" [class.is-ok]="po.estado === 'lista'"><i class="pi" [class.pi-file-check]="po.estado === 'lista'" [class.pi-hourglass]="po.estado !== 'lista'" aria-hidden="true"></i>{{ textoPolizaEgreso(po.estado) }}</span>
                          }
                          <!-- [PGP.146] El atrasado sin salida: no salió, o qué descarga falta para saberlo. -->
                          @if (sinSalida(a); as ss) {
                            <span class="pg-val"><i class="pi pi-exclamation-circle" aria-hidden="true"></i>{{ ss }}</span>
                          }
                        </span>
                      }
                    </td>
                    <td class="pg-c-act" [class.is-envuelve]="a.status === 'executed' && !!a.paid_bank_movement_id && !!a.salida_clase">
                      <!-- [PGP.96] Lo que Kepler ya pagó no se mueve ni se quita: ya está hecho.
                           [PGP.114] La acción es la de SU etapa: preparar, autorizar (sólo quien puede), pagado. -->
                      <!-- [PGP.146] Lo que ya salió del banco tampoco: moverlo o quitarlo lo volvería a programar (doble pago). -->
                      @if (pagadoEnKepler(a) || salida(a)) {
                      } @else if (a.status === 'pending' && !autorizadoFila(a)) {
                        @if (pasado(a)) {
                          <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [disabled]="saving()" [attr.aria-label]="'Mover a otro día el pago de ' + allocationTitle(a)" (click)="openReprogram(a)"><span class="pi pi-calendar" aria-hidden="true"></span>&nbsp;Mover</button>
                        } @else if (prepared(a) && !noSePuedePagar(a) && canAuthorize() && !comoSale(a).falta) {
                          <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [disabled]="saving()" (click)="autorizarObjetivo.set(a)"
                                  [attr.aria-label]="'Autorizar el pago de ' + allocationTitle(a) + ' por ' + money(a.amount_assigned)"><span class="pi pi-verified" aria-hidden="true"></span>&nbsp;Autorizar</button>
                          <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="openPrepare(a)" [attr.aria-label]="'Cambiar cómo sale el pago de ' + allocationTitle(a)">Cambiar</button>
                        } @else if (!noSePuedePagar(a)) {
                          <button pButton type="button" class="p-button-sm p-button-secondary" [class.p-button-outlined]="!prepared(a)" [class.p-button-text]="prepared(a)"
                                  (click)="openPrepare(a)" [attr.aria-label]="(prepared(a) ? 'Cambiar cómo sale el pago de ' : 'Preparar el pago de ') + allocationTitle(a)">{{ prepared(a) ? 'Cambiar' : 'Preparar' }}</button>
                        }
                        <button pButton type="button" class="p-button-sm p-button-text p-button-secondary pg-x" [disabled]="saving()" [attr.aria-label]="'Quitar del día a ' + allocationTitle(a)" (click)="quitarObjetivo.set(a)"><span class="pi pi-times" aria-hidden="true"></span></button>
                      } @else if (a.status === 'pending') {
                        <!-- [PGP.70] Abre el MISMO diálogo que el lote, con este pago solo: marcar no se deshace aquí. -->
                        <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [disabled]="!prepared(a) || !sePuedeMarcar(a) || saving()" (click)="abrirPagar(a)" [attr.aria-label]="'Marcar pagado el pago de ' + allocationTitle(a) + (sePuedeMarcar(a) ? '' : ': falta validarlo con el banco y su comprobante')">Pagado</button>
                        <!-- [PGP.260] Marcar y mover piden la llave de gestionar, igual que su servidor. -->
                        @if (canGestionar()) {
                          <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [attr.aria-label]="'El pago de ' + allocationTitle(a) + ' rebotó'" (click)="openRebote(a)">Rebotó…</button>
                        }
                      } @else if (a.status === 'failed' && canGestionar()) {
                        <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [attr.aria-label]="'Mover a otro día el pago de ' + allocationTitle(a)" (click)="openReprogram(a)"><span class="pi pi-calendar" aria-hidden="true"></span>&nbsp;Mover</button>
                      }
                      <!-- [PGP.194] Ya pagado: se le avisa al proveedor con el desglose y la transferencia (la celda estaba vacía). -->
                      @if (a.status === 'executed' && canGestionar()) {
                        <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" aria-haspopup="dialog" (click)="avisoProv.abrir(a.id, allocationTitle(a))"
                                [attr.aria-label]="'Avisar al proveedor del pago de ' + allocationTitle(a)"><span class="pi pi-send" aria-hidden="true"></span>&nbsp;Avisar</button>
                        <!-- [PGP.260] Ya pagado por el banco y el SPEI regresó: se marca con la devolución como prueba. -->
                        @if (puedeRebotar(a)) {
                          <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" aria-haspopup="dialog" [attr.aria-label]="'El pago de ' + allocationTitle(a) + ' rebotó'" (click)="openRebote(a)">Rebotó…</button>
                          <!-- [PGP.263] R3: sólo si lo marcó pagado una comisión o una compra con tarjeta (salida_clase); el diálogo dice si Kepler deja. -->
                          @if (a.salida_clase) {
                          <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" aria-haspopup="dialog" [attr.aria-label]="'La salida que marcó pagado a ' + allocationTitle(a) + ' no era la suya'" (click)="abrirNoEraEstaSalida(a)">No era esta salida…</button>
                          }
                        }
                      }
                    </td>
                  </tr>
                </ng-template>
                <ng-template #expandedrow let-a>
                  <tr class="pg-xrow">
                    <td colspan="7">
                      <!-- [PGP.52] El desglose junta lo que antes llenaba el renglón: por qué se paga hoy, las
                           notas, lo que el ERP ya no debe y cada factura con lo que se le aplica. -->
                      <div class="pg-x-info">
                        <!-- [PGP.191] Lo mismo que soltar el PDF sobre el renglón, con teclado: elegir el archivo. -->
                        @if (admiteComprobante(a)) {
                          <p class="pg-x-d">
                            <button type="button" class="pg-saldada-btn" [disabled]="comprobanteRenglon().get(a.id)?.estado === 'leyendo'" (click)="pickComp.click()"
                                    [attr.aria-label]="'Ligar el comprobante PDF de la transferencia al pago de ' + allocationTitle(a)"><i class="pi pi-paperclip" aria-hidden="true"></i> Ligar comprobante</button>
                            <input #pickComp type="file" accept="application/pdf" hidden (change)="alElegirComprobante($event, a)" />
                            o suelta el PDF de la transferencia sobre el renglón.
                          </p>
                        }
                        <!-- [PGP.113] Quién lo armó y quién lo autorizó (separación de funciones: se dice, la Suite todavía no la impone). -->
                        @if (a.status === 'pending' && a.authorized_at) {
                          <p class="pg-x-d pg-aut"><i class="pi pi-verified" aria-hidden="true"></i> Autorizado por {{ a.authorized_by || '—' }} el {{ fechaHora(a.authorized_at) }}@if (a.created_by) { · lo armó {{ a.created_by }}}. Ya no cambia mientras esté autorizado.
                            @if (canAuthorize()) { <button type="button" class="pg-saldada-btn" [disabled]="saving()" (click)="quitarAutObjetivo.set(a)" [attr.aria-label]="'Quitarle la autorización al pago de ' + allocationTitle(a)">Quitar la autorización</button> }
                          </p>
                        }
                        @if (razonDePago(a); as r) {
                          <p class="pg-razon" [class.is-gana]="r.tono === 'gana'" [class.is-urge]="r.tono === 'urge'" [class.is-tarde]="r.tono === 'tarde'" [class.is-mudo]="r.tono === 'mudo'">
                            <i class="pi" [class.pi-arrow-up-right]="r.tono === 'gana'" [class.pi-clock]="r.tono === 'urge'" [class.pi-hourglass]="r.tono === 'tarde'" [class.pi-question-circle]="r.tono === 'mudo'" aria-hidden="true"></i>{{ r.texto }}.
                            <span class="pg-x-d">{{ r.detalle }}</span>
                          </p>
                        }
                        @if (a.kepler_cierre?.pagos?.length) {
                          <!-- [PGP.96] Qué hizo Kepler con este pago, documento por documento (kdxf: el pago aplicado a la factura). -->
                          <div class="pg-cierre-x">
                            <!-- [PGP.220] Un pago ya pagado SÍ lo marcó la Suite (a mano, por el banco o por su comprobante). -->
                            <p class="pg-x-d">{{ textoCierre(a.kepler_cierre!) }}. {{ a.status === 'executed' ? 'Así lo tiene Kepler:' : 'Lo registró Kepler; la Suite no lo marcó, lo lee.' }}</p>
                            <ul class="pg-cierre-l" [attr.aria-label]="'Documentos de Kepler del pago de ' + allocationTitle(a)">
                              @for (p of a.kepler_cierre!.pagos; track p.sucursal + p.doc_prefix + p.folio) {
                                <li>
                                  <span>{{ nombreTipo(p.tipo) }} <span class="comm-num">{{ p.doc_prefix }}-{{ p.folio }}</span></span>
                                  <span>{{ branchLabel(p.sucursal) }}</span>
                                  <span class="comm-num">{{ p.fecha ? shortDate(p.fecha) : 'sin fecha' }}</span>
                                  <span>{{ p.cuenta_nombre || p.cuenta || 'sin cuenta' }}</span>
                                  <span class="comm-num">{{ money(p.aplicado) }}</span>
                                  @if (p.comprobante_id) {
                                    <button type="button" class="pg-saldada-btn" (click)="abrirComprobante(p)"
                                            [attr.aria-label]="'Ver el comprobante PDF del pago ' + p.doc_prefix + '-' + p.folio"><i class="pi pi-file-pdf" aria-hidden="true"></i> PDF</button>
                                  } @else if (sinPdfPorque(p); as porque) {
                                    <span class="pg-x-d">{{ porque }}</span>
                                  }
                                </li>
                              }
                            </ul>
                          </div>
                        } @else if (avisoDeSaldadas(a)) {
                          <p class="pg-x-d">Al armar el día el ERP debía estas facturas. Hoy ya no: se pagaron por fuera o tienen nota de crédito, y marcarlas como pagadas fallaría.</p>
                        }
                        @if (numero(a.discount_total) > 0) {
                          <!-- [PGP.91] Lo que significa el neto: sin esto, una factura «cubierta» con menos dinero se lee como pago parcial. -->
                          <p class="pg-x-d">Se transfiere el neto. El descuento lo formaliza el proveedor después con una nota de crédito en Kepler; mientras llega, lo que este pago cubre de cada factura con descuento (neto + descuento) queda cubierto y no se vuelve a ofrecer.</p>
                        }
                        @if (a.validacion; as v) { @if (v.motivo && (autorizadoFila(a) || a.status === 'executed')) {
                          <!-- [PGP.104] Por qué todavía no se puede dar por pagado, en palabras. La CLABE destino no se compara: el catálogo de cuentas de proveedor está vacío. -->
                          <p class="pg-x-d">{{ v.motivo }} La CLABE destino no se compara todavía.</p>
                        } }
                        <!-- [PGP.111b] La cuenta de gasto (52) de un pago de GASTO: la que Contabilidad ya usó con ese proveedor, con
                             cuántas veces de cuántas (una cuenta que usó la mitad de las veces no es segura, y se dice). -->
                        @if (a.cuenta_gasto; as cg) {
                          @if (cg.estado === 'firmada') {
                            <!-- [PGP.111c] La firmó Contabilidad en el Puente ContPAQi: le gana a la derivada. -->
                            <p class="pg-x-d">Cuenta de gasto: <span class="comm-num">{{ cg.cuenta }}</span>@if (cg.nombre) { {{ cg.nombre }}} — firmada por {{ cg.firmada_por }} (Contabilidad).</p>
                          } @else if (cg.estado === 'derivada') {
                            <p class="pg-x-d">Cuenta de gasto: <span class="comm-num">{{ cg.cuenta }}</span>@if (cg.nombre) { {{ cg.nombre }}} — la que Contabilidad usó {{ cg.veces }} de {{ cg.total }} {{ cg.total === 1 ? 'vez' : 'veces' }} con este proveedor@if (cg.veces * 2 <= cg.total) {; no siempre la carga igual: confírmala}.</p>
                          } @else {
                            <p class="pg-x-d pg-ens-err"><i class="pi pi-info-circle" aria-hidden="true"></i> Falta la cuenta de gasto: @if (cg.estado === 'sin_rfc') {no se sabe el RFC del proveedor} @else {Contabilidad nunca ha registrado una póliza de este proveedor}. La firma Contabilidad en Contabilidad › Puente ContPAQi (paso «Reglas de cuenta»); sin ella la póliza no se genera.</p>
                          }
                        }
                        <!-- [PGP.105] El ensayo: el X-D-26 que la Suite escribiría en Kepler (no escribe nada) y, si Tesorería ya lo
                             capturó a mano, si coincide. Es lo que decide cuándo encender la escritura (F3: dos semanas en verde). -->
                        @if (ensayoDatos()[a.id]; as en) {
                          <div class="pg-ens" role="region" [attr.aria-label]="'Ensayo en Kepler del pago de ' + allocationTitle(a)">
                            <p class="pg-ens-h" [class.is-ok]="en.estado === 'listo'">
                              <i class="pi" [class.pi-check-circle]="en.estado === 'listo'" [class.pi-exclamation-circle]="en.estado !== 'listo'" aria-hidden="true"></i>
                              @if (en.estado === 'listo') { Se escribiría así en Kepler ({{ branchLabel(en.servidor) }}) } @else { No se escribiría todavía en Kepler }
                            </p>
                            <!-- [PGP.111] P7: con facturas de varias sucursales, un X-D-26 por concepto para la misma transferencia. -->
                            @if (en.documentos.length > 1) { <p class="pg-x-d">La transferencia se captura como {{ en.documentos.length }} X-D-26, uno por sucursal (concepto).</p> }
                            @for (d of en.documentos; track d.concepto) {
                              <p class="pg-x-d">X-D-26 a {{ d.acreedor_nombre }} ({{ d.acreedor }}) · <span class="comm-num">{{ money(d.importe) }}</span> · sale por {{ d.cuenta_nombre || d.cuenta_tesoreria }} · concepto {{ d.concepto }} · IVA <span class="comm-num">{{ money(d.iva) }}</span> · fecha {{ d.fecha }}</p>
                              <ul class="pg-ens-l" [attr.aria-label]="'Facturas que salda el X-D-26 ' + d.concepto + ' de ' + allocationTitle(a)">
                                @for (x of d.aplicaciones; track x.factura) {
                                  <li><span class="comm-num">{{ x.factura }}</span> recibe <span class="comm-num">{{ money(x.aplicado) }}</span> · saldo en Kepler <span class="comm-num">{{ money(x.saldo_antes) }} → {{ money(x.saldo_despues) }}</span></li>
                                }
                              </ul>
                            }
                            @for (av of en.avisos; track av) { <p class="pg-x-d pg-ens-err"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ av }}</p> }
                            @if (en.captura; as c) {
                              <p class="pg-ens-c" [class.is-ok]="c.coincide">@if (c.coincide) {Coincide con lo que Tesorería capturó a mano (X-D-26 {{ c.folio }}).} @else {Difiere de lo que Tesorería capturó a mano (X-D-26 {{ c.folio }}): {{ c.diferencias.join(' · ') }}.}</p>
                            }
                            @if (en.motivos.length) {
                              <ul class="pg-ens-m" aria-label="Por qué no se escribiría">@for (m of en.motivos; track m) { <li>{{ m }}</li> }</ul>
                            }
                            <p class="pg-x-d">El ensayo todavía no cubre: {{ en.no_cubierto.join(' · ') }}.</p>
                          </div>
                        } @else if (ensayoEstado()[a.id] === 'cargando') {
                          <p class="pg-x-d" aria-live="polite">Armando el X-D-26…</p>
                        } @else if (ensayoEstado()[a.id] === 'error') {
                          <p class="pg-x-d pg-ens-err" aria-live="polite">No se pudo armar el ensayo. <button type="button" class="pg-saldada-btn" (click)="verEnsayo(a)">Reintentar</button></p>
                        } @else if (a.status !== 'cancelled' && (autorizadoFila(a) || a.status === 'executed' || !!pagadoEnKepler(a) || !!salida(a))) {
                          <button pButton type="button" class="p-button-sm p-button-text p-button-secondary pg-ens-btn" (click)="verEnsayo(a)"
                                  [attr.aria-label]="'Ver cómo quedaría en Kepler el pago de ' + allocationTitle(a)"><span class="pi pi-eye" aria-hidden="true"></span>&nbsp;Ver cómo quedaría en Kepler</button>
                        }
                        @if (a.notes) { <p class="cal-notes">{{ a.notes }}</p> }
                      </div>
                      <table class="pg-items-t">
                        <caption class="sr-only">Facturas del pago de {{ allocationTitle(a) }}</caption>
                        <!-- [PGP.58] Cada factura se UBICA (folio de Kepler, que abre su ficha, y la referencia
                             del proveedor) y se VE (su archivo, PDF o foto del comprobante) sin salir del pago. -->
                        <thead><tr><th>Sucursal</th><th>Folio Kepler</th><th>Referencia</th><th>Factura</th><th class="r">Se aplica</th>@if (facturasEditables(a)) { <th class="pg-it-acc"><span class="sr-only">Acciones</span></th> }</tr></thead>
                        <tbody>
                          @for (it of a.items; track it.id) {
                            <tr>
                              <td>{{ branchLabel(it.branch_code) }}</td>
                              <td>
                                @if (it.entity_ref) {
                                  <button type="button" class="cal-reflink comm-num" (click)="inspect.set(it.entity_ref!)" [attr.aria-label]="'Abrir la ficha del documento ' + it.concept + ' de ' + it.beneficiary">{{ it.concept }}</button>
                                } @else { <span class="comm-num">{{ it.concept }}</span> }
                                @if (it.beneficiary !== a.items[0].beneficiary) { · {{ it.beneficiary }} }@if (it.kepler_saldada) { · <span class="pg-it-sald">el ERP ya no la debe</span> }@else if (debeMenosDe(a, it.id); as dmf) { · @if (dmf.debe <= 0.005) {<span class="pg-it-sald">las otras transferencias ya cubren lo que debe: quítala de este pago</span>} @else {<span class="pg-it-sald">hoy debe {{ money(dmf.debe) }}: lleva {{ money(dmf.de_mas) }} de más</span>} }
                              </td>
                              <td class="comm-num">{{ it.doc_ref || '—' }}</td>
                              <td>
                                <!-- Ausente = el backend todavía no la manda: NO MEDIDO, no «sin documento» (ADR-056). -->
                                @if (it.entity_ref === undefined) {
                                  <span class="pg-ev">—</span>
                                } @else if (!it.entity_ref) {
                                  <span class="pg-ev pg-ev-no"><i class="pi pi-info-circle" aria-hidden="true"></i>sin documento de Kepler</span>
                                } @else if (evidenciaDeItem(it); as e) {
                                  @if (e.evidencia === 'pdf') {
                                    <button type="button" class="pg-ev pg-ev-pdf" [attr.aria-label]="'Ver la factura de ' + it.beneficiary + ' ' + it.concept" (click)="abrirFactura(e)"><i class="pi pi-file-pdf" aria-hidden="true"></i>Ver la factura</button>
                                  } @else if (e.evidencia === 'uuid') {
                                    <span class="pg-ev pg-ev-uuid"><i class="pi pi-id-card" aria-hidden="true"></i>sin archivo; hay UUID</span>
                                  } @else {
                                    <span class="pg-ev pg-ev-no"><i class="pi pi-info-circle" aria-hidden="true"></i>sin factura: {{ e.motivo }}</span>
                                  }
                                } @else if (evidenciaBuscada(it)) {
                                  <span class="pg-ev pg-ev-no"><i class="pi pi-info-circle" aria-hidden="true"></i>sin registro de su papel</span>
                                } @else if (evidenciaFallo()) {
                                  <span class="pg-ev pg-ev-no"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>no se pudo buscar</span>
                                } @else {
                                  <span class="pg-ev">buscando…</span>
                                }
                                <!-- [PGP.108] Su CFDI y si es PUE o PPD: decide la póliza de egreso (PPD espera el REP del proveedor). -->
                                @if (it.cfdi; as cf) {
                                  <span class="pg-cfdi" [class.is-no]="cf.estado !== 'unico'">@if (cf.estado === 'unico') {@if (cf.metodo; as m) {{{ textoMetodo(m) }}} @else {CFDI ligado, sin método de pago}} @else {{{ textoCfdi(cf.estado) }}}</span>
                                }
                                <!-- [PGP.158][PGP.163] Qué hacer con esta factura antes de pagarla (o la fecha límite de una PUE). -->
                                @for (av of avisosDeItem(it.id); track av.clave) {
                                  <span class="pg-fis-it" [class.is-warn]="av.nivel === 'warn'">@if (av.nivel === 'warn') {<i class="pi pi-exclamation-triangle" aria-hidden="true"></i>}{{ av.texto }}</span>
                                }
                              </td>
                              <td class="r comm-num">{{ money(it.applied_amount) }}
                                <!-- [PGP.91] Lo que sale es el neto; sólo si hay descuento se dice de cuánto era la factura,
                                     cuánto se descontó y por qué. Sin columna aparte: «Factura» ya es el archivo (PGP.58). -->
                                @if (numero(it.discount_amount) > 0) {
                                  <span class="pg-dsc">de {{ money(cubiertoDe(it)) }} − descuento {{ money(it.discount_amount) }} · {{ motivosDe(it) }}</span>
                                }
                              </td>
                              @if (facturasEditables(a)) {
                                <td class="pg-it-acc">
                                  @if (admiteDescuento(a, it)) {
                                    <button pButton type="button" class="p-button-sm p-button-text p-button-secondary"
                                            [disabled]="saving() || loadingWeek()"
                                            [attr.aria-label]="(numero(it.discount_amount) > 0 ? 'Cambiar el descuento al pagar de ' : 'Capturar un descuento al pagar en ') + nombreFactura(it)"
                                            (click)="abrirDescuento(a, it)">Descuento</button>
                                    <!-- [PGP.120] El acreedor tiene anticipo sin aplicar en ESTA sucursal: se descuenta de lo que se transfiere. -->
                                    @if (!tieneAnticipo(it) && anticipoLibre(it) > 0.005) {
                                      <button pButton type="button" class="p-button-sm p-button-text"
                                              [disabled]="saving() || loadingWeek()"
                                              [attr.aria-label]="'Aplicar a ' + nombreFactura(it) + ' el anticipo sin aplicar de ' + it.beneficiary + ': ' + money(anticipoLibre(it))"
                                              (click)="aplicarAnticipo(a, it)">Aplicar anticipo {{ money(anticipoLibre(it)) }}</button>
                                    }
                                  }
                                  <!-- [PGP.92] Quitar SÓLO esta factura. Con una sola no sale: el servidor no deja vaciar un
                                       pago, y para quitarlo entero está la ✕ del renglón (PGP.70). -->
                                  @if (a.items.length > 1) {
                                    <button pButton type="button" class="p-button-sm p-button-text p-button-secondary pg-x"
                                            [disabled]="saving() || loadingWeek()"
                                            [attr.aria-label]="'Quitar sólo ' + nombreFactura(it) + ' del pago de ' + allocationTitle(a)"
                                            (click)="quitarFacturaObjetivo.set({ a: a, it: it })"><span class="pi pi-times" aria-hidden="true"></span></button>
                                  }
                                </td>
                              }
                            </tr>
                          }
                        </tbody>
                        <tfoot><tr><td colspan="4">{{ documentos(a.items) }}@if (numero(a.discount_total) > 0) {<span class="pg-dsc-pie"> · cubren {{ money(numero(a.amount_assigned) + numero(a.discount_total)) }} con {{ money(a.discount_total) }} de descuento</span>}</td><td class="r comm-num">{{ money(a.amount_assigned) }}</td>@if (facturasEditables(a)) { <td></td> }</tr></tfoot>
                      </table>
                      <!-- [PGP.147] Qué bajó el saldo de cada factura que debe menos: clase, folio de Kepler, fecha y monto. -->
                      @if (deMas(a); as dm) {
                        @for (f of dm.facturas; track f.item_id) {
                          <p class="pg-x-d pg-it-sald"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ f.factura }}: se programó {{ money(f.programado) }} y hoy debe {{ money(f.debe) }} ({{ money(f.de_mas) }} de más).@if (f.abonos.length) { <span> Kepler le aplicó:</span> @for (ab of f.abonos; track ab.doc; let last = $last) { <span>{{ ab.clase }} <span class="comm-num">{{ ab.doc }}</span>@if (ab.fecha) { <span> ({{ dayShortMes(ab.fecha) }})</span> } {{ money(ab.monto) }}{{ last ? '.' : ';' }}</span> } }</p>
                        }
                        <p class="pg-x-d">Antes de autorizar, baja el pago a lo que se debe; si ya está autorizado, quítale la autorización o avisa a Tesorería antes de que salga.</p>
                      }
                      <!-- [PGP.146] Por qué el banco no decide solo este pago (en la fila sería ruido). -->
                      @if (noDecide(a); as nd) { <p class="pg-x-d"><i class="pi pi-info-circle" aria-hidden="true"></i> El banco no decide solo si salió: {{ nd }}.</p> }
                    </td>
                  </tr>
                </ng-template>
              </p-table>

              @if (day && isReleased()) {
                <!-- [PGP.13] El testigo del ERP: OTRO universo (suma por fecha, no casa renglones). -->
                <p class="pg-erp">
                  <span class="pg-erp-l">El ERP registra ese día</span>
                  @if (day.libro; as lb) {
                    @if (lb.n > 0 || lb.data_as_of || !isPast(day.date)) {
                      <b class="comm-num">{{ money(lb.monto) }}</b> en {{ pagos(lb.n) }} · suma por fecha, no casa renglón por renglón: es otro universo.
                    } @else { <b>sin medir</b> · el espejo del ERP no trae fecha de corte para este día. }
                  } @else { <b>sin medir</b> · el espejo del ERP no trae fecha de corte para este día. }
                </p>
              }
            }
          </section>
          </ng-template>
    </div>

    <!-- ── [PGP.17] Los descuentos de un acreedor: LOS DOS CASOS ──────────────────────────
         Pedido de Edgar: «especificando todo tipo de descuento para que sepan que aplicar
         desde Suite». Se muestra lo YA APLICADO a proposito: sin eso, un proceso que funciona
         -las notas de credito se netean casi al 100%- se lee como que el sistema no hace nada. -->
    <app-side-peek [open]="!!creditoAbierto()" (openChange)="$event || creditoAbierto.set(null)"
                   [width]="640"
                   [title]="'Descuentos de ' + (creditoAbierto()?.nombre || '')"
                   [subtitle]="creditoAbierto()?.code || null">
      <app-load-state [loading]="creditoCargando()" [error]="creditoError()" [skeletonRows]="4">
        <div class="pg-cr">
          <p class="pg-cr-why">
            Lo que Kepler casa contra las facturas de este acreedor. <b>Cheques y transferencias no
            están aquí</b>: son pagos, no descuentos.
          </p>

          <div class="pg-cr-tot">
            <span><b class="comm-num">{{ money(creditoTotalPendiente()) }}</b> sin aplicar · {{ creditoPendientes().length }} {{ creditoPendientes().length === 1 ? 'documento' : 'documentos' }}</span>
            <span class="cal-muted"><b class="comm-num">{{ money(creditoTotalAplicado()) }}</b> ya aplicado por Kepler</span>
          </div>

          @if (creditoPendientes().length) {
            <h3 class="pg-cr-h">Sin aplicar — esto es lo que se puede descontar del pago</h3>
            @for (d of creditoPendientes(); track d.clase + d.folio + d.sucursal) {
              <div class="pg-cr-row is-pend">
                <span class="pg-cr-main">
                  <span class="cal-benef">{{ d.clase }}<span class="pg-dr-amt comm-num">{{ money(d.a_favor) }}</span></span>
                  <span class="pg-sub"><span class="cal-suc">{{ branchLabel(d.sucursal) }}</span>folio {{ d.folio }}@if (d.referencia) { <span class="cal-ref">{{ d.referencia }}</span> }@if (d.fecha) { · {{ shortDate(d.fecha) }} }</span>
                  @if (d.aplicado > 0) {
                    <!-- El caso mas comun: se aplico un pedazo y sobró el resto. -->
                    <span class="pg-cr-part">de {{ money(d.importe) }} se aplicaron {{ money(d.aplicado) }} y sobró el resto</span>
                  }
                </span>
              </div>
            }
          } @else {
            <p class="pg-cr-ok"><i class="pi pi-check-circle" aria-hidden="true"></i> No queda nada por aplicar de este acreedor.</p>
          }

          @if (creditoAplicados().length) {
            <h3 class="pg-cr-h">Ya aplicado por Kepler — no hay que hacer nada</h3>
            <p class="pg-cr-why">Estos ya redujeron la deuda: por eso esas facturas no aparecen, o aparecen con menos saldo, en la lista.</p>
            @for (d of creditoAplicados(); track d.clase + d.folio + d.sucursal) {
              <div class="pg-cr-row">
                <span class="pg-cr-main">
                  <span class="pg-sub"><b>{{ d.clase }}</b> <span class="cal-suc">{{ branchLabel(d.sucursal) }}</span>folio {{ d.folio }}@if (d.referencia) { <span class="cal-ref">{{ d.referencia }}</span> }@if (d.fecha) { · {{ shortDate(d.fecha) }} }</span>
                </span>
                <span class="comm-num cal-muted">{{ money(d.aplicado) }}</span>
              </div>
            }
          }

          <!-- [PGP.156] El texto va en UN <span>: suelto dentro del flex, cada pedazo entre <b> era una pieza
               flex que no se parte (14 piezas) y ensanchaba la columna del cajón -todo salía cortado a la derecha-. -->
          <p class="pg-cr-decl">
            <i class="pi pi-info-circle" aria-hidden="true"></i>
            <span>Aplicar una nota de crédito o un anticipo <b>que ya existe</b> contra una factura se hace
            <b>en Kepler</b>: la Suite todavía no escribe ese movimiento. Esta pantalla dice <b>qué
            hay</b> y <b>cuánto</b>, para que no se pague de más. El descuento que el proveedor
            concede <b>al pagar</b> se captura en el desglose del pago. Las cifras son un <b>piso</b>: el casamiento del ERP sobre-cuenta lo
            aplicado, así que lo pendiente real puede ser mayor.</span>
          </p>
        </div>
      </app-load-state>
    </app-side-peek>

    <!-- Dialog: agregar con otro importe u otro dia -->
    <!-- [PGP.15] CUALQUIER fecha, con lo que cabe ESE dia a la vista. Era un desplegable con los 7 dias
         de la semana cargada -no se podia programar la siguiente- que ademas se abria DENTRO del
         dialogo: lo recortaba, le metia una barra de desplazamiento y tapaba el importe. -->
    <p-dialog [(visible)]="quickAddVisible" [modal]="true" header="Agregar con otro importe u otro día" [style]="{ width: '28rem' }">
      @if (quickAddTarget(); as o) {
        <p class="cal-dlg-p"><strong>{{ o.beneficiary }}</strong> — {{ o.concept }}</p>
        <p class="cal-dlg-hint">Por pagar de esta factura: <b class="comm-num">{{ money(o.available_amount) }}</b></p>
        <label class="cal-dlg-label" for="cal-quick-day">Día de pago</label>
        <input id="cal-quick-day" type="date" [min]="todayIso" [ngModel]="targetDate" (ngModelChange)="elegirDiaDestino($event)" class="cal-date-input cal-dlg-full" />
        <label class="cal-dlg-label" for="cal-quick-amt">Importe</label>
        <!-- [PGP.48] Texto con teclado decimal: type=number rechazaba «1,250.00» por la coma (Postel). -->
        <input id="cal-quick-amt" pInputText type="text" inputmode="decimal" autocomplete="off" [(ngModel)]="quickAddAmount" class="cal-dlg-full comm-num" />
        <p class="pg-dlg-cap" aria-live="polite">
          @if (!targetDate) {
            Elige el día.
          } @else if (destinoCargando()) {
            Leyendo el tope del {{ dayLong(targetDate) }}…
          } @else if (destinoError(); as err) {
            <b>No se pudo leer el tope de ese día</b> ({{ err }}). Se puede agregar igual; el día dirá si cabe.
          } @else if (destino(); as s) {
            @if (diaCerrado(s.lot_status)) {
              <b class="cal-bad-txt">El {{ dayLong(targetDate) }} ya está autorizado: no se le pueden agregar pagos.</b>
            } @else if (!s.capacity_defined) {
              El {{ dayLong(targetDate) }} <b>no tiene tope fijado</b>: se puede agregar, pero el día no se autoriza hasta que Presupuestos lo fije.
            } @else {
              Libre ese día: <b class="comm-num">{{ money(s.remaining_amount) }}</b> de {{ money(s.authorized_amount) }}.
              @if (quedaDestino() < -0.005) {
                <b class="cal-bad-txt">Con este importe el día se excede por {{ money(-quedaDestino()) }}.</b>
              } @else if (importeQuick() > 0) {
                Quedarían <b class="comm-num">{{ money(quedaDestino()) }}</b>.
              }
            }
          }
          @if (importeQuick() > numero(o.available_amount) + 0.005) { <b class="cal-bad-txt">El importe pasa de lo que se debe de esta factura.</b> }
        </p>
        <div class="cal-dlg-actions">
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="quickAddVisible = false">Cancelar</button>
          <button pButton type="button" (click)="confirmQuickAdd()" [loading]="saving()" [disabled]="!quickAddValido()">@if (targetDate) { Agregar al {{ dayLong(targetDate) }} } @else { Agregar }</button>
        </div>
      }
    </p-dialog>

    <!-- Dialog: preparar UN pago (lo que pide el layout del banco) -->
    <!-- [PGP.234] En partes el renglón lleva cómo sale, importe y origen: a 32rem el origen quedaba en «Santand…» (la prueba
         visual). Se ensancha sólo mientras se ven las partes; en el celular manda la regla global (todo el ancho). -->
    <p-dialog [(visible)]="prepareVisible" [modal]="true" header="Preparar pago" [style]="{ width: prepVarias && puedePartir() ? '46rem' : '32rem', maxWidth: 'calc(100vw - 2rem)' }">
      <!-- [PGP.234] El cuerpo del diálogo, nuestro: así su CSS (44 px al dedo) se queda dentro del componente (check:cascada). -->
      <div class="cal-prep-cuerpo">
      @if (prepAllocation; as a) {
        <p class="cal-dlg-p"><strong>{{ allocationTitle(a) }}</strong>@if (a.transferencia; as t) { · {{ palabraDeParte(a) }} {{ t.parte }} de {{ t.de }}} · {{ money(a.amount_assigned) }}</p>
      }
      @if (prepVaciado()) {
        <p class="cal-dlg-hint cal-habito" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i> Se quitó lo que llevabas capturado. <button type="button" class="pg-saldada-btn" (click)="deshacerVaciado()">Deshacer</button></p>
      }
      <label class="cal-dlg-label" for="cal-prep-method">Método de pago</label>
      <p-select appendTo="body" inputId="cal-prep-method" [options]="methodOpts" [(ngModel)]="prepMethod" (onChange)="ajustarOrigenAlDestino()" optionLabel="label" optionValue="value" placeholder="Método" [fluid]="true" class="cal-dlg-sel" />
      <!-- [PGP.30] De dónde salió lo precargado. Un valor puesto solo, sin decir con qué, es una
           orden disfrazada: acá va su evidencia para poder contradecirla de un vistazo. -->
      @if (habitoUsado(); as h) {
        <p class="cal-dlg-hint cal-habito">
          <i class="pi pi-history" aria-hidden="true"></i>
          Precargado de su historial: así se le pagó <b>{{ h.metodo_veces }} de {{ h.metodo_de }}</b> veces@if (h.metodo_ultima_vez) {, la última el {{ h.metodo_ultima_vez }}}@if (h.cuenta_origen_nombre) {, desde <b>{{ h.cuenta_origen_nombre }}</b> ({{ h.cuenta_veces }} de {{ h.cuenta_de }})}. Cámbialo si hoy va distinto.
        </p>
      } @else if (habitosError()) {
        <p class="cal-dlg-hint cal-habito-nm">No se pudo leer con qué se le suele pagar. Elige a mano.</p>
      } @else if (prepHabito(); as h) {
        @if (h.cuenta_estado === 'caja_general') {
          <!-- [PGP.33] Decia «…, que no es cuenta de origen de una transferencia». Medido contra
               prod: 2,771 pagos ($54,897,784) salieron de Caja General y Kepler mismo los clasifica
               como caja. La vista ya no emite este estado -- la rama queda por si una pestana abierta
               desde antes del despliegue todavia lo recibe, y ahora dice la verdad. -->
          <p class="cal-dlg-hint cal-habito">A este proveedor se le suele pagar <b>desde Caja General</b> ({{ h.cuenta_veces }} de {{ h.cuenta_de }}). Elígela en el desplegable si hoy va igual.</p>
        } @else if (h.metodo_estado === 'variable') {
          <p class="cal-dlg-hint cal-habito">No se precargó: a este proveedor se le ha pagado de varias formas ({{ h.metodo_veces }} de {{ h.metodo_de }} con la más usada).</p>
        }
      }
      <!-- [PGP.155.2] El DESTINO va antes que el origen: es el que decide de qué banco puede salir (sin CLABE, sólo del
           mismo). Antes el aviso «la cuenta destino no tiene CLABE» salía bajo el origen, tres bloques antes de que se
           viera el destino (recorrido visual). -->
      @if (prepMethod === 'transferencia' || prepMethod === 'cargo_automatico' || (prepVarias && puedePartir() && hayTransferenciaEnPartes())) {
        <!-- [PGP.128] D12: un anticipo se transfiere sólo a la cuenta APROBADA de su cotización; la CLABE a mano no se acepta. -->
        @if (prepAllocation && esPagoDeAnticipo(prepAllocation)) {
          <p class="cal-dlg-hint cal-habito"><i class="pi pi-lock" aria-hidden="true"></i> <b>Este pago es un anticipo:</b> se transfiere sólo a una cuenta aprobada por Dirección, la de su cotización. Elígela del catálogo; si no aparece, su alta todavía espera aprobación en «Cuentas de pago».</p>
        }
        @if (prepAccounts().length) {
          <label class="cal-dlg-label" for="cal-prep-dest">Cuenta destino del catálogo del proveedor</label>
          <p-select appendTo="body" inputId="cal-prep-dest" [options]="prepAccounts()" [(ngModel)]="prepAccountId" (onChange)="ajustarOrigenAlDestino()" optionLabel="label" optionValue="id" placeholder="Elegir cuenta…" [showClear]="true" [fluid]="true" class="cal-dlg-sel" />
        } @else if (prepAccountsError()) {
          <p class="cal-dlg-hint"><b>No se pudo leer el catálogo de cuentas del proveedor ({{ prepAccountsError() }}).</b> Captura la CLABE abajo.</p>
        } @else if (prepPedida(); as p) {
          <!-- [PGP.46] La CLABE ya se capturó antes y está esperando aprobación. Se propone con
               su procedencia: un valor puesto solo, sin decir con qué, es una orden disfrazada. -->
          <p class="cal-dlg-hint cal-habito">
            <i class="pi pi-clock" aria-hidden="true"></i>
            Precargada de una captura anterior: <b>{{ p.banco && !p.banco.startsWith('(') ? p.banco + ' · ' : '' }}{{ p.clabe }}</b>@if (p.quien) {, la capturó <b>{{ p.quien }}</b>}@if (p.cuando) { el {{ p.cuando }}}. <b>Todavía no la aprueba Compras</b>, así que revísala antes de pagar; si no es ésta, bórrala y escribe la correcta.
          </p>
        } @else if (prepSupplierId) {
          <p class="cal-dlg-hint">Este proveedor no tiene cuentas en el catálogo. Captura la CLABE abajo; queda <b>pedida de alta sola</b> para que no haya que teclearla otra vez. La aprueba Dirección desde «Cuentas de pago»; mientras tanto, el pago sale igual.</p>
        }
        @if (!(prepAllocation && esPagoDeAnticipo(prepAllocation))) {
        <label class="cal-dlg-label" for="cal-prep-clabe">Cuenta destino — banco y CLABE (si no está en el catálogo)</label>
        <input id="cal-prep-clabe" pInputText type="text" [(ngModel)]="prepDestination" [disabled]="!!prepAccountId" placeholder="Ej. BBVA · CLABE 012180001234567891" class="cal-dlg-full" />
        }
        @if (prepDestHistorial && prepDestination === prepDestHistorial && prepAllocation) {
          <!-- [PGP.75] Un valor puesto solo, sin decir con qué, es una orden disfrazada (PGP.30): se dice de dónde salió. -->
          <p class="cal-dlg-hint cal-habito"><i class="pi pi-history" aria-hidden="true"></i> Precargada de sus comprobantes de pago: {{ sugerencias().get(prepAllocation.id)?.porque }}. Revísala antes de pagar; al guardar queda pedida de alta en el catálogo.</p>
        }
        <!-- [PGP.143] Sin campo de CLABE a mano (anticipo) no se habla de escribirla: lo encontró el recorrido visual. -->
        @if (!(prepAllocation && esPagoDeAnticipo(prepAllocation))) {
          <p class="cal-dlg-hint">Si escribes una CLABE de 18 dígitos se valida su dígito de control.</p>
        }
      }
      @if (prepMethod === 'transferencia' || prepMethod === 'cargo_automatico' || prepMethod === 'cheque' || (prepMethod === 'efectivo' && puedePartir())) {
        <!-- [PGP.190] Un pago que sale en varias transferencias (Francisco, 2026-11-20): cada una con su importe y su cuenta
             de origen; la última lleva el resto. Al guardar, el pago se parte en un pago por transferencia. -->
        @if (puedePartir()) {
          <!-- [PGP.234] DVT4: cualquier pago puede salir en varias partes, cada una en transferencia, en cheque o [PGP.263] en efectivo. -->
          <label class="cal-check cal-prep-varias"><p-checkbox inputId="cal-prep-varias" [binary]="true" [ngModel]="prepVarias" (ngModelChange)="activarVarias($event)" />Sale en varias partes (transferencia, cheque o efectivo)</label>
        }
        @if (prepVarias && puedePartir()) {
          <!-- [PGP.221] Por qué ya viene partido: el tope del banco por operación (Effem, 2026-11-26). -->
          @if (prepPartidoPorTope(); as t) {
            <p class="cal-dlg-hint cal-habito"><i class="pi pi-building-columns" aria-hidden="true"></i> {{ t.banco }} no deja pasar de <b class="comm-num">{{ money(t.tope) }}</b> por transferencia: el pago ya va partido en {{ t.n }}. Puedes cambiar los importes o las cuentas.</p>
          }
          <!-- [PGP.234.2] Lo capturado vuelve tras un refresco o un cierre: se dice de cuándo es y cómo empezar de cero. -->
          @if (prepRecuperado(); as r) {
            <p class="cal-dlg-hint cal-habito" role="status"><i class="pi pi-history" aria-hidden="true"></i> Recuperamos lo que llevabas capturado ({{ r.cuando }}).@if (r.antes !== null) { <b>El pago era de {{ money(r.antes) }} y ahora es de otro importe: revisa las partes.</b>} <button type="button" class="pg-saldada-btn" (click)="vaciarAvance()">Empezar de cero</button></p>
          }
          <p class="cal-dlg-label" id="cal-prep-tr-titulo">Partes: cómo sale cada una, su importe y su cuenta de origen (en efectivo, su caja); un cheque, además, su número y a nombre de quién</p>
          <div role="group" aria-labelledby="cal-prep-tr-titulo">
            @for (p of prepPartes; track $index; let i = $index, ultima = $last) {
              <div class="cal-prep-tr">
                <span class="cal-prep-tr-n" aria-hidden="true">{{ i + 1 }}</span>
                <p-select appendTo="body" [options]="metodoDeParteOpts" [(ngModel)]="p.metodo" (onChange)="cambiarMetodoDeParte(p)" optionLabel="label" optionValue="value"
                          [fluid]="true" [ariaLabel]="'Cómo sale la parte ' + (i + 1)" />
                @if (ultima) {
                  <span class="cal-prep-tr-resto comm-num" [class.cal-bad-txt]="restoDeTransferencias() <= 0">{{ money(restoDeTransferencias()) }}<small> el resto</small></span>
                } @else {
                  <input pInputText type="text" inputmode="decimal" autocomplete="off" class="comm-num" [(ngModel)]="p.amount" (ngModelChange)="prepPartesError.set(null)"
                         placeholder="Importe" [attr.aria-label]="'Importe de la parte ' + (i + 1)" />
                }
                @if (p.metodo === 'efectivo') {
                  <!-- [PGP.263] D5: el efectivo no sale de una cuenta; se escribe su caja de salida. -->
                  <input pInputText type="text" autocomplete="off" class="cal-prep-caja" [(ngModel)]="p.caja" (ngModelChange)="prepPartesError.set(null)"
                         placeholder="Caja de salida" [attr.aria-label]="'Caja de salida de la parte ' + (i + 1)" />
                } @else {
                <p-select appendTo="body" [options]="prepOrigenes()" [(ngModel)]="p.origin" (onChange)="prepPartesError.set(null)" optionLabel="label" optionValue="id"
                          placeholder="Cuenta de origen…" [filter]="true" filterBy="label" [fluid]="true" [emptyMessage]="origenVacio()" [ariaLabel]="'Cuenta de origen de la parte ' + (i + 1)" />
                }
                @if (prepPartes.length > 2) {
                  <!-- [PGP.190.2] En PrimeNG 22 pButton ya no dibuja «icon»: el ícono va DENTRO (como las flechas de semana, pg-ico). -->
                  <button pButton type="button" class="p-button-text p-button-secondary pg-ico" [iconOnly]="true" (click)="quitarTransferencia(i)" [attr.aria-label]="'Quitar la parte ' + (i + 1)"><span class="pi pi-times" aria-hidden="true"></span></button>
                } @else { <span></span> }
                @if (p.metodo === 'cheque') {
                  <!-- [PGP.234] DVT2/DVT3: cada cheque, su número y a nombre de quién (en la nómina, la persona que lo cobra). -->
                  <div class="cal-prep-ch">
                    <input pInputText type="text" inputmode="numeric" autocomplete="off" [(ngModel)]="p.numero" (ngModelChange)="prepPartesError.set(null)"
                           placeholder="Número del cheque" [attr.aria-label]="'Número del cheque de la parte ' + (i + 1)" />
                    <input pInputText type="text" autocomplete="off" maxlength="60" [(ngModel)]="p.nombre" (ngModelChange)="prepPartesError.set(null)"
                           placeholder="A nombre de…" [attr.aria-label]="'A nombre de quién va el cheque de la parte ' + (i + 1)" />
                  </div>
                }
                @if (p.metodo === 'transferencia' && saleDeCaja(p.origin)) {
                  <p class="cal-dlg-hint cal-habito-nm cal-prep-aviso" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ avisoDeCaja }} <button type="button" class="pg-saldada-btn" (click)="parteAEfectivo(p)">Cambiar a efectivo</button></p>
                }
              </div>
            }
          </div>
          @if (prepPartes.length < maxPartes) {
            <p-button icon="pi pi-plus" label="Otra parte" size="small" [text]="true" (onClick)="agregarTransferencia()" />
          } @else {
            <p class="cal-dlg-hint">Un pago se parte en {{ maxPartes }} partes como máximo.</p>
          }
          @if (prepAllocation; as a) {
            <p class="cal-dlg-hint">Al guardar, el pago de <b class="comm-num">{{ money(a.amount_assigned) }}</b> se parte en <b>{{ prepPartes.length }} pagos de este mismo día</b>, uno por parte y ya preparados: cada transferencia se casa con su salida del banco y lleva su X-D-26; cada cheque se casa por su número al cobrarse, se imprime a nombre de su persona y lleva su X-D-25.@if (hayEfectivoEnPartes()) { Lo que sale en efectivo no se busca en el banco: se marca pagado al entregarlo y su X-D-26 se captura en Kepler.} Las facturas se reparten en el orden del pago; la que cruza de una parte a otra se abona en dos.</p>
          }
          @if (prepAvance() === 'guardado') {
            <p class="cal-dlg-hint"><i class="pi pi-check" aria-hidden="true"></i> Tu avance se guarda solo en este navegador: si se cierra o se refresca, ábrelo otra vez desde este pago.</p>
          } @else if (prepAvance() === 'no') {
            <p class="cal-dlg-hint cal-habito-nm" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Este navegador no deja guardar tu avance: no cierres ni refresques hasta terminar.</p>
          }
          @if (prepPartesError(); as e) { <p class="cal-dlg-hint cal-habito-nm" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ e }}</p> }
        } @else if (prepMethod !== 'efectivo') {
        <label class="cal-dlg-label" for="cal-prep-origin">Cuenta de origen (de dónde sale el dinero)</label>
        <!-- [PGP.155] A una cuenta sin CLABE sólo se transfiere desde una cuenta nuestra del mismo banco: sólo se ofrecen ésas. -->
        <p-select appendTo="body" inputId="cal-prep-origin" [options]="prepOrigenes()" [(ngModel)]="prepOriginId" (onChange)="partirSiPasaDelTope()" optionLabel="label" optionValue="id" placeholder="Elegir cuenta de Mega Dulces…" [filter]="true" filterBy="label" [fluid]="true" [emptyMessage]="origenVacio()" class="cal-dlg-sel" />
        @if (prepMethod === 'transferencia' && saleDeCaja(prepOriginId)) {
          <!-- [PGP.263] D5: así quedaron las partes del aguinaldo, «transferencia» desde Caja General, esperando una salida que el banco no trae. -->
          <p class="cal-dlg-hint cal-habito-nm" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ avisoDeCaja }} <button type="button" class="pg-saldada-btn" (click)="pagoAEfectivo()">Cambiar a efectivo</button></p>
        }
        <!-- [PGP.221] Entera no pasa del tope de su banco (quitaron «varias» o es un anticipo): dicho bajo el origen, con qué hacer. -->
        @if (avisoTopeUnaSola(); as t) {
          <p class="cal-dlg-hint cal-habito-nm" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ t }}</p>
        }
        <!-- [PGP.218] Lo que pasa en la cuenta elegida CON este pago (la misma regla del servidor, conUnPagoMas): el cargo del
             banco que deja sin cubrir y cuánto falta, o en voz baja lo que queda. No bloquea: Tesorería decide. -->
        @if (avisoDeCuenta(prepAllocation, prepOriginId); as av) {
          <p class="cal-dlg-hint" [class.cal-habito-nm]="av.mal" [attr.role]="av.mal ? 'alert' : null"><i class="pi" [ngClass]="av.mal ? 'pi-exclamation-triangle' : 'pi-building-columns'" aria-hidden="true"></i> {{ av.texto }}</p>
        }
        }
        <!-- [PGP.190.1] Si la lista de cuentas no se pudo leer, se dice aquí con su salida; antes el selector sólo decía «Sin opciones». -->
        @if (prepMethod !== 'efectivo' || prepVarias ? originError() : null; as e) {
          <p class="cal-dlg-hint cal-habito-nm" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No se pudieron leer nuestras cuentas de origen ({{ e }}). <button type="button" class="pg-saldada-btn" [disabled]="originLoading()" (click)="cargarOrigenes()">Reintentar</button></p>
        }
        @if (prepBancoObligado(); as b) {
          <p class="cal-dlg-hint"><i class="pi pi-building-columns" aria-hidden="true"></i> La cuenta destino no tiene CLABE: la transferencia sale sólo de una cuenta <b>{{ b }}</b> nuestra; de nuestros bancos sólo se ofrecen ésas.</p>
        } @else if (prepBancoSinCuenta(); as b) {
          <!-- [PGP.155.2] Revisión independiente: sin cuenta nuestra de ese banco la lista trae todas y el servidor las
               rechaza; antes el aviso decía «sólo se ofrecen ésas», que era falso. Se dice que así no se puede. -->
          <p class="cal-dlg-hint cal-habito-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> La cuenta destino no tiene CLABE y no tenemos cuenta <b>{{ b }}</b>: así no se le puede transferir. Pide su CLABE en «Cuentas de pago» o elige otro método.</p>
        }
      }
      @if (prepMethod === 'cheque' && !(prepVarias && puedePartir())) {
        <label class="cal-dlg-label" for="cal-prep-ref">Folio del cheque</label>
        <input id="cal-prep-ref" pInputText type="text" inputmode="numeric" autocomplete="off" [(ngModel)]="prepReference" placeholder="Folio" class="cal-dlg-full" />
        <!-- [PGP.234] DVT3: a nombre de quién va el cheque (sale en el cheque impreso y en el X-D-25). -->
        <label class="cal-dlg-label" for="cal-prep-nombre">A nombre de</label>
        <input id="cal-prep-nombre" pInputText type="text" autocomplete="off" maxlength="60" [(ngModel)]="prepNombre" placeholder="Quién cobra el cheque" class="cal-dlg-full" />
        <!-- [PGP.165] El número que trae el cheque que va a la impresora; la hoja de prueba se usa una vez por impresora. -->
        <p class="cal-dlg-hint"><i class="pi pi-print" aria-hidden="true"></i> El número impreso en el cheque que vas a meter a la impresora. Al guardar, «Imprimir cheque» aparece en su renglón.
          @if (prepBancoDelCheque()) {
            ¿Impresora nueva? <button type="button" class="pg-saldada-btn" [disabled]="printing()" (click)="imprimirHojaDePrueba()">Hoja de prueba</button> en papel blanco, contra un cheque cancelado de esa chequera.
          } @else {
            Elige la cuenta del cheque: la hoja de prueba es la de su chequera.
          }</p>
      }
      @if (prepMethod === 'efectivo' && prepAllocation && esPagoDeAnticipo(prepAllocation)) {
        <!-- [PGP.157] Un anticipo en efectivo sale de la Caja General de SU base: cada base cuadra sola (Francisco,
             2026-11-19). El de una compra de Morelia sale de la 08, se captura en su Kepler y se aplica a su factura.
             La caja no se teclea: la pone el servidor. Y no es X-D-26 sino X-D-60: el aviso de abajo no le aplica. -->
        <p class="cal-dlg-label">Caja de salida</p>
        <p class="cal-dlg-hint cal-caja-anticipo"><i class="pi pi-wallet" aria-hidden="true"></i> Sale de la <b>Caja General de {{ nombreBase(sucursalDelAnticipo(prepAllocation)) }}</b>, la base del anticipo: ahí se captura su <b>X-D-60</b> y ahí se aplica a su factura. Al autorizarlo, Caja General lo ve en Captura «por entregar».</p>
      } @else if (prepMethod === 'efectivo' && !(prepVarias && puedePartir())) {
        <label class="cal-dlg-label" for="cal-prep-cash">Caja de salida</label>
        <input id="cal-prep-cash" pInputText type="text" [(ngModel)]="prepCash" placeholder="Caja" class="cal-dlg-full" />
        <!-- [PGP.33] Se dice ANTES de elegirlo. Kepler (kdm1.c31) sólo distingue transferencia,
             cheque y anticipo: medido el 2026-10-29, de 4,898 pagos a proveedor hay CERO
             registrados como efectivo. Quien concilie después contra el ERP no va a encontrar
             este pago rotulado así, y sin este aviso lo leería como un error de captura. -->
        <p class="cal-dlg-hint cal-habito-nm"><i class="pi pi-info-circle" aria-hidden="true"></i> Kepler no distingue «efectivo»: el <b>X-D-26</b> va a quedar rotulado <b>transferencia</b> aunque el dinero salga de la caja. Acá queda bien; al conciliar contra el ERP, cuenta con eso.</p>
      }
      <div class="cal-dlg-actions"><button pButton type="button" class="p-button-text p-button-secondary" (click)="prepareVisible = false">Cancelar</button><button pButton type="button" (click)="confirmPrepare()" [loading]="saving()">{{ prepVarias && puedePartir() ? 'Partir en ' + prepPartes.length + ' y preparar' : 'Guardar' }}</button></div>
      </div>
    </p-dialog>

    <!-- Dialog: marcar pagados (Caja General). Irreversible aqui: friccion proporcional, un solo paso. -->
    <p-dialog [(visible)]="pagarVisible" [modal]="true" [header]="pagarSolo() ? 'Marcar como pagado' : 'Marcar como pagados'" [style]="{ width: '32rem' }">
      <p class="cal-dlg-p">{{ pagarLista().length === 1 ? 'Se marca' : 'Se marcan' }} <b>{{ pagos(pagarLista().length) }}</b> por <b class="comm-num">{{ money(pagarListaTotal()) }}</b>. Marca sólo lo que el banco ya confirmó: <b>un pago marcado no se deshace aquí</b>. {{ pagarLista().length === 1 ? 'Si rebotó, cancela y márcalo' : 'Si alguno rebotó, cancela y márcalo' }} «Rebotó…» en su fila.</p>
      <ul class="pg-dlg-list">
        @for (a of pagarLista(); track a.id) {
          <li [class.is-saldada]="a.kepler_saldadas > 0">
            <span><span class="comm-num pg-dlg-fol">{{ a.folio || a.priority_rank }}</span> {{ allocationTitle(a) }}
              @if (a.kepler_saldadas > 0) {
                <span class="pg-dlg-warn"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>va a fallar: el ERP ya no debe {{ a.kepler_saldadas === 1 ? 'su factura' : a.kepler_saldadas + ' de sus facturas' }}</span>
              }
            </span><b class="comm-num">{{ money(a.amount_assigned) }}</b></li>
        }
      </ul>
      <!-- [PGP.35] Se dice ANTES de apretar (DESIGN §10 poka-yoke): el servidor revalida el saldo
           y rechaza esos pagos, pero enterarse por N errores seguidos es el ultimo recurso. -->
      @if (pagarListaSaldadas(); as n) {
        @if (n > 0) {
          <p class="cal-dlg-hint cal-habito-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ pagarLista().length === 1 ? 'Este pago va a fallar' : n === 1 ? '1 de estos pagos va a fallar' : n + ' de estos pagos van a fallar' }}: el ERP ya no debe sus facturas (se pagaron por fuera o tienen nota de crédito).{{ pagarLista().length === 1 ? '' : ' Los demás sí se marcan.' }}</p>
        }
      }
      <div class="cal-dlg-actions">
        <button pButton type="button" class="p-button-text p-button-secondary" (click)="pagarVisible = false">Cancelar</button>
        <button pButton type="button" [disabled]="!pagarLista().length || saving()" [loading]="saving()" (click)="confirmPagar()">{{ pagarLista().length === 1 ? 'Marcar pagado' : 'Marcar ' + pagos(pagarLista().length) }}</button>
      </div>
    </p-dialog>

    <!-- [PGP.70] Quitar un pago del día. Era la ✕ de la fila con UN clic, sin deshacer: se perdía la
         preparación (método y cuentas) y, para volver a pagarlo, había que buscar y agregar sus facturas
         otra vez. Si lo que cambia es la fecha, «Mover a otro día» conserva la preparación. -->
    <p-dialog [visible]="!!quitarObjetivo()" (visibleChange)="$event || quitarObjetivo.set(null)" [modal]="true" header="Quitar del día" [style]="{ width: '30rem' }">
      @if (quitarObjetivo(); as a) {
        <p class="cal-dlg-p"><strong>{{ allocationTitle(a) }}</strong> · <span class="comm-num">{{ money(a.amount_assigned) }}</span></p>
        <p class="cal-dlg-hint">{{ a.items.length === 1 ? 'Su factura regresa' : 'Sus ' + a.items.length + ' facturas regresan' }} a lo que se debe. Para pagarlo otro día habría que volver a agregar{{ a.items.length === 1 ? 'la' : 'las' }} con «Agregar facturas».</p>
        @if (prepared(a)) {
          <p class="cal-dlg-hint cal-habito-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Se pierde su preparación: {{ comoSale(a).texto }}. Si sólo cambia la fecha, muévelo: conserva método y cuentas.</p>
        }
        @if (numero(a.discount_total) > 0) {
          <!-- [PGP.91] El descuento al pagar vive en la factura del pago: quitar el pago lo borra; moverlo, no. -->
          <p class="cal-dlg-hint cal-habito-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Se pierde su descuento al pagar (−{{ money(a.discount_total) }}): si lo vuelves a armar hay que capturarlo otra vez. Moverlo a otro día lo conserva.</p>
        }
        <div class="cal-dlg-actions">
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="quitarObjetivo.set(null)">Cancelar</button>
          <button pButton type="button" class="p-button-outlined p-button-secondary" [disabled]="saving()" (click)="quitarObjetivo.set(null); openReprogram(a)"><span class="pi pi-calendar" aria-hidden="true"></span>&nbsp;Mover a otro día</button>
          <button pButton type="button" class="p-button-danger" [disabled]="saving()" [loading]="saving()" (click)="confirmarQuitar()">Quitar del día</button>
        </div>
      }
    </p-dialog>

    <!-- [PGP.113] AUTORIZAR UN PAGO. Es una firma con dinero: se confirma viendo a quién, cuánto, cómo sale y de
         qué día; lo armó quién (la separación de funciones se dice, la Suite todavía no la impone). El tope del día
         lo revisa el servidor al autorizar y, si no cabe, dice por cuánto. -->
    <p-dialog [visible]="!!autorizarObjetivo()" (visibleChange)="$event || autorizarObjetivo.set(null)" [modal]="true" header="Autorizar el pago" [style]="{ width: '32rem' }">
      @if (autorizarObjetivo(); as a) {
        <p class="cal-dlg-p"><strong>{{ allocationTitle(a) }}</strong> · <span class="comm-num">{{ money(a.amount_assigned) }}</span></p>
        <!-- [PGP.147] Antes de autorizar, lo que lleva de más (caso Mondelez: salió completo con una nota ya aplicada).
             Auditoría 2026-11-18: va PRIMERO (era lo último del diálogo) y ofrece bajarlo antes de autorizar. -->
        @if (deMas(a); as dm) {
          <p class="cal-dlg-hint pg-it-sald"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ textoDeMas(dm) }}. Autorizado así, sale por {{ money(a.amount_assigned) }}; lo que se debe hoy es {{ money(numero(a.amount_assigned) - dm.de_mas) }}.</p>
        }
        <p class="cal-dlg-hint">{{ comoSale(a).texto || methodLabel(a.payment_method || '') }} · sale el {{ dayLong(diaDe(a)) }} · {{ documentos(a.items) }}@if (numero(a.discount_total) > 0) { · con {{ money(a.discount_total) }} de descuento }.</p>
        <!-- [PGP.218] Antes de la firma, si su cuenta de origen cubre este pago y los cargos que el banco cobra solo. -->
        @if (avisoDeCuenta(a, a.bank_account_id); as av) {
          <p class="cal-dlg-hint" [class.cal-habito-nm]="av.mal"><i class="pi" [ngClass]="av.mal ? 'pi-exclamation-triangle' : 'pi-building-columns'" aria-hidden="true"></i> {{ av.texto }}</p>
        }
        @if (a.created_by) {
          <p class="cal-dlg-hint">Lo armó {{ a.created_by }}. Debe autorizarlo alguien distinto de quien lo armó o preparó; la Suite todavía no lo impide.</p>
        }
        <p class="cal-dlg-hint">Autorizado, ya no cambia: para corregirlo se le quita la autorización. Tiene que caber en el tope de su día.</p>
        <div class="cal-dlg-actions">
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="autorizarObjetivo.set(null)">Cancelar</button>
          @if (deMas(a); as dm) { @if (facturasEditables(a)) { @if (bajarA(a, dm); as meta) {
            <button pButton type="button" class="p-button-outlined p-button-secondary" [disabled]="saving()" (click)="autorizarObjetivo.set(null); ajustarAlSaldo(a)"
                    [attr.aria-label]="'Bajar a ' + money(meta) + ' antes de autorizar el pago de ' + allocationTitle(a)">Bajar a {{ money(meta) }}</button>
          } } }
          <button pButton type="button" [disabled]="saving()" [loading]="saving()" (click)="autorizar()"><span class="pi pi-verified" aria-hidden="true"></span>&nbsp;Autorizar este pago</button>
        </div>
      }
    </p-dialog>

    <!-- [PGP.113] Quitarle la autorización a un pago que todavía no sale: queda en sus notas quién y por qué. -->
    <p-dialog [visible]="!!quitarAutObjetivo()" (visibleChange)="$event || quitarAutObjetivo.set(null)" [modal]="true" header="Quitar la autorización" [style]="{ width: '30rem' }">
      @if (quitarAutObjetivo(); as a) {
        <p class="cal-dlg-p"><strong>{{ allocationTitle(a) }}</strong> · <span class="comm-num">{{ money(a.amount_assigned) }}</span></p>
        <p class="cal-dlg-hint">Regresa a «Por autorizar» y ya se puede cambiar. Lo autorizó {{ a.authorized_by || '—' }}.</p>
        <label class="cal-dlg-hint" for="pg-quitar-aut">Por qué (queda en sus notas)</label>
        <input pInputText id="pg-quitar-aut" class="w-full" [(ngModel)]="quitarAutMotivo" placeholder="Opcional" />
        <div class="cal-dlg-actions">
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="quitarAutObjetivo.set(null)">Cancelar</button>
          <button pButton type="button" class="p-button-outlined p-button-secondary" [disabled]="saving()" [loading]="saving()" (click)="quitarAutorizacion()">Quitar la autorización</button>
        </div>
      }
    </p-dialog>

    <!-- [PGP.92] Quitar UNA factura del pago. El pago, su orden y su preparación se quedan; la factura
         regresa a lo que se debe. Se confirma como la ✕ del renglón (PGP.70): las ✕ del desglose quedan
         cerca una de otra y no hay deshacer. -->
    <p-dialog [visible]="!!quitarFacturaObjetivo()" (visibleChange)="$event || quitarFacturaObjetivo.set(null)" [modal]="true" header="Quitar una factura del pago" [style]="{ width: '30rem' }">
      @if (quitarFacturaObjetivo(); as q) {
        <p class="cal-dlg-p"><strong>{{ nombreFactura(q.it) }}</strong> · {{ branchLabel(q.it.branch_code) }} · <span class="comm-num">{{ money(q.it.applied_amount) }}</span></p>
        <!-- Una factura que el ERP ya no debe NO regresa a la deuda: la deuda sólo trae lo pendiente. -->
        <p class="cal-dlg-hint">@if (q.it.kepler_saldada) {<span>El ERP ya no la debe: sale del pago y no regresa a la deuda.</span>} @else {<span>Regresa a lo que se debe.</span>} El pago de {{ allocationTitle(q.a) }} sigue en el día con {{ facturas(q.a.items.length - 1) }} por <b class="comm-num">{{ money(restaDelPago(q.a, q.it)) }}</b>@if (prepared(q.a)) {<span>, y conserva su preparación</span>}.</p>
        @if (numero(q.it.discount_amount) > 0) {
          <!-- [PGP.91] Quitar la factura borra su descuento al pagar: volver a agregarla la trae completa. -->
          <p class="cal-dlg-hint cal-habito-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Se pierde su descuento al pagar (−{{ money(q.it.discount_amount) }}, {{ motivosDe(q.it) }}): si la vuelves a agregar hay que capturarlo otra vez.</p>
        }
        <div class="cal-dlg-actions">
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="quitarFacturaObjetivo.set(null)">Cancelar</button>
          <button pButton type="button" class="p-button-danger" [disabled]="saving()" [loading]="saving()" (click)="confirmarQuitarFactura()">Quitar la factura</button>
        </div>
      }
    </p-dialog>

    <!-- [PGP.91] Descuento al pagar de UNA factura del pago. El proveedor lo concede al pagar: se transfiere
         el NETO, lo que este pago cubre de la factura queda CUBIERTO (neto + descuento; con «Agregar con otro
         importe» es sólo una parte) y no se vuelve a ofrecer; la nota de crédito
         la emite el proveedor después en Kepler. Lo cubierto no cambia aquí: baja lo que sale del banco. -->
    <p-dialog [visible]="!!descObjetivo()" (visibleChange)="$event || cerrarDescuento()" [modal]="true" header="Descuento al pagar" [style]="{ width: '32rem' }">
      @if (descObjetivo(); as t) {
        <p class="cal-dlg-p"><strong>{{ nombreFactura(t.it) }}</strong> · {{ branchLabel(t.it.branch_code) }} · {{ allocationTitle(t.a) }}</p>
        <p class="cal-dlg-hint">Se transfiere el neto y lo que este pago cubre de la factura queda cubierto (neto + descuento): no se vuelve a ofrecer. La nota de crédito del descuento la emite el proveedor después en Kepler. El % va sobre lo que este pago cubre de la factura, con IVA.</p>
        <!-- R4: los datos no detectan una nota de crédito ya aplicada a ESTE descuento; se dice antes de capturar. -->
        <p class="cal-dlg-hint cal-habito-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Si Kepler ya trae la nota de crédito de este descuento, no lo captures aquí: se descontaría dos veces.</p>
        <!-- [PGP.120] El anticipo no es un descuento del proveedor: es dinero que ya salió. Se dice qué pasa con él. -->
        @if (descConAnticipo()) {
          <p class="cal-dlg-hint"><i class="pi pi-replay" aria-hidden="true"></i> El anticipo ya salió del banco: se resta de lo que se transfiere y Cuentas por pagar lo aplica en Kepler contra esta factura. Queda apartado para que no se use en otro pago.</p>
        }
        @if (descAnticipoAviso(); as av) {
          <p class="cal-dlg-hint cal-habito-nm" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ av }}</p>
        }
        <!-- [PGP.101] Varios descuentos (pronto pago + volumen): los ya agregados, cada uno con su importe y su ✕;
             abajo se captura el siguiente. Cada % va sobre lo cubierto; uno en cascada se captura en pesos. -->
        @if (descLineas().length) {
          <ul class="pg-dsc-l" aria-label="Descuentos agregados">
            @for (l of descLineas(); track $index) {
              <li>
                <span>{{ rotuloRenglon(l) }}</span>
                <span class="comm-num">−{{ money(l.amount) }}</span>
                <button pButton type="button" class="p-button-sm p-button-text p-button-secondary pg-x" [disabled]="saving()"
                        [attr.aria-label]="'Quitar ' + rotuloRenglon(l)" (click)="quitarRenglonDescuento($index)"><span class="pi pi-times" aria-hidden="true"></span></button>
              </li>
            }
          </ul>
          <p class="cal-dlg-hint">Cada % va sobre lo que este pago cubre de la factura. Si el proveedor aplica uno sobre lo ya descontado (en cascada), captúralo en pesos.</p>
        }
        <label class="cal-dlg-label" for="cal-dsc-mot">{{ descLineas().length ? 'Otro descuento (opcional)' : 'Motivo' }}</label>
        <p-select appendTo="body" inputId="cal-dsc-mot" [options]="descuentoOpts" [ngModel]="descMotivo() === 'ninguno' ? null : descMotivo()" (ngModelChange)="elegirMotivoDescuento($event)"
                  optionLabel="label" optionValue="value" placeholder="Elige el motivo" [fluid]="true" class="cal-dlg-sel" />
        @if (descMotivo() === 'pronto_pago') {
          <!-- [PGP.30] De dónde salió lo precargado: la tasa OBSERVADA, nunca la pactada (D2). -->
          @if (t.it.pronto_tasa == null) {
            <p class="cal-dlg-hint cal-habito">Sin descuento medido para esta factura: captura el que te dio.</p>
          } @else {
            <p class="cal-dlg-hint cal-habito"><i class="pi pi-history" aria-hidden="true"></i>
              @if (descSugerida()) {<span>Sugerido: </span>} @else {<span>Lo observado: </span>}<b>{{ pct(t.it.pronto_tasa) }}</b> es lo que este proveedor de hecho nos descontó en los últimos 12 meses (observado, no pactado). Confírmalo con el proveedor.</p>
            @if (t.it.pronto_estado === 'fuera_de_ventana') {
              <p class="cal-dlg-hint cal-habito-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Ya se pasó la ventana observada@if (t.it.pronto_fecha_limite) {<span> (cerraba el {{ shortDate(t.it.pronto_fecha_limite) }})</span>}. No está perdido, pero confirma que todavía lo da.</p>
            }
          }
        }
        <div class="pg-dsc-campos">
          <div>
            <label class="cal-dlg-label" for="cal-dsc-pct">Porcentaje (%)</label>
            <input id="cal-dsc-pct" pInputText type="text" inputmode="decimal" autocomplete="off" class="cal-dlg-full comm-num"
                   [ngModel]="descModo() === 'tasa' ? descPct() : (descCuenta().tasa ? (descCuenta().tasa! * 100).toFixed(2) : '')"
                   (ngModelChange)="descModo.set('tasa'); descPct.set($event); descPesos.set(''); descSugerida.set(false)" />
          </div>
          <div>
            <label class="cal-dlg-label" for="cal-dsc-mxn">o en pesos</label>
            <input id="cal-dsc-mxn" pInputText type="text" inputmode="decimal" autocomplete="off" class="cal-dlg-full comm-num"
                   [ngModel]="descModo() === 'pesos' ? descPesos() : (descCuenta().descuento > 0 ? descCuenta().descuento.toFixed(2) : '')"
                   (ngModelChange)="descModo.set('pesos'); descPesos.set($event); descPct.set(''); descSugerida.set(false)" />
          </div>
        </div>
        @if (descMotivo() === 'otro') {
          <label class="cal-dlg-label" for="cal-dsc-nota">Detalle (obligatorio con «Otro»)</label>
          <input id="cal-dsc-nota" pInputText type="text" autocomplete="off" class="cal-dlg-full" [ngModel]="descNota()" (ngModelChange)="descNota.set($event)" />
        }
        <p class="pg-dlg-cap" aria-live="polite">Este pago cubre <b class="comm-num">{{ money(descCubierto()) }}</b> − {{ descLineas().length || descEditorVacio() ? 'descuentos' : 'descuento' }} <b class="comm-num">{{ money(descTotal()) }}</b> = se transfieren <b class="comm-num">{{ money(descCubierto() - descTotal()) }}</b>.@if (descFaltaGuardar(); as f) {<span> {{ f }}</span>}</p>
        <!-- [PGP.101] Agregar el siguiente: el que se está capturando pasa a la lista y el editor queda libre. -->
        <button pButton type="button" class="p-button-sm p-button-text p-button-secondary pg-dsc-mas" [disabled]="descEditorVacio() || !!descFaltaGuardar() || descLineas().length >= 4 || saving()"
                (click)="agregarOtroDescuento()"><span class="pi pi-plus" aria-hidden="true"></span>&nbsp;Agregar otro descuento</button>
        <div class="cal-dlg-actions">
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="cerrarDescuento()">Cancelar</button>
          @if (numero(t.it.discount_amount) > 0) {
            <button pButton type="button" class="p-button-outlined p-button-secondary" [disabled]="saving()" (click)="guardarDescuento(true)"
                    [attr.aria-label]="'Quitar todos los descuentos al pagar de ' + nombreFactura(t.it)">{{ lineasDe(t.it).length > 1 ? 'Quitar los descuentos' : 'Quitar el descuento' }}</button>
          }
          <button pButton type="button" [disabled]="!!descFaltaGuardar() || saving()" [loading]="saving()" (click)="guardarDescuento(false)">Guardar</button>
        </div>
      }
    </p-dialog>

    <!-- [PGP.51] Quitar lo que el ERP ya no debe: qué sale, completo o en parte, antes de apretar. -->
    <p-dialog [visible]="saldadasVisible()" (visibleChange)="saldadasVisible.set($event)" [modal]="true" header="Quitar lo que el ERP ya no debe" [style]="{ width: '34rem' }">
      <p class="cal-dlg-p">De lo comprometido hoy, el ERP ya no debe <b class="comm-num">{{ money(saldadasDelDiaTotal()) }}</b>: se pagó por fuera o tiene nota de crédito, y marcarlo pagado fallaría.</p>
      <ul class="pg-dlg-list">
        @for (a of saldadasDelDia(); track a.id) {
          <li><span>{{ allocationTitle(a) }} <span class="pg-dlg-a">{{ noSePuedePagar(a) ? 'sale del día' : 'pierde ' + a.kepler_saldadas + ' de sus ' + a.items.length + ' facturas' }}</span></span><b class="comm-num">{{ money(a.kepler_saldadas_importe) }}</b></li>
        }
      </ul>
      <p class="cal-dlg-hint">Es la misma ✕ de cada fila, para todos a la vez. Lo que sí se debe se queda en el día.</p>
      <div class="cal-dlg-actions">
        <button pButton type="button" class="p-button-text p-button-secondary" (click)="saldadasVisible.set(false)">Cancelar</button>
        <button pButton type="button" [loading]="saving()" [disabled]="saving() || !saldadasDelDia().length" (click)="quitarTodoLoSaldado()">Quitar {{ money(saldadasDelDiaTotal()) }}</button>
      </div>
    </p-dialog>

    <!-- Dialog: el pago rebotó. Marca y mueve en UN paso: eran dos acciones en dos lugares. -->
    <p-dialog [(visible)]="reboteVisible" [modal]="true" header="El pago rebotó" [style]="{ width: '26rem' }">
      @if (reboteAllocation; as a) {
        <p class="cal-dlg-p"><strong>{{ allocationTitle(a) }}</strong> · {{ money(a.amount_assigned) }}</p>
        <!-- [PGP.260] Ya pagado: primero lo que la Suite ve en el banco y en Kepler; el formulario, sólo si se puede marcar. -->
        @if (a.status === 'executed') {
          <div aria-live="polite">
            @if (reboteVistaEstado() === 'cargando') {
              <p class="cal-dlg-hint">Buscando la devolución en el banco…</p>
            } @else if (reboteVistaEstado() === 'error') {
              <p class="cal-dlg-p" role="alert">No se pudo revisar el banco: {{ reboteVistaError() }}</p>
            } @else if (reboteVista(); as v) {
              <!-- [PGP.260] R1.4: se marcó con su PDF: la persona confirma que ésta es su salida antes de marcarlo. -->
              @if (v.salida_del_comprobante; as s) {
                <p class="cal-dlg-p">Salió del banco el {{ dayLong(s.fecha) }}: «{{ s.concepto || 'sin concepto' }}».</p>
              }
              @if (v.deposito; as dep) {
                <!-- [PGP.260] R1.3: se mandó a otra cuenta y lo devolvieron: el banco lo registra como un abono cualquiera. -->
                <p class="cal-dlg-p">El banco no lo marca como devuelto, pero {{ dep.opciones.length === 1 ? 'entró un depósito' : 'entraron ' + dep.opciones.length + ' depósitos' }} por ese mismo importe en la misma cuenta.</p>
                @if (dep.motivo_no) {
                  <p class="cal-dlg-p"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ dep.motivo_no }}</p>
                }
              } @else if (v.motivo_no) {
                <p class="cal-dlg-p"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ v.motivo_no }}</p>
              } @else {
                @if (v.devolucion; as d) {
                  <p class="cal-dlg-p">El banco lo devolvió el {{ dayLong(d.fecha) }}: «{{ d.concepto || 'sin concepto' }}».</p>
                }
                <p class="cal-dlg-p">{{ v.kepler.documento ? 'Ya está cancelado en Kepler: X-D-26 ' + v.kepler.documento + '.' : 'La Suite no ligó un X-D-26 a este pago, y no ve uno vivo de sus facturas.' }} Al marcarlo, deja de contar como pagado.</p>
                @if (v.cuenta_cancelada) {
                  <p class="cal-dlg-hint cal-habito-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> El banco dice que la cuenta destino está cancelada: el pago movido queda sin ella, para que lo prepares con otra.</p>
                }
              }
            }
          </div>
        }
      }
      @if (reboteSePuede()) {
        @if (rebotePorDeposito()) {
          <label class="cal-dlg-label" for="cal-reb-dep">Depósito con el que regresó</label>
          <p-select appendTo="body" inputId="cal-reb-dep" [options]="reboteDepositoOpts()" [(ngModel)]="reboteDepositoId" optionLabel="label" optionValue="value" placeholder="Elige el depósito" [fluid]="true" class="cal-dlg-sel" />
          @if (reboteDeposito(); as d) { <p class="cal-dlg-hint">Lo mandó: <b>{{ d.contraparte || 'el banco no dice quién' }}</b>.</p> }
          <label class="cal-dlg-label" for="cal-reb-que">Qué pasó</label>
          <input pInputText type="text" id="cal-reb-que" [(ngModel)]="reboteDetail" placeholder="Se mandó a otra cuenta y lo devolvieron" class="cal-dlg-full" autocomplete="off" />
          @if (reboteDepositoFaltan() > 0) { <p class="cal-dlg-hint">Faltan {{ reboteDepositoFaltan() }} letras.</p> }
        }
        <!-- Ya pagado: el motivo lo dice el banco (no se pregunta lo que la Suite ya sabe). -->
        @if (reboteAllocation?.status !== 'executed') {
          <label class="cal-dlg-label" for="cal-reb-reason">Por qué rebotó</label>
          <p-select appendTo="body" inputId="cal-reb-reason" [options]="reboteReasonOpts" [(ngModel)]="reboteReason" optionLabel="label" optionValue="value" placeholder="Motivo" [fluid]="true" class="cal-dlg-sel" />
          @if (reboteReason === 'otro') {
            <input pInputText type="text" [(ngModel)]="reboteDetail" placeholder="Detalle (obligatorio)" class="cal-dlg-full" aria-label="Detalle del motivo" />
          }
        }
        <label class="cal-dlg-label" for="cal-reb-date">Pagarlo el</label>
        <input id="cal-reb-date" type="date" [(ngModel)]="reboteDate" [min]="todayIso" class="cal-date-input cal-dlg-full" />
        <p class="cal-dlg-hint">Se marca como rebotado y se mueve a ese día con la misma preparación{{ reboteVista()?.cuenta_cancelada || rebotePorDeposito() ? ', menos la cuenta destino' : '' }}. Si todavía no sabes cuándo, borra la fecha: queda rebotado en este día.</p>
        <div class="cal-dlg-actions">
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="reboteVisible = false">Cancelar</button>
          <button pButton type="button" [disabled]="saving() || !reboteReason || (reboteReason === 'otro' && !reboteDetail.trim()) || (rebotePorDeposito() && (!reboteDepositoId || reboteDepositoFaltan() > 0))" [loading]="saving()" (click)="confirmRebote()">{{ reboteDate ? 'Mover al ' + dayLong(reboteDate) : 'Marcar que rebotó' }}</button>
        </div>
      } @else {
        <div class="cal-dlg-actions">
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="reboteVisible = false">Cerrar</button>
          @if (reboteAllocation && reboteVistaEstado() !== 'cargando') {
            <button pButton type="button" class="p-button-outlined p-button-secondary" (click)="cargarVistaRebote(reboteAllocation)">Revisar otra vez</button>
          }
        </div>
      }
    </p-dialog>

    <!-- [PGP.262] El banco dice que ya salió. El servidor deja seguir desde [PGP.199] diciendo por qué esa salida no es
         de este pago, pero ninguna pantalla lo ofrecía: el mensaje mandaba a pedírselo a Sistemas, que tampoco tenía
         dónde hacerlo. Acá se sigue, con el motivo escrito, y queda en el historial del pago. -->
    <p-dialog [visible]="!!salioObjetivo()" (visibleChange)="$event || salioObjetivo.set(null)" [modal]="true" header="El banco dice que ya salió" [style]="{ width: '32rem', maxWidth: 'calc(100vw - 2rem)' }">
      @if (salioObjetivo(); as s) {
        <p class="cal-dlg-p"><strong>{{ s.titulo }}</strong></p>
        <p class="cal-dlg-hint">{{ s.loQueSeVio }}</p>
        <label class="cal-dlg-label" for="cal-salio-motivo">Por qué esa salida no es de este pago</label>
        <input pInputText type="text" id="cal-salio-motivo" class="cal-dlg-full" [(ngModel)]="salioMotivo" placeholder="De qué pago es esa salida" />
        <p class="cal-dlg-hint">@if (salioFaltan() > 0) {<span>Faltan {{ salioFaltan() }} letras.</span>} @else {<span>Queda en el historial del pago con tu nombre.</span>}</p>
        <div class="cal-dlg-actions">
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="salioObjetivo.set(null)">Cancelar</button>
          <button pButton type="button" class="p-button-danger" [disabled]="!salioMotivoValido() || saving()" [loading]="saving()" (click)="seguirAunqueSalio()">{{ s.boton }}</button>
        </div>
      }
    </p-dialog>

    <!-- [PGP.257] Desbloquear a mano una factura «por confirmar»: vive en su componente (los estilos de la página pasaban el presupuesto). -->
    <app-calendario-liberar-corte-dialog (liberada)="alLiberar($event)" (irAlPago)="irAlPagoDeLaCopia($event)" />
    <!-- [PGP.263] R3: el pago que el banco marcó pagado con una comisión o una compra con tarjeta vuelve a pendiente. -->
    <app-no-era-esta-salida-dialog (regresado)="alRegresarPago($event)" />

    <!-- Dialog: reprogramar -->
    <p-dialog [(visible)]="reprogramVisible" [modal]="true" header="Mover a otro día" [style]="{ width: '26rem' }">
      <!-- [PGP.48] Uno o varios: los pagos de un día que ya pasó se mueven juntos. -->
      @if (reprogramTodos.length > 1) {
        <p class="cal-dlg-p">Se mueven <b>{{ pagos(reprogramTodos.length) }}</b> por <b class="comm-num">{{ money(reprogramTotal()) }}</b>, con su misma preparación.</p>
        <!-- [PGP.50] Cuáles: mover N pagos sin decir cuáles es firmar a ciegas. -->
        <ul class="pg-dlg-list">
          @for (a of reprogramTodos; track a.id) {
            <li><span><span class="comm-num pg-dlg-fol">{{ a.priority_rank ?? '—' }}</span> {{ allocationTitle(a) }}@if (reprogramDestinos) { <span class="pg-dlg-a">→ {{ dayShort(fechaDeMover(a)) }}</span> }@if (prontoAlMover(a); as p) { <span class="pg-dlg-pronto">{{ textoPronto(p) }}</span> }</span><b class="comm-num">{{ money(a.amount_assigned) }}</b></li>
          }
        </ul>
      } @else if (reprogramTodos[0]; as a) {
        <p class="cal-dlg-p"><strong>{{ allocationTitle(a) }}</strong> · {{ money(a.amount_assigned) }}@if (reprogramDestinos) { → {{ dayLong(fechaDeMover(a)) }} }@if (prontoAlMover(a); as p) { <span class="pg-dlg-pronto">{{ textoPronto(p) }}</span> }</p>
      }
      <!-- [PGP.73] Lo que cuesta mover: mover N pagos sin decir qué descuento se deja pasar es firmar a ciegas.
           La ventana es OBSERVADA, no pactada (contrato PGP.36): por eso «deja pasar», como en la fila. -->
      @if (prontoAlMoverTotal(); as s) {
        <p class="cal-dlg-hint cal-habito-nm"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
          <!-- [PGP.91] D3: lo CAPTURADO no se deja pasar (viaja con el pago); sólo lo estimado. Se nombran aparte. -->
          @if (s.deja) {
            @if (s.estimado > 0) { {{ s.nEst === 1 ? 'Uno deja' : s.nEst + ' dejan' }} pasar <b class="comm-num">{{ money(s.estimado) }}</b> de pronto pago ({{ s.nombresEst }}): su ventana cierra antes del día al que van. }
            @if (s.capturado > 0) { <b class="comm-num">{{ money(s.capturado) }}</b> de descuento ya capturado viaja con {{ s.nCap === 1 ? 'el pago' : 'sus pagos' }} ({{ s.nombresCap }}): confirma con el proveedor que lo respeta. }
          } @else {
            @if (s.estimado > 0) { {{ s.nEst === 1 ? 'Uno trae' : s.nEst + ' traen' }} <b class="comm-num">{{ money(s.estimado) }}</b> de pronto pago ({{ s.nombresEst }}), que se deja pasar si salen después de la fecha que dice cada uno. }
            @if (s.capturado > 0) { <b class="comm-num">{{ money(s.capturado) }}</b> de descuento ya capturado viaja con {{ s.nCap === 1 ? 'el pago' : 'sus pagos' }} ({{ s.nombresCap }}): si sale después de la fecha que dice, confirma con el proveedor que lo respeta. }
          }
        </p>
      }
      @if (reprogramDestinos) {
        <!-- [PGP.50] Repartidos por la propuesta del exceso: cada uno al primer día que le cabe. -->
        <p class="cal-dlg-hint">Cada pago va al primer día siguiente que todavía tiene espacio en su tope. Para elegir otra fecha, muévelo desde su fila.</p>
      } @else {
        <label class="cal-dlg-label" for="cal-rep-date">Nueva fecha</label>
        <input id="cal-rep-date" type="date" [min]="todayIso" [(ngModel)]="reprogramDate" class="cal-date-input cal-dlg-full" />
        <!-- [PGP.73] Con una sola fecha para todos, el día destino puede quedar excedido: se dice antes de mover. -->
        @if (destinoTope(); as dt) { <p class="cal-dlg-hint pg-dlg-destino" [class.cal-habito-nm]="dt.mal" role="status">{{ dt.texto }}</p> }
      }
      <label class="cal-dlg-label" for="cal-rep-reason">Motivo</label>
      <p-select appendTo="body" inputId="cal-rep-reason" [options]="reprogramReasonOpts" [(ngModel)]="reprogramReason" optionLabel="label" optionValue="value" placeholder="Motivo" [fluid]="true" class="cal-dlg-sel" />
      @if (reprogramReason === 'otro') {
        <input pInputText type="text" [(ngModel)]="reprogramReasonDetail" placeholder="Detalle (obligatorio)" class="cal-dlg-full" aria-label="Detalle del motivo" />
      }
      <div class="cal-dlg-actions"><button pButton type="button" class="p-button-text p-button-secondary" (click)="reprogramVisible = false">Cancelar</button><button pButton type="button" (click)="confirmReprogram()" [loading]="saving()" [disabled]="!reprogramValido()">@if (reprogramDestinos) { Mover {{ reprogramTodos.length === 1 ? 'el pago' : 'los ' + reprogramTodos.length }} } @else if (reprogramDate) { Mover al {{ dayLong(reprogramDate) }} } @else { Mover }</button></div>
    </p-dialog>
  `,
  styles: [`
    :host { display:block; }
    /* ══ [PGP.15] PRESUPUESTO DE COLOR (regla del PM, 2026-10-26: «la menor cantidad de colores
       innecesarios»). Medido antes: 44 elementos con color en TRES tonos -naranja, ambar y verde-
       cumpliendo 16 papeles distintos (dia elegido, punto de hoy, paso activo, paso hecho, barra,
       «falta», avisos, pie de la cola...). Cuando todo pide atencion, nada la tiene.
       Ahora:  neutro por default · naranja (--action) SOLO en el boton principal ·
               rojo (--bad) SOLO para lo que esta mal (rebote, tope excedido).
       El estado lo dicen la palabra y el icono, no el tono (regla #5 y forced-colors). ══ */
    /* [PGP.61] sp-3 → sp-2: el marco (migas, pestañas, semana) se llevaba ~24 % del alto antes del veredicto. */
    /* [PGP.66] Con lo secundario en paneles, la pantalla recupera aire (Edgar: «todo está muy compactado y junto»). */
    .cal-page { gap:var(--sp-4); padding-bottom:var(--sp-3); }
    .cal-date-input { padding:var(--sp-1) var(--sp-2); border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); color:var(--text-main); font-size:var(--fs-sm); }
    .cal-muted { color:var(--text-faint); }
    .cal-neg, .cal-bad-txt { color:var(--bad-soft-fg); }
    /* [PGP.19] Tres tonos con UN significado cada uno (y siempre con su palabra al lado): ámbar = falta
       algo que destraba el día · verde = listo o hecho · rojo = algo está mal. El naranja es sólo del
       botón principal. Tonos «soft»: pasan AA en texto chico en los dos modos. */
    /* El ámbar va en PASTILLA (fondo + texto): en claro el texto ámbar solo (#92400E) se lee naranja y se
       confunde con el botón principal; con su fondo se lee amarillo y pasa AA. */
    .cal-warn-txt { color:var(--warn-soft-fg); background:var(--warn-soft-bg); border-radius:var(--r-pill); padding:0 6px; }
    .cal-ok-txt { color:var(--ok-soft-fg); }
    .cal-check { display:flex; align-items:center; gap:var(--sp-1); font-size:var(--fs-sm); color:var(--text-muted); white-space:nowrap; }
    :host ::ng-deep .cal-sel { width:9rem; }
    .cal-benef { font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:flex; align-items:center; gap:var(--sp-1); color:var(--text-main); }
    /* Sucursal = centro de costo: texto, no chip. */
    .cal-suc { display:inline; font-size:var(--fs-sm); font-weight:600; color:var(--text-main); margin-right:var(--sp-1); }
    /* [PGP.12] La referencia del proveedor: monoespaciada porque se coteja contra un papel. */
    .cal-ref { font-family:var(--font-mono); font-size:var(--fs-sm); color:var(--text-muted); margin-left:var(--sp-1); }
    .cal-ref::before { content:'· '; }
    .cal-empty { text-align:center; color:var(--text-muted); padding:var(--sp-4); white-space:normal; margin:0; }
    .cal-notes { display:block; font-size:var(--fs-sm); color:var(--text-faint); margin-top:var(--sp-1); }
    /* [TP.20.5] La factura es un enlace a su ficha: sin color en reposo; subrayado al pasar y al foco. */
    .cal-reflink { border:0; background:transparent; color:inherit; cursor:pointer; padding:0; font:inherit; text-align:left; }
    .cal-reflink:hover { text-decoration:underline; }
    .cal-reflink:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; border-radius:var(--r-sm); }
    /* [TP.20.4] Pronto pago: lo urgente se marca con PESO e icono (rayo), no con ambar. */
    .cal-pp { display:inline-flex; align-items:center; gap:.25rem; margin-left:var(--sp-1); font-size:var(--fs-sm); color:var(--text-muted); }
    .cal-pp-urge { color:var(--text-main); font-weight:700; }
    /* [PGP.14] El credito a favor sin aplicar. Toma color de aviso porque es dinero NUESTRO que
       se puede perder pagando de mas, y lleva icono Y palabra: el color nunca es unico portador
       (regla #5 de DESIGN.md, y lo unico que sobrevive a forced-colors). */
    .pg-favor { display:inline-flex; align-items:center; gap:4px; margin-left:var(--sp-1);
      font-size:var(--fs-sm); font-weight:700; color:var(--warn-soft-fg); }
    /* [PGP.17] El aviso es un BOTON: dice cuanto, y abre de que tipo y de que documento. */
    .pg-favor-btn { border:0; background:transparent; cursor:pointer; font:inherit; font-size:var(--fs-sm);
      font-weight:700; color:var(--warn-soft-fg); padding:0 2px; border-radius:var(--r-sm); }
    .pg-favor-btn:hover { text-decoration:underline; }
    .pg-favor-btn:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    /* [PGP.21] La evidencia de la factura. Tres estados y NINGUNO depende solo del color:
       cada uno lleva su icono y su texto, que es lo que exige el modo de alto contraste. */
    /* [PGP.49] margin-left: el aviso salia pegado a la referencia del proveedor («2034ⓘ sin factura»). */
    .pg-ev { display:inline-flex; align-items:center; gap:var(--sp-1); font-size:var(--fs-sm); margin-left:var(--sp-2); }
    /* [PGP.51] Era --action: el naranja es SOLO del boton principal, y este enlace salia en cada renglon
       con PDF (5 en la primera pantalla del 3-nov, compitiendo con «Mover 6 pagos»). */
    .pg-ev-pdf { border:0; background:transparent; cursor:pointer; font:inherit; font-size:var(--fs-sm);
      color:var(--text-main); font-weight:600; padding:0; text-align:left; }
    .pg-ev-pdf:hover { text-decoration:underline; }
    .pg-ev-pdf:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    .pg-ev-uuid { color:var(--fg-2); }
    .pg-ev-no { color:var(--fg-3); }
    /* [PGP.32] La disputa NO se atenúa como la deducción: una contradicción entre el ERP y el
       SAT es trabajo de alguien, no una nota al pie. Sin fondo ni borde: pesa por color y peso,
       que es lo que §Q.5 pide, y no agrega una caja más al renglón. */
    .pg-ev-dis { color:var(--warn-soft-fg); font-weight:600; }
    /* El cajon del desglose. Lo PENDIENTE lleva el peso; lo ya aplicado es contexto. */
    /* [PGP.156] minmax(0,1fr): ningún hijo puede ensanchar la columna más allá del cajón. */
    .pg-cr { display:grid; grid-template-columns:minmax(0, 1fr); gap:var(--sp-2); }
    .pg-cr-tot { display:flex; flex-wrap:wrap; gap:var(--sp-1) var(--sp-3); padding:var(--sp-2) var(--sp-3);
      border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--surface-2); font-size:var(--fs-sm); }
    .pg-cr-tot b { color:var(--text-main); font-weight:700; }
    .pg-cr-h { font-size:var(--fs-xs); font-weight:700; text-transform:uppercase; letter-spacing:.04em;
      color:var(--text-muted); margin:var(--sp-2) 0 0; }
    .pg-cr-row { display:grid; grid-template-columns:minmax(0, 1fr) auto; gap:var(--sp-2); align-items:center;
      padding:var(--sp-2) var(--sp-3); border:1px solid var(--border-color); border-radius:var(--r-sm); }
    .pg-cr-row.is-pend { border-left:3px solid var(--warn-fg); }
    .pg-cr-main { display:flex; flex-direction:column; min-width:0; }
    /* Angular quita el espacio entre </b> y <span>: salía «Nota de créditoCanindo». */
    .pg-cr-row .pg-sub > b { margin-right:var(--sp-1); }
    .pg-cr-part { font-size:var(--fs-sm); color:var(--warn-soft-fg); }
    .pg-cr-ok { display:flex; align-items:center; gap:6px; font-size:var(--fs-sm); color:var(--ok-soft-fg); margin:0; }
    .pg-cr-decl { display:flex; gap:var(--sp-2); font-size:var(--fs-sm); color:var(--text-muted);
      border-top:1px solid var(--border-color); padding-top:var(--sp-2); margin:var(--sp-2) 0 0; }
    .pg-cr-decl > span { min-width:0; }
    .pg-cr-decl b { color:var(--text-main); }
    /* [PGP.16] El costo de adelantar: terciario a proposito. Es un dato para decidir, no una
       alarma -la propuesta ya no adelanta nada por su cuenta-. */
    .pg-pronto-no { display:inline-flex; align-items:center; gap:4px; margin-left:var(--sp-1);
      font-size:var(--fs-sm); color:var(--text-muted); }

    /* ══ [PGP.15] UNA PANTALLA: tira de dias arriba, veredicto compacto y dos paneles que llenan lo
       que queda (izquierda: agregar facturas; derecha: los pagos del dia). Medido antes a 1442×902: la
       pagina media 1,914 px en un panel de 814. ⛔ [PGP.14] @media y no @container: ningun ancestro
       declara container-type. ══ */

    /* ── Los dias por pagar: una tira ──────────────────────────────── */
    .pg-top { display:grid; grid-template-columns:minmax(0, 1fr); gap:4px; align-items:center;
      padding:0; }
    /* La semana y su resumen en UN renglon; las fichas abajo, a todo lo ancho (medido: lado a lado las fichas se enciman). */
    .pg-week { display:flex; align-items:center; gap:var(--sp-1) var(--sp-3); flex-wrap:wrap; min-width:0; }
    .pg-week-nav { display:flex; align-items:center; gap:2px; }
    /* [PGP.176] Mientras llega la semana pedida, la tira vieja se atenúa y no se toca: la etiqueta ya dice otra. */
    .pg-days.is-en-camino { opacity:.5; pointer-events:none; }
    :host ::ng-deep .pg-ico.p-button { padding:var(--sp-1); min-width:auto; }
    /* [PGP.176] min-height: con el dedo medía 39×28 (este padding le ganaba a la regla táctil); --tap-min es 0 con ratón. */
    :host ::ng-deep .pg-hoy.p-button { padding:var(--sp-1) var(--sp-2); font-size:var(--fs-xs); min-height:var(--tap-min); min-width:var(--tap-min); }
    .pg-days-ls { display:block; min-width:0; }
    /* Los 7 dias en una fila; si no caben, la FILA se desplaza de lado: la pantalla no crece. */
    .pg-days { display:flex; gap:var(--sp-1); overflow-x:auto; scroll-snap-type:x proximity; }
    .pg-day { all:unset; box-sizing:border-box; cursor:pointer; flex:1 1 0; min-width:10.5rem; display:grid; gap:1px;
      padding:3px var(--sp-2); border:1px solid transparent; border-radius:var(--r-sm); scroll-snap-align:start; }
    .pg-day:hover { background:var(--overlay-hover); }
    .pg-day:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    /* El dia elegido: fondo y borde del color del TEXTO, no naranja. El naranja es del boton principal. */
    .pg-day.is-sel { background:var(--overlay-selected); border-color:var(--text-main); box-shadow:inset 0 -2px 0 var(--text-main); }
    /* [PGP.60] Era opacity:.7, y eso aclaraba también el texto: «sin tope» quedaba en 3.62:1 (claro) y
       4.04:1 (oscuro), debajo del 4.5:1 de AA. Un día sin tope y sin pagos no se atenúa: se ANGOSTA
       (decía «sin tope · —» ocupando lo mismo que un día con 30 pagos). */
    .pg-day.is-vacio { flex:0 1 8rem; min-width:8rem; }
    .pg-day-t { display:flex; align-items:baseline; justify-content:space-between; gap:var(--sp-2); }
    .pg-day-n { font-size:var(--fs-sm); font-weight:700; text-transform:capitalize; color:var(--text-main); white-space:nowrap; }
    .pg-t { font-weight:400; color:var(--text-muted); font-size:var(--fs-sm); }
    .pg-day-amt { font-size:var(--fs-sm); font-weight:700; color:var(--text-main); white-space:nowrap; }
    .pg-day-l { font-weight:400; color:var(--text-muted); }
    .pg-day-b { display:flex; align-items:center; gap:4px; font-size:var(--fs-sm); color:var(--text-muted); line-height:1.3; white-space:nowrap; }
    .pg-day-b b { color:var(--text-main); font-weight:700; }
    .pg-day-b b.cal-bad-txt { color:var(--bad-soft-fg); }
    /* [PGP.60] «faltan N» con PESO, sin pastilla ámbar: el estándar §3.10 deja el color sólo para la
       acción principal y para lo que está mal. Eran 4 pastillas ámbar en la tira de la semana. */
    .pg-day-b b.cal-warn-txt { color:var(--text-main); background:none; padding:0; }
    .pg-day-b b.cal-ok-txt { color:var(--ok-soft-fg); }
    .pg-dot.is-work { background:var(--text-main); }
    .pg-dot.is-free { background:transparent; border:1px solid var(--text-muted); }
    .pg-rev-u { font-weight:400; color:var(--text-muted); }

    /* ── El veredicto, compacto: frase y boton; tope y avance lado a lado ── */
    .pg-lot { display:grid; gap:var(--sp-2); min-width:0; }
    .pg-vd { display:grid; gap:var(--sp-1); padding:var(--sp-1) 0; border-block:1px solid var(--border-color); }
    /* Rojo SOLO cuando algo esta mal. «Bien» y «falta» no llevan tono: lo dice la frase. */
    /* [PGP.77] Lo que está mal lo marca SÓLO el icono rojo junto a la frase: la barra lateral roja más
       el botón de color eran dos llamadas de atención para un mismo aviso («me desconcentra»). */
    .pg-vd-ico { color:var(--bad-soft-fg); margin-right:var(--sp-1); font-size:var(--fs-body); }
    .pg-vd-main { display:flex; align-items:center; gap:var(--sp-4); flex-wrap:wrap; }
    /* [PGP.77] Frase y explicacion en UN renglon cuando caben (Edgar, 2026-11-05: «necesita demasiado
       espacio»); si no caben, la explicacion baja sola. */
    .pg-vd-txt { flex:1; min-width:15rem; display:flex; flex-wrap:wrap; align-items:baseline; gap:2px var(--sp-3); }
    /* [PGP.14] La respuesta de la pantalla es lo primero que se lee: la frase mas grande. */
    .pg-vd-say { margin:0; font-size:var(--fs-h3); font-weight:600; line-height:1.3; color:var(--text-main); }
    .pg-vd-why { margin:0; display:flex; flex-wrap:wrap; align-items:baseline; gap:2px var(--sp-2); font-size:var(--fs-sm); color:var(--text-muted); }
    :host ::ng-deep .pg-vd-cta.p-button { flex-shrink:0; }
    .pg-vd-row2 { display:grid; grid-template-columns:minmax(0, auto) minmax(26rem, 1fr); gap:var(--sp-2) var(--sp-5); align-items:center;
      margin-top:6px; padding-top:6px; border-top:1px solid var(--border-color); }
    @media (max-width: 90rem) { .pg-vd-row2 { grid-template-columns:minmax(0, 1fr); } }
    .pg-cap-line b.cal-neg { color:var(--bad-soft-fg); }
    .pg-cap-say { font-size:var(--fs-sm); font-weight:600; color:var(--text-main); }
    .pg-cap-fill.is-over { background:var(--bad-fg); }
    .pg-note { display:flex; gap:var(--sp-2); align-items:flex-start; margin:var(--sp-1) 0 0; padding:6px var(--sp-3);
      border-radius:var(--r-md); background:var(--surface-2); font-size:var(--fs-sm); color:var(--text-muted); }
    .pg-note b { color:var(--text-main); }
    .pg-note > .pi { margin-top:2px; }

    /* ── [PGP.52] Una columna: veredicto · agregar · pagos del dia. Sin paneles que se peleen el ancho. ── */
    .pg-paso { font-size:var(--fs-sm); color:var(--text-muted); }
    /* [PGP.114] La bandeja: arriba la vista (por etapa / por día), luego la tira de etapas, la frase y la tabla. */
    .pg-modo { display:flex; align-items:center; gap:var(--sp-2); flex-wrap:wrap; margin-bottom:var(--sp-2); }
    .pg-pedir-ant { margin-left:auto; }
    .pg-bandeja { display:grid; gap:var(--sp-2); }
    .pg-etapas { display:block; }
    .pg-vd-etapa { border-top:0; }
    .pg-buscar-etapa { display:flex; justify-content:flex-end; }
    .pg-buscar-etapa input { width:min(22rem, 100%); }
    .pg-dia { white-space:nowrap; }
    .pg-c-ord.is-dia { width:6.5rem; }
    .pg-c-act.is-ancha { width:14rem; }
    .pg-atraso { display:block; font-size:var(--fs-xs); color:var(--bad-fg); white-space:nowrap; }
    .pg-aut { color:var(--text-main); }
    /* Agregar: el buscador en una linea; sin busqueda, tres enlaces con su cuenta en vez de 1,000 renglones. */
    /* [PGP.62] El buscador y «Ver todas (N)» en UN renglón: eran dos. Lo demás (avisos, la lista) va a todo lo ancho. */
    .pg-add { display:grid; grid-template-columns:minmax(0, auto) auto; align-items:center; gap:var(--sp-1) var(--sp-4); padding:var(--sp-1) 0; }
    .pg-add > :not(.pg-add-bar):not(.pg-add-links) { grid-column:1 / -1; }
    @media (max-width: 47.5rem) { .pg-add { grid-template-columns:minmax(0, 1fr); } }
    .pg-add-bar { display:flex; align-items:center; gap:var(--sp-2) var(--sp-3); flex-wrap:wrap; }
    .pg-add-n { font-size:var(--fs-sm); color:var(--text-muted); }
    .pg-add-links { display:flex; align-items:center; gap:var(--sp-1) var(--sp-4); flex-wrap:wrap; margin:0; font-size:var(--fs-sm); }
    .pg-add-nm { color:var(--warn-soft-fg); }
    .pg-link { all:unset; box-sizing:border-box; cursor:pointer; display:inline-flex; align-items:center; gap:var(--sp-1);
               padding:2px var(--sp-1); border-radius:var(--r-sm); color:var(--text-main); }
    .pg-link:hover { text-decoration:underline; }
    .pg-link:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    .pg-link .pi { color:var(--text-muted); }
    /* La lista: su propio alto y su propio scroll, para no empujar los pagos del dia fuera de la pantalla. */
    .pg-lista { border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); overflow:hidden; }
    .pg-lista .pg-drawer-b { max-height:min(26rem, 50vh); }
    .pg-lista-acts { display:flex; gap:var(--sp-1); margin-left:auto; }
    .pg-sub-2 { margin-top:1px; }
    /* Los pagos del dia: un renglon por pago. */
    .pg-ben { display:block; min-width:0; }
    .pg-ben .cal-benef { display:inline; }
    .pg-ben-d { color:var(--text-muted); font-size:var(--fs-sm); }
    /* [PGP.190] La parte de un pago partido: va con el nombre (es lo que lo distingue de otro pago al mismo proveedor). */
    .pg-transf { font-size:var(--fs-sm); font-weight:600; color:var(--text); }
    .pg-c-how { min-width:0; font-size:var(--fs-sm); }
    td.pg-c-how .pg-how { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px var(--sp-2); }
    td.pg-c-how .pg-how-t { color:var(--text-main); }
    td.pg-c-how .pg-st { margin-top:0; }
    :host ::ng-deep .pg-prep tr:hover .pg-ord-h, .pg-ord:focus-visible .pg-ord-h { color:var(--text-main); }
    /* El desglose junta lo que antes llenaba el renglon. */
    .pg-x-info { display:grid; gap:4px; margin:0 0 var(--sp-2); }
    .pg-x-info p { margin:0; }
    .pg-x-d { font-weight:400; color:var(--text-muted); font-size:var(--fs-sm); }
    /* ── Secciones del dia ───────────────────────────────────────────── */
    .pg-sec { border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); overflow:hidden; }
    /* [PGP.74] La cabecera de los pagos se queda arriba al bajar (23 pagos a 48 px no caben). surf-table--sticky
       sola NO alcanzaba, medido: PrimeNG le pone overflow:auto EN LÍNEA al contenedor de la tabla
       (primeng-table.mjs, inlineStyles.tableContainer) y esta tarjeta recortaba con overflow:hidden. Los dos
       crean un contenedor de desplazamiento que no se desplaza, y el sticky se pegaba a él. clip recorta
       igual sin crearlo. Sólo en escritorio: abajo de 64rem la tabla necesita su scroll horizontal
       (styles.css) y en teléfono la cabecera no existe. */
    .pg-sec.pg-pagos { overflow:clip; }
    @media (min-width: 64.0625rem) { :host ::ng-deep .pg-prep .p-datatable-table-container { overflow:visible !important; } }
    .pg-sec-h { display:flex; align-items:center; justify-content:space-between; gap:var(--sp-2); flex-wrap:wrap; padding:var(--sp-2) var(--sp-3); border-bottom:1px solid var(--border-color); }
    .pg-sec-t { margin:0; display:flex; align-items:baseline; gap:var(--sp-2); flex-wrap:wrap; font-size:var(--fs-sm); font-weight:700; color:var(--text-main); }
    .pg-sec-n { font-size:var(--fs-sm); font-weight:400; color:var(--text-muted); }
    .pg-sec-acts { display:flex; gap:var(--sp-1); flex-wrap:wrap; margin-left:auto; }
    .pg-sub { display:block; font-size:var(--fs-sm); color:var(--text-muted); line-height:1.35; }
    .pg-buscar { position:relative; display:flex; align-items:center; flex:1 1 22rem; min-width:14rem; max-width:36rem; }
    .pg-buscar > .pi-search { position:absolute; left:var(--sp-3); color:var(--text-muted); pointer-events:none; }
    :host ::ng-deep .pg-buscar-in.p-inputtext { width:100%; padding-left:2.25rem; padding-right:2.25rem; font-size:var(--fs-body); }
    .pg-kbd { position:absolute; right:var(--sp-2); font-family:var(--font-mono); font-size:var(--fs-micro); color:var(--text-muted);
      border:1px solid var(--border-color); border-radius:var(--r-sm); padding:0 5px; line-height:1.5; pointer-events:none; }
    .pg-buscar:focus-within .pg-kbd { display:none; }
    /* [PGP.66] En el botón el atajo va EN LÍNEA: con el absolute del buscador se encimaba sobre «facturas». */
    .pg-sec-acts .pg-kbd { position:static; margin-left:var(--sp-1); }
    .pg-alta { display:flex; align-items:center; gap:var(--sp-2); margin:0; padding:var(--sp-2) var(--sp-3); border-bottom:1px solid var(--border-color);
      font-size:var(--fs-sm); font-weight:600; color:var(--text-main); background:var(--surface-2); }
    /* Los proveedores encontrados: cada uno es un pago y se agrega entero. */
    .pg-grupos { display:grid; gap:4px; padding:var(--sp-2) var(--sp-3); border-bottom:1px solid var(--border-color); }
    .pg-grupo { display:grid; grid-template-columns:minmax(0, 1fr) 8.5rem auto; gap:var(--sp-3); align-items:center;
      padding:6px var(--sp-2); border:1px solid var(--border-color); border-radius:var(--r-sm); font-size:var(--fs-sm); }
    .pg-grupo .pg-dr-amt { text-align:right; }

    /* La propuesta: una caja punteada NEUTRA -es una propuesta, no una alarma-. */
    .pg-prop { display:grid; gap:4px; margin:var(--sp-3); padding:var(--sp-2); border:1px dashed var(--text-faint); border-radius:var(--r-md); }
    .pg-prop-why { margin:0 0 var(--sp-1); font-size:var(--fs-sm); color:var(--text-muted); }
    .pg-prop-why b { color:var(--text-main); }
    .pg-prop-row { display:grid; grid-template-columns:auto minmax(0, 1fr) auto; gap:var(--sp-2); align-items:center; padding:5px var(--sp-2);
      border:1px solid var(--border-color); border-radius:var(--r-sm); cursor:pointer; background:var(--card-bg); }
    .pg-prop-row:hover { background:var(--overlay-hover); }
    .pg-prop-row.is-off { opacity:.7; cursor:default; }
    .pg-prop-main { display:flex; flex-direction:column; min-width:0; }
    .pg-prop-amt { font-weight:700; font-size:var(--fs-sm); white-space:nowrap; color:var(--text-main); }
    /* [PGP.129] Los anticipos pedidos para el día: la misma fila que la propuesta, con sus dos acciones. */
    .pg-ant { display:grid; gap:4px; margin:var(--sp-3); padding:var(--sp-2); border:1px dashed var(--text-faint); border-radius:var(--r-md); }
    .pg-ant-h { margin:0 0 var(--sp-1); font-size:var(--fs-sm); font-weight:600; color:var(--text-main); display:flex; align-items:center; gap:var(--sp-2); flex-wrap:wrap; }
    .pg-ant-row { grid-template-columns:minmax(0, 1fr) auto auto; cursor:default; }
    .pg-ant-acts { display:flex; gap:var(--sp-1); align-items:center; }
    /* --warn-soft-fg y no --warn-fg: el ámbar puro sobre blanco no llega a 3:1 como texto. */
    .pg-ant-warn { color:var(--warn-soft-fg); font-weight:600; }
    .pg-ant-err { margin:var(--sp-2) var(--sp-3); font-size:var(--fs-sm); color:var(--text-muted); display:flex; align-items:center; gap:var(--sp-2); flex-wrap:wrap; }
    @media (max-width: 40rem) { .pg-ant-row { grid-template-columns:minmax(0, 1fr) auto; } .pg-ant-acts { grid-column:1 / -1; justify-content:flex-end; } }
    /* [PGP.15] Una casilla marcada no es la accion principal: con 30 marcadas, el naranja de PrimeNG
       pintaba 30 cuadros de «hazme clic» (medido: rgb(242,116,78) en cada uno). Marcada = color del
       texto; la palomita lleva la forma. */
    :host ::ng-deep .pg-prop .p-checkbox-checked .p-checkbox-box { background:var(--text-main); border-color:var(--text-main); }
    :host ::ng-deep .pg-prop .p-checkbox-checked .p-checkbox-icon { color:var(--card-bg); }
    .pg-fuera-h { border-radius:var(--r-sm); border:1px solid var(--border-color); margin-top:var(--sp-1); }
    .pg-fuera-i { color:var(--text-faint); width:1.25rem; text-align:center; }

    /* Metodo y origen para todos: agrupado con FONDO, no con otra caja. */
    .pg-applyall { display:flex; align-items:center; gap:var(--sp-2) var(--sp-3); flex-wrap:wrap; padding:var(--sp-2) var(--sp-3); background:var(--surface-2); border-bottom:1px solid var(--border-color); }
    .pg-aa-lb { font-size:var(--fs-sm); font-weight:700; color:var(--text-main); white-space:nowrap; }
    .pg-aa-f { display:flex; align-items:center; gap:6px; }
    .pg-aa-f > label { font-size:var(--fs-sm); color:var(--text-muted); white-space:nowrap; }
    /* [PGP.15] En el encabezado del panel: sin fondo propio ni renglon aparte. */
    .pg-sec-h > .pg-applyall { flex:1 1 auto; padding:0; background:none; border-bottom:0; gap:var(--sp-1) var(--sp-2); }
    :host ::ng-deep .pg-sec-h > .pg-applyall .cal-sel { width:8.5rem; }
    /* Anclado en .pg-vd: con el encapsulamiento, la regla de MetricStrip empataba (0,4,0) y ganaba por orden de carga. */
    :host ::ng-deep .pg-vd .pg-cap-ms .ms--compact .ms-v,
    :host ::ng-deep .pg-sec-tope .pg-cap-ms .ms--compact .ms-v { font-size:var(--fs-sm); font-weight:700; }
    :host ::ng-deep .pg-vd .pg-cap-ms .ms--compact .ms-item,
    :host ::ng-deep .pg-sec-tope .pg-cap-ms .ms--compact .ms-item { padding-top:0; padding-bottom:0; }
    /* [PGP.63] El tope y el paso, en línea dentro del encabezado de «Pagos del día» (ocupa el hueco entre el título y «Preliminar»). */
    /* [PGP.74] Base 0: al faltar ancho se doblan las cifras, no se va un botón solo al renglón de abajo. */
    .pg-sec-tope { flex:1 1 0; min-width:12rem; }
    .pg-sec-tope .pg-vd-row2 { display:flex; align-items:center; gap:var(--sp-1) var(--sp-4); flex-wrap:wrap; }

    /* La tabla del dia */
    :host ::ng-deep .pg-prep .p-datatable-table { table-layout:fixed; width:100%; }
    :host ::ng-deep .pg-prep .p-datatable-thead > tr > th { font-size:var(--fs-micro); font-weight:600; text-transform:uppercase; letter-spacing:.04em;
      color:var(--text-muted); padding-top:var(--sp-1); padding-bottom:var(--sp-1); }
    :host ::ng-deep .pg-prep .p-datatable-tbody > tr > td { font-size:var(--fs-sm); vertical-align:middle; }
    /* [PGP.66] Densidad cómoda que eligió Edgar: 48 px por pago (--row-h-lg), una decisión por renglón. */
    :host ::ng-deep .pg-prep .p-datatable-tbody > tr:not(.pg-xrow) > td { height:var(--row-h-lg); }
    /* El folio autorizado («261026-01-01») partia en dos renglones a 4.5rem; «Como sale» en tres a 19rem. */
    .pg-c-tg { width:2.5rem; } .pg-c-ord { width:4.5rem; } .pg-c-ord.is-folio { width:7.5rem; } .pg-c-amt { width:8.5rem; text-align:right; }
    .pg-c-act { width:9.5rem; text-align:right; white-space:nowrap; }
    /* [PGP.263] Avisar, Rebotó y No era esta salida no caben en 9.5rem (medido: el tercero salía de la tabla y el panel
       lo tapaba). En esas filas, pocas, los botones bajan de renglón en vez de ensanchar la columna para todas. */
    .pg-c-act.is-envuelve { white-space:normal; }
    /* Como sale va DEBAJO del beneficiario: una linea de texto y su estado. */
    .pg-how { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px var(--sp-2); margin-top:2px; font-size:var(--fs-sm); }
    td.pg-c-ord .pg-ordn { white-space:nowrap; }
    /* El nombre del beneficiario parte renglon antes que cortarse con «…»: medido, a 25rem de «Como
       sale» se leia «DISTRIBUIDORA DE LA ROSA» sin su razon social. Visible en todo momento. */
    .pg-prep .cal-benef { white-space:normal; overflow:visible; }
    td.pg-c-amt { font-weight:700; color:var(--text-main); white-space:nowrap; }
    .pg-c-ben { min-width:0; }
    /* [PGP.52] «Cómo sale» con su propia columna: en el panel angosto iba debajo del nombre; a todo lo ancho, al lado. */
    .pg-c-how { width:28%; }
    /* [PGP.60] «Por qué hoy» decide el orden; [PGP.74] va después del importe. Fuerte = vencida, vence hoy o cierra pronto (peso, no color). */
    .pg-c-why { width:16%; font-size:var(--fs-sm); color:var(--text-muted); }
    /* [PGP.74] Con el importe a su izquierda, dos cifras quedaban a 12 px y se leían como una frase. */
    @media (min-width: 47.5625rem) { :host ::ng-deep .pg-prep .p-datatable-thead > tr > th.pg-c-why, :host ::ng-deep .pg-prep .p-datatable-tbody > tr > td.pg-c-why { padding-left:var(--sp-6); } }
    .pg-c-why .pg-why-f { color:var(--text-main); font-weight:700; }
    /* [PGP.60] La línea de corte del tope: lo que está de aquí para abajo excede lo autorizado. */
    :host ::ng-deep .pg-prep .p-datatable-tbody > tr.is-corte > td { border-top:2px dashed var(--bad-fg); }
    .pg-corte { display:flex; align-items:center; gap:var(--sp-1); font-size:var(--fs-xs); font-weight:700; color:var(--bad-soft-fg); margin-bottom:2px; }
    .pg-tg { all:unset; box-sizing:border-box; cursor:pointer; display:inline-grid; place-items:center; width:28px; height:28px; border-radius:var(--r-sm); color:var(--text-muted); }
    .pg-tg:hover { background:var(--overlay-hover); color:var(--text-main); }
    .pg-tg:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    .pg-how-t { color:var(--text-main); overflow-wrap:anywhere; }
    .pg-how-t.pg-sug { color:var(--text-muted); }
    .pg-sug .pi { margin-right:var(--sp-1); font-size:var(--fs-xs); }
    .pg-aa-n { font-size:var(--fs-sm); color:var(--text-muted); }
    /* El estado del pago: palabra + icono. Solo el rebote lleva color. */
    .pg-st { display:inline-flex; align-items:center; gap:4px; margin-top:2px; font-size:var(--fs-sm); color:var(--text-muted); }
    /* [PGP.49] «Falta el método» era pastilla ambar en CADA renglon: 26 de 31 el 3-nov, repitiendo lo que
       ya dicen la barra «Para los N sin preparar» y el avance. La regla del PM (2026-10-26): «falta» sin
       tono, con palabra + icono + peso. El ambar queda para el resumen del dia en la tira. */
    .pg-st.is-todo { color:var(--text-main); font-weight:600; }
    /* [PGP.49] La factura que todavia se busca, en UNA linea arriba de la lista (no en cada renglon). */
    .pg-ev-est { margin:0; padding:4px var(--sp-3); font-size:var(--fs-sm); color:var(--text-muted);
                 display:flex; align-items:center; gap:var(--sp-1); flex-wrap:wrap; }
    .pg-ev-est.is-nm { color:var(--warn-soft-fg); }
    .pg-ev-retry { border:1px solid var(--border-color); background:transparent; cursor:pointer; font:inherit;
                   font-size:var(--fs-xs); font-weight:600; color:var(--text-main); padding:1px var(--sp-2); border-radius:var(--r-sm); }
    .pg-ev-retry:hover { background:var(--overlay-hover); }
    .pg-ev-retry:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    .pg-st.is-bad { color:var(--bad-soft-fg); font-weight:700; }
    .pg-ordn { min-width:1.2rem; text-align:center; font-weight:700; color:var(--text-main); }
    :host ::ng-deep .pg-x.p-button:hover { color:var(--text-main); }
    :host ::ng-deep .pg-x.p-button { color:var(--text-muted); }
    /* El desglose: las facturas del pago, a la escala de la tabla y sin otra caja. */
    :host ::ng-deep .pg-prep .p-datatable-tbody > tr.pg-xrow > td { background:var(--surface-2); padding:var(--sp-2) var(--sp-3) var(--sp-2) 3rem; }
    .pg-items-t { width:100%; border-collapse:collapse; font-size:var(--fs-sm); color:var(--text-main); }
    .pg-items-t th { text-align:left; font-size:var(--fs-micro); font-weight:600; text-transform:uppercase; letter-spacing:.04em; color:var(--text-muted); padding:2px var(--sp-2); }
    .pg-items-t td { padding:3px var(--sp-2); border-top:1px solid var(--border-color); }
    .pg-items-t .r { text-align:right; white-space:nowrap; }
    .pg-items-t tfoot td { font-weight:700; color:var(--text-main); }
    /* [PGP.92] La columna de la X por factura: angosta y al final, donde el renglón del pago tiene la suya. */
    .pg-items-t .pg-it-acc { width:1%; white-space:nowrap; text-align:right; padding:0 0 0 var(--sp-2); }
    /* [PGP.91] El descuento al pagar, debajo del neto y un nivel abajo (terciario): sólo existe si lo hay. */
    .pg-items-t .pg-dsc { display:block; white-space:normal; font-size:var(--fs-xs); font-weight:400; color:var(--text-muted); }
    /* [PGP.101] Los descuentos ya agregados en el diálogo: motivo, importe y su ✕, en un renglón cada uno. */
    .pg-dsc-l { list-style:none; margin:var(--sp-2) 0; padding:0; display:flex; flex-direction:column; gap:var(--sp-1); }
    .pg-dsc-l li { display:grid; grid-template-columns:1fr auto auto; align-items:center; gap:var(--sp-2); font-size:var(--fs-sm); }
    .pg-dsc-mas { margin-top:var(--sp-1); }
    .pg-items-t tfoot .pg-dsc-pie { font-weight:400; color:var(--text-muted); }
    .pg-dsc-campos { display:grid; grid-template-columns:1fr 1fr; gap:0 var(--sp-3); }
    .pg-erp { margin:0; padding:var(--sp-2) var(--sp-3); border-top:1px solid var(--border-color); font-size:var(--fs-sm); color:var(--text-muted); }
    .pg-erp-l { font-weight:600; color:var(--text-main); margin-right:var(--sp-1); }
    .pg-erp b { color:var(--text-main); }
    .pg-drawer-h { display:flex; align-items:center; gap:var(--sp-2); flex-wrap:wrap; padding:6px var(--sp-3); background:var(--surface-2); border-bottom:1px solid var(--border-color); }
    .pg-drawer-n { margin:0; padding:4px var(--sp-3); font-size:var(--fs-sm); color:var(--text-muted); background:var(--surface-2); border-bottom:1px solid var(--border-color); }
    .pg-drawer-n b { color:var(--text-main); }
    .pg-drawer-b { max-height:22rem; overflow:auto; }
    .pg-dr-row, .pg-dr-hd { display:grid; grid-template-columns:minmax(0, 1fr) 10rem 8.5rem 4.5rem; gap:var(--sp-3);
      align-items:center; padding:6px var(--sp-3); border-bottom:1px solid var(--border-color); font-size:var(--fs-sm); }
    .pg-dr-hd { padding-top:var(--sp-1); padding-bottom:var(--sp-1); font-size:var(--fs-micro); font-weight:600; text-transform:uppercase; letter-spacing:.04em; color:var(--text-muted); }
    .pg-dr-hd .r { text-align:right; }
    .pg-dr-main { display:flex; flex-direction:column; min-width:0; }
    .pg-dr-amt { text-align:right; font-weight:700; white-space:nowrap; color:var(--text-main); }
    .pg-dr-due { font-size:var(--fs-sm); white-space:nowrap; color:var(--text-muted); }
    .pg-dr-acts { display:flex; justify-content:flex-end; gap:2px; color:var(--text-muted); }
    /* [PGP.15] Boton nativo del cajon (ver la plantilla: 1,908 pButton congelaban 15.9 s). */
    .pg-icobtn { all:unset; box-sizing:border-box; cursor:pointer; display:inline-grid; place-items:center; width:28px; height:28px;
      border-radius:var(--r-sm); color:var(--text-muted); }
    .pg-icobtn:hover:not(:disabled) { background:var(--overlay-hover); color:var(--text-main); }
    .pg-icobtn:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    .pg-icobtn:disabled { opacity:.4; cursor:default; }
    /* Los renglones fuera de vista no se maquetan ni se pintan hasta que se desplazan a la vista. */
    .pg-drawer-b .pg-dr-row { content-visibility:auto; contain-intrinsic-size:auto 3.25rem; }
    .pg-dr-row.is-locked { background:var(--surface-2); color:var(--text-muted); }
    /* [PGP.257] «Desbloquear…» en la lista y la copia que no se agenda. Al dedo, el botón llega a --tap-min. */
    .pg-liberar { white-space:nowrap; gap:4px; }
    @media (pointer: coarse) { .pg-liberar { min-height:var(--tap-min); } }
    /* [PGP.257.2] La columna de acciones mide 4.5rem (un icono) y el botón la llenaba cortado: «Desbloquea». Donde va el
       botón, la columna toma lo que él mide; en el teléfono la regla de abajo la vuelve a apilar. Con 40 px menos de nombre,
       la referencia se partía en su guion («10-» / «3901»): una referencia no se parte. */
    .pg-rev-lib .pg-dr-row { grid-template-columns:minmax(0, 1fr) 10rem 8.5rem auto; }
    .pg-rev-list .cal-ref { white-space:nowrap; }
    .pg-copia-bloq { display:block; color:var(--text-main); }
    .pg-lib-motivo { font-size:var(--fs-sm); color:var(--text-muted); }
    .pg-lib-motivo summary { cursor:pointer; color:var(--text-main); }
    @media (pointer: coarse) { .pg-lib-motivo summary { min-height:var(--tap-min); display:flex; align-items:center; } }
    /* Critico: bandera y palabra, en el color del texto. Era rojo: un critico no es un error. */
    .pg-crit { display:inline-flex; align-items:center; gap:3px; font-size:var(--fs-micro); font-weight:700; text-transform:uppercase; letter-spacing:.03em;
      color:var(--text-main); border:1px solid var(--border-color); border-radius:var(--r-sm); padding:0 4px; }
    .pg-rev-h { all:unset; box-sizing:border-box; cursor:pointer; width:100%; display:flex; align-items:flex-start; gap:var(--sp-2);
      padding:var(--sp-2) var(--sp-3); background:var(--surface-2); border-top:1px solid var(--border-color); font-size:var(--fs-sm); color:var(--text-muted); }
    .pg-rev-h:hover { background:var(--overlay-hover); }
    .pg-rev-h:focus-visible { outline:2px solid var(--focus-ring); outline-offset:-2px; }
    .pg-rev-h > .pi { margin-top:2px; }
    .pg-rev-t { flex:1; display:grid; gap:2px; }
    .pg-rev-t b { color:var(--text-main); font-weight:700; }
    .pg-chev { color:var(--text-muted); }

    /* Dialogos */
    .cal-dlg-p { font-size:var(--fs-sm); margin:0 0 var(--sp-2); }
    .cal-dlg-hint { font-size:var(--fs-sm); color:var(--text-muted); margin:0 0 var(--sp-2); }
    /* [PGP.30] La procedencia de lo precargado. Borde y no relleno: es contexto, no un estado. */
    .cal-habito { border-left:2px solid var(--border); padding-left:var(--sp-2); }
    .cal-habito .pi { margin-right:.3rem; }
    .cal-habito-nm { border-left:2px solid var(--warn-fg); padding-left:var(--sp-2); font-style:italic; }
    /* [PGP.35] Lo que no se puede pagar se ve distinto de lo que falta preparar: esto no es
       trabajo pendiente, es un renglon que hay que sacar del dia. */
    .pg-saldada { display:flex; align-items:center; gap:var(--sp-1); color:var(--bad-fg); font-weight:600; font-size:var(--fs-xs); flex-wrap:wrap; }
    /* [PGP.48] La accion que hace verdad «se puede pagar el resto». */
    .pg-saldada-btn { border:1px solid var(--border-color); background:transparent; cursor:pointer; font:inherit; font-size:var(--fs-xs);
                      font-weight:600; color:var(--text-main); padding:1px var(--sp-2); border-radius:var(--r-sm); }
    .pg-saldada-btn:hover:not(:disabled) { background:var(--overlay-hover); }
    .pg-saldada-btn:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    .pg-saldada-btn:disabled { opacity:.5; cursor:default; }
    /* [PGP.96] El cierre que leyo de Kepler: hecho, no trabajo. Icono + texto; el color acompaña. */
    .pg-cierre { display:flex; align-items:center; gap:var(--sp-1); flex-wrap:wrap; font-size:var(--fs-xs); color:var(--text-main); font-weight:600; }
    .pg-cierre > .pi { color:var(--ok-fg); }
    .pg-cierre-d { font-weight:400; color:var(--text-muted); }
    /* [PGP.100] Lo que falta para cerrar: ámbar con su palabra (el color acompaña, no porta). */
    /* [PGP.104] La validación banco + comprobante: ámbar mientras falte algo, verde al validarse; siempre con su palabra. */
    .pg-val { display:inline-flex; align-items:center; gap:var(--sp-1); font-size:var(--fs-xs); font-weight:600; color:var(--warn-soft-fg); }
    .pg-val.is-ok { color:var(--ok-fg); }
    /* [PGP.191] El PDF soltado sobre el renglón: dónde cae y qué pasó, en el mismo renglón. */
    .pg-comp { display:flex; align-items:center; gap:var(--sp-1); margin-bottom:var(--sp-1); font-size:var(--fs-xs); font-weight:600; color:var(--text-muted); }
    .pg-comp.is-ok { color:var(--ok-fg); }
    .pg-comp.is-bad { color:var(--bad-fg); }
    .pg-comp.is-drop { color:var(--action); }
    tr.is-soltar > td { background:var(--overlay-hover); box-shadow:inset 0 1px 0 var(--action), inset 0 -1px 0 var(--action); }
    /* [PGP.108] El CFDI de la factura, debajo de su archivo: terciario; lo que no se ligó, en ámbar con su palabra. */
    /* [PGP.105] El ensayo en Kepler: dentro del desglose, terciario; el veredicto con icono + palabra. */
    .pg-ens { display:flex; flex-direction:column; gap:var(--sp-1); padding:var(--sp-2) 0; }
    .pg-ens-h, .pg-ens-c { margin:0; display:flex; align-items:center; gap:var(--sp-1); font-size:var(--fs-sm); font-weight:600; color:var(--warn-soft-fg); }
    .pg-ens-h.is-ok, .pg-ens-c.is-ok { color:var(--ok-fg); }
    .pg-ens-l, .pg-ens-m { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:var(--sp-1); font-size:var(--fs-xs); color:var(--text-muted); }
    .pg-ens-m li::before { content:'· '; }
    .pg-ens-err { color:var(--warn-soft-fg); }
    .pg-cfdi { display:block; font-size:var(--fs-xs); color:var(--text-muted); }
    .pg-cfdi.is-no { color:var(--warn-soft-fg); }
    /* [PGP.158][PGP.163] El aviso fiscal: texto + ícono (el color nunca va solo); --warn-soft-fg pasa AA como
       texto (--warn-fg no: 2.15:1 sobre blanco). */
    .pg-fis { color:var(--warn-soft-fg); }
    .pg-fis-it { display:block; font-size:var(--fs-xs); color:var(--text-muted); }
    .pg-fis-it.is-warn { color:var(--warn-soft-fg); }
    .pg-fis-it .pi { font-size:var(--fs-xs); margin-right:var(--sp-1); }
    .pg-falta { display:inline-flex; align-items:center; gap:var(--sp-1); color:var(--warn-soft-fg); background:var(--warn-soft-bg); border-radius:var(--r-pill); padding:0 var(--sp-2); font-weight:600; }
    .pg-sec-cierre { display:inline-flex; align-items:center; gap:var(--sp-1); margin-left:var(--sp-2); font-size:var(--fs-xs); font-weight:600; color:var(--text-muted); }
    .pg-sec-cierre > .pi { color:var(--ok-fg); }
    .pg-cierre-x { display:flex; flex-direction:column; gap:var(--sp-1); }
    .pg-cierre-l { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:var(--sp-1); }
    .pg-cierre-l li { display:flex; flex-wrap:wrap; align-items:baseline; gap:var(--sp-1) var(--sp-3); font-size:var(--fs-xs); }
    .pg-it-sald { color:var(--bad-fg); font-weight:600; }
    /* [PGP.48] Pagos que se quedaron en dias ya pasados: esta mal, por eso rojo (y con su icono y su palabra). */
    .pg-atr { display:inline-flex; align-items:center; gap:var(--sp-1); border:0; background:transparent; cursor:pointer; font:inherit;
              font-size:var(--fs-sm); color:var(--bad-soft-fg); padding:2px var(--sp-1); border-radius:var(--r-sm); text-align:left; }
    .pg-atr b { font-weight:700; }
    .pg-atr:hover { text-decoration:underline; }
    .pg-atr:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    .pg-atr.is-nm { cursor:default; color:var(--warn-soft-fg); }
    .pg-atr.is-nm:hover { text-decoration:none; }
    /* [PGP.218] La línea de las cuentas en voz baja (cargos sin medir, o la lectura falló) SÍ abre el desglose: se ve
       que se toca. Y con el dedo, 44 px (DESIGN §716; medido en la prueba visual: 24 px en el Fold 7). */
    button.pg-atr.is-nm { cursor:pointer; }
    button.pg-atr.is-nm:hover { text-decoration:underline; }
    @media (pointer: coarse) { .pg-atr { min-height:44px; } }
    .pg-sec-saldada { display:inline-flex; align-items:center; gap:var(--sp-1); color:var(--bad-fg); font-weight:600; font-size:var(--fs-xs); }
    .pg-dlg-list li.is-saldada { color:var(--bad-fg); }
    .pg-dlg-warn { display:inline-flex; align-items:center; gap:var(--sp-1); margin-left:var(--sp-2); color:var(--bad-fg); font-weight:600; font-size:var(--fs-xs); }
    /* [PGP.50] El dia al que va cada pago en la propuesta del exceso. */
    .pg-dlg-a { margin-left:var(--sp-2); color:var(--text-muted); font-weight:600; white-space:nowrap; }
    /* [PGP.73] El pronto pago que se deja pasar al mover: ámbar de TEXTO (--warn-soft-fg, 7:1), no el de relleno. */
    .pg-dlg-pronto { display:block; font-size:var(--fs-xs); font-weight:600; color:var(--warn-soft-fg); }
    .pg-dlg-destino { margin-top:var(--sp-1); }
    /* [PGP.36] La razon de pago. Cuatro tonos y NINGUNO depende solo del color: cada uno lleva
       su icono y su texto (DESIGN - el color nunca es el unico portador). */
    .pg-razon { display:flex; align-items:center; gap:var(--sp-1); font-size:var(--fs-xs); font-weight:600; color:var(--fg-2); }
    .pg-razon.is-gana  { color:var(--ok-soft-fg); }
    /* [PGP.48] Era --action: el naranja es SOLO del boton principal (estandar 2.5). La urgencia la
       dicen el icono de reloj, la palabra y el peso. */
    .pg-razon.is-urge  { color:var(--text-main); font-weight:700; }
    .pg-razon.is-tarde { color:var(--warn-soft-fg); }
    .pg-razon.is-mudo  { color:var(--fg-3); font-weight:500; font-style:italic; }
    /* [PGP.53] Pronto pago: su propia seccion, sin caja ni color. Grupo = dia en que cierra; las
       cifras en columnas fijas para que el grupo y sus renglones se lean en la misma vertical. */
    .pg-pp { margin:0 0 var(--sp-4); }
    .pg-pp-why { margin:var(--sp-1) 0 var(--sp-2); font-size:var(--fs-sm); max-width:72ch; }
    .pg-pp-gr { border-top:1px solid var(--border-color); }
    /* [PGP.61] La línea de «N días más»: neutra, con su cuenta, del ancho de un grupo. */
    .pg-pp-mas { all:unset; box-sizing:border-box; cursor:pointer; display:flex; align-items:center; gap:var(--sp-2); width:100%;
      padding:6px var(--sp-1); border-top:1px solid var(--border-color); font-size:var(--fs-sm); color:var(--text-muted); }
    .pg-pp-mas:hover { background:var(--overlay-hover); }
    .pg-pp-mas:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    .pg-pp-mas .comm-num { color:var(--text-main); font-weight:600; }
    .pg-pp-gh, .pg-pp-go { all:unset; box-sizing:border-box; cursor:pointer; width:100%; display:grid; align-items:baseline;
                           gap:var(--sp-2); padding:4px var(--sp-1); font-size:var(--fs-sm); border-radius:var(--r-sm); }
    .pg-pp-gh { grid-template-columns:1rem minmax(0,1fr) 9rem 7rem 4rem 5.5rem; font-weight:600; }
    .pg-pp-gh.is-urge { font-weight:700; }
    .pg-pp-gh .pi { color:var(--text-muted); align-self:center; }
    .pg-pp-gh:hover, .pg-pp-go:hover { background:var(--overlay-hover); }
    .pg-pp-gh:focus-visible, .pg-pp-go:focus-visible { outline:2px solid var(--focus-ring); outline-offset:-2px; }
    .pg-pp-l { list-style:none; margin:0 0 var(--sp-1); padding:0; }
    .pg-pp-r { display:grid; grid-template-columns:minmax(0,1fr) 5.5rem; align-items:center; gap:var(--sp-2); }
    .pg-pp-go { grid-template-columns:minmax(0,1fr) 9rem 7rem 4rem; padding-left:calc(var(--sp-1) + 1rem + var(--sp-2)); }
    .pg-pp-n { min-width:0; overflow-wrap:anywhere; }
    .pg-pp-d { color:var(--fg-3); font-weight:400; }
    /* [PGP.65] Afordancia de enlace con subrayado y el color del texto (sin tono: el color es del botón principal). */
    .pg-pp-ver { color:var(--text-main); text-decoration:underline; text-underline-offset:2px; }
    .pg-pp-i, .pg-pp-g, .pg-pp-p { text-align:right; }
    .pg-pp-i { color:var(--fg-2); }
    .pg-pp-p { color:var(--fg-3); }
    .pg-pp-a { justify-self:end; }
    .pg-pp-x { margin:0 0 var(--sp-2); padding:var(--sp-1) var(--sp-2) var(--sp-1) calc(var(--sp-1) + 1rem + var(--sp-2));
               font-size:var(--fs-sm); color:var(--fg-2); }
    .pg-pp-x p { margin:0 0 2px; max-width:72ch; }
    @media (max-width: 47.5rem) {
      .pg-pp-gh { grid-template-columns:1rem minmax(0,1fr) auto; }
      .pg-pp-gh .pg-pp-i, .pg-pp-gh .pg-pp-p, .pg-pp-gh .pg-pp-a { display:none; }
      .pg-pp-go { grid-template-columns:minmax(0,1fr) auto auto; padding-left:var(--sp-1); }
      .pg-pp-go .pg-pp-i { display:none; }
      .pg-pp-x { padding-left:var(--sp-2); }
    }
    .pg-qp-nm { margin:0 0 var(--sp-3); font-size:var(--fs-xs); color:var(--warn-soft-fg);
                border-left:2px solid var(--warn-fg); padding-left:var(--sp-2); }
    .cal-dlg-full { width:100%; margin-bottom:var(--sp-2); }
    .cal-dlg-actions { display:flex; gap:var(--sp-2); align-items:center; justify-content:flex-end; margin-top:var(--sp-3); }
    .cal-dlg-label { display:block; font-size:var(--fs-sm); color:var(--text-muted); margin:var(--sp-2) 0 var(--sp-1); }
    :host ::ng-deep .cal-dlg-sel { width:100%; margin-bottom:var(--sp-2); }
    /* [PGP.190] Varias transferencias: número · importe · cuenta de origen · quitar. */
    .cal-prep-varias { margin:var(--sp-2) 0; color:var(--text); }
    /* [PGP.234] Cada parte: número · cómo sale · importe · origen · quitar; si es cheque, una segunda línea con su número y su nombre. */
    .cal-prep-tr { display:grid; grid-template-columns:1.25rem minmax(8.5rem, 10rem) minmax(6.5rem, 9rem) minmax(0, 1fr) 2.75rem; gap:var(--sp-2); align-items:center; margin-bottom:var(--sp-2); }
    .cal-prep-tr input { width:100%; min-width:0; }
    /* [PGP.234] Al dedo, cada campo de «Preparar pago» llega a --tap-min (44 px; con mouse el token vale 0 y no cambia nada).
       Medido a 390 px y en el Fold 7: los campos medían 35–38 px, los de las partes y los de arriba por igual. */
    @media (pointer: coarse) {
      .cal-prep-cuerpo input.p-inputtext, .cal-prep-cuerpo p-select, .cal-prep-cuerpo .pg-saldada-btn { min-height:var(--tap-min); }
      .cal-prep-cuerpo p-select { align-items:center; }
    }
    .cal-prep-ch { grid-column:2 / -1; display:grid; grid-template-columns:minmax(6rem, 9rem) minmax(0, 1fr); gap:var(--sp-2); }
    .cal-prep-tr > .cal-prep-aviso { grid-column:2 / -1; margin:0; }
    @media (max-width: 35rem) {
      .cal-prep-tr { grid-template-columns:1.25rem minmax(0, 1fr) minmax(0, 1fr) 2.75rem; }
      .cal-prep-tr > p-select:nth-of-type(2), .cal-prep-tr > .cal-prep-caja { grid-column:2 / 4; grid-row:2; }
      .cal-prep-ch { grid-column:2 / -1; grid-template-columns:minmax(0, 1fr); }
    }
    .cal-prep-tr-n { font-size:var(--fs-sm); color:var(--text-muted); text-align:right; }
    .cal-prep-tr-resto { font-weight:600; }
    .cal-prep-tr-resto small { display:block; font-weight:400; color:var(--text-muted); }
    /* Lo que cabe el dia destino, a la escala del dialogo; solo el exceso lleva color. */
    .pg-dlg-cap { margin:0; font-size:var(--fs-sm); color:var(--text-muted); line-height:1.45; }
    .pg-dlg-cap b { color:var(--text-main); }
    .pg-dlg-cap b.cal-bad-txt { color:var(--bad-soft-fg); }
    .pg-dlg-list { list-style:none; margin:0; padding:0; max-height:16rem; overflow:auto; border-top:1px solid var(--border-color); }
    .pg-dlg-list li { display:flex; justify-content:space-between; gap:var(--sp-3); padding:4px 0; border-bottom:1px solid var(--border-color); font-size:var(--fs-sm); }
    .pg-dlg-fol { color:var(--text-muted); font-size:var(--fs-sm); margin-right:var(--sp-1); }

    /* ⛔ Angosto: la cola es UNA tira horizontal, para que el veredicto quede arriba. */
    @media (max-width: 56rem) { .pg-prog { grid-template-columns:repeat(auto-fit, minmax(9rem, 1fr)); } }
    /* Telefono: cada pago es un bloque con sus campos rotulados (data-l). */
    @media (max-width: 47.5rem) {
      :host ::ng-deep .pg-prep .p-datatable-table { table-layout:auto; }
      :host ::ng-deep .pg-prep .p-datatable-thead { display:none; }
      :host ::ng-deep .pg-prep .p-datatable-tbody > tr { display:grid; grid-template-columns:auto minmax(0, 1fr) auto; gap:var(--sp-1) var(--sp-2);
        padding:var(--sp-2) var(--sp-2); border-bottom:1px solid var(--border-color); }
      :host ::ng-deep .pg-prep .p-datatable-tbody > tr > td { display:block; width:auto; border:0; padding:2px 0; }
      :host ::ng-deep .pg-prep .p-datatable-tbody > tr > td[data-l]::before { content:attr(data-l); display:block; font-size:var(--fs-micro);
        font-weight:600; text-transform:uppercase; letter-spacing:.04em; color:var(--text-muted); }
      :host ::ng-deep .pg-prep td.pg-c-tg { grid-column:1; grid-row:1; }
      :host ::ng-deep .pg-prep td.pg-c-ben { grid-column:2 / -1; grid-row:1; }
      /* [PGP.52] La columna nueva, «Cómo sale», va a todo lo ancho debajo del nombre. */
      :host ::ng-deep .pg-prep td.pg-c-how { grid-column:1 / -1; }
      :host ::ng-deep .pg-prep td.pg-c-why { grid-column:1 / -1; width:auto; }
      .pg-add-t { white-space:normal; }
      .pg-lista-acts { margin-left:0; }
      /* Folio u orden a la izquierda e importe a la derecha, en el mismo renglon. */
      :host ::ng-deep .pg-prep td.pg-c-ord { grid-column:1 / 3; grid-row:2; align-self:end; }
      :host ::ng-deep .pg-prep td.pg-c-amt { grid-column:3; grid-row:2; text-align:right; }
      :host ::ng-deep .pg-prep td.pg-c-act { grid-column:1 / -1; text-align:left; }
      :host ::ng-deep .pg-prep .p-datatable-tbody > tr.pg-xrow { display:block; }
      :host ::ng-deep .pg-prep .p-datatable-tbody > tr.pg-xrow > td { padding:var(--sp-2); }
      /* ⛔ styles.css trae dos reglas GLOBALES con !important para todo p-datatable en movil (a ≤30rem
         esconde las columnas 4+, a ≤48rem vuelve sticky la ultima). Aqui la 4 y 5 son Importe y Como
         sale: se anulan SOLO para esta tabla, con mas especificidad. */
      :host ::ng-deep .pg-prep.p-datatable .p-datatable-tbody > tr > td { display:block !important; position:static !important; min-width:0 !important; background:transparent !important; box-shadow:none !important; }
      /* [PGP.234] Y dos más, medidas en la prueba visual a 390 px: la global pone «nowrap» (cortaba «a nombre de …» en el
         borde) y el alto de renglón de arriba (--row-h-lg, regla de este componente) en bloque deja de ser un mínimo y
         fija la celda: «Imprimir cheque» se encimaba con «Autorizar». En bloque, la celda crece con lo que lleva y el
         renglón parte su texto. Sin perforar el encapsulado ni forzar prioridad (check:cascada): celda y renglón son de nuestra plantilla
         (este selector pesa más que el del alto), y el «nowrap» se hereda, así que el renglón lo pisa con el suyo. */
      .pg-prep tr:not(.pg-xrow) > td { height:auto; }
      .pg-prep .pg-ben { white-space:normal; }
      .pg-dr-hd { display:none; }
      .pg-dr-row, .pg-rev-lib .pg-dr-row { grid-template-columns:minmax(0, 1fr) auto; }
      .pg-dr-row .pg-dr-due { grid-column:1; grid-row:2; }
      .pg-dr-row .pg-dr-amt { grid-column:2; grid-row:1; }
      .pg-dr-row .pg-dr-acts { grid-column:2; grid-row:2; }
      .pg-grupo { grid-template-columns:minmax(0, 1fr) auto; }
      :host ::ng-deep .pg-grupo .p-button { grid-column:1 / -1; justify-self:start; }
      .pg-buscar { flex-basis:100%; max-width:none; }
      .pg-kbd { display:none; }
    }
    @media (pointer: coarse) {
      :host ::ng-deep .pg-ico.p-button { min-height:44px; min-width:44px; }
      /* [PGP.92] La X por factura también llega a 44 px con el dedo. */
      :host ::ng-deep .pg-items-t .pg-it-acc .p-button { min-height:44px; min-width:44px; }
      .pg-tg, .pg-icobtn { width:44px; height:44px; }
      .pg-day { padding-top:var(--sp-2); padding-bottom:var(--sp-2); }
    }
  `],
})
export class FinanzasCalendarioPagosComponent implements OnInit, DoCheck {
  /**
   * `[TP.20.5]` El ref abierto en la ficha. El propio panel lo publica en la URL (`?ref=`), así
   * que una factura se puede pegar en un chat y el otro abre exactamente el mismo documento.
   */
  readonly inspect = signal<string | null>(null);

  private readonly http = inject(HttpClient);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  private readonly perms = inject(PermissionsService);
  private readonly base = `${environment.apiUrl}/finance/payment-calendar`;
  private readonly accountsBase = `${environment.apiUrl}/finance/supplier-payment-accounts`;

  @ViewChild('payPanel') private payPanel?: ElementRef<HTMLElement>;

  readonly canAuthorize = computed(() => this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.FINANCE_PAYMENT_CALENDAR_AUTORIZAR] === true);
  /** `[PGP.165]` Quien prepara los pagos imprime sus cheques: el servidor exige el mismo permiso (sin él, un 403 en vez de un PDF). */
  readonly canGestionar = computed(() => this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.FINANCE_PAYMENTS_GESTIONAR] === true);

  // ── `[PGP.130]` El comprobante dispara el pago ──────────────────────────────────────────────
  private recargaPorComprobante?: ReturnType<typeof setTimeout>;
  constructor() {
    // [PGP.261] Los PDF soltados juntos viven en la pantalla y no en el bloque de pagos, que cambia de lugar al avanzar el día.
    inject(ComprobantesEnBloqueStore).ligado$.pipe(takeUntilDestroyed()).subscribe(() => this.alPagarPorComprobante());
  }
  /**
   * Un comprobante casó con su pago: el worker lo da por pagado al aviso (espera ~60 s para juntar los de una tanda) y
   * después lo escribe en Kepler. El día se vuelve a leer al pasar ese tiempo, una sola vez por tanda.
   */
  alPagarPorComprobante(): void {
    if (this.recargaPorComprobante === undefined) this.destroyRef.onDestroy(() => clearTimeout(this.recargaPorComprobante));
    clearTimeout(this.recargaPorComprobante);
    this.recargaPorComprobante = setTimeout(() => { this.invalidarDeuda(); this.recargarPagos(); }, 75_000);
  }

  // ── `[PGP.191]` El PDF soltado sobre el renglón de su pago ──────────────────────────────────
  /** El renglón sobre el que se arrastra un archivo ahora mismo. */
  readonly soltandoSobre = signal<string | null>(null);
  /** Lo que pasó con el PDF de cada renglón: leyendo, ligado o por qué no. */
  readonly comprobanteRenglon = signal<ReadonlyMap<string, { estado: 'leyendo' | 'ligado' | 'no'; texto: string }>>(new Map());
  /**
   * Un renglón acepta el PDF de una transferencia si quien mira gestiona pagos y el pago está pendiente o pagado, y no
   * sale en efectivo ni en cheque. Lo demás (importe, cuenta, fecha, si ya tiene uno) lo revisa el servidor y lo dice.
   */
  admiteComprobante(a: PaymentCalendarAllocation): boolean {
    if (!this.canGestionar() || !(a.status === 'pending' || a.status === 'executed')) return false;
    if (a.payment_method === 'efectivo' || a.payment_method === 'cheque') return false;
    // Ya tiene su PDF (el que pagó, o el de su documento de Kepler): no se ofrece otro.
    return !a.paid_proof_id && !(a.kepler_cierre && this.pdfDelCierre(a.kepler_cierre));
  }
  /**
   * `[PGP.192]` Lo pagó su comprobante sin autorización en la Suite, el banco todavía no muestra la salida y Kepler no lo
   * tiene: el escritor lo retiene (`MOTIVO_SIN_AUTORIZAR_SOLO_COMPROBANTE`). Es la misma condición, dicha en el renglón.
   */
  retenidoSinAutorizar(a: PaymentCalendarAllocation): boolean {
    return a.status === 'executed' && !!a.paid_proof_id && !a.paid_bank_movement_id && !this.autorizadoFila(a) && !this.pagadoEnKepler(a);
  }
  private traeArchivos(e: DragEvent): boolean {
    return Array.from(e.dataTransfer?.types ?? []).includes('Files');
  }
  alArrastrarSobre(e: DragEvent, a: PaymentCalendarAllocation): void {
    if (!this.admiteComprobante(a) || !this.traeArchivos(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    if (this.soltandoSobre() !== a.id) this.soltandoSobre.set(a.id);
  }
  alSalirDelRenglon(e: DragEvent, a: PaymentCalendarAllocation): void {
    // Pasar de una celda a otra del mismo renglón también dispara `dragleave`: sólo cuenta salir del renglón.
    const tr = e.currentTarget as HTMLElement | null;
    if (tr && e.relatedTarget instanceof Node && tr.contains(e.relatedTarget)) return;
    if (this.soltandoSobre() === a.id) this.soltandoSobre.set(null);
  }
  alSoltarEnRenglon(e: DragEvent, a: PaymentCalendarAllocation): void {
    if (!this.admiteComprobante(a) || !this.traeArchivos(e)) return;
    e.preventDefault();
    this.soltandoSobre.set(null);
    const archivos = Array.from(e.dataTransfer?.files ?? []);
    if (archivos.length > 1) { this.marcarComprobante(a.id, 'no', 'Suelta un solo PDF por pago; para varios a la vez usa «Comprobantes PDF» del día.'); return; }
    if (archivos[0]) this.ligarComprobante(a, archivos[0]);
  }
  alElegirComprobante(e: Event, a: PaymentCalendarAllocation): void {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (f) this.ligarComprobante(a, f);
  }
  private marcarComprobante(id: string, estado: 'leyendo' | 'ligado' | 'no', texto: string): void {
    const m = new Map(this.comprobanteRenglon());
    m.set(id, { estado, texto });
    this.comprobanteRenglon.set(m);
  }
  private ligarComprobante(a: PaymentCalendarAllocation, f: File): void {
    if (this.comprobanteRenglon().get(a.id)?.estado === 'leyendo') return;
    // El comprobante se guarda sólo en PDF (`storage.putPdf`): una foto se leería y después fallaría al subirse.
    if (f.type !== 'application/pdf') { this.marcarComprobante(a.id, 'no', 'Sólo el PDF del comprobante de la transferencia (el que descarga el banco).'); return; }
    if (f.size > 10 * 1024 * 1024) { this.marcarComprobante(a.id, 'no', 'El archivo pesa más de 10 MB.'); return; }
    this.marcarComprobante(a.id, 'leyendo', 'Leyendo el comprobante…');
    const lector = new FileReader();
    lector.onerror = () => this.marcarComprobante(a.id, 'no', 'No se pudo leer el archivo.');
    lector.onload = () => {
      this.comprobantes.calendarioDelRenglon(a.id, String(lector.result ?? '')).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => {
          if (r.estado !== 'ligado') { this.marcarComprobante(a.id, 'no', r.motivo || 'No se ligó el comprobante.'); return; }
          this.marcarComprobante(a.id, 'ligado', r.sin_autorizar
            ? 'Comprobante ligado. Salió sin autorizar: se marca pagado en un minuto y Kepler espera al estado de cuenta.'
            : (a.status === 'pending' ? 'Comprobante ligado: se marca pagado en un minuto.' : 'Comprobante ligado.'));
          this.alPagarPorComprobante();
        },
        error: (err) => this.marcarComprobante(a.id, 'no', err?.error?.message || 'No se pudo ligar el comprobante.'),
      });
    };
    lector.readAsDataURL(f);
  }

  // ── `[PGP.138]` Programar un anticipo desde el Calendario ────────────────────────────────────
  /**
   * Edgar, 2026-11-17: **sólo Dirección**, o sea quien autoriza el Calendario (la misma condición que el botón de
   * autorizar). El servidor acepta esa llave en los endpoints del anticipo. Tesorería, Finanzas y Contabilidad no:
   * «Tesorería paga, Compras registra la deuda» (`[TP.13]`, ADR-064). Compras lo sigue pidiendo en su submódulo.
   */
  readonly puedeProgramarAnticipo = computed(() => this.canAuthorize());
  readonly anticipoVisible = signal(false);
  /** El día que se está viendo (a mediodía: un cambio de horario no lo mueve de día). */
  readonly fechaDelDia = computed(() => new Date(`${this.selectedDate()}T12:00:00`));
  /**
   * El diálogo ya creó la obligación (paso 1). Paso 2: queda como un pago PROPIO en el día que se ve, con el mismo
   * alta de pagos que usa «Agregar facturas» (no se suma al pago de facturas del proveedor: el anticipo es otro
   * documento en Kepler). Si el paso 2 falla, se dice que el anticipo SÍ quedó pedido y dónde está: no se pierde ni
   * se duplica (volver a programarlo crearía otro).
   */
  async anticipoPedido(r: AnticipoPedido): Promise<void> {
    const fecha = this.selectedDate();
    this.avisoAlta.set(null);
    this.saving.set(true);
    try {
      const creado = await firstValueFrom(this.http.post<{ id?: string } | null>(`${this.base}/allocations`, {
        date: fecha, notes: r.concepto,
        items: [{ obligation_source: 'supplier_payable', obligation_id: r.obligation_id, applied_amount: r.monto }],
      }));
      await this.ordenarNuevos(fecha, creado?.id ? [creado.id] : []);
      this.avisoAlta.set(`${this.dayLong(fecha)}: anticipo a ${r.proveedor} por ${PESOS.format(r.monto)} programado; está en «Preparar».`);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'El anticipo quedó pedido, pero no entró al día', life: 12000,
        detail: `${r.proveedor} por ${PESOS.format(r.monto)}: ${this.errMsg(e, 'no se pudo poner en el día')}. Ya está en las facturas por pagar: búscalo y agrégalo con «+» (no lo vuelvas a programar).` });
    } finally {
      this.saving.set(false);
      this.invalidarDeuda();
      this.recargarPagos();
      this.loadObligations({ silencioso: true });
    }
  }
  readonly todayIso = this.today();
  printing = signal(false);
  reprogramReasonOpts = REPROGRAM_REASON_OPTS;

  // ── La semana y el día elegido ──────────────────────────────────────────
  readonly selectedDate = signal(this.todayIso);
  readonly week = signal<PaymentCalendarWeek | null>(null);
  readonly loadingWeek = signal(false);
  readonly weekError = signal<string | null>(null);
  readonly selectedDay = computed<PaymentCalendarWeekDay | null>(() => {
    const sel = this.selectedDate();
    return this.week()?.days.find((d) => d.date === sel) ?? null;
  });
  /**
   * `[PGP.76]` El orden que Tesorería acaba de dar (arrastrando o con el teclado) y que todavía no
   * vuelve del servidor. La lista se pinta así AL INSTANTE; se guarda completa, de una vez.
   */
  private readonly ordenLocal = signal<{ date: string; ids: readonly string[] } | null>(null);
  private readonly pagosDelDia = computed<PaymentCalendarAllocation[]>(() => {
    const base = this.selectedDay()?.allocations ?? [];
    const o = this.ordenLocal();
    if (!o || o.date !== this.selectedDate()) return base;
    const pos = new Map(o.ids.map((id, i) => [id, i]));
    return [...base].sort((x, y) => (pos.get(x.id) ?? Number.MAX_SAFE_INTEGER) - (pos.get(y.id) ?? Number.MAX_SAFE_INTEGER));
  });
  // ── [PGP.114] LA BANDEJA: cada pago en su etapa, de todos los días ─────────────────────
  /**
   * `[PGP.114]` Edgar (2026-11-10): «haremos una a una». Cada pago avanza solo (`[PGP.113]`: se
   * autoriza el pago, no el día), así que la pantalla entra por la ETAPA: «¿qué pagos esperan algo
   * de mí?». El día sigue siendo donde se ARMA (la semana, el tope, la propuesta, agregar facturas).
   * ⭐ La tabla, el desglose, los diálogos y la barra de preparar son los MISMOS en las dos vistas:
   * `allocations()` es lo que se ve — la etapa elegida o el día elegido.
   */
  readonly modo = signal<'etapa' | 'dia'>('etapa');
  readonly MODOS: SegOption[] = [{ label: 'Por etapa', value: 'etapa' }, { label: 'Por día', value: 'dia' }];
  readonly bandeja = signal<PaymentCalendarBandeja | null>(null);
  readonly bandejaError = signal<string | null>(null);
  readonly cargandoBandeja = signal(false);
  /** Lo que la persona eligió; null = la que tiene trabajo (`etapaInicial`). */
  readonly etapaElegida = signal<EtapaPago | null>(null);
  readonly buscarPago = signal('');
  readonly ETAPA_NOMBRE = ETAPA_NOMBRE;
  /** La etapa de un pago, con la MISMA regla en la tira, en la tabla y en sus acciones. */
  etapa(a: PaymentCalendarAllocation): EtapaPago { return etapaDelPago(a, this.todayIso, this.selectedDate()); }
  private readonly pagosBandeja = computed(() => this.bandeja()?.pagos ?? []);
  /** Cuántos pagos y cuánto dinero hay en cada etapa (todos los días). */
  readonly conteoEtapas = computed(() => {
    const n = { preparar: 0, autorizar: 0, pagar: 0, kepler: 0, pagado: 0, rebote: 0 } as Record<EtapaPago, number>;
    const monto = { preparar: 0, autorizar: 0, pagar: 0, kepler: 0, pagado: 0, rebote: 0 } as Record<EtapaPago, number>;
    const atrasados = { preparar: 0, autorizar: 0, pagar: 0, kepler: 0, pagado: 0, rebote: 0 } as Record<EtapaPago, number>;
    // [PGP.147] Los que llevan más de lo que se debe, por etapa (la frase lo dice antes de autorizar y de pagar).
    const deMas = { preparar: 0, autorizar: 0, pagar: 0, kepler: 0, pagado: 0, rebote: 0 } as Record<EtapaPago, number>;
    const deMasMonto = { preparar: 0, autorizar: 0, pagar: 0, kepler: 0, pagado: 0, rebote: 0 } as Record<EtapaPago, number>;
    let salidos = 0;
    for (const a of this.pagosBandeja()) {
      const e = this.etapa(a);
      n[e]++; monto[e] += Number(a.amount_assigned || 0);
      // [PGP.146] El que ya salió del banco no es atraso que se mueva: se dice aparte.
      if (salioDelBanco(a)) salidos++;
      else if (a.status === 'pending' && (a.lot_date ?? '') < this.todayIso) atrasados[e]++;
      const dm = this.deMas(a);
      if (dm) { deMas[e]++; deMasMonto[e] += dm.de_mas; }
    }
    return { n, monto, atrasados, deMas, deMasMonto, salidos };
  });
  readonly etapaSel = computed<EtapaPago>(() => {
    const elegida = this.etapaElegida();
    const c = this.conteoEtapas().n;
    return elegida ?? etapaInicial(c, this.canAuthorize());
  });
  /** La tira: las etapas del circuito con su cuenta; «Rebotaron» sólo si hay. Sin bandeja, sin cuenta (no se dibuja un cero). */
  readonly opcionesEtapa = computed<SegOption[]>(() => {
    const c = this.conteoEtapas().n;
    const medido = !!this.bandeja();
    return ETAPAS.filter((e) => e !== 'rebote' || c.rebote > 0)
      .map((e) => ({ label: ETAPA_NOMBRE[e], value: e, count: medido ? c[e] : undefined }));
  });
  /** Los pagos de la etapa elegida, por día (los de días pasados primero: son el atraso), filtrados por el buscador. */
  private readonly filasDeEtapa = computed<PaymentCalendarAllocation[]>(() => {
    const e = this.etapaSel();
    const q = this.buscarPago();
    const filas = this.pagosBandeja().filter((a) => this.etapa(a) === e);
    return filtrarPorBusqueda(filas, q, (a) => [this.allocationTitle(a), this.itemsBranches(a), a.folio,
      ...(a.items ?? []).flatMap((it) => [it.concept, it.doc_ref, it.beneficiary]), Number(a.amount_assigned || 0).toFixed(2)]);
  });
  /** ⭐ Lo que se ve: la etapa o el día. Todo lo de la tabla (barra, desglose, diálogos) lee de aquí. */
  readonly allocations = computed<PaymentCalendarAllocation[]>(() => {
    const m = this.modo();
    const dia = this.pagosDelDia();
    const etapa = this.filasDeEtapa();
    return m === 'etapa' ? etapa : dia;
  });
  /** `[PGP.114]` La frase de la etapa (Q.1): qué pasa en ella y qué se hace, sin abrir nada. */
  readonly fraseEtapa = computed<{ say: string; why: string | null }>(() => {
    const e = this.etapaSel();
    const { n, monto, atrasados, deMas, deMasMonto, salidos } = this.conteoEtapas();
    const k = n[e], $ = this.money(monto[e]), atr = atrasados[e];
    // [PGP.147] Lo que lleva más de lo que se debe, dicho antes de autorizar y de pagar (caso Mondelez).
    const dm = deMas[e];
    const tarde = (atr ? ` ${atr === k ? (k === 1 ? 'Es' : 'Todos son') : atr === 1 ? '1 es' : `${atr} son`} de días que ya pasaron: muévelos a otro día${e === 'preparar' ? ' antes de prepararlos' : ''}.` : '')
      + (dm ? ` ${dm === 1 ? '1 lleva' : `${dm} llevan`} ${this.money(deMasMonto[e])} más de lo que sus facturas deben hoy en Kepler: ${dm === 1 ? 'está' : 'están'} en rojo en su fila.` : '');
    if (!this.bandeja()) return { say: '', why: null };
    switch (e) {
      case 'preparar': return k
        ? { say: `${this.pagos(k)} esperan su forma de pago (${$}).${tarde}`, why: 'Método, de qué cuenta nuestra sale y a qué cuenta del proveedor llega. Preparado, pasa a que Dirección lo autorice.' }
        : { say: 'Ningún pago espera su forma de pago.', why: null };
      case 'autorizar': return k
        ? { say: `${this.pagos(k)} preparados esperan autorización (${$}).${tarde}`, why: this.canAuthorize()
            ? 'Cada pago se autoriza solo: tiene que caber en el tope de su día. Autorizado, ya no cambia (para cambiarlo se le quita la autorización).'
            : 'Los autoriza Gerencia o Dirección, uno por uno.' }
        : { say: 'Ningún pago espera autorización.', why: null };
      case 'pagar': {
        const listos = this.porMarcar().length;
        return k
          ? { say: `${this.pagos(k)} autorizados por pagar (${$}).${listos ? ` ${listos === 1 ? '1 ya salió' : `${listos} ya salieron`} del banco con su comprobante: ${listos === 1 ? 'márcalo' : 'márcalos'} pagado${listos === 1 ? '' : 's'}.` : ''}${tarde}`,
              why: '«Pagado» se habilita cuando el estado de cuenta muestra la salida y está su comprobante; si uno rebota, márcalo en su fila.' }
          : { say: 'Ningún pago autorizado espera salir.', why: null };
      }
      case 'kepler': return k
        ? { say: `${this.pagos(k)} pagados todavía sin su pago en Kepler (${$}).${salidos ? ` ${salidos === 1 ? '1 salió' : `${salidos} salieron`} del banco sin marcarse en la Suite (según la descarga del banco).` : ''}`, why: (() => {
            // [PGP.125] Lo dice el servidor; antes era fijo «apagada» y dejó de ser cierto.
            const nk = this.notaEscrituraKepler();
            // [PGP.146] Los que sólo prueba la descarga se marcan solos cuando su cuenta «usa el banco».
            // ⛔ Auditoría 2026-11-18: decía «(y van a Kepler)», y el X-D-26 sólo se escribe solo donde la escritura está
            // encendida y el ensayo pasa (la nota de arriba dice dónde): no se promete lo que no siempre pasa.
            const porDescarga = salidos ? ' Los que sólo muestra la descarga del banco los marca pagados la Suite cuando su cuenta «usa el banco» desde esa fecha (Bancos › Estados de cuenta); su X-D-26, como los demás de esta etapa. Mientras, no se mueven ni se quitan.' : '';
            return `${nk ? `${nk.titulo} ${nk.detalle} ` : ''}En cada desglose está cómo quedaría el X-D-26 y por qué todavía no está en Kepler.${porDescarga}`;
          })() }
        : { say: 'Todo lo pagado ya está en Kepler.', why: null };
      case 'pagado': {
        const porKepler = this.pagosBandeja().filter((a) => a.status === 'pending' && this.etapa(a) === 'pagado').length;
        return { say: k ? `${this.pagos(k)} pagados (${$}).` : 'Sin pagos terminados.',
          why: porKepler ? `${porKepler === 1 ? '1 lo registró' : `${porKepler} los registró`} Kepler sin marcarse en la Suite (Tesorería lo capturó a mano): siguen apartando el saldo de sus facturas. Los marcados en la Suite, de los últimos 30 días.` : 'Los marcados en la Suite, de los últimos 30 días.' };
      }
      case 'rebote': return { say: `${this.pagos(k)} rebotaron (${$}).`, why: 'Muévelos a otro día: en su fila está el motivo.' };
    }
  });
  /** `[PGP.114]` El día de un pago (la bandeja trae el suyo; una respuesta vieja, el que se está viendo). */
  diaDe(a: PaymentCalendarAllocation): string { return a.lot_date ?? this.selectedDate(); }
  /** Su día ya pasó: ya no se prepara ni se autoriza, se mueve. */
  pasado(a: PaymentCalendarAllocation): boolean { return this.diaDe(a) < this.todayIso; }
  /** `[PGP.113]` Autorizado él, o su día completo con la regla vieja. */
  autorizadoFila(a: PaymentCalendarAllocation): boolean { return estaAutorizado(a) || (this.modo() === 'dia' && this.isReleased()); }
  /** «lu 19 oct · hace 22 días» — el día del pago en la bandeja, con su atraso si ya pasó. */
  diaDelPago(a: PaymentCalendarAllocation): { dia: string; atraso: string | null } {
    const d = this.diaDe(a);
    const n = a.status === 'pending' ? diasDeAtraso(d, this.todayIso) : 0;
    return { dia: d === this.todayIso ? 'hoy' : this.dayShortMes(d), atraso: n > 0 ? (n === 1 ? 'ayer' : `hace ${n} días`) : null };
  }
  /** «vie 13 nov»: el formato del navegador dice «vie 13 de nov» y en la columna se encimaba con el proveedor (visto en la pantalla viva). */
  dayShortMes(iso: string): string { return `${this.dayShort(iso)} ${this.fmtMemo('mes', iso, { month: 'short' }).replace('.', '')}`; }
  elegirEtapa(v: string): void {
    this.etapaElegida.set(v as EtapaPago);
    this.abiertos.set({});
    this.ponerEnUrl();
  }
  cambiarModo(v: string): void {
    const m = v === 'dia' ? 'dia' : 'etapa';
    if (m === this.modo()) return;
    this.modo.set(m);
    this.abiertos.set({});
    this.ponerEnUrl();
  }
  /** Lleva a un pago a su día en la vista «Por día» (para ver su tope y sus vecinos). */
  verDia(a: PaymentCalendarAllocation): void {
    this.modo.set('dia');
    this.armado.set(null);
    this.selectedDate.set(this.diaDe(a));
    this.targetDate = this.diaDe(a);
    this.ponerEnUrl();
    this.loadWeek();
  }
  /** La vista y la etapa viajan en la URL: se puede volver con «atrás» y compartir el enlace. */
  private ponerEnUrl(): void {
    const m = this.modo();
    void this.router.navigate([], { relativeTo: this.route, replaceUrl: true, queryParamsHandling: 'merge',
      queryParams: { vista: m === 'dia' ? 'dia' : null, etapa: m === 'etapa' ? this.etapaElegida() : null, fecha: m === 'dia' ? this.selectedDate() : null } });
  }
  /**
   * `[PGP.125]` Si la Suite escribe sola el X-D-26, dónde y el último que escribió — lo dice el servidor. Antes era una
   * frase fija («la escritura automática está apagada») que desde el 2026-11-14 era falsa. null = cargando.
   */
  readonly escrituraKepler = signal<PaymentCalendarEscrituraKepler | 'error' | null>(null);
  private cargarEscrituraKepler(): void {
    if (this.escrituraKepler() !== null) return;
    this.http.get<PaymentCalendarEscrituraKepler>(`${this.base}/kepler-escritura`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (e) => this.escrituraKepler.set(e),
      error: () => this.escrituraKepler.set('error'),
    });
  }
  /** `[PGP.125]` Lo que se dice de la escritura en Kepler. Sin respuesta del servidor no se afirma nada. */
  notaEscrituraKepler(): { titulo: string; detalle: string } | null {
    const e = this.escrituraKepler();
    if (e === null) return null;
    if (e === 'error') return { titulo: 'Kepler: no se pudo saber si la Suite escribe sola el X-D-26.', detalle: 'En cada desglose está si el pago ya está en Kepler.' };
    if (!e.encendida || !e.servidores.length) return { titulo: 'Kepler: cada pago (X-D-26) se sigue capturando a mano.', detalle: 'La escritura automática está apagada.' };
    const donde = e.servidores.map((s) => this.branchLabel(s)).join(', ');
    const resto = e.servidores.length < 9 ? ' Los de las demás sucursales los captura Tesorería a mano.' : '';
    const ultimo = e.ultimo
      ? ` El último que escribió: X-D-26 ${e.ultimo.folio} (${this.branchLabel(e.ultimo.sucursal)}, ${new Date(e.ultimo.at).toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short' })}).`
      : ' Todavía no ha escrito ninguno.';
    return { titulo: `Kepler: la Suite escribe sola el X-D-26 de ${donde} cuando el estado de cuenta muestra la salida.`, detalle: `${resto}${ultimo}`.trim() };
  }
  private bandejaSeq = 0;
  loadBandeja(): void {
    this.cargarEscrituraKepler();
    const seq = ++this.bandejaSeq;
    this.cargandoBandeja.set(true);
    this.bandejaError.set(null);
    this.http.get<PaymentCalendarBandeja>(`${this.base}/bandeja`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (b) => { if (seq !== this.bandejaSeq) return; this.bandeja.set(b); this.cargandoBandeja.set(false); },
      error: (e) => { if (seq !== this.bandejaSeq) return; this.cargandoBandeja.set(false); this.bandejaError.set(this.errMsg(e, 'No se pudo leer la bandeja de pagos.')); },
    });
  }
  /**
   * `[PGP.114]` A quiénes aplica «Aplicar a los N»: pendientes sin preparar de lo que se ve, salvo los de
   * días que ya pasaron (ésos se mueven, no se preparan) y los autorizados (congelados).
   */
  readonly porPrepararAplicables = computed(() => this.allocations().filter((a) => this.etapa(a) === 'preparar' && !this.pasado(a) && !this.autorizadoFila(a)));
  /** `[PGP.261]` Los pagos a los que se les avisa al proveedor: vivos y por transferencia (o todavía sin método), igual que los lee la API. */
  readonly porTransferencia = computed(() => this.allocations().filter((a) => (a.status === 'pending' || a.status === 'executed') && (a.payment_method ?? 'transferencia') === 'transferencia').length);
  readonly totalVisible = computed(() => this.allocations().reduce((s, a) => s + Number(a.amount_assigned || 0), 0));
  /** «10 nov, 14:32» en hora de la Ciudad de México. */
  fechaHora(iso: string | null | undefined): string {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Mexico_City' });
  }
  /** `[PGP.114]` Los pendientes de la etapa cuyo día ya pasó (sin los que Kepler ya pagó: moverlos los volvería a programar). */
  readonly atrasadosDeEtapa = computed(() => {
    const enEtapa = this.modo() === 'etapa';
    // [PGP.146] Ni los que salieron del banco: moverlos los volvería a programar.
    const filas = this.allocations().filter((a) => a.status === 'pending' && this.pasado(a) && !this.pagadoEnKepler(a) && !salioDelBanco(a));
    return enEtapa ? filas : [];
  });
  moverAtrasados(): void { this.abrirMover(this.atrasadosDeEtapa()); }
  /** `[PGP.146]` En la etapa a la vista hay pagos que salieron del banco o a los que les falta la descarga para saberlo. */
  readonly pideEstadosDeCuenta = computed(() => this.modo() === 'etapa' && this.allocations().some((a) => !!this.salida(a) || !!this.sinSalida(a)));
  readonly hayFolio = computed(() => this.allocations().some((a) => !!a.folio));
  /** `[PGP.114]` Algún renglón a la vista lleva «Autorizar · Cambiar · quitar» (en las dos vistas): la columna se ensancha. */
  readonly accionesAnchas = computed(() => {
    const puede = this.canAuthorize();
    const hay = this.allocations().some((a) => this.etapa(a) === 'autorizar' && !this.pasado(a));
    return puede && hay;
  });
  /** Tras cambiar un pago: la semana y la bandeja (las dos vistas dicen lo mismo). */
  recargarPagos(): void { this.loadWeek(); this.loadBandeja(); }

  // ── [PGP.113] Autorizar UN pago (y quitarle la autorización) ──────────────────────────
  readonly autorizarObjetivo = signal<PaymentCalendarAllocation | null>(null);
  readonly quitarAutObjetivo = signal<PaymentCalendarAllocation | null>(null);
  quitarAutMotivo = '';
  autorizar(): void {
    const a = this.autorizarObjetivo();
    if (!a || this.saving()) return;
    this.saving.set(true);
    this.http.post(`${this.base}/allocations/${a.id}/autorizar`, {}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false); this.autorizarObjetivo.set(null); this.recargarPagos();
        this.toast.add({ severity: 'success', summary: 'Autorizado', detail: `${this.allocationTitle(a)} · ${this.money(a.amount_assigned)} pasa a «Por pagar».` });
      },
      error: (e) => { this.saving.set(false); this.toast.add({ severity: 'error', summary: 'No se autorizó', detail: this.errMsg(e, 'No se pudo autorizar el pago.'), life: 10000 }); },
    });
  }
  quitarAutorizacion(): void {
    const a = this.quitarAutObjetivo();
    if (!a || this.saving()) return;
    this.saving.set(true);
    this.http.post(`${this.base}/allocations/${a.id}/quitar-autorizacion`, { reason: this.quitarAutMotivo.trim() || undefined }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false); this.quitarAutObjetivo.set(null); this.quitarAutMotivo = ''; this.recargarPagos();
        this.toast.add({ severity: 'success', summary: 'Sin autorización', detail: `${this.allocationTitle(a)} regresa a «Por autorizar»; ya se puede cambiar.` });
      },
      error: (e) => { this.saving.set(false); this.toast.add({ severity: 'error', summary: 'No se quitó', detail: this.errMsg(e, 'No se pudo quitar la autorización.'), life: 10000 }); },
    });
  }

  private readonly pendientesEnOrden = computed(() => this.allocations().filter((a) => a.status === 'pending').map((a) => a.id));
  readonly pendingCount = computed(() => this.allocations().filter((a) => a.status === 'pending').length);
  readonly unrankedCount = computed(() => this.allocations().filter((a) => a.status === 'pending' && a.priority_rank == null).length);
  // `[PGP.115]` Por etapa: lo que Kepler ya pagó (su día llegó y lo saldó) no es «sin preparar».
  readonly unpreparedCount = computed(() => this.allocations().filter((a) => this.etapa(a) === 'preparar').length);
  readonly isReleased = computed(() => {
    const s = this.selectedDay()?.summary.lot_status;
    return s === 'released' || s === 'executing' || s === 'closed';
  });
  /**
   * Totales de la SEMANA (la tarjeta de cada día ya dice lo suyo; aquí no se repite el día).
   * El presupuesto sólo suma días con capacidad fijada, y cuántos faltan se dice en la nota.
   */
  // ── La semana, como CONTEXTO: las mismas cifras que traía la franja, ahora en un renglón.
  private readonly weekDays = computed(() => this.week()?.days ?? []);
  private readonly weekWithCap = computed(() => this.weekDays().filter((d) => d.summary.capacity_defined));
  readonly weekBudget = computed(() => this.weekWithCap().reduce((s, d) => s + Number(d.summary.authorized_amount ?? 0), 0));
  readonly weekAvailable = computed(() => this.weekWithCap().reduce((s, d) => s + Number(d.summary.remaining_amount ?? 0), 0));
  readonly weekNoCapDays = computed(() => this.weekDays().length - this.weekWithCap().length);
  private readonly weekPending = computed(() => this.weekDays().flatMap((d) => d.allocations).filter((a) => a.status === 'pending'));
  readonly weekUnprepared = computed(() => this.weekPending().filter((a) => !isPrepared(a)).length);

  /**
   * El paso del circuito en el que está parado el día: 1 armar · 2 preparar · 3 autorizar ·
   * 4 pagar · 5 cerrar · 6 cerrado. `[PGP.15]` Suma «cerrar»: el backend ya tenía `cerrar` y
   * `fallo`, y la pantalla no los ofrecía — el proceso no se podía terminar desde la interfaz.
   */
  /**
   * `[PGP.60]` **Con el día ya armado, los pagos van arriba** (pegados al veredicto que los nombra).
   * Sin pagos, el día está en ARMAR y arriba va lo que se agrega: el pronto pago primero (`[PGP.53]`).
   */
  readonly pagosPrimero = computed(() => this.allocations().length > 0);

  /**
   * `[PGP.60]` **Por qué se paga HOY**, en el renglón (decide el orden; antes sólo vivía en el
   * desglose). Lo que gana pronto pago va primero; si no, cómo está su factura más vieja contra el
   * día. Sin dato, null — la celda dice «—», no inventa un motivo (ADR-056).
   */
  porQueHoy(a: PaymentCalendarAllocation): { texto: string; fuerte: boolean } | null {
    // `[PGP.91]` El pronto pago YA capturado también es razón de pagar hoy: el servidor lo saca de
    // `pronto_captura` (no se cuenta dos veces), así que sin esta suma el renglón lo callaba.
    // `[PGP.101]` Con varios descuentos, sólo el renglón de pronto pago (el de volumen no es razón de pagar hoy).
    const desc = round2((a.items ?? []).reduce((s, it) => s + prontoCapturado(it), 0));
    const gana = this.numero(a.pronto_captura);
    if (desc > 0 || gana > 0) {
      const urge = (a.items ?? []).some((it) => it.pronto_estado === 'por_vencer');
      const partes = [desc > 0 ? `descuento ${this.money(desc)}` : '', gana > 0 ? `gana ${this.money(gana)}` : ''].filter(Boolean).join(' · ');
      return { texto: `${partes}${urge ? ' · cierra pronto' : ''}`, fuerte: urge };
    }
    const dia = this.diaDe(a);
    const vence = (a.items ?? []).map((it) => it.vence).filter((v): v is string => !!v).sort()[0];
    if (vence) {
      const d = Math.round((Date.parse(dia) - Date.parse(vence.slice(0, 10))) / 86_400_000);
      if (d > 0) return { texto: d === 1 ? 'vencida hace 1 día' : `vencida hace ${d} días`, fuerte: true };
      if (d === 0) return { texto: 'vence hoy', fuerte: true };
      return { texto: `vence el ${this.shortDate(vence)} (se adelanta)`, fuerte: false };
    }
    if ((a.pronto_deja_pasar ?? 0) > 0) return { texto: `deja pasar ${this.money(a.pronto_deja_pasar)}`, fuerte: false };
    return null;
  }

  /**
   * `[PGP.60]` **Dónde se acaba el tope**, en el orden de dispersión: el primer pago con el que lo
   * acumulado pasa lo autorizado. Así «excede $X» se ve en la tabla (qué queda arriba y qué abajo),
   * no sólo como cifra. Sin tope fijado no hay corte que dibujar (null).
   */
  readonly corteDelTope = computed<string | null>(() => {
    // `[PGP.114]` Sólo en el día: en la bandeja los pagos son de días distintos y no hay UN tope.
    const enDia = this.modo() === 'dia';
    const s = this.selectedDay()?.summary;
    if (!enDia || !s?.capacity_defined || s.authorized_amount == null) return null;
    let acum = 0;
    for (const a of this.allocations()) {
      acum += Number(a.amount_assigned || 0);
      if (acum > Number(s.authorized_amount) + 0.005) return a.id;
    }
    return null;
  });


  /**
   * `[PGP.15]` **El avance del día, en una línea y sin clic.** Reemplaza cuatro acordeones: medido
   * al entrar, 3 de 4 estaban cerrados —uno con TODA la deuda adentro— y al autorizar, la tabla de
   * pagos se plegaba y su contenido volvía a medias en otro paso. Lo que define el estado del día
   * se ve siempre (regla del PM: visibilidad en todo momento).
   */
  /**
   * `[PGP.33]` **Quién dispersa el día.** La etapa 4 decía `quien: 'Caja General'` fijo. Medido
   * contra prod el 2026-10-29 sobre los 4,898 pagos a proveedor del ERP: el **87.3 % del dinero**
   * ($404,105,108) sale de una cuenta de **banco** y lo dispersa **Tesorería**; Caja General son el
   * 56.7 % de los pagos por conteo pero el **12.7 % del dinero**. Nombrar sólo a una le decía a
   * quien mira el tablero que el otro no existe.
   *
   * Se deriva de la cuenta de origen de los pagos del día, no del método: una cuenta `cash` la
   * dispersa Caja General, una de banco o factoraje la dispersa Tesorería. Si no hay nada
   * preparado todavía no hay a quién nombrar, y se devuelve null en vez de inventarlo (ADR-056).
   */
  readonly ejecutoresDelDia = computed<string | null>(() => {
    const quien = new Set<string>();
    for (const a of this.allocations()) {
      if (!a.payment_method) continue;
      if (a.bank_account_kind === 'cash' || a.payment_method === 'efectivo') quien.add('Caja General');
      else if (a.bank_account_kind === 'bank' || a.bank_account_kind === 'factoraje') quien.add('Tesorería');
    }
    const orden = ['Tesorería', 'Caja General'].filter((e) => quien.has(e));
    return orden.length ? orden.join(' y ') : null;
  });


  /**
   * `[PGP.15]` La lista de la deuda está SIEMPRE con el día abierto: en el acomodo de una pantalla
   * es el panel izquierdo, y plegarla dejaba el panel vacío. Sólo un día autorizado no la tiene
   * (ya no recibe pagos).
   */
  /**
   * `[PGP.48]` Un día que ya pasó tampoco recibe facturas: lo que se le agregara quedaría apartando
   * saldo en una fecha que nadie va a pagar (el diálogo de otro día ya exigía `>= hoy`; el «+» no).
   */
  readonly diaPasado = computed(() => this.selectedDate() < this.todayIso);
  readonly verDeuda = computed(() => {
    const liberado = this.isReleased();
    const pasado = this.diaPasado();
    return !liberado && !pasado;
  });
  /**
   * `[PGP.115]` **Un día pasado SÍ recibe lo que ya se pagó ese día.** PGP.48 lo cerró para no apartar
   * saldo en una fecha que nadie va a pagar, pero Tesorería también registra después una transferencia
   * ya hecha (Edgar, 2026-11-13: un pago del 5-nov que la pantalla no dejaba poner en su día). Sólo un
   * día autorizado deja de recibir; Pronto pago sigue siendo de hoy en adelante (`verDeuda`).
   */
  readonly puedeAgregar = computed(() => !this.isReleased());
  /**
   * ⛔ `[PGP.52]` **La lista de deuda se abre al BUSCAR o con «Ver todas», no siempre.** Estaba
   * siempre abierta con ~1,000 renglones que nadie recorre (Edgar: «el 80 % es el buscador»), y
   * pedía su factura a la vista de evidencia en tandas de ~2.3 s aunque nadie la mirara. Cerrada,
   * no se pinta ni se piden evidencias; el total sigue a la vista en «Ver todas (N)».
   */
  readonly verLista = signal(false);
  /**
   * `[PGP.66]` Los paneles laterales de lo secundario. ⛔ La lista de deuda sólo existe con su panel
   * ABIERTO: el panel pinta su contenido aunque esté cerrado, y la lista pide evidencia en tandas de
   * ~2.3 s. Las cuatro señales se leen siempre (un `&&` que corta deja al computed sin dependencias).
   */
  readonly panelPronto = signal(false);
  readonly panelAgregar = signal(false);
  readonly listaAbierta = computed(() => {
    const puede = this.puedeAgregar();
    const panel = this.panelAgregar();
    const busca = !!this.busquedaAplicada();
    const pidio = this.verLista();
    return puede && panel && (busca || pidio);
  });
  abrirPronto(): void { this.panelAgregar.set(false); this.panelPronto.set(true); }

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** Abre el panel de agregar y lleva el foco al buscador (botón o tecla /). */
  abrirAgregar(): void { this.panelPronto.set(false); this.panelAgregar.set(true); this.enfocarBuscador(); }
  cerrarLista(): void {
    this.verLista.set(false);
    this.verRevision.set(false);
    if (this.busqueda()) { this.busqueda.set(''); this.buscarYa(); }
  }
  /**
   * `[PGP.52]` **El avance del día, en una línea** («Paso 2 de 5 · Preparar · Tesorería · 5 de 31
   * listos»). Eran cinco pasos con número, nombre y texto, siempre a la vista: ~60 px y 10 piezas
   * para decir en qué paso va el día, que es lo único que cambia.
   */
  /**
   * `[PGP.114]` Ya no hay «Paso N de 5» del DÍA: cada pago va en su etapa. Se dice cuántos de este
   * día hay en cada una (sólo las que tienen), en el orden del circuito.
   */
  readonly pasoTexto = computed(() => {
    const pagos = this.pagosDelDia();
    const n = new Map<EtapaPago, number>();
    for (const a of pagos) { const e = this.etapa(a); n.set(e, (n.get(e) ?? 0) + 1); }
    return ETAPAS.filter((e) => n.get(e)).map((e) => `${n.get(e)} ${ETAPA_NOMBRE[e].toLowerCase()}`).join(' · ');
  });

  /**
   * `[PGP.15]` **Los dos paneles llenan lo que queda de pantalla.** El desplazamiento de la página
   * lo hace el marco de la app (`section.pane`), no la ventana: se mide cuánto queda visible de ese
   * contenedor debajo del área de trabajo y se fija como alto. Se re-mide al cambiar el tamaño de la
   * ventana o de lo que está ARRIBA (la tira de días, el veredicto). Piso de 26rem: en una pantalla
   * baja la página se desplaza un poco en vez de dejar paneles inútiles. Angosto: sin alto fijo.
   */
  private altoObs?: ResizeObserver;
  private trabajoEl?: HTMLElement;
  @ViewChild('pgWork') set pgWorkRef(r: ElementRef<HTMLElement> | undefined) {
    this.altoObs?.disconnect();
    this.trabajoEl = r?.nativeElement;
    if (!this.trabajoEl || typeof ResizeObserver === 'undefined') return;
    const el = this.trabajoEl;
    this.altoObs = new ResizeObserver(() => this.ajustarAlto());
    for (const arriba of [el.previousElementSibling, document.querySelector('.pg-top')]) if (arriba) this.altoObs.observe(arriba);
    this.ajustarAlto();
  }
  /**
   * `[TBL.1]` **La pantalla temblaba, y éste era el lazo.** Medido en `0finanzasb` el 2026-11-02
   * con `PerformanceObserver('layout-shift')`, cinco elementos saltando a la vez:
   *
   * ```
   * section.pg-sec   844,366 1042x608 -> 838,366 1033x624   x-6  w-9  h+16
   * button.pg-rev-h   88,916  738x58  ->  88,932  738x58          y+16
   * span.pg-buscar   241,372  582x41  -> 235,372  582x41   x-6
   * button.pg-day   1375,207  253x49  -> 1364,207 251x49   x-11 w-2
   * ```
   *
   * Todo corre a la izquierda y se angosta mientras algo crece **+16 px de alto**. Ese 16 es
   * el margen que esta misma función reserva. El ciclo: el panel crece 16 px → el contenido
   * desborda → **aparece la barra de scroll del `.pane`** → la barra se come 9–11 px de ancho →
   * todo reflowea → el alto vuelve a cambiar → la barra se va → y de nuevo.
   *
   * Se corta por los dos lados:
   *   1. `scrollbar-gutter: stable` en `.pane` (`layout.component.css`): aparecer o irse la
   *      barra **deja de cambiar el ancho**, que es la mitad del lazo, y vale para toda la app.
   *   2. Acá, **histéresis de 24 px**: por debajo de eso no se re-escribe. 24 porque hay que
   *      tapar la oscilación medida (16 px) y el ancho de una barra de Windows (~15 px). El
   *      costo es que un cambio de ventana menor a 24 px no se refleja — 4 % de un panel de
   *      600 px, invisible al lado de un temblor permanente.
   *   3. Y la medición se difiere a `requestAnimationFrame`: escribir estilos **dentro** del
   *      callback de un `ResizeObserver` es lo que fuerza el reflow sincrónico de cada vuelta.
   *
   * ⚠️ Ocho hipótesis cayeron antes de ésta (el riel de pestañas, el DPI fraccional, VNC, la
   * GPU, el sidebar). Ninguna se pudo reproducir en banco: las barras de scroll de Chromium
   * headless son *overlay* y no se comen el ancho, así que **el lazo no cierra fuera de
   * Windows**. Si alguien vuelve a tocar esto, el instrumento que sí lo vio es
   * `PerformanceObserver` sobre `layout-shift` corriendo en la máquina que falla.
   */
  private altoPrev = 0;
  private altoRaf = 0;
  @HostListener('window:resize') ajustarAlto(): void {
    if (this.altoRaf) return; // ya hay una pasada pedida para este frame
    this.altoRaf = requestAnimationFrame(() => { this.altoRaf = 0; this.fijarAlto(); });
  }
  private fijarAlto(): void {
    const el = this.trabajoEl;
    if (!el) return;
    if (window.matchMedia('(max-width: 75rem)').matches) {
      el.style.removeProperty('--pg-alto');
      this.altoPrev = 0;
      return;
    }
    let pane: HTMLElement | null = el.parentElement;
    while (pane && !/(auto|scroll)/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement;
    const caja = pane ? pane.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const desplazado = pane ? pane.scrollTop : window.scrollY;
    const arriba = el.getBoundingClientRect().top - caja.top + desplazado;
    const visible = (pane ? pane.clientHeight : window.innerHeight) - arriba - 16;
    const piso = 26 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
    let alto = Math.max(piso, Math.floor(visible));
    el.style.setProperty('--pg-alto', `${alto}px`);
    // Lo que todavía sobresale (el relleno inferior de la página) se descuenta: medido, quedaban 16 px de desplazamiento.
    const sobra = pane ? pane.scrollHeight - pane.clientHeight : 0;
    if (sobra > 0 && sobra < 120 && alto - sobra >= piso) alto -= sobra;
    // La histéresis: si el valor nuevo está dentro del ruido, se conserva el anterior. Sin
    // esto, el par (alto, alto-16) se persigue para siempre y eso es exactamente el temblor.
    if (this.altoPrev && Math.abs(alto - this.altoPrev) < ALTO_HISTERESIS_PX) alto = this.altoPrev;
    this.altoPrev = alto;
    el.style.setProperty('--pg-alto', `${alto}px`);
  }

  /** `[PGP.15]` Los pagos desglosados (abiertos a sus facturas). */
  readonly abiertos = signal<Record<string, boolean>>({});
  toggleAbierto(id: string): void {
    this.abiertos.update((m) => { const n = { ...m }; if (n[id]) delete n[id]; else n[id] = true; return n; });
    // `[PGP.58]` Al abrir un pago se busca el papel de sus facturas (si ya se buscó, no se repite).
    if (this.abiertos()[id]) void this.cargarEvidencias();
  }
  /**
   * `[PGP.58]` **Desde el pago se abre la factura** (Edgar, 2026-11-04: «¿puedo ver la factura en PDF
   * o imagen? ¿el folio interno para ubicarla?»). Las llaves de las facturas de los pagos abiertos;
   * la evidencia sale del MISMO lote que la lista de deuda (`cargarEvidencias`), no de otro camino.
   */
  private refsDePagosAbiertos(): string[] {
    const ab = this.abiertos();
    return this.allocations().filter((a) => ab[a.id])
      .flatMap((a) => (a.items ?? []).map((it) => (it.entity_ref ?? '').trim()));
  }
  evidenciaDeItem(it: { entity_ref?: string | null }): PayableEvidenceRow | null {
    const ref = (it.entity_ref ?? '').trim();
    return ref ? this.evidencias().get(ref) ?? null : null;
  }
  /** Ya respondió la búsqueda de ese documento (con o sin archivo): deja de decir «buscando…». */
  evidenciaBuscada(it: { entity_ref?: string | null }): boolean {
    return this.evidenciaRespondidas().has((it.entity_ref ?? '').trim());
  }

  readonly executedCount = computed(() => this.allocations().filter((a) => a.status === 'executed').length);
  readonly failedCount = computed(() => this.allocations().filter((a) => a.status === 'failed').length);
  readonly weekDaysWithWork = computed(() => this.weekDays().filter((d) => d.allocations.some((a) => a.status === 'pending' && !isPrepared(a))).length);
  /**
   * ⛔ `[PGP.49]` El porcentaje REAL, sin tope. Usaba `usedPct()`, que se topa en 100 para que la
   * barra no se salga de su caja, y el rótulo publicaba «100 % del tope» un día al 115.4 %
   * ($7,129,178.35 de $6,178,338, medido el 2026-11-03). La barra sigue topada; el número no.
   */
  usedPctRound(d: PaymentCalendarWeekDay): number {
    const cap = Number(d.summary.authorized_amount ?? 0);
    return cap > 0 ? Math.round((Number(d.summary.assigned_amount ?? 0) / cap) * 100) : 0;
  }

  /**
   * `[PGP.13]` **Lo que NO se puede programar todavía, separado de lo que sí.**
   *
   * Las facturas de sucursal anteriores al corte del 1-oct pueden estar pagadas desde Oficinas sin
   * haberse aplicado en la sucursal: programarlas las paga **dos veces**. Y esta pantalla las
   * ordenaba **primero**, porque ordena por antigüedad — el peor lugar posible para algo que no se
   * debe tocar. Se muestran (nunca se esconden, ADR-056) pero sin botón de agregar.
   *
   * ⚠️ El criterio sale de `anterior_al_corte`, que la vista ya calcula; acá se deriva del origen
   * y de la sucursal porque la lista no trae esa columna todavía. **Declarado**: es una
   * aproximación por fecha, no la columna del ERP — ver el aviso del cajón.
   *
   * `[PGP.113]` El candado era SÓLO de fecha y no tenía salida. Ahora se sueltan las que Oficinas
   * NUNCA registró (sin copia, sin pago, sin nada aplicado): las mide el backend y llegan en
   * `corteSueltas`. Mientras no llegan, o si fallan, **todas siguen bloqueadas** (falla cerrado).
   */
  readonly corteSueltas = signal<ReadonlySet<string> | null>(null);
  readonly corteSueltasError = signal(false);
  /**
   * `[PGP.257]` Las facturas «por confirmar» que Tesorería o Finanzas liberó a mano, con las copias de Oficinas que cada una
   * bloquea. `null` = sin leer o falló: las liberadas siguen bloqueadas (falla cerrado) y el servidor rechaza la copia al
   * agendarla aunque la pantalla no la sepa bloqueada.
   */
  readonly corteLiberaciones = signal<readonly CorteLiberacionRow[] | null>(null);
  readonly corteLiberacionesError = signal(false);
  /** `[PGP.257]` Las llaves que se pueden programar: las que suelta la regla y las liberadas a mano. */
  private readonly llavesSueltas = computed<ReadonlySet<string> | null>(() => {
    const s = this.corteSueltas();
    const l = this.corteLiberaciones() ?? [];
    if (!s) return null;
    return l.length ? new Set([...s, ...l.map((x) => x.entity_ref)]) : s;
  });
  /** `[PGP.257]` La liberación de cada factura liberada, por su llave. */
  readonly liberadas = computed(() => new Map((this.corteLiberaciones() ?? []).map((l) => [l.entity_ref, l] as const)));
  /** `[PGP.257]` Las copias de Oficinas bloqueadas, cada una con la liberación que la bloquea. */
  readonly copiasBloqueadas = computed(() => {
    const m = new Map<string, CorteLiberacionRow>();
    for (const l of this.corteLiberaciones() ?? []) for (const b of l.bloquea) m.set(b, l);
    return m;
  });
  private copiaBloqueada(o: { entity_ref?: string | null }): CorteLiberacionRow | null { return this.copiasBloqueadas().get((o.entity_ref ?? '').trim()) ?? null; }
  /** `[PGP.257]` Quién libera: Tesorería y Finanzas (`FINANCE_CORTE_LIBERAR`). El servidor lo revisa igual. */
  readonly puedeLiberar = computed(() => this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.FINANCE_CORTE_LIBERAR] === true);
  /** Las de antes del corte que ya se pueden programar, para decirlo junto a las que siguen bloqueadas. */
  // [PGP.113] La señal se lee ARRIBA, siempre: leída sólo dentro del `filter`, con la lista vacía el
  // computed quedaría sin depender de ella y no se recalcularía al llegar las sueltas.
  readonly obligacionesSueltas = computed(() => {
    const s = this.corteSueltas();
    return this.obligations().filter((o) => anteriorAlCorte(o) && !bloqueadaPorCorte(o, s)).length;
  });
  // `[PGP.257]` Sólo lo que espera decisión: la copia de una factura desbloqueada ya está decidida y va en su bloque (medido en
  // la auditoría: con ella dentro, el encabezado contaba y sumaba la copia como si esperara decisión).
  readonly obligacionesEnRevision = computed(() => { const s = this.llavesSueltas(); return this.obligations().filter((o) => bloqueadaPorCorte(o, s)); });
  /** `[PGP.257]` Las copias de Oficinas que no se agendan porque su factura de sucursal se desbloqueó. */
  readonly copiasNoAgendables = computed(() => { const c = this.copiasBloqueadas(); return this.obligations().filter((o) => c.has((o.entity_ref ?? '').trim())); });
  readonly copiasNoAgendablesTotal = computed(() => this.copiasNoAgendables().reduce((t, o) => t + Number(o.available_amount ?? 0), 0));
  readonly verCopias = signal(false);
  /**
   * `[PGP.266]` Las facturas con un egreso de Caja General que Kepler no tiene. El servidor ya las resta de lo disponible y no
   * las deja programar; esto sólo dice por qué faltan en la lista. `null` = todavía no se lee.
   */
  readonly pagadasEnCaja = signal<readonly PagadaEnCajaRow[] | null>(null);
  readonly pagadasEnCajaError = signal(false);
  /** Lo que la persona decidió ver; `null` = no lo ha tocado (una búsqueda que casa abre el bloque sola). */
  readonly verPagadasEnCaja = signal<boolean | null>(null);
  /** Las pagadas ENTERAS (de las pagadas en parte se puede programar el resto y van en la lista), según la búsqueda. */
  readonly pagadasEnCajaVisibles = computed(() => {
    const q = this.busqueda().trim();
    const completas = (this.pagadasEnCaja() ?? []).filter((p) => pagadaCompletaEnCaja(p));
    return q ? filtrarPorBusqueda(completas, q, (p) => [p.proveedor, p.folio, p.caja_folio, String(p.pagado)]) : completas;
  });
  readonly pagadasEnCajaAbiertas = computed(() => { const v = this.verPagadasEnCaja(); const q = this.busqueda().trim(); return v ?? !!q; });
  readonly pagadasEnCajaTotal = computed(() => this.pagadasEnCajaVisibles().reduce((t, p) => t + Number(p.pagado), 0));
  private readonly enCajaPorLlave = computed(() => new Map((this.pagadasEnCaja() ?? []).map((p) => [p.entity_ref, p] as const)));
  textoEnCaja(p: PagadaEnCajaRow): string { return textoPagadaEnCaja(p); }
  /** El aviso de una factura que Caja General pagó sólo en parte. */
  private avisoEnCaja(o: { entity_ref?: string | null }): string | null {
    const p = this.enCajaPorLlave().get((o.entity_ref ?? '').trim());
    return p ? `Caja General ya pagó ${this.money(p.pagado)} en efectivo (${p.caja_folio}): aquí sólo sale lo que falta` : null;
  }
  /**
   * `[PGP.129]` Lo que se puede agregar a mano. ⛔ Sin los anticipos pedidos: se agregan desde su franja (o
   * «Programar») como pago PROPIO; por aquí se sumaban al pago de facturas del mismo proveedor y sucursal.
   */
  readonly obligacionesProgramables = computed(() => {
    const s = this.llavesSueltas();
    const c = this.copiasBloqueadas();
    const ant = new Set(this.anticiposPedidos().map((a) => a.obligation_id));
    return this.obligations().filter((o) => !bloqueadaPorCorte(o, s) && !c.has((o.entity_ref ?? '').trim()) && !(o.obligation_source === 'supplier_payable' && ant.has(o.obligation_id)));
  });
  /**
   * `[PGP.15]` **Cada renglón del cajón, con sus textos ya calculados.** El cajón tiene ~1,000
   * renglones y antes cada uno formateaba fecha, importe, sucursal y dos `aria-label` en CADA
   * ciclo de detección. Abrirlo congelaba la pantalla 15.9 s (medido). Se recalcula sólo cuando
   * cambia la lista o el día abierto (que entra en el `aria-label`).
   */
  readonly filasDeuda = computed(() => {
    const dia = this.dayLong(this.selectedDate());
    return this.obligacionesProgramables().map((o) => {
      const urge = o.pronto_estado === 'por_vencer';
      const pronto = o.pronto_beneficio && (urge || o.pronto_estado === 'capturable')
        ? { urge, texto: ` pierde ${this.money(o.pronto_beneficio)}${o.pronto_tasa ? ` (${this.pct(o.pronto_tasa)})` : ''}${o.pronto_fecha_limite ? ` si no se paga antes del ${this.shortDate(o.pronto_fecha_limite)}` : ''}` }
        : null;
      // [PGP.14] El credito a favor se precalcula aca, como todo lo demas de este renglon: son
      // ~1,000 filas y formatear en cada ciclo es lo que congelaba la pantalla 15.9 s.
      const cr = this.creditoDe(o);
      // [PGP.139] El anticipo que se le puede aplicar a ESTA factura (mismo acreedor y SU sucursal): no se paga
      // en efectivo lo que el anticipo ya cubre. Medido: en 90 días, $1.6 M pudieron netearse y no se netearon.
      const ant = this.anticipoLibreDe(o.payee_code, o.branch_code, o.obligation_source);
      return {
        o, pronto,
        // [PGP.141] Sólo lo aplicable a ESTA factura: su sucursal y sin anticipos (que tienen su línea). Antes sumaba todas
        // las sucursales del acreedor, y un crédito de otra sucursal no se puede aplicar aquí.
        credito: this.textoNotaDeFactura(cr, o.branch_code),
        anticipo: ant > 0.005 ? `tiene ${this.money(ant)} de anticipo sin aplicar en ${this.branchLabel(o.branch_code)}: se descuenta al pagarla` : null,
        // [PGP.16] El costo de adelantar el pago. Pedido de Edgar: «hay que hacer los pagos lo
        // mas cercano a la fecha de vencimiento».
        adelanto: this.adelantoDe(o),
        // [PGP.48] Sólo los documentos con ficha (`oblig:`) tienen factura que buscar.
        buscaEvidencia: (o.entity_ref ?? '').trim().startsWith('oblig:'),
        // [PGP.113] Si llegó hasta acá siendo de antes del corte, es porque se soltó: se dice por qué.
        // `[PGP.257]` La liberada a mano dice quién y por qué: «Oficinas no la registró» sería falso.
        suelta: anteriorAlCorte(o) ? this.porQueSeSolto(o) : null,
        enCaja: this.avisoEnCaja(o),
        motivoDesbloqueo: this.liberadas().get((o.entity_ref ?? '').trim())?.motivo ?? null,
        sucursal: this.branchLabel(o.branch_code),
        vence: this.venceTxt(o),
        importe: this.money(o.available_amount),
        tituloFicha: 'Ver la ficha completa de ' + this.docLabel(o),
        ariaAgregar: `Agregar completa al ${dia}: ${o.beneficiary} ${o.concept}`,
        ariaOtro: `Agregar con otro importe o a otro día: ${o.beneficiary} ${o.concept}`,
      };
    });
  });
  /**
   * `[PGP.15]` Cuántos renglones del cajón están pintados. Primero 50 —lo que se ve sin desplazar—
   * y el resto en tandas de 50, una por cuadro (medido: ~1 ms por renglon en desarrollo), sin bloquear la pantalla. Al terminar están todos
   * (se pueden buscar con Ctrl+F); mientras tanto el cajón dice «Mostrando N de M…».
   */
  readonly deudaVisible = signal(50);
  private rampaId = 0;
  /** Si la lista ya estaba abierta cuando cambian sus datos (buscar, agregar), no vuelve a 50: saltaría el desplazamiento. */
  private rampaAbierta = false;
  private readonly rampaDeuda = effect(() => {
    // Cerrado no se calcula nada; al abrirse, `listaAbierta` cambia y el efecto vuelve a correr.
    // [PGP.52] Era `verDeuda`: con la lista siempre abierta, siempre se pintaba y se pedía evidencia.
    if (!this.listaAbierta()) { this.rampaAbierta = false; return; }
    const total = this.filasDeuda().length;
    untracked(() => {
      cancelAnimationFrame(this.rampaId);
      let n = Math.min(this.rampaAbierta ? Math.max(this.deudaVisible(), 50) : 50, total);
      this.rampaAbierta = true;
      this.deudaVisible.set(n);
      const paso = (): void => {
        n = Math.min(n + 50, total);
        this.deudaVisible.set(n);
        if (n < total) this.rampaId = requestAnimationFrame(paso);
      };
      if (n < total) this.rampaId = requestAnimationFrame(paso);
      // [PGP.21] La evidencia se pide sin bloquear. [PGP.48] De toda la lista, no sólo de los primeros 50.
      void this.cargarEvidencias();
    });
  });

  /**
   * `[PGP.14]` **El crédito a favor que nadie aplicó, en el renglón donde se decide pagar.**
   *
   * Medido contra prod el 2026-10-26: **$8,264,176 sin aplicar en 201 documentos**, de los cuales
   * **$4,484,249 son de 54 acreedores a los que además les debemos** — ésos son los neteables.
   * Casos reales: PRODUCTOS FRUTI FRESK debe $149,640 y trae **$2,000,820** a favor; SALSA MAGA
   * debe $294,687 y trae exactamente $294,687.
   *
   * ⛔ Sin esto, la pantalla deja programar la factura completa y el crédito se queda ahí. No se
   * BLOQUEA el pago —netear es una decisión de Finanzas con el proveedor, no una regla automática—
   * pero **no se puede decidir lo que no se ve**.
   *
   * ⚠️ Es un PISO, no un dictamen: `kdxf` sobre-cuenta lo aplicado (el control de cheques da
   * 105 %), y sobre-contar lo aplicado sub-cuenta lo pendiente.
   */
  readonly creditos = signal<ReadonlyMap<string, { a_favor: number; docs: number; clases: string; por_sucursal: CreditoPorSucursal[] }>>(new Map());
  creditoDe(o: Obligation | { payee_code?: string | null }): { a_favor: number; docs: number; clases: string; por_sucursal: CreditoPorSucursal[] } | null {
    const code = (o.payee_code ?? '').trim();
    return code ? this.creditos().get(code) ?? null : null;
  }
  /**
   * El crédito del grupo que la propuesta armó. ⚠️ Se busca por el código del acreedor de sus
   * facturas, **no por el nombre**: dos proveedores pueden llamarse igual y netear contra el
   * equivocado es peor que no avisar nada.
   */
  /**
   * `[PGP.38]` El vencimiento REAL del grupo. Hace falta porque `oldest` de un grupo que entró
   * sólo por descuento es el límite de su VENTANA, no un vencimiento: usarlo en el texto de
   * «venció el…» diría que una factura venció cuando todavía no.
   */
  vencimientoDelGrupo(g: ArmadoGrupo<Obligation>): string | null {
    const fechas = g.items.map((o) => vencimiento(o)).filter((d): d is string => !!d).sort();
    return fechas[0] ?? null;
  }

  creditoDeGrupo(g: ArmadoGrupo<Obligation>): { a_favor: number; docs: number; clases: string } | null {
    for (const it of g.items) { const c = this.creditoDe(it); if (c) return c; }
    return null;
  }
  /**
   * `[PGP.21]` **La factura del proveedor, en el renglón donde se decide pagar.**
   *
   * Lo pedido era no ir a buscarla a mano. Lo que hay detrás no es un carril sino un motor:
   * `analytics.v_payable_evidence` junta TODO lo que podría probar el documento —el PDF que
   * Compras adjunta y el CFDI recibido— y puntúa cada candidato por cuántas de 5 señales
   * coinciden (importe, fecha, folio, referencia, RFC), exigiendo siempre un ancla de importe
   * o RFC y un puntaje mínimo de 3.
   *
   * Medido contra prod el 2026-10-27 sobre 2,917 documentos exigibles: **774 traen el PDF del
   * proveedor**, 369 sólo el UUID fiscal, 1,809 nada. Placebo del umbral: **0** (precisión
   * 100 %). Bajar a puntaje 2 subiría la cobertura a 59.7 % con **45 % de precisión**, o sea
   * más de la mitad de las facturas pegadas al pago equivocado: por eso no se baja.
   *
   * ⛔ Los que no tienen evidencia **dicen por qué** (ADR-056) y nunca quedan en blanco.
   *
   * ⭐ `[PGP.27]`, re-medido el 2026-10-28: el RFC del acreedor dejó de salir sólo de
   * `kdxd.c10`. Si ahí no hay nada **o lo que hay no tiene forma de RFC** (188 acreedores, 368
   * documentos por $20,232,802 — `BALO20930EL9` por `BAL020930EL9`, guiones, dígitos de menos),
   * lo resuelve el nombre normalizado contra ContPAQi y los CFDI recibidos. **1,125 → 1,291
   * documentos con evidencia (+166) y +$10,415,534**, con 0 que pierdan lo que ya tenían y
   * control negativo 0. Cuando el RFC salió de ahí, el renglón lo dice: `rfcDeducido()`.
   */
  readonly evidencias = signal<ReadonlyMap<string, PayableEvidenceRow>>(new Map());
  evidenciaDe(o: Obligation): PayableEvidenceRow | null {
    const ref = (o.entity_ref ?? '').trim();
    return ref ? this.evidencias().get(ref) ?? null : null;
  }
  /**
   * `[PGP.27]` El RFC con el que se encontró la factura, **sólo cuando no vino de Kepler**.
   *
   * Devuelve `null` —y la pantalla no dice nada— cuando el RFC salió del ERP, que es el caso
   * normal, o cuando no hay evidencia (ahí el motivo ya lo explica). Así el aviso aparece en
   * los 166 renglones donde la procedencia cambia la lectura y no en los 1,123 donde no.
   *
   * ⛔ `[PGP.32]` **Que esto devuelva un RFC ya no quiere decir que Kepler no tenga ninguno.**
   * Desde `[PGP.31]` el nombre también gana cuando Kepler tiene uno bien formado pero distinto
   * (ADR-108): 18 acreedores, 91 documentos. Cuál de los dos casos es lo dice `rfc_discrepa`, y
   * la plantilla ramifica ahí — un rótulo que afirme «Kepler no tiene RFC» sobre esos 91 miente.
   */
  rfcDeducido(e: PayableEvidenceRow): string | null {
    return e.evidencia !== 'ninguna' && e.rfc_fuente === 'nombre' && e.rfc ? e.rfc : null;
  }

  /** Qué se puede decir del documento en una línea, sin prometer lo que no hay. */
  evidenciaTexto(e: PayableEvidenceRow): string {
    if (e.evidencia === 'pdf') return 'Ver la factura del proveedor';
    if (e.evidencia === 'uuid') return 'Sin archivo; hay UUID fiscal del CFDI';
    return e.motivo ?? 'sin evidencia';
  }

  /**
   * Pide la evidencia de los documentos QUE SE VEN, en una sola llamada.
   *
   * ⛔ Una llamada por acreedor sería lo natural y está mal: la vista tiene un piso MEDIDO de ~2.2-2.5 s
   *    que no baja al filtrar, así que ese piso se multiplicaría por cada acreedor en pantalla.
   * ⛔ COSTO MEDIDO 2026-10-27, y pasa el tope: ~2.2-2.5 s. NINGUN filtro empuja a la vista
   *    (concatenada 2,886-3,722 ms · por columnas 2,135-2,599 ms · por acreedor 2,419-2,506 ms),
   *    probablemente por el DISTINCT ON, que es barrera de optimizacion. Un 371 ms que medi
   *    antes era CACHE CALIENTE y lo cite como costo: estaba mal.
   *    Por eso esta llamada es DIFERIDA y NO bloquea: la tabla se pinta completa y la marca de
   *    la factura aparece despues. Mientras no se materialice la vista, es la unica forma
   *    honesta de ofrecerla sin romper la regla de >500 ms.
   * ⚠️ No bloquea nada. Si falla, los renglones se quedan sin la marca y el resto de la pantalla
   *    sigue funcionando — la factura es una ayuda, no un requisito para programar el pago.
   */
  /**
   * ⛔ `[PGP.48]` **Antes sólo pedía los primeros 50.** El efecto que la llama corre cuando la rampa
   * acaba de pintar 50 renglones, y nadie la volvía a llamar: del 51 al ~1,000 no salía ni «Ver la
   * factura» ni el motivo — el hueco mudo que esta función existe para evitar. Ahora pide TODA la
   * lista, en tandas de 200 (el tope del endpoint) y **una tras otra**: cada consulta cuesta su piso
   * de ~2.3 s aunque se filtre, y en paralelo serían cinco a la vez contra la misma vista.
   * Mientras llega, el renglón dice «buscando la factura…»; si una tanda falla, lo dice también.
   */
  readonly evidenciaFallo = signal(false);
  private readonly evidenciaPedida = new Set<string>();
  /**
   * `[PGP.49]` Los documentos cuya búsqueda YA respondió (con o sin factura). Se cuenta por respuesta,
   * no por si llegó fila: un documento que el endpoint no devolviera dejaría «buscando…» para siempre.
   */
  private readonly evidenciaRespondidas = signal<ReadonlySet<string>>(new Set());
  /** Cuántos renglones de la lista todavía no saben si tienen factura. Lo dice una línea, no cada renglón. */
  readonly evidenciaPendientes = computed(() => {
    const listos = this.evidenciaRespondidas();
    return this.filasDeuda().filter((f) => f.buscaEvidencia && !listos.has((f.o.entity_ref ?? '').trim())).length;
  });
  private evidenciaCorriendo = false;
  // ── [PGP.158][PGP.163] El aviso fiscal del renglón, en el momento de pagar ─────────────────────
  // Edgar, 2026-11-19: «nadie revisa la bandeja de Maat; la información, en la ventana y al momento».
  /** El CFDI (y el cancelado que casa) de las facturas de los pagos por pagar, pedido EN DIFERIDO. */
  readonly cfdiRenglones = signal<Record<string, CfdiDelRenglon>>({});
  private readonly cfdiPedidos = new Set<string>();
  private cfdiCorriendo = false;
  private porPagarSinCfdi(): string[] {
    return this.allocations().filter((a) => (a.status === 'pending' || a.status === 'failed') && !this.cfdiPedidos.has(a.id)).map((a) => a.id);
  }
  private readonly pideCfdi = effect(() => {
    const faltan = this.porPagarSinCfdi().length;
    untracked(() => { if (faltan) void this.cargarCfdi(); });
  });
  private async cargarCfdi(): Promise<void> {
    if (this.cfdiCorriendo) return;
    this.cfdiCorriendo = true;
    let ids: string[] = [];
    try {
      for (;;) {
        ids = this.porPagarSinCfdi().slice(0, 150);
        if (!ids.length) return;
        ids.forEach((i) => this.cfdiPedidos.add(i));
        const r = await firstValueFrom(this.http.get<Record<string, CfdiDelRenglon>>(`${this.base}/allocations-cfdi`, { params: { ids: ids.join(',') } }));
        this.cfdiRenglones.update((m) => ({ ...m, ...(r ?? {}) }));
      }
    } catch {
      // Sin respuesta no hay aviso: NO MEDIDO, nunca «está bien». La tanda se vuelve a pedir al recargar.
      ids.forEach((i) => this.cfdiPedidos.delete(i));
    } finally {
      this.cfdiCorriendo = false;
    }
  }
  /** Los avisos fiscales de cada factura (por id de renglón), con la regla del contrato. */
  readonly avisosFiscalesPorItem = computed(() => {
    const m = this.cfdiRenglones();
    const out = new Map<string, AvisoFiscal[]>();
    for (const a of this.allocations()) {
      const fecha = a.lot_date ?? this.selectedDate();
      for (const it of a.items ?? []) {
        const renglon = m[it.id] ?? (it.cfdi ? { cfdi: it.cfdi, cancelado_uuid: null } : undefined);
        const av = avisosFiscales({ renglon, fecha_pago: fecha, hoy: this.todayIso, pagado: a.status === 'executed', metodo_pago: a.payment_method, importe: Number(it.applied_amount) || 0 });
        if (av.length) out.set(it.id, av);
      }
      // [PGP.178] Es del proveedor, no de una factura: una vez por pago, arriba de su primera factura.
      const items = a.items ?? [];
      const pc = avisoPagadasCanceladas(pagadasCanceladasDe(items.map((it) => m[it.id])));
      if (pc && items.length) out.set(items[0].id, [pc, ...(out.get(items[0].id) ?? [])]);
    }
    return out;
  });
  avisosDeItem(id: string): AvisoFiscal[] { return this.avisosFiscalesPorItem().get(id) ?? []; }
  /** La marca del pago cerrado: sólo lo que pide hacer algo, sin repetir por factura. */
  avisoDelPago(a: PaymentCalendarAllocation): string | null {
    const claves = new Set<string>();
    for (const it of a.items ?? []) for (const av of this.avisosDeItem(it.id)) if (av.nivel === 'warn') claves.add(av.clave);
    const t: string[] = [];
    if (claves.has('proveedor_69b')) t.push('proveedor en la lista 69-B del SAT');
    if (claves.has('proveedor_cancelo_pagada')) t.push('canceló una factura que ya le pagaste: pídele la sustituta');
    if (claves.has('cfdi_cancelado')) t.push('factura cancelada en el SAT');
    if (claves.has('pue_fuera_de_mes') || claves.has('pue_mes_cerrado') || claves.has('pue_pagada_fuera')) t.push('PUE fuera de su mes');
    if (claves.has('efectivo_no_deducible')) t.push('efectivo arriba de $2,000: no deducible');
    return t.length ? t.join(' · ') : null;
  }

  private async cargarEvidencias(): Promise<void> {
    if (this.evidenciaCorriendo) return;
    this.evidenciaCorriendo = true;
    let refs: string[] = [];
    try {
      for (;;) {
        // `[PGP.58]` Primero las facturas de los pagos ABIERTOS: es donde alguien está revisando.
        refs = [...this.refsDePagosAbiertos(), ...this.filasDeuda().map((f) => (f.o.entity_ref ?? '').trim())]
          .filter((r, i, all) => r.startsWith('oblig:') && all.indexOf(r) === i
            && !this.evidenciaRespondidas().has(r) && !this.evidenciaPedida.has(r))
          .slice(0, EVIDENCIA_REFS_POR_CONSULTA);
        if (!refs.length) return;
        refs.forEach((r) => this.evidenciaPedida.add(r));
        // `[PGP.231]` Las llaves van en el CUERPO: en la URL, 200 llaves + el token de un superadmin daban 431.
        const consulta: PayableEvidenceQuery = { refs };
        const rows = await firstValueFrom(this.http.post<PayableEvidenceRow[]>(`${this.base}/evidencia/consulta`, consulta));
        const m = new Map(this.evidencias());
        for (const r of rows ?? []) if (r?.entity_ref) m.set(r.entity_ref, r);
        this.evidencias.set(m);
        this.evidenciaRespondidas.set(new Set([...this.evidenciaRespondidas(), ...refs]));
        this.evidenciaFallo.set(false);
      }
    } catch {
      // Sin marca; la pantalla sigue y la línea de arriba lo dice. La tanda que falló se puede volver a pedir.
      refs.forEach((r) => this.evidenciaPedida.delete(r));
      this.evidenciaFallo.set(true);
    } finally {
      this.evidenciaCorriendo = false;
    }
  }
  reintentarEvidencias(): void {
    this.evidenciaFallo.set(false);
    void this.cargarEvidencias();
  }

  /**
   * Abre el PDF en una pestaña nueva, con URL prefirmada de 600 s.
   *
   * ⛔ Lo sirve el endpoint de PAGOS, no el de Compras: medido el 2026-10-27, de los 32 roles con
   *    `FINANCE_PAYMENTS_VER` hay **3 sin `COMPRAS_ENTRADAS_VER`** —`finanzas_operativo`
   *    (Tesorería), `contabilidad` y `auditor_externo`—, así que enlazar allá le habría dado 403
   *    justo a quien hace el pago.
   */
  abrirFactura(e: PayableEvidenceRow): void {
    if (e.evidencia !== 'pdf' || !e.ref_evidencia) return;
    firstValueFrom(this.http.get<Array<{ url: string; role: string | null }>>(
      `${this.base}/evidencia/archivo/${encodeURIComponent(e.ref_evidencia)}`,
    )).then((files) => {
      // La factura primero; si no viene rotulada, el primer archivo que haya.
      // ⛔ [PGP.59] Sólo se abre una URL http(s): una LLAVE del bucket (el servidor no pudo
      // firmarla) abría «Cannot GET …» en una pestaña nueva. Misma regla que doc-viewer `servible()`.
      const abribles = (files ?? []).filter((x) => /^https?:\/\//i.test(x?.url ?? ''));
      const f = abribles.find((x) => x.role === 'factura') ?? abribles[0];
      if (f) window.open(f.url, '_blank', 'noopener');
      else if ((files ?? []).length) this.toast.add({ severity: 'error', summary: 'No se pudo preparar la factura', detail: 'Está guardada, pero el servidor no pudo generar su enlace de lectura. Avisa a Sistemas.', life: 10000 });
      else this.toast.add({ severity: 'warn', summary: 'Sin archivo', detail: 'El comprobante existe pero no trae un archivo que pueda abrir.' });
    }).catch((e) => this.toast.add({
      severity: 'error', summary: 'No pude abrir la factura',
      // El servidor dice la causa (almacén sin configurar, comprobante inexistente); si no la dice, el caso conocido.
      detail: e?.error?.message || 'El enlace se firma al momento y expira en 10 minutos. Intenta de nuevo.',
      life: 10000,
    }));
  }

  // ── [PGP.17] El desglose: qué aplicar, de qué tipo, y qué ya se aplicó ──────────────────────
  readonly creditoAbierto = signal<{ code: string; nombre: string } | null>(null);
  readonly creditoDetalle = signal<Array<{ sucursal: string; clase: string; folio: string; referencia: string | null; fecha: string | null; importe: number; aplicado: number; a_favor: number; pendiente: boolean }>>([]);
  readonly creditoCargando = signal(false);
  readonly creditoError = signal<string | null>(null);
  /** Lo pendiente primero: es lo único sobre lo que se puede actuar. */
  readonly creditoPendientes = computed(() => this.creditoDetalle().filter((d) => d.pendiente));
  readonly creditoAplicados = computed(() => this.creditoDetalle().filter((d) => !d.pendiente));
  readonly creditoTotalPendiente = computed(() => this.creditoPendientes().reduce((s, d) => s + Number(d.a_favor), 0));
  readonly creditoTotalAplicado = computed(() => this.creditoAplicados().reduce((s, d) => s + Number(d.aplicado), 0));

  /**
   * `[PGP.17]` Abre el desglose de un acreedor. Pedido de Edgar: *«especificando todo tipo de
   * descuento para que sepan qué aplicar desde Suite»* — el aviso dice CUÁNTO, esto dice **de qué
   * tipo, de qué documento y si ya se aplicó**, que es lo único con lo que alguien puede actuar.
   */
  abrirCreditos(code: string | null | undefined, nombre: string): void {
    const c = (code ?? '').trim();
    if (!c) return;
    this.creditoAbierto.set({ code: c, nombre });
    this.creditoDetalle.set([]);
    this.creditoError.set(null);
    this.creditoCargando.set(true);
    this.http.get<SupplierCreditRow[]>(
      `${this.base}/creditos-a-favor/${encodeURIComponent(c)}`,
    ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (rows) => { this.creditoDetalle.set(rows ?? []); this.creditoCargando.set(false); },
      // ⛔ Error ≠ vacío: «no se pudo leer» no se puede pintar como «no tiene descuentos».
      error: (e) => { this.creditoError.set(e?.error?.message || 'No se pudo leer el desglose.'); this.creditoCargando.set(false); },
    });
  }

  /**
   * `[PGP.113]` Las llaves de las facturas de antes del corte que se pueden programar. ⛔ Si falla,
   * queda `null` y TODAS siguen bloqueadas (falla cerrado): soltar de más paga dos veces.
   */
  private loadCorteSueltas(): void {
    this.http.get<CorteSueltaRow[]>(`${this.base}/corte-sueltas`)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (rows) => {
          this.corteSueltas.set(new Set((rows ?? []).map((r) => r.entity_ref)));
          this.corteSueltasError.set(false);
        },
        error: () => { this.corteSueltas.set(null); this.corteSueltasError.set(true); },
      });
    // `[PGP.257]` Las liberadas a mano y sus copias bloqueadas. Si falla, las liberadas siguen bloqueadas.
    this.http.get<CorteLiberacionRow[]>(`${this.base}/corte-liberaciones`)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (rows) => { this.corteLiberaciones.set(rows ?? []); this.corteLiberacionesError.set(false); },
        error: () => { this.corteLiberaciones.set(null); this.corteLiberacionesError.set(true); },
      });
    // `[PGP.266]` Lo que Caja General ya pagó en efectivo. Si falla no suelta nada: el freno es del servidor.
    this.http.get<PagadaEnCajaRow[]>(`${this.base}/pagadas-en-caja`)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (rows) => { this.pagadasEnCaja.set(rows ?? []); this.pagadasEnCajaError.set(false); },
        error: () => { this.pagadasEnCaja.set(null); this.pagadasEnCajaError.set(true); },
      });
  }

  // ── `[PGP.257]` Liberar a mano una factura «por confirmar» ─────────────────────────────────
  /** El renglón de una factura de antes del corte que se puede agregar: por qué se soltó. */
  porQueSeSolto(o: Obligation): string {
    const l = this.liberadas().get((o.entity_ref ?? '').trim());
    return l ? `antes del corte: la desbloqueó ${l.por} el ${diaYMes(l.cuando)}` : 'antes del corte, pero Oficinas no la registró ni la pagó';
  }
  /** La factura de sucursal de una liberación, en palabras («Padre Hidalgo 0000456»). */
  facturaLiberada(l: CorteLiberacionRow): string {
    const k = leerLlaveDeObligacion(l.entity_ref);
    return k ? `${this.branchLabel(k.sucursal)} ${k.folio}` : l.entity_ref;
  }
  /** Por qué una copia de Oficinas está en «por confirmar». */
  textoCopiaBloqueada(o: Obligation): string | null {
    const l = this.copiaBloqueada(o);
    return l ? `Copia de Oficinas de ${this.facturaLiberada(l)}, que ${l.por} desbloqueó el ${diaYMes(l.cuando)}: se paga por ésa.` : null;
  }
  /** El diálogo «Desbloquear factura por confirmar» (su evidencia, el motivo y el envío viven en él). */
  readonly dlgLiberar = viewChild.required(CalendarioLiberarCorteDialogComponent);
  /** Se desbloqueó: se suma a las liberadas, se avisa y se vuelven a leer las sueltas. */
  alLiberar(l: CorteLiberacionRow): void {
    this.corteLiberaciones.set([l, ...(this.corteLiberaciones() ?? []).filter((x) => x.entity_ref !== l.entity_ref)]);
    this.toast.add({ severity: 'success', summary: 'Desbloqueada: ya se puede agregar', life: 8000,
      detail: l.bloquea.length ? `Se ${l.bloquea.length === 1 ? 'bloqueó su copia' : `bloquearon sus ${l.bloquea.length} copias`} de Oficinas: sólo se paga una.` : 'No tenía copia de Oficinas sin pagar.' });
    this.loadCorteSueltas();
  }
  /** Su copia de Oficinas ya está en un pago: cerrar el panel y llevar a ese día. */
  irAlPagoDeLaCopia(dia: string): void { this.panelAgregar.set(false); this.irAlDia(dia); }

  /** `[PGP.263]` R3 — el diálogo «No era esta salida» (la lectura, el motivo y el envío viven en él). */
  readonly dlgNoEraEstaSalida = viewChild.required(NoEraEstaSalidaDialogComponent);
  abrirNoEraEstaSalida(a: PaymentCalendarAllocation): void {
    this.dlgNoEraEstaSalida().abrir({ id: a.id, titulo: this.allocationTitle(a), importe: a.amount_assigned }, this.siguienteHabil(), this.todayIso);
  }
  /** Se regresó: si se movió, el nuevo se forma al final de su día; se recarga y se dice dónde quedó. */
  async alRegresarPago(r: PagoRegresado): Promise<void> {
    if (r.fecha && r.nuevoId) await this.ordenarNuevos(r.fecha, [r.nuevoId]);
    this.invalidarDeuda();
    this.reload();
    if (r.noSeMovio) {
      this.toast.add({ severity: 'warn', summary: 'Quedó pendiente, pero no se movió', detail: r.noSeMovio, life: 10000 });
    } else {
      this.toast.add({ severity: 'success', summary: r.fecha ? 'Regresó y se movió' : 'Regresó a pendiente',
        detail: r.fecha ? `${r.titulo} pasó al ${this.dayLong(r.fecha)}.` : `${r.titulo} sigue en su día, por pagar.` });
    }
  }

  /** `[PGP.141]` «Esta factura tiene notas de crédito aplicables…»: lo de SU sucursal, o nada. */
  textoNotaDeFactura(cr: { por_sucursal: CreditoPorSucursal[] } | null, sucursal: string | null | undefined): string | null {
    const n = notaAplicable(cr?.por_sucursal, sucursal);
    return n ? `Esta factura tiene notas de crédito aplicables: ${this.money(n.a_favor)} (${n.clases}) en ${this.branchLabel(sucursal)}` : null;
  }
  /**
   * `[PGP.141]` «Este proveedor tiene notas de crédito aplicables…» en la fila del pago, sin desplegarlo: donde se decide
   * cuánto se transfiere. «Ver» abre el desglose de `[PGP.17]`. Aplicarlas se hace en Kepler (la Suite todavía no escribe
   * ese movimiento); el aviso es para no pagar de más.
   */
  notasDelPago(a: PaymentCalendarAllocation): { texto: string; code: string } | null {
    if (a.status !== 'pending') return null;
    const it = a.items.find((x) => x.payee_code && x.branch_code);
    if (!it?.payee_code) return null;
    const n = notaAplicable(this.creditos().get(it.payee_code.trim())?.por_sucursal, it.branch_code);
    return n ? { texto: `Este proveedor tiene notas de crédito aplicables en ${this.branchLabel(it.branch_code)}: ${this.money(n.a_favor)} (${n.clases})`, code: it.payee_code } : null;
  }
  /** `[PGP.48]` Un mapa vacío por falla no es un mapa vacío por dato: se dice junto al buscador. */
  readonly creditosError = signal(false);
  private loadCreditos(): void {
    this.http.get<SupplierUnappliedCreditRow[]>(`${this.base}/creditos-a-favor`)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (rows) => {
          this.creditos.set(new Map((rows ?? []).filter((r) => r.con_deuda_viva)
            .map((r) => [r.proveedor, { a_favor: Number(r.a_favor), docs: r.docs, clases: r.clases, por_sucursal: r.por_sucursal ?? [] }])));
          this.creditosError.set(false);
        },
        // ⛔ Que falle esto NO puede tumbar la pantalla: es un aviso, no el dato con el que se paga.
        // [PGP.48] Pero tampoco se calla: decía «se declara en consola» y no se declaraba en ningún lado,
        // así que $4.5M de crédito a favor desaparecían de los renglones sin que nadie lo supiera.
        error: () => { this.creditos.set(new Map()); this.creditosError.set(true); },
      });
  }

  /** El orden de la lista de deuda, como una sola decisión en vez de dos casillas sueltas. */
  /**
   * ⛔ `[PGP.50]` **Por omisión, lo más cercano a hoy.** Era «Vence primero» (vencimiento
   * ascendente) y la lista se topa en 1,000: entregaba las 1,000 MÁS VIEJAS. Medido el 2026-11-03,
   * el corte caía en el 1-jun-2026 y **0 de las 160 facturas que vencen esta semana
   * ($9,022,851.47) estaban en la lista**, mientras el rótulo decía «las más próximas a vencer».
   * Con `cercania`: 160 de 160. El orden viejo sigue, con el nombre que dice lo que hace.
   */
  readonly ordenOpts = [
    // [PGP.51] Cortos: el selector mide 8.5rem y «Más cercanas a hoy» salía cortado con «…».
    { label: 'Cerca de hoy', value: 'cercania' },
    { label: 'Más vencidas', value: 'vencimiento' },
    { label: 'Pierde descuento', value: 'descuento' },
  ];
  ordenSel: 'cercania' | 'vencimiento' | 'descuento' = 'cercania';
  /** Lo que dice el resumen de la lista sobre QUÉ parte trae cuando viene topada. */
  ordenDice(): string {
    return this.ordenSel === 'descuento' ? 'las que pierden descuento primero'
      : this.ordenSel === 'vencimiento' ? 'las más vencidas primero'
      : 'las más cercanas a hoy, vencidas o por vencer';
  }
  onOrden(): void { this.loadObligations(); }

  /** El primer pago al que le falta algo: el que el veredicto nombra y al que lleva su botón. */
  primerIncompleto(): PaymentCalendarAllocation | null {
    return this.allocations().find((a) => this.etapa(a) === 'preparar') ?? null;  // [PGP.115] la misma regla que «faltan N»
  }
  /** Qué le falta, dicho con el nombre del campo que hay que llenar. */
  faltaDe(a: PaymentCalendarAllocation): string {
    if (!a.payment_method) return 'el método';
    if (a.payment_method !== 'efectivo' && !a.bank_account_id) return 'la cuenta de origen';
    if (a.payment_method === 'transferencia' && !(a.destination_account_text ?? '').trim()) return 'la cuenta destino';
    return 'un dato';
  }

  /**
   * `[PGP.11]` **El veredicto: qué falta, dicho en una frase, con el botón que lo destraba.**
   *
   * `[PGP.15]` Cubre el proceso ENTERO —de la propuesta al cierre— y su botón hace lo que dice:
   * guardar la propuesta, preparar, autorizar, marcar los pagados, mover el que rebotó y cerrar el
   * día. Antes el veredicto terminaba en «Autorizado» y el proceso no tenía salida en la pantalla.
   * Y ya no lleva tono salvo cuando algo está MAL: «bien» y «falta» eran verde y ámbar, dos
   * colores para decir lo que la frase ya dice.
   */
  readonly verdict = computed<Verdict>(() => {
    const day = this.selectedDay();
    if (!day) return { tone: 'muted', say: 'Elige un día en la tira de arriba.', why: null, action: null };
    const s = day.summary;

    /*
     * `[PGP.48]` **Un día que ya pasó con pagos pendientes está MAL, no «faltan por preparar».**
     * Antes este día caía en las ramas de abajo como si todavía se fuera a pagar. Medido el
     * 2026-11-03: 23 pagos, $5,696,319.13, en 5 días del 19 al 29-oct, ninguno preparado — y cada
     * uno aparta el saldo de sus facturas, que por eso no salían en la lista ni en la propuesta.
     */
    if (!this.isReleased() && this.diaPasado() && this.pendingCount() > 0) {
      /*
       * `[PGP.96]` **Lo que Kepler ya pagó no «no se pagó».** Medido el 2026-11-06: el 3-nov decía
       * «sus 17 pagos no se pagaron ($4,442,169.62)» y Kepler tenía pagados 30 de los 71 pendientes
       * de días pasados. Ahora el veredicto cuenta sólo lo que falta y dice aparte lo que se pagó.
       */
      const pend = this.pendientesSinPagar();
      const conc = this.conciliadosDelDia();
      const totalConc = this.conciliadosTotal();
      // [PGP.146] Los que la descarga del banco muestra salidos: no «no se pagaron», les falta Kepler.
      const sal = this.salidosDelDia();
      const totalSal = sal.reduce((t, a) => t + Number(a.amount_assigned || 0), 0);
      const salTxt = sal.length ? `${sal.length === 1 ? '1 salió' : `${sal.length} salieron`} del banco (${this.money(totalSal)}) y falta su pago en Kepler. ` : '';
      if (!pend.length) {
        return { tone: sal.length ? 'muted' : 'ok',
          say: conc.length
            ? `Este día ya pasó y Kepler registra ${conc.length === 1 ? 'su pago' : `${sal.length ? '' : 'sus '}${conc.length} pagos`} (${this.money(totalConc)}).${sal.length ? ` ${salTxt.trim()}` : ''}`
            : `Este día ya pasó: ${salTxt.trim()}`,
          why: `En «Cómo sale» de cada pago está el documento de Kepler que lo saldó o la salida del banco. No hay nada que mover.${sal.length ? ' Lo que salió del banco lo marca pagado la Suite cuando su cuenta «usa el banco» desde esa fecha (Bancos › Estados de cuenta).' : ''}`,
          action: null };
      }
      const total = pend.reduce((t, a) => t + Number(a.amount_assigned || 0), 0);
      const yaPagados = (conc.length ? `${conc.length === 1 ? 'Otro ya lo pagó' : `Otros ${conc.length} ya los pagó`} Kepler (${this.money(totalConc)}). ` : '') + salTxt;
      return { tone: 'bad',
        say: `Este día ya pasó y ${pend.length === 1 ? (conc.length ? 'un pago no se pagó' : 'su pago no se pagó') : `${conc.length ? '' : 'sus '}${pend.length} pagos no se pagaron`} (${this.money(total)}).`,
        why: `${yaPagados}Mientras sigan aquí apartan el saldo de sus facturas: no salen en «Agregar facturas» ni en la propuesta. Muévelos a otro día, o quita con la X los que ya no van.`,
        action: { kind: 'mover', label: pend.length === 1 ? 'Moverlo a otro día' : `Mover los ${pend.length} a otro día`, icon: 'pi-calendar' } };
    }

    if (this.isReleased()) {
      const n = this.allocations().length;
      const ex = this.executedCount();
      // [PGP.14] Un pago rebotado es lo primero: lo urgente no puede quedar debajo de «Autorizado».
      const fallidos = this.allocations().filter((a) => a.status === 'failed');
      if (fallidos.length) {
        const f = fallidos[0];
        return { tone: 'bad',
          say: fallidos.length === 1 ? 'Un pago rebotó y hay que moverlo a otro día.' : `${fallidos.length} pagos rebotaron y hay que moverlos a otro día.`,
          why: `${this.allocationTitle(f)} · ${this.money(f.amount_assigned)} — ${f.failure_reason || 'sin motivo registrado'}.`,
          action: { kind: 'rebote', label: 'Mover a otro día', icon: 'pi-calendar' } };
      }
      if (s.lot_status === 'closed') {
        return { tone: 'ok', say: 'El día está cerrado.', why: `${ex} de ${this.pagos(n)} marcados como pagados.`, action: null };
      }
      const pend = this.pendingCount();
      if (pend > 0) {
        // `[PGP.104]` Sólo se marca lo que prueban el estado de cuenta y su comprobante (F2).
        const listos = this.porMarcar().length;
        const esperan = this.porPagar().length - listos;
        return { tone: 'ok',
          say: `Autorizado: ${this.pagos(pend)} por pagar, ${this.money(this.porPagarTotal())}.`,
          why: `${this.ejecutoresDelDia() ?? 'Quien dispersa'} ejecuta con la instrucción impresa, que dice pago por pago a quién le toca. «Pagado» se habilita cuando el estado de cuenta muestra la salida y está su comprobante${esperan > 0 ? ` (${esperan === 1 ? 'a 1 todavía le falta' : `a ${esperan} todavía les falta`}: el porqué está en su desglose)` : ''}; si uno rebota, márcalo en su fila.`,
          action: listos ? { kind: 'pagar', label: listos === 1 ? 'Marcar pagado' : `Marcar los ${listos} pagados`, icon: 'pi-check' } : null };
      }
      return { tone: 'ok', say: 'Todos los pagos se marcaron: falta cerrar el día.',
        why: `${ex} de ${this.pagos(n)} marcados como pagados. Cerrar deja el día como terminado.`,
        action: { kind: 'cerrar', label: 'Cerrar el día', icon: 'pi-lock' } };
    }
    /*
     * ⛔ `[PGP.48]` Este «sin tope» iba ANTES de la rama del día vacío, así que la propuesta que
     * `[PGP.42]` arma para un día sin tope salía con casillas y SIN botón para guardarla: marcar no
     * llevaba a ningún lado. Ahora sólo responde aquí el día sin tope que ya tiene pagos; el vacío
     * sigue abajo, donde está la propuesta, y lo dice ahí.
     */
    const sinTope = !s.capacity_defined;
    if (sinTope && this.allocations().length) {
      return { tone: 'muted', say: 'Presupuestos no fijó el tope de este día.',
        why: 'Se pueden armar pagos, pero el día no se autoriza hasta que lo fije.', action: null };
    }
    if (s.exceeded) {
      const say = `Excede el tope del día por ${this.money(Math.abs(Number(s.remaining_amount ?? 0)))}.`;
      // [PGP.51] PRIMERO lo que el ERP ya no debe: quitarlo no cuesta nada y baja el exceso. Mover
      // pagos que sí se deben mientras eso sigue adentro es mover dinero de más.
      const exceso = Math.abs(Number(s.remaining_amount ?? 0));
      const saldado = this.saldadasDelDiaTotal();
      if (saldado > 0.005) {
        const resta = exceso - saldado;
        return { tone: 'bad', say,
          why: resta > 0.005
            ? `De lo comprometido, ${this.money(saldado)} el ERP ya no lo debe: quitarlo es lo primero y deja el exceso en ${this.money(resta)}. Después se propone qué mover.`
            : `De lo comprometido, ${this.money(saldado)} el ERP ya no lo debe: quitarlo deja el día dentro del tope.`,
          action: { kind: 'saldadas', label: `Quitar lo que el ERP ya no debe (${this.moneyShort(saldado)})`, icon: 'pi-times' } };
      }
      // [PGP.50] Decía «Mueve o quita pagos» sin botón, y el sistema ya sabe qué mover y a dónde.
      const p = this.propuestaExceso();
      if (p) {
        const cuantos = p.pagos.length === 1 ? 'el último pago' : `los últimos ${p.pagos.length}`;
        const n = p.pagos.length === 1 ? '1 pago' : `${p.pagos.length} pagos`;
        // [PGP.73] Lo que se juega antes del clic: los que se mueven y traen pronto pago abierto.
        const conPronto = p.pagos.filter((a) => (a.pronto_captura ?? 0) > 0);
        const pronto = conPronto.length
          ? ` Ojo: ${conPronto.length === 1 ? 'uno trae' : `${conPronto.length} traen`} pronto pago (${this.money(conPronto.reduce((s, a) => s + (a.pronto_captura ?? 0), 0))}).`
          : '';
        // [PGP.77] Sólo lo que el botón no dice: cuánto se mueve. A dónde va lo dice el botón, y
        // cuál va a qué día, la ventana que abre.
        return { tone: 'bad', say,
          why: p.destinos
            ? `Mover ${cuantos} del orden (${this.money(p.total)}) lo resuelve.${pronto}`
            : `Mover ${cuantos} del orden (${this.money(p.total)}) lo resuelve, pero lo libre de la semana no alcanza: elige la fecha.${pronto}`,
          action: { kind: 'exceso', label: p.destinos ? `Mover ${n} al ${this.diasDestino(p.destinos)}` : `Mover ${n} a otro día`, icon: 'pi-calendar' } };
      }
      return { tone: 'bad', say, why: 'Mueve o quita pagos, o pide a Presupuestos ampliarlo.', action: null };
    }
    if (!this.allocations().length) {
      /*
       * `[PGP.15]` **La propuesta ya está hecha al entrar.** Antes había que encontrar y apretar
       * «Sugerir armado» para ver algo que el sistema ya sabía calcular; ahora el botón principal
       * es guardarla, y el orden de pago se propone solo al guardar.
       */
      if (day.date < this.todayIso) return { tone: 'muted', say: 'Este día ya pasó y no tuvo pagos.', why: null, action: null };
      if (this.armadoCargando()) return { tone: 'muted', say: 'Calculando la propuesta para este día…', why: 'Se lee toda la deuda una sola vez.', action: null };
      const err = this.armadoError();
      if (err) return { tone: 'muted', say: 'No se pudo calcular la propuesta.', why: err, action: { kind: 'proponer', label: 'Reintentar', icon: 'pi-refresh' } };
      const arm = this.armado();
      const n = this.armadoChosen().length;
      if (arm && n) {
        const parcial = this.armadoUniverso();
        return { tone: 'ok',
          say: sinTope ? `Propuesta: ${this.pagos(n)} marcados por ${this.money(this.armadoTotal())}.`
                       : `Propuesta: ${this.pagos(n)} por ${this.money(this.armadoTotal())}, caben en el tope.`,
          why: (sinTope
            ? 'Presupuestos no fijó el tope de este día: se puede guardar, pero el día no se autoriza hasta que lo fije. Al guardarla, el orden de pago se propone solo.'
            : 'Abajo está cada pago: quita lo que no quieras pagar hoy. Al guardarla, el orden de pago se propone solo.') + (parcial ? ' ' + parcial : ''),
          action: { kind: 'armar', label: 'Guardar la propuesta', icon: 'pi-check' } };
      }
      if (arm) {
        if (sinTope && arm.length) {
          return { tone: 'muted', say: 'Marca en la propuesta lo que entra este día.',
            why: 'Presupuestos no fijó el tope, así que nada viene marcado solo. Al marcar, aquí aparece el botón para guardarla.', action: null };
        }
        return { tone: 'muted', say: arm.length ? 'Nada de lo vencido cabe en el tope de este día.' : 'No hay facturas vencidas ni por vencer para este día.',
          why: 'Si hay que pagar algo, agrégalo desde «Agregar facturas».' + (sinTope ? ' Presupuestos no fijó el tope de este día.' : ''), action: null };
      }
      return { tone: 'muted', say: 'Este día no tiene pagos.',
        why: 'Agrégalos desde «Agregar facturas».' + (sinTope ? ' Presupuestos no fijó el tope de este día.' : ''), action: null };
    }
    if (this.pendingCount() === 0) return { tone: 'muted', say: 'Este día no tiene pagos pendientes.', why: null, action: null };
    if (this.unpreparedCount() > 0) {
      // [PGP.13] El veredicto NOMBRA el renglón y su botón lleva a arreglarlo (DESIGN §Q.3 y §Q.4).
      const a = this.primerIncompleto()!;
      const n = this.unpreparedCount();
      // [PGP.15] SIN botón aquí: repetía lo que ya hace «Para los N pagos» (Edgar: «estás repitiendo dos
      // veces el botón de elegir método»). La frase dice dónde se resuelve; el botón principal del paso es
      // «Aplicar a los N», en la barra de los pagos, y lo de un solo pago es «Preparar» en su fila.
      const sinMetodo = this.allocations().filter((x) => this.etapa(x) === 'preparar' && !x.payment_method).length;
      // [PGP.44] El rótulo se cita TEXTUAL: si el botón dice «Para 1 pago» y esto manda a
      // «Para los 1 pagos», el aviso apunta a algo que no existe en pantalla.
      // [PGP.49] El rótulo de la barra cambió a «Para los N sin preparar»: se cita igual.
      // [PGP.60] Y volvió a cambiar a «Los N sin preparar:» (PGP.52) sin que esto lo siguiera: el
      // veredicto citaba un rótulo que no existía en pantalla (visto en captura el 2026-11-04).
      // [PGP.75] Con el historial cubriendo a alguno, lo único que se decide es de qué cuenta sale el día.
      const conHistorial = [...this.sugerencias().values()].filter((x) => x.metodo).length;
      const donde = conHistorial > 1
        ? `El historial trae el método de ${conHistorial}: elige abajo de qué cuenta sale el día y aplica, en «Los ${this.unpreparedCount()} sin preparar»`
        : sinMetodo > 1 ? `Elige método y cuenta de origen abajo, en «Los ${this.unpreparedCount()} sin preparar»` : `Usa «Preparar» en su fila`;
      return { tone: 'ok',
        say: n === 1 ? `Falta ${this.faltaDe(a)} de 1 pago para que se pueda autorizar.`
                     : `Faltan ${n} de ${this.pendingCount()} pagos por preparar.`,
        why: `${donde}. ${this.allocationTitle(a)} · ${this.money(a.amount_assigned)} — le falta ${this.faltaDe(a)}.`,
        action: null };
    }
    /*
     * `[PGP.114]` Ya no se ordena ni se autoriza el DÍA (`[PGP.113]`): cada pago preparado se autoriza
     * solo, en la bandeja. El día dice cuántos esperan autorización y cuántos ya salen, y lleva ahí.
     */
    const porAut = this.allocations().filter((x) => x.status === 'pending' && this.etapa(x) === 'autorizar');
    const porPag = this.allocations().filter((x) => x.status === 'pending' && this.etapa(x) === 'pagar');
    if (porAut.length) {
      return { tone: 'ok',
        say: `${porAut.length === this.pendingCount() ? (porAut.length === 1 ? 'El pago está preparado' : `Los ${porAut.length} pagos están preparados`) : `${this.pagos(porAut.length)} preparados`}: ${porAut.length === 1 ? 'espera' : 'esperan'} autorización (${this.money(porAut.reduce((t, x) => t + Number(x.amount_assigned || 0), 0))}).`,
        why: this.canAuthorize() ? 'Cada pago se autoriza solo y tiene que caber en el tope del día.' : 'Los autoriza Gerencia o Dirección, uno por uno.',
        action: { kind: 'etapa', etapa: 'autorizar', label: 'Ir a «Por autorizar»', icon: 'pi-arrow-right' } };
    }
    return { tone: 'ok',
      say: porPag.length ? `${this.pagos(porPag.length)} autorizados por pagar.` : `Los ${this.pendingCount()} pagos están autorizados.`,
      why: '«Pagado» se habilita en cada uno cuando el banco muestra la salida y está su comprobante.',
      action: porPag.length ? { kind: 'etapa', etapa: 'pagar', label: 'Ir a «Por pagar»', icon: 'pi-arrow-right' } : null };
  });
  /**
   * `[PGP.176]` La tira enseña otra semana que la elegida: se pidió una nueva y no ha llegado. La etiqueta
   * (`app-semana-picker`) ya dice la nueva; la tira vieja se atenúa para no afirmar que es ésa. No se usa
   * `loadingWeek()` a secas: también se prende al releer tras guardar, y ahí la tira sí es la semana que dice.
   */
  readonly semanaEnCamino = computed(() => {
    const w = this.week();
    const sel = this.selectedDate();
    return !!w && !w.days.some((d) => d.date === sel);
  });

  classificationFilter: string | null = null;
  /** `[PGP.15]` Lo que se escribe en el buscador (señal: la lee `gruposBusqueda` y el resumen). */
  readonly busqueda = signal('');
  /** El término con el que se pidió la lista que está a la vista (no lo que se va tecleando). */
  readonly busquedaAplicada = signal('');
  readonly buscando = signal(false);
  private busquedaTimer: ReturnType<typeof setTimeout> | null = null;
  private obligSeq = 0;
  onlyCritical = false;

  obligations = signal<Obligation[]>([]);
  loadingObligations = signal(false);
  /** `[PGP.48]` La lectura falló: la lista dice el error y su reintento, no «Sin obligaciones» ni «0 por pagar». */
  readonly obligationsError = signal<string | null>(null);
  /** `[TP.17.2]` Cuántas obligaciones hay de verdad, más allá del techo que devolvió el servidor. */
  readonly obligationsTotal = signal(0);
  /**
   * ⚠️ Lee los DOS signals siempre: nada de `&&` que corte antes del segundo. Un `computed()` que
   * no alcanza a leer una señal se queda sin esa dependencia y **no vuelve a recalcular**
   * (la compuerta `reactividad` existe por eso).
   */
  readonly obligationsTruncated = computed(() => {
    const total = this.obligationsTotal();
    const mostradas = this.obligations().length;
    return total > mostradas;
  });
  saving = signal(false);

  classificationOpts = [
    { label: 'Compromiso financiero', value: 'compromiso_financiero' },
    { label: 'Gasto', value: 'gasto' },
    { label: 'Proveedor de mercancía', value: 'proveedor_mercancia' },
  ];
  methodOpts = [
    { label: 'Transferencia', value: 'transferencia' },
    { label: 'Cheque', value: 'cheque' },
    { label: 'Efectivo', value: 'efectivo' },
    { label: 'Cargo automático', value: 'cargo_automatico' },
  ];
  /** Día al que va un pago nuevo desde «Otro importe u otro día». */
  targetDate = this.todayIso;

  quickAddVisible = false;
  quickAddTarget = signal<Obligation | null>(null);
  /** Lo tecleado, tal cual (puede traer coma de miles): se lee con `importeQuick()`. */
  quickAddAmount: number | string = 0;

  prepareVisible = false;
  prepAllocation: PaymentCalendarAllocation | null = null;
  /**
   * `[PGP.30]` Hábito de pago por `supplier_id`. Se carga una vez (316 filas, 292 ms medidos) en
   * vez de una consulta por pago: el día más cargado trae 16 pagos.
   */
  habitos = signal<ReadonlyMap<string, SupplierPaymentHabit>>(new Map());
  /** ⛔ No se funde con «no tiene hábito»: un mapa vacío por falla no es un mapa vacío por dato (ADR-056). */
  habitosError = signal(false);
  /** El hábito con el que se precargó el diálogo abierto. `null` si se eligió todo a mano. */
  habitoUsado = signal<SupplierPaymentHabit | null>(null);

  prepMethod: string | null = null;
  prepDestination = '';
  /** `[PGP.75]` La CLABE que el diálogo precargó de los comprobantes del proveedor (para decirlo y para cederle el lugar al catálogo). */
  prepDestHistorial: string | null = null;
  prepReference = '';
  prepCash = '';
  prepAccountId: string | null = null;
  prepOriginId: string | null = null;
  /**
   * `[PGP.190]` **El pago sale en varias transferencias** (Francisco, 2026-11-20). Un renglón por transferencia: su importe
   * (tecleado, se lee con `numero()`) y su cuenta de origen. La última no se teclea: lleva el resto.
   */
  prepVarias = false;
  /**
   * `[PGP.234]` Cada parte dice cómo sale (DVT4: transferencia o cheque). Un cheque lleva su número y a nombre de quién va
   * (DVT2/DVT3: en la nómina, la persona que lo cobra). `[PGP.263]` D5: el efectivo lleva su caja de salida, no una cuenta.
   */
  prepPartes: ParteDePago[] = [];
  /** `[PGP.234.1]` El mismo máximo que aplica el servidor. */
  readonly maxPartes = MAX_PARTES_POR_PAGO;
  readonly metodoDeParteOpts: { label: string; value: MetodoDeParte }[] = [
    { label: 'Transferencia', value: 'transferencia' }, { label: 'Cheque', value: 'cheque' }, { label: 'Efectivo', value: 'efectivo' }];
  /** `[PGP.234]` A nombre de quién va el cheque de un pago entero (sin partir). */
  prepNombre = '';
  readonly prepPartesError = signal<string | null>(null);
  prepSupplierId: string | null = null;
  /** `[PGP.155]` Con su banco y su CLABE: una cuenta sin CLABE restringe el origen al mismo banco. */
  prepAccounts = signal<{ id: string; label: string; bank_name: string | null; clabe: string | null; account_number?: string | null }[]>([]);
  /** Un 403/500 del catálogo NO es «el proveedor no tiene cuentas»: se dice distinto. */
  readonly prepAccountsError = signal<string | null>(null);
  /**
   * `[PGP.46]` **La CLABE que alguien ya capturó para este proveedor, esperando aprobación.**
   *
   * Medido en prod el 2026-11-03: el catálogo tiene **0 cuentas**, así que hasta hoy el diálogo
   * pedía teclear los 18 dígitos **cada vez** — el mismo proveedor, la misma CLABE, otra semana.
   * Ahora la primera captura queda pedida de alta y las siguientes la encuentran acá.
   *
   * ⛔ Se propone, **no se da por buena**: es una captura de alguien, todavía sin aprobar, y el
   * renglón lo dice con quién y cuándo. Es el patrón de `[PGP.30]` — un valor puesto solo, sin
   * decir con qué, es una orden disfrazada.
   */
  readonly prepPedida = signal<{ clabe: string; banco: string | null; quien: string | null; cuando: string | null } | null>(null);
  /**
   * `[PGP.41]` **Qué hay que pagar, sin que nadie lo pida.** Se carga al abrir la pantalla, no
   * al apretar un botón: el pedido de Edgar (2026-10-31) fue *«ya el mismo sistema me debe
   * decir qué pago»*, y una respuesta que hay que ir a buscar no es esa respuesta.
   *
   * ⛔ No arma nada solo: PROPONE. El dinero sigue saliendo con una firma.
   */
  readonly quePagar = signal<PagoSugerido[]>([]);
  readonly quePagarError = signal<string | null>(null);
  readonly quePagarGana = computed(() => this.quePagar().reduce((s, r) => s + Number(r.gana || 0), 0));

  /**
   * `[PGP.53]` **El pronto pago es la prioridad, y la pantalla lo dice con su porqué.** Edgar,
   * 2026-11-04: *«esa es la prioridad: recomendar firmemente que paguemos eso y por qué, y darle
   * prioridad en base a su vencimiento»*. Era una línea plegada debajo del buscador.
   *
   * Grupos por el día en que CIERRA el descuento (la vista ya ordena por días restantes y, dentro,
   * por lo que gana). Hoy y mañana nacen abiertos; los demás días, una línea con su cuenta.
   */
  readonly prontoGrupos = computed(() => {
    const out: { cierra: string; dias: number; filas: PagoSugerido[]; importe: number; gana: number }[] = [];
    for (const r of this.quePagar()) {
      let g = out.find((x) => x.cierra === r.cierra);
      if (!g) { g = { cierra: r.cierra, dias: Number(r.dias_restantes), filas: [], importe: 0, gana: 0 }; out.push(g); }
      g.filas.push(r);
      g.importe += Number(r.importe || 0);
      g.gana += Number(r.gana || 0);
    }
    return out;
  });
  /**
   * `[PGP.61]` **Los 3 días que cierran primero; el resto, en una línea con su cuenta** (Edgar,
   * 2026-11-04: *«no debemos mostrar tantos, 2 o 3 en pronto pago está más que perfecto»*). Eran 8
   * grupos, ~370 px. Plegar no es esconder: la línea dice cuántos días, acreedores, importe y cuánto
   * se gana adentro, y el total de arriba («en los próximos 7 días ganas») sigue contándolos.
   */
  readonly prontoVerTodos = signal(false);
  readonly prontoVisibles = computed(() => {
    const gs = this.prontoGrupos();
    return this.prontoVerTodos() ? gs : gs.slice(0, 3);
  });
  readonly prontoResto = computed(() => {
    const resto = this.prontoGrupos().slice(3);
    return {
      dias: resto.length,
      acreedores: resto.reduce((s, g) => s + g.filas.length, 0),
      importe: resto.reduce((s, g) => s + g.importe, 0),
      gana: resto.reduce((s, g) => s + g.gana, 0),
    };
  });
  /** Lo que cierra hoy o mañana: lo único que no puede esperar. */
  readonly prontoUrgente = computed(() => {
    const gs = this.prontoGrupos().filter((g) => g.dias <= 1);
    return {
      acreedores: gs.reduce((s, g) => s + g.filas.length, 0),
      importe: gs.reduce((s, g) => s + g.importe, 0),
      gana: gs.reduce((s, g) => s + g.gana, 0),
    };
  });
  /** Lo urgente pasa de lo libre del día abierto: hay que escoger, y se dice con qué criterio. */
  readonly prontoNoCabe = computed(() => {
    const s = this.selectedDay()?.summary;
    return !!s?.capacity_defined && this.prontoUrgente().importe > Number(s.remaining_amount ?? 0);
  });
  private readonly prontoAbiertos = signal<Record<string, boolean>>({});
  /**
   * `[PGP.64]` → `[PGP.66]` En la pantalla principal, «Cierra hoy» (7) y «Cierra mañana» (2) abiertos hacían
   * medir al pronto pago 449 px (medido el 2026-11-04 a 2135×1232) y por eso nacieron cerrados. Desde
   * `[PGP.66]` el pronto pago vive en su panel lateral, con lugar de sobra: lo urgente vuelve a nacer abierto.
   */
  // [PGP.66] En su panel lateral hay lugar: lo que cierra hoy o mañana vuelve a nacer abierto (PGP.53).
  prontoAbierto(g: { cierra: string; dias: number }): boolean { return this.prontoAbiertos()[g.cierra] ?? g.dias <= 1; }
  togglePronto(g: { cierra: string; dias: number }): void {
    this.prontoAbiertos.update((m) => ({ ...m, [g.cierra]: !this.prontoAbierto(g) }));
  }
  /** El acreedor con su «por qué» abierto (uno a la vez: es un desglose, no un reporte). */
  readonly prontoPorQue = signal<string | null>(null);
  prontoCierraDice(dias: number, cierra: string): string {
    return dias === 0 ? 'Cierra hoy' : dias === 1 ? 'Cierra mañana' : `Cierra el ${this.dayShort(cierra)}`;
  }
  acreedores(n: number): string { return `${n} ${n === 1 ? 'acreedor' : 'acreedores'}`; }

  /**
   * `[PGP.48]` Los días ya pasados que todavía tienen pagos pendientes (ver `pendientesAtrasados`
   * en el servicio). Se releen con la semana, porque cada escritura puede vaciar uno.
   */
  readonly atrasados = signal<PagosAtrasadosDia[]>([]);
  readonly atrasadosError = signal(false);
  /** `[PGP.146]` Pendientes de días pasados que la descarga del banco ya muestra salidos: no «siguen», se dicen aparte. */
  readonly atrasadosSalidos = signal(0);
  readonly atrasadosPagos = computed(() => this.atrasados().reduce((s, d) => s + Number(d.pagos || 0), 0));
  readonly atrasadosMonto = computed(() => this.atrasados().reduce((s, d) => s + Number(d.monto || 0), 0));
  readonly atrasadosRango = computed(() => {
    const d = this.atrasados();
    if (!d.length) return '';
    const a = this.shortDate(d[0].date);
    const b = this.shortDate(d[d.length - 1].date);
    return a === b ? a : `${a} – ${b}`;
  });
  private loadAtrasados(): void {
    this.http.get<PagosAtrasadosDia[]>(`${this.base}/pendientes-atrasados`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      // `[PGP.95]` Un día cuyos pendientes ya pagó Kepler no está atrasado: el aviso cuenta sólo lo que falta.
      next: (rows) => {
        this.atrasados.set((rows ?? []).filter((d) => Number(d.pagos) > 0));
        this.atrasadosSalidos.set((rows ?? []).reduce((s, d) => s + Number(d.salidos || 0), 0));
        this.atrasadosError.set(false);
      },
      error: () => { this.atrasados.set([]); this.atrasadosSalidos.set(0); this.atrasadosError.set(true); },
    });
  }
  /**
   * `[PGP.233]` **Por qué siguen ahí los pagos vencidos.** La línea de `[PGP.48]` decía cuántos y cuánto, nunca la
   * causa: un pago que la regla conserva con razón (Kepler ya le abonó, falta la descarga de una cuenta) se leía
   * igual que un descuido. Lo contesta la MISMA decisión que toma la pasada que libera (`decidirVencido`).
   *
   * No bloquea ni se reintenta: si no llega, la línea queda como antes (cuántos y cuánto) — jamás se dibuja «ninguno
   * retenido», que se leería como «ya está todo revisado».
   */
  readonly vencidos = signal<VencidosConMotivo | null>(null);
  private loadVencidos(): void {
    this.http.get<VencidosConMotivo>(`${this.base}/vencidos/motivos`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (v) => this.vencidos.set(v ?? null),
      error: () => this.vencidos.set(null),
    });
  }
  /**
   * `[PGP.232]` **Lo que se pagó este mes sin pasar por el Calendario.** La tabla completa (por universo, con su %)
   * ya vive en `/finanzas/salidas-banco` `[PGP.97]` y NO se repite acá: lo que faltaba era que alguien la mirara
   * —5 visitas en 14 días contra 1,913 del Calendario, medido el 2026-11-27—. Así que acá va sólo el gancho, y
   * sólo cuando hay un pago GRANDE fuera: un pago de ese tamaño que no pasó por el programa no tuvo tope de banco,
   * ni orden, ni autorización, ni aviso al proveedor.
   *
   * ⛔ Se pide aparte de `reload()` (no bloquea el día) y sólo mira el universo BANCO: el efectivo de la sucursal
   * no se programa aquí y mezclarlo diría que el Calendario cubre el 49 % cuando cubre el 94.9 %.
   */
  readonly cobertura = signal<CoberturaDelProgramaHttp | null>(null);
  private loadCobertura(): void {
    this.http.get<CoberturaDelProgramaHttp>(`${this.base}/cobertura`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (c) => this.cobertura.set(c ?? null),
      error: () => this.cobertura.set(null),
    });
  }
  /** Los pagos grandes del mes que salieron sin programarse; `null` cuando no hay ninguno (no se dibuja nada). */
  readonly grandesFuera = computed(() => {
    const c = this.cobertura();
    return c && c.grandes.length ? c : null;
  });
  textoGrandesFuera(c: CoberturaDelProgramaHttp): string {
    const n = c.grandes.length;
    const monto = this.moneyShort(c.grandes.reduce((s, g) => s + Number(g.importe), 0));
    const quien = n === 1 ? c.grandes[0].acreedor_nombre ?? c.grandes[0].acreedor : null;
    return `${n === 1 ? 'Un pago' : n + ' pagos'} por ${monto} ${n === 1 ? 'salió' : 'salieron'} este mes sin pasar por el Calendario${quien ? ` (${quien})` : ''}`;
  }
  /** `[PGP.233]` El motivo en llano, en el orden en que una persona lo arreglaría: primero lo que depende de nosotros. */
  readonly porQueSiguen = computed<string | null>(() => {
    const v = this.vencidos();
    if (!v || !v.retenidos.length) return null;
    const texto: Record<string, string> = {
      banco_sin_medir: 'esperan la descarga del banco',
      banco: 'ya salieron del banco',
      kepler_pagado: 'Kepler ya los pagó',
      kepler_en_parte: 'Kepler ya les abonó una parte',
      kepler_sin_medir: 'no se pudieron medir contra Kepler',
      cheque_emitido: 'son cheques entregados, sin cobrar',
      efectivo: 'salen en efectivo y nadie los ha marcado pagados',
      ligado: 'alguien ya los ligó a mano',
    };
    const partes = v.retenidos.map((r) => `${r.pagos} ${texto[r.motivo] ?? r.motivo}`);
    return partes.join(' · ');
  });
  /**
   * `[PGP.233]` La cuenta cuya descarga frena la medición: es la ÚNICA acción que destraba la lista, y hasta hoy
   * sólo existía en el log del worker. Se nombra la más atrasada (la que nunca se subió, o la que llega más atrás).
   */
  readonly cuentaQueFrena = computed(() => this.vencidos()?.cuentas_que_frenan[0] ?? null);
  textoCuentaQueFrena(c: CuentaQueFrena): string {
    const falta = c.hasta ? `llega al ${this.dayShortMes(c.hasta)}` : 'nunca se ha subido';
    return `${c.pagos === 1 ? 'Un pago' : c.pagos + ' pagos'} por ${this.moneyShort(c.monto)} ${c.pagos === 1 ? 'espera' : 'esperan'} la descarga de ${c.cuenta}: ${falta}`;
  }
  /**
   * `[PGP.218]` ¿Le alcanza a cada cuenta de origen para lo preparado y para los cargos que el banco cobra solo en 7 días?
   * (anexo CR §3.0, DCR9). Se relee con la semana (`reload`): preparar o pagar cambia lo que sale de cada cuenta.
   */
  readonly suficiencia = signal<PaymentCalendarSuficiencia | null>(null);
  readonly suficienciaError = signal(false);
  readonly panelCuentas = signal(false);
  readonly lineaCuentas = computed(() =>
    lineaDeLaSemana(this.suficiencia(), this.suficienciaError(), { dinero: (n) => this.moneyShort(n), dia: (iso) => this.shortDate(iso) }));
  private loadSuficiencia(): void {
    this.http.get<PaymentCalendarSuficiencia>(`${this.base}/suficiencia`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (s) => { this.suficiencia.set(s ?? null); this.suficienciaError.set(false); },
      error: () => { this.suficiencia.set(null); this.suficienciaError.set(true); },
    });
  }
  /** «Reintentar» del desglose: sin el error, el panel vuelve a «cargando» mientras llega la respuesta. */
  reintentarSuficiencia(): void {
    this.suficienciaError.set(false);
    this.loadSuficiencia();
  }
  /** `[PGP.218]` La línea de «Preparar pago» y de «Autorizar»: lo que pasa en esa cuenta si además sale este pago. */
  avisoDeCuenta(a: PaymentCalendarAllocation | null | undefined, cuentaId: string | null | undefined): AvisoDelOrigen | null {
    if (!a) return null;
    return avisoDelOrigen(this.suficiencia(), this.suficienciaError(), cuentaId,
      { allocation_id: a.id, fecha: this.diaDe(a), importe: this.numero(a.amount_assigned) },
      { dinero: (n) => this.money(n), dia: (iso) => this.shortDate(iso) });
  }

  /** Abre un día de cualquier semana (la tira se mueve a la suya). */
  irAlDia(fecha: string): void {
    this.armado.set(null);
    this.selectedDate.set(fecha);
    this.targetDate = fecha;
    this.reload();
  }

  /** `[PGP.155]` Con su banco y su tipo: el diálogo «Preparar» filtra por banco cuando el destino no tiene CLABE. */
  readonly originOpts = signal<{ id: string; label: string; bank: string; kind: string }[]>([]);
  /** `[PGP.190.1]` La lista de origen se está pidiendo / no se pudo leer (se dice; no se dibuja como «sin cuentas»). */
  readonly originLoading = signal(false);
  readonly originError = signal<string | null>(null);

  reprogramVisible = false;
  /** `[PGP.48]` Lo que mueve el diálogo «Mover a otro día»: uno, o todos los pendientes de un día ya pasado. */
  reprogramTodos: PaymentCalendarAllocation[] = [];
  reprogramDate = this.todayIso;
  reprogramReason: ReprogramReason | null = null;
  reprogramReasonDetail = '';

  // ── [PGP.15] Caja General: marcar pagados de una vez, y el pago que rebota ──────────────────
  pagarVisible = false;
  /** Lo que «Marcar los N pagados» marca: pendiente y preparado (el backend exige método). */
  /**
   * `[PGP.35]` **Cuánto del total del día ya NO lo debe el ERP.** El encabezado publicaba
   * «27 pagos · $6,683,082.26» como deuda viva, y medido contra prod el 2026-10-29
   * **$2,506,811.31 de esos (11 pagos) ya estaban saldados en Kepler** — pagados por fuera o con
   * nota de crédito. `execute()` los rechaza, pero eso se descubre al final del día, después de
   * preparar, autorizar y firmar.
   *
   * ⛔ El total NO se recorta por cuenta propia: cambiar una cifra publicada sin que nadie lo pida
   * es peor que declararla. Se publica al lado, y quien decide saca el renglón si corresponde.
   */
  readonly saldadasDelDia = computed(() => {
    // `[PGP.96]` Lo que Kepler ya pagó en un día que corrió no es «hay que sacarlo»: es el cierre.
    const pasado = this.diaPasado();
    return this.allocations().filter((a) => a.status === 'pending' && (a.kepler_saldadas ?? 0) > 0
      && !(pasado && cierreCompleto(a.kepler_cierre)));
  });

  /**
   * `[PGP.96]` **Los pagos pendientes que Kepler ya saldó por completo**, en un día que ya pasó.
   * Están pagados aunque nadie los marcó en la Suite: el dinero salió por Kepler y el banco. Medido
   * el 2026-11-06: ningún día del Calendario se había marcado pagado; de 71 pendientes en días
   * pasados, 30 ($6.05 M) ya los había pagado Kepler. Sólo en días pasados: en uno por venir, lo que
   * Kepler ya pagó sigue siendo «quítalo del día» (ocupa el tope de un día que todavía se arma).
   */
  readonly conciliadosDelDia = computed(() => {
    // `[PGP.114]` Por pago (la bandeja junta días): su día ya llegó y Kepler lo saldó. La misma regla que la etapa «Pagados».
    const hoy = this.todayIso;
    return this.allocations().filter((a) => a.status === 'pending' && this.diaDe(a) <= hoy && cierreCompleto(a.kepler_cierre));
  });
  readonly conciliadosTotal = computed(() => this.conciliadosDelDia().reduce((s, a) => s + Number(a.amount_assigned || 0), 0));
  /**
   * `[PGP.96]` Los pendientes que de verdad faltan: lo que un día pasado tiene que mover.
   * `[PGP.146]` Sin los que la descarga del banco muestra salidos: moverlos los volvería a programar (doble pago).
   */
  readonly pendientesSinPagar = computed(() => {
    const ya = new Set(this.conciliadosDelDia().map((a) => a.id));
    return this.allocations().filter((a) => a.status === 'pending' && !ya.has(a.id) && !salioDelBanco(a));
  });
  /** `[PGP.146]` Los pendientes de un día ya llegado que salieron del banco y Kepler todavía no salda. */
  readonly salidosDelDia = computed(() => {
    const ya = new Set(this.conciliadosDelDia().map((a) => a.id));
    return this.allocations().filter((a) => !ya.has(a.id) && !!salioDelBanco(a));
  });
  /** `[PGP.146]` La salida del banco de un pendiente (null si no salió o no se sabe). */
  salida(a: PaymentCalendarAllocation) { return salioDelBanco(a); }
  /** `[PGP.220]` El aviso de facturas que Kepler ya no debe: nunca en un pago ya pagado (`calendario-pagos-etapa.ts`). */
  avisoDeSaldadas(a: PaymentCalendarAllocation) { return avisoDeSaldadas(a); }
  /**
   * Las facturas del pago se pueden quitar o descontar: pendiente y sin autorizar. `[PGP.146]` Y que no haya salido
   * ya del banco: quitarle una factura la volvería a ofrecer para pagar.
   */
  facturasEditables(a: PaymentCalendarAllocation): boolean {
    return a.status === 'pending' && !this.autorizadoFila(a) && !salioDelBanco(a);
  }
  /**
   * `[PGP.146]` En un pendiente de un día que YA PASÓ: si la descarga dice que no salió, o qué descarga falta para
   * saberlo. Hoy no se dice nada (todavía puede salir); «no lo decide el banco» va al desglose.
   */
  sinSalida(a: PaymentCalendarAllocation): string | null {
    const d = a.banco_descarga;
    if (a.status !== 'pending' || !this.pasado(a) || d?.estado !== 'sin_salida') return null;
    if (!d.sin_cubrir.length) return 'No salió del banco';
    // Auditoría 2026-11-18: nombraba la PRIMERA cuenta sin cubrir en el orden de la consulta (una que sólo iba un día
    // atrás, en 15 de 36). Ahora la más atrasada: la que nunca se subió, o la que llega a la fecha más vieja.
    const c = [...d.sin_cubrir].sort((x, y) => (x.hasta ?? '').localeCompare(y.hasta ?? ''))[0];
    const falta = c.hasta ? `${c.cuenta} llega al ${this.dayShortMes(c.hasta)}` : `${c.cuenta} nunca se ha subido`;
    const n = d.sin_cubrir.length;
    return n === 1 ? `No se sabe si salió: la descarga de ${falta}` : `No se sabe si salió: faltan descargas de ${n} cuentas (${falta})`;
  }
  /** `[PGP.146]` Por qué el banco no decide solo este pago (sólo para el desglose). */
  noDecide(a: PaymentCalendarAllocation): string | null {
    const d = a.banco_descarga;
    return a.status === 'pending' && d?.estado === 'no_decide' ? d.motivo : null;
  }
  /** `[PGP.147]` Lo que un pago PENDIENTE lleva de más contra lo que sus facturas deben hoy en Kepler. */
  deMas(a: PaymentCalendarAllocation): DebeMenosDelPago | null {
    return a.status === 'pending' && a.debe_menos?.facturas?.length ? a.debe_menos : null;
  }
  /** «Lleva $122,142.69 de más: Kepler ya le aplicó Nota de crédito 55-0001512 (12 nov) y 1 más». */
  textoDeMas(dm: DebeMenosDelPago): string {
    const abonos = dm.facturas.flatMap((f) => f.abonos).sort((x, y) => (y.fecha ?? '').localeCompare(x.fecha ?? ''));
    const a0 = abonos[0];
    const porque = a0
      ? `: Kepler ya le aplicó ${a0.clase.toLowerCase()} ${a0.doc}${a0.fecha ? ` (${this.dayShortMes(a0.fecha)})` : ''}${abonos.length > 1 ? ` y ${abonos.length - 1} más` : ''}`
      : ': Kepler hoy debe menos';
    return `Lleva ${this.money(dm.de_mas)} de más${porque}`;
  }
  /**
   * `[PGP.148]` A cuánto queda el pago al ajustarlo: lo de más de las facturas SIN descuento al pagar (ésas el servidor
   * no las toca). Null si no hay nada que bajar con el botón (auditoría 2026-11-18: el botón no promete de más).
   */
  bajarA(a: PaymentCalendarAllocation, dm: DebeMenosDelPago): number | null {
    const conDescuento = new Set((a.items ?? []).filter((it) => this.numero(it.discount_amount) > 0).map((it) => it.id));
    // `[PGP.190]` La parte que las otras transferencias ya cubren (debe 0) no baja: se quita del pago (un renglón paga algo).
    const baja = dm.facturas.filter((f) => !conDescuento.has(f.item_id) && f.debe > 0.005).reduce((s, f) => s + f.de_mas, 0);
    return baja > 0.005 ? Math.round((this.numero(a.amount_assigned) - baja) * 100) / 100 : null;
  }
  /** `[PGP.147]` La factura del pago que debe menos, por renglón (para el desglose). */
  debeMenosDe(a: PaymentCalendarAllocation, itemId: string): FacturaQueDebeMenos | null {
    return this.deMas(a)?.facturas.find((f) => f.item_id === itemId) ?? null;
  }
  /** `[PGP.96]` El cierre de Kepler del pago, si Kepler ya lo saldó en un día pasado; null si no. */
  pagadoEnKepler(a: PaymentCalendarAllocation): CierreKeplerPago | null {
    return this.conciliadosDelDia().some((x) => x.id === a.id) ? a.kepler_cierre : null;
  }
  readonly textoCierre = textoCierre;
  nombreTipo(t: PagoKeplerDelCierre['tipo']): string { return nombreTipoPagoKepler(t); }
  /** El documento con PDF que se abre desde el renglón: el primero con comprobante. */
  pdfDelCierre(c: CierreKeplerPago): PagoKeplerDelCierre | null { return c.pagos.find((p) => !!p.comprobante_id) ?? null; }
  /**
   * `[PGP.96]` Por qué un documento no trae PDF, dicho (ADR-056). Medido el 2026-11-06: el último
   * comprobante de transferencia entró el 5-oct, y los pagos de sucursal no están en el espejo de
   * pagos (`analytics.erp_supplier_payments` sólo lee oficinas), así que no se les puede subir uno.
   */
  sinPdfPorque(p: PagoKeplerDelCierre): string | null { return sinComprobantePorque(p); }
  /**
   * `[PGP.100]` Qué le falta al pago para cerrarse —aplicarlo en Kepler o subir su comprobante—, dicho
   * por separado (Edgar, 2026-11-09). Null = cerrado. La regla vive en el contrato (`faltaParaCerrar`).
   */
  faltaCierre(a: PaymentCalendarAllocation) { return faltaParaCerrar(a.kepler_cierre); }
  private readonly comprobantes = inject(PagosComprobantesService);
  /** Abre el PDF del comprobante con la URL firmada que da el detalle del pago (mismo permiso que esta pantalla). */
  abrirComprobante(p: PagoKeplerDelCierre): void {
    firstValueFrom(this.comprobantes.detail(p.sucursal, p.folio, p.doc_prefix)).then((d) => {
      const dep = d.deposits.find((x) => x.id === p.comprobante_id) ?? d.deposits[0];
      // ⛔ [PGP.59] Sólo una URL http(s): una llave del bucket abre «Cannot GET …».
      const abribles = (dep?.files ?? []).filter((f) => /^https?:\/\//i.test(f?.url ?? ''));
      const f = abribles.find((x) => x.role === 'comprobante') ?? abribles[0];
      if (f) window.open(f.url, '_blank', 'noopener');
      else if ((dep?.files ?? []).length) this.toast.add({ severity: 'error', summary: 'No se pudo preparar el comprobante', detail: 'Está guardado, pero el servidor no pudo generar su enlace de lectura. Avisa a Sistemas.', life: 10000 });
      else this.toast.add({ severity: 'warn', summary: 'Sin archivo', detail: 'El comprobante existe pero no trae un archivo que pueda abrir.' });
    }).catch((e) => this.toast.add({
      severity: 'error', summary: 'No pude abrir el comprobante',
      detail: e?.error?.message || 'El enlace se firma al momento y expira en 10 minutos. Intenta de nuevo.', life: 10000,
    }));
  }
  /*
   * ⛔ `[PGP.51]` Sumaba `amount_assigned` —el pago COMPLETO— de todo pago con AL MENOS una factura
   * saldada: un pago de 4 facturas con 1 saldada contaba las 4. El rótulo dice «de los cuales $X el
   * ERP ya no los debe», así que la cifra es sólo lo saldado (`kepler_saldadas_importe`).
   */
  readonly saldadasDelDiaTotal = computed(() =>
    this.saldadasDelDia().reduce((s, a) => s + Number(a.kepler_saldadas_importe || 0), 0));
  readonly saldadasVisible = signal(false);
  /**
   * `[PGP.51]` **Quita del día lo que el ERP ya no debe, todo de una vez.** Es lo primero que hay que
   * hacer con un día excedido: no cuesta nada (marcarlo pagado fallaría igual) y baja lo
   * comprometido. El 3-nov la propuesta de mover proponía 6 pagos ($1,015,591.37) con ese dinero
   * todavía adentro. Un pago con TODAS sus facturas saldadas sale del día (la ✕ de su fila); uno con
   * algunas, pierde sólo ésas (`[PGP.48]`). Fallos parciales reportados (DESIGN §10).
   */
  async quitarTodoLoSaldado(): Promise<void> {
    const pagos = this.saldadasDelDia();
    if (!pagos.length || this.saving()) return;
    this.saving.set(true);
    let ok = 0;
    const fallas: string[] = [];
    for (const a of pagos) {
      try {
        if (this.noSePuedePagar(a)) {
          await firstValueFrom(this.http.post(`${this.base}/allocations/${a.id}/cancelar`, { reason: 'El ERP ya no debe sus facturas' }));
        } else {
          for (const it of a.items.filter((x) => x.kepler_saldada)) {
            await firstValueFrom(this.http.delete(`${this.base}/allocations/${a.id}/items/${it.id}`));
          }
        }
        ok++;
      } catch (e) {
        fallas.push(`${this.allocationTitle(a)}: ${this.errMsg(e, 'error')}`);
      }
    }
    this.saving.set(false);
    this.saldadasVisible.set(false);
    this.invalidarDeuda();
    this.reload();
    if (ok) this.toast.add({ severity: 'success', summary: 'Quitado lo que ya no se debe', detail: `${ok} de ${this.pagos(pagos.length)}.` });
    if (fallas.length) this.toast.add({ severity: 'error', summary: `${fallas.length} no se quitaron`, detail: fallas.join(' · '), life: 10000 });
  }

  /**
   * `[PGP.36]` **La cuenta de resultados del día.** El encabezado publicaba «27 pagos ·
   * $6,683,082.26» y con eso nadie podia juzgar si el día estaba bien armado. Ahora dice qué
   * descuento captura y cuál deja pasar, que es la pregunta que el Calendario existe para
   * contestar.
   */
  readonly diaCaptura = computed(() =>
    this.allocations().filter((a) => a.status === 'pending').reduce((s, a) => s + Number(a.pronto_captura || 0), 0));
  readonly diaDejaPasar = computed(() =>
    this.allocations().filter((a) => a.status === 'pending').reduce((s, a) => s + Number(a.pronto_deja_pasar || 0), 0));

  /**
   * `[PGP.36]` **Por qué este pago está hoy en el día.** Una frase por renglón, con su evidencia.
   *
   * ⭐ Las CUATRO hablan, y ésa es la diferencia con lo de antes: el renglón sólo decía algo
   * cuando convenía pagar («gana $X si pagás antes del…»). Medido contra prod el 2026-10-29
   * sobre $139.6M de deuda viva, eso dejaba **mudos $97.4M**: $23.9M fuera de ventana y
   * $73.5M sin medir. Y un silencio se lee como «acá no hay nada que ganar».
   *
   * ⛔ Las tres negativas dicen cosas distintas y no se mezclan:
   *   · `fuera_de_ventana` → se pasó la mediana de lo que funcionó. **Todavía se puede intentar.**
   *   · `sin_medir` → nunca observamos un descuento de este proveedor. **No sabemos**, que no es
   *     lo mismo que saber que no da.
   *   · `null` → no aplica: este renglón no es una factura del ERP.
   */
  razonDePago(a: PaymentCalendarAllocation): { tono: 'gana' | 'urge' | 'tarde' | 'mudo'; texto: string; detalle: string } | null {
    if (a.pronto_captura > 0) {
      // `[PGP.91]` El MISMO universo que el servidor suma en `pronto_captura`: capturable o por vencer y sin
      // pronto pago ya capturado. Sobre todas las facturas, la fecha, la urgencia y la tasa podían ser de
      // una ya capturada, que no está en el importe que se publica.
      const est = (a.items ?? []).filter((it) => !(prontoCapturado(it) > 0)
        && (it.pronto_estado === 'capturable' || it.pronto_estado === 'por_vencer'));
      const urge = est.some((it) => it.pronto_estado === 'por_vencer');
      const lim = est.map((it) => it.pronto_fecha_limite).filter(Boolean).sort()[0];
      const tasa = est.map((it) => it.pronto_tasa).find((t) => t != null);
      return {
        tono: urge ? 'urge' : 'gana',
        texto: `Gana ${this.money(a.pronto_captura)}${tasa ? ' (' + this.pct(tasa) + ')' : ''}${lim ? ' si se paga antes del ' + this.shortDate(lim) : ''}`,
        detalle: 'El descuento sale de los pagos de este proveedor que de hecho lo obtuvieron, no de una condición pactada: es una guía medida, no una promesa.',
      };
    }
    if (a.pronto_deja_pasar > 0) {
      return {
        tono: 'tarde',
        texto: `Deja pasar ${this.money(a.pronto_deja_pasar)}: se pasó la ventana de pronto pago`,
        detalle: 'Se pasó la mediana de lo que históricamente funcionó con este proveedor. NO está perdido: todavía se puede pedir.',
      };
    }
    // `[PGP.91]` Una factura con descuento ya capturado no es «sin descuento medido»: tiene uno, dicho.
    const kp = (a.items ?? []).filter((it) => it.pronto_estado != null && !(this.numero(it.discount_amount) > 0));
    if (kp.length && kp.every((it) => it.pronto_estado === 'sin_medir')) {
      return {
        tono: 'mudo',
        texto: 'Sin descuento medido en este proveedor',
        detalle: 'Nunca observamos un pago con descuento suyo (hacen falta 3). NO significa que no dé: significa que no lo sabemos. Si pactó condiciones, captúralas en su ficha.',
      };
    }
    return null;
  }

  // `[PGP.113]` Por pagar = autorizado (él o su día). Antes bastaba preparado porque el día ya estaba autorizado.
  readonly porPagar = computed(() => this.allocations().filter((a) => a.status === 'pending' && isPrepared(a) && this.autorizadoFila(a)));
  readonly porPagarTotal = computed(() => this.porPagar().reduce((s, a) => s + Number(a.amount_assigned || 0), 0));
  /** `[PGP.35]` De los que se van a marcar, cuántos el servidor va a rechazar por saldo. */
  /**
   * `[PGP.70]` **Lo que marca el diálogo «Marcar como pagados»**: el lote del día, o UN pago cuando se
   * abre desde «Pagado» en su fila. Esa fila marcaba con un clic, sin confirmar, algo que aquí no se
   * deshace — mientras el lote pedía confirmación para el mismo acto.
   */
  readonly pagarSolo = signal<PaymentCalendarAllocation | null>(null);
  /** `[PGP.104]` Lo que se puede marcar pagado: preparado Y validado con banco y comprobante (F2). */
  readonly porMarcar = computed(() => this.porPagar().filter((a) => this.sePuedeMarcar(a)));
  /** `[PGP.107]` La misma regla que `execute()`: validado con banco y comprobante, o efectivo (se valida a mano por ahora). */
  sePuedeMarcar(a: PaymentCalendarAllocation): boolean {
    return validadoParaKepler(a.validacion) || a.validacion?.estado === 'efectivo_no_medido';
  }
  readonly textoValidacion = textoValidacion;
  readonly textoCfdi = textoCfdi;
  /** `[PGP.105]` El ensayo de cada pago en Kepler, pedido a demanda desde su desglose (es una consulta por pago). */
  readonly ensayoDatos = signal<Record<string, PaymentCalendarEnsayoKepler>>({});
  readonly ensayoEstado = signal<Record<string, 'cargando' | 'error'>>({});
  verEnsayo(a: PaymentCalendarAllocation): void {
    this.ensayoEstado.update((m) => ({ ...m, [a.id]: 'cargando' }));
    this.http.get<PaymentCalendarEnsayoKepler>(`${this.base}/allocations/${a.id}/ensayo-kepler`)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => { this.ensayoDatos.update((m) => ({ ...m, [a.id]: r })); this.ensayoEstado.update(({ [a.id]: _x, ...m }) => m); },
        error: () => this.ensayoEstado.update((m) => ({ ...m, [a.id]: 'error' })),
      });
  }
  readonly textoMetodo = textoMetodo;
  readonly textoPolizaEgreso = textoPolizaEgreso;
  readonly pagarLista = computed(() => { const a = this.pagarSolo(); return a ? [a] : this.porMarcar(); });
  readonly pagarListaTotal = computed(() => this.pagarLista().reduce((s, a) => s + Number(a.amount_assigned || 0), 0));
  readonly pagarListaSaldadas = computed(() => this.pagarLista().filter((a) => (a.kepler_saldadas ?? 0) > 0).length);
  abrirPagar(a: PaymentCalendarAllocation | null): void {
    this.pagarSolo.set(a);
    this.pagarVisible = true;
  }
  /** `[PGP.70]` El pago que la ✕ de su fila quiere quitar del día; abre su confirmación. */
  readonly quitarObjetivo = signal<PaymentCalendarAllocation | null>(null);
  /** `[PGP.92]` La factura que su ✕ en el desglose quiere quitar del pago; abre su confirmación. */
  readonly quitarFacturaObjetivo = signal<{ a: PaymentCalendarAllocation; it: PaymentCalendarAllocationItem } | null>(null);

  /**
   * `[PGP.92]` Cómo se nombra una factura en un aviso. ⛔ En una saldada `concept` puede venir «—»:
   * eso no se publica como nombre; se cae a la referencia del proveedor o al importe.
   */
  nombreFactura(it: PaymentCalendarAllocationItem): string {
    const c = (it.concept ?? '').trim();
    if (c && c !== '—') return c;
    const ref = (it.doc_ref ?? '').trim();
    return ref ? `la factura ${ref}` : `la factura de ${this.money(it.applied_amount)}`;
  }

  /** `[PGP.92]` Lo que le queda al pago sin esa factura. `Number()`: los numeric de Postgres llegan como texto. */
  restaDelPago(a: PaymentCalendarAllocation, it: PaymentCalendarAllocationItem): number {
    return Math.round((Number(a.amount_assigned) - Number(it.applied_amount)) * 100) / 100;
  }

  /**
   * `[PGP.92]` Ya confirmado. No muta `a.items`: la vista se rehace con `reload()`, y mientras tanto
   * las ✕ siguen apagadas por `loadingWeek()` (un segundo clic no manda un segundo DELETE).
   */
  confirmarQuitarFactura(): void {
    const q = this.quitarFacturaObjetivo();
    if (!q || this.saving()) return;
    const { a, it } = q;
    this.saving.set(true);
    this.http.delete(`${this.base}/allocations/${a.id}/items/${it.id}`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false); this.quitarFacturaObjetivo.set(null); this.invalidarDeuda(); this.reload();
        this.toast.add({ severity: 'success', summary: 'Factura quitada',
          detail: `Se quitó ${this.nombreFactura(it)} (${this.money(it.applied_amount)}) del pago de ${this.allocationTitle(a)}. ${it.kepler_saldada ? 'El ERP ya no la debía: no regresa a la deuda' : 'Regresa a lo que se debe'}; el pago sigue con ${this.facturas(a.items.length - 1)}.` });
      },
      error: (e) => {
        this.saving.set(false);
        this.toast.add({ severity: 'error', summary: 'No se quitó la factura', detail: `${this.nombreFactura(it)}: ${this.errMsg(e, 'No se pudo quitar.')}`, life: 10000 });
      },
    });
  }

  // ── [PGP.91] Descuento al pagar, factura por factura ──────────────────────
  /** La cuenta pura, expuesta a la plantilla (lo cubierto = neto + descuento, con `Number()`). */
  readonly cubiertoDe = cubiertoDe;
  /**
   * `[PGP.91]` Sólo factura de mercancía (la que después recibe la nota de crédito) y que el ERP
   * todavía debe. El servidor exige lo mismo (`assertDescuentoPermitido`); aquí sólo no se ofrece
   * lo que va a rechazar. `[PGP.126]` Tampoco el pago de un anticipo: se paga completo.
   */
  admiteDescuento(a: PaymentCalendarAllocation, it: PaymentCalendarAllocationItem): boolean {
    return a.classification === 'proveedor_mercancia' && !it.kepler_saldada && it.es_anticipo !== true
      && (it.obligation_source === 'kepler_payable' || it.obligation_source === 'supplier_payable');
  }
  /** `[PGP.91]` El motivo dicho en llano: «Pronto pago 3 %», «Volumen», «Otro · apoyo de aniversario». */
  motivoDescuento(reason: MotivoDescuento | null | undefined, rate: number | string | null | undefined, note: string | null | undefined): string {
    if (!reason || reason === 'ninguno') return '';
    const t = this.numero(rate);
    return `${DISCOUNT_REASON_LABEL[reason] ?? reason}${t > 0 ? ' ' + this.pct(t) : ''}${reason === 'otro' && note ? ' · ' + note : ''}`;
  }

  /** `[PGP.101]` Todos los descuentos de una factura, dichos en llano: «Pronto pago 3 % + Volumen 2 %». */
  motivosDe(it: PaymentCalendarAllocationItem): string {
    return lineasDe(it).map((l) => this.rotuloRenglon(l)).join(' + ');
  }
  /** `[PGP.120]` Un renglón dicho en llano; el de anticipo, con su documento: «Anticipo 0000048 · Matriz». */
  rotuloRenglon(l: PaymentCalendarDiscountLine): string {
    if (l.reason === 'anticipo') return l.anticipo ? `Anticipo ${l.anticipo.folio} · ${warehouseName(l.anticipo.sucursal)}` : 'Anticipo';
    return this.motivoDescuento(l.reason, l.rate, l.note);
  }
  readonly lineasDe = lineasDe;

  /**
   * `[PGP.120]` **Los anticipos sin aplicar, por acreedor + sucursal** (`GET anticipos`, ~85 ms). Se piden
   * una vez y otra cada que se guarda un descuento (lo apartado cambia). Sólo de mercancía (D2).
   * ⛔ Si falla, el botón «Aplicar anticipo» no aparece: su ausencia no afirma que no haya anticipos.
   */
  readonly anticipos = signal<ReadonlyMap<string, AnticipoRow[]>>(new Map());
  /** `[PGP.139]` La lectura falló: se DICE (si no, la falta del aviso se leería como «no hay anticipos»). */
  readonly anticiposError = signal(false);
  loadAnticipos(): void {
    this.anticiposError.set(false);
    this.http.get<AnticipoRow[]>(`${this.base}/anticipos`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (rows) => {
        const m = new Map<string, AnticipoRow[]>();
        for (const r of rows ?? []) {
          if (tipoDeAcreedor(r.proveedor) !== 'mercancia') continue;
          const k = llaveAnticipo(r.proveedor, r.sucursal);
          m.set(k, [...(m.get(k) ?? []), { ...r, a_favor: Number(r.a_favor), apartado: Number(r.apartado ?? 0) }]);
        }
        this.anticipos.set(m);
      },
      error: () => { this.anticipos.set(new Map()); this.anticiposError.set(true); },
    });
  }
  /**
   * `[PGP.120]` Los anticipos que se le pueden aplicar a ESTA factura: del mismo acreedor y de SU sucursal
   * (Kepler no aplica un anticipo contra una factura de otra sucursal). Lo que la propia factura ya tiene
   * apartado vuelve a contar para ella.
   */
  anticiposOfrecidos(it: PaymentCalendarAllocationItem): AnticipoOfrecido[] {
    if (it.obligation_source !== 'kepler_payable' || !it.payee_code || !it.branch_code) return [];
    const docs = this.anticipos().get(llaveAnticipo(it.payee_code, it.branch_code)) ?? [];
    const propio = new Map(lineasDe(it).filter((l) => l.reason === 'anticipo' && l.anticipo).map((l) => [l.anticipo!.folio, Number(l.amount)]));
    return docs.map((d) => ({ sucursal: d.sucursal, folio: d.folio, fecha: d.fecha, disponible: round2(disponibleDeAnticipo(d) + (propio.get(d.folio) ?? 0)) }))
      .filter((d) => d.disponible > 0.005);
  }
  /** `[PGP.120]` La factura ya lleva un renglón «Anticipo». */
  tieneAnticipo(it: PaymentCalendarAllocationItem): boolean { return lineasDe(it).some((l) => l.reason === 'anticipo'); }
  /** `[PGP.120]` Lo que el acreedor tiene libre en anticipos de esa sucursal (lo que el botón ofrece). */
  anticipoLibre(it: PaymentCalendarAllocationItem): number {
    return round2(this.anticiposOfrecidos(it).reduce((s, d) => s + d.disponible, 0));
  }
  /**
   * `[PGP.139]` Lo libre en anticipos de un acreedor en UNA sucursal, para una factura que todavía no está en un pago
   * (la lista de «Agregar facturas»). Sólo facturas de Kepler: el anticipo se aplica contra ellas.
   */
  anticipoLibreDe(payee: string | null | undefined, branch: string | null | undefined, source: string): number {
    if (source !== 'kepler_payable' || !payee || !branch) return 0;
    const docs = this.anticipos().get(llaveAnticipo(payee, branch)) ?? [];
    return round2(docs.reduce((s, d) => s + Math.max(disponibleDeAnticipo(d), 0), 0));
  }
  /**
   * `[PGP.139]` **El anticipo, a la vista del pago** (sin desplegarlo). Edgar, 2026-11-17: «hagamos todo». El botón
   * «Aplicar anticipo» de `[PGP.120]` vivía dentro del desglose de cada factura y se usó **cero** veces; medido en
   * prod: en 90 días salieron 86 pagos a proveedores con un anticipo sin aplicar en esa sucursal, y el anticipo pudo
   * cubrir $1.6 M. Aquí se dice en la fila del pago, donde se decide cuánto se transfiere.
   * Un pago autorizado está congelado (`[PGP.113]`): se dice, sin botón.
   */
  anticipoDelPago(a: PaymentCalendarAllocation): { texto: string; libre: number; sucursal: string; it: PaymentCalendarAllocationItem | null } | null {
    if (a.status !== 'pending') return null;   // sin calcular lo libre de cada factura en los pagos ya cerrados
    const v = avisoAnticipoDelPago(a.status, this.autorizadoFila(a),
      a.items.map((it) => ({ it, libre: this.anticipoLibre(it), yaTiene: this.tieneAnticipo(it) })));
    if (!v) return null;
    const sucursal = this.branchLabel((v.it ?? a.items.find((x) => this.anticipoLibre(x) > 0.005))?.branch_code);
    return v.autorizado
      ? { texto: `Tiene ${this.money(v.libre)} de anticipo sin aplicar en ${sucursal}; para aplicarlo, quítale la autorización`, libre: v.libre, sucursal, it: null }
      : { texto: `Tiene ${this.money(v.libre)} de anticipo sin aplicar en ${sucursal}`, libre: v.libre, sucursal, it: v.it };
  }
  /** `[PGP.120]` Por qué no se propuso aplicar el anticipo (alcanza para toda la factura). */
  readonly descAnticipoAviso = signal<string | null>(null);
  /** `[PGP.120]` El diálogo trae al menos un renglón «Anticipo». */
  readonly descConAnticipo = computed(() => this.descLineas().some((l) => l.reason === 'anticipo'));
  /**
   * `[PGP.120]` **«Aplicar anticipo»** desde la factura del pago: abre el diálogo del descuento con los
   * renglones «Anticipo» ya puestos (del más viejo al más nuevo). Nada se guarda hasta «Guardar», y el
   * servidor vuelve a verificar contra Kepler (documento, acreedor, sucursal y lo que queda).
   */
  aplicarAnticipo(a: PaymentCalendarAllocation, it: PaymentCalendarAllocationItem): void {
    this.abrirDescuento(a, it);
    const otros = this.descLineas().filter((l) => l.reason !== 'anticipo').reduce((s, l) => s + Number(l.amount || 0), 0);
    const enEditor = this.descEditorVacio() || this.descFalta() ? 0 : this.descCuenta().descuento;
    const restante = round2(cubiertoDe(it) - otros - enEditor);
    const p = proponerAnticipos(this.anticiposOfrecidos(it), restante);
    if (p.cubreTodo) {
      this.descAnticipoAviso.set(`El anticipo (${this.money(p.total)}) alcanza para toda la factura (${this.money(restante)} por pagar): no hay que pagarla. Quítala del pago; Cuentas por pagar aplica el anticipo en Kepler.`);
      return;
    }
    this.descLineas.update((ls) => [...ls.filter((l) => l.reason !== 'anticipo'), ...p.lineas]);
  }

  /** `[PGP.91]` La factura cuyo descuento se está capturando; abre el diálogo. Estado en signals (OnPush). */
  readonly descObjetivo = signal<{ a: PaymentCalendarAllocation; it: PaymentCalendarAllocationItem } | null>(null);
  readonly descMotivo = signal<MotivoDescuento>('ninguno');
  readonly descModo = signal<ModoDescuento>('tasa');
  /**
   * Lo tecleado, tal cual: el % se lee con `tasaDePct` («3,5» = 3.5 %), los pesos con `leerPesos`
   * (⛔ no con `numero()`: quitaba las comas y «1166,40» pasaba como $116,640).
   */
  readonly descPct = signal('');
  readonly descPesos = signal('');
  readonly descNota = signal('');
  /** El % vino de la tasa OBSERVADA de pronto pago (D2): se dice en el diálogo, no se afirma pactado. */
  readonly descSugerida = signal(false);
  /** Sin «Sin descuento»: para quitarlo está su botón; un motivo vacío es el placeholder. */
  readonly descuentoOpts = DISCOUNT_REASONS.map((k) => ({ label: DISCOUNT_REASON_LABEL[k], value: k }));
  readonly descCubierto = computed(() => { const t = this.descObjetivo(); return t ? cubiertoDe(t.it) : 0; });
  /** Los pesos tecleados, entendidos o con el porqué de no entenderlos (ambiguo ≠ ilegible ≠ vacío). */
  readonly descPesosLeidos = computed(() => leerPesos(this.descPesos()));
  readonly descCuenta = computed(() => cuenta(this.descCubierto(), this.descModo(), this.descPct(), this.descPesosLeidos().pesos ?? 0));
  readonly descFalta = computed<string | null>(() => {
    // Todas las señales se leen siempre (sin cortocircuito), para que el computed no se quede sin dependencias.
    const motivo = this.descMotivo(), modo = this.descModo(), leidos = this.descPesosLeidos(), c = this.descCuenta(), cub = this.descCubierto(), nota = this.descNota();
    return faltaDescuento(motivo, c, cub, nota, modo === 'pesos' ? leidos.error : null);
  });
  /** `[PGP.101]` Los descuentos ya agregados en el diálogo (el que se teclea todavía no está aquí). */
  readonly descLineas = signal<PaymentCalendarDiscountLine[]>([]);
  /** El editor no tiene nada: ni motivo ni importe. Con renglones agregados, guardar sólo ésos es válido. */
  readonly descEditorVacio = computed(() => {
    const motivo = this.descMotivo(), c = this.descCuenta();
    return motivo === 'ninguno' && !(c.descuento > 0);
  });
  /** Lo que suman los descuentos: los agregados + el que se teclea (si ya es válido). */
  readonly descTotal = computed(() => {
    const ya = this.descLineas().reduce((s, l) => s + Number(l.amount || 0), 0), f = this.descFalta(), c = this.descCuenta();
    return round2(ya + (f ? 0 : c.descuento));
  });
  /** `[PGP.101]` Por qué no se puede guardar la LISTA completa; la misma regla que el servidor. */
  readonly descFaltaGuardar = computed<string | null>(() => {
    const ya = this.descLineas(), vacio = this.descEditorVacio(), f = this.descFalta(), c = this.descCuenta(), cub = this.descCubierto();
    if (vacio) return ya.length ? faltaLista(ya, null, cub) : 'Elige el motivo y captura el % o los pesos.';
    return f ?? faltaLista(ya, c.descuento, cub);
  });
  /** El renglón que está en el editor, listo para mandarse. */
  private renglonEnCaptura(): PaymentCalendarDiscountLine | null {
    const motivo = this.descMotivo(), c = this.descCuenta();
    if (motivo === 'ninguno' || this.descFalta()) return null;
    return { reason: motivo, amount: c.descuento, rate: this.descModo() === 'tasa' ? c.tasa : null, note: motivo === 'otro' ? this.descNota().trim() : null };
  }
  private limpiarEditorDescuento(): void {
    this.descMotivo.set('ninguno'); this.descModo.set('tasa'); this.descPct.set(''); this.descPesos.set(''); this.descNota.set(''); this.descSugerida.set(false);
  }
  /** `[PGP.101]` «Agregar otro descuento»: el del editor pasa a la lista y el editor queda libre para el siguiente. */
  agregarOtroDescuento(): void {
    const r = this.renglonEnCaptura();
    if (!r || this.descFaltaGuardar()) return;
    this.descLineas.update((ls) => [...ls, r]);
    this.limpiarEditorDescuento();
  }
  quitarRenglonDescuento(i: number): void { this.descLineas.update((ls) => ls.filter((_, k) => k !== i)); }

  /** Abre con lo guardado tal cual: con tasa queda en %, capturado en pesos queda en pesos. */
  abrirDescuento(a: PaymentCalendarAllocation, it: PaymentCalendarAllocationItem): void {
    // `[PGP.101]` Con UN descuento, se abre en el editor como siempre; con varios, van a la lista y el editor queda libre.
    // `[PGP.120]` El renglón «Anticipo» va SIEMPRE a la lista: el editor no sabe de documentos y lo perdería.
    const todos = lineasDe(it);
    const anticipos = todos.filter((l) => l.reason === 'anticipo');
    const ls = todos.filter((l) => l.reason !== 'anticipo');
    const uno = ls.length === 1 ? ls[0] : null;
    const pct = uno ? pctDeTasa(uno.rate) : '';
    this.descAnticipoAviso.set(null);
    this.descLineas.set([...anticipos, ...(ls.length > 1 ? ls : [])]);
    this.descMotivo.set(uno ? uno.reason : 'ninguno');
    this.descModo.set(uno && !pct ? 'pesos' : 'tasa');
    this.descPct.set(uno ? pct : '');
    this.descPesos.set(uno && !pct ? Number(uno.amount).toFixed(2) : '');
    this.descNota.set(uno?.note ?? '');
    this.descSugerida.set(false);
    this.descObjetivo.set({ a, it });
  }
  cerrarDescuento(): void { this.descObjetivo.set(null); this.descAnticipoAviso.set(null); }
  /**
   * `[PGP.91]` D2: al elegir «Pronto pago» con el campo activo vacío se precarga la tasa OBSERVADA del
   * proveedor (y se dice que lo es). Si se cambia a otro motivo, la sugerencia se va con él: el % de
   * pronto pago no es el de un descuento por volumen.
   */
  elegirMotivoDescuento(m: DiscountReason | null): void {
    const motivo: MotivoDescuento = m ?? 'ninguno';
    const t = this.descObjetivo();
    if (this.descSugerida() && motivo !== 'pronto_pago') { this.descPct.set(''); this.descSugerida.set(false); }
    this.descMotivo.set(motivo);
    // «Vacío» se mide en el campo ACTIVO: el inactivo muestra lo derivado, no lo que guarda su señal.
    const vacio = this.descModo() === 'tasa' ? !this.descPct().trim() : !this.descPesos().trim();
    if (motivo === 'pronto_pago' && vacio && t && t.it.pronto_tasa != null && Number(t.it.pronto_tasa) > 0) {
      this.descModo.set('tasa');
      this.descPct.set(String(round2(Number(t.it.pronto_tasa) * 100)));
      this.descSugerida.set(true);
    }
  }
  /** `[PGP.91]` Guarda (o quita, con 0) el descuento de UNA factura. El botón se apaga en el primer clic. */
  guardarDescuento(quitar: boolean): void {
    const t = this.descObjetivo();
    if (!t || this.saving()) return;
    if (!quitar && this.descFaltaGuardar()) return;
    const { a, it } = t;
    // `[PGP.101]` Se manda la lista COMPLETA (reemplaza la guardada): los agregados + el del editor si trae algo.
    const enCaptura = this.descEditorVacio() ? null : this.renglonEnCaptura();
    const lista = quitar ? [] : [...this.descLineas(), ...(enCaptura ? [enCaptura] : [])];
    const body: PaymentCalendarItemDiscountBody = {
      discounts: lista.map((l) => ({ discount_amount: l.amount, discount_reason: l.reason, discount_rate: l.rate, discount_note: l.note, anticipo: l.anticipo ?? null })),
    };
    const conAnticipo = lista.some((l) => l.reason === 'anticipo');
    this.saving.set(true);
    this.http.post<PaymentCalendarItemDiscountResult>(`${this.base}/allocations/${a.id}/items/${it.id}/descuento`, body)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => {
          // `[PGP.120]` Lo apartado de los anticipos cambió (se apartó o se liberó): se vuelve a pedir.
          this.saving.set(false); this.descObjetivo.set(null); this.invalidarDeuda(); this.reload(); this.loadAnticipos();
          this.toast.add(this.numero(r.discount_amount) > 0
            ? { severity: 'success', summary: conAnticipo ? 'Anticipo aplicado' : 'Descuento guardado',
                detail: `${this.nombreFactura(it)}: se transfieren ${this.money(r.applied_amount)} (descuento ${this.money(r.discount_amount)}). El pago de ${this.allocationTitle(a)} queda en ${this.money(r.amount_assigned)}.` }
            : { severity: 'success', summary: 'Descuento quitado',
                detail: `${this.nombreFactura(it)} vuelve a pagarse sin descuento: ${this.money(r.applied_amount)}. El pago de ${this.allocationTitle(a)} queda en ${this.money(r.amount_assigned)}.` });
        },
        error: (e) => {
          this.saving.set(false);
          this.toast.add({ severity: 'error', summary: quitar ? 'No se quitó el descuento' : 'No se guardó el descuento',
            detail: `${this.nombreFactura(it)}: ${this.errMsg(e, 'No se pudo guardar.')}`, life: 10000 });
        },
      });
  }
  reboteVisible = false;
  reboteAllocation: PaymentCalendarAllocation | null = null;
  reboteReason: ReprogramReason | null = null;
  reboteDetail = '';
  reboteDate = '';
  /** Los motivos de reprogramar que describen un rebote («presupuesto recortado» no lo es). */
  readonly reboteReasonOpts = REPROGRAM_REASON_OPTS.filter((o) => o.value !== 'presupuesto_recortado');
  /** `[PGP.260]` De un pago ya pagado: lo que la Suite vio en el banco y en Kepler (`GET allocations/:id/rebote`). */
  readonly reboteVista = signal<PaymentCalendarRebote | null>(null);
  readonly reboteVistaEstado = signal<'no_aplica' | 'cargando' | 'error' | 'listo'>('no_aplica');
  readonly reboteVistaError = signal('');
  private reboteVistaSeq = 0;
  /** `[PGP.260]` R1.3: el depósito con el que regresó un pago mandado a otra cuenta. */
  reboteDepositoId: string | null = null;
  /** El banco no marcó la devolución y hay depósitos que señalar (y lo demás lo deja). */
  rebotePorDeposito(): boolean { return this.reboteAllocation?.status === 'executed' && !!this.reboteVista()?.deposito?.puede; }
  readonly reboteDepositoOpts = computed(() => (this.reboteVista()?.deposito?.opciones ?? [])
    .map((d) => ({ value: d.id, label: `${this.dayLong(d.fecha)} · ${d.contraparte || d.concepto || 'sin nombre'}` })));
  /** El depósito elegido: su nombre completo se lee fuera del selector, que lo corta. */
  reboteDeposito() { return this.reboteVista()?.deposito?.opciones.find((d) => d.id === this.reboteDepositoId) ?? null; }
  /** Cuántas letras le faltan al motivo, con la misma cuenta del servidor. */
  reboteDepositoFaltan(): number { return Math.max(0, MIN_MOTIVO_AUNQUE_SALIO - this.reboteDetail.trim().length); }

  /**
   * `[PGP.262]` **El acto que el banco frenó, y cómo seguir sin salir del sistema.** El servidor acepta desde
   * `[PGP.199]` que una persona siga diciendo por qué esa salida no es de este pago, pero eso no existía en ninguna
   * pantalla: el mensaje mandaba a «pedirle a Sistemas», y Sistemas tampoco tenía dónde hacerlo. Guarda qué se
   * intentaba, lo que el sistema vio y cómo repetirlo con el motivo escrito.
   */
  readonly salioObjetivo = signal<{ titulo: string; loQueSeVio: string; boton: string; seguir: (motivo: string) => Promise<void> } | null>(null);
  salioMotivo = '';
  /** El motivo alcanza con la MISMA cuenta que usa el servidor (el contrato es su dueño). */
  salioMotivoValido(): boolean { return this.salioMotivo.trim().length >= MIN_MOTIVO_AUNQUE_SALIO; }
  /** Cuántas letras faltan para poder seguir; 0 cuando ya alcanza. */
  salioFaltan(): number { return Math.max(0, MIN_MOTIVO_AUNQUE_SALIO - this.salioMotivo.trim().length); }

  /**
   * `[PGP.262]` ¿El servidor frenó el acto y deja seguir diciendo por qué? Abre el diálogo y devuelve `true`; con
   * cualquier otro error devuelve `false` y lo atiende quien llamó. La marca viaja en el 409 (`puede_seguir_aunque_salio`),
   * no en el texto: leer el mensaje para decidir se rompe en cuanto alguien cambia una palabra.
   */
  private ofrecerSeguirAunqueSalio(e: unknown, titulo: string, boton: string, seguir: (motivo: string) => Promise<void>): boolean {
    const cuerpo = (e as { error?: { puede_seguir_aunque_salio?: boolean; message?: string } } | null)?.error;
    if (!cuerpo?.puede_seguir_aunque_salio) return false;
    this.salioMotivo = '';
    this.salioObjetivo.set({ titulo, loQueSeVio: String(cuerpo.message ?? ''), boton, seguir });
    return true;
  }

  /** `[PGP.262]` Repite el acto con el motivo escrito. Lo que pase después lo dice quien lo repitió. */
  async seguirAunqueSalio(): Promise<void> {
    const s = this.salioObjetivo();
    if (!s || !this.salioMotivoValido() || this.saving()) return;
    const motivo = this.salioMotivo.trim();
    this.salioObjetivo.set(null);
    await s.seguir(motivo);
  }

  ngOnInit(): void {
    // `[TBL.1]` También el frame del ajuste de alto: si el componente se va con uno pendiente,
    // `fijarAlto()` corre sobre un elemento ya desconectado y mide ceros.
    this.destroyRef.onDestroy(() => {
      cancelAnimationFrame(this.rampaId);
      if (this.altoRaf) cancelAnimationFrame(this.altoRaf);
      this.altoObs?.disconnect();
    });
    this.recuperarPreparacion();
    // `[ECA.8]` Se llega con `?fecha=AAAA-MM-DD` desde Deuda con proveedores («Ver el 13/11»): el
    // Calendario abre en ese día. Una fecha mal formada o imposible se ignora y abre en hoy.
    const fecha = this.route.snapshot.queryParamMap.get('fecha') ?? '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(fecha) && !Number.isNaN(new Date(`${fecha}T12:00:00`).getTime())
        && new Date(`${fecha}T12:00:00`).toISOString().slice(0, 10) === fecha) {
      this.selectedDate.set(fecha);
      this.targetDate = fecha;
      // `[PGP.114]` Quien llega a un día (Deuda con proveedores, «Ver el 13/11») viene a ese día.
      this.modo.set('dia');
    }
    // `[PGP.114]` La vista y la etapa de la URL (`?vista=dia`, `?etapa=autorizar`); sin ellas, la bandeja
    // en la etapa que tiene trabajo.
    const qp = this.route.snapshot.queryParamMap;
    if (qp.get('vista') === 'dia') this.modo.set('dia');
    const et = qp.get('etapa');
    if (et && (ETAPAS as readonly string[]).includes(et)) this.etapaElegida.set(et as EtapaPago);
    // `[ECA.9]` «Agendar» desde Deuda con proveedores llega con `?fecha=…&buscar=<clave> <folio>`: el día abre
    // con «Agregar facturas» ya buscando esa factura — el mismo camino que «Tomar» del pronto pago (`[PGP.44]`),
    // ahora desde la URL. Se pone ANTES de `reload()` para que la primera lectura de la deuda ya venga filtrada.
    const buscar = (qp.get('buscar') ?? '').trim().slice(0, 80);
    if (buscar) {
      this.modo.set('dia');
      this.panelAgregar.set(true);
      this.busqueda.set(buscar);
    }
    this.reload();
    // [PGP.14] El credito a favor sin aplicar: se pide UNA vez y se guarda por acreedor.
    this.loadCreditos();
    // [PGP.120] Los anticipos sin aplicar por acreedor + sucursal: el botón «Aplicar anticipo» de cada factura.
    this.loadAnticipos();
    // [PGP.113] Las de antes del corte que Oficinas nunca registró: se piden UNA vez.
    this.loadCorteSueltas();
    // [PGP.30] El habito de pago de cada acreedor. Sin toast y sin bloquear: si no llega, el
    // diálogo pide todo a mano como hasta ahora — pero lo DICE, no lo calla.
    this.http.get<SupplierPaymentHabit[]>(`${this.base}/payment-habits`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (rows) => this.habitos.set(new Map((rows ?? []).map((r) => [String(r.supplier_id), r]))),
      error: () => this.habitosError.set(true),
    });
    // `[PGP.41]` Qué hay que pagar, al abrir. Si falla, se DECLARA: una lista vacía por error
    // se leería como «no hay nada que ganar», que es lo contrario de lo que pasa.
    this.http.get<PagoSugerido[]>(`${this.base}/que-pagar`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (rows) => { this.quePagar.set(rows ?? []); this.quePagarError.set(null); },
      error: (e) => { this.quePagar.set([]); this.quePagarError.set(e?.error?.message || 'No se pudo calcular qué conviene pagar.'); },
    });
    this.cargarOrigenes();
    this.loadCobertura();
  }

  /**
   * `[PGP.190.1]` Las cuentas de origen. Se piden al entrar y otra vez al abrir «Preparar pago» si no llegaron:
   * antes un error dejaba la lista vacía para toda la sesión y el selector decía «Sin opciones», que se lee como
   * «no hay cuentas» (Francisco, 2026-11-21, con 20 cuentas activas en el catálogo). Si falla, se dice.
   */
  cargarOrigenes(): void {
    this.originLoading.set(true);
    this.originError.set(null);
    this.http.get<PaymentOriginAccount[]>(`${this.base}/origin-accounts`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (rows) => {
        this.originOpts.set((rows ?? []).map((r) => ({ id: r.id, label: r.alias ? `${r.alias} (${r.bank})` : `${r.bank} ${r.account_label}`, bank: r.bank, kind: r.kind })));
        // Una cuenta recordada que ya no está en el catálogo no se propone: se pide de nuevo.
        if (this.bulkOriginId && !(rows ?? []).some((r) => r.id === this.bulkOriginId)) this.bulkOriginId = null;
        this.originLoading.set(false);
        // `[PGP.221]` Si el diálogo abrió antes de saber el banco de cada cuenta, el tope se mira ahora.
        if (this.prepareVisible) this.partirSiPasaDelTope();
      },
      error: (e) => {
        this.originOpts.set([]);
        this.originLoading.set(false);
        this.originError.set(e?.error?.message || 'No se pudieron leer las cuentas de origen.');
      },
    });
  }
  /** `[PGP.190.1]` Qué dice el selector de origen cuando no trae cuentas: cargando, error o catálogo vacío — nunca un «Sin opciones» mudo. */
  origenVacio(): string {
    if (this.originLoading()) return 'Cargando las cuentas…';
    if (this.originError()) return 'No se pudieron leer las cuentas: usa «Reintentar»';
    return 'No hay cuentas de origen activas en «Cuentas de pago»';
  }

  /** Fecha civil local (no UTC): a las 19:00 en CDMX el UTC ya es mañana. */
  private today(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  private addDays(iso: string, n: number): string {
    const [y, m, d] = iso.split('-').map(Number);
    const x = new Date(Date.UTC(y, m - 1, d + n));
    return x.toISOString().slice(0, 10);
  }
  private fmt(iso: string, opts: Intl.DateTimeFormatOptions): string {
    return new Date(iso + 'T12:00:00Z').toLocaleDateString('es-MX', { ...opts, timeZone: 'UTC' });
  }
  /**
   * `[PGP.15]` **Con memoria.** Las fechas se pintan en cada ciclo de detección y en cada renglón
   * (el cajón de la deuda tiene ~1,000): `toLocaleDateString` arma un formateador nuevo por llamada.
   * Una fecha da siempre el mismo texto, así que se calcula una vez.
   */
  private readonly fechasCache = new Map<string, string>();
  private fmtMemo(clave: string, iso: string, opts: Intl.DateTimeFormatOptions): string {
    const k = clave + iso;
    let v = this.fechasCache.get(k);
    if (v === undefined) { v = this.fmt(iso, opts); this.fechasCache.set(k, v); }
    return v;
  }
  dayShort(iso: string): string { return this.fmtMemo('c', iso, { weekday: 'short', day: 'numeric' }); }
  dayLong(iso: string): string { return this.fmtMemo('l', iso, { weekday: 'long', day: 'numeric', month: 'short' }); }
  /**
   * `[PGP.10]` **La fecha lleva año cuando NO es de este año.**
   *
   * ⛔ Antes formateaba siempre `{ día, mes }`, y en una lista de deuda eso borra la diferencia
   * entre una factura que vence el mes que viene y una de hace dos años. Medido el 2026-10-24
   * contra prod: los **dos renglones que la pantalla pone primero** —los de más monto y más
   * vencidos— son «Nota cargo a proveedor» del **01/01/2025** por **$8 M y $6 M**, y se leían
   * «1 ene», igual que un vencimiento próximo. Son $14.0 M con forma de saldo de apertura o
   * préstamo a los socios, y Contabilidad todavía no dictaminó qué son.
   *
   * El año va en dos dígitos para no ensanchar la columna, que vive en un panel angosto.
   */
  shortDate(iso: string | null): string { return fechaCorta(iso, this.todayIso); }

  /** `[TP.21.2]` Un dia ya pasado. Solo ahi un libro vacio dice algo: hacia adelante no hay nada que registrar. */
  isPast(iso: string): boolean { return iso < this.todayIso; }

  /**
   * `[PGP.151]` Cambiar de semana pide SÓLO la semana. Antes recargaba todo (`reload()`: semana, bandeja, deuda, atrasados
   * y anticipos), y ninguna de las otras cuatro depende de la semana: la bandeja sola tardaba ~3 s en prod y competía con
   * la semana por el servidor. Lo que cambia los datos (armar, autorizar, pagar) sigue llamando a `reload()`.
   */
  shiftWeek(delta: number): void {
    this.armado.set(null);
    this.selectedDate.set(this.addDays(this.selectedDate(), delta * 7));
    this.loadWeek();
  }
  goToday(): void { this.armado.set(null); this.selectedDate.set(this.todayIso); this.loadWeek(); }
  /**
   * `[PGP.176]` El brinco desde el calendario de dos meses: abre ESE día, como tocarlo en la tira (o llegar con
   * `?fecha=`). Si cae en la semana que ya está a la vista, no se relee nada; si no, sólo la semana (`[PGP.151]`).
   */
  saltarA(fecha: string): void {
    // Sin atajo si la última carga falló: `openDay` no pasa por `loadWeek`, que es quien limpia el error, y el aviso
    // «No se pudo cargar la semana» se quedaba encima de una semana que sí se veía (revisión independiente).
    if (!this.loadingWeek() && !this.weekError() && this.week()?.days.some((d) => d.date === fecha)) { this.openDay(fecha); return; }
    this.armado.set(null);
    this.selectedDate.set(fecha);
    this.targetDate = fecha;
    // Como tocarlo en la tira: en angosto, al llegar la semana se lleva la vista al panel del día.
    this.loadWeek(() => this.llevarAlPanel());
  }

  openDay(date: string): void {
    if (date !== this.selectedDate()) this.armado.set(null);
    this.selectedDate.set(date);
    this.targetDate = date;
    void this.proponer();
    this.llevarAlPanel();
  }
  /**
   * El panel queda al lado de la lista; sólo en angosto (una columna) cae abajo y hace falta llevar
   * la vista hasta él. Sin animación: respeta movimiento reducido.
   */
  private llevarAlPanel(): void {
    setTimeout(() => {
      const el = this.payPanel?.nativeElement;
      if (el && el.getBoundingClientRect().top > window.innerHeight * 0.6) el.scrollIntoView({ block: 'start' });
    });
  }

  reload(): void {
    this.loadWeek();
    this.loadBandeja();
    this.loadObligations();
    this.loadAtrasados();
    this.loadVencidos();
    this.loadSuficiencia();
    this.cargarAnticiposPedidos();
  }

  // ── `[PGP.129]` D13: los anticipos que Compras pidió para el día ─────────────────────────────
  /**
   * El seguimiento de `[PGP.119]` (`GET commercial/supplier-obligations/anticipos`, ~250 ms, 180 días): ya trae
   * el día pedido, la etapa, lo que falta programar, sus OC, la cotización y la cuenta. No hace falta otra
   * lectura. Si falla, la franja lo DICE (no se calla como «no hay anticipos»).
   */
  readonly anticiposPedidos = signal<AnticipoSolicitadoRow[]>([]);
  readonly anticiposPedidosError = signal(false);
  private anticiposSeq = 0;
  cargarAnticiposPedidos(): void {
    const seq = ++this.anticiposSeq;
    this.http.get<AnticipoSolicitadoRow[]>(`${environment.apiUrl}/commercial/supplier-obligations/anticipos`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { if (seq !== this.anticiposSeq) return; this.anticiposPedidos.set(r ?? []); this.anticiposPedidosError.set(false); },
      error: () => { if (seq !== this.anticiposSeq) return; this.anticiposPedidos.set([]); this.anticiposPedidosError.set(true); },
    });
  }
  /** `[PGP.142]` D14 — pide Compras o quien programa pagos: la MISMA lista que el servidor (no se ofrece un botón que rechace). */
  readonly puedePedirAnticipo = computed(() => this.perms.hasAny(...PERMISOS_PEDIR_ANTICIPO));
  /** El día que se está viendo en «Por día» (si no pasó); en «Por etapa», hoy. */
  diaParaAnticipo(): string { return diaInicialDelAnticipo(this.modo() === 'dia' ? this.selectedDate() : null, this.todayIso); }
  /**
   * Pedido el anticipo, se va a SU día en «Por día»: ahí aparece en la franja y ahí se agrega. Ver el resultado
   * donde vive confirma lo que se hizo (si ya se estaba en ese día, sólo se relee la franja).
   */
  alPedirAnticipo(p: AnticipoPedido): void {
    if (this.modo() === 'dia' && this.selectedDate() === p.fecha) { this.cargarAnticiposPedidos(); return; }
    this.modo.set('dia');
    this.abiertos.set({});
    this.irAlDia(p.fecha);
    this.ponerEnUrl();
  }
  /** Los del día elegido; en HOY también los de días pasados que nadie programó (regla del contrato). */
  readonly anticiposDelDiaSel = computed(() => anticiposDelDia(this.anticiposPedidos(), this.selectedDate(), this.todayIso));
  readonly totalAnticiposDia = computed(() => this.anticiposDelDiaSel().reduce((s, a) => s + Number(a.disponible), 0));
  ocsDeAnticipo(s: AnticipoSolicitadoRow): string {
    const f = (s.ocs ?? []).map((o) => o.folio);
    return f.length ? `OC ${f.join(', ')}` : s.oc_folio ? `OC ${s.oc_folio}` : 'sin OC (pedido antes de exigirla)';
  }
  /** La cuenta en llano: a dónde va el dinero y si Dirección ya la aprobó. */
  cuentaDeAnticipo(s: AnticipoSolicitadoRow): string {
    const c = s.cuenta;
    // `[PGP.155]` CLABE o, sin ella, el número de cuenta del mismo banco (VUMERSOFT).
    const num = c?.clabe ?? c?.numero ?? null;
    const fin = num ? `${c?.banco ? c.banco + ' ' : ''}···${num.slice(-4)}` : '';
    const que = c?.clabe ? 'CLABE' : 'Cuenta';
    switch (c?.estado) {
      case 'aprobada': return `a ${fin}, aprobada`;
      case 'en_aprobacion': return `a ${fin}, espera aprobación de Dirección`;
      case 'rechazada': return `${que} ${fin} rechazada: pedir otra cuenta`;
      case 'sin_cuenta': return `${que} ${fin} sin cuenta aprobada`;
      case 'efectivo': return 'en efectivo';
      default: return 'sin cuenta capturada';
    }
  }
  cuentaPendiente(s: AnticipoSolicitadoRow): boolean { return !!s.cuenta && ['en_aprobacion', 'rechazada', 'sin_cuenta'].includes(s.cuenta.estado); }
  /**
   * `[PGP.129]` El anticipo entra al día como **su PROPIO pago**, igual que el que programa Dirección (`[PGP.138]`,
   * `anticipoPedido`). ⛔ Antes iba por «Agregar facturas» (`assign`), que lo SUMABA al pago abierto del mismo
   * proveedor y sucursal (la llave es la misma): las facturas de ese pago quedaban atadas a la CLABE de la
   * cotización (`prepare()` de `[PGP.128]` aplica al pago entero) y en Kepler salían mezcladas con un documento
   * distinto. Lo encontró la revisión independiente del PR.
   */
  async agregarAnticipo(s: AnticipoSolicitadoRow): Promise<void> {
    const fecha = this.selectedDate();
    const monto = Number(s.disponible);
    this.avisoAlta.set(null);
    this.saving.set(true);
    this.agregando.set(new Set([...this.agregando(), s.obligation_id]));
    try {
      const creado = await firstValueFrom(this.http.post<{ id?: string } | null>(`${this.base}/allocations`, {
        date: fecha, notes: `Anticipo · ${this.ocsDeAnticipo(s)}`,
        items: [{ obligation_source: 'supplier_payable', obligation_id: s.obligation_id, applied_amount: monto }],
      }));
      await this.ordenarNuevos(fecha, creado?.id ? [creado.id] : []);
      this.avisoAlta.set(`${this.dayLong(fecha)}: anticipo a ${s.proveedor_nombre} por ${PESOS.format(monto)} agregado como pago propio; está en «Preparar».`);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se agregó el anticipo', life: 10000,
        detail: `${s.proveedor_nombre} por ${PESOS.format(monto)}: ${this.errMsg(e, 'no se pudo poner en el día')}.` });
    } finally {
      const sin = new Set(this.agregando()); sin.delete(s.obligation_id); this.agregando.set(sin);
      this.saving.set(false);
      this.invalidarDeuda();
      this.recargarPagos();
      this.loadObligations({ silencioso: true });
      this.cargarAnticiposPedidos();
    }
  }
  /** La cotización: la pestaña se abre dentro del clic y recibe la URL firmada. */
  verCotizacionAnticipo(s: AnticipoSolicitadoRow): void {
    const win = abrirPestanaParaPdf('Abriendo la cotización…');
    this.http.get<{ url: string }>(`${environment.apiUrl}/commercial/supplier-obligations/anticipos/${s.obligation_id}/cotizacion`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => entregarUrl(win, r.url),
      error: (e) => { cerrarPestanaDePdf(win); this.toast.add({ severity: 'error', summary: 'No se abrió la cotización', detail: this.errMsg(e, 'Intenta de nuevo.') }); },
    });
  }

  /** Cada petición de semana lleva su número: dos clics rápidos no deben pintar la semana vieja. */
  private weekSeq = 0;
  /** `alLlegar` corre sólo si llega ESTA petición (no una que otro clic ya dejó vieja). */
  loadWeek(alLlegar?: () => void): void {
    this.cargarEscrituraKepler();
    const seq = ++this.weekSeq;
    this.loadingWeek.set(true);
    this.weekError.set(null);
    this.http.get<PaymentCalendarWeek>(`${this.base}/weeks/${this.selectedDate()}`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (w) => {
        if (seq !== this.weekSeq) return;
        this.week.set(w);
        this.loadingWeek.set(false);
        if (!w.days.some((d) => d.date === this.selectedDate())) this.selectedDate.set(w.from);
        void this.proponer();
        alLlegar?.();
      },
      error: (e) => { if (seq !== this.weekSeq) return; this.loadingWeek.set(false); this.weekError.set(e?.error?.message || 'No se pudo cargar la semana de pagos.'); },
    });
  }

  /**
   * `[PGP.15]` **Silenciosa** = la lista que ya está a la vista se queda (atenuada por «Buscando…»)
   * mientras llega la nueva: buscar o agregar ya no vacía la lista ni la cambia por un esqueleto.
   * Cada petición lleva su número: escribir rápido no pinta un resultado viejo encima del nuevo.
   */
  loadObligations(opts: { silencioso?: boolean } = {}): void {
    const seq = ++this.obligSeq;
    if (!opts.silencioso || !this.obligations().length) this.loadingObligations.set(true);
    this.buscando.set(true);
    const termino = this.busqueda().trim();
    const p = new URLSearchParams();
    if (this.classificationFilter) p.set('classification', this.classificationFilter);
    if (termino) p.set('search', termino);
    if (this.onlyCritical) p.set('onlyCritical', 'true');
    // [PGP.50] El orden viaja siempre: el default del backend es `vencimiento` y aquí es `cercania`.
    p.set('orden', this.ordenSel);
    this.http.get<ObligationPage>(`${this.base}/obligations?${p.toString()}`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        if (seq !== this.obligSeq) return;
        this.obligations.set(r.rows); this.obligationsTotal.set(r.total);
        this.obligationsError.set(null);
        this.busquedaAplicada.set(termino);
        this.agregando.set(new Set());
        this.loadingObligations.set(false); this.buscando.set(false);
      },
      error: (e) => {
        if (seq !== this.obligSeq) return;
        this.loadingObligations.set(false); this.buscando.set(false);
        // [PGP.48] Era sólo un aviso que se iba solo; la lista quedaba vacía diciendo «Sin obligaciones con estos filtros».
        this.obligationsError.set(this.errMsg(e, 'No se pudieron leer las facturas por pagar.'));
      },
    });
  }
  /** `[PGP.15]` Busca mientras se escribe (300 ms después de la última tecla) y abre la lista. */
  alEscribir(v: string): void {
    this.busqueda.set(v ?? '');
    this.avisoAlta.set(null);
    if (this.busquedaTimer) clearTimeout(this.busquedaTimer);
    this.busquedaTimer = setTimeout(() => this.loadObligations({ silencioso: true }), 300);
  }
  /** Enter busca ya, sin esperar. */
  buscarYa(): void {
    if (this.busquedaTimer) clearTimeout(this.busquedaTimer);
    this.loadObligations({ silencioso: true });
  }

  /**
   * `[PGP.44]` **Tomar lo que el panel dice que conviene pagar.**
   *
   * ⛔ Visto en la pantalla viva el 2026-11-02: el panel afirmaba *«se ganan $479,287.84»* y
   * *«cierra hoy»* en cinco renglones, y **no había un solo camino para tomarlo**. Medido ese
   * día: cerraban 8 acreedores por $3,989,252.17 con $244,990.48 en juego, y el día tenía
   * armado **un** pago de $47,472 a un proveedor que no gana descuento. La pantalla decía qué
   * hacer y no dejaba hacerlo — es la ley 0 del estándar: *nada afirma lo que no es, y todo lo
   * que importa se puede alcanzar*.
   *
   * No se arma solo: **se lleva a donde se arma.** El buscador ya resuelve el resto —
   * `[PGP.15]` agrupa por proveedor y sucursal y agrega el grupo entero de un clic—, así que
   * esto es la regla Q.4 (del dato a su lugar de arreglo, con el filtro ya puesto) y no una
   * segunda forma de armar pagos, que sería otra interfaz para el mismo flujo.
   *
   * Se busca por CÓDIGO y no por nombre: el nombre de Kepler trae razones sociales que no
   * coinciden con el catálogo, y el código es el que agrupa.
   */
  tomarSugerido(r: PagoSugerido): void {
    const termino = (r.proveedor_code || r.proveedor_nombre || '').trim();
    if (!termino) return;
    // [PGP.66] Del panel de pronto pago al de agregar, ya filtrado por ese acreedor.
    this.panelPronto.set(false);
    this.panelAgregar.set(true);
    this.busqueda.set(termino);
    this.buscarYa();
    // El foco va al buscador: queda a la vista qué se filtró y se puede corregir de una tecla.
    // (La lista de la deuda ya está siempre abierta con el día — ver `verDeuda`.)
    setTimeout(() => document.getElementById('pg-buscar')?.focus(), 0);
  }
  /** Esc limpia la búsqueda (y si ya estaba vacía, no hace nada: no cierra nada por sorpresa). */
  limpiarBusqueda(ev: Event): void {
    if (!this.busqueda()) return;
    ev.preventDefault();
    this.busqueda.set('');
    this.buscarYa();
  }
  /** `[PGP.15]` Atajo `/`: lleva al buscador desde cualquier parte, salvo que se esté escribiendo en otro campo. */
  @HostListener('document:keydown', ['$event'])
  atajoBuscador(ev: KeyboardEvent): void {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const t = ev.target as HTMLElement | null;
    if (t?.closest('input, textarea, select, [contenteditable="true"], .p-dialog')) return;
    // `[PGP.114]` En la bandeja, `/` busca dentro de la etapa; en el día, abre «Agregar facturas».
    if (this.modo() === 'etapa') {
      ev.preventDefault();
      (document.getElementById('pg-buscar-etapa') as HTMLInputElement | null)?.focus();
      return;
    }
    if (this.isReleased()) return;
    ev.preventDefault();
    this.abrirAgregar();
  }
  private enfocarBuscador(): void {
    setTimeout(() => {
      const el = document.getElementById('pg-buscar') as HTMLInputElement | null;
      el?.focus();
      el?.select();
    });
  }
  /**
   * `[PGP.15]` Los proveedores (y sucursal: un pago cada uno) de la búsqueda a la vista. Sólo con
   * búsqueda: sin ella, la lista es la deuda entera por vencimiento y agrupar 1,000 renglones no
   * ayuda a decidir.
   */
  readonly gruposBusqueda = computed<ObligationGroup<Obligation>[]>(() => {
    const termino = this.busquedaAplicada();
    const filas = this.obligacionesProgramables();
    return termino ? agruparObligaciones(filas) : [];
  });

  // ── Ayudantes de la franja de la semana ────────────────────────────────
  usedPct(d: PaymentCalendarWeekDay): number {
    const cap = Number(d.summary.authorized_amount ?? 0);
    return cap > 0 ? Math.min(100, (Number(d.summary.assigned_amount) / cap) * 100) : 0;
  }
  /**
   * `[PGP.115]` «Faltan N» = los que de verdad esperan su forma de pago (etapa «preparar»). Contaba todo pendiente sin
   * preparar, y medido el 2026-11-11 había 58 pagos que Kepler ya pagó el día programado contándose como «faltan».
   */
  dayUnprepared(d: PaymentCalendarWeekDay): number { return this.dayEtapa(d, 'preparar'); }
  dayEtapa(d: PaymentCalendarWeekDay, e: EtapaPago): number { return d.allocations.filter((a) => etapaDelPago(a, this.todayIso, d.date) === e).length; }
  /** `[PGP.14]` Un pago rebotado se ve desde la cola: el día decía «autorizado» y nada más. */
  dayFailed(d: PaymentCalendarWeekDay): number { return d.allocations.filter((a) => a.status === 'failed').length; }
  /**
   * `[PGP.15]` El importe de los pagos QUE SE CUENTAN, sumado de las mismas filas: «7 pagos ·
   * $X» tiene que ser un solo universo (el resumen del backend no suma los rebotados).
   */
  dayTotal(d: PaymentCalendarWeekDay): number { return d.allocations.reduce((s, a) => s + Number(a.amount_assigned || 0), 0); }
  dayAria(d: PaymentCalendarWeekDay): string {
    const s = d.summary;
    const libre = Number(s.remaining_amount ?? 0);
    const cap = !s.capacity_defined ? 'sin tope fijado'
      : libre < 0 ? `excede por ${this.money(-libre)} el tope de ${this.money(s.authorized_amount)}`
      : `libres ${this.money(libre)} del tope de ${this.money(s.authorized_amount)}`;
    return `${this.dayLong(d.date)}: ${cap}, ${this.pagos(d.allocations.length)}`;
  }
  /** `[PGP.14]` Plural real: «1 pago», «5 pagos». El «pago(s)» obliga a leer dos veces un número que ya se sabe. */
  pagos(n: number): string { return `${n} ${n === 1 ? 'pago' : 'pagos'}`; }
  dias(n: number): string { return `${n} ${n === 1 ? 'día' : 'días'}`; }
  facturas(n: number): string { return `${n} ${n === 1 ? 'factura' : 'facturas'}`; }
  /**
   * `[PGP.145]` Los documentos de un pago, por lo que son: un anticipo no es «1 factura». Visto en el
   * recorrido de `[PGP.144]`: el pago de un anticipo decía «1 factura» en Autorizar y en su desglose.
   */
  documentos(items: readonly { es_anticipo?: boolean }[]): string {
    const ant = items.filter((i) => i.es_anticipo === true).length;
    const fac = items.length - ant;
    if (!ant) return this.facturas(fac);
    const a = `${ant} ${ant === 1 ? 'anticipo' : 'anticipos'}`;
    return fac ? `${this.facturas(fac)} y ${a}` : a;
  }
  /**
   * El tope del día en la tira de métricas compartida (`DESIGN.md` Q.1): comprometido, libre y tope.
   * El libre en negativo se pinta `bad`; lo demás no juzga.
   */
  capKpis(d: PaymentCalendarWeekDay): MetricStripItem[] {
    const s = d.summary;
    const libre = Number(s.remaining_amount ?? 0);
    // [PGP.49] «Libre -$950,840.35» se lee como algo que sobra: excedido, la cifra se nombraba «Excede».
    // [PGP.60] Y excedido ya NO va en la tira: el veredicto lo dice en su título y la semana en su día
    // (visto en captura el 2026-11-04: «$364,289.83» tres veces). Queda lo que el veredicto no dice: el %.
    const items: MetricStripItem[] = [
      { label: 'Comprometido', value: Number(s.assigned_amount ?? 0), format: 'currency2', sub: `${this.usedPctRound(d)} % del tope` },
    ];
    if (libre >= 0) items.push({ label: 'Libre', value: libre, format: 'currency2', tone: 'default' });
    items.push({ label: 'Tope del día', value: Number(s.authorized_amount ?? 0), format: 'currency2' });
    return items;
  }
  prepared(a: PaymentCalendarAllocation): boolean { return isPrepared(a); }
  /** $1.95M · $197K · $3,465 — la franja necesita cifras cortas; el detalle va completo. */
  moneyShort(n: number | string | null | undefined): string {
    const v = Number(n || 0), abs = Math.abs(v);
    if (abs >= 1e6) return `$${(v / 1e6).toLocaleString('es-MX', { maximumFractionDigits: 2 })}M`;
    if (abs >= 1e4) return `$${(v / 1e3).toLocaleString('es-MX', { maximumFractionDigits: 1 })}K`;
    return this.money(v);
  }

  classLabel(c: string): string { return CLASSIFICATION_LABEL[c] || c; }
  /**
   * `[PGP.11]` La sucursal se NOMBRA. Decía `Suc. 00` / `Suc. 08`, y «08» no le dice a nadie que
   * es Morelia Abastos (regla del PM, 2026-10-22). Resuelve con `warehouseName()` de
   * `libs/contracts` —el MISMO resolvedor que usan Compras, Almacén y Comercial— para que las
   * cuatro pantallas digan lo mismo; un código que no conoce lo devuelve tal cual, nunca en blanco
   * ni adivinado.
   *
   * ⚠️ **Declarado, no corregido acá:** para `00` el resolvedor contesta «CEDIS» y el CEDIS real
   * vive en Wincaja (`BPIRAPUATO`) — `sucursal='00'` de Kepler es **Oficinas**
   * (`docs/ERP_KEPLER.md` §2.3). Arreglarlo es partir la entrada de `WAREHOUSE_DISPLAY_ORDER`, y
   * eso le cambia el comportamiento a `/compras/pedido`, que busca ese grupo por su `label`.
   * Va aparte: un rediseño de pantalla no renombra centros de costo de toda la suite.
   */
  branchLabel(b: string | null | undefined): string { return b ? (warehouseName(b) || b) : 'Sin sucursal'; }
  /**
   * `[PGP.12]` **Cómo se nombra un documento cuando hace falta decirlo entero** (títulos, aria).
   *
   * ⛔ El folio solo **no identifica**: medido contra prod el 2026-10-26, **769 de los 2,897**
   * documentos que esta pantalla muestra (26.5 %) comparten folio con otro, y hay hasta **cinco**
   * con el mismo número. Buscar `0000304` devuelve la nota de $8,000,000 de ACREEDOR ARTURO LOPEZ
   * OROZCO **y** una de $45,343.77 de MEGA ALIMENTOS. Ni sucursal + folio alcanza (214 docs).
   *
   * Por eso acá se dice todo lo que se tiene: sucursal, folio, referencia y código del acreedor.
   * Lo que falte **se omite**, no se rellena.
   */
  docLabel(o: Obligation): string {
    return [this.branchLabel(o.branch_code), o.concept, o.doc_ref, o.payee_code].filter(Boolean).join(' · ');
  }
  lotLabel(s: string): string { return LOT_LABEL[s] || s; }
  /**
   * `[PGP.15]` **El estado del pago, en palabra.** Era una etiqueta de color por estado (azul
   * pendiente, verde pagado, rojo falló, gris cancelado): cuatro tonos para lo que la palabra ya
   * dice. Sólo el rebote conserva el rojo, porque es lo único que pide hacer algo.
   * [PGP.14] Un nombre por estado: «Marcado pagado» es lo que Caja General MARCA, no lo que el banco confirma.
   */
  estadoTexto(a: PaymentCalendarAllocation): string {
    if (a.status === 'failed') return `Rebotó: ${a.failure_reason || 'sin motivo registrado'}`;
    // `[PGP.100]` Marcado en la Suite no es cerrado: se dice qué falta (Kepler o comprobante), o «sin medir».
    if (a.status === 'executed') {
      const fc = this.faltaCierre(a);
      if (!fc) return 'Pagado y cerrado';
      return fc.sin_medir ? 'Marcado pagado · sin medir en Kepler' : `Marcado pagado · ${fc.texto.charAt(0).toLowerCase()}${fc.texto.slice(1)}`;
    }
    if (a.status === 'cancelled') return 'Cancelado';
    const falta = this.comoSale(a).falta;
    // `[PGP.75]` Con el método en su historial, lo que falta es aplicarlo (y elegir de qué cuenta sale el día).
    if (falta === 'el método' && this.sugerencias().get(a.id)?.metodo) return 'Por aplicar';
    if (falta) return `Falta ${falta}`;
    // `[PGP.113]` Se autoriza el pago: «Listo» era «listo para autorizar el día».
    return this.autorizadoFila(a) ? `Autorizado${a.authorized_by ? ' por ' + a.authorized_by : ''} · por pagar` : 'Preparado · por autorizar';
  }
  estadoIcono(a: PaymentCalendarAllocation): string {
    if (a.status === 'failed') return 'pi-times-circle';
    if (a.status === 'executed') return this.faltaCierre(a) ? 'pi-exclamation-circle' : 'pi-check-circle';
    if (a.status === 'cancelled') return 'pi-ban';
    if (this.comoSale(a).falta) return 'pi-exclamation-circle';
    return this.autorizadoFila(a) ? 'pi-clock' : 'pi-check';
  }
  methodLabel(m: string): string { return METHOD_LABEL[m] || m; }
  /** `[PGP.15]` Un solo formateador: `toLocaleString` con opciones crea uno nuevo en cada llamada, y esto se llama por renglón y por ciclo. */
  money(n: number | string | null | undefined): string { return PESOS.format(Number(n || 0)); }
  /**
   * `[PGP.7]` La tasa observada, en %. Llega como fracción (`0.0741` = 7.41 %) y los `numeric`
   * de Postgres viajan como **string** por JSON, así que `Number()` antes de formatear.
   */
  pct(n: number | string | null | undefined): string {
    return Number(n || 0).toLocaleString('es-MX', { style: 'percent', maximumFractionDigits: 2 });
  }
  /**
   * `[PGP.14]` El nombre del pago, sin sufijos que no se explican. Era «GAMAHUBIN SA DE CV +3»:
   * el «+3» eran 3 FACTURAS más del mismo proveedor, y se leía como «3 proveedores más». Las
   * facturas se cuentan en la línea de documentos; aquí sólo se suma si el pago junta a otro
   * beneficiario, y entonces se dice con palabras.
   */
  allocationTitle(a: PaymentCalendarAllocation): string {
    const first = a.items[0]?.beneficiary ?? '—';
    const otros = new Set(a.items.map((i) => i.beneficiary)).size - 1;
    return otros > 0 ? `${first} y ${otros} más` : first;
  }
  /**
   * `[PGP.14]` **Cómo sale el pago, en una línea, y qué le falta** — con la MISMA regla que
   * `isPrepared()`: método; cuenta de origen si no es efectivo; destino sólo si es transferencia.
   * Reemplaza tres controles de formulario por fila que no cabían (se encimaban al tener datos) y que,
   * si el guardado fallaba, se quedaban mostrando un valor que no se guardó.
   */
  /**
   * `[PGP.40]` **Este pago no se puede pagar: TODAS sus facturas están saldadas en el ERP.**
   *
   * Visto en la pantalla viva el 2026-10-31: un renglón decía a la vez *«El ERP ya no debe esta
   * factura ($43,120.83): no se puede pagar»* y *«Falta el método»*, con su botón «Preparar».
   * Se le pedía a Tesorería que preparara un pago que el servidor va a rechazar — trabajo
   * inútil pedido por la propia pantalla (DESIGN §10 poka-yoke: prevenir, no reportar).
   *
   * ⛔ Parcial NO es lo mismo: si 3 de 4 facturas están saldadas, el pago **sí se puede hacer**
   * por el resto. Ahí el aviso sigue, y el método también se pide.
   */
  noSePuedePagar(a: PaymentCalendarAllocation): boolean {
    const n = a.items?.length ?? 0;
    return n > 0 && (a.kepler_saldadas ?? 0) >= n;
  }

  comoSale(a: PaymentCalendarAllocation): { texto: string; falta: string | null } {
    // `[PGP.40]` Si no se puede pagar, no se pide nada: lo que falta es sacarlo del día.
    if (this.noSePuedePagar(a)) return { texto: '', falta: null };
    if (!a.payment_method) return { texto: '', falta: 'el método' };
    const m = this.methodLabel(a.payment_method);
    if (a.payment_method === 'efectivo') return { texto: `${m} · ${a.cash_register_text || 'Caja'}`, falta: null };
    const origen = a.bank_account_label || null;
    const destino = a.payment_method === 'cheque'
      ? (a.reference_text ? `cheque ${a.reference_text}` : 'cheque sin folio')
      : (a.destination_account_text || null);
    const texto = [m, origen].filter(Boolean).join(' · ') + (destino ? ` → ${destino}` : '');
    if (!a.bank_account_id) return { texto, falta: 'la cuenta de origen' };
    if (a.payment_method === 'transferencia' && !(a.destination_account_text ?? '').trim()) return { texto, falta: 'la cuenta destino' };
    // `[PGP.221]` Preparada ENTERA desde un banco que no la deja pasar (se preparó antes de la regla o le sumaron facturas):
    // falta partirla. El servidor no la autoriza; «Cambiar» abre «Preparar pago», que la parte sola.
    if (a.payment_method === 'transferencia' && a.status === 'pending') {
      const x = excesoDeTope(this.numero(a.amount_assigned), this.bancoDeOrigen(a.bank_account_id));
      if (x) return { texto, falta: `partirla: ${x.banco} no deja pasar de ${this.money(x.tope)} por transferencia` };
    }
    return { texto, falta: null };
  }
  /**
   * `[PGP.14]` Lo que decide en la deuda no es la fecha suelta sino **cuánto lleva vencida**. Antes:
   * «14 ene» sin año junto a «1 ene 25» con un año de dos dígitos que se leía como día, todo en rojo.
   */
  /**
   * `[PGP.16]` **Lo que cuesta pagar antes de tiempo** — pedido de Edgar el 2026-10-26: *«hay que
   * hacer los pagos lo más cercano a la fecha de vencimiento»*.
   *
   * El dinero que sale antes de su vencimiento es dinero que deja de estar en la cuenta sin que
   * nadie lo haya decidido. Medido contra prod ese día (Oficinas, 90 días, 8,835 aplicaciones
   * casadas por `kdxf` contra el vencimiento de su factura):
   *
   * | cuándo sale | del monto |
   * |---|---|
   * | antes del vencimiento | **17.9 %** · $29,714,126 · 6 días antes en promedio |
   * | el día del vencimiento | 10.3 % |
   * | después | 71.8 % (la mediana es **1 día después**) |
   *
   * Adelantar esos $29.7 M cuesta ≈ **$73,704 por trimestre** al 12 % anual.
   *
   * ⛔ **No bloquea nada.** La propuesta ya toma sólo lo vencido o que vence ese día; esto es para
   * lo que alguien agrega **a mano** desde el cajón. Y tiene una excepción medida: si la factura
   * pierde su descuento por pronto pago antes del vencimiento, **adelantarla conviene** — por eso
   * el aviso se calla cuando el descuento supera el costo de adelantar.
   *
   * ⚠️ **La tasa es un SUPUESTO declarado, no una medición.** 12 % anual es el costo de oportunidad
   * que se usa para comparar, no el costo real del dinero de Mega Dulces: ése lo fija Dirección y
   * cuando exista como dato, esta constante se reemplaza.
   */
  private readonly TASA_ANUAL = 0.12;
  adelantoDe(o: Obligation): string | null {
    const v = vencimiento(o);
    if (!v) return null;
    const dias = Math.round((Date.parse(v.slice(0, 10) + 'T12:00:00Z') - Date.parse(this.todayIso + 'T12:00:00Z')) / 86400000);
    if (dias <= 0) return null; // ya venció o vence hoy: pagarla no adelanta nada
    const costo = Number(o.available_amount || 0) * this.TASA_ANUAL * (dias / 365);
    // ⛔ Si el pronto pago gana más de lo que cuesta adelantar, adelantar es lo correcto y este
    // aviso sobra: dos consejos opuestos en el mismo renglón no informan, paralizan.
    const gana = Number(o.pronto_beneficio || 0);
    if (gana > costo && (o.pronto_estado === 'por_vencer' || o.pronto_estado === 'capturable')) return null;
    return `se adelanta ${dias} día(s): cuesta ${this.money(costo)} de financiamiento`;
  }

  venceTxt(o: Obligation): string {
    const v = (this.vence(o) ?? '').slice(0, 10);
    if (!v) return 'sin vencimiento';
    const dias = Math.round((Date.parse(this.todayIso) - Date.parse(v)) / 86400000);
    if (dias > 0) return dias >= 60 ? `vencida hace ${Math.round(dias / 30)} meses` : `vencida hace ${dias} ${dias === 1 ? 'día' : 'días'}`;
    if (dias === 0) return 'vence hoy';
    return `vence en ${-dias} ${dias === -1 ? 'día' : 'días'}`;
  }
  /** `[PGP.14]` Lo que no se puede programar, plegado y con su total: visible, pero sin ocupar lo primero que se ve. */
  readonly verRevision = signal(false);
  readonly revisionTotal = computed(() => this.obligacionesEnRevision().reduce((s, o) => s + Number(o.available_amount ?? 0), 0));
  /** Las sucursales de un pago, UNA vez cada una y por nombre (no un chip por factura). */
  itemsBranches(a: PaymentCalendarAllocation): string {
    return [...new Set(a.items.map((i) => this.branchLabel(i.branch_code)))].join(', ');
  }
  /**
   * `[PGP.15]` El resumen de los documentos de un pago: el folio si es uno, «N facturas» si son
   * varios. Era «4 facturas · 0009700 · 0009794 · …» cortado con «…»: medido, 2 de 7 pagos de un
   * día escondían folios. Ahora el detalle completo está en el desglose del pago (la flecha).
   */
  itemsResumen(a: PaymentCalendarAllocation): string {
    if (a.items.length > 1) return this.documentos(a.items);
    const it = a.items[0];
    if (!it) return '';
    // `[PGP.145]` El concepto del anticipo trae su sucursal («Anticipo · OC 0001041 · CEDIS») y la fila ya
    // la dice antes (`itemsBranches`): salía «CEDIS · Anticipo · OC 0001041 · CEDIS».
    const suc = ` · ${this.branchLabel(it.branch_code)}`;
    return it.es_anticipo === true && it.concept.endsWith(suc) ? it.concept.slice(0, -suc.length) : it.concept;
  }

  /**
   * `[TP.16.4]` El único camino para poner facturas en un día. Regla de Francisco: mismo proveedor
   * + misma sucursal = UN pago (una transferencia, un centro de costo). Si ese día ya hay un pago
   * pendiente y sin autorizar de ese proveedor y sucursal, las facturas SE SUMAN a ese pago; si no,
   * nace uno nuevo. Todas las facturas de una llamada comparten llave (un grupo de la lista).
   * El backend vuelve a validar beneficiario y sucursal (`paymentGroupKey`).
   */
  /**
   * `[PGP.15]` Devuelve también el id del pago que CREÓ (null si sumó a uno existente): el orden
   * automático toca sólo ése. Medido: agregar una factura reordenó 5 pagos que otra persona había
   * dejado sin orden en el mismo día.
   */
  private async assign(date: string, pick: { o: Obligation; amount: number }[], notes?: string): Promise<{ how: string; nuevo: string | null }> {
    if (!pick.length) return { how: 'nada que agregar', nuevo: null };
    const k = obligationKey(pick[0].o);
    // [PGP.15] Un día fuera de la semana a la vista se lee del servidor: sin eso, agregar al martes de la
    // semana que viene creaba un pago nuevo aunque ese día ya tuviera uno de este proveedor y sucursal.
    const day = this.week()?.days.find((d) => d.date === date);
    let pagosDelDia = day?.allocations ?? [];
    let estado = day?.summary.lot_status ?? null;
    if (!day) {
      const [rows, s] = await Promise.all([
        firstValueFrom(this.http.get<PaymentCalendarAllocation[]>(`${this.base}/days/${date}/allocations`)),
        firstValueFrom(this.http.get<PaymentCalendarDaySummary>(`${this.base}/days/${date}/summary`)),
      ]);
      pagosDelDia = rows;
      estado = s.lot_status;
    }
    const open = !this.diaCerrado(estado)
      ? pagosDelDia.find((a) => a.status === 'pending' && a.folio == null && allocationKey(a) === k)
      : undefined;
    if (open) {
      // Una por una (no hay endpoint de varias en una transacción): si falla una a la mitad, se
      // dice cuántas SÍ entraron, en vez de un «Error» que hace creer que no entró ninguna.
      let done = 0;
      for (const p of pick) {
        try {
          await firstValueFrom(this.http.post(`${this.base}/allocations/${open.id}/items`, { obligation_source: p.o.obligation_source, obligation_id: p.o.obligation_id, applied_amount: p.amount }));
          done++;
        } catch (e) {
          throw new Error(`${done} de ${pick.length} factura(s) se sumaron al pago de ${pick[0].o.beneficiary}; la de ${p.o.concept} no: ${this.errMsg(e, 'error')}`);
        }
      }
      return { how: `se ${pick.length === 1 ? 'sumó 1 factura' : `sumaron ${pick.length} facturas`} al pago de ${pick[0].o.beneficiary} · ${this.branchLabel(pick[0].o.branch_code)}`, nuevo: null };
    }
    const creado = await firstValueFrom(this.http.post<{ id?: string } | null>(`${this.base}/allocations`, {
      date, notes, items: pick.map((p) => ({ obligation_source: p.o.obligation_source, obligation_id: p.o.obligation_id, applied_amount: p.amount })),
    }));
    const n = pick.length;
    return { how: `pago nuevo de ${pick[0].o.beneficiary} · ${this.branchLabel(pick[0].o.branch_code)}${n > 1 ? ` con ${n} facturas` : ''}`, nuevo: creado?.id ?? null };
  }

  /**
   * `[PGP.15]` **El orden de pago se pone solo.** Era un paso con su botón («Proponer orden») que
   * había que apretar cada vez que entraba un pago, aunque el sistema ya sabía proponerlo. Ahora:
   * si en el día ningún pendiente tiene orden, se propone el orden completo (compromisos → críticos
   * → lo más vencido); si ya hay un orden —que Tesorería pudo ajustar a mano—, lo nuevo se forma
   * AL FINAL y no se reordena nada. Si falla, el veredicto ofrece «Proponer orden»: declarado, no
   * escondido.
   */
  private async ordenarNuevos(date: string, ids: readonly string[]): Promise<void> {
    // ⛔ [PGP.15] SÓLO los pagos que esta acción creó. La primera versión ordenaba todo lo que estuviera
    // sin orden en el día, y eso incluía pagos que otra persona acababa de agregar.
    if (!ids.length) return;
    try {
      const rows = await firstValueFrom(this.http.get<PaymentCalendarAllocation[]>(`${this.base}/days/${date}/allocations`));
      const pend = rows.filter((a) => a.status === 'pending');
      const mios = pend.filter((a) => a.priority_rank == null && ids.includes(a.id));
      if (!mios.length) return;
      const ordenados = pend.filter((a) => a.priority_rank != null);
      const ajenosSinOrden = pend.filter((a) => a.priority_rank == null && !ids.includes(a.id));
      // Día recién armado (nada ordenado y nada ajeno pendiente): la propuesta completa del backend.
      if (!ordenados.length && !ajenosSinOrden.length) {
        await firstValueFrom(this.http.post(`${this.base}/days/${date}/proponer-orden`, {}));
        return;
      }
      let max = Math.max(0, ...ordenados.map((a) => a.priority_rank ?? 0));
      for (const a of mios) await firstValueFrom(this.http.post(`${this.base}/allocations/${a.id}/orden`, { priority_rank: ++max }));
    } catch {
      /* el veredicto dirá «faltan N por ordenar» con su botón */
    }
  }

  // ── La propuesta del día (TP.16.4 · [PGP.15] automática) ─────────────────────
  readonly armado = signal<ArmadoGrupo<Obligation>[] | null>(null);
  readonly armadoOn = signal<ReadonlySet<string>>(new Set());
  readonly armadoChosen = computed(() => (this.armado() ?? []).filter((g) => this.armadoOn().has(g.key)));
  readonly armadoTotal = computed(() => this.armadoChosen().reduce((s, g) => s + g.total, 0));
  readonly armadoCaben = computed(() => (this.armado() ?? []).filter((g) => g.fits));
  readonly armadoFuera = computed(() => (this.armado() ?? []).filter((g) => !g.fits));
  readonly armadoFueraTotal = computed(() => this.armadoFuera().reduce((s, g) => s + g.total, 0));
  /** `[PGP.42]` El día no tiene tope: se propone, pero «cabe» no se puede afirmar. */
  readonly armadoSinTope = signal(false);
  readonly verFuera = signal(false);
  readonly armadoCargando = signal(false);
  readonly armadoError = signal<string | null>(null);
  /** Si la deuda leída para proponer vino topada, se DICE sobre cuántas se propuso (ADR-056). */
  readonly armadoUniverso = signal<string | null>(null);
  /**
   * Toda la deuda, leída UNA vez por visita y reusada para cada día. Medido el 2026-10-26: 2,858
   * facturas, 2.3 MB y 931 ms. ⚠️ Deuda declarada: el backend debería proponer el día (o mandar sólo
   * las columnas que el armado usa); mientras tanto, se lee una vez y se invalida tras cada escritura.
   */
  private deudaCompleta: Obligation[] | null = null;
  /** `[PGP.129]` Los anticipos pedidos en la Suite, leídos con la deuda: la propuesta no los arma (ver abajo). */
  private anticiposDeLaDeuda: ReadonlySet<string> = new Set();
  private invalidarDeuda(): void { this.deudaCompleta = null; }
  /**
   * `[PGP.15]` **La propuesta ya está hecha al entrar a un día vacío.** Antes había que apretar
   * «Sugerir armado» para ver algo que el sistema ya sabía calcular.
   *
   * ⛔ Y ahora EXCLUYE lo que no se puede programar (`enRevision`): la propuesta anterior no lo
   * hacía y, como ordena por antigüedad, metía primero justo las facturas de sucursal anteriores al
   * corte del 1-oct — las que pueden estar pagadas desde Oficinas. Medido el 2026-10-26 sobre el
   * día de hoy: **55 facturas «por confirmar» en 2 de los 46 pagos propuestos**.
   *
   * Arma con la lista COMPLETA, no con la filtrada en pantalla: con un filtro o una búsqueda puesta,
   * el armado dejaba fuera facturas vencidas sin avisar (revisión independiente).
   */
  async proponer(): Promise<void> {
    const day = this.selectedDay();
    this.armadoError.set(null);
    // `[PGP.42]` ⛔ Antes acá había `!day.summary.capacity_defined`, y era una CONTRADICCIÓN con
    // lo que la propia pantalla dice: «Presupuestos no fijó el tope de este día. **Se pueden
    // armar pagos**, pero el día no se autoriza». Se podían armar a mano; el sistema no
    // proponía nada. Medido el 2026-10-31: **2 de los 7 días de la semana** estaban sin tope, y
    // en esos el panel salía vacío aunque hubiera descuento venciendo ese mismo día.
    if (!day || this.allocations().length || this.isReleased() || day.date < this.todayIso) {
      this.armado.set(null);
      return;
    }
    const fecha = day.date;
    try {
      if (!this.deudaCompleta) {
        this.armadoCargando.set(true);
        // [TP.17.2] Techo alto a proposito: con la primera pagina propondria sobre las 1,000 mas viejas.
        // `[PGP.129]` Con la deuda, los anticipos pedidos: si esa lectura falla, no se propone nada (se dice), en vez de
        // proponer un anticipo sumado al pago de facturas de su proveedor.
        const [page, ants] = await Promise.all([
          firstValueFrom(this.http.get<ObligationPage>(`${this.base}/obligations?limit=5000`)),
          firstValueFrom(this.http.get<AnticipoSolicitadoRow[]>(`${environment.apiUrl}/commercial/supplier-obligations/anticipos`)),
        ]);
        this.anticiposDeLaDeuda = new Set((ants ?? []).map((a) => a.obligation_id));
        this.deudaCompleta = page.rows;
        this.armadoUniverso.set(page.total > page.rows.length
          ? `Ojo: se propuso sobre ${page.rows.length.toLocaleString('es-MX')} de ${page.total.toLocaleString('es-MX')} facturas.` : null);
      }
      if (this.selectedDate() !== fecha) return; // se cambió de día mientras se leía
      // [PGP.113] ⛔ La propuesta sigue SIN las de antes del corte, aunque se hayan soltado: ésas se
      // agregan a mano, una por una, viendo su renglón. Soltarlas no es pedir que se paguen solas.
      // `[PGP.129]` ⛔ Ni los anticipos pedidos: la propuesta agrupa por proveedor y sucursal, y los sumaba al pago
      // de facturas (las ataba a la CLABE de la cotización, `[PGP.128]`) diciendo «1 factura». Entran como pago propio.
      const ant = this.anticiposDeLaDeuda;
      // `[PGP.257]` ⛔ Ni la copia de Oficinas de una factura liberada a mano: se paga por la de la sucursal.
      const copias = this.copiasBloqueadas();
      const programables = this.deudaCompleta.filter((o) => !anteriorAlCorte(o) && !copias.has((o.entity_ref ?? '').trim()) && !(o.obligation_source === 'supplier_payable' && ant.has(o.obligation_id)));
      /**
       * `[PGP.42]` Sin tope no se puede decir qué CABE, así que no se dibuja un «cabe» que
       * nadie midió (ADR-056). Se propone igual —que es lo que faltaba— y se declara.
       *
       * ⛔ Y no se auto-marca nada: marcar por omisión contra un presupuesto que Presupuestos
       * todavía no fijó sería elegir cuánto gastar en su lugar. La propuesta se ve; tildarla
       * es de quien paga.
       */
      const conTope = !!day.summary.capacity_defined;
      const room = conTope ? Number(day.summary.remaining_amount ?? 0) : Number.POSITIVE_INFINITY;
      const groups = sugerirArmado(programables, fecha, room);
      this.armado.set(groups);
      this.armadoSinTope.set(!conTope);
      this.armadoOn.set(conTope ? new Set(groups.filter((g) => g.fits).map((g) => g.key)) : new Set());
    } catch (e) {
      this.armado.set(null);
      this.armadoError.set(this.errMsg(e, 'No se pudo leer la deuda para proponer el día.'));
    } finally {
      this.armadoCargando.set(false);
    }
  }
  vence(o: Obligation): string | null { return vencimiento(o); }
  toggleArmado(key: string): void {
    const next = new Set(this.armadoOn());
    if (next.has(key)) next.delete(key); else next.add(key);
    this.armadoOn.set(next);
  }
  async applyArmado(): Promise<void> {
    const day = this.selectedDay();
    const chosen = this.armadoChosen();
    if (!day || !chosen.length) return;
    this.saving.set(true);
    let ok = 0;
    const fails: string[] = [];
    const creados: string[] = [];
    // Uno por uno y releyendo la semana entre grupos: si el día ya tenía un pago de ese proveedor y
    // sucursal, `assign` lo encuentra y SUMA; el siguiente grupo ve el estado nuevo.
    for (const g of chosen) {
      try {
        const r = await this.assign(day.date, g.items.map((o) => ({ o, amount: Number(o.available_amount) })));
        if (r.nuevo) creados.push(r.nuevo);
        ok++;
      } catch (e) { fails.push(`${g.beneficiary} · ${this.branchLabel(g.branch)}: ${this.errMsg(e, 'error')}`); }
      await this.refreshWeek();
    }
    if (ok) await this.ordenarNuevos(day.date, creados);
    this.saving.set(false);
    this.armado.set(null);
    this.invalidarDeuda();
    this.reload();
    if (ok) this.toast.add({ severity: 'success', summary: 'Propuesta guardada', detail: `${this.pagos(ok)} en el ${this.dayLong(day.date)}, ya en orden de pago.` });
    if (fails.length) this.toast.add({ severity: 'error', summary: `${fails.length} no se guardaron`, detail: fails.join(' · '), life: 10000 });
  }
  /** Relee la semana y espera la respuesta (para encadenar asignaciones con el estado real). */
  private async refreshWeek(): Promise<void> {
    try { this.week.set(await firstValueFrom(this.http.get<PaymentCalendarWeek>(`${this.base}/weeks/${this.selectedDate()}`))); } catch { /* la recarga normal lo declara */ }
  }

  // ── Preparar ───────────────────────────────────────────────────────────
  bulkMethod: string | null = null;
  bulkOriginId: string | null = null;
  /**
   * `[PGP.11]` **La acción del veredicto.** Cada rama reusa el camino que ya existía —no hay un
   * segundo modo de ordenar ni de preparar—; lo que agrega es que la acción esté donde se lee el
   * bloqueo, y no al final de cada fila de la tabla.
   */
  runVerdict(kind: VerdictActionKind): void {
    switch (kind) {
      case 'armar': void this.applyArmado(); break;
      case 'proponer': this.invalidarDeuda(); void this.proponer(); break;
      case 'ordenar': this.suggestOrder(); break;
      case 'autorizar': this.releaseLot(); break;
      case 'pagar': this.abrirPagar(null); break;
      case 'cerrar': this.closeLot(); break;
      case 'rebote': { const f = this.allocations().find((a) => a.status === 'failed'); if (f) this.openReprogram(f); break; }
      case 'mover': this.openMoverTodos(); break;
      case 'etapa': { const e = this.verdict().action?.etapa; if (e) { this.modo.set('etapa'); this.elegirEtapa(e); } break; }
      case 'saldadas': this.saldadasVisible.set(true); break;
      case 'exceso': { const p = this.propuestaExceso(); if (p) this.abrirMover(p.pagos, { destinos: p.destinos ?? undefined, motivo: 'presupuesto_recortado' }); break; }
    }
  }

  /**
   * `[PGP.13]` **Ordenar con TECLADO, no sólo arrastrando.** Era un campo numérico suelto: quien
   * no usa mouse no podía ordenar, y el orden decide el turno en que Caja General dispersa.
   * Mueve el pago una posición y reescribe los turnos de los dos que se cruzan.
   */
  /**
   * `[PGP.76]` **Reordenar sin pasos.** Antes eran flechas ↑↓ escondidas que movían de a un lugar,
   * y cada clic eran tres escrituras y una recarga de la semana: llevar el pago 20 al turno 1 eran
   * 19 clics y ~19 recargas (234 `POST …/orden` en 30 días, 71 con error, medido el 2026-11-05).
   * Ahora se ARRASTRA la fila por su asa, o con el foco en el asa: ↑ ↓ de a uno, Inicio y Fin al
   * principio o al final. La lista cambia al instante y se guarda completa en una sola escritura
   * (`POST days/:date/orden`), 0.6 s después del último movimiento: diez flechazos son un guardado.
   */
  readonly ordenAviso = signal('');
  private ordenTimer: ReturnType<typeof setTimeout> | null = null;
  private ordenCola: Promise<unknown> = Promise.resolve();

  turno(a: PaymentCalendarAllocation): number { return this.pendientesEnOrden().indexOf(a.id) + 1; }

  /** PrimeNG ya reacomodó el arreglo que pinta: de ahí sale el orden nuevo. */
  alSoltar(e: { dropIndex?: number }): void {
    const lista = this.allocations();
    const movido = e.dropIndex != null ? lista[e.dropIndex]?.id ?? null : null;
    this.fijarOrden(lista.filter((a) => a.status === 'pending').map((a) => a.id), movido, false);
  }

  teclaOrden(ev: KeyboardEvent, a: PaymentCalendarAllocation): void {
    const ids = this.pendientesEnOrden();
    const i = ids.indexOf(a.id);
    const j = ev.key === 'ArrowUp' ? i - 1 : ev.key === 'ArrowDown' ? i + 1 : ev.key === 'Home' ? 0 : ev.key === 'End' ? ids.length - 1 : null;
    if (i < 0 || j == null) return;
    ev.preventDefault();
    if (j < 0 || j >= ids.length || j === i) return;
    this.fijarOrden(moverEnOrden(ids, i, j), a.id, true);
  }

  private fijarOrden(ids: string[], movido: string | null, enfocar: boolean): void {
    const date = this.selectedDate();
    this.ordenLocal.set({ date, ids });
    const a = movido ? this.allocations().find((x) => x.id === movido) : null;
    if (a) this.ordenAviso.set(`${this.allocationTitle(a)}: turno ${ids.indexOf(a.id) + 1} de ${ids.length}`);
    // La fila se vuelve a pintar en su lugar nuevo: el foco la sigue para la siguiente flecha.
    if (enfocar && movido) setTimeout(() => (document.querySelector(`[data-ord="${movido}"]`) as HTMLElement | null)?.focus());
    if (this.ordenTimer) clearTimeout(this.ordenTimer);
    this.ordenTimer = setTimeout(() => this.guardarOrden(date), 600);
  }

  private guardarOrden(date: string): void {
    this.ordenTimer = null;
    const o = this.ordenLocal();
    if (!o || o.date !== date) return;
    const ids = [...o.ids];
    this.ordenCola = this.ordenCola.then(async () => {
      try {
        await firstValueFrom(this.http.post(`${this.base}/days/${date}/orden`, { ids }));
        const pos = new Map(ids.map((id, i) => [id, i + 1]));
        const llave = (x: PaymentCalendarAllocation, k: number) => pos.get(x.id) ?? ids.length + 1 + k;
        this.week.update((w) => w && ({ ...w, days: w.days.map((d) => d.date !== date ? d : {
          ...d,
          allocations: d.allocations.map((x, k) => ({ x, k })).sort((p, q) => llave(p.x, p.k) - llave(q.x, q.k))
            .map(({ x }) => (pos.has(x.id) ? { ...x, priority_rank: pos.get(x.id) ?? x.priority_rank } : x)),
        }) }));
        // Si mientras tanto se movió otra vez, ese orden más nuevo se queda y se guarda en su turno.
        if (this.ordenLocal() === o) this.ordenLocal.set(null);
      } catch (e) {
        this.ordenLocal.set(null);
        this.toast.add({ severity: 'error', summary: 'No se guardó el orden', detail: this.errMsg(e, 'No se pudo guardar el orden.'), life: 8000 });
        this.loadWeek();
      }
    });
  }

  /** El proveedor del catálogo detrás de un pago (sólo facturas de mercancía lo traen). */
  private proveedorDe(a: PaymentCalendarAllocation): string | null {
    return a.classification === 'proveedor_mercancia' ? a.items.find((i) => i.supplier_id)?.supplier_id ?? null : null;
  }

  /**
   * `[PGP.30]` El hábito de pago de este acreedor, si se conoce.
   *
   * ⛔ Devuelve `null` en silencio cuando la carga falló: lo que NO se hace es tratar «no pudimos
   * leer el hábito» como «no tiene hábito». La diferencia la cuenta `habitosError`, y la pantalla
   * la dice en vez de precargar nada.
   */
  habitoDe(a: PaymentCalendarAllocation): SupplierPaymentHabit | null {
    const id = this.proveedorDe(a);
    return id ? this.habitos().get(id) ?? null : null;
  }

  /**
   * `[PGP.75]` **Lo que el historial propone para cada pago sin preparar**: el método de su hábito
   * (`metodo_estado = estable`, PGP.30) y la CLABE de sus propios comprobantes (sólo si es UNA, con
   * dígito de control válido). La cuenta de ORIGEN no: es la decisión del día de Tesorería y se elige
   * una vez en la barra. Medido el 2026-11-04 sobre 76 pagos pendientes: método en 55, CLABE en 48.
   */
  readonly sugerencias = computed<ReadonlyMap<string, { metodo: string | null; destino: string | null; texto: string; porque: string }>>(() => {
    const out = new Map<string, { metodo: string | null; destino: string | null; texto: string; porque: string }>();
    const habitos = this.habitos();
    for (const a of this.allocations()) {
      if (a.status !== 'pending' || isPrepared(a)) continue;
      const sid = this.proveedorDe(a);
      const h = sid ? habitos.get(sid) : undefined;
      if (!h) continue;
      const metodo = h.metodo_estado === 'estable' ? h.metodo_sugerido : null;
      const usaDestino = (metodo ?? 'transferencia') === 'transferencia' || metodo === 'cargo_automatico';
      const destino = usaDestino && h.clabe_estado === 'unica' && h.clabe_sugerida
        ? `${(h.clabe_banco ?? '').trim() ? (h.clabe_banco ?? '').trim() + ' · ' : ''}CLABE ${h.clabe_sugerida}` : null;
      if (!metodo && !destino) continue;
      const partes = [metodo ? this.methodLabel(metodo) : null, destino && h.clabe_sugerida ? `→ ${(h.clabe_banco ?? '').trim() || 'CLABE'} ··${h.clabe_sugerida.slice(-4)}` : null].filter(Boolean);
      const porque = [
        metodo ? `Método: así se le pagó ${h.metodo_veces} de ${h.metodo_de} veces` : null,
        destino ? `CLABE: la de sus ${h.clabe_comprobantes} comprobantes de pago${h.clabe_ultima_vez ? `, el último del ${h.clabe_ultima_vez}` : ''}` : null,
        h.clabe_estado === 'varias' ? `Sus comprobantes traen ${h.clabes_distintas} CLABEs distintas: elígela en «Preparar»` : null,
      ].filter(Boolean).join('. ');
      out.set(a.id, { metodo, destino, texto: `Sugerido: ${partes.join(' ')}`, porque });
    }
    return out;
  });
  /** `[PGP.75]` En una línea, cuánto trae el historial y qué queda por decidir. */
  readonly resumenSugerencias = computed(() => {
    // `[PGP.114]` Las sugerencias de los MISMOS pagos que se cuentan: decía «el método de 72 de 61 … los
    // otros -11» porque las sugerencias incluían los de días pasados (visto en la pantalla viva).
    const aplicables = this.porPrepararAplicables();
    const pend = aplicables.length;
    const todas = this.sugerencias();
    const s = aplicables.map((a) => todas.get(a.id)).filter((x): x is NonNullable<typeof x> => !!x);
    const conMetodo = s.filter((x) => x.metodo).length;
    const conClabe = s.filter((x) => x.destino).length;
    if (!pend) return '';
    if (!conMetodo) return 'Ningún proveedor trae método en su historial: elige el método.';
    const sin = pend - conMetodo;
    return `El historial trae el método de ${conMetodo} de ${pend} y la CLABE de ${conClabe}.` + (sin ? ` Los otros ${sin} se quedan sin preparar: elige un método para ellos o usa «Preparar».` : '');
  });
  /** `[PGP.75]` Con método elegido, como antes; sin él, basta que el historial cubra a alguno. Siempre con origen (salvo efectivo). */
  puedeAplicar(): boolean {
    const m = this.bulkMethod;
    if (m === 'efectivo') return true;
    if (!this.bulkOriginId) return false;
    // `[PGP.114]` El historial de los que SÍ se aplican (sin los de días pasados ni los autorizados).
    const sg = this.sugerencias();
    return !!m || this.porPrepararAplicables().some((a) => !!sg.get(a.id)?.metodo);
  }

  /** El hábito del pago que tiene abierto el diálogo — para explicar por qué NO se precargó nada. */
  prepHabito(): SupplierPaymentHabit | null {
    return this.prepAllocation ? this.habitoDe(this.prepAllocation) : null;
  }
  /** La cuenta favorita del catálogo del proveedor; `'error'` si no se pudo leer (no es lo mismo que «no tiene»). */
  private async favoritaDe(supplierId: string): Promise<string | null | 'error'> {
    try {
      const rows = await firstValueFrom(this.http.get<PaymentAccount[]>(`${this.accountsBase}/by-supplier/${supplierId}`));
      return rows.find((r) => r.es_favorita)?.id ?? null;
    } catch {
      return 'error';
    }
  }
  /**
   * `[PGP.13]` Método y cuenta de origen a TODOS los pendientes de una sola vez.
   *
   * `[PGP.15]` **Y el destino lo pone el sistema**: la cuenta favorita del catálogo de cada
   * proveedor, que pasa por aprobación de Gerencia y que el diálogo de un pago ya proponía sola.
   * Antes, para 7 transferencias había que abrir 7 diálogos sólo para aceptar una cuenta que el
   * sistema ya conocía. Lo que no tiene favorita se dice por nombre, no se adivina: aplicar un
   * destino en lote sin catálogo es justo como se paga a la cuenta equivocada.
   */
  /*
   * ⛔ `[PGP.49]` Sólo a los que NO están preparados. Tomaba todos los pendientes, así que «Aplicar a
   * los 31» pisaba también los 5 que alguien ya había preparado uno por uno (un cheque se volvía
   * transferencia). Lo ya preparado se cambia en su fila, con «Cambiar».
   */
  async aplicarATodos(): Promise<void> {
    if (!this.puedeAplicar() || this.saving()) return;
    const elegido = this.bulkMethod;
    const sugerencias = this.sugerencias();
    // `[PGP.75]` Sin método elegido, cada pago lleva el de su historial; el que no tiene historial se queda.
    // `[PGP.114]` Los mismos que cuenta la barra: sin los de días pasados ni los autorizados.
    const todas = this.porPrepararAplicables();
    const filas = elegido ? todas : todas.filter((a) => sugerencias.get(a.id)?.metodo);
    const sinHistorial = todas.length - filas.length;
    if (!filas.length) return;
    this.saving.set(true);
    const favs = new Map<string, string | null | 'error'>();
    let ok = 0, conFavorita = 0, conHistorial = 0;
    const sinDestino: string[] = [], sinCatalogo: string[] = [], fallas: string[] = [];
    for (const a of filas) {
      const sg = sugerencias.get(a.id);
      const m = elegido ?? sg!.metodo!;
      const usaDestino = m === 'transferencia' || m === 'cargo_automatico';
      const cambio: Record<string, unknown> = { payment_method: m, bank_account_id: m === 'efectivo' ? null : this.bulkOriginId };
      const tieneDestino = !!a.supplier_payment_account_id || !!(a.destination_account_text ?? '').trim();
      let puso = false, catalogoCaido = false, pusoHistorial = false;
      if (usaDestino && !tieneDestino) {
        const sid = this.proveedorDe(a);
        if (sid) {
          if (!favs.has(sid)) favs.set(sid, await this.favoritaDe(sid));
          const fav = favs.get(sid);
          if (fav === 'error') catalogoCaido = true;
          else if (fav) { cambio['supplier_payment_account_id'] = fav; puso = true; }
        }
        // `[PGP.75]` Sin favorita aprobada, la CLABE de sus comprobantes. Al guardarse queda pedida de
        // alta en el catálogo (PGP.46), para que la apruebe Compras/Dirección.
        if (!puso && sg?.destino) { cambio['destination_account_text'] = sg.destino; pusoHistorial = true; }
      }
      try {
        await firstValueFrom(this.http.post(`${this.base}/allocations/${a.id}/preparar`, this.cuerpoPreparar(a, cambio)));
        ok++;
        if (puso) conFavorita++;
        if (pusoHistorial) conHistorial++;
        if (usaDestino && !tieneDestino && !puso && !pusoHistorial) (catalogoCaido ? sinCatalogo : sinDestino).push(this.allocationTitle(a));
      } catch (e) {
        fallas.push(`${this.allocationTitle(a)}: ${this.errMsg(e, 'error')}`);
      }
    }
    this.saving.set(false);
    this.recordarPreparacion();
    this.recargarPagos();
    const detalle = [conFavorita ? `${conFavorita} con la cuenta favorita de su proveedor` : null,
      conHistorial ? `${conHistorial} con la CLABE de sus comprobantes (queda pedida de alta)` : null,
      sinHistorial ? `${sinHistorial} sin historial se quedaron sin preparar` : null].filter(Boolean).join(' · ');
    if (ok) this.toast.add({ severity: 'success', summary: `${ok} de ${this.pagos(filas.length)} preparados`, detail: detalle || undefined });
    if (sinDestino.length) this.toast.add({ severity: 'warn', summary: `${sinDestino.length} sin cuenta destino`, detail: `${sinDestino.join(', ')}: su proveedor no tiene cuenta favorita en el catálogo ni CLABE en sus comprobantes. Captúrala con «Preparar».`, life: 10000 });
    if (sinCatalogo.length) this.toast.add({ severity: 'warn', summary: 'No se pudo leer el catálogo de cuentas', detail: `${sinCatalogo.join(', ')}: elige su destino con «Preparar».`, life: 10000 });
    if (fallas.length) this.toast.add({ severity: 'error', summary: `${fallas.length} no se prepararon`, detail: fallas.join(' · '), life: 10000 });
  }
  /** `[PGP.15]` Recuerda el último método y origen elegidos (por navegador; si no hay almacenamiento, sólo no se recuerda). */
  private recordarPreparacion(): void {
    try { localStorage.setItem(PREF_PREPARAR, JSON.stringify({ m: this.bulkMethod, o: this.bulkOriginId })); } catch { /* sin almacenamiento */ }
  }
  private recuperarPreparacion(): void {
    try {
      const v = JSON.parse(localStorage.getItem(PREF_PREPARAR) || 'null') as { m?: string | null; o?: string | null } | null;
      // `[PGP.75]` Sólo el ORIGEN se recuerda: un método recordado le ganaría al historial de cada
      // proveedor sin que nadie lo eligiera hoy.
      if (v && !this.bulkOriginId) { this.bulkOriginId = v.o ?? null; }
    } catch { /* sin almacenamiento o valor viejo: se elige de nuevo */ }
  }
  /**
   * El cuerpo que espera `/preparar`, con la MISMA regla que `confirmPrepare()`: el destino sólo
   * viaja en transferencia o cargo automático. Si no, la cuenta favorita del proveedor —que se
   * propone sola— acabaría impresa como destino de un pago en efectivo.
   */
  private cuerpoPreparar(a: PaymentCalendarAllocation, cambio: Partial<Record<string, unknown>>): Record<string, unknown> {
    const base = {
      payment_method: a.payment_method, bank_account_id: a.bank_account_id,
      destination_account_text: a.destination_account_text,
      supplier_payment_account_id: a.supplier_payment_account_id,
      reference_text: a.reference_text, cash_register_text: a.cash_register_text,
      ...cambio,
    } as Record<string, unknown>;
    const m = base['payment_method'];
    const usaOrigen = m !== 'efectivo';
    const usaDestino = m === 'transferencia' || m === 'cargo_automatico';
    return {
      payment_method: m,
      bank_account_id: usaOrigen ? base['bank_account_id'] || undefined : undefined,
      destination_account_text: usaDestino && !base['supplier_payment_account_id'] ? base['destination_account_text'] || undefined : undefined,
      supplier_payment_account_id: usaDestino ? base['supplier_payment_account_id'] || undefined : undefined,
      reference_text: m === 'cheque' ? base['reference_text'] || undefined : undefined,
      cash_register_text: m === 'efectivo' ? base['cash_register_text'] || undefined : undefined,
    };
  }
  private errMsg(e: unknown, fallback: string): string {
    const m = (e as { error?: { message?: string | string[] } })?.error?.message;
    return (Array.isArray(m) ? m.join(' ') : m) || (e instanceof Error && !('error' in e) ? e.message : '') || fallback;
  }

  // ── Agregar ─────────────────────────────────────────────────────────────
  /**
   * `[PGP.15]` **Un clic agrega la factura completa al día abierto.** Era un diálogo que repetía
   * el día (el que ya estaba abierto) y el importe (el disponible completo). Lo raro —otro importe,
   * otro día— va en el segundo botón de la fila (`quickAddDialog`).
   */
  quickAdd(o: Obligation): Promise<void> { return this.agregarFacturas([o]); }
  /** `[PGP.15]` Las N facturas de un proveedor y sucursal, en un clic (un solo pago). */
  agregarGrupo(g: ObligationGroup<Obligation>): Promise<void> { return this.agregarFacturas(g.items); }
  /** Cuánto se pasaría de lo libre del día abierto con este importe; null si cabe o si el día no tiene tope. */
  excedeTope(importe: number): number | null {
    const s = this.selectedDay()?.summary;
    if (!s?.capacity_defined) return null;
    const exceso = this.numero(importe) - this.numero(s.remaining_amount);
    return exceso > 0.005 ? exceso : null;
  }
  grupoAgregado(g: ObligationGroup<Obligation>): boolean { const s = this.agregando(); return g.items.every((o) => s.has(o.obligation_id)); }

  /** Lo que se está agregando o ya se agregó y la lista todavía no refresca: no se agrega dos veces. */
  readonly agregando = signal<ReadonlySet<string>>(new Set());
  /** La confirmación EN EL LUGAR donde se agregó (antes: un aviso arriba a la derecha que se llevaba el foco). */
  readonly avisoAlta = signal<string | null>(null);
  /**
   * `[PGP.15]` **El carril que más se usa**: agregar facturas completas al día abierto. Lo que
   * cambió, medido en la pantalla viva: la factura se marca ✓ en el momento (el «+» quedaba activo
   * mientras recargaba y se podía agregar dos veces); la lista NO se vacía (se refresca en silencio);
   * la confirmación aparece junto al buscador; y el foco regresa al buscador con su texto
   * seleccionado, listo para el siguiente proveedor (antes se iba al botón de cerrar del aviso).
   */
  private async agregarFacturas(items: Obligation[]): Promise<void> {
    if (!items.length || this.saving()) return;
    const fecha = this.selectedDate();
    const ids = items.map((o) => o.obligation_id);
    this.saving.set(true);
    this.avisoAlta.set(null);
    this.agregando.set(new Set([...this.agregando(), ...ids]));
    try {
      const r = await this.assign(fecha, items.map((o) => ({ o, amount: Number(o.available_amount) })));
      await this.ordenarNuevos(fecha, r.nuevo ? [r.nuevo] : []);
      this.avisoAlta.set(`${this.dayLong(fecha)}: ${r.how}.`);
    } catch (e) {
      const sin = new Set(this.agregando());
      ids.forEach((id) => sin.delete(id));
      this.agregando.set(sin);
      this.toast.add({ severity: 'error', summary: 'No se agregó', detail: this.errMsg(e, 'No se pudo asignar.') });
    } finally {
      this.saving.set(false);
      this.invalidarDeuda();
      this.recargarPagos();
      this.loadObligations({ silencioso: true });
      this.enfocarBuscador();
    }
  }
  quickAddDialog(o: Obligation): void {
    this.quickAddTarget.set(o);
    this.quickAddAmount = Number(o.available_amount);
    this.quickAddVisible = true;
    this.elegirDiaDestino(this.selectedDate() < this.todayIso ? this.todayIso : this.selectedDate());
  }
  /**
   * `[PGP.15]` **El día destino puede ser cualquiera**, y su tope se lee de `days/:date/summary` (sólo
   * lectura): lo que cabe se dice ANTES de agregar, no después en el veredicto de otro día.
   */
  readonly destino = signal<PaymentCalendarDaySummary | null>(null);
  readonly destinoCargando = signal(false);
  readonly destinoError = signal<string | null>(null);
  private destinoSeq = 0;
  elegirDiaDestino(fecha: string): void {
    this.targetDate = fecha;
    this.destino.set(null);
    this.destinoError.set(null);
    if (!fecha) return;
    const seq = ++this.destinoSeq;
    this.destinoCargando.set(true);
    this.http.get<PaymentCalendarDaySummary>(`${this.base}/days/${fecha}/summary`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (s) => { if (seq !== this.destinoSeq) return; this.destino.set(s); this.destinoCargando.set(false); },
      error: (e) => { if (seq !== this.destinoSeq) return; this.destinoCargando.set(false); this.destinoError.set(this.errMsg(e, 'error del servidor')); },
    });
  }
  /** Un día autorizado, en dispersión o cerrado ya no recibe pagos. */
  diaCerrado(estado: string | null | undefined): boolean { return ['released', 'executing', 'closed'].includes(estado ?? ''); }
  /** Los `numeric` de Postgres viajan como texto: se convierten antes de comparar o restar. */
  /** `[PGP.48]` Y lo tecleado puede traer separador de miles o signo de pesos («1,250.00», «$1250»): se normaliza la forma. */
  numero(v: number | string | null | undefined): number { return Number(typeof v === 'string' ? v.replace(/[\s,$]/g, '') : v) || 0; }
  importeQuick(): number { return this.numero(this.quickAddAmount); }
  /** Lo que quedaría libre del tope del día destino con este importe (negativo = se excede). */
  quedaDestino(): number { return this.numero(this.destino()?.remaining_amount) - this.importeQuick(); }
  /** Prevenir antes que reportar (ESTANDAR §4.5): sin día, sin importe válido o con el día ya autorizado, no se agrega. */
  quickAddValido(): boolean {
    const o = this.quickAddTarget();
    const imp = this.importeQuick();
    return !!o && !!this.targetDate && this.targetDate >= this.todayIso && imp > 0
      && imp <= this.numero(o.available_amount) + 0.005 && !this.destinoCargando() && !this.diaCerrado(this.destino()?.lot_status) && !this.saving();
  }
  async confirmQuickAdd(): Promise<void> {
    const o = this.quickAddTarget();
    if (!o || !this.quickAddValido()) return;
    const fecha = this.targetDate;
    this.saving.set(true);
    try {
      const r = await this.assign(fecha, [{ o, amount: this.importeQuick() }]);
      await this.ordenarNuevos(fecha, r.nuevo ? [r.nuevo] : []);
      this.quickAddVisible = false;
      this.toast.add({ severity: 'success', summary: 'Agregada', detail: `${this.dayLong(fecha)}: ${r.how}.` });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se agregó', detail: this.errMsg(e, 'No se pudo asignar.') });
    } finally { this.saving.set(false); this.invalidarDeuda(); this.reload(); }
  }

  /** `[PGP.128]` El pago lleva un anticipo pedido en la Suite: se transfiere sólo a una cuenta aprobada (el servidor lo exige igual). */
  esPagoDeAnticipo(a: PaymentCalendarAllocation): boolean { return (a.items ?? []).some((it) => it.es_anticipo === true); }
  /** `[PGP.157]` La base del anticipo (la de su OC): de su Caja General sale el efectivo. */
  sucursalDelAnticipo(a: PaymentCalendarAllocation): string | null { return (a.items ?? []).find((it) => it.es_anticipo === true)?.branch_code ?? null; }
  nombreBase(c: string | null | undefined): string { return c ? nombreDeBase(c) : 'su sucursal'; }

  // ── [PGP.234.2] Lo capturado en partes sobrevive a un refresco ─────────────
  /** Lo recuperado al abrir: de cuándo es y, si el importe del pago cambió, cuánto era. */
  readonly prepRecuperado = signal<{ cuando: string; antes: number | null } | null>(null);
  /** Si el avance quedó escrito en el navegador, no se pudo, o todavía no hay nada que guardar. */
  readonly prepAvance = signal<'guardado' | 'no' | null>(null);
  /** Lo que se quitó con «Empezar de cero», para deshacerlo. */
  readonly prepVaciado = signal<PagoAMedias<ParteDePago> | null>(null);
  /** Las partes como nacieron: mientras sean iguales la persona no ha capturado nada y no se guarda. */
  private prepPartesDeArranque = '';
  private prepUltimoGuardado = '';
  private claveDelAvance(a: PaymentCalendarAllocation): string | null {
    const yo = this.auth.user()?.sub;
    return yo ? claveAMedias(String(yo), a.id) : null;
  }
  /** Cada cambio del diálogo pasa por aquí (teclear, elegir en una lista, agregar o quitar): un solo lugar que guarda. */
  ngDoCheck(): void {
    const a = this.prepAllocation;
    if (!this.prepareVisible || !a || !this.prepPartes.length || JSON.stringify(this.prepPartes) === this.prepPartesDeArranque) return;
    const b = { v: VERSION_A_MEDIAS, importe: this.numero(a.amount_assigned), metodo: this.prepMethod, varias: this.prepVarias,
      origen: this.prepOriginId, cuenta: this.prepAccountId, destino: this.prepDestination, caja: this.prepCash, partes: this.prepPartes };
    const huella = JSON.stringify(b);
    if (huella === this.prepUltimoGuardado) return;
    this.prepUltimoGuardado = huella;
    const clave = this.claveDelAvance(a);
    this.prepAvance.set(clave && guardarAMedias(clave, { ...b, guardado: Date.now() }) ? 'guardado' : 'no');
    this.prepVaciado.set(null);
  }
  private ponerAvance(b: PagoAMedias<ParteDePago>): void {
    this.prepMethod = b.metodo; this.prepVarias = b.varias; this.prepOriginId = b.origen; this.prepAccountId = b.cuenta;
    this.prepDestination = b.destino; this.prepDestHistorial = null; this.prepCash = b.caja;
    this.prepPartes = b.partes.map((p) => ({ ...p }));
    this.prepPartesDeArranque = '';
  }
  private recuperarAvance(a: PaymentCalendarAllocation): void {
    this.prepRecuperado.set(null); this.prepAvance.set(null); this.prepVaciado.set(null);
    this.prepPartesDeArranque = ''; this.prepUltimoGuardado = '';
    const yo = this.auth.user()?.sub, clave = this.claveDelAvance(a);
    if (!yo || !clave || !this.puedePartirse(a)) return;
    limpiarVencidos(String(yo));
    const b = leerAMedias<ParteDePago>(clave);
    if (!b) return;
    const cambio = Math.round(b.importe * 100) !== Math.round(this.numero(a.amount_assigned) * 100);
    // Ya se partió (la respuesta se perdió o lo hizo otra persona): este pago es sólo una de las partes y lo guardado no le toca.
    if (cambio && a.transferencia) { borrarAMedias(clave); return; }
    this.ponerAvance(b);
    const cuando = new Date(b.guardado).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    this.prepRecuperado.set({ cuando, antes: cambio ? b.importe : null });
  }
  private puedePartirse(a: PaymentCalendarAllocation): boolean { return a.status === 'pending' && !this.esPagoDeAnticipo(a); }
  private olvidarAvance(a: PaymentCalendarAllocation): void {
    const clave = this.claveDelAvance(a);
    if (clave) borrarAMedias(clave);
  }
  /** «Empezar de cero»: el diálogo vuelve a como abre sin borrador; se puede deshacer mientras no se capture otra cosa. */
  vaciarAvance(): void {
    const a = this.prepAllocation, clave = a ? this.claveDelAvance(a) : null;
    if (!a || !clave) return;
    const b = leerAMedias<ParteDePago>(clave);
    borrarAMedias(clave);
    this.openPrepare(a);
    this.prepVaciado.set(b);
  }
  deshacerVaciado(): void {
    const b = this.prepVaciado();
    if (b) { this.ponerAvance(b); this.prepVaciado.set(null); }
  }

  // ── Preparar UN pago (origen + destino: lo que pide el layout) ─────────────
  openPrepare(a: PaymentCalendarAllocation): void {
    this.prepAllocation = a; this.prepMethod = a.payment_method; this.prepDestination = a.supplier_payment_account_id ? '' : (a.destination_account_text || '');
    this.prepReference = a.reference_text || ''; this.prepCash = a.cash_register_text || ''; this.prepAccountId = a.supplier_payment_account_id;
    this.prepNombre = a.payee_name_text || this.nombreDelChequePorOmision(a);
    // [PGP.30] Sin método todavía, manda el HÁBITO de este acreedor — gana al de «Para los N
    // pagos», que es genérico. Medido: J&F ENTERPRISE se paga con cheque 16 de 16 veces, así que
    // arrastrar el «transferencia» del lote le habría errado justo a él.
    this.habitoUsado.set(null);
    const h = this.habitoDe(a);
    if (!this.prepMethod && h?.metodo_sugerido) { this.prepMethod = h.metodo_sugerido; this.habitoUsado.set(h); }
    // [PGP.15] Y si ni el hábito sabe, el del lote (el último que se eligió a mano).
    if (!this.prepMethod && this.bulkMethod) this.prepMethod = this.bulkMethod;
    this.prepOriginId = a.bank_account_id ?? (this.prepMethod !== 'efectivo' ? this.bulkOriginId : null);
    if (!this.prepOriginId && this.prepMethod !== 'efectivo' && h?.cuenta_origen_id) {
      this.prepOriginId = h.cuenta_origen_id; this.habitoUsado.set(h);
    }
    this.prepAccounts.set([]);
    this.prepAccountsError.set(null);
    this.prepPedida.set(null);
    this.prepVarias = false; this.prepPartes = []; this.prepPartesError.set(null); this.prepPartidoPorTope.set(null);
    // `[PGP.190.1]` Si las cuentas de origen no llegaron al entrar, se piden otra vez al abrir el diálogo.
    if (!this.originOpts().length && !this.originLoading()) this.cargarOrigenes();
    this.prepSupplierId = this.proveedorDe(a);
    // `[PGP.75]` La CLABE de sus comprobantes, si no hay nada puesto. Es lo ÚLTIMO en precedencia: la
    // cuenta aprobada del catálogo y la captura pendiente la reemplazan si llegan y nadie la tocó.
    const histDest = this.sugerencias().get(a.id)?.destino ?? null;
    this.prepDestHistorial = !this.prepDestination.trim() && !a.supplier_payment_account_id ? histDest : null;
    if (this.prepDestHistorial) this.prepDestination = this.prepDestHistorial;
    const intacto = () => !!this.prepDestHistorial && this.prepDestination === this.prepDestHistorial;
    if (this.prepSupplierId) {
      this.http.get<PaymentAccount[]>(`${this.accountsBase}/by-supplier/${this.prepSupplierId}`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (rows) => {
          // [PGP.90] La referencia fija se ve AL ELEGIR la cuenta: quien prepara sabe que va incluida.
          // [PGP.155] Sin CLABE se dice su número de cuenta: antes salía sólo «BBVA (alias)», sin a qué cuenta.
          this.prepAccounts.set(rows.map((r) => ({
            id: r.id, bank_name: r.bank_name ?? null, clabe: r.clabe ?? null, account_number: r.account_number ?? null,
            label: `${r.bank_name}${r.clabe ? ' · ' + r.clabe : r.account_number ? ' · Cta ' + r.account_number : ''}${r.payment_reference ? ' · Ref ' + r.payment_reference : ''}${r.alias ? ' (' + r.alias + ')' : ''}${r.es_favorita ? ' ★' : ''}`,
          })));
          // La favorita se propone sola; el usuario puede cambiarla. [PGP.75] Gana sobre la CLABE del historial.
          const fav = rows.find((r) => r.es_favorita)?.id ?? null;
          if (!this.prepAccountId && fav && (!this.prepDestination || intacto())) { this.prepAccountId = fav; if (intacto()) { this.prepDestination = ''; this.prepDestHistorial = null; } }
          this.ajustarOrigenAlDestino();
        },
        error: (e) => { this.prepAccounts.set([]); this.prepAccountsError.set(e?.status === 403 ? 'sin permiso de Compras' : 'error del servidor'); },
      });
      /**
       * `[PGP.46]` Y la CLABE que alguien ya capturó para este proveedor y está esperando
       * aprobación. Va en paralelo al catálogo porque responde otra pregunta: el catálogo dice
       * «qué cuentas están aprobadas», esto dice «qué se capturó y todavía no».
       *
       * ⛔ Si falla, se calla y el diálogo queda como estaba (hay que teclearla). NO se muestra
       * un error: no poder proponer un atajo no es un problema del pago.
       */
      this.http.get<SolicitudCuenta[]>(`${this.accountsBase}/solicitudes`, {
        params: { supplier_id: this.prepSupplierId },
      }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (rows) => {
          const r = rows.find((x) => !!x.proposed_clabe);
          if (!r?.proposed_clabe) return;
          this.prepPedida.set({
            clabe: r.proposed_clabe, banco: r.proposed_bank_name ?? null,
            quien: r.requested_by ?? null, cuando: r.requested_at ? r.requested_at.slice(0, 10) : null,
          });
          // Se precarga SOLO si no hay nada elegido: nunca pisa lo que la persona ya puso ni una
          // cuenta del catálogo, que está aprobada y gana sobre una captura pendiente.
          if (!this.prepAccountId && (!this.prepDestination.trim() || intacto())) {
            this.prepDestination = `${r.proposed_bank_name && !r.proposed_bank_name.startsWith('(') ? r.proposed_bank_name + ' · CLABE ' : ''}${r.proposed_clabe}`;
            this.prepDestHistorial = null;
          }
        },
        error: () => this.prepPedida.set(null),
      });
    }
    // `[PGP.234.2]` Lo que ya se había capturado de este pago gana a lo propuesto.
    this.recuperarAvance(a);
    // `[PGP.221]` Si ya viene con un origen de un banco con tope y pasa de él, el diálogo abre partido.
    this.partirSiPasaDelTope();
    this.prepareVisible = true;
  }
  /**
   * `[PGP.155]` La cuenta destino elegida del catálogo, con su banco, su CLABE y su número (o `null`).
   * `[PGP.155.2]` Sólo en transferencia, como el servidor: en un cargo automático el banco de su cuenta no ata el origen.
   */
  private prepDestinoElegido(): { clabe: string | null; bank_name: string | null; account_number?: string | null } | null {
    if (this.prepMethod !== 'transferencia') return null;
    return this.prepAccounts().find((c) => c.id === this.prepAccountId) ?? null;
  }
  /**
   * `[PGP.155]` Los orígenes que sirven: a una cuenta sin CLABE, sólo nuestras cuentas de ese banco (no hay
   * SPEI sin CLABE). Con CLABE o sin destino del catálogo, todas. La misma regla que el servidor.
   */
  prepOrigenes(): { id: string; label: string; bank: string; kind: string }[] {
    return origenesParaDestino(this.originOpts(), this.prepDestinoElegido());
  }
  /**
   * `[PGP.155]` El banco que obliga el destino sin CLABE («BBVA»), para decirlo junto al origen; `null` si no obliga.
   * `[PGP.155.2]` Sólo cuando SÍ tenemos cuenta de ese banco: si no, decir «sólo se ofrecen ésas» era falso
   * (la lista traía todas) — eso lo dice `prepBancoSinCuenta`.
   */
  prepBancoObligado(): string | null {
    const d = this.prepDestinoElegido();
    if (!d || !destinoSinClabe(d) || this.prepBancoSinCuenta()) return null;
    return bancoCanonico(d.bank_name);
  }
  /** `[PGP.155.2]` El destino sin CLABE es de un banco del que no tenemos cuenta: así no se le puede transferir. */
  prepBancoSinCuenta(): string | null {
    return bancoSinCuentaNuestra(this.originOpts(), this.prepDestinoElegido());
  }
  /**
   * `[PGP.155]` Al elegir (o proponerse) un destino sin CLABE, el origen se ajusta a su banco. Qué cuenta de ese
   * banco NO se adivina (`[PGP.75]`: es la decisión del día de la Tesorería; VUMERSOFT rota entre cuatro BBVA):
   * se queda la que ya estaba si es de ese banco; si no, la del día de la barra; si no, la de su historial; y si
   * sólo hay una de ese banco, ésa. Si no, se queda vacía para elegir entre las de ese banco.
   */
  ajustarOrigenAlDestino(): void {
    if (this.prepBancoObligado()) {
      const h = this.prepAllocation ? this.habitoDe(this.prepAllocation) : null;
      this.prepOriginId = origenPropuesto({
        actual: this.prepOriginId, sirven: this.prepOrigenes().map((o) => o.id), delDia: this.bulkOriginId, historial: h?.cuenta_origen_id ?? null,
      });
    }
    // `[PGP.221]` Con el método, el destino o el origen nuevos, lo que pasa del tope del banco se parte solo.
    this.partirSiPasaDelTope();
  }
  /** `[PGP.221]` El banco de una cuenta nuestra de origen (`null` si no se conoce: entonces no se le aplica tope). */
  private bancoDeOrigen(id: string | null | undefined): string | null {
    return id ? this.originOpts().find((o) => o.id === id)?.bank ?? null : null;
  }
  /**
   * `[PGP.221]` **BBVA no deja pasar de $1,000,000.00 por transferencia** (Francisco, 2026-11-26: «es el tope por
   * operación»). Una transferencia que sale de un banco con tope y pasa de él se parte SOLA en «Sale en varias
   * transferencias»: el tope en cada una y el resto en la última, todas desde la cuenta elegida (la persona las puede
   * cambiar). Antes salía entera de la Suite y Tesorería la partía a mano en el banco: el caso de Effem (25-nov) quedó con
   * dos salidas, ningún PDF casó y Kepler recibió UN documento por la suma. No toca lo que la persona ya partió.
   */
  readonly prepPartidoPorTope = signal<{ banco: string; tope: number; n: number } | null>(null);
  partirSiPasaDelTope(): void {
    const a = this.prepAllocation;
    // `[PGP.234]` El tope es del SPEI: un cheque no se parte solo.
    if (!a || this.prepMethod !== 'transferencia' || !this.puedePartir() || this.prepVarias) return;
    const x = excesoDeTope(this.numero(a.amount_assigned), this.bancoDeOrigen(this.prepOriginId));
    if (!x?.partes) return;
    this.prepVarias = true;
    this.prepPartesError.set(null);
    // Con comas: «1000000.00» se lee mal (prueba visual del 2026-11-26); `numero()` las quita al guardar.
    this.prepPartes = x.partes.map((importe) => ({ ...this.parteNueva('transferencia'), amount: importe.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }));
    this.prepPartesDeArranque = JSON.stringify(this.prepPartes);
    this.prepPartidoPorTope.set({ banco: x.banco, tope: x.tope, n: x.partes.length });
  }
  /**
   * `[PGP.221]` La transferencia en UNA sola pasa del tope de su banco: lo que se dice bajo el origen (y lo que impide
   * guardar). Pasa si la persona quitó «Sale en varias transferencias» o si es un anticipo (no se parte: otro banco).
   */
  avisoTopeUnaSola(): string | null {
    const a = this.prepAllocation;
    if (!a || this.prepMethod !== 'transferencia' || (this.prepVarias && this.puedePartir())) return null;
    return avisoDeTope({ importe: this.numero(a.amount_assigned), banco: this.bancoDeOrigen(this.prepOriginId), esAnticipo: this.esPagoDeAnticipo(a) });
  }
  /**
   * `[PGP.190]` Se puede partir: una transferencia o, desde `[PGP.234]` (DVT4), un cheque o `[PGP.263]` (D5) el efectivo, que
   * no sea anticipo (el anticipo sale en una sola, a la cuenta aprobada de su cotización — el servidor lo rechaza igual).
   */
  puedePartir(): boolean {
    return (this.prepMethod === 'transferencia' || this.prepMethod === 'cheque' || this.prepMethod === 'efectivo') && !!this.prepAllocation && !this.esPagoDeAnticipo(this.prepAllocation);
  }
  /**
   * `[PGP.234]` El nombre con el que nace un cheque: el de la factura, salvo en la nómina, cuya factura dice «NOMINA» y no la
   * persona que lo cobra (ahí se escribe).
   */
  nombreDelChequePorOmision(a: PaymentCalendarAllocation | null): string {
    const t = a ? this.allocationTitle(a).trim() : '';
    return /^N[OÓ]MINA$/i.test(t) || t === '—' ? '' : t;
  }
  /** `[PGP.234]` Una parte nueva: con el método elegido arriba y, si es cheque, el nombre por omisión; en efectivo, su caja. */
  private parteNueva(metodo: MetodoDeParte): ParteDePago {
    return { amount: '', origin: this.prepOriginId, metodo, numero: '', nombre: metodo === 'cheque' ? this.nombreDelChequePorOmision(this.prepAllocation) : '',
      caja: metodo === 'efectivo' ? this.cajaPorOmision() : '' };
  }
  /** `[PGP.263]` La caja con la que nace una parte en efectivo: la que el pago ya tenía escrita o Caja General. Se puede cambiar. */
  private cajaPorOmision(): string { return this.prepCash.trim() || 'Caja General'; }
  hayEfectivoEnPartes(): boolean { return this.prepPartes.some((p) => p.metodo === 'efectivo'); }
  /** `[PGP.263]` Cómo se nombra una parte en su renglón: «transferencia 1 de 3», «cheque, parte 2 de 3», «efectivo, parte 3 de 3». */
  palabraDeParte(a: PaymentCalendarAllocation): string {
    return a.payment_method === 'cheque' ? 'cheque, parte' : a.payment_method === 'efectivo' ? 'efectivo, parte' : 'transferencia';
  }
  /**
   * `[PGP.263]` ¿El origen elegido es una caja y no un banco? Una «transferencia» desde Caja General nunca aparece en el estado
   * de cuenta: así se quedaron sin casar las partes del aguinaldo. Se avisa con su salida; no se impide (`[PGP.33]`).
   */
  saleDeCaja(id: string | null | undefined): boolean { return !!id && this.originOpts().find((o) => o.id === id)?.kind === 'cash'; }
  readonly avisoDeCaja = 'Una caja no transfiere: el banco no va a mostrar esta salida y el pago se quedará sin casar.';
  /** El nombre de la caja elegida como origen pasa a ser su caja de salida: lo que ya se eligió no se vuelve a escribir. */
  private nombreDeCaja(id: string | null): string {
    // La etiqueta trae el banco entre paréntesis («CAJA GENERAL (CAJA)»): en la caja de salida no dice nada.
    const n = (this.originOpts().find((o) => o.id === id)?.label ?? '').replace(/\s*\([^)]*\)$/, '').trim();
    return !n || /^caja general$/i.test(n) ? 'Caja General' : n;
  }
  parteAEfectivo(p: ParteDePago): void {
    p.caja = this.nombreDeCaja(p.origin);
    p.metodo = 'efectivo'; p.origin = null;
    this.prepPartesError.set(null);
  }
  pagoAEfectivo(): void {
    this.prepCash = this.nombreDeCaja(this.prepOriginId);
    this.prepMethod = 'efectivo'; this.prepOriginId = null;
  }
  /** `[PGP.234]` ¿Alguna parte sale en transferencia? Entonces se pide la cuenta destino (una para todas). */
  hayTransferenciaEnPartes(): boolean { return this.prepPartes.some((p) => p.metodo === 'transferencia'); }
  cambiarMetodoDeParte(p: ParteDePago): void {
    if (p.metodo === 'cheque' && !p.nombre.trim()) p.nombre = this.nombreDelChequePorOmision(this.prepAllocation);
    if (p.metodo === 'efectivo' && !(p.caja ?? '').trim()) p.caja = this.saleDeCaja(p.origin) ? this.nombreDeCaja(p.origin) : this.cajaPorOmision();
    this.prepPartesError.set(null);
  }
  /** `[PGP.190]` Al activarlo arranca con dos partes, las dos desde la cuenta que ya estaba propuesta y con el método elegido. */
  activarVarias(on: boolean): void {
    this.prepVarias = on;
    this.prepPartesError.set(null);
    if (!on) this.prepPartidoPorTope.set(null);
    const metodo: MetodoDeParte = this.prepMethod === 'cheque' || this.prepMethod === 'efectivo' ? this.prepMethod : 'transferencia';
    if (on && this.prepPartes.length < 2) {
      this.prepPartes = [this.parteNueva(metodo), this.parteNueva(metodo)];
      this.prepPartesDeArranque = JSON.stringify(this.prepPartes);
    }
  }
  agregarTransferencia(): void {
    if (this.prepPartes.length >= this.maxPartes) return;
    // La nueva entra antes de la última: la última es siempre «el resto». `[PGP.234]` Con el método de la última.
    const ultima = this.prepPartes[this.prepPartes.length - 1];
    this.prepPartes = [...this.prepPartes.slice(0, -1), this.parteNueva(ultima?.metodo ?? 'transferencia'), ultima];
    this.prepPartesError.set(null);
  }
  quitarTransferencia(i: number): void {
    if (this.prepPartes.length <= 2) return;
    this.prepPartes = this.prepPartes.filter((_, k) => k !== i);
    this.prepPartesError.set(null);
  }
  /** `[PGP.190]` Lo que lleva la última transferencia: el pago menos lo tecleado en las demás (al centavo). */
  restoDeTransferencias(): number {
    const tecleado = this.prepPartes.slice(0, -1).reduce((s, p) => s + Math.round(this.numero(p.amount) * 100), 0);
    return (Math.round(this.numero(this.prepAllocation?.amount_assigned) * 100) - tecleado) / 100;
  }
  /**
   * `[PGP.190]` Partir y preparar: un pago por parte, mismo día, misma cuenta destino para las transferencias, cada uno con
   * su origen. `[PGP.234]` Si alguna parte es cheque o `[PGP.263]` efectivo, va a `preparar-en-partes` (cada cheque con su
   * número y su nombre; el efectivo con su caja); si todas son transferencias, al de siempre (PGP.190 no cambia).
   */
  private confirmarVarias(a: PaymentCalendarAllocation): void {
    const n = this.prepPartes.length;
    const importes = this.prepPartes.map((p, i) => (i === n - 1 ? this.restoDeTransferencias() : this.numero(p.amount)));
    const enPartes = this.prepPartes.some((p) => p.metodo !== 'transferencia');
    const palabra = enPartes ? 'parte' : 'transferencia';
    if (importes.slice(0, -1).some((x) => !(x > 0))) { this.prepPartesError.set(`Escribe el importe de cada ${palabra} (la última lleva el resto).`); return; }
    if (!(importes[n - 1] > 0)) { this.prepPartesError.set(`Lo escrito ya suma el pago o más: a la última ${palabra} no le queda nada.`); return; }
    const sinCaja = this.prepPartes.findIndex((p) => p.metodo === 'efectivo' && !(p.caja ?? '').trim());
    if (sinCaja >= 0) { this.prepPartesError.set(`La parte ${sinCaja + 1} sale en efectivo: escribe de qué caja sale.`); return; }
    if (this.prepPartes.some((p) => p.metodo !== 'efectivo' && !p.origin)) { this.prepPartesError.set(`Elige de qué cuenta sale cada ${palabra}.`); return; }
    // `[PGP.234]` Cada cheque, con su número y a nombre de quién (de 2 a 60 letras). El servidor lo revisa igual.
    const sinNumero = this.prepPartes.findIndex((p) => p.metodo === 'cheque' && !/[0-9]{3,}/.test(p.numero));
    if (sinNumero >= 0) { this.prepPartesError.set(`La parte ${sinNumero + 1} es un cheque: escribe su número.`); return; }
    const sinNombre = this.prepPartes.findIndex((p) => p.metodo === 'cheque' && p.nombre.replace(/\s+/g, ' ').trim().length < 2);
    if (sinNombre >= 0) { this.prepPartesError.set(`La parte ${sinNombre + 1} es un cheque: escribe a nombre de quién va.`); return; }
    // `[PGP.221]` Cada TRANSFERENCIA, dentro del tope de SU banco (el servidor lo revisa igual); ni el cheque ni el efectivo pasan por el SPEI.
    for (let i = 0; i < n; i++) {
      if (this.prepPartes[i].metodo !== 'transferencia') continue;
      const tope = avisoDeTope({ importe: importes[i], banco: this.bancoDeOrigen(this.prepPartes[i].origin), parte: i + 1 });
      if (tope) { this.prepPartesError.set(tope); return; }
    }
    const destino = {
      supplier_payment_account_id: this.prepAccountId || null,
      destination_account_text: this.prepAccountId ? null : (this.prepDestination.trim() || null),
    };
    const url = `${this.base}/allocations/${a.id}/${enPartes ? 'preparar-en-partes' : 'preparar-en-transferencias'}`;
    const body: PaymentCalendarPrepararEnTransferencias | PrepararEnPartesBody = enPartes
      ? { ...destino, partes: this.prepPartes.map((p, i) => ({
        payment_method: p.metodo, amount: importes[i],
        ...(p.metodo === 'efectivo' ? { cash_register_text: (p.caja ?? '').trim() } : { bank_account_id: p.origin as string }),
        ...(p.metodo === 'cheque' ? { reference_text: p.numero.trim(), payee_name_text: p.nombre.replace(/\s+/g, ' ').trim() } : {}),
      })) }
      : { ...destino, transferencias: this.prepPartes.map((p, i) => ({ amount: importes[i], bank_account_id: p.origin as string })) };
    this.saving.set(true);
    this.prepPartesError.set(null);
    this.http.post<PaymentCalendarPartido>(url, body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.olvidarAvance(a); this.saving.set(false); this.prepareVisible = false; this.prepVarias = false; this.recargarPagos();
        this.toast.add({ severity: 'success', summary: `Partido en ${r.partes.length} ${palabra}s`, life: 10000,
          detail: `${this.allocationTitle(a)}: ${r.partes.map((p) => `${this.money(p.amount_assigned)}${p.payment_method === 'cheque' ? ' (cheque)' : p.payment_method === 'efectivo' ? ' (efectivo)' : ''}`).join(' + ')}. Cada una es un pago de este día, ya preparado.` });
      },
      // El aviso se queda en el diálogo (la factura con descuento dice a cuánto dejar la transferencia): un toast se iría.
      error: (e) => { this.saving.set(false); this.prepPartesError.set(e?.error?.message || 'No se pudo partir el pago.'); },
    });
  }
  confirmPrepare(): void {
    if (!this.prepAllocation || !this.prepMethod) { this.toast.add({ severity: 'warn', summary: 'Falta el método', detail: 'Elige cómo se paga.' }); return; }
    if (this.prepVarias && this.puedePartir()) { this.confirmarVarias(this.prepAllocation); return; }
    // `[PGP.221]` Entera no pasa del tope de su banco: el aviso ya está bajo el origen; aquí sólo no se guarda.
    const tope = this.avisoTopeUnaSola();
    if (tope) { this.toast.add({ severity: 'warn', summary: 'Pasa del tope del banco', detail: tope, life: 10000 }); return; }
    const a = this.prepAllocation;
    const usesOrigin = this.prepMethod !== 'efectivo';
    // El destino sólo viaja en transferencia / cargo: en efectivo o cheque la favorita del
    // proveedor (que se propone sola) no debe acabar impresa como destino para Caja General.
    const usesDest = this.prepMethod === 'transferencia' || this.prepMethod === 'cargo_automatico';
    this.saving.set(true);
    this.http.post(`${this.base}/allocations/${this.prepAllocation.id}/preparar`, {
      payment_method: this.prepMethod,
      bank_account_id: usesOrigin ? this.prepOriginId || undefined : undefined,
      // `[PGP.128]` En un anticipo no viaja CLABE a mano (no hay campo): sin cuenta del catálogo, el servidor dice por qué.
      destination_account_text: usesDest && !this.prepAccountId && !this.esPagoDeAnticipo(this.prepAllocation) ? (this.prepDestination || undefined) : undefined,
      reference_text: this.prepMethod === 'cheque' ? this.prepReference || undefined : undefined,
      // `[PGP.234]` A nombre de quién va el cheque (vacío = el de la factura).
      payee_name_text: this.prepMethod === 'cheque' ? this.prepNombre.replace(/\s+/g, ' ').trim() || undefined : undefined,
      cash_register_text: this.prepMethod === 'efectivo' ? this.prepCash || undefined : undefined,
      supplier_payment_account_id: usesDest ? this.prepAccountId || undefined : undefined,
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.olvidarAvance(a); this.saving.set(false); this.prepareVisible = false; this.recargarPagos(); this.toast.add({ severity: 'success', summary: 'Preparado', detail: 'Método y cuentas guardados.' }); },
      error: (e) => { this.saving.set(false); this.toast.add({ severity: 'error', summary: 'Error', detail: e?.error?.message || 'No se pudo preparar.' }); },
    });
  }

  // ── Orden de pago ─────────────────────────────────────────────────────
  suggestOrder(): void {
    this.http.post(`${this.base}/days/${this.selectedDate()}/proponer-orden`, {}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.loadWeek(); this.toast.add({ severity: 'success', summary: 'Orden propuesto', detail: 'Ajusta manualmente si hace falta antes de autorizar.' }); },
      error: (e) => this.toast.add({ severity: 'error', summary: 'Error', detail: e?.error?.message || 'No se pudo proponer el orden.' }),
    });
  }

  // ── Reprogramar (con motivo — TP.10) ───────────────────────────────────
  openReprogram(a: PaymentCalendarAllocation): void {
    this.abrirMover([a]);
  }
  /**
   * `[PGP.50]` **Qué mover para que el día quepa en su tope, y a dónde.** El veredicto decía
   * «Mueve o quita pagos» sin botón; el 3-nov el día excedía por $950,840.35 con el miércoles en
   * $912.4K libres y el jueves en $671.6K. Regla, la misma que ya decide el turno de dispersión:
   * se mueven los ÚLTIMOS del orden de pago (el orden propuesto pone primero compromisos,
   * críticos y lo más vencido) hasta cubrir el exceso, y CADA UNO va al primer día siguiente de
   * la semana cargada que tenga tope y todavía le quepa. Repartir no es un adorno: medido el
   * 3-nov, el exceso ($950,840.35) era mayor que lo libre de CUALQUIER día (máx. $912,434.29 el
   * miércoles), así que mandarlos todos a un solo día lo dejaba excedido a él. Lo que el ERP ya no
   * debe NO se mueve: se quita.
   * ⛔ Sólo PROPONE: el diálogo enseña cuáles, a qué fecha cada uno, y nada sale sin el clic.
   */
  readonly propuestaExceso = computed<{ pagos: PaymentCalendarAllocation[]; total: number; destinos: ReadonlyMap<string, string> | null } | null>(() => {
    const day = this.selectedDay();
    const liberado = this.isReleased();
    if (!day || !day.summary.exceeded || liberado) return null;
    const exceso = -Number(day.summary.remaining_amount ?? 0);
    if (!(exceso > 0.005)) return null;
    const rango = (a: PaymentCalendarAllocation) => a.priority_rank ?? Number.MAX_SAFE_INTEGER;
    const candidatos = this.allocations()
      .filter((a) => a.status === 'pending' && !this.noSePuedePagar(a))
      .sort((a, b) => rango(b) - rango(a));
    const pagos: PaymentCalendarAllocation[] = [];
    let total = 0;
    for (const a of candidatos) {
      if (total >= exceso - 0.005) break;
      pagos.push(a);
      total += Number(a.amount_assigned || 0);
    }
    if (!pagos.length || total < exceso - 0.005) return null;
    // Lo libre de cada día siguiente, y se va gastando conforme se asigna.
    const dias = (this.week()?.days ?? [])
      .filter((d) => d.date > day.date && d.summary.capacity_defined && !this.diaCerrado(d.summary.lot_status))
      .map((d) => ({ date: d.date, libre: Number(d.summary.remaining_amount ?? 0) }));
    const destinos = new Map<string, string>();
    for (const a of pagos) {
      const imp = Number(a.amount_assigned || 0);
      const d = dias.find((x) => x.libre >= imp - 0.005);
      if (!d) return { pagos, total, destinos: null }; // no cabe todo en la semana: se elige la fecha a mano
      d.libre -= imp;
      destinos.set(a.id, d.date);
    }
    return { pagos, total, destinos };
  });
  /** Los días a los que va la propuesta, en orden y sin repetir («mié 4 y jue 5»). */
  diasDestino(destinos: ReadonlyMap<string, string>): string {
    const ds = [...new Set(destinos.values())].sort().map((d) => this.dayShort(d));
    return ds.length > 1 ? `${ds.slice(0, -1).join(', ')} y ${ds[ds.length - 1]}` : ds[0] ?? '';
  }
  /** `[PGP.48]` Los pendientes de un día que ya pasó, juntos: un diálogo, no uno por pago. */
  openMoverTodos(): void {
    // `[PGP.96]` Sólo lo que falta: mover un pago que Kepler ya pagó lo volvería a programar.
    this.abrirMover(this.pendientesSinPagar());
  }
  private abrirMover(pagos: PaymentCalendarAllocation[], opts: { destinos?: ReadonlyMap<string, string>; motivo?: ReprogramReason } = {}): void {
    if (!pagos.length) return;
    this.reprogramTodos = pagos;
    this.reprogramDestinos = opts.destinos ?? null;
    this.reprogramDate = this.siguienteHabil();
    // En un día que ya pasó el motivo ya se sabe; se propone y se puede cambiar.
    // `[PGP.114]` Por pago: en la bandeja vienen de días distintos.
    const pasado = pagos.every((a) => a.status === 'pending' && this.pasado(a));
    this.reprogramReason = opts.motivo ?? (pasado ? 'otro' : null);
    this.reprogramReasonDetail = !opts.motivo && pasado ? 'El día pasó sin pagarse' : '';
    this.reprogramVisible = true;
  }
  reprogramTotal(): number { return this.reprogramTodos.reduce((s, a) => s + Number(a.amount_assigned || 0), 0); }
  /** Prevenir antes que reportar: sin fecha (o en el pasado) o sin motivo, el botón no se ofrece. */
  /** `[PGP.50]` La fecha de cada pago cuando la propuesta los reparte en varios días; si es null, todos van a `reprogramDate`. */
  reprogramDestinos: ReadonlyMap<string, string> | null = null;
  fechaDeMover(a: PaymentCalendarAllocation): string { return this.reprogramDestinos?.get(a.id) ?? this.reprogramDate; }
  /**
   * `[PGP.73]` **Lo que cuesta mover un pago: el pronto pago que se deja pasar.** El diálogo decía
   * cuáles y a qué fecha, no esto. Medido en vivo el 2026-11-04: de los 18 que el veredicto proponía
   * mover, 3 traían «gana · cierra pronto» por $23,387.58 y nada lo avisaba. Con fecha: lo de las
   * facturas cuya ventana cierra ANTES de ese día. Sin fecha todavía: lo que está en juego y hasta
   * cuándo. Misma suma que `pronto_captura` del backend (capturable + por_vencer).
   */
  prontoAlMover(a: PaymentCalendarAllocation): ProntoAlMover | null {
    const fecha = this.fechaDeMover(a) || null;
    let monto = 0, cierra = '', capturado = 0, cierraEst = '', cierraCap = '';
    for (const it of a.items ?? []) {
      if (it.pronto_estado !== 'capturable' && it.pronto_estado !== 'por_vencer') continue;
      const lim = (it.pronto_fecha_limite ?? '').slice(0, 10);
      // `[PGP.91]` D3: el descuento CAPTURADO viaja con el pago (el servidor lo copia al mover), así que lo
      // que está en juego es ése, no el estimado — y se avisa, porque su ventana observada puede cerrarse.
      const cap = prontoCapturado(it);
      const b = cap > 0 ? cap : Number(it.pronto_beneficio || 0);
      if (!lim || !(b > 0)) continue;
      if (fecha && lim >= fecha) continue; // ese día la ventana sigue abierta
      monto += b;
      if (cap > 0) { capturado += cap; if (!cierraCap || lim < cierraCap) cierraCap = lim; }
      else if (!cierraEst || lim < cierraEst) cierraEst = lim;
      if (!cierra || lim < cierra) cierra = lim;
    }
    return monto > 0.005
      ? { monto: Math.round(monto * 100) / 100, cierra, deja: !!fecha, capturado: Math.round(capturado * 100) / 100, cierraEst, cierraCap }
      : null;
  }
  textoPronto(p: ProntoAlMover): string {
    // `[PGP.91]` Lo capturado no «se deja pasar» ni «se gana»: ya está en el pago y sale con él aunque la
    // ventana observada cierre. Se dice qué parte es cuál, para no afirmar una pérdida ni una ganancia.
    const estimado = round2(p.monto - p.capturado);
    if (!p.deja) {
      return [
        estimado > 0 ? `gana ${this.money(estimado)} si sale a más tardar el ${this.shortDate(p.cierraEst)}` : '',
        p.capturado > 0 ? `su descuento capturado de ${this.money(p.capturado)} viaja con el pago; si sale después del ${this.shortDate(p.cierraCap)}, confirma con el proveedor que lo respeta` : '',
      ].filter(Boolean).join('; ');
    }
    const partes = [
      estimado > 0 ? `deja pasar ${this.money(estimado)} de pronto pago` : '',
      p.capturado > 0 ? `su descuento capturado de ${this.money(p.capturado)} viaja con el pago` : '',
    ].filter(Boolean).join('; ');
    return `${partes} (su ventana cierra el ${this.shortDate(p.cierra)})${p.capturado > 0 ? ': confirma con el proveedor que lo respeta' : ''}`;
  }
  /**
   * `[PGP.91]` D3: lo ESTIMADO (lo que se deja pasar) y lo CAPTURADO (lo que viaja con el pago) van por
   * separado, cada uno con sus pagos: sumarlos decía «deja pasar» de un descuento que no se pierde.
   */
  prontoAlMoverTotal(): { estimado: number; capturado: number; nEst: number; nCap: number; nombresEst: string; nombresCap: string; deja: boolean } | null {
    // Con sus nombres: la lista va del último del orden al primero, y los que traen pronto pago pueden
    // quedar abajo del desplazamiento.
    const con = this.reprogramTodos.flatMap((a) => { const p = this.prontoAlMover(a); return p ? [{ a, p }] : []; });
    if (!con.length) return null;
    const nombres = (xs: typeof con) => xs.slice(0, 3).map((x) => this.allocationTitle(x.a)).join(', ') + (xs.length > 3 ? ` y ${xs.length - 3} más` : '');
    const est = con.filter((x) => round2(x.p.monto - x.p.capturado) > 0);
    const cap = con.filter((x) => x.p.capturado > 0);
    return {
      estimado: round2(est.reduce((s, x) => s + x.p.monto - x.p.capturado, 0)),
      capturado: round2(cap.reduce((s, x) => s + x.p.capturado, 0)),
      nEst: est.length, nCap: cap.length, nombresEst: nombres(est), nombresCap: nombres(cap),
      deja: con.every((x) => x.p.deja),
    };
  }
  /** `[PGP.73]` Con una sola fecha para todos: cómo queda ese día contra su tope (lo que no se ve, se dice). */
  destinoTope(): { texto: string; mal: boolean } | null {
    if (this.reprogramDestinos || !this.reprogramDate) return null;
    const d = this.week()?.days.find((x) => x.date === this.reprogramDate);
    if (!d) return { texto: 'Ese día no está en la semana a la vista: su tope no se mide aquí.', mal: false };
    if (!d.summary.capacity_defined) return { texto: 'Ese día no tiene tope fijado: no se podrá autorizar hasta que Presupuestos lo fije.', mal: true };
    const queda = Number(d.summary.remaining_amount ?? 0) - this.reprogramTotal();
    return queda >= -0.005
      ? { texto: `Caben: a ese día le quedan ${this.money(queda)} libres.`, mal: false }
      : { texto: `No caben: ese día queda excedido por ${this.money(-queda)}.`, mal: true };
  }
  reprogramValido(): boolean {
    const fechaOk = this.reprogramDestinos ? true : !!this.reprogramDate && this.reprogramDate >= this.todayIso;
    return this.reprogramTodos.length > 0 && fechaOk && !!this.reprogramReason
      && (this.reprogramReason !== 'otro' || !!this.reprogramReasonDetail.trim()) && !this.saving();
  }
  /**
   * Mueve uno o varios, uno por uno: si uno falla, los demás siguen y se dice cuáles sí y cuáles
   * no (DESIGN §10, fallos parciales). Lo movido se forma al final del orden del día destino.
   */
  async confirmReprogram(aunqueSalio?: string, soloEstos?: PaymentCalendarAllocation[]): Promise<void> {
    const pagos = soloEstos ?? this.reprogramTodos;
    if (!this.reprogramValido()) return;
    const motivo = this.reprogramReason;
    const detalle = this.reprogramReasonDetail.trim();
    this.saving.set(true);
    // [PGP.50] Cada pago a SU fecha (la propuesta del exceso los reparte); los nuevos se forman al
    // final del orden de cada día destino, día por día.
    const nuevosPorDia = new Map<string, string[]>();
    const fallas: string[] = [];
    // [PGP.184] Los movidos cuya factura ya debe menos en Kepler (una nota o devolución la bajó): bajaron solos o se avisa.
    const ajustes: PaymentCalendarAjusteAlSaldo[] = [];
    // [PGP.260] Los que rebotaron por cuenta cancelada van sin cuenta destino: se dice cuáles hay que preparar otra vez.
    const sinDestino: string[] = [];
    // [PGP.262] Los movidos con una salida del banco que otros pagos pendientes también pueden reclamar: no frena, se avisa.
    const ambiguos: string[] = [];
    // [PGP.262] Los que el banco SÍ frenó y se pueden seguir diciendo por qué: se ofrece al final, una sola vez.
    const frenadosPorElBanco: { a: PaymentCalendarAllocation; loQueSeVio: string }[] = [];
    for (const a of pagos) {
      const fecha = this.fechaDeMover(a);
      try {
        const movido = await firstValueFrom(this.http.post<PaymentCalendarReprogramado | null>(`${this.base}/allocations/${a.id}/reprogramar`, {
          date: fecha, reason: motivo, reason_detail: detalle || undefined, aunque_salio: aunqueSalio,
        }));
        if (movido?.id) nuevosPorDia.set(fecha, [...(nuevosPorDia.get(fecha) ?? []), movido.id]);
        if (movido?.ajuste_al_saldo) ajustes.push(movido.ajuste_al_saldo);
        if (movido?.cuenta_destino_quitada) sinDestino.push(this.allocationTitle(a));
        if (movido?.aviso_salida_ambigua) ambiguos.push(`${this.allocationTitle(a)}: ${movido.aviso_salida_ambigua}`);
      } catch (e) {
        // [PGP.262] El banco lo frenó y se puede seguir diciendo por qué: no es una falla muda, es una decisión pendiente.
        const cuerpo = (e as { error?: { puede_seguir_aunque_salio?: boolean; message?: string } } | null)?.error;
        if (cuerpo?.puede_seguir_aunque_salio) frenadosPorElBanco.push({ a, loQueSeVio: String(cuerpo.message ?? '') });
        else fallas.push(`${this.allocationTitle(a)}: ${this.errMsg(e, 'error')}`);
      }
    }
    for (const [fecha, ids] of nuevosPorDia) await this.ordenarNuevos(fecha, ids);
    this.saving.set(false);
    this.invalidarDeuda();
    this.reload();
    const ok = pagos.length - fallas.length - frenadosPorElBanco.length;
    const dondeTxt = this.diasDestino(new Map(pagos.map((a) => [a.id, this.fechaDeMover(a)])));
    // [PGP.262] Los frenados por el banco NO dejan abierto «Mover»: su pregunta se hace en su propio diálogo.
    if (!fallas.length) this.reprogramVisible = false;
    if (ok) this.toast.add({ severity: 'success', summary: 'Movido', life: ajustes.some((x) => x.ajustadas.length) ? 10000 : undefined,
      detail: (pagos.length === 1 ? `${this.allocationTitle(pagos[0])} pasó al ${this.dayLong(this.fechaDeMover(pagos[0]))}.` : `${ok} de ${this.pagos(pagos.length)} pasaron al ${dondeTxt}.`) + this.textoAjusteAlMover(ajustes) });
    const avisoMover = this.avisoNoAjustadoAlMover(ajustes);
    if (avisoMover) this.toast.add({ severity: 'warn', summary: 'Revisa el importe', detail: avisoMover, life: 12000 });
    if (sinDestino.length) this.toast.add({ severity: 'warn', summary: 'Prepáralo con otra cuenta', life: 12000,
      detail: `El banco devolvió ${sinDestino.join(', ')} por cuenta cancelada: el pago movido va sin cuenta destino.` });
    // [PGP.262] Se movió, pero hay una salida del banco que más de un pago pendiente puede reclamar: se dice, no se frena.
    if (ambiguos.length) this.toast.add({ severity: 'warn', summary: 'Revisa el banco', detail: ambiguos.join(' · '), life: 14000 });
    if (fallas.length) this.toast.add({ severity: 'error', summary: `${fallas.length} no se movieron`, detail: fallas.join(' · '), life: 10000 });
    // [PGP.262] Los que el banco frenó no quedan como un error sin salida: se pregunta una vez por qué esa salida no
    // es de ellos, y el mismo motivo mueve a todos los frenados de esta tanda.
    if (frenadosPorElBanco.length) {
      const unos = frenadosPorElBanco.map((f) => f.a);
      this.salioMotivo = '';
      this.salioObjetivo.set({
        titulo: unos.length === 1 ? this.allocationTitle(unos[0]) : this.pagos(unos.length),
        loQueSeVio: frenadosPorElBanco.length === 1 ? frenadosPorElBanco[0].loQueSeVio
          : frenadosPorElBanco.map((f) => `${this.allocationTitle(f.a)}: ${f.loQueSeVio}`).join(' · '),
        boton: unos.length === 1 ? 'Moverlo igual' : 'Moverlos igual',
        seguir: (m) => this.confirmReprogram(m, unos),
      });
    }
  }

  /**
   * `[PGP.48]` **Quita del pago las facturas que el ERP ya no debe**, para poder pagar el resto.
   * El renglón decía «se puede pagar el resto» y no era cierto: `execute()` rechaza el pago entero
   * si una sola de sus facturas está saldada, y quitar una factura no tenía botón aunque el
   * endpoint (`DELETE allocations/:id/items/:itemId`) existía. Sólo en un día sin autorizar: en uno
   * autorizado cambiaría un importe que ya se firmó.
   */
  async quitarSaldadas(a: PaymentCalendarAllocation): Promise<void> {
    const saldadas = a.items.filter((it) => it.kepler_saldada);
    if (!saldadas.length || this.saving()) return;
    this.saving.set(true);
    let ok = 0;
    const fallas: string[] = [];
    for (const it of saldadas) {
      try { await firstValueFrom(this.http.delete(`${this.base}/allocations/${a.id}/items/${it.id}`)); ok++; }
      catch (e) { fallas.push(`${it.concept}: ${this.errMsg(e, 'error')}`); }
    }
    this.saving.set(false);
    this.invalidarDeuda();
    this.reload();
    if (ok) this.toast.add({ severity: 'success', summary: 'Facturas quitadas', detail: `${ok === 1 ? 'Se quitó 1 factura' : `Se quitaron ${ok} facturas`} del pago de ${this.allocationTitle(a)}. El resto ya se puede pagar.` });
    if (fallas.length) this.toast.add({ severity: 'error', summary: `${fallas.length} no se quitaron`, detail: fallas.join(' · '), life: 10000 });
  }

  /**
   * `[PGP.184]` Lo que se dice cuando el pago, al moverse, bajó a lo que su factura debe hoy en Kepler: el importe es
   * lo que Tesorería teclea en el banco, así que cambiarlo sin decirlo haría que quien lo movió no reconozca su pago.
   */
  private textoAjusteAlMover(todos: readonly PaymentCalendarAjusteAlSaldo[]): string {
    const ajustes = todos.filter((x) => x.ajustadas.length);
    if (!ajustes.length) return '';
    const menos = ajustes.reduce((s, x) => s + (x.antes - x.amount_assigned), 0);
    if (ajustes.length === 1) {
      const x = ajustes[0];
      return ` Bajó de ${this.money(x.antes)} a ${this.money(x.amount_assigned)}: una nota de crédito o devolución en Kepler ya había bajado lo que debe su factura.`;
    }
    return ` ${ajustes.length} bajaron a lo que sus facturas deben hoy en Kepler (${this.money(menos)} menos): una nota de crédito o devolución ya las había bajado.`;
  }

  /**
   * `[PGP.184]` El pago movido que lleva más de lo que su factura debe hoy y NO bajó solo (va a hoy o a un día pasado, o
   * venía autorizado: D19 b). Se dice al moverlo, que es cuando la persona está mirando ese pago; el renglón ya lo dice en rojo.
   */
  private avisoNoAjustadoAlMover(todos: readonly PaymentCalendarAjusteAlSaldo[]): string {
    const sin = todos.filter((x) => !x.ajustadas.length && x.omitidas.length);
    if (!sin.length) return '';
    if (sin.length === 1) return `Lleva más de lo que su factura debe hoy en Kepler (una nota de crédito o devolución la bajó) y no se bajó solo: ${sin[0].omitidas[0].motivo}.`;
    return `${sin.length} llevan más de lo que sus facturas deben hoy en Kepler y no se bajaron solos (van a hoy o a un día pasado, o venían autorizados): revísalos y usa «Bajar a» en su renglón.`;
  }

  /**
   * `[PGP.148]` **Baja el pago a lo que sus facturas deben hoy en Kepler** (caso Mondelez). El servidor vuelve a medir
   * el saldo, nunca sube, y se niega si el pago está autorizado o ya salió del banco; lo que no ajusta dice por qué.
   */
  async ajustarAlSaldo(a: PaymentCalendarAllocation): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    try {
      const r = await firstValueFrom(this.http.post<PaymentCalendarAjusteAlSaldo>(`${this.base}/allocations/${a.id}/ajustar-al-saldo`, {}));
      if (r.ajustadas.length) {
        this.toast.add({ severity: 'success', summary: 'Pago ajustado al saldo de Kepler',
          detail: `El pago de ${this.allocationTitle(a)} baja de ${this.money(r.antes)} a ${this.money(r.amount_assigned)}.${r.omitidas.length ? ` ${r.omitidas.map((o) => `${o.factura}: ${o.motivo}`).join(' · ')}.` : ''}` });
      } else {
        this.toast.add({ severity: 'info', summary: 'No hubo nada que ajustar',
          detail: r.omitidas.length ? r.omitidas.map((o) => `${o.factura}: ${o.motivo}`).join(' · ') : 'Sus facturas ya no deben menos de lo que lleva el pago.', life: 8000 });
      }
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se ajustó', detail: this.errMsg(e, 'No se pudo ajustar el pago.'), life: 10000 });
    } finally {
      this.saving.set(false);
      this.invalidarDeuda();
      this.reload();
    }
  }
  /** El siguiente día hábil después del día abierto (o de hoy, si el abierto ya pasó). */
  private siguienteHabil(): string {
    let d = this.addDays(this.selectedDate() < this.todayIso ? this.todayIso : this.selectedDate(), 1);
    while ([0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay())) d = this.addDays(d, 1);
    return d;
  }

  // ── Documentos imprimibles (TP.8) ───────────────────────────────────────
  private openPdf(url: string): void {
    this.printing.set(true);
    this.http.get(url, { responseType: 'blob' }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (blob) => {
        this.printing.set(false);
        const objUrl = URL.createObjectURL(blob);
        const win = window.open(objUrl, '_blank');
        if (!win) this.toast.add({ severity: 'warn', summary: 'El navegador bloqueó la ventana', detail: 'Permite las ventanas emergentes para ver el PDF.' });
        setTimeout(() => URL.revokeObjectURL(objUrl), 60_000);
      },
      // `[PGP.165]` Con `responseType: 'blob'` el error TAMBIÉN llega como Blob: `e.error.message` era siempre undefined y
      // el motivo del servidor («falta el número del cheque», «no cuadra con sus facturas») se perdía. Se lee el texto.
      error: (e) => {
        this.printing.set(false);
        const decir = (m: unknown) => this.toast.add({ severity: 'error', summary: 'Error',
          detail: (Array.isArray(m) ? m.join(' · ') : String(m || '')) || 'No se pudo generar el documento.' });
        const err = e?.error;
        if (err instanceof Blob) {
          err.text().then((t) => { let m: unknown = ''; try { m = JSON.parse(t)?.message; } catch { m = ''; } decir(m); }, () => decir(''));
        } else decir(err?.message);
      },
    });
  }
  printPreliminar(): void { this.openPdf(`${this.base}/days/${this.selectedDate()}/preliminar.pdf`); }

  /**
   * `[PGP.165]` **El pago que puede salir en cheque impreso**: pendiente, con cheque y su número escrito en «Preparar»
   * (la misma regla de `folioDelCheque`, que es la de `[PGP.173]`). Lo demás —que la cuenta tenga plantilla, que el
   * importe cuadre con sus facturas, un solo beneficiario— lo decide el servidor y lo dice en palabras.
   */
  chequeImprimible(a: PaymentCalendarAllocation): boolean {
    return a.status === 'pending' && a.payment_method === 'cheque' && folioDelCheque(a.reference_text) !== null;
  }
  /** `[PGP.165]` El cheque en PDF del tamaño del cheque: importe al centavo, letra y fecha del día los pone el servidor. */
  imprimirCheque(a: PaymentCalendarAllocation): void { this.openPdf(`${this.base}/allocations/${a.id}/cheque.pdf`); }
  /** `[PGP.168.1]` La póliza del cheque en media carta (original y copia): la copia del cheque y lo que paga, al centavo. */
  imprimirPoliza(a: PaymentCalendarAllocation): void { this.openPdf(`${this.base}/allocations/${a.id}/poliza.pdf`); }
  /**
   * `[PGP.165]` El banco de la cuenta elegida en «Preparar»: la hoja de prueba lleva el nombre de ESA chequera.
   * `[PGP.165.2]` Las dos chequeras miden lo mismo (160 × 70 mm, probado en papel en la G3170 el 2026-12-08; los
   * 162.3 × 72.1 de Santander fueron una medición mala). Null = todavía no se elige la cuenta.
   */
  prepBancoDelCheque(): string | null {
    return this.originOpts().find((o) => o.id === this.prepOriginId)?.bank ?? null;
  }
  /** `[PGP.165]` La hoja de prueba en carta, para calibrar la impresora contra un cheque cancelado de esa chequera. */
  imprimirHojaDePrueba(): void {
    const banco = this.prepBancoDelCheque();
    if (banco) this.openPdf(`${this.base}/cheques/prueba.pdf?banco=${encodeURIComponent(banco)}`);
  }
  /**
   * `[PGP.33]` La instrucción de ejecución. Se llamaba `printCajaGeneral` y el PDF se titulaba
   * «— Caja General» para TODO el lote; medido, el 87.3 % del dinero sale de banco y lo dispersa
   * Tesorería. Ahora cada renglón dice quién ejecuta y el papel firma a los que de verdad participan.
   */
  printEjecucion(): void { this.openPdf(`${this.base}/days/${this.selectedDate()}/ejecucion.pdf`); }

  // ── Caja General: pagar, rebote y cierre ([PGP.15]) ─────────────────────
  /**
   * `[PGP.15]` **Marcar los N pagados de una vez.** Eran N botones, uno por fila. Se marca uno por
   * uno contra el backend —que vuelve a validar que Kepler todavía deba cada factura— y un fallo
   * no detiene a los demás: se dice cuáles sí y cuáles no (DESIGN §10, fallos parciales).
   * `[PGP.70]` También marca UN pago, cuando el diálogo se abrió desde su fila (`pagarLista`).
   */
  async confirmPagar(): Promise<void> {
    const filas = this.pagarLista();
    if (!filas.length || this.saving()) return;
    this.saving.set(true);
    let ok = 0;
    const fallas: string[] = [];
    for (const a of filas) {
      try { await firstValueFrom(this.http.post(`${this.base}/allocations/${a.id}/ejecutar`, {})); ok++; }
      catch (e) { fallas.push(`${this.allocationTitle(a)}: ${this.errMsg(e, 'error')}`); }
    }
    this.saving.set(false);
    this.pagarVisible = false;
    this.reload();
    if (ok && filas.length === 1) this.toast.add({ severity: 'success', summary: 'Marcado pagado', detail: `${this.allocationTitle(filas[0])} · ${this.money(filas[0].amount_assigned)}.` });
    else if (ok) this.toast.add({ severity: 'success', summary: `${ok} de ${this.pagos(filas.length)} marcados pagados` });
    if (fallas.length) this.toast.add({ severity: 'error', summary: `${fallas.length} no se marcaron`, detail: fallas.join(' · '), life: 10000 });
  }
  /** Ya pagado, con algo contra qué buscar la devolución: la salida del banco o, `[PGP.260]` R1.4, su comprobante. */
  puedeRebotar(a: PaymentCalendarAllocation): boolean {
    return a.status === 'executed' && (!!a.paid_bank_movement_id || !!a.paid_proof_id);
  }
  openRebote(a: PaymentCalendarAllocation): void {
    this.reboteAllocation = a; this.reboteReason = null; this.reboteDetail = ''; this.reboteDate = this.siguienteHabil();
    this.reboteDepositoId = null;
    this.reboteVista.set(null);
    this.reboteVistaEstado.set('no_aplica');
    // `[PGP.260]` Ya pagado: lo devuelto lo dice el banco, así que el motivo ya viene puesto.
    if (a.status === 'executed') { this.reboteReason = 'pago_devuelto'; this.cargarVistaRebote(a); }
    this.reboteVisible = true;
  }
  /** `[PGP.260]` Lee la devolución y el X-D-26 de un pago ya pagado; la acción se apaga hasta saber si se puede. */
  cargarVistaRebote(a: PaymentCalendarAllocation): void {
    const seq = ++this.reboteVistaSeq;
    this.reboteVistaEstado.set('cargando');
    this.http.get<PaymentCalendarRebote>(`${this.base}/allocations/${a.id}/rebote`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (v) => { if (seq !== this.reboteVistaSeq) return; this.reboteVista.set(v); this.reboteVistaEstado.set('listo');
        const ops = v.deposito?.opciones ?? [];
        this.reboteDepositoId = ops.length === 1 ? ops[0].id : null;
      },
      error: (e) => { if (seq !== this.reboteVistaSeq) return; this.reboteVistaError.set(this.errMsg(e, 'error del servidor.')); this.reboteVistaEstado.set('error'); },
    });
  }
  /** Un pendiente se marca siempre; uno ya pagado, sólo si la Suite vio la devolución y el X-D-26 cancelado. */
  reboteSePuede(): boolean {
    const estado = this.reboteVistaEstado();
    const vista = this.reboteVista();
    if (this.reboteAllocation?.status !== 'executed') return true;
    return estado === 'listo' && (!!vista?.puede || !!vista?.deposito?.puede);
  }
  /**
   * `[PGP.15]` **El rebote, en un paso: se marca y se mueve.** El backend ya tenía `fallo`, y la
   * pantalla no lo ofrecía: un pago que rebotaba no tenía cómo decirse. Ahora se marca (su saldo
   * regresa) y, si hay fecha, se mueve con su misma preparación y se forma al final del orden de
   * ese día. Si moverlo falla, queda marcado y se dice.
   */
  async confirmRebote(aunqueSalio?: string): Promise<void> {
    const a = this.reboteAllocation;
    const porDeposito = this.rebotePorDeposito();
    const r = porDeposito ? 'cuenta_erronea' : this.reboteReason;
    if (!a || !r || this.saving()) return;
    if (!this.reboteSePuede() || (porDeposito && (!this.reboteDepositoId || this.reboteDepositoFaltan() > 0))) return;
    const detalle = this.reboteDetail.trim();
    const causa = a.status === 'executed' ? this.reboteVista()?.devolucion?.causa?.trim() : '';
    const motivo = (r === 'otro' || porDeposito ? detalle : (REPROGRAM_REASON_OPTS.find((o) => o.value === r)?.label ?? r)) + (causa ? ` (el banco: ${causa})` : '');
    const fecha = this.reboteDate;
    this.saving.set(true);
    let ambiguo: string | null = null;
    try {
      const marcado = await firstValueFrom(this.http.post<{ aviso_salida_ambigua?: string | null } | null>(`${this.base}/allocations/${a.id}/fallo`, { reason: motivo, aunque_salio: aunqueSalio, deposito_id: porDeposito ? this.reboteDepositoId : undefined }));
      ambiguo = marcado?.aviso_salida_ambigua ?? null;
    } catch (e) {
      this.saving.set(false);
      // [PGP.262] Si el banco lo frenó, se sigue acá diciendo por qué; el diálogo del rebote se cierra para no apilarlos.
      if (this.ofrecerSeguirAunqueSalio(e, this.allocationTitle(a), 'Marcarlo igual', (m) => this.confirmRebote(m))) {
        this.reboteVisible = false;
        return;
      }
      this.toast.add({ severity: 'error', summary: 'No se marcó el rebote', detail: this.errMsg(e, 'No se pudo marcar.') });
      // `[PGP.260]` Lo que el servidor negó (Kepler, el banco) se vuelve a leer: el diálogo no se queda con un «se puede» viejo.
      if (a.status === 'executed') this.cargarVistaRebote(a);
      return;
    }
    let movido = false;
    let sinDestino = false;
    let ajusteRebote: PaymentCalendarAjusteAlSaldo | null = null;
    if (fecha) {
      try {
        // [PGP.262] El mismo motivo vale para el movimiento: si esa salida no era de este pago, tampoco frena moverlo.
        const nuevo = await firstValueFrom(this.http.post<PaymentCalendarReprogramado | null>(`${this.base}/allocations/${a.id}/reprogramar`, { date: fecha, reason: r, reason_detail: r === 'otro' ? detalle : undefined, aunque_salio: aunqueSalio }));
        await this.ordenarNuevos(fecha, nuevo?.id ? [nuevo.id] : []);
        movido = true;
        sinDestino = !!nuevo?.cuenta_destino_quitada;
        if (nuevo?.ajuste_al_saldo) ajusteRebote = nuevo.ajuste_al_saldo;
      } catch (e) {
        this.toast.add({ severity: 'warn', summary: 'Quedó marcado que rebotó, pero no se movió', detail: this.errMsg(e, 'No se pudo mover.'), life: 10000 });
      }
    }
    this.saving.set(false);
    this.reboteVisible = false;
    this.invalidarDeuda();
    this.reload();
    if (movido) this.toast.add({ severity: 'success', summary: 'Rebotó y se movió', life: ajusteRebote?.ajustadas.length || sinDestino ? 10000 : undefined,
      detail: `${this.allocationTitle(a)} pasó al ${this.dayLong(fecha)}.` + (sinDestino ? ' Va sin cuenta destino: prepáralo con otra cuenta.' : '')
        + this.textoAjusteAlMover(ajusteRebote ? [ajusteRebote] : []) });
    const avisoRebote = movido && ajusteRebote ? this.avisoNoAjustadoAlMover([ajusteRebote]) : '';
    if (avisoRebote) this.toast.add({ severity: 'warn', summary: 'Revisa el importe', detail: avisoRebote, life: 12000 });
    else if (!fecha) this.toast.add({ severity: 'info', summary: 'Marcado que rebotó', detail: `${this.allocationTitle(a)} queda en este día hasta que lo muevas.` });
    // [PGP.262] La salida del banco que más de un pago abierto puede reclamar no frenó el rebote, pero se dice.
    if (ambiguo) this.toast.add({ severity: 'warn', summary: 'Revisa el banco', detail: ambiguo, life: 14000 });
  }
  /** `[PGP.70]` Quitar del día, ya confirmado; `saving` apaga la ✕ y el botón desde el primer clic. */
  confirmarQuitar(): void {
    const a = this.quitarObjetivo();
    if (!a || this.saving()) return;
    this.quitarAhora(a);
  }

  /**
   * `[PGP.70]` El cuerpo de quitar del día. `[PGP.262]` `aunqueSalio` lo repite cuando una persona ya explicó por qué
   * la salida del banco que lo frenó no es de este pago.
   */
  private quitarAhora(a: PaymentCalendarAllocation, aunqueSalio?: string): void {
    this.saving.set(true);
    this.http.post<{ aviso_salida_ambigua?: string | null } | null>(`${this.base}/allocations/${a.id}/cancelar`, aunqueSalio ? { aunque_salio: aunqueSalio } : {}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (quitado) => {
        this.saving.set(false); this.quitarObjetivo.set(null); this.invalidarDeuda(); this.reload();
        this.toast.add({ severity: 'info', summary: 'Quitado del día', detail: `${this.allocationTitle(a)} regresa a lo que se debe.` });
        // [PGP.262] Se quitó, pero hay una salida del banco que más de un pago pendiente puede reclamar: se dice, no se frena.
        if (quitado?.aviso_salida_ambigua) this.toast.add({ severity: 'warn', summary: 'Revisa el banco', detail: quitado.aviso_salida_ambigua, life: 14000 });
      },
      error: (e) => {
        this.saving.set(false);
        // [PGP.262] Si el banco lo frenó, se sigue acá diciendo por qué, en vez de mandar a la persona con Sistemas.
        if (this.ofrecerSeguirAunqueSalio(e, this.allocationTitle(a), 'Quitarlo igual', async (motivo) => this.quitarAhora(a, motivo))) {
          this.quitarObjetivo.set(null);
          return;
        }
        this.toast.add({ severity: 'error', summary: 'No se quitó', detail: this.errMsg(e, 'No se pudo quitar.') });
      },
    });
  }

  releaseLot(): void {
    this.saving.set(true);
    this.http.post(`${this.base}/days/${this.selectedDate()}/liberar`, {}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.saving.set(false); this.reload(); this.toast.add({ severity: 'success', summary: 'Autorizado', detail: 'El día quedó autorizado: ya se puede imprimir la instrucción de ejecución y dispersar.' }); },
      error: (e) => { this.saving.set(false); this.toast.add({ severity: 'error', summary: 'Error', detail: e?.error?.message || 'No se pudo autorizar.' }); },
    });
  }
  /** `[PGP.15]` El último paso, que el backend tenía y la pantalla no: el día queda terminado. */
  closeLot(): void {
    this.saving.set(true);
    this.http.post(`${this.base}/days/${this.selectedDate()}/cerrar`, {}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.saving.set(false); this.reload(); this.toast.add({ severity: 'success', summary: 'Día cerrado', detail: `${this.dayLong(this.selectedDate())} quedó terminado.` }); },
      error: (e) => { this.saving.set(false); this.toast.add({ severity: 'error', summary: 'No se cerró', detail: e?.error?.message || 'No se pudo cerrar el día.' }); },
    });
  }
}
