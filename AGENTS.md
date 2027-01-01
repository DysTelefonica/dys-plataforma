# AGENTS.md — dys-plataforma

Instrucciones para toda IA que trabaje en este repositorio.

## Antes de integrar en main: UAT con evidencias

- Lo que se integre en `main` con funcionalidad visual (`apps/<app>/src/web/**`, `apps/<app>/uat/**`, `apps/<app>/src/shared/**` o `paquetes/ui/**`) no se puede fusionar sin la UAT automática de navegador ejecutada sobre el SHA exacto de la PR y sin el informe y las capturas (snapshots) de esa ejecución enlazados como evidencia. No valen Vitest en verde ni una afirmación, ni capturas de otra ejecución o de otro commit.
- La evidencia la aporta quien entrega en el cuerpo de la PR: SHA completo de 40 caracteres y enlace al informe o al artifact con las capturas.
- La garantía vive en el repositorio: workflow `<app>-uat` en `.github/workflows/` y guard `scripts/check-uat.mjs` dentro de `limites`, ya en modo exigente (`UAT_GUARD_MODO=exigente`): si falta la evidencia, el check falla.

<!-- personal-skills:slice:dys-plataforma @ va305fd5 -->

## Antes de nada: aquí solo hay código

Este repositorio es **público y lleva solo código**. Todo lo demás está en un repositorio **privado**: **`DysTelefonica/dys-plataforma-docs`**. Allí están las reglas completas, las skills, las decisiones, el diseño, las guías, los planes y la documentación de cada aplicación.

1. **Lea primero** el `AGENTS.md` de `dys-plataforma-docs` y el de su aplicación (`apps/<app>/AGENTS.md`, también allí). El clon privado está junto al clon principal de este:
   `ls "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/../dys-plataforma-docs/AGENTS.md"`
2. **Escriba allí** todo lo que no sea código. Aquí no se crean `docs/`, `design/`, `odd/` ni documentos sueltos.
3. **Si no lo tiene o no puede acceder, pare y pídalo.** No deje nada aquí «de momento»: lo que se publica no se puede retirar.
4. **Usuarios, contraseñas, direcciones de los entornos y capturas** no se suben a ningún repositorio, tampoco al privado, ni en código, commits, issues o PR.
5. **Para crear, abrir, levantar, consultar o modificar una issue**, lea antes la skill `github-issues` del repositorio privado; si solo va a abrirla, bastan esa skill y la `issue-creation` a la que remite. Aquí solo se abren issues de código de una aplicación o de un paquete compartido; las de arquitectura, seguridad, infraestructura y planificación van al privado.

| Skill | Cuándo | Ruta |
| --- | --- | --- |
| `documentacion-privada` | Documentación, dónde documentar, decisión, diseño, informe, guía, roadmap, plan, `odd/tasks`, `AGENTS.md` de una aplicación, skill nueva, usuarios o direcciones de un entorno, capturas, repositorio privado, o no saber si algo puede ser público | [SKILL.md](.agents/skills/documentacion-privada/SKILL.md) |
<!-- /personal-skills:slice:dys-plataforma -->

## Sesión nueva: contexto completo

**Cargue lo primero la skill [`contexto-proyecto`](.agents/skills/contexto-proyecto/SKILL.md)**, y siempre que dude de si puede hacer algo. Dice qué leer, qué no se puede romper y a quién preguntar.

| Skill | Cuándo | Ruta |
| --- | --- | --- |
| `contexto-proyecto` | Sesión nueva, empezar con una aplicación, cómo se entra, pase, qué está certificado, PostgreSQL, tablas legacy, qué puedo hacer y qué no, a quién pregunto | [SKILL.md](.agents/skills/contexto-proyecto/SKILL.md) |

## Reglas del código

- `apps/<a>` no importa nada de `apps/<b>`; lo común va en `paquetes/`. Lo comprueba `pnpm check:limites`.
- Un PR cambia una sola aplicación, salvo un paquete compartido o un cambio transversal, y entonces lo dice.
- Datos de prueba siempre inventados y sin nombres que parezcan de personas («Persona Prueba01»). Correos `.invalid` o `.test`; si una regla exige el dominio corporativo, la parte local empieza por `prueba`, `uat` o `cert-`. Lo comprueba en parte `pnpm check:publico`: los nombres, revíselos usted.
- Textos de la aplicación en castellano; código, identificadores y commits, en inglés.
- La estructura y los permisos legacy certificados (réplicas `*legacy*`, migraciones, `esquema-legacy.json`, `permisos-rol.sql`, `grants-web.sql`, `ddl-*.sql`, el propio guard y su registro) solo cambian con autorización de SANEAMIENTO. Lo comprueba `pnpm check:cert-legacy`: la PR que los toca debe añadir en `scripts/autorizaciones-saneamiento.json` una entrada `{ "ruta_glob", "head_sha", "motivo", "autorizada_por": "saneamiento" }` con el `head_sha` exacto de la cabeza de la PR. Los datos inventados de UAT (`apps/*/uat/datos/*.sql`) quedan fuera.

## UAT de navegador y cambios visuales

- Toda PR que toque `apps/<app>/src/web/**`, `apps/<app>/uat/**`, `apps/<app>/src/shared/**` o `paquetes/ui/**` llega a la conformidad con el enlace a las capturas de la UAT ejecutada sobre ese commit y su SHA exacto de 40 caracteres. No cuentan Vitest en verde ni una afirmación.
- La evidencia es el informe y las capturas de esa ejecución concreta: no valen capturas de otro commit ni de otra ejecución.
- La garantía vive en el repositorio: el workflow `<app>-uat` ejecuta la UAT en CI y publica el informe y las capturas como artifact, y `scripts/check-uat.mjs`, dentro de `limites`, falla en modo exigente si falta la evidencia.
- La evidencia se aporta en el cuerpo de la PR: SHA exacto probado, fecha y enlace al informe con sus capturas.
- Las aplicaciones que todavía no tienen job `<app>-uat` mantienen la evidencia manual hasta que adoptan el mismo patrón.

## Comandos

- Instalar: `pnpm install` en la raíz (un solo lockfile).
- Trabajar en una aplicación: `pnpm --filter <nombre-del-paquete> <script>` (`check`, `typecheck`, `test`, `build`).
- Antes de subir: `pnpm check:limites`, `pnpm check:publico`, `pnpm check:seguridad` y `pnpm check:cert-legacy`.
