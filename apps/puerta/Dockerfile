# Se construye con apps/puerta como contexto: docker build apps/puerta
# nginxinc/nginx-unprivileged:1.30.6-alpine (nginx oficial, sin root). La huella es la del índice multiplataforma.
FROM nginxinc/nginx-unprivileged@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03

COPY nginx/nginx.conf nginx/cabeceras.conf nginx/hacia-aplicacion.conf nginx/letra.conf nginx/seguridad.conf nginx/seguridad-cabeceras.conf /etc/nginx/puerta/
COPY nginx/puerta.conf.template nginx/aplicaciones.conf.template /etc/nginx/puerta/
COPY --chmod=755 arrancar.sh /arrancar.sh

# El DNS interno de Docker.
ENV PUERTA_RESOLVER=127.0.0.11

EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=6 --start-period=5s \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/-/salud"]
ENTRYPOINT ["/arrancar.sh"]
