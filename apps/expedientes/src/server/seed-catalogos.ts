/** Catálogos sintéticos de la semilla. Organismos y programas son plausibles; todo lo demás es ficticio. */

/**
 * El catálogo `tbestados` tal cual está en el legacy (ensayo): textos distintos de los títulos que
 * guarda `tbexpedientes.estado` (`ESTADO_TITULO_A_IDESTADO` los relaciona solo para `idestado`). No es la
 * fuente del estado; la incoherencia está en docs/defectos-legacy.md.
 */
export const ESTADOS = [
  ["Prefoerta", "Oportunidad en estudio, aún sin oferta presentada"],
  ["Oferta", "Oferta presentada a la espera de resolución"],
  ["Desestimada", "Oportunidad descartada por la empresa"],
  ["Perdida", "Oferta no adjudicada"],
  ["En Ejecución", "Contrato formalizado y en ejecución"],
  ["En Garantía", "Ejecución terminada, dentro del plazo de garantía"],
  ["Cerrado", "Contrato y garantía finalizados"],
  ["N/A", "El estado no aplica al expediente"],
  ["Adjudicada", "Adjudicada, pendiente de formalizar el contrato"],
] as const;

/** `idestado` de `tbestados` que corresponde a cada título del estado (sin entrada: «Desconocido»). */
export const ESTADO_TITULO_A_IDESTADO: Readonly<Record<string, number>> = {
  PreOferta: 1,
  Oferta: 2,
  Desestimado: 3,
  Perdido: 4,
  Ejecución: 5,
  Garantía: 6,
  Cerrado: 7,
  NoAPlica: 8,
  Adjudicada: 9,
};

export const ORGANOS = [
  "Dirección General de Armamento y Material",
  "Mando de Apoyo Logístico del Ejército de Tierra",
  "Jefatura de Apoyo Logístico de la Armada",
  "Mando de Apoyo Logístico del Ejército del Aire y del Espacio",
  "Dirección General de Infraestructura",
  "Instituto Nacional de Técnica Aeroespacial",
  "Arsenal Militar de Cartagena",
  "Jefatura de Asuntos Económicos del Ejército de Tierra",
  "Mando Conjunto del Ciberespacio",
  "Dirección de Sistemas de Armas del Ejército del Aire",
  "Parque y Centro de Mantenimiento de Vehículos de Ruedas nº 1",
  "Unidad de Contratación del Cuartel General de la Armada",
] as const;

export const OFICINAS = [
  "Oficina de Programa Fragatas F-110",
  "Oficina de Programa Vehículo 8x8 Dragón",
  "Oficina de Programa Helicóptero NH90",
  "Oficina de Programa Eurofighter Halcón",
  "Oficina de Programa Sistema Aéreo no Tripulado",
  "Oficina de Programa Radar de Vigilancia Terrestre",
  "Oficina de Programa Comunicaciones Tácticas",
  "Oficina de Programa Ciberdefensa",
  "Oficina de Programa Munición de Artillería",
  "Oficina de Programa Simuladores",
] as const;

export const EJERCITOS = [
  "Ejército de Tierra",
  "Armada",
  "Ejército del Aire y del Espacio",
  "Órgano Central",
  "Estado Mayor Conjunto",
] as const;

export const GRADOS = [
  "Sin clasificar",
  "Difusión limitada",
  "Confidencial",
  "Reservado",
  "Secreto",
] as const;

export const PECAL = [
  "PECAL 2110",
  "PECAL 2120",
  "PECAL 2130",
  "PECAL 2210",
  "PECAL 2310",
  "PECAL 2610",
] as const;

export const CPVS = [
  ["35000000-4", "Equipos de seguridad, extinción de incendios, policía y defensa"],
  ["35300000-8", "Armas, munición y accesorios"],
  ["35400000-9", "Vehículos y equipos militares diversos"],
  ["35700000-2", "Sistemas electrónicos militares"],
  ["34000000-7", "Equipos de transporte y productos auxiliares"],
  ["34700000-6", "Aeronaves y naves espaciales"],
  ["32000000-3", "Equipos de radio, televisión, comunicaciones y telecomunicaciones"],
  ["32500000-8", "Material de telecomunicaciones"],
  ["48000000-8", "Paquetes de software y sistemas de información"],
  ["72000000-5", "Servicios de TI: consultoría, desarrollo, internet y apoyo"],
  ["50000000-5", "Servicios de reparación y mantenimiento"],
  ["80500000-9", "Servicios de formación"],
] as const;

export const LUGARES = [
  "Madrid",
  "Getafe (Madrid)",
  "Torrejón de Ardoz (Madrid)",
  "Cartagena (Murcia)",
  "Ferrol (A Coruña)",
  "San Fernando (Cádiz)",
  "Rota (Cádiz)",
  "Sevilla",
  "Zaragoza",
  "Valencia",
  "Albacete",
  "Palma de Mallorca",
] as const;

export const NOMBRES = [
  "Alba",
  "Bruno",
  "Carla",
  "Darío",
  "Elena",
  "Félix",
  "Gala",
  "Hugo",
  "Irene",
  "Jaime",
  "Karina",
  "Leandro",
  "Mireia",
  "Nuño",
  "Olalla",
  "Pelayo",
] as const;

export const APELLIDOS = [
  "Almazán",
  "Beltrán",
  "Cervera",
  "Dorado",
  "Espinosa",
  "Fontán",
  "Galdós",
  "Hidalgo",
  "Iglesias",
  "Jáuregui",
  "Lasheras",
  "Montalbán",
  "Navarrete",
  "Ordóñez",
  "Palacios",
  "Quintana",
] as const;

/** Suministradores ficticios; el primero (nemotécnico TSOL) es el contratista de la tarea de CodS4H. */
export const SUMINISTRADORES = [
  ["Tecnología y Soluciones Ibérica, S.A.", "TSOL", "Madrid"],
  ["Industrias Aeroespaciales del Guadarrama, S.A.", "IAG", "Getafe"],
  ["Astilleros del Cantábrico Norte, S.A.", "ACN", "Ferrol"],
  ["Sistemas Electrónicos Meseta, S.L.", "SEM", "Valladolid"],
  ["Defensa y Mantenimiento Levante, S.A.", "DML", "Valencia"],
  ["Ingeniería Naval Atlántica, S.A.U.", "INA", "San Fernando"],
  ["Comunicaciones Tácticas del Duero, S.L.", "CTD", "Zamora"],
  ["Vehículos Blindados de Castilla, S.A.", "VBC", "Valladolid"],
  ["Óptica y Sensores del Ebro, S.L.", "OSE", "Zaragoza"],
  ["Simulación y Entrenamiento Mediterráneo, S.A.", "SIMED", "Cartagena"],
  ["Ciberseguridad Táctica Peninsular, S.L.", "CTP", "Madrid"],
  ["Munición y Pirotecnia del Sur, S.A.", "MPS", "Sevilla"],
  ["Radares y Control Aéreo Albacete, S.A.", "RCA", "Albacete"],
  ["Logística de Apoyo Balear, S.L.", "LAB", "Palma de Mallorca"],
  ["Grupo Electrógeno Ibérico, S.A.", "GEI", "Toledo"],
  ["UTE Defensa Integrada Norte", "UDIN", "Bilbao"],
] as const;

export const SISTEMAS = [
  ["sistemas de comunicaciones tácticas VHF/UHF", "COMTAC"],
  ["radares de vigilancia aérea de corto alcance", "RADVAC"],
  ["vehículos de combate sobre ruedas 8x8", "VCR8X8"],
  ["simuladores de entrenamiento de tripulaciones", "SIMTRIP"],
  ["equipos de guerra electrónica", "GUEREL"],
  ["sistemas de mando y control embarcados", "SMCE"],
  ["munición de artillería de 155 mm", "MUN155"],
  ["sensores optrónicos de visión nocturna", "OPTRON"],
  ["redes seguras de datos clasificados", "REDSEC"],
  ["plataformas de ciberdefensa y monitorización", "CIBERMON"],
  ["helicópteros de transporte medio", "HELTRM"],
  ["sistemas de gestión de combate naval", "SGCN"],
  ["grupos electrógenos de despliegue", "GEDESP"],
  ["equipos de protección NBQ", "PROTNBQ"],
] as const;

export const OBJETOS = [
  "Suministro de",
  "Mantenimiento integral de",
  "Modernización de",
  "Adquisición de",
  "Soporte logístico de",
  "Desarrollo e integración de",
  "Asistencia técnica para",
] as const;

export const DESTINOS = [
  "para el Ejército de Tierra",
  "para la Armada",
  "para el Ejército del Aire y del Espacio",
  "para unidades de la Fuerza Conjunta",
  "del Cuartel General",
  "para las bases de la Península",
  "para Baleares y Canarias",
] as const;

export const HITOS = [
  "Revisión crítica de diseño",
  "Entrega de la primera unidad",
  "Pruebas de aceptación en fábrica",
  "Entrega de documentación técnica",
  "Recepción provisional",
  "Puesta en servicio",
  "Formación de usuarios",
  "Recepción definitiva",
] as const;

export const PERIODOS_FACTURACION = ["Mensual", "Trimestral", "Anual", "Por hitos"] as const;
