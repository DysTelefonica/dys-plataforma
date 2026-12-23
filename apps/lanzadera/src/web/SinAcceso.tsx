import { Icon } from "./Icon";

export function SinAcceso() {
  return (
    <p className="degbox" role="alert">
      <Icon nombre="lock" />
      <span>
        <b>Solo para personas administradoras</b> Esta página no está disponible con tus permisos.
      </span>
    </p>
  );
}
