/*
 * El programa que lleva el panel dentro. Es JavaScript sencillo (sin módulos ni librerías): lee los datos
 * incrustados y dibuja con DOM y SVG. Todo texto de una tarea entra con `textContent`, nunca como HTML.
 */
import { ETIQUETA_SIN_FICHA } from "../shared/tablero.js";

export const SCRIPT_PANEL = String.raw`
(function () {
  'use strict';
  var D = JSON.parse(document.getElementById('datos').textContent);
  var I = D.informe;
  var COL = { backlog: 'Propuestas', planificada: 'Planificadas', desarrollo: 'En desarrollo', prueba: 'Para prueba', rechazada: 'Rechazadas', aprobada: 'Aprobadas', descartada: 'Descartadas' };
  var TITULOS = { resumen: 'Resumen', hecho: 'Hecho', encurso: 'En curso', falta: 'Lo que falta', retrasadas: 'Retrasadas', evolucion: 'Evolución semanal', aplicaciones: 'Por aplicación', personas: 'Por persona' };
  var SVG = 'http://www.w3.org/2000/svg';
  var st = { apps: {}, desde: I.periodo.desde, hasta: I.periodo.hasta, estado: 'todos', orden: {}, pres: false, actual: 0 };
  I.aplicaciones.forEach(function (a) { st.apps[a.clave] = true; });

  function el(tag, attrs, hijos) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'texto') e.textContent = attrs[k];
      else if (k === 'clase') e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (hijos || []).forEach(function (h) { if (h) e.appendChild(h); });
    return e;
  }
  function sv(tag, attrs, texto) {
    var e = document.createElementNS(SVG, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, String(attrs[k])); });
    if (texto !== undefined) e.textContent = texto;
    return e;
  }
  function fecha(f) { return f ? f.split('-').reverse().join('/') : '—'; }
  function leyenda(items) {
    return el('div', { clase: 'leyenda' }, items.map(function (p) {
      var i = el('i'); i.style.background = p[0];
      return el('span', {}, [i, document.createTextNode(p[1])]);
    }));
  }

  var todas = [];
  var vistas = {};
  [I.hecho, I.enCurso, I.loQueFalta.planificadas, I.loQueFalta.propuestas].forEach(function (l) {
    l.forEach(function (t) { if (!vistas[t.id]) { vistas[t.id] = true; todas.push(t); } });
  });

  function filtroActivo() {
    var todasApps = I.aplicaciones.every(function (a) { return st.apps[a.clave]; });
    return !todasApps || st.desde !== I.periodo.desde || st.hasta !== I.periodo.hasta || st.estado !== 'todos';
  }
  function grupo(t) {
    if (t.columna === 'aprobada') return 'hecho';
    if (t.columna === 'planificada') return 'planificadas';
    if (t.columna === 'backlog') return 'propuestas';
    return 'encurso';
  }
  function pasaBase(t) {
    if (!st.apps[t.aplicacion]) return false;
    if (t.columna === 'aprobada' && (t.fechaAprobacion < st.desde || t.fechaAprobacion > st.hasta)) return false;
    return true;
  }
  function pasa(t) {
    if (!pasaBase(t)) return false;
    if (st.estado === 'todos') return true;
    if (st.estado === 'retrasadas') return t.retrasada;
    return grupo(t) === st.estado;
  }
  function lista(origen) { return origen.filter(pasa); }

  /* ---- tablas ---- */
  function tabla(clave, filas, columnas) {
    if (filas.length === 0) return el('p', { clase: 'vacio', texto: 'Nada que mostrar con estos filtros.' });
    var o = st.orden[clave];
    if (o) {
      var c = columnas.filter(function (x) { return x.id === o.id; })[0];
      filas = filas.slice().sort(function (a, b) {
        var x = c.valor(a), y = c.valor(b);
        return (x < y ? -1 : x > y ? 1 : 0) * o.dir;
      });
    }
    var cab = el('tr', {}, columnas.map(function (c) {
      var b = el('button', { type: 'button', texto: c.titulo + (o && o.id === c.id ? (o.dir > 0 ? ' ▲' : ' ▼') : ''), 'aria-label': 'Ordenar por ' + c.titulo });
      b.addEventListener('click', function () {
        st.orden[clave] = { id: c.id, dir: o && o.id === c.id ? -o.dir : 1 };
        dibujar();
      });
      return el('th', { scope: 'col' }, [b]);
    }));
    var cuerpo = filas.map(function (t) {
      var tr = el('tr', { clase: 'fila', tabindex: '0' }, columnas.map(function (c) {
        if (c.id === 'retraso') return el('td', {}, [el('span', { clase: 'etiqueta retraso', texto: t.diasRetraso + ' d' })]);
        return el('td', { texto: c.texto(t) });
      }));
      tr.addEventListener('click', function () { detalle(t); });
      tr.addEventListener('keydown', function (ev) {
        if (ev.code === 'Enter' || ev.code === 'Space') { ev.preventDefault(); detalle(t); }
      });
      return tr;
    });
    return el('table', {}, [el('thead', {}, [cab]), el('tbody', {}, cuerpo)]);
  }
  function sinFicha(t) { return t.aprobadaSinFicha ? ' (${ETIQUETA_SIN_FICHA})' : ''; }
  var C = {
    codigo: { id: 'codigo', titulo: 'Tarea', valor: function (t) { return t.id; }, texto: function (t) { return t.codigo; } },
    titulo: { id: 'titulo', titulo: 'Título', valor: function (t) { return t.titulo.toLowerCase(); }, texto: function (t) { return t.titulo; } },
    app: { id: 'app', titulo: 'Aplicación', valor: function (t) { return t.aplicacionNombre.toLowerCase(); }, texto: function (t) { return t.aplicacionNombre; } },
    estado: { id: 'estado', titulo: 'Estado', valor: function (t) { return t.columna; }, texto: function (t) { return COL[t.columna] + (t.ronda ? ' · ronda ' + t.ronda : ''); } },
    aprobada: { id: 'aprobada', titulo: 'Aprobada', valor: function (t) { return t.fechaAprobacion || ''; }, texto: function (t) { return fecha(t.fechaAprobacion) + sinFicha(t); } },
    prevista: { id: 'prevista', titulo: 'Prevista', valor: function (t) { return t.fechaPrevista || '9999'; }, texto: function (t) { return fecha(t.fechaPrevista); } },
    creada: { id: 'creada', titulo: 'Propuesta', valor: function (t) { return t.creadaEn; }, texto: function (t) { return fecha(t.creadaEn); } },
    retraso: { id: 'retraso', titulo: 'Retraso', valor: function (t) { return t.diasRetraso; }, texto: function (t) { return t.diasRetraso + ' d'; } }
  };

  /* ---- cifras: las del servidor mientras no haya filtros; con filtros, se cuentan las tareas que quedan ---- */
  function cifras() {
    var r = I.resumen;
    var f = filtroActivo();
    var c = { hechas: r.hechas, enCurso: r.enCurso, planificadas: r.planificadas, propuestas: r.propuestas, retrasadas: r.retrasadas };
    if (f) {
      c = { hechas: 0, enCurso: 0, planificadas: 0, propuestas: 0, retrasadas: 0 };
      todas.filter(pasaBase).forEach(function (t) {
        var g = grupo(t);
        if (g === 'hecho') c.hechas++; else if (g === 'encurso') c.enCurso++; else if (g === 'planificadas') c.planificadas++; else c.propuestas++;
        if (t.retrasada) c.retrasadas++;
      });
    }
    var tarjetas = [
      ['hecha', 'Hecho en el periodo', c.hechas], ['curso', 'En curso', c.enCurso], ['falta', 'Planificadas', c.planificadas],
      ['falta', 'Propuestas', c.propuestas], ['retraso', 'Retrasadas', c.retrasadas]
    ];
    if (!f && r.hechasSinFicha > 0) tarjetas.push(['hecha', 'De ellas, ' + '${ETIQUETA_SIN_FICHA}', r.hechasSinFicha]);
    if (!f) tarjetas.push(['', 'Sin asignar', r.sinAsignar], ['', 'Creadas en el periodo', r.creadas], ['', 'Descartadas en el periodo', r.descartadas], ['', 'Total de tareas', r.total]);
    return { f: f, tarjetas: tarjetas };
  }

  /* ---- gráficos ---- */
  function lunesDe(f) {
    var d = new Date(f + 'T00:00:00Z');
    return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
  }
  function semanas() {
    var todasApps = I.aplicaciones.every(function (a) { return st.apps[a.clave]; });
    var base = I.semanas.map(function (s, i) {
      if (todasApps) return s;
      var acc = { semana: s.semana, creadas: 0, aprobadas: 0, descartadas: 0, pendientes: 0 };
      I.porAplicacion.forEach(function (a) {
        if (!st.apps[a.clave]) return;
        var w = a.semanas[i];
        acc.creadas += w.creadas; acc.aprobadas += w.aprobadas; acc.descartadas += w.descartadas; acc.pendientes += w.pendientes;
      });
      return acc;
    });
    return base.filter(function (s) { return s.semana >= lunesDe(st.desde) && s.semana <= st.hasta; });
  }
  function graficoSemanas() {
    var s = semanas();
    if (s.length === 0) return el('p', { clase: 'vacio', texto: 'Sin semanas en este periodo.' });
    var W = 900, H = 300, m = { i: 40, d: 20, a: 20, b: 50 };
    var max = 1;
    s.forEach(function (x) { max = Math.max(max, x.creadas, x.aprobadas, x.descartadas, x.pendientes); });
    var paso = (W - m.i - m.d) / s.length;
    var y = function (v) { return H - m.b - (v / max) * (H - m.a - m.b); };
    var svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Evolución semanal: creadas, aprobadas, descartadas y pendientes' });
    for (var k = 0; k <= 4; k++) {
      var v = Math.round((max * k) / 4);
      svg.appendChild(sv('line', { x1: m.i, x2: W - m.d, y1: y(v), y2: y(v), stroke: 'var(--line)' }));
      svg.appendChild(sv('text', { x: m.i - 6, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 12, fill: 'var(--muted)' }, String(v)));
    }
    var series = [['creadas', 'var(--blu)'], ['aprobadas', 'var(--grn)'], ['descartadas', 'var(--amb)']];
    var ancho = Math.max(4, (paso * 0.8) / series.length);
    s.forEach(function (x, i) {
      series.forEach(function (se, j) {
        svg.appendChild(sv('rect', { x: m.i + i * paso + paso * 0.1 + j * ancho, y: y(x[se[0]]), width: ancho - 1, height: Math.max((H - m.b) - y(x[se[0]]), 0), fill: se[1] }));
      });
      svg.appendChild(sv('text', { x: m.i + i * paso + paso / 2, y: H - m.b + 16, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--muted)' }, x.semana.slice(5).split('-').reverse().join('/')));
    });
    svg.appendChild(sv('polyline', { points: s.map(function (x, i) { return (m.i + i * paso + paso / 2) + ',' + y(x.pendientes); }).join(' '), fill: 'none', stroke: 'var(--red)', 'stroke-width': 3 }));
    s.forEach(function (x, i) { svg.appendChild(sv('circle', { cx: m.i + i * paso + paso / 2, cy: y(x.pendientes), r: 4, fill: 'var(--red)' })); });
    return el('div', { clase: 'grafico' }, [svg,
      leyenda([['var(--blu)', 'Creadas'], ['var(--grn)', 'Aprobadas'], ['var(--amb)', 'Descartadas'], ['var(--red)', 'Pendientes al cierre (línea)']]),
      el('p', { clase: 'nota', texto: 'Semanas de lunes a domingo; la primera y la última se recortan al periodo.' })]);
  }
  function graficoAplicaciones() {
    var filas = I.porAplicacion.filter(function (a) { return st.apps[a.clave]; });
    if (filas.length === 0) return el('p', { clase: 'vacio', texto: 'Ninguna aplicación elegida.' });
    var W = 900, alto = 34, H = filas.length * alto + 20;
    var max = 1;
    filas.forEach(function (a) { max = Math.max(max, a.hechas + a.enCurso + a.planificadas + a.propuestas); });
    var svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Tareas por aplicación y estado' });
    var cols = [['hechas', 'var(--grn)'], ['enCurso', 'var(--blu)'], ['planificadas', 'var(--amb)'], ['propuestas', 'var(--muted)']];
    filas.forEach(function (a, i) {
      var x = 200;
      svg.appendChild(sv('text', { x: 190, y: i * alto + 22, 'text-anchor': 'end', 'font-size': 14, fill: 'var(--ink)' }, a.nombre));
      cols.forEach(function (c) {
        var w = (a[c[0]] / max) * (W - 420);
        if (w > 0) svg.appendChild(sv('rect', { x: x, y: i * alto + 6, width: w, height: 24, fill: c[1] }));
        x += w;
      });
      svg.appendChild(sv('text', { x: x + 6, y: i * alto + 23, 'font-size': 13, fill: 'var(--muted)' }, a.hechas + a.enCurso + a.planificadas + a.propuestas + ' tareas' + (a.retrasadas > 0 ? ' · ' + a.retrasadas + ' retrasadas' : '')));
    });
    return el('div', { clase: 'grafico' }, [svg, leyenda([['var(--grn)', 'Hechas en el periodo'], ['var(--blu)', 'En curso'], ['var(--amb)', 'Planificadas'], ['var(--muted)', 'Propuestas']])]);
  }

  /* ---- secciones ---- */
  function seccion(id) {
    var cuerpo = [];
    if (id === 'resumen') {
      var c = cifras();
      cuerpo.push(el('div', { clase: 'cifras' }, c.tarjetas.map(function (t) {
        return el('div', { clase: 'cifra ' + t[0] }, [el('b', { texto: String(t[2]) }), el('span', { texto: t[1] })]);
      })));
      cuerpo.push(el('p', { clase: 'nota', texto: c.f ? 'Cifras recalculadas con los filtros elegidos.' : 'Cifras calculadas por el servidor.' }));
    } else if (id === 'hecho') {
      cuerpo.push(tabla('hecho', lista(I.hecho), [C.codigo, C.titulo, C.app, C.aprobada]));
    } else if (id === 'encurso') {
      cuerpo.push(tabla('encurso', lista(I.enCurso), [C.codigo, C.titulo, C.app, C.estado, C.prevista]));
    } else if (id === 'falta') {
      cuerpo.push(el('h3', { texto: 'Planificadas' }), tabla('plan', lista(I.loQueFalta.planificadas), [C.codigo, C.titulo, C.app, C.prevista]));
      cuerpo.push(el('h3', { texto: 'Propuestas' }), tabla('prop', lista(I.loQueFalta.propuestas), [C.codigo, C.titulo, C.app, C.creada]));
    } else if (id === 'retrasadas') {
      cuerpo.push(tabla('retr', lista(I.retrasadas), [C.codigo, C.titulo, C.app, C.estado, C.prevista, C.retraso]));
    } else if (id === 'evolucion') {
      cuerpo.push(graficoSemanas());
    } else if (id === 'aplicaciones') {
      cuerpo.push(graficoAplicaciones());
    } else if (id === 'personas') {
      if (!I.porSolicitante) cuerpo.push(el('p', { clase: 'vacio', texto: 'Este panel se generó sin nombres de personas (opción --nombres).' }));
      else [['Por solicitante', I.porSolicitante], ['Por resolutor', I.porResolutor]].forEach(function (p) {
        cuerpo.push(el('h3', { texto: p[0] }));
        cuerpo.push(p[1].length === 0 ? el('p', { clase: 'vacio', texto: 'Nadie.' }) : el('table', {}, [
          el('thead', {}, [el('tr', {}, ['Nombre', 'Hechas', 'En curso', 'Planificadas', 'Propuestas', 'Retrasadas'].map(function (t, i) { return el('th', { scope: 'col', clase: i ? 'num' : '', texto: t }); }))]),
          el('tbody', {}, p[1].map(function (x) {
            return el('tr', {}, [x.nombre, x.hechas, x.enCurso, x.planificadas, x.propuestas, x.retrasadas].map(function (v, i) { return el('td', { clase: i ? 'num' : '', texto: String(v) }); }));
          }))
        ]));
      });
    }
    return el('section', { clase: 'seccion', id: 'sec-' + id }, [el('h2', { texto: TITULOS[id] }), el('div', {}, cuerpo)]);
  }

  /* ---- detalle de una tarea ---- */
  var fondo = document.getElementById('detalle-fondo');
  var caja = document.getElementById('detalle');
  var ultimoFoco = null;
  function detalle(t) {
    ultimoFoco = document.activeElement;
    caja.textContent = '';
    var cerrar = el('button', { type: 'button', clase: 'sec', texto: 'Cerrar' });
    cerrar.addEventListener('click', cerrarDetalle);
    caja.appendChild(cerrar);
    caja.appendChild(el('h3', { id: 'detalle-titulo', texto: t.codigo + ' · ' + t.titulo }));
    var pares = [
      ['Aplicación', t.aplicacionNombre], ['Estado', COL[t.columna] + (t.ronda ? ' (ronda ' + t.ronda + ' de ' + t.rondas + ')' : '')],
      ['Propuesta', fecha(t.creadaEn)], ['Fecha prevista', fecha(t.fechaPrevista)], ['Realización', fecha(t.fechaRealizacion)],
      ['Aprobada', fecha(t.fechaAprobacion) + sinFicha(t)], ['Descartada', fecha(t.fechaDescarte)],
      ['Retraso', t.retrasada ? t.diasRetraso + ' días' : 'No']
    ];
    if (t.solicitantes) pares.push(['Pide', t.solicitantes.join(', ') || '—']);
    if (t.resolutores) pares.push(['Resuelve', t.resolutores.length ? t.resolutores.join(', ') : 'Sin asignar']);
    if (t.vinculos) pares.push(['Issues y PR', t.vinculos.length ? t.vinculos.map(function (v) { return 'ronda ' + v.ronda + ' ' + (v.tipo === 'pr' ? 'PR' : 'issue') + ' ' + v.repositorio + '#' + v.numero; }).join('\n') : 'Ninguna']);
    var dl = el('dl', {}, []);
    pares.forEach(function (p) {
      dl.appendChild(el('dt', { texto: p[0] }));
      var dd = el('dd', { texto: p[1] });
      dd.style.whiteSpace = 'pre-line';
      dl.appendChild(dd);
    });
    caja.appendChild(dl);
    fondo.classList.add('abierto');
    cerrar.focus();
  }
  function cerrarDetalle() {
    fondo.classList.remove('abierto');
    if (ultimoFoco && ultimoFoco.focus) ultimoFoco.focus();
  }
  fondo.addEventListener('click', function (ev) { if (ev.target === fondo) cerrarDetalle(); });

  /* ---- controles y dibujo ---- */
  function controles() {
    var c = document.getElementById('filtros');
    c.textContent = '';
    var apps = el('fieldset', {}, [el('legend', { texto: 'Aplicaciones' }), el('div', { clase: 'apps' }, I.aplicaciones.map(function (a) {
      var i = el('input', { type: 'checkbox' });
      i.checked = !!st.apps[a.clave];
      i.addEventListener('change', function () { st.apps[a.clave] = i.checked; dibujar(); });
      return el('label', {}, [i, document.createTextNode(a.nombre)]);
    }))]);
    var fi = function (id, etiqueta, valor, alCambiar) {
      var i = el('input', { type: 'date', id: id, min: I.periodo.desde, max: I.periodo.hasta });
      i.value = valor;
      i.addEventListener('change', function () { alCambiar(i.value); dibujar(); });
      return el('div', {}, [el('label', { 'for': id, texto: etiqueta }), i]);
    };
    var sel = el('select', { id: 'f-estado' }, [['todos', 'Todos'], ['hecho', 'Hecho'], ['encurso', 'En curso'], ['planificadas', 'Planificadas'], ['propuestas', 'Propuestas'], ['retrasadas', 'Retrasadas']].map(function (p) {
      var o = el('option', { value: p[0], texto: p[1] });
      if (st.estado === p[0]) o.selected = true;
      return o;
    }));
    sel.addEventListener('change', function () { st.estado = sel.value; dibujar(); });
    var quitar = el('button', { type: 'button', clase: 'sec', id: 'f-quitar', texto: 'Quitar filtros' });
    quitar.addEventListener('click', function () {
      I.aplicaciones.forEach(function (a) { st.apps[a.clave] = true; });
      st.desde = I.periodo.desde; st.hasta = I.periodo.hasta; st.estado = 'todos';
      controles(); dibujar();
    });
    c.appendChild(apps);
    c.appendChild(fi('f-desde', 'Desde', st.desde, function (v) { if (v) st.desde = v; }));
    c.appendChild(fi('f-hasta', 'Hasta', st.hasta, function (v) { if (v) st.hasta = v; }));
    c.appendChild(el('div', {}, [el('label', { 'for': 'f-estado', texto: 'Estado' }), sel]));
    c.appendChild(quitar);
  }
  function dibujar() {
    var main = document.getElementById('contenido');
    main.textContent = '';
    D.secciones.forEach(function (id, i) {
      var s = seccion(id);
      if (st.pres && i === st.actual) s.className += ' actual';
      main.appendChild(s);
    });
    document.body.className = st.pres ? 'pres' : '';
    document.getElementById('btn-pres').textContent = st.pres ? 'Salir de la presentación' : 'Presentar';
  }
  function presentar(on) {
    st.pres = on; st.actual = 0; dibujar();
    if (on && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
    if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
  }
  document.getElementById('btn-pres').addEventListener('click', function () { presentar(!st.pres); });
  document.getElementById('btn-imprimir').addEventListener('click', function () { window.print(); });
  document.addEventListener('keydown', function (ev) {
    if (ev.code === 'Escape') {
      if (fondo.classList.contains('abierto')) cerrarDetalle(); else if (st.pres) presentar(false);
      return;
    }
    if (!st.pres) return;
    if (ev.code === 'ArrowRight' || ev.code === 'PageDown') st.actual = Math.min(st.actual + 1, D.secciones.length - 1);
    else if (ev.code === 'ArrowLeft' || ev.code === 'PageUp') st.actual = Math.max(st.actual - 1, 0);
    else return;
    dibujar();
  });
  controles();
  dibujar();
  window.__panelListo = true;
})();
`;
