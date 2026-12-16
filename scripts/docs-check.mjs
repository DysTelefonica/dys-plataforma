import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILLS_START = "<!-- skills:inicio -->";
const SKILLS_END = "<!-- skills:fin -->";
const REQUIRED_SKILL_HEADINGS = [
  "## Contrato de activación",
  "## Reglas duras",
  "## Decisiones",
  "## Pasos",
  "## Salida",
  "## Referencias",
];
const MAX_SKILL_LINES = 120;
const PLACEHOLDER = "Pendiente de describir";
const IGNORED_DIRS = new Set([".git", "node_modules", "dist", "odd"]);
const IGNORED_PREFIXES = ["uat/.resultados"];
const NON_CAPABILITY_SERVER_FILES = new Set([
  "app.ts",
  "config.ts",
  "db.ts",
  "index.ts",
  "legacy-types.ts",
  "migrate.ts",
  "migrator.ts",
  "seed.ts",
  "seed-catalogos.ts",
  "seed-datos.ts",
  "web-types.ts",
]);

function normalizePosix(p) {
  return p.split(path.sep).join("/");
}

function readUtf8(filePath) {
  return fs.readFileSync(filePath, "utf8");
}

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return null;
  const raw = match[1];
  const fields = {};
  for (const line of raw.split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    let value = kv[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    fields[kv[1]] = value;
  }
  return fields;
}

function extractTrigger(description) {
  const match = description.match(/^Trigger:\s*([^.]+)\./i);
  if (!match) return null;
  const phrase = match[1].trim();
  if (!phrase) return null;
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

function collectSkills(rootDir, errors) {
  const skillsDir = path.join(rootDir, ".agents", "skills");
  if (!fs.existsSync(skillsDir)) return [];
  const entries = fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b));

  const skills = [];
  for (const dirName of entries) {
    const relPath = `.agents/skills/${dirName}/SKILL.md`;
    const fullPath = path.join(rootDir, relPath);
    if (!fs.existsSync(fullPath)) {
      errors.push(`Falta el fichero «${relPath}» dentro de la carpeta de skill.`);
      continue;
    }
    const content = readUtf8(fullPath);
    const lines = content.split(/\r?\n/);
    if (lines.length > MAX_SKILL_LINES) {
      errors.push(
        `La skill «${relPath}» tiene ${lines.length} líneas (máximo ${MAX_SKILL_LINES}): redúzcala o divídala.`,
      );
    }

    const fm = parseFrontmatter(content);
    if (!fm) {
      errors.push(`La skill «${relPath}» no tiene cabecera YAML válida (--- ... ---).`);
      continue;
    }
    if (fm.name !== dirName) {
      errors.push(
        `La skill «${relPath}» declara name «${fm.name ?? ""}», pero la carpeta se llama «${dirName}».`,
      );
    }
    const trigger = fm.description ? extractTrigger(fm.description) : null;
    if (!trigger) {
      errors.push(
        `La skill «${relPath}» debe empezar su description con «Trigger: <cuándo>. <resumen>».`,
      );
    }
    for (const heading of REQUIRED_SKILL_HEADINGS) {
      if (!lines.some((line) => line.trim() === heading)) {
        errors.push(`A la skill «${relPath}» le falta la sección obligatoria «${heading}».`);
      }
    }

    if (trigger) {
      skills.push({
        name: dirName,
        trigger,
        link: `[${dirName}/SKILL.md](${relPath})`,
      });
    }
  }
  return skills;
}

function renderSkillsTable(skills) {
  const rows = skills.map((s) => [`\`${s.name}\``, s.trigger, s.link]);
  const headers = ["Skill", "Cuándo", "Ruta"];
  const widths = [0, 1, 2].map((col) =>
    Math.max(headers[col].length, ...rows.map((r) => r[col].length)),
  );
  const formatRow = (cols) => `| ${cols.map((c, i) => c.padEnd(widths[i], " ")).join(" | ")} |`;
  const separator = `| ${widths.map((w) => "-".repeat(w)).join(" | ")} |`;
  return [formatRow(headers), separator, ...rows.map(formatRow)].join("\n");
}

function checkOrFixSkillsTable(rootDir, skills, fix, errors, fixed) {
  const agentsPath = path.join(rootDir, "AGENTS.md");
  if (!fs.existsSync(agentsPath)) {
    errors.push("No se encuentra AGENTS.md en la raíz del repositorio.");
    return;
  }
  const content = readUtf8(agentsPath);
  const startIdx = content.indexOf(SKILLS_START);
  const endIdx = content.indexOf(SKILLS_END);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    errors.push(
      `AGENTS.md debe contener las marcas «${SKILLS_START}» y «${SKILLS_END}» alrededor de la tabla de skills.`,
    );
    return;
  }
  const expectedTable = renderSkillsTable(skills);
  const currentBlock = content
    .slice(startIdx + SKILLS_START.length, endIdx)
    .trim()
    .replace(/\r\n/g, "\n");

  if (currentBlock !== expectedTable) {
    if (fix) {
      const eol = content.includes("\r\n") ? "\r\n" : "\n";
      const updated =
        content.slice(0, startIdx + SKILLS_START.length) +
        eol +
        expectedTable.replace(/\n/g, eol) +
        eol +
        content.slice(endIdx);
      fs.writeFileSync(agentsPath, updated, "utf8");
      fixed.push("AGENTS.md (tabla de skills regenerada)");
    } else {
      errors.push(
        "La tabla de skills de AGENTS.md no coincide con .agents/skills/: ejecute «pnpm docs:fix».",
      );
    }
  }
}

function walkDirectFileDirs(rootDir) {
  const dirsWithFiles = new Set();

  if (fs.existsSync(path.join(rootDir, ".git"))) {
    try {
      const tracked = execFileSync("git", ["ls-files"], {
        cwd: rootDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      const untracked = execFileSync("git", ["ls-files", "--others", "--exclude-standard"], {
        cwd: rootDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      const files = [...tracked.split(/\r?\n/), ...untracked.split(/\r?\n/)].filter(Boolean);
      for (const rawFile of files) {
        const file = normalizePosix(rawFile);
        const dir = path.posix.dirname(file);
        if (!dir || dir === ".") continue;
        const top = dir.split("/")[0];
        if (IGNORED_DIRS.has(top)) continue;
        if (IGNORED_PREFIXES.some((prefix) => dir === prefix || dir.startsWith(`${prefix}/`))) {
          continue;
        }
        if (dir.startsWith(".agents/skills/")) {
          dirsWithFiles.add(".agents/skills/");
        } else {
          dirsWithFiles.add(`${dir}/`);
        }
      }
      return [...dirsWithFiles].sort((a, b) => a.localeCompare(b));
    } catch {
      // Fallback to filesystem walk if git is unavailable.
    }
  }

  function walk(currentRel) {
    const abs = currentRel ? path.join(rootDir, currentRel) : rootDir;
    const entries = fs.readdirSync(abs, { withFileTypes: true });
    let hasDirectFile = false;
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        const nextRel = currentRel ? `${currentRel}/${entry.name}` : entry.name;
        if (
          IGNORED_PREFIXES.some((prefix) => nextRel === prefix || nextRel.startsWith(`${prefix}/`))
        ) {
          continue;
        }
        walk(nextRel);
      } else if (entry.isFile()) {
        hasDirectFile = true;
      }
    }
    if (hasDirectFile && currentRel) {
      if (currentRel.startsWith(".agents/skills/")) {
        dirsWithFiles.add(".agents/skills/");
      } else {
        dirsWithFiles.add(`${currentRel}/`);
      }
    }
  }

  walk("");
  return [...dirsWithFiles].sort((a, b) => a.localeCompare(b));
}

function parseMapSection(guideContent) {
  const lines = guideContent.split(/\r?\n/);
  const headingIdx = lines.findIndex((l) => l.trim() === "## Dónde está cada cosa");
  if (headingIdx === -1) return null;

  let tableStart = -1;
  let tableEnd = -1;
  for (let i = headingIdx + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith("## ")) break;
    if (trimmed.startsWith("|")) {
      if (tableStart === -1) tableStart = i;
      tableEnd = i;
    } else if (tableStart !== -1 && trimmed === "") {
      break;
    }
  }
  if (tableStart === -1 || tableEnd < tableStart + 2) return null;

  const mappedDirs = new Set();
  const pendingDirs = [];
  for (let i = tableStart + 2; i <= tableEnd; i++) {
    const cells = lines[i]
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length < 3) continue;
    const firstCell = cells[0];
    const matches = [...firstCell.matchAll(/`([^`]+)`/g)];
    for (const m of matches) {
      const token = m[1];
      if (token.endsWith("/")) {
        mappedDirs.add(token);
        if (cells[1].includes(PLACEHOLDER) || cells[2].includes(PLACEHOLDER)) {
          pendingDirs.push(token);
        }
      }
    }
  }
  return { lines, tableStart, tableEnd, mappedDirs, pendingDirs };
}

function checkOrFixCodeMap(rootDir, fix, errors, fixed) {
  const guideRel = "docs/guia-del-codigo.md";
  const guidePath = path.join(rootDir, guideRel);
  if (!fs.existsSync(guidePath)) {
    errors.push(`No se encuentra ${guideRel}.`);
    return;
  }
  const content = readUtf8(guidePath);
  const parsed = parseMapSection(content);
  if (!parsed) {
    errors.push(`No se encuentra la tabla bajo «## Dónde está cada cosa» en ${guideRel}.`);
    return;
  }

  const realDirs = walkDirectFileDirs(rootDir);
  const missingDirs = realDirs.filter((d) => !parsed.mappedDirs.has(d));

  if (missingDirs.length > 0 && fix) {
    const eol = content.includes("\r\n") ? "\r\n" : "\n";
    const newRows = missingDirs.map((d) => `| \`${d}\` | ${PLACEHOLDER} | ${PLACEHOLDER} |`);
    const updatedLines = [
      ...parsed.lines.slice(0, parsed.tableEnd + 1),
      ...newRows,
      ...parsed.lines.slice(parsed.tableEnd + 1),
    ];
    fs.writeFileSync(guidePath, updatedLines.join(eol), "utf8");
    fixed.push(`${guideRel} (añadidas ${missingDirs.length} carpetas: ${missingDirs.join(", ")})`);
  } else {
    for (const dir of missingDirs) {
      errors.push(
        `La carpeta «${dir}» no figura en ${guideRel}: ejecute «pnpm docs:fix» y describa la fila.`,
      );
    }
  }

  for (const mapped of [...parsed.mappedDirs].sort((a, b) => a.localeCompare(b))) {
    const abs = path.join(rootDir, mapped);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
      errors.push(
        `La carpeta «${mapped}» figura en ${guideRel} pero no existe en el repositorio: elimine su fila.`,
      );
    }
  }

  for (const dir of parsed.pendingDirs) {
    errors.push(`La fila de «${dir}» en ${guideRel} sigue pendiente de describir.`);
  }
}

function collectMarkdownFiles(rootDir) {
  const files = [];
  for (const top of ["AGENTS.md", "README.md"]) {
    const abs = path.join(rootDir, top);
    if (fs.existsSync(abs)) files.push(top);
  }
  const docsDir = path.join(rootDir, "docs");
  if (fs.existsSync(docsDir)) {
    for (const entry of fs.readdirSync(docsDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".md")) {
        files.push(`docs/${entry.name}`);
      }
    }
  }
  const skillsDir = path.join(rootDir, ".agents", "skills");
  if (fs.existsSync(skillsDir)) {
    for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const skillRel = `.agents/skills/${entry.name}/SKILL.md`;
      if (fs.existsSync(path.join(rootDir, skillRel))) files.push(skillRel);
    }
  }
  return files;
}

function checkMarkdownLinks(rootDir, errors) {
  const mdFiles = collectMarkdownFiles(rootDir);
  const linkRe = /(?<!!)\[[^\]]+\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

  for (const relFile of mdFiles) {
    const absFile = path.join(rootDir, relFile);
    const lines = readUtf8(absFile).split(/\r?\n/);
    let inFence = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.trim().startsWith("```")) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      for (const match of line.matchAll(linkRe)) {
        const rawTarget = match[1];
        if (
          rawTarget.startsWith("http://") ||
          rawTarget.startsWith("https://") ||
          rawTarget.startsWith("mailto:") ||
          rawTarget.startsWith("#")
        ) {
          continue;
        }
        const targetPath = rawTarget.split("#")[0];
        if (!targetPath) continue;
        const resolved = path.resolve(path.dirname(absFile), targetPath);
        if (!fs.existsSync(resolved)) {
          errors.push(`Enlace roto en ${relFile}:${i + 1}: «${rawTarget}» no existe.`);
        }
      }
    }
  }
}

function checkRoadmapWarning(rootDir, warnings) {
  try {
    const changed = new Set();
    const runGit = (args) => {
      try {
        const out = execFileSync("git", args, {
          cwd: rootDir,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        });
        for (const line of out.split(/\r?\n/)) {
          if (line.trim()) changed.add(normalizePosix(line.trim()));
        }
      } catch {
        // Ignore if origin/main or git history is not available in isolated fixtures.
      }
    };
    runGit(["diff", "--name-only", "origin/main...HEAD"]);
    runGit(["diff", "--name-only"]);
    runGit(["diff", "--name-only", "--cached"]);

    const touchedCapabilities = [...changed].filter((f) => {
      if (!f.startsWith("src/server/") || !f.endsWith(".ts")) return false;
      const base = path.posix.basename(f);
      return f === `src/server/${base}` && !NON_CAPABILITY_SERVER_FILES.has(base);
    });

    if (touchedCapabilities.length > 0 && !changed.has("docs/roadmap.md")) {
      warnings.push(
        `AVISO: se han modificado módulos en src/server/ (${touchedCapabilities.join(", ")}) sin actualizar docs/roadmap.md. Compruebe si ha cambiado el estado de alguna capacidad.`,
      );
    }
  } catch {
    // Non-blocking warning only.
  }
}

export function runDocsCheck(rootDir, { fix = false } = {}) {
  const errors = [];
  const warnings = [];
  const fixed = [];

  const skills = collectSkills(rootDir, errors);
  checkOrFixSkillsTable(rootDir, skills, fix, errors, fixed);
  checkOrFixCodeMap(rootDir, fix, errors, fixed);
  checkMarkdownLinks(rootDir, errors);
  checkRoadmapWarning(rootDir, warnings);

  return { errors, warnings, fixed };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const fix = args.includes("--fix");
  const rootArgIdx = args.indexOf("--root");
  const rootDir =
    rootArgIdx !== -1 && args[rootArgIdx + 1] ? path.resolve(args[rootArgIdx + 1]) : process.cwd();

  const { errors, warnings, fixed } = runDocsCheck(rootDir, { fix });

  for (const item of fixed) {
    console.log(`Corregido: ${item}`);
  }
  for (const warning of warnings) {
    console.warn(warning);
  }
  if (errors.length > 0) {
    for (const error of errors) {
      console.error(`ERROR: ${error}`);
    }
    process.exit(1);
  }
  console.log("Documentación verificada: sin errores.");
}
