/*
 * Elegir como responsable a quien ya lo es no es un error en el Access: `AbrirEditorResponsable`
 * (Form_FormExpedienteEntidades.cls:1494-1505) busca la fila con `getResponsableByUsuario` y, si existe,
 * abre el editor en modo «edit» con sus valores (`InitializeEditor`, Form_FormExpedientesResponsables.cls:112-148);
 * no se escribe nada hasta guardar. La web hace lo mismo con las filas que ya trae la ficha.
 */
export type FilaResponsable = {
  id: number;
  usuarioId: number;
  esPreventa: boolean;
  jefeProyecto: boolean;
  avisos: boolean;
};

export function responsableExistente<T extends FilaResponsable>(
  responsables: T[],
  usuarioId: number,
): T | null {
  return responsables.find((r) => r.usuarioId === usuarioId) ?? null;
}
