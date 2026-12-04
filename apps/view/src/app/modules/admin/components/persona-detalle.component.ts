import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { ConfirmationService } from 'primeng/api';
import type {
  HistoriaDePuesto,
  PersonaFila,
  PropuestaDePuesto,
  ResponsabilidadesDePersona,
} from '@megadulces/contracts';

import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { PersonaAccesoComponent } from './persona-acceso.component';
import { PersonaDatosComponent } from './persona-datos.component';
import { PersonaAsistenciaComponent } from './persona-asistencia.component';
import { PersonaExpedienteComponent } from './persona-expediente.component';
// ⚠️ Vive todavía en el módulo viejo; se muda con él cuando `[AU.7]` lo retire.
import {
  SESSION_PRESETS,
  generateDevicePassword,
} from '../../dashboard/admin-users/device-session';
import { AdminService, EventoDePersona, OpcionCatalogo, RenombreDeUsuario, RutaCatalogo, UsoDelUsuario } from '../admin.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
// `[ZN.6]` La regla de qué zonas se pueden ofrecer vive aparte para poder probarla sin TestBed.
import { opcionesDeZona, zonaGuardadaQueNoEsZona } from './zona-opciones';

/**
 * `[AU.2]` — La ficha de una persona, por las cinco preguntas que se le hacen:
 * **quién es · qué abre · qué datos ve · de qué responde · qué pasó**.
 *
 * Los cinco bloques casi nunca se miran juntos: quien da de alta mira el puesto,
 * quien audita mira la historia, quien arregla un acceso mira las excepciones.
 *
 * ⛔ Nada se persiste después de cerrar el drawer: si el guardado falla, el editor
 * sigue abierto con lo tecleado.
 */

type Pestana = 'persona' | 'acceso' | 'datos' | 'asistencia' | 'expediente' | 'responde' | 'historia';

/**
 * `[AU.34]` ¿Es la misma persona con OTRO usuario y nada más distinto? Es lo que manda la página
 * después de renombrar. La misma persona recargada (mismo usuario) o con otro dato cambiado NO
 * cuenta: ésas reinician la ficha como siempre.
 */
export function soloCambioElUsuario(antes: PersonaFila | null | undefined, ahora: PersonaFila | null | undefined): boolean {
  if (!antes?.id || antes.id !== ahora?.id || antes.username === ahora.username) return false;
  return JSON.stringify({ ...antes, username: null }) === JSON.stringify({ ...ahora, username: null });
}

@Component({
  selector: 'app-persona-detalle',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterLink, ButtonModule, TagModule, SelectModule, InputTextModule,
    TextareaModule, SegmentedComponent, PersonaAccesoComponent, PersonaDatosComponent,
    PersonaAsistenciaComponent, PersonaExpedienteComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pd">
      <app-segmented [options]="pestanas()" [value]="pestana()" (valueChange)="irA($any($event))"
                     ariaLabel="Secciones de la ficha"></app-segmented>

      @if (errorGuardado()) {
        <div class="pd-error" role="alert">
          <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
          <span>{{ errorGuardado() }}</span>
        </div>
      }

      <!-- ── 1. QUIÉN ES ────────────────────────────────────────────────── -->
      @if (pestana() === 'persona') {
        <section class="pd-blk">
          <label class="pd-lbl" for="pd-nombre">Nombre</label>
          <input pInputText id="pd-nombre" [ngModel]="fNombre()" (ngModelChange)="fNombre.set($event)"
                 [disabled]="!puedeEscribir" placeholder="Nombre completo" />

          <label class="pd-lbl" for="pd-puesto">Puesto</label>
          <p-select inputId="pd-puesto" [options]="puestoOpts()" [ngModel]="fPuesto()"
                    (ngModelChange)="fPuesto.set($event)"
                    (onChange)="cargarPropuesta()" optionLabel="label" optionValue="value"
                    [filter]="true" filterBy="label" appendTo="body" [disabled]="!puedeEscribir"
                    placeholder="¿Qué puesto ocupa?"></p-select>

          <label class="pd-lbl pd-lbl-req" for="pd-depto">Departamento</label>
          <p-select inputId="pd-depto" [options]="deptoOpts()" [ngModel]="fDepto()"
                    (ngModelChange)="fDepto.set($event)" optionLabel="label" optionValue="value"
                    [filter]="true" filterBy="label" appendTo="body" [disabled]="!puedeEscribir"
                    placeholder="¿De qué área depende?"></p-select>

          <label class="pd-lbl" for="pd-jefe">Jefe directo</label>
          <p-select inputId="pd-jefe" [options]="jefeOpts()" [ngModel]="fJefe()"
                    (ngModelChange)="fJefe.set($event)" optionLabel="label" optionValue="value"
                    [filter]="true" filterBy="label" appendTo="body" [disabled]="!puedeEscribir"
                    placeholder="Lo hereda del puesto"></p-select>
          @if (!fJefe()) {
            @if (jefeHeredado(); as h) {
              <p class="pd-hint">
                No necesita jefe a mano: su puesto reporta a <strong>{{ h.puesto }}</strong>@if (h.quienes.length) {,
                hoy <strong>{{ h.quienes.join(', ') }}</strong>}. Declararlo acá sólo sirve para
                apartarse de eso.
                @if (!h.quienes.length) {
                  <br /><span class="pd-aviso">
                    <i class="pi pi-exclamation-triangle" aria-label="Advertencia"></i> Ese puesto está vacante, así que el escalamiento no llega a nadie.
                  </span>
                }
              </p>
            } @else if (!fPuesto()) {
              <!-- [AU.31] Sin puesto no se puede afirmar nada sobre su jefe: el
                   texto de abajo decia "su puesto no cuelga de ningun otro" a
                   cuentas que no ocupan ninguno, como las 12 de dispositivo.
                   SIN BACKTICKS: adentro de un template literal lo cierran. -->
              <p class="pd-hint">
                Sin puesto no hay jefe que heredar. {{ esPersona()
                  ? 'Elige uno arriba y el organigrama propone el suyo.'
                  : 'Es una cuenta de dispositivo o de sistema, así que no ocupa un puesto del organigrama.' }}
              </p>
            } @else {
              <p class="pd-hint">
                Su puesto no cuelga de ningún otro, así que <strong>de verdad no tiene jefe</strong>.
                Si eso no es correcto, se arregla en
                <a class="pd-link" routerLink="/admin/puestos">la cadena de mando del puesto</a>.
              </p>
            }
          } @else {
            <p class="pd-hint">
              Jefe puesto a mano: gana sobre el que propone el puesto. Los de arriba de la lista son
              los que el organigrama sugiere.
            </p>
          }
        </section>

        <!-- Lo que el puesto PROPONE: las cuatro cosas, del servidor. -->
        @if (propuesta(); as p) {
          <section class="pd-blk pd-prop">
            <h3>Lo que propone el puesto</h3>

            <dl class="pd-dl">
              <dt>Perfil de acceso</dt>
              <dd>
                @if (p.sin_perfil) {
                  <span class="pd-falta">este puesto todavía no propone un perfil</span>
                } @else {
                  <span class="comm-code">{{ p.role_name }}</span>
                }
              </dd>

              @if (p.complementos.length) {
                <dt>Complementos</dt>
                <dd>
                  @for (c of p.complementos; track c) {
                    <span class="comm-code pd-chip">{{ c }}</span>
                  }
                </dd>
              }

              <dt>Jefe</dt>
              <dd>
                @if (!p.reports_to) {
                  <span class="pd-falta">el puesto no cuelga de ninguno — es raíz del organigrama</span>
                } @else {
                  <span>{{ p.reports_to.name }}</span>
                  @if (p.jefe_sin_ocupante) {
                    <span class="pd-aviso">· vacante: el escalamiento no llega a nadie</span>
                  } @else {
                    <span class="pd-sub">· {{ nombresDe(p.reports_to.ocupantes) }}</span>
                  }
                }
              </dd>

              <dt>Responde de</dt>
              <dd>
                @if (p.sin_responsabilidades) {
                  <span class="pd-falta">nada asignado a este puesto todavía</span>
                } @else {
                  @for (r of p.responsabilidades; track r.key) {
                    <span class="pd-chip" [class.pd-chip-ppal]="r.es_principal">{{ r.label }}</span>
                  }
                }
              </dd>

              <dt>Eje de alcance</dt>
              <dd>{{ p.scope_axis ?? '—' }} <span class="pd-sub">· {{ ejeExplica(p.scope_axis) }}</span></dd>
            </dl>

            <div class="pd-prop-acc">
              <button pButton type="button" class="p-button-sm" severity="contrast"
                      [disabled]="!puedeEscribir || p.sin_perfil" (click)="aceptarPropuesta()">
                <span class="p-button-label">Aceptar lo propuesto</span>
              </button>
              <button pButton type="button" class="p-button-sm p-button-text"
                      [disabled]="!puedeEscribir" (click)="ajustar.set(true)">
                <span class="p-button-label">Ajustar</span>
              </button>
            </div>
          </section>
        }

        @if (ajustar() || !propuesta() || sinPropuesta()) {
          <section class="pd-blk">
            <label class="pd-lbl" for="pd-rol">Perfil de acceso</label>
            <p-select inputId="pd-rol" [options]="rolOpts()" [ngModel]="fRol()"
                      (ngModelChange)="fRol.set($event)" optionLabel="label"
                      optionValue="value" [filter]="true" filterBy="label" appendTo="body"
                      [disabled]="!puedeEscribir" placeholder="Elige el perfil"></p-select>

            @if (hayDesvio()) {
              <label class="pd-lbl pd-lbl-req" for="pd-motivo">
                {{ sinPropuesta() ? 'Motivo de este perfil' : 'Motivo de apartarse del puesto' }}
              </label>
              <textarea pTextarea id="pd-motivo" [ngModel]="fMotivo()" (ngModelChange)="fMotivo.set($event)"
                        rows="2" maxlength="300" [disabled]="!puedeEscribir"
                        [placeholder]="sinPropuesta()
                          ? 'Por qué este perfil, si el puesto no propone ninguno'
                          : 'Por qué este perfil y no el que propone el puesto'"></textarea>
              @if (sinPropuesta()) {
                <p class="pd-hint">
                  Este puesto <strong>no propone ningún perfil</strong>, así que
                  <strong>{{ fRol() }}</strong> es una elección a dedo y no hay contra qué
                  contrastarla. El motivo queda en la bitácora. Lo que lo cierra de raíz es
                  <a class="pd-link" routerLink="/admin/puestos">darle un perfil al puesto</a>.
                </p>
              } @else {
                <p class="pd-hint">
                  El puesto propone <strong>{{ propuesta()?.role_name }}</strong> y elegiste
                  <strong>{{ fRol() }}</strong>. El motivo queda en la bitácora.
                </p>
              }
            }
          </section>
        }
        <!-- [AU.43] La CUENTA (usuario, contraseña, sesiones) va al final y plegada: se usa poco y ocupaba la mitad de
             arriba de cada ficha. En un ALTA va abierta: ahí usuario y contraseña son obligatorios. No se quitó nada. -->
        <!-- [AU.47] Sólo quien administra cuentas: usuario y sesiones de otra persona no son de quien sólo consulta. -->
        @if (puedeEscribir) {
        <details class="pd-blk pd-cuenta" [open]="!persona">
          <summary class="pd-cuenta-h">
            <span class="pd-cuenta-t">Cuenta: usuario, contraseña y sesiones</span>
            @if (persona) {
              <span class="pd-sub mono">&#64;{{ persona.username }}</span>
              <span class="pd-sub">· {{ persona.last_login_at ? ('último acceso ' + (persona.last_login_at | date: 'dd/MM/yy HH:mm')) : 'nunca inició sesión' }}</span>
            }
          </summary>
          <label class="pd-lbl" for="pd-user">Usuario</label>
          <input pInputText id="pd-user" [ngModel]="fUsername()" (ngModelChange)="fUsername.set($event)"
                 [disabled]="!puedeEscribir || !!persona"
                 placeholder="nombre_apellido" class="mono" />
          <!-- [AU.34] Cambiar el usuario es una ACCION sobre la cuenta (como cerrar sesiones), no un
               campo del formulario: se confirma aparte, revisa en el servidor que nada lo use como
               llave y cierra sus sesiones. Por eso el campo sigue de solo lectura. -->
          @if (persona) {
            @if (!renombrando()) {
              <div class="pd-sesiones">
                <p class="pd-hint">
                  Es con lo que entra y, en algunas pantallas, con lo que se le busca.
                  @if (esMiCuenta(persona)) {
                    Tu propio usuario lo cambia otra persona.
                  } @else if (!puedeCerrarSesiones()) {
                    Lo cambia quien puede resetear contraseñas.
                  }
                </p>
                @if (puedeCerrarSesiones() && !esMiCuenta(persona)) {
                  <button pButton type="button" class="p-button-sm p-button-text" (click)="abrirRenombre()">
                    <span class="pi pi-pencil" aria-hidden="true"></span>
                    <span class="p-button-label">Cambiar usuario</span>
                  </button>
                }
              </div>
            } @else {
              <div class="pd-renombre" role="group" aria-labelledby="pd-ren-tit">
                <p id="pd-ren-tit" class="pd-hint">
                  <strong>Cambiar usuario</strong> · hoy entra como <span class="mono">{{ persona.username }}</span>
                </p>
                <label class="pd-lbl" for="pd-ren-user">Usuario nuevo</label>
                <input pInputText id="pd-ren-user" class="mono" autocomplete="off" placeholder="nombre_apellido"
                       [ngModel]="fNuevoUsuario()" (ngModelChange)="fNuevoUsuario.set($event)"
                       (keydown.enter)="renombrar()" (keydown.escape)="cerrarRenombre($event)" />
                <label class="pd-lbl" for="pd-ren-motivo">Motivo</label>
                <input pInputText id="pd-ren-motivo" maxlength="300" autocomplete="off"
                       placeholder="Por ejemplo: se dio de alta con un error de dedo"
                       [ngModel]="fMotivoRenombre()" (ngModelChange)="fMotivoRenombre.set($event)"
                       (keydown.enter)="renombrar()" (keydown.escape)="cerrarRenombre($event)" />
                <p class="pd-hint pd-hint-warn">
                  <span class="pi pi-exclamation-triangle" aria-hidden="true"></span>
                  <span>
                    Se cierran sus sesiones y entra con el usuario nuevo y <strong>la misma contraseña</strong>.
                    Solo se permite si el usuario no se usa como llave en otra parte (cajas de Kepler,
                    vales, entregas de compras).
                  </span>
                </p>
                @if (renombreRechazo(); as r) {
                  <div class="pd-hint pd-hint-warn" role="alert">
                    <span class="pi pi-ban" aria-hidden="true"></span>
                    <span>
                      No se cambió.
                      @if (r.encontrados.length) {
                        @if (r.nuevo) {
                          <span class="mono">{{ fNuevoUsuario().trim().toLowerCase() }}</span> ya se usa como llave de otra persona:
                        } @else {
                          <span class="mono">{{ persona.username }}</span> se usa como llave:
                        }
                        <ul class="pd-ren-lista">
                          @for (b of r.encontrados; track b.clave) { <li>{{ b.etiqueta }}</li> }
                        </ul>
                      }
                      @if (r.sinRevisar.length) {
                        No se pudo revisar si:
                        <ul class="pd-ren-lista">
                          @for (b of r.sinRevisar; track b.clave) { <li>{{ b.etiqueta }}</li> }
                        </ul>
                      }
                      {{ r.nuevo
                         ? 'Esta cuenta heredaría lo de otra persona: elige otro nombre o pídeselo a Sistemas.'
                         : 'Esas pantallas lo buscan por su usuario y lo perderían. Pídeselo a Sistemas.' }}
                    </span>
                  </div>
                } @else if (errorRenombre()) {
                  <p class="pd-hint pd-hint-warn" role="alert">
                    <span class="pi pi-ban" aria-hidden="true"></span><span>{{ errorRenombre() }}</span>
                  </p>
                } @else if (faltaParaRenombrar(); as falta) {
                  <p class="pd-hint">{{ falta }}</p>
                }
                <div class="pd-ren-acciones">
                  <button pButton type="button" class="p-button-sm p-button-text" (click)="cerrarRenombre()">
                    <span class="p-button-label">Cancelar</span>
                  </button>
                  <button pButton type="button" class="p-button-sm p-button-outlined"
                          [disabled]="enviandoRenombre() || !!faltaParaRenombrar()" (click)="renombrar()">
                    <span class="p-button-label">{{ enviandoRenombre() ? 'Cambiando…' : 'Cambiar usuario' }}</span>
                  </button>
                </div>
              </div>
            }
          }

          <label class="pd-lbl" [class.pd-lbl-req]="!persona" for="pd-pass">
            {{ persona ? 'Nueva contraseña' : 'Contraseña' }}
          </label>
          <div class="pd-pass">
            <input pInputText id="pd-pass" [type]="verPass() ? 'text' : 'password'"
                   [ngModel]="fPassword()" (ngModelChange)="fPassword.set($event)"
                   [disabled]="!puedeEscribir" class="mono" autocomplete="new-password"
                   [placeholder]="persona ? 'Déjala vacía para no cambiarla' : 'Mínimo 6 caracteres'" />
            <button pButton type="button" class="icon-btn-ghost" (click)="verPass.set(!verPass())"
                    [attr.aria-label]="verPass() ? 'Ocultar la contraseña' : 'Ver la contraseña'">
              <span class="pi" [class.pi-eye]="!verPass()" [class.pi-eye-slash]="verPass()"
                    aria-hidden="true"></span>
            </button>
            <button pButton type="button" class="p-button-sm p-button-text" (click)="generarPass()"
                    [disabled]="!puedeEscribir">
              <span class="p-button-label">Generar</span>
            </button>
          </div>
          @if (!persona) {
            <p class="pd-hint">
              Se genera en tu navegador y viaja una sola vez, ya hasheada del otro lado.
              Sin caracteres que se confundan: no hay <code>0/O</code> ni <code>1/l/I</code>.
            </p>
          } @else if (fPassword()) {
            <p class="pd-hint pd-hint-warn">
              <span class="pi pi-exclamation-triangle" aria-hidden="true"></span>
              Al guardar, la contraseña cambia,
              <!-- [ID.38] La consecuencia nueva: desde que el guard lee el corte de sesión,
                   cambiar la contraseña SÍ cierra lo que estuviera abierto. Antes se escribía
                   password_changed_at y no la leía nadie, así que la sesión vieja seguía viva.
                   (Sin acentos graves acá: esto vive DENTRO de un template literal.) -->
              <strong>se cierran las sesiones que tenga abiertas</strong> y
              {{ esDispositivo()
                 ? 'la cuenta NO tendrá que cambiarla: es de dispositivo, y forzarlo dejaría la pantalla afuera.'
                 : 'tendrá que cambiarla la primera vez que entre — la elegiste tú, no su dueño.' }}
              Cópiala antes de guardar: no se vuelve a mostrar.
            </p>
          } @else {
            <p class="pd-hint">
              Sólo se cambia si escribes una. La actual no se puede leer: está hasheada.
            </p>
          }

          <!-- [ID.38] Cerrar sesiones SIN tocar la cuenta. Va acá, pegado a la contraseña,
               porque es la misma pregunta ("se filtró una credencial, ¿ahora qué?") y la misma
               llave (USUARIOS_PASSWORDS). Desactivar la cuenta no sirve para un kiosco: apaga
               la pantalla. -->
          @if (persona && puedeCerrarSesiones()) {
            <div class="pd-sesiones">
              <p class="pd-hint">
                @if (persona.last_login_at) {
                  Último acceso: {{ persona.last_login_at | date: 'dd/MM/yy HH:mm' }}.
                } @else {
                  Nunca inició sesión.
                }
                Cerrar sesiones invalida los accesos ya emitidos sin desactivar la cuenta:
                vuelve a entrar con su contraseña de siempre.
              </p>
              <button pButton type="button" class="p-button-sm p-button-text p-button-danger"
                      [disabled]="cerrandoSesiones()" (click)="cerrarSesiones()">
                <span class="pi pi-sign-out" aria-hidden="true"></span>
                <span class="p-button-label">
                  {{ cerrandoSesiones() ? 'Cerrando…' : 'Cerrar sesiones' }}
                </span>
              </button>
            </div>
          }

        </details>
        }
      }

      <!-- ── 2. QUÉ ABRE ────────────────────────────────────────────────── -->
      @if (pestana() === 'acceso' && puedeEscribir) {
        <section class="pd-blk">
          <label class="pd-lbl" for="pd-ttl">Duración de la sesión</label>
          <p-select inputId="pd-ttl" [options]="sesionOpts" [ngModel]="fTtl()"
                    (ngModelChange)="fTtl.set($event)" optionLabel="label" optionValue="value"
                    appendTo="body" [disabled]="!puedeEscribir"></p-select>
          <p class="pd-hint">
            Una sesión larga es para un <strong>kiosco o una tableta</strong> que nadie vuelve a
            desbloquear, no para una persona. Un permiso de un año que no se puede ver desde acá
            tampoco se puede revisar ni quitar.
          </p>
          @if (persona && cambiaSesion()) {
            <div class="pd-aviso-blk" role="status">
              <i class="pi pi-key" aria-hidden="true"></i>
              <div>
                @if (fTtl() == null) {
                  Al volver a <strong>sesión normal</strong> se le va a exigir
                  <strong>cambiar la contraseña</strong> la próxima vez que entre: la que tiene hoy
                  la eligió un admin, no ella.
                } @else {
                  Con <strong>sesión larga</strong> deja de pedírsele el cambio de contraseña. Es lo
                  correcto para un kiosco compartido y lo incorrecto para una persona.
                }
              </div>
            </div>
          }
        </section>

        @if (!persona) {
          <p class="pd-vacio">Los permisos se revisan una vez que la persona existe. Guarda primero.</p>
        } @else {
          <app-persona-acceso [userId]="persona.id" [puedeEscribir]="puedeEscribir"
                              [positionCode]="fPuesto()"
                              (guardado)="aviso.emit($event)"></app-persona-acceso>
        }
      }

      <!-- ── 3. QUÉ DATOS VE ───────────────────────────────────────────── -->
      @if (pestana() === 'datos') {
        <section class="pd-blk">
          <h3>Dónde opera</h3>
          <p class="pd-hint">
            El eje del puesto dice cuál de estos tres se le pregunta. Si queda vacío el que le
            corresponde, <strong>no va a ver ninguna fila</strong>: el alcance es fail-closed.
            @if (propuesta()?.scope_axis; as eje) {
              Su puesto se resuelve por <strong>{{ eje }}</strong> — {{ ejeExplica(eje) }}.
            }
          </p>

          <label class="pd-lbl" for="pd-suc">Sucursal</label>
          <p-select inputId="pd-suc" [options]="sucursalOpts()" [ngModel]="fSucursal()"
                    (ngModelChange)="fSucursal.set($event)" optionLabel="label" optionValue="value"
                    [filter]="true" filterBy="label" appendTo="body" [disabled]="!puedeEscribir"
                    placeholder="Ninguna"></p-select>

          <label class="pd-lbl" for="pd-ruta">Ruta</label>
          <p-select inputId="pd-ruta" [options]="rutaOpts()" [ngModel]="fRuta()"
                    (ngModelChange)="fRuta.set($event)" optionLabel="label" optionValue="value"
                    [filter]="true" filterBy="label" appendTo="body" [disabled]="!puedeEscribir"
                    placeholder="Ninguna"></p-select>

          <label class="pd-lbl" for="pd-zona">Zona</label>
          <p-select inputId="pd-zona" [options]="zonaOpts()" [ngModel]="fZona()"
                    (ngModelChange)="fZona.set($event)" optionLabel="label" optionValue="value"
                    [filter]="true" filterBy="label" appendTo="body" [disabled]="!puedeEscribir"
                    placeholder="Ninguna"></p-select>

          <!-- [ZN.6] Lo guardado no es una zona: se dice, con el motivo que trae la propia fila. -->
          @if (zonaGuardadaNoEsZona(); as mala) {
            <p class="pd-falta" role="status">
              <strong>{{ mala.nombre }}</strong> no es una zona.
              @if (mala.motivo) { {{ mala.motivo }} }
              Mientras siga ahí, todo lo que se filtre por su zona le va a salir mal.
            </p>
          }

          <!-- [ZN.6] Un catálogo que no cargó se declara: un selector vacío se lee como
               "no hay de dónde elegir", que es otra cosa. -->
          @if (catalogosCaidos().length) {
            <p class="pd-falta" role="alert">
              No se pudieron cargar: {{ catalogosCaidos().join(', ') }}. Lo que ves en esos
              selectores está incompleto — no es que no haya opciones.
            </p>
          }
        </section>

        @if (!persona) {
          <p class="pd-vacio">
            Las reglas de alcance por dimensión se ven cuando la persona existe. Lo de arriba sí se
            guarda con el alta.
          </p>
        } @else {
          <section class="pd-blk">
            <h3>Qué filas ve</h3>
            <app-persona-datos [userId]="persona.id" [puedeEscribir]="puedeEscribir"
                               (guardado)="aviso.emit($event)"></app-persona-datos>
          </section>
        }
      }

      <!-- ── [AU.41] ASISTENCIA: incidencias y firmas (sólo lectura; se captura en RH) ── -->
      @if (pestana() === 'asistencia') {
        @if (!persona) {
          <p class="pd-vacio">La asistencia se ve una vez que la persona existe.</p>
        } @else {
          <app-persona-asistencia [userId]="persona.id" [nombre]="persona.nombre"></app-persona-asistencia>
        }
      }

      <!-- ── [AU.45] EXPEDIENTE: sus documentos (datos personales, llave propia) ── -->
      @if (pestana() === 'expediente') {
        @if (!persona) {
          <p class="pd-vacio">El expediente se arma una vez que la persona existe.</p>
        } @else {
          <app-persona-expediente [userId]="persona.id"></app-persona-expediente>
        }
      }

      <!-- ── 4. DE QUÉ RESPONDE ────────────────────────────────────────── -->
      @if (pestana() === 'responde') {
        @if (!persona) {
          <p class="pd-vacio">Las responsabilidades se asignan una vez que la persona existe.</p>
        } @else if (responsabilidades(); as rs) {
          <section class="pd-blk">
            <h3>Heredadas del puesto</h3>
            @if (!rs.heredadas.length) {
              <p class="pd-vacio">Su puesto no responde de nada todavía.</p>
            } @else {
              <ul class="pd-lista">
                @for (h of rs.heredadas; track h.responsibility_key) {
                  <li>
                    <span>{{ h.label }}</span>
                    @if (h.es_principal) { <p-tag value="principal" severity="info" styleClass="pd-tag"></p-tag> }
                  </li>
                }
              </ul>
            }

            <h3>Propias de esta persona</h3>
            @if (!rs.propias.length) {
              <p class="pd-vacio">Sin excepciones.</p>
            } @else {
              <ul class="pd-lista">
                @for (p of rs.propias; track p.id) {
                  <li class="pd-propia">
                    <span>{{ p.label }}</span>
                    <p-tag [value]="p.accion" [severity]="p.accion === 'suma' ? 'success' : 'warn'"
                           styleClass="pd-tag"></p-tag>
                    @if (!p.vigente) { <p-tag value="vencida" severity="secondary" styleClass="pd-tag"></p-tag> }
                    <span class="pd-nota">{{ p.nota }}</span>
                    @if (puedeEscribir) {
                      <button pButton type="button" class="icon-btn-ghost-bad"
                              (click)="quitarResponsabilidad(p.id, p.label)"
                              [attr.aria-label]="'Quitar ' + p.label">
                        <span class="pi pi-times" aria-hidden="true"></span>
                      </button>
                    }
                  </li>
                }
              </ul>
            }

            @if (puedeEscribir) {
              <div class="pd-asignar">
                <p-select [options]="respOpts()" [(ngModel)]="nuevaResp" optionLabel="label" optionValue="value"
                          appendTo="body" placeholder="Agregar una responsabilidad"></p-select>
                <textarea pTextarea [(ngModel)]="nuevaNota" rows="2" maxlength="500"
                          placeholder="Por qué se le asigna a ella y no a su puesto (obligatorio)"></textarea>
                <button pButton type="button" class="p-button-sm" severity="contrast"
                        [disabled]="!nuevaResp || !nuevaNota.trim()" (click)="agregarResponsabilidad()">
                  <span class="p-button-label">Asignar</span>
                </button>
                <p class="pd-hint">
                  Sin motivo no se guarda. Es lo que evita que esta tabla termine como
                  <code>user_roles</code>, donde 133 de 139 filas son un espejo que nadie sabe si es
                  una decisión o un descuido.
                </p>
              </div>
            }
          </section>
        } @else {
          <p class="pd-vacio">Leyendo responsabilidades…</p>
        }
      }

      <!-- ── 5. QUÉ PASÓ ───────────────────────────────────────────────── -->
      @if (pestana() === 'historia') {
        @if (!persona) {
          <p class="pd-vacio">Todavía no hay historia que contar.</p>
        } @else {
          <section class="pd-blk">
            <h3>Puestos que ocupó</h3>
            @if (!historia()?.tramos?.length) {
              <p class="pd-vacio">Sin tramos registrados.</p>
            } @else {
              <ul class="pd-lista">
                @for (t of historia()!.tramos; track t.desde) {
                  <li>
                    <span class="comm-code">{{ t.position_code ?? '—' }}</span>
                    <span class="pd-sub">
                      desde {{ t.desde | date: 'dd/MM/yy' }}
                      @if (t.hasta) { · hasta {{ t.hasta | date: 'dd/MM/yy' }} } @else { · vigente }
                    </span>
                    <p-tag [value]="origenLabel(t.desde_origen)"
                           [severity]="t.desde_origen === 'cambio' ? 'success' : 'secondary'"
                           styleClass="pd-tag"></p-tag>
                  </li>
                }
              </ul>
              <p class="pd-hint">
                <strong>Estimado</strong> y <strong>registro del sistema</strong> no son un cambio
                observado: son la fecha de alta de la cuenta. Se distinguen para no dar por medido
                lo que está estimado.
              </p>
            }

            <h3>Movimientos</h3>
            @if (!eventos().length) {
              <p class="pd-vacio">Sin eventos.</p>
            } @else {
              <ul class="pd-lista">
                @for (e of eventos(); track e.id) {
                  <li>
                    <span class="comm-code">{{ e.event }}</span>
                    @if (e.event === 'username_renombrado' && e.detalle) {
                      <span class="pd-sub mono">{{ e.detalle['antes'] }} → {{ e.detalle['despues'] }}</span>
                    }
                    <span class="pd-sub">{{ e.created_at | date: 'dd/MM/yy HH:mm' }}</span>
                    @if (e.actor_username) { <span class="pd-sub">· {{ e.actor_username }}</span> }
                  </li>
                }
              </ul>
            }
          </section>
        }
      }

      <footer class="pd-acc">
        <!-- [AU.33] La razon ANTES del boton: un boton apagado sin explicacion se lee como
             que la pantalla esta rota. Sale del mismo computo que lo apaga. -->
        @if (puedeEscribir && pestana() === 'persona' && faltaParaGuardar(); as falta) {
          <span class="pd-falta" role="status">{{ falta }}</span>
        }
        <button pButton type="button" class="p-button-sm p-button-text" (click)="cancelado.emit()">
          <span class="p-button-label">Cerrar</span>
        </button>
        @if (puedeEscribir && pestana() === 'persona') {
          <button pButton type="button" class="p-button-sm" severity="contrast"
                  [disabled]="guardando() || !puedeGuardar()" (click)="guardar()">
            <span class="p-button-label">{{ persona ? 'Guardar cambios' : 'Dar de alta' }}</span>
          </button>
        }
      </footer>
    </div>
  `,
  styleUrls: ['./persona-detalle.component.css'],
})
export class PersonaDetalleComponent implements OnChanges {
  private api = inject(AdminService);
  /** Lo provee la página: el diálogo vive en su plantilla, no en el drawer. */
  private confirm = inject(ConfirmationService);
  private destroyRef = inject(DestroyRef);
  /** `[ID.38]` Para gatear «Cerrar sesiones» con la MISMA clave que exige el backend. */
  private perms = inject(PermissionsService);

  @Input() persona: PersonaFila | null = null;
  /**
   * Señal y no campo: las pestañas (`computed`) dependen de ella. `[AU.47]` La pestaña «Acceso» y el bloque «Cuenta»
   * sólo se ofrecen a quien administra cuentas (USUARIOS_GESTIONAR): la encargada de sucursal ve a su gente con
   * USUARIOS_VER, pero el perfil, el usuario y las sesiones de otra persona no son de su incumbencia.
   */
  private readonly escribe = signal(false);
  @Input() set puedeEscribir(v: boolean) { this.escribe.set(!!v); }
  get puedeEscribir(): boolean { return this.escribe(); }
  /** Se guardó la ficha: la lista recarga y el cajón cierra. */
  @Output() guardado = new EventEmitter<string>();
  /** Se guardó algo de adentro (acceso, alcance): avisa y el cajón SIGUE abierto. */
  @Output() aviso = new EventEmitter<string>();
  @Output() cancelado = new EventEmitter<void>();
  /**
   * `[AU.34]` Se cambió el usuario: la lista y el encabezado del cajón muestran el nuevo y la
   * ficha SIGUE abierta, con lo que se hubiera editado sin guardar (ver `ngOnChanges`).
   */
  @Output() renombrado = new EventEmitter<RenombreDeUsuario>();

  /** `[AU.34]` Cambiar el usuario. Ver `renombrar()`. */
  private auth = inject(AuthService);
  readonly renombrando = signal(false);
  readonly fNuevoUsuario = signal('');
  readonly fMotivoRenombre = signal('');
  readonly enviandoRenombre = signal(false);
  readonly errorRenombre = signal<string | null>(null);
  /**
   * El rechazo del servidor, con DÓNDE aparece el usuario y lo que no se pudo revisar (NO MEDIDO se
   * dice, no se esconde). `nuevo` = el problema es el nombre nuevo (ya es llave de otra persona).
   */
  readonly renombreRechazo = signal<{ nuevo: boolean; encontrados: UsoDelUsuario[]; sinRevisar: UsoDelUsuario[] } | null>(null);
  /**
   * Las mismas reglas que `RenameUserDto` en el servidor, para que el botón no ofrezca lo que
   * el servidor va a rechazar. Se normaliza ANTES de validar (minúsculas, sin espacios en los
   * bordes), igual que hace el servidor al guardar.
   */
  readonly faltaParaRenombrar = computed<string | null>(() => {
    const nuevo = this.fNuevoUsuario().trim().toLowerCase();
    const motivo = this.fMotivoRenombre().trim();
    if (!nuevo) return 'Escribe el usuario nuevo.';
    if (!/^[a-z0-9._-]{3,64}$/.test(nuevo)) return 'El usuario lleva de 3 a 64 letras, números, «.», «_» o «-», sin espacios.';
    if (nuevo === (this.persona?.username ?? '').toLowerCase()) return 'Es el mismo usuario.';
    if (motivo.length < 5) return 'Escribe el motivo (queda en la bitácora de la cuenta).';
    return null;
  });

  readonly pestana = signal<Pestana>('persona');
  readonly propuesta = signal<PropuestaDePuesto | null>(null);
  readonly ajustar = signal(false);
  readonly guardando = signal(false);
  readonly errorGuardado = signal<string | null>(null);

  readonly responsabilidades = signal<ResponsabilidadesDePersona | null>(null);
  readonly historia = signal<HistoriaDePuesto | null>(null);
  readonly eventos = signal<EventoDePersona[]>([]);

  private readonly puestos = signal<OpcionCatalogo[]>([]);
  private readonly roles = signal<string[]>([]);
  private readonly catalogoResp = signal<Array<{ key: string; label: string }>>([]);
  private readonly departamentos = signal<OpcionCatalogo[]>([]);
  private readonly jefes = signal<
    Array<{ id: string; username: string; nombre: string | null; position_code: string | null; position_name: string | null; puestos_a_cargo: number }>
  >([]);
  private readonly branches = signal<Array<{ code: string; name: string }>>([]);
  private readonly routes = signal<RutaCatalogo[]>([]);
  private readonly zones = signal<Array<{ id: string; value: string; kind?: string | null; kind_motivo?: string | null }>>([]);
  /**
   * `[ZN.6]` Qué catálogos no se pudieron cargar. Los cinco `subscribe` de abajo se tragaban el
   * error en un `set([])`, y un selector vacío es indistinguible de «no hay nada que elegir».
   */
  readonly catalogosCaidos = signal<string[]>([]);

  nuevaResp: string | null = null;
  nuevaNota = '';

  /*
   * Signals y no un objeto plano: `hayDesvio()` y `puedeGuardar()` los leen
   * desde un `computed`, y un `computed` sólo recalcula cuando cambia un signal
   * que leyó. Con props planas dependían sólo de `propuesta`, así que
   * `hayDesvio()` quedaba congelado en `false` al cambiar el perfil: el textarea
   * del motivo NO aparecía nunca y el backend sí lo exige — 400 sin campo donde
   * escribirlo.
   */
  readonly fNombre = signal('');
  readonly fUsername = signal('');
  readonly fPassword = signal('');
  readonly fPuesto = signal<string | null>(null);
  readonly fDepto = signal<string | null>(null);
  readonly fJefe = signal<string | null>(null);
  readonly fRol = signal<string | null>(null);
  readonly fMotivo = signal('');
  readonly fSucursal = signal<string | null>(null);
  readonly fRuta = signal<string | null>(null);
  readonly fZona = signal<string | null>(null);
  readonly fTtl = signal<number | null>(null);
  readonly verPass = signal(false);

  /** Copia mutable: `p-select` no acepta un `ReadonlyArray` en `[options]`. */
  readonly sesionOpts = [...SESSION_PRESETS];

  /**
   * `[AU.41]` «Asistencia» sólo para quien puede ver incidencias: las MISMAS cinco llaves que exige
   * `GET hr/attendance/incidents/person` (VER_INCIDENCIAS en attendance.controller.ts). Sin ellas la
   * pestaña no se ofrece: un 403 dentro de la ficha se leería como «la pantalla está rota».
   */
  readonly puedeVerAsistencia = this.perms.hasAny$(
    Permission.HR_ATTENDANCE_VER, Permission.HR_INCIDENTS_CAPTURAR, Permission.HR_INCIDENTS_CALIFICAR,
    Permission.HR_INCIDENTS_AUDITAR, Permission.HR_PERIOD_CLOSE,
  );

  /**
   * `[AU.45]` «Expediente» (datos personales): sólo con su llave PROPIA, la misma que exige `GET hr/people/:id/expediente`.
   * Ver o gestionar Personas NO la da.
   */
  readonly puedeVerExpediente = this.perms.hasAny$(Permission.HR_EXPEDIENTE_VER, Permission.HR_EXPEDIENTE_GESTIONAR);

  readonly pestanas = computed<SegOption[]>(() => {
    const ver = this.puedeVerAsistencia();
    const expediente = this.puedeVerExpediente();
    return [
      { label: 'Persona', value: 'persona' },
      ...(this.escribe() ? [{ label: 'Acceso', value: 'acceso' }] : []),
      { label: 'Datos', value: 'datos' },
      ...(ver ? [{ label: 'Asistencia', value: 'asistencia' }] : []),
      ...(expediente ? [{ label: 'Expediente', value: 'expediente' }] : []),
      { label: 'Responde de', value: 'responde' },
      { label: 'Historia', value: 'historia' },
    ];
  });

  readonly puestoOpts = computed(() =>
    this.puestos().map((p) => ({ label: p.name, value: p.code })),
  );

  readonly rolOpts = computed(() => this.roles().map((r) => ({ label: r, value: r })));

  readonly deptoOpts = computed(() =>
    this.departamentos().map((d) => ({ label: d.name, value: d.code })),
  );

  /**
   * Los candidatos salen del ORGANIGRAMA, no del nombre del rol. Arriba, los que
   * ocupan el puesto al que reporta su puesto —que es lo que la cadena dice—; y
   * después el resto de los jefes, para la excepción.
   */
  readonly jefeOpts = computed(() => {
    const yo = this.persona?.id;
    const sugeridos = new Set((this.propuesta()?.reports_to?.ocupantes ?? []).map((o) => o.id));
    const todos = this.jefes().filter((j) => j.id !== yo);
    const fila = (j: { id: string; nombre: string | null; username: string; position_name: string | null }) => ({
      label: `${j.nombre || j.username}${j.position_name ? ` · ${j.position_name}` : ''}`,
      value: j.id as string | null,
    });
    const arriba = todos.filter((j) => sugeridos.has(j.id)).map(fila);
    const resto = todos.filter((j) => !sugeridos.has(j.id)).map(fila);
    return [
      { label: 'Lo hereda del puesto', value: null as string | null },
      ...arriba,
      ...resto,
    ];
  });

  /** De quién depende hoy si nadie le puso jefe a mano. */
  readonly jefeHeredado = computed(() => {
    const r = this.propuesta()?.reports_to;
    if (!r) return null;
    const quienes = (r.ocupantes ?? []).map((o) => o.nombre || o.username);
    return { puesto: r.name, quienes };
  });

  readonly sucursalOpts = computed(() => [
    { label: 'Ninguna', value: null as string | null },
    ...this.branches().map((b) => ({ label: b.name, value: b.code as string | null })),
  ]);

  readonly rutaOpts = computed(() => [
    { label: 'Ninguna', value: null as string | null },
    // [VK.8] Si la ruta está ligada a Kepler se nombra como la conoce el ERP: "RVMAB01 · GLORIA CALDERON (Kepler 08:20005)".
    ...this.routes().map((r) => ({
      label: r.erp_vendor_code
        ? `${r.name} · ${r.erp_vendor_name ?? 'vendedor Kepler'} (Kepler ${r.erp_source_branch}:${r.erp_vendor_code})`
        : r.name,
      value: r.id as string | null,
    })),
  ]);

  /**
   * `[ZN.6]` — Sólo las filas de `trade.zones` que **son** una zona.
   *
   * ⛔ Ofrecía las 11 filas de la tabla, y sólo 3 son zonas: las otras 8 son 4 sucursales, 2
   * canales, OFICINAS y una sin clasificar. Por eso «MORELIA ABASTOS» —que es la sucursal 08—
   * era elegible como zona, y por eso hay 34 personas cuyo filtro de zona no filtra por ninguna.
   *
   * ⚠️ Pero recortar a secas dejaría el selector **en blanco** para las 54 personas que ya tienen
   * guardada una de las otras 8, y un blanco se lee como «no tiene zona» — que es falso y además
   * esconde justo lo que hay que arreglar. Así que la fila guardada se conserva en la lista,
   * **marcada**, hasta que alguien la cambie. Declarar, no disfrazar.
   */
  readonly zonaOpts = computed(() => opcionesDeZona(this.zones(), this.fZona()));

  /**
   * `[ZN.6]` El motivo que la propia fila trae escrito (`trade.zones.kind_motivo`), para poder
   * decir POR QUÉ lo que tiene guardado no es una zona en vez de sólo marcarlo.
   */
  readonly zonaGuardadaNoEsZona = computed(() =>
    zonaGuardadaQueNoEsZona(this.zones(), this.fZona()),
  );

  readonly respOpts = computed(() =>
    this.catalogoResp().map((r) => ({ label: r.label, value: r.key })),
  );

  /**
   * Hay desvío cuando el perfil elegido no es el que el puesto propone. Se
   * evalúa sobre el CAMBIO: en una edición donde nadie tocó ni el rol ni el
   * puesto no se exige motivo por algo que ya estaba así.
   */
  readonly hayDesvio = computed(() => {
    const p = this.propuesta();
    const rol = this.fRol();
    const puesto = this.fPuesto();
    if (!p || !rol) return false;
    const cambia = !this.persona
      ? true
      : rol !== this.persona.role_name || puesto !== this.persona.position_code;
    // `[AU.15]` Un puesto que no propone nada tampoco da contra qué contrastar:
    // el perfil se elige a dedo y el motivo es lo único que deja rastro. El
    // backend lo exige igual.
    if (p.sin_perfil) return cambia;
    if (rol === p.role_name) return false;
    return cambia;
  });

  /**
   * `[CH.1.10]` La duración de sesión cambió en esta edición. En un alta siempre
   * se declara; en una edición sólo si de verdad se movió.
   */
  readonly cambiaSesion = computed(() => {
    const ttl = this.fTtl();
    if (!this.persona) return true;
    return ttl !== (this.persona.token_ttl_days ?? null);
  });

  /** El desvío existe porque el puesto no propone nada, no porque difiera. */
  readonly sinPropuesta = computed(() => !!this.propuesta()?.sin_perfil);

  /**
   * `[AU.31]` Una cuenta que NO es de una persona: dispositivo, cliente del
   * portal o servicio. Lo dice `kind`, y un alta desde esta ficha siempre crea
   * una persona.
   */
  readonly esPersona = computed(() => !this.persona || this.persona.kind === 'interno');

  /**
   * `[AU.28]` Si la cuenta es de dispositivo, un reset NO le fuerza el cambio:
   * la primera persona que pasa por la pantalla la cambiaría y el dispositivo
   * queda afuera — `[CH.1.10]` dice que ya pasó.
   *
   * ⛔ `[AU.31]` Esto miraba `fTtl() != null`, y estaba mal: se midió en prod y
   * **las 18 cuentas `kind='dispositivo'` tienen `token_ttl_days = NULL`**, las
   * 8 etiqueteras incluidas. El TTL no es lo que hace a un dispositivo — es
   * `kind`. Con la versión vieja, resetearle la contraseña a una etiquetera le
   * ponía `must_change_password` y dejaba las 8 pantallas afuera.
   *
   * Se conserva el TTL como segundo criterio: una cuenta interna con sesión
   * larga también es una credencial desatendida.
   */
  readonly esDispositivo = computed(
    () => this.persona?.kind === 'dispositivo' || this.fTtl() != null,
  );

  /**
   * `[ID.38]` — Cerrar sesiones pide `USUARIOS_PASSWORDS`, la llave de resetear
   * contraseñas, **no** `USUARIOS_GESTIONAR` (que es editar la ficha). Se gatea
   * con la misma clave que el backend exige: si el botón se mostrara con otra,
   * el clic terminaría en un 403 y la pantalla estaría ofreciendo algo que no
   * puede hacer.
   */
  readonly puedeCerrarSesiones = computed(() => this.perms.has(Permission.USUARIOS_PASSWORDS));
  readonly cerrandoSesiones = signal(false);

  /**
   * `[AU.33]` ⛔ **Qué falta para poder guardar, dicho con palabras.**
   *
   * El botón se apagaba y la pantalla no decía por qué. Reportado tal cual: *«sigue sin
   * dejar»* — con el puesto puesto, el perfil elegido y el motivo vacío, o sea que todo se
   * veía lleno menos el campo que faltaba, y el único indicio era un asterisco.
   *
   * Es el MISMO defecto que el comentario de `[AU.31]` doce líneas más abajo dice haber
   * arreglado («el botón quedaba gris sin decir por qué») — se corrigió la condición de
   * entonces y no la clase de problema. Acá se cierra: la razón sale de la misma lista de
   * condiciones que apaga el botón, así que no pueden discrepar.
   *
   * `null` = no falta nada.
   */
  readonly faltaParaGuardar = computed<string | null>(() => {
    const usuario = this.fUsername().trim();
    const puesto = this.fPuesto();
    const depto = this.fDepto();
    const rol = this.fRol();
    const pass = this.fPassword();
    const motivo = this.fMotivo().trim();
    const desvio = this.hayDesvio();
    const persona = this.esPersona();

    if (!usuario) return 'Falta el usuario.';
    if (!rol) return 'Falta elegir el perfil de acceso.';
    /*
     * ⛔ `[AU.31]` El puesto se exige SÓLO a una persona.
     *
     * Antes era `if (!usuario || !puesto || !rol)`, y dejaba **16 cuentas sin poder
     * guardarse**: 12 dispositivos, 3 clientes del portal y 1 de servicio —medido en prod—.
     * Una etiquetera no ocupa un puesto del organigrama, y el backend nunca lo pidió: ni
     * `CreateUserDto` ni `UpdateUserDto` declaran `position_code` como obligatorio. El
     * requisito lo inventó esta pantalla, y el botón quedaba gris sin decir por qué.
     */
    if (persona && !puesto) return 'Falta el puesto.';
    // `department_code` y `password` los exige el DTO del alta: sin ellos el POST vuelve 400
    // antes de tocar el servicio.
    if (!depto) return 'Falta el departamento.';
    if (!this.persona && pass.trim().length < 6) {
      return 'La contraseña necesita al menos 6 caracteres.';
    }
    if (desvio && !motivo) {
      return this.sinPropuesta()
        ? `Falta el motivo: este puesto no propone perfil, así que hay que decir por qué ${rol}.`
        : `Falta el motivo de apartarse del perfil que propone el puesto.`;
    }
    return null;
  });

  /**
   * `[AU.33]` Una sola lista de condiciones: el botón se apaga **porque** falta algo, y ese algo
   * es lo que la pantalla dice. Antes esto tenía su propia copia de las condiciones, y dos
   * compuertas para lo mismo terminan discrepando — es el riesgo que `persona-acceso` ya nombra
   * en su propio comentario. Acá no pueden: es la misma.
   */
  readonly puedeGuardar = computed(() => this.faltaParaGuardar() === null);

  ngOnChanges(cambios?: SimpleChanges): void {
    // `[AU.34]` La MISMA persona que vuelve SÓLO con otro usuario (la lista la actualiza tras
    // renombrar) no reinicia la ficha: borraría lo que se haya editado sin guardar. Cualquier otra
    // diferencia —o la misma persona recargada— reinicia como siempre.
    const c = cambios?.['persona'];
    if (c && !c.firstChange && soloCambioElUsuario(c.previousValue, c.currentValue)) {
      this.fUsername.set(this.persona?.username ?? '');
      return;
    }
    this.renombrando.set(false);
    this.pestana.set('persona');
    this.errorGuardado.set(null);
    this.ajustar.set(false);
    this.propuesta.set(null);
    this.responsabilidades.set(null);
    this.historia.set(null);
    this.eventos.set([]);

    this.fNombre.set(this.persona?.nombre ?? '');
    this.fUsername.set(this.persona?.username ?? '');
    this.fPassword.set('');
    this.verPass.set(false);
    this.fPuesto.set(this.persona?.position_code ?? null);
    this.fDepto.set(this.persona?.department_code ?? null);
    this.fJefe.set(this.persona?.supervisor_id ?? null);
    this.fRol.set(this.persona?.role_name ?? null);
    this.fMotivo.set('');
    this.fSucursal.set(this.persona?.warehouse_code ?? null);
    this.fRuta.set(this.persona?.route_id ?? null);
    this.fZona.set(this.persona?.zona_id ?? null);
    this.fTtl.set(this.persona?.token_ttl_days ?? null);

    if (!this.puestos().length) {
      this.api.puestosSimples().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (p) => this.puestos.set(p),
        error: () => this.puestos.set([]),
      });
    }
    if (!this.catalogoResp().length) {
      this.api.responsabilidades().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => this.catalogoResp.set(r.map((x) => ({ key: x.key, label: x.label }))),
        error: () => this.catalogoResp.set([]),
      });
    }
    if (!this.roles().length) {
      this.api.roles().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => this.roles.set(r.map((x) => x.role_name)),
        error: () => this.roles.set([]),
      });
    }
    if (!this.departamentos().length) {
      this.api.departamentos().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (d) => this.departamentos.set(d),
        error: () => this.departamentos.set([]),
      });
    }
    if (!this.jefes().length) {
      this.api.jefes().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (j) => this.jefes.set(j),
        error: () => this.jefes.set([]),
      });
    }
    if (!this.branches().length) {
      this.api.sucursales().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (b) => this.branches.set(b),
        error: () => this.catalogoCayo('sucursales'),
      });
    }
    if (!this.routes().length) {
      this.api.rutas().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => this.routes.set(r),
        error: () => this.catalogoCayo('rutas'),
      });
    }
    if (!this.zones().length) {
      this.api.zonas().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (z) => this.zones.set(z),
        error: () => this.catalogoCayo('zonas'),
      });
    }

    if (this.fPuesto()) this.cargarPropuesta();
    if (this.persona) this.cargarLoDeLaPersona(this.persona.id);
  }

  /** `[ZN.6]` Deja asentado que un catálogo no cargó, sin repetirlo. */
  private catalogoCayo(cual: string): void {
    if (!this.catalogosCaidos().includes(cual)) {
      this.catalogosCaidos.set([...this.catalogosCaidos(), cual]);
    }
  }

  private cargarLoDeLaPersona(id: string): void {
    // Acceso y alcance los pide cada sub-componente cuando su pestaña se abre:
    // traerlos acá cargaba cinco llamadas por ficha para mirar una sola.
    this.api.responsabilidadesDePersona(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.responsabilidades.set(r),
      error: () => this.responsabilidades.set(null),
    });
    this.api.historiaDePuesto(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (h) => this.historia.set(h),
      error: () => this.historia.set(null),
    });
    this.api.eventosDe(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (e) => this.eventos.set(e),
      error: () => this.eventos.set([]),
    });
  }

  /** Lo que el puesto propone: rol, complementos, jefe y responsabilidades. */
  cargarPropuesta(): void {
    const code = this.fPuesto();
    if (!code) {
      this.propuesta.set(null);
      return;
    }
    this.api.propuesta(code).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        this.propuesta.set(p);
        // En el alta se precarga; en una edición no se pisa lo que ya tiene.
        if (!this.persona && !this.fRol() && p.role_name) this.fRol.set(p.role_name);
      },
      error: () => this.propuesta.set(null),
    });
  }

  aceptarPropuesta(): void {
    const p = this.propuesta();
    if (!p?.role_name) return;
    this.fRol.set(p.role_name);
    this.fMotivo.set('');
    this.ajustar.set(false);
  }

  irA(p: Pestana): void {
    this.pestana.set(p);
  }

  generarPass(): void {
    this.fPassword.set(generateDevicePassword());
    this.verPass.set(true);
  }

  guardar(): void {
    if (!this.puedeGuardar() || this.guardando()) return;
    this.guardando.set(true);
    this.errorGuardado.set(null);

    const body: Record<string, unknown> = {
      nombre: this.fNombre().trim() || null,
      position_code: this.fPuesto(),
      department_code: this.fDepto(),
      role_name: this.fRol(),
      supervisor_id: this.fJefe(),
      warehouse_code: this.fSucursal(),
      route_id: this.fRuta(),
      zone_id: this.fZona(),
    };
    if (this.hayDesvio()) body['motivo_desvio'] = this.fMotivo().trim();

    /*
     * `[CH.1.10]` La duración de sesión viaja SÓLO si cambió, y nunca sin el
     * cambio de contraseña forzado que le corresponde.
     *
     * Mandarla siempre rebotaba con 400 al editar a **96 de las 100 personas**:
     * el backend lee un `token_ttl_days: null` como «quitá la sesión larga», y
     * como esas 96 tienen `must_change_password = false`, quedaría una
     * contraseña que nadie eligió y que nadie está obligado a cambiar. La regla
     * se evalúa sobre el CAMBIO, igual que el motivo de desvío.
     *
     * Y los dos campos van juntos porque son dos mitades de una decisión: sesión
     * normal ⇒ la contraseña la eligió el admin y el dueño tiene que cambiarla;
     * sesión larga ⇒ es un kiosco compartido y exigirle el cambio lo deja
     * inservible.
     */
    const ttl = this.fTtl();
    if (this.cambiaSesion()) {
      body['token_ttl_days'] = ttl;
      body['must_change_password'] = ttl == null;
    }

    /*
     * `[AU.28]` La contraseña viaja SÓLO si se escribió una.
     *
     * Antes el campo ni siquiera se pintaba en edición (`@if (!persona)`) y el
     * valor sólo se mandaba en `crearPersona`. Como la pantalla vieja ya no
     * tiene ruta, **no había forma de resetearle la contraseña a nadie en toda
     * la suite** — y `USUARIOS_PASSWORDS` seguía declarado en el árbol.
     *
     * Vacío ⇒ no se manda: un `password: ''` sería el pedido de poner una
     * contraseña vacía, no el de dejarla como está.
     */
    const pass = this.fPassword();
    if (this.persona && pass) body['password'] = pass;

    const obs = this.persona
      ? this.api.editarPersona(this.persona.id, body)
      : this.api.crearPersona({
          ...body,
          username: this.fUsername().trim(),
          password: pass,
        });

    obs.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.guardando.set(false);
        this.guardado.emit(this.persona ? 'Ficha actualizada.' : 'Persona dada de alta.');
      },
      // ⛔ El editor NO se cierra: lo tecleado sigue ahí y el error se lee al lado
      // del campo que lo causó.
      error: (e) => {
        this.guardando.set(false);
        this.errorGuardado.set(this.mensajeDe(e));
      },
    });
  }

  /**
   * `[ID.38]` — Cierra todas las sesiones vivas de la cuenta.
   *
   * Pide confirmación porque **echa a alguien que puede estar trabajando ahora
   * mismo**, y el diálogo dice qué pasa después (vuelve a entrar con la misma
   * contraseña) para que no se confunda con desactivar la cuenta, que es la
   * acción de al lado y no tiene vuelta tan simple.
   *
   * Avisa por `aviso` y NO cierra el cajón: es una acción sobre la cuenta, no
   * una edición de la ficha que haya que guardar.
   */
  cerrarSesiones(): void {
    const persona = this.persona;
    if (!persona) return;
    const quien = persona.nombre || persona.username;
    this.confirm.confirm({
      header: 'Cerrar las sesiones abiertas',
      message:
        `Los accesos que ${quien} tenga abiertos dejan de valer en el acto — si está usando la ` +
        `app, se le va a pedir que entre de nuevo. La cuenta NO se desactiva: entra con la misma ` +
        `contraseña de siempre.`,
      icon: 'pi pi-sign-out',
      acceptLabel: 'Sí, cerrar sesiones',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-danger p-button-sm',
      rejectButtonStyleClass: 'p-button-text p-button-sm',
      accept: () => {
        this.cerrandoSesiones.set(true);
        this.api
          .cerrarSesiones(persona.id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: () => {
              this.cerrandoSesiones.set(false);
              this.aviso.emit(`Se cerraron las sesiones de ${quien}.`);
              // La bitácora ya tiene el asiento: se recarga para que se vea sin
              // volver a abrir la ficha.
              this.api
                .eventosDe(persona.id)
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe({ next: (e) => this.eventos.set(e), error: () => void 0 });
            },
            error: (e) => {
              this.cerrandoSesiones.set(false);
              this.errorGuardado.set(this.mensajeDe(e));
            },
          });
      },
    });
  }

  /** `[AU.34]` Nadie se cambia su propio usuario: el servidor lo rechaza y la pantalla no lo ofrece. */
  esMiCuenta(p: PersonaFila): boolean {
    return !!p && p.id === this.auth.user()?.sub;
  }

  abrirRenombre(): void {
    this.fNuevoUsuario.set(this.persona?.username ?? '');
    this.fMotivoRenombre.set('');
    this.errorRenombre.set(null);
    this.renombreRechazo.set(null);
    this.renombrando.set(true);
  }

  /**
   * Esc cierra SÓLO este bloque. Sin `stopPropagation` el Esc sube al `document` y el side-peek
   * (que escucha `document:keydown.escape`) cierra la ficha entera, con lo editado sin guardar.
   */
  cerrarRenombre(ev?: Event): void {
    ev?.stopPropagation();
    if (this.enviandoRenombre()) return;
    this.renombrando.set(false);
  }

  /**
   * `[AU.34]` Cambia el usuario. El servidor decide si se puede (nada lo usa como llave) y,
   * si no, devuelve DÓNDE aparece: eso es lo que se muestra, porque es lo que hace falta
   * para decidir. El botón se apaga en el primer clic, antes de la respuesta.
   */
  renombrar(): void {
    const persona = this.persona;
    if (!persona || this.enviandoRenombre() || this.faltaParaRenombrar()) return;
    this.enviandoRenombre.set(true);
    this.errorRenombre.set(null);
    this.renombreRechazo.set(null);
    this.api
      .renombrarPersona(persona.id, this.fNuevoUsuario().trim().toLowerCase(), this.fMotivoRenombre().trim())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.enviandoRenombre.set(false);
          this.renombrando.set(false);
          this.fUsername.set(r.username);
          this.aviso.emit(`Ahora entra como ${r.username}. Se cerraron sus sesiones; su contraseña no cambió.`);
          this.renombrado.emit(r);
          this.api
            .eventosDe(persona.id)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({ next: (e) => this.eventos.set(e), error: () => void 0 });
        },
        error: (e) => {
          this.enviandoRenombre.set(false);
          const cuerpo = (e as {
            error?: { code?: string; encontrados?: UsoDelUsuario[]; sin_revisar?: UsoDelUsuario[] };
          })?.error;
          const encontrados = cuerpo?.encontrados ?? [];
          const sinRevisar = cuerpo?.sin_revisar ?? [];
          if ((cuerpo?.code === 'usuario_con_historia' || cuerpo?.code === 'usuario_nuevo_ocupado') && (encontrados.length || sinRevisar.length)) {
            this.renombreRechazo.set({ nuevo: cuerpo.code === 'usuario_nuevo_ocupado', encontrados, sinRevisar });
          } else {
            // Incluye `renombre_revertido`: su mensaje explica que se deshizo y que sus sesiones sí se cerraron.
            this.errorRenombre.set(this.mensajeDe(e));
          }
        },
      });
  }

  agregarResponsabilidad(): void {
    if (!this.persona || !this.nuevaResp || !this.nuevaNota.trim()) return;
    this.api
      .asignarAPersona(this.persona.id, {
        responsibility_key: this.nuevaResp,
        accion: 'suma',
        nota: this.nuevaNota.trim(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.responsabilidades.set(r);
          this.nuevaResp = null;
          this.nuevaNota = '';
        },
        error: (e) => this.errorGuardado.set(this.mensajeDe(e)),
      });
  }

  quitarResponsabilidad(rowId: string, label: string): void {
    const persona = this.persona;
    if (!persona) return;
    this.confirm.confirm({
      header: 'Quitar la excepción',
      message: `«${label}» deja de ser responsabilidad propia de ${persona.nombre || persona.username}. Lo que herede de su puesto no cambia.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Sí, quitar',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-danger p-button-sm',
      rejectButtonStyleClass: 'p-button-text p-button-sm',
      accept: () => {
        this.api
          .quitarDePersona(persona.id, rowId)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (r) => this.responsabilidades.set(r),
            error: (e) => this.errorGuardado.set(this.mensajeDe(e)),
          });
      },
    });
  }

  private mensajeDe(e: unknown): string {
    const err = e as { error?: { message?: string | string[] } };
    const m = err?.error?.message;
    if (Array.isArray(m)) return m.join(' · ');
    return m ?? 'No se pudo guardar. Nada cambió.';
  }

  nombresDe(ocupantes: Array<{ nombre: string | null; username: string }>): string {
    return ocupantes.map((o) => o.nombre || o.username).join(', ');
  }

  origenLabel(o: string): string {
    if (o === 'cambio') return 'cambio observado';
    if (o === 'registro_sistema') return 'alta de la cuenta';
    return 'estimado';
  }

  ejeExplica(eje: string | null): string {
    switch (eje) {
      case 'ruta': return 'se le pregunta su ruta';
      case 'sucursal': return 'se le pregunta su tienda';
      case 'zona': return 'se le pregunta la plaza que cubre';
      case 'red': return 'no se le pregunta lugar: es de oficina';
      case 'cartera': return 'su cartera de clientes';
      case 'cliente': return 'es una cuenta externa';
      default: return 'sin eje declarado';
    }
  }
}
