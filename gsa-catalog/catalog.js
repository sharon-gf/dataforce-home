"use strict";

const API_BASE = "https://dataforce-api-test-911713216717.us-east1.run.app";
const CATALOG_API = "https://gsa-catalog-v2---dataforce-api-test-7qdfjycbha-ue.a.run.app";
const ui = Object.fromEntries([...document.querySelectorAll("[id]")].map(el => [el.id, el]));
let rows = [];
let labels = {};
let loaded = false;
let loadRevision = 0;
let refreshedGoogleToken = null;
let googleButtonLoaded = false;
let renewingSession = false;

class CatalogSessionExpired extends Error {}

async function renewCatalogSession({ credential }) {
  if (!credential || renewingSession) return;
  renewingSession = true;
  ui.status.textContent = "Validando tu sesión de Dataforce…";
  try {
    // Finish saving the shared session before loading the page so it survives reopening.
    const sharedToken = await DataforceAuth.establishSession(credential);
    DataforceAuth.setItem("df_google_id_token", credential);
    refreshedGoogleToken = sharedToken;
  } catch {
    // A verified Google credential can still open the catalog while session issuance is unavailable.
    refreshedGoogleToken = credential;
  } finally {
    renewingSession = false;
  }
  await loadCatalog();
}

function offerGoogleSignIn() {
  const container = ui["google-login"];
  container.hidden = false;
  if (googleButtonLoaded) return;
  googleButtonLoaded = true;
  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.async = true;
  script.onload = () => {
    google.accounts.id.initialize({
      client_id: "911713216717-0434lgkd25hk5jf62jam67go19h78vsg.apps.googleusercontent.com",
      auto_select: true,
      use_fedcm_for_prompt: true,
      callback: renewCatalogSession
    });
    google.accounts.id.renderButton(container, { theme: "outline", text: "signin_with", locale: "es" });
    google.accounts.id.prompt();
  };
  script.onerror = () => {
    googleButtonLoaded = false;
    const link = document.createElement("a");
    link.href = "../";
    link.textContent = "Volver al inicio de Dataforce";
    container.replaceChildren(link);
  };
  document.head.append(script);
}

async function catalogRequest(path) {
  const shared = refreshedGoogleToken ? null : await DataforceAuth.getSessionToken();
  const credential = refreshedGoogleToken || DataforceAuth.getItem("df_google_id_token");
  for (const token of new Set([shared, credential].filter(Boolean))) {
    const response = await fetchWithTimeout(CATALOG_API + "/api/gsa-catalog" + path, {
      headers: { Authorization: "Bearer " + token }
    }, 40000);
    if (response.status === 401) continue;
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "No se pudo completar la solicitud.");
    return data;
  }
  throw new CatalogSessionExpired("Estamos intentando recuperar tu sesión. Si Google lo solicita, confirma tu cuenta aquí.");
}

function showRows() {
  if (!loaded) return;
  const search = ui.search.value.trim().toUpperCase();
  const filter = ui.assignment.value;
  const activity = ui.activity.value;
  const matching = rows.filter(row => {
    const business = row.business ?? row.default_business ?? "MERC_GSA";
    return (row.gsa.includes(search) || (row.short_name || row.booking_alias || row.gsa).includes(search))
      && (!filter || filter === business)
      && (!activity || (activity === "zero" ? row.awbs === 0 : row.awbs > 0));
  });
  const fragment = document.createDocumentFragment();
  for (const row of matching) {
    const assignedBusiness = row.business ?? row.default_business;
    const business = assignedBusiness ?? "MERC_GSA";
    const rules = {
      EXCLUDED: "Exclusión explícita",
      "02_ET": "Segmento ET, origen y producto",
      "03_UPS": "Seg_corr = 1, prefijo distinto de 502"
    };
    const rule = rules[business] || (assignedBusiness ? "Seg_corr = 1" : "Por descarte · Seg_corr = 1");
    const tr = document.createElement("tr");
    for (const value of [row.gsa, row.short_name || row.booking_alias || row.gsa, labels[business] || business, rule, row.awbs, row.last_movement || "—"]) {
      tr.insertCell().textContent = value;
    }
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
  ui.rows.replaceChildren();
  ui.status.textContent = "Consultando guías…";
  try {
    const data = await catalogRequest("?year=" + encodeURIComponent(ui.year.value));
    if (revision !== loadRevision) return;
    rows = data.gsas;
    labels = Object.fromEntries(data.businesses.map(item => [item.key, item.label]));
    const current = ui.assignment.value;
    ui.assignment.replaceChildren(new Option("Todas", ""),
      ...data.businesses.map(item => new Option(item.label, item.key)));
    ui.assignment.value = current || "";
    loaded = true;
    ui["google-login"].hidden = true;
    showRows();
  } catch (error) {
    if (revision !== loadRevision) return;
    ui.status.textContent = error.message;
    if (error instanceof CatalogSessionExpired) {
      refreshedGoogleToken = null;
      offerGoogleSignIn();
    }
  }
}

ui.search.oninput = showRows;
ui.assignment.onchange = showRows;
ui.activity.onchange = showRows;
ui.year.onchange = loadCatalog;
checkModuleAccess("admin", () => {
  document.querySelector("main").hidden = false;
  loadCatalog();
});
