Sistema para apps móviles de vida compartida: tranquilo, suave y claro. Nace de **Homie** (gestión de un hogar compartido: gastos, tareas, calendario y miembros) y sirve como base para cualquier app nueva de la misma familia.

Tres ideas lo resumen:

1. **Neutro primero.** La pantalla es blanca y gris claro; el índigo de marca (`primary-600`) aparece solo donde hay una acción o un estado activo.
2. **Formas blandas.** Todo lo táctil es píldora o círculo (`radius-full`); lo que contiene información es una tarjeta de esquinas suaves (`radius-xl`).
3. **Separar con relleno, no con líneas.** Las tarjetas se distinguen por `surface-card` sobre `surface-page`, sin borde ni sombra. Las sombras quedan reservadas para lo que flota.

## Contenido y tono

- La interfaz está en **inglés**, con frases cortas y cercanas, en segunda persona: "Good morning, Juan", "Keep track of your Housing", "Go to tasks".
- Títulos de sección en mayúscula inicial por palabra ("Home Members", "My tasks" se mantiene como nombre propio). Botones con verbo: "Create residence", "Join", "Settle up".
- Montos con código de moneda y separador de miles: `COP 150,000`. Las deudas llevan signo: `-COP 366,000` en `text-negative`; los saldos a favor van en `text-positive`. El color nunca es la única señal.
- Fechas y metadatos con punto medio: `Yesterday · 2:35 PM`, `Due in 3 days · $1,200`.
- Sin emoji en la interfaz. Los íconos hacen ese trabajo.
- Nombres de personas tal cual los escribe el usuario; "(me)" identifica al usuario actual en listas de miembros.

## Color

- Fondo de pantalla: `surface-page`. Tarjetas, filas y la tab bar: `surface-card`. Botones circulares e inputs de selección: `surface-pill`.
- Texto principal en `text-primary`; descripciones en `text-secondary`; horas y datos menores en `text-tertiary`. `text-placeholder` solo dentro de campos vacíos (3.9:1, por debajo de AA a propósito).
- **Una acción primaria por pantalla** con `action-primary` y texto `text-inverse`. Las demás acciones usan el botón secundario (`surface-card`) o de acento (`accent-button`).
- El botón de añadir (+) usa `action-fab`, más oscuro que `action-primary`, para no confundirse con los botones del contenido. Su ícono va en `icon-inverse`.
- La pestaña activa de la navegación es una píldora sólida `surface-nav-active` con ícono `icon-nav-active` y etiqueta `text-nav-active` en negrita.
- Los colores `task-*` y `category-*` solo se usan en chips de categoría y tiles de gasto, siempre con `text-on-color` / `icon-on-color` encima (o `text-on-strong-color` sobre `category-rent` y `chart-1`). No los uses como fondos de sección.
- `accent-purple-surface` marca una sola tarjeta destacada por pantalla (por ejemplo, My tasks).
- Errores y acciones destructivas: `text-danger`. Vencimientos: `text-due` en `caption-medium`.
- **Tema oscuro:** cada token semántico tiene su valor oscuro. Las escalas `primary-*` y `neutral-*` no cambian; nunca las uses directamente en componentes, usa los tokens semánticos para que el tema oscuro funcione solo.

## Tipografía

- Una sola familia: **Rethink Sans** (Google Fonts), pesos 400, 500 y 700. Altura de línea automática de la fuente (≈1.3), excepto `body-md-paragraph` (150 %).
- Jerarquía de una pantalla típica: `title-md` para encabezados de sección → `body-lg-medium` para el título de cada ítem → `caption` para su descripción.
- `title-lg-bold` solo para el título de la top bar y el nombre de la residencia. `display` como máximo una vez por pantalla (cifras grandes).
- Montos siempre en `body-lg-bold`. Etiquetas de botón en `body-lg-bold`.
- `micro` solo para etiquetas de tab bars compactas y badges; nunca para frases.
- Bloques de título + subtítulo: separados por `space-0.5` (2px).

## Espaciado y layout

- Diseña a **412 × 917** (ancho `size-screen`). Margen lateral `space-5` (20px); margen superior `space-12` (48px) debajo de la status bar.
- Todo se construye con **auto-layout** (en código: flex column/row con `gap`, nunca márgenes sueltos).
- Ritmo vertical de una pantalla: `space-6` (24px) entre secciones, `space-3` (12px) entre el encabezado de sección y su contenido y entre ítems, `space-2` (8px) dentro del encabezado de sección.
- Tarjetas: padding `space-4` (16px), gap interno `space-2`–`space-3`. Filas de lista: padding vertical `space-3`, gap `space-3`.
- Alto mínimo de cualquier elemento táctil: `size-touch` (44px).
- Deja `space-16` (64px) libres al final del scroll para que la tab bar no tape el último contenido.

## Radios, bordes y sombras

- `radius-full`: botones circulares, avatares, chips, tags, segmentos, switch, pestaña activa.
- `radius-xl` (12px): botones rectangulares, campos de texto, tarjetas y filas.
- `radius-2xl` (16px): tarjetas grandes y selector de residencia; también el FAB en Android.
- `radius-3xl` (24px): docks flotantes y bottom sheets.
- Bordes de 1px solo en campos (`border-input`), tags (`tag-border`) y la tab bar elevada (`border-default`).
- Sombras: `shadow-soft-2` para la tab bar cuando hay contenido pasando por detrás, `shadow-soft-3` para el FAB flotante, `shadow-soft-4` para modales. Nunca en tarjetas.

## Iconografía

- Set **Lucide** (lucide.dev), trazo de 2px, esquinas redondeadas. En Figma están convertidos a relleno como `Homie Icon/*`.
- Tamaños: `size-icon-sm` 16 (chips, avatares de miembro), `size-icon-md` 20 (botones, campos, chevrons), `size-icon-lg` 24 (filas, icon buttons), `size-icon-nav` 28 (tab bar y FAB).
- Color siempre desde un token `icon-*`: `icon-default` en acciones, `icon-muted` en apoyo, `icon-nav` / `icon-nav-active` en la navegación.
- Los íconos de la navegación principal son fijos: Dashboard → `house`, Housing → `wallet`, Tasks → `list-checks`, Calendar → `calendar`, añadir → `plus`.

## Navegación principal (tab bar)

- Cuatro destinos con etiqueta + botón de añadir **en el centro**. El usuario prefirió el + central en todas las exploraciones.
- **Versión estándar** (componente actual): barra `surface-card` con muesca curva detrás del FAB de 62px (`action-fab`, círculo). Si el contenido pasa por debajo, usa la variante elevada: degradado de `surface-page` sobre la barra, línea `border-default` y `shadow-soft-2`.
- **iOS (exploración):** cápsula flotante translúcida (blanco 72 % + desenfoque de fondo 24px + borde blanco) con el + como círculo aparte; al hacer scroll se reduce a la pestaña activa y muestra un accesorio contextual (próxima tarea).
- **Android (exploración):** barra a lo ancho en `primary-50`, sin muesca, con el FAB centrado dentro de la barra, cuadrado con `radius-2xl`; pestañas con indicador de píldora de 56 × 32 y etiqueta en `caption`. Añade la barrita de gestos del sistema.
- En cualquier plataforma: pestaña activa = píldora sólida + etiqueta en negrita. Nunca indiques la pestaña activa solo con color.

## Accesibilidad

- Texto normal ≥ 4.5:1 y texto grande e íconos ≥ 3:1 en ambos temas. Todos los pares de este sistema lo cumplen, salvo `text-placeholder` (3.9:1), que solo se usa en campos vacíos.
- El estado nunca depende solo del color: deudas con signo menos, pestaña activa con píldora y negrita, tareas hechas con check.
- Zona táctil mínima de 44 × 44, aunque el elemento visible sea más pequeño (chips, back button de 32px).

## Pendiente

- No hay logotipo: el nombre se escribe en Rethink Sans.
- La fuente se carga desde Google Fonts; no hay archivos de fuente propios.
- Las vistas previas de componentes son recreaciones en HTML de los componentes de Figma (`Homie P/*`); las notas de uso parafrasean el archivo.
- La tab bar por plataforma (iOS / Android) sigue en exploración; la versión estándar es la única implementada como componente.
