import { expect } from "@playwright/test";
import type { BibliotecaRespuesta } from "../src/shared/biblioteca.js";
import type { ListaGestiones } from "../src/shared/gestiones.js";
import type { DatosProyectoRespuesta, RiesgoOferta } from "../src/shared/proyecto.js";
import type {
  BuscarExpedientesResponse,
  DatosExpediente,
} from "../src/shared/proyectos-escritura.js";
import { captura, test, titulo } from "./ayudas.js";

const EXPEDIENTE_CANDIDATO: DatosExpediente = {
  idExpediente: 2,
  codExp: "EXP-PRUEBA-02",
  codExpLargo: "EXP-PRUEBA-02-2026",
  nemotecnico: "PRUEBA DOS",
  titulo: "Expediente sintético de prueba dos",
  codigoActividad: "ACT-02",
  juridicas: "TSOL",
  enUteSugerido: false,
  codigoDocumentoSugerido: "GR-EXP-PRUEBA-02",
  responsableCalidad: "Persona Prueba03",
  responsablesCount: 2,
  responsablesAutorizados: ["Persona Prueba01", "Persona Prueba02"],
  fechaInicioContrato: "2026-08-01",
  fechaFinContrato: "2027-08-01",
  fechaFirmaContrato: "2026-07-15",
  yaTieneGestion: false,
  idProyectoExistente: null,
  siguienteOrdinal: 1,
};

const BUSQUEDA_EXPEDIENTES: BuscarExpedientesResponse = {
  total: 1,
  expedientes: [EXPEDIENTE_CANDIDATO],
  tecnicos: ["Persona Prueba01", "Persona Prueba02", "Persona Prueba03", "Persona Prueba04"],
};

const BIBLIOTECA_ACTIVA: BibliotecaRespuesta = {
  total: 2,
  familias: ["Suministro", "Alcance"],
  elementos: [
    {
      idRiesgoTipo: 1,
      codigo: "BIB-001",
      tipo: "Técnico",
      familia: "Suministro",
      descripcion: "Retraso en la entrega de componentes de terceros",
      usuario: "Persona Prueba03",
      fechaAlta: "2026-08-01",
      fechaModificacion: null,
      activo: true,
    },
    {
      idRiesgoTipo: 2,
      codigo: "BIB-002",
      tipo: "Planificación",
      familia: "Alcance",
      descripcion: "Desviación de esfuerzo por cambios de alcance no contemplados",
      usuario: "Persona Prueba03",
      fechaAlta: "2026-08-01",
      fechaModificacion: null,
      activo: true,
    },
  ],
};

function proyectoEdicionUno(): DatosProyectoRespuesta {
  return {
    datosGenerales: {
      idProyecto: 1,
      idExpediente: 2,
      codExp: "EXP-PRUEBA-02",
      nombreProyecto: "Proyecto Prueba Dos",
      titulo: "Expediente sintético de prueba dos",
      juridica: "TSOL",
      cliente: "Cliente Prueba",
      responsableCalidad: "Persona Prueba03",
      fechaInicioContrato: "2026-08-01",
      fechaFinContrato: "2027-08-01",
      fechaPrevistaCierre: "2027-08-01",
      fechaFirmaContrato: "2026-07-15",
      fechaCierre: null,
      fechaMaxProximaPublicacion: "2027-01-05",
      paraInformeAvisos: true,
      enUte: false,
      requiereRiesgoDeBiblioteca: true,
      ordinal: 1,
      codigoDocumento: "GR-EXP-PRUEBA-02",
      correoRac: "prueba-rac@empresa.test",
      elaborado: "Persona Prueba01",
      revisado: "Persona Prueba03",
      aprobado: "Persona Prueba04",
    },
    edicionActiva: {
      idEdicion: 10,
      edicion: 1,
      publicada: false,
    },
    firmantes: ["Persona Prueba01", "Persona Prueba02", "Persona Prueba03", "Persona Prueba04"],
    responsables: [
      {
        nombre: "Persona Prueba01",
        correoSiempre: true,
        esJefeProyecto: true,
        esPreventa: false,
      },
    ],
    riesgosOferta: [
      {
        idRiesgoExt: 1,
        codRiesgo: "Re001",
        idEdicion: 10,
        edicion: 1,
        origen: "Oferta",
        descripcion: "Riesgo inicial procedente de oferta técnica.",
        causaRaiz: "Plazo ajustado en ingeniería inicial.",
        fechaDetectado: "2026-12-10",
        motivoNoIntegrado: null,
        trasladar: true,
        codRiesgoBiblioteca: "BIB-002",
        idRiesgoTrasladado: 50,
        codigoRiesgoTrasladado: "R001",
      },
    ],
    suministradores: [],
  };
}

test(titulo("F201"), async ({ page: p, abrir }) => {
  const puertaCalidad = await abrir({ permisos: { EsUsuarioCalidad: true } });
  let creadoPayload: Record<string, unknown> | null = null;

  puertaCalidad.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp.startsWith("/api/expedientes/buscar") && metodo === "GET") {
      return { estado: 200, cuerpo: BUSQUEDA_EXPEDIENTES };
    }
    if (rutaApp === "/api/gestiones" && metodo === "POST") {
      creadoPayload = JSON.parse(cuerpo ?? "{}") as Record<string, unknown>;
      return {
        estado: 201,
        cuerpo: {
          idProyecto: 20,
          idEdicion: 30,
          nombreProyecto: String(creadoPayload.nombreProyecto ?? "Proyecto Prueba Dos"),
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puertaCalidad.url}/riesgos/gestiones/nueva`);
  await expect(p.getByRole("heading", { name: "Nueva gestión de riesgo", level: 1 })).toBeVisible();

  await p.getByRole("searchbox", { name: "Buscar expediente" }).fill("EXP-PRUEBA-02");
  await p.getByRole("button", { name: "Buscar expedientes" }).click();
  await p.getByRole("button", { name: "Seleccionar" }).click();

  await expect(p.getByLabel("Código de expediente")).toHaveValue("EXP-PRUEBA-02");
  await p.getByLabel("Elaborado").selectOption("Persona Prueba01");
  await p.getByLabel("Revisado").selectOption("Persona Prueba03");
  await p.getByLabel("Aprobado").selectOption("Persona Prueba04");

  await p.getByRole("button", { name: "Guardar gestión de riesgo" }).click();
  await expect(p.getByText(/Gestión de riesgo creada correctamente/)).toBeVisible();
  await expect(p.getByRole("link", { name: "Ir al árbol de riesgos" })).toHaveAttribute(
    "href",
    "/riesgos/gestiones/20/arbol",
  );
  expect(creadoPayload).not.toBeNull();
  await captura(p, "F201", "-nueva-gestion");

  // Técnico must be blocked from /gestiones/nueva.
  const puertaTecnico = await abrir({ permisos: { EsUsuarioTecnico: true } });
  await p.goto(`${puertaTecnico.url}/riesgos/gestiones/nueva`);
  await expect(p.getByRole("alert")).toContainText(
    "No tiene permisos para dar de alta una nueva gestión de riesgo",
  );
});

test(titulo("F202"), async ({ page: p, abrir }) => {
  const estadoProyecto = proyectoEdicionUno();
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp === "/api/gestiones/1/proyecto" && metodo === "GET") {
      return { estado: 200, cuerpo: estadoProyecto };
    }
    if (rutaApp === "/api/expedientes/2/datos" && metodo === "GET") {
      return {
        estado: 200,
        cuerpo: {
          ...EXPEDIENTE_CANDIDATO,
          juridicas: "TSOL, Empresa Externa",
          enUteSugerido: true,
        },
      };
    }
    if (rutaApp === "/api/gestiones/1" && metodo === "PATCH") {
      const datos = JSON.parse(cuerpo ?? "{}") as Record<string, unknown>;
      estadoProyecto.datosGenerales.nombreProyecto = String(datos.nombreProyecto ?? "");
      estadoProyecto.datosGenerales.juridica = String(datos.juridica ?? "");
      estadoProyecto.datosGenerales.enUte = datos.enUte === "Sí";
      return {
        estado: 200,
        cuerpo: {
          idProyecto: 1,
          idEdicion: 10,
          nombreProyecto: estadoProyecto.datosGenerales.nombreProyecto,
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/proyecto`);
  await expect(p.getByRole("heading", { name: "Datos del proyecto", level: 1 })).toBeVisible();

  await p.getByRole("button", { name: "Actualizar desde expediente" }).click();
  await expect(p.getByLabel("Jurídica")).toHaveValue("TSOL, Empresa Externa");
  await expect(p.getByLabel("En UTE")).toHaveValue("Sí");

  await p.getByLabel("Nombre del proyecto").fill("Proyecto Prueba Dos Revisado");
  await p.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(p.getByText("Datos del proyecto guardados correctamente.")).toBeVisible();
  await expect(p.getByText("En UTE: Sí")).toBeVisible();
  await captura(p, "F202", "-editar-gestion");
});

test(titulo("F203"), async ({ page: p, abrir }) => {
  const estadoProyecto = proyectoEdicionUno();
  let nextExtId = 2;
  let nextRiesgoId = 51;
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp === "/api/gestiones/1/proyecto" && metodo === "GET") {
      return { estado: 200, cuerpo: estadoProyecto };
    }
    if (rutaApp.startsWith("/api/biblioteca") && metodo === "GET") {
      return { estado: 200, cuerpo: BIBLIOTECA_ACTIVA };
    }
    if (rutaApp === "/api/gestiones/1/riesgos-oferta" && metodo === "POST") {
      const datos = JSON.parse(cuerpo ?? "{}") as Record<string, unknown>;
      const idRiesgoExt = nextExtId++;
      const codRiesgo = `Re${String(idRiesgoExt).padStart(3, "0")}`;
      const trasladar = datos.trasladar === "Sí";
      const idRiesgoTrasladado = trasladar ? nextRiesgoId++ : null;
      const codigoRiesgoTrasladado = trasladar ? `R00${idRiesgoExt}` : null;
      const nuevo: RiesgoOferta = {
        idRiesgoExt,
        codRiesgo,
        idEdicion: 10,
        edicion: 1,
        origen: "Oferta",
        descripcion: String(datos.descripcion ?? ""),
        causaRaiz: String(datos.causaRaiz ?? ""),
        fechaDetectado: String(datos.fechaDetectado ?? "2026-12-20"),
        motivoNoIntegrado: trasladar ? null : String(datos.motivoNoIntegrado ?? ""),
        trasladar,
        codRiesgoBiblioteca: String(datos.codRiesgoBiblioteca ?? ""),
        idRiesgoTrasladado,
        codigoRiesgoTrasladado,
      };
      estadoProyecto.riesgosOferta.push(nuevo);
      return {
        estado: 201,
        cuerpo: {
          idRiesgoExt,
          codRiesgo,
          idEdicion: 10,
          idRiesgoTrasladado,
          codigoRiesgoTrasladado,
          trasladar,
        },
      };
    }
    const matchItem = /^\/api\/gestiones\/1\/riesgos-oferta\/(\d+)$/.exec(rutaApp);
    if (matchItem && metodo === "PATCH") {
      const idExt = Number(matchItem[1]);
      const datos = JSON.parse(cuerpo ?? "{}") as Record<string, unknown>;
      const idx = estadoProyecto.riesgosOferta.findIndex((r) => r.idRiesgoExt === idExt);
      const actual = estadoProyecto.riesgosOferta[idx];
      if (!actual) return { estado: 404, cuerpo: { error: "No encontrado" } };
      const trasladar = datos.trasladar === "Sí";
      expect(Object.keys(datos)).not.toContain("fechaDetectado");
      expect(Object.keys(datos)).not.toContain("origen");
      if (
        datos.descripcion === actual.descripcion &&
        datos.causaRaiz === actual.causaRaiz &&
        datos.codRiesgoBiblioteca === actual.codRiesgoBiblioteca &&
        trasladar === actual.trasladar
      ) {
        return { estado: 409, cuerpo: { error: "Ningún cambio que guardar." } };
      }
      actual.codRiesgoBiblioteca = String(datos.codRiesgoBiblioteca ?? "");
      actual.descripcion = String(datos.descripcion ?? actual.descripcion ?? "");
      actual.causaRaiz = String(datos.causaRaiz ?? actual.causaRaiz ?? "");
      actual.trasladar = trasladar;
      actual.motivoNoIntegrado = trasladar ? null : String(datos.motivoNoIntegrado ?? "");
      if (!trasladar) {
        actual.idRiesgoTrasladado = null;
        actual.codigoRiesgoTrasladado = null;
      }
      return {
        estado: 200,
        cuerpo: {
          idRiesgoExt: actual.idRiesgoExt,
          codRiesgo: actual.codRiesgo ?? `Re00${idExt}`,
          idEdicion: 10,
          idRiesgoTrasladado: actual.idRiesgoTrasladado,
          codigoRiesgoTrasladado: actual.codigoRiesgoTrasladado,
          trasladar,
        },
      };
    }
    if (matchItem && metodo === "DELETE") {
      const idExt = Number(matchItem[1]);
      const eliminado = estadoProyecto.riesgosOferta.find((r) => r.idRiesgoExt === idExt);
      estadoProyecto.riesgosOferta = estadoProyecto.riesgosOferta.filter(
        (r) => r.idRiesgoExt !== idExt,
      );
      return {
        estado: 200,
        cuerpo: {
          eliminado: true,
          idRiesgoExt: idExt,
          idRiesgoEliminado: eliminado?.idRiesgoTrasladado ?? null,
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/proyecto`);
  await p.getByRole("tab", { name: /Riesgos de oferta/ }).click();

  // Create offer risk picking from Biblioteca.
  await p.getByRole("button", { name: "Nuevo riesgo de oferta" }).click();
  const descripcion = p.getByLabel("Descripción");
  const selector = p.getByLabel(/Riesgo de biblioteca/);
  await expect(descripcion).toBeDisabled();
  await expect(p.getByLabel("Fecha detectado")).toBeEnabled();
  await expect(p.getByLabel("Origen")).toBeDisabled();
  await expect(p.getByLabel("Origen")).toHaveValue("Oferta");
  await selector.selectOption("BIB-002");
  await selector.selectOption("BIB-001");
  await expect(descripcion).toBeEnabled();
  await expect(descripcion).toHaveValue("Retraso en la entrega de componentes de terceros");
  await p.getByLabel(/Causa raíz/).fill("Dependencia de fabricante externo.");
  await p.getByRole("button", { name: "Crear riesgo de oferta" }).click();
  await expect(p.getByText("Riesgo de oferta Re002 creado correctamente.")).toBeVisible();

  // Edit Re002.
  const filaRe002 = p.locator("tr", { hasText: "Re002" });
  await filaRe002.getByRole("button", { name: "Editar" }).click();
  await expect(descripcion).toBeDisabled();
  await expect(p.getByLabel("Fecha detectado")).toBeDisabled();
  await expect(p.getByLabel("Origen")).toBeDisabled();
  await p.getByRole("button", { name: "Guardar riesgo de oferta" }).click();
  await expect(p.getByText("Ningún cambio que guardar.")).toBeVisible();
  await captura(p, "F203", "-sin-cambios");
  await selector.selectOption("BIB-002");
  await expect(descripcion).toHaveValue(
    "Desviación de esfuerzo por cambios de alcance no contemplados",
  );
  await descripcion.fill("Desviación de esfuerzo por cambios de alcance (actualizado)");
  await p.getByRole("button", { name: "Guardar riesgo de oferta" }).click();
  await expect(p.getByText("Riesgo de oferta Re002 actualizado correctamente.")).toBeVisible();

  // Delete Re001 with confirmation.
  const filaRe001 = p.locator("tr", { hasText: "Re001" });
  await filaRe001.getByRole("button", { name: "Eliminar" }).click();
  await p.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(p.getByText("Riesgo de oferta Re001 eliminado correctamente.")).toBeVisible();
  await expect(p.locator("tr", { hasText: "Re001" })).toHaveCount(0);
  await captura(p, "F203", "-riesgos-oferta-crud");

  // A project without library writes the description directly.
  estadoProyecto.datosGenerales.requiereRiesgoDeBiblioteca = false;
  await p.reload();
  await p.getByRole("tab", { name: /Riesgos de oferta/ }).click();
  await p.getByRole("button", { name: "Nuevo riesgo de oferta" }).click();
  await expect(descripcion).toBeEnabled();
  await expect(selector).toHaveCount(0);
  await expect(p.getByLabel(/Causa raíz/)).toBeDisabled();
  await captura(p, "F203", "-sin-biblioteca");
});

test(titulo("F204"), async ({ page: p, abrir }) => {
  const gestiones: ListaGestiones["gestiones"] = [
    {
      idProyecto: 1,
      idExpediente: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
      juridica: "TSOL",
      cliente: "Cliente Prueba",
      codigoDocumento: "GR-EXP-PRUEBA-01",
      responsableCalidad: "Persona Prueba03",
      elaborado: "Persona Prueba01",
      cerrado: false,
      fechaCierre: null,
      fechaPrevistaCierre: "2027-06-27",
      fechaMaxProximaPublicacion: "2027-01-13",
      edicionActual: 1,
      idEdicionActual: 1,
      edicionActivaPublicada: false,
      ultimaPublicada: null,
      totalEdiciones: 1,
      riesgosActivos: 2,
      fechaUltimoCambio: "2026-12-20 10:00",
      usuarioUltimoCambio: "Persona Prueba03",
    },
    {
      idProyecto: 2,
      idExpediente: 2,
      proyecto: "EXP-PRUEBA-02",
      nombreProyecto: "Proyecto Prueba Dos",
      juridica: "TSOL",
      cliente: "Cliente Prueba",
      codigoDocumento: "GR-EXP-PRUEBA-02",
      responsableCalidad: "Persona Prueba03",
      elaborado: "Persona Prueba01",
      cerrado: false,
      fechaCierre: null,
      fechaPrevistaCierre: "2027-08-01",
      fechaMaxProximaPublicacion: "2027-01-05",
      edicionActual: 1,
      idEdicionActual: 2,
      edicionActivaPublicada: false,
      ultimaPublicada: null,
      totalEdiciones: 1,
      riesgosActivos: 0,
      fechaUltimoCambio: "2026-12-22 11:00",
      usuarioUltimoCambio: "Persona Prueba03",
    },
  ];

  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  let modoVerComo = false;

  puerta.interceptarApi = (rutaApp, metodo) => {
    if (rutaApp === "/api/me" && modoVerComo) {
      return {
        estado: 200,
        cuerpo: {
          nombre: "Persona Prueba03",
          rol: "calidad",
          tablero: true,
          suplantacion: { actor: "Persona Prueba09", modo: "ver" },
        },
      };
    }
    if (rutaApp.startsWith("/api/gestiones") && metodo === "GET") {
      return { estado: 200, cuerpo: { total: gestiones.length, gestiones } };
    }
    const matchDel = /^\/api\/gestiones\/(\d+)$/.exec(rutaApp);
    if (matchDel && metodo === "DELETE") {
      if (modoVerComo) {
        return {
          estado: 403,
          cuerpo: {
            error: "En modo «Ver como» solo se permite consultar; no puede modificar datos.",
          },
        };
      }
      const id = Number(matchDel[1]);
      const idx = gestiones.findIndex((g) => g.idProyecto === id);
      if (idx >= 0) gestiones.splice(idx, 1);
      return { estado: 200, cuerpo: { eliminado: true, idProyecto: id } };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones`);
  await expect(p.getByRole("link", { name: "Nueva gestión", exact: true })).toBeVisible();

  const fila2 = p.locator("tr", { hasText: "EXP-PRUEBA-02" });
  await fila2.getByRole("button", { name: "Eliminar" }).click();
  await expect(
    p.getByRole("alertdialog", { name: "Confirmar eliminación de gestión de riesgo" }),
  ).toBeVisible();
  await p.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(
    p.getByText("Gestión de riesgo «Proyecto Prueba Dos» eliminada correctamente."),
  ).toBeVisible();
  await expect(p.locator("tr", { hasText: "EXP-PRUEBA-02" })).toHaveCount(0);
  await captura(p, "F204", "-eliminar-gestion");

  // Verify "Ver como" mode hides create/delete mutation buttons.
  modoVerComo = true;
  await p.reload();
  await expect(p.getByText(/En modo «Ver como» solo se permite consultar/)).toBeVisible();
  await expect(p.getByRole("link", { name: "Nueva gestión", exact: true })).toHaveCount(0);
  await expect(p.getByRole("button", { name: "Eliminar" })).toHaveCount(0);
});
