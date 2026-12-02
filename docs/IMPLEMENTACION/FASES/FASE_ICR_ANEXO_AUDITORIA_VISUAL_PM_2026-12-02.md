# ICR · Anexo · Auditoría visual del PM con Playwright (2026-12-02, ronda 1)

> Pedido de Edgar: *«tú eres el que tiene que revisar con Playwright»*. El PM manejó Playwright en
> persona contra el frontend `view` en local (sólo el frontend; **sin backend**; toda la API respondida
> con datos simulados y ninguna petición fuera de la máquina) y revisó cada captura contra los
> contratos de pantalla ([contador](FASE_ICR_ANEXO_CONTRATO_DE_PANTALLA_CONTADOR_2026-12-02.md),
> [supervisor](FASE_ICR_ANEXO_CONTRATO_DE_PANTALLA_SUPERVISOR_2026-12-02.md)). Capturas `pm-01`…`pm-25`
> en `.playwright-mcp/` (carpeta ignorada por git). Tipografía de respaldo: Google Fonts bloqueado a propósito.

## Contador (teléfono 390 × 844 y 390 × 490 con teclado; claro y oscuro)

| Sev | Hallazgo | Captura |
|---|---|---|
| 🔴 | Con el teclado abierto no se ven «Anotar» ni la unidad: el campo de escaneo y la cantidad en columna ocupan el alto | pm-05 |
| 🔴 | «Lo cuenta otro» muestra **«✓ Anotado»** aunque no se anotó (veracidad), más un aviso efímero | pm-11 |
| 🔴 | «Código desconocido» partido en tres columnas ilegibles | pm-10 |
| 🟠 | «Terminé el anaquel» es lo más llamativo de la pantalla desde que se llega | pm-03, pm-07 |
| 🟠 | Cantidad «0» y «Anotar» visibles antes de escanear un producto | pm-03 |
| 🟠 | Fila duplicada «Llevas 9 PZA…» con siglas bajo «Anotar» | pm-07, pm-09 |
| 🟠 | Doble escaneo: «Sumar» como principal cuando lo más probable es doble toque | pm-09 |
| 🟠 | «Está vacío» ambiguo (¿nivel o anaquel?); textos de inicio con «Terminar» y «teórico» | pm-01, pm-03 |
| 🟡 | Rótulos en mayúsculas chicas; «elige el nivel (5)»; cámara en color de acción; plural «1 productos»; «y Enter» | varias |
| ✅ | Ventana de cambio de anaquel; presentación «Caja de 24 piezas»; «3 cajas × 24 = 72 piezas»; «Anotar 3 cajas = 72 piezas»; tarjeta «Anotado» con nivel; ventana de doble escaneo; ventana de niveles con «Todos están vacíos»; modo oscuro legible | pm-02, 06, 07, 08, 09, 12 |

## Supervisor (tableta 768 × 1024; claro y oscuro)

| Sev | Hallazgo | Captura |
|---|---|---|
| 🔴 | Encima del panel sigue el encabezado viejo: «En vivo», «Contados 815/4286», «Sin contar (vuelta 1 de 2) 1,328» en rojo y «Completa el 100 % de la pasada»: otra cobertura y 550 px antes del panel | pm-20 |
| 🟠 | Desglose: «puede estar sin señal» con última captura hace 4 min; «sin fila en la cola»; «en CJA, PZA»; «Pasaron» | pm-23 |
| 🟠 | «Ir con Martín Ochoa» parece texto, no botón; pestañas «Exactitud (IRA)» y «Pasillos» (catálogo muerto) | pm-20 |
| 🟠 | El aviso «Instalar Mega Dulces» tapa ambas pantallas durante el conteo | pm-01, pm-20 |
| ✅ | «1 cosa te espera», «Atiende ahora» con dato completo, avance en texto, mapa con texto + ícono + color, desglose ciego, «1 de 5 revisiones cumplidas», modo oscuro | pm-20, 22, 23, 24, 25 |

**Dueños:** contador → agente L (dueño de la pantalla desde que H entregó); panel → agente R; detalle del
folio y aviso de instalación → integración. **Ronda 2:** el PM vuelve a capturar cuando entreguen.
