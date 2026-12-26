import { Icon, type NombreIcono } from "./Icon";

/** Se puede enfocar, para leer con el teclado que aún no está. */
export const Proximamente = ({ texto, icono }: { texto: string; icono?: NombreIcono }) => (
  <button type="button" className="btn" aria-disabled="true">
    {icono && <Icon nombre={icono} />}
    <span>
      {texto} <small>Próximamente</small>
    </span>
  </button>
);
