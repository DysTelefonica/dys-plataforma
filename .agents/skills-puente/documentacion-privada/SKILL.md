---
name: documentacion-privada
description: "Trigger: documentar, docs, decisión, diseño, informe, guía, roadmap, plan, odd/tasks, skill, AGENTS.md, usuarios o direcciones de un entorno. Qué va en dys-plataforma (código) y qué en dys-plataforma-docs (privado)."
license: Apache-2.0
metadata:
  author: dys-plataforma
  version: "0.1"
---

## Activation

Cargue esta skill al empezar a trabajar en `dys-plataforma` y siempre que vaya a crear, mover o buscar algo que no sea código.

**Do NOT load when:** solo va a cambiar código y sus pruebas, y ya ha leído el `AGENTS.md` del repositorio privado en esta sesión.

## Hard Rules

- **HR-1** — `dys-plataforma` es público y lleva **solo código**. Todo lo demás MUST ir a `DysTelefonica/dys-plataforma-docs`, que es privado.
- **HR-2** — MUST leer el `AGENTS.md` del repositorio privado, y el de `apps/<app>/` que toque, antes de escribir código: ahí están las reglas, las skills y las decisiones.
- **HR-3** — Usuarios, contraseñas, direcciones de los entornos y capturas MUST NOT subirse a ningún remoto, tampoco al privado. Van en `docs-local/` del clon privado, que Git ignora. Vale también para commits, issues y PR.
- **HR-4** — Si el repositorio privado no está clonado o no tiene acceso, MUST pararse y pedirlo. MUST NOT dejar el documento en `dys-plataforma` «de momento»: lo publicado no se puede retirar.
- **HR-5** — Un cambio de código que cambia el comportamiento MUST llevar su documentación en un PR del privado, que cita el PR público. El PR público MUST NOT copiar contenido interno.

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
| No sabe si algo es público | Trátelo como privado |

## Execution Steps

1. Localice el clon privado. Está junto al clon principal del código, también si trabaja en un worktree:
   `ls "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/../dys-plataforma-docs/AGENTS.md"`
2. Si no aparece, clónelo ahí: `gh repo clone DysTelefonica/dys-plataforma-docs`. Si no tiene acceso, aplique HR-4.
3. Actualícelo (`git pull --ff-only`) y lea su `AGENTS.md` y el de la aplicación.
4. Escriba cada cosa donde dice la tabla. En el privado, trabaje en una rama y abra su PR.
5. Antes de subir nada al público: `pnpm check:publico`.

## Output Contract

| Key | Type | Description |
|---|---|---|
| `status` | string | `"success"` o `"blocked"` (sin acceso al privado). |
| `private_docs` | array | Rutas creadas o cambiadas en `dys-plataforma-docs`; `[]` si el cambio no necesita documentación, con el motivo. |
| `public_check` | string | Resultado de `pnpm check:publico`. |

## Anti-patterns

| Symptom | Fix |
|---|---|
| Se crea `docs/`, `design/`, `odd/` o un `.md` suelto en `dys-plataforma` | Moverlo al privado antes de hacer el commit. |
| El PR público explica una decisión interna o cita un entorno | Describir solo el cambio de código; el resto, en el PR privado. |
| Se copia una skill o un `AGENTS.md` del privado al público | Quitarlo; se leen desde el clon privado. |
