import { Icon } from "./Icon";

export function SinAcceso({ titulo = "Solo para personas administradoras" }: { titulo?: string }) {
  return (
    <p className="degbox" role="alert">
      <Icon nombre="lock" />
      <span>
        <b>{titulo}</b> Esta página no está disponible con tu perfil.
      </span>
    </p>
  );
}
