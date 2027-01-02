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
  total: 2,
  expedientes: [
    EXPEDIENTE_CANDIDATO,
    {
      ...EXPEDIENTE_CANDIDATO,
      idExpediente: 3,
      codExp: "EXP-PRUEBA-03",
      yaTieneGestion: true,
      idProyectoExistente: 3,
      siguienteOrdinal: 2,
    },
  ],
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

test(`${titulo("F201")} [GR-031/alta-con-primera-edicion] [GR-036/buscar-y-rellenar] [GR-037/elegir-de-la-lista] [GR-038/indicar-marcas-y-equipo] [GR-160/saber-si-ya-tiene-gestion]`, async ({
  page: p,
  abrir,
}) => {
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
  // Each expediente says whether it already has its gestión.
  await expect(p.getByRole("row", { name: /EXP-PRUEBA-03/ })).toContainText("Ya tiene gestión");
  const disponible = p.getByRole("row", { name: /EXP-PRUEBA-02/ });
  await expect(disponible).toContainText("Disponible");
  await disponible.getByRole("button", { name: "Seleccionar" }).click();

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
  // The server takes the signature date from the expediente.
  expect(creadoPayload).not.toHaveProperty("fechaFirmaContrato");
  await captura(p, "F201", "-nueva-gestion");

  // Técnico must be blocked from /gestiones/nueva.
  const puertaTecnico = await abrir({ permisos: { EsUsuarioTecnico: true } });
  await p.goto(`${puertaTecnico.url}/riesgos/gestiones/nueva`);
  await expect(p.getByRole("alert")).toContainText(
    "No tiene permisos para dar de alta una nueva gestión de riesgo",
  );
});

test(`${titulo("F202")} [GR-032/guardar-los-cambios] [GR-033/recargar-del-expediente]`, async ({
  page: p,
  abrir,
}) => {
  const estadoProyecto = proyectoEdicionUno();
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  let guardadoPayload: Record<string, unknown> | null = null;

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
      guardadoPayload = datos;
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
  expect(guardadoPayload).not.toBeNull();
  expect(guardadoPayload).not.toHaveProperty("fechaFirmaContrato");
  await captura(p, "F202", "-editar-gestion");
});

test(`${titulo("F203")} [GR-041/calidad-da-de-alta] [GR-042/calidad-edita] [GR-043/calidad-borra] [GR-044/calidad-asocia-un-riesgo-tipo] [GR-042/ver-y-registrar-el-detalle] [GR-104/elegir-para-la-oferta] [GR-161/indicar-si-se-traslada-o-el-motivo] [GR-191/crear-el-riesgo-al-trasladar] [GR-192/borrar-el-riesgo-al-no-trasladar]`, async ({
  page: p,
  abrir,
}) => {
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
        origen: String(datos.origen ?? "Oferta"),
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
  await p.getByLabel(/Riesgo de biblioteca/).selectOption("BIB-001");
  await p.getByLabel(/Causa raíz/).fill("Dependencia de fabricante externo.");
  await p.getByRole("button", { name: "Crear riesgo de oferta" }).click();
  await expect(p.getByText("Riesgo de oferta Re002 creado correctamente.")).toBeVisible();
  // It was transferred, so it has its risk in the gestión.
  await expect(p.locator("tr", { hasText: "Re002" })).toContainText("Trasladado (R002)");

  // Edit Re002.
  const filaRe002 = p.locator("tr", { hasText: "Re002" });
  await filaRe002.getByRole("button", { name: "Editar" }).click();
  await p
    .getByLabel("Descripción")
    .fill("Retraso en la entrega de componentes de terceros (actualizado)");
  await p.getByRole("button", { name: "Guardar riesgo de oferta" }).click();
  await expect(p.getByText("Riesgo de oferta Re002 actualizado correctamente.")).toBeVisible();

  // Not transferring it asks for the reason and removes its risk.
  await filaRe002.getByRole("button", { name: "Editar" }).click();
  await p.getByLabel("Trasladar al árbol de riesgos").selectOption("No");
  await p.getByLabel("Motivo de no integración").fill("Asumido en el contrato.");
  await p.getByRole("button", { name: "Guardar riesgo de oferta" }).click();
  await expect(filaRe002).not.toContainText("Trasladado");

  // Delete Re001 with confirmation.
  const filaRe001 = p.locator("tr", { hasText: "Re001" });
  await filaRe001.getByRole("button", { name: "Eliminar" }).click();
  await p.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(p.getByText("Riesgo de oferta Re001 eliminado correctamente.")).toBeVisible();
  await expect(p.locator("tr", { hasText: "Re001" })).toHaveCount(0);
  await captura(p, "F203", "-riesgos-oferta-crud");
});

test(`${titulo("F204")} [GR-029/eliminar-con-confirmacion]`, async ({ page: p, abrir }) => {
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
