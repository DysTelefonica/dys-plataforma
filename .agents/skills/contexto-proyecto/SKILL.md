---
name: contexto-proyecto
description: "Trigger: sesión nueva, empezar a trabajar en una aplicación, no conformidades, expedientes, lanzadera, servicios comunes, cómo se entra en una aplicación, login, pase, qué está certificado, PostgreSQL, tablas legacy, migración de base de datos, qué puedo hacer y qué no, a quién pregunto, duda. Lo primero que lee toda sesión en dys-plataforma: el contexto completo, los límites y a quién preguntar."
license: Apache-2.0
metadata:
  author: ardelperal
  version: "1.0.0"
  last_verified: 2026-12-26
  scope: ['dys-plataforma']
---

## Activation

Cárguela **lo primero** en toda sesión nueva y siempre que dude de si puede hacer algo. Este repositorio es público, así que aquí están solo las reglas; el detalle se lee en el clon privado, `dys-plataforma-docs`.

## Lectura obligatoria

Localice el clon privado y actualícelo (`git pull --ff-only`):

`ls "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/../dys-plataforma-docs/AGENTS.md"`

Lea **enteros**, por este orden, antes de escribir código:

1. `docs/contexto-general.md`: qué es el proyecto, cómo se entra, qué está certificado, entornos, reglas y errores ya cometidos.
2. `apps/<app>/AGENTS.md`.
3. `apps/<app>/docs/que-puede-y-que-no.md`, si existe: qué hace la sesión sola, qué pregunta, qué no hace nunca, y cada tarea.
4. `apps/<app>/docs/contrato-postgresql.md`: cada tabla y qué puede hacer la web con ella.
5. `.agents/skills/nueva-aplicacion/SKILL.md`, la skill maestra, y la de la parte que toque.
6. `odd/tasks/<app>-web.md`, el plan, y `apps/<app>/docs/roadmap.md`.

Si no tiene acceso al clon privado, pare y pídalo.

## Hard Rules

- **HR-1. No se rompe la certificación.** Ninguna aplicación web cambia un esquema `*_legacy` de la base común: ni tablas, ni columnas, ni claves, ni índices, ni identidades. Se escribe lo mismo que escribe la aplicación de origen.
- **HR-2. Solo se entra desde la Lanzadera.** Ninguna aplicación tiene pantalla de acceso, contraseña ni sesión propias: recibe un pase firmado y lo comprueba con `@dys/identidad`.
- **HR-3. Los permisos salen del pase.** Cada ruta los comprueba en el servidor.
- **HR-4. Un identificador lo da la base.** Nunca «el último más uno». Si la tabla no tiene identidad, no se da de alta y se pregunta.
- **HR-5. Un solo PostgreSQL para todas y no se borran datos de personas.** Ninguna aplicación trae el suyo. Las migraciones solo añaden.
- **HR-6. Ante la duda, se pregunta a SANEAMIENTO antes de hacerlo**, y mientras tanto se sigue con lo que no dependa de ello.
- **HR-7. SANEAMIENTO da el conforme** a cada PR, los turnos de Docker y de la base de ensayo, y publica las versiones.

## Decision Gates

| Situación | Acción |
|---|---|
| Está en la lista «Puede hacerlo sola» de su aplicación | Hacerlo |
| Está en «Pregunta antes» | Preguntar con opciones y la recomendada |
| Está en «Nunca» | No hacerlo, aunque parezca que lo resuelve |
| No está en ninguna, o dos documentos se contradicen | Preguntar; no elegir |

## Execution Steps

1. Leer los seis documentos.
2. Escribir a SANEAMIENTO, con sus palabras: cómo se entra en la aplicación, qué está certificado, qué no puede hacer todavía y por qué, y cuál es su siguiente tarea.
3. Esperar su visto bueno antes del primer cambio en la base. Lo demás puede empezar.

## Output Contract

| Key | Type | Description |
|---|---|---|
| `leido` | array | Documentos leídos enteros |
| `resumen` | string | Entrada, certificación, límites y siguiente tarea |
| `dudas` | array | Lo que se pregunta a SANEAMIENTO; `[]` si no hay |

## Anti-patterns

| Symptom | Fix |
|---|---|
| La sesión pregunta al propietario cómo se entra | Leer el paso 1; está escrito |
| Se añade una identidad o una columna a la réplica «para que funcione» | Quitarla y preguntar (HR-1, HR-4) |
| Se copia aquí un documento del privado | Quitarlo; se lee desde el clon privado |
