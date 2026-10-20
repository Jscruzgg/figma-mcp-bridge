Botón rectangular de 44px de alto para acciones de pantalla, en tres tipos: Primary, Secondary y Accent.

## Cuándo usarlo
- **Primary** (`action-primary` + `text-inverse`): la acción principal. Una sola por pantalla.
- **Secondary** (`surface-card` + `text-primary`): acciones alternativas o de cancelar.
- **Accent** (`accent-button` + `text-primary`): una acción secundaria que debe destacar sin competir con la primaria.

## Medidas
- Alto mínimo `size-touch` (44px), padding horizontal `space-4`, gap `space-2`, radio `radius-xl`.
- Etiqueta en `body-lg-bold`; ícono opcional a la izquierda de `size-icon-md` (20px).
- En formularios y pantallas de onboarding, ancho completo.

## Lo que aporta quien lo usa
- La etiqueta: un verbo claro ("Create residence", "Settle up").
- El ícono, solo si aclara la acción.

## No hacer
- No pongas dos botones Primary juntos.
- No uses `action-fab` en botones de contenido: ese color es exclusivo del botón de añadir.
