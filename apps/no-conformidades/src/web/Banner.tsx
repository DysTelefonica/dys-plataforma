import { Icon } from "./Icon";

/** Aviso permanente mientras se ve la aplicación como otra persona. De ese modo se sale en la Lanzadera. */
export function Banner({ sujeto, actor }: { sujeto: string; actor: string }) {
  return (
    <section className="vbar" aria-label="Ver como otra persona: solo lectura">
      <Icon nombre="eye" />
      <p>
        <b>Ver como:</b> está viendo No Conformidades como <b>{sujeto}</b> · <b>Solo lectura</b> ·
        Quien mira es <b>{actor}</b>
      </p>
      <a href="/">Salir desde la Lanzadera</a>
    </section>
  );
}
