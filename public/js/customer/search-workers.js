import { requireRole } from "../auth/auth-guard.js";
import { getOwnProfile } from "../services/user-service.js";
import { getAllCategories } from "../services/category-service.js";
import { getFavourites, addFavourite, removeFavourite } from "../services/favourite-service.js";
import { renderCustomerSidebar } from "../components/customer-sidebar.js";
import { renderCustomerNavbar } from "../components/customer-navbar.js";
import { createWorkerCard } from "../components/worker-card.js";
import { handleLogout } from "../auth/logout.js";
import { getCurrentUser } from "../auth/session.js";
import { getSavedLocation } from "../services/location-service.js";
import { initLocationModal, openLocationModal } from "../components/location-modal.js";
import { calculateDistance } from "../utils/distance.js";
import { getWorkerDiscoveryData, shuffleWorkers } from "../services/recommendation-service.js";
import { getPlatformAverageRating, rankWorkers } from "../utils/worker-ranking.js";
import { isValidCoordinate } from "../utils/coordinates.js";
import { formatDistance } from "../utils/distance.js";
import { loadLeaflet, createTileLayer } from "../services/map-service.js";

const auth = await requireRole(["customer"]);


let allWorkers = [];
let visibleCount = 12;
let favouriteIds = new Set();
let filteredWorkers = [];
let workerMap;
let workerMarkers = [];
let gps = null;
let selectionChanged = false;
let loaded = false;
const hi = () => document.documentElement.lang.startsWith("hi");
const field = key => document.querySelector("#filter-" + key);
const filters = {category:"category",q:"term",city:"city",locality:"locality",pincode:"pincode",min_price:"min-price",max_price:"max-price",rating:"rating",experience:"experience",availability:"availability",sort:"sort",distance:"distance"};
const valid = p => isValidCoordinate(p?.latitude,p?.longitude);
const originPoint = () => gps || getSavedLocation();
const norm = text => String(text ?? "").trim().toLowerCase();
if (auth) initialize(auth);

function locationLabel(note) {
  const location = originPoint();
  document.querySelector("#kc-location-info").textContent = note ||
    (gps ? (hi() ? "GPS चालू" : "Using current location") : [location.locality,location.city].filter(Boolean).join(", ")) ||
    (hi() ? "सभी जगहों पर खोजें" : "Searching all locations");
}

function detectLocation(automatic = false) {
  if (!navigator.geolocation || !window.isSecureContext || selectionChanged && automatic) return;
  const saved = getSavedLocation();
  if (automatic && (valid(saved) || saved.source === "manual" && saved.city)) return;
  locationLabel(hi() ? "स्थान खोज रहे हैं…" : "Finding your location…");
  navigator.geolocation.getCurrentPosition(({coords}) => {
    if (selectionChanged) return;
    gps = {latitude:coords.latitude, longitude:coords.longitude};
    locationLabel();
    if (loaded) applyFilters();
  }, () => {
    if (!selectionChanged) locationLabel(hi() ? "मैप से चुनें या सभी जगह खोजें" : "GPS unavailable. Choose on map or search everywhere.");
  }, {enableHighAccuracy:true,maximumAge:120000,timeout:10000});
}

function addSearchControls() {
  const form = document.querySelector("#worker-filter-form");
  const label = document.createElement("label");
  label.textContent = hi() ? "सेवा या नाम" : "Service or worker name";
  const input = document.createElement("input");
  input.id = "filter-term"; input.type = "search";
  label.append(input); form.prepend(label);
  const automatic = new Option(hi() ? "स्वचालित" : "Automatic", "", true, true);
  field("sort").prepend(automatic);
  field("sort").value = "";
  field("distance").options[0].textContent = hi() ? "किसी भी दूरी पर" : "Any distance";
  const box = document.createElement("div");
  box.style.cssText = "display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 18px";
  const current = document.createElement("button");
  current.type="button"; current.className="btn"; current.id="kc-gps";
  current.textContent = hi() ? "मेरा स्थान" : "Use current location";
  current.onclick = () => {selectionChanged=false; detectLocation();};
  const info = document.createElement("span");
  info.id = "kc-location-info"; info.setAttribute("role","status");
  const hint = document.createElement("small");
  hint.textContent = hi() ? "पास के कामगारों के लिए दूरी चुनें।" : "Choose a distance to limit results to nearby workers.";
  box.append(current,info,hint);
  const header = document.querySelector(".results-header");
  header.after(box);
  header.querySelector(".eyebrow").textContent = hi() ? "सभी क्षेत्र" : "All locations";
  document.querySelector("#change-search-location").textContent = hi() ? "मैप से चुनें" : "Choose on map";
  locationLabel();
  window.addEventListener("kaam-location-change", () => {
    selectionChanged=true; gps=null; locationLabel();
    if (loaded) applyFilters();
  });
  detectLocation(true);
}

function isDevelopmentHost() {
  const hostname = window.location.hostname;
  return hostname === "localhost" || hostname === "127.0.0.1" ||
    hostname === "::1" || hostname.endsWith(".localhost");
}

function redactDiagnosticValue(value) {
  return String(value || "")
    .replace(/\bBearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED TOKEN]")
    .replace(/\bsb_(?:publishable|secret)_[A-Za-z0-9_-]+\b/g, "[REDACTED KEY]");
}

function logWorkerSearchError(operation, error) {
  if (!isDevelopmentHost()) return;
  console.error("[worker search]", {
    operation,
    code: redactDiagnosticValue(error?.code),
    message: redactDiagnosticValue(error?.message),
    details: redactDiagnosticValue(error?.details),
    hint: redactDiagnosticValue(error?.hint)
  });
}

async function loadWorkers() {
  const host = document.querySelector("#worker-results");
  host.innerHTML = '<div class="worker-loading">Loading workers...</div>';
  try {
    allWorkers = shuffleWorkers(await getWorkerDiscoveryData());
    loaded = true;
    if (!allWorkers.length) {
      renderWorkers([], "No approved workers are available yet.");
      return;
    }
    if (!allWorkers.some((worker) => worker.services.length)) {
      renderWorkers([], "Approved workers have not listed any services yet.");
      return;
    }
    applyFilters();
  } catch (error) {
    logWorkerSearchError("load worker discovery results", error);
    host.innerHTML = '<div class="worker-empty">Could not load workers right now. Please try again.</div>';
  }
}

function applyFilters() {
  const category = document.querySelector("#filter-category").value;
  const city = document.querySelector("#filter-city").value.trim().toLowerCase();
  const locality = document.querySelector("#filter-locality").value.trim().toLowerCase();
  const pincode = document.querySelector("#filter-pincode").value.trim();
  const distanceRadius = Number(field("distance").value);
  const min = Number(document.querySelector("#filter-min-price").value || 0);
  const max = Number(document.querySelector("#filter-max-price").value || Infinity);
  const rating = Number(document.querySelector("#filter-rating").value || 0);
  const experience = Number(document.querySelector("#filter-experience").value || 0);
  const availability = document.querySelector("#filter-availability").value;
  const sort = document.querySelector("#filter-sort").value;
  const customerLocation = originPoint();
  const term = norm(field("term").value);
  const hasArea = Boolean(city || locality || pincode);
  const hasFilter = Object.values(filters).some(key => key !== "sort" && field(key).value.trim());
  document.querySelector(".results-header .eyebrow").textContent = hasArea || distanceRadius
    ? (hi() ? "चुना गया क्षेत्र" : "Selected area") : (hi() ? "सभी क्षेत्र" : "All locations");
  const categoryLabel = category ? field("category").selectedOptions[0]?.text : "";
  document.querySelector("#results-title").textContent = categoryLabel || term || (hi() ? "कामगार खोजें" : "Find workers");
  updateUrl();
  renderActiveChips();
  if ((distanceRadius || sort === "nearest") && !valid(customerLocation)) {
    filteredWorkers = [];
    renderWorkers([], hi() ? "पहले GPS या मैप से स्थान चुनें।" : "Use GPS or confirm a point on the map to calculate distance.");
    return;
  }
  const serviceMatches = allWorkers.map((worker) => {
    const services = worker.services.filter(service => {
      if (category && service.category_id !== category) return false;
      const name = norm(service.service_categories?.name);
      const aliases = {"ac technician":"ac repair air conditioner एसी",electrician:"electrical बिजली इलेक्ट्रीशियन",plumber:"plumbing नल प्लंबर",carpenter:"बढ़ई furniture", "house cleaning":"cleaner सफाई"};
      const words = [name, aliases[name], norm(worker.display_name)].join(" ");
      return term.split(/\s+/).every(word => words.includes(word));
    });
    const pricedServices = services.filter((service) => {
      const price = Number(service.price ?? worker.hourly_rate ?? 0);
      return price >= min && price <= max;
    });
    if (!pricedServices.length) return null;
    return { ...worker, selectedService: pricedServices[0] };
  }).filter(Boolean);
  const profileMatches = serviceMatches.filter((worker) => {
    if (rating && Number(worker.average_rating || 0) < rating) return false;
    if (experience && (worker.experience_years || 0) < experience) return false;
    if (availability === "available" && worker.availability_status !== "available") return false;
    return true;
  });
  filteredWorkers = profileMatches.filter((worker) => {
    let nearest = Infinity;
    const areas = (worker.areas || []).filter(area => {
      if (city && norm(area.city) !== city) return false;
      if (locality && norm(area.locality) !== locality) return false;
      if (pincode && norm(area.pincode) !== pincode) return false;
      if (!valid(area) || !valid(customerLocation)) return !distanceRadius;
      const km = calculateDistance(customerLocation.latitude,customerLocation.longitude,area.latitude,area.longitude);
      if (distanceRadius && km > distanceRadius) return false;
      nearest = Math.min(nearest,km);
      return true;
    });
    worker.areas = areas;
    worker.approximateDistanceKm = Number.isFinite(nearest) ? nearest : null;
    return !(hasArea || distanceRadius) || areas.length > 0;
  }).map((worker) => ({
    ...worker,
    service_id: worker.selectedService.id,
    category_id: worker.selectedService.category_id,
    price: worker.selectedService.price,
    category_name: worker.selectedService.service_categories?.name
  }));
  const emptyMessage = hi() ? "इन फ़िल्टर से कोई कामगार नहीं मिला।" : "No workers match your search. Try clearing a filter.";
  const nearestFirst = (a, b) => {
    const aHasDistance = Number.isFinite(a.approximateDistanceKm);
    const bHasDistance = Number.isFinite(b.approximateDistanceKm);
    if (!aHasDistance && !bHasDistance) return 0;
    if (!aHasDistance) return 1;
    if (!bHasDistance) return -1;
    return a.approximateDistanceKm - b.approximateDistanceKm;
  };
  if (hasFilter || sort) filteredWorkers = rankWorkers(filteredWorkers, {
    platformAverageRating: getPlatformAverageRating(allWorkers)
  });
  if (sort === "nearest") filteredWorkers.sort(nearestFirst);
  else if (sort === "rating") filteredWorkers.sort((a, b) => b.average_rating - a.average_rating);
  else if (sort === "price-low") filteredWorkers.sort((a, b) => {
    const chargeA = a.visiting_charge === null || a.visiting_charge === undefined || a.visiting_charge === "" ? Infinity : Number(a.visiting_charge);
    const chargeB = b.visiting_charge === null || b.visiting_charge === undefined || b.visiting_charge === "" ? Infinity : Number(b.visiting_charge);
    if (!Number.isFinite(chargeA) && !Number.isFinite(chargeB)) return 0;
    if (!Number.isFinite(chargeA)) return 1;
    if (!Number.isFinite(chargeB)) return -1;
    return chargeA - chargeB;
  });
  else if (sort === "price-high") filteredWorkers.sort((a, b) => (b.price || 0) - (a.price || 0));
  else if (sort === "experience") filteredWorkers.sort((a, b) => (b.experience_years || 0) - (a.experience_years || 0));

  renderWorkers(filteredWorkers, emptyMessage);

}

function renderWorkers(workers, emptyMessage = "No workers match these filters in this area.") {
  const host = document.querySelector("#worker-results");
  const count = document.querySelector("#worker-result-count");
  count.textContent = `${workers.length} professional${workers.length === 1 ? "" : "s"} found`;
  host.replaceChildren();
  if (!workers.length) {
    const empty = document.createElement("div");
    empty.className = "worker-empty";
    empty.textContent = emptyMessage;
    host.appendChild(empty);
    if (workerMap) workerMarkers.splice(0).forEach(marker => marker.remove());
    if (!document.querySelector("#worker-map").hidden) document.querySelector('[data-view="list"]').click();
    document.querySelector("#load-more-workers").hidden = true;
    return;
  }
  workers.slice(0, visibleCount).forEach((worker) => {
    const card = createWorkerCard(worker, {
      categoryName: worker.category_name,
      onFavourite: async (selected, button) => {
        const user = await getCurrentUser();
        if (favouriteIds.has(selected.id)) {
          await removeFavourite(user.id, selected.id);
          favouriteIds.delete(selected.id);
          button.textContent = "♡";
        } else {
          await addFavourite(user.id, selected.id);
          favouriteIds.add(selected.id);
          button.textContent = "♥";
        }
      }
    });
    const price = card.querySelector(".worker-card-footer strong");
    if (price && worker.price != null) price.textContent = "₹" + Number(worker.price).toLocaleString("en-IN");
    const area = worker.areas[0];
    if (area?.city) card.querySelector(".worker-service").textContent += " · " + area.city;
    const distance = card.querySelector(".worker-card-meta");
    if (distance && Number.isFinite(worker.approximateDistanceKm)) {
      const label = document.createElement("span");
      label.textContent = `Approx. ${formatDistance(worker.approximateDistanceKm)}`;
      distance.prepend(label);
    } else if (distance && worker.matchType === "locality") {
      const label = document.createElement("span");
      label.textContent = "Locality match";
      distance.prepend(label);
    }
    card.querySelector(".worker-favourite").textContent = favouriteIds.has(worker.id) ? "♥" : "♡";
    host.appendChild(card);
  });
  document.querySelector("#load-more-workers").hidden = visibleCount >= workers.length || !document.querySelector("#worker-map").hidden;
  if (workerMap && !document.querySelector("#worker-map").hidden) renderWorkerMap(workers);
}

function renderActiveChips() {
  const chips = document.querySelector("#active-filter-chips");
  const values = [
    ["distance", document.querySelector("#filter-distance").value ? `${document.querySelector("#filter-distance").value} km` : ""],
    ["rating", document.querySelector("#filter-rating").selectedOptions[0]?.text],
    ["experience", document.querySelector("#filter-experience").selectedOptions[0]?.text],
    ["availability", document.querySelector("#filter-availability").selectedOptions[0]?.text]
  ].filter(([, value]) => value && value !== "All matching workers" && value !== "Any rating" && value !== "Any experience");
  chips.innerHTML = values.map(([, value]) => `<span>${escapeText(value)}</span>`).join("");
}

function updateUrl() {
  const params = new URLSearchParams();
  for (const [key,id] of Object.entries(filters)) {
    const value = field(id).value.trim();
    if (value) params.set(key,value);
  }
  history.replaceState(null, "", params.size ? "?" + params : location.pathname);
}

async function renderWorkerMap(workers) {
  const host = document.querySelector("#worker-map");
  try {
    const L = await loadLeaflet();
    if (!workerMap) {
      workerMap = L.map(host, { zoomControl: true });
      createTileLayer(L).addTo(workerMap);
      workerMap.setView([27.4955539, 77.6855554], 11);
    }
    workerMarkers.forEach((marker) => marker.remove());
    workerMarkers = [];
    const location = originPoint();
    if (isValidCoordinate(location.latitude, location.longitude)) {
      workerMarkers.push(L.marker([location.latitude, location.longitude], { title: "Selected location" }).addTo(workerMap).bindPopup("You selected this location"));
    }
    workers.forEach((worker) => {
      (worker.areas || []).forEach((area) => {
        if (!isValidCoordinate(area.latitude, area.longitude)) return;
        const marker = L.circleMarker([Number(area.latitude), Number(area.longitude)], {
          radius: 8, color: "#067647", fillColor: "#22c55e", fillOpacity: 0.8
        }).addTo(workerMap);
        marker.bindPopup(`<strong>${escapeText(worker.display_name)}</strong><br>${escapeText(worker.category_name || "Service")}<br>₹${Number(worker.price || 0).toLocaleString("en-IN")}<br>${Number.isFinite(worker.approximateDistanceKm) ? `Approx. ${formatDistance(worker.approximateDistanceKm)}` : "Service area"}<br><a href="worker-profile.html?id=${encodeURIComponent(worker.id)}">View Profile</a>`);
        workerMarkers.push(marker);
      });
    });
    workerMap.invalidateSize();
    if (workerMarkers.length) workerMap.fitBounds(L.featureGroup(workerMarkers).getBounds(),{padding:[24,24], maxZoom:14});
  } catch (_) {
    host.innerHTML = '<div class="worker-empty">Map unavailable. List view remains available.</div>';
  }
}

function escapeText(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[char]));
}

async function initialize(auth) {
  const profile = await getOwnProfile(auth.user.id).catch(() => null);
  renderCustomerSidebar("search");
  renderCustomerNavbar(profile?.full_name || "Customer");
  initLocationModal();
  addSearchControls();
  document.querySelector("#customer-logout")?.addEventListener("click", handleLogout);
  document.querySelector("#change-search-location")?.addEventListener("click", () => openLocationModal(gps));
  const categories = await getAllCategories().catch(() => []);
  const select = document.querySelector("#filter-category");
  categories.forEach((category) => {
    const option = document.createElement("option");
    option.value = category.id;
    option.textContent = category.name;
    select.appendChild(option);
  });
  const params = new URLSearchParams(location.search);
  for (const [key,id] of Object.entries(filters)) {
    if (params.has(key)) field(id).value = params.get(key);
  }
  if (!field("category").value && !field("term").value)
    field("term").value = params.get("category_name") || "";
  favouriteIds = new Set((await getFavourites(auth.user.id).catch(() => [])).map((item) => item.worker_id));
  await loadWorkers();
  document.querySelector("#worker-filter-form").addEventListener("submit", (event) => {
    event.preventDefault();
    visibleCount = 12;
    applyFilters();
  });
  document.querySelector("#clear-worker-filters").addEventListener("click", () => {
    document.querySelector("#worker-filter-form").reset();
    visibleCount = 12;
    applyFilters();
  });
  document.querySelector("#load-more-workers").addEventListener("click", () => {
    visibleCount += 12;
    renderWorkers(filteredWorkers);
  });
  document.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => {
    document.querySelectorAll("[data-view]").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    const mapView = button.dataset.view === "map";
    document.querySelector("#worker-results").hidden = mapView;
    document.querySelector("#load-more-workers").hidden = mapView || visibleCount >= filteredWorkers.length;
    document.querySelector("#worker-map").hidden = !mapView;
    if (mapView) renderWorkerMap(filteredWorkers);
  }));

}
