import { getSavedLocation, saveLocation, formatLocation } from "../services/location-service.js";
import { searchLocation, reverseGeocode } from "../services/geocoding-service.js";
import { loadLeaflet, createTileLayer } from "../services/map-service.js";
import { getAddresses } from "../services/address-service.js";
import { getCurrentUser } from "../auth/session.js";
import { isValidCoordinate } from "../utils/coordinates.js";

let map;
let selectedMarker;
let accuracyCircle;
let pendingLocation;
let choice = 0;
let mapResizeObserver;
let searchRequest = 0;
let mapTileLayer;
let mapTileLoaded = false;
let mapFailureTimer;
let modalTriggersBound = false;
let mapInitializationPromise;

function ensureModalMarkup() {
  if (document.querySelector("#location-modal")) return;
  if (!document.querySelector('link[href*="location.css"]')) {
    const publicBase = new URL("../../css/location.css", import.meta.url).href;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = publicBase;
    document.head.appendChild(link);
  }
  const wrapper = document.createElement("div");
  wrapper.innerHTML = `<div class="location-modal-backdrop" id="location-modal-backdrop" hidden></div>
  <section class="location-modal" id="location-modal" role="dialog" aria-modal="true" aria-labelledby="location-modal-title" hidden>
    <div class="location-modal-header"><h2 id="location-modal-title">Choose your location</h2><button type="button" class="icon-button" id="close-location-modal" aria-label="Close">×</button></div>
    <form id="location-form">
      <button type="button" class="location-current" id="use-current-location"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg><span>Use my current location</span></button>
      <p class="location-status" id="location-status" role="status"></p>
      <label for="location-search">City or locality search</label><div class="location-search-form"><input id="location-search" type="search" autocomplete="off" placeholder="Search city, locality or pincode"><button id="location-search-submit" type="button" class="btn">Search</button></div>
      <div id="location-search-results" class="location-search-results" role="list"></div>
      <div class="location-map-frame"><div id="location-map" class="location-map" aria-label="Interactive location map"></div><div id="location-map-loading" class="location-map-overlay"><span class="location-map-spinner"></span><span>Loading map…</span></div><div id="location-map-failure" class="location-map-overlay" hidden><span>Map tiles could not load.</span><button id="location-map-retry" class="btn" type="button">Retry map</button></div></div>
      <div class="quick-location-list"><button type="button" data-location-quick="Krishna Nagar">Krishna Nagar</button><button type="button" data-location-quick="Dampier Nagar">Dampier Nagar</button><button type="button" data-location-quick="Govardhan Road">Govardhan Road</button><button type="button" data-location-quick="Highway">Highway</button><button type="button" data-location-quick="Civil Lines">Civil Lines</button><button type="button" data-location-quick="Vrindavan">Vrindavan</button><button type="button" data-location-quick="Chhata">Chhata</button></div>
      <div id="saved-location-list" class="saved-location-list"></div>
      <label for="location-address-line">House number and street</label><input id="location-address-line" autocomplete="street-address">
      <label for="location-city">City</label><input id="location-city" value="Mathura" autocomplete="address-level2">
      <label for="location-locality">Locality</label><input id="location-locality" autocomplete="address-level3">
      <label for="location-district">District</label><input id="location-district">
      <label for="location-state">State</label><input id="location-state" value="Uttar Pradesh">
      <label for="location-pincode">Six-digit PIN code</label><input id="location-pincode" inputmode="numeric" maxlength="6" pattern="[1-9][0-9]{5}">
      <button class="btn btn-primary location-save" type="submit">Confirm location</button>
    </form>
  </section>`;
  document.body.appendChild(wrapper);
}

export function openLocationModal(point) {
  ensureModalMarkup();
  const backdrop = document.querySelector("#location-modal-backdrop");
  const modal = document.querySelector("#location-modal");
  if (!backdrop || !modal) return;
  const saved = getSavedLocation();
  ++choice; pendingLocation = null;
  if (selectedMarker) {
    selectedMarker.remove();
    selectedMarker = null;
  }
  if (accuracyCircle) {
    accuracyCircle.remove();
    accuracyCircle = null;
  }
  document.querySelector("#location-address-line").value = "";
  document.querySelector("#location-city").value = saved.city || "";
  document.querySelector("#location-locality").value = saved.locality || "";
  document.querySelector("#location-district").value = saved.district || "";
  document.querySelector("#location-state").value = saved.state || "";
  document.querySelector("#location-pincode").value = saved.pincode || "";
  backdrop.hidden = false;
  modal.hidden = false;
  document.body.classList.add("modal-open");
  if (isValidCoordinate(saved.latitude, saved.longitude)) pendingLocation = {...saved};
  if (isValidCoordinate(point?.latitude,point?.longitude)) {
    pendingLocation = {latitude:point.latitude,longitude:point.longitude,source:"gps"};
    for (const key of ["city","state","district","locality","pincode"]) document.querySelector("#location-"+key).value = "";
  }
  initializeMap().then(() => {
    if (map && pendingLocation?.latitude != null && !selectedMarker)
      showLocationMapPoint(pendingLocation.latitude, pendingLocation.longitude, window.L);
  });
}

export function closeLocationModal() {
  ++choice;
  document.querySelector("#location-modal-backdrop").hidden = true;
  document.querySelector("#location-modal").hidden = true;
  document.body.classList.remove("modal-open");
}

function initializeMap() {
  if (map) {
    requestAnimationFrame(() => map.invalidateSize({ pan: false }));
    return Promise.resolve();
  }
  if (mapInitializationPromise) return mapInitializationPromise;
  mapInitializationPromise = loadLocationMap();
  return mapInitializationPromise.finally(() => {
    mapInitializationPromise = null;
  });
}

async function loadLocationMap() {
  const host = document.querySelector("#location-map");
  if (!host) return;
  clearTimeout(mapFailureTimer);
  mapFailureTimer = setTimeout(() => {
    document.querySelector("#location-map-loading").hidden = true;
    document.querySelector("#location-map-failure").hidden = false;
  }, 10000);
  try {
    const L = await loadLeaflet();
    map = L.map(host, { zoomControl: true, attributionControl: true });
    mapTileLayer = createTileLayer(L);
    mapTileLayer.on("tileload", () => {
      mapTileLoaded = true;
      clearTimeout(mapFailureTimer);
      document.querySelector("#location-map-loading").hidden = true;
      document.querySelector("#location-map-failure").hidden = true;
    });
    mapTileLayer.addTo(map);
    const saved = getSavedLocation();
    const center = isValidCoordinate(pendingLocation?.latitude, pendingLocation?.longitude)
      ? [Number(pendingLocation.latitude), Number(pendingLocation.longitude)]
      : isValidCoordinate(saved.latitude, saved.longitude)
      ? [Number(saved.latitude), Number(saved.longitude)]
      : [27.4955539, 77.6855554];
    map.setView(center, 12);
    map.on("click", async (event) => {
      await selectMapPoint(event.latlng.lat, event.latlng.lng, L);
    });
    addLocationMapControls(L);
    if (isValidCoordinate(pendingLocation?.latitude, pendingLocation?.longitude)) {
      showLocationMapPoint(pendingLocation.latitude, pendingLocation.longitude, L, pendingLocation.accuracy);
    }
    if (window.ResizeObserver) {
      mapResizeObserver = new window.ResizeObserver(() => map?.invalidateSize({ pan: false }));
      mapResizeObserver.observe(host);
    }
  } catch (error) {
    console.error("Could not initialize the location map", error);
    clearTimeout(mapFailureTimer);
    document.querySelector("#location-map-loading").hidden = true;
    document.querySelector("#location-map-failure").hidden = false;
  }

  function addLocationMapControls(L) {
    const Control = L.Control.extend({
      onAdd() {
        const container = L.DomUtil.create("div", "leaflet-bar location-map-controls");
        const fullscreen = L.DomUtil.create("button", "location-map-control", container);
        fullscreen.type = "button";
        fullscreen.setAttribute("aria-label", "Toggle fullscreen");
        fullscreen.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/></svg>';
        const recenter = L.DomUtil.create("button", "location-map-control", container);
        recenter.type = "button";
        recenter.setAttribute("aria-label", "Recenter map");
        recenter.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>';
        L.DomEvent.disableClickPropagation(container);
        fullscreen.addEventListener("click", async () => {
          try {
            if (!document.fullscreenElement) await document.querySelector(".location-map-frame").requestFullscreen();
            else await document.exitFullscreen();
            setTimeout(() => map?.invalidateSize(), 100);
          } catch (error) {
            const status = document.querySelector("#location-status");
            if (status) status.textContent = error.message || "Fullscreen is not available.";
          }
        });
        recenter.addEventListener("click", () => {
          const point = selectedMarker?.getLatLng();
          map.setView(point ? [point.lat, point.lng] : [27.4955539, 77.6855554], point ? 16 : 12);
        });
        return container;
      }
    });
    map.addControl(new Control({ position: "topright" }));
  }
}

async function selectMapPoint(latitude, longitude, L, accuracy) {
  if (!isValidCoordinate(latitude, longitude)) return;
  const current = ++choice;
  for (const key of ["city", "state", "locality", "district", "address-line", "pincode"]) {
    document.querySelector("#location-" + key).value = "";
  }
  latitude = Number(latitude);
  longitude = Number(longitude);
  pendingLocation = { latitude, longitude, accuracy: accuracy || null, source: "map" };
  if (map && L) showLocationMapPoint(latitude, longitude, L, accuracy);
  const status = document.querySelector("#location-status");
  if (status) status.textContent = "Identifying this location...";
  try {
    const reverse = await reverseGeocode(latitude, longitude);
    if (current !== choice) return;
    pendingLocation = { ...reverse, latitude, longitude, accuracy: accuracy || null, source: "map" };
    if (reverse.city) document.querySelector("#location-city").value = reverse.city;
    if (reverse.locality) document.querySelector("#location-locality").value = reverse.locality;
    if (reverse.addressLine) document.querySelector("#location-address-line").value = reverse.addressLine;
    if (reverse.district) document.querySelector("#location-district").value = reverse.district;
    if (reverse.state) document.querySelector("#location-state").value = reverse.state;
    if (reverse.pincode) document.querySelector("#location-pincode").value = reverse.pincode;
    if (status) status.textContent = accuracy
      ? `Location detected successfully. GPS accuracy: about ${Math.round(accuracy)} metres.`
      : "Location selected. Review and confirm to save.";
  } catch (error) {
    if (current !== choice) return;
    console.error("Reverse geocoding failed for the selected location", error);
    pendingLocation = { latitude, longitude, accuracy: accuracy || null, source: "map" };
    if (status) status.textContent = "Could not identify this location. Enter city and PIN code manually.";
  }
}

function showLocationMapPoint(latitude, longitude, L, accuracy) {
  if (!map || !L) return;
  if (selectedMarker) selectedMarker.setLatLng([latitude, longitude]);
  else {
    selectedMarker = L.marker([latitude, longitude], { draggable: true, title: "Selected location" }).addTo(map);
    selectedMarker.on("dragend", async () => {
      const point = selectedMarker.getLatLng();
      await selectMapPoint(point.lat, point.lng, L);
    });
  }
  if (accuracyCircle) accuracyCircle.remove();
  if (accuracy && accuracy > 0) {
    accuracyCircle = L.circle([latitude, longitude], {
      radius: accuracy,
      color: "#155eef",
      fillColor: "#155eef",
      fillOpacity: 0.12
    }).addTo(map);
  }
  map.setView([latitude, longitude], 16);
}

export function initLocationModal() {
  ensureModalMarkup();
  if (!modalTriggersBound) {
    document.addEventListener("click", (event) => {
      if (event.target.closest("#hero-location-trigger, #nav-location-trigger, #customer-location, #worker-location-picker")) {
        openLocationModal();
      }
    });
    modalTriggersBound = true;
  }
  document.querySelector("#close-location-modal")?.addEventListener("click", closeLocationModal);
  document.querySelector("#location-map-retry")?.addEventListener("click", async () => {
    document.querySelector("#location-map-failure").hidden = true;
    document.querySelector("#location-map-loading").hidden = false;
    mapTileLoaded = false;
    clearTimeout(mapFailureTimer);
    if (mapTileLayer) {
      mapTileLayer.redraw();
      mapFailureTimer = setTimeout(() => {
        if (!mapTileLoaded) {
          document.querySelector("#location-map-loading").hidden = true;
          document.querySelector("#location-map-failure").hidden = false;
        }
      }, 10000);
    } else {
      const wasInitializing = Boolean(mapInitializationPromise);
      await initializeMap();
      if (wasInitializing && !map) await initializeMap();
    }
  });
  document.querySelector("#location-modal-backdrop")?.addEventListener("click", closeLocationModal);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeLocationModal();
  });
  const form = document.querySelector("#location-form");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const city = document.querySelector("#location-city").value.trim();
    const locality = document.querySelector("#location-locality").value.trim();
    const pincode = document.querySelector("#location-pincode").value.trim();
    const status = document.querySelector("#location-status");
    if (!city && !(document.querySelector("#worker-filter-form") && isValidCoordinate(pendingLocation?.latitude, pendingLocation?.longitude))) {
      if (status) status.textContent = "Please enter a city.";
      return;
    }
    if (pincode && !/^[1-9][0-9]{5}$/.test(pincode)) {
      if (status) status.textContent = "Enter a valid six-digit PIN code.";
      return;
    }
    const location = saveLocation({
      city,
      locality,
      pincode,
      district: document.querySelector("#location-district").value.trim(),
      state: document.querySelector("#location-state").value.trim(),
      latitude: pendingLocation?.latitude,
      longitude: pendingLocation?.longitude,
      source: pendingLocation?.source || "manual"
    });
    document.dispatchEvent(new CustomEvent("kaam-location-picked", {
      detail: { ...location, addressLine: document.querySelector("#location-address-line").value.trim() }
    }));
    updateLocationLabels(location);
    closeLocationModal();
  });

  document.querySelector("#use-current-location")?.addEventListener("click", async () => {
    const status = document.querySelector("#location-status");
    if (!window.isSecureContext) {
      if (status) status.textContent = "Location requires a secure HTTPS or localhost connection.";
      return;
    }
    if (!navigator.geolocation) {
      if (status) status.textContent = "Location services are not supported in this browser.";
      return;
    }
    if (status) status.textContent = "Requesting location permission...";
    const gpsRequest = ++choice;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (gpsRequest !== choice) return;
        if (position.coords.accuracy > 1000 && status) status.textContent = "Low accuracy location detected. Please adjust the pin.";
        void selectMapPoint(position.coords.latitude, position.coords.longitude, window.L, position.coords.accuracy);
        if (!map) void initializeMap();
      },
      (error) => {
        if (gpsRequest !== choice || !status) return;
        if (error.code === error.PERMISSION_DENIED) status.textContent = "Permission denied. Enter your location manually.";
        else if (error.code === error.TIMEOUT) status.textContent = "Location request timed out. Try again or enter manually.";
        else status.textContent = "Location unavailable. Enter it manually.";
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });

  const searchButton = document.querySelector("#location-search-submit");
  const runSearch = async () => {
    const request = ++searchRequest;
    const query = document.querySelector("#location-search").value.trim();
    const container = document.querySelector("#location-search-results");
    if (!container) return;
    container.replaceChildren();
    if (query.length < 3) return;
    try {
      const results = await searchLocation(query);
      if (request !== searchRequest) return;
      results.forEach((result) => {
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "listitem");
        button.textContent = result.name;
        button.addEventListener("click", async () => {
          ++choice; pendingLocation = { ...result, source: "search" };
          document.querySelector("#location-address-line").value = result.addressLine || "";
          document.querySelector("#location-city").value = result.city || "";
          document.querySelector("#location-locality").value = result.locality || "";
          document.querySelector("#location-district").value = result.district || "";
          document.querySelector("#location-state").value = result.state || "";
          document.querySelector("#location-pincode").value = result.pincode || "";
          await selectMapPoint(result.latitude, result.longitude, window.L);
          container.replaceChildren();
        });
        container.appendChild(button);
      });
      const status = document.querySelector("#location-status");
      if (status) status.textContent = results.length ? "Search results found. Select a location to continue." : "No matching locations found.";
    } catch (error) {
      const status = document.querySelector("#location-status");
      if (status) status.textContent = error.message;
    }
  };
  searchButton?.addEventListener("click", runSearch);
  document.querySelector("#location-search")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      runSearch();
    }
  });

  document.querySelectorAll("[data-location-quick]").forEach((button) => {
    button.addEventListener("click", () => {
      ++choice; pendingLocation = null;
      document.querySelector("#location-city").value = "Mathura";
      document.querySelector("#location-locality").value = button.dataset.locationQuick;
      document.querySelector("#location-address-line").value = "";
      document.querySelector("#location-pincode").value = "";
    });
  });

  const saved = getSavedLocation();
  updateLocationLabels(saved);
  let listVersion = 0;
  function reloadAddresses() {
    const version = ++listVersion;
    getCurrentUser().then(async (user) => {
    if (!user) return;
    const addresses = await     getAddresses(user.id).catch(() => []);
    const host = document.querySelector("#saved-location-list");
    if (!host || version !== listVersion) return;
    host.replaceChildren();
    if (!addresses.length) return;
    addresses.slice(0, 5).forEach((address) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = `${address.address_line}, ${address.city}${address.is_default ? " (Default)" : ""}`;
      button.addEventListener("click", () => {
        ++choice; pendingLocation = {
          city: address.city,
          locality: address.landmark || "",
          pincode: address.pincode,
          state: address.state,
          latitude: address.latitude != null ? Number(address.latitude) : null,
          longitude: address.longitude != null ? Number(address.longitude) : null,
          source: "saved-address"
        };
        document.querySelector("#location-city").value = address.city;
        document.querySelector("#location-locality").value = address.landmark || "";
        document.querySelector("#location-address-line").value = address.address_line || "";
        document.querySelector("#location-state").value = address.state || "";
        document.querySelector("#location-pincode").value = address.pincode;
        if (address.latitude != null && address.longitude != null) {
          void selectMapPoint(Number(address.latitude), Number(address.longitude), window.L);
        }
      });
      host.appendChild(button);
    });
    }).catch(() => {});
  }
  window.addEventListener("kc-address-list-changed", reloadAddresses);
  reloadAddresses();
  window.addEventListener("kaam-location-change", (event) => updateLocationLabels(event.detail));
}

export function updateLocationLabels(location) {
  const hero = document.querySelector("#hero-location-label");
  const nav = document.querySelector("#nav-location-label");
  const customer = document.querySelector("#customer-location span");
  if (hero) hero.textContent = location.city || "Choose location";
  if (nav) nav.textContent = formatLocation(location);
  if (customer) customer.textContent = formatLocation(location);
}
