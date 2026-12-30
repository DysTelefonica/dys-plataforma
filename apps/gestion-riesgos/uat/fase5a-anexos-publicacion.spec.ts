import { expect } from "@playwright/test";
import type { PublicacionContextoResponse } from "../src/shared/anexos-publicacion.js";
import type { AnexosRespuesta } from "../src/shared/biblioteca.js";
import { captura, test, titulo } from "./ayudas.js";

function crearAnexosBase(): AnexosRespuesta {
  return {
    proyecto: {
      idProyecto: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
    },
    total: 1,
    anexos: [
      {
        idAnexo: 10,
        idProyecto: 1,
        idEdicion: 2,
        edicion: 3,
        idRiesgo: 101,
        codigoRiesgo: "R001",
        idAccionMitigacion: null,
        idAccionContingencia: null,
        ambito: "riesgo",
        fechaAnexo: "2026-12-20",
        titulo: "Acta inicial de seguimiento",
        nombreArchivo: "EXP-PRUEBA-01-R001_01.pdf",
        evidenciaUte: false,
        evidenciaSuministrador: false,
      },
    ],
    edicionActiva: { idEdicion: 2, edicion: 3, publicada: false },
    proyectoCerrado: false,
    puedeEditar: true,
    almacenDisponible: true,
    riesgosEdicionActiva: [
      {
        idRiesgo: 101,
        codigo: "R001",
        descripcion: "Retraso en la entrega del suministrador principal",
        acciones: [
          {
            tipo: "PM",
            idAccion: 1,
            codigo: "AM-01",
            descripcion: "Revisar hitos quincenales con el proveedor",
          },
        ],
      },
    ],
  };
}

function crearPublicacionBase(
  opciones: {
    enUte?: boolean;
    tieneUte?: boolean;
    tieneSum?: boolean;
    propuesta?: boolean;
    conRiesgoBloqueante?: boolean;
  } = {},
): PublicacionContextoResponse {
  const enUte = opciones.enUte ?? true;
  const tieneUte = opciones.tieneUte ?? false;
  const tieneSum = opciones.tieneSum ?? false;
  const propuesta = opciones.propuesta ?? false;
  const conBloqueoRiesgo = opciones.conRiesgoBloqueante ?? false;

  const bloqueosEdicion = [
    ...(enUte && !tieneUte
      ? [
          {
            clave: "ute_evidence",
            mensaje:
              "El proyecto está en UTE y falta adjuntar el anexo de evidencia UTE en esta edición.",
          },
        ]
      : []),
    ...(!tieneSum
      ? [
          {
            clave: "supplier_evidence",
            mensaje:
              "Falta adjuntar el acuerdo de tratamiento de riesgos para 1 suministrador(es): Empresa Prueba A.",
          },
        ]
      : []),
  ];

  const riesgosEvaluados = [
    {
      idRiesgo: 101,
      codigo: "R001",
      descripcion: "Retraso en la entrega del suministrador principal",
      estado: "Activo",
      valoracion: "Alto",
      priorizacion: 1,
      retirado: false,
      publicable: !conBloqueoRiesgo,
      errores: conBloqueoRiesgo
        ? ["El riesgo requiere al menos un plan de contingencia con acciones."]
        : [],
      checks: [
        {
          clave: "ficha_completa",
          etiqueta: "Ficha y valoración",
          correcto: true,
          detalle: "Ficha de identificación y valoración completa.",
          dispensadoPorCierre: false,
        },
        {
          clave: "plan_contingencia",
          etiqueta: "Plan de contingencia",
          correcto: !conBloqueoRiesgo,
          detalle: conBloqueoRiesgo
            ? "El riesgo requiere al menos un plan de contingencia con acciones."
            : "Plan de contingencia completo con acciones.",
          dispensadoPorCierre: false,
        },
      ],
    },
  ];
  const riesgosBloqueantes = riesgosEvaluados.filter((r) => !r.publicable);
  const totalBloqueos = bloqueosEdicion.length + riesgosBloqueantes.length;

  return {
    proyecto: {
      idProyecto: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
      codigoDocumento: "GR-EXP-PRUEBA-01",
      juridica: "Jurídica Prueba A",
      cliente: "Organismo Prueba",
      responsableCalidad: "Persona Prueba03",
      enUte,
      cerrado: false,
      fechaPrevistaCierre: "2027-06-30",
      fechaCierre: null,
      correoRac: "prueba.rac@empresa.test",
    },
    ediciones: [
      {
        idEdicion: 2,
        edicion: 3,
        fechaEdicion: "2026-12-15",
        fechaPublicacion: null,
        publicada: false,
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
      idEdicion: 2,
      edicion: 3,
      publicada: false,
      esEdicionActiva: true,
      estadoPropuesta: propuesta ? "propuesta" : "pendiente",
      fechaEdicion: "2026-12-15",
      fechaPublicacion: null,
      fechaMaxProximaPublicacion: "2027-01-30",
      elaborado: "Persona Prueba01",
      revisado: "Persona Prueba03",
      aprobado: "Persona Prueba04",
      entregadoACliente: false,
      comentarios: "Edición 3 en preparación.",
      nombreArchivoInforme: null,
      propuestaEsUltimaEdicion: false,
      fechaPreparadaParaPublicar: propuesta ? "2026-12-29" : null,
      usuarioProponePublicar: propuesta ? "Persona Prueba01" : null,
      propuestaRechazadaFecha: null,
      propuestaRechazadaMotivo: null,
      usuarioCalidadRechazaPropuesta: null,
      notasCalidadParaPublicar: null,
      fechaUltimoCambio: "2026-12-29 10:00",
      usuarioUltimoCambio: "Persona Prueba01",
    },
    evidenciaUte: {
      requerida: enUte,
      cumplida: !enUte || tieneUte,
      anexo: tieneUte
        ? {
            idAnexo: 50,
            idProyecto: 1,
            idEdicion: 2,
            edicion: 3,
            idRiesgo: null,
            codigoRiesgo: null,
            idAccionMitigacion: null,
            idAccionContingencia: null,
            ambito: "edicion",
            fechaAnexo: "2026-12-30",
            titulo: "ED 3 Acuerdo tratamiento Riesgos con miembros de UTE",
            nombreArchivo: "001E003_01.pdf",
            evidenciaUte: true,
            evidenciaSuministrador: false,
          }
        : null,
    },
    suministradores: {
      requerida: true,
      cumplida: tieneSum,
      total: 1,
      pendientes: tieneSum ? 0 : 1,
      elementos: [
        {
          id: 1,
          idEdicion: 2,
          idSuministrador: 1,
          nombre: "Empresa Prueba A",
          cif: "B00000001",
          idAnexo: tieneSum ? 51 : null,
          anexoTitulo: tieneSum
            ? "ED 3 Acuerdo tratamiento Riesgos con Suministrador Empresa Prueba A"
            : null,
          anexoArchivo: tieneSum ? "001E003_02.pdf" : null,
        },
      ],
    },
    informePublicabilidad: {
      publicable: totalBloqueos === 0,
      modoCierre: false,
      totalBloqueos,
      bloqueosEdicion,
      checksEdicion: [
        {
          clave: "ute_evidence",
          etiqueta: "Evidencia UTE",
          correcto: !enUte || tieneUte,
          detalle:
            !enUte || tieneUte
              ? "Evidencia UTE adjuntada en la edición."
              : "El proyecto está en UTE y falta adjuntar el anexo de evidencia UTE en esta edición.",
          dispensadoPorCierre: false,
        },
        {
          clave: "supplier_evidence",
          etiqueta: "Evidencia de suministradores",
          correcto: tieneSum,
          detalle: tieneSum
            ? "Todos los suministradores (1) cuentan con evidencia adjunta."
            : "Falta adjuntar el acuerdo de tratamiento de riesgos para 1 suministrador(es): Empresa Prueba A.",
          dispensadoPorCierre: false,
        },
      ],
      riesgosBloqueantes,
      riesgosEvaluados,
      errores: [
        ...bloqueosEdicion.map((b) => b.mensaje),
        ...riesgosBloqueantes.flatMap((r) => r.errores.map((e) => `${r.codigo}: ${e}`)),
      ],
    },
    historialPublicaciones: [
      {
        id: 1,
        idEdicion: 2,
        tipoEvento: "propuesta",
        fechaPreparadaParaPublicar: "2026-12-28",
        usuarioPreparadaParaPublicar: "Persona Prueba01",
        fechaQuitarPropuesta: null,
        usuarioQuitarPropuesta: null,
        fechaPublicacion: null,
        usuarioPublicacion: null,
        fechaRechazoCalidad: null,
        motivoRechazoCalidad: null,
        fechaRegistro: "2026-12-28 09:30",
      },
      {
        id: 2,
        idEdicion: 2,
        tipoEvento: "rechazo",
        fechaPreparadaParaPublicar: null,
        usuarioPreparadaParaPublicar: null,
        fechaQuitarPropuesta: null,
        usuarioQuitarPropuesta: null,
        fechaPublicacion: null,
        usuarioPublicacion: null,
        fechaRechazoCalidad: "2026-12-28",
        motivoRechazoCalidad: "Falta completar el plan de contingencia de R001.",
        fechaRegistro: "2026-12-28 11:15",
      },
    ],
    historialCorreosRevision: [
      {
        id: 1,
        idEdicion: 2,
        fechaCorreoRevision: "2026-12-28 11:20",
        usuarioCalidad: "Persona Prueba03",
        idCorreo: 412,
      },
    ],
    almacenDisponible: true,
  };
}

test(titulo("F501"), async ({ page: p, abrir }) => {
  const estado = crearAnexosBase();
  let siguienteId = 20;

  const puerta = await abrir({ permisos: { EsUsuarioTecnico: true } });
  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp.startsWith("/api/gestiones/1/anexos") && metodo === "GET") {
      return { estado: 200, cuerpo: { ...estado, total: estado.anexos.length } };
    }
    if (rutaApp === "/api/gestiones/1/anexos" && metodo === "POST") {
      const idNuevo = siguienteId++;
      const nuevo = {
        idAnexo: idNuevo,
        idProyecto: 1,
        idEdicion: 2,
        edicion: 3,
        idRiesgo: null,
        codigoRiesgo: null,
        idAccionMitigacion: null,
        idAccionContingencia: null,
        ambito: "edicion" as const,
        fechaAnexo: "2026-12-30",
        titulo: "Informe técnico de seguimiento",
        nombreArchivo: "001E003_01.pdf",
        evidenciaUte: false,
        evidenciaSuministrador: false,
      };
      estado.anexos = [nuevo, ...estado.anexos];
      return { estado: 201, cuerpo: { anexo: nuevo } };
    }
    if (rutaApp === "/api/gestiones/1/anexos/20" && metodo === "PATCH") {
      const body = JSON.parse(cuerpo ?? "{}") as { titulo: string };
      const item = estado.anexos.find((a) => a.idAnexo === 20);
      if (item) item.titulo = body.titulo;
      return { estado: 200, cuerpo: { anexo: item } };
    }
    if (rutaApp === "/api/gestiones/1/anexos/20" && metodo === "DELETE") {
      estado.anexos = estado.anexos.filter((a) => a.idAnexo !== 20);
      return { estado: 200, cuerpo: { eliminado: true, idAnexo: 20 } };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/anexos`);
  await expect(
    p.getByRole("heading", { name: "Anexos de la gestión de riesgo", level: 1 }),
  ).toBeVisible();

  // 1. Upload new annex
  await p.getByRole("button", { name: "Subir anexo" }).click();
  await p.getByLabel("Título del anexo *").fill("Informe técnico de seguimiento");
  await p.getByLabel("Fichero *").setInputFiles({
    name: "seguimiento.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("pdf-sintetico"),
  });
  await p.getByRole("button", { name: "Guardar anexo" }).click();
  await expect(
    p.getByText("Anexo «Informe técnico de seguimiento» subido correctamente."),
  ).toBeVisible();
  await captura(p, "F501", "-anexo-subido");

  // 2. Inline rename
  const filaNueva = p.locator("tr", { hasText: "Informe técnico de seguimiento" });
  await filaNueva.getByRole("button", { name: "Renombrar" }).click();
  await p.getByLabel("Nuevo título del anexo").fill("Informe técnico definitivo");
  await p.getByRole("button", { name: "Guardar" }).click();
  await expect(p.getByText("Título actualizado a «Informe técnico definitivo».")).toBeVisible();

  // 3. Delete with confirmation
  const filaRenombrada = p.locator("tr", { hasText: "Informe técnico definitivo" });
  await filaRenombrada.getByRole("button", { name: "Eliminar" }).click();
  await expect(
    p.getByRole("alertdialog", { name: "Confirmar eliminación de anexo" }),
  ).toBeVisible();
  await p.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(
    p.getByText("Anexo «Informe técnico definitivo» eliminado correctamente."),
  ).toBeVisible();
  await captura(p, "F501", "-anexo-eliminado");
});

test(titulo("F502"), async ({ page: p, abrir }) => {
  let ctx = crearPublicacionBase({ enUte: true, tieneUte: false, tieneSum: false });

  const puerta = await abrir({ permisos: { EsUsuarioTecnico: true } });
  puerta.interceptarApi = (rutaApp, metodo) => {
    if (rutaApp.startsWith("/api/gestiones/1/publicacion") && metodo === "GET") {
      return { estado: 200, cuerpo: ctx };
    }
    if (rutaApp === "/api/gestiones/1/publicacion/evidencia-ute" && metodo === "POST") {
      ctx = crearPublicacionBase({
        enUte: true,
        tieneUte: true,
        tieneSum: ctx.suministradores.cumplida,
      });
      return { estado: 201, cuerpo: { anexo: ctx.evidenciaUte.anexo } };
    }
    if (
      rutaApp === "/api/gestiones/1/publicacion/suministradores/sincronizar" &&
      metodo === "POST"
    ) {
      return {
        estado: 200,
        cuerpo: {
          idEdicion: 2,
          insertados: 0,
          eliminados: 0,
          suministradores: ctx.suministradores.elementos,
        },
      };
    }
    if (
      rutaApp === "/api/gestiones/1/publicacion/suministradores/1/evidencia" &&
      metodo === "POST"
    ) {
      ctx = crearPublicacionBase({
        enUte: true,
        tieneUte: ctx.evidenciaUte.cumplida,
        tieneSum: true,
      });
      return {
        estado: 201,
        cuerpo: {
          anexo: {
            idAnexo: 51,
            idProyecto: 1,
            idEdicion: 2,
            edicion: 3,
            idRiesgo: null,
            codigoRiesgo: null,
            idAccionMitigacion: null,
            idAccionContingencia: null,
            ambito: "edicion",
            fechaAnexo: "2026-12-30",
            titulo: "ED 3 Acuerdo tratamiento Riesgos con Suministrador Empresa Prueba A",
            nombreArchivo: "001E003_02.pdf",
            evidenciaUte: false,
            evidenciaSuministrador: true,
          },
        },
      };
    }
    if (rutaApp === "/api/gestiones/1/publicacion/proponer" && metodo === "POST") {
      ctx = crearPublicacionBase({
        enUte: true,
        tieneUte: true,
        tieneSum: true,
        propuesta: true,
      });
      return {
        estado: 200,
        cuerpo: {
          idEdicion: 2,
          edicion: 3,
          estadoPropuesta: "propuesta",
          fechaPreparadaParaPublicar: "2026-12-30",
          usuarioProponePublicar: "Persona Prueba01",
          propuestaRechazadaFecha: null,
          propuestaRechazadaMotivo: null,
          usuarioCalidadRechazaPropuesta: null,
          notasCalidadParaPublicar: null,
          propuestaEsUltimaEdicion: false,
        },
      };
    }
    if (rutaApp === "/api/gestiones/1/publicacion/quitar-propuesta" && metodo === "POST") {
      ctx = crearPublicacionBase({
        enUte: true,
        tieneUte: true,
        tieneSum: true,
        propuesta: false,
      });
      return {
        estado: 200,
        cuerpo: {
          idEdicion: 2,
          edicion: 3,
          estadoPropuesta: "pendiente",
          fechaPreparadaParaPublicar: null,
          usuarioProponePublicar: null,
          propuestaRechazadaFecha: null,
          propuestaRechazadaMotivo: null,
          usuarioCalidadRechazaPropuesta: null,
          notasCalidadParaPublicar: null,
          propuestaEsUltimaEdicion: false,
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/publicacion`);
  await expect(
    p.getByRole("heading", { name: "Publicación de la edición", level: 1 }),
  ).toBeVisible();
  // Técnico must NOT see Notas de Calidad tab or Calidad-only reject button.
  await expect(p.getByRole("tab", { name: "Notas de Calidad" })).toHaveCount(0);

  // 1. Upload UTE evidence
  await p.getByRole("tab", { name: "Evidencia UTE" }).click();
  await p.getByLabel("Fichero de evidencia UTE *").setInputFiles({
    name: "acuerdo-ute.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("ute-sintetico"),
  });
  await p.getByRole("button", { name: "Subir evidencia UTE" }).click();
  await expect(
    p.getByText(/Evidencia UTE «ED 3 Acuerdo tratamiento Riesgos con miembros de UTE» guardada/),
  ).toBeVisible();

  // 2. Sync & upload supplier evidence
  await p.getByRole("tab", { name: /Suministradores/ }).click();
  await p.getByRole("button", { name: "Sincronizar suministradores" }).click();
  await expect(p.getByText(/Suministradores sincronizados:/)).toBeVisible();
  await p.getByRole("button", { name: "Subir evidencia" }).click();
  await p.getByLabel("Fichero de evidencia para Empresa Prueba A").setInputFiles({
    name: "acuerdo-sum.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("sum-sintetico"),
  });
  await p.getByRole("button", { name: "Guardar" }).click();
  await expect(p.getByText(/Evidencia de suministrador/)).toBeVisible();
  await captura(p, "F502", "-evidencias-completas");

  // 3. Propose and withdraw publication
  await p.getByRole("tab", { name: "Estado y propuesta" }).click();
  await p.getByRole("button", { name: "Proponer publicación" }).click();
  await expect(
    p.getByText("Propuesta de publicación registrada correctamente para la edición 3."),
  ).toBeVisible();
  await captura(p, "F502", "-propuesta-registrada");

  await p.getByRole("button", { name: "Retirar propuesta" }).click();
  await expect(p.getByText("Propuesta de publicación retirada de la edición 3.")).toBeVisible();
});

test(titulo("F503"), async ({ page: p, abrir }) => {
  const ctx = crearPublicacionBase({
    enUte: false,
    tieneUte: true,
    tieneSum: true,
    propuesta: true,
  });

  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp.startsWith("/api/gestiones/1/publicacion") && metodo === "GET") {
      return { estado: 200, cuerpo: ctx };
    }
    if (rutaApp === "/api/gestiones/1/publicacion/rechazar" && metodo === "POST") {
      const body = JSON.parse(cuerpo ?? "{}") as { motivo: string };
      ctx.edicion.estadoPropuesta = "rechazada";
      ctx.edicion.fechaPreparadaParaPublicar = null;
      ctx.edicion.propuestaRechazadaFecha = "2026-12-30";
      ctx.edicion.propuestaRechazadaMotivo = body.motivo;
      ctx.edicion.usuarioCalidadRechazaPropuesta = "Persona Prueba03";
      return {
        estado: 200,
        cuerpo: {
          idEdicion: 2,
          edicion: 3,
          estadoPropuesta: "rechazada",
          fechaPreparadaParaPublicar: null,
          usuarioProponePublicar: "Persona Prueba01",
          propuestaRechazadaFecha: "2026-12-30",
          propuestaRechazadaMotivo: body.motivo,
          usuarioCalidadRechazaPropuesta: "Persona Prueba03",
          notasCalidadParaPublicar: ctx.edicion.notasCalidadParaPublicar,
          propuestaEsUltimaEdicion: false,
        },
      };
    }
    if (rutaApp === "/api/gestiones/1/publicacion/notas" && metodo === "PUT") {
      const body = JSON.parse(cuerpo ?? "{}") as { notas: string | null };
      ctx.edicion.notasCalidadParaPublicar = body.notas;
      return {
        estado: 200,
        cuerpo: {
          idEdicion: 2,
          edicion: 3,
          estadoPropuesta: ctx.edicion.estadoPropuesta,
          fechaPreparadaParaPublicar: ctx.edicion.fechaPreparadaParaPublicar,
          usuarioProponePublicar: ctx.edicion.usuarioProponePublicar,
          propuestaRechazadaFecha: ctx.edicion.propuestaRechazadaFecha,
          propuestaRechazadaMotivo: ctx.edicion.propuestaRechazadaMotivo,
          usuarioCalidadRechazaPropuesta: ctx.edicion.usuarioCalidadRechazaPropuesta,
          notasCalidadParaPublicar: body.notas,
          propuestaEsUltimaEdicion: false,
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/publicacion`);
  await expect(p.getByRole("button", { name: "Ejecutar publicación" })).toBeEnabled();

  // 1. Reject proposal with reason
  await p.getByRole("button", { name: "Rechazar propuesta" }).click();
  await p
    .getByLabel("Motivo del rechazo *")
    .fill("Debe actualizarse la fecha fin prevista de la acción AM-02.");
  await p.getByRole("button", { name: "Confirmar rechazo" }).click();
  await expect(
    p.getByText("Propuesta de la edición 3 rechazada y registrada en el historial."),
  ).toBeVisible();
  await expect(
    p.getByText("Debe actualizarse la fecha fin prevista de la acción AM-02."),
  ).toBeVisible();
  await expect(p.getByRole("button", { name: "Ejecutar publicación" })).toHaveCount(0);
  await captura(p, "F503", "-propuesta-rechazada");

  // 2. Save Quality notes
  await p.getByRole("tab", { name: "Notas de Calidad" }).click();
  await p
    .getByRole("textbox", { name: "Notas de Calidad" })
    .fill("Pendiente verificar la actualización del plan de contingencia antes de publicar.");
  await p.getByRole("button", { name: "Guardar notas de Calidad" }).click();
  await expect(p.getByText("Notas de Calidad guardadas correctamente.")).toBeVisible();
  await captura(p, "F503", "-notas-calidad");
});

test(titulo("F504"), async ({ page: p, abrir }) => {
  const ctx = crearPublicacionBase({
    enUte: true,
    tieneUte: false,
    tieneSum: false,
    conRiesgoBloqueante: true,
  });

  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp, metodo) => {
    if (rutaApp.startsWith("/api/gestiones/1/publicacion") && metodo === "GET") {
      return { estado: 200, cuerpo: ctx };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/publicacion`);

  // 1. Interactive publicability report highlights blocking risks with clickable links
  await p.getByRole("tab", { name: /Informe de publicabilidad/ }).click();
  await expect(p.getByRole("heading", { name: "Informe de publicabilidad en vivo" })).toBeVisible();
  const enlaceRiesgo = p.getByRole("link", { name: "R001" });
  await expect(enlaceRiesgo).toHaveAttribute("href", /\/gestiones\/1\/riesgos\/101$/);
  await expect(
    p.getByText("El riesgo requiere al menos un plan de contingencia con acciones."),
  ).toBeVisible();
  await captura(p, "F504", "-informe-publicabilidad");

  // 2. History tab shows tblogpublicaciones + tbproyectoedicionescorreorevision
  await p.getByRole("tab", { name: /Historial/ }).click();
  await expect(p.getByText("Propuesta de publicación")).toBeVisible();
  await expect(p.getByText("Rechazo de Calidad")).toBeVisible();
  await expect(p.getByText("Falta completar el plan de contingencia de R001.")).toBeVisible();
  await expect(p.getByText("#412")).toBeVisible();
  await captura(p, "F504", "-historial-publicacion");
});
