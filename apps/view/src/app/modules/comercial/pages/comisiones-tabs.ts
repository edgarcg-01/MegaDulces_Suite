import { PageTab } from '../../../shared/components/page-tabs/page-tabs.component';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[RD.C3.1]` Las pantallas de Comisiones RD, una por acto (D2, firmada por Edgar el 2026-12-19).
 *
 * `[RD.C3.19]` De seis pestañas a tres (Edgar, 2026-12-24): se junta la NAVEGACIÓN, no las pantallas. Cada
 * acto conserva su dirección, así que los enlaces y favoritos siguen sirviendo:
 *  · «Pagar la catorcena» incluye Solicitudes, que se abre desde la catorcena y regresa a ella;
 *  · «Bono del mes»;
 *  · «Reglas» reúne lo que se configura rara vez, con su propio selector (`COMISIONES_REGLAS`).
 *
 * ⚠️ Todas con `COMMERCIAL_COMMISSIONS_VER`, como antes: editar sigue pidiendo `GESTIONAR` dentro de
 * cada pantalla. Cambiar quién ve las reglas sería otra decisión, no parte del corte.
 */
const VER = Permission.COMMERCIAL_COMMISSIONS_VER;
const CATORCENA = '/comercial/comisiones';
const SOLICITUDES = '/comercial/comisiones/solicitudes';
const OBJETIVO = '/comercial/comisiones/objetivo';

/** Las tres reglas con las que se paga. Son enlaces: cada una se puede abrir aparte o guardar. */
export const COMISIONES_REGLAS: PageTab[] = [
  { label: 'Quién cobra', route: '/comercial/comisiones/quien-cobra', icon: 'pi pi-users', permission: VER },
  { label: 'Bonos', route: '/comercial/comisiones/bonos', icon: 'pi pi-gift', permission: VER },
  { label: 'Tabulador', route: '/comercial/comisiones/tabulador', icon: 'pi pi-percentage', permission: VER },
];

/**
 * Las tres pestañas, vistas desde la pantalla `aqui`.
 *
 * ⚠️ No usa `alsoActiveOn`: en la barra compartida la pestaña con alias no se pinta como activa, porque
 * `routerLinkActive` le quita la clase que puso el alias (visto en el montaje, 2026-12-24). Por eso la
 * dirección que se marca es siempre la que el router reconoce. Sin iconos: en un celular de 390 px
 * con ellos la tercera pestaña quedaba cortada.
 */
export function tabsDeComisiones(aqui: string): PageTab[] {
  const enReglas = COMISIONES_REGLAS.some((t) => t.route === aqui);
  return [
    // En Solicitudes se marca por prefijo; en las demás no, o quedarían dos prendidas.
    { label: 'Pagar la catorcena', route: CATORCENA, exact: aqui !== SOLICITUDES, permission: VER },
    { label: 'Bono del mes', route: OBJETIVO, permission: VER },
    { label: 'Reglas', route: enReglas ? aqui : COMISIONES_REGLAS[0].route, permission: VER },
  ];
}
