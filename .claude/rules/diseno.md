---
paths:
  - "apps/view/src/**"
  - "apps/portal/src/**"
  - "apps/vendor/src/**"
  - "libs/ui-web/**"
  - "libs/design-tokens/**"
  - "libs/*/src/**/*.component.ts"
  - "libs/*/src/**/*.component.html"
---

> Se carga sola cuando una sesión lee o edita un archivo de interfaz. Vivía en `CLAUDE.md` hasta el
> 2026-12-09 (ADR-134); se movió tal cual, sin recortes.

# Diseño — sistema «Mercado» (2 superficies)

> ⭐⭐⭐ **LA LEY ESTÁ EN [`docs/ESTANDAR_DE_INTERFACES.md`](../../docs/ESTANDAR_DE_INTERFACES.md)**: cuándo una interfaz está bien, en cinco capas (**veracidad · alcance · comprensión · sencillez · respeto**). Ley 0: **«Nada afirma lo que no es, y todo lo que importa se puede alcanzar.»** `DESIGN.md` y las skills son cómo se cumple con «Mercado»; si se contradicen, **gana el estándar**.

**Dos skills, porque construir y auditar son oficios distintos:** [`diseno`](../skills/diseno/SKILL.md) para **escribir o cambiar** frontend (obligatoria) · [`auditoria-diseno`](../skills/auditoria-diseno/SKILL.md) para **juzgar** una pantalla existente. *Cifra: una auditoría de `/finanzas/caja-general` no vio un libro que publicaba 248 movimientos y pintaba 100 ($1,943,998.57 invisibles): las compuertas verifican PRESENCIA de piezas, no que un rótulo mienta.* Todo instrumento que escribas arranca con un control cuya respuesta ya conocés.

⛔⛔ **Antes de generar una interfaz, ocho preguntas POR ESCRITO** ([`diseno` §0b](../skills/diseno/SKILL.md)): qué debe ver el usuario y en qué orden · qué no · qué accesibilidad necesita la información · si está ligada a otro proceso · si este proceso la debe ver · quién sigue y cómo se entera · qué puede salir distinto y su salida · qué número va a mejorar. *Cifra (2026-10-29): una sesión «simplificó» `/compras/oc-abiertas` y dejó la lista por la orden más vieja (un clic extra cada vez), sin el folio de la requisición que la originó (el dato existía en 35 OC) y con ~17 piezas de marco; lo encontró el PM, no una compuerta.* La gente se abruma: cada pieza se gana su lugar.

⭐⭐ **La hoja corta se lee ENTERA antes de generar o cambiar una pantalla: [`docs/REGLAS_DE_INTERFAZ.md`](../../docs/REGLAS_DE_INTERFAZ.md)** (22 reglas, menos de 6 KB) y, para todo texto que ve el usuario, [`docs/VOCABULARIO_DE_PANTALLA.md`](../../docs/VOCABULARIO_DE_PANTALLA.md). Cada pantalla se arma y se audita con la anatomía de **su tipo** ([`docs/TIPOS_DE_PANTALLA.md`](../../docs/TIPOS_DE_PANTALLA.md), siete): `diseno` y `auditoria-diseno` leen los mismos tres. *Cifra (2026-12-07): lo obligatorio de la guía completa suma 164–215 KB, más de cuatro veces lo que cabe en una lectura; entre 645 y 839 párrafos explicativos y 659 errores del servidor pintados tal cual llegaron a pantalla ([investigación](../../docs/IMPLEMENTACION/FASES/FASE_EA_ANEXO_QUE_NOS_FALTA_PARA_GENERAR_BUENAS_INTERFACES_2026-12-07.md)).*

- **Storefront** (`/portal/*`): Poppins de display (sólo aquí) + Hanken Grotesk + Geist Mono. Decoración intencional, ilustraciones SVG, densidad cómoda. Fraunces se retiró el 2026-06-24.
- **Operations** (todo `apps/view` y `apps/vendor`, o sea todo lo que no es `/portal/*`: `/dashboard/*`, `/comercial/*`, `/compras/*`, `/finanzas/*`, `/almacen/*`, `/logistica/*`, `/admin/*`, `/vendor/*`, `/telemarketing/*`…): **sin Poppins ni ilustraciones**. Page-head Hanken Bold. Tabla densa + master-detail. Densidad compact++. Tesis «esto es serio».

Comparten: neutros **Zinc** de PrimeNG Aura, una sola familia en las 3 apps y los dos modos (2026-09-14; Stone se retiró), sunset acción (`--action`), IA ember (mata morado `#8b5cf6` y azul `#2563EB`), dark **zinc `#09090B`** en las 3 apps (el espresso se retiró el 2026-09-14; mata `#000` puro), escala de radios. Tokens en [`libs/design-tokens/tokens.css`](../../libs/design-tokens/tokens.css), **archivo único para las 3 apps**. No desviarse sin aprobación. La migración Operations de `tokens.css` está aplicada desde el 2026-06-16.
