import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService, type MenuItem } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { DialogModule } from 'primeng/dialog';
import { MenuModule } from 'primeng/menu';
import {
  aisleOrder,
  describeLocationCode,
  FIXTURE_KINDS,
  FIXTURE_KINDS as FORMAS,
  largoDeCara,
  RACKS_DE_CARA,
  racksDeLaCara,
  LOCATION_KINDS,
  LOCATION_LEVEL_MAX,
  caraColocada,
  nombreDeCara,
  nombrePieza,
  CARAS_POR_MUEBLE_MAX,
  parseLocationCode,
  rackFace,
  rackDeEnfrenteEnElPlano,
  racksPorPieza,
  type ActividadResponse,
  type FixtureActivity,
  TRAMOS_DE_ACTIVIDAD,
  tramoDeActividad,
  type CroquisResponse,
  type CaraBody,
  type PiezaBody,
  type FixtureFace,
  type FixtureKind,
  type RacksDeCara,
  type LocationKind,
  type LocationZone,
  type RackFace,
  type RetirarPiezaResult,
  type AltaDePiezaResult,
  type ProductLocationRow,
  type ProductLocationsList,
  type WarehouseFixture,
  type WarehouseLocationRow,
  type WarehouseLocationsResponse,
} from '@megadulces/contracts';
import { Permission } from '../../../core/constants/permissions';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { UbicacionesCapturaComponent } from './ubicaciones-captura.component';
import { UbicacionesCarretasComponent } from './ubicaciones-carretas.component';
import { almacenPreferido, elegirAlmacen, guardarAlmacenPreferido, rolloRecordado } from '../shared/almacen-preferido';
import { AndenCartelComponent, type CartelUbicacion, type FormatoCartel } from '../anden/components/anden-cartel.component';
import { ROLLO_POR_OMISION, type RolloAmarillo } from '../anden/etiqueta-ubicacion';
import { UbicacionesEtiquetasNivelComponent } from '../components/ubicaciones-etiquetas-nivel.component';
import { UbicacionesTipoInventarioComponent } from '../components/ubicaciones-tipo-inventario.component';
import { UbicacionesBajaComponent } from '../components/ubicaciones-baja.component';
import type { Alcance, UbicacionDelAlcance } from '../components/ubicaciones-baja.logica';
import { UbicacionesRevisionMapaComponent } from '../components/ubicaciones-revision-mapa.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { DevolverFocoDirective } from '../../../shared/directives/devolver-foco.directive';
import { avisoDeTope } from '../components/ubicaciones-contenido.logica';
import { alturaDeCara, techoDeVolumen, fraccionDeAlto, avisoDelVolumen, avisoDeOrientacion, rielesDelMueble, type AlturaDeCara } from '../croquis/volumen.logica';
import { numerarFrentes, frentesEnOrden, moverFoco } from '../croquis/navegacion.logica';
import { carasDelDibujo, planoDelMapa, teclaEnLaCara, type CaraEnElMapa, type CorteDelHueco, type LugarEnElDibujo, type RotuloDeCorredor } from '../croquis/plano-mapa.logica';
import { PlanoEditorComponent } from '../croquis/plano-editor.component';
import { motivoHttp } from '../shared/http-motivo';

/**
 * `[UB.PL.23]` Un frente **que el dibujo saca en botones**. Un frente sin racks (el de los pares de
 * un pasillo con un solo rack) se dibuja vacío, así que no entra en el recorrido de las flechas.
 */
const conRacks = (f: Fila) => f.celdas.length > 0;

/** Estado de un rack en el mapa: el más urgente de sus niveles. */
export type EstadoRack = 'bloqueada' | 'contenido' | 'activa' | 'baja' | 'vacio';

export interface Celda {
  rack: number;
  estado: EstadoRack;
  niveles: WarehouseLocationRow[];
  /**
   * `[UB.RF.17]` Productos con lugar asignado en el rack. Es **el número que se pinta**, porque es el
   * único que varía: medido el 2026-11-25, los 75 racks de CEDIS tenían los mismos 5 niveles y los 39 de
   * Padre Hidalgo los mismos 4, así que el mapa dibujaba 75 cuadros idénticos mientras 2 de esos racks ya
   * tenían producto y se veían igual que los otros 37.
   */
  productos: number;
  aria: string;
}
/**
 * `[UB.RF.18]` Un **frente** de un pasillo: el de los nones o el de los pares. Un pasillo es un
 * corredor con dos frentes enfrentados (Edgar, 2026-11-25) y el mapa los dibuja como tales.
 */
export interface Fila {
  pasillo: string;
  cara: RackFace;
  /** Índice en la lista plana de frentes: es con lo que se mueven las flechas. */
  fi: number;
  celdas: Celda[];
}

export interface PasilloMapa {
  pasillo: string;
  /** La columna k son los racks 2k-1 (non) y 2k (par): quedan uno enfrente del otro. */
  columnas: number;
  nones: Fila;
  pares: Fila;
  /**
   * `[UB.RC.2]` Qué mueble es esta letra, según el croquis. `null` mientras el croquis no llegue —
   * entonces se dibuja como lo que casi siempre es, un anaquel.
   */
  tipo: FixtureKind | null;
  /** Cómo se llama en pantalla: «Pasillo D» miente sobre una cabecera, que no es un pasillo. */
  rotulo: string;
  /**
   * `[UB.RC.2]` La pieza de esta letra **no tiene dos frentes**, así que sus racks van en una sola
   * fila y no hay corredor que dibujar. Entonces `nones` lleva TODOS sus racks, en orden, y `pares`
   * queda sin celdas — no se recorre ni se pinta.
   *
   * ⛔ Lo que corrige, medido en prod el 2026-12-21: hay **9 cabeceras** (Padre Hidalgo D, E, F, G,
   * H, J y K; Yurécuaro D y E) y las nueve se dibujaban con los nones arriba, los pares abajo y un
   * corredor en medio que `FIXTURE_KINDS.cabecera.dosFrentes === false` dice que no existe. Una
   * cabecera es la punta de un anaquel: se ve de un solo lado.
   */
  unaCara: boolean;
}

/**
 * `[UB.PL]` Una pieza puesta en el croquis: el mueble, el bloque de racks que le corresponde (si
 * genera ubicaciones) y cómo se dibuja. Una cabecera **no** lleva corredor en medio: es de una cara,
 * y dibujarle dos frentes es dibujar algo que no existe en la tienda.
 */
/** `[UB.PL.11]` Una cara lista para dibujar: su nombre y los racks de SU letra. */
interface CaraDibujable {
  id: string;
  nombre: string;
  frente: Fila | null;
  pasillo: string | null;
  /** `[UB.CR.3.8]` Qué mueble es. Un anaquel y una cabecera no se dibujan igual porque no lo son. */
  tipo: FixtureKind;
  /**
   * `[UB.PL.23]` Posición de ESTE frente en el orden en que el croquis lo dibuja (renglón de arriba
   * abajo, mueble de izquierda a derecha), o `-1` si la cara no guarda códigos. Es con lo que se
   * mueven las flechas: el `fi` de `Fila` ordena los pasillos por letra, que es el orden de la
   * rejilla de abajo y **no** el del dibujo — moverse con él mandaría el foco a otra parte de la
   * tienda que la que se ve debajo del cursor.
   */
  nav: number;
  /** `[UB.PL.26]` R4: dónde va en el dibujo a escala (`croquis/plano-mapa.logica.ts`). */
  lugar: LugarEnElDibujo;
  /** Lo que anuncia el lector: su nombre y, si está de lado, que lo está. */
  aria: string;
  /** La pieza (mueble) de la cara. */
  fixture: string;
}

/** `[UB.PL.26]` R4: el croquis a escala, listo para la rejilla de CSS. */
interface CroquisDibujable {
  filas: number;
  columnas: number;
  /** En orden de lectura, que es el orden de las flechas. */
  caras: CaraDibujable[];
  corredores: RotuloDeCorredor[];
  cortes: CorteDelHueco[];
  /** Caras que se cruzan a media tira y por eso se dibujan una sobre otra: la pantalla lo dice. */
  encimadas: Array<[string, string]>;
}

const ESTADO_LABEL: Record<EstadoRack, string> = {
  bloqueada: 'con un nivel bloqueado',
  contenido: 'con mercancía acomodada',
  activa: 'dada de alta',
  baja: 'dada de baja',
  vacio: 'sin dar de alta',
};

/**
 * `[UB.PL.10]` Una pieza está acomodada cuando tiene **fila y columna**. Las que arma
 * «Configurar el croquis» nacen SIN lugar, así que `hayCroquis()` sigue en falso: por eso ningún
 * aviso sobre ellas puede vivir dentro de esa condición — ahí es una rama muerta.
 * *Medido el 2026-11-26 en prod: 8 piezas armadas en Padre Hidalgo, 0 acomodadas, y la pantalla
 * quedó idéntica; se tocó el botón 6 veces hasta sacar un `ThrottlerException`.*
 */
export function estaAcomodada(p: Pick<WarehouseFixture, 'fila' | 'columna'>): boolean {
  return p.fila != null && p.columna != null;
}

/**
 * `[UB.PL.15]` Los nombres de las caras que todavía **no tienen lugar** en el croquis.
 *
 * ⛔ **Se miran las CARAS, no las piezas**, y la diferencia no es de estilo: desde `[UB.PL.11]` el
 * lugar vive en la cara (`fila` · `columna` · `mira`) y `fixture.fila` quedó como campo viejo.
 * Mirar la pieza hacía que la pantalla afirmara algo **falso** — medido en prod el 2026-11-27, con
 * el croquis de Padre Hidalgo ya dibujado: las dos caras del pasillo B estaban en el dibujo, a la
 * vista, y el aviso de abajo seguía diciendo «Anaquel de pasillo B, sin lugar todavía».
 *
 * ⭐ Una cara sin pieza conocida se **omite** en vez de nombrarse «sin nombre»: es un hueco del
 * dato, y un renglón fantasma en la lista mandaría a buscar un mueble que nadie puede encontrar.
 */
export function nombresDeCarasSinLugar(
  caras: readonly FixtureFace[],
  piezas: readonly WarehouseFixture[],
): string[] {
  return caras
    .filter((c) => !caraColocada(c))
    .map((c) => {
      const p = piezas.find((x) => x.id === c.fixture_id);
      return p ? nombreDeCara(p, c) : null;
    })
    .filter((n): n is string => !!n);
}

/**
 * `[UB.1]` Mapa de ubicaciones (Fase UB, ADR-090).
 *
 * Los pasillos en renglones y los racks en columnas, por zona (bodega / tienda). Cada cuadro es
 * un rack y se pinta con el estado más urgente de sus niveles. Al tocarlo se ven sus niveles. Quien
 * tiene GESTIONAR puede dar de alta una ubicación desde aquí; la captura masiva llega en `[UB.2]`.
 *
 * Lo que no tiene formato nuevo (códigos libres del Andén, como `R-12`) no se esconde: se lista
 * aparte como "código libre", porque sigue existiendo y puede tener mercancía.
 */
/**
 * Un codigo completo mide 5: zona, pasillo, dos de rack y uno de nivel (`[TB][A-Z][01-99][1-9]`).
 */
const LARGO_DE_UN_CODIGO = 5;

/**
 * `[UB.CR.4.5]` Lo que un rack dice cuando el piso se pinta por trabajo. Devuelve **las dos cosas a
 * la vez**: el numero que se ve y lo que el lector anuncia.
 *
 * ⛔ El color NO es el unico portador. Cada cuadro lleva su numero de visitas al dia, asi que en
 * Alto Contraste —donde el degradado se pierde— la cifra sigue ahi. Y lo que no se midio dice «—»,
 * nunca cero: un rack sin productos ubicados no es un rack que no se vende (regla 19).
 */
export function loQueDiceUnRack(
  a: { visitas_90d: number; productos: number } | undefined,
  dias: number,
): { num: string; aria: string; medido: boolean } {
  if (!a || !a.productos || !Number.isFinite(dias) || dias <= 0) {
    return { num: '—', aria: 'sin productos ubicados, no se midió', medido: false };
  }
  const porDia = a.visitas_90d / dias;
  // Menos de una al dia se dice «<1» y no «0»: cero visitas con productos ubicados SI es cero, y
  // esa diferencia es la que decide si un mueble se mueve de lugar.
  const num = a.visitas_90d === 0 ? '0' : porDia < 1 ? '<1' : String(Math.round(porDia));
  const veces = a.visitas_90d === 0 ? 'ninguna venta' : `${num} ventas al día`;
  return { num, aria: `${veces} en ${dias} días`, medido: true };
}

/**
 * `[UB.CR.3.16]` Lo que el lector de pantalla ANUNCIA, que no es lo mismo que lo que se ve. La
 * ayuda del campo se lee con el campo (`aria-describedby`); si ademas fuera region viva, el lector
 * la diria en CADA tecla -- cinco veces por codigo, cuatro de ellas sobre un codigo a medias.
 * Antes de que el codigo este completo no hay veredicto que decir.
 */
export function loQueSeAnuncia(codigo: string, ayuda: string): string {
  return codigo.trim().length >= LARGO_DE_UN_CODIGO ? ayuda : '';
}

/**
 * `[UB.CR.3.18]` Si hay algo tecleado y sin guardar, cerrar el panel o saltar a otro mueble no lo
 * tira solo: se pregunta una vez. Sin panel abierto no hay nada que perder.
 */
/**
 * `[UB.CR.3.19]` Lo que se dice despues de retirar un mueble. Las ubicaciones DADAS DE BAJA que
 * colgaban de el no estorban, pero se declaran: si no se nombran, nadie sabe que quedaron ahi.
 */
export function textoDeRetiro(r: RetirarPiezaResult): string {
  // [UB.PL.20] Desde D-R6.2 el servidor dice cuántas ubicaciones se quedan sin mueble: siguen con su
  // código, y nada más. Un servidor anterior no lo manda, y entonces se dice lo de antes.
  if (r.ubicaciones_sin_mueble !== undefined) {
    const n = r.ubicaciones_sin_mueble;
    const k = r.ubicaciones_de_baja;
    const conCaras = r.caras === 1 ? 'su cara' : 'sus ' + r.caras + ' caras';
    const sueltas = n ? (n === 1 ? ' Su ubicación sigue' : ' Sus ' + n + ' ubicaciones siguen') + ' con su código, sin mueble.' : '';
    const bajas = k ? (k === 1 ? ' También 1 dada de baja' : ' También ' + k + ' dadas de baja') + ' se quedan sin mueble.' : '';
    return r.nombre + ' salió del croquis con ' + conCaras + '.' + sueltas + bajas;
  }
  const caras = r.caras === 1 ? '1 cara' : r.caras + ' caras';
  const baja = r.ubicaciones_de_baja
    ? ' Seguían colgando de él ' + r.ubicaciones_de_baja + ' ubicación(es) dadas de baja, que no se tocaron.'
    : '';
  return r.nombre + ' salió del croquis con sus ' + caras + '.' + baja;
}

/** `[UB.PL.20]` La pregunta antes de retirar: de ubicaciones sólo habla si el mueble las tiene. */
export function textoDeConfirmarRetiro(nombre: string, caras: number, conCodigos: boolean): string {
  const conCaras = caras === 1 ? 'su cara' : 'sus ' + caras + ' caras';
  return 'Se retira ' + nombre + ' del croquis con ' + conCaras + '.' + (conCodigos ? ' Sus ubicaciones se quedan con su código, sin mueble.' : '');
}

export function hayQueAvisarDelBorrador(borrador: object, panelAbierto: boolean): boolean {
  return panelAbierto && Object.keys(borrador).length > 0;
}

/**
 * `[UB.CR.4]` **Cuánto falta del plano, dicho arriba y no enterrado en la bandeja del acomodador.**
 *
 * Medido en prod el 2026-12-10: **6 de 35 caras acomodadas, todas en Padre Hidalgo**; Abastos y
 * Yurécuaro sin empezar. El dato existía —la bandeja lo pinta como «Sin lugar · n»— pero vivía
 * dentro del acomodador, o sea sólo lo veía quien ya había decidido acomodar. Mientras el plano no
 * esté, el mapa **no puede contestar su pregunta** (dónde meter la mano hoy).
 *
 * ⛔⛔ `[UB.RF.20]` **EL UNIVERSO ES EL ALMACÉN, NO EL CROQUIS.** Esta función nació contando
 * «n por acomodar de N dibujadas», y eso es cierto y engaña: en prod el 2026-12-11, La Piedad
 * Abastos publicaba **«Plano por acomodar: 2, de 2 dibujadas»** —que se lee «ya casi»— al lado de
 * un mapa con **7 pasillos, 14 caras y 80 racks**. Las 12 caras restantes ni siquiera estaban
 * dibujadas, así que no entraban en ningún denominador: el 86 % del trabajo era invisible. Dibujar
 * una cara y acomodarla son dos trabajos, y los dos faltan hasta que la cara tiene su lugar, así
 * que la cifra suma **las que faltan por dibujar más las dibujadas sin lugar**, sobre el total de
 * frentes que el mapa conoce.
 *
 * ⛔ Las cuatro ramas son distintas a propósito: **nunca se publica un cero** donde el trabajo no
 * empezó. «0 por acomodar» y «nadie dibujó nada» se leen igual y significan lo contrario — uno es
 * trabajo terminado y el otro es trabajo que ni empezó (ley 12, ADR-056).
 *
 * Recibe las cuentas ya hechas, con la MISMA base que usan el mapa y la bandeja, para que las tres
 * cifras de la pantalla no puedan contradecirse.
 */
export function avanceDelPlano(carasDelAlmacen: number, carasDibujadas: number, carasPorAcomodar: number): MetricStripItem {
  if (!carasDelAlmacen) {
    return {
      label: 'Plano del almacén',
      value: 'sin medir',
      format: 'text',
      state: 'no_medido',
      stateNote: 'Este almacén no tiene ningún frente de rack en el mapa, así que no hay plano que dibujar ni contra qué compararlo.',
    };
  }
  const sinDibujar = Math.max(0, carasDelAlmacen - carasDibujadas);
  const faltan = sinDibujar + carasPorAcomodar;
  if (faltan >= carasDelAlmacen) {
    return { label: 'Plano por dibujar', value: carasDelAlmacen, tone: 'warn', sub: `las ${carasDelAlmacen} caras del almacén, ninguna en su lugar` };
  }
  if (faltan > 0) {
    return { label: 'Plano por acomodar', value: faltan, tone: 'warn', sub: `de ${carasDelAlmacen} caras del almacén` };
  }
  return { label: 'Plano del almacén', value: 'completo', format: 'text', sub: `${carasDelAlmacen} caras con su lugar` };
}

@Component({
  selector: 'app-almacen-ubicaciones-mapa',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // [UB.VN.10] El diálogo de la baja inyecta MessageService y en esta app cada pantalla lo declara:
  // sin esta línea, montarlo acá tira NG0201 y la pantalla entera deja de cargar. Contenido ya lo tenía.
  providers: [MessageService],
  imports: [CommonModule, FormsModule, ButtonModule, SelectModule, InputTextModule, MetricStripComponent, SegmentedComponent, UbicacionesCapturaComponent, UbicacionesCarretasComponent, AndenCartelComponent, UbicacionesEtiquetasNivelComponent, UbicacionesTipoInventarioComponent, UbicacionesRevisionMapaComponent, UbicacionesBajaComponent, DialogModule, DevolverFocoDirective, PlanoEditorComponent, SidePeekComponent, MenuModule],
  template: `
    <div class="surf-page in">
      <header class="surf-page-head ub-head">
        <div class="ub-head-text">
          <!-- [UB.RF.19] El almacén va EN el título, no en gris chico al lado: quien no tiene almacen en
               su ficha abre en el primero por codigo y leia «no hay nada» sin notar de cual hablaba. -->
          <h1>Ubicaciones @if (data()?.warehouse; as w) { <span class="ub-wh">· {{ w.name }}</span> }</h1>
          <span class="ub-meta">bodega y tienda en el mismo almacén</span>
        </div>
        <div class="ub-actions">
          @if (almacenOpts().length > 1) {
            <p-select [options]="almacenOpts()" optionLabel="label" optionValue="value" [ngModel]="warehouseId()" (onChange)="pickAlmacen($event.value)" ariaLabel="Almacén" appendTo="body" class="ub-sel" />
          }
          <!--
            [UB.IU.1] En un telefono, los cuatro accesos a OTROS modos (etiquetas, captura masiva,
            revisar, carretas) se apilaban en tres renglones y empujaban el mapa fuera de la vista.
            No son la tarea de esta pantalla —la tarea es mirar donde esta cada cosa—, asi que en
            angosto van juntos detras de un boton que dice que son, con sus rotulos completos: a la
            gente del piso no se le dan iconos pelados. En ancho siguen a la vista, uno por uno.
            Medido en prod el 2026-12-23 a 390x846: quince botones visibles antes del primer rack.
          -->
          @if (enTelefono() && otrosModos().length) {
            <button pButton type="button" class="p-button-sm p-button-outlined" (click)="menuModos.toggle($event)" aria-haspopup="true">
              <span class="p-button-icon pi pi-ellipsis-h" aria-hidden="true"></span><span class="p-button-label">Más de este almacén</span>
            </button>
            <p-menu #menuModos [model]="otrosModos()" [popup]="true" appendTo="body" />
          }
          @if (!enTelefono() && data()?.warehouse && !enCaptura() && !enCarretas()) {
            <!-- [UB.RF.10] Carteles para pegar en el rack: uno, un rack, un pasillo o toda la zona. -->
            <!-- [UB.RF.12] En tienda son etiquetas chicas para el canto del anaquel (un cartel le quita vista al producto). -->
            <!-- [ICR.Z.P2] Abre «Etiquetas de nivel»: una por nivel de cada anaquel, para el conteo por nivel. -->
            <button pButton type="button" class="p-button-sm p-button-outlined" [attr.aria-pressed]="imprimirAbierto()" (click)="abrirImpresion()"><span class="p-button-icon pi pi-print" aria-hidden="true"></span><span class="p-button-label">Imprimir etiquetas</span></button>
          }
          <!-- [UB.IU.1] ⚠️ «Volver al mapa» NUNCA se va al menú: es la SALIDA de un modo, y esconder
               la salida deja a la persona adentro. Al menú sólo se van las ENTRADAS. -->
          @if (puedeGestionar() && data()?.warehouse) {
            @if (enCaptura()) {
              <button pButton type="button" class="p-button-sm p-button-outlined" (click)="verCaptura(false)"><span class="p-button-icon pi pi-map" aria-hidden="true"></span><span class="p-button-label">Volver al mapa</span></button>
            } @else if (!enTelefono()) {
              <button pButton type="button" class="p-button-sm p-button-outlined" (click)="verCaptura(true)"><span class="p-button-icon pi pi-table" aria-hidden="true"></span><span class="p-button-label">Captura masiva</span></button>
            }
          }
          <!-- [ICR.Z0.2] La revisión del mapa contra el piso, antes del conteo total. -->
          @if (!enTelefono() && data()?.warehouse && puedeRevisar() && !enCaptura() && !enCarretas() && !enRevision()) {
            <button pButton type="button" class="p-button-sm p-button-outlined" (click)="verRevision(true)"><span class="p-button-icon pi pi-check-square" aria-hidden="true"></span><span class="p-button-label">Revisar el mapa</span></button>
          }
          <!-- [GP.11.5] Carretas y carritos: el mismo catálogo, su propia vista. -->
          @if (data()?.warehouse && !enCaptura()) {
            @if (enCarretas()) {
              <button pButton type="button" class="p-button-sm p-button-outlined" (click)="verCarretas(false)"><span class="p-button-icon pi pi-map" aria-hidden="true"></span><span class="p-button-label">Volver al mapa</span></button>
            } @else if (!enTelefono()) {
              <button pButton type="button" class="p-button-sm p-button-outlined" (click)="verCarretas(true)"><span class="p-button-icon pi pi-shopping-cart" aria-hidden="true"></span><span class="p-button-label">Carretas</span></button>
            }
          }
          <!-- [UB.IU.1] En un telefono este boton se quedaba SOLO en un tercer renglon de ~90 px —el
               selector y «Mas» ya llenan los 358 px de ancho—, y esos 90 px eran la diferencia entre
               ver el primer rack y no verlo (medido en prod: 867 px contra una pantalla de 846). Se va
               al menu, donde ademas gana un rotulo: suelto era un icono sin palabra. Si no hay menu
               que lo lleve, se queda aqui: una pantalla no se queda sin forma de recargar. -->
          @if (!enTelefono() || !otrosModos().length) {
            <button pButton type="button" class="p-button-sm p-button-outlined" [loading]="loading()" (click)="reload()" aria-label="Actualizar"><span class="p-button-icon pi pi-refresh" aria-hidden="true"></span></button>
          }
        </div>
      </header>

      @if (err(); as e) { <div class="ub-errbox" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i><span class="ub-errbox-txt">{{ e }}</span><button pButton type="button" class="p-button-sm p-button-outlined" (click)="reload()"><span class="p-button-label">Reintentar</span></button></div> }

      @if (loading() && !data()) { <div class="ub-skeleton" aria-busy="true">@for (i of skel; track $index) { <div class="ub-skel-row"></div> }</div> }
      @else if (data(); as d) {
        @if (!d.warehouse) {
          <div class="ub-note ub-note-bad" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i><span>Tu ficha no tiene un almacén asignado, así que no hay ubicaciones que mostrarte. Pide que te lo asignen en <b>Administración › Personas</b>.</span></div>
        } @else {
          <!-- [UB.IU.1] En un telefono la misma tira se come 213 px ANTES del mapa (74 en escritorio),
               y el primer rack nacia a 1,097 px de una pantalla de 846: en una pantalla que se llama
               Mapa habia que desplazar para ver el mapa. Aqui no se esconde ninguna cifra: se dicen
               todas en una linea. -->
          @if (enTelefono()) {
            <p class="ub-kpis-linea">{{ resumenCorto() }}</p>
          } @else {
            <app-metric-strip [items]="kpis()" ariaLabel="Resumen de ubicaciones" />
          }

          <!-- [UB.RF.19] Si este almacen no tiene productos ubicados y otro si, se DICE con su nombre y
               su cifra. «No hay nada» sobre el almacen equivocado se lee como «se perdio lo que guarde». -->
          @if (otroConTrabajo(); as o) {
            <p class="ub-note">
              <i class="pi pi-info-circle" aria-hidden="true"></i>
              <span>{{ data()?.warehouse?.name }} todavía no tiene productos ubicados. <b>{{ o.name }}</b> tiene {{ o.con_producto }}.</span>
              <button pButton type="button" class="p-button-sm p-button-text" (click)="pickAlmacen(o.id)"><span class="p-button-label">Ver {{ o.name }}</span></button>
            </p>
          }

          <!-- [UB.RF.17] Lo que el mapa NO recorre se declara, no se cuenta en silencio: Zamora Centro
               publicaba «3 activas» y el mapa vacío, porque sus 3 son carretas (medido 2026-11-25). -->
          @if (!enCaptura() && fueraDelMapa(); as f) {
            <p class="ub-note">
              <i class="pi pi-info-circle" aria-hidden="true"></i>
              <span>{{ f.texto }}</span>
              @if (f.carretas && !enCarretas()) {
                <button pButton type="button" class="p-button-sm p-button-text" (click)="verCarretas(true)"><span class="p-button-label">Ver carretas</span></button>
              }
            </p>
          }

          @if (carteles().length) {
            <section class="ub-block ub-carteles" [attr.aria-label]="formatoCartel() === 'etiqueta' ? 'Etiquetas para imprimir' : 'Carteles para imprimir'">
              <app-anden-cartel [ubicaciones]="carteles()" [formato]="formatoCartel()" [rollo]="rolloCartel()" (cerrar)="cerrarImpresion()" />
            </section>
          } @else if (imprimirAbierto() && !enCaptura()) {
            <!-- [ICR.Z.P2] Etiquetas de nivel: uno o varios anaqueles (o todos los de la zona), sólo las que
                 faltan, en rollo o en hoja carta; se anota qué salió. Reemplaza el panel de alcance de UB.RF.10
                 (zona/pasillo + rollo/cartel); el cartel de media carta de un nivel o un rack sigue en el mapa. -->
            <section class="ub-block ub-imprimir">
              <app-ubicaciones-etiquetas-nivel [warehouse]="d.warehouse" [ubicaciones]="d.ubicaciones" [zonaInicial]="zona()" (cerrar)="cerrarImpresion()" />
            </section>
          }

          <!--
            [UB.VN.10] ⛔ Esta pieza va FUERA de la cadena @if/@else, no dentro de una rama.
            Nació dentro de @else if (enRevision()) y el botón que la abre vive en el panel del
            rack, que está en el @else del mapa normal: dos ramas EXCLUYENTES. El botón ponía la
            señal y no pasaba nada en pantalla, y así llegó a prod. El propio diálogo se esconde
            solo cuando no hay alcance ([visible] ligado a alcance()), así que no estorba a nadie.
          -->
          <app-ubicaciones-baja [warehouseId]="d.warehouse.id" [alcance]="bajaAlcance()" [ubicaciones]="bajaUbis()" [accion]="bajaAccion()"
            (cerrado)="bajaAlcance.set(null)" (cambio)="reload()" />
          @if (enCaptura()) {
            <app-ubicaciones-captura [warehouse]="d.warehouse" [ubicaciones]="d.ubicaciones" (cambio)="reload()" />
          } @else if (enRevision()) {
            <app-ubicaciones-revision-mapa [warehouseId]="d.warehouse.id" [puedeRevisar]="puedeRevisar()" [puedeDarDeBaja]="puedeGestionar()"
              (cerrar)="verRevision(false)" (imprimir)="imprimirDesdeRevision()" (cambioElMapa)="reload()" />
          } @else if (enCarretas()) {
            <app-ubicaciones-carretas [warehouse]="d.warehouse" [puedeGestionar]="puedeGestionar()" [puedeCoordinar]="puedeCoordinar()" />
          } @else {
          <div class="ub-split">
            <section class="ub-block" aria-labelledby="ub-h-mapa">
              <div class="ub-bh">
                <h2 id="ub-h-mapa" class="sr-only">Mapa</h2>
                <app-segmented [options]="zonaOpts()" [value]="zona()" (valueChange)="pickZona($any($event))" ariaLabel="Zona" />
                <!-- [UB.RF.17] Leyenda VIVA: sólo los estados que esta zona tiene. Antes listaba los cinco
                     siempre, y dos de ellos (bloqueada, baja) no los puede producir nadie todavía. -->
                <div class="ub-legend">
                  @for (l of leyenda(); track l.estado) {
                    <span><i class="ub-sw ub-c-{{ l.estado }}">@if (l.icono) { <i class="pi {{ l.icono }}" aria-hidden="true"></i> }</i>{{ l.label }}</span>
                  }
                  @if (conProducto()) { <span><b class="num">N</b> productos con lugar ahí</span> }
                </div>
              </div>

              <!-- [UB.PL.26] Acomodar es el plano libre en cuadros: cada cara va a cualquier cuadro, se
                   gira, se parte en un rack y se une con su otro tramo. Es captura dentro de un tablero,
                   así que va en una ventana encima (TIPOS_DE_PANTALLA, regla 8 de la hoja). Esc es del
                   editor (suelta la cara en la mano), no de la ventana. -->
              <p-dialog appDevolverFoco closeAriaLabel="Cerrar" header="Acomodar el croquis" [visible]="acomodando()" (visibleChange)="acomodando.set($event)" [modal]="true"
                [draggable]="false" [resizable]="false" [closeOnEscape]="false" [closable]="!editorOcupado()" [style]="{ width: '96vw', maxWidth: '100rem' }">
                @if (acomodando() && warehouseId(); as w) {
                <div class="ub-acomodo">
                  <app-plano-editor [warehouseId]="w" [zona]="zona()" [piezas]="piezasDeZona()" [caras]="caras()"
                    (carasCambiaron)="carasDelPlano($event)" (configurar)="configurarPiezaDe($event)" (ocupado)="editorOcupado.set($event)" (muebleAgregado)="muebleAgregado($event)" [letrasSinMueble]="croquis()?.sin_pieza_letras ?? []" />
                  <!-- [UB.PL.20] Lo que pasó al retirar un mueble, y si el croquis no se pudo volver a leer,
                       se dice aquí: la ventana tapa la pantalla de atrás, donde también se dice. -->
                  @if (retirada(); as r) { <p class="ub-hint" role="status">{{ r }}</p> }
                  @if (croquisErr(); as e) { <p class="ub-hint ub-bad" role="alert">{{ e }}</p> }
                  <!-- [UB.PL.12] El panel donde se contesta TODO lo que antes decidía el código:
                       qué es este mueble, cómo se llama, cuántas caras tiene y qué racks lleva cada
                       una. Se abre tocando una cara; sin nada tomado, no estorba. -->
                  @if (piezaEnMano(); as p) {
                    <div class="ub-ac-config" role="group" [attr.aria-label]="'Configurar ' + nombrePiezaDe(p)">
                      <div class="ub-ac-cfg-head">
                        <h3 class="ub-ph" tabindex="-1">{{ nombrePiezaDe(p) }}</h3>
                        <button type="button" class="ub-ac-sacar" (click)="cerrarPieza()">Cerrar</button>
                      </div>
                      <!-- [UB.CR.3.18] Cerrar el panel, o tocar otro mueble, tiraba el nombre o los
                           racks que alguien acababa de teclear, sin avisar y sin manera de volver. -->
                      @if (descarteEnDuda()) {
                        <p class="ub-note ub-falta" role="alert">
                          <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                          <span>Tienes cambios sin guardar en este mueble.</span>
                          <button pButton type="button" class="p-button-sm" (click)="seguirEditando()"><span class="p-button-label">Seguir editando</span></button>
                          <button pButton type="button" class="p-button-sm p-button-text" (click)="descartarBorrador()"><span class="p-button-label">Descartar cambios</span></button>
                        </p>
                      }
                      <div class="ub-ac-cfg-fila">
                        <label class="ub-ac-cfg-campo"><span>Nombre</span>
                          <input pInputText type="text" [ngModel]="p.label ?? ''" (ngModelChange)="borradorPieza.set({ ...borradorPieza(), label: $any($event) })" placeholder="Refrigerados, Caja 3…" />
                        </label>
                        <label class="ub-ac-cfg-campo"><span>Qué es</span>
                          <select [ngModel]="borradorPieza().tipo ?? p.tipo" (ngModelChange)="borradorPieza.set({ ...borradorPieza(), tipo: $any($event) })">
                            @for (k of FORMAS_LISTA; track k.tipo) { <option [value]="k.tipo">{{ k.label }}</option> }
                          </select>
                        </label>
                        <label class="ub-ac-cfg-campo corto"><span>Racks</span>
                          <input pInputText type="number" min="0" [ngModel]="borradorPieza().racks ?? p.racks" (ngModelChange)="borradorPieza.set({ ...borradorPieza(), racks: +$any($event) })" />
                        </label>
                        <label class="ub-ac-cfg-campo corto"><span>Niveles</span>
                          <input pInputText type="number" min="0" [ngModel]="borradorPieza().niveles ?? p.niveles" (ngModelChange)="borradorPieza.set({ ...borradorPieza(), niveles: +$any($event) })" />
                        </label>
                        <button pButton type="button" class="p-button-sm" [disabled]="guardandoCfg()" (click)="guardarPieza(p.id)"><span class="p-button-label">Guardar</span></button>
                      </div>
                      <p class="ub-hint">Cambiar los racks dice cómo es el mueble; no da de alta ni quita códigos — eso sigue siendo la captura.</p>

                      <h4 class="ub-ph">Caras<span class="num"> · {{ carasDe(p.id).length }}</span></h4>
                      @for (c of carasDe(p.id); track c.id) {
                        <div class="ub-ac-cfg-cara">
                          <select [ngModel]="c.racks_modo" (ngModelChange)="configurarCara(c, $any($event))" [attr.aria-label]="'Qué racks lleva ' + nombreDeId(c.id)">
                            @for (m of RACKS_MODOS; track m.modo) { <option [value]="m.modo">{{ m.label }}</option> }
                          </select>
                          @if (c.racks_modo === 'rango') {
                            <input pInputText type="number" class="corto" min="1" [ngModel]="c.rack_desde ?? 1" (ngModelChange)="configurarCara(c, 'rango', +$any($event), c.rack_hasta)" aria-label="Del rack" />
                            <span class="ub-ac-cfg-a">a</span>
                            <input pInputText type="number" class="corto" min="1" [ngModel]="c.rack_hasta ?? p.racks" (ngModelChange)="configurarCara(c, 'rango', c.rack_desde, +$any($event))" aria-label="Al rack" />
                          }
                          <span class="ub-ac-cfg-cuenta num">{{ cuantosRacks(c, p.racks) }}</span>
                          <span class="ub-ac-cfg-lugar">{{ c.fila ? 'en la planta' : 'sin lugar' }}</span>
                          @if (carasDe(p.id).length > 1) {
                            <button type="button" class="ub-ac-sacar" [disabled]="guardandoCfg()" (click)="quitarCara(c.id)" [attr.aria-label]="'Quitar ' + nombreDeId(c.id)">Quitar la cara</button>
                          }
                        </div>
                      }
                      <button pButton type="button" class="p-button-sm p-button-text" [disabled]="guardandoCfg() || carasDe(p.id).length >= CARAS_POR_MUEBLE_MAX" (click)="agregarCara(p.id)"><span class="p-button-label">Agregar una cara</span></button>
                      <p class="ub-hint">Un mueble entre dos pasillos lleva dos caras, una para cada corredor. Una isla puede tener cuatro. Un refrigerador o una caja llevan una que no guarda nada.</p>
                      @if (cfgErr(); as e) { <p class="ub-hint ub-bad" role="alert">{{ e }}</p> }
                      <!-- [UB.CR.3.19] Retirar el mueble del croquis. El servidor lo construyo en
                           [UB.VN.5] y la pantalla no tenia como llamarlo, asi que un mueble mal
                           armado se quedaba ahi para siempre. Va al final, lejos de Guardar, y
                           pregunta antes: lo destructivo nunca es el boton principal. -->
                      <div class="ub-ac-retiro">
                        @if (retiroEnDuda()) {
                          <p class="ub-note ub-falta" role="alert">
                            <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                            <span>{{ confirmarRetiro(p) }}</span>
                            <button pButton type="button" class="p-button-sm" [disabled]="guardandoCfg()" (click)="retiroEnDuda.set(false)"><span class="p-button-label">Cancelar</span></button>
                            <button pButton type="button" class="p-button-sm p-button-text" [disabled]="guardandoCfg()" (click)="retirarPieza(p.id)"><span class="p-button-label">Retirar</span></button>
                          </p>
                        } @else {
                          <button pButton type="button" class="p-button-sm p-button-text" [disabled]="guardandoCfg()" (click)="retiroEnDuda.set(true)"><span class="p-button-label">Retirar del croquis</span></button>
                        }
                      </div>
                    </div>
                  }

                </div>
                }
                <!-- La única acción primaria de la ventana: cada gesto ya quedó guardado, así que
                     terminar sólo cierra. Mientras una petición va en camino, no se cierra. -->
                <ng-template #footer>
                  <button pButton type="button" [disabled]="editorOcupado()" (click)="acomodando.set(false)"><span class="p-button-label">Listo</span></button>
                </ng-template>
              </p-dialog>

              <!-- [UB.PL.11] Con croquis, el mapa dibuja LA TIENDA: renglones de muebles con sus
                   corredores entre medio. Cada mueble muestra las caras que tenga — dos si alguien
                   puso una de cada lado (el anaquel entre pasillos), una si está contra la pared—,
                   y cada cara trae los racks de SU letra. El corredor no es una pieza: es el aire
                   entre dos renglones, y se rotula con las letras que lo tocan. -->
              @if (!acomodando() && hayCroquis()) {
                <!-- [UB.CR.3.7] Un croquis que nadie acomodó se dibuja igual, y dice que es una
                     propuesta: un dibujo propuesto que se presente como el real es una afirmación
                     que nadie hizo (ADR-056). -->
                @if (croquisPropuesto()) {
                  <p class="ub-propuesto" role="note">
                    <i class="pi pi-info-circle" aria-hidden="true"></i>
                    <span>Acomodo propuesto: los pasillos en orden. Acomódalo para dejar el de {{ data()?.warehouse?.name }}.</span>
                  </p>
                }
                <!-- [UB.CR.3.11] El rótulo decía «flechas para moverse» y el croquis NO las tenía:
                     quien usa lector recibía una instrucción falsa, así que se le quitó la promesa
                     y las flechas se quedaron en el mapa de pasillos de abajo.
                     [UB.PL.23] Desde hoy el croquis SÍ las tiene (onCroquisKey), y por eso el rótulo
                     vuelve a prometerlas. El orden es el del dibujo, no el de la rejilla. -->
                <!-- [UB.CR.4.6] Qué pinta el piso. Dos opciones, no un menú: lo que se ve es el
                     estado de cada ubicación o cuánto se trabaja cada rack. -->
                <div class="ub-capas">
                  <div class="ub-capa-sw" role="group" aria-label="Qué pinta el croquis">
                    <button type="button" [class.on]="capa() === 'estado'" [attr.aria-pressed]="capa() === 'estado'"
                      (click)="verCapa('estado')">Estado</button>
                    <button type="button" [class.on]="capa() === 'trabajo'" [attr.aria-pressed]="capa() === 'trabajo'"
                      (click)="verCapa('trabajo')">Cuánto se trabaja</button>
                    <!-- [UB.CR.5.2] La tercera opción, sobre los datos ya cargados: ninguna petición
                         nueva. [UB.CR.5.6] Y no se ofrece donde no hay de dónde derivar la altura:
                         una sucursal sin ubicaciones no dibuja un volumen inventado. -->
                    @if (hayVolumen()) {
                      <button type="button" [class.on]="capa() === 'volumen'" [attr.aria-pressed]="capa() === 'volumen'"
                        (click)="verCapa('volumen')">En volumen</button>
                    }
                  </div>
                  @if (capa() === 'volumen') {
                    <div class="ub-leyenda ub-leyenda-vol">
                      <span class="ub-leyenda-t">Alto derivado de los niveles de cada rack; el más alto son {{ techoVolumen() }}</span>
                      @if (avisoVolumen().frase) {
                        <span class="ub-leyenda-i"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>{{ avisoVolumen().frase }}</span>
                      }
                    </div>
                    @if (avisoMira(); as aviso) {
                      <p class="ub-hint ub-mezcla"><i class="pi pi-info-circle" aria-hidden="true"></i><span>{{ aviso }}</span></p>
                    }
                  }
                  @if (capa() === 'trabajo') {
                    @if (actividadCargando()) {
                      <span class="ub-hint">Midiendo…</span>
                    } @else if (actividad(); as act) {
                      <div class="ub-leyenda ub-leyenda-trabajo">
                        <span class="ub-leyenda-t">Ventas al día, últimos {{ act.dias }} días</span>
                        @for (l of leyendaTrabajo(); track l.tramo) {
                          <span class="ub-leyenda-i"><i class="ub-sw ub-t{{ l.tramo }}" aria-hidden="true"></i>{{ l.label }} <span class="num">{{ l.n }}</span></span>
                        }
                        @if (trabajoSinMedir() > 0) {
                          <span class="ub-leyenda-i"><i class="ub-sw ub-tsin" aria-hidden="true"></i>sin productos ubicados, no se midió <span class="num">{{ trabajoSinMedir() }}</span></span>
                        }
                      </div>
                      @if (trabajoMezclado(); as aviso) {
                        <p class="ub-hint ub-mezcla"><i class="pi pi-info-circle" aria-hidden="true"></i><span>{{ aviso }}</span></p>
                      }
                    }
                  }
                </div>
                <!-- [UB.PL.26] R4 · El croquis A ESCALA: cada cara donde está, con el corredor como el
                     espacio vacío que es. Dos pistas por cuadro y por eje (plano-mapa.logica.ts): así
                     dos caras espalda con espalda van una junto a la otra, cada una con su tira entera,
                     y no a media celda. Los cuadros vacíos no se dibujan: sólo dejan el espacio. -->
                <div class="ub-croquis" [class.propuesto]="croquisPropuesto()" [class.volumen]="capa() === 'volumen'"
                  role="group" aria-label="Croquis de la sucursal: flechas para moverse, Enter para ver el rack"
                  [style.grid-template-columns]="'repeat(' + croquisDibujable().columnas + ', minmax(var(--ub-q3), auto))'"
                  [style.grid-template-rows]="'repeat(' + croquisDibujable().filas + ', minmax(var(--ub-q3), auto))'"
                  (keydown)="onCroquisKey($event)">
                  @for (v of croquisDibujable().corredores; track $index) {
                    <div class="ub-via" [class.de-lado]="v.deLado" aria-hidden="true"
                      [style.grid-row]="v.fila + ' / span ' + v.filas" [style.grid-column]="v.columna + ' / span ' + v.columnas"><span>{{ v.texto }}</span></div>
                  }
                  <!-- Un hueco largo se dibuja corto, con su marca: la distancia no es la de la tienda ahí. -->
                  @for (h of croquisDibujable().cortes; track $index) {
                    <div class="ub-corte" [class.de-lado]="h.eje === 'columna'" aria-hidden="true"
                      [style.grid-row]="h.eje === 'fila' ? h.linea + ' / span 1' : '1 / -1'"
                      [style.grid-column]="h.eje === 'columna' ? h.linea + ' / span 1' : '1 / -1'"></div>
                  }
                  @for (cara of croquisDibujable().caras; track cara.id) {
                    <!-- [UB.CR.3.8] Cada mueble con la forma de lo que es: la forma dice QUÉ es; el
                         relleno de los cuadros dice cómo le va. Son dos canales y no compiten. -->
                    <div role="group" class="ub-mueble ub-m-{{ cara.tipo }} ub-mira-{{ cara.lugar.mira }}" [class.doble]="cara.lugar.espalda" [class.ub-de-lado]="cara.lugar.deLado"
                      [style.grid-row]="cara.lugar.fila + ' / span ' + cara.lugar.filas"
                      [style.grid-column]="cara.lugar.columna + ' / span ' + cara.lugar.columnas"
                      [attr.aria-label]="cara.aria">
                      <!-- [UB.CR.5.1] El alto de esta cara, derivado de sus racks: un número
                           entre 0 y 1, nulo cuando no se pudo medir. Entonces la cara se dibuja
                           rasa y lo dice, en vez de fingir que es un mueble bajo. -->
                      <div class="ub-cara-bloque" [class.ub-sin-alto]="capa() === 'volumen' && altoDe(cara.id) === null"
                        [style.--ub-alto]="altoDe(cara.id)" [style.--ub-niveles]="rielesDe(cara.id)">
                        <!-- El copete se recorta a dos renglones en volumen (ver el CSS), así que el
                             texto entero se ofrece también al puntero. Al lector de pantalla le
                             llega completo igual: el recorte es visual, el texto sigue en el DOM. -->
                        <h3 class="ub-ph" [title]="cara.nombre + (capa() === 'volumen' ? ', ' + altoAria(cara.id) : '')">{{ cara.nombre }}@if (capa() === 'volumen') {<span class="ub-vol-h">, {{ altoAria(cara.id) }}</span>}</h3>
                        @if (cara.frente; as fr) {
                          <!-- ⛔ [UB.CR.3.9] --ub-cols se declaraba en UN solo lugar del repo:
                               .ub-corredor, que vive dentro de la rejilla de pasillos. El
                               croquis consumía la misma regla sin tener quién se la diera, así
                               que grid-template-columns caía a none y **el anaquel se
                               dibujaba en una columna vertical**. La forma del mueble la decide
                               esta rejilla: sin esto, [UB.CR.3.8] dibuja siluetas de algo que
                               no es un anaquel. -->
                          <div class="ub-frente" [style.--ub-cols]="fr.celdas.length">
                            <div class="ub-nums">@for (c of fr.celdas; track c.rack) { <span class="ub-rh num">{{ dos(c.rack) }}</span> }</div>
                            <div class="ub-celdas">
                              @for (c of fr.celdas; track c.rack; let ci = $index) {
                                <button type="button"
                                  [class.sel]="selKey() === fr.pasillo + c.rack"
                                  [class]="capa() === 'trabajo' ? 'ub-cell ub-trab ub-t' + tramoRack(fr.pasillo, c.rack) : 'ub-cell ub-c-' + c.estado"
                                  [attr.data-cro]="cara.nav + '-' + ci" [attr.tabindex]="esFocoCro(cara.nav, ci) ? 0 : -1"
                                  [attr.aria-label]="capa() === 'trabajo' ? c.aria + ', ' + diceRack(fr.pasillo, c.rack).aria : c.aria"
                                  [attr.aria-pressed]="selKey() === fr.pasillo + c.rack"
                                  (click)="pickRackCro(fr.pasillo, c, cara.nav, ci)">
                                  <!-- ⛔ [UB.CR.4.6] Con la capa de trabajo, el numero va SIEMPRE:
                                       es lo que sobrevive en Alto Contraste, donde el degradado no. -->
                                  @if (capa() === 'trabajo') {
                                    <span class="ub-cell-n num" [class.sin]="!diceRack(fr.pasillo, c.rack).medido" aria-hidden="true">{{ diceRack(fr.pasillo, c.rack).num }}</span>
                                  }
                                  @else if (c.estado === 'bloqueada') { <i class="pi pi-ban" aria-hidden="true"></i> }
                                  @else if (c.estado === 'contenido') { <i class="pi pi-box" aria-hidden="true"></i> }
                                  @else if (c.productos) { <span class="ub-cell-n num" aria-hidden="true">{{ c.productos }}</span> }
                                  @else if (c.estado === 'baja') { <i class="pi pi-minus" aria-hidden="true"></i> }
                                </button>
                              }
                            </div>
                          </div>
                        } @else {
                          <p class="ub-hint">No guarda códigos.</p>
                        }
                      </div>
                    </div>
                  }
                </div>
                <!-- [UB.PL.26] R4 · Lo que el dibujo no puede resolver solo, dicho a quien lo puede arreglar:
                     ubicaciones más allá de los racks del mueble (se dibujan, así que ahí el mueble se ve
                     más largo que en el editor) y caras que se cruzan en el plano. Un renglón por mueble. -->
                @if (puedeGestionar() && (racksDeMas().length || encimadasDichas().length)) {
                  <ul class="ub-avisos-plano">
                    @for (d of encimadasDichas(); track d) { <li class="ub-hint ub-bad">{{ d }}</li> }
                    @for (d of racksDeMas(); track d) { <li class="ub-hint">{{ d }}</li> }
                  </ul>
                }
              }

              @if (filas().length) {
                <!-- [UB.RF.18] Un pasillo es un CORREDOR con dos frentes enfrentados: se dibujan como
                     tales, los nones arriba y los pares abajo, con el corredor en medio. Cada frente
                     lleva su propia regleta de numeros pegada a su fila, para que nadie tenga que
                     deducir cual rack es cual. Una sola parada de tabulador; las flechas mueven (D.4a). -->
                <!-- Mientras se acomoda, la rejilla de pasillos se guarda: son dos vistas del mismo
                     croquis y tenerlas juntas es el doble de pantalla para la misma pregunta. -->
                <div class="ub-grid-wrap" role="group" aria-label="Mapa de pasillos: flechas para moverse, Enter para ver el rack" (keydown)="onGridKey($event)" [hidden]="acomodando()">
                  @for (p of pasillos(); track p.pasillo) {
                    <!-- [UB.RC.2] El rotulo dice QUE MUEBLE es, no «Pasillo» siempre: una cabecera es la
                         punta de un anaquel y no un pasillo, y llamarla pasillo es un rotulo que miente
                         (ley 12). Y como no tiene dos frentes, va UNA fila de racks y ningun corredor:
                         medido en prod el 2026-12-21, las 9 cabeceras de la empresa se dibujaban con los
                         nones arriba, los pares abajo y un corredor en medio que su propio contrato
                         (dosFrentes: false) dice que no existe. -->
                    <section class="ub-pasillo" [class.una-cara]="p.unaCara" [attr.aria-label]="p.rotulo + ' ' + p.pasillo">
                      <h3 class="ub-ph">{{ p.rotulo }} <b class="num">{{ p.pasillo }}</b></h3>
                      <div class="ub-corredor" [style.--ub-cols]="p.columnas">
                        @for (f of (p.unaCara ? [p.nones] : [p.nones, p.pares]); track f.cara) {
                          @if (!p.unaCara) {
                            @if (f.cara === 'pares') { <div class="ub-via" aria-hidden="true"><span>corredor</span></div> }
                            <span class="ub-cara">{{ f.cara }}</span>
                          }
                          <div class="ub-frente">
                            @if (f.cara === 'nones') {
                              <div class="ub-nums">@for (c of f.celdas; track c.rack) { <span class="ub-rh num">{{ dos(c.rack) }}</span> }</div>
                            }
                            <div class="ub-celdas">
                              @for (c of f.celdas; track c.rack; let ci = $index) {
                                <button type="button" class="ub-cell ub-c-{{ c.estado }}" [class.sel]="selKey() === f.pasillo + c.rack"
                                  [attr.data-pos]="f.fi + '-' + ci" [attr.tabindex]="esFoco(f.fi, ci) ? 0 : -1"
                                  [attr.aria-label]="c.aria" [attr.aria-pressed]="selKey() === f.pasillo + c.rack" (click)="pickRack(f.pasillo, c, f.fi, ci)">
                                  @if (c.estado === 'bloqueada') { <i class="pi pi-ban" aria-hidden="true"></i> }
                                  @else if (c.estado === 'contenido') { <i class="pi pi-box" aria-hidden="true"></i> }
                                  @else if (c.productos) { <span class="ub-cell-n num" aria-hidden="true">{{ c.productos }}</span> }
                                  @else if (c.estado === 'baja') { <i class="pi pi-minus" aria-hidden="true"></i> }
                                </button>
                              }
                            </div>
                            @if (f.cara === 'pares') {
                              <div class="ub-nums">@for (c of f.celdas; track c.rack) { <span class="ub-rh num">{{ dos(c.rack) }}</span> }</div>
                            }
                          </div>
                        }
                      </div>
                    </section>
                  }
                </div>
                <!-- [UB.PL] La salida para que el mapa deje de ser una rejilla: se arma de lo que YA
                     existe, sin recapturar ni borrar nada. -->
                @if (puedeGestionar()) {
                  <!-- ⛔ [UB.CR.3.10] Con el croquis sin leer no se afirma nada del almacén: lo que se
                       sabe es que no se pudo leer, y eso ya lo dice croquisErr. Ofrecer aquí un
                       botón que ESCRIBE sobre esa afirmación falsa es cómo alguien derivaría piezas
                       sobre un almacén que ya las tenía. -->
                  @if (!piezasDeZona().length && !croquisErr()) {
                    <p class="ub-note">
                      <i class="pi pi-info-circle" aria-hidden="true"></i>
                      <span>Este mapa dibuja todo como pasillos. Si {{ data()?.warehouse?.name }} tiene cabeceras, islas o cajas, el croquis las muestra como son.</span>
                      <button pButton type="button" class="p-button-sm p-button-text" [disabled]="croquisArmando()" (click)="configurarCroquis()"><span class="p-button-label">{{ croquisArmando() ? 'Armando…' : 'Configurar el croquis' }}</span></button>
                    </p>
                  } @else {
                    <!-- [UB.PL.13] El hueco, dicho. El backend ya lo medía y NADIE lo pintaba: en
                         Padre Hidalgo había 110 de 471 ubicaciones fuera del croquis (los pasillos
                         I, J y K, capturados después de armarlo) y la pantalla se veía completa.
                         Y el botón de recoger sólo existía mientras no hubiera ninguna pieza, así
                         que no había forma de apretarlo: no es que nadie quisiera, es que no se podía. -->
                    @if (sinPieza() > 0) {
                      <p class="ub-note ub-falta" role="status">
                        <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                        <span><b class="num">{{ sinPieza() }}</b> ubicaciones de {{ letrasSinPieza() }} no están en ninguna pieza: el croquis no las dibuja.</span>
                        <button pButton type="button" class="p-button-sm" [disabled]="croquisArmando()" (click)="configurarCroquis()"><span class="p-button-label">{{ croquisArmando() ? 'Armando…' : 'Recoger las que faltan' }}</span></button>
                      </p>
                    }
                    @if (!croquisErr()) {
                    <p class="ub-note">
                      <i class="pi pi-th-large" aria-hidden="true"></i>
                      <!-- [UB.CR.3.7] Ya no dice «cuando cada pieza tiene su lugar»: con la propuesta
                           dibujada eso afirmaba lo contrario de lo que se está viendo. -->
                      <span>{{ acomodando() ? 'Acomodando la planta: dónde está cada mueble.' : (croquisPropuesto() ? 'Acomódalo una vez y el croquis queda como es la tienda.' : 'El croquis dibuja la tienda como es.') }}</span>
                      <button pButton type="button" class="p-button-sm" [class.p-button-text]="!acomodando()" (click)="acomodando.set(!acomodando())"><span class="p-button-label">{{ acomodando() ? 'Listo' : 'Acomodar el croquis' }}</span></button>
                    </p>
                    }
                  }
                }
                <!-- [UB.PL.10] El botón hace trabajo real y tiene que DECIRLO. Este aviso vive FUERA
                     del bloque del croquis a propósito: las piezas nacen sin lugar, así que adentro era
                     una rama muerta — se armaban 8 piezas y la pantalla quedaba idéntica. -->
                <!-- [UB.CR.3.7] Mira las que el DIBUJO no puso, no las que nadie acomodó: con la
                     propuesta en pantalla, decir «falta acomodarla» de un mueble que se está viendo
                     es contradecirse en el mismo renglón. -->
                @if (!acomodando() && carasSinDibujar().length) {
                  <p class="ub-hint" role="status"><b>{{ carasSinDibujar().length }}</b> caras sin lugar todavía: {{ nombresSinDibujar() }}. Falta acomodarlas en el croquis.</p>
                }
                @if (!acomodando()) {
                  @if (retirada(); as r) { <p class="ub-hint" role="status">{{ r }}</p> }
                  @if (croquisErr(); as e) { <p class="ub-hint ub-bad" role="alert">{{ e }}</p> }
                }
                <p class="ub-hint">El número del cuadro es cuántos <b>lugares de producto</b> hay ahí: un producto puesto en dos niveles cuenta dos. Tócalo para ver cuáles son y quitarlos.</p>
              } @else {
                <div class="ub-empty"><i class="pi pi-map" aria-hidden="true"></i><span>Todavía no hay ubicaciones de {{ zona() === 'B' ? 'bodega' : 'tienda' }} con el formato nuevo en {{ d.warehouse.name }}.</span>@if (puedeGestionar()) { <span>Da de alta la primera aquí a la derecha, o muchas a la vez con «Captura masiva» (por rango o desde Excel).</span> }</div>
              }
            </section>

            <!-- [UB.RC.5] El detalle del rack se escribe UNA vez y se muestra en los dos sitios: al
                 lado cuando hay ancho, y encima cuando no lo hay. Antes vivia sólo al lado, y en un
                 telefono de 390 px eso lo dejaba 3.8 pantallas por debajo de lo que la persona acaba
                 de tocar (medido en prod el 2026-12-21). -->
            <ng-template #detalleDelRack let-enPeek="enPeek">
              @if (sel(); as s) {
                <div class="ub-step">
                  <!-- [UB.RF.18] Dice de que frente es y que tiene enfrente: parado en el pasillo, eso es lo que ubica. -->
                  <!-- [UB.RC.5] Encima, ese mismo rótulo YA lo pone el encabezado del panel: repetirlo
                       sería el mismo título dos veces seguidas. -->
                  @if (!enPeek) {
                    <h3>{{ tituloDelRack() }}</h3>
                  }
                  <!-- [UB.PL.24] Lo de enfrente se LEE del plano, no se deduce del número: una cabecera tiene
                       una sola cara, y un pasillo partido o una isla en el corredor cambian lo que hay
                       enfrente. Lo que el plano no sabe, se dice. -->
                  @if (dondeEstaElRack(); as d) {
                    <p class="ub-sub">@if (d.mueble) { {{ d.mueble }}. }@if (d.enfrente) { Enfrente: <b class="num">{{ d.enfrente }}</b>@if (d.de) { ({{ d.de }})}. } @else { {{ d.dicho }} }</p>
                  }
                  @if (s.celda.niveles.length) {
                    <ul class="ub-levels">
                      @for (n of s.celda.niveles; track n.id) {
                        <li class="ub-level">
                          <span class="ub-code mono">{{ n.code }}</span>
                          <span class="ub-level-txt">Nivel {{ n.nivel }} · {{ tipoLabel(n.tipo) }}@if (n.productos_asignados) { · <b>{{ n.productos_asignados }} {{ n.productos_asignados === 1 ? 'producto' : 'productos' }}</b> }@if (n.renglones_con_cantidad) { · <b>{{ n.renglones_con_cantidad }} con mercancía</b> }</span>
                          <span class="ub-chip ub-chip-{{ n.estado }}">{{ estadoTxt(n.estado) }}</span>
                          @if (n.estado !== 'baja') {
                            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [attr.aria-label]="'Imprimir ' + (formatoCartel() === 'etiqueta' ? 'la etiqueta' : 'el cartel') + ' de ' + n.code" (click)="verCarteles({ code: n.code })"><span class="p-button-icon pi pi-print" aria-hidden="true"></span></button>
                          }
                          @if (n.motivo_estado) { <span class="ub-sub">{{ n.motivo_estado }}</span> }
                          @if (puedeGestionar() && n.estado === 'activa') {
                            <button pButton type="button" class="p-button-sm p-button-text" [attr.aria-label]="'Ubicar productos en ' + n.code" (click)="ubicarAqui(n.code)"><span class="p-button-label">Ubicar aquí</span></button>
                          }
                          <!--
                            [UB.VN.12] El alta de UN nivel. Hace falta aparte de la del rack porque
                            la baja casi nunca es pareja: medido el 2026-12-18, 6 de los 11 racks con
                            alguna baja tienen niveles mezclados (TF16 de La Piedad: 1 de 5). Con solo
                            el boton del rack, esos 6 no tendrian salida, y uno que diera de alta el
                            rack entero reactivaria niveles que nadie pidio.
                          -->
                          @if (puedeGestionar() && n.estado === 'baja') {
                            <button pButton type="button" class="p-button-sm p-button-text" [attr.aria-label]="'Dar de alta ' + n.code" (click)="pedirAltaNivel(n)"><span class="p-button-label">Dar de alta</span></button>
                          }
                        </li>
                      }
                    </ul>

                    <!-- [ICR.Z1.7] Qué es este rack para el inventario: un toque por rack, nivel o pasillo. -->
                    @if (data()?.warehouse; as w) {
                      <app-ubicaciones-tipo-inventario class="ub-ti" [warehouseId]="w.id" [zona]="zona()" [pasillo]="s.pasillo" [rack]="s.celda.rack"
                        [niveles]="s.celda.niveles" [ubicaciones]="data()?.ubicaciones ?? []" [puedeGestionar]="puedeGestionar()" (cambio)="reload()" />
                    }

                    <!--
                      [UB.RF.30] Los productos que YA están en este rack, acá mismo. Antes el mapa
                      publicaba «N productos» por nivel y no había forma de ver CUÁLES: el número
                      denunciaba y no llevaba a ningún lado. Edgar, 2026-11-30: «necesito que los
                      productos se puedan visualizar… al seleccionar los racks y dar clic».
                    -->
                    <div class="ub-rackprod">
                      @if (cargandoProd()) {
                        <p class="ub-sub" aria-live="polite">Leyendo los productos de {{ s.pasillo }}{{ dos(s.celda.rack) }}…</p>
                      } @else if (errProd(); as e) {
                        <p class="ub-sub ub-bad" role="alert">{{ e }}</p>
                      } @else if (prodRack(); as pr) {
                        @if (pr.filas.length) {
                          <!-- [UB.RF.31] El cuadro del mapa cuenta LUGARES y este panel cuenta PRODUCTOS: medido el 2026-11-30, TA01 de Padre Hidalgo publicaba 48 arriba y 37 aquí. Cuando no coinciden se dice por que, en vez de dejar dos numeros peleados. -->
                          <h4 class="ub-rackprod-h">{{ pr.total }} {{ pr.total === 1 ? 'producto' : 'productos' }} en este rack@if (s.celda.productos > pr.total) {<span class="ub-sub">{{ " · " + s.celda.productos }} lugares: alguno esta en mas de un nivel</span>}</h4>
                          <ul class="ub-rackprod-l">
                            @for (p of pr.filas; track p.product_id) {
                              <li>
                                <button type="button" class="ub-rackprod-i" (click)="verProducto(p.product_id)">
                                  <span class="ub-rackprod-n">{{ p.nombre + ' ' }}</span>
                                  <span class="ub-sub mono">{{ p.sku + ' ' }}</span>
                                  <span class="ub-sub">{{ dondeEnElRack(p) }}</span>
                                </button>
                                @if (puedeGestionar()) {
                                  @for (l of lugaresAqui(p); track l.id) {
                                    @if (porQuitar() === l.id) {
                                      <span class="ub-rackprod-q">
                                        <span class="ub-sub">¿Quitar de {{ l.code }}?</span>
                                        <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" (click)="porQuitar.set(null)"><span class="p-button-label">No</span></button>
                                        <button pButton type="button" class="p-button-sm p-button-outlined p-button-danger ub-tap" [attr.aria-label]="'Si, quitar ' + p.nombre + ' de ' + l.code" [loading]="quitando()" (click)="quitarDeAqui(p, l)"><span class="p-button-label">Si, quitar</span></button>
                                      </span>
                                    } @else {
                                      <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" [attr.aria-label]="'Quitar ' + p.nombre + ' de ' + l.code" (click)="porQuitar.set(l.id)"><span class="p-button-label">Quitar{{ lugaresAqui(p).length > 1 ? " de " + l.code : "" }}</span></button>
                                    }
                                  }
                                }
                              </li>
                            }
                          </ul>
                          @if (topeDelRack(); as t) {
                            <!-- [UB.VN.7] El tope se dice con palabras, no sólo con un botón de escape:
                                 es la misma frase que usan Contenido y Asignación, de la misma función. -->
                            <p class="ub-sub">{{ t }}</p>
                            <button pButton type="button" class="p-button-sm p-button-text" (click)="verAsignacion()"><span class="p-button-label">Ver los {{ pr.total }} en Asignación</span></button>
                          }
                        } @else {
                          <p class="ub-sub">Este rack todavía no tiene productos ubicados.</p>
                        }
                      }
                    </div>

                    <div class="ub-acts ub-acts-start">
                      @if (puedeGestionar() && s.celda.estado !== 'baja') {
                        <!--
                          [UB.VN.9] La baja del RACK va donde se ve el error: con el rack abierto en el
                          mapa. Es la unica destructiva del renglon y va en rojo, separada de las dos de
                          navegacion (ver en Asignacion, imprimir). Hasta hoy esto solo existia dentro de
                          una revision de piso, que en prod nunca se abrio: las bajas se hacian por SQL.
                        -->
                        <button pButton type="button" class="p-button-sm p-button-text" severity="danger"
                          (click)="pedirBajaRack(s.pasillo, s.celda)" [attr.aria-label]="'Dar de baja el rack ' + zona() + s.pasillo + dos(s.celda.rack)">
                          <span class="p-button-icon pi pi-ban" aria-hidden="true"></span><span class="p-button-label">Dar de baja el rack</span>
                        </button>
                      }
                      <!--
                        [UB.VN.12] La salida del estado «baja». Hasta hoy el panel de un rack dado de
                        baja no ofrecia NADA: ni imprimir, ni ubicar, ni volver. La unica vuelta vivia
                        en la barra de deshacer, que dura lo que dura la pantalla, asi que una baja de
                        otro dia o de otra persona solo se revertia por SQL. Medido el 2026-12-18: 34
                        ubicaciones asi en prod, 24 en La Piedad Abastos y 10 en Padre Hidalgo.
                        Va donde estaba la baja, con la misma llave, y NO en rojo: devuelve el lugar.
                      -->
                      @if (puedeGestionar() && s.celda.estado === 'baja') {
                        <button pButton type="button" class="p-button-sm p-button-outlined"
                          (click)="pedirAltaRack(s.pasillo, s.celda)" [attr.aria-label]="'Dar de alta el rack ' + zona() + s.pasillo + dos(s.celda.rack)">
                          <span class="p-button-icon pi pi-check-circle" aria-hidden="true"></span><span class="p-button-label">Dar de alta el rack</span>
                        </button>
                      }
                      <!-- [UB.RF.17] Q.4: el número del mapa lleva a donde se arregla — y desde
                           [UB.RF.30] el filtro por rack está en el repo, así que ya se puede prometer. -->
                      <button pButton type="button" class="p-button-sm p-button-outlined" (click)="verAsignacion()"><span class="p-button-icon pi pi-sitemap" aria-hidden="true"></span><span class="p-button-label">Asignar productos</span></button>
                      <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="verCarteles({ pasillo: s.pasillo, rack: s.celda.rack })"><span class="p-button-icon pi pi-print" aria-hidden="true"></span><span class="p-button-label">Imprimir {{ formatoCartel() === 'etiqueta' ? 'las etiquetas' : 'los carteles' }}</span></button>
                    </div>
                  } @else {
                    <p class="ub-hint">Este rack no tiene niveles dados de alta.</p>
                  }
                </div>
              }
            </ng-template>

            <!-- El alta y los códigos libres NO son respuesta a tocar un rack: no viajan al panel de
                 encima, se quedan en la columna. -->
            <aside class="ub-block ub-side" [attr.aria-label]="angosto() ? 'Altas y códigos libres' : 'Detalle'">
              @if (!angosto()) {
                <ng-container [ngTemplateOutlet]="detalleDelRack" [ngTemplateOutletContext]="{ enPeek: false }" />
              }

              @if (puedeGestionar()) {
                <form class="ub-step" (ngSubmit)="crear()" aria-labelledby="ub-h-alta">
                  <h3 id="ub-h-alta">Dar de alta una ubicación</h3>
                  <label class="ub-field" for="ub-code">Código
                    <input pInputText id="ub-code" name="code" class="mono" autocomplete="off" [ngModel]="codigo()" (ngModelChange)="onCodigo($event)" placeholder="BA053" maxlength="12" [attr.aria-invalid]="codigo() && !parsed().ok" aria-describedby="ub-code-help" />
                  </label>
                  <span id="ub-code-help" class="ub-sub" [class.ub-bad]="codigo() && !parsed().ok">{{ ayudaCodigo() }}</span>
                  <!-- [UB.CR.3.16] La ayuda se LEE con el campo (aria-describedby). Si ademas es
                       region viva, el lector la dice en CADA tecla: cinco veces por codigo, cuatro
                       de ellas sobre un codigo a medias. Aqui solo se anuncia el veredicto, cuando
                       el codigo ya esta completo. -->
                  <span class="sr-only" role="status" aria-live="polite">{{ avisoCodigo() }}</span>
                  <label class="ub-field" for="ub-tipo">Tipo
                    <p-select inputId="ub-tipo" name="tipo" [options]="tipos" optionLabel="label" optionValue="key" [ngModel]="tipo()" (onChange)="tipo.set($event.value)" appendTo="body" placeholder="Sin tipo" [showClear]="true" />
                  </label>
                  @if (crearErr(); as e) { <span class="ub-sub ub-bad" role="alert">{{ e }}</span> }
                  @if (creada(); as c) { <span class="ub-sub ub-ok" role="status">{{ c }} quedó dada de alta.</span> }
                  <button pButton type="submit" class="p-button-sm" [disabled]="!parsed().ok || creando()" [loading]="creando()"><span class="p-button-label">Dar de alta</span></button>
                </form>
              }

              @if (legado().length) {
                <div class="ub-step">
                  <h3>Con código libre ({{ legado().length }})</h3>
                  <!-- [UB.RF.17] Antes decía «se recodifican desde Mantenimiento», y esa pantalla no existe
                       (UB.4 no tiene código ni endpoint). Un texto que manda a un lugar inexistente es peor
                       que no decir nada: la persona lo busca. -->
                  <p class="ub-hint">Se dieron de alta en Entradas antes del formato nuevo. Siguen valiendo y se pueden usar; todavía no hay forma de recodificarlas desde la suite.</p>
                  <ul class="ub-levels">
                    @for (n of legado(); track n.id) {
                      <li class="ub-level"><span class="ub-code mono">{{ n.code }}</span><span class="ub-level-txt">{{ n.label || 'Sin nombre' }}@if (n.renglones_con_cantidad) { · <b>{{ n.renglones_con_cantidad }} con mercancía</b> }</span><span class="ub-chip ub-chip-{{ n.estado }}">{{ estadoTxt(n.estado) }}</span></li>
                    }
                  </ul>
                </div>
              }
            </aside>
          </div>

          <!-- [UB.RC.5] Sin ancho, encima: el panel no cabe al lado y abajo queda fuera de la vista.
               app-side-peek es la pieza del sistema para esto (ley 14) y trae lo que una hoja
               inventada no traeria: cierra con Esc, atrapa el foco y lo devuelve al rack. -->
          @if (angosto()) {
            <app-side-peek [open]="!!sel()" (openChange)="alCerrarElPeek($event)" [title]="tituloDelRack()">
              <ng-container [ngTemplateOutlet]="detalleDelRack" [ngTemplateOutletContext]="{ enPeek: true }" />
            </app-side-peek>
          }
          }
        }
      }
    </div>
  `,
  styles: [`
    :host { display:block; }
    .surf-page-head { display:flex; justify-content:space-between; align-items:center; gap:1rem; flex-wrap:wrap; margin-bottom:.5rem; }
    .ub-head-text { display:flex; flex-wrap:wrap; align-items:baseline; gap:.35rem .75rem; min-width:0; }
    .ub-head-text h1 { margin:0; font-size:var(--fs-h2); font-weight:700; letter-spacing:-.01em; }
    /* [UB.RF.19] El almacen, en el titulo: mismo tamano, menos peso. No es metadato. */
    .ub-wh { font-weight:500; color:var(--text-muted); }
    .ub-meta { font-size:var(--fs-xs); color:var(--text-muted); }
    .ub-actions { display:flex; flex-wrap:wrap; gap:.5rem; align-items:center; }
    /* ::ng-deep sólo para el ancho del p-select de PrimeNG (vendor). */
    :host ::ng-deep .ub-sel { min-width:12rem; }
    app-metric-strip { display:block; margin-bottom:.75rem; }
    /* [UB.IU.1] La tira en una linea. Mismo tamano de letra que un subtitulo, no mas chico: lo que
       se lee de pie en un pasillo no se achica para que entre. */
    .ub-kpis-linea { margin:0 0 .6rem; font-size:var(--fs-sm); color:var(--text-muted); line-height:1.45; }
    .ub-split { display:flex; flex-wrap:wrap; gap:.75rem; align-items:flex-start; }
    .ub-block { border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); min-width:0; flex:999 1 36rem; }
    /* [UB.RC.5] Sin scroll-margin-top: era el aire que necesitaba el auto-scroll de [UB.RF.35], y el
       auto-scroll se retiro. Las dos medidas de aqui son la cuenta que decide si el panel cabe al lado. */
    .ub-side { flex:1 1 20rem; }
    .ub-bh { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:.5rem; padding:.6rem .85rem; border-bottom:1px solid var(--border-color); }
    /* [UB.RF.17] --focus-ring (anillo SÓLIDO), no --action-ring: ése es el halo translúcido de un
       box-shadow y como outline daba 1.56:1 en claro y 1.07:1 sobre una celda pintada. El mapa se
       recorre con flechas: su anillo es el único indicador de dónde está la persona. */
    .ub-cell:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    .ub-legend { display:flex; flex-wrap:wrap; gap:.4rem .9rem; font-size:var(--fs-xs); color:var(--text-muted); }
    .ub-legend span { display:inline-flex; align-items:center; gap:.35rem; }
    .ub-sw { display:inline-flex; align-items:center; justify-content:center; width:1rem; height:1rem; border-radius:3px; }
    .ub-sw .pi { font-size:var(--fs-nano); }
    .ub-grid-wrap { overflow-x:auto; padding:.75rem .85rem .25rem; display:flex; flex-direction:column; gap:var(--sp-5); }
    /* ⛔ [UB.CR.3.12] Sin esto, el [hidden] del mapa NO esconde nada: el display:flex de arriba
       es de autor y le gana al [hidden] { display:none } del navegador. La rejilla seguía pintada
       debajo del editor de planta, con sus racks clicables, todo el rato que alguien acomodaba. */
    .ub-grid-wrap[hidden] { display:none; }
    /* [UB.PL] El croquis: los renglones de la tienda, y en cada uno sus piezas de izquierda a
       derecha. Se agrupa con ESPACIO; el borde de 1px es lo unico que delimita cada mueble. */
    /* [UB.PL.26] La ventana de acomodar: el editor del plano y, debajo, el panel de configurar. */
    .ub-acomodo { display:flex; flex-direction:column; gap:var(--sp-2); padding:.75rem .85rem; }
    .ub-ac-retiro { margin-top:var(--sp-3); padding-top:var(--sp-2); border-top:1px solid var(--border-color); }
    .ub-ac-sacar { width:auto; padding:.3rem .6rem; font:inherit; font-size:var(--fs-xs); color:var(--text-muted); align-self:flex-start;
      border:1px dashed var(--border-color); border-radius:var(--r-sm); background:none; }
    .ub-ac-sacar:not(:disabled) { color:var(--text-main); cursor:pointer; }
    @media (pointer:coarse) { .ub-ac-sacar { min-height:2.75rem; } }

    /* [UB.PL.12] El panel donde se contesta qué es el mueble y qué lleva cada cara. */
    .ub-ac-config { display:flex; flex-direction:column; gap:var(--sp-2); padding:.6rem .5rem; margin-top:var(--sp-2);
      border:1px solid var(--action); border-radius:var(--r-md); background:var(--card-bg); }
    .ub-ac-cfg-head { display:flex; align-items:center; justify-content:space-between; gap:var(--sp-2); }
    .ub-ac-cfg-fila { display:flex; flex-wrap:wrap; align-items:flex-end; gap:var(--sp-2); }
    .ub-ac-cfg-campo { display:flex; flex-direction:column; gap:.15rem; min-width:9rem; }
    .ub-ac-cfg-campo.corto { min-width:4.5rem; }
    .ub-ac-cfg-campo > span { color:var(--text-muted); font-size:var(--fs-nano); text-transform:uppercase; letter-spacing:.05em; }
    .ub-ac-cfg-campo input, .ub-ac-cfg-campo select, .ub-ac-cfg-cara select, .ub-ac-cfg-cara input {
      font:inherit; font-size:var(--fs-xs); padding:.3rem .4rem; border:1px solid var(--border-color);
      border-radius:var(--r-sm); background:var(--card-bg); color:var(--text-main); }
    .ub-ac-cfg-cara { display:flex; flex-wrap:wrap; align-items:center; gap:.35rem; padding:.3rem;
      border-radius:var(--r-sm); background:var(--surface-2); }
    .ub-ac-cfg-cara input.corto { width:4rem; }
    .ub-ac-cfg-a { color:var(--text-muted); font-size:var(--fs-xs); }
    .ub-ac-cfg-cuenta { color:var(--text-main); font-size:var(--fs-xs); }
    .ub-ac-cfg-lugar { color:var(--text-muted); font-size:var(--fs-nano); }
    @media (pointer:coarse) { .ub-ac-cfg-campo input, .ub-ac-cfg-campo select, .ub-ac-cfg-cara select { padding:.6rem .5rem; } }

    /* [UB.PL.26] R4 El croquis A ESCALA: una rejilla con dos pistas por cuadro y por eje. La pista
       vacia mide media celda (--ub-q2), asi que un corredor de un cuadro mide una celda; la que lleva
       una cara crece a lo que la cara pida. A lo ancho se desplaza dentro de su caja; a lo alto, con
       la pagina (un desplazamiento vertical dentro de otro atrapa el dedo). */
    .ub-croquis { --ub-q3:.625rem; display:grid; justify-content:start; align-content:start; padding:.75rem .85rem .25rem; overflow-x:auto; }
    .ub-mueble { display:flex; flex-direction:column; gap:.3rem; padding:.35rem; margin:.15rem; min-width:0; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); }
    /* El nombre se acomoda al largo de sus racks, y no al reves: sin esto, «ANAQUEL DE PASILLO A ·
       NONES» ensancha las pistas y una cara de 3 racks se ve de 5. En una cara de pie el eje en
       linea es el vertical, asi que la misma regla vale para las dos. */
    .ub-croquis .ub-ph { contain:inline-size; overflow-wrap:anywhere; }
    /* [UB.PL.26] Los racks se reparten el ancho de su mueble, y no al reves. Con un minimo propio en
       la columna (1.75rem; 2.75rem con el dedo), cuando la pantalla no alcanza las pistas se quedan en
       --ub-q3 y la fila se sale del marco: medido el 2026-12-18 a 390 px con el dedo, el anaquel media
       448 px y sus racks 530, y del 19 al 22 quedaban fuera. Ahora el cuadro pide su ancho (lo que hace
       crecer las pistas cuando hay lugar, igual que antes: 28 px en escritorio) pero cede hasta caber.
       Cuando cede, lo que lo sostiene es --ub-q3: con .625rem el anaquel de 11 racks deja 24 px por
       cuadro; con el dedo, 1.1rem deja 44 px desde 4 racks y ~31 px con uno solo (alto, siempre 44).
       Una cara de pie no entra: sus racks corren hacia abajo y el alto no tiene ese tope. */
    .ub-croquis .ub-mueble:not(.ub-de-lado) .ub-nums, .ub-croquis .ub-mueble:not(.ub-de-lado) .ub-celdas { grid-template-columns:repeat(var(--ub-cols), minmax(0, 1fr)); }
    .ub-croquis .ub-mueble:not(.ub-de-lado) .ub-cell { inline-size:1.75rem; max-inline-size:100%; justify-self:center; }
    .ub-croquis .ub-via { contain:size; white-space:nowrap; }
    .ub-croquis .ub-via span { font-size:var(--fs-micro); }
    /* El frente de la cara es el lado de su regleta: arriba si mira arriba, abajo si mira abajo. */
    .ub-mira-abajo .ub-frente { flex-direction:column-reverse; }
    /* Una cara de lado: sus racks corren de arriba abajo, con su numero del lado al que mira y su
       nombre de pie, que se lee de arriba abajo como el rotulo del corredor. */
    .ub-de-lado .ub-cara-bloque { display:flex; gap:.3rem; }
    .ub-de-lado .ub-ph { writing-mode:vertical-rl; }
    .ub-de-lado .ub-frente { flex-direction:row; }
    .ub-mira-derecha .ub-frente { flex-direction:row-reverse; }
    .ub-de-lado .ub-nums { grid-template-columns:minmax(1.75rem, auto); grid-template-rows:repeat(var(--ub-cols), auto); }
    .ub-de-lado .ub-celdas { grid-template-columns:minmax(1.75rem, auto); grid-template-rows:repeat(var(--ub-cols), auto); }
    .ub-de-lado .ub-rh { height:2.25rem; display:flex; align-items:center; justify-content:center; }
    /* El corredor de pie, entre dos caras de lado. */
    .ub-via.de-lado { flex-direction:column; margin:0 .15rem; }
    .ub-via.de-lado::before, .ub-via.de-lado::after { border-top:0; border-left:1px dashed var(--border-color); }
    .ub-via.de-lado span { writing-mode:vertical-rl; }
    /* La marca de un hueco comprimido: dos trazos, como un plano cortado. */
    .ub-corte { align-self:center; height:.35rem; border-block:1px solid var(--text-faint); opacity:.6; }
    .ub-corte.de-lado { align-self:stretch; justify-self:center; height:auto; width:.35rem; border-block:0; border-inline:1px solid var(--text-faint); }
    .ub-avisos-plano { list-style:none; margin:0; padding:0 .85rem; display:flex; flex-direction:column; gap:.25rem; }
    /* [UB.CR.3.8] La FORMA dice qué mueble es; el relleno de los cuadros dice cómo le va. Son dos
       canales y no compiten: ningún tipo se distingue por color. El anaquel de pasillo es el caso
       base —el mueble largo de esquinas rectas— y los demás se apartan de él. */
    .ub-m-anaquel { border-radius:var(--r-sm); }
    /* [UB.CR.3.14] Medido con la formula de WCAG sobre los tokens: --border-color da 1.27:1 en claro
       y 1.19:1 en oscuro contra la tarjeta. Sirve para separar, no para DECIR. Estos tres trazos si
       dicen (dos caras, no guarda codigos con mercancia, acomodo propuesto), asi que pasan a
       --text-faint: 5.28:1 en claro y 5.25:1 en oscuro, arriba del 3:1 que pide un objeto que porta
       informacion. Control del instrumento: negro sobre blanco 21.00 y #777 sobre blanco 4.48. */
    .ub-m-anaquel.doble { border-left:3px solid var(--text-faint); border-right:3px solid var(--text-faint); }
    /* Una cabecera es la punta de un anaquel: una sola cara, redondeada por el lado que da al paso. */
    .ub-m-cabecera { border-radius:var(--r-sm) var(--r-2xl) var(--r-2xl) var(--r-sm); }
    /* Una isla se rodea por los cuatro lados. */
    .ub-m-isla { border-radius:var(--r-2xl); }
    /* Caja y mostrador están en el croquis para ubicarse y NO guardan mercancía con código. */
    .ub-m-caja, .ub-m-mostrador { border-style:dashed; border-color:var(--text-faint); background:var(--surface-ground); }
    /* [UB.CR.3.7] Lo propuesto se ve propuesto: un marco punteado alrededor de TODO el dibujo. ⛔ No
       se puntea cada mueble: ahí el punteado ya significa «no guarda mercancía con código», y un
       mismo trazo con dos significados deja de decir cualquiera de los dos. */
    .ub-croquis.propuesto { border:1px dashed var(--text-faint); border-radius:var(--r-md); }

    /* ── [UB.CR.4.6] El piso pintado por trabajo ──────────────────────────────────────────────
       El color codifica dato (data-viz), que es la unica excepcion a «neutro por defecto». Y NO
       es el unico portador: cada cuadro lleva su numero, que es lo que sobrevive en Alto Contraste
       y lo que lee quien no distingue estos tonos. */
    .ub-capas { display:flex; flex-wrap:wrap; align-items:center; gap:var(--sp-2) var(--sp-3); padding:0 .85rem .5rem; }
    .ub-capa-sw { display:inline-flex; border:1px solid var(--border-color); border-radius:var(--r-md); overflow:hidden; }
    .ub-capa-sw button { font:inherit; font-size:var(--fs-xs); padding:.3rem .7rem; min-height:2rem; border:0; background:var(--card-bg); color:var(--text-muted); cursor:pointer; }
    .ub-capa-sw button.on { background:var(--surface-ground); color:var(--text-main); font-weight:600; }
    .ub-capa-sw button:focus-visible { outline:2px solid var(--focus-ring); outline-offset:-2px; }
    .ub-leyenda-trabajo { display:flex; flex-wrap:wrap; align-items:center; gap:var(--sp-1) var(--sp-3); }
    .ub-leyenda-t { font-size:var(--fs-micro); color:var(--text-muted); text-transform:none; }
    .ub-mezcla { display:flex; align-items:flex-start; gap:var(--sp-1); margin:0; padding:0 .85rem; }
    /* La rampa: de lo mas trabajado a lo que casi no se toca. */
    .ub-trab { border:1px solid var(--border-color); }
    .ub-t0 { background:#B91C1C; } .ub-t0 .ub-cell-n { color:#fff; }
    /* Medido: blanco sobre este naranja da 3.56 -- NO pasa AA. Con texto oscuro da 5.90. */
    .ub-t1 { background:#EA580C; } .ub-t1 .ub-cell-n { color:#1C1917; }
    .ub-t2 { background:#F59E0B; } .ub-t2 .ub-cell-n { color:#1C1917; }
    .ub-t3 { background:#FCD34D; } .ub-t3 .ub-cell-n { color:#1C1917; }
    .ub-t4 { background:#FEF3C7; } .ub-t4 .ub-cell-n { color:#1C1917; }
    .ub-t5 { background:var(--surface-ground); } .ub-t5 .ub-cell-n { color:var(--text-muted); }
    /* ⛔ Lo NO MEDIDO no es un tramo: no lleva color de la rampa, lleva trazo punteado y «—». */
    .ub-t-1 { background:transparent; border:1px dashed var(--text-faint); }
    .ub-cell-n.sin { color:var(--text-faint); font-weight:400; }
    .ub-sw { width:.85rem; height:.85rem; border-radius:var(--r-sm); display:inline-block; vertical-align:-2px; margin-right:.25rem; border:1px solid var(--border-color); }
    .ub-sw.ub-tsin { background:transparent; border:1px dashed var(--text-faint); }
    .ub-propuesto { display:flex; align-items:center; gap:.5rem; margin:0 .85rem .25rem; font-size:var(--fs-sm); color:var(--fg-2); }
    .ub-cara-bloque { display:flex; flex-direction:column; gap:.2rem; }

    /* -- [UB.CR.5.2] El volumen: el MISMO marcado, otra pintura ----------------------------
       Nada de 3D con transform sobre los botones: el hit-test, el foco y el orden del DOM
       quedan intactos, que es lo que [UB.CR.5.4] exige. El alto se dibuja como la PARED del
       mueble, inclinada, con un piso marcado por nivel. --ub-alto es 0..1; si la cara no se
       pudo medir el estilo cae al 0 del var() y no hay pared, nunca una pared en cero que se
       lea como «es un mueble raso». */
    .ub-croquis.volumen { padding-top:2.25rem; }
    .ub-croquis.volumen .ub-cara-bloque { position:relative; }
    /* [UB.PL.26] R4: la pared no ocupa lugar en la rejilla, para que cambiar de capa no mueva ningun
       mueble; se dibuja sobre el aire de enfrente. En una cara de pie la pared va a su costado. */
    .ub-croquis.volumen .ub-de-lado .ub-cara-bloque::after {
      inset-inline:auto; top:0; left:100%; height:100%; width:calc(var(--ub-alto, 0) * 2.6rem);
      background:
        linear-gradient(to bottom, var(--border-color) 0 var(--ub-poste), transparent var(--ub-poste) calc(100% - var(--ub-poste)), var(--border-color) calc(100% - var(--ub-poste))),
        linear-gradient(to right, transparent calc(100% - var(--ub-zocalo)), var(--border-color) calc(100% - var(--ub-zocalo))),
        repeating-linear-gradient(to right, var(--border-color) 0 1px, var(--hover-bg) 1px var(--ub-piso));
      border:1px solid var(--border-color); border-left:0; transform:skewY(-34deg); transform-origin:top left;
    }
    .ub-croquis.volumen .ub-cara-bloque .ub-celdas { position:relative; z-index:1; }
    /* -- [UB.RC.1] La anatomía del mueble: un riel portaetiqueta POR NIVEL -------------------
       ⛔ El defecto que corrige: la pared se rayaba con un paso FIJO (.48rem), así que el número
       de rayas salía del ALTO DIBUJADO y no de los niveles. Medido en prod el 2026-12-18: el
       techo son los 9 niveles del pasillo TB, así que TA y TC (6 niveles, 22 y 21 racks) medían
       1.73rem de pared y les tocaban 3.6 rayas para 6 pisos. Quien mira un mueble en volumen
       cuenta pisos, así que el paso sale del dato
       (la variable --ub-niveles, que es lo que devuelve rielesDelMueble), no del tamaño.
       ⭐ Todo es PINTURA sobre el mismo ::after, que no ocupa lugar en la rejilla ([UB.PL.26] R4):
       el copete, el zócalo, los postes y los rieles no ensanchan la cara, y el plano sigue a escala.
       El max(1, …) evita dividir por cero si alguna vez llegara --ub-niveles:0 con pared.

       ⛔ Lo que [UB.RC.1] pide y NO cabe acá: el código y la cuenta ESCRITOS en cada riel. La pared
       mide --ub-alto × 2.6rem, o sea 41.6 px en el techo, y repartida en los 9 niveles de TB deja
       4.62 px por riel (lo mismo en TA y TC: 27.7 px entre 6). El texto más chico de esta suite es
       --fs-xs = 12 px y lo legible arranca cerca de 9: pediría 2.6 veces el alto que hay. Así que
       el riel se dibuja y el código se lee al tocar el rack, que es donde ya vive ([UB.RC.4]). */
    .ub-croquis.volumen .ub-cara-bloque { --ub-piso:calc(100% / max(1, var(--ub-niveles, 1))); --ub-zocalo:.18rem; --ub-poste:2px; }
    .ub-croquis.volumen .ub-cara-bloque::after {
      content:''; position:absolute; inset-inline:0; top:100%;
      height:calc(var(--ub-alto, 0) * 2.6rem);
      background:
        linear-gradient(to right, var(--border-color) 0 var(--ub-poste), transparent var(--ub-poste) calc(100% - var(--ub-poste)), var(--border-color) calc(100% - var(--ub-poste))),
        linear-gradient(to bottom, transparent calc(100% - var(--ub-zocalo)), var(--border-color) calc(100% - var(--ub-zocalo))),
        repeating-linear-gradient(to bottom, var(--border-color) 0 1px, var(--hover-bg) 1px var(--ub-piso));
      border:1px solid var(--border-color); border-top:0;
      transform:skewX(-34deg); transform-origin:top left; pointer-events:none;
    }
    /* El copete: el cartel del pasillo se lee como el copete del mueble. Sólo fondo y una línea
       por dentro — nada que cambie el alto del rótulo, que ya vive en la pista de la rejilla.

       ⛔ Y TOPE DE DOS RENGLONES, que es lo que la pantalla enseñó el 2026-12-18. Con fondo y sin
       tope, en una cara angosta el cartel dejaba de ser un copete y se volvía el mueble entero, con
       los cuadros de producto aplastados abajo. Medido en prod, en los 4 almacenes que tienen caras
       dibujadas — alto del rótulo antes → después:
         CEDIS              cara  60×220   162 px (74 % de la cara) → 36 px (38 %)
         La Piedad Abastos  cara  32×328   270 px (82 %)            → 36 px (38 %)
         Yurécuaro          cara  32×328   270 px (82 %)            → 36 px (38 %)
         Padre Hidalgo      cara 352×94     36 px (38 %)            → 36 px (38 %)
       Padre Hidalgo es el control: donde el rótulo ya entraba en dos renglones, la regla no cambia
       nada. El texto completo no se pierde — sigue en el DOM para el lector de pantalla, se oye en
       altoAria y queda en el title.
       ⚠️ Lo que esto NO arregla: en una cara de 32 px el copete recortado dice «Anaquel de…» y no
       identifica el pasillo. Para eso hace falta un rótulo corto propio de las caras angostas. */
    .ub-croquis.volumen .ub-ph {
      background:var(--hover-bg); box-shadow:inset 0 -1px 0 var(--border-color);
      display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2;
      overflow:hidden; text-overflow:ellipsis;
    }
    /* Sin alto medido no hay pared: se dice con marco punteado, como [UB.CR.3.7] con el acomodo. */
    .ub-croquis.volumen .ub-sin-alto { outline:1px dashed var(--text-faint); outline-offset:3px; border-radius:var(--r-sm); }
    .ub-croquis.volumen .ub-sin-alto::after { content:none; }
    .ub-vol-h { font-weight:400; text-transform:none; letter-spacing:0; color:var(--text-faint); }
    .ub-leyenda-vol { display:flex; flex-wrap:wrap; align-items:center; gap:var(--sp-1) var(--sp-3); }
    /* En Alto Contraste el degradado no sobrevive: la pared se dibuja con borde, que si. */
    @media (forced-colors: active) {
      .ub-croquis.volumen .ub-cara-bloque::after { background:none; border:1px solid CanvasText; }
    }
    .ub-pieza { border:1px solid var(--border-color); border-radius:var(--r-md); padding:.5rem .6rem; display:flex; flex-direction:column; gap:.3rem; min-width:min-content; }
    /* Una cabecera es un mueble corto y de una cara: se ve distinta de un anaquel sin usar otro color. */
    .ub-pieza-cabecera { border-style:dashed; }
    .ub-pieza-caja, .ub-pieza-mostrador { background:var(--hover-bg); align-self:center; }
    /* [UB.RF.18] Un bloque por pasillo: los dos frentes se agrupan por ESPACIO, no por una caja mas. */
    .ub-pasillo { display:flex; flex-direction:column; gap:.3rem; min-width:min-content; }
    .ub-ph { font-size:var(--fs-xs); font-weight:600; color:var(--text-muted); margin:0; text-transform:uppercase; letter-spacing:.04em; }
    .ub-ph b { color:var(--text-main); font-size:var(--fs-sm); }
    .ub-corredor { display:grid; grid-template-columns:3.5rem 1fr; gap:.15rem .6rem; align-items:center; }
    /* [UB.RC.2] Una pieza de un solo frente -- hoy las 9 cabeceras -- no lleva la columna de
       3.5rem de la etiqueta «nones/pares», porque no hay dos frentes que distinguir: sin esta
       regla la unica fila de racks quedaria sangrada contra un hueco vacio. */
    .ub-pasillo.una-cara .ub-corredor { grid-template-columns:1fr; }
    .ub-cara { font-size:var(--fs-micro); color:var(--text-muted); text-align:right; white-space:nowrap; }
    .ub-frente { display:flex; flex-direction:column; gap:.15rem; }
    .ub-nums, .ub-celdas { display:grid; grid-template-columns:repeat(var(--ub-cols), minmax(1.75rem, 1fr)); gap:.25rem; }
    /* El corredor: la linea que separa los dos frentes es el pasillo por el que se camina. */
    .ub-via { grid-column:1 / -1; display:flex; align-items:center; gap:.5rem; margin:.15rem 0; }
    .ub-via::before, .ub-via::after { content:''; flex:1; border-top:1px dashed var(--border-color); }
    .ub-via span { font-size:var(--fs-nano); color:var(--text-faint); text-transform:uppercase; letter-spacing:.08em; }
    /* [GP.RF.12] 11 px (antes 10): piso de letra para etiquetas y chips. */ .ub-rh { text-align:center; font-size:var(--fs-micro); color:var(--text-muted); }
    .ub-cell { height:2.25rem; border-radius:var(--r-sm); border:1px solid transparent; cursor:pointer; padding:0; display:inline-flex; align-items:center; justify-content:center; color:var(--text-main); }
    .ub-cell .pi { font-size:var(--fs-xs); }
    /* [GP.RF.12] 11 px es el piso de letra: el dato principal del mapa no puede ir por debajo. */
    .ub-cell-n { font-size:var(--fs-micro); font-weight:700; color:var(--card-bg); }
    /* [UB.CR.3.15] Con el dedo, el cuadro medía 28 px de ancho (1.75rem) por 44 de alto: alto para
       el pulgar, angosto para el pulgar. Con puntero grueso el ancho minimo sube a 44 y la fila se
       desliza -- .ub-grid-wrap y .ub-croquis ya tienen overflow-x. */
    @media (pointer: coarse) {
      .ub-cell { height:2.75rem; }
      .ub-nums, .ub-celdas { grid-template-columns:repeat(var(--ub-cols), minmax(2.75rem, 1fr)); }
      /* [UB.PL.26] R4: con el dedo la celda mide 44 px por lado, tambien de pie. */
      .ub-croquis { --ub-q3:1.1rem; }
      .ub-croquis .ub-mueble:not(.ub-de-lado) .ub-cell { inline-size:2.75rem; }
      .ub-de-lado .ub-celdas { grid-template-columns:minmax(2.75rem, auto); }
      .ub-de-lado .ub-rh { height:2.75rem; }
      /* Los botones de la capa tambien se tocan con el dedo. */
      .ub-capa-sw button { min-height:2.75rem; }
    }
    .ub-cell.sel { outline:3px solid var(--action); outline-offset:2px; }
    .ub-c-activa { background:var(--text-muted); border-color:var(--text-muted); }
    .ub-c-contenido { background:var(--warn-soft-bg); border-color:var(--warn-border); color:var(--warn-soft-fg); }
    /* [UB.VN.11] El texto va con --bad-soft-fg, no --bad-fg: sobre --bad-soft-bg el crudo da 3.95:1
       (bajo el piso AA de 4.5) y el soft da 6.80:1 en claro y 7.50:1 en oscuro. El BORDE si queda
       con --bad-fg: un borde pide 3:1, no 4.5:1, y es lo que hace reconocible la celda de lejos. */
    .ub-c-bloqueada { background:var(--bad-soft-bg); border:2px solid var(--bad-fg); color:var(--bad-soft-fg); }
    /* [UB.RF.17] «Dada de baja» y «sin dar de alta» se distinguían sólo por un relleno a 1.10:1 y un
       borde a 1.27:1 contra la tarjeta — por debajo del 3:1 que pide un objeto que porta información.
       Ahora: baja = borde sólido + guion; vacío = borde punteado. Trazo e ícono, no sólo color. */
    .ub-c-baja { background:var(--hover-bg); border:1px solid var(--text-muted); color:var(--text-muted); }
    .ub-c-vacio { background:transparent; border:1px dashed var(--text-muted); }
    .ub-step { padding:.75rem .85rem; border-top:1px solid var(--border-color); display:flex; flex-direction:column; gap:.5rem; }
    .ub-side > .ub-step:first-child { border-top:0; }
    .ub-step h3 { font-size:var(--fs-sm); font-weight:700; margin:0; }
    .ub-levels { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.4rem; }
    .ub-level { display:grid; grid-template-columns:auto 1fr auto auto; gap:.15rem .6rem; align-items:center; padding:.45rem .6rem; border:1px solid var(--border-color); border-radius:var(--r-sm); }
    /* [UB.RF.30] Los productos del rack. Se agrupan con espacio y un filete, sin caja nueva. */
    .ub-rackprod { margin:.6rem 0 0; padding:.5rem 0 0; border-top:1px solid var(--border-color); }
    /* [UB.RF.31] Fitts: el boton de quitar se toca con el pulgar, igual que en Asignacion. */
    .ub-tap { min-height:2.75rem; }
    @media (pointer: fine) { .ub-tap { min-height:2.25rem; } }
    .ub-rackprod-q { display:flex; flex-wrap:wrap; align-items:center; gap:.25rem .5rem; padding:0 .4rem .3rem; }
    .ub-rackprod-h { margin:0 0 .35rem; font-size:var(--fs-sm); font-weight:700; }
    .ub-rackprod-l { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.15rem; }
    .ub-rackprod-i { display:flex; flex-wrap:wrap; align-items:baseline; gap:.1rem .5rem; width:100%; min-height:2.25rem;
      text-align:left; padding:.3rem .4rem; background:none; border:0; border-radius:var(--r-sm); color:var(--text-main); font:inherit; cursor:pointer; }
    .ub-rackprod-i:hover { background:var(--hover-bg); }
    .ub-rackprod-i:focus-visible { outline:2px solid var(--focus-ring); outline-offset:-2px; }
    .ub-rackprod-n { font-weight:600; overflow-wrap:anywhere; }
    .ub-level .ub-sub { grid-column:1 / -1; }
    .ub-code { font-size:var(--fs-lg); font-weight:600; }
    .ub-level-txt { font-size:var(--fs-xs); color:var(--text-muted); min-width:0; }
    .ub-level-txt b { color:var(--text-main); font-weight:600; }
    .ub-chip { font-size:var(--fs-micro); padding:.1rem .45rem; border-radius:999px; border:1px solid var(--border-color); white-space:nowrap; }
    .ub-chip-activa { background:var(--ok-soft-bg); color:var(--ok-soft-fg); border-color:var(--ok-border); }
    .ub-chip-bloqueada { background:var(--bad-soft-bg); color:var(--bad-soft-fg); border-color:var(--bad-border); }
    .ub-chip-baja { background:var(--hover-bg); color:var(--text-muted); }
    .ub-field { display:flex; flex-direction:column; gap:.25rem; font-size:var(--fs-xs); color:var(--text-muted); }
    .ub-field input { font-size:var(--fs-body); height:2.5rem; }
    .ub-sub { font-size:var(--fs-xs); color:var(--text-muted); }
    .ub-sub.ub-bad { color:var(--bad-fg); }
    /* [GP.RF.13] texto: el tono para texto (el de relleno no llega a 4.5:1). */ .ub-sub.ub-ok { color:var(--ok-soft-fg); }
    .ub-ti { padding-block:var(--sp-2); border-top:1px solid var(--border-color); }
    .ub-hint { font-size:var(--fs-xs); color:var(--text-muted); margin:0; padding:0 .85rem .7rem; }
    .ub-step .ub-hint { padding:0; }
    /* [UB.RF.10] Imprimir carteles: el panel de alcance y la vista previa ocupan todo el ancho. */
    .ub-imprimir, .ub-carteles { flex:1 1 100%; margin-bottom:.75rem; }
    .ub-carteles { padding:.75rem .85rem; }
    .ub-imprimir { border-top:1px solid var(--border-color); }
    .ub-acts { display:flex; flex-wrap:wrap; justify-content:flex-end; gap:.5rem; }
    .ub-acts-start { justify-content:flex-start; flex-wrap:wrap; }
    .ub-note:not(.ub-note-bad) { align-items:center; }
    .ub-note:not(.ub-note-bad) .pi { color:var(--text-muted); }
    .ub-note span { flex:1; min-width:0; }
    .ub-legend b { color:var(--text-main); font-weight:700; }
    .num, .mono { font-family:var(--font-mono); font-variant-numeric:tabular-nums; white-space:nowrap; }
    .sr-only { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); border:0; }
    .ub-note { display:flex; gap:.5rem; align-items:flex-start; padding:.6rem .8rem; margin:.2rem 0 .6rem; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); font-size:var(--fs-sm); }
    .ub-note-bad { border-left:3px solid var(--bad-fg); }
    /* [UB.PL.13] El borde lleva --warn-fg porque es un BORDE; el icono lleva --warn-soft-fg porque
       es texto: sobre blanco, --warn-fg da 2.15:1 y no pasa AA. */
    .ub-falta { border-left:3px solid var(--warn-fg); }
    .ub-note.ub-falta .pi { color:var(--warn-soft-fg); }
    .ub-note-bad .pi { color:var(--bad-fg); }
    .ub-errbox { display:flex; align-items:center; gap:.6rem; padding:.7rem .85rem; margin:.2rem 0 .6rem; border:1px solid var(--border-color); border-left:3px solid var(--bad-fg); border-radius:var(--r-md); background:var(--card-bg); }
    .ub-errbox .pi { color:var(--bad-fg); } .ub-errbox-txt { flex:1; font-size:var(--fs-sm); }
    .ub-empty { display:flex; flex-direction:column; align-items:center; gap:var(--sp-2); padding:var(--sp-6); text-align:center; color:var(--text-muted); font-size:var(--fs-sm); }
    .ub-empty .pi { font-size:var(--fs-lg); }
    .ub-skeleton { display:flex; flex-direction:column; gap:var(--sp-2); margin-top:var(--sp-4); }
    .ub-skel-row { height:var(--row-h-md); border-radius:var(--r-sm); background:var(--hover-bg); animation:ub-pulse 1.4s ease-in-out infinite; }
    @keyframes ub-pulse { 0%,100% { opacity:1; } 50% { opacity:.55; } }
    @media (prefers-reduced-motion: reduce) { .ub-skel-row { animation:none; } }
  `],
})
export class AlmacenUbicacionesMapaComponent implements OnInit {
  private readonly api = inject(AlmacenUbicacionesCatalogoService);
  private readonly auth = inject(AuthService);
  private readonly perms = inject(PermissionsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** `?vista=captura` — en la URL, para que el enlace se pueda compartir y el botón Atrás funcione. */
  private readonly vista = toSignal(this.route.queryParamMap.pipe(map((q) => q.get('vista'))), { initialValue: null });
  readonly enCaptura = computed(() => this.vista() === 'captura' && this.puedeGestionar());
  /** `[GP.11.5]` `?vista=carretas`: carretas y carritos del almacén. */
  readonly enCarretas = computed(() => this.vista() === 'carretas');
  /** `[ICR.Z0.2]` `?vista=revision`: la revisión del mapa contra el piso (capitán o supervisor). */
  readonly enRevision = computed(() => this.vista() === 'revision' && this.puedeRevisar());

  // ── [UB.RF.10] Carteles: uno, un rack, un pasillo o toda la zona ────────────────────────────────
  readonly imprimirAbierto = signal(false);
  readonly carteles = signal<CartelUbicacion[]>([]);
  /**
   * `[UB.RF.12]` Lo que imprimen los botones del mapa (un nivel o un rack): en TIENDA la etiqueta chica del
   * canto del anaquel, en BODEGA el cartel de media carta. `[ICR.Z.P2]` El panel de alcance (zona, pasillo,
   * papel) lo reemplazó «Etiquetas de nivel» (`app-ubicaciones-etiquetas-nivel`), que también anota lo impreso.
   */
  readonly formatoCartel = computed<FormatoCartel>(() => formatoPorZona(this.zona()));
  /** `[UB.RF.20]` El rollo se recuerda por máquina (el que eligió aquí o en «Etiquetas de nivel»). */
  rolloCartel(): RolloAmarillo { return rolloRecordado() ?? ROLLO_POR_OMISION; }

  abrirImpresion(): void { this.imprimirAbierto.update((v) => !v); this.carteles.set([]); }
  cerrarImpresion(): void { this.imprimirAbierto.set(false); this.carteles.set([]); }
  verCarteles(f: { pasillo?: string | null; rack?: number | null; code?: string }): void {
    this.carteles.set(cartelesDe(this.conFormato(), { zona: this.zona(), ...f }, this.data()?.warehouse?.code ?? null));
  }

  readonly skel = Array.from({ length: 6 });
  readonly tipos = [...LOCATION_KINDS];

  readonly data = signal<WarehouseLocationsResponse | null>(null);
  /** Folio de la consulta vigente: una respuesta vieja (cambio rápido de almacén) no pisa a la nueva. */
  private consulta = 0;
  /** `[UB.CR.3.5]` El folio del croquis, que desde hoy viaja aparte porque ya no va detrás. */
  private consultaCroquis = 0;
  readonly loading = signal(false);
  readonly err = signal<string | null>(null);
  readonly warehouseId = signal<string | null>(null);
  readonly zona = signal<LocationZone>('B');
  readonly sel = signal<{ pasillo: string; celda: Celda } | null>(null);
  /** `[UB.RF.30]` Los productos del rack seleccionado: se piden al seleccionarlo, no al cargar el mapa. */
  readonly prodRack = signal<ProductLocationsList | null>(null);

  /** `[UB.VN.9]` Qué se está por dar de baja, y con qué contarlo antes de confirmar. */
  readonly bajaAlcance = signal<Alcance | null>(null);
  readonly bajaUbis = signal<readonly UbicacionDelAlcance[]>([]);
  /** `[UB.VN.12]` Qué acto abre el diálogo: dar de baja lo que no existe, o devolver al mapa lo que sí. */
  readonly bajaAccion = signal<'baja' | 'alta'>('baja');


  /**
   * `[UB.VN.9]` Pide dar de baja un rack entero. La cuenta sale de los niveles que el mapa YA
   * tiene —su estado y sus productos asignados—, así que el diálogo abre con la cifra puesta.
   */
  pedirBajaRack(pasillo: string, celda: Celda): void {
    const rack = `${this.zona()}${pasillo}${this.dos(celda.rack)}`;
    this.bajaUbis.set(celda.niveles.map((n): UbicacionDelAlcance => ({
      code: n.code, estado: n.estado, productos: Number(n.productos_asignados ?? 0),
      motivo_estado: n.motivo_estado ?? null,
    })));
    this.bajaAccion.set('baja');
    this.bajaAlcance.set({ tipo: 'rack', rack });
  }

  /**
   * `[UB.VN.12]` Pide volver a dar de alta un rack que está de baja. **La misma pieza y el mismo
   * alcance que la baja**: lo único que cambia es el acto, así que no hay una segunda forma de
   * decir «este rack» que pueda desalinearse con la primera (ley 9).
   *
   * ⛔ Lleva los motivos de cada nivel, porque el diálogo los nombra antes de borrarlos: el
   * servidor pone `motivo_estado` en `null` y no hay historial donde buscarlos después.
   */
  /**
   * `[UB.VN.12]` El alta de UN nivel, por su id. Va por `binIds` y no por el código del rack para
   * que no toque a sus hermanos: en un rack mezclado, dar de alta el rack entero reactivaría
   * niveles que nadie pidió, y eso es justo lo que la baja por nivel quiso evitar.
   */
  pedirAltaNivel(n: { id: string; code: string; estado?: string | null; motivo_estado?: string | null }): void {
    this.bajaUbis.set([{ code: n.code, estado: n.estado, productos: 0, motivo_estado: n.motivo_estado ?? null }]);
    this.bajaAccion.set('alta');
    this.bajaAlcance.set({ tipo: 'niveles', binIds: [n.id], codes: [n.code] });
  }

  pedirAltaRack(pasillo: string, celda: Celda): void {
    const rack = `${this.zona()}${pasillo}${this.dos(celda.rack)}`;
    this.bajaUbis.set(celda.niveles.map((n): UbicacionDelAlcance => ({
      code: n.code, estado: n.estado, productos: Number(n.productos_asignados ?? 0),
      motivo_estado: n.motivo_estado ?? null,
    })));
    this.bajaAccion.set('alta');
    this.bajaAlcance.set({ tipo: 'rack', rack });
  }
  readonly cargandoProd = signal(false);
  readonly errProd = signal<string | null>(null);
  /**
   * `[UB.VN.7]` Si la lista del rack se topó, se dice con palabras y con la misma frase que las otras
   * dos pantallas. ⚠️ El universo de este panel es el RACK entero, no un nivel: acá nunca se cortó y
   * después se filtró —ese defecto era de Contenido y Asignación—, pero el corte sí era mudo.
   */
  readonly topeDelRack = computed(() => {
    const pr = this.prodRack();
    return pr ? avisoDeTope(pr.filas.length, pr.total) : null;
  });
  /** `[UB.RF.31]` La asignacion que se esta por quitar (confirmacion en linea, sin dialogo que tape el rack). */
  readonly porQuitar = signal<string | null>(null);
  readonly quitando = signal(false);
  private folioProd = 0;
  readonly selKey = computed(() => {
    const s = this.sel();
    return s ? s.pasillo + s.celda.rack : null;
  });

  /** Celda que recibe el foco del tabulador (roving): la elegida, o la primera. */
  readonly foco = signal<{ fi: number; ci: number }>({ fi: 0, ci: 0 });
  /** `[UB.PL.23]` El mismo roving para el croquis, con su propio orden de frentes. */
  readonly focoCro = signal<{ fi: number; ci: number }>({ fi: 0, ci: 0 });

  readonly zonaOpts = computed<SegOption[]>(() => [
    { label: `B · Bodega (${this.cuentaZona('B')})`, value: 'B' },
    { label: `T · Tienda (${this.cuentaZona('T')})`, value: 'T' },
  ]);

  /**
   * `[UB.RF.17]` Las ubicaciones que el mapa de esta zona SÍ recorre. Todo KPI se cuenta sobre esto,
   * no sobre el resumen del almacén: el resumen suma carretas, contenedores y la otra zona, y así
   * Zamora Centro publicaba «3 activas» con el mapa vacío (medido 2026-11-25).
   */
  private readonly enMapa = computed(() => this.conFormato().filter((u) => u.zona === this.zona() && u.estado !== 'baja'));
  /** Para la leyenda: si algún CUADRO del mapa lleva número. */
  readonly conProducto = computed(() => this.enMapa().filter((u) => u.productos_asignados > 0).length);
  /**
   * `[UB.RF.17]` Todo lo que esta pantalla muestra: el mapa de la zona **y** la lista de código libre.
   * Los KPI de contenido se cuentan sobre esto. Si se contaran sólo sobre el mapa, 8 Esquinas publicaría
   * «0 con mercancía» con su única ubicación —de código libre— diciendo «1 con mercancía» tres dedos
   * más abajo (medido 2026-11-25).
   */
  private readonly recorrible = computed(() => [...this.enMapa(), ...this.legado().filter((u) => u.estado !== 'baja')]);

  /**
   * `[UB.RF.17]` Las familias que no tienen pasillo ni rack y por lo tanto no caben en el mapa. Si no se
   * dicen, se cuelan en los KPI y la persona busca en el mapa algo que nunca va a estar ahí.
   */
  readonly fueraDelMapa = computed<{ texto: string; carretas: number } | null>(() => {
    const otras = (this.data()?.ubicaciones ?? []).filter((u) => u.familia !== 'ubicacion' && u.familia !== 'legado');
    if (!otras.length) return null;
    const carretas = otras.filter((u) => u.familia === 'carreta').length;
    const resto = otras.length - carretas;
    const partes: string[] = [];
    if (carretas) partes.push(`${carretas} ${carretas === 1 ? 'carreta' : 'carretas'}`);
    if (resto) partes.push(`${resto} sin pasillo ni rack`);
    return { texto: `Este almacén tiene ${partes.join(' y ')} fuera del mapa: no se dibujan porque no tienen lugar en la cuadrícula.`, carretas };
  });

  readonly leyenda = computed<Array<{ estado: EstadoRack; label: string; icono?: string }>>(() => {
    const presentes = new Set<EstadoRack>();
    for (const f of this.filas()) for (const c of f.celdas) presentes.add(c.estado);
    const todas: Array<{ estado: EstadoRack; label: string; icono?: string }> = [
      { estado: 'activa', label: 'Dada de alta' },
      { estado: 'contenido', label: 'Con mercancía', icono: 'pi-box' },
      { estado: 'bloqueada', label: 'Bloqueada', icono: 'pi-ban' },
      { estado: 'baja', label: 'Dada de baja', icono: 'pi-minus' },
      { estado: 'vacio', label: 'Sin dar de alta' },
    ];
    return todas.filter((l) => presentes.has(l.estado));
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    const r = this.data()?.resumen;
    const enMapa = this.enMapa();
    const recorrible = this.recorrible();
    const zona = this.zona() === 'B' ? 'bodega' : 'tienda';
    const otra = this.cuentaZona(this.zona() === 'B' ? 'T' : 'B');
    const conProducto = recorrible.filter((u) => u.productos_asignados > 0).length;
    const bloqueadas = recorrible.filter((u) => u.estado === 'bloqueada').length;
    const conMercancia = recorrible.filter((u) => u.renglones_con_cantidad > 0).length;
    if (!r) return [];
    const items: MetricStripItem[] = [
      {
        label: `Ubicaciones en ${zona}`,
        value: enMapa.length,
        sub: otra > 0 ? `y ${otra} en ${zona === 'bodega' ? 'tienda' : 'bodega'}` : 'las que recorre este mapa',
      },
      // [UB.RF.31] Cuenta UBICACIONES, no productos: Padre Hidalgo publicaba «Con producto asignado 5»
      // al lado de una nota que decia «Yurecuaro tiene 897», y las dos palabras eran «producto».
      { label: 'Ubicaciones con producto', value: conProducto, sub: conProducto ? 'de ' + recorrible.length + ' a la vista' : 'nadie tiene lugar fijo todavia' },
    ];
    // [UB.RF.17] ADR-056: si el acomodo con escaneo nunca escribió en este almacén, el cero NO se
    // publica como un hecho de la operación. Medido el 2026-11-25: una sola fila en todo prod.
    items.push(
      r.contenido_medido
        ? { label: 'Con mercancía', value: conMercancia, sub: 'acomodada con escaneo, de ' + recorrible.length + ' a la vista' }
        : {
            label: 'Con mercancía',
            value: 'sin medir',
            format: 'text',
            state: 'no_medido',
            stateNote: 'El acomodo con escaneo todavía no registra nada en este almacén, así que no hay con qué decir cuántas tienen mercancía.',
          },
    );
    if (bloqueadas > 0) items.push({ label: 'Bloqueadas', value: bloqueadas, tone: 'bad', sub: 'no se sugieren' });
    if (r.legado > 0) items.push({ label: 'Código libre', value: r.legado, tone: 'warn', sub: 'sin el formato BA053' });
    // [UB.CR.4] Cuánto falta del plano, arriba y no sólo dentro de la bandeja del acomodador.
    // [UB.RF.20] `filas()` es el universo: los frentes que el MAPA conoce (nones y pares de cada
    // pasillo de esta zona), no los que alguien alcanzó a dibujar. Sin eso la cifra decía «2 de 2»
    // sobre un almacén de 14 caras. Las tres salen de la misma zona, así que no pueden discrepar.
    items.push(avanceDelPlano(this.filas().length, this.caras().length, this.carasSinLugar().length));
    return items;
  });

  /** `[UB.IU.1]` Las mismas cifras de la tira, en una línea, para cuando la tira no cabe. */
  readonly resumenCorto = computed(() => resumenEnUnaLinea(this.kpis()));

  /**
   * `[UB.IU.1]` Las ENTRADAS a los otros modos de este almacén, para el teléfono. Son exactamente las
   * mismas condiciones y los mismos permisos que los botones de ancho: si alguien no puede entrar a
   * Captura masiva, tampoco la ve acá. ⛔ «Volver al mapa» no está: una salida no se esconde.
   */
  readonly otrosModos = computed<MenuItem[]>(() => {
    const hayAlmacen = !!this.data()?.warehouse;
    if (!hayAlmacen) return [];
    const m: MenuItem[] = [];
    if (!this.enCaptura() && !this.enCarretas()) {
      m.push({ label: 'Imprimir etiquetas', icon: 'pi pi-print', command: () => this.abrirImpresion() });
    }
    if (this.puedeGestionar() && !this.enCaptura()) {
      m.push({ label: 'Captura masiva', icon: 'pi pi-table', command: () => this.verCaptura(true) });
    }
    if (this.puedeRevisar() && !this.enCaptura() && !this.enCarretas() && !this.enRevision()) {
      m.push({ label: 'Revisar el mapa', icon: 'pi pi-check-square', command: () => this.verRevision(true) });
    }
    if (!this.enCaptura() && !this.enCarretas()) {
      m.push({ label: 'Carretas', icon: 'pi pi-shopping-cart', command: () => this.verCarretas(true) });
    }
    // Recargar va al final y con rótulo: suelto en el encabezado era un icono sin palabra, y en un
    // teléfono se llevaba un renglón entero. Va siempre que haya menú, porque siempre se puede recargar.
    m.push({ label: 'Actualizar', icon: 'pi pi-refresh', command: () => this.reload() });
    return m;
  });

  readonly codigo = signal('');
  readonly tipo = signal<LocationKind | null>(null);
  readonly creando = signal(false);
  readonly crearErr = signal<string | null>(null);
  readonly creada = signal<string | null>(null);
  readonly parsed = computed(() => parseLocationCode(this.codigo()));

  /** `[GP.11.5]` Liberar a mano una carreta con pedido es del coordinador de surtido. */
  readonly puedeCoordinar = computed(
    () => this.perms.isAdmin() || !!this.auth.user()?.permissions?.[Permission.ALMACEN_SURTIDO_COORDINAR],
  );
  readonly puedeGestionar = computed(
    () => this.perms.isAdmin() || !!this.auth.user()?.permissions?.[Permission.ALMACEN_UBICACIONES_GESTIONAR],
  );
  /** `[ICR.Z0.2]` Revisar el mapa: quien gestiona ubicaciones o quien supervisa el inventario (el capitán). */
  readonly puedeRevisar = computed(
    () => this.puedeGestionar() || !!this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_SUPERVISAR],
  );

  readonly almacenOpts = computed(() =>
    (this.data()?.alcance.almacenes ?? []).map((w) => ({ label: w.name, value: w.id })) /* [UB.RF.7] por nombre */,
  );

  /**
   * `[UB.RF.19]` El almacén del alcance que SÍ tiene productos ubicados, cuando el que se está viendo
   * no tiene ninguno. Sale de `alcance.almacenes`, que ya trae el conteo de cada uno.
   *
   * Es el agujero que se midió el 2026-11-25: quien no tiene almacén en su ficha abre en el primero por
   * código (CEDIS, 375 ubicaciones y **0 productos**), lee «no hay nada» y concluye que se perdió lo que
   * acababa de guardar — en Padre Hidalgo. Terminó en cinco intentos de dar de alta una que ya existía.
   */
  readonly otroConTrabajo = computed(() => elAlmacenQueSiTieneTrabajo(this.data()?.alcance.almacenes ?? [], this.data()?.warehouse?.id ?? null));

  private readonly conFormato = computed(() => (this.data()?.ubicaciones ?? []).filter((u) => u.familia === 'ubicacion'));
  readonly legado = computed(() => (this.data()?.ubicaciones ?? []).filter((u) => u.familia === 'legado'));

  /** Columnas: del rack 1 al mayor que exista en la zona (los huecos se ven como "sin dar de alta"). */
  /**
   * `[UB.RF.18]` Un pasillo por bloque, y **cada bloque con sus dos frentes** enfrentados. Cada pasillo
   * usa sólo las columnas que necesita: uno de 6 racks ya no arrastra las 25 columnas del más largo.
   */
  /**
   * `[UB.RC.2]` Las letras cuya pieza **no tiene dos frentes** — hoy, las cabeceras.
   *
   * Sale del croquis, que es donde vive el tipo de cada mueble; las ubicaciones no lo saben, porque
   * una cabecera de 9 racks y un anaquel de 9 racks tienen exactamente los mismos códigos. Si el
   * croquis todavía no llegó, el conjunto va vacío y la rejilla se dibuja como hasta hoy: eso es un
   * frente de más por un momento, nunca un rack de menos.
   */
  private readonly tipoPorLetra = computed<ReadonlyMap<string, FixtureKind>>(() => {
    const m = new Map<string, FixtureKind>();
    for (const p of this.piezasDeZona()) if (p.pasillo) m.set(p.pasillo, p.tipo);
    return m;
  });

  readonly pasillos = computed<PasilloMapa[]>(() => armarPasillos(this.conFormato(), this.zona(), this.tipoPorLetra()));

  /**
   * Los frentes en una sola lista, en el orden en que se recorren: es lo que mueven las flechas.
   *
   * `[UB.RC.2]` El frente sin celdas de una pieza de una sola cara **no entra**: una parada de
   * tabulador sobre una fila vacía es una parada que no lleva a ningún rack.
   */
  readonly filas = computed<Fila[]>(() => this.pasillos().flatMap((p) => (p.unaCara ? [p.nones] : [p.nones, p.pares])));

  // ── `[UB.PL]` El croquis: el mapa dibuja la tienda que es, no una rejilla ──────────────────
  readonly croquis = signal<CroquisResponse | null>(null);
  readonly acomodando = signal(false);
  /** El editor tiene una petición en camino: la ventana no se cierra a la mitad. */
  readonly editorOcupado = signal(false);
  readonly croquisErr = signal<string | null>(null);
  /** `[UB.PL.10]` Mientras se arma, el botón no acepta otro clic (la causa del 429 del 26-nov). */
  readonly croquisArmando = signal(false);

  // ── `[UB.CR.4]` El piso dice cómo le va ───────────────────────────────────────────────────
  // ⭐ Se pide APARTE del croquis y DESPUÉS: el dibujo nunca espera a la venta. Si esto falla o
  // tarda, el croquis ya está en pantalla y la capa simplemente no se ofrece.
  readonly actividad = signal<ActividadResponse | null>(null);
  readonly actividadCargando = signal(false);
  /** Qué pinta el piso: el estado de cada ubicación (lo de siempre) o cuánto se trabaja. */
  readonly capa = signal<'estado' | 'trabajo' | 'volumen'>('estado');

  /**
   * `[UB.RC.5]` **Si la pantalla es angosta, el detalle del rack no cabe al lado.**
   *
   * `.ub-split` envuelve por debajo de ~908 px, y entonces el panel queda después del mapa entero,
   * de la rejilla de pasillos y del editor del croquis. *Medido en prod el 2026-12-21 a 390×846: el
   * contenedor que desplaza mide 697 px y el panel empieza a **2,655 px** del tope — 3.8 pantallas
   * abajo.* Y el módulo es de teléfono: **37 persona-días en celular y 11 personas** en 30 días,
   * contra 59 en computadora; en Asignación, 30 contra 16.
   *
   * ⚠️ **El ancho que decide es el del contenedor, no el de la ventana**, y por eso esto no es un
   * `matchMedia`: la barra de navegación se come ~16rem, así que la misma ventana de 1,100 px tiene
   * el panel al lado con la barra plegada y envuelto con la barra abierta. El umbral sale de la
   * cuenta del propio flex: `.ub-block` 36rem + `.ub-side` 20rem + el gap de .75rem = **908 px**.
   */
  private readonly anchoDelContenedor = signal(0);
  readonly angosto = computed(() => noCabeAlLado(this.anchoDelContenedor()));

  /**
   * `[UB.IU.1]` **Teléfono**, que es menos que angosto: una tableta de 768 px entra acá como «angosta»
   * —el detalle del rack no cabe al lado— pero la tira de cifras todavía se lee en una fila. Lo que no
   * entra en un teléfono es la tira: son de 4 a 6 cifras y cada una pide ~140 px, así que por debajo de
   * 34rem envuelve en tres renglones y se come 213 px antes del mapa.
   */
  readonly enTelefono = computed(() => esTelefono(this.anchoDelContenedor()));

  /** Para buscar en O(1) desde la plantilla: pasillo+rack → lo que se trabaja ese rack. */
  private readonly actividadPorRack = computed(() => {
    const m = new Map<string, FixtureActivity>();
    for (const a of this.actividad()?.muebles ?? []) m.set(a.pasillo + ':' + a.rack, a);
    return m;
  });

  /** La leyenda de la capa de trabajo, con **cuántos racks cae en cada tramo** de los dibujados. */
  readonly leyendaTrabajo = computed<Array<{ label: string; tramo: number; n: number }>>(() => {
    const act = this.actividad();
    if (!act) return [];
    const cuenta = TRAMOS_DE_ACTIVIDAD.map(() => 0);
    for (const a of act.muebles) {
      const t = tramoDeActividad(a.visitas_90d, act.dias, a.productos);
      if (t != null) cuenta[t]++;
    }
    return TRAMOS_DE_ACTIVIDAD.map((t, i) => ({ label: t.label, tramo: i, n: cuenta[i] }));
  });

  /** ⚠️ Cuántos racks dibujados no se pudieron medir, para decirlo y no pintarlos de un color. */
  readonly trabajoSinMedir = computed(() => this.actividad()?.sin_medir ?? 0);

  // -- [UB.CR.5] El volumen: la misma tienda, con su tercera dimension derivada ----------------
  /**
   * [UB.CR.5.1] La altura de cada cara dibujada, por id de cara. Sale de Celda.niveles, que ya
   * viaja en el mapa cargado: **ninguna peticion nueva**, que es el techo que puso el anexo (C5).
   */
  private readonly alturasPorCara = computed<Map<string, AlturaDeCara>>(() => {
    const m = new Map<string, AlturaDeCara>();
    for (const c of this.croquisDibujable().caras) m.set(c.id, alturaDeCara(c.frente));
    return m;
  });

  /** El rack mas alto de toda la pantalla: dos muebles iguales se ven iguales en cualquier renglon. */
  readonly techoVolumen = computed(() => techoDeVolumen([...this.alturasPorCara().values()]));

  /**
   * [UB.CR.5.6] **Prueba negativa en la pantalla**: una sucursal sin una sola ubicacion no ofrece
   * un volumen inventado. Sin techo no hay de donde derivar altura, y entonces el boton no aparece.
   */
  readonly hayVolumen = computed(() => this.techoVolumen() > 0);

  /** [UB.CR.5.1] Lo que hay que declarar del volumen antes de que alguien lo crea. */
  readonly avisoVolumen = computed(() => avisoDelVolumen([...this.alturasPorCara().values()]));

  /** [UB.CR.5.3] La orientacion es una propuesta mientras falte una sola cara por medir. */
  readonly avisoMira = computed(() => {
    const dibujadas = this.alturasPorCara();
    const conMira = this.caras().filter((c) => c.mira != null && dibujadas.has(c.id)).length;
    return avisoDeOrientacion(conMira, dibujadas.size);
  });

  /**
   * Que fraccion del alto maximo dibuja esta cara, como numero para el estilo.
   * Devuelve null cuando no se pudo medir: el dibujo distingue «es bajo» de «no se».
   */
  altoDe(id: string): number | null {
    const a = this.alturasPorCara().get(id);
    return a ? fraccionDeAlto(a, this.techoVolumen()) : null;
  }

  /**
   * `[UB.RC.1]` Cuantos rieles portaetiqueta dibuja esta cara: UNO POR NIVEL.
   *
   * ⛔ Antes la pared se rayaba con un paso FIJO (.48rem), asi que el numero de rayas salia del
   * alto dibujado y no de los niveles. Medido en prod el 2026-12-18: el techo son los 9 niveles de
   * TB, asi que TA y TC (6 niveles) median 1.73rem de pared y les tocaban 3.6 rayas para 6 pisos.
   * Quien mira un mueble en volumen cuenta pisos.
   *
   * Devuelve 0 cuando la cara no se pudo medir, y el CSS entonces no dibuja ningun riel: esa cara
   * ya lleva el punteado de `.ub-sin-alto`. Nunca se rellena con un numero inventado.
   */
  rielesDe(id: string): number {
    const a = this.alturasPorCara().get(id);
    return a ? rielesDelMueble(a) : 0;
  }

  /** Lo que oye quien no ve el dibujo: cuantos niveles tiene esta cara, o que no se pudo medir. */
  altoAria(id: string): string {
    const a = this.alturasPorCara().get(id);
    if (!a || a.sinMedir) return 'sin ubicaciones, no se midio su altura';
    const n = a.niveles === 1 ? '1 nivel de alto' : a.niveles + ' niveles de alto';
    return a.pareja ? n : n + ' en su rack mas alto';
  }

  /**
   * ⚠️ La advertencia de la capa, o `null`. Un producto que vive en dos muebles cuenta su venta en
   * los dos, y eso **se dice** en vez de repartirse a ojo (ADR-056).
   */
  readonly trabajoMezclado = computed(() => {
    const ms = this.actividad()?.muebles ?? [];
    const prod = ms.reduce((t, m) => t + m.productos, 0);
    const comp = ms.reduce((t, m) => t + m.productos_compartidos, 0);
    if (!prod || !comp) return null;
    return `${comp} de ${prod} productos están en más de un mueble: su venta se cuenta en cada uno.`;
  });

  /** Lo que se ve y lo que se anuncia en un rack, con la capa de trabajo encendida. */
  diceRack(pasillo: string, rack: number): { num: string; aria: string; medido: boolean } {
    return loQueDiceUnRack(this.actividadPorRack().get(pasillo + ':' + rack), this.actividad()?.dias ?? 0);
  }

  /** El tramo de color de un rack, o `-1` cuando no se midió (y entonces no se pinta). */
  tramoRack(pasillo: string, rack: number): number {
    const a = this.actividadPorRack().get(pasillo + ':' + rack);
    const act = this.actividad();
    if (!a || !act) return -1;
    const t = tramoDeActividad(a.visitas_90d, act.dias, a.productos);
    return t ?? -1;
  }

  verCapa(c: 'estado' | 'trabajo' | 'volumen'): void {
    this.capa.set(c);
    if (c === 'trabajo' && !this.actividad() && !this.actividadCargando()) this.cargarActividad();
  }

  private consultaActividad = 0;
  private cargarActividad(): void {
    const w = this.warehouseId();
    if (!w) return;
    const folio = ++this.consultaActividad;
    this.actividadCargando.set(true);
    this.api.actividad(w, this.zona()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (a) => {
        if (folio !== this.consultaActividad) return;
        this.actividad.set(a);
        this.actividadCargando.set(false);
      },
      // ⛔ Si esto falla, la capa NO se queda dibujada con datos viejos ni pinta ceros: se apaga y
      // la pantalla vuelve al estado, que es lo que sí sabe. Nunca un cero por una lectura fallida.
      error: () => {
        if (folio !== this.consultaActividad) return;
        this.actividad.set(null);
        this.actividadCargando.set(false);
        this.capa.set('estado');
      },
    });
  }

  /** Las piezas de la zona que se está mirando, ya acomodadas en el croquis. */
  readonly piezasDeZona = computed(() => (this.croquis()?.piezas ?? []).filter((p) => p.zona === this.zona()));

  /**
   * El croquis en renglones: cada uno con sus piezas en orden de columna, y cada pieza con los
   * frentes que ya arma `armarPasillos` (por su letra). Así el dibujo sale de **dónde está cada
   * mueble**, no de suponer que todo es un pasillo.
   */
  /**
   * `[UB.PL.15]` Lo que falta acomodar son **caras**, no piezas, y por eso este aviso las nombra a
   * ellas.
   *
   * ⛔ Antes miraba `fixture.fila`, y eso afirmaba algo FALSO: desde `[UB.PL.11]` el lugar vive en
   * la CARA (`fila`/`columna`/`mira`) y el campo de la pieza quedó viejo. Con las dos caras del
   * pasillo B ya dibujadas en el croquis, la pantalla seguía diciendo «Anaquel de pasillo B, sin
   * lugar todavía» — medido en prod el 2026-11-27, con el croquis de Padre Hidalgo armado.
   */
  readonly nombresSinLugar = computed(() => nombresDeCarasSinLugar(this.caras(), this.piezasDeZona()).join(', '));

  /**
   * `[UB.CR.3.7]` Las caras que **el dibujo no alcanzó a poner**, que desde el acomodo propuesto ya
   * no son las mismas que las que nadie acomodó. ⛔ El aviso de abajo del croquis tiene que mirar
   * ésta: con la propuesta dibujada, decir «falta acomodarla» de un mueble que se está viendo en
   * pantalla es contradecirse en el mismo renglón. La bandeja de «Acomodar», en cambio, sigue
   * mirando `carasSinLugar()`: ahí lo que se arrastra son los lugares que alguien fija.
   */
  readonly carasSinDibujar = computed(() => this.carasDibujo().caras.filter((c) => !caraColocada(c)));
  readonly nombresSinDibujar = computed(() => nombresDeCarasSinLugar(this.carasDibujo().caras, this.piezasDeZona()).join(', '));

  /** `[UB.PL.13]` Ubicaciones que no cuelgan de ninguna pieza, y de qué letras son. */
  readonly sinPieza = computed(() => this.croquis()?.sin_pieza ?? 0);
  readonly letrasSinPieza = computed(() => {
    const l = this.croquis()?.sin_pieza_letras ?? [];
    if (!l.length) return 'la tienda';
    if (l.length === 1) return `${l[0]}`;
    return `${l.slice(0, -1).join(', ')} y ${l[l.length - 1]}`;
  });

  // ── `[UB.PL.26]` Acomodar: el editor del plano vive en `croquis/plano-editor.component` ───────
  /** Cuántas caras admite un mueble: un pasillo partido en tramos lleva más de cuatro. */
  readonly CARAS_POR_MUEBLE_MAX = CARAS_POR_MUEBLE_MAX;

  /** Las caras de la zona que se está mirando. */
  readonly caras = computed<FixtureFace[]>(() => this.croquis()?.caras ?? []);

  /**
   * `[UB.PL.24]` El rack del panel: de qué mueble es y qué tiene enfrente, leído del plano que se
   * acomoda en el editor. Antes se deducía del número (el 01 enfrente del 02), y eso era falso en las
   * cabeceras (una sola cara), en lo que no está en el plano y en lo que se mueva en el editor.
   *
   * ⛔ Sólo cuentan las caras COLOCADAS: la propuesta de un almacén que nadie acomodó es una
   * suposición, y el croquis ya la dibuja como tal; el panel no afirma con ella.
   */
  readonly dondeEstaElRack = computed<{ mueble: string | null; enfrente: string | null; de: string | null; dicho: string } | null>(() => {
    const s = this.sel();
    if (!s) return null;
    const piezas = this.piezasDeZona();
    const ids = new Set(piezas.map((p) => p.id));
    const caras = this.caras().filter((c) => ids.has(c.fixture_id));
    const pieza = piezas.find((p) => p.pasillo === s.pasillo);
    const sinPlano = { enfrente: null, de: null, dicho: 'Todavía no está en el croquis.' };
    if (!pieza) return { mueble: null, ...sinPlano };
    const racks = racksPorPieza(piezas);
    const suya = caras.find((c) => c.fixture_id === pieza.id && racksDeLaCara(c, Number(pieza.racks) || 0).includes(s.celda.rack));
    const mueble = suya ? nombreDeCara(pieza, suya) : nombrePieza(pieza);
    const r = rackDeEnfrenteEnElPlano(caras, racks, pieza.id, s.celda.rack);
    if (r.donde === 'fuera') {
      const tiene = Number(pieza.racks) || 0;
      return s.celda.rack > tiene
        ? { mueble, enfrente: null, de: null, dicho: `Su mueble tiene ${tiene} ${tiene === 1 ? 'rack' : 'racks'}: lo de enfrente no se sabe.` }
        : { mueble, ...sinPlano };
    }
    if (r.donde === 'nada') return { mueble, enfrente: null, de: null, dicho: 'Enfrente no hay otro frente.' };
    const otra = caras.find((c) => c.id === r.id) as FixtureFace;
    const suPieza = piezas.find((p) => p.id === otra.fixture_id) as WarehouseFixture;
    const nombre = nombreDeCara(suPieza, otra);
    if (r.rack == null || !suPieza.pasillo) return { mueble, enfrente: nombre, de: null, dicho: '' };
    // Del mismo pasillo basta el código; de otro mueble se dice cuál, porque «B05» solo no dice que es la isla.
    return { mueble, enfrente: suPieza.pasillo + this.dos(r.rack), de: suPieza.id === pieza.id ? null : nombre, dicho: '' };
  });
  readonly carasSinLugar = computed(() => this.caras().filter((c) => !caraColocada(c)));

  /**
   * `[UB.CR.3.7]` Las caras **para dibujar**: las acomodadas si alguien acomodó, y si no, la planta
   * propuesta. ⛔ Es a propósito que `caras()` siga siendo la verdad cruda: lo que se arrastra en
   * «Acomodar» son los lugares que alguien fijó, no una propuesta — si la bandeja diera por puestas
   * las caras propuestas, nadie podría acomodarlas.
   */
  /** `[UB.PL.26]` R4: los racks que dibuja cada cara (ver `frenteDeLaCara`), por id de cara. */
  private readonly frentePorCara = computed(() => {
    const porPasillo = new Map(this.pasillos().map((p) => [p.pasillo, p]));
    const piezas = new Map(this.piezasDeZona().map((p) => [p.id, p]));
    const m = new Map<string, Fila | null>();
    for (const c of this.caras()) {
      const pieza = piezas.get(c.fixture_id);
      if (pieza) m.set(c.id, frenteDeLaCara(c, pieza, pieza.pasillo ? porPasillo.get(pieza.pasillo) ?? null : null));
    }
    return m;
  });
  private readonly carasDibujo = computed(() => {
    const frentes = this.frentePorCara();
    return carasDelDibujo(this.piezasDeZona(), this.caras(), (c) => frentes.get(c.id)?.celdas.length ?? 0);
  });
  /** Si lo que se está viendo es la propuesta y no el acomodo de una persona. La pantalla lo dice. */
  readonly croquisPropuesto = computed(() => this.carasDibujo().propuesto);

  /** El nombre de una cara en palabras de la tienda: «Anaquel de pasillo A · nones». */
  nombreDeId(id: string | null): string {
    const c = id ? this.caras().find((x) => x.id === id) : null;
    if (!c) return 'la cara';
    const p = this.piezasDeZona().find((x) => x.id === c.fixture_id);
    return p ? nombreDeCara(p, c) : 'la cara';
  }

  // ── `[UB.PL.12]` Configurar el mueble y sus caras, desde la pantalla ────────────────────────
  /** La pieza que se está configurando. Se abre al tocar una cara; `null` cierra el panel. */
  readonly piezaEnMano = signal<WarehouseFixture | null>(null);
  readonly borradorPieza = signal<PiezaBody>({});
  readonly guardandoCfg = signal(false);
  readonly cfgErr = signal<string | null>(null);

  /** Los modos de racks y los tipos de mueble, para los selectores. */
  readonly RACKS_MODOS = RACKS_DE_CARA;
  readonly FORMAS_LISTA = Object.entries(FORMAS).map(([tipo, k]) => ({ tipo: tipo as FixtureKind, label: k.label }));

  carasDe(fixtureId: string): FixtureFace[] {
    return this.caras().filter((c) => c.fixture_id === fixtureId).sort((a, b) => a.slot - b.slot);
  }

  nombrePiezaDe(p: WarehouseFixture): string {
    return nombrePieza(p);
  }

  /** Cuántos racks le tocan a esta cara: la cuenta que vuelve comprobable lo que se eligió. */
  cuantosRacks(c: FixtureFace, racksDeLaPieza: number): string {
    const n = racksDeLaCara(c, racksDeLaPieza).length;
    return n === 0 ? 'sin racks' : n === 1 ? '1 rack' : `${n} racks`;
  }

  private tragarCaras(caras: FixtureFace[]): void {
    this.guardandoCfg.set(false);
    this.cfgErr.set(null);
    // ⛔ `[UB.RC.2]` El endpoint devuelve las caras DE ESA PIEZA, no las del croquis. Hasta hoy se
    // pegaban como si fueran todas, así que al quitar, cambiar o agregar una cara el almacén entero
    // se quedaba con las de ese mueble: los demás desaparecían del plano y de la bandeja hasta
    // recargar. Medido en prod el 2026-12-21 quitando la cara de más de las cabeceras de Padre
    // Hidalgo: la bandeja pasó de 13 caras a 1, y había que recargar entre cada mueble.
    this.croquis.update((c) => (c ? { ...c, caras: fundirCaras(c.caras, caras, this.piezaEnMano()?.id ?? null) } : c));
  }

  private seQuejo(e: HttpErrorResponse): void {
    this.guardandoCfg.set(false);
    this.cfgErr.set(motivoHttp(e, 'guardar el mueble'));
  }

  /**
   * `[UB.CR.3.18]` Hay algo tecleado y todavia sin guardar. Mientras lo haya, ni cerrar el panel ni
   * saltar a otro mueble tiran el borrador solos: se pregunta una vez.
   */
  readonly hayBorrador = computed(() => hayQueAvisarDelBorrador(this.borradorPieza(), !!this.piezaEnMano()));
  /** A donde queriamos ir cuando aparecio el borrador: la cara que se toco, o null por cerrar. */
  readonly descarteEnDuda = signal<{ hacia: string | null } | null>(null);

  /** `[UB.CR.3.19]` Nadie retira un mueble de un clic: se pregunta, y lo que pasó se dice. */
  readonly retiroEnDuda = signal(false);
  readonly retirada = signal<string | null>(null);

  retirarPieza(id: string): void {
    if (this.guardandoCfg()) return;
    this.guardandoCfg.set(true);
    this.api.quitarPieza(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.guardandoCfg.set(false);
        this.cfgErr.set(null);
        this.retiroEnDuda.set(false);
        this.borradorPieza.set({});
        this.descarteEnDuda.set(null);
        this.piezaEnMano.set(null);
        this.retirada.set(textoDeRetiro(r));
        this.croquis.update((c) => (c ? { ...c, piezas: c.piezas.filter((x) => x.id !== id), caras: c.caras.filter((x) => x.fixture_id !== id) } : c));
      },
      error: (e: HttpErrorResponse) => { this.retiroEnDuda.set(false); this.seQuejo(e); },
    });
  }

  cerrarPieza(): void {
    if (this.hayBorrador()) { this.descarteEnDuda.set({ hacia: null }); return; }
    this.piezaEnMano.set(null);
  }

  seguirEditando(): void {
    this.descarteEnDuda.set(null);
  }

  descartarBorrador(): void {
    const d = this.descarteEnDuda();
    this.descarteEnDuda.set(null);
    this.borradorPieza.set({});
    if (d?.hacia) this.abrirPiezaDe(d.hacia);
    else this.piezaEnMano.set(null);
  }

  /** Abre el panel sobre la pieza de esa cara. */
  configurarPiezaDe(caraId: string): void {
    if (this.hayBorrador()) { this.descarteEnDuda.set({ hacia: caraId }); return; }
    this.abrirPiezaDe(caraId);
  }

  private abrirPiezaDe(caraId: string): void {
    const c = this.caras().find((x) => x.id === caraId);
    const p = c ? this.piezasDeZona().find((x) => x.id === c.fixture_id) ?? null : null;
    this.borradorPieza.set({});
    this.cfgErr.set(null);
    this.descarteEnDuda.set(null);
    this.piezaEnMano.set(p);
    // El panel nace debajo del plano: se trae a la vista y recibe el foco, o parece que no pasó nada.
    if (p) setTimeout(() => {
      const panel = this.host.nativeElement.ownerDocument.querySelector<HTMLElement>('.ub-ac-config');
      panel?.scrollIntoView({ block: 'nearest' });
      panel?.querySelector<HTMLElement>('h3')?.focus();
    });
  }

  configurarCara(c: FixtureFace, modo: RacksDeCara, desde?: number | null, hasta?: number | null): void {
    if (this.guardandoCfg()) return;
    this.guardandoCfg.set(true);
    const body: CaraBody = {
      fixture_id: c.fixture_id,
      racks_modo: modo,
      rack_desde: modo === 'rango' ? desde ?? c.rack_desde ?? 1 : null,
      rack_hasta: modo === 'rango' ? hasta ?? c.rack_hasta ?? null : null,
    };
    this.api.cambiarCara(c.id, body).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (caras) => this.tragarCaras(caras), error: (e: HttpErrorResponse) => this.seQuejo(e) });
  }

  agregarCara(fixtureId: string): void {
    if (this.guardandoCfg()) return;
    this.guardandoCfg.set(true);
    // Nace llevándose lo que quede libre: 'todos' si es la primera, y si no, el modo que falta.
    const ya = this.carasDe(fixtureId).map((c) => c.racks_modo);
    const modo: RacksDeCara = !ya.length ? 'todos' : ya.includes('nones') && !ya.includes('pares') ? 'pares' : ya.includes('pares') && !ya.includes('nones') ? 'nones' : 'ninguno';
    this.api.agregarCara({ fixture_id: fixtureId, racks_modo: modo }).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (caras) => this.tragarCaras(caras), error: (e: HttpErrorResponse) => this.seQuejo(e) });
  }

  quitarCara(id: string): void {
    if (this.guardandoCfg()) return;
    this.guardandoCfg.set(true);
    this.api.quitarCara(id).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (caras) => this.tragarCaras(caras), error: (e: HttpErrorResponse) => this.seQuejo(e) });
  }

  guardarPieza(id: string): void {
    if (this.guardandoCfg()) return;
    this.guardandoCfg.set(true);
    this.api.editarPieza(id, this.borradorPieza()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        this.guardandoCfg.set(false);
        this.cfgErr.set(null);
        this.borradorPieza.set({});
        this.descarteEnDuda.set(null);
        this.piezaEnMano.set(p);
        this.croquis.update((c) => (c ? { ...c, piezas: c.piezas.map((x) => (x.id === p.id ? p : x)) } : c));
      },
      error: (e: HttpErrorResponse) => this.seQuejo(e),
    });
  }


  /**
   * `[UB.PL.26]` Lo que el editor del plano guardó: el servidor contesta con todas las caras del
   * plano, y el croquis se redibuja con ellas sin volver a pedir.
   */
  carasDelPlano(caras: FixtureFace[]): void {
    this.croquis.update((c) => (c ? { ...c, caras } : c));
  }

  /** `[UB.PL.20]` Con ubicaciones nuevas se recarga todo (el mapa de abajo las cuenta); si no, sólo el croquis. */
  muebleAgregado(r: AltaDePiezaResult): void {
    this.retirada.set(null);
    if (r.ubicaciones_nuevas > 0) this.reload();
    else this.cargarCroquis();
  }

  confirmarRetiro(p: WarehouseFixture): string {
    return textoDeConfirmarRetiro(this.nombrePiezaDe(p), this.carasDe(p.id).length, !!FIXTURE_KINDS[p.tipo]?.generaCodigos);
  }

  /** `[UB.PL.2]` Configura el croquis a partir de lo que ya existe. No crea ni borra ubicaciones. */
  configurarCroquis(): void {
    const w = this.warehouseId();
    // [UB.PL.10] El segundo clic NO vuelve a pedir: armar es idempotente, pero repetirlo gastaba el
    // limite de peticiones y la pantalla terminaba en «Too Many Requests» por no decir nada.
    if (!w || this.croquisArmando()) return;
    this.croquisErr.set(null);
    this.croquisArmando.set(true);
    this.api.derivarPiezas(w).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.croquisArmando.set(false); this.cargarCroquis(); },
      error: (e: HttpErrorResponse) => {
        this.croquisArmando.set(false);
        const m = e.error?.message;
        this.croquisErr.set(typeof m === 'string' ? m
          : e.status === 429 ? 'Demasiadas peticiones seguidas. Espera un momento y vuelve a intentar.'
          : 'No se pudo configurar el croquis.');
      },
    });
  }

  /**
   * `[UB.CR.3.5]` **El croquis NO espera a las ubicaciones.** Las dos preguntas son independientes
   * —una trae los códigos, la otra los muebles— y hasta hoy la segunda arrancaba cuando terminaba
   * la primera. *Medido en prod el 2026-12-07 al cambiar a La Piedad Abastos: `warehouse/locations`
   * 254 ms, y `warehouse/locations/fixtures` arrancando en el ms 262 para tardar 138 más: **400 ms
   * en total, 138 de ellos pura cola**.* Cuando ya se sabe de qué almacén se habla —o sea en todo
   * cambio de almacén, que es como se entra a esta pantalla— las dos salen juntas.
   *
   * ⛔ Tiene su propio folio: si la respuesta de arriba corrige la zona (`[UB.RF.5]`), se vuelve a
   * pedir y **la respuesta vieja se descarta**, para que el croquis no quede pintando la otra zona.
   */
  private cargarCroquis(): void {
    const w = this.warehouseId();
    if (!w) return;
    // ⛔ [UB.CR.4.6] Al cambiar de almacén o de zona, lo medido ANTES deja de valer. Si no se tira,
    // el croquis nuevo se pinta con el trabajo del anterior y cada cuadro afirma algo de otra
    // tienda. Se vuelve a pedir sólo si la capa está encendida.
    this.actividad.set(null);
    if (this.capa() === 'trabajo') this.cargarActividad();
    const folio = ++this.consultaCroquis;
    this.api.croquis(w, this.zona()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (c) => {
        if (folio !== this.consultaCroquis) return;
        this.croquis.set(c);
        this.croquisErr.set(null);
      },
      // ⛔ [UB.CR.3.10] Sin croquis la pantalla sigue sirviendo —se dibuja el mapa por pasillos—, pero
      // antes se callaba: dejaba `null` y la pantalla pasaba a afirmar «Este mapa dibuja todo como
      // pasillos», que es una afirmación sobre el ALMACÉN cuando lo que pasó es que no se pudo leer.
      // Y el botón que ofrecía ahí ESCRIBE: alguien podía derivar piezas sobre un almacén que ya las
      // tenía, porque un error se las escondió. Lo que no se pudo medir se DECLARA (regla 11).
      error: (e: HttpErrorResponse) => {
        if (folio !== this.consultaCroquis) return;
        this.croquis.set(null);
        const m = e.error?.message;
        this.croquisErr.set(typeof m === 'string' ? `No se pudo cargar el croquis: ${m}` : 'No se pudo cargar el croquis. El mapa de abajo sigue sirviendo.');
      },
    });
  }

  /**
   * `[UB.PL.11]` Hay croquis cuando hay al menos una cara con lugar — puesta por una persona o,
   * desde `[UB.CR.3.7]`, propuesta. *Antes pedía que alguien la hubiera acomodado, y medido en prod
   * el 2026-12-07 eso pasaba en UN almacén de ocho: 6 caras de 34.*
   */
  readonly hayCroquis = computed(() => this.carasDibujo().caras.some(caraColocada));

  /**
   * `[UB.PL.26]` R4 — **El croquis a escala.** Cada cara colocada va donde está en el plano: a su
   * distancia de las demás, de pie si mira a un lado, con el corredor como el aire entre dos caras
   * que se miran (`planoDelMapa`). *Hasta R3 se dibujaba por vecindad (`plantaOcupada`): quitaba
   * los cuadros vacíos y alineaba cada renglón a la izquierda, y con el editor del plano eso dibujaba
   * acostada a una cara de lado y debajo del mueble de la columna 1 a uno de la columna 30.*
   *
   * ⭐ Una cara abarca **los racks que dibuja**, no sólo los que dice su mueble: si hay ubicaciones
   * más allá (en Padre Hidalgo, el pasillo C dice 18 y llega al 22), esconderlas sería mentir por
   * omisión. `racksDeMas` lo dice debajo del croquis.
   */
  readonly croquisDibujable = computed<CroquisDibujable>(() => {
    const frentes = this.frentePorCara();
    const piezas = new Map(this.piezasDeZona().map((p) => [p.id, p]));
    const base = new Map<string, Omit<CaraDibujable, 'lugar'>>();
    const enElMapa: CaraEnElMapa[] = [];
    for (const c of this.carasDibujo().caras) {
      const pieza = piezas.get(c.fixture_id);
      if (!pieza || !caraColocada(c)) continue;
      const frente = frentes.get(c.id) ?? null;
      const nombre = nombreDeCara(pieza, c);
      const mira = c.mira as CaraEnElMapa['mira'];
      const lado = mira === 'izquierda' || mira === 'derecha';
      base.set(c.id, { id: c.id, nombre, frente, pasillo: pieza.pasillo, tipo: pieza.tipo, nav: -1, aria: lado ? nombre + ', de lado' : nombre, fixture: pieza.id });
      enElMapa.push({
        id: c.id,
        fila: c.fila as number,
        columna: c.columna as number,
        mira,
        largo: Math.max(largoDeCara(c, Number(pieza.racks) || 0), frente?.celdas.length ?? 0),
        pasillo: pieza.pasillo,
      });
    }
    const plano = planoDelMapa(enElMapa);
    const caras: CaraDibujable[] = plano.caras.map((l) => ({ ...(base.get(l.id) as Omit<CaraDibujable, 'lugar'>), lugar: l }));
    // [UB.PL.23] Se numera para las flechas en el orden que QUEDA dibujado (el de lectura).
    numerarFrentes([{ muebles: caras.map((c) => ({ caras: [c] })) }], conRacks);
    return { filas: plano.filas, columnas: plano.columnas, caras, corredores: plano.corredores, cortes: plano.cortes, encimadas: plano.encimadas };
  });

  /**
   * `[UB.PL.26]` R4 — Los muebles **dibujados** con ubicaciones más allá de los racks que dice su
   * mueble. El croquis las dibuja (no se esconden), así que ahí el mueble se ve más largo que en el
   * editor; esto dice cuál, con su unidad, y qué se puede hacer. Sólo lo ve quien lo puede corregir.
   *
   * ⛔ Una cabecera lleva hasta 4 racks (`FIXTURE_KINDS`): mandar a «corregir sus racks» a una que
   * llega al 9 es mandar a un error del servidor. Ahí se dice el tope y dónde se revisan.
   */
  readonly racksDeMas = computed<string[]>(() => {
    const porPasillo = new Map(this.pasillos().map((p) => [p.pasillo, p]));
    const dibujadas = new Set(this.croquisDibujable().caras.map((c) => c.fixture));
    const dichos: string[] = [];
    for (const p of this.piezasDeZona()) {
      const bloque = p.pasillo ? porPasillo.get(p.pasillo) : undefined;
      if (!bloque || !dibujadas.has(p.id)) continue;
      const conUbicaciones = [...bloque.nones.celdas, ...bloque.pares.celdas].filter((c) => c.niveles.length).map((c) => c.rack);
      const hasta = conUbicaciones.length ? Math.max(...conUbicaciones) : 0;
      const dice = Number(p.racks) || 0;
      if (hasta <= dice) continue;
      const forma = FIXTURE_KINDS[p.tipo];
      const tope = forma?.racksMax ?? hasta;
      const hecho = `${nombrePieza(p)}: hay ubicaciones hasta el rack ${hasta} y el mueble tiene ${dice} ${dice === 1 ? 'rack' : 'racks'}`;
      dichos.push(
        hasta <= tope
          ? `${hecho}. Corrígelo en «Acomodar el croquis».`
          : `${hecho}; ${(forma?.label ?? 'este mueble').toLowerCase()} lleva hasta ${tope}. Revisa esas ubicaciones en los pasillos de abajo.`,
      );
    }
    return dichos;
  });

  /** `[UB.PL.26]` R4 — Las caras que se cruzan en el plano, en palabras. Sólo para quien acomoda. */
  readonly encimadasDichas = computed<string[]>(() => {
    const nombre = new Map(this.croquisDibujable().caras.map((c) => [c.id, c.nombre]));
    return this.croquisDibujable().encimadas.map(([a, b]) => `${nombre.get(a)} y ${nombre.get(b)} se cruzan en el plano: acomoda una de las dos.`);
  });

  /**
   * `[UB.PL.23]` Los frentes del croquis **en el orden en que se dibujan**, que es con lo que se
   * mueven las flechas. ⛔ No es `filas()`: ésa ordena por letra de pasillo (el orden de la rejilla de
   * abajo), y con el croquis acomodado las dos cosas no coinciden.
   */
  readonly frentesCroquis = computed<Fila[]>(() =>
    frentesEnOrden([{ muebles: this.croquisDibujable().caras.map((c) => ({ caras: [c] })) }], conRacks),
  );

  /**
   * ⛔ `[UB.CR.3.13]` **La entrada en frío pedía las ubicaciones DOS veces.** `reload()` salía sin
   * almacén, el servidor contestaba con el primero por código —el **00**, que en prod tiene **una**
   * ubicación—, y recién ahí `[UB.RF.7]` aplicaba la preferencia de este navegador y volvía a pedir
   * todo. La preferencia estaba disponible desde antes de la primera petición: no hacía falta ir a
   * preguntarla. *Medido el 2026-12-07: `warehouse/locations` tarda 254 ms, así que dos en serie más
   * el croquis eran ~646 ms contra el presupuesto de 500 ms que puso Edgar.* Y de paso la primera
   * petición deja de salir sin almacén, con lo que `[UB.CR.3.5]` puede mandar el croquis en paralelo
   * también al entrar — que era el único camino que la paralelización no alcanzaba.
   *
   * ⭐ Si la preferencia quedó vieja (ya no está en el alcance), `reload()` la corrige con una
   * segunda vuelta, igual que antes: la llamada de más pasa a ser el caso raro en vez del de siempre.
   */
  ngOnInit(): void {
    this.warehouseId.set(almacenPreferido());
    this.reload();
    this.vigilarElAncho();
  }

  /**
   * `[UB.RC.5]` Mide el ancho **del contenedor**, no el de la ventana, porque es el contenedor el que
   * decide si el panel cabe al lado: la misma ventana cambia de respuesta según esté la barra de
   * navegación abierta o plegada. Escucha, además de medir una vez, porque el ancho cambia al girar
   * el teléfono y al plegar la barra: sin esto, quien gira se queda con la forma de la otra
   * orientación hasta recargar.
   */
  private vigilarElAncho(): void {
    const el = this.host.nativeElement;
    const medir = (w: number): void => this.anchoDelContenedor.set(Math.round(w));
    medir(el.getBoundingClientRect().width);
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver((entradas) => {
      for (const e of entradas) medir(e.contentRect.width);
    });
    ro.observe(el);
    this.destroyRef.onDestroy(() => ro.disconnect());
  }

  reload(): void {
    const folio = ++this.consulta;
    this.loading.set(true);
    this.err.set(null);
    // [UB.CR.3.5] El croquis sale AL MISMO TIEMPO que las ubicaciones siempre que ya se sepa de qué
    // almacén y zona se habla. Sólo la primerísima entrada (sin almacén elegido) lo pide después,
    // porque hasta que contesta el servidor no hay a quién preguntarle.
    const almacenSabido = this.warehouseId();
    if (almacenSabido) this.cargarCroquis();
    this.api.list(this.warehouseId()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        if (folio !== this.consulta) return;
        // [UB.RF.7] Sin elección en esta pantalla, abre el almacén que eligió en Asignación o Contenido
        // (si está en su alcance); antes abría siempre el que proponía el servidor.
        if (!this.warehouseId() && d.warehouse) {
          const elegido = elegirAlmacen(d.alcance.almacenes, d.warehouse.id);
          if (elegido && elegido !== d.warehouse.id) { this.warehouseId.set(elegido); this.reload(); return; }
        }
        // [UB.CR.3.13] Y si la preferencia que sembró `ngOnInit` quedó vieja —ya no está en el alcance
        // de esta persona—, se suelta y se vuelve a pedir SIN almacén: la pantalla no se queda mirando
        // un almacén que ya no le toca. Es el caso raro; antes la vuelta de más era la de siempre.
        if (this.warehouseId() && !d.alcance.almacenes.some((a) => a.id === this.warehouseId())) {
          this.warehouseId.set(null);
          this.reload();
          return;
        }
        this.data.set(d);
        if (!this.warehouseId() && d.warehouse) this.warehouseId.set(d.warehouse.id);
        // [UB.RF.5] Si la zona elegida está vacía y la otra no, se abre en la que tiene ubicaciones: CEDIS
        // abría en «Bodega (0)» con sus 375 en Tienda, y la persona leía «no hay» (medido 2026-11-17).
        const z = zonaConUbicaciones(this.zona(), this.cuentaZona('B'), this.cuentaZona('T'));
        // [UB.CR.3.5] El croquis se pide acá SÓLO si lo de arriba no pudo salir en paralelo (no se
        // sabía el almacén) o si corregir la zona lo dejó viejo — y en ese caso lo pide `pickZona`,
        // que desde `[UB.CR.3.6]` trae el croquis de la zona a la que se mueve. El folio tira la vieja.
        if (z !== this.zona()) this.pickZona(z);
        else if (!almacenSabido || this.warehouseId() !== almacenSabido) this.cargarCroquis();
        this.refrescarSel();
        this.foco.set({ fi: 0, ci: 0 });
        this.loading.set(false);
      },
      error: (e: HttpErrorResponse) => {
        if (folio !== this.consulta) return;
        this.loading.set(false);
        const m = e.error?.message;
        this.err.set(typeof m === 'string' ? `No se pudieron cargar las ubicaciones: ${m}` : 'No se pudieron cargar las ubicaciones.');
      },
    });
  }

  verCarretas(si: boolean): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { vista: si ? 'carretas' : null }, queryParamsHandling: 'merge' });
  }

  /**
   * `[UB.RF.17]` Abre Asignación, que es donde se le pone lugar a un producto.
   *
   * ⚠️ Deuda con nombre: todavía **sin el rack filtrado**. El filtro `?rack=TA01` existe en el backend
   * sólo dentro de `[UB.RF.15]`, que vive sin commitear en el checkout compartido; mandarlo igual haría
   * que la pantalla dijera «sólo los de este rack» mostrando los 86,619 del catálogo. Cuando `[UB.RF.15]`
   * entre al repo, esto vuelve a llevar el rack y el botón puede decir «ver sus N productos».
   */
  verAsignacion(): void {
    // [UB.RF.30] Con un rack seleccionado se llega a Asignación FILTRADA por él. Antes se navegaba
    // pelado: el número del mapa denunciaba y la lista que abría no tenía nada que ver con el rack.
    const s = this.sel();
    if (s) {
      void this.router.navigate(['/almacen/ubicaciones/asignacion'], { queryParams: { rack: this.zona() + s.pasillo + this.dos(s.celda.rack) } });
      return;
    }
    void this.router.navigate(['/almacen/ubicaciones/asignacion']);
  }

  /** `[ICR.Z0.2]` Abrir o cerrar la revisión del mapa. */
  verRevision(si: boolean): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { vista: si ? 'revision' : null }, queryParamsHandling: 'merge' });
  }

  /** `[ICR.Z0.2]` «Imprimir las que faltan»: vuelve al mapa con «Imprimir etiquetas» abierto. */
  imprimirDesdeRevision(): void {
    this.verRevision(false);
    this.imprimirAbierto.set(true);
    this.carteles.set([]);
  }

  verCaptura(si: boolean): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { vista: si ? 'captura' : null }, queryParamsHandling: 'merge' });
  }

  pickAlmacen(id: string): void {
    this.warehouseId.set(id);
    guardarAlmacenPreferido(id); // [UB.RF.7]
    this.sel.set(null);
    this.reload();
  }

  /**
   * `[UB.CR.3.6]` **Al cambiar de zona, el croquis también cambia.** El croquis se pide POR ZONA
   * (`GET …/fixtures?zona=`) y al cambiar de zona nadie lo volvía a pedir: quedaban en memoria las
   * piezas de la otra, `piezasDeZona()` las filtraba todas, `hayCroquis()` caía en falso y **el
   * croquis desaparecía sin decir nada**, con el aviso «Este mapa dibuja todo como pasillos»
   * encima. *Medido en prod el 2026-12-07: La Piedad Abastos (02) y la 04 tienen piezas en las dos
   * zonas —2 y 6 caras en bodega, 2 y 8 en tienda—, así que les pasa en cada cambio de zona.*
   *
   * No agrega una llamada de entrada: pide lo mismo que ya se pedía, cuando hace falta.
   */
  pickZona(z: LocationZone): void {
    const cambia = this.zona() !== z;
    this.zona.set(z);
    this.sel.set(null);
    this.foco.set({ fi: 0, ci: 0 });
    this.focoCro.set({ fi: 0, ci: 0 });
    if (cambia) this.cargarCroquis();
  }

  pickRack(pasillo: string, celda: Celda, fi: number, ci: number): void {
    this.foco.set({ fi, ci });
    this.abrirRack(pasillo, celda);
  }

  /**
   * `[UB.PL.23]` Lo mismo desde el croquis. Es un método aparte porque **el foco que mueve es otro**:
   * el del dibujo, no el de la rejilla de abajo. Hasta hoy el croquis llamaba a `pickRack` con `ci`
   * fijo en 0, así que al tocar el rack 14 de un anaquel el tabulador quedaba parado en el primero.
   */
  pickRackCro(pasillo: string, celda: Celda, fi: number, ci: number): void {
    this.focoCro.set({ fi, ci });
    this.abrirRack(pasillo, celda);
  }

  private abrirRack(pasillo: string, celda: Celda): void {
    const cierra = this.selKey() === pasillo + celda.rack;
    this.sel.set(cierra ? null : { pasillo, celda });
    if (cierra) { this.prodRack.set(null); this.errProd.set(null); return; }
    this.cargarProductosDelRack(pasillo, celda.rack);
  }

  /** `[UB.RC.5]` El rótulo del rack. El mismo para el `h3` de al lado y el encabezado de encima. */
  readonly tituloDelRack = computed(() => {
    const s = this.sel();
    return s ? rotuloDelRack(s.pasillo, s.celda.rack, this.zona()) : '';
  });

  /**
   * `[UB.RC.5]` Cerrar el panel de encima **suelta el rack**, porque el panel ES el rack seleccionado:
   * dejarlo marcado en el mapa con el panel cerrado diría que hay algo abierto que no está.
   */
  alCerrarElPeek(abierto: boolean): void {
    if (abierto) return;
    this.sel.set(null);
    this.prodRack.set(null);
    this.errProd.set(null);
  }

  /* [UB.RC.5] Acá vivía `irAlDetalle()`, de `[UB.RF.35]`: un `scrollIntoView` que al tocar un rack
     bajaba la página hasta el panel. **Un auto-scroll no es una jerarquía: es la confesión de que el
     orden está mal.** Y encima no alcanzaba: dejaba el panel en la vista, pero el rack que la persona
     acababa de tocar quedaba fuera, o sea perdía el contexto justo cuando más hace falta. Con el panel
     encima ya no hay a dónde desplazarse, así que se retira en vez de quedarse «por si acaso». */

  /**
   * `[UB.RF.30]` Los productos que ya tienen lugar en este rack. Usa el filtro `?rack=` que el
   * servidor acepta desde `[UB.RF.15]`; se pide un tope corto porque esto es un panel, no la lista
   * de trabajo, y si hay más se dice y se ofrece abrirla entera (regla de la cifra recorrible: el
   * número que se publica tiene que poder alcanzarse).
   */
  private cargarProductosDelRack(pasillo: string, rack: number): void {
    const w = this.warehouseId();
    if (!w) return;
    const folio = ++this.folioProd;
    this.prodRack.set(null);
    this.errProd.set(null);
    this.cargandoProd.set(true);
    this.api.products(w, { q: '', filtro: 'todos', limit: 25, offset: 0, rack: this.zona() + pasillo + this.dos(rack) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (l) => { if (folio !== this.folioProd) return; this.cargandoProd.set(false); this.prodRack.set(l); },
        error: (e: HttpErrorResponse) => {
          if (folio !== this.folioProd) return;
          this.cargandoProd.set(false);
          const m = e.error?.message;
          this.errProd.set(typeof m === 'string' ? `No se pudieron leer los productos de este rack: ${m}` : 'No se pudieron leer los productos de este rack.');
        },
      });
  }

  /** En qué niveles de ESTE rack está el producto, en palabras: «niveles 1 y 3». */
  dondeEnElRack(p: ProductLocationRow): string {
    const s = this.sel();
    if (!s) return '';
    return nivelesEnElRack(p.lugares ?? [], this.zona() + s.pasillo + this.dos(s.celda.rack));
  }

  /**
   * `[UB.RF.31]` Los lugares que ESTE producto tiene en ESTE rack. Puede ser mas de uno (dos niveles),
   * y por eso cada uno trae su propio boton con su codigo: quitar «de este rack» sin decir de cual
   * nivel seria una accion que la persona no puede predecir.
   */
  lugaresAqui(p: ProductLocationRow): ReadonlyArray<{ id: string; code: string }> {
    const s = this.sel();
    if (!s) return [];
    const prefijo = this.zona() + s.pasillo + this.dos(s.celda.rack);
    return (p.lugares ?? []).filter((l) => l.code.startsWith(prefijo)).map((l) => ({ id: l.id, code: l.code }));
  }

  /**
   * `[UB.RF.31]` Quitar el lugar desde el rack, que es donde se ve. Antes habia que abrir la ficha del
   * producto en Asignacion, buscar el renglon entre todos sus lugares y volver al mapa para el
   * siguiente. *Edgar, 2026-11-30: «para borrar un producto o una linea tambien es complicado».*
   *
   * Usa el MISMO endpoint que ya usa Asignacion (`removeAssignment`), no un camino de escritura nuevo.
   */
  async quitarDeAqui(p: ProductLocationRow, l: { id: string; code: string }): Promise<void> {
    if (this.quitando()) return;
    this.quitando.set(true);
    this.errProd.set(null);
    try {
      await firstValueFrom(this.api.removeAssignment(l.id));
      this.porQuitar.set(null);
      const s = this.sel();
      // El cuadro del mapa y el panel cuentan lo mismo: los dos se vuelven a leer.
      if (s) this.cargarProductosDelRack(s.pasillo, s.celda.rack);
      this.reload();
    } catch (e) {
      this.porQuitar.set(null);
      const m = (e as HttpErrorResponse)?.error?.message;
      this.errProd.set(typeof m === 'string' ? 'No se pudo quitar de ' + l.code + ': ' + m : 'No se pudo quitar de ' + l.code + '.');
    } finally {
      this.quitando.set(false);
    }
  }

  /** `[UB.RF.30]` Abrir la ficha de ese producto en Asignación, para cambiarle o quitarle el lugar. */
  verProducto(productId: string): void {
    void this.router.navigate(['/almacen/ubicaciones/asignacion'], { queryParams: { producto: productId } });
  }

  /** `[UB.RF.30]` Ir a Asignación YA PARADO en esa ubicación: lo que se escanee después va ahí. */
  ubicarAqui(code: string): void {
    void this.router.navigate(['/almacen/ubicaciones/asignacion'], { queryParams: { aqui: code } });
  }

  esFoco(fi: number, ci: number): boolean {
    const f = this.foco();
    return f.fi === fi && f.ci === ci;
  }

  /** `[UB.PL.23]` El roving del croquis, que cuenta sus propios frentes (ver `frentesCroquis`). */
  esFocoCro(fi: number, ci: number): boolean {
    const f = this.focoCro();
    return f.fi === fi && f.ci === ci;
  }

  /**
   * `[UB.PL.23]` **Las flechas en el croquis.** ⛔ Hasta hoy el croquis no tenía teclado: `[UB.CR.3.11]`
   * le quitó el rótulo que lo prometía y mandó a quien no usa mouse a la rejilla de abajo. Eso sostenía
   * la rejilla: el dibujo era de mouse y la rejilla era la única forma de recorrer la tienda con el
   * tabulador. Mientras el croquis no tuviera flechas, quitarla dejaba la pantalla sin teclado.
   *
   * Izquierda y derecha recorren el frente; arriba y abajo pasan al frente anterior o siguiente **del
   * dibujo** (el otro lado del mismo mueble, y después el mueble de al lado o el renglón de abajo).
   * Inicio y Fin, a los extremos del frente. Enter y Espacio los da el botón.
   */
  onCroquisKey(ev: KeyboardEvent): void {
    // [UB.PL.26] R4: en una cara de lado los racks corren de arriba abajo, así que arriba y abajo
    // recorren sus racks y los lados cambian de cara.
    const actual = this.croquisDibujable().caras.find((c) => c.nav === this.focoCro().fi);
    const tecla = teclaEnLaCara(ev.key, !!actual?.lugar.deLado);
    const destino = moverFoco(tecla, this.focoCro(), this.frentesCroquis().map((f) => f.celdas.length));
    if (!destino) return;
    const { fi, ci } = destino;
    ev.preventDefault();
    this.focoCro.set(destino);
    // ⛔ `data-cro`, no `data-pos`: la rejilla de abajo usa `data-pos` con OTRA numeración y el croquis
    // va primero en el DOM, así que un selector compartido le robaría el foco a la rejilla.
    this.host.nativeElement.querySelector<HTMLButtonElement>(`[data-cro="${fi}-${ci}"]`)?.focus();
  }

  /**
   * Flechas: izquierda y derecha mueven por el frente; arriba y abajo **cruzan el corredor** y pasan
   * al pasillo siguiente. Inicio/Fin, a los extremos del frente. Enter y Espacio los da el botón.
   *
   * `[UB.RF.18]` Cada frente tiene su propio largo (un pasillo de 6 racks y otro de 25), así que el
   * tope de columnas se lee de la fila a la que se va, no de un máximo global: si no, la flecha dejaba
   * el foco en una celda que no existe y no se veía dónde quedó.
   */
  onGridKey(ev: KeyboardEvent): void {
    // [UB.PL.23] La misma pieza que el croquis, que es la que tiene pruebas: eran dos copias de la
    // misma cuenta y ninguna de las dos se podía ejercer sin montar el componente entero.
    const destino = moverFoco(ev.key, this.foco(), this.filas().map((f) => f.celdas.length));
    if (!destino) return;
    ev.preventDefault();
    this.foco.set(destino);
    this.host.nativeElement.querySelector<HTMLButtonElement>(`[data-pos="${destino.fi}-${destino.ci}"]`)?.focus();
  }

  /** Tras recargar, el rack elegido se vuelve a leer de los datos nuevos (si no, mostraría niveles viejos). */
  private refrescarSel(): void {
    const s = this.sel();
    if (!s) return;
    const fila = this.filas().find((f) => f.pasillo === s.pasillo);
    const celda = fila?.celdas.find((c) => c.rack === s.celda.rack);
    this.sel.set(celda ? { pasillo: s.pasillo, celda } : null);
  }

  cuentaZona(z: LocationZone): number {
    return this.conFormato().filter((u) => u.zona === z && u.estado !== 'baja').length;
  }

  onCodigo(v: string): void {
    this.codigo.set(v);
    this.crearErr.set(null);
    this.creada.set(null);
  }

  /**
   * `[UB.CR.3.16]` Lo que se ANUNCIA, que no es lo mismo que lo que se ve. Un codigo completo mide
   * 5 caracteres (zona, pasillo, dos de rack, uno de nivel); antes de eso cualquier juicio es sobre
   * algo a medias y no se dice.
   */
  avisoCodigo(): string {
    return loQueSeAnuncia(this.codigo(), this.ayudaCodigo());
  }

  ayudaCodigo(): string {
    const p = this.parsed();
    if (!this.codigo()) return `Zona (T/B) · pasillo · rack 01–99 · nivel 1–${LOCATION_LEVEL_MAX}. Ejemplo: BA053.`;
    return p.ok ? describeLocationCode(p.parts) : p.motivo;
  }

  crear(): void {
    const p = this.parsed();
    const w = this.warehouseId();
    if (!p.ok || !w || this.creando()) return;
    this.creando.set(true);
    this.crearErr.set(null);
    this.api.create({ warehouse_id: w, code: p.code, tipo: this.tipo() }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (row) => {
        this.creando.set(false);
        this.creada.set(row.code);
        this.codigo.set('');
        // Si la nueva es de la otra zona, el rack elegido ya no corresponde: se limpia.
        if (row.zona && row.zona !== this.zona()) this.pickZona(row.zona);
        this.reload();
      },
      error: (e: HttpErrorResponse) => {
        this.creando.set(false);
        const m = typeof e.error?.message === 'string' ? e.error.message : 'No se pudo dar de alta la ubicación.';
        // [UB.RF.42] Un 409 dice que el SERVIDOR ya tiene esa ubicación y este mapa no la está
        // pintando: la vista quedó vieja, no el dato. Medido en prod el 2026-12-11 — TB183 de Padre
        // Hidalgo existía activa desde las 15:53 y el mapa abierto desde antes la mostraba como «sin
        // dar de alta», así que el error invitaba a un segundo intento idéntico. Ya había costado
        // cinco (ver `otroConTrabajo`). Se vuelve a pedir el mapa; no se afirma el resultado, porque
        // la recarga todavía no contestó.
        this.crearErr.set(e.status === 409 ? `${m} Se volvió a pedir el mapa.` : m);
        if (e.status === 409) this.reload();
      },
    });
  }

  dos(n: number): string {
    return String(n).padStart(2, '0');
  }
  tipoLabel(t: LocationKind | null): string {
    return t ? LOCATION_KINDS.find((k) => k.key === t)?.label ?? t : 'sin tipo';
  }
  estadoTxt(e: string): string {
    return e === 'activa' ? 'Activa' : e === 'bloqueada' ? 'Bloqueada' : 'Baja';
  }
}

/** El estado más urgente de los niveles de un rack (bloqueada > con mercancía > activa > baja > vacío). */
/**
 * `[UB.RF.10]` Los carteles a imprimir: los de la zona (y, si se pide, de un pasillo, un rack o un solo
 * código), sin los dados de baja, en el orden en que se recorre el almacén. El rótulo es corto a
 * propósito: el código ya dice pasillo y rack, y en el cartel cabe una línea.
 */
/** `[UB.RF.12]` Lo que se imprime por omisión en cada zona: tienda → etiqueta chica; bodega → cartel. */
export function formatoPorZona(zona: LocationZone): FormatoCartel {
  return zona === 'T' ? 'etiqueta' : 'cartel';
}

/**
 * `[UB.IU.1]` **La misma tira de cifras, en una línea.** No esconde ninguna: las dice todas, en el
 * mismo orden, con su valor y lo que no se midió. Es derivar, no plegar — plegar dejaría a la persona
 * buscando la cifra, y en un teléfono la tira pide **213 px antes del mapa** (medido en prod el
 * 2026-12-23 a 390×846, CEDIS: la misma tira ocupa 74 px en escritorio, y el primer rack del mapa
 * nace a 1,097 px, o sea por debajo de una pantalla de 846).
 *
 * ⚠️ Una cifra sin medir dice «sin medir», nunca cero: el rótulo sale del propio `value`, que ya trae
 * la palabra cuando `state` es `no_medido` (ADR-056).
 */
export function resumenEnUnaLinea(items: readonly MetricStripItem[]): string {
  return items
    .map((m) => {
      const v = typeof m.value === 'number' ? String(m.value) : m.value;
      return m.label.toLocaleLowerCase('es-MX') + ' ' + v;
    })
    .join(' · ');
}

/**
 * `[UB.RC.5]` **¿Cabe el detalle al lado del mapa?** La cuenta es la del propio flex de `.ub-split`:
 * el mapa pide 36rem, el panel 20rem y entre los dos hay un gap de .75rem — 908 px. Por debajo, el
 * panel envuelve y cae **después** del mapa entero, de la rejilla y del editor del croquis.
 *
 * ⚠️ Mide el **contenedor**, no la ventana: la barra de navegación se come ~16rem, así que la misma
 * ventana de 1,100 px responde distinto con la barra abierta y con la barra plegada. Un ancho de 0 es
 * «todavía no se midió» (el elemento no está en el documento) y **no** cuenta como angosto: si contara,
 * la pantalla nacería con el panel encima y lo cerraría sola al primer dibujo.
 */
export const ENVUELVE_PX = 908;
export function noCabeAlLado(anchoDelContenedor: number): boolean {
  return anchoDelContenedor > 0 && anchoDelContenedor < ENVUELVE_PX;
}

/**
 * `[UB.IU.1]` **Un teléfono es menos que un contenedor angosto**, y la diferencia importa: a 768 px el
 * detalle del rack ya no cabe al lado, pero la tira de cifras sí se lee en una fila. Por debajo de
 * 34rem no: de 4 a 6 cifras a ~140 px cada una envuelven en tres renglones.
 *
 * ⚠️ Mismo guardia que `noCabeAlLado`: un ancho de 0 es «todavía no se midió», no un teléfono.
 */
export const TELEFONO_PX = 544;
export function esTelefono(anchoDelContenedor: number): boolean {
  return anchoDelContenedor > 0 && anchoDelContenedor < TELEFONO_PX;
}

/**
 * `[UB.RC.5]` El rótulo del rack, **en un solo lugar**. Lo usan el `h3` del panel de al lado y el
 * encabezado del panel de encima: si cada uno lo armara por su cuenta, la misma pantalla podría
 * llamar al mismo rack de dos maneras según el ancho.
 */
export function rotuloDelRack(pasillo: string, rack: number, zona: LocationZone): string {
  return `Rack ${pasillo}${String(rack).padStart(2, '0')} · ${zona === 'B' ? 'bodega' : 'tienda'}`;
}

export function cartelesDe(
  ubicaciones: WarehouseLocationRow[],
  f: { zona: LocationZone; pasillo?: string | null; rack?: number | null; code?: string },
  almacen: string | null,
): CartelUbicacion[] {
  return ubicaciones
    .filter((u) => u.estado !== 'baja' && u.zona === f.zona)
    .filter((u) => (f.code ? u.code === f.code : true))
    .filter((u) => (f.pasillo ? u.pasillo === f.pasillo : true))
    .filter((u) => (f.rack != null ? u.rack === f.rack : true))
    .sort((a, b) => aisleOrder(a.pasillo ?? '') - aisleOrder(b.pasillo ?? '') || (a.rack ?? 0) - (b.rack ?? 0) || (a.nivel ?? 0) - (b.nivel ?? 0))
    .map((u) => ({ code: u.code, label: `${u.zona === 'T' ? 'Tienda' : 'Bodega'} · nivel ${u.nivel ?? '—'}`, almacen }));
}

/**
 * `[UB.RF.5]` La zona en la que abre el mapa: la elegida, salvo que esté vacía y la otra no. Un almacén
 * con todas sus ubicaciones en Tienda no debe abrir diciendo «no hay» en Bodega.
 */
export function zonaConUbicaciones(actual: LocationZone, enBodega: number, enTienda: number): LocationZone {
  const deActual = actual === 'B' ? enBodega : enTienda;
  const deOtra = actual === 'B' ? enTienda : enBodega;
  return deActual === 0 && deOtra > 0 ? (actual === 'B' ? 'T' : 'B') : actual;
}

/** Un almacén del alcance, con cuánto trabajo tiene. */
type AlmacenDelAlcance = { id: string; name: string; con_producto: number };

/**
 * `[UB.RF.19]` El almacén que SÍ tiene productos ubicados, cuando el que se está viendo no tiene
 * ninguno. `null` si el de aquí ya tiene, o si ningún otro tiene (entonces no hay nada que ofrecer).
 *
 * El agujero que cierra, medido el 2026-11-25: quien no tiene almacén en su ficha abre en el primero
 * por código —CEDIS, con 375 ubicaciones y **0 productos**—, lee «no hay nada» y concluye que se perdió
 * lo que acababa de guardar, que estaba en Padre Hidalgo. Terminó en cinco intentos de dar de alta una
 * ubicación que ya existía.
 */
export function elAlmacenQueSiTieneTrabajo<T extends AlmacenDelAlcance>(todos: readonly T[], aqui: string | null): T | null {
  const actual = todos.find((w) => w.id === aqui);
  if (!aqui || !actual || actual.con_producto > 0) return null;
  return [...todos].filter((w) => w.id !== aqui && w.con_producto > 0).sort((a, b) => b.con_producto - a.con_producto)[0] ?? null;
}

/**
 * `[UB.RF.18]` Arma el mapa de una zona: **un bloque por pasillo, con sus dos frentes**.
 *
 * Un pasillo es un corredor y tiene racks de los dos lados (Edgar, 2026-11-25): los nones de uno y los
 * pares del otro. La columna `k` son los racks `2k-1` y `2k`, que con los dos frentes parejos quedan
 * uno enfrente del otro. Cada pasillo usa sólo las columnas que necesita, así que uno de 6 racks ya no
 * arrastra las 25 columnas del más largo.
 *
 * `fi` es la posición del frente en la lista plana: es con lo que se mueven las flechas.
 */
/**
 * `[UB.PL.26]` R4 — **Los racks que dibuja una cara del croquis**: los de su frente en el mapa (los
 * mismos que la rejilla de pasillos dibuja para esa letra), recortados a su tramo si el pasillo está
 * partido, más los racks de su mueble que todavía no tienen ubicaciones, como «sin dar de alta».
 *
 * ⛔ Hasta R3 una cara de `todos` (una cabecera) dibujaba sólo los nones de su pasillo, cada tramo
 * de un pasillo partido dibujaba el frente entero, y un mueble sobre un pasillo sin ubicaciones decía
 * «No guarda códigos», que es falso: los guarda, nadie los ha dado de alta.
 */
export function frenteDeLaCara(cara: FixtureFace, pieza: WarehouseFixture, bloque: PasilloMapa | null): Fila | null {
  if (cara.racks_modo === 'ninguno' || !pieza.pasillo) return null;
  const pasillo = pieza.pasillo;
  const delPasillo = !bloque
    ? []
    : cara.racks_modo === 'nones'
      ? bloque.nones.celdas
      : cara.racks_modo === 'pares'
        ? bloque.pares.celdas
        : [...bloque.nones.celdas, ...bloque.pares.celdas];
  const enTramo = (r: number) => (cara.rack_desde == null || r >= cara.rack_desde) && (cara.rack_hasta == null || r <= cara.rack_hasta);
  const celdas = new Map(delPasillo.filter((c) => enTramo(c.rack)).map((c) => [c.rack, c] as const));
  for (const rack of racksDeLaCara(cara, Number(pieza.racks) || 0)) {
    if (!celdas.has(rack)) celdas.set(rack, { rack, estado: 'vacio', niveles: [], productos: 0, aria: ariaDeRack(pasillo, rack, 'vacio', 0, 0, FIXTURE_KINDS[pieza.tipo]?.dosFrentes !== false) });
  }
  if (!celdas.size) return null;
  return { pasillo, cara: cara.racks_modo === 'pares' ? 'pares' : 'nones', fi: -1, celdas: [...celdas.values()].sort((x, y) => x.rack - y.rack) };
}

/**
 * `[UB.RC.2]` Mete en el croquis las caras que el servidor acaba de devolver **de UNA pieza**, sin
 * tirar las de los demás muebles.
 *
 * Quitar, cambiar o agregar una cara contesta con las caras de ese mueble, que es lo que hace falta
 * para repintarlo. Pegarlas como si fueran las del croquis entero deja el almacén con un solo
 * mueble: *medido en prod el 2026-12-21, la bandeja «Fuera del plano» pasó de 13 caras a 1 al quitar
 * la primera*, y había que recargar la página entre un mueble y el siguiente.
 *
 * Las de esa pieza se reemplazan **en su lugar**, para que la bandeja no se reordene sola bajo la
 * mano de quien está acomodando; las que el servidor ya no devuelve salen, y las nuevas entran al
 * final. `pieza` es de quién son: se saca de la primera cara devuelta, y si no viniera ninguna
 * —hoy el servidor siempre deja al menos una— del mueble que se tiene abierto.
 */
export function fundirCaras(enElCroquis: FixtureFace[], deLaPieza: FixtureFace[], piezaAbierta: string | null): FixtureFace[] {
  const pieza = deLaPieza[0]?.fixture_id ?? piezaAbierta;
  if (!pieza) return enElCroquis;
  const porId = new Map(deLaPieza.map((c) => [c.id, c] as const));
  const sigueViva = new Set(deLaPieza.map((c) => c.id));
  const quedan = enElCroquis
    .filter((x) => x.fixture_id !== pieza || sigueViva.has(x.id))
    .map((x) => porId.get(x.id) ?? x);
  const yaEstaban = new Set(enElCroquis.map((x) => x.id));
  return [...quedan, ...deLaPieza.filter((c) => !yaEstaban.has(c.id))];
}

export function armarPasillos(conFormato: WarehouseLocationRow[], zona: LocationZone, tipoPorLetra: ReadonlyMap<string, FixtureKind> = new Map()): PasilloMapa[] {
  const deZona = conFormato.filter((u) => u.zona === zona);
  const nombres = [...new Set(deZona.map((u) => u.pasillo as string))].sort((a, b) => aisleOrder(a) - aisleOrder(b));
  let fi = 0;
  return nombres.map((pasillo) => {
    const suyas = deZona.filter((u) => u.pasillo === pasillo);
    const ultimo = Math.max(0, ...suyas.map((u) => u.rack ?? 0));
    // `[UB.RC.2]` Una pieza de un solo frente no reparte sus racks por paridad: los lleva todos
    // seguidos, en una fila, y por eso necesita tantas columnas como racks.
    const tipo = tipoPorLetra.get(pasillo) ?? null;
    const forma = tipo ? FIXTURE_KINDS[tipo] : null;
    const unaCara = forma ? forma.dosFrentes === false : false;
    // Sin croquis no se inventa un nombre: la letra sigue siendo un pasillo, que es lo que es en 25
    // de las 34 piezas de la empresa.
    const rotulo = forma?.label ?? 'Pasillo';
    const columnas = unaCara ? ultimo : Math.ceil(ultimo / 2);
    const celdaDe = (rack: number): Celda => {
      const niveles = suyas.filter((u) => u.rack === rack).sort((a, b) => (a.nivel ?? 0) - (b.nivel ?? 0));
      const estado = estadoDeRack(niveles);
      const productos = productosDeRack(niveles);
      return { rack, estado, niveles, productos, aria: ariaDeRack(pasillo, rack, estado, niveles.length, productos, !unaCara) };
    };
    const frente = (cara: RackFace): Fila => ({
      pasillo,
      cara,
      fi: fi++,
      celdas:
        unaCara && cara === 'pares'
          ? [] // su frente de enfrente no existe: no se recorre ni se pinta
          : Array.from({ length: columnas }, (_, k) => celdaDe(unaCara ? k + 1 : cara === 'nones' ? 2 * k + 1 : 2 * k + 2)),
    });
    return { pasillo, columnas, nones: frente('nones'), pares: frente('pares'), tipo, rotulo, unaCara };
  });
}

/**
 * `[UB.RF.30]` En qué niveles de ESTE rack está un producto, en palabras.
 *
 * Un producto puede tener lugares en varios racks y hasta en otra zona; acá sólo interesan los de
 * este rack, así que se filtra por el prefijo del código (`TA01`) y se lee el último carácter, que
 * es el nivel. Devuelve cadena vacía si no tiene ninguno acá — el panel entonces no dice nada, en
 * vez de inventar «nivel» sin número.
 */
export function nivelesEnElRack(lugares: ReadonlyArray<{ code: string }>, prefijo: string): string {
  const niveles = [...new Set(lugares.filter((l) => l.code.startsWith(prefijo)).map((l) => l.code.slice(prefijo.length)))]
    .filter(Boolean)
    .sort();
  if (!niveles.length) return '';
  if (niveles.length === 1) return `nivel ${niveles[0]}`;
  return `niveles ${niveles.slice(0, -1).join(', ')} y ${niveles[niveles.length - 1]}`;
}

/**
 * `[UB.RF.17]` Productos con lugar asignado en el rack, sin contar los niveles dados de baja (un lugar
 * en una ubicación retirada no es un lugar). Es lo que el mapa pinta.
 */
export function productosDeRack(niveles: WarehouseLocationRow[]): number {
  return niveles.reduce((n, u) => n + (u.estado === 'baja' ? 0 : u.productos_asignados), 0);
}

/**
 * `[UB.RF.17]` Lo que oye quien no ve el cuadro. Dice las tres cosas que el ojo saca del mapa —estado,
 * cuántos niveles y cuántos productos— porque el color no es portador de nada por sí solo.
 */
export function ariaDeRack(pasillo: string, rack: number, estado: EstadoRack, niveles: number, productos: number, dosFrentes = true): string {
  // [UB.RF.18] El frente va en el aria: sin ver el dibujo, «A05» no dice de qué lado del corredor está.
  // [UB.RC.2] ⛔ Salvo que la pieza NO tenga dos frentes: en una cabecera no hay dos lados, así que
  // decir «frente de pares» le afirma a quien no ve la pantalla un corredor que no existe. Entonces
  // el frente simplemente no se nombra, que es lo que pasa cuando no hay nada que distinguir.
  const code = dosFrentes
    ? `${pasillo}${String(rack).padStart(2, '0')}, frente de ${rackFace(rack)}`
    : `${pasillo}${String(rack).padStart(2, '0')}`;
  if (estado === 'vacio') return `Rack ${code}, ${ESTADO_LABEL.vacio}`;
  const cuantos = `${niveles} ${niveles === 1 ? 'nivel' : 'niveles'}`;
  // [UB.RF.31] «lugares», no «productos»: el cuadro suma renglones de asignacion y el panel cuenta
  // productos distintos. TA01 de Padre Hidalgo publicaba 48 y 37 el mismo dia (medido 2026-11-30).
  const conProducto = productos === 0 ? 'sin lugares de producto' : productos + (productos === 1 ? ' lugar de producto' : ' lugares de producto');
  return `Rack ${code}, ${ESTADO_LABEL[estado]}, ${cuantos}, ${conProducto}`;
}

export function estadoDeRack(niveles: WarehouseLocationRow[]): EstadoRack {
  if (!niveles.length) return 'vacio';
  if (niveles.some((n) => n.estado === 'bloqueada')) return 'bloqueada';
  if (niveles.some((n) => n.estado !== 'baja' && n.renglones_con_cantidad > 0)) return 'contenido';
  if (niveles.some((n) => n.estado === 'activa')) return 'activa';
  return 'baja';
}
