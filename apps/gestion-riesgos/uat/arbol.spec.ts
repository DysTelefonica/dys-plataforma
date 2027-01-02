import { expect } from "@playwright/test";
import type { ArbolRespuesta } from "../src/shared/arbol.js";
import type { ListaGestiones } from "../src/shared/gestiones.js";
import { captura, test, titulo } from "./ayudas.js";

const GESTIONES_UAT: ListaGestiones = {
  total: 2,
  gestiones: [
    {
      idProyecto: 1,
      idExpediente: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Renovación troncal fibra Norte",
      juridica: "Jurídica Prueba A",
      cliente: "Organismo Prueba",
      codigoDocumento: "GR-EXP-PRUEBA-01",
      responsableCalidad: "Persona Prueba03",
      elaborado: "Persona Prueba01",
      cerrado: false,
      fechaCierre: null,
      fechaPrevistaCierre: "2027-09-30",
      fechaMaxProximaPublicacion: "2027-03-01",
      edicionActual: 3,
      idEdicionActual: 2,
      edicionActivaPublicada: false,
      ultimaPublicada: { edicion: 2, fecha: "2026-11-15" },
      totalEdiciones: 2,
      riesgosActivos: 3,
      fechaUltimoCambio: "2026-12-28 16:40",
      usuarioUltimoCambio: "Persona Prueba01",
    },
    {
      idProyecto: 2,
      idExpediente: 2,
      proyecto: "EXP-PRUEBA-02",
      nombreProyecto: "Despliegue red secundaria Sur",
      juridica: "Jurídica Prueba B",
      cliente: "Organismo Prueba B",
      codigoDocumento: "GR-EXP-PRUEBA-02",
      responsableCalidad: "Persona Prueba03",
      elaborado: "Persona Prueba02",
      cerrado: true,
      fechaCierre: "2026-10-15",
      fechaPrevistaCierre: "2026-10-31",
      fechaMaxProximaPublicacion: null,
      edicionActual: 2,
      idEdicionActual: 5,
      edicionActivaPublicada: true,
      ultimaPublicada: { edicion: 2, fecha: "2026-10-10" },
      totalEdiciones: 2,
      riesgosActivos: 0,
      fechaUltimoCambio: "2026-10-15 11:20",
      usuarioUltimoCambio: "Persona Prueba03",
    },
  ],
};

const ARBOL_ACTIVA: ArbolRespuesta = {
  proyecto: {
    idProyecto: 1,
    idExpediente: 1,
    proyecto: "EXP-PRUEBA-01",
    nombreProyecto: "Renovación troncal fibra Norte",
    nombreParaNodo: "EXP-PRUEBA-01 — Renovación troncal fibra Norte",
    codigoDocumento: "GR-EXP-PRUEBA-01-E03",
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
    fechaEdicion: "2026-12-01",
    fechaPublicacion: null,
    fechaMaxProximaPublicacion: "2027-03-01",
    elaborado: "Persona Prueba02",
    revisado: "Persona Prueba01",
    aprobado: "Persona Prueba03",
    entregadoACliente: false,
    comentarios: "Edición 3 activa con seguimiento de mitigación y contingencia.",
    nombreArchivoInforme: null,
    incompleto: false,
    motivosIncompleto: [],
    anexos: 3,
    suministradores: 1,
    fechaUltimoCambio: "2026-12-28 16:40",
    usuarioUltimoCambio: "Persona Prueba01",
  },
  riesgos: [
    {
      id: "R|101",
      idRiesgo: 101,
      codigo: "R-001",
      codigoUnico: "EXP-PRUEBA-01-R001",
      descripcion: "Retraso en permisos municipales de zanja en tramo norte",
      causaRaiz: "Tramitación concurrente con tres ayuntamientos",
      estado: "Detectado",
      fechaEstado: "2026-12-02",
      priorizacion: 1,
      impactoGlobal: "Alto",
      vulnerabilidad: "Medio",
      valoracion: "Alto",
      plazo: "Alto",
      calidad: "Medio",
      coste: "Bajo",
      mitigacion: "Reducir",
      contingencia: "Definida",
      requierePlanContingencia: true,
      fechaDetectado: "2026-10-14",
      detectadoPor: "Persona Prueba02",
      entidadDetecta: "Jurídica Prueba A",
      origen: "Biblioteca",
      codigoBiblioteca: "BIB-001",
      esAlto: true,
      esPrincipal: true,
      retirado: false,
      retiradoSinVisar: false,
      incompleto: false,
      motivoIncompleto: null,
      anexos: 2,
      historico: [
        { edicion: 1, fecha: "2026-10-15", estado: "Identificado", valoracion: "Medio" },
        { edicion: 2, fecha: "2026-11-15", estado: "Detectado", valoracion: "Alto" },
        { edicion: 3, fecha: "2026-12-02", estado: "Detectado", valoracion: "Alto" },
      ],
      planes: [
        {
          id: "PM|1",
          idPlan: 1,
          tipo: "PM",
          codigo: "PM01",
          disparador: "Solicitud anticipada de licencias y reuniones previas",
          estado: "Activo",
          fechaActivacion: "2026-10-18",
          fechaDesactivacion: null,
          incompleto: false,
          motivoIncompleto: null,
          anexos: 1,
          acciones: [
            {
              id: "PMA|1",
              idAccion: 1,
              tipoPlan: "PM",
              codigo: "A01",
              descripcion: "Presentar dossier técnico unificado en registro municipal",
              responsable: "Persona Prueba02",
              fechaInicio: "2026-10-20",
              fechaFinPrevista: "2026-11-15",
              fechaFinReal: "2026-11-12",
              esUltimaAccion: false,
              estado: "Finalizada",
              vencida: false,
              incompleto: false,
              anexos: 1,
            },
            {
              id: "PMA|2",
              idAccion: 2,
              tipoPlan: "PM",
              codigo: "A02",
              descripcion: "Reunión de seguimiento con técnicos de urbanismo",
              responsable: "Persona Prueba02",
              fechaInicio: "2026-11-18",
              fechaFinPrevista: "2026-12-20",
              fechaFinReal: null,
              esUltimaAccion: true,
              estado: "Activa",
              vencida: true,
              incompleto: false,
              anexos: 0,
            },
          ],
        },
        {
          id: "PC|1",
          idPlan: 1,
          tipo: "PC",
          codigo: "PC01",
          disparador: "Desvío provisional por canalización alternativa existente",
          estado: "En espera",
          fechaActivacion: null,
          fechaDesactivacion: null,
          incompleto: false,
          motivoIncompleto: null,
          anexos: 0,
          acciones: [
            {
              id: "PCA|1",
              idAccion: 1,
              tipoPlan: "PC",
              codigo: "A01",
              descripcion: "Validar ocupación de conductos alternativos con contrata",
              responsable: "Persona Prueba03",
              fechaInicio: "2026-12-01",
              fechaFinPrevista: "2027-01-20",
              fechaFinReal: null,
              esUltimaAccion: true,
              estado: "Planificada",
              vencida: false,
              incompleto: false,
              anexos: 0,
            },
          ],
        },
      ],
    },
    {
      id: "R|102",
      idRiesgo: 102,
      codigo: "R-002",
      codigoUnico: "EXP-PRUEBA-01-R002",
      descripcion: "Desabastecimiento puntual de empalmes ópticos sellados",
      causaRaiz: "Concentración en un único fabricante homologado",
      estado: "Detectado",
      fechaEstado: "2026-12-05",
      priorizacion: 2,
      impactoGlobal: "Medio",
      vulnerabilidad: "Medio",
      valoracion: "Medio",
      plazo: "Medio",
      calidad: "Bajo",
      coste: "Medio",
      mitigacion: "Reducir",
      contingencia: "No requerida",
      requierePlanContingencia: false,
      fechaDetectado: "2026-11-03",
      detectadoPor: "Persona Prueba01",
      entidadDetecta: "Calidad",
      origen: "Proyecto",
      codigoBiblioteca: null,
      esAlto: false,
      esPrincipal: true,
      retirado: false,
      retiradoSinVisar: false,
      incompleto: false,
      motivoIncompleto: null,
      anexos: 1,
      historico: [
        { edicion: 2, fecha: "2026-11-15", estado: "Identificado", valoracion: "Medio" },
        { edicion: 3, fecha: "2026-12-05", estado: "Detectado", valoracion: "Medio" },
      ],
      planes: [
        {
          id: "PM|2",
          idPlan: 2,
          tipo: "PM",
          codigo: "PM01",
          disparador: "Reserva de stock de seguridad con proveedor secundario",
          estado: "Activo",
          fechaActivacion: "2026-12-05",
          fechaDesactivacion: null,
          incompleto: true,
          motivoIncompleto:
            "Plan de mitigación en edición activa sin ninguna acción asociada (requisito de publicabilidad).",
          anexos: 0,
          acciones: [],
        },
      ],
    },
    {
      id: "R|103",
      idRiesgo: 103,
      codigo: "R-003",
      codigoUnico: "EXP-PRUEBA-01-R003",
      descripcion: "Interferencia eléctrica en cámara de registro compartida",
      causaRaiz: "Pendiente de completar evaluación técnica",
      estado: "Borrador",
      fechaEstado: "2026-12-22",
      priorizacion: null,
      impactoGlobal: null,
      vulnerabilidad: null,
      valoracion: null,
      plazo: null,
      calidad: null,
      coste: null,
      mitigacion: null,
      contingencia: null,
      requierePlanContingencia: false,
      fechaDetectado: "2026-12-22",
      detectadoPor: "Persona Prueba02",
      entidadDetecta: "Jurídica Prueba A",
      origen: "Proyecto",
      codigoBiblioteca: null,
      esAlto: false,
      esPrincipal: false,
      retirado: false,
      retiradoSinVisar: false,
      incompleto: true,
      motivoIncompleto: "Faltan datos generales en la ficha del riesgo. No tiene priorización.",
      anexos: 0,
      historico: [{ edicion: 3, fecha: "2026-12-22", estado: "Borrador", valoracion: null }],
      planes: [],
    },
    {
      id: "R|104",
      idRiesgo: 104,
      codigo: "R-004",
      codigoUnico: "EXP-PRUEBA-01-R004",
      descripcion: "Incompatibilidad de herrajes en poste de tramo desmontado",
      causaRaiz: "Tramo eliminado del alcance final del contrato",
      estado: "Retirado sin visar",
      fechaEstado: "2026-12-18",
      priorizacion: null,
      impactoGlobal: "Bajo",
      vulnerabilidad: "Bajo",
      valoracion: "Bajo",
      plazo: "Bajo",
      calidad: "Bajo",
      coste: "Bajo",
      mitigacion: "Aceptar",
      contingencia: "No requerida",
      requierePlanContingencia: false,
      fechaDetectado: "2026-10-15",
      detectadoPor: "Persona Prueba02",
      entidadDetecta: "Jurídica Prueba A",
      origen: "Biblioteca",
      codigoBiblioteca: "BIB-003",
      esAlto: false,
      esPrincipal: false,
      retirado: true,
      retiradoSinVisar: true,
      incompleto: false,
      motivoIncompleto: null,
      anexos: 1,
      historico: [
        { edicion: 1, fecha: "2026-10-15", estado: "Identificado", valoracion: "Bajo" },
        { edicion: 3, fecha: "2026-12-18", estado: "Retirado sin visar", valoracion: "Bajo" },
      ],
      planes: [],
    },
  ],
  publicabilidad: {
    publicable: false,
    totalIncompletos: 2,
    edicionIncompleta: false,
    riesgosIncompletos: 1,
    planesIncompletos: 1,
  },
  totalAnexosProyecto: 4,
};

const ARBOL_PUBLICADA: ArbolRespuesta = {
  ...ARBOL_ACTIVA,
  edicion: {
    ...ARBOL_ACTIVA.edicion,
    id: "ED|1",
    idEdicion: 1,
    edicion: 2,
    publicada: true,
    fechaEdicion: "2026-10-15",
    fechaPublicacion: "2026-11-15",
    incompleto: false,
    motivosIncompleto: [],
    comentarios: "Edición 2 publicada y entregada al cliente.",
  },
  riesgos: ARBOL_ACTIVA.riesgos.slice(0, 2).map((r) => ({
    ...r,
    incompleto: false,
    motivoIncompleto: null,
    planes: r.planes.map((p) => ({ ...p, incompleto: false, motivoIncompleto: null })),
  })),
  publicabilidad: {
    publicable: true,
    totalIncompletos: 0,
    edicionIncompleta: false,
    riesgosIncompletos: 0,
    planesIncompletos: 0,
  },
};

test(`${titulo("AR01")} [GR-026/abrir-los-riesgos] [GR-010/recordar-el-ultimo]`, async ({
  page: p,
  abrir,
}) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  const recordados: (string | undefined)[] = [];
  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp === "/api/ultimo-proyecto" && metodo === "PUT") {
      recordados.push(cuerpo);
      return { estado: 204, cuerpo: "" };
    }
    if (rutaApp.startsWith("/api/gestiones/1/arbol")) {
      return { estado: 200, cuerpo: ARBOL_ACTIVA };
    }
    if (rutaApp.startsWith("/api/gestiones")) {
      return { estado: 200, cuerpo: GESTIONES_UAT };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones`);
  await expect(p.getByRole("heading", { name: "Gestiones de riesgo", level: 1 })).toBeVisible();
  await expect(p.getByRole("link", { name: "EXP-PRUEBA-01" })).toBeVisible();
  await expect(p.getByRole("link", { name: "Exportar Excel" })).toBeVisible();
  await captura(p, "AR01", "-gestiones");

  await p.getByRole("link", { name: "EXP-PRUEBA-01" }).click();
  await expect(p).toHaveURL(`${puerta.url}/riesgos/gestiones/1/arbol`);
  await expect(p.getByRole("tree", { name: "Jerarquía de riesgos de la edición" })).toBeVisible();
  await expect(p.getByRole("heading", { name: /R-001/, level: 2 })).toBeVisible();
  // Opening the tree records it as the last project of the user.
  await expect.poll(() => recordados).toEqual(['{"idProyecto":1}']);
});

test(`${titulo("AR02")} [GR-048/arbol-de-cuatro-niveles] [GR-065/resumen-e-historico] [GR-090/ver-el-plan] [GR-091/ver-la-accion]`, async ({
  page: p,
  abrir,
}) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/gestiones/1/arbol")) {
      return { estado: 200, cuerpo: ARBOL_ACTIVA };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  const arbol = p.getByRole("tree", { name: "Jerarquía de riesgos de la edición" });
  await expect(arbol).toBeVisible();

  // Level 2 (Risk) selected by default -> verify history table and capture.
  await expect(p.getByRole("heading", { name: /R-001/, level: 2 })).toBeVisible();
  await expect(
    p.getByRole("heading", { name: "Histórico de estados hasta esta edición" }),
  ).toBeVisible();
  await captura(p, "AR02", "-nivel-riesgo");

  // Level 1 (Edition) via ArrowUp keyboard navigation.
  const filaR001 = arbol.locator('.tree-row[data-id="R|101"]');
  await filaR001.focus();
  await p.keyboard.press("ArrowUp");
  await expect(p.getByRole("heading", { name: "Edición 3 · Activa", level: 2 })).toBeVisible();
  await captura(p, "AR02", "-nivel-edicion");

  // Level 3 (PM Plan) via click.
  await arbol.locator('.tree-row[data-id="PM|1"]').click();
  await expect(
    p.getByRole("heading", { name: /PM01 · Plan de Mitigación/, level: 2 }),
  ).toBeVisible();
  await captura(p, "AR02", "-nivel-plan");

  // Level 4 (Overdue Action) -> informational warning in detail, NEVER red in tree.
  await arbol.locator('.tree-row[data-id="PMA|2"]').click();
  await expect(
    p.getByRole("heading", { name: /A02 · Acción de Mitigación/, level: 2 }),
  ).toBeVisible();
  await expect(p.getByText("Sin bloqueos de publicación")).toBeVisible();
  await expect(p.getByText(/Fecha prevista superada/)).toBeVisible();
  await captura(p, "AR02", "-nivel-accion");
});

test(`${titulo("AR03")} [GR-049/elegir-la-edicion] [GR-050/mostrar-retirados-y-descripciones]`, async ({
  page: p,
  abrir,
}) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/gestiones/1/arbol?edicion=2")) {
      return { estado: 200, cuerpo: ARBOL_PUBLICADA };
    }
    if (rutaApp.startsWith("/api/gestiones/1/arbol")) {
      return { estado: 200, cuerpo: ARBOL_ACTIVA };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  const arbol = p.getByRole("tree", { name: "Jerarquía de riesgos de la edición" });
  await expect(arbol).toBeVisible();

  // Retired risk hidden initially.
  await expect(arbol.locator('.tree-row[data-id="R|104"]')).toHaveCount(0);

  // Toggle "Mostrar retirados" -> R-004 appears and order changes to ID de riesgo.
  await p.getByRole("button", { name: "Mostrar retirados" }).click();
  await expect(arbol.locator('.tree-row[data-id="R|104"]')).toBeVisible();
  await expect(p.getByText(/Orden: ID de riesgo/)).toBeVisible();
  await arbol.locator('.tree-row[data-id="R|104"]').click();
  await expect(p.getByText("Riesgo retirado sin visar").first()).toBeVisible();
  await captura(p, "AR03", "-retirados");

  // Switch to published edition 2 -> no incomplete chip, no incomplete icons.
  await p.getByLabel("Seleccionar edición").selectOption("2");
  await expect(p.getByText("Publicada · Solo lectura")).toBeVisible();
  await expect(p.getByRole("button", { name: /Solo incompletos/ })).toHaveCount(0);
  await expect(arbol.locator(".tree-row.incomplete")).toHaveCount(0);
  await captura(p, "AR03", "-publicada");
});
