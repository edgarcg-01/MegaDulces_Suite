# Fase G · Anexo — La base de todo MKT: la promoción

> 2026-12-01 · Dirigido al PM · **Estado: ⬜ PROPUESTA. No abre fase ni item 🔨**: el tablero va con 10 🔨 contra un
> cupo de 4. No mide nada nuevo. **Ordena** lo que ya midieron [`FASE_G_GROWTH_CAMPANAS.md`](FASE_G_GROWTH_CAMPANAS.md),
> [`FASE_MKT_RANKING_PROMOCIONES.md`](FASE_MKT_RANKING_PROMOCIONES.md) y
> [`FASE_MKT_ANEXO_ACUERDOS_PROVEEDOR.md`](FASE_MKT_ANEXO_ACUERDOS_PROVEEDOR.md), y pone la promoción como **origen**
> del que cuelgan los procesos de Mercadotecnia. Usa el mismo método que el
> [anexo de la base de RH](FASE_RH_ANEXO_BASE_PERSONA_2026-11-27.md).
>
> **2026-12-18:** David dejó el proyecto y lo lleva Francisco. Lo que esta propuesta ordena lo toma la fase
> [PAM](FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md). El estado medido en prod de cada pieza está en
> [`FASE_MKT_ANEXO_ACUERDOS_PROVEEDOR.md`](FASE_MKT_ANEXO_ACUERDOS_PROVEEDOR.md) y en
> [`FASE_MKT_RANKING_PROMOCIONES.md`](FASE_MKT_RANKING_PROMOCIONES.md).
>
> ⚠️ Repo público: sin nombres de personas ni cifras de dinero. Conteos sí, con su fuente y fecha.

---

## 1. La base: la promoción = código de Kepler + vigencia

El código **solo** no identifica una promoción. Kepler **reutiliza códigos** y **no guarda vigencia**
(`FASE_MKT_RANKING_PROMOCIONES.md` §2). Todos los procesos de MKT dependen del par código + vigencia, pero hoy ese
par no tiene un dueño único. Nace por cuatro puertas, y cada proceso lo arma a su manera.

```
 FRUTO    puertas 4→Kepler+1 · vigencia declarada · códigos fuera del catálogo 8→0 · proveedor real · dinero 1/4→4/4
             ▲
 RAMAS    Acuerdo con proveedor · Ranking · Objetivos/Incentivos · Arqueo de promos en tienda
          · Reporte para proveedor · Resultado del acuerdo
 ACOPLES  app del vendedor · precios · analítica · levantamiento
             ▲
 TRONCO   ┌─────────── LA PROMOCIÓN = código + vigencia ───────────┐
          │ nombre · mecánica · proveedor · lo que activa/regala   │
          │ canal + sucursal · lo pactado con el proveedor         │
          └────────────────────────────────────────────────────────┘
             ▲
 ENTRADA  ⚠ 4 puertas: Kepler · Objetivos (/mkt/ranking) · Acuerdos (/mkt/acuerdos/nueva) · MDTask
             ▲
 RAÍCES   kepler_ods.kdii · analytics.v_kepler_sales_lines · catalog.products.is_promo · captura de MKT · MDTask
```

## 2. Raíces: de dónde viene la información

| Fuente | Qué aporta | ¿Se queda? |
|---|---|---|
| `kepler_ods.kdii` | Qué código es promoción, su nombre de hoy y su precio (`libs/commercial/src/lib/mkt-ranking/mkt-promos-kepler.ts`) | Se queda: es la fuente |
| `analytics.v_kepler_sales_lines` | Lo vendido por código, canal y ticket | Se queda |
| `catalog.products.is_promo` | Copia sincronizada del catálogo | Se queda, pero **pierde los códigos reutilizados** (§4, Código) |
| Captura de MKT (`commercial.*`) | Vigencia, canales, objetivo y lo pactado | Se queda: es dato propio, sin importer |
| MDTask | Captura del formato de promoción | Se apaga cuando MKT tenga la alta (`FASE_MDT_MIGRACION_MDTASK.md`, D9b = c) |

## 3. Entrada: cuatro puertas ⚠️

| Puerta | Dónde escribe | Estado |
|---|---|---|
| Kepler | `kdii`: el código se crea ahí | Funciona. **NO MEDIDO**: qué puesto lo crea |
| Objetivos (`/mkt/ranking/promociones`) | `commercial.mkt_ranking_promos`. La fila nace al fijar el primer objetivo (`[MKT.22]`) | En prod |
| Acuerdos (`/mkt/acuerdos/nueva`) | `commercial.promo_agreements` + `promo_agreement_codes` | En `main`. La migración `20261121090019` **no está aplicada en prod** (commit `8d37ab87d`) |
| MDTask | Fuera de la Suite | Sigue viva por D9b |

Dos tablas de la Suite guardan código + vigencia: `mkt_ranking_promos.vigencia_desde/hasta` y `promo_agreement_codes`.
De ahí nacerían los duplicados.

## 4. Tronco: los atributos de la promoción

| Atributo | Dónde vive (verificado el 2026-11-27) | Estado |
|---|---|---|
| **Código** | `kdii.c1` | **Roto en el catálogo**: 8 códigos reutilizados, con 744 tickets, no salían en el ranking (`FASE_MKT_RANKING` §6n, prod 2026-11-25). El ranking se arregló (`[MKT.45]`); el catálogo no |
| **Vigencia** | Kepler no la guarda. Vive en 2 tablas, y el ranking la **infiere**: «vendió en la semana o en las 4 anteriores» (`[MKT.47]`) | **Por decidir** |
| Nombre | `kdii.c2` de hoy | Funciona. Cambia cuando el código se reutiliza |
| Mecánica | Sale del nombre de Kepler (`[MKT.56]`) y también del texto `mkt_ranking_promos.mecanica` | Funciona: 221 de 233 (94.8 %, prod 2026-11-27). Tiene 2 fuentes |
| **Proveedor** | 3 lugares: `catalog.products.supplier_id` (= `kdii.c3`), `mkt_ranking_promos.supplier_id` (`[MKT.24]`), `promo_agreements.supplier_id` (`[MKT.32]`) | **Roto**: en la ficha, 207 de 356 están en la cubeta «PROMOCIONES MKT» y 123 no tienen proveedor. Por el producto que la activa, 57 de 108 tienen un solo proveedor (`FASE_MKT_RANKING` §`[MKT.24]`) |
| Lo que activa o regala | Kepler no lo guarda (se barrieron 242 tablas). Se deduce del ticket (`[MKT.15]`) | Parcial: 46 de 108 sin identificar |
| Canal + sucursal | `mkt_ranking_promos.canales/warehouse_codes` · `promo_agreement_channels` | Dinero contrastado en 1 de 4 canales: sólo mostrador (`FASE_G`, 2026-11-20) |
| Lo pactado y su evidencia | `promo_agreements` + `promo_agreement_files` | 0 filas (prod, 2026-11-20) |

## 5. Ramas: los procesos que leen la base

Son procesos **propuestos** a partir de las pantallas y del tracker. Los confirma el jefe de Mercadotecnia.

| Proceso | Lee del tronco | Si la base falla… (medido) |
|---|---|---|
| Acuerdo con proveedor (`/mkt/acuerdos`) | proveedor · código + vigencia | 0 expedientes. Ligar una nota de crédito con su promoción por monto y fecha ya falló una vez: 36 de 42 (RE.62) |
| Ranking (`/mkt/ranking`) | código · vigencia · canal | Faltaban 8 códigos y vecinal salía +88 %. Arreglado en `[MKT.45]`/`[MKT.46]` |
| Objetivos / Incentivos | código · factor de caja | **El incentivo de vecinal lee la matview que cuenta la re-factura y paga de más.** No se tocó: es dinero (`FASE_MKT_RANKING` §6n) |
| Arqueo de promociones en tienda (`[MKT.18]`/`[MKT.23]`) | código | Salía vacío mientras leyó la tabla de altas, que tenía 0 filas. Ninguna cajera veía 221 de 625 tickets (35 %) |
| Reporte para proveedor (`[MKT.53]`/`[MKT.54]`) | proveedor | Aparece «Sin proveedor» |
| Resultado del acuerdo (`/mkt/resultado`) | `commercial.v_promo_agreement_sellout` | Sale `sin_alcance` (`FASE_G` §1) |

## 6. Acoples: otros módulos que leen la promoción

Se comprobó que la conexión existe (grep, 2026-11-27). **Cuánto pesa cada una está NO MEDIDO.**

| Módulo | Dónde | Nota |
|---|---|---|
| App del vendedor | `apps/vendor/src/app/modules/vendor/pages/vendor-take-order.component.ts:409` | Lee `is_promo`, así que hereda la pérdida de los códigos reutilizados (NO MEDIDO si muestra los 8) |
| Precios | `libs/commercial/src/lib/commercial-pricing/commercial-pricing.service.ts:665` | Marca la promoción en el renglón |
| Analítica | `libs/commercial/src/lib/commercial-analytics/commercial-analytics.service.ts:2287` | Excluye las promociones |
| Levantamiento | `libs/commercial/src/lib/product-sheets/levantamiento.sql.ts:20` | Lee `is_promo` de las ventas |
| Arqueo (pantalla) | `apps/view/src/app/modules/tienda/pages/tienda-arqueo-promos.component.ts` | Por `mkt-vendedoras.service.ts` → `leerPromosKepler` |

## 7. Orden de trabajo: la base primero

| # | Qué | Item | Por qué en este orden |
|---|---|---|---|
| 1 | Un solo renglón con código + vigencia, que usen Objetivos y Acuerdos | `[MKT.32]` · `[MKT.55]` | Sin esto, cada puerta crea su propia promoción |
| 2 | Vigencia declarada en vez de inferida | `[MKT.47]` como puente | Un código reutilizado mezcla campañas |
| 3 | Una sola fuente de proveedor | `[MKT.24]` · `[MKT.32]` | El reporte y el acuerdo dependen de ella |
| 4 | El catálogo deja de perder los códigos reutilizados | sin item (D5) | Lo hereda la app del vendedor |
| 5 | Las ramas, ya sobre la base | `[MKT.34]` · `[MKT.33]`/`[MKT.36]` · `[MKT.43]`/`[MKT.44]` · corte de MDTask | — |

⚠️ **La trazabilidad está rota.** El tracker llega hasta `[MKT.31]`: de `[MKT.32]` a `[MKT.56]` no aparecen. Además,
de `[MKT.45]` a `[MKT.52]` cada código significa una cosa en `FASE_G` §4 (el contraste del sell-out) y otra en
`FASE_MKT_RANKING` (lo que se construyó). Antes de seguir hay que renumerar o registrar (D8).

## 8. Cómo sabremos que la base está firme

| Métrica | Hoy | Meta | Fuente de la cifra de hoy |
|---|---|---|---|
| Puertas por donde nace una promoción | 4 | Kepler + 1 | §3, conteo en código y docs, 2026-11-27 |
| Promociones vigentes con vigencia declarada | **NO MEDIDO** | 100 % | — |
| Códigos de Kepler fuera del catálogo | 8 | 0 | `FASE_MKT_RANKING` §6n, 2026-11-25 |
| Promociones con proveedor real (no la cubeta) | 57 de 108 | NO DEFINIDA (la fija MKT) | `FASE_MKT_RANKING` §`[MKT.24]` |
| Canales con dinero contrastado | 1 de 4 | 4 de 4 | `FASE_G`, cabecera, 2026-11-20 |

## 9. Decisiones

| # | Pregunta | De quién | Estado |
|---|---|---|---|
| D1 | ¿Se adopta «la promoción = código + vigencia» como base de MKT, con el orden base → procesos? | PM | **Abierta** |
| D2 | ¿Qué es el tronco: `mkt_ranking_promos`, `promo_agreement_codes`, o una sola ficha que lean las dos? Recomendación: **una sola ficha** | PM + dev de MKT | **Abierta** |
| D3 | ¿MKT da de alta la promoción **antes** de que se venda, o la Suite la reconoce cuando aparece en Kepler? | Jefe de Mercadotecnia | **Abierta** |
| D4 | Confirmar que Kepler reutiliza los códigos (D10 del anexo de acuerdos) | Jefe de Mercadotecnia | **Abierta** |
| D5 | Que la sincronización del catálogo conserve los códigos reutilizados (afecta a la app del vendedor) | Responsable técnico | **Abierta** |
| D6 | ¿Cuándo se apaga MDTask como puerta de entrada? (D9b de MDT) | Responsable técnico + Mercadotecnia | **Abierta** |
| D7 | ¿Se corrige el incentivo de vecinal que paga de más? Es dinero | PM | **Abierta** |
| D8 | ¿Se registran `[MKT.32]`–`[MKT.56]` en el tracker y se renumeran los choques entre `FASE_G` y el ranking? | PM | **Abierta** |

## 10. Qué NO cubre

- **No vuelve a medir nada.** Las cifras son las de sus documentos, con su fecha. Antes de usarlas en una decisión,
  hay que medirlas otra vez en prod.
- **No toca código.**
- Sell-out (`/comercial/sell-out`) aparece sólo como raíz: su arbitraje es el frente G3.

## 11. Bitácora

| Fecha | Qué | Evidencia |
|---|---|---|
| 2026-11-27 | Árbol de base de MKT armado: la base es la promoción (código + vigencia); 4 puertas, 8 atributos, 6 procesos, 5 acoples. Sin código | Docs de la fase G y MKT leídos; nombres verificados por grep en la sesión |
| 2026-12-01 | Escrito como anexo, dirigido al PM | Este documento |
