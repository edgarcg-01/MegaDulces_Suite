# ICR · Anexo «Depurar la negligencia dentro del proceso, y lo que sobre va a Prevención»

> **Pedido de Edgar, 2026-12-03:** *«parte del inventario, depurar negligencias, diseña estructura
> del proceso para pescarlo dentro del proceso; lo que difiere sistema vs 2.º conteo se va a área de
> Prevención para estructurar controles internos y evitar mermas por faltante de inventario»*.
>
> Nace de la auditoría forense del folio **INV-2026-00023** (Yurécuaro, 2-dic-2026), primer ensayo
> del inventario total con cuadre a cero. Todas las cifras de acá se midieron en **prod viva**
> (`pg-prod`, sólo lectura) el **2026-12-03**, sobre ese folio.

---

## 0. La frase que ordena el anexo

**La negligencia de levantamiento NO es merma, y mandarla a Prevención como si lo fuera destruye a
Prevención.** Hoy el proceso no las distingue: publica las dos juntas como «faltante» y le pone
precio. Este anexo pone las compuertas que separan una de la otra **mientras se cuenta**, y deja
pasar a Prevención sólo lo que sobrevive.

---

## 1. La métrica de hoy (INV-2026-00023, Yurécuaro, 2-dic-2026)

| Qué | Cuánto | Cómo se midió |
|---|---:|---|
| Faltante que **publica la pantalla** | **$234,106** sin IVA | `COALESCE(final_qty, count_3, count_2, count_1)` contra `expected_qty`, costo de `analytics.v_inventory_unit_cost` sólo `usable` |
| De eso, renglones donde **nunca se fijó cantidad** | **$147,125 (63 %)** | `status <> 'resolved'` o `final_qty IS NULL` |
| Renglones con **las dos vueltas en desacuerdo y sin tercera** | **395** · faltante $106,251 · sobrante $83,197 | `count_1 IS NOT NULL AND count_2 IS NOT NULL AND count_1 <> count_2 AND final_qty IS NULL` |
| Pares (producto, anaquel) **contados en la vuelta 1 y nunca en la 2** | **270** · 5,969 piezas · **$163,798** | bitácora `inventory_count_scan_log` por `slot` y `aisle_id` |
| …de ellos, en anaqueles que la vuelta 2 **cerró como «terminado»** | **270 de 270 (100 %)**, 44 anaqueles | `inventory_count_rack_state.pass = 2 AND status = 'done'` |
| Pares con **factor de unidad distinto entre vueltas** | **45** (34 con el *mismo número* tecleado) | `unit_factor` por `(item, aisle, slot)` |
| **Capturas en cero** | **31** | `quantity_native = 0` |
| Productos **pasados a cero** con la etiqueta «No encontrado tras recuento» | **415** · **$78,359** | `reason_code = 'no_encontrado_recuento'` |
| **Recuentos registrados en el folio** | **0** | `commercial.inventory_count_recounts`, 0 filas |
| Renglones que **sobreviven a todo**: dos vueltas que coinciden y cantidad fijada | **1,559** · **$86,982** | `status = 'resolved'` |

**Testigo independiente:** Kepler ya tiene su acta `N-A-45 04·1·0000004` del 2-dic con su ajuste
`N-D-30`, capturado 19:06 — cuatro minutos antes del acta forzada de la Suite. Para el caso canónico
(SKU 63004) Kepler dice **285** y la Suite publica **21**. Donde las dos vueltas discrepan, el acta
de Kepler le da la razón a la **vuelta 1 en 279 de 430** casos decididos (65 %).

### 1.b El caso canónico, en una línea

Duvalin Trisabor (SKU 63004): vuelta 1 = 21 PAQ en TA10 **+ 11 CJA (264 pz) en BB02**; vuelta 2 =
21 PAQ en TA10, **BB02 cerrado como «terminado» sin capturar el producto**. La pantalla publica
−267 piezas y **−$6,990** de merma. El faltante real es **3 piezas, $78**.

### 1.c Lo que ya existe y está vacío ⚠️

**Prevención está construida y repartida, y nadie la alimenta.**

| Pieza | Estado medido (2026-12-03, prod) |
|---|---|
| `commercial.inventory_investigations` + secuencia `INV-DIF-AAAA-NNNNN` | existe |
| Permisos `COMMERCIAL_PREVENTION_VER` / `_GESTIONAR` | repartidos: `prevencion`, `prevencion_auxiliar`, `direccion` |
| Personas con esos roles | **3 activas** |
| Pantalla `almacen-prevencion.component.ts` | existe |
| Causa con acción `ajusta_e_investiga` (abre expediente sola) | existe (`robo`, `merma`) |
| **Expedientes en toda la historia** | **1 · ninguno abierto** |

⛔ **Universo ≠ trabajo.** No hay que crear el área: hay que **conectarle el flujo** y arreglar las
compuertas que hoy dejan pasar la negligencia como si fuera merma.

---

## 2. El diseño: cinco filtros en el orden en que ocurren

> Regla de oro: **cada filtro corre en el momento en que el error se comete**, con la persona
> todavía frente al anaquel. Un filtro que corre al cerrar el folio ya no previene: sólo reparte
> culpas a las 19:10 con todos cansados.

```
CAPTURA ──▶ F1 unidad ──▶ F2 cero ──▶ CERRAR ANAQUEL ──▶ F3 cobertura entre vueltas
                                                                  │
                                       ┌──────────────────────────┘
                                       ▼
                        COMPARAR VUELTAS ──▶ F4 desacuerdo ⇒ 3.ª vuelta obligatoria
                                       │
                                       ▼
                             FIRMAR ACTA ──▶ F5 el cero exige recuento
                                       │
                     ┌─────────────────┴─────────────────┐
                     ▼                                   ▼
        DIFERENCIA CONFIRMADA                  CALIDAD DEL LEVANTAMIENTO
      (cobertura completa, vueltas            (anaquel omitido, unidad, cero,
       que coinciden, 3.ª dirimida)            cierre administrativo)
                     │                                   │
                     ▼                                   ▼
          ▶ PREVENCIÓN: expediente            ▶ TABLERO DE CALIDAD DEL CONTEO
            con causa raíz y ajuste             por persona y anaquel — NO es merma,
                                                no abre expediente, no vale dinero
```

### F1 · La unidad no cambia entre vueltas sin que alguien lo confirme

**Qué atrapa:** 45 pares, 34 con el mismo número tecleado (el `4 PAQ` = 32 pz de la vuelta 1 contra
el `4 PZA` = 4 pz de la vuelta 2 en BC01, SKU 42037 — y la segunda **sí escaneó**, el código de la
pieza).

**Cómo:** al aceptar una captura de la vuelta 2 cuyo `unit_factor` difiere del de la vuelta 1 en el
**mismo (producto, anaquel)**, la pantalla no la guarda en silencio: pregunta *«la vuelta anterior
contó cajas de 24 aquí; ¿estás contando cajas o piezas?»* con las dos cantidades resultantes a la
vista. Lo que elija queda en la bitácora como respuesta, no como una captura más.

**Por qué acá y no en el cierre:** la presentación sólo la puede ver quien tiene el producto en la mano.

### F2 · Un cero no es un conteo

**Qué atrapa:** 31 capturas en cero (SKU 17084 en TB05: se escaneó el producto y se registró `0.000 KG`).

**Cómo:** `quantity_native = 0` deja de ser una captura válida. Para decir «aquí no hay» ya existe
`closed_empty` a nivel de ubicación, que lleva firma y hora. Un cero tecleado se convierte en esa
declaración, con su nombre, o no entra.

### F3 · Un anaquel no se cierra en la vuelta 2 dejando atrás lo que la vuelta 1 encontró ahí ⭐⭐

**Qué atrapa:** **270 pares, $163,798 — el defecto más caro y el del caso canónico.**

**Cómo:** al pedir «terminar anaquel» en la vuelta 2, el servidor ya sabe qué productos tuvieron
captura viva > 0 en ese anaquel en la vuelta 1. Si alguno no tiene captura en la vuelta 2, **no
cierra**: devuelve la lista corta —*«la vuelta anterior encontró 11 cajas de Duvalin aquí»*— y cada
renglón se resuelve con una de dos respuestas, las dos firmadas: **lo conté** (captura) o **ya no
está** (cero declarado, que nace como hallazgo de Prevención, no como silencio).

**Prueba negativa obligatoria:** reproducir BB02 del 2-dic y verificar que el cierre se **niega**.

**⚠️ Y el cierre administrativo cuenta igual:** medido, quien más anaqueles cerró dejando producto
atrás es el propio capitán (**79 productos en 5 anaqueles** bajo `Super Root`). La compuerta no
tiene excepción por jerarquía; tiene un **forzar con motivo escrito**, que marca el anaquel y todos
sus renglones.

### F4 · Si las dos vueltas no coinciden, decide una tercera — nunca la más reciente ⭐⭐

**Qué atrapa:** 395 renglones · $106,251 de faltante y $83,197 de sobrante publicados hoy por elegir
la vuelta 2 sólo por ser la última.

**Cómo:** el motor **ya hace bien la mitad**: compara y deja el renglón en `discrepancy` con
`final_qty` en NULL. Lo que falla es todo lo que lee después:
`COALESCE(final_qty, count_3, count_2, count_1)` aparece en cuatro lugares y ninguno mira `status`.

- **Pantalla e informe:** un renglón en desacuerdo **no publica un «Contado»**. Publica *«las dos
  vueltas no coinciden: 285 y 21 — falta la tercera»*, y su importe va en un total aparte, nunca
  sumado a la merma.
- **Tercera vuelta dirigida:** sale sola a la cola, con un tercero (la segregación ya existe). Si
  coincide con una de las dos, ésa gana; si no coincide con ninguna, el renglón **no se ajusta** y
  va a Prevención sin cantidad.
- ⛔⛔ **Ajuste a Kepler:** hoy `ajuste-kepler.service.ts` toma el mismo COALESCE **sin filtrar por
  `status`**. Es la línea que, si se genera el lote de Yurécuaro, escribe −267 piezas al ERP sobre un
  renglón que el propio motor declaró sin resolver. **Es lo primero que se arregla.** (Hoy el folio
  no tiene lote generado: el daño todavía es evitable.)

### F5 · «No encontrado tras recuento» exige que el recuento exista ⛔

**Qué atrapa:** **415 productos, $78,359**, rotulados con una verificación que nunca ocurrió —el
folio tiene **cero** filas en `inventory_count_recounts`— y con su salida `N-D-30` ya armada.

**Cómo:** la regla que los pasa a cero sólo pide `count_1 IS NULL` + un acta firmada, y **esa acta se
firmó forzada con la compuerta en rojo**. Pasa a pedir, por renglón que supere el umbral de monto,
una fila de recuento **de otra persona**, con su ubicación y hora. Sin ella el renglón no pasa a
cero: queda `unknown` y bloquea la firma.

**Y la causa cambia de acción:** por encima del umbral, `no_encontrado_recuento` deja de ser `ajusta`
y pasa a `ajusta_e_investiga` (abre expediente solo). Debajo del umbral se queda como está —la nota
del código es correcta: cientos de expedientes de un golpe son una bandeja que nadie vuelve a
mirar—. **El umbral es decisión de Edgar (D2).**

---

## 3. Qué recibe Prevención, y qué no

| Llega a Prevención (expediente `INV-DIF-…`) | Se queda en el tablero de calidad del conteo |
|---|---|
| Dos vueltas que **coinciden** y difieren del sistema (cobertura completa) | Anaquel cerrado dejando producto de la vuelta 1 sin contar |
| Tercera vuelta que **no coincide con ninguna** de las dos | Unidad distinta entre vueltas sobre el mismo anaquel |
| «Ya no está» declarado en F3 por encima del umbral | Captura en cero |
| Pasado a cero **con recuento** por encima del umbral | Cierre administrativo forzado, con su motivo |
| Causas `robo` y `merma` (ya hoy) | Renglón resuelto dentro de la tolerancia |

**En Yurécuaro, eso habría sido:** ~**1,559 renglones, $86,982** a Prevención (lo que sobrevive a los
cinco filtros) en vez de los 2,319 renglones y $234,106 que la pantalla publica hoy. **El 63 % de lo
que hoy se llama merma es el instrumento.**

El expediente **no se teclea**: nace con su línea de tiempo ya armada (los documentos de Kepler
alrededor del corte, el tránsito, la última venta y el rastro de capturas ya existen en
`rastro.lectura.ts`). Prevención llega a **clasificar la causa raíz y cerrar**, no a investigar desde
cero.

### 3.b El tablero de calidad del conteo (lo nuevo que SÍ hace falta)

Una pantalla, por folio y por persona, con tres números que ya se derivan de la bitácora:
**productos omitidos al cerrar anaquel · capturas en cero · unidades cambiadas sin confirmar**.
Medido hoy en INV-2026-00023, los primeros renglones serían:

| Persona | Productos omitidos | Anaqueles | Capturas en cero |
|---|---:|---:|---:|
| (capitán, `Super Root`) | 79 | 5 | 0 |
| Gerardo Ramirez Castro | 52 | 2 | 0 |
| Marina Isabel Duran Rios | 24 | 2 | 2 |
| Veronica Magana Corona | 13 | 2 | 1 |
| Ma del Carmen Sanchez Aguirre | 13 | 2 | 1 |
| Mendez Zambrano Monica | 9 | 2 | 11 |

⛔ **Es un tablero de proceso, no un expediente de personas**: mide el levantamiento para corregir
capacitación y asignación de anaqueles. **Ninguna de estas filas vale dinero ni abre investigación.**
Con F1–F3 encendidas, la mayoría deja de poder ocurrir.

---

## 4. Por capas (método §C0→C3)

| Capa | Qué | Dónde | Verificación |
|---|---|---|---|
| **C0 dato** | Nada nuevo que derivar: bitácora, estado de anaquel, recuentos y expedientes ya existen | `commercial.inventory_count_scan_log`, `_rack_state`, `_recounts`, `_investigations` | ✅ medido hoy |
| **C1 dominio** | F1–F5 como reglas con prueba negativa cada una; el ruteo a Prevención por acción de causa | `libs/commercial/.../inventory-count.service.ts`, `cuadre-a-cero.ts`, `compuerta/` | cada compuerta se rompe a propósito una vez |
| **C2 API** | El filtro por `status` en el ajuste a Kepler y en el informe; el endpoint del tablero de calidad | `ajuste-kepler.service.ts`, `indicadores/`, `informe/` | ejercida contra base real con el payload de la pantalla |
| **C3 UI** | El renglón en desacuerdo que no finge un «Contado»; el diálogo de F1/F3; el tablero de calidad | `/comercial/inventory/*`, `/almacen/prevencion` | skill `diseno` + `check:pantalla` antes y después |

**No sube de capa hasta que la de abajo está verificada.** El orden de valor es
**F4-ajuste → F3 → F5 → F4-pantalla → F1 → F2 → tablero**: lo primero cuesta una línea y evita
escribirle al ERP una merma inventada.

## 5. DoD (los 7)

1. Las cinco compuertas tienen **prueba negativa** y el rojo está verificado.
2. El ajuste a Kepler **no puede** tomar un renglón sin `final_qty` (probado contra base real).
3. Reproducir BB02 del 2-dic: el cierre de anaquel **se niega**, y con motivo escrito marca renglones.
4. Un folio con desacuerdo **no publica** un «Contado» ni suma su importe a la merma.
5. El expediente de Prevención **nace solo**, con línea de tiempo, en al menos un caso real.
6. El tablero de calidad publica las tres cifras por persona y **declara** lo no medido.
7. Tracker, `03_LOG_REVISIONES.md` y ADR actualizados; permiso de Prevención **ya repartido** (✅).

---

## 6. Decisiones de Edgar (con recomendación)

| # | Decisión | Recomendación |
|---|---|---|
| **D1** | ¿El folio **INV-2026-00023 de Yurécuaro se cierra o se reabre**? Hoy está en `review`, con acta forzada y sin lote de ajuste. | **Reabrir la vuelta 2 sólo para los 44 anaqueles con producto sin recontar** (270 pares, $163,798) y dirigir tercera vuelta a los 395 en desacuerdo. Ajustar con lo que hay escribiría al ERP una merma que, en el caso medido, era 89× la real. |
| **D2** | **Umbral de monto** por el que un renglón pasado a cero exige recuento de otra persona y abre expediente. | **$500 sin IVA por renglón**, sujeto a medir el corte exacto de los 415. Cubre la mayor parte de los $78,359 sin inundar la bandeja. |
| **D3** | ¿El **cierre administrativo de anaquel** (capitán/supervisor) puede saltar F3? | **Sí, pero con motivo escrito y marca en cada renglón**, que viaja al informe y al tablero. Negarlo de plano paraliza el piso; dejarlo mudo es lo que pasó el 2-dic (79 productos). |
| **D4** | ¿Prevención recibe también los **sobrantes** ($83,197 en los renglones en desacuerdo)? | **Sí, los confirmados.** Un sobrante grande suele ser el espejo de un faltante mal ubicado; separarlos rompe el par. |
| **D5** | **Dueño y fecha de cierre** del anexo (la fase ICR hoy no tiene ninguno de los dos). | Sin esto la fase cae a ⏸️ sola por `caducidad.js`. **Es lo único de esta lista que no puedo decidir.** |

---

## 7. Lo NO MEDIDO

- No medí si los **otros folios** (INV-2026-00017 y los cancelados) tienen el mismo patrón: la
  auditoría cubre **un** folio, Yurécuaro, 2-dic.
- El **umbral de D2** está propuesto por orden de magnitud, no por el corte medido de la
  distribución de los 415 renglones.
- No está medido **cuánto tarda** una tercera vuelta dirigida sobre 395 renglones con la gente en
  piso: es lo que decide si D1 es realista el mismo día o pide una segunda jornada.
- El acta de Kepler como árbitro se midió **a nivel de folio** (279 de 430 a favor de la vuelta 1);
  **no** verifiqué cómo se capturó esa acta ni quién la tecleó.
