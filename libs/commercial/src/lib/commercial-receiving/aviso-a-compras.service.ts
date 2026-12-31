import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { isPlatformAdminRole, permisoEfectivoSql, TenantKnexService } from '@megadulces/platform-core';
import { FINANCE_NOTIFIER_PORT, warehouseName, type FinanceNotifierPort } from '@megadulces/contracts';
import type { PasadoACompras } from './reclamos-de-la-oc';

/**
 * Las llaves que sólo tiene el área de Compras (medido en prod el 2026-12-29: auxiliar, operaciones, compras y gerencia). La de
 * la bandeja, `COMPRAS_HALLAZGOS_VER`, también la tienen tiendas, tesorería, finanzas y marketing: con ella le llegaría a todos.
 */
const LLAVES_DE_COMPRAS = ['COMPRAS_COSTO_DECIDIR', 'COMPRAS_AVISO_ENTREGA', 'COMPRAS_OBLIGACIONES_GESTIONAR'] as const;

/** «faltan 2 productos y 1 llegó de más». */
export function queNoCuadro(p: Pick<PasadoACompras, 'faltan' | 'sobran'>): string {
  const falta = p.faltan ? (p.faltan === 1 ? 'falta 1 producto' : `faltan ${p.faltan} productos`) : '';
  const sobra = p.sobran ? (p.sobran === 1 ? '1 llegó de más' : `${p.sobran} llegaron de más`) : '';
  return [falta, sobra].filter(Boolean).join(' y ');
}

/**
 * `[PQ.112.19]` Le avisa a Compras, en la campana de la Suite, que una recepción no cuadró. Lo que no se pierde es la diferencia
 * misma, que ya quedó en su bandeja: el aviso sólo le llega a quien tiene la Suite abierta. A quien la abre después se lo dice
 * la campana, que cuenta lo que falta decidir (`GET claims/undecided`). Nunca tumba el cierre.
 */
@Injectable()
export class AvisoAComprasService {
  private readonly logger = new Logger(AvisoAComprasService.name);

  constructor(
    private readonly tk: TenantKnexService,
    @Optional() @Inject(FINANCE_NOTIFIER_PORT) private readonly notifier?: FinanceNotifierPort,
  ) {}

  /** A cuántas personas se les mandó. */
  avisar(tenantId: string, p: PasadoACompras): Promise<number> {
    const lugar = warehouseName(p.sucursal) || p.sucursal;
    return this.mandar(tenantId, {
      tipo: 'recepcion_no_cuadra', title: `${lugar}: la recepción no cuadra con el vale ${p.valeFolio}`,
      message: `${p.proveedor ? `${p.proveedor}: ` : ''}${queNoCuadro(p)}. Decide qué se hace.`,
      route: `/compras/reclamos?search=${encodeURIComponent(p.valeFolio)}&wh=${encodeURIComponent(p.sucursal)}`,
      data: { sucursal: p.sucursal, oc_folio: p.ocFolio, vale_folio: p.valeFolio },
    });
  }

  /** `[PQ.112.23]` Lo mismo, de una orden que no avanza o de un camión sin orden (DR46). Lo que espera ya quedó en su bandeja. */
  avisarCaso(tenantId: string, c: { sucursal: string; ocFolio: string | null; titulo: string; mensaje: string }): Promise<number> {
    const lugar = warehouseName(c.sucursal) || c.sucursal;
    return this.mandar(tenantId, {
      tipo: 'recepcion_detenida', title: `${lugar}: ${c.titulo}`, message: c.mensaje,
      route: `/compras/reclamos${c.ocFolio ? `?orden=${encodeURIComponent(c.ocFolio)}&wh=${encodeURIComponent(c.sucursal)}` : ''}`,
      data: { sucursal: c.sucursal, oc_folio: c.ocFolio },
    });
  }

  private async mandar(tenantId: string, a: { tipo: string; title: string; message: string; route: string; data: Record<string, unknown> }): Promise<number> {
    try {
      if (!this.notifier?.notify) { this.logger.warn(`[PQ.112.19] sin campana: Compras no recibe «${a.title}»`); return 0; }
      const efectivo = permisoEfectivoSql('u');
      const gente: Array<{ username: string | null; role_name: string | null }> = await this.tk.run(tenantId, (trx) =>
        trx('identity.users as u').where('u.activo', true).whereNull('u.deleted_at')
          .where((w) => { for (const k of LLAVES_DE_COMPRAS) w.orWhereRaw(efectivo, [k, k]); })
          .select('u.username', 'u.role_name'));
      const quienes = gente.filter((g): g is { username: string; role_name: string | null } => !!g.username && !isPlatformAdminRole(g.role_name ?? undefined));
      let mandados = 0;
      for (const g of quienes) {
        // Uno que falla no deja sin aviso a los demás.
        try {
          await this.notifier.notify(tenantId, {
            key: a.tipo, type: a.tipo, severity: 'warn', para_usuario: g.username, title: a.title, message: a.message, route: a.route, data: a.data,
          });
          mandados++;
        } catch (e: unknown) {
          this.logger.error(`[PQ.112.19] «${a.title}» a ${g.username} falló: ${(e as Error)?.message}`);
        }
      }
      this.logger.log(`[PQ.112.19] «${a.title}»: aviso a ${mandados} de Compras`);
      return mandados;
    } catch (e: unknown) {
      this.logger.error(`[PQ.112.19] el aviso a Compras «${a.title}» falló: ${(e as Error)?.message}`);
      return 0;
    }
  }
}
