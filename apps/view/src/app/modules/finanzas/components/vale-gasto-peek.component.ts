import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { branchLabel } from '../../../core/constants/store-branches';
import { CommonModule } from '@angular/common';
import { DomSanitizer } from '@angular/platform-browser';
import { ButtonModule } from 'primeng/button';
import { TextareaModule } from 'primeng/textarea';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { VisorEvidenciaComponent, type DocEvidencia } from './visor-evidencia.component';
import { EvidenciaPdfComponent } from './evidencia-pdf.component';
import { EvidenciaPdfService, urlPdfDelVale } from './evidencia-pdf.service';
import { parseLocalDate } from '../../../core/utils/mx-date';
import { puedeIncrustarPdf } from '../../../core/utils/pdf-inline';
import {
  CLASIFICACION_LABEL, ComprobacionesService, type DepartamentoDelVale, type ExpenseClasificacion, type ProofFile, type ValeGasto,
} from '../comprobaciones.service';
import type { Subscription } from 'rxjs';
import { aceptaEvidenciaAdicional, detallesParaMostrar, esEvidenciaAdicional } from '@megadulces/contracts';
// `[GX.116]` Cómo se nombra cada campo editado en el historial del vale.
import { CAMPO_EDITADO_LABEL, type CampoEditable } from '@megadulces/contracts';
// `[PGP.79]` La misma lectura que el renglón de la bandeja: una regla, no dos.
import { activoEnUnaLinea, explicacionKepler, lecturaKepler, type DetalleDeLaSolicitud, type KeplerDelVale } from '@megadulces/contracts';
// `[PGP.123]` G.UI.5 — La misma línea del gasto que la cola «Esperan a Kepler»: una regla, no dos.
import type { ComprobacionEnLaCola } from '@megadulces/contracts';
import { lineaDelGasto, pideGenerarOtraVez, puedeEscribirseYa } from '../pages/esperan-kepler.ayudas';
import { RouterLink } from '@angular/router';
import { ESTADO_DEL_PASO_TEXTO, pasoActual, rutaDelVale, type EstadoDelPaso, type SeccionDelPaso } from './ruta-del-vale';
import { botonDeCancelacion, lineaDeCancelacion } from './cancelacion-solicitud.ayudas';

/** Qué se puede hacer con el vale desde acá. Lo decide la PÁGINA, no este visor. */
export type AccionVale = 'aprobar' | 'comprobar' | 'rechazar' | 'pedir_reapertura'
  /** `[GX.87]` Sumar evidencia con su porqué. NO es una decisión: no va al pie ni lo mueve. */
  | 'agregar_evidencia'
  /** `[PGP.122.23]` Cancelar la solicitud (o pedirlo). Lo ofrece «Mis gastos»; si se pinta lo dice `vale.cancelacion`. */
  | 'cancelar_solicitud'
  /**
   * `[PGP.122.23]` DS76: quien autoriza cancela, junto a «Rechazar» (rechazar es «no procede, corrígelo»; esto, «ya no se
   * quiere»). Lo ofrece Aprobación sólo en la solicitud de la Suite sin firmar; emite `cancelarSolicitud`.
   */
  | 'cancelar_como_autoriza'
  /** `[GX.115]` Borrar un vale repetido. Destructivo: va aparte del pie, al final, sin el color de acción. */
  | 'borrar'
  /** `[GX.116]` Su dueño lo corrige mientras nadie lo aprueba. No es una decisión: va en la fila de «Borrar vale», a la izquierda. */
  | 'editar';

/**
 * `[GX.30]` Lo que viaja al aprobar. **No es sólo el vale**: quien firma puede decir que
 * lo que está viendo es una prefactura o una cotización y no el comprobante definitivo.
 *
 * (!) Sin fecha esperada la deuda no envejece y nadie la reclama nunca: el servidor la
 * pone a 15 días cuando se marca sin fecha. Se decide allá, no acá, para que valga igual
 * si la aprobación entra por otra vía.
 */
export interface AprobacionVale {
  vale: ValeGasto;
  provisional: boolean;
  comprobante_esperado_at: string | null;
}

const FORMA_PAGO_LABEL: Record<string, string> = {
  efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia',
  cheque: 'Cheque', vales: 'Vales', otro: 'Otro',
};

/** Cómo se llama cada estado en voz alta. La clave cruda es cómo se guarda, no cómo se dice. */
const ESTADO_LABEL: Record<string, string> = {
  recibida: 'Espera firma',
  aprobada: 'Aprobado · falta ejercer',
  revision: 'Falta revisarla',
  validada: 'Comprobado',
  rechazada: 'Rechazado',
};

/** Cómo se llama cada adjunto. La clave (`comprobante_1`) es el rol, no el nombre. */
const ARCHIVO_LABEL: Record<string, string> = {
  comprobante_1: 'Comprobante — hoja 1', comprobante_2: 'Comprobante — hoja 2',
  solicitud_kepler: 'Solicitud de gasto firmada', cotizacion: 'Cotización',
  evidencia_1: 'Evidencia 1', evidencia_2: 'Evidencia 2', evidencia_3: 'Evidencia 3',
  adicional: 'Evidencia adicional',
};

/**
 * Un adjunto listo para pintar.
 *
 * ⚠️ `safeUrl` se sanitiza **una vez**. Hacerlo en el template recrearía el `iframe` en cada
 * ciclo de detección — o sea que el PDF se recargaría solo, sin parar.
 */
type DocDelExpediente = DocEvidencia;

/**
 * `[GX.27]` — **El vale de gasto, completo.** Panel lateral compartido.
 *
 * Nació dentro de la pantalla de Aprobación (`[GX.20.10]`) y se extrajo acá en cuanto el
 * **Historial** necesitó lo mismo: un visor duplicado son dos sitios donde arreglar el mismo
 * error, y dos sitios que pueden empezar a mostrar cosas distintas del mismo expediente.
 *
 * ## ⛔ El visor no decide ni pide nada
 * No llama al servidor y no sabe qué se puede hacer con el vale: recibe el expediente ya
 * cargado y la lista de acciones permitidas, y **emite**. Quien manda es la página — que es
 * la que conoce el permiso de quien mira. Así el Historial lo usa de sólo lectura sin tener
 * que apagar botones uno por uno.
 *
 * ## ⚠️ «No vino el dato» no es «no hay dato»
 * `created_hora` y `concepto` llegan `undefined` desde los endpoints que no los seleccionan.
 * En ese caso **se omiten**, no se pintan como «—»: un guion afirma que el expediente no lo
 * tiene, y eso sería falso.
 */
@Component({
  selector: 'app-vale-gasto-peek',
  standalone: true,
  imports: [CommonModule, RouterLink, ButtonModule, TextareaModule, SidePeekComponent, VisorEvidenciaComponent, EvidenciaPdfComponent],
  providers: [EvidenciaPdfService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <!-- ── El vale, completo ──────────────────────────────────────────────────── -->
  <!-- 820px: adentro va el comprobante, y un documento financiero no se lee en un
       overlay apretado (DESIGN.md O.1). [GX.99] 1120px: el usuario pidió la evidencia completa
       abajo «o la pantalla de vista más grande»; más ancho, los datos van en tres columnas y ocupan
       menos alto. En pantallas chicas el panel no pasa del ancho de la ventana. -->
  <app-side-peek [open]="open()" (openChange)="open.set($event)" [width]="1120"
                 title="Vale de gasto" [subtitle]="subtituloPeek()">
    @if (vale(); as p) {
      <div class="vp">
        <div class="vp-top">
          <div>
            <div class="vp-imp">{{ money(p.importe) }}</div>
            <div class="vp-prov">{{ p.proveedor || '—' }}</div>
          </div>
          <span class="ap-chip" [class.ok]="p.status === 'validada'"
                [class.warn]="p.status === 'revision'" [class.bad]="p.status === 'rechazada'">
            {{ estado(p.status) }}
          </span>
        </div>

        @if (p.concepto) { <p class="vp-con">{{ p.concepto }}</p> }

        <!-- [PGP.123] G-RED.1 (2026-11-23) — La ruta del vale: los seis pasos en orden (el de pago, G-PAG.1), cuál toca
             ahora y a dónde ir.
             Contesta «¿dónde veo mi solicitud, mi comprobante, la autorización?» (auditoría de usuario del 2026-11-23).
             modern-web-guidance (accessibility): <ol> porque el orden importa; el paso actual con aria-current="step"; el
             estado va en ícono de forma distinta + palabra para lector de pantalla, nunca sólo en color. -->
        @if (ruta().length) {
          <h3 class="vp-h" id="vp-ruta-h">La ruta del vale</h3>
          <div class="vp-ruta-w">
            <ol class="vp-ruta" aria-labelledby="vp-ruta-h">
              @for (s of ruta(); track s.clave) {
                <li class="vp-paso" [attr.data-estado]="s.estado" [attr.aria-current]="s === actual() ? 'step' : null">
                  <span class="vp-paso-m" aria-hidden="true">@if (iconoPaso(s.estado); as ic) { <i class="pi" [ngClass]="ic"></i> }</span>
                  <span class="vp-paso-n">{{ s.nombre }}<span class="sr-only">: {{ estadoPaso(s.estado) }}.</span></span>
                  <span class="vp-paso-t">{{ s.texto }}</span>
                  @if (s.clave === 'comprobante' && s.estado === 'actual' && subirComprobante(); as sc) {
                    <a pButton class="p-button-sm vp-paso-acc" [routerLink]="['/finanzas/gastos']" [queryParams]="{ folio: sc.folio, sucursal: sc.sucursal }">
                      <i class="pi pi-camera" aria-hidden="true"></i>&nbsp;Subir comprobante</a>
                  }
                  @if (haySeccion(s.seccion)) {
                    <button type="button" class="vp-paso-ir" (click)="irA(s.seccion)">{{ textoIr(s.seccion) }}</button>
                  }
                </li>
              }
            </ol>
          </div>
        }

        <dl class="vp-datos">
          <div><dt>Folio</dt><dd class="vp-mono">{{ p.folio_solicitud || 'sin folio' }}</dd></div>
          <div><dt>Sucursal</dt><dd>{{ branchLabel(p.sucursal) || '—' }}</dd></div>
          <!-- [GX.98] El departamento de Kepler, con la parte de cada uno si está repartido. El
               capturado («Sucursal NN») no es un departamento. -->
          <div><dt>{{ (p.departamentos?.length ?? 0) > 1 ? 'Departamentos' : 'Departamento' }}</dt><dd>
            <!-- [PGP.123] G-AUD.1 (2026-11-23): sin departamentos de la página se pintaba «solicitante», que es SIEMPRE la
                 persona (medido: 2,324 de 2,324 vales de 60 días). Bajo «Departamento» salía «superuser». -->
            @if (p.departamentos === undefined) { sin medir en esta pantalla }
            @else if (p.departamentos === null) { sin leer en Kepler }
            @else if (!p.departamentos.length) { {{ depVacio(p) }} }
            @else if (p.departamentos.length === 1) { {{ nombreDep(p.departamentos[0]) }} }
            @else {
              <ul class="vp-deps">
                @for (x of p.departamentos; track x.clave) { <li>{{ nombreDep(x) }} <span class="vp-mono">{{ money(x.importe) }}</span></li> }
              </ul>
            }
            <!-- [PGP.122.12] Sin folio, el departamento es el que eligió quien la pidió (sus renglones): se dice que todavía
                 no está en Kepler, para que nadie lo busque ahí antes de firmar. -->
            @if (p.departamentos?.length && !p.folio_solicitud) {
              <span class="vp-dep-suite">{{ (p.departamentos?.length ?? 0) > 1 ? 'Los eligió quien la pidió; se escriben' : 'Lo eligió quien la pidió; se escribe' }} en Kepler al firmarse</span>
            }
          </dd></div>
          <div><dt>Levantado</dt><dd>{{ diaLocal(p.created_at) | date: 'dd/MM/yy' }}@if (p.created_hora) { {{ p.created_hora }} } · {{ p.created_by || '—' }}</dd></div>
          <!-- Las dos fechas, siempre: el gasto puede ser de otro día que el levantamiento. -->
          <div><dt>Fecha del gasto</dt><dd>{{ p.fecha_gasto ? (diaLocal(p.fecha_gasto) | date: 'dd/MM/yy') : 'no declarada' }}</dd></div>
          @if (p.clasificacion !== undefined) {
                <!-- [PGP.123] G-AUD.3: «Tipo: Vale autorizado» junto a «Espera firma» se leía como estado. Es la
                     clasificación del gasto; su nombre («Vale autorizado») lo decide Finanzas. -->
                <div><dt>Clasificación</dt><dd>{{ p.clasificacion ? tipoGasto(p.clasificacion) : 'sin clasificar' }}</dd></div>
              }
          @if (p.forma_pago !== undefined) {
                <div><dt>Pago</dt><dd>{{ p.forma_pago ? formaPago(p.forma_pago) : 'sin forma de pago' }}@if (p.forma_pago_detalle) { · {{ detallePago(p.forma_pago_detalle) }} }</dd></div>
              }
          @if (p.validated_by) { <div><dt>Cerrado por</dt><dd>{{ p.validated_by }}</dd></div> }
        </dl>

        @if (p.comentarios) { <p class="vp-nota">“{{ p.comentarios }}”</p> }
        @if (p.revision_nota) { <p class="vp-nota warn">{{ p.revision_nota }}</p> }
        @if (p.motivo_rechazo) { <p class="vp-nota bad">Rechazado: {{ p.motivo_rechazo }}</p> }
        <!-- [GX.116] Si quien lo capturó lo corrigió, se dice cuántas veces y qué cambió la última, con su porqué: quien
             aprueba firma sabiendo que lo que ve no es lo primero que se capturó. -->
        @if ((p.ediciones ?? 0) > 0) {
          <div class="vp-editado">
            <p class="vp-editado-t"><i class="pi pi-pencil" aria-hidden="true"></i>
              Editado {{ p.ediciones }} {{ p.ediciones === 1 ? 'vez' : 'veces' }}@if (p.ultima_edicion; as e) {<span> · la última {{ e.created_at | date: 'dd/MM/yy HH:mm' }} por {{ e.created_by || 'sin nombre' }}</span>}
            </p>
            @if (p.ultima_edicion; as e) {
              <p class="vp-nota">“{{ e.reason }}”</p>
              <ul class="vp-cambios">
                @for (c of e.cambios; track c.campo) {
                  <li><span class="vp-cambio-campo">{{ campoEditado(c.campo) }}:</span>
                    <span class="sr-only">antes</span><s class="vp-cambio-antes">{{ c.antes }}</s>
                    <i class="pi pi-arrow-right" aria-hidden="true"></i><span class="sr-only">ahora</span> {{ c.despues }}</li>
                }
              </ul>
            }
          </div>
        }

        <!--
          [PGP.79] La solicitud en Kepler: como se busca alla, en que estado esta HOY y que hizo
          la Suite al firmar. Va antes de la constancia: primero si quedo autorizada, despues con que.
        -->
        @if (kepler(); as k) {
          <h3 class="vp-h" id="vp-sec-kepler" tabindex="-1">Solicitud en Kepler</h3>
          <div class="vp-kep">
            <div class="vp-aut-h">
              <span class="vp-aut-doc vp-mono">{{ k.solicitud || (k.nace_en_la_suite ? 'nace en la Suite' : 'sin folio') }}</span>
              @if (lecturaK(); as l) {
                <span class="ap-chip" [class.ok]="l.tono === 'ok'" [class.warn]="l.tono === 'warn'" [class.bad]="l.tono === 'bad'">{{ l.texto }}</span>
              }
            </div>
            <p class="vp-kep-t" [class.bad]="lecturaK()?.tono === 'bad'">{{ explicacionK() }}</p>
            <!-- [PGP.122] Lo que su firma escribe en Kepler (o escribió): quien firma lo ve ANTES del botón. -->
            @if (solicitudSuite(); as d) {
              <p class="vp-kep-t">{{ p.status === 'recibida' ? 'Al firmarla se escribe en Kepler así:' : 'En Kepler se escribe así:' }}</p>
              <ul class="vp-ren" [attr.aria-label]="'Renglones de la solicitud: ' + d.renglones.length">
                @for (r of d.renglones; track r.linea) {
                  <li>
                    <span class="vp-ren-c">{{ r.nombre || r.concepto }}</span>
                    <span class="vp-mono vp-ren-d">{{ r.concepto }} · cuenta {{ r.cuenta || 'sin cuenta' }} · proy. {{ r.proyecto }} · depto. {{ r.departamento }}</span>
                    <span class="vp-mono vp-ren-i">{{ money(r.importe) }}</span>
                    <!-- [PGP.122.17] Lo que se compra como activo: quien firma lo ve antes de firmar (anexo S §20). -->
                    @if (r.activo; as a) { <span class="vp-ren-a">{{ activoTexto(a, r.importe) }}</span> }
                  </li>
                }
              </ul>
              <p class="vp-kep-t">IVA {{ money(d.iva) }} · total {{ money(d.total) }}@if (d.documento.fecha) { · ampara {{ d.documento.tipo === 'cfdi' ? 'factura' : d.documento.tipo }} {{ d.documento.folio || 's/f' }} del {{ diaLocal(d.documento.fecha) | date: 'dd/MM/yy' }} }</p>
              @if (d.impuesto; as im) {
                <!-- [PGP.122.19] Lo que paga el impuesto: quien firma y quien paga lo ven; la línea, tal cual va al banco. -->
                <p class="vp-kep-t">Impuesto del periodo {{ periodoTexto(im.periodo) }} · fecha límite {{ im.fecha_limite ? (diaLocal(im.fecha_limite) | date: 'dd/MM/yy') : 'sin dato' }}@if (im.folio) { · {{ im.folio }} }</p>
                <p class="vp-kep-t">Línea de captura <span class="vp-mono vp-linea">{{ im.referencia || 'sin dato' }}</span></p>
              }
            }
            @if (puedeReintentar() && reintentable()) {
              <p-button type="button" label="Reintentar en Kepler" icon="pi pi-refresh" size="small" [outlined]="true"
                        [disabled]="ocupado()" (onClick)="reintentarKepler.emit(p.id)" />
            }
            <!-- [PGP.122] F3 (DS40): la solicitud ya escrita se cancela en Kepler desde aquí. Destructiva: en rojo, aparte, con motivo. -->
            @if (puedeReintentar() && cancelable()) {
              @if (cancelandoId() !== p.id) {
                <p-button type="button" label="Cancelar en Kepler…" icon="pi pi-ban" size="small" [text]="true" severity="danger"
                          styleClass="vp-cancelar" [disabled]="ocupado()" (onClick)="abrirCancelar(p.id)" />
              } @else {
                <!-- [PGP.122.9] modern-web-guidance (forms, accessibility, required-field-feedback): label corto, la
                     instrucción como ayuda ligada, el error sólo después de tocar o intentar, el botón no se bloquea por
                     validación y nombra QUÉ se cancela (folio y cifra). El formulario se queda mientras Kepler contesta. -->
                <div class="vp-cancelar-f" [attr.aria-busy]="ocupado() || null">
                  <label for="vp-cancelar-m" class="vp-kep-t vp-cancelar-l">Motivo de la cancelación</label>
                  <textarea pTextarea id="vp-cancelar-m" rows="2" maxlength="300" minlength="10" required [value]="motivoCancelar()"
                            (input)="motivoCancelar.set($any($event.target).value)" (blur)="motivoTocado.set(true)"
                            [attr.aria-invalid]="motivoCorto() ? true : null"
                            [attr.aria-describedby]="motivoCorto() ? 'vp-cancelar-ayuda vp-cancelar-err' : 'vp-cancelar-ayuda'"></textarea>
                  <small id="vp-cancelar-ayuda" class="vp-kep-t">Al menos {{ motivoMin }} caracteres. Se cancela en Kepler y el vale queda rechazado con este motivo; si ya tiene el gasto aplicado, Kepler no lo deja y te lo dice.</small>
                  @if (motivoCorto()) { <small id="vp-cancelar-err" class="vp-err" role="alert">Escribe el motivo: faltan {{ motivoMin - motivoCancelar().trim().length }} caracteres.</small> }
                  <div class="vp-cancelar-b">
                    <p-button type="button" [label]="'Cancelar ' + (p.folio_solicitud || 'la solicitud') + ' (' + money(p.importe) + ') en Kepler'" icon="pi pi-ban" size="small" severity="danger"
                              [disabled]="ocupado()" [loading]="ocupado()" (onClick)="confirmarCancelar(p.id)" />
                    <p-button type="button" label="No cancelar" size="small" [text]="true" [disabled]="ocupado()" (onClick)="cancelandoId.set(null)" />
                  </div>
                </div>
              }
            }
          </div>
        }

        <!--
          [PGP.123] G.UI.5 — El eslabón que faltaba: el gasto (X-A-10). Antes la cadena se cortaba en «Solicitud ·
          Kepler: autorizada» y remataba «no hay nada que decidir», aunque el gasto seguía pendiente. Dice si falta (el
          motivo y a quién le toca), si lo escribió la Suite (folio, póliza, fecha) o si ya está en Kepler.
        -->
        @if (lineaG(); as l) {
          <h3 class="vp-h" id="vp-sec-gasto" tabindex="-1">Gasto en Kepler (X-A-10)</h3>
          <div class="vp-kep">
            <p class="vp-kep-t" [class.ok]="l.tono === 'ok'" [class.warn]="l.tono === 'warn'" [class.bad]="l.tono === 'bad'">{{ l.texto }}</p>
            @if (l.quien) { <p class="vp-kep-t">Le toca a {{ l.quien }}.</p> }
            @if (gastoVisto()?.gasto?.fecha; as fg) { <p class="vp-kep-t">Fecha del gasto en Kepler: {{ diaLocal(fg) | date: 'dd/MM/yy' }}</p> }
            @if (puedeReintentarGasto() && escribibleG()) {
              <p-button type="button" [label]="(gastoVisto()?.gasto?.status ? 'Generar otra vez · ' : 'Generar gasto · ') + money(p.importe)"
                        icon="pi pi-refresh" size="small" [outlined]="true" [disabled]="ocupado()" (onClick)="reintentarGasto.emit(p.id)" />
            } @else if (puedeReintentarGasto() && otraVezG()) {
              <!-- [PGP.123] G-AUD.14: Kepler canceló el gasto; el segundo clic confirma que se escribe OTRO. -->
              @if (confirmandoOtraVez()) {
                <!-- «No» va donde estaba «Generar otra vez»: un doble clic cae en lo seguro (modern-web-guidance, dialog). -->
                <div class="vp-cancelar-b">
                  <p-button type="button" label="No" size="small" [text]="true" [disabled]="ocupado()" (onClick)="confirmandoOtraVez.set(false)" />
                  <p-button type="button" [label]="'Sí, escribir otro gasto · ' + money(p.importe)" size="small" severity="danger"
                            [disabled]="ocupado()" (onClick)="confirmandoOtraVez.set(false); reintentarGasto.emit(p.id)" />
                </div>
              } @else {
                <p-button type="button" [label]="'Generar otra vez · ' + money(p.importe)" size="small" [outlined]="true" severity="secondary"
                          [disabled]="ocupado()" (onClick)="confirmandoOtraVez.set(true)" />
              }
            }
          </div>
        }

        <!--
          [GX.48] La CONSTANCIA de autorizacion de Kepler. Va ANTES de la evidencia porque es
          el permiso, no el comprobante: primero por que se pudo gastar, despues en que.

          Kepler NO genera ningun documento al autorizar -- se midio de cinco formas (ver
          ejercicio.contract.ts). Esto se GENERA con lo que Kepler si tiene, y por eso el
          bloque declara que NO consta. Se deriva: si alla cancelan el vale, desaparece sola.
        -->
        @if (p.autorizacion_kepler; as a) {
          <h3 class="vp-h">Autorización de gasto — Kepler</h3>
          <div class="vp-aut">
            <div class="vp-aut-h">
              <span class="vp-aut-doc mono">{{ a.documento }}</span>
              <span class="vp-aut-ok">{{ a.autorizado_label }}</span>
            </div>
            <dl class="vp-dl">
              <div><dt>Monto</dt><dd>{{ money(a.monto) }}</dd></div>
              <div><dt>Fecha del documento</dt><dd>{{ a.fecha_documento || 'no declarada' }}</dd></div>
              <div><dt>Destinatario</dt><dd>{{ a.destinatario || 'no declarado' }}</dd></div>
              <div><dt>Concepto</dt><dd>{{ a.concepto || 'no declarado' }}</dd></div>
              <div><dt>Área que autoriza</dt><dd>{{ a.area_autoriza || 'no declarada' }}</dd></div>
            </dl>
            <!--
              Lo que Kepler NO registra, dicho. Sin esto la constancia se lee como completa y
              alguien podria citarla como prueba de quien autorizo y cuando.
            -->
            @if (a.no_consta.length) {
              <p class="vp-aut-falta">
                <i class="pi pi-info-circle" aria-hidden="true"></i>
                Kepler no registra: {{ a.no_consta.join(' · ') }}.
              </p>
            }
          </div>
        }

        <!-- ── Los papeles ──────────────────────────────────────────────────── -->
        <div class="vp-h-row">
          <h3 class="vp-h" id="vp-sec-evidencia" tabindex="-1">Evidencia</h3>
          <!-- [GX.87] Sumar lo que llegó después, con su porqué. Lo ofrece la página (dueño o
               quien aprueba) y nunca en un vale rechazado: ése se vuelve a capturar. -->
          @if (puedeAgregarEvidencia()) {
            <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="ocupado()"
                    (click)="agregarEvidencia.emit(p)">
              <span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span>
              <span class="p-button-label">Agregar evidencia</span></button>
          }
        </div>
        @if (!docs().length) {
          <!-- «No hay archivos» y «no los puedo mostrar» son dos cosas distintas. -->
          <div class="vp-sin">
            <i class="pi pi-file-excel" aria-hidden="true"></i>
            <span>Este vale no trae ningún archivo adjunto.</span>
          </div>
        } @else {
          <!-- [GX.99] Cada archivo ENTERO y sin scroll (pedido del usuario: «la vista completa pero sin
               que haga scroll»). Antes iba a lo ancho, uno debajo de otro, y el PDF con su propio
               scroll. Ahora van lado a lado, cada uno ajustado a su recuadro; tocarlo abre el visor
               grande para acercar y pasar de uno a otro. -->
          <div class="vp-minis">
            @for (d of docs(); track d.url; let i = $index) {
              <button type="button" class="vp-mini" (click)="verEvidencia(i)" [attr.aria-label]="'Ver ' + d.label + ' en grande'">
                <span class="vp-mini-img" [class.vp-mini-img-pdf]="d.pdf">
                  @if (d.isPdf && d.incrustarPdf) {
                    <!-- La página entera, ajustada y sin barras. El iframe no recibe el clic: lo recibe el botón. -->
                    <iframe [src]="d.safeUrlVista" [title]="d.label" tabindex="-1" aria-hidden="true" loading="lazy"></iframe>
                  }
                  @else if (d.pdf; as pdf) {
                    @if (open()) {
                      @defer (on viewport) {
                        <app-evidencia-pdf [fuente]="pdf" [etiqueta]="d.label" [previa]="true" />
                      } @placeholder {
                        <span class="vp-mini-pdf"><i class="pi pi-file-pdf" aria-hidden="true"></i></span>
                      }
                    }
                  }
                  @else if (d.esOtro || fallidos().has(d.url)) { <i class="pi pi-file" aria-hidden="true"></i> }
                  @else { <img [src]="d.url" alt="" loading="lazy" (error)="fallo(d.url)" /> }
                  <span class="vp-mini-ver"><i class="pi pi-window-maximize" aria-hidden="true"></i></span>
                </span>
                <span class="vp-mini-t">{{ d.label }}</span>
                <!-- Que la imagen no cargue NO es que no exista: se dice cuál de las dos. -->
                @if (fallidos().has(d.url)) { <span class="vp-fallo">No se pudo mostrar el archivo. Ábrelo en grande o aparte.</span> }
                @if (d.nota) { <span class="vp-doc-nota">{{ d.nota }}</span> }
              </button>
            }
          </div>
          <p class="vp-mini-ayuda">Toca un archivo para verlo en grande, acercarlo y pasar al siguiente.</p>
        }
        <app-visor-evidencia [(open)]="visorAbierto" [(indice)]="visorIndice" [docs]="docs()"
                             [titulo]="(p.folio_solicitud || 'sin folio') + ' · ' + money(p.importe)" />

        <!-- ── La decisión, al pie del documento ───────────────────────────── -->
        <!-- [GX.30] La marca provisional viaja DENTRO del pie pegajoso, con los botones.
             Medido en pantalla: puesta antes del pie se iba con el scroll mientras los
             botones se quedaban, o sea que quien firma veía «Aprobar» y no veía la marca
             — un control que no está a la vista en el momento de decidir no existe. -->
        <div class="vp-pie">
        @if (acciones().includes('aprobar') && esFormatoDePago()) {
          <!-- [PGP.122.19] Un impuesto: el formato de la autoridad NO comprueba el pago (DS67). La casilla de «prefactura o
               cotización» sin marcar decía lo contrario a quien firma (prueba visual): aquí no se pregunta, se dice. -->
          <p class="vp-prov-libre">
            <i class="pi pi-info-circle" aria-hidden="true"></i>
            Es el formato de la autoridad para pagar: el pago se comprueba con el recibo del banco cuando se pague.
          </p>
        } @else if (acciones().includes('aprobar')) {
          <label class="vp-prov-chk">
            <input type="checkbox" [checked]="provisional()" (change)="marcarProvisional($event)" />
            <span>Esto es una <strong>prefactura o cotización</strong>, todavía falta el comprobante</span>
          </label>
          <!--
            [GX.51] Aca vivia «Se espera el comprobante para» con su fecha y el default de 15
            dias. Se retiro por pedido del usuario: la factura del pago llega cuando llega, y
            ponerle vencimiento a algo que no depende de nadie de la casa era inventar un plazo.

            ⚠️ Lo que la fecha cuidaba —que la deuda no se olvide— NO se pierde: se sigue
            sabiendo cuanto lleva esperando, contado desde que se aprobo (validated_at). Lo
            que se deja de afirmar es CUANDO vence, que es lo que nadie podia saber.
          -->
          @if (provisional()) {
            <p class="vp-prov-libre">
              <i class="pi pi-info-circle" aria-hidden="true"></i>
              Queda abierto sin fecha límite: el comprobante se sube cuando llegue la factura.
            </p>
          }
        }

        @if (decisiones().length) {
          <div class="vp-act">
            @if (p.status === 'aprobada') {
              <!-- La evidencia la sube quien capturó, no quien firma. Decirlo evita que
                   el aprobador busque un botón que no le toca. -->
              <span class="ap-faint">la evidencia la sube quien lo levantó</span>
            }
            <span class="ap-grow"></span>
            @if (acciones().includes('pedir_reapertura')) {
              <!-- [GX.29] El capturista no reabre: PIDE. Quien decide es quien firmó. -->
              <!-- [PGP.122.9] [loading] de pButton sólo pinta (clase p-disabled): no desactiva el botón y con Enter o
                   Espacio se disparaba otra vez. [disabled] además, en cada acción que manda algo al servidor. -->
              <button pButton type="button" class="p-button-outlined" [loading]="ocupado()" [disabled]="ocupado()"
                      (click)="pedirReapertura.emit(p)">Pedir que lo reabran</button>
            } @else {
              @if (acciones().includes('cancelar_como_autoriza')) {
                <!-- [PGP.122.23] DS76: «ya no se quiere» no es un rechazo. Destructiva: texto rojo; el diálogo pide el motivo. -->
                <button pButton type="button" class="p-button-text p-button-danger" [disabled]="ocupado()"
                        (click)="cancelarSolicitud.emit(p)"><i class="pi pi-ban" aria-hidden="true"></i>&nbsp;Cancelar solicitud…</button>
              }
              <button pButton type="button" class="p-button-text" [disabled]="ocupado()"
                      (click)="rechazar.emit(p)">Rechazar</button>
              @if (acciones().includes('aprobar')) {
                <!--
                  [GX.58] «Aprobar» pasó a decir «Revisado» (pedido del usuario, 2026-10-01).
                  ⚠️ Cambia la PALABRA del botón, no lo que hace: sigue llamando a la misma
                  acción y el vale sigue quedando en estado aprobada. Los rótulos de estado
                  («Aprobado · falta ejercer») y el aviso de éxito son otro texto, y se
                  declaran aparte en vez de tocarlos de arrastre.
                -->
                <!-- [PGP.122.9] La firma repite la cifra (forms: «indicate exact amounts on pay buttons»). -->
                <button pButton type="button" [loading]="ocupado()" [disabled]="ocupado()" (click)="emitirAprobacion(p)">
                  {{ provisional() ? 'Revisado como provisional' : 'Revisado' }} · {{ money(p.importe) }}
                </button>
              } @else {
                <button pButton type="button" class="p-button-outlined" [loading]="ocupado()" [disabled]="ocupado()"
                        (click)="comprobar.emit(p)">Dar por comprobado</button>
              }
            }
          </div>
        } @else {
          <!-- [PGP.123] G.UI.1: la frase se acota a la Suite. Un vale validado puede seguir esperando su gasto en
               Kepler (la cola «Esperan a Kepler» de esta misma pantalla), y «no hay nada que decidir» se leía como
               trámite terminado. -->
          <!-- [PGP.123] G-AUD.2 (2026-11-23): la frase salía a todo vale sin acciones para quien mira, también al que espera
               firma (medido: el solicitante leía «ya se resolvió» de un vale que nadie había firmado). Ahora dice a qué espera. -->
          <!-- [PGP.122.23] La cancelada ya no espera nada: lo dice su línea, no «se rechazó». -->
          @if (!p.cancelacion?.cancelada) { <p class="ap-faint vp-cerrado">{{ queEspera() }}</p> }
          <!-- [PGP.122.23] Quien pidió el gasto cancela su solicitud (o pide que la cancelen). Destructiva: texto rojo, sola,
               y el diálogo pide el motivo antes de hacer nada. La pedida o la negada se dicen en una línea. -->
          @if (lineaCancelacion(); as lc) { <p class="ap-faint vp-cerrado" [class.vp-can-neg]="lc.negada">{{ lc.texto }}</p> }
          @if (botonCancelacion(); as b) {
            <button pButton type="button" class="p-button-sm p-button-text p-button-danger vp-can-b" [disabled]="ocupado()"
                    (click)="cancelarSolicitud.emit(p)"><i class="pi pi-ban" aria-hidden="true"></i>&nbsp;{{ b }}…</button>
          }
        }
        @if (acciones().includes('borrar') || acciones().includes('editar')) {
          <!-- [GX.115] Borrar un vale repetido: lejos de las decisiones, en rojo de texto y sin el color de acción
               (Von Restorff). La página decide si se ofrece; el diálogo pide el porqué y el servidor tiene la última palabra. -->
          <div class="vp-borrar">
            @if (acciones().includes('editar')) {
              <!-- [GX.116] Corregir lo que aportó su dueño. A la izquierda y lejos de «Borrar vale»: no comparten color ni lugar. -->
              <button pButton type="button" class="p-button-sm p-button-text vp-editar" [disabled]="ocupado()"
                      (click)="editar.emit(p)">
                <span class="p-button-icon p-button-icon-left pi pi-pencil" aria-hidden="true"></span>
                <span class="p-button-label">Editar</span></button>
            }
            @if (acciones().includes('borrar')) {
            <button pButton type="button" class="p-button-sm p-button-text p-button-danger" [disabled]="ocupado()"
                    (click)="borrar.emit(p)">
              <span class="p-button-icon p-button-icon-left pi pi-trash" aria-hidden="true"></span>
              <span class="p-button-label">Borrar vale</span></button>
            }
          </div>
        }
        </div>
      </div>
    }
  </app-side-peek>
  `,
  styles: [`
  /* [GX.115] Borrar va solo, al final y separado de las decisiones por un filete. */
  /* [GX.116] «Editar» se va a la izquierda; «Borrar vale» se queda a la derecha. */
  .vp-editar { margin-right: auto; }
  /* [GX.116] Lo que cambió la última edición: el campo, lo de antes tachado y lo de ahora. */
  .vp-editado { display: flex; flex-direction: column; gap: var(--sp-1); margin-top: var(--sp-2); }
  .vp-editado-t { margin: 0; font-size: var(--fs-sm); color: var(--warn-soft-fg); display: flex; align-items: baseline; gap: var(--sp-1); flex-wrap: wrap; }
  .vp-cambios { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; font-size: var(--fs-xs); color: var(--fg-2); }
  /* Angular quita el espacio entre etiquetas: sin margen se leía «Forma de pago:Efectivo». */
  .vp-cambio-campo { color: var(--fg-3); margin-right: var(--sp-1); }
  .vp-cambio-antes { color: var(--fg-3); }
  .vp-cambios .pi { font-size: var(--fs-micro); color: var(--fg-3); margin: 0 var(--sp-1); }
  .vp-borrar { display: flex; justify-content: flex-end; margin-top: var(--sp-4); padding-top: var(--sp-3);
    border-top: 1px solid var(--border-color); }
  /* [GX.51] La nota de «queda abierto», donde estaba la fecha limite. */
  .vp-prov-libre { margin: var(--sp-1) 0 0; font-size: var(--fs-xs); color: var(--fg-3);
    display: flex; align-items: center; gap: var(--sp-1); }
  /* [PGP.79] La solicitud en Kepler: un renglon de identidad y una frase, sin caja (es estado, no documento). */
  .vp-kep { display: flex; flex-direction: column; gap: var(--sp-1); }
  .vp-kep-t { margin: 0; font-size: var(--fs-sm); color: var(--fg-2); }
  .vp-kep-t.bad { color: var(--bad-fg); }
  .vp-cancelar-f { display: flex; flex-direction: column; gap: var(--sp-2); margin-top: var(--sp-3); }
  .vp-cancelar-l { font-weight: 600; color: var(--fg-1); }
  .vp-err { margin: 0; font-size: var(--fs-sm); color: var(--bad-soft-fg); }
  .vp-cancelar-b { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
  /* [PGP.122.23] La negada se lee con peso (no pide nada: sin rojo); el botón, a la izquierda y aparte. */
  .vp-can-neg { color: var(--fg-1); }
  .vp-can-b { align-self: flex-start; }
  .vp-cerrado + .vp-cerrado { padding-top: 0; }
  /* [PGP.123] G.UI.5: el tono del gasto, además de su texto (los -soft-fg pasan AA como texto). */
  .vp-kep-t.ok { color: var(--ok-soft-fg); }
  .vp-kep-t.warn { color: var(--warn-soft-fg); }
  /* [PGP.122] Los renglones que se escriben en Kepler: una lista, no una rejilla (el visor es angosto). */
  .vp-ren { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-1); }
  .vp-ren li { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: var(--sp-2); font-size: var(--fs-sm); }
  .vp-ren-c { color: var(--fg-1); }
  .vp-ren-d { grid-column: 1; color: var(--fg-2); font-size: var(--fs-xs); overflow-wrap: anywhere; }
  .vp-ren-i { grid-column: 2; grid-row: 1; text-align: right; font-variant-numeric: tabular-nums; }
  .vp-ren-a { grid-column: 1 / -1; color: var(--fg-1); font-size: var(--fs-xs); overflow-wrap: anywhere; }
  .vp-linea { overflow-wrap: anywhere; color: var(--fg-1); }
  /* [GX.48] La constancia de autorizacion. Enmarcada: es un documento, no un dato suelto. */
  .vp-aut { border: 1px solid var(--border); border-radius: var(--r-md);
    padding: var(--sp-3); display: flex; flex-direction: column; gap: var(--sp-2); }
  .vp-aut-h { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2);
    flex-wrap: wrap; }
  .vp-aut-doc { font-weight: var(--fw-bold); color: var(--fg-1); }
  .vp-aut-ok { font-size: var(--fs-xs); color: var(--ok-fg, var(--fg-2)); }
  .vp-aut-falta { margin: 0; font-size: var(--fs-xs); color: var(--fg-3);
    display: flex; align-items: flex-start; gap: var(--sp-1); }
  /* ── El vale, completo ──────────────────────────────────────────────────── */
  /* [GX.61] La MISMA escala que la pantalla de aprobacion: este panel es donde de verdad se
     lee el vale antes de firmarlo. Dejarlo chico habria agrandado la lista y no lo que se
     mira para decidir. Alcanza tambien al Expediente y al Historial, que reusan el visor. */
  .vp {
    --fs-nano:  0.6875rem;
    --fs-micro: 0.75rem;
    --fs-xs:    0.8125rem;
    --fs-sm:    0.875rem;
    --fs-body:  0.9375rem;
  }
  .vp { display: flex; flex-direction: column; gap: var(--sp-3); }
  .vp-top { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-3); }
  .vp-imp { font-family: var(--font-mono); font-variant-numeric: tabular-nums;
    font-size: var(--fs-h1); font-weight: var(--fw-bold); line-height: 1.1; }
  .vp-prov { font-size: var(--fs-sm); color: var(--fg-2); }
  .vp-con { font-size: var(--fs-sm); color: var(--fg-1); margin: 0; }
  .vp-datos { display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: var(--sp-2) var(--sp-4);
    margin: 0; padding: var(--sp-3); background: var(--layout-bg); border-radius: var(--r-md); }
  .vp-datos dt { font-size: var(--fs-micro); text-transform: uppercase; letter-spacing: .05em; color: var(--fg-3); }
  .vp-datos dd { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
  .vp-mono { font-family: var(--font-mono); }
  /* [PGP.122.12] De dónde sale el departamento de la solicitud nacida en la Suite, antes de firmar. */
  .vp-dep-suite { display: block; font-size: var(--fs-xs); color: var(--fg-2); }
  .vp-nota { font-size: var(--fs-sm); color: var(--fg-2); font-style: italic; margin: 0; }
  /* [PGP.123] G.UI.8: --warn-fg como texto sobre blanco da 2.15:1; el -soft-fg pasa AA. */
  .vp-nota.warn { color: var(--warn-soft-fg); font-style: normal; }
  .vp-nota.bad { color: var(--bad-fg); font-style: normal; }
  .vp-h-row { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2);
    margin: var(--sp-2) 0 0; }
  .vp-h-row .vp-h { margin: 0; }
  /* [GX.87] El porqué de la evidencia adicional, pegado a su rótulo. */
  .vp-doc-nota { display: block; color: var(--fg-3); }
  .vp-h { font-size: var(--fs-micro); text-transform: uppercase; letter-spacing: .05em;
    color: var(--fg-3); margin: var(--sp-2) 0 0; }
  .vp-sin { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2);
    padding: var(--sp-4); border: 1px dashed var(--border-color); border-radius: var(--r-md); }
  /* [GX.99] Las miniaturas de la evidencia. */
  /* Lado a lado y del alto de una pantalla de panel: todo se ve de un vistazo, sin scroll. */
  .vp-minis { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); gap: var(--sp-2); }
  .vp-mini { display: flex; flex-direction: column; min-width: 0; gap: 4px; padding: var(--sp-1); text-align: left; cursor: pointer;
    border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); font: inherit; color: var(--fg-1); }
  .vp-mini:hover { border-color: var(--action); }
  .vp-mini:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
  .vp-mini-img { position: relative; height: clamp(10rem, calc(100vh - 39rem), 24rem); display: grid; place-items: center; background: var(--layout-bg);
    border-radius: var(--r-sm); overflow: hidden; color: var(--fg-3); }
  .vp-mini-img-pdf { height: clamp(14rem, 45dvh, 24rem); }
  /* contain: el archivo ENTERO, sin recortar. */
  .vp-mini-img img { width: 100%; height: 100%; object-fit: contain; }
  .vp-mini-img iframe { width: 100%; height: 100%; border: 0; pointer-events: none; background: var(--card-bg); }
  .vp-mini-ver { position: absolute; top: var(--sp-1); right: var(--sp-1); width: 1.75rem; height: 1.75rem; border-radius: var(--r-sm);
    display: grid; place-items: center; background: var(--card-bg); color: var(--fg-2); border: 1px solid var(--border-color); }
  .vp-mini:hover .vp-mini-ver { color: var(--action); border-color: var(--action); }
  .vp-mini-img .pi { font-size: 1.8rem; }
  .vp-mini-pdf { display: grid; width: 100%; height: 100%; place-items: center; }
  .vp-mini-t { font-size: var(--fs-xs); }
  .vp-mini .vp-doc-nota { font-size: var(--fs-nano); line-height: 1.3; }
  .vp-mini-ayuda { margin: 0; font-size: var(--fs-xs); color: var(--fg-3); }
  .vp-deps { margin: 0; padding-left: 1rem; }
  .vp-doc { margin: 0; border: 1px solid var(--border-color); border-radius: var(--r-md); overflow: hidden; }
  .vp-doc figcaption { display: flex; align-items: center; justify-content: space-between;
    gap: var(--sp-2); padding: 6px var(--sp-3); background: var(--layout-bg);
    font-size: var(--fs-xs); color: var(--fg-2); }
  .vp-doc figcaption a { font-size: var(--fs-xs); }
  .vp-doc img { display: block; width: 100%; height: auto; background: var(--layout-bg); }
  .vp-doc iframe { display: block; width: 100%; height: 62vh; border: 0; background: var(--layout-bg); }
  .vp-fallo { font-size: var(--fs-xs); color: var(--warn-soft-fg); padding: var(--sp-1) 0; margin: 0; }
  .vp-otro { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-4);
    font-size: var(--fs-sm); color: var(--fg-2); text-decoration: none; background: var(--layout-bg); }
  .vp-otro:hover { color: var(--action); }
  .vp-otro .pi { font-size: 1.3rem; }
  /* El pie completo se pega abajo: la marca y los botones son UNA sola decisión. */
  .vp-pie { position: sticky; bottom: 0; margin-top: var(--sp-2); padding-top: var(--sp-2);
    display: flex; flex-direction: column; gap: var(--sp-2); background: var(--card-bg);
    border-top: 1px solid var(--c-divider); }
  .vp-act { display: flex; align-items: center; gap: var(--sp-2); padding-bottom: var(--sp-2); }
  .vp-cerrado { padding: var(--sp-2) 0; margin: 0; }
  .vp-prov-chk { display: flex; align-items: flex-start; gap: var(--sp-2); font-size: var(--fs-sm);
    color: var(--fg-1); cursor: pointer; padding: var(--sp-2) var(--sp-3);
    background: var(--layout-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); }
  .vp-prov-chk input { margin-top: 2px; }
  .vp-prov-fecha { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2);
    font-size: var(--fs-sm); color: var(--fg-2); padding: 0 var(--sp-3);
    margin-top: calc(var(--sp-2) * -1); }
  .vp-prov-fecha input { font: inherit; color: var(--fg-1); background: var(--card-bg);
    border: 1px solid var(--border-color); border-radius: var(--r-sm); padding: 4px 8px; }

  @media (max-width: 48rem) { .vp-datos { grid-template-columns: 1fr; } }

  /* [PGP.123] G-RED.1 — La ruta del vale. A lo ancho, una columna por paso con su línea; angosta, apilada (container
     query sobre el panel, no sobre la ventana: el panel cambia de ancho con el menú abierto).
     G-PAG.1 (2026-11-30): con el paso «Pago» son SEIS columnas, y a 45rem (el ancho habitual del panel) cada una
     quedaba en ~7rem — el texto del pago («Pagado · XD2601-0000113 · 05/11/26») no cabe. Por eso el umbral de apilado
     subió de 40rem a 52rem: debajo de eso la ruta va en vertical, que es donde sí se lee. */
  .vp-ruta-w { container-type: inline-size; }
  .vp-ruta { list-style: none; margin: 0; padding: 0; display: grid; grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr); gap: var(--sp-3); }
  .vp-paso { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 2px;
    min-width: 0; padding-top: 1.875rem; }
  /* La línea que une un paso con el siguiente: llena (oscura) si este paso ya se hizo. */
  .vp-paso::before { content: ''; position: absolute; top: .6875rem; left: 1.625rem; right: calc(-1 * var(--sp-3) + .25rem);
    height: 2px; background: var(--border-color); }
  .vp-paso:last-child::before { display: none; }
  .vp-paso[data-estado='hecho']::before { background: var(--fg-1); }
  .vp-paso-m { position: absolute; top: 0; left: 0; width: 1.375rem; height: 1.375rem; border-radius: 50%;
    display: grid; place-items: center; box-sizing: border-box; border: 2px solid var(--fg-3);
    background: var(--card-bg); color: var(--fg-3); }
  .vp-paso-m .pi { font-size: .6875rem; font-weight: 700; }
  .vp-paso[data-estado='hecho'] .vp-paso-m { background: var(--fg-1); border-color: var(--fg-1); color: var(--card-bg); }
  /* El paso actual es el ÚNICO con color de acción y además es más grande: el tamaño lo distingue sin color. */
  .vp-paso[data-estado='actual'] .vp-paso-m { width: 1.625rem; height: 1.625rem; top: -.125rem;
    background: var(--action); border-color: var(--action); color: var(--action-ink); }
  .vp-paso[data-estado='mal'] .vp-paso-m { background: var(--bad-soft-bg); border-color: var(--bad-soft-fg); color: var(--bad-soft-fg); }
  .vp-paso[data-estado='no_aplica'] .vp-paso-m,
  .vp-paso[data-estado='sin_medir'] .vp-paso-m { border-style: dashed; }
  .vp-paso-n { font-size: var(--fs-sm); font-weight: 600; color: var(--fg-1); }
  .vp-paso[data-estado='pendiente'] .vp-paso-n, .vp-paso[data-estado='no_aplica'] .vp-paso-n { color: var(--fg-2); }
  .vp-paso-t { font-size: var(--fs-xs); color: var(--fg-2); overflow-wrap: anywhere; }
  .vp-paso[data-estado='mal'] .vp-paso-t { color: var(--bad-soft-fg); }
  .vp-paso-acc { margin-top: var(--sp-1); }
  .vp-paso-ir { margin-top: 2px; padding: 2px 0; border: 0; background: none; font: inherit; font-size: var(--fs-xs);
    color: var(--fg-1); text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
  .vp-paso-ir:hover { color: var(--action); }
  .vp-paso-ir:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: 2px; }
  .vp-h[tabindex='-1']:focus { outline: none; }
  .vp-h[tabindex='-1']:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
  @container (max-width: 52rem) {
    .vp-ruta { grid-auto-flow: row; grid-auto-columns: auto; gap: var(--sp-2); }
    .vp-paso { padding-top: 0; padding-left: 2.25rem; min-height: 1.75rem; }
    .vp-paso::before { top: 1.5rem; bottom: calc(-1 * var(--sp-2)); left: .625rem; right: auto; width: 2px; height: auto; }
  }
  @media (pointer: coarse) { .vp-paso-ir, .vp-paso-acc { min-height: 44px; } }
  `],
})
export class ValeGastoPeekComponent {
  /** `[GX.68]` La sucursal del vale se nombra con clave + nombre (`02 La Piedad Abastos`). */
  readonly branchLabel = branchLabel;
  private readonly sanitizer = inject(DomSanitizer);
  private readonly host = inject(ElementRef);

  readonly open = model(false);
  /** El expediente a mostrar. `null` = no hay nada que ver. */
  readonly vale = input<ValeGasto | null>(null);
  /** Qué botones ofrece el pie. Vacío = sólo lectura. Lo decide la página. */
  readonly acciones = input<readonly AccionVale[]>([]);
  /** La página está resolviendo algo sobre este vale: los botones se bloquean. */
  readonly ocupado = input(false);
  /**
   * `[PGP.79]` La solicitud de Kepler del vale y qué hizo la Suite al firmar. `null` = la página no
   * la pidió (Expediente, Historial) o todavía no llega: la sección no se pinta.
   */
  readonly kepler = input<KeplerDelVale | null>(null);
  readonly lecturaK = computed(() => {
    const k = this.kepler();
    return k ? lecturaKepler(k, this.vale()?.status ?? '') : null;
  });
  readonly explicacionK = computed(() => {
    const k = this.kepler();
    if (!k) return '';
    const at = k.suite?.at ? new Date(k.suite.at) : null;
    const cuando = at && !Number.isNaN(at.getTime())
      ? at.toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
      : null;
    return explicacionKepler(k, this.vale()?.status ?? '', cuando);
  });
  /**
   * `[PGP.122]` La solicitud que nació en la Suite: lo que se escribe (o escribió) en Kepler —renglones con su
   * cuenta, IVA, total y el documento que la ampara—. `null` = no nació en la Suite, o todavía no llega.
   */
  readonly solicitudSuite = input<DetalleDeLaSolicitud | null>(null);
  /** `[PGP.122.17]` El activo de un renglón en una línea: qué es, cuántas unidades (y de cuánto cada una) y dónde. */
  readonly activoTexto = activoEnUnaLinea;
  /** `[PGP.122.19]` El periodo de un impuesto como lo lee Contabilidad: `YYYY-MM` → «MM/AAAA». */
  periodoTexto(p: string | null | undefined): string { const m = /^(\d{4})-(\d{2})$/.exec(String(p ?? '')); return m ? `${m[2]}/${m[1]}` : 'sin dato'; }
  /** `[PGP.122]` La página ofrece «Reintentar en Kepler» (sólo donde se puede: Aprobación exige COMPROBAR). */
  readonly puedeReintentar = input(false);
  /** Sólo una solicitud de la Suite YA firmada cuya escritura se atoró, espera o Kepler rechazó. */
  readonly reintentable = computed(() => {
    const st = this.kepler()?.nace_en_la_suite?.status ?? '';
    return ['stuck', 'rejected_by_kepler', 'pending', 'retry'].includes(st) && ['aprobada', 'validada', 'revision'].includes(this.vale()?.status ?? '');
  });
  readonly reintentarKepler = output<string>();
  /**
   * `[PGP.122.6]` Las sucursales donde se puede cancelar desde la Suite una solicitud CAPTURADA en Kepler (interruptor
   * `cancela_solicitud_gasto`). Vacío = en ninguna: sólo se ofrece la F3 (la que nació en la Suite).
   */
  readonly cancelaSucursales = input<readonly string[]>([]);
  /**
   * `[PGP.122]` F3 (DS40): solicitud de la Suite ya escrita en Kepler, con el vale firmado: se puede cancelar allá.
   * `[PGP.122.6]` También la capturada en Kepler: en A o N (lo que Kepler deja cancelar), con el vale vivo y en una
   * sucursal encendida. El gasto vivo no se ve aquí: lo decide el servidor contra Kepler y, si lo hay, lo dice.
   */
  readonly cancelable = computed(() => {
    const k = this.kepler();
    const v = this.vale();
    // `[PGP.123]` G-AUD.19: con el gasto escrito, Kepler no deja cancelar la solicitud: no se ofrece.
    if (this.gastoEscrito()) return false;
    if (k?.nace_en_la_suite) {
      return ['written', 'seen_in_ods'].includes(k.nace_en_la_suite.status ?? '') && ['aprobada', 'validada', 'revision'].includes(v?.status ?? '');
    }
    return !!k?.solicitud && ['A', 'N'].includes(k.estado ?? '') && ['recibida', 'aprobada', 'validada', 'revision'].includes(v?.status ?? '')
      && !!v?.sucursal && this.cancelaSucursales().includes(v.sucursal);
  });
  readonly cancelarKepler = output<{ id: string; motivo: string }>();
  /** El vale cuyo motivo de cancelación está abierto: al abrir otro vale, el formulario no lo sigue. */
  readonly cancelandoId = signal<string | null>(null);
  readonly motivoCancelar = signal('');
  readonly motivoMin = 10;
  /** `[PGP.122.9]` El motivo se marca corto sólo después de salir del campo o de intentar cancelar. */
  readonly motivoTocado = signal(false);
  readonly motivoCorto = computed(() => this.motivoTocado() && this.motivoCancelar().trim().length < this.motivoMin);
  abrirCancelar(id: string): void {
    this.motivoCancelar.set('');
    this.motivoTocado.set(false);
    this.cancelandoId.set(id);
    setTimeout(() => (document.getElementById('vp-cancelar-m') as HTMLTextAreaElement | null)?.focus(), 0);
  }
  confirmarCancelar(id: string): void {
    if (this.ocupado()) return;
    const motivo = this.motivoCancelar().trim();
    if (motivo.length < this.motivoMin) {
      this.motivoTocado.set(true);
      (document.getElementById('vp-cancelar-m') as HTMLTextAreaElement | null)?.focus();
      return;
    }
    // [PGP.122.9] El formulario NO se quita aquí (eso tiraba el foco a <body> dentro del panel): se queda deshabilitado
    // mientras Kepler contesta; si cancela, el vale cambia y el formulario se va solo; si no, el motivo sigue escrito.
    this.cancelarKepler.emit({ id, motivo });
  }
  /**
   * `[PGP.123]` G.UI.5 — El gasto (X-A-10) del vale, de la cola de comprobación. `undefined` = la página no lo tiene
   * (el vale no espera su gasto): el eslabón no se pinta. `null` = espera su gasto, pero no se pudo calcular qué le
   * falta: se DICE, no se calla.
   */
  readonly gastoKepler = input<ComprobacionEnLaCola | null | undefined>(undefined);
  /** La página ofrece «Escribir / Reintentar el gasto» (Aprobación, que exige COMPROBAR, igual que el servidor). */
  readonly puedeReintentarGasto = input(false);
  readonly reintentarGasto = output<string>();
  /**
   * `[PGP.123]` G-AUD.16 (2026-11-23) — El gasto del vale cuando la página no lo trae: el panel lo pide él mismo para un
   * vale validado. Antes el bloque sólo salía abierto desde «Esperan a Kepler», y el vale comprobado no decía su X-A-10
   * ni su póliza en ningún otro lado. `undefined` = no se pidió (o no aplica); `null` = se pidió y no se pudo calcular.
   */
  readonly gastoPropio = signal<ComprobacionEnLaCola | null | undefined>(undefined);
  private readonly comprobaciones = ((): ComprobacionesService | null => {
    // El panel vive en pruebas sin HttpClient: sin servicio, sólo no pide (lo que no se midió no se dibuja).
    try { return inject(ComprobacionesService); } catch { return null; }
  })();
  private pedidoGasto: Subscription | null = null;
  /** Lo que el panel muestra del gasto: el de la página manda; si no lo trae, el pedido aquí. */
  readonly gastoVisto = computed(() => {
    const g = this.gastoKepler();
    return g !== undefined ? g : this.gastoPropio();
  });
  readonly lineaG = computed(() => {
    const g = this.gastoVisto();
    return g === undefined ? null : lineaDelGasto(g);
  });
  /** Sólo si la Suite lo escribiría (listo, base abierta) y no hay gasto escrito: si no, el botón repetiría el motivo. */
  readonly escribibleG = computed(() => puedeEscribirseYa(this.gastoVisto()));
  /** G-AUD.14 — Kepler canceló el gasto y hoy se escribiría de nuevo: se ofrece aparte, con confirmación. */
  readonly otraVezG = computed(() => pideGenerarOtraVez(this.gastoVisto()));
  readonly confirmandoOtraVez = signal(false);
  /** G-AUD.19 — El gasto ya está en Kepler: la solicitud no se cancela desde aquí (Kepler lo rechazaría). */
  readonly gastoEscrito = computed(() => {
    const e = this.gastoVisto()?.gasto;
    return !!e?.folio && e.status !== 'cancelled';
  });

  /**
   * `[PGP.123]` G-RED.1 — Dónde subir el comprobante, si quien mira es quien lo pidió (Mis gastos). `null` = esta
   * página no lo ofrece: el paso dice a quién le toca, sin botón.
   */
  readonly subirComprobante = input<{ folio: string | null; sucursal: string | null } | null>(null);
  /** G-RED.1 — Los pasos del vale, con lo que el panel ya tiene (ver `ruta-del-vale.ts`). */
  readonly ruta = computed(() => rutaDelVale(this.vale(), this.kepler(), this.gastoVisto()));
  readonly actual = computed(() => pasoActual(this.ruta()));
  estadoPaso(e: EstadoDelPaso): string { return ESTADO_DEL_PASO_TEXTO[e]; }
  /** Forma distinta por estado: el color nunca va solo. Pendiente = círculo hueco, sin ícono. */
  iconoPaso(e: EstadoDelPaso): string | null {
    switch (e) {
      case 'hecho': return 'pi-check';
      case 'actual': return 'pi-arrow-right';
      case 'mal': return 'pi-times';
      case 'no_aplica': return 'pi-minus';
      case 'sin_medir': return 'pi-question';
      default: return null;
    }
  }
  /** El enlace «Ver …» sólo si su sección está pintada en este panel (la solicitud sólo viaja desde Aprobación). */
  haySeccion(s: SeccionDelPaso): boolean {
    if (s === 'kepler') return !!this.kepler();
    if (s === 'gasto') return !!this.lineaG();
    return s === 'evidencia';
  }
  textoIr(s: SeccionDelPaso): string {
    return s === 'kepler' ? 'Ver la solicitud' : s === 'gasto' ? 'Ver el gasto' : 'Ver el comprobante';
  }
  /**
   * Lleva a la sección y le pasa el foco al título (modern-web-guidance, accessibility: el destino de un salto es su
   * primer elemento con `tabindex="-1"`). Sin animación si la persona pidió menos movimiento.
   */
  irA(s: SeccionDelPaso): void {
    // Dentro de ESTE panel, no en todo el documento: dos páginas abiertas no se roban el destino.
    const h = s ? (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>(`#vp-sec-${s}`) : null;
    if (!h) return;
    const quieto = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
    h.scrollIntoView?.({ block: 'start', behavior: quieto ? 'auto' : 'smooth' });
    h.focus({ preventScroll: true });
  }

  /** `[PGP.123]` G-AUD.2 — Lo que se dice al pie cuando quien mira no tiene nada que decidir: a qué espera el vale. */
  readonly queEspera = computed(() => {
    const p = this.vale();
    switch (p?.status) {
      case 'recibida': return 'Espera la firma de quien aprueba gastos.';
      // G-RED.1b: por contrato de `approve`, `aprobada` es siempre «falta el comprobante». Las banderas no viajan en `/mine`
      // y con ellas ausentes esto decía «espera que se cierre» mientras la ruta decía «falta subir el comprobante».
      case 'aprobada': return 'Espera el comprobante de quien lo pidió.';
      case 'revision': return 'Espera que Finanzas revise el comprobante.';
      case 'rechazada': return 'Se rechazó: aquí no hay nada que decidir.';
      default: {
        // G-RED.1: con el gasto pendiente o con problema, «nada que decidir» contradecía a la ruta de arriba.
        if (this.actual()?.clave === 'gasto') {
          const quien = this.lineaG()?.quien;
          return `En la Suite ya se cerró; falta el gasto en Kepler${quien ? `: le toca a ${quien}` : ''}.`;
        }
        // G-PAG.1: y con el cargo abierto tampoco está todo resuelto — falta que salga el dinero, y lo hace Finanzas.
        if (this.actual()?.clave === 'pago') return 'En la Suite ya se cerró y Kepler tiene el gasto; falta el pago, que hace Finanzas.';
        return 'En la Suite ya se resolvió: aquí no hay nada que decidir.';
      }
    }
  });

  /** `[GX.30]` Aprobar viaja con la marca: ver `AprobacionVale`. */
  readonly aprobar = output<AprobacionVale>();
  readonly comprobar = output<ValeGasto>();
  readonly rechazar = output<ValeGasto>();
  /** `[GX.29]` El capturista pide la reapertura. La página se encarga del motivo. */
  readonly pedirReapertura = output<ValeGasto>();
  /** `[GX.87]` Sumar evidencia. La página abre el diálogo y vuelve a pedir el detalle. */
  readonly agregarEvidencia = output<ValeGasto>();
  /** `[PGP.122.23]` Cancelar la solicitud. La página abre el diálogo del motivo y vuelve a pedir la lista. */
  readonly cancelarSolicitud = output<ValeGasto>();
  /** `[GX.115]` Borrar el vale repetido. La página abre el diálogo del porqué. */
  readonly borrar = output<ValeGasto>();
  /** `[GX.116]` Corregir el vale (su dueño, mientras nadie lo aprueba). La página abre el diálogo y recarga. */
  readonly editar = output<ValeGasto>();

  /**
   * `[GX.87]` Las acciones que DECIDEN sobre el vale (las del pie). Agregar evidencia no
   * cuenta: sin este filtro, un vale que sólo ofrece «Agregar evidencia» pintaba el pie de
   * decisión con un «Rechazar» que nadie le ofreció. `[PGP.122.23]` Cancelar la solicitud tampoco: es de quien la pidió. Y
   * la de quien autoriza (DS76) acompaña a una decisión, no la abre: sola, el pie pintaría un «Rechazar» que nadie ofreció.
   */
  readonly decisiones = computed(() => this.acciones().filter((a) => a !== 'agregar_evidencia' && a !== 'cancelar_solicitud' && a !== 'cancelar_como_autoriza' && a !== 'borrar' && a !== 'editar'));
  /** `[PGP.122.23]` Lo que se dice de la cancelación y el botón, sólo donde la página la ofrece. */
  readonly lineaCancelacion = computed(() =>
    (this.acciones().includes('cancelar_solicitud') ? lineaDeCancelacion(this.vale()?.cancelacion) : null));
  readonly botonCancelacion = computed(() =>
    (this.acciones().includes('cancelar_solicitud') ? botonDeCancelacion(this.vale()?.cancelacion) : null));
  readonly puedeAgregarEvidencia = computed(() =>
    this.acciones().includes('agregar_evidencia') && aceptaEvidenciaAdicional(this.vale()?.status));

  /** `[GX.30]` La marca, mientras se mira ESTE vale. Se limpia al abrir otro (ver abajo). */
  readonly provisional = signal(false);
  /** `[GX.51]` Se conserva en null: la fecha limite se retiro, el campo del contrato no. */
  readonly esperado = signal('');

  constructor() {
    // (!) Sin esto la marca se PEGA de un vale al siguiente: quien aprueba uno con
    // prefactura y abre el de al lado se lo encuentra tildado, y firma una deuda
    // documental que nunca declaró. Se limpia cuando cambia el expediente.
    effect(() => {
      this.vale();
      this.provisional.set(false);
      this.esperado.set('');
      // `[GX.99]` El visor grande es del vale que se miraba: al cambiar de vale se cierra.
      this.visorAbierto.set(false);
      this.visorIndice.set(0);
      this.confirmandoOtraVez.set(false);
    }, { allowSignalWrites: true });
    // `[PGP.123]` G-AUD.16 — Vale validado sin gasto de la página: se pide aquí. Al cambiar de vale, el pedido anterior se
    // suelta (su respuesta ya no es de este vale).
    effect(() => {
      const v = this.vale();
      const dePagina = this.gastoKepler();
      this.pedidoGasto?.unsubscribe();
      this.pedidoGasto = null;
      this.gastoPropio.set(undefined);
      const svc = this.comprobaciones;
      if (!v?.id || v.status !== 'validada' || dePagina !== undefined || typeof svc?.gastoKepler !== 'function') return;
      this.pedidoGasto = svc.gastoKepler(v.id).subscribe({
        next: (g) => this.gastoPropio.set(g ?? null),
        error: () => this.gastoPropio.set(null),
      });
    }, { allowSignalWrites: true });
  }

  marcarProvisional(e: Event): void {
    this.provisional.set((e.target as HTMLInputElement)?.checked === true);
  }

  /** `[PGP.122.19]` La solicitud es un impuesto: su documento es el formato de la autoridad (DS67). */
  readonly esFormatoDePago = computed(() => this.solicitudSuite()?.documento.tipo === 'formato_pago');

  emitirAprobacion(vale: ValeGasto): void {
    this.aprobar.emit({
      vale,
      // [PGP.122.19] Un impuesto se firma debiendo el recibo del banco (DS67): la columna lo dice igual que nació, en vez
      // de quedar en `false` porque nadie tocó una casilla que no aplica (la deuda ya la sostenía el rol del archivo).
      provisional: this.provisional() || this.esFormatoDePago(),
      // `[GX.51]` Siempre `null`: ya no hay fecha limite que mandar. El campo se conserva en
      // el contrato porque hay expedientes viejos que la tienen, y borrarla del tipo los
      // volveria ilegibles.
      comprobante_esperado_at: null,
    });
  }

  /** Las urls que el navegador no pudo pintar. Ver `fallo()`. */
  private readonly fallidosSet = signal<ReadonlySet<string>>(new Set());
  readonly fallidos = this.fallidosSet.asReadonly();

  subtituloPeek(): string {
    const p = this.vale();
    if (!p) return '';
    // `[GX.98]` El departamento de Kepler (el de más importe). El capturado dice «Sucursal NN».
    const deps = p.departamentos;
    // G-AUD.1: sin departamentos de la página, el subtítulo dice sólo el folio (antes, la persona como si fuera el área).
    if (deps === undefined) return p.folio_solicitud || 'sin folio';
    const dep = deps?.length ? (deps.length > 1 ? `${this.nombreDep(deps[0])} y ${deps.length - 1} más` : this.nombreDep(deps[0]))
      : this.depVacio(p);
    return `${p.folio_solicitud || 'sin folio'} · ${dep}`;
  }

  /**
   * `[PGP.123]` G-AUD.17 (2026-11-23) — El departamento vacío, dicho sin afirmar una ausencia que no es. Medido: el vale
   * que la Suite acababa de escribir decía «sin departamento en Kepler» con «depto. 1-03-54-00» en el mismo panel: la
   * réplica todavía no traía el renglón. Lo que escribió la Suite se dice «todavía no se lee en la réplica».
   */
  depVacio(p: ValeGasto): string {
    if (!p.folio_solicitud) return 'aún no está en Kepler (se escribe al firmarse)';
    return this.kepler()?.nace_en_la_suite ? 'todavía no se lee en la réplica' : 'sin departamento en Kepler';
  }

  readonly docs = computed<DocDelExpediente[]>(() => {
    const p = this.vale();
    if (!p) return [];
    return (p.files ?? []).filter((f: ProofFile) => f?.url).map((f: ProofFile) => {
      const role = String(f.role ?? '');
      const isPdf = f.kind === 'pdf' || /\.pdf(\?|$)/i.test(f.url);
      const incrustarPdf = isPdf ? puedeIncrustarPdf() : undefined;
      // El almacenamiento nuevo conserva la llave tanto en public_id como en la URL sin firmar.
      const llave = f.public_id ?? f.url;
      // ⚠️ `kind` sólo dice 'otro' desde `[GX.33]`. Los adjuntos ANTERIORES lo traen como
      // 'image' aunque no lo fueran, así que para ésos sigue valiendo el `(error)` del
      // `<img>`: se pinta el fallo, no se los da por perdidos.
      const esOtro = f.kind === 'otro';
      return {
        role,
        // [PGP.122.19] En un impuesto el documento previo no es una cotización: es el formato de pago de la autoridad.
        label: role === 'cotizacion' && this.solicitudSuite()?.documento.tipo === 'formato_pago' ? 'Formato de pago de la autoridad' : ARCHIVO_LABEL[role] ?? role ?? 'Archivo',
        url: f.url,
        isPdf,
        incrustarPdf,
        pdf: incrustarPdf === false ? {
          url: f.url,
          urlApi: urlPdfDelVale(p.id, llave),
          nombre: f.name || 'Comprobante.pdf',
        } : undefined,
        esOtro,
        safeUrl: isPdf ? this.sanitizer.bypassSecurityTrustResourceUrl(f.url) : null,
        // `[GX.99]` La vista del panel: la página entera ajustada, sin barras ni panel lateral del lector.
        safeUrlVista: isPdf ? this.sanitizer.bypassSecurityTrustResourceUrl(`${f.url.split('#')[0]}#view=Fit&toolbar=0&navpanes=0&scrollbar=0`) : null,
        nota: esEvidenciaAdicional(f) ? notaAdicional(f) : null,
      };
    });
  });

  /** `[GX.99]` El visor grande: abierto o no, y en qué archivo. Se cierra solo al cambiar de vale. */
  readonly visorAbierto = signal(false);
  readonly visorIndice = signal(0);
  verEvidencia(i: number): void {
    this.visorIndice.set(i);
    this.visorAbierto.set(true);
  }

  nombreDep(d: DepartamentoDelVale): string { return d.nombre ?? d.clave; }

  /** Que el navegador no pueda pintarlo NO es que el archivo no exista: se dice cuál de las dos. */
  fallo(url: string): void {
    this.fallidosSet.update((s) => new Set(s).add(url));
  }

  /**
   * La fecha ISO como `Date` **local**, para que el pipe no corra el día.
   *
   * ⚠️ `new Date('2026-09-25')` es medianoche **UTC**, y en México (−06:00) eso es el 24 a las
   * 18:00 — el pipe imprimiría «24 sep». Se usa el helper compartido del repo.
   */
  diaLocal(iso: string | null | undefined): Date | null { return parseLocalDate(iso); }

  money(v: number | null | undefined): string {
    return (Number(v ?? 0) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 });
  }

  formaPago(id: string): string { return FORMA_PAGO_LABEL[id] ?? id; }
  /** `[GX.116]` El nombre del campo editado, como lo dice el contrato. */
  campoEditado(c: CampoEditable): string { return CAMPO_EDITADO_LABEL[c] ?? c; }
  /** `[GX.74]` Varios renglones de detalle (dos tarjetas, dos referencias) en una línea. */
  readonly detallePago = detallesParaMostrar;
  estado(s: string): string { return ESTADO_LABEL[s] ?? s; }
  /** El tipo de gasto en palabras. Sin la clave cruda: `no_fiscal_comprobable` es cómo se
   *  guarda, no cómo se dice. */
  tipoGasto(c: string): string { return CLASIFICACION_LABEL[c as ExpenseClasificacion] ?? c; }
}

/**
 * `[GX.87]` «por qué · quién · cuándo» de una evidencia adicional. Lo que no vino se omite:
 * un expediente viejo sin autor no se pinta como si alguien sin nombre lo hubiera subido.
 */
export function notaAdicional(f: ProofFile): string {
  const cuando = f.agregado_at ? new Date(f.agregado_at) : null;
  const fecha = cuando && !Number.isNaN(cuando.getTime())
    ? cuando.toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
    : null;
  return [f.motivo ? `«${f.motivo}»` : null, f.agregado_por || null, fecha].filter(Boolean).join(' · ');
}
