"use strict";

const API_BASE = "https://dataforce-api-test-911713216717.us-east1.run.app";
const ui = Object.fromEntries([...document.querySelectorAll("[id]")].map(el => [el.id, el]));
let rows = [];
let labels = {};
let edited = null;
let loaded = false;
let loadRevision = 0;

async function catalogRequest(path, options = {}) {
  const shared = await DataforceAuth.getSessionToken();
  const google = DataforceAuth.getItem("df_google_id_token");
  for (const token of new Set([shared, google].filter(Boolean))) {
    const response = await fetchWithTimeout(API_BASE + "/api/gsa-catalog" + path, {
      ...options, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }
    }, 40000);
    if (response.status === 401) continue;
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "No se pudo completar la solicitud.");
    return data;
  }
  throw new Error("La sesión venció. Vuelve al inicio de Dataforce y entra con Google.");
}

function showRows() {
  if (!loaded) return;
  const search = ui.search.value.trim().toUpperCase();
  const filter = ui.assignment.value;
  const activity = ui.activity.value;
  const matching = rows.filter(row => {
    const business = row.business ?? row.default_business ?? "unassigned";
    return (row.gsa.includes(search) || (row.booking_alias || "").includes(search))
      && (!filter || filter === business)
      && (!activity || (activity === "zero" ? row.awbs === 0 : row.awbs > 0));
  });
  const fragment = document.createDocumentFragment();
  for (const row of matching) {
    const business = row.business ?? row.default_business;
    const rules = {
      EXCLUDED: "Exclusión explícita",
      "02_ET": "Segmento ET, origen y producto",
      "03_UPS": "Seg_corr = 1, prefijo distinto de 502"
    };
    const rule = rules[business] || (business ? "Seg_corr = 1" : "MA-GSA por descarte");
    const tr = document.createElement("tr");
    for (const value of [row.gsa, row.booking_alias || "—", labels[business] || "Sin negocio", rule, row.awbs, row.last_movement || "—"]) {
      tr.insertCell().textContent = value;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Editar";
    button.setAttribute("aria-label", "Editar " + row.gsa);
    button.onclick = () => openEditor(row);
    tr.insertCell().append(button);
    fragment.append(tr);
  }
  ui.rows.replaceChildren(fragment);
  const zero = rows.filter(row => row.awbs === 0).length;
  ui.status.textContent = matching.length + " de " + rows.length + " GSAs · " + zero + " sin guías en el año seleccionado";
}

async function loadCatalog() {
  if (!ui.year.checkValidity() || !ui.year.value) return;
  const revision = ++loadRevision;
  loaded = false;
  ui.add.disabled = true;
  ui.rows.replaceChildren();
  ui.status.textContent = "Consultando guías…";
  try {
    const data = await catalogRequest("?year=" + encodeURIComponent(ui.year.value));
    if (revision !== loadRevision) return;
    rows = data.gsas;
    labels = Object.fromEntries(data.businesses.map(item => [item.key, item.label]));
    const current = ui.assignment.value;
    ui.assignment.replaceChildren(new Option("Todas", ""), new Option("Sin negocio", "unassigned"),
      ...data.businesses.map(item => new Option(item.label, item.key)));
    ui.assignment.value = current || "";
    loaded = true;
    ui.add.disabled = false;
    showRows();
  } catch (error) {
    if (revision === loadRevision) ui.status.textContent = error.message;
  }
}

function openEditor(row) {
  edited = row;
  ui["editor-title"].textContent = row ? "Editar GSA" : "Agregar GSA";
  ui.gsa.value = row?.gsa || "";
  ui.gsa.readOnly = Boolean(row);
  ui.alias.value = row?.booking_alias || "";
  ui.notes.value = row?.notes || "";
  const defaultLabel = labels[row?.default_business] || "MA-GSA por descarte";
  ui.business.replaceChildren(new Option("Regla vigente (" + defaultLabel + ")", ""),
    ...Object.entries(labels).map(([key, label]) => new Option(label, key)));
  ui.business.value = row?.business || "";
  ui["edit-error"].textContent = "";
  ui.editor.showModal();
}

ui["edit-form"].onsubmit = async event => {
  event.preventDefault();
  ui.save.disabled = true;
  ui.cancel.disabled = true;
  ui["edit-error"].textContent = "";
  try {
    await catalogRequest("", {
      method: "PUT",
      body: JSON.stringify({
        gsa: ui.gsa.value, booking_alias: ui.alias.value || null,
        business: ui.business.value || null, notes: ui.notes.value,
        version: edited?.version ?? null
      })
    });
    ui.editor.close();
    await loadCatalog();
  } catch (error) {
    ui["edit-error"].textContent = error.message;
  } finally {
    ui.save.disabled = false;
    ui.cancel.disabled = false;
  }
};
ui.editor.addEventListener("cancel", event => { if (ui.save.disabled) event.preventDefault(); });
ui.cancel.onclick = () => ui.editor.close();
ui.add.onclick = () => openEditor(null);
ui.search.oninput = showRows;
ui.assignment.onchange = showRows;
ui.activity.onchange = showRows;
ui.year.onchange = loadCatalog;
checkModuleAccess("admin", () => {
  document.querySelector("main").hidden = false;
  loadCatalog();
});
