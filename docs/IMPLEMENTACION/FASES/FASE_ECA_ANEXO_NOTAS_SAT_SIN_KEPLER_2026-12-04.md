<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — está en `docs/IMPLEMENTACION/FASES/FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.INDICE.md`, que NO se versiona.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Si falta, generalo con `npm run docs:indices`.

<!-- INDICE-AUTO:FIN -->
# Fase ECA · anexo NS — Las notas de crédito del SAT que Kepler no tiene

> Pedido de Francisco, 2026-12-04: *«en Administración y Finanzas › Finanzas › Deuda con proveedores, la revisión de
> las notas de crédito timbradas en el SAT que no tenemos visibilidad en Kepler — ya están manifestadas en ContPAQi»*.
> Anexo de la fase [ECA](FASE_ECA_ESTADO_CUENTA_ACREEDORES.md). El anexo CL de PGP lo dejó como
> **NO MEDIDO** («las notas de crédito del SAT (tipo E) contra las de Kepler», [§3.D](FASE_PGP_ANEXO_CUADRE_DE_LIBROS.md)).

```
OBJETIVO: que Finanzas vea, por proveedor, cada nota de crédito timbrada que Kepler no descontó, y deje
          dicho qué se hizo con ella (capturada en Kepler, reclamada al proveedor, no aplica).
MÉTRICA:  dinero en notas del SAT que Kepler no refleja — HOY (1-ene a 4-dic-2026): $1,408,037.68 en 250 grupos
          (neto por proveedor $888,564.48 en 28 proveedores) → META: cada grupo revisado (con marca) a 30 días de
          publicada la pestaña; lo que siga en facturas abiertas ($100,989.26 hoy), en cero.
CAPA TOPE: C3
ÁREA:      Finanzas
DUEÑO:     Francisco (pedido) · el PM ratifica
ESTADO:    🔨 (C0 ✅ medido; C1–C3 🧪 en código y probados, sin soltar)
```

## 1. Qué problema resuelve

El proveedor timbra una nota de crédito (CFDI de egreso, tipo `E`) que rebaja una factura. La contadora la registra en
ContPAQi, pero si nadie la captura en Kepler la factura queda debiendo el total y **se paga completa**. La Suite ya
tiene todo para verlo: el CFDI de la nota con su XML (`fiscal.cfdis`, del ADD de ContPAQi), la marca de ContPAQi
(`aso_contabilidad` o su UUID en `analytics.gl_poliza_lines`) y la deuda de Kepler (`kepler_ods.kdxe` / `kdxf`).

## 2. Qué NO incluye

- **No escribe en Kepler.** La nota la sigue capturando CxP en Kepler; la Suite sólo la señala y guarda la marca.
- **No cambia el importe de ningún pago** del Calendario. El aviso en el pago programado (como `[PGP.147]` «debe
  menos») quedó fuera de esta entrega por decisión de Francisco (D-NS1); queda como `[ECA.10.4]` ⬜.
- **No arregla el RFC de los acreedores** que no casan (`D0`): se declaran con su causa.

## 3. Lo medido (C0, prod sólo lectura, 2026-12-04)

**Universo:** notas de crédito recibidas, vigentes, timbradas del 1-ene al 4-dic-2026: **2,316 notas, $26,735,477.86**.
Receptor único `LOGL851014AQ5`. El 100 % trae XML y **2,271 (98 %) relacionan su factura** por SAT
(`CfdiRelacionados`, `TipoRelacion` 01 nota de crédito o 03 devolución; parser `relacionadosDeXml` de `[RE.62]`).

**Método.** Por la relación se arman **grupos** (componentes conexos nota ↔ factura: 1,929). Cada factura del grupo se
busca en Kepler (`kdxe` naturaleza `A`, tipos 10/20, del acreedor cuyo RFC es el emisor por `analytics.v_supplier_rfc`),
uno a uno por la mejor pareja mutua, en tres pasadas:

| Pasada | Regla | Control negativo | Real → control |
|---|---|---|---|
| importe | total del CFDI ±$1, o total − notas del grupo ±$1 (la factura capturada por el neto), −15…+75 días | importe de Kepler +$100 | 1,056 → 8 · 210 → 3 |
| folio | dígitos del folio del CFDI al final de la referencia `c16`, importe 0.6–1.05 del CFDI | folio + 1 | 782 → 84 (~11 % de ruido: se declara) |
| factor | proveedores que Kepler captura divididos entre un factor fijo, aprendido de lo casado por folio (≥ 5 pares): CD015 1.052 · CD024 1.099 · CC002 1.031 | factor × 1.01 | 27 → 1 |

Con la factura casada se compara **lo que el SAT rebajó** (las notas del grupo) contra **lo que Kepler rebajó**: las
notas y devoluciones aplicadas a esas facturas (`kdxf` cargos 55 y 40, sin cancelados `kdm1.c43 = 'C'`) más lo que
Kepler capturó por debajo del CFDI. Tolerancia: $1 o 0.1 % de las notas.

| Clase | Qué es | Grupos | Notas | Dinero de las notas | Falta en Kepler |
|---|---|---:|---:|---:|---:|
| A1 | Kepler aplicó la nota a su factura | 677 | 771 | $6,196,265.75 | — |
| A2 | Kepler capturó la factura por el neto | 262 | 283 | $2,132,661.85 | — |
| A3 | nota + neto | 136 | 149 | $1,447,431.36 | — |
| B | Kepler tiene una nota suelta del mismo importe (otra factura o sin aplicar) ⚠️ control 39 → 9 | 39 | 63 | $701,536.20 | — |
| N | la nota anula facturas que Kepler nunca registró: sin efecto | 38 | 45 | $3,514,191.69 | — |
| E | Kepler rebajó **más** que el SAT (notas internas sin CFDI) | 240 | 262 | $2,307,920.70 | — |
| **C1** | **NO en Kepler: la factura sigue debiendo la nota** | 30 | 36 | $139,407.72 | **$99,964.12** |
| **C2** | **NO en Kepler: la factura se pagó completa** | 207 | 263 | $1,960,909.83 | **$774,086.38** |
| **C3** | **NO en Kepler: parte abierta, parte pagada** | 1 | 2 | $4,784.79 | **$1,029.04** |
| **C4** | **NO en Kepler: la nota anula la factura y Kepler la pagó con dinero** | 12 | 12 | $545,562.08 | **$532,958.14** |
| D0 | el emisor no es acreedor en Kepler (RFC sin casar) | 93 | 133 | $1,698,188.29 | NO MEDIDO |
| D1 | la nota no relaciona factura | 21 | 21 | $342,916.56 | NO MEDIDO |
| D3 | no tenemos el CFDI de su factura (separada de D2 tras la revisión) | 0 | 0 | $0 | NO MEDIDO |
| D4 | su factura no tiene pareja en Kepler (todas o parte) | 173 | 276 | $5,743,701.04 | NO MEDIDO |

- **Lo que falta: $1,408,037.68 bruto.** Si a cada proveedor se le descuenta lo que Kepler rebajó de más en sus otras
  facturas (una nota aplicada a la factura equivocada aparece como C en un grupo y E en otro), quedan **$888,564.48 en
  28 proveedores**. La pantalla muestra el bruto por grupo y el neto por proveedor, con las dos cifras rotuladas.
- **$100,989.26 siguen en facturas abiertas** (Kepler dice que se deben): es lo que todavía se puede no pagar.
- **178 de 250 grupos** ya tienen todas sus notas en una póliza de ContPAQi; **51 ninguna** (casi todos de noviembre).
- **No se puede decir: $7.78 M (29 % del dinero)** — D0 + D1 + D4. Se declara en pantalla, nunca como cero.

**Costo de la lectura** (prod): 7 consultas, ~1.6 s en total. ⚠️ Buscar la factura con `upper(uuid)` tarda ~1 s sola;
por `uuid` tal cual, 60 ms con el mismo resultado (4,490 filas).

**Scripts de la medición:** fuera del repo (traen nombres e importes reales); su lógica es la de `[ECA.10.1]`.

## 4. Decisiones

| # | Decisión | Quién | Estado |
|---|---|---|---|
| D-NS1 | Alcance de la primera entrega: **ver + marcar cada nota** (capturada en Kepler · reclamada al proveedor · no aplica, con motivo). El aviso en el Calendario queda para después | Francisco, 2026-12-04 | ✅ |
| D-NS2 | Permisos: ver con `FINANCE_PAYMENTS_VER` (el de las demás pestañas de Deuda con proveedores); marcar con `FINANCE_PAYMENTS_GESTIONAR` (el de preparar pagos). Las dos ya están repartidas: sin migración de permisos (regla 20) | Claude (proceso) | ✅ |
| D-NS3 | Ventana por defecto: los últimos 365 días de timbrado; la pantalla puede pedir otra fecha de inicio (no antes de 2025-01-01) | Claude (diseño) | ✅ |
| D-NS4 | La marca es una decisión humana (HITL): tabla propia `finance.sat_credit_note_reviews`; cambiarla o quitarla deja la anterior como historia (`undone_at`), nada se borra | Claude (regla 2) | ✅ |

## 5. Las capas

### C0 · Dato
| # | Item | Estado | Verificado contra |
|---|---|---|---|
| ECA.10.0 | La nota → su factura → la factura en Kepler, con las clases de §3 | ✅ 2026-12-04 | tres controles negativos (§3) |

### C1 · Dominio
| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| ECA.10.1 | El clasificador puro (`libs/finance/.../creditor-statements/notas-sat.engine.ts`): grupos, pasadas uno a uno, factor aprendido, clases, neto por proveedor | 🧪 2026-12-04 | 25 pruebas; mutantes 2/2; paridad del servicio real contra prod (C1 $99,964.12 idéntico) |

### C2 · API
| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| ECA.10.2 | `GET /finance/sat-credit-notes` (lectura) · `PUT` y `DELETE /finance/sat-credit-notes/:uuid/review` (la marca) · migración de `finance.sat_credit_note_reviews` | 🧪 2026-12-04 | sí (la marca) | `test-newdb-eca10-notas-sat.js` 39/0 (Nest real, `app_runtime` + RLS, payload de la pantalla); mutantes 4/4 |

### C3 · UI — el diseño, antes de la plantilla (skill `diseno` §0a, los doce pasos)

1. **Propósito.** El acto que cierra: *dejar dicho qué se hace con cada nota de crédito timbrada que Kepler no
   descontó*. La frase: **«¿qué nota del SAT no ha descontado Kepler?»** (sin «y»: lo que se hace con ella es la marca).
2. **Quién entra.** Ven las mismas personas que el Estado de cuenta (`FINANCE_PAYMENTS_VER`: contabilidad, crédito y
   cobranza, dirección, finanzas, finanzas operativo, gerencia de compras, marketing, tesorería, auditor externo);
   marcan quienes preparan pagos (`FINANCE_PAYMENTS_GESTIONAR`). Medido en `ui_usage` (30 días): el Estado de cuenta se
   abre **28 de 30 días** (contabilidad, dirección, finanzas, finanzas operativo, gerencia y operaciones de compras) y
   «preparar» un pago en el Calendario lo hacen contabilidad, dirección y finanzas. Es de escritorio.
3. **El estado real.** 250 grupos que Kepler no descontó, $1.41 M; **$101 mil siguen en facturas abiertas** (lo único
   que todavía se puede no pagar) y el resto se pagó completo; 0 marcadas (la tabla es nueva); 29 % del dinero no se
   puede decir. ⭐ El primer dato que ve la persona es el abierto.
4. **Nivel 0, en este orden.** (a) El veredicto en una oración: cuánto no descontó Kepler, de cuántos proveedores,
   cuánto sigue abierto y cuántas notas van marcadas. (b) Cuatro cifras: en facturas abiertas · ya pagadas completas ·
   por marcar · no se puede decir. (c) La lista de lo que falta, **lo abierto primero** y luego por monto. Un solo
   botón por fila: abrir su detalle.
5. **Qué no ve.**

   | Pieza | Decisión | Por qué |
   |---|---|---|
   | Las notas que Kepler sí tiene (A1–A3) y las sin efecto (N, E) | sólo su total, en una línea al pie | no piden nada; contarlas deja ver que la revisión cubrió todo |
   | El neto por proveedor | en el detalle | es para negociar con un proveedor, no para elegir la fila |
   | El XML de la nota | fuera | no hay visor con este permiso: se ubica por UUID (paso 7) |
   | El método (pasadas, factores, controles) | ayuda de contexto | jerga |

6. **El mapa de desglose.**

   | Cifra | Dónde se abre | Qué contiene | De dónde sale |
   |---|---|---|---|
   | En facturas abiertas / ya pagadas | la lista, filtrada por su pestaña | los grupos de esa clase | `GET /finance/sat-credit-notes` |
   | La fila (lo que falta) | side-peek | cada nota con su marca; cada factura CFDI → Kepler con importe, notas aplicadas, pagado con dinero, saldo y cómo casó; lo que falta del proveedor, neto | el mismo GET |
   | La factura de Kepler | otra pantalla | el estado de cuenta del acreedor (`?acreedor=<clave>`) | `GET /finance/creditor-statements/:codigo` |
   | Por marcar | la lista en «Por marcar» | las notas sin marca | el mismo GET |
   | No se puede decir | su sección | cada grupo con el porqué | el mismo GET |

7. **Accesibilidad de la información.** Todo a un clic (la fila abre el detalle; el detalle tiene la marca). Busca por
   proveedor, clave, folio de la nota o de la factura y UUID (`coincideBusqueda`). Por nombre, nunca por código: la
   sucursal con `| sucursal`. Teclado: la fila se abre con Enter; las marcas son botones. El estado nunca sólo por
   color (`p-tag` con texto). ⭐ **El documento fuente:** la nota y su factura se UBICAN por su UUID (copiable) y su
   serie-folio del proveedor; la factura de Kepler por sucursal, tipo y folio. **Verlas** (PDF/XML) no se puede desde
   aquí: se declara en «Lo que esta pantalla no dice».
8. **Ligas con otros procesos.** Viene del SAT por ContPAQi (la marca «en ContPAQi» va por nota) y de Kepler (la
   factura y lo aplicado). Va a: Cuentas por pagar la captura en Kepler (fuera de la Suite); el estado de cuenta del
   acreedor (liga); el Calendario de pagos (`[ECA.10.4]`, después).
9. **¿Le toca a esta pantalla?** Sí: es deuda que se mira antes de pagar (Deuda con proveedores, `[NAV.7]`), como
   Anticipos. Capturar la nota es de Kepler; descontarla del pago, del Calendario.
10. **La maqueta.**

    ```
    Notas del SAT sin Kepler (?)                                  [hace 1 min] [↻]
    Las notas de crédito que el proveedor timbró y Kepler no descontó de su factura.
    [Estado de cuenta] [Cuadre y deuda] [Cuentas por pagar] [Anticipos] [Notas del SAT]
    Kepler no descontó 313 notas de crédito por $1,407,928 (con impuestos) de 41 proveedores;
    $100,989 siguen en facturas abiertas. Marcadas: 0 de 313.
    EN FACTURAS ABIERTAS $101k | YA PAGADAS COMPLETAS $1.31M | POR MARCAR 313 | NO SE PUEDE DECIR $7.8M
    [Buscar proveedor, folio o UUID]          [Por marcar 313 | Marcadas 0 | Todas 313]
    Proveedor      Nota del SAT          Su factura en Kepler        Qué pasó              Falta     Marca
    ANAHUAC (CC009) PrimNC110663 8-sep   Padre Hidalgo 20-0009640    Sigue debiendo la nota $23,731   —
    …
    Probablemente en Kepler (40) · No se puede decir (289)   ← secciones con su tabla
    Sí están en Kepler: 1,073 grupos ($9.8 M) · sin efecto: 278 ($5.8 M)   · Lo que esta pantalla no dice
    ```
11. **Criterios de aceptación** (`auditoria-diseno/VALORES.md`): el veredicto es lo primero y domina por tamaño; todo
    importe dice «con impuestos»; cargando ≠ vacío ≠ error (`app-load-state`); edad del dato visible; la marca se ve al
    instante y el botón se deshabilita al primer clic; «no aplica» no se envía sin motivo; sin scroll horizontal de la
    página a 390 px; 44 px al dedo; claro y oscuro.
12. **Lo que la interfaz NO puede resolver.** 29 % del dinero (D0, D1, D4) no se puede clasificar: RFC del acreedor que
    no casa (La Costeña es casi todo D0) y facturas sin pareja en Kepler. Si lo «pagado completo» salió así del banco
    (o Tesorería pagó por el neto y Kepler no lo registró) es **NO MEDIDO**: pide el cruce con el banco.

| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| ECA.10.3 | Pestaña «Notas del SAT» en Deuda con proveedores + `?acreedor=` en el Estado de cuenta | 🧪 2026-12-04 | 0 → 0 (Estado de cuenta: 2 en deuda previa → 2) · visual en 4 perfiles en verde |
| ECA.10.4 | Aviso en el pago programado del Calendario (fuera de esta entrega, D-NS1) | ⬜ | — |
| ECA.10.5 | Las notas dentro del estado de cuenta del acreedor (§7) | 🧪 2026-12-05 | Estado de cuenta: 2 en deuda previa → 2 · pestaña 0 → 0 |

## 6. Revisión independiente del diff (2026-12-04, antes del PR)

Un agente con ojos frescos leyó el diff contra `origin/main`. No encontró fallas de seguridad, de RLS, de permisos ni de SQL en el camino principal. Lo que encontró, y cómo quedó:

| # | Hallazgo | Nivel | Arreglo | Prueba |
|---|---|---|---|---|
| 1 | Con un RFC de dos claves en Kepler, el nombre, el neto y la liga eran de la primera clave en orden alfabético, no de la que tiene la factura | confirmado; en prod, 2 grupos de 2026 (VIDIS) | el acreedor de la factura casada va primero; cada factura de Kepler dice su acreedor | spec + mutante (orden alfabético → rojo); Postgres real |
| 2 | Una factura saldada con un anticipo (cargo 60) no contaba como pagada: una nota que la anula salía C2 en vez de C4 | confirmado; 0 casos en 2026 | `dinero` = cargos 25, 26 y 60 | Postgres real: caso sembrado → C4 |
| 3 | «Relaciona algo que no es una factura» cuando en realidad no tenemos su CFDI | confirmado; 0 casos hoy | clase nueva D3 «no tenemos el CFDI de su factura» | spec |
| 4 | Una factura del CFDI sin fecha tiraba la lectura entera (500) | plausible | el día nulo no casa ni truena: D4 | spec |
| 5 | El `down()` contaba con RLS forzada: un rol sin bypass vería 0 marcas y borraría la tabla | plausible | `SET LOCAL row_security = off` antes de contar: ese rol truena en vez de contar 0 | superusuario con 1 marca conserva; `app_runtime` truena |
| 6 | La pastilla decía «cargado hace N» con la hora del caché, y «Volver a leer» no releía Kepler | confirmado | `measures="data"` (la edad del dato); `refresh=1` invalida la lectura guardada | Postgres real: la 2ª lectura sale del caché; `refresh=1` relee |
| 7 | El emparejamiento se cortaba a las 12 rondas sin decirlo | plausible | sin tope: el par de menor costo siempre es mutuo, cada ronda casa uno | spec: cadena de 20 + mutante (tope 12 → rojo) |

Además, al volver a la prueba visual apareció uno más, propio: la pantalla leía `clases.D3.monto` sin protegerse, y con la
respuesta de la API anterior (sin D3) se caía. Como la vista y la API se despliegan como imágenes distintas, eso pasaría
unos segundos en cada despliegue. Ahora una clase que no viene cuenta como cero; la prueba visual corrió con la respuesta
vieja y con la nueva, las dos en verde.

Medido en prod tras los arreglos (2026, sólo lectura): mismas clases y mismo faltante ($1,407,927.80). La lectura completa:
**≈2 s** en 5 de 7 corridas (notas 0.75–0.9 s, RFC 0.3–0.4 s, Kepler 0.3–0.4 s); **dos corridas de 22 y 27 s con prod
cargado** — por eso el caché de 3 minutos.

## 7. ECA.10.5 · Las notas dentro del estado de cuenta (pedido de Francisco, 2026-12-05)

> *«Necesitamos llevar esta información al estado de cuenta de proveedores, como parte del estado de cuenta.»*

La pestaña «Notas del SAT» contesta la pregunta de toda la empresa (¿qué notas no tiene Kepler?). El estado de cuenta
contesta la de **un** acreedor: *¿cuánto le debemos, factura por factura?* Mientras la nota del SAT viva en otra pestaña,
quien abre el estado de cuenta para pagar ve el saldo de Kepler **sin** la nota y paga de más. Esta entrega la pone donde
se decide el pago.

### 7.1 Lo medido (C0, prod sólo lectura, 2026-12-05, ventana de un año)

| Medición | Resultado |
|---|---|
| Grupos «Kepler no la tiene» (C1–C4) | **264**, en **41 acreedores**; 0 con facturas de dos claves |
| De ésos, con la nota todavía en una factura abierta | **33 grupos en 19 acreedores** |
| ¿El estado de cuenta (sólo con saldo) pinta esas 33 facturas? | **33 de 33**, por sucursal + tipo + folio; **0 ambiguas** sin el subtipo |
| ¿Con el mismo saldo que calcula el motor de notas? | **33 de 33** (±$0.01): las dos lecturas de `kdxe`/`kdxf` coinciden |
| Control negativo (el folio con una letra de más) | **0** encontradas |
| Grupos C que no caerían en ningún estado de cuenta | **0** |
| «Probablemente en Kepler» (B) / «no se puede decir» (D) con acreedor | 51 de 51 / 343 de 445 (el resto es D0: el RFC no es de ningún acreedor) |
| Uso del estado de cuenta (`ui_usage`, 30 días) | **1,204** aperturas en 28 días: finanzas, compras, contabilidad, dirección |
| Tiempo del estado de cuenta, por acreedor | mediana 47 ms, máx. 135 ms |

### 7.2 Los doce pasos del diseño (skill `diseno` §0a)

1. **Propósito.** El estado de cuenta cierra el acto de *pagar bien a un acreedor*. Prueba de la frase: «¿cuánto le
   debemos de verdad a este acreedor, factura por factura?» — una pregunta; la nota del SAT es parte del «de verdad».
2. **Quién entra.** Los mismos roles que ya lo abren (1,204 veces en 30 días); todos tienen `FINANCE_PAYMENTS_VER`, que es
   el permiso de las notas. Marcar pide `FINANCE_PAYMENTS_GESTIONAR` (repartido): sin él se ve, no se marca.
3. **El estado real.** 19 acreedores tienen hoy una factura abierta que el proveedor ya rebajó ante el SAT. En el estado
   de cuenta de hoy esa factura se ve completa y con «Agendar».
4. **Qué ve, en qué orden (nivel 0).** En la fila de totales: *Notas del SAT sin descontar* y *Saldo descontándolas*.
   Bajo cada factura afectada, una franja: qué nota es, por cuánto y qué hacer («descuéntala antes de pagar» o «ya se
   pagó: cóbrala»), con su marca. Sin clic.
5. **Qué no ve.** Las notas que Kepler sí tiene (A*, N, E) no se listan: no cambian lo que se debe. Lo «probable» (B) y lo
   que no se puede decir (D*) quedan al final, plegado, con su conteo: no deciden el pago pero no se esconden.
6. **Mapa de desglose.**

   | Cifra | Se abre en | Qué contiene | Endpoint |
   |---|---|---|---|
   | Notas del SAT sin descontar | la sección del final | cada grupo del acreedor, con nota, factura y marca | `GET /finance/sat-credit-notes/acreedor/:codigo` (nuevo, filtra la misma lectura) |
   | Franja bajo la factura | panel lateral | la explicación, las notas con su UUID y marca, la factura del CFDI y la de Kepler | el mismo |
   | Saldo descontándolas | su propia fórmula, escrita al lado | saldo de Kepler − el neto de lo que falta (sin «no aplica» ni lo que Kepler movió después de la lectura); lo que no resta se dice al lado | derivado |
   | Una fila de la sección | panel lateral | lo mismo que la franja | el mismo |

7. **Accesibilidad.** La franja no depende del color (icono + texto). El buscador de documentos encuentra la factura por
   el folio o el UUID de su nota del SAT. El panel es el de la pestaña: copiar el UUID para ubicar el PDF en el portal
   del SAT o en ContPAQi (no hay visor). Botones a 44 px con el dedo.
8. **Ligas.** La franja convive con la del Calendario (`[ECA.8]`): una dice qué está programado, la otra cuánto no se
   debería pagar. El aviso **dentro** del Calendario sigue siendo ECA.10.4 ⬜.
9. **¿Le toca a esta pantalla?** Sí: es donde se decide el pago de un acreedor. La pestaña sigue siendo la bandeja de
   toda la empresa. **El detalle y la marca son UN componente compartido** (`NotaSatDetalleComponent`): marcar en
   cualquiera de las dos pantallas es lo mismo, y no hay una segunda copia de la lógica (ADR-056).
10. **Maqueta.**

    ```
    Pendiente $X · Vencido $X · Pagos sin aplicar $X · Saldo $X · Notas del SAT sin descontar −$Y (3 notas) · Saldo descontándolas $Z
    ┌ Suc ─ Documento ─── Folio ─ Fecha ─ Referencia ─ Importe ─ Vence ─ Saldo ─ [PDF][Agendar] ┐
    │ 05  Aplica OE      1234    12/11   …            $10,000   12/12   $10,000                   │
    │   ⚠ Nota de crédito del SAT A-88 del 20-nov por $1,200 que Kepler no descontó:              │
    │     descuéntala antes de pagar · Reclamada al proveedor (Ana, 3-dic)        [Revisar →]     │
    └─────────────────────────────────────────────────────────────────────────────────────────────┘
    Notas del SAT que Kepler no descontó · 3 · falta $Y (con impuestos) · leídas a las 10:32
      Nota · Su factura en Kepler · Qué pasó · Falta · Marca            (fila → panel)
      ▸ Además: 1 probablemente en Kepler · 2 no se pueden revisar
    ```

11. **Criterios de aceptación.** (a) Las 33 facturas abiertas medidas muestran su franja; (b) una factura sin nota no
    muestra nada; (c) si la lectura del SAT falla, la fila de totales dice «no se pudieron leer» y no pinta $0; (d) marcar
    desde el estado de cuenta cambia la franja al instante y se ve igual en la pestaña; (e) `check:pantalla` sin fallas
    nuevas; (f) prueba visual en escritorio, Fold 7, celular y oscuro.
12. **Lo que la interfaz no puede resolver.** Las notas timbradas hace más de un año no se leen. Un grupo D se muestra en
    cada clave de Kepler que tenga ese RFC (no se sabe a cuál toca). El saldo «descontándolas» es una cuenta de la Suite,
    no un saldo de Kepler: lo dice al lado.

### 7.3 Decisiones (de diseño y proceso, tomadas por Claude y anunciadas)

- **El saldo de Kepler no cambia.** Lo nuevo es otra cifra, *saldo si Kepler las descontara*, rotulada como cuenta de
  la Suite. Resta el **neto** de lo que falta (lo de facturas abiertas y lo de facturas ya pagadas, menos lo que Kepler
  rebajó de más en otras facturas del proveedor) y NO resta lo marcado «no aplica» ni lo de facturas que Kepler movió
  después de leer las notas (§7.4, hallazgo 3); lo que deja fuera lo dice al lado. Con «todo el periodo» no se dibuja.
- **La lectura llega aparte**, como la factura en PDF (`[ECA.9]`): el estado de cuenta se pinta ya, y las notas llegan
  cuando la lectura del SAT termina (≈2 s; de caché, al instante). Si falla, se declara.
- **«Actualizar» no tira la lectura guardada del SAT** (3 min): releerla cuesta de 2 a 27 s para todos. La sección dice a
  qué hora se leyó; «Volver a leer» vive en la pestaña.

### 7.4 Revisión independiente del diff (2026-12-05, antes del PR)

Un agente con ojos frescos leyó el diff. Lo que encontró y cómo quedó:

| # | Hallazgo | Nivel | Arreglo | Prueba |
|---|---|---|---|---|
| 1 | Un acreedor cuyo RFC no está en Kepler nunca puede tener notas, y la pantalla decía «Kepler tiene todas las del último año» | **confirmado y grande**: 263 de 723 acreedores con facturas en el año no tienen RFC en Kepler (prod, 2026-12-05) | el endpoint dice con qué RFC buscó (`rfcs`, 130–215 ms por clave); sin RFC: «no se pueden buscar»; con RFC y sin faltantes: «ninguna falta entre las que se pudieron seguir» | Postgres real (clave sin RFC → `rfcs: []`); vista; mutante |
| 2 | Una nota que abarca dos facturas decía «descuéntala» bajo las dos: se descontaría dos veces | plausible; 11 grupos abarcan varias facturas, 0 con dos abiertas hoy | la franja dice «la nota abarca N facturas (…): se descuenta una sola vez»; el total la cuenta una vez | vista |
| 3 | «Saldo si Kepler las descontara» restaba con la lectura guardada (3 min): si alguien la capturó en Kepler y pulsó «Actualizar», se restaba dos veces; y no restaba lo que Kepler rebajó de más en otras facturas (el neto del panel) | confirmado: 28 de 41 proveedores tienen algo rebajado de más | se compara el saldo VIVO de cada factura con el de la lectura: si Kepler la movió, la franja lo dice y no se resta; se resta el neto | vista + 2 mutantes |
| 4 | Con el caché vencido, cinco acreedores abiertos seguidos lanzaban cinco lecturas de 2–27 s contra el ODS | plausible | la lectura en curso se comparte por tenant y llave; el estado de cuenta cancela la petición anterior | Postgres real: tres a la vez → UNA lectura; mutante |
| 5 | Cerrar el panel a media marca perdía la marca en pantalla (la petición vivía en el panel) | confirmado | la marca la guarda `NotasSatMarcasService` (raíz) y avisa a las dos pantallas aunque el panel ya no exista | spec + mutante |
| 6 | La región `status` del panel se ocultaba vacía con `display:none`: el primer aviso podía no anunciarse | plausible | sin esa regla | — |
| 7 | Lo marcado «no aplica» seguía contando en «se descuentan / se cobran» | nit | abierto y pagado sin «no aplica»; lo que no se resta se dice aparte | spec |
| 8 | La conexión panel ↔ pantalla no se ejercía; el motivo no se tecleaba | nit | spec que marca DESDE el panel del estado de cuenta y que teclea el motivo | spec |
| 9 | Cambiar de tipo de acreedor no limpiaba las notas | nit | se limpian | — |

## 8. ECA.11 · Aplicar en Kepler las notas del SAT, desde la Suite — FICHA (pedido de Francisco, 2026-12-10)

> *«Descargar las notas de crédito timbradas por día y aplicarlas a Kepler desde la Suite.»* El caso que lo
> detonó (§8.3): un proveedor timbró dos notas el 11-nov; el equipo improvisó una nota interna el 18-nov que se
> parece a una de ellas pero no es igual, y la otra nunca se capturó. Hay que dar de baja la interna y capturar
> las dos como el SAT las timbró.

**Estado: R0 en curso (no escribe en Kepler).** Edgar respondió el 2026-12-10: valida D1 y D3–D8, negocia D2 y dice «sí»
a R0 (§8.5). De R1 en adelante no hay código hasta que R0 muestre el ensayo y D8 esté medido (método §A.5: escribe en
Kepler → grande).

### 8.1 La ficha

```
FICHA: ECA.11 Aplicar en Kepler las notas del SAT
1. Acto:       que cada nota de crédito timbrada exista en Kepler como el SAT la timbró, aplicada a su factura y con su UUID
2. Quién:      Cuentas por pagar de la 00 (hoy capturan las X-D-55 en Kepler: 8 usuarios, uno hace 6 de cada 10) aprueba cada
               nota · quien prepara pagos ya la marca en «Notas del SAT» · escritorio, oficina
3. Cuándo:     todos los días: llegan de 10 a 27 notas por día. Sin evento con gente a la vez
4. Tamaño:     GRANDE — escribe en Kepler, la usan dos papeles y mueve dinero
5. Datos:      la nota = fiscal.cfdis (ContPAQi ADD: 2,434 de 2,442 en 2026, al día; «descargarlas por día» ya ocurre) ·
               su factura y lo que Kepler le aplicó = el motor de ECA.10 sobre kepler_ods · el formato de la X-D-55 = las
               capturadas a mano en la 00 (testigo) · unidad: pesos con impuestos (total del CFDI = kdxe.c11; el impuesto, c14)
6. Heredado:   ver §8.4
7. Decisiones: D1–D8 en §8.5, respondidas por Edgar el 2026-12-10 (D2 negociada); D8 se mide antes de R1
8. Rebanadas:  R0 medir y ensayar sin escribir · R1 facturas abiertas sin nota interna · R2 con nota interna · R3 facturas ya
               pagadas · R4 la bandeja del día · R5 devoluciones ligadas a mano (D2)
9. Pruebas:    §8.6
```

### 8.2 Lo medido (C0, prod sólo lectura, 2026-12-10, un año de notas)

| Medición | Resultado |
|---|---|
| Notas que Kepler no tiene | 358 notas en 280 grupos |
| … en facturas todavía abiertas | 36 grupos: 21 sin nota interna, 15 con una |
| … en facturas ya pagadas | 244 grupos (93 %): 128 sin nota interna, 116 con una |
| Grupos con una **nota interna distinta** en la misma factura (como el caso de §8.3) | **131 de 280** |
| Tipo de relación del CFDI | 314 «01» nota de crédito · 44 «03» devolución de mercancía |
| Sucursal de la factura | 00: 247 grupos (88 %) · 01: 29 · 08: 25 · 06: 8 · 03: 3 |
| X-D-55 de Kepler en 2026 con el UUID del SAT en la referencia | **0 de 2,266** (por eso el motor casa por importe) |
| X-D-55 escritas por la Suite | 0 |
| X-D-55 sin aplicar a ninguna factura (00, 2026) | 3 de 1,425: casi nunca se deja saldo a favor en una nota |
| Facturas de acreedor sobreaplicadas (saldo negativo), 2026 | 3 |
| X-D-55 de la 00 con la fecha del día en que se capturó | la minoría (el usuario que más captura: 143 de 818) |

### 8.3 El caso del 10-dic (proveedor de dulces, factura de noviembre)

- El SAT: **dos** notas del 11-nov, relación 01 sobre la misma factura, descuentos de precio en cuatro productos con IEPS 8 %.
- Kepler: **una** X-D-55 capturada a mano el 18-nov, sin referencia al UUID, parecida a la primera (difiere unos pesos);
  la segunda nunca se capturó. La transferencia que pagó la factura la escribió la Suite (`c67 = 'SUITE'`).
- Si se da de baja la interna y se capturan las dos del SAT, la factura queda **pagada de más por unos pesos**: lo que
  Tesorería transfirió casi coincide con el neto de las notas del SAT, no con el de Kepler. → D6.

### 8.4 Lo que hereda y puede chocar

| Pieza | Qué hace hoy | Choque |
|---|---|---|
| Escritor del pago a proveedor (`kepler-pago-sink.adapter.ts`, `pago-kepler.armador.ts`; ADR-092) | copia una X-D-26 capturada por una persona, toma el folio de `md.sqliov`, escribe `kdm1/kdm5/kdxe/kdxf` y baja `kdxe.c20` de la factura, todo en una transacción; interruptor, ensayo con ROLLBACK y relectura antes y después | es la plantilla de la X-D-55; está fijo a 25/26 en tres lugares (póliza base, pago previo y `c31`) |
| Cancelar en Kepler desde la Suite | existe para X-A-15, OC, requisición y cobro U-A-5; **ninguna revierte `kdxf` ni `kdxe.c20`** | una X-D-55 cancelada en Kepler **conserva su aplicación** (PGP.99): dar de baja desde la Suite es lo más riesgoso → D3 |
| La póliza de la X-D-55 | Kepler arma la póliza XD5501 (C 201 / A 513, con un error de IVA conocido) | ContPAQi ya tiene la nota por ADD: ⛔ **no medido** si se registraría dos veces → D8 |
| ECA.10 / ECA.10.5 | la marca «capturada en Kepler» es manual | con el UUID en la referencia, el motor casa exacto y la marca se vuelve un hecho medido |
| Calendario de pagos | un pago armado sobre la factura | si la nota se aplica después de armar el pago, el pago queda por más que el saldo (lo detecta ECA.8: «Kepler movió esta factura») |

### 8.5 Decisiones — propuesta de Francisco primero; Edgar valida, negocia o impone

> **Propuesta de Francisco (2026-12-10): las ocho recomendaciones de esta tabla, tal cual**; D8 la mide él con
> Contabilidad dentro de R0, y R1 no se construye sin esa respuesta por escrito.
>
> **Respuesta de Edgar (2026-12-10, en la tarjeta de decisiones, que vive fuera del repo porque lleva montos):** valida
> D1, D3, D4, D5, D6, D7 y D8, y dice **«sí» a R0**. **Negocia D2:** *«módulo híbrido, que liguen a mano: "esta
> devolución cuadra con esta nota de crédito, ¿deseas escribirla en Kepler?"»* → las devoluciones entran como R5, y
> R0 mide antes cómo queda hoy la devolución en Kepler y cuántas de las 44 notas tienen una que cuadre.
>
> **D9, propuesta de Francisco (2026-12-11), ✅ validada por Edgar el 2026-12-11** en la misma tarjeta (quedó guardada
> desde la cuenta de Francisco, que confirma que la respuesta es de Edgar). Sale de lo que midió R0 (§8.7, puntos 6
> y 7): de las `X-D-55` de 2026, una parte chica del importe tiene detrás una nota del SAT; lo demás son facturas que
> se dejan en cero y descuentos que calcula Cuentas por pagar. Las sub-decisiones D9.a–D9.d de la ficha (§8.8) siguen
> como propuestas: se cierran dentro de R6.

| # | Pregunta | Recomendación |
|---|---|---|
| D1 | ¿Quién dispara la escritura? | Una persona de Cuentas por pagar aprueba **nota por nota** («Aplicar en Kepler»); nada automático en las primeras rebanadas |
| D2 | Las 44 devoluciones (relación 03) | ~~Fuera de R1–R3, a mano~~ → **negociada por Edgar:** la persona liga a mano la nota del SAT con su devolución en Kepler y confirma la escritura (R5) |
| D3 | La nota interna distinta (131 grupos) | La **persona la da de baja en Kepler**; la Suite lo ve en el ODS y entonces habilita aplicar las del SAT. La Suite **no cancela** documentos capturados por personas |
| D4 | Fecha y referencia del documento | Fecha de timbrado si el periodo está abierto; si no, la del día. La referencia lleva el UUID |
| D5 | Nota sobre una factura ya pagada (244 grupos, la mayor parte del dinero) | Aplicarla a la **siguiente factura abierta** del mismo proveedor en la misma sucursal, con el UUID y el folio de la factura original en la referencia; si no hay factura abierta, queda en espera, nunca sobreaplicada |
| D6 | La nota es mayor que el saldo (como §8.3) | Se aplica hasta el saldo; el resto sigue la regla de D5 |
| D7 | Permiso | Llave nueva por acto (`FINANCE_SAT_NOTA_APLICAR_KEPLER`), repartida sólo a Cuentas por pagar de la 00 |
| D8 | ¿La póliza XD5501 de Kepler llega a ContPAQi y duplica la nota? | No es decisión: se **mide con Contabilidad** antes de R1. Si duplica, R1 no sale. ✅ Cerrada el 2026-12-11: no llega (§8.7 punto 4) |
| D9 | ¿Qué entra a Kepler como nota de crédito? | **(1)** La nota del proveedor entra sólo desde el XML del SAT, y la escribe la Suite (R1–R5). **(2)** Lo que no es nota —dejar en cero una factura capturada dos veces o de mercancía del CEDIS, ajustar centavos— usa un concepto propio en Kepler y no cuenta como nota (ECA.10 lo deja fuera). El concepto lo da de alta en Kepler quien lo administra; la Suite no lo crea. **(3)** El descuento que Cuentas por pagar toma al pagar (pronto pago y comerciales en %) se sigue tomando, como **provisional**: queda «por documentar» y la Suite lo concilia contra el XML del proveedor, mostrando la diferencia (R6). Se descarta la versión estricta (pagar completo y descontar hasta que llegue el XML) porque cambia la caja y el trato con los proveedores. **(4)** Se completa el RFC de las 26 claves de proveedor que no lo tienen (C0, sin esperar). ✅ Validada por Edgar el 2026-12-11 |

### 8.6 Rebanadas y pruebas

| Rebanada | Qué | Primero lo usa | Pruebas |
|---|---|---|---|
| R0 | Decodificar la X-D-55 contra las capturadas a mano; medir D8; medir cómo queda la devolución en Kepler (D2); ensayo con ROLLBACK en una copia de la base de la 00 | — (no escribe) | el ensayo arma la misma X-D-55 que una persona capturó, columna por columna |
| R1 | «Aplicar en Kepler» en notas 01 sobre facturas **abiertas** sin nota interna, sucursal 00, una por una | Cuentas por pagar de la 00 | escritor contra base Kepler de pruebas (Docker) con plantilla real; **idempotencia por UUID** (se busca en la referencia antes y después, como el pago busca la suya); doble clic; base que se cae a media escritura (queda «incierta» para una persona, como el pago); simulacro con 3 notas reales en la copia |
| R2 | Con nota interna: la persona la da de baja en Kepler, la Suite lo ve y habilita aplicar | la misma persona | caso de §8.3 en la copia |
| R3 | Facturas ya pagadas (D5) | la misma, con Tesorería | la siguiente factura y el pago ya armado en el Calendario |
| R4 | La bandeja del día: lo que llegó hoy, en orden, con «Aplicar» | la misma | un día completo simulado |
| R5 | Devoluciones (relación 03): la persona elige la devolución de Kepler que cuadra con la nota y confirma «¿escribirla en Kepler?» (D2 negociada) | la misma | depende de lo que mida R0: qué documento es la devolución y si mueve inventario |
| R6 | Descuentos por documentar (D9, validada por Edgar el 2026-12-11): el descuento tomado al pagar queda provisional; cuando llega el XML del proveedor sobre esa factura, la Suite lo pone al lado, muestra la diferencia y la persona aplica la del SAT (D3) | la misma, con Tesorería | las 296 de §8.7 punto 7 como casos de prueba; un descuento sin XML pasado el plazo queda a la vista y nunca se da por documentado; el plazo es un dato con dueño (Cuentas por pagar), no un número en el código (ley 5) |

### 8.7 R0 — la `X-D-55` descifrada (2026-12-11, prod sólo lectura, sin escribir en Kepler)

Universo: las **380** `X-D-55` capturadas a mano en la 00 desde el 2026-08-01, sin canceladas (14 usuarios), contra los
**7,494** `X-D-26` del mismo periodo. Guiones de sólo lectura fuera del repo (llevan datos reales).

| Tabla | Qué lleva la nota | Medido | Contra el pago `X-D-26` |
|---|---|---|---|
| `kdm1` | `c31 = 'Not'`, `c63 = 'XD5501-'`; `c16 = c42` = total con impuestos; `c14` IVA (≠ 0 en 2); `c15` IEPS (≠ 0 en 265); `c45`, `c48`, `c81`–`c86` vacíos; `c22` RFC (vacío en 134); `c17` días de crédito | 380 de 380 | sin cuenta de tesorería ni banco; el IEPS va en `c15`, no en `c84` |
| `kdxe` (`c3 = 'D'`) | `c11 = c17` = total; `c13` IVA; `c14` IEPS (= `kdm1.c15`); `c16` = `kdm1.c11`; `c18` = `kdm1.c12`; `c20 = 0` | 380 de 380 (`c20 = 0` en 378) | igual que el pago |
| `kdxf` | una aplicación por factura, `c4 = 55`, `c5 = 1`, contra `20-1` (compra; 2 contra `10-1`, gasto); la suma es el total; `c10 = c11` | 380 de 380; 296 a una factura, 84 a varias (hasta 15) | igual que el pago |
| `kdm5` | un renglón por factura (`A-20-1`), con la referencia de la factura | 380 de 380 | igual que el pago |
| `kdm6` | ninguno: la nota no lleva productos | 0 | — |
| póliza `kdc2AAMM` | tipo **D**: `201` cargo por factura (suman el total) · `122-002` = IEPS · `513` abono = total − IEPS − IVA. ⚠️ **Dos formas conviven** (noviembre, 69 notas): **A** (40) con `c23` vacío y el IEPS como **abono** a `122-002`; **B** (29) con `c23 = '0'` y el IEPS como **cargo**. No las explica el usuario, el concepto ni la fecha | 342, 340 y 319 de 390; **24 descuadradas en el propio Kepler** (6 %), ninguna por IVA | el pago es tipo **E** con `201`/`102` |
| `kdxg`, `kdc126` | acumulados del acreedor y de las cuentas | ⬜ el ODS no los replica por documento: se miden con la foto de contadores (`ops/prod/ensayo-pago-kepler`) durante una captura real | el pago los mueve |

**Lo que cambia la ficha:**

1. ⛔ **El UUID no cabe en la referencia.** `kdm1.c11`, `kdxe.c16` y `kdm5.c14` son `varchar(20)`; el UUID tiene 36. Hoy
   la referencia es un código interno (`DC-0CEDIS`, `DMKT-00`), el folio de la factura del proveedor (`F-…`) o va
   vacía (24). Kepler no guarda UUID en ningún campo de `kdm1` (0 en los documentos de noviembre de la 00), y `c26`
   no sirve: Kepler mismo escribe ahí («(autorizado por ultima vez)»). **Decisión técnica (cumple D4: la nota lleva el
   UUID):** la referencia (`c11`) lleva la serie y el folio de la nota del SAT (≤ 20, recortado) y las observaciones
   (`c24`, `varchar(60)`) llevan `UUID <uuid>` (41 caracteres). La Suite busca su propia nota antes y después de
   escribir por `c67 = 'SUITE'` + acreedor + `c24` con el UUID, y el motor de ECA.10 casará por ese UUID antes que
   por importe.
2. **El concepto (`c12`) lo elige una persona** y el SAT no lo dice: D-001 mercadotecnia, D-002 pronto pago, D-003
   logísticos, D-004 comercial o el de la compra (C-001…); sólo 118 de 380 llevan el concepto de su factura. En R1,
   «Aplicar en Kepler» pide el concepto, sugerido con el último que se usó para ese proveedor (cabe en D1: la persona
   aprueba nota por nota).
3. **La fecha (D4) ya es la práctica:** `c9` es la fecha de captura sólo en 117 de 380; las personas ponen la de la nota.
4. **D8, lo que dicen los datos:** de 548 `X-D-55` de la 00 (junio a octubre), **1** casa en importe con un movimiento
   de ContPAQi en cuentas `212` (−20 a +45 días; control con +$1.37: 0), y ese uno es un pago; **ningún** concepto ni
   referencia de ContPAQi 2026 nombra un documento de Kepler. Las pólizas de Kepler no llegan a ContPAQi, y la nota que
   escriba la Suite es el mismo documento que hoy se captura a mano. ✅ **D8 cerrada (2026-12-11):** Francisco confirma
   que ContPAQi registra las notas **sólo desde el XML del SAT**, y la réplica lo muestra: de las notas de crédito
   recibidas en 2026, 1,843 tienen póliza en ContPAQi ligada por UUID (`ct_asoccfdis.guidref` → renglón de póliza), y
   1,841 viven dentro de la póliza de **Egresos** del pago, no en una póliza propia.
   ✅ **La forma de la póliza, medida contra ContPAQi (2026-12-11): el IEPS de la nota va como ABONO (forma A).** En
   ContPAQi, de las 1,477 notas de 2026 con IEPS, 1,475 lo abonan a «IEPS acreditable» y 2 a «IEPS por acreditar»;
   **0 lo cargan**. Control del signo: en las facturas el mismo IEPS acreditable va de cargo (3,316 de 3,317
   renglones) y la cuenta del proveedor de cargo al pagarse. En Kepler, `122-002` es el hermano de `122-001` (IVA
   acreditable). Las dos formas de noviembre cuadran (69 de 69), pero la **B** cuadra por compensación: `201` = total,
   IEPS de **cargo** a `122-002` y `513` = total **+** IEPS − IVA (18 de 18 notas B con IEPS), contra `513` = total −
   IEPS − IVA de la A (40 de 40). O sea que la B **suma** el IEPS al acreditable en vez de restarlo, y deja `122-002` y
   `513` con 2 × IEPS de diferencia por nota. Como las pólizas de Kepler no llegan a ContPAQi (D8), el error se queda en
   los saldos de Kepler y no en la declaración. **La Suite arma la forma A.**
5. **D2, las devoluciones:** en Kepler la devolución es la `X-D-40` («Dev», en cuentas por pagar, sin productos; 180 en
   las nueve sucursales desde agosto); la `X-D-30` («Salida por devolución») no se usó desde agosto. De las 44 notas 03
   que Kepler no tiene: **8** casan en importe con una `X-D-40` del mismo proveedor (±60 días, ±$1) aplicada a otra
   factura, **23** tienen una `X-D-40` de otro importe y **13** no tienen ninguna. → R5: si la devolución ya está, la
   persona sólo la liga; si no, se escribe una `X-D-40` (se descifra en R5 como aquí la 55).
6. **Insumo para D9 («la nota entra sólo desde el XML del SAT», propuesta de Francisco el 2026-12-11), en medición.** De
   las `X-D-55` de 2026 (enero a noviembre, nueve sucursales) con concepto, sólo el 20 % casa con una nota del SAT del
   mismo proveedor por el mismo importe (placebo: 1 %); por proveedor y mes, el SAT cubre el 41.5 % del importe. Las
   **215 sin concepto** no son notas comerciales: 178 son de un solo usuario de Cuentas por pagar (99 % del importe;
   121 con fecha del 30 de septiembre, en las siete sucursales) y **cada una salda facturas de compra completas**
   que no tenían otro pago (1,588 aplicaciones). Las facturas que saldan son de tres clases:
   - la **propia empresa** como acreedor (la misma clave en las siete sucursales, con el RFC de la empresa), o sea
     mercancía del CEDIS registrada en la sucursal como compra, sin CFDI: 531 aplicaciones, la mitad del importe;
   - la factura de un proveedor **capturada dos veces**, en la sucursal y en el CEDIS, donde la copia del CEDIS es la
     que se pagó: 751 aplicaciones, la cuarta parte; otras 130 tienen la gemela en otra sucursal;
   - **sin gemela**: 162 de 69 proveedores, 60 de ellas con su factura vigente en el SAT. Es el residuo que Cuentas por
     pagar tiene que explicar.

   O sea que la `X-D-55` también se usa para cancelar lo que no debía quedar por pagar. Una regla «sólo desde el XML»
   tiene que dejarles otro camino (otro concepto u otro documento) o atacar las causas: la mercancía interna capturada
   como compra y la doble captura (que la liga factura↔UUID de RE.101 detectaría).
7. **Las 1,698 `X-D-55` de 2026 con concepto**, en categorías que no se traslapan. Cada nota se cruza con el SAT de
   dos formas, y las dos con placebo: por importe, asignando cada nota a una sola del SAT, y por **la misma factura**
   (la nota del SAT dice en su `CfdiRelacionado` a qué factura se relaciona).

   | Categoría | Notas | % del importe | Qué es |
   |---|---:|---:|---|
   | Casa con una nota del SAT (una a una, o varias del mismo día que suman) | 417 | 16 % | ya es la regla de D9 (placebo: 21) |
   | Ajuste de centavos (< 0.05 % de su factura, mediana de 41 centavos) | 130 | 0 % | cierra el redondeo de una factura |
   | Salda la factura completa | 86 | 25 % | cancela una factura, como las del punto 6 |
   | El proveedor no tiene RFC en el mapa de proveedores | 199 | 10 % | 26 claves sin RFC: hueco de C0 que se arregla en el mapa |
   | Descuento en % sobre la factura, de proveedores que **sí** timbran notas | 781 | 46 % | 69 proveedores; ver abajo |
   | Descuento en % sobre la factura, de proveedores que no timbran notas | 85 | 3 % | 27 proveedores |

   Los descuentos se calculan en Kepler como un porcentaje de la factura: 4.9, 3, 9, 2 y 5 % son los más repetidos, y
   4 de cada 10 se capturan el mismo día que el pago de esa factura. De las 781 de proveedores que timbran, al
   buscarlas por la misma factura:
   - **75** sí tienen detrás notas del SAT que suman lo mismo, así que en realidad casan;
   - **296** tienen sobre esa factura una nota del SAT, **libre** (ninguna nota de Kepler la tiene), por **otro
     importe**, casi siempre mayor (mediana 1.4 veces; mayor en 234 de 296). Es el caso de D3: Kepler lleva el
     descuento que calculó Cuentas por pagar y el proveedor documentó otra cosa;
   - **161** son facturas que están en el SAT sin ninguna nota relacionada;
   - **245** no se pudieron ligar con su factura en el SAT por importe y fecha.

   Lo que se descartó, con su control: que la empresa le facture al proveedor y lo descuente (0 notas); una
   tolerancia de ±2 % o una fecha amplia (el placebo empata); que el SAT las cubra por mes (con el SAT corrido seis
   meses, el control también cubre el 71 %).

8. **El armador de la `X-D-55` (C1, 2026-12-11):** [`nota-kepler.armador.ts`](../../../libs/finance/src/lib/creditor-statements/nota-kepler.armador.ts),
   funciones puras con 28 pruebas; dos versiones rotas a propósito salen en rojo por la aserción (el IEPS de cargo
   como la forma B: 4 pruebas; sin el freno de D6: 1). **Contra las 380 capturadas, columna por columna** (guion de
   sólo lectura fuera del repo; las columnas que la Suite decide distinto —quién capturó, RFC, observaciones— no se
   comparan): arma 370; las 10 que no arma son 8 sin concepto y 2 de acreedores de gasto (`G…`). En las 370, `kdm1`
   (13 columnas), `kdxe` (10), `kdxf` (10 por aplicación) y `kdm5` (13 por renglón) salen iguales, salvo lo que es
   del propio Kepler: 2 notas aplicadas completas que guardan saldo, 2 con un renglón `kdm5` de menos, 20 aplicaciones
   que la persona fechó después del documento (⚠️ corregido en §8.15: no las fechó la persona, Kepler les pone la
   fecha de la factura cuando es posterior a la nota) y 7 referencias de factura escritas a mano donde la factura no la
   tiene. **La póliza**, en las 208 de forma A: misma secuencia de cuentas en 208 y mismos importes en 188; las 20
   restantes son las que Kepler descuadró (su `513` no es total − IEPS − IVA; el armador cuadra siempre).
   Lo que la comparación enseñó y el armador ya hace:
   - **La forma A tiene firma propia** (213 pólizas, 962 renglones): `c9 = 0` en 962 de 962 (la B y el pago lo
     traen igual al importe), `c23` vacío, `c40 = '0'` y la **fecha de captura** (`kdm1.c68`) en 213 de 213 (la B usa
     la del documento en 164 de 164).
   - Si la nota va sin referencia, el cargo `201` lleva la de su factura y los abonos van vacíos (25 de 25).
   - `c82` es el IVA sin redondear (las 2 notas con IVA); `c81` y `c84` van en cero (380 de 380). ⚠️ Corregido en
     §8.15: van **vacíos**; la comparación leía «» como cero.
   - ⚠️ **D4, acotada por lo medido:** como la póliza de la forma A lleva la fecha de captura y en las 213 documento y
     póliza caen en el mismo mes, «periodo abierto» es además **el mes en curso**: una nota timbrada el mes pasado
     lleva la fecha de hoy. Hoy 70 de las 380 se capturaron en un mes posterior al de su fecha (ninguna con la forma A).
     Es la lectura conservadora de D4; si Edgar quiere la fecha del timbrado en un mes anterior, hace falta otra
     póliza que ninguna persona escribió.
   - ⬜ **No medido**, y el armador lo dice en `avisos`: qué acumulados (`kdxg`, `kdc126`) mueve una nota (✅ medido
     el 2026-12-13, §8.15); la póliza de forma A sin IEPS (no hay ninguna capturada; las cuentas son las de las 114 sin IEPS de la forma B); la nota con
     IVA (2 casos).

**Lo que sigue en R0** (desde la máquina de Francisco no hay acceso a `md`: la foto de los 360 contadores y el ensayo
con `ROLLBACK` los corre quien tenga ese acceso; mientras, una foto del ODS antes y después de una captura real mide
`kdxg` y `kdc126`, que sí se replican): la foto del ODS durante la captura de las dos notas del caso de §8.3, y el ensayo con
`ROLLBACK` desde `md` con la foto de contadores (la única forma de ver `kdxg`, `kdc126` y cualquier otra tabla que el
ODS no replica). ➡️ **Al 2026-12-13:** los acumulados se midieron en el ODS sin esperar la captura, y el escritor ya
pasó el ensayo en una copia de la 00 (§8.15). Falta el ensayo desde `md`.

### 8.8 La ficha de D9 y de R6 (2026-12-11)

```
FICHA: D9 — qué cuenta como nota de crédito en Kepler (y R6, descuentos por documentar)
1. Acto:       que ninguna X-D-55 de proveedor cuente como nota sin el XML del SAT que la respalda.
2. Quién:      Cuentas por pagar de CEDIS, que captura las X-D-55 (14 usuarios desde agosto) y usaría «por
               documentar» · Tesorería, que toma el descuento al pagar en el Calendario · Compras, que declara
               en «Costo contra la OC» qué proveedor da descuento al pago · Contabilidad, dueña de la pregunta
               fiscal · quien administra Kepler, que da de alta el concepto propio. Escritorio, en oficina.
3. Cuándo:     sin evento con gente a la vez ni veda. Llegan de 10 a 27 notas por día. Edgar validó D9 el
               2026-12-11; la fecha de R6.1 está por comprometerse.
4. Tamaño:     grande. Dos papeles o más: sí (cinco). Maneja dinero: sí (descuentos). Cambia una regla que otra
               pieza lee: sí (qué cuenta como nota, para el motor de ECA.10; el mapa de RFC, para Pagos). Tres
               papeles o más: sí. Evento con gente a la vez: no. R6.1, sola, no escribe en Kepler.
5. Datos:      la X-D-55 en kepler_ods.kdm1 (c4 = 55), su aplicación en kdxf y la factura en kdxe (20-1 y
               10-1); pesos con impuestos, el dólar con el tipo de cambio del CFDI. La nota del SAT en
               fiscal.cfdis (recibidas, tipo E) y a qué factura va, por el CfdiRelacionado de su XML; esa factura
               (tipo I) se liga a la de Kepler por RFC, importe ±$1 y fecha ±10 días (placebo +$37.13: 0). El
               proveedor por analytics.v_supplier_rfc (gana el RFC que resuelve el nombre contra el SAT; si no,
               el de Kepler, kdxd.c10): 26 claves no tienen RFC. El descuento al pagar en los renglones de
               descuento del Calendario (PGP.101) y en los descuentos declarados de «Costo contra la OC» (RE.93).
               Testigo: el XML del SAT, y cada cruce con su placebo. ⬜ No medido: cuántas X-D-55 en % salen de
               un descuento capturado en el Calendario.
6. Heredado:   el motor de ECA.10 y la pestaña «Notas del SAT sin Kepler» miran desde el SAT; R6 es la misma
               liga vista desde Kepler, así que se extiende ese motor y no se hace otro (ley 9). Ese motor cuenta
               como «nota de Kepler» a toda X-D-55, incluida la que deja en cero una factura: puede casarla por
               error con una del SAT, y el punto 2 de D9 la saca. El Calendario captura el «Descuento al pagar» con
               renglones y su ventana de pronto pago (sqlVentanaProntoPago); el escritor del pago (X-D-26, ADR-092)
               no escribe ese descuento: la X-D-55 la captura una persona a mano, 4 de cada 10 el mismo día.
               «Costo contra la OC» declara payment_discount por proveedor y factor (RE.93: 3 % y 2 % en cascada
               son el 4.9 %, el porcentaje que más se repite). ECA.8 avisa en el Calendario cuando una nota mueve
               una factura. RE.101 (factura capturada ↔ UUID) espera el «sí» de Edgar; sin ella, una parte de las
               notas no se liga con su factura del SAT. El catálogo de conceptos es de Kepler: la Suite no lo toca.
7. Decisiones: D9 ✅ validada por Edgar en la tarjeta (2026-12-11). Las que salen de ella, todavía propuestas:
               · D9.a ¿cuánto espera un descuento antes de volverse alerta? Dato con dueño (Cuentas por pagar);
                 propuesta: el percentil 90 del atraso de las notas que sí casan, medido en R6.1.
               · D9.b si el SAT trae otro importe, ¿cuál vale? Propuesta: el del SAT, como dice D3; la diferencia se
                 aplica por R2.
               · D9.c el concepto propio: propuesta, dos (dejar en cero una factura; ajuste de centavos), para que
                 se cuenten por separado.
               · D9.d ¿hasta cuánto es «centavos»? Dato con dueño (Cuentas por pagar); propuesta: $1 por factura.
               Pregunta para Contabilidad, no de Edgar: si se paga con descuento y el proveedor no timbra la nota,
               ¿cómo queda el IVA y el IEPS acreditable?
               Lo que esto no resuelve: obligar al proveedor a timbrar; la mercancía del CEDIS que entra a la
               sucursal como compra (es un proceso de traspasos, de otra fase); la doble captura (RE.101); las 162
               facturas de la limpieza sin explicación (pregunta a Cuentas por pagar).
8. Rebanadas:  R6.0 (C0, no espera): el RFC de las 26 claves, en su fuente (el RFC del acreedor en Kepler o el
               nombre que el mapa no logra casar), sin copia en la Suite, y volver a medir.
               R6.1 «Por documentar», sólo lectura, dentro de la pestaña de ECA.10: cada X-D-55 de proveedor con
               su estado (documentada · el SAT dice otro importe · sin nota del SAT · factura sin ligar · no es
               nota). La usa primero Cuentas por pagar de CEDIS. Como no escribe, puede ir antes que R1.
               R6.2 el concepto propio fuera de la cuenta, cuando Kepler lo tenga y Cuentas por pagar lo use.
               R6.3 la diferencia se aplica por R2 (D3): no hay escritor nuevo.
9. Pruebas:    el valor esperado sale de lo medido hoy (§8.7 punto 7: las que casan por factura, las de otro
               importe, las que no tienen nota y las que no se ligan), cada categoría con su placebo, que tiene
               que dar cero. Contra base real, con el rol de la app y RLS. Negativas: una X-D-55 con el concepto
               propio no aparece «por documentar»; una nota del SAT cancelada no documenta nada. Escala: el año
               completo de las nueve sucursales, con el tiempo medido. Simulacro: Cuentas por pagar de CEDIS
               revisa noviembre completo en la vista y confirma 20 casos contra sus papeles antes de anunciarla;
               la fecha está por fijarse (D9 ya validada).
```

### 8.9 R6.0 — el RFC de los proveedores que no lo tienen (2026-12-11, prod sólo lectura)

Universo: los acreedores de una `X-D-55` de 2026 con concepto que no tienen RFC en `analytics.v_supplier_rfc`. Son
**45 acreedores** (60 claves por sucursal, 245 notas). Las «26 claves» de §8.7 punto 7 eran sólo las de las notas que
caían en esa categoría; las demás notas de esos proveedores ya habían salido como centavos o factura completa.

**Por qué no resuelven:** en 56 de las 60 claves, Kepler no tiene RFC en la ficha del acreedor y el nombre no resuelve
en el catálogo de proveedores de ContPAQi. En 54 el nombre no está; en 2 sí está, pero con dos RFC que difieren en un
carácter, y la vista no elige. El motivo de la vista dice «no aparece» también en esas 2: es un rótulo que no dice la
verdad (`AUD-DAT.42`). En las otras 4, Kepler tiene un RFC mal escrito (con guiones, o con un
carácter de más o de menos) y el nombre tampoco resuelve. La otra fuente por nombre, el emisor de los CFDI recibidos,
está apagada en el mapa por costo (PGP.27).

**Qué RFC las respalda.** Cada factura de compra de Kepler del acreedor (`20-1`, desde julio de 2025) se cruzó con los
CFDI de ingreso recibidos por total ±$1 y fecha ±10 días, y se contó qué RFC emisor se repite. Control: el mismo cruce
con el total corrido +$37.13.

| Clase | Acreedores | Notas | Qué hacer |
|---|---:|---:|---|
| RFC confirmado por sus facturas (≥ 5 facturas y ≥ 40 % de las suyas casan con un CFDI de ese RFC; control ≤ 20 %) | 9 | 125 | capturarlo en Kepler. En 3, corrige un RFC mal escrito; en 1, ContPAQi tiene su nombre con dos RFC y Kepler lo desempata |
| Sin evidencia (sus facturas no casan con ningún CFDI, o casan menos que el control) | 24 | 98 | pedir el RFC al proveedor, o confirmar que no factura |
| Sucursales propias como acreedor (`TI…`) | 8 | 18 | no son proveedores: D9 punto 2 |
| Acreedores de gasto (`G…`) y una nota sin clave | 4 | 4 | no son notas de proveedor |

En los 9 confirmados, el control dio **0 votos** para el RFC propuesto en los 9. Un emisor muy frecuente aparece en
el control de casi todos (hasta 21 de 983 facturas). Es ruido, y la regla del 40 % lo deja fuera. Dos de los 9 llevan
en el nombre «INHABILITADO» o «NO USAR»; la lista pide confirmar a qué proveedor corresponden antes de capturar.

**La corrección va en su fuente:** la ficha del acreedor en Kepler (`kdxd.c10`), en cada sucursal donde falta. La
captura quien administra Kepler, con la acción normal de Kepler. La Suite la lee por el ODS y el mapa la toma sola:
cuando el nombre no resuelve, gana Kepler si tiene forma de RFC, y los 9 propuestos la tienen. Sin copia en la Suite,
sin importer y sin código. La lista, con nombres y RFC, vive fuera del repo (es público) y se entregó a Francisco.
**Volver a medir** con el mismo guion después de la captura: los 9 confirmados tienen que salir con `fuente = kepler`
y sus 125 notas tienen que dejar la clase «sin RFC» de §8.7 punto 7.

### 8.10 R6.1 — «Por documentar», C1 y C2 (2026-12-11, prod sólo lectura)

**Qué se construyó.** Es la liga de ECA.10 vista desde Kepler, en el mismo motor (ley 9):

- **C1**, `notas-por-documentar.engine.ts`. El motor de ECA.10 ahora expone su cruce (`cruzarNotasSat`: las parejas
  CFDI ↔ factura de Kepler, las facturas usadas, el factor aprendido y los grupos con sus facturas). La pestaña sigue
  igual: `clasificarNotasSat` devuelve lo mismo que antes. Encima va una **segunda vuelta** con las mismas reglas
  (`paresDeFactura`, `paresPorFactor`, `emparejar`). Toma las facturas de Kepler que la primera vuelta dejó sin pareja
  y las cruza contra los CFDI de ingreso que ninguna nota relaciona. No toca la primera vuelta: sólo dice si la
  factura está en el SAT. El estado de cada `X-D-55` es el primero que aplica:
  1. no es nota: sin concepto, acreedor que no empieza con `C`, la propia empresa (RFC de `fiscal.issuer_config`) o
     el concepto propio;
  2. documentada por UUID (lo que escribirá la Suite, R1);
  3. documentada por factura: los grupos `A*`, o una nota del SAT sobre sus facturas con su importe (uno a uno);
  4. otro importe;
  5. salda la factura;
  6. sin RFC;
  7. sin nota del SAT;
  8. factura sin ligar.
- **C2**, `GET /finance/sat-credit-notes/kepler-notes?date_from=&refresh=`. Usa el permiso de la pestaña
  (`FINANCE_PAYMENTS_VER`). Su lectura se guarda aparte, 3 minutos, y las lecturas que llegan a la vez esperan la
  misma. Las notas del SAT se leen desde 90 días antes: la nota puede llegar antes que su captura en Kepler. Sólo lee.

**Equivalencia con ECA.10.** La salida de la pestaña, antes y después del cambio al motor, es idéntica sobre el año
de prod (2,639 notas del SAT, 742 grupos).

**Lo medido.** Un año, las nueve sucursales, 2,043 `X-D-55`. La lectura tarda ≈ 2.6 s y el motor 0.3 s. La
respuesta pesa 1.95 MB, que comprimida son 295 KB.

| Estado | Notas | |
|---|---:|---|
| Otro importe | 269 | el SAT tiene notas sobre sus facturas y ninguna es la suya |
| Sin nota del SAT | 321 | todas sus facturas casan con un CFDI de ingreso |
| Factura sin ligar | 177 | |
| Sin RFC | 211 | baja con la captura de R6.0 (§8.9) |
| Salda la factura | 81 | |
| Documentada | 711 | todas por factura; por UUID, 0 (la Suite todavía no escribe) |
| No es nota | 273 | 215 sin concepto, 58 de acreedores que no son proveedores, 0 de la propia empresa |

En 29 notas viaja una nota del SAT «probable», la pareja sólo por importe. No documenta.

**Los placebos.** Cada cruce se corrió con el dato corrido, y tiene que caer:

| Cruce | Real | Placebo |
|---|---:|---:|
| CFDI de ingreso ↔ factura de Kepler por total (CFDI +$37.13) | 274 | 0 (la forma folio recoge las mismas facturas) |
| … por folio (cola de la referencia de Kepler +7) | 42 | 0 |
| Documentadas (`X-D-55` y lo aplicado en Kepler +máx($5, 1 %)) | 711 | 10 (8 por neto `A2`/`A3`, 2 coincidencias) |
| Pareja sólo por importe (clase `B`), corrida más allá de la tolerancia | ~45 | 8 a 13 |

El placebo de la clase `B` no cae a cero. Por eso B no documenta: viaja como `sat_probable` (decisión R6.1-a, abajo).

**Contra el testigo de §8.7 punto 7** (las 1,698 con concepto):

| Categoría del testigo | Cómo sale en R6.1 |
|---|---|
| Casa con el SAT | 361 documentada · 23 otro importe · 20 sin nota · 13 sin ligar |
| Salda la factura completa | 77 de 86 |
| Sin RFC en el mapa | 199 de 199 |
| Descuento en %, con nota del SAT del mismo importe | 62 de 71 documentada |
| Descuento en %, con nota del SAT de otro importe | 175 documentada · 132 otro importe. En 105 de las 175, la factura tiene otras notas de Kepler y el grupo suma igual |
| Descuento en %, nota del SAT no encontrada | 67 documentada · 86 otro importe (casi todas por la forma folio) · 30 sin nota · 62 sin ligar |
| Descuento en %, sin nota del SAT | 144 de 150 |
| Factura no encontrada | 66 de 76 sin ligar |
| Centavos | 83 en «sin nota del SAT». No se separan (D9.d); como la lista ordena por dinero, las 67 de menos de $1 quedan al final |

**Decisiones de R6.1** (de diseño; las tomó Claude y las anuncia):

- **R6.1-a.** La pareja sólo por importe no documenta. La ficha de D9 pide que un descuento sin XML nunca se dé por
  documentado, y el placebo de B no cae. Viaja como «probable» para que una persona la confirme.
- **R6.1-b.** Si el grupo de su factura no cuadra, la `X-D-55` se documenta cuando una nota del SAT sobre esas
  facturas tiene su importe (con la tolerancia de ECA.10). Se reparte uno a uno, por la fecha más cercana: dos notas
  de Kepler no se documentan con la misma nota del SAT.
- **R6.1-c.** La lista ordena primero lo que espera una decisión (otro importe, sin nota, sin ligar, sin RFC) y deja
  al final lo resuelto. Dentro de cada estado va primero el dinero.
- **R6.1-d.** Ni el plazo (D9.a) ni los centavos (D9.d) se escriben en el código: son datos con dueño por decidir
  (ley 5). Cada nota viaja con su edad en días.

**Insumo para D9.a.** El atraso de la `X-D-55` contra su nota del SAT, en las documentadas: percentil 10 −29 días,
mediana −2, percentil 90 21. La propuesta de la ficha («el percentil 90 de las que sí casan») da **21 días**. Las
notas por documentar tienen una edad mediana de 155 días, y el percentil 90 es de 301.

**Pruebas.**

- El spec del motor tiene 16 casos, uno por estado, cada uno con su negativa. Los 32 de ECA.10 siguen verdes. El
  mutante de la guarda de la segunda vuelta da rojo.
- La prueba contra base real es `database/tests/test-newdb-eca11-por-documentar.js`. Corre el servicio real, como
  `app_runtime` y con RLS, y cubre:
  - los estados, con las negativas de la nota cancelada ante el SAT y de la `X-D-55` cancelada en `kdm1`;
  - la lectura guardada;
  - que otro tenant no vea el SAT ni el emisor de éste.

  Sobre una base armada como la del CI, da **28 ✓ · 0 ✗**, también con `TZ=UTC`. La de ECA.10, sobre la misma
  base, da 54 ✓ · 0 ✗. Sus negativas, con el código roto a propósito:
  - sin el filtro de las notas canceladas ante el SAT: 3 rojas;
  - sin excluir las `X-D-55` canceladas en `kdm1`: 1 roja;
  - el aislamiento entre tenants tiene dos capas, el filtro explícito y RLS. Cada una sola alcanza (con cualquiera de
    las dos, verde); sin ninguna, roja.

  La prueba encontró además que el servicio lanzaba el 400 sin pasar por la promesa (`porDocumentar` no era
  `async`), y se corrigió.
- ⬜ No cubierto: el concepto propio. No existe en Kepler; entra con R6.2, y su negativa vive en el spec.

**Sigue:**

- C3, la vista dentro de la pestaña, con la skill `diseno`.
- C4, el simulacro: Cuentas por pagar de CEDIS revisa noviembre y confirma 20 casos contra sus papeles.
- D9.a y D9.d, para Cuentas por pagar.

### 8.11 R6.1 C3 — la vista «Por documentar», antes de la plantilla (skill `diseno` §0a, 2026-12-11)

1. **Propósito.** El acto que cierra: *que cada descuento capturado en Kepler tenga detrás la nota timbrada del
   proveedor* (D9). La frase: **«¿qué nota de crédito de Kepler no tiene su nota del SAT?»** Lo que se hace con cada
   una pasa fuera de la Suite: pedirla al proveedor, corregir en Kepler o capturar el RFC.
2. **Quién entra.** Primero Cuentas por pagar de CEDIS, que captura las `X-D-55`. Ven quienes ven la pestaña
   (`FINANCE_PAYMENTS_VER`, ya repartido; no cambia el acceso de nadie). Lo medido en `ui_usage` (30 días):
   - la pestaña «Notas del SAT»: 21 lecturas en 6 días (dirección y finanzas);
   - las notas por acreedor dentro del estado de cuenta: 198 (compras, contabilidad, dirección, finanzas).
   Es de escritorio. Tipo: **`bandeja`**: viene a despachar pendientes, aunque la acción ocurra en Kepler o con el
   proveedor.
3. **El estado real** (§8.10). En un año, 978 de 2,043 notas están por documentar: 269 otro importe, 321 sin nota,
   177 sin ligar y 211 sin RFC. Su edad mediana es de 155 días. 29 tienen una nota del SAT probable. ⭐ Lo primero que
   ve la persona es cuántas le tocan y cuál es la de más dinero.
4. **Nivel 0, en este orden.**
   - (a) El veredicto en una oración: de cuántas notas de Kepler, cuántas no tienen su nota del SAT, por cuánto (con
     impuestos), cuántas sí y cuántas tienen una probable.
   - (b) Tres cifras: por documentar · documentadas · probables por confirmar.
   - (c) La lista por documentar, en el orden del motor (otro importe, sin nota, sin ligar, sin RFC) y dentro, el
     dinero primero. Un solo gesto por fila: abrir su detalle.
5. **Qué no ve.**

   | Pieza | Decisión | Por qué |
   |---|---|---|
   | Las resueltas (documentadas, saldan la factura, no son nota) | a un clic, en «Resueltas», con su conteo | bandeja: lo resuelto no ocupa la lista |
   | La clase de ECA.10 (A1, C1…) y la forma del cruce | en el detalle, en palabras | jerga |
   | El plazo (D9.a) y los centavos (D9.d) | no se pintan: viaja la edad en días, sin color | son datos con dueño por decidir (ley 5) |
   | Qué importe vale cuando difieren (D9.b) | no se dice: se muestran los dos | sigue como propuesta |

6. **El mapa de desglose.**

   | Cifra | Dónde se abre | Qué contiene | De dónde sale |
   |---|---|---|---|
   | Por documentar y cada estado | la lista, con el filtro de ese estado | sus notas | `GET /finance/sat-credit-notes/kepler-notes` |
   | La fila | side-peek | la nota de Kepler (sucursal, folio, fecha, concepto, referencia, quién capturó, edad); cada factura con su importe, lo aplicado y su CFDI; las notas del SAT que la respaldan o que difieren, con UUID copiable; la probable | el mismo GET |
   | El proveedor | otra pantalla | su estado de cuenta (`?acreedor=<clave>`) | `GET /finance/creditor-statements/:codigo` |
   | Documentadas | la lista en «Resueltas» | las notas con su nota del SAT | el mismo GET |

7. **Accesibilidad.**
   - Todo está a un clic.
   - Se busca por proveedor, clave, RFC, folio de la nota o de la factura, referencia, concepto y UUID
     (`coincideBusqueda`).
   - La sucursal va con su nombre (`| sucursal`).
   - Con teclado, la fila se abre con Enter.
   - El estado va en palabras (`p-tag` con texto), nunca sólo color.
   - ⭐ **El documento fuente:** la nota de Kepler se ubica por sucursal y folio; la del SAT, por su UUID (copiable)
     y su serie-folio. El PDF o el XML no se ven desde aquí: se declara al pie.
8. **Ligas con otros procesos.** Viene de Kepler (la captura de Cuentas por pagar) y del SAT por ContPAQi. Va a tres
   lugares:
   - el proveedor: pedirle la nota;
   - Kepler: corregir, o capturar el RFC (R6.0);
   - el estado de cuenta del acreedor, con liga.
   Desde la pestaña «Notas del SAT» se llega con una liga, y se vuelve con otra.
9. **¿Le toca a esta pantalla?** Sí. Es la misma liga de la pestaña, vista desde Kepler, y otra pregunta. Por eso es
   su propia subpágina dentro de la pestaña (`/finanzas/notas-sat/kepler`), como «Consulta históricos» dentro de
   Existencia. No se pliega dentro de la otra lista. Capturar o cancelar es de Kepler (D3).
10. **La maqueta.**

    ```
    ← Notas del SAT
    Notas de Kepler por documentar (?)                              [hace 1 min] [↻]
    [Estado de cuenta] [Cuadre y deuda] [Cuentas por pagar] [Anticipos] [Notas del SAT]
    De 2,043 notas de crédito capturadas en Kepler desde el 11-dic-2025, 978 no tienen su nota
    del SAT por $X (con impuestos); 711 sí. 29 tienen una nota del SAT probable por confirmar.
    POR DOCUMENTAR 978 | DOCUMENTADAS 711 | PROBABLES POR CONFIRMAR 29
    [Buscar proveedor, folio o UUID]  [Por documentar 978 | Otro importe 269 | Sin nota del SAT 321 |
                                       Factura sin ligar 177 | Sin RFC 211 | Resueltas 1,065]
    Proveedor        Nota de Kepler               Su factura           Estado                 Total      Días
    PROVEEDOR (CC0…) CEDIS · 00015xx · 18-nov     CEDIS · entrada 00101xx  El SAT dice otro importe $1,234   23
                     Descuento pronto pago                             el SAT: $1,240
    …
    ▸ Lo que esta pantalla no dice (3)
    ```
11. **Criterios de aceptación.**
    - El veredicto va primero y domina por tamaño.
    - Todo importe dice «con impuestos».
    - Cargando ≠ vacío ≠ error (`app-load-state`), y el error se dice con `motivoHttp`.
    - La edad del dato se ve.
    - Sin scroll horizontal de la página a 390 px, y 44 px al dedo.
    - Se ve bien en claro y en oscuro.
    - `check:pantalla` no suma ninguna falla.
12. **Lo que la interfaz no puede resolver.**
    - 211 notas no se pueden revisar mientras su proveedor no tenga RFC en Kepler (R6.0).
    - Cuánto es «centavos» (D9.d) y en cuántos días una nota se vuelve alerta (D9.a) los decide Cuentas por pagar.
    - Cuál importe vale cuando difieren (D9.b) sigue como propuesta.

13. **Lo construido y lo medido (2026-12-11, C3 terminado, sin escribir nada).**
    - **La pantalla.** Es la subpágina `/finanzas/notas-sat/kepler`, del tipo `bandeja`. Va primero el veredicto en
      una oración. Le siguen tres cifras que se abren: «Por documentar», «La de más dinero» y «Probables por
      confirmar». Debajo, la lista con siete filtros, porque se agregó «Con probable». El detalle se abre en
      side-peek. Todo importe dice «con impuestos».
    - ⭐ **El criterio 11 se corrige.** «El veredicto domina por tamaño» no se cumple ni conviene: la oración va a 18 px
      y las cifras a unos 25. Lo primario es **el veredicto en el primer lugar** más la cifra «Por documentar», que se
      abre en la lista. Una oración de dos líneas a tamaño de cifra no se lee.
    - **La revisión independiente** (`auditoria-diseno`) encontró 12 defectos. Se verificó cada uno contra el motor
      y contra la salida de prod, y se arreglaron los 12:
      - el veredicto decía «no tienen su nota del SAT» a 388 que nunca se buscaron (211 sin RFC y 177 sin ligar). Hoy
        dice «están por documentar» y aparte «en N no se pudo buscar»;
      - la celda de «otro importe» comparaba cosas distintas: en 149 de 269, lo de Kepler sobre la factura no es el
        total de la nota. Ahora compara lo que cada uno le rebaja a **sus facturas**;
      - «de su importe» en las documentadas por grupo (663 de 711) y el encabezado en singular;
      - «no timbró», que no se sabe;
      - la factura que no se leyó de Kepler (2 casos) se reportaba como «no se encontró en el SAT»;
      - cifras sin desglose, la página de la tabla que no volvía a la primera al filtrar, y el tono `brand`;
      - un token inexistente (`--fs-md`) en dos pantallas;
      - importes sin su base, «sin RFC» donde es «sin RFC válido», y el regreso y el refresco a menos de 44 px.
    - ⭐ **Un defecto que la revisión no vio, porque leyó el código y no la pantalla.** La pestaña «Notas del SAT» no
      quedaba marcada dentro de la subpágina. `RouterLinkActive` le quita la clase y el `aria-current` a su enlace
      cuando su ruta no está activa, y pisaba al alias (`alsoActiveOn`), que los ponía en el mismo `<a>`. Se arregló
      en `page-tabs` con una sola fuente, `activa(t)`, que suma la ruta (`isActive` de `@angular/router`) y el alias.
      Lo cubren 3 pruebas nuevas, y la prueba negativa que ya existía (RH.13.5) se pone roja si vuelve
      `RouterLinkActive`. ⚠️ El arreglo vale para toda pestaña con alias. «Consulta históricos» (Existencia) y
      Cobranza **no se miraron en pantalla**.
    - **Pruebas.**
      - 11 de dominio y 8 del componente, más 3 de `page-tabs`. Pasan 40/40 con las vecinas de pestañas.
      - 10 mutantes, todos rojos.
      - El tipado de las plantillas pasa con `ngc` sobre un tsconfig de las tres pantallas, y su negativa da TS2339.
        ⚠️ `check:templates-types` no midió: un error ajeno lo apaga.
      - `check:pantalla`: «cumple las 13 reglas», 0 fallas nuevas.
      - Pasan texto, montos, cifra, teclado, búsqueda, estilos, movimiento y tipo de pantalla.
    - **La prueba visual.** Corrió el build de la vista con datos reales de la salida del motor; todo lo que escribe
      se responde con 403.
      - 5 perfiles: escritorio, Fold 7, celular, oscuro y oscuro en celular.
      - **197 ✓ y 0 ✗.** La negativa da 16 ✗: contraste, color de acción, 44 px y ancho.
      - El instrumento de «no se desplaza de lado» no medía, porque la página se desplaza en un contenedor interno.
        Se corrigió y su negativa quedó roja.
      - Miré las capturas: la pestaña marcada, el veredicto primero, el detalle, y sin desborde a 750 ni a 390 px.
    - **Lo que no se arregló, y se declara.**
      - El segmentado compartido pinta los conteos sin separador de miles.
      - «Volver a leer» esconde la lista mientras carga.
      - La pestaña hermana (ECA.10) sigue con tono `brand`.
      - No hay marca de «ya la pedí»: la vista es de sólo lectura.
    - **Sigue C4.** Un simulacro con Cuentas por pagar de CEDIS: noviembre, 20 casos. Antes, D9.a (plazo) y D9.d
      (centavos) por decidir. Se propondrán 21 días y $1.

### 8.12 R6.1 C4 — el simulacro con Cuentas por pagar de CEDIS, preparado (2026-12-11)

1. **Qué prueba.** Que lo que la vista dice de cada nota sea cierto según los papeles de Cuentas por pagar (Kepler y el
   XML del proveedor), y que la persona encuentre la nota y sepa qué hacer. **El testigo es la persona con sus papeles**,
   no la Suite (ley 16).
2. **Dónde.** Fuera de producción (método §A.3b), en la PC de Francisco, sin backend:
   - el build de la vista de C3, servido desde disco;
   - la respuesta real del motor, leída contra prod en sólo lectura al arrancar la sesión (punto 10), y la pantalla
     muestra la hora de esa lectura;
   - todo lo que escribe se contesta 403 y se cuenta.
   Los guiones viven fuera del repo, porque cargan nombres y montos.
3. **Noviembre.** 227 notas: 106 documentadas, 74 sin nota del SAT, 23 sin RFC válido, 9 no son nota, 7 con otro
   importe, 6 sin ligar y 2 saldan la factura. 2 tienen una probable.
4. **Los 20 casos.**
   - Se sacan por estrato: 12 por documentar (5 sin nota, con las 2 probables; 3 con otro importe; 2 sin ligar; 2 sin
     RFC) y 8 resueltas (3 documentadas por grupo, 2 una a una, 2 que no son nota y 1 que salda la factura).
   - Dentro de cada estrato, y en el orden de la sesión, van al azar con semilla fija: se repite igual.
   - El archivo de casos se registró antes de que nadie revisara uno. Su sha256 es
     `22f7897d58599856ef65e3e791cd9d9d5c48dd9cbddae1c7d1318c585b529782`, y el guion se niega a volver a sortear.
5. **La hoja es ciega.** Da sucursal, folio, fecha, proveedor y total, pero no lo que la Suite afirma: eso lo lee la
   persona en la pantalla. Cada respuesta se guarda sola, con su hora.
6. **Los criterios, registrados antes** (el calificador los aplica; su prueba da 12 de 12 escenarios y tres mutantes en
   rojo):

   | Resultado | Cuándo |
   |---|---|
   | **ALTO**: no se anuncia y se vuelve al motor | una sola documentada que sus papeles no respaldan · una sola resuelta que es nota del proveedor sin su XML · 2 o más por documentar que sí tienen su nota timbrada |
   | **NO MEDIDO**: se repite con los papeles a la mano | más de 4 «no lo sé» o sin contestar |
   | **PASA CON ARREGLOS**: se arregla la pantalla antes de anunciar | la encontró por su folio en menos de 9 de cada 10 (18 de 20) · supo qué hacer en menos de 5 de cada 6 por documentar (10 de 12) |
   | **PASA** | lo demás |

   Que una por documentar «no es nota del proveedor» no cuenta como falla: espera el concepto propio (R6.2).
7. **Lo que encontró la preparación, antes que la persona.**
   - ⭐ **Al buscar el folio de una documentada, con «Por documentar» puesto, la pantalla decía «Ninguna coincide con la
     búsqueda».** Quien busca concluye que la nota no está. Ahora la lista vacía dice en qué lista buscó, y una línea
     dice cuántas coinciden en otra lista, con un botón que lleva ahí (`coincidenFuera`). El botón es neutro (regla 9)
     y mide 44 px al dedo.
   - El folio se repite entre sucursales: el caso 1 aparece en 4. La hoja daba el número de sucursal y la pantalla su
     nombre. Ahora la hoja da el nombre, con la misma función que la pantalla.
8. **Pruebas del arreglo.**
   - Una prueba de dominio y una del componente, con dos mutantes en rojo.
   - Plantillas con `ngc` y su negativa.
   - `check:pantalla`: «cumple las 13 reglas», 0 fallas nuevas.
   - Prueba visual en 5 perfiles, con su negativa (ver el commit).
   - La autoprueba del arnés da 10 ✓ y su negativa 4 ✗. Con ella, la hoja deja de ser ciega y la pantalla pierde el
     aviso. Los 20 casos se encuentran por su folio.
9. **Lo que falta: la sesión.**
   - Una persona de Cuentas por pagar de CEDIS que capture las `X-D-55`, una hora, con Kepler y los XML a la mano.
   - Al final de la hoja contesta D9.a (plazo, propuesta 21 días) y D9.d (centavos, propuesta $1), y anota quién decidió.
   - Con PASA, R6.1 se puede anunciar: el push lleva el OK de Francisco. Con ALTO, se vuelve al motor con los casos.
10. **El dato se lee al arrancar, porque las notas del SAT llegan cada día (2026-12-13).**
    - Francisco corrigió el supuesto de la preparación: las notas de crédito se actualizan cada vez que se descargan
      los archivos del SAT, no al cierre del mes. Lo que la pantalla dice de una nota puede cambiar de un día a otro.
    - Medido del 11 al 13-dic, en sólo lectura: el motor pasó de 2,043 a 2,067 notas (las 24 nuevas son de diciembre) y
      de 711 a 731 documentadas. 6 notas de diciembre pasaron de «otro importe» a documentadas. Noviembre no cambió: ni
      un estado, ni una nota nueva, ni una nota del SAT ligada distinta. Ninguno de los 20 casos cambió.
    - Por eso el arnés lee el motor contra prod al arrancar (host y `system_identifier` verificados, `READ ONLY` y
      `ROLLBACK`). Antes de la primera respuesta registra lo que la Suite afirma de cada caso en ese momento, y el
      calificador juzga contra ese registro, no contra el sorteo. Si la sesión se interrumpe, al volver usa la misma
      lectura: el dato no cambia a media sesión. Sin red a prod, puede usar la lectura más reciente y lo deja anotado.
    - Si una nota del sorteo dejara de existir, ese caso no cuenta y se declara. Por eso los dos umbrales de «PASA CON
      ARREGLOS» quedaron en proporción. Con los 20 casos del sorteo dan lo mismo que los registrados (18 de 20 y 10 de
      12); la prueba del calificador cubre los dos casos nuevos.
    - La sesión del 12-dic no ocurrió. Es el lunes 2026-12-14.

### 8.13 R6.2 — el concepto propio: lo medido antes de construir (2026-12-13, prod sólo lectura)

R6.2 saca de la cuenta lo que no es nota, con un concepto propio en Kepler (D9 punto 2). **No se puede construir
todavía**: el concepto no existe y D9.c sigue como propuesta. Esto es lo que se midió para que, cuando exista, se
construya sin adivinar.

1. **Ningún concepto de Kepler dice hoy «no es nota».** El concepto de la `X-D-55` (`kdm1.c12`) sale del catálogo
   `kdxv` de cada sucursal (148 entradas en las 9). En un año de `X-D-55` se usan 27 códigos: centros de compra
   (`C-0xx`), descuentos (`D-00x`: pronto pago, comercial, mercadotecnia, logísticos) y la serie numérica vieja. Lo
   más cercano es un «ajuste de promociones» de una sola sucursal, que ninguna `X-D-55` usa. Lo tiene que dar de alta
   quien administra Kepler, en cada sucursal donde se capturan notas.
2. **El catálogo es de cada sucursal y los códigos chocan entre ellas** (`011` es un préstamo en la 00 y una compra en
   la 01). El motor de R6.1 compara el concepto propio sólo por su código. Hoy no pasa nada, porque la lista llega
   vacía. Con un código en la lista, sacaría notas de otra sucursal que usa ese código para otra cosa. Se corrige al
   conectar la lista: la regla lleva sucursal y código. Cambia la forma de la prueba que ya existe de esa negativa, y
   eso se pide antes.
3. **Dónde vive la regla.** «Qué conceptos no son nota» es un dato con dueño (ley 5): Cuentas por pagar. La pieza
   que ya existe es `platform.business_definitions` (ley 9): la pregunta con su dueño, y cada respuesta con su
   vigencia; mientras nadie conteste, se declara «sin definir». Una pregunta nueva nace por migración. Si la migración
   sólo inserta, la compuerta del despliegue la declara «no medida» y frena mientras siga pendiente: se aplica en
   cuanto entra, o va junto con la de estructura que la necesite.
4. **ECA.10 no puede usar «sin concepto» en lugar del concepto propio.** D9 punto 2 dice que la pestaña deja fuera lo
   que no es nota. Se midió sobre un año (2,616 notas del SAT) qué pasaría si sacara las `X-D-55` sin concepto o de
   acreedores que no son proveedores. Su aplicación pasa a «otros cargos», porque sí baja el saldo:
   - 75 notas del SAT cambian de clase, en 68 grupos. Ninguna factura tiene una gemela con la nota real.
   - En 11, la `X-D-55` sin concepto es del mismo importe que la nota del SAT: es la nota del proveedor capturada sin
     concepto. Hoy salen «aplicada» (A1), y es cierto. Con la regla saldrían «no está en Kepler», y sería falso.
   - En 27, la `X-D-55` sin concepto deja en cero la factura completa. Hoy salen «Kepler rebajó más que el SAT» (E),
     que es una clase que no se revisa. **Medido el 2026-12-13: no son descuentos de más, son la doble captura
     sucursal + Oficinas** ([`FLUJO_COMPRA_A_PAGO.md`](../../FLUJO_COMPRA_A_PAGO.md) §4.4). La misma factura está
     capturada dos veces, en la sucursal (casi todas en la 01, de un solo proveedor) y en el CEDIS. El CEDIS la pagó y
     ahí se tomó el descuento, con su `X-D-55` de pronto pago; la copia de la sucursal la dejó en cero el blanqueo del
     30-sep. 27 de las 29 capturas en cero tienen su gemela en el CEDIS (mismo acreedor, mismo importe, la misma fecha
     o a pocos días); el placebo, con el importe corrido, no encuentra ninguna. La pieza que ya existe lo sabe: 28 de
     las 29 son `traslado` en `analytics.v_purchase_adjustments` (`[RE.66]`), y 20 tienen su copia del CEDIS en
     `analytics.erp_goods_receipt_dedup`. Buscar por el total del CFDI no las encontraba, porque ese proveedor se
     captura neto del descuento comercial: la gemela se busca por el importe de Kepler.
   - **Por qué ECA.10 elige la copia equivocada:** casa cada factura del SAT con una sola captura. La de la sucursal
     trae el folio del proveedor en la referencia y se casa en la segunda ronda (por folio); la del CEDIS sólo entraría
     en la tercera (por factor), cuando la factura ya está casada. No es el desempate: con la gemela pagada primero en
     la entrada cambia 1 nota de 2,616.
   - **Simulado sin tocar el motor** (un año; fuera la copia de la sucursal cuando tiene gemela pagada y la deja en
     cero una `X-D-55` sin concepto; 185 capturas): cambian 38 notas del SAT. De las 27, 14 pasan a «aplicada» (A3),
     que es lo cierto, y 4 no cambian. Las otras 9 pasan a «no está en Kepler»:
     - 5, en 4 grupos: el SAT dio el descuento en escalones (comercial, pronto pago y uno más) y Kepler tomó todos
       menos el último, con la factura ya pagada. **Eso sí es dinero por recuperar** (R6.3).
     - 2 se quedan a menos de dos pesos de la nota del SAT: lo decide D9.d.
     - 2 se casan con una tercera captura del CEDIS de la misma factura, que sigue abierta (`AUD-DAT.44`).
     Fuera de las 27 pasan 11 más de E a «aplicada», y 1 «aplicada» pasa a «anula la factura, pagada con dinero»:
     ésa la mira una persona antes de dar la regla por buena.
   Por eso ECA.10 no usa «sin concepto». Lo exacto para la historia ya existe: el `traslado` de RE.66 (ley 9).
   **Propuesta, después del simulacro y con su medición antes y después:** ECA.10 no cuenta como nota la `X-D-55` de
   traslado y casa la factura del SAT con la copia del CEDIS, como ya hace `ajustes-kepler`. El concepto propio queda
   para lo que se capture de aquí en adelante.
5. **La regla 1 de R6.1 («sin concepto ⇒ no es nota») es una aproximación, y se mide al revés.** De las 215 `X-D-55`
   que hoy salen «no es nota» por no tener concepto, el motor sin esa regla dice:
   - 139 dejan en cero su factura: salen «salda la factura», que también es resuelta;
   - 13 las respalda una nota del SAT: son documentadas, no «no es nota»;
   - 8 son de la propia empresa;
   - 55 quedarían por documentar (otro importe, factura sin ligar, sin RFC, sin nota del SAT). Ahí están las notas
     comerciales chicas de otros usuarios que R0 ya había visto (§8.7 punto 6).
   **No se cambia antes del simulacro**, porque el simulacro prueba la regla que se registró. Después del simulacro se
   corrige con su medición antes y después. Propuesta: el concepto vacío deja de bastar para «no es nota», y lo que
   deja en cero una factura sigue resuelto como «salda la factura».
   **Medido el 2026-12-13 contra RE.66**, sobre las 232 `X-D-55` sin concepto (las 215 de arriba y 17 de acreedores
   que no son proveedores):
   - 124 son `traslado`: el pago se fue al CEDIS. No son nota, y ahora con su porqué exacto.
   - 18 son `comercial` según el clasificador de RE.64: descuentos reales capturados sin concepto, que la regla de hoy
     esconde.
   - 90 quedan sin clasificar.
   La propuesta se afina: la regla 1 usa `traslado` en lugar de «sin concepto».
6. **Para el lunes (D9.c, Cuentas por pagar con quien administra Kepler):** cuántos conceptos propios (la propuesta
   sigue siendo dos: dejar en cero una factura y ajuste de centavos) y con qué código. Recomendación: el mismo código
   en todas las sucursales donde se capturan `X-D-55`, para que una sola respuesta sirva a todas.

### 8.14 R6.3 — la diferencia contra el SAT: lo medido antes de construir (2026-12-13, prod sólo lectura)

R6.3 es lo que pasa cuando Kepler ya tomó un descuento (una `X-D-55` interna) y la nota del SAT dice otro importe: «la
diferencia se aplica por R2 (D3): no hay escritor nuevo» (§8.8). **No se puede construir todavía.** R6.3 usa el
escritor de R1 a R3, y Edgar puso la condición el 10-dic: de R1 en adelante no hay código hasta el ensayo de R0. Ese
ensayo sigue pendiente (§8.7, «Lo que sigue en R0»: se corre desde `md`). Esto es lo que se midió para que, cuando
exista el escritor, R6.3 sea sólo conectar «Por documentar» con la acción de R2.

```
FICHA: R6.3 — la diferencia entre el descuento que Kepler ya tomó y la nota del SAT
1. Acto:       que lo que Kepler descontó a una factura sea lo que el proveedor timbró: ni más ni menos.
2. Quién:      Cuentas por pagar de CEDIS da de baja su X-D-55 en Kepler (D3: la Suite no cancela lo que capturó una
               persona) y aprueba «Aplicar en Kepler» la del SAT · Tesorería, cuando la diferencia cae en la
               siguiente factura que va a pagar (D5) · escritorio, oficina.
3. Cuándo:     todos los días, con las notas del SAT del día. Sin evento con gente a la vez.
4. Tamaño:     grande — escribe en Kepler y mueve dinero hacia los dos lados (ver punto 7).
5. Datos:      el grupo de ECA.10 por factura del SAT: notas del SAT, lo que Kepler aplicó, lo capturado neto y el
               saldo; la siguiente factura abierta del mismo acreedor en la misma sucursal (kdxe − kdxf). Con la
               corrección de ECA.10 propuesta en §8.13 punto 4 ya puesta: sin ella, las copias del traslado al CEDIS
               ensucian la clase E.
6. Heredado:   el escritor de R1, la baja de R2 (D3), la siguiente factura de R3 (D5) y el tope del saldo (D6). Del
               lado de la lectura, «Por documentar» (R6.1), estado «otro importe».
7. Decisiones: D3, D5 y D6 ya validadas cubren cuando el SAT da MÁS. Cuando Kepler tomó MÁS falta una decisión,
               D9.b2 (abajo).
8. Rebanadas:  R6.3a cuando el SAT da más, detrás de R2 y R3. R6.3b cuando Kepler tomó más, después de D9.b2. Mientras
               tanto, sólo lectura: «Por documentar» puede decir el sentido y el camino de cada «otro importe»
               (después del simulacro, con su medición).
9. Pruebas:    los grupos de abajo como testigos, por camino. Negativas: no aplica más que el saldo (D6); si la
               factura cambió en Kepler desde que se leyó, no escribe; cuando Kepler tomó más, nunca reabre deuda sin
               una persona; la X-D-55 de traslado nunca entra como diferencia.
```

**Lo medido** (un año de notas del SAT, por factura del SAT, con nota interna en Kepler y una diferencia de más de
un peso):

1. **El SAT da más de lo que Kepler tomó: 128 grupos, 181 notas.** Es crédito a favor. Su camino:
   - 8 sobre facturas abiertas: R2 en la misma factura;
   - 1 parcial: R2 hasta el saldo y R3 el resto;
   - 101 sobre facturas ya pagadas, con otra factura abierta del mismo acreedor en la misma sucursal: R2 y R3 (D5);
   - 18 ya pagadas y sin factura abierta: quedan en espera, como dice D5.
   Aquí caen los descuentos en escalones que se encontraron en §8.13 punto 4.
2. **Kepler tomó más que la nota del SAT: 154 grupos, 172 notas.** No es una sola cosa:
   - 103 grupos con una diferencia de hasta el tamaño de la nota del SAT. Se parece al descuento en % que se toma al
     pagar y que el XML respalda sólo en parte.
   - 51 grupos donde lo que Kepler descontó pasa del doble de la nota del SAT; 40 son de la 00. **El concepto no dice
     qué son.** Casi todos llevan un concepto de centro de compra (`C-0xx`, «compra proveedor CEDIS», «… Morelia
     Abastos»), y ese concepto dice de qué centro de compra es el documento, no qué es la nota. Lo que es lo dice su
     glosa. Por lo que más pesa en cada grupo:
     - 26 son descuentos (comercial, mercadotecnia, pronto pago) cuya nota del SAT falta o está en otro lado. De las
       `X-D-55` de los 51 grupos, 17 de 85 tienen en el SAT una nota del mismo importe en otro lado (placebo 2). Es lo
       provisional de D9 punto 3, en grande.
     - 5 dejan en cero una factura completa: una factura capturada dos veces dentro de CEDIS, que la regla de RE.66 no
       ve porque mira sólo fuera de la 00. En el caso revisado, la otra copia se pagó con dinero, al 95.06 % del CFDI.
     - 7 son devoluciones o faltantes, 5 como `X-D-40` y 2 como nota. Van por R5 (D2), no por R6.3.
     - 3 dicen «saldo a favor», 2 citan una nota y 8 no tienen glosa. Los explica Cuentas por pagar.
     Tres ejemplos van a la sesión del lunes, fuera del repo.
3. **Noviembre, el mes del simulacro:** 30 grupos, 41 notas (13 en que el SAT da más, 17 en que Kepler tomó más).

**D9.b2 — propuesta de Francisco primero; Edgar valida.** Cuando Kepler tomó más de lo que el SAT respalda, aplicar
«el importe del SAT» como dice D9.b es cancelar la nota interna y reabrir la diferencia como deuda: se le pagaría más
al proveedor. Propuesta: la diferencia queda «por documentar» con el plazo de D9.a. Vencido el plazo, Cuentas por
pagar decide por proveedor si le pide la nota o le paga, y nunca la reabre la Suite sola. De los 51 grandes, la doble
captura y las devoluciones salen de R6.3 (§8.13 y R5); el resto queda fuera hasta que Cuentas por pagar lo explique.
**Aceptada por Francisco el 2026-12-13 como su propuesta. ✅ Validada en la tarjeta el 2026-12-14** (guardada desde la
cuenta de Francisco, como D1–D9; Francisco confirma que es de Edgar). Con eso, R6.3b ya no espera decisión: su parte de sólo lectura («por documentar» con
el plazo de D9.a) sigue esperando el simulacro, como R6.1.

### 8.15 R0 — los acumulados medidos y el escritor ensayado en una copia de la 00 (2026-12-13)

Edgar dio el «sí» a R0 el 10-dic así: «R0 no escribe en Kepler: compara la X-D-55 que armaría la Suite contra las que
capturan las personas, mide D8 y ensaya la escritura con ROLLBACK en una copia de la base de CEDIS». Para ensayar hace
falta el escritor. Nace **apagado y sin quién lo llame**: ningún módulo lo registra y ningún endpoint lo usa. R1
(«Aplicar en Kepler») sigue esperando el ensayo desde `md`.

**1. Los acumulados, medidos en el ODS de la 00 (sólo lectura).** Cerraron el «no medido» de §8.7 punto 8 sin esperar
una captura:

- `kdxg` (el acreedor): la nota suma su total a la columna de ABONO del mes de la **fecha del documento**. Casan 553
  de 553 acreedor-mes; sin las notas, 0; con las notas corridas un mes (placebo), 3; por fecha de captura, 397. La
  nota sube `c4` y `c6` a su fecha (14 de 18 donde la nota decide; las otras 4 las fija una factura posterior) y no
  toca `c7`, la fecha del último pago (13 de 13).
- `kdc126` (las cuentas): cada cuenta casa con la suma de TODAS las pólizas del mes, las de la nota incluidas, en 44 de
  44 cuenta-mes (`513`, `122-002` y `201`; la `513` es sólo de notas). El mayor `122` es la suma de sus subcuentas
  (sep–nov): la nota suma a la cuenta y a su mayor, como el gasto.

**2. El escritor** ([`kepler-nota-sink.adapter.ts`](../../../libs/finance/src/lib/creditor-statements/kepler-nota-sink.adapter.ts)
y su revisión). En una transacción, como Kepler: `kdm1` (clon de una `X-D-55` capturada por una persona), `kdxe`
(su renglón D, clon), `kdxf` y `kdm5` (uno por factura), el saldo de cada factura (`kdxe.c20`, exigiendo que todavía
alcance: D6), el contador `KFXD5501.NN` con su candado, la póliza D del mes (forma A, número MAX+1, clon de un renglón
de nota), `kdc126` (cuenta y mayor) y `kdxg`. Cuatro candados: el interruptor `KEPLER_NOTA_ESCRITURA`, la conexión,
la nota plantilla `KEPLER_NOTA_TEMPLATE_FOLIO_NN` (sin default) y los permisos
([`eca11_nota_sat.sql`](../../../ops/prod/kepler-grants/eca11_nota_sat.sql)). Idempotente por el UUID del SAT, que va en
`c24`: se busca antes de escribir y otra vez con el candado del contador tomado. Lo que Kepler crearía si faltara
(la fila de una cuenta en `kdc126`) la Suite no lo crea: rechaza. La fila del acreedor en `kdxg` sí nace con su primer
movimiento (`[PGP.172]`).

**3. El ensayo en una copia** ([`eca11-ensayo-local.js`](../../../database/scripts/eca11-ensayo-local.js)). Por cada
nota testigo, una base nueva en un Postgres local con el estado de la 00 **justo antes** de que la persona la
capturara: la plantilla, la factura con el saldo de entonces, el MAX de la póliza, `kdc126` y `kdxg` sin lo que sumó la
nota, el contador apuntando a su folio. Corre el escritor real con COMMIT como un `kepler_push` que sólo tiene el
archivo de permisos, compara cada tabla columna por columna contra lo que escribió Kepler, y arma y corre también el
paquete del ensayo de `md` ([`ops/prod/ensayo-nota-kepler/`](../../../ops/prod/ensayo-nota-kepler/README.md)).
Pruebas negativas: repetir (UUID), interruptor apagado, sin plantilla, sobreaplicar (D6), una cuenta sin fila en
`kdc126`, otra nota con el mismo UUID que entra justo antes del candado, y el ensayo de `md` sin el `INSERT` de `kdxf`.
Y una segunda nota de la Suite numera detrás de la primera (folio y póliza).

**Resultado: 12 de 14 notas de diciembre ensayadas (una o dos facturas), 412 comprobaciones, 0 diferencias.** Las
otras 2 no sirven de testigo (una sin póliza, una de forma B). Diferencias que se declaran: `c24` (`UUID …` en vez de
lo que escribió la persona) y `c67` (`SUITE`); y lo que la persona escribe a mano y la Suite no: `c25`/`c26`, y `c22`
cuando lo dejó vacío (la Suite escribe el RFC del SAT).

**4. Lo que el ensayo encontró y se corrigió**, medido en las 385 `X-D-55` de la 00 desde agosto. La primera corrida
salió con diferencias reales que la comparación de §8.7 no veía porque comparaba sólo lo que el armador decide:

| Columna | Lo que hacía la Suite | Lo que hace Kepler (medido) |
|---|---|---|
| `kdm1.c25`, `c26` | heredaba el texto de la plantilla | texto libre de quien captura: vacíos en 358 y 379 de 385. La Suite los deja vacíos |
| `kdm1.c81`, `c84` | cero | vacíos en 385 de 385 (son texto) |
| `kdxe.c9` | el de la plantilla | los días de crédito, igual que `kdm1.c17`: 385 de 385 |
| `kdm1.c32` y la póliza `c6` (el nombre) | el del último documento del acreedor | el del **catálogo al capturar**. Las 9 notas que no casan con el catálogo de hoy llevan el mismo nombre que el documento siguiente (el catálogo cambió después), y una nota del 5-dic se capturó justo después de un cambio de nombre que el último documento no ve |
| `kdxf.c3` | la fecha de la nota | la **mayor** entre la fecha de la nota y la de la factura: 565 de 565 (22 de una factura posterior a su nota). Eran las «20 aplicaciones fechadas después» de §8.7 |

El domicilio sí es el del último documento: 381 de 381 notas que tienen uno. De las 166 columnas de `kdm1` que se
copian de la plantilla, sólo cambian entre notas `c19` y `c20` (vacíos en 351 y 377; la revisión avisa si la plantilla
los trae) y las fechas vacías (`1800-01-01 00:00:00` en 262 y `06:36:36` en 123, las dos escritas por personas).

**5. Lo que sigue.**

- **El ensayo desde `md`, con ROLLBACK** (lo corre Sistemas, [README](../../../ops/prod/ensayo-nota-kepler/README.md)):
  primero los permisos de `eca11_nota_sat.sql` en la 00 (lo único nuevo es el `INSERT` de `kdxg`), y una nota real del
  SAT que Kepler todavía no tenga, sobre facturas abiertas. Es lo que Edgar pidió ver antes de R1.
  ✅ **La entrada, lista el 2026-12-14.** [`preparar-entrada.js`](../../../ops/prod/ensayo-nota-kepler/preparar-entrada.js)
  la saca del motor de ECA.10 (sólo lectura): grupos `C1`–`C4` de una sola nota, vigente, relación `01`, en pesos, sin
  nada rebajado en Kepler y que caben enteros en el saldo abierto de un acreedor de la sucursal; más la plantilla del
  día (forma A, `c19`/`c20` vacíos) y el concepto que más usa ese acreedor. En la 00 sirven 8 de 222 grupos. Y
  `eca11-ensayo-local.js --entrada` corre el paquete de `md` con ese MISMO archivo en una copia del estado de hoy: VERDE
  como `kepler_push` con sólo el archivo de permisos, control igual y nada escrito; en rojo un peso más que el saldo
  (D6). El archivo lleva datos reales y vive en `/tmp`: se prepara el mismo día del ensayo.
- **Para R1:** las personas escriben en `c24` la razón de la nota (por ejemplo, «descuento de 2 % por recolección»), y
  la Suite pone ahí el UUID. La razón queda sólo en el concepto (`c12`). Si se quiere conservar, va en `c25`; se decide
  con R1.
- **Hallazgos para otros escritores (no se tocan aquí):** ningún archivo de permisos da `INSERT` sobre `kdxg`, y el
  gasto (`X-A-10`) lo necesita cuando el acumulado del acreedor nace con su movimiento. ✅ Medido en prod (sólo
  lectura, 2026-12-13): el 2026-12-03 la comprobación de la 00 dio «permiso denegado a la tabla `kdxg`» 24 veces en 2
  gastos, y el 2026-12-04 a las 14:50 los dos se escribieron. El permiso se dio a mano en la 00 y no quedó en el
  repositorio; en las otras sucursales no está medido. Al pago (`X-D-26`) no le pega: la factura que paga ya creó la
  fila. `eca11_nota_sat.sql` lo deja escrito. Además,
  el escritor del pago toma el nombre del acreedor del último documento: tras un cambio de nombre en el catálogo
  escribiría el viejo (medido para la nota; para el pago, sin medir).

### 8.16 La nota también resta los cargos sin IVA del acreedor (2026-12-28, prod sólo lectura)

Salió al mirar `[PGP.265]` D8 en gastos reales ([`AUD-DAT.48`](../AUDITORIA_BASE_INICIAL.md)). En un acreedor de la 01
cuyo único gasto del mes lo escribió la Suite con D8, el acumulado de cargos sin IVA de diciembre (`kdxg` `c22`) quedó por
debajo de ese gasto. La diferencia es, al centavo, una `X-D-55` **capturada a mano** el mismo mes y aplicada a ese gasto:

- subió el abono del mes (`c46`) con su total, como mide §8.15 punto 1;
- y **además restó de `c22` su importe sin IVA** (`kdxe.c11 − c13` de la nota).

O sea que `c11`–`c22` es un neto: los cargos sin IVA del mes menos las notas de crédito sin IVA. **Medido en un solo caso.**

**Lo que toca al escritor de R0** ([`kepler-nota-sink.adapter.ts`](../../../libs/finance/src/lib/creditor-statements/kepler-nota-sink.adapter.ts)):
llama a `sumarAcumuladoAcreedor` con el abono y sin `ademas`, así que no resta esa columna. Encendido tal cual, dejaría el
acumulado **alto** frente a lo que hace Kepler: el mismo hueco de `AUD-DAT.48`, al revés.

**Por qué el ensayo de §8.15 no lo vio** (leído en el código, no medido):
[`eca11-ensayo-local.js`](../../../database/scripts/eca11-ensayo-local.js) arma el `kdxg` de antes de la nota quitándole
sólo el abono. Lo que Kepler restó de `c11`–`c22` se queda en ese estado previo, y la comparación columna por columna sale
igual aunque la Suite no lo reste.

**Antes de R1 — propuesta de Francisco; la valida Edgar:**
1. Medir en el ODS de las 9, sólo lectura, si **toda** `X-D-55` capturada a mano resta su importe sin IVA de `c10 + mes`,
   y de qué mes: el de la nota o el de la factura que rebaja (en el caso medido, los dos eran diciembre).
2. Si se confirma, que el escritor lo reste en la misma sentencia que el abono (como el gasto con D8, con `ademas`), y que
   el ensayo arme el estado previo devolviendo también esa columna.
3. Repetir el ensayo de §8.15 con eso.

**NO MEDIDO:** las demás notas; una nota con IVA en cero; qué hace Kepler si la columna queda en negativo.
