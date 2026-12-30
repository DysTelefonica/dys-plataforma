import { expect } from "@playwright/test";
import type { ArbolRespuesta } from "../src/shared/arbol.js";
import type { FichaRiesgoRespuesta } from "../src/shared/ficha-riesgo.js";
import type { OpcionesRiesgoRespuesta } from "../src/shared/riesgos-escritura.js";
import { captura, test, titulo } from "./ayudas.js";

function crearOpcionesBase(): OpcionesRiesgoRespuesta {
  return {
    idProyecto: 1,
    proyecto: "EXP-PRUEBA-01",
    nombreProyecto: "Proyecto Prueba Uno",
    idEdicionActiva: 2,
    edicionActiva: 3,
    esEdicionActiva: true,
    requiereRiesgoDeBiblioteca: true,
    puedeEditar: true,
    puedeCrearOferta: true,
    responsablesAutorizados: ["Persona Prueba01", "Persona Prueba02"],
    suministradoresEdicion: ["Empresa Prueba A"],
    biblioteca: [
      {
        idRiesgoTipo: 1,
        codigo: "BIB-001",
        tipo: "Técnico",
        familia: "Suministro",
        descripcion: "Retraso en la entrega de componentes de terceros",
        activo: true,
      },
      {
        idRiesgoTipo: 2,
        codigo: "BIB-002",
        tipo: "Planificación",
        familia: "Alcance",
        descripcion: "Desviación de esfuerzo por cambios de alcance no contemplados",
        activo: true,
      },
      {
        idRiesgoTipo: 99,
        codigo: "R-PR-30",
        tipo: "Para retipificar",
        familia: "Otros",
        descripcion: "Riesgo pendiente de tipificación por Calidad",
        activo: true,
      },
    ],
    riesgosMismaEdicion: [
      {
        idRiesgo: 101,
        codigo: "R001",
        codigoUnico: "001R001",
        descripcion: "Retraso en permisos municipales de zanja",
      },
      {
        idRiesgo: 102,
        codigo: "R002",
        codigoUnico: "001R002",
        descripcion: "Riesgo temporal creado en edición 3",
      },
    ],
    matrizValoracion: [
      { impacto: "Muy Bajo", vulnerabilidad: "Muy Bajo", valoracion: "Bajo" },
      { impacto: "Bajo", vulnerabilidad: "Bajo", valoracion: "Bajo" },
      { impacto: "Medio", vulnerabilidad: "Bajo", valoracion: "Medio" },
      { impacto: "Medio", vulnerabilidad: "Medio", valoracion: "Medio" },
      { impacto: "Alto", vulnerabilidad: "Bajo", valoracion: "Alto" },
      { impacto: "Alto", vulnerabilidad: "Medio", valoracion: "Alto" },
      { impacto: "Alto", vulnerabilidad: "Alto", valoracion: "Muy Alto" },
      { impacto: "Muy Alto", vulnerabilidad: "Alto", valoracion: "Muy Alto" },
      { impacto: "Muy Alto", vulnerabilidad: "Muy Alto", valoracion: "Muy Alto" },
    ],
    areasImpacto: [
      { tipo: "Plazo", indice: "Medio", descripcion: "Desviación entre 5 % y 15 %", ordinal: 2 },
      { tipo: "Coste", indice: "Medio", descripcion: "Sobrecoste entre 5 % y 10 %", ordinal: 2 },
      {
        tipo: "Calidad",
        indice: "Medio",
        descripcion: "Degradación parcial recuperable",
        ordinal: 2,
      },
    ],
    estrategiasMitigacion: [
      { valor: "Mitigar", explicacion: "Reducir la probabilidad o el impacto" },
      { valor: "Aceptar", explicacion: "Asumir el riesgo sin plan de mitigación" },
      { valor: "Evitar", explicacion: "Eliminar la causa raíz del riesgo" },
      { valor: "Transferir", explicacion: "Trasladar el impacto a un tercero" },
    ],
    totalNoRetirados: 2,
    priorizacionesUsadas: [1],
    riesgosEliminablesIds: [102],
  };
}

function crearFichaBase(): FichaRiesgoRespuesta {
  return {
    proyecto: {
      idProyecto: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
      codigoDocumento: "GR-EXP-PRUEBA-01",
      cerrado: false,
    },
    edicion: {
      idEdicion: 2,
      edicion: 3,
      publicada: false,
      fechaEdicion: "2026-12-15",
      fechaPublicacion: null,
    },
    riesgo: {
      idRiesgo: 103,
      idEdicion: 2,
      codigo: "R003",
      codigoUnico: "001R003",
      priorizacion: null,
      origen: "Ejecución",
      codigoBiblioteca: "R-PR-30",
      requiereRiesgoBiblioteca: true,
      descripcion: "Riesgo nuevo pendiente de retipificación por Calidad",
      causaRaiz: "Integración con plataforma externa sin tipificar.",
      plazo: "Medio",
      calidad: "Medio",
      coste: "Medio",
      impactoGlobal: "Alto",
      vulnerabilidad: "Medio",
      valoracion: "Alto",
      mitigacion: "Mitigar",
      contingencia: "Pendiente",
      requierePlanContingencia: true,
      estado: "Abierto",
      fechaEstado: "2026-12-29",
      fechaDetectado: "2026-12-28",
      detectadoPor: "Persona Prueba01",
      entidadDetecta: "Persona",
      fechaMaterializado: null,
      fechaRetirado: null,
      fechaCerrado: null,
      fechaMitigacionAceptar: null,
      justificacionAceptacion: null,
      fechaJustificacionAceptacion: null,
      fechaAprobacionAceptacion: null,
      fechaRechazoAceptacion: null,
      justificacionRetiro: null,
      fechaJustificacionRetiro: null,
      fechaAprobacionRetiro: null,
      fechaRechazoRetiro: null,
      esPrincipal: false,
      idRiesgoPrincipal: null,
      riesgoPendienteRetipificacion: true,
      fechaRiesgoParaRetipificar: "2026-12-29",
      fechaRiesgoRetipificado: null,
      esAlto: true,
      retirado: false,
      retiradoSinVisar: false,
      incompleto: false,
      motivoIncompleto: null,
    },
    planes: [],
    materializaciones: [],
    ncsVinculadas: [],
    anexos: [],
    historico: [{ edicion: 3, fecha: "2026-12-29", estado: "Abierto", valoracion: "Alto" }],
  };
}

function crearArbolBase(): ArbolRespuesta {
  return {
    proyecto: {
      idProyecto: 1,
      idExpediente: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
      nombreParaNodo: "EXP-PRUEBA-01 — Proyecto Prueba Uno",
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
        fechaEdicion: "2026-12-15",
        fechaPublicacion: null,
        publicada: false,
      },
    ],
    edicion: {
      id: "ED|2",
      idEdicion: 2,
      edicion: 3,
      publicada: false,
      fechaEdicion: "2026-12-15",
      fechaPublicacion: null,
      fechaMaxProximaPublicacion: "2027-01-05",
      elaborado: "Persona Prueba01",
      revisado: "Persona Prueba03",
      aprobado: "Persona Prueba03",
      entregadoACliente: false,
      comentarios: "Edición 3 activa",
      nombreArchivoInforme: null,
      incompleto: false,
      motivosIncompleto: [],
      anexos: 0,
      suministradores: 1,
      fechaUltimoCambio: "2026-12-29 10:00",
      usuarioUltimoCambio: "prueba01",
    },
    riesgos: [
      {
        id: "R|101",
        idRiesgo: 101,
        codigo: "R001",
        codigoUnico: "001R001",
        descripcion: "Retraso en permisos municipales de zanja",
        causaRaiz: "Tramitación concurrente",
        estado: "Abierto",
        fechaEstado: "2026-12-15",
        priorizacion: 1,
        impactoGlobal: "Alto",
        vulnerabilidad: "Medio",
        valoracion: "Alto",
        plazo: "Alto",
        calidad: "Medio",
        coste: "Bajo",
        mitigacion: "Mitigar",
        contingencia: "Pendiente",
        requierePlanContingencia: true,
        fechaDetectado: "2026-11-10",
        detectadoPor: "Persona Prueba01",
        entidadDetecta: "Persona",
        origen: "Ejecución",
        codigoBiblioteca: "BIB-001",
        esAlto: true,
        esPrincipal: false,
        idRiesgoPrincipal: null,
        retirado: false,
        retiradoSinVisar: false,
        incompleto: false,
        motivoIncompleto: null,
        anexos: 0,
        historico: [{ edicion: 3, fecha: "2026-12-15", estado: "Abierto", valoracion: "Alto" }],
        planes: [],
      },
      {
        id: "R|102",
        idRiesgo: 102,
        codigo: "R002",
        codigoUnico: "001R002",
        descripcion: "Riesgo temporal creado en edición 3",
        causaRaiz: "Pendiente de validación",
        estado: "Abierto",
        fechaEstado: "2026-12-28",
        priorizacion: null,
        impactoGlobal: "Medio",
        vulnerabilidad: "Medio",
        valoracion: "Medio",
        plazo: "Medio",
        calidad: "Bajo",
        coste: "Bajo",
        mitigacion: "Mitigar",
        contingencia: "No requerida",
        requierePlanContingencia: false,
        fechaDetectado: "2026-12-28",
        detectadoPor: "Persona Prueba01",
        entidadDetecta: "Persona",
        origen: "Ejecución",
        codigoBiblioteca: "BIB-002",
        esAlto: false,
        esPrincipal: false,
        idRiesgoPrincipal: null,
        retirado: false,
        retiradoSinVisar: false,
        incompleto: false,
        motivoIncompleto: null,
        anexos: 0,
        historico: [{ edicion: 3, fecha: "2026-12-28", estado: "Abierto", valoracion: "Medio" }],
        planes: [],
      },
    ],
    publicabilidad: {
      publicable: true,
      totalIncompletos: 0,
      edicionIncompleta: false,
      riesgosIncompletos: 0,
      planesIncompletos: 0,
    },
    totalAnexosProyecto: 0,
  };
}

test(titulo("F301"), async ({ page: p, abrir }) => {
  const opciones = crearOpcionesBase();
  const fichaCreada = crearFichaBase();
  let payloadRecibido: Record<string, unknown> | null = null;
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp === "/api/gestiones/1/riesgos/opciones" && metodo === "GET") {
      return { estado: 200, cuerpo: opciones };
    }
    if (rutaApp === "/api/gestiones/1/riesgos" && metodo === "POST") {
      payloadRecibido = JSON.parse(cuerpo ?? "{}") as Record<string, unknown>;
      return {
        estado: 201,
        cuerpo: {
          idRiesgo: 103,
          idEdicion: 2,
          codigoRiesgo: "R003",
          codigoUnico: "001R003",
          impactoGlobal: "Alto",
          valoracion: "Alto",
          requierePlanContingencia: true,
          riesgoPendienteRetipificacion: true,
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/103" && metodo === "GET") {
      return { estado: 200, cuerpo: fichaCreada };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/riesgos/nuevo`);
  await expect(p.getByRole("heading", { name: "Nuevo riesgo", level: 1 })).toBeVisible();

  // Select R-PR-30 -> unlocks description & shows retipification notice.
  await p.getByLabel("Riesgo de biblioteca *").selectOption("R-PR-30");
  await expect(p.getByText(/pendiente de retipificación por Calidad/)).toBeVisible();
  await expect(p.getByLabel("Descripción del riesgo *")).toBeEnabled();

  await p
    .getByLabel("Descripción del riesgo *")
    .fill("Riesgo nuevo pendiente de retipificación por Calidad");
  await p.getByLabel(/Causa raíz/).fill("Integración con plataforma externa sin tipificar.");

  // Switch to Valuation tab and set Plazo=Coste=Calidad=Medio -> live bump to Impacto global = Alto!
  await p.getByRole("tab", { name: "2. Valoración" }).click();
  await p.getByLabel("Impacto en plazo *").selectOption("Medio");
  await p.getByLabel("Impacto en coste *").selectOption("Medio");
  await p.getByLabel("Impacto en calidad *").selectOption("Medio");
  await p.getByLabel("Vulnerabilidad *").selectOption("Medio");

  await expect(p.getByTestId("preview-impacto-global")).toHaveText("Alto");
  await expect(p.getByTestId("preview-valoracion")).toHaveText("Alto");
  await expect(p.getByTestId("preview-contingencia")).toContainText("Requerido (Sí)");
  await captura(p, "F301", "-alta-valoracion-viva");

  // Submit and verify redirect to created risk sheet.
  await p.getByRole("button", { name: "Crear riesgo" }).click();
  await expect(p).toHaveURL(`${puerta.url}/riesgos/gestiones/1/riesgos/103`);
  await expect(p.getByText("Riesgo R003 creado correctamente.")).toBeVisible();
  expect(payloadRecibido).toMatchObject({
    codRiesgoBiblioteca: "R-PR-30",
    plazo: "Medio",
    coste: "Medio",
    calidad: "Medio",
    vulnerabilidad: "Medio",
  });
});

test(titulo("F302"), async ({ page: p, abrir }) => {
  const opciones = crearOpcionesBase();
  const ficha = crearFichaBase();
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp === "/api/gestiones/1/riesgos/opciones" && metodo === "GET") {
      return { estado: 200, cuerpo: opciones };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/103" && metodo === "GET") {
      return { estado: 200, cuerpo: ficha };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/103" && metodo === "PUT") {
      const datos = JSON.parse(cuerpo ?? "{}") as Record<string, unknown>;
      ficha.riesgo.codigoBiblioteca = String(datos.codRiesgoBiblioteca ?? "");
      ficha.riesgo.descripcion = String(datos.descripcion ?? "");
      ficha.riesgo.riesgoPendienteRetipificacion = false;
      ficha.riesgo.plazo = String(datos.plazo ?? "Bajo");
      ficha.riesgo.coste = String(datos.coste ?? "Bajo");
      ficha.riesgo.calidad = String(datos.calidad ?? "Bajo");
      ficha.riesgo.impactoGlobal = "Medio";
      ficha.riesgo.vulnerabilidad = String(datos.vulnerabilidad ?? "Bajo");
      ficha.riesgo.valoracion = "Medio";
      ficha.riesgo.requierePlanContingencia = false;
      return {
        estado: 200,
        cuerpo: {
          idRiesgo: 103,
          idEdicion: 2,
          codigoRiesgo: "R003",
          codigoUnico: "001R003",
          impactoGlobal: "Medio",
          valoracion: "Medio",
          requierePlanContingencia: false,
          riesgoPendienteRetipificacion: false,
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/riesgos/103`);
  await expect(p.getByText("Pendiente de retipificación", { exact: true })).toBeVisible();

  await p.getByRole("button", { name: "Editar riesgo" }).click();
  await p.getByLabel("Riesgo de biblioteca *").selectOption("BIB-001");
  // Normal library code locks description to the library item's description.
  await expect(p.getByLabel("Descripción del riesgo *")).toBeDisabled();
  await expect(p.getByLabel("Descripción del riesgo *")).toHaveValue(
    "Retraso en la entrega de componentes de terceros",
  );
  await captura(p, "F302", "-edicion-ficha");

  await p.getByRole("tab", { name: "2. Valoración" }).click();
  await p.getByLabel("Impacto en plazo *").selectOption("Bajo");
  await p.getByLabel("Impacto en coste *").selectOption("Bajo");
  await p.getByLabel("Impacto en calidad *").selectOption("Bajo");
  await p.getByLabel("Vulnerabilidad *").selectOption("Bajo");
  await expect(p.getByTestId("preview-impacto-global")).toHaveText("Medio");

  await p.getByRole("button", { name: "Guardar cambios del riesgo" }).click();
  await expect(p.getByText("Riesgo R003 actualizado correctamente.")).toBeVisible();
  await expect(
    p.getByRole("heading", { name: /Retraso en la entrega de componentes de terceros/, level: 1 }),
  ).toBeVisible();
});

test(titulo("F303"), async ({ page: p, abrir }) => {
  const arbol = crearArbolBase();
  const opciones = crearOpcionesBase();
  let consultasTareasResumen = 0;
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo) => {
    if (rutaApp === "/api/tareas/resumen" && metodo === "GET") {
      consultasTareasResumen += 1;
      return {
        estado: 200,
        cuerpo: { total: Math.max(0, 2 - consultasTareasResumen + 1), urgentes: 0 },
      };
    }
    if (rutaApp.startsWith("/api/gestiones/1/arbol") && metodo === "GET") {
      return { estado: 200, cuerpo: arbol };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/opciones" && metodo === "GET") {
      return { estado: 200, cuerpo: opciones };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/102" && metodo === "DELETE") {
      arbol.riesgos = arbol.riesgos.filter((r) => r.idRiesgo !== 102);
      opciones.riesgosEliminablesIds = [];
      return {
        estado: 200,
        cuerpo: {
          eliminado: true,
          idRiesgo: 102,
          idEdicion: 2,
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  const vistaArbol = p.getByRole("tree", { name: "Jerarquía de riesgos de la edición" });
  await expect(vistaArbol).toBeVisible();
  await expect(p.getByRole("link", { name: "Nuevo riesgo" })).toBeVisible();

  // Select R002 (deletable in active edition) and delete with confirmation.
  await vistaArbol.locator('.tree-row[data-id="R|102"]').click();
  await p.getByRole("button", { name: "Eliminar riesgo" }).click();
  await expect(
    p.getByRole("alertdialog", { name: "Confirmar eliminación de riesgo" }),
  ).toBeVisible();
  await captura(p, "F303", "-confirmar-eliminar");

  const antesTareas = consultasTareasResumen;
  await p.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(p.getByText("Riesgo R002 eliminado correctamente.")).toBeVisible();
  await expect(vistaArbol.locator('.tree-row[data-id="R|102"]')).toHaveCount(0);
  // GR-057 coordinated refresh invalidated tasks summary as well.
  await expect.poll(() => consultasTareasResumen).toBeGreaterThan(antesTareas);
  await captura(p, "F303", "-arbol-refrescado");
});
