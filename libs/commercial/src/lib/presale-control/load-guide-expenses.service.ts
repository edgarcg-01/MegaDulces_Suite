import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { Knex } from 'knex';
import { CloudinaryService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { importeEstricto, type PresaleExpenseRequest } from '@megadulces/contracts';
import { LoadGuideService, MEDIO_GASTOS } from './load-guide.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FOTO_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_FOTO_BYTES = 8 * 1024 * 1024;
const MAX_CONCEPTO = 120;

/**
 * `[MCP.83]` Gastos de ruta: lo que la vendedora paga con el efectivo cobrado (gasolina, caseta…), con la foto del
 * comprobante. Sólo quien lleva la guía, y sólo mientras está impresa y sin liquidar. Se restan del efectivo que entrega;
 * la caja los cuenta como «Retiros» (`cuadreContraKepler` ya los suma).
 */
@Injectable()
export class LoadGuideExpensesService {
  private readonly logger = new Logger(LoadGuideExpensesService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly guias: LoadGuideService,
    private readonly fotos: CloudinaryService,
  ) {}

  async registrar(file: Express.Multer.File | undefined, body: Partial<PresaleExpenseRequest> | undefined): Promise<void> {
    const id = String(body?.id ?? '').trim();
    const guideId = String(body?.guide_id ?? '').trim();
    if (!UUID_RE.test(id) || !UUID_RE.test(guideId)) throw new BadRequestException('Gasto o guía inválidos.');
    const amount = importeEstricto(body?.amount);
    if (amount === null || amount <= 0) throw new BadRequestException('Escribe cuánto gastaste.');
    const concept = String(body?.concept ?? '').trim();
    if (concept.length < 3 || concept.length > MAX_CONCEPTO) throw new BadRequestException(`Escribe en qué gastaste (de 3 a ${MAX_CONCEPTO} letras).`);
    if (!file?.buffer?.length) throw new BadRequestException('Falta la foto del comprobante.');
    if (!FOTO_MIME.has(file.mimetype)) throw new BadRequestException('La foto tiene que ser JPG, PNG o WebP.');
    if (file.buffer.length > MAX_FOTO_BYTES) throw new BadRequestException('La foto pesa demasiado (máximo 8 MB).');
    const userId = this.usuario();

    // Antes de subir la foto: si ya quedó (reintento) o no se puede, no se sube nada.
    if (await this.tk.run((trx) => this.revisar(trx, id, guideId, userId))) return;
    const foto = await this.fotos.uploadImage(file, 'preventa/gastos-ruta');
    let guardado = false;
    try {
      guardado = await this.tk.run(async (trx) => {
        // Con el candado de la guía, el mismo que toma `liquidar`: entra antes de liquidar, o ya no entra.
        await trx.raw('SELECT 1 FROM commercial.load_guides WHERE id = ? FOR UPDATE', [guideId]);
        if (await this.revisar(trx, id, guideId, userId)) return false;
        await trx('commercial.load_guide_expenses').insert({
          tenant_id: this.tenantCtx.requireTenantId(), id, guide_id: guideId, amount, concept,
          photo_url: foto.secure_url, photo_public_id: foto.public_id, created_by: userId,
        });
        return true;
      });
    } finally {
      // La foto que no quedó ligada a un gasto no se deja suelta.
      if (!guardado) await this.fotos.deleteImage(foto.public_id).catch(() => this.logger.warn(`[MCP.83] quedó una foto sin gasto: ${foto.public_id}`));
    }
    if (guardado) this.logger.log(`[MCP.83] ${userId} registró un gasto de ruta en la guía ${guideId}`);
  }

  /** No se borra: queda anulado, con quién y cuándo. Repetirlo no hace nada. */
  async anular(idCrudo: unknown): Promise<void> {
    const id = String(idCrudo ?? '').trim();
    if (!UUID_RE.test(id)) throw new BadRequestException('Gasto inválido.');
    const userId = this.usuario();
    await this.tk.run(async (trx) => {
      const g = (await trx('commercial.load_guide_expenses').where({ id }).first('guide_id', 'voided_at')) as { guide_id: string; voided_at: Date | null } | undefined;
      if (!g) throw new NotFoundException('Ese gasto no existe.');
      await trx.raw('SELECT 1 FROM commercial.load_guides WHERE id = ? FOR UPDATE', [g.guide_id]);
      await this.exigirGuia(trx, g.guide_id, userId);
      await trx('commercial.load_guide_expenses').where({ id }).whereNull('voided_at').update({ voided_at: trx.fn.now(), voided_by: userId });
    });
  }

  /** `true` = ese gasto ya quedó guardado (el celular reintentó). Lanza si no se puede registrar. */
  private async revisar(trx: Knex.Transaction, id: string, guideId: string, userId: string): Promise<boolean> {
    const ya = (await trx('commercial.load_guide_expenses').where({ id }).first('guide_id', 'created_by')) as { guide_id: string; created_by: string } | undefined;
    if (ya) {
      if (ya.guide_id !== guideId || ya.created_by !== userId) throw new ConflictException('Ese gasto ya existe en otra guía.');
      return true;
    }
    await this.exigirGuia(trx, guideId, userId);
    if (!(await this.guias.reglasLiquidacion(trx)).media.includes(MEDIO_GASTOS)) throw new ConflictException('Esta caja no recibe gastos de ruta.');
    return false;
  }

  private async exigirGuia(trx: Knex.Transaction, guideId: string, userId: string): Promise<void> {
    const g = (await trx('commercial.load_guides').where({ id: guideId }).first('rider_user_id', 'status', 'folio')) as
      | { rider_user_id: string; status: string; folio: string } | undefined;
    if (!g || g.rider_user_id !== userId) throw new NotFoundException('Esa guía no es tuya.');
    if (g.status === 'liquidada') throw new ConflictException(`La guía ${g.folio} ya se liquidó: sus gastos ya no cambian.`);
    if (g.status !== 'impresa') throw new ConflictException('Los gastos se registran cuando la guía ya está impresa.');
  }

  private usuario(): string {
    const userId = this.tenantCtx.get()?.userId;
    if (!userId) throw new UnauthorizedException('Sin usuario en la sesión.');
    return userId;
  }
}
