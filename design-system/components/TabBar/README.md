Navegación principal: cuatro destinos con etiqueta y el botón de añadir en el centro.

## Estructura
- Barra `surface-card` de ancho completo, padding 16 / 16 / 28, con muesca curva (radio 40) detrás del FAB.
- Pestañas: píldora de 64 × 40 con ícono de 28 + etiqueta `caption`. Activa: píldora `surface-nav-active`, ícono `icon-nav-active`, etiqueta `text-nav-active` en negrita. Inactiva: `icon-nav` y `text-secondary`.
- FAB: círculo de 62px en `action-fab` con + de 28px en `icon-inverse`, sobresaliendo 25px por encima de la barra.
- Variante **Elevated**: cuando el contenido pasa por debajo, añade el degradado de `surface-page` encima de la barra, línea `border-default` y `shadow-soft-2`.

## Destinos fijos
Dashboard (`house`), Housing (`wallet`), + , Tasks (`list-checks`), Calendar (`calendar`).

## Por plataforma (en exploración)
- **iOS**: cápsula flotante translúcida (relleno blanco 72 %, desenfoque 24, borde blanco), + como círculo separado; al hacer scroll se reduce a la pestaña activa y un accesorio contextual.
- **Android**: barra en `primary-50` sin muesca, FAB centrado dentro de la barra con `radius-2xl`, indicador de píldora de 56 × 32 y barrita de gestos.

## No hacer
- No marques la pestaña activa solo con color; siempre píldora + negrita.
- No pongas más de 4 destinos.
