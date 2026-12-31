## Summary
<!-- Describe brevemente el cambio y referencia la issue (`Closes #N` o `Refs #N`). -->
- Issue: Closes #
-

## Verification
<!-- Indica los comandos ejecutados y el resultado observado. Si toca interfaz web, incluye la referencia a la UAT y sus capturas sobre este SHA; si no toca UI, indícalo explícitamente. -->
- `pnpm --filter <paquete> check`:
- `pnpm --filter <paquete> typecheck`:
- `pnpm --filter <paquete> test`:
- `pnpm --filter <paquete> build`:
- `pnpm check:limites`, `pnpm check:seguridad`, `pnpm check:publico`:

## Excepción de tamaño
<!-- Rellenar solo si la PR supera las 400 líneas modificadas y no puede dividirse en una cadena sin romper `main`. La etiqueta `size:exception` la aplica exclusivamente el mantenedor tras evaluar estas cuatro respuestas. -->

1. **¿Qué parte puede ir antes en una PR propia sin romper `main` (refactor previo, puerto o servicio con sus tests, docs)?**
2. **¿Se puede partir por sub-comportamiento o por capa (dominio → ruta → plantilla + e2e)?**
3. **¿Hay cambios que no se pidieron (formato, renombrados, limpieza)?**
4. **Si se fusiona solo la primera mitad, ¿qué se rompe exactamente en `main`? Nombra el test o el fichero concreto.**
