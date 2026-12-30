import { expect } from "@playwright/test";
import type { PublicacionContextoResponse } from "../src/shared/anexos-publicacion.js";
import { captura, test, titulo } from "./ayudas.js";

function crearContextoPublicacion(
  opciones: {
    propuesta?: boolean;
    publicada?: boolean;
    propuestaEsUltimaEdicion?: boolean;
    idEdicion?: number;
    edicion?: number;
  } = {},
): PublicacionContextoResponse {
  const propuesta = opciones.propuesta ?? true;
  const publicada = opciones.publicada ?? false;
  const propuestaEsUltimaEdicion = opciones.propuestaEsUltimaEdicion ?? false;
  const idEdicion = opciones.idEdicion ?? 2;
  const edicion = opciones.edicion ?? 3;

  return {
    proyecto: {
      idProyecto: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
      codigoDocumento: "GR-EXP-PRUEBA-01",
      juridica: "Jurídica Prueba A",
      cliente: "Organismo Prueba",
      responsableCalidad: "Persona Prueba03",
      enUte: false,
      cerrado: false,
      fechaPrevistaCierre: "2027-06-30",
      fechaCierre: null,
      correoRac: "prueba.rac@empresa.test",
    },
    ediciones: [
      {
        idEdicion,
        edicion,
        fechaEdicion: "2026-12-15",
        fechaPublicacion: publicada ? "2026-12-30" : null,
        publicada,
      },
      {
        idEdicion: 1,
        edicion: 2,
        fechaEdicion: "2026-10-01",
        fechaPublicacion: "2026-10-15",
        publicada: true,
      },
    ],
    edicion: {
      idEdicion,
      edicion,
      publicada,
      esEdicionActiva: !publicada,
      estadoPropuesta: publicada ? "publicada" : propuesta ? "propuesta" : "pendiente",
      fechaEdicion: "2026-12-15",
      fechaPublicacion: publicada ? "2026-12-30" : null,
      fechaMaxProximaPublicacion: "2027-03-30",
      elaborado: "Persona Prueba01",
      revisado: "Persona Prueba03",
      aprobado: "Persona Prueba04",
      entregadoACliente: false,
      comentarios: "Edición de prueba.",
      nombreArchivoInforme: publicada ? "GR-EXP-PRUEBA-01-3.html" : null,
      propuestaEsUltimaEdicion,
      fechaPreparadaParaPublicar: propuesta && !publicada ? "2026-12-29" : null,
      usuarioProponePublicar: propuesta && !publicada ? "Persona Prueba01" : null,
      propuestaRechazadaFecha: null,
      propuestaRechazadaMotivo: null,
      usuarioCalidadRechazaPropuesta: null,
      notasCalidadParaPublicar: null,
      fechaUltimoCambio: "2026-12-29 10:00",
      usuarioUltimoCambio: "Persona Prueba01",
    },
    evidenciaUte: {
      requerida: false,
      cumplida: true,
      anexo: null,
    },
    suministradores: {
      requerida: false,
      cumplida: true,
      total: 0,
      pendientes: 0,
      elementos: [],
    },
    informePublicabilidad: {
      publicable: true,
      modoCierre: propuestaEsUltimaEdicion,
      totalBloqueos: 0,
      bloqueosEdicion: [],
      checksEdicion: [],
      riesgosBloqueantes: [],
      riesgosEvaluados: [
        {
          idRiesgo: 101,
          codigo: "R001",
          descripcion: "Retraso en la entrega del suministrador principal",
          estado: "Activo",
          valoracion: "Alto",
          priorizacion: 1,
          retirado: false,
          publicable: true,
          errores: [],
          checks: [],
        },
      ],
      errores: [],
    },
    historialPublicaciones:
      propuesta && !publicada
        ? [
            {
              id: 1,
              idEdicion,
              tipoEvento: "propuesta",
              fechaPreparadaParaPublicar: "2026-12-29",
              usuarioPreparadaParaPublicar: "Persona Prueba01",
              fechaQuitarPropuesta: null,
              usuarioQuitarPropuesta: null,
              fechaPublicacion: null,
              usuarioPublicacion: null,
              fechaRechazoCalidad: null,
              motivoRechazoCalidad: null,
              fechaRegistro: "2026-12-29 09:30",
            },
          ]
        : [],
    historialCorreosRevision: [],
    almacenDisponible: true,
  };
}

test(titulo("F505"), async ({ page: p, abrir }) => {
  let ctx = crearContextoPublicacion({ propuesta: true, propuestaEsUltimaEdicion: false });
  let marcaEnviada: boolean | undefined;

  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp.startsWith("/api/gestiones/1/publicacion") && metodo === "GET") {
      return { estado: 200, cuerpo: ctx };
    }
    if (rutaApp === "/api/gestiones/1/publicacion/publicar" && metodo === "POST") {
      const body = JSON.parse(cuerpo ?? "{}") as { propuestaEsUltimaEdicion: boolean };
      marcaEnviada = body.propuestaEsUltimaEdicion;
      ctx = crearContextoPublicacion({
        propuesta: false,
        publicada: false,
        idEdicion: 3,
        edicion: 4,
      });
      return {
        estado: 200,
        cuerpo: {
          idEdicion: 2,
          edicion: 3,
          fechaPublicacion: "2026-12-30",
          esUltimaEdicion: false,
          cerradoProyecto: false,
          nombreArchivoInforme: "GR-EXP-PRUEBA-01-3.html",
          nuevaEdicion: { idEdicion: 3, edicion: 4 },
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/publicacion`);
  await expect(
    p.getByRole("heading", { name: "Publicación de la edición", level: 1 }),
  ).toBeVisible();

  // With a pending technician proposal, Calidad sees the publish button and sends the loaded mark.
  const botonPublicar = p.getByRole("button", { name: "Ejecutar publicación" });
  await expect(botonPublicar).toBeVisible();
  await botonPublicar.click();
  await expect(
    p.getByText("Publicación de la edición 3 ejecutada correctamente. Se ha creado la edición 4."),
  ).toBeVisible();
  expect(marcaEnviada).toBe(false);
  await captura(p, "F505", "-publicacion-ejecutada");

  // After refetch (next edition without proposal), the publish button is no longer offered.
  await expect(p.getByRole("button", { name: "Ejecutar publicación" })).toHaveCount(0);
});

test(titulo("F506"), async ({ page: p, abrir }) => {
  let modoError: "marca" | "bloqueo" = "marca";
  const ctx = crearContextoPublicacion({ propuesta: true, propuestaEsUltimaEdicion: false });

  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp, metodo) => {
    if (rutaApp.startsWith("/api/gestiones/1/publicacion") && metodo === "GET") {
      return { estado: 200, cuerpo: ctx };
    }
    if (rutaApp === "/api/gestiones/1/publicacion/publicar" && metodo === "POST") {
      if (modoError === "marca") {
        return {
          estado: 409,
          cuerpo: {
            error:
              "La marca de última publicación de la edición ha cambiado mientras la pantalla estaba abierta. Cierre y vuelva a abrir la pantalla antes de publicar.",
          },
        };
      }
      return {
        estado: 409,
        cuerpo: {
          error: "La Edición no es publicable",
          errores: ["R001: El riesgo requiere al menos un plan de contingencia con acciones."],
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/publicacion`);
  await expect(p.getByRole("button", { name: "Ejecutar publicación" })).toBeVisible();

  // 1. Last-edition mark changed while screen was open.
  await p.getByRole("button", { name: "Ejecutar publicación" }).click();
  await expect(
    p.getByText(
      "La marca de última publicación de la edición ha cambiado mientras la pantalla estaba abierta. Cierre y vuelva a abrir la pantalla antes de publicar.",
    ),
  ).toBeVisible();
  await captura(p, "F506", "-marca-cambiada");

  // 2. Non-publicable edition: shows the interactive report and lists blockers.
  modoError = "bloqueo";
  await p.getByRole("button", { name: "Ejecutar publicación" }).click();
  await expect(p.getByText("La Edición no es publicable")).toBeVisible();
  await expect(
    p.getByText("R001: El riesgo requiere al menos un plan de contingencia con acciones."),
  ).toBeVisible();
  await expect(p.getByRole("heading", { name: "Informe de publicabilidad en vivo" })).toBeVisible();
  await captura(p, "F506", "-no-publicable");
});

test(titulo("F507"), async ({ page: p, abrir }) => {
  const puertaSinPropuesta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puertaSinPropuesta.interceptarApi = (rutaApp, metodo) => {
    if (rutaApp.startsWith("/api/gestiones/1/publicacion") && metodo === "GET") {
      return { estado: 200, cuerpo: crearContextoPublicacion({ propuesta: false }) };
    }
    return undefined;
  };
  await p.goto(`${puertaSinPropuesta.url}/riesgos/gestiones/1/publicacion`);
  await expect(
    p.getByRole("heading", { name: "Publicación de la edición", level: 1 }),
  ).toBeVisible();
  await expect(p.getByRole("button", { name: "Ejecutar publicación" })).toHaveCount(0);

  const puertaTecnico = await abrir({ permisos: { EsUsuarioTecnico: true } });
  puertaTecnico.interceptarApi = (rutaApp, metodo) => {
    if (rutaApp.startsWith("/api/gestiones/1/publicacion") && metodo === "GET") {
      return { estado: 200, cuerpo: crearContextoPublicacion({ propuesta: true }) };
    }
    return undefined;
  };
  await p.goto(`${puertaTecnico.url}/riesgos/gestiones/1/publicacion`);
  await expect(
    p.getByRole("heading", { name: "Publicación de la edición", level: 1 }),
  ).toBeVisible();
  await expect(p.getByRole("button", { name: "Ejecutar publicación" })).toHaveCount(0);
  await captura(p, "F507", "-sin-boton-publicar");
});
