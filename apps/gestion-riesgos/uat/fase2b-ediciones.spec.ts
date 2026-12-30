import { expect } from "@playwright/test";
import type { ArbolRespuesta } from "../src/shared/arbol.js";
import { captura, test, titulo } from "./ayudas.js";

function crearArbolBase(overrides: Partial<ArbolRespuesta["edicion"]> = {}): ArbolRespuesta {
  return {
    proyecto: {
      idProyecto: 1,
      idExpediente: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Renovación troncal fibra Norte",
      nombreParaNodo: "EXP-PRUEBA-01 — Renovación troncal fibra Norte",
      codigoDocumento: "GR-EXP-PRUEBA-01",
      juridica: "Jurídica Prueba A",
      cliente: "Organismo Prueba",
      responsableCalidad: "Persona Prueba03",
      enUte: false,
      cerrado: false,
      fechaPrevistaCierre: "2027-09-30",
      fechaCierre: null,
      fechaFirmaContrato: "2026-06-01",
    },
    ediciones: [
      {
        idEdicion: 2,
        edicion: 3,
        fechaEdicion: "2026-12-01",
        fechaPublicacion: null,
        publicada: false,
      },
      {
        idEdicion: 1,
        edicion: 2,
        fechaEdicion: "2026-10-15",
        fechaPublicacion: "2026-11-15",
        publicada: true,
      },
    ],
    edicion: {
      id: "ED|2",
      idEdicion: 2,
      edicion: 3,
      publicada: false,
      esActiva: true,
      esPrimeraEdicion: false,
      esUltimaEdicion: true,
      propuestaEsUltimaEdicion: false,
      fechaPreparadaParaPublicar: null,
      usuarioProponePublicar: null,
      propuestaRechazadaFecha: null,
      propuestaRechazadaMotivo: null,
      idDocumentoAgedo: null,
      tieneCambiosConEdicionAnterior: true,
      fechaEdicion: "2026-12-01",
      fechaPublicacion: null,
      fechaMaxProximaPublicacion: "2027-03-01",
      elaborado: "Persona Prueba01",
      revisado: "Persona Prueba03",
      aprobado: "Persona Prueba04",
      entregadoACliente: false,
      comentarios: "Edición 3 activa de seguimiento.",
      nombreArchivoInforme: null,
      incompleto: false,
      motivosIncompleto: [],
      anexos: 2,
      suministradores: 1,
      fechaUltimoCambio: "2026-12-28 16:40",
      usuarioUltimoCambio: "Persona Prueba01",
      ...overrides,
    },
    riesgos: [],
    publicabilidad: {
      publicable: true,
      totalIncompletos: 0,
      edicionIncompleta: false,
      riesgosIncompletos: 0,
      planesIncompletos: 0,
    },
    totalAnexosProyecto: 2,
    firmantes: ["Persona Prueba01", "Persona Prueba02", "Persona Prueba03", "Persona Prueba04"],
  };
}

test(titulo("F205"), async ({ page: p, abrir }) => {
  const estadoArbol = crearArbolBase();
  const puerta = await abrir({ permisos: { EsUsuarioTecnico: true } });

  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp.startsWith("/api/gestiones/1/arbol") && metodo === "GET") {
      return { estado: 200, cuerpo: estadoArbol };
    }
    if (rutaApp === "/api/gestiones/1/ediciones/2/ultima-publicacion" && metodo === "PATCH") {
      const datos = JSON.parse(cuerpo ?? "{}") as { propuestaEsUltimaEdicion: boolean };
      estadoArbol.edicion.propuestaEsUltimaEdicion = datos.propuestaEsUltimaEdicion;
      return {
        estado: 200,
        cuerpo: {
          idProyecto: 1,
          idEdicion: 2,
          edicion: 3,
          propuestaEsUltimaEdicion: datos.propuestaEsUltimaEdicion,
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  await expect(p.getByRole("heading", { name: "Edición 3 · Activa", level: 2 })).toBeVisible();

  const selectorUltima = p.getByLabel("¿Es última publicación?");
  await expect(selectorUltima).toBeEnabled();
  await expect(selectorUltima).toHaveValue("No");
  await expect(p.getByRole("button", { name: "Eliminar edición" })).toHaveCount(0);

  await selectorUltima.selectOption("Sí");
  await expect(
    p.getByText("La edición queda marcada como última publicación (modo cierre)."),
  ).toBeVisible();
  await expect(p.getByText("Última publicación (modo cierre)", { exact: true })).toBeVisible();
  await captura(p, "F205", "-tecnico-ultima-publicacion");
});

test(titulo("F206"), async ({ page: p, abrir }) => {
  const estadoArbol = crearArbolBase();
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp.startsWith("/api/gestiones/1/arbol") && metodo === "GET") {
      return { estado: 200, cuerpo: estadoArbol };
    }
    if (rutaApp === "/api/gestiones/1/ediciones/2" && metodo === "PATCH") {
      const datos = JSON.parse(cuerpo ?? "{}") as {
        elaborado: string;
        revisado: string;
        aprobado: string;
        entregadoACliente?: boolean;
        comentarios?: string | null;
        fechaMaxProximaPublicacion?: string | null;
      };
      estadoArbol.edicion.elaborado = datos.elaborado;
      estadoArbol.edicion.revisado = datos.revisado;
      estadoArbol.edicion.aprobado = datos.aprobado;
      estadoArbol.edicion.entregadoACliente = Boolean(datos.entregadoACliente);
      estadoArbol.edicion.comentarios = datos.comentarios ?? null;
      estadoArbol.edicion.fechaMaxProximaPublicacion = datos.fechaMaxProximaPublicacion ?? null;
      return {
        estado: 200,
        cuerpo: {
          idProyecto: 1,
          idEdicion: 2,
          edicion: 3,
          elaborado: datos.elaborado,
          revisado: datos.revisado,
          aprobado: datos.aprobado,
          entregadoACliente: Boolean(datos.entregadoACliente),
          comentarios: datos.comentarios ?? null,
          fechaMaxProximaPublicacion: datos.fechaMaxProximaPublicacion ?? null,
          propuestaEsUltimaEdicion: false,
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  await expect(p.getByRole("heading", { name: "Edición 3 · Activa", level: 2 })).toBeVisible();

  // E04-7: Calidad sees «¿Es última publicación?» locked with explanation.
  const selectorUltima = p.getByLabel("¿Es última publicación?");
  await expect(selectorUltima).toBeDisabled();
  await expect(
    p.getByText(/Solo el técnico puede cambiar si es la última publicación/),
  ).toBeVisible();

  await p.getByRole("button", { name: "Editar edición" }).click();
  await p.getByLabel("Elaborado por").selectOption("Persona Prueba02");
  await p.getByLabel("Comentarios").fill("Comentarios actualizados por Calidad en UAT.");
  await p.getByRole("button", { name: "Guardar cambios" }).click();

  await expect(p.getByText("Los datos de la edición se han guardado correctamente.")).toBeVisible();
  await expect(p.getByText("Comentarios actualizados por Calidad en UAT.")).toBeVisible();
  await captura(p, "F206", "-calidad-edicion-metadatos");
});

test(titulo("F207"), async ({ page: p, abrir }) => {
  // Start with a closed latest published edition 3 (GR-062), then reopen it, then delete it (GR-063).
  let estadoActual = crearArbolBase({
    publicada: true,
    esActiva: false,
    esUltimaEdicion: true,
    fechaPublicacion: "2026-12-28",
    idDocumentoAgedo: 777,
    nombreArchivoInforme: "informe-ed3.pdf",
  });
  estadoActual.proyecto.cerrado = true;
  estadoActual.proyecto.fechaCierre = "2026-12-28";
  estadoActual.ediciones[0] = {
    idEdicion: 2,
    edicion: 3,
    fechaEdicion: "2026-12-01",
    fechaPublicacion: "2026-12-28",
    publicada: true,
  };

  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo) => {
    if (rutaApp.startsWith("/api/gestiones/1/arbol") && metodo === "GET") {
      return { estado: 200, cuerpo: estadoActual };
    }
    if (rutaApp === "/api/gestiones/1/ediciones/2/reabrir" && metodo === "POST") {
      estadoActual = crearArbolBase({
        publicada: false,
        esActiva: true,
        esUltimaEdicion: true,
        fechaPublicacion: null,
        idDocumentoAgedo: null,
        nombreArchivoInforme: null,
      });
      return {
        estado: 200,
        cuerpo: {
          reabierta: true,
          idProyecto: 1,
          idEdicion: 2,
          edicion: 3,
          accionesPmRestauradas: 1,
          accionesPcRestauradas: 1,
          reversasPmEliminadas: 1,
          reversasPcEliminadas: 1,
          fechaCierreLimpiada: true,
          fechaMaxProximaPublicacion: "2027-03-01",
        },
      };
    }
    if (rutaApp === "/api/gestiones/1/ediciones/2" && metodo === "DELETE") {
      estadoActual = crearArbolBase({
        id: "ED|1",
        idEdicion: 1,
        edicion: 2,
        publicada: false,
        esActiva: true,
        esPrimeraEdicion: true,
        esUltimaEdicion: true,
        fechaEdicion: "2026-10-15",
        fechaPublicacion: null,
        tieneCambiosConEdicionAnterior: false,
      });
      estadoActual.ediciones = [
        {
          idEdicion: 1,
          edicion: 2,
          fechaEdicion: "2026-10-15",
          fechaPublicacion: null,
          publicada: false,
        },
      ];
      return {
        estado: 200,
        cuerpo: {
          eliminada: true,
          idProyecto: 1,
          idEdicionEliminada: 2,
          edicionEliminada: 3,
          idEdicionActivaSiguiente: 1,
          edicionActivaSiguiente: 2,
          fechaMaxProximaPublicacion: "2027-03-01",
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  await expect(p.getByRole("heading", { name: "Edición 3 · Publicada", level: 2 })).toBeVisible();

  // GR-062: Reopen published latest edition with explicit confirmation.
  await p.getByRole("button", { name: "Reabrir edición" }).click();
  await expect(
    p.getByRole("alertdialog", { name: "Confirmar reapertura de edición" }),
  ).toBeVisible();
  await captura(p, "F207", "-confirmar-reabrir");
  await p.getByRole("button", { name: "Confirmar reapertura" }).click();

  await expect(p.getByText("La edición 3 se ha reabierto como edición activa.")).toBeVisible();
  await expect(p.getByRole("heading", { name: "Edición 3 · Activa", level: 2 })).toBeVisible();

  // GR-063: Delete active edition 3 with explicit confirmation -> edition 2 becomes active.
  await p.getByRole("button", { name: "Eliminar edición" }).click();
  await expect(
    p.getByRole("alertdialog", { name: "Confirmar eliminación de edición" }),
  ).toBeVisible();
  await captura(p, "F207", "-confirmar-eliminar");
  await p.getByRole("button", { name: "Confirmar eliminación" }).click();

  await expect(
    p.getByText("La edición 3 se ha eliminado. La edición 2 queda activa."),
  ).toBeVisible();
  await expect(p.getByRole("heading", { name: "Edición 2 · Activa", level: 2 })).toBeVisible();
  await captura(p, "F207", "-tras-eliminar");
});
