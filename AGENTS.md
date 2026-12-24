# AGENTS.md — dys-plataforma

Instrucciones para toda IA que trabaje en este repositorio.

## Antes de nada: aquí solo hay código

Este repositorio es **público y lleva solo código**. Todo lo demás está en un repositorio **privado**: **`DysTelefonica/dys-plataforma-docs`**. Allí están las reglas completas, las skills, las decisiones, el diseño, las guías, los planes y la documentación de cada aplicación.

1. **Lea primero** el `AGENTS.md` de `dys-plataforma-docs` y el de su aplicación (`apps/<app>/AGENTS.md`, también allí). El clon privado está junto al clon principal de este:
   `ls "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/../dys-plataforma-docs/AGENTS.md"`
2. **Escriba allí** todo lo que no sea código. Aquí no se crean `docs/`, `design/`, `odd/` ni documentos sueltos.
3. **Si no lo tiene o no puede acceder, pare y pídalo.** No deje nada aquí «de momento»: lo que se publica no se puede retirar.
4. **Usuarios, contraseñas, direcciones de los entornos y capturas** no se suben a ningún repositorio, tampoco al privado, ni en código, commits, issues o PR.

## Suplemento local temporal (puentes de team-skills)

| Skill | Cuándo | Ruta |
| --- | --- | --- |
| `documentacion-privada` | Documentar, decisión, diseño, informe, guía, roadmap, plan, `odd/tasks`, skill, `AGENTS.md`, usuarios o direcciones de un entorno, o no saber si algo puede ser público | [SKILL.md](.agents/skills-puente/documentacion-privada/SKILL.md) |

## Reglas del código

- `apps/<a>` no importa nada de `apps/<b>`; lo común va en `paquetes/`. Lo comprueba `pnpm check:limites`.
- Un PR cambia una sola aplicación, salvo un paquete compartido o un cambio transversal, y entonces lo dice.
- Datos de prueba siempre inventados y sin nombres que parezcan de personas («Persona Prueba01»). Correos `.invalid` o `.test`; si una regla exige el dominio corporativo, la parte local empieza por `prueba`, `uat` o `cert-`. Lo comprueba en parte `pnpm check:publico`: los nombres, revíselos usted.
- Textos de la aplicación en castellano; código, identificadores y commits, en inglés.

## Comandos

- Instalar: `pnpm install` en la raíz (un solo lockfile).
- Trabajar en una aplicación: `pnpm --filter <nombre-del-paquete> <script>` (`check`, `typecheck`, `test`, `build`).
- Antes de subir: `pnpm check:limites` y `pnpm check:publico`.

<!-- personal-skills:slice:dys-plataforma @ v2ca31de -->

## Antes de nada: aquí solo hay código

Este repositorio es **público y lleva solo código**. Todo lo demás está en un repositorio **privado**: **`DysTelefonica/dys-plataforma-docs`**. Allí están las reglas completas, las skills, las decisiones, el diseño, las guías, los planes y la documentación de cada aplicación.

1. **Lea primero** el `AGENTS.md` de `dys-plataforma-docs` y el de su aplicación (`apps/<app>/AGENTS.md`, también allí). El clon privado está junto al clon principal de este:
   `ls "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/../dys-plataforma-docs/AGENTS.md"`
2. **Escriba allí** todo lo que no sea código. Aquí no se crean `docs/`, `design/`, `odd/` ni documentos sueltos.
3. **Si no lo tiene o no puede acceder, pare y pídalo.** No deje nada aquí «de momento»: lo que se publica no se puede retirar.
4. **Usuarios, contraseñas, direcciones de los entornos y capturas** no se suben a ningún repositorio, tampoco al privado, ni en código, commits, issues o PR.

| Skill | Cuándo | Ruta |
| --- | --- | --- |
| `documentacion-privada` | Documentación, dónde documentar, decisión, diseño, informe, guía, roadmap, plan, `odd/tasks`, `AGENTS.md` de una aplicación, skill nueva, usuarios o direcciones de un entorno, capturas, repositorio privado, o no saber si algo puede ser público | [SKILL.md](.agents/skills/documentacion-privada/SKILL.md) |
<!-- /personal-skills:slice:dys-plataforma -->
