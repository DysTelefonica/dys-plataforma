import { expect } from "@playwright/test";
import type { TareasRespuesta } from "../src/shared/tareas.js";
import { captura, test, titulo } from "./ayudas.js";

const TAREAS_CALIDAD_MIAS: TareasRespuesta = {
  perfil: "calidad",
  alcance: "mias",
  fechaReferencia: "2026-12-29",
  total: 4,
  urgentes: 1,
  categorias: [
    {
      clave: "EDICIONESPREPARADASPARAPUBLICAR",
      titulo: "Ediciones preparadas para publicar",
      explicacion:
        "Ediciones propuestas por el equipo técnico que están listas para revisión y publicación por Calidad.",
      urgente: false,
      total: 1,
      elementos: [
        {
          id: "EDICIONESPREPARADASPARAPUBLICAR:1:2",
          idProyecto: 1,
          proyecto: "EXP-PRUEBA-01",
          nombreProyecto: "Proyecto Prueba Uno",
          responsableCalidad: "Persona Prueba01",
          idEdicion: 2,
          edicion: 3,
          idRiesgo: null,
          codigoRiesgo: null,
          idMaterializacion: null,
          fechaReferencia: "2026-12-27",
          diasHastaLimite: 4,
          detalle: "Propuesta por Persona Prueba02",
          tipoDestino: "arbol",
          rutaDestino: "/gestiones/1/arbol?edicionId=2",
        },
      ],
    },
    {
      clave: "EDICIONESCADUCADAS",
      titulo: "Ediciones caducadas",
      explicacion:
        "Ediciones activas cuya fecha máxima de próxima publicación ya ha vencido y no están pendientes de publicación.",
      urgente: true,
      total: 1,
      elementos: [
        {
          id: "EDICIONESCADUCADAS:2:5",
          idProyecto: 2,
          proyecto: "EXP-PRUEBA-02",
          nombreProyecto: "Proyecto Prueba Dos",
          responsableCalidad: "Persona Prueba01",
          idEdicion: 5,
          edicion: 2,
          idRiesgo: null,
          codigoRiesgo: null,
          idMaterializacion: null,
          fechaReferencia: "2026-12-24",
          diasHastaLimite: -5,
          detalle: "Caducada hace 5 días",
          tipoDestino: "arbol",
          rutaDestino: "/gestiones/2/arbol?edicionId=5",
        },
      ],
    },
    {
      clave: "EDICIONESAPUNTODECADUCAR",
      titulo: "Ediciones próximas a caducar",
      explicacion:
        "Ediciones activas cuya fecha máxima de próxima publicación vence entre mañana y los próximos 15 días.",
      urgente: false,
      total: 0,
      elementos: [],
    },
    {
      clave: "RIESGOSPENDIENTESRETIPIFICAR",
      titulo: "Riesgos por retipificar",
      explicacion:
        "Riesgos clasificados provisionalmente con el código de biblioteca R-PR-30 pendientes de asignación definitiva.",
      urgente: false,
      total: 1,
      elementos: [
        {
          id: "RIESGOSPENDIENTESRETIPIFICAR:1:2:3",
          idProyecto: 1,
          proyecto: "EXP-PRUEBA-01",
          nombreProyecto: "Proyecto Prueba Uno",
          responsableCalidad: "Persona Prueba01",
          idEdicion: 2,
          edicion: 3,
          idRiesgo: 3,
          codigoRiesgo: "R001",
          idMaterializacion: null,
          fechaReferencia: null,
          diasHastaLimite: null,
          detalle: "Retraso en la entrega de módulos del suministrador principal.",
          tipoDestino: "ficha",
          rutaDestino: "/gestiones/1/riesgos/3",
        },
      ],
    },
    {
      clave: "RIESGOSACEPTADOSPORVISAR",
      titulo: "Riesgos aceptados por visar",
      explicacion:
        "Riesgos con estrategia de aceptación y justificación registrada pendientes de visado por Calidad.",
      urgente: false,
      total: 0,
      elementos: [],
    },
    {
      clave: "RIESGOSRETIRADOSPORVISAR",
      titulo: "Riesgos retirados por visar",
      explicacion:
        "Riesgos con justificación de retirada registrada pendientes de visado por Calidad.",
      urgente: false,
      total: 0,
      elementos: [],
    },
    {
      clave: "RIESGOSMATERIALIZADOSPORDECIDIR",
      titulo: "Riesgos materializados por decidir",
      explicacion:
        "Materializaciones registradas en ediciones activas sobre las que aún no se ha decidido si generan no conformidad.",
      urgente: false,
      total: 1,
      elementos: [
        {
          id: "RIESGOSMATERIALIZADOSPORDECIDIR:1:2:10",
          idProyecto: 1,
          proyecto: "EXP-PRUEBA-01",
          nombreProyecto: "Proyecto Prueba Uno",
          responsableCalidad: "Persona Prueba01",
          idEdicion: 2,
          edicion: 3,
          idRiesgo: 3,
          codigoRiesgo: "R001",
          idMaterializacion: 10,
          fechaReferencia: "2026-12-20",
          diasHastaLimite: null,
          detalle: "Pendiente de decisión de no conformidad",
          tipoDestino: "ficha",
          rutaDestino: "/gestiones/1/riesgos/3",
        },
      ],
    },
  ],
};

const TAREAS_TECNICO: TareasRespuesta = {
  perfil: "tecnico",
  alcance: "mias",
  fechaReferencia: "2026-12-29",
  total: 3,
  urgentes: 2,
  categorias: [
    {
      clave: "EDICIONESAPUNTODECADUCARSINPROPUESTA",
      titulo: "Ediciones que requieren propuesta de publicación",
      explicacion:
        "Ediciones activas cuya fecha máxima de próxima publicación vence en los próximos 15 días o ya está superada y aún no han sido propuestas para publicación.",
      urgente: false,
      total: 1,
      elementos: [
        {
          id: "EDICIONESAPUNTODECADUCARSINPROPUESTA:1:2",
          idProyecto: 1,
          proyecto: "EXP-PRUEBA-01",
          nombreProyecto: "Proyecto Prueba Uno",
          responsableCalidad: "Persona Prueba02",
          idEdicion: 2,
          edicion: 3,
          idRiesgo: null,
          codigoRiesgo: null,
          idMaterializacion: null,
          fechaReferencia: "2027-01-05",
          diasHastaLimite: 7,
          detalle: "Vence en 7 días",
          tipoDestino: "arbol",
          rutaDestino: "/gestiones/1/arbol?edicionId=2",
        },
      ],
    },
    {
      clave: "EDICIONESPROPUESTASRECHAZADAS",
      titulo: "Ediciones propuestas rechazadas por Calidad",
      explicacion:
        "Ediciones cuya propuesta de publicación fue rechazada por Calidad y requieren corrección antes de volver a proponerse.",
      urgente: true,
      total: 1,
      elementos: [
        {
          id: "EDICIONESPROPUESTASRECHAZADAS:2:5",
          idProyecto: 2,
          proyecto: "EXP-PRUEBA-02",
          nombreProyecto: "Proyecto Prueba Dos",
          responsableCalidad: "Persona Prueba02",
          idEdicion: 5,
          edicion: 2,
          idRiesgo: null,
          codigoRiesgo: null,
          idMaterializacion: null,
          fechaReferencia: "2026-12-26",
          diasHastaLimite: null,
          detalle: "Falta adjuntar evidencia de suministrador.",
          tipoDestino: "arbol",
          rutaDestino: "/gestiones/2/arbol?edicionId=5",
        },
      ],
    },
    {
      clave: "RIESGOSACEPTADOSRECHAZADOS",
      titulo: "Riesgos aceptados rechazados",
      explicacion:
        "Riesgos con estrategia de aceptación cuya justificación fue rechazada por Calidad y requieren revisión.",
      urgente: true,
      total: 1,
      elementos: [
        {
          id: "RIESGOSACEPTADOSRECHAZADOS:1:2:4",
          idProyecto: 1,
          proyecto: "EXP-PRUEBA-01",
          nombreProyecto: "Proyecto Prueba Uno",
          responsableCalidad: "Persona Prueba02",
          idEdicion: 2,
          edicion: 3,
          idRiesgo: 4,
          codigoRiesgo: "R002",
          idMaterializacion: null,
          fechaReferencia: "2026-12-27",
          diasHastaLimite: null,
          detalle: "Ampliar justificación económica de aceptación.",
          tipoDestino: "ficha",
          rutaDestino: "/gestiones/1/riesgos/4",
        },
      ],
    },
    {
      clave: "RIESGOSRETIRADOSRECHAZADOS",
      titulo: "Riesgos retirados rechazados",
      explicacion:
        "Riesgos con solicitud de retirada rechazada por Calidad que requieren revisión o actualización.",
      urgente: true,
      total: 0,
      elementos: [],
    },
  ],
};

test(`${titulo("TA01")} [GR-003/abrir-bandeja-al-entrar] [GR-122/bandeja-de-calidad] [GR-152/calcular-caducadas-y-proximas]`, async ({
  page: p,
  abrir,
}) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/tareas/resumen")) {
      return {
        estado: 200,
        cuerpo: { total: TAREAS_CALIDAD_MIAS.total, urgentes: TAREAS_CALIDAD_MIAS.urgentes },
      };
    }
    if (rutaApp.startsWith("/api/tareas")) {
      const url = new URL(`http://local${rutaApp}`);
      const alcance = url.searchParams.get("alcance") === "todas" ? "todas" : "mias";
      return { estado: 200, cuerpo: { ...TAREAS_CALIDAD_MIAS, alcance } };
    }
    return undefined;
  };

  // Entering with pending tasks opens them on top of Inicio, only once.
  await p.goto(`${puerta.url}/riesgos/`);
  await expect(p).toHaveURL(`${puerta.url}/riesgos/tareas`);
  await p.goBack();
  await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
  await p.reload();
  const tarjetaTareas = p.locator("a.tarjeta", { hasText: "Tareas pendientes" });
  await expect(tarjetaTareas).toContainText("4 pendientes");
  await expect(tarjetaTareas).toContainText("1 urgente");
  await expect(p).toHaveURL(`${puerta.url}/riesgos/`);
  await tarjetaTareas.click();

  await expect(p).toHaveURL(`${puerta.url}/riesgos/tareas`);
  await expect(p.getByRole("heading", { name: "Tareas pendientes", level: 1 })).toBeVisible();
  await expect(p.getByRole("button", { name: "Mis proyectos" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(p.getByRole("button", { name: "Todos los proyectos" })).toBeVisible();
  await expect(p.getByRole("heading", { name: "Ediciones caducadas", level: 2 })).toBeVisible();
  await expect(
    p.getByRole("heading", { name: "Riesgos materializados por decidir", level: 2 }),
  ).toBeVisible();
  await captura(p, "TA01", "-tareas-calidad");

  // Filter by a single category pill
  await p.getByRole("button", { name: /Ediciones caducadas/ }).click();
  await expect(p.getByRole("heading", { name: "Ediciones caducadas", level: 2 })).toBeVisible();
  await expect(
    p.getByRole("heading", { name: "Ediciones preparadas para publicar", level: 2 }),
  ).toHaveCount(0);
});

test(`${titulo("TA02")} [GR-118/bandeja-del-tecnico]`, async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioTecnico: true } });
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/tareas/resumen")) {
      return {
        estado: 200,
        cuerpo: { total: TAREAS_TECNICO.total, urgentes: TAREAS_TECNICO.urgentes },
      };
    }
    if (rutaApp.startsWith("/api/tareas")) {
      return { estado: 200, cuerpo: TAREAS_TECNICO };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/tareas`);
  await expect(p.getByRole("heading", { name: "Tareas pendientes", level: 1 })).toBeVisible();
  await expect(p.getByRole("button", { name: "Todos los proyectos" })).toHaveCount(0);
  await expect(
    p.getByRole("heading", { name: "Ediciones que requieren propuesta de publicación", level: 2 }),
  ).toBeVisible();
  await expect(
    p.getByRole("heading", { name: "Ediciones propuestas rechazadas por Calidad", level: 2 }),
  ).toBeVisible();
  await expect(
    p.getByRole("heading", { name: "Riesgos aceptados rechazados", level: 2 }),
  ).toBeVisible();
  await captura(p, "TA02", "-tareas-tecnico");
});
