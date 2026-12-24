---
name: documentacion-privada
description: "Trigger: documentación, dónde documentar, docs, decisión, diseño, informe, guía, roadmap, plan, odd/tasks, AGENTS.md de una aplicación, skill nueva, usuarios o direcciones de un entorno, capturas, repositorio privado, no saber si algo puede ser público. Reparto entre dys-plataforma (público, solo código) y dys-plataforma-docs (privado, todo lo demás)."
license: Apache-2.0
metadata:
  author: ardelperal
  version: "1.0.0"
  last_verified: 2026-12-24
  scope: ['dys-plataforma']
  auto_invoke: ['working in dys-plataforma', 'writing anything that is not code for dys-plataforma']
  tiers: ['dys-plataforma']
  publishable: true
---

## Activation

Cárguela al empezar a trabajar en `DysTelefonica/dys-plataforma` o en `DysTelefonica/dys-plataforma-docs`, y siempre que vaya a crear, mover o buscar algo que no sea código: una decisión, un diseño, una guía, un plan, un informe, una skill, un `AGENTS.md` o un dato de un entorno.

El fallo que evita: dejar documentación o datos internos en el repositorio público. Lo que se publica no se puede retirar, ni siquiera reescribiendo el historial.

**No la cargue** si solo va a cambiar código y sus pruebas y ya ha leído en esta sesión el `AGENTS.md` del repositorio privado y el de su aplicación.

## Hard Rules

- **HR-1** — `dys-plataforma` es **público** y lleva **solo código**. Todo lo demás va a `DysTelefonica/dys-plataforma-docs`, que es **privado**.
- **HR-2** — Lea el `AGENTS.md` del repositorio privado, y el de `apps/<app>/` de la aplicación que toque, antes de escribir código. Ahí están las reglas, las skills y las decisiones.
- **HR-3** — Usuarios, contraseñas, direcciones de los entornos y capturas no se suben a ningún remoto, tampoco al privado, ni en ficheros, commits, issues o PR. Van en `docs-local/` del clon privado, que Git ignora.
- **HR-4** — Si el repositorio privado no está clonado o usted no tiene acceso, **pare y pídalo**. No deje el documento en `dys-plataforma` «de momento».
- **HR-5** — Un cambio de código que cambia el comportamiento lleva su documentación en un PR del privado, que cita el PR público. El PR público describe solo el cambio de código y no copia contenido interno.
- **HR-6** — Si no sabe si algo puede ser público, trátelo como privado.

## Decision Gates

| Qué va a escribir | Dónde |
|---|---|
| Código, pruebas, migraciones, compilación, CI | `dys-plataforma` |
| Cómo instalar, compilar y probar una aplicación | `README.md` de la aplicación, en `dys-plataforma`, breve y sin datos de entornos |
| Decisión, diseño, guía, roadmap, contrato, certificación, informe | `dys-plataforma-docs/docs/` o `dys-plataforma-docs/apps/<app>/docs/` |
| Plan de trabajo de una tarea (`odd/tasks/`) | `dys-plataforma-docs/odd/tasks/` |
| Despliegue de un entorno | `dys-plataforma-docs/apps/<app>/deploy/`, sin direcciones ni claves |
| Skill o regla para agentes | `dys-plataforma-docs/.agents/skills/` y su fila en el `AGENTS.md` privado |
| Usuario, contraseña, dirección o captura | `dys-plataforma-docs/docs-local/` (no se sube) |
| No sabe si algo es público | Privado (HR-6) |

## Execution Steps

1. **Localice el clon privado.** Está junto al clon principal del código, también si trabaja en un worktree:
   `ls "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/../dys-plataforma-docs/AGENTS.md"`
2. **Si no aparece, clónelo ahí:** `gh repo clone DysTelefonica/dys-plataforma-docs`. Sin acceso, aplique HR-4.
3. **Actualícelo** (`git pull --ff-only`) y lea su `AGENTS.md` y el de la aplicación.
4. **Escriba cada cosa donde dice la tabla.** En el privado, trabaje en una rama y abra su PR.
5. **Antes de subir nada al público,** ejecute `pnpm check:publico` y revise usted los nombres de los datos de prueba.

## Output Contract

| Key | Type | Description |
|---|---|---|
| `status` | string | `"success"` o `"blocked"` (sin acceso al privado). |
| `private_docs` | array | Rutas creadas o cambiadas en `dys-plataforma-docs`; `[]` si el cambio no necesita documentación, con el motivo. |
| `public_check` | string | Resultado de `pnpm check:publico`. |

## Anti-patterns

| Symptom | Fix |
|---|---|
| Se crea `docs/`, `design/`, `odd/` o un `.md` suelto en `dys-plataforma` | Moverlo al privado antes del commit. |
| El PR público explica una decisión interna o cita un entorno | Describir solo el cambio de código; el resto, en el PR privado. |
| Se copia una skill o un `AGENTS.md` del privado al público | Quitarlo; se leen desde el clon privado. |
| Se deja algo en el público porque el privado no estaba a mano | Parar y pedir el acceso (HR-4). |
