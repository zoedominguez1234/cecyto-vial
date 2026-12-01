"use strict";
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = id => document.getElementById(id);
let perfil = null, articulos = [], grafica = null;

// Crea elementos con textContent (evita inyección de HTML)
function el(tag, props = {}, ...hijos) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...hijos);
  return e;
}
function avisar(msg) {
  $("aviso").textContent = msg || "";
  $("aviso").classList.toggle("d-none", !msg);
}
async function pedir(consulta) {
  const { data, error } = await consulta;
  if (error) { avisar("Error: " + error.message); throw error; }
  return data;
}
const tarjeta = (titulo, ...parrafos) => el("div", { className: "col-md-6" },
  el("div", { className: "card h-100" }, el("div", { className: "card-body" },
    el("h3", { className: "h5", textContent: titulo }), ...parrafos.map(t => el("p", { textContent: t })))));

/* ---------- Navegación por roles ---------- */
function navegar() {
  let id = location.hash.slice(1) || "inicio";
  if (!$(id) || $(id).tagName !== "SECTION") id = "inicio";
  if ((id === "panel" || id === "admin") && !perfil) id = "acceso";
  if (id === "admin" && perfil.rol_id !== 1) id = "panel";
  document.querySelectorAll("section").forEach(s => s.classList.toggle("activa", s.id === id));
  avisar("");
  const cargar = { reglamento: cargarArticulos, infracciones: cargarInfracciones, estadisticas: cargarEstadisticas, panel: cargarHistorial, admin: cargarAdmin }[id];
  if (cargar) cargar();
}
window.addEventListener("hashchange", navegar);

async function actualizarSesion() {
  const { data: { session } } = await db.auth.getSession();
  perfil = session ? await pedir(db.from("perfiles").select("*").eq("id", session.user.id).single()) : null;
  document.querySelectorAll(".con-sesion").forEach(e => e.classList.toggle("d-none", !perfil));
  document.querySelectorAll(".sin-sesion").forEach(e => e.classList.toggle("d-none", !!perfil));
  document.querySelectorAll(".es-admin").forEach(e => e.classList.toggle("d-none", perfil?.rol_id !== 1));
  $("saludo").textContent = perfil ? "Hola, " + perfil.nombre : "";
  if (!perfil) { $("quiz").replaceChildren(); $("resultado").replaceChildren(); $("historial").replaceChildren(); $("filasAdmin").replaceChildren(); }
  navegar();
}

$("formAcceso").addEventListener("submit", async e => {
  e.preventDefault();
  const email = $("correo").value.trim(), password = $("clave").value;
  const registrar = e.submitter?.value === "registrar";
  if (registrar && !$("nombre").value.trim()) return avisar("Escribe tu nombre para registrarte.");
  const { data, error } = registrar
    ? await db.auth.signUp({ email, password, options: { data: { nombre: $("nombre").value.trim() } } })
    : await db.auth.signInWithPassword({ email, password });
  if (error) return avisar("No fue posible: " + error.message);
  if (!data.session) return avisar("Revisa tu correo para confirmar la cuenta.");
  e.target.reset();
  location.hash = "panel";
  await actualizarSesion();
});
$("salir").addEventListener("click", async () => { await db.auth.signOut(); location.hash = "inicio"; await actualizarSesion(); });

/* ---------- Reglamento, infracciones y estadísticas ---------- */
async function cargarArticulos() {
  articulos = await pedir(db.from("articulos").select("*, categorias(nombre)").order("id"));
  pintarArticulos();
}
function pintarArticulos() {
  const q = $("buscar").value.toLowerCase();
  const lista = articulos.filter(a => `${a.numero} ${a.titulo} ${a.resumen} ${a.categorias.nombre}`.toLowerCase().includes(q));
  $("articulos").replaceChildren(...lista.map(a => tarjeta(`Art. ${a.numero} · ${a.titulo}`, a.categorias.nombre, a.resumen)));
  if (!lista.length) $("articulos").textContent = "Sin resultados.";
}
$("buscar").addEventListener("input", pintarArticulos);

async function cargarInfracciones() {
  const d = await pedir(db.from("infracciones").select("*, articulos(numero)").order("id"));
  $("listaInfracciones").replaceChildren(...d.map(i =>
    tarjeta(i.nombre, "Fundamento: art. " + i.articulos.numero, "Riesgo: " + i.riesgo, "Recomendación: " + i.recomendacion)));
}

async function cargarEstadisticas() {
  const d = await pedir(db.from("estadisticas").select("*").order("anio"));
  $("tablaEst").replaceChildren(...d.map(r => el("tr", {}, ...[r.anio, r.tipo, r.cantidad, r.fuente].map(v => el("td", { textContent: v })))));
  if (!d.length) $("tablaEst").replaceChildren(el("tr", {}, el("td", { colSpan: 4, textContent: "Aún no hay datos oficiales capturados." })));
  const anios = [...new Set(d.map(r => r.anio))];
  const serie = (tipo, label, color) => ({ label, backgroundColor: color, data: anios.map(a => d.find(r => r.anio === a && r.tipo === tipo)?.cantidad ?? null) });
  if (!window.Chart) return;
  grafica?.destroy();
  grafica = new Chart($("grafica"), { type: "bar", data: { labels: anios, datasets: [serie("infraccion", "Faltas viales", "#1f6f3a"), serie("accidente", "Incidentes", "#e07b24")] } });
}

/* ---------- Cuestionario ---------- */
$("iniciarQuiz").addEventListener("click", async () => {
  const preguntas = await pedir(db.rpc("obtener_preguntas"));
  $("resultado").replaceChildren();
  $("quiz").replaceChildren(...preguntas.map((p, n) => el("fieldset", { className: "card card-body mb-2" },
    el("legend", { className: "fs-6 fw-bold", textContent: `${n + 1}. ${p.enunciado}` }),
    ...["a", "b", "c"].map(k => el("label", { className: "form-check" },
      el("input", { type: "radio", className: "form-check-input", name: String(p.id), value: k, required: true }),
      el("span", { textContent: p["opcion_" + k] }))))),
    el("button", { className: "btn btn-success", textContent: "Calificar" }));
});
$("quiz").addEventListener("submit", async e => {
  e.preventDefault();
  const r = await pedir(db.rpc("calificar", { respuestas: Object.fromEntries(new FormData(e.target)) }));
  e.target.replaceChildren();
  $("resultado").replaceChildren(
    el("h3", { textContent: `Obtuviste ${r.aciertos} de ${r.total}` }),
    ...r.detalle.map(d => el("div", { className: "alert alert-" + (d.acierto ? "success" : "danger"),
      textContent: `${d.pregunta} Respuesta correcta: ${d.correcta} (art. ${d.articulo ?? "—"})` })));
  cargarHistorial();
});
async function cargarHistorial() {
  if (!perfil) return;
  const d = await pedir(db.from("evaluaciones").select("*").eq("usuario_id", perfil.id).order("fecha", { ascending: false }));
  $("historial").replaceChildren(...d.map(h => el("tr", {},
    el("td", { textContent: new Date(h.fecha).toLocaleString("es-MX") }), el("td", { textContent: `${h.aciertos} / ${h.total}` }))));
}

/* ---------- Administrador ---------- */
const TABLAS = {
  categorias: ["nombre"],
  articulos: ["categoria_id", "numero", "titulo", "resumen"],
  infracciones: ["articulo_id", "nombre", "riesgo", "recomendacion"],
  preguntas: ["articulo_id", "enunciado", "opcion_a", "opcion_b", "opcion_c", "correcta"],
  estadisticas: ["anio", "tipo", "cantidad", "fuente"],
  perfiles: ["nombre", "rol_id"],
  evaluaciones: ["usuario_id", "aciertos", "total", "fecha"]
};
let editando = null;
$("tabla").append(...Object.keys(TABLAS).map(t => el("option", { value: t, textContent: t })));
$("tabla").addEventListener("change", () => { editando = null; cargarAdmin(); });

async function cargarAdmin() {
  const t = $("tabla").value, campos = TABLAS[t];
  const filas = await pedir(db.from(t).select("*"));
  const soloLectura = t === "evaluaciones";
  const actual = filas.find(f => f.id === editando);
  const visibles = t === "perfiles" ? ["rol_id"] : campos;
  const puedeGuardar = !soloLectura && (t !== "perfiles" || actual);
  $("formAdmin").replaceChildren(...(puedeGuardar ? [
    ...visibles.map(c => el("div", { className: "col-md-4" },
      el("label", { className: "form-label", textContent: c === "rol_id" ? "rol_id (1 admin, 2 usuario)" : c }),
      el("input", { className: "form-control", name: c, value: actual?.[c] ?? "", required: !(t === "preguntas" && c === "articulo_id") }))),
    el("div", { className: "col-12" }, el("button", { className: "btn btn-success", textContent: actual ? "Guardar cambios" : "Agregar" }))
  ] : []));
  $("cabAdmin").replaceChildren(el("tr", {}, ...["id", ...campos, ""].map(c => el("th", { textContent: c }))));
  $("filasAdmin").replaceChildren(...filas.map(f => {
    const acciones = el("td");
    if (!soloLectura) acciones.append(el("button", { className: "btn btn-sm btn-outline-primary me-1", textContent: "Editar", onclick: () => { editando = f.id; cargarAdmin(); } }));
    if (!soloLectura && t !== "perfiles") acciones.append(el("button", { className: "btn btn-sm btn-outline-danger", textContent: "Borrar",
      onclick: async () => { if (confirm("¿Borrar este registro?")) { await pedir(db.from(t).delete().eq("id", f.id)); cargarAdmin(); } } }));
    return el("tr", {}, ...["id", ...campos].map(c => el("td", { textContent: f[c] ?? "" })), acciones);
  }));
}
$("formAdmin").addEventListener("submit", async e => {
  e.preventDefault();
  const t = $("tabla").value;
  if (t === "perfiles" && editando === perfil.id) return avisar("No puedes cambiar tu propio rol.");
  const datos = Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, v.trim() || null]));
  await pedir(editando ? db.from(t).update(datos).eq("id", editando) : db.from(t).insert(datos));
  editando = null;
  cargarAdmin();
});

actualizarSesion();
