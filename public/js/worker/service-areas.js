import { requireRole } from "../auth/auth-guard.js";
import { handleLogout } from "../auth/logout.js";
import { getOwnProfile } from "../services/user-service.js";
import { getNotifications } from "../services/notification-service.js";
import { getOwnWorkerProfile, updateWorkerProfile } from "../services/worker-service.js";
import { requireSupabase } from "../auth/session.js";
import { renderWorkerSidebar } from "../components/worker-sidebar.js";
import { renderWorkerNavbar } from "../components/worker-navbar.js";
import { showToast } from "../components/toast.js";
import { loadLeaflet, createTileLayer } from "../services/map-service.js";
import { reverseGeocode, searchLocation } from "../services/geocoding-service.js";
import { isValidCoordinate } from "../utils/coordinates.js";
import { buildServiceAreaValues, isServiceAreaReady } from "../utils/service-area.js";
import { getLanguage } from "../utils/i18n.js?v=2";

const text = {
  en: {
    detected: "Location detected successfully.",
    denied: "Location permission was denied. Choose a point on the map or search for an area.",
    timeout: "Location request timed out. Try again or choose a point on the map.",
    unavailable: "Your current location is unavailable. Choose a point on the map or search for an area.",
    insecure: "Location access requires HTTPS or localhost.",
    unsupported: "Location services are not supported by this browser.",
    locating: "Requesting your current location…",
    identifying: "Finding the address for this point…",
    geocodeError: "Coordinates selected, but the address could not be identified. Enter the address fields manually.",
    mapSelect: "Map selection is on. Click the map or drag the marker to choose a centre.",
    searchError: "Location search is temporarily unavailable. Please try again.",
    searchEmpty: "No matching locations found. Try a city, locality, or PIN code.",
    mapError: "The map could not load. Check your connection and try again.",
    mapSuccess: "Map loaded. Select a suitable service-area centre.",
    noSelection: "No location selected yet.",
    location: "Location",
    accuracy: "GPS accuracy: about {meters} metres.",
    confirmed: "Location confirmed. Review the details, then save your working area.",
    saved: "Service area saved.",
    saveError: "Could not save service area.",
    radiusSaved: "Service radius saved.",
    radiusError: "Could not save service radius.",
    loaded: "Could not load working areas.",
    empty: "No working areas added yet.",
    edit: "Edit",
    remove: "Remove",
    editTitle: "Edit service area",
    removed: "Service area removed.",
    removeError: "Could not remove service area.",
    confirmFirst: "Select and confirm a location before saving.",
    cityRequired: "Enter a city before confirming this location.",
    pincodeError: "Enter a valid six-digit Indian PIN code.",
    searching: "Searching locations…",
    loading: "Loading map…",
    retry: "Retry map",
    mapFailure: "The map could not load. Check your connection and try again.",
    profileMissing: "Your worker profile could not be found. Complete your worker profile before adding service areas.",
    localityRequired: "Enter a locality before saving this service area.",
    pincodeRequired: "Enter a valid six-digit Indian PIN code.",
  },
  hi: {
    detected: "स्थान सफलतापूर्वक मिल गया।",
    denied: "स्थान की अनुमति नहीं मिली। नक्शे पर बिंदु चुनें या क्षेत्र खोजें।",
    timeout: "स्थान अनुरोध का समय समाप्त हुआ। फिर कोशिश करें या नक्शे पर बिंदु चुनें।",
    unavailable: "वर्तमान स्थान उपलब्ध नहीं है। नक्शे पर बिंदु चुनें या क्षेत्र खोजें।",
    insecure: "स्थान सेवा के लिए HTTPS या localhost आवश्यक है।",
    unsupported: "इस ब्राउज़र में स्थान सेवा उपलब्ध नहीं है।",
    locating: "आपका वर्तमान स्थान खोज रहे हैं…",
    identifying: "इस बिंदु का पता खोज रहे हैं…",
    geocodeError: "निर्देशांक चुने गए, लेकिन पता नहीं मिला। पता फ़ील्ड स्वयं भरें।",
    mapSelect: "नक्शा चयन चालू है। केंद्र चुनने के लिए नक्शे पर क्लिक करें या मार्कर खींचें।",
    searchError: "स्थान खोज अस्थायी रूप से उपलब्ध नहीं है। फिर कोशिश करें।",
    searchEmpty: "मेल खाता स्थान नहीं मिला। शहर, इलाका या पिनकोड आज़माएँ।",
    mapError: "नक्शा लोड नहीं हो सका। कनेक्शन जाँचकर फिर कोशिश करें।",
    mapSuccess: "नक्शा लोड हो गया। सेवा क्षेत्र का उपयुक्त केंद्र चुनें।",
    noSelection: "अभी कोई स्थान नहीं चुना गया।",
    location: "स्थान",
    accuracy: "GPS सटीकता: लगभग {meters} मीटर।",
    confirmed: "स्थान की पुष्टि हो गई। विवरण जाँचें और फिर कार्य क्षेत्र सेव करें।",
    saved: "सेवा क्षेत्र सेव हो गया।",
    saveError: "सेवा क्षेत्र सेव नहीं हो सका।",
    radiusSaved: "सेवा त्रिज्या सेव हो गई।",
    radiusError: "सेवा त्रिज्या सेव नहीं हो सकी।",
    loaded: "कार्य क्षेत्र लोड नहीं हो सके।",
    empty: "अभी कोई कार्य क्षेत्र नहीं जोड़ा गया।",
    edit: "बदलें",
    remove: "हटाएँ",
    editTitle: "सेवा क्षेत्र बदलें",
    removed: "सेवा क्षेत्र हटाया गया।",
    removeError: "सेवा क्षेत्र हटाया नहीं जा सका।",
    confirmFirst: "सेव करने से पहले स्थान चुनकर पुष्टि करें।",
    cityRequired: "स्थान की पुष्टि से पहले शहर दर्ज करें।",
    pincodeError: "भारत का छह अंकों का सही पिनकोड दर्ज करें।",
    searching: "स्थान खोज रहे हैं…",
    loading: "नक्शा लोड हो रहा है…",
    retry: "नक्शा फिर लोड करें",
    mapFailure: "नक्शा लोड नहीं हो सका। कनेक्शन जाँचकर फिर कोशिश करें।",
    profileMissing: "आपकी कामगार प्रोफ़ाइल नहीं मिली। सेवा क्षेत्र जोड़ने से पहले प्रोफ़ाइल पूरी करें।",
    localityRequired: "सेवा क्षेत्र सेव करने से पहले इलाका दर्ज करें।",
    pincodeRequired: "भारत का छह अंकों का सही पिनकोड दर्ज करें।",
  }
};

let areaMap;
let leaflet;
let tileLayer;
let selectedMarker;
let radiusCircle;
let accuracyCircle;
let selectedPoint = null;
let locationConfirmed = false;
let editingAreaId = null;
let tileLoaded = false;
let reverseRequest = 0;
let areaSearchRequest = 0;
let mapFailureTimer;
let resizeObserver;
let mapInitializationPromise;
let activeWorker;
let areaRequest = 0;
let savingArea = false;

bindControls();
void initMap();
void start();

function message(key, values = {}) {
  let result = text[getLanguage()][key] || text.en[key];
  Object.entries(values).forEach(([name, value]) => {
    result = result.replace(`{${name}}`, String(value));
  });
  return result;
}

async function start() {
  try {
    const auth = await requireRole(["worker"]);
    if (auth) await initialize(auth);
  } catch (error) {
    console.error("Could not initialize the service-area page", error);
    showToast(error.message || "Could not initialize service areas.", "error");
  }
}

async function initialize(auth) {
  renderWorkerSidebar("areas");
  const worker = await getOwnWorkerProfile(auth.user.id);
  const [profile, notifications] = await Promise.all([
    getOwnProfile(auth.user.id).catch((error) => {
      console.error("Could not load the user profile for the service-area header", error);
      return null;
    }),
    getNotifications(auth.user.id).catch((error) => {
      console.error("Could not load service-area notifications", error);
      return [];
    })
  ]);
  if (!worker) {
    showToast(message("profileMissing"), "error");
    document.querySelector("#area-list").textContent = message("profileMissing");
    return;
  }
  activeWorker = worker;
  renderWorkerNavbar(profile?.full_name || worker.display_name, worker, notifications.filter((item) => !item.is_read).length);
  document.querySelector("#worker-logout")?.addEventListener("click", handleLogout);
  document.querySelector("#worker-menu-button")?.addEventListener("click", () => {
    requestAnimationFrame(invalidateMapSize);
  });
  document.querySelector("#area-radius").value = worker.service_radius_km || 10;
  updateRadiusLabel(Number(worker.service_radius_km || 10));
  updateSaveEligibility();
  void loadAreas(worker);
}

function bindControls() {
  document.querySelector("#area-radius").addEventListener("input", (event) => {
    updateRadiusLabel(Number(event.target.value));
    updateRadiusPreview(Number(event.target.value));
    updateSaveEligibility();
  });
  document.querySelector("#area-form").addEventListener("input", updateSaveEligibility);
  document.querySelector("#area-form").addEventListener("submit", (event) => saveArea(event, activeWorker));
  document.querySelector("#confirm-area-location").addEventListener("click", confirmLocation);
  document.querySelector("#select-map-location").addEventListener("click", toggleMapSelection);
  document.querySelector("#use-current-location").addEventListener("click", useCurrentLocation);
  document.querySelector("#area-search-form").addEventListener("submit", searchAreas);
  document.querySelector("#retry-area-map").addEventListener("click", retryMap);
  document.querySelector("#view-area-coverage").addEventListener("click", viewCoverage);
  window.addEventListener("resize", invalidateMapSize);
  const mapHost = document.querySelector("#worker-area-map");
  if (window.ResizeObserver) {
    resizeObserver = new window.ResizeObserver(invalidateMapSize);
    resizeObserver.observe(mapHost);
  }
  window.addEventListener("kaam-language-change", () => {
    document.querySelector("#area-selection-summary").textContent = selectedPoint ? locationSummary() : message("noSelection");
    if (activeWorker) {
      document.querySelector("#area-map-status").textContent = message(locationConfirmed ? "confirmed" : "mapSuccess");
      void loadAreas(activeWorker);
    }
  });
}

async function initMap() {
  if (areaMap) {
    invalidateMapSize();
    return;
  }
  if (mapInitializationPromise) return mapInitializationPromise;
  mapInitializationPromise = initializeMap();
  try {
    await mapInitializationPromise;
  } finally {
    mapInitializationPromise = null;
  }
}

async function initializeMap() {
  const host = document.querySelector("#worker-area-map");
  clearTimeout(mapFailureTimer);
  showMapLoading(true);
  tileLoaded = false;
  mapFailureTimer = setTimeout(() => {
    if (!tileLoaded) showMapFailure();
  }, 10000);
  try {
    leaflet = await loadLeaflet();
    if (areaMap) {
      invalidateMapSize();
      return;
    }
    areaMap = leaflet.map(host, { zoomControl: true, attributionControl: true });
    tileLayer = createTileLayer(leaflet);
    tileLayer.on("tileload", () => {
      tileLoaded = true;
      clearTimeout(mapFailureTimer);
      document.querySelector("#area-map-failure").hidden = true;
      showMapLoading(false);
      if (!selectedPoint) setMapStatus(message("mapSuccess"));
    });
    tileLayer.on("tileerror", () => {
      if (!tileLoaded) setMapStatus(message("mapError"));
    });
    tileLayer.addTo(areaMap);
    areaMap.setView([27.4955539, 77.6855554], 12);
    areaMap.on("click", (event) => {
      if (!document.querySelector("#select-map-location").classList.contains("active")) return;
      void selectPoint(event.latlng.lat, event.latlng.lng);
    });
    addMapControls();
    if (selectedPoint) renderSelectedPoint();
    else updateRadiusPreview(Number(document.querySelector("#area-radius").value));
    requestAnimationFrame(invalidateMapSize);
    setTimeout(invalidateMapSize, 250);
  } catch (error) {
    console.error("Could not initialize the service-area map", error);
    clearTimeout(mapFailureTimer);
    showMapFailure();
  }
}

function addMapControls() {
  const Control = leaflet.Control.extend({
    onAdd() {
      const container = leaflet.DomUtil.create("div", "leaflet-bar area-map-controls");
      const fullscreen = leaflet.DomUtil.create("button", "area-map-control", container);
      fullscreen.type = "button";
      fullscreen.title = "Toggle fullscreen";
      fullscreen.setAttribute("aria-label", "Toggle fullscreen");
      fullscreen.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/></svg>';
      const recenter = leaflet.DomUtil.create("button", "area-map-control", container);
      recenter.type = "button";
      recenter.title = "Recenter map";
      recenter.setAttribute("aria-label", "Recenter map");
      recenter.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>';
      leaflet.DomEvent.disableClickPropagation(container);
      fullscreen.addEventListener("click", async () => {
        try {
          if (!document.fullscreenElement) await document.querySelector(".area-map-frame").requestFullscreen();
          else await document.exitFullscreen();
        } catch (error) {
          setMapStatus(error.message || "Fullscreen is not available in this browser.");
        }
        setTimeout(invalidateMapSize, 100);
      });
      recenter.addEventListener("click", () => {
        const point = selectedPoint || { latitude: 27.4955539, longitude: 77.6855554 };
        areaMap.setView([point.latitude, point.longitude], selectedPoint ? Math.max(16, areaMap.getZoom()) : 12);
      });
      return container;
    }
  });
  areaMap.addControl(new Control({ position: "topright" }));
  document.addEventListener("fullscreenchange", invalidateMapSize);
}

function invalidateMapSize() {
  if (areaMap && document.querySelector("#worker-area-map").getBoundingClientRect().width > 0) {
    areaMap.invalidateSize({ pan: false });
  }
}

async function useCurrentLocation() {
  if (!window.isSecureContext) return setMapStatus(message("insecure"));
  if (!navigator.geolocation) return setMapStatus(message("unsupported"));
  setMapStatus(message("locating"));
  try {
    const position = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0
      });
    });
    const geocoded = await selectPoint(
      position.coords.latitude,
      position.coords.longitude,
      position.coords.accuracy,
      16
    );
    if (geocoded) setMapStatus(message("detected"));
  } catch (error) {
    console.error("Could not detect the current location", error);
    const key = error.code === error.PERMISSION_DENIED ? "denied" : error.code === error.TIMEOUT ? "timeout" : "unavailable";
    setMapStatus(message(key));
  }
}

async function toggleMapSelection() {
  const button = document.querySelector("#select-map-location");
  button.classList.add("active");
  button.setAttribute("aria-pressed", "true");
  document.querySelector(".area-map-frame").scrollIntoView({block:"center", behavior:"smooth"});
  if (!document.querySelector("#area-map-failure").hidden) await retryMap();
  else await initMap();
  if (!areaMap) return;
  requestAnimationFrame(invalidateMapSize);
  setMapStatus(message("mapSelect"));
}

async function searchAreas(event) {
  event.preventDefault();
  const query = document.querySelector("#area-search").value.trim();
  const request = ++areaSearchRequest;
  const resultsHost = document.querySelector("#area-search-results");
  resultsHost.replaceChildren();
  if (query.length < 3) return setMapStatus(message("searchEmpty"));
  setMapStatus(message("searching"));
  try {
    const results = await searchLocation(query);
    if (request !== areaSearchRequest) return;
    if (!results.length) return setMapStatus(message("searchEmpty"));
    results.forEach((result) => {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "listitem");
      button.textContent = result.name;
      button.addEventListener("click", async () => {
        document.querySelector("#area-city").value = result.city || "";
        document.querySelector("#area-locality").value = result.locality || "";
        document.querySelector("#area-pincode").value = result.pincode || "";
        await selectPoint(result.latitude, result.longitude, null, 16, true);
        resultsHost.replaceChildren();
        updateSaveEligibility();
      });
      resultsHost.appendChild(button);
    });
    setMapStatus("");
  } catch (error) {
    if (request !== areaSearchRequest) return;
    console.error("Location search failed", error);
    setMapStatus(message("searchError"));
  }
}

async function selectPoint(latitude, longitude, accuracy = null, zoom = 16, preserveAddress = false) {
  if (!isValidCoordinate(latitude, longitude)) return false;
  selectedPoint = { latitude: Number(latitude), longitude: Number(longitude) };
  locationConfirmed = false;
  document.querySelector("#area-latitude").value = selectedPoint.latitude.toFixed(6);
  document.querySelector("#area-longitude").value = selectedPoint.longitude.toFixed(6);
  document.querySelector("#confirm-area-location").disabled = false;
  document.querySelector("#area-accuracy").hidden = !accuracy;
  if (accuracy) {
    document.querySelector("#area-accuracy").textContent = message("accuracy", { meters: Math.round(accuracy) });
  }
  if (!preserveAddress) {
    ["city", "locality", "pincode"].forEach((field) => {
      document.querySelector(`#area-${field}`).value = "";
    });
  }
  renderSelectedPoint(zoom, accuracy);
  document.querySelector("#area-selection-summary").textContent = locationSummary();
  updateSaveEligibility();
  setMapStatus(message("identifying"));
  const request = ++reverseRequest;
  try {
    const result = await reverseGeocode(selectedPoint.latitude, selectedPoint.longitude);
    if (request !== reverseRequest) return false;
    if (result.city) document.querySelector("#area-city").value = result.city;
    if (result.locality) document.querySelector("#area-locality").value = result.locality;
    if (result.pincode) document.querySelector("#area-pincode").value = result.pincode;
    document.querySelector("#area-selection-summary").textContent = locationSummary(result.name);
    setMapStatus(accuracy ? message("detected") : message("mapSuccess"));
    updateSaveEligibility();
    return true;
  } catch (error) {
    if (request !== reverseRequest) return false;
    console.error("Reverse geocoding failed", error);
    setMapStatus(message("geocodeError"));
    updateSaveEligibility();
    return false;
  }
}

function confirmLocation() {
  const city = document.querySelector("#area-city").value.trim();
  const locality = document.querySelector("#area-locality").value.trim();
  const pincode = document.querySelector("#area-pincode").value.trim();
  if (!city) return setMapStatus(message("cityRequired"));
  if (!locality) return setMapStatus(message("localityRequired"));
  if (!/^[1-9][0-9]{5}$/.test(pincode)) return setMapStatus(message("pincodeRequired"));
  if (!isValidCoordinate(selectedPoint?.latitude, selectedPoint?.longitude)) return setMapStatus(message("confirmFirst"));
  locationConfirmed = true;
  updateSaveEligibility();
  document.querySelector("#area-selection-summary").textContent = locationSummary();
  setMapStatus(message("confirmed"));
}

async function saveArea(event, worker) {
  event.preventDefault();
  if (!worker) {
    showToast(message("profileMissing"), "error");
    return;
  }
  const city = document.querySelector("#area-city").value.trim();
  const locality = document.querySelector("#area-locality").value.trim();
  const pincode = document.querySelector("#area-pincode").value.trim();
  if (!city) return showToast(message("cityRequired"), "error");
  if (!locality) return showToast(message("localityRequired"), "error");
  if (!/^[1-9][0-9]{5}$/.test(pincode)) return showToast(message("pincodeRequired"), "error");
  if (selectedPoint && !locationConfirmed) {
    showToast(message("confirmFirst"), "error");
    return;
  }
  const radius = Number(document.querySelector("#area-radius").value);
  const values = buildServiceAreaValues({
    city,
    locality,
    pincode,
    latitude: locationConfirmed ? selectedPoint?.latitude : null,
    longitude: locationConfirmed ? selectedPoint?.longitude : null
  });
  savingArea = true;
  updateSaveEligibility();
  try {
    const client = requireSupabase();
    const result = editingAreaId
      ? await client.from("worker_service_areas").update(values).eq("id", editingAreaId).eq("worker_id", worker.id)
        .select("id,worker_id,city,locality,pincode,latitude,longitude").single()
      : await client.from("worker_service_areas").insert({ ...values, worker_id: worker.id })
        .select("id,worker_id,city,locality,pincode,latitude,longitude").single();
    if (result.error) throw result.error;
    const saved = result.data;
    const storedLatitude = saved?.latitude == null ? null : Number(saved.latitude);
    const storedLongitude = saved?.longitude == null ? null : Number(saved.longitude);
    if (!saved?.id || saved.worker_id !== worker.id ||
      saved.city !== values.city || saved.locality !== values.locality || saved.pincode !== values.pincode ||
      storedLatitude !== values.latitude || storedLongitude !== values.longitude) {
      throw new Error("The saved service area could not be verified.");
    }
    editingAreaId = saved.id;
    let updatedWorker;
    try {
      updatedWorker = await updateWorkerProfile(worker.id, { service_radius_km: radius });
    } catch (error) {
      throw new Error(`Service area saved, but service radius update failed: ${error.message}`);
    }
    if (!updatedWorker || Number(updatedWorker.service_radius_km) !== radius) {
      throw new Error("The service area was saved, but the service radius could not be verified.");
    }
    worker.service_radius_km = radius;
    await loadAreas(worker);
    resetAreaForm(worker);
    showToast(message("saved"));
  } catch (error) {
    console.error("Could not save service area", error);
    showToast(error.message || message("saveError"), "error");
    await loadAreas(worker);
  } finally {
    savingArea = false;
    updateSaveEligibility();
  }
}

function updateRadiusLabel(radius) {
  document.querySelector("#area-radius-label").textContent = `${radius} km`;
}

function updateRadiusPreview(radiusKm) {
  if (!areaMap || !leaflet) return;
  if (radiusCircle) radiusCircle.remove();
  if (!selectedPoint) {
    radiusCircle = null;
    return;
  }
  radiusCircle = leaflet.circle([selectedPoint.latitude, selectedPoint.longitude], {
    radius: radiusKm * 1000,
    color: "#1648D8",
    fillColor: "#1648D8",
    fillOpacity: 0.12,
    weight: 2
  }).addTo(areaMap);
}

function renderSelectedPoint(zoom = 16, accuracy = null) {
  if (!areaMap || !leaflet || !selectedPoint) return;
  areaMap.setView([selectedPoint.latitude, selectedPoint.longitude], zoom);
  if (!selectedMarker) {
    selectedMarker = leaflet.marker([selectedPoint.latitude, selectedPoint.longitude], {
      draggable: true,
      title: "Service-area centre"
    }).addTo(areaMap);
    selectedMarker.on("dragend", () => {
      const point = selectedMarker.getLatLng();
      void selectPoint(point.lat, point.lng);
    });
  } else {
    selectedMarker.setLatLng([selectedPoint.latitude, selectedPoint.longitude]);
  }
  if (accuracyCircle) {
    accuracyCircle.remove();
    accuracyCircle = null;
  }
  if (accuracy) {
    accuracyCircle = leaflet.circle([selectedPoint.latitude, selectedPoint.longitude], {
      radius: accuracy,
      color: "#1648D8",
      fillColor: "#1648D8",
      fillOpacity: 0.08,
      weight: 1
    }).addTo(areaMap);
  }
  updateRadiusPreview(Number(document.querySelector("#area-radius").value));
}

function updateSaveEligibility() {
  const latitude = selectedPoint?.latitude;
  const longitude = selectedPoint?.longitude;
  document.querySelector("#confirm-area-location").disabled = !isValidCoordinate(latitude, longitude);
  document.querySelector("#save-area").disabled = savingArea || !activeWorker || !isServiceAreaReady({
    city: document.querySelector("#area-city").value,
    locality: document.querySelector("#area-locality").value,
    pincode: document.querySelector("#area-pincode").value,
    latitude,
    longitude,
    locationConfirmed
  });
}

function viewCoverage() {
  if (!areaMap || !radiusCircle) return;
  areaMap.fitBounds(radiusCircle.getBounds(), { padding: [24, 24], maxZoom: 15 });
}

async function retryMap() {
  document.querySelector("#area-map-failure").hidden = true;
  showMapLoading(true);
  tileLoaded = false;
  if (tileLayer) {
    tileLayer.redraw();
    clearTimeout(mapFailureTimer);
    mapFailureTimer = setTimeout(() => {
      if (!tileLoaded) showMapFailure();
    }, 10000);
    invalidateMapSize();
    return;
  }
  const wasInitializing = Boolean(mapInitializationPromise);
  await initMap();
  if (wasInitializing && !areaMap) await initMap();
}

function showMapLoading(show) {
  document.querySelector("#area-map-loading").hidden = !show;
  if (show) document.querySelector("#area-map-failure").hidden = true;
}

function showMapFailure() {
  showMapLoading(false);
  document.querySelector("#area-map-failure").hidden = false;
  setMapStatus(message("mapError"));
}

function setMapStatus(value) {
  document.querySelector("#area-map-status").textContent = value;
}

function locationSummary(name) {
  const address = [document.querySelector("#area-locality").value, document.querySelector("#area-city").value].filter(Boolean).join(", ");
  const point = selectedPoint;
  const coords = point ? `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}` : "";
  return [name || address || message("location"), coords].filter(Boolean).join(" · ");
}

async function loadAreas(worker) {
  const host = document.querySelector("#area-list");
  const request = ++areaRequest;
  try {
    const { data, error } = await requireSupabase()
      .from("worker_service_areas")
      .select("id,worker_id,city,locality,pincode,latitude,longitude")
      .eq("worker_id", worker.id)
      .order("city");
    if (error) throw error;
    if (request !== areaRequest) return;
    if (!data?.length) {
      host.innerHTML = `<div class="worker-empty">${message("empty")}</div>`;
      return;
    }
    host.innerHTML = data.map((area) => `<article class="worker-list-item" data-id="${escapeText(area.id)}"><div><strong>${escapeText(area.city)}</strong><p>${escapeText(area.locality || "")}${area.pincode ? ` · ${escapeText(area.pincode)}` : ""} · ${worker.service_radius_km || 10} km</p></div><div class="area-list-actions"><button type="button" class="btn" data-edit>${message("edit")}</button><button type="button" class="btn" data-remove>${message("remove")}</button></div></article>`).join("");
    host.querySelectorAll("[data-edit]").forEach((button) => button.addEventListener("click", () => editArea(data.find((area) => area.id === button.closest("[data-id]").dataset.id), worker)));
    host.querySelectorAll("[data-remove]").forEach((button) => button.addEventListener("click", async () => {
      const item = button.closest("[data-id]");
      if (!confirm(`${message("remove")}?`)) return;
      item.remove();
      button.disabled = true;
      await removeArea(item.dataset.id, item, worker);
    }));
  } catch (error) {
    console.error("Could not load service areas", error);
    if (request === areaRequest) {
      host.textContent = error.message || message("loaded");
      showToast(error.message || message("loaded"), "error");
    }
  }
}

async function removeArea(areaId, item, worker) {
  const removeButton = item.querySelector("[data-remove]");
  try {
    const { data, error } = await requireSupabase()
      .from("worker_service_areas")
      .delete()
      .eq("id", areaId)
      .eq("worker_id", worker.id)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data || data.id !== areaId) throw new Error("The service area could not be found or removed.");
    showToast(message("removed"));
    await loadAreas(worker);
  } catch (error) {
    console.error("Could not remove service area", error);
    if (!item.isConnected) document.querySelector("#area-list").appendChild(item);
    showToast(error.message || message("removeError"), "error");
    await loadAreas(worker);
  } finally {
    if (removeButton?.isConnected) removeButton.disabled = false;
  }
}

function editArea(area, worker) {
  if (!area) return;
  editingAreaId = area.id;
  document.querySelector("#area-city").value = area.city || "";
  document.querySelector("#area-locality").value = area.locality || "";
  document.querySelector("#area-pincode").value = area.pincode || "";
  document.querySelector("#area-radius").value = worker.service_radius_km || 10;
  updateRadiusLabel(Number(document.querySelector("#area-radius").value));
  if (isValidCoordinate(area.latitude, area.longitude)) {
    selectedPoint = { latitude: Number(area.latitude), longitude: Number(area.longitude) };
    locationConfirmed = true;
    document.querySelector("#area-latitude").value = selectedPoint.latitude.toFixed(6);
    document.querySelector("#area-longitude").value = selectedPoint.longitude.toFixed(6);
    renderSelectedPoint();
    document.querySelector("#area-selection-summary").textContent = locationSummary();
  } else {
    clearSelectedPoint();
  }
  updateSaveEligibility();
  document.querySelector("#area-form").scrollIntoView({ behavior: "smooth", block: "center" });
  setMapStatus(message("editTitle"));
}

function clearSelectedPoint() {
  selectedPoint = null;
  locationConfirmed = false;
  if (selectedMarker) {
    selectedMarker.remove();
    selectedMarker = null;
  }
  if (accuracyCircle) {
    accuracyCircle.remove();
    accuracyCircle = null;
  }
  document.querySelector("#area-latitude").value = "";
  document.querySelector("#area-longitude").value = "";
  document.querySelector("#area-accuracy").hidden = true;
  document.querySelector("#confirm-area-location").disabled = true;
  document.querySelector("#area-selection-summary").textContent = message("noSelection");
  updateRadiusPreview(Number(document.querySelector("#area-radius").value));
  updateSaveEligibility();
}

function resetAreaForm(worker) {
  editingAreaId = null;
  document.querySelector("#area-form").reset();
  document.querySelector("#area-city").value = "Mathura";
  const radius = worker?.service_radius_km || 10;
  document.querySelector("#area-radius").value = radius;
  updateRadiusLabel(Number(radius));
  document.querySelector("#area-search-form").reset();
  document.querySelector("#area-search-results").replaceChildren();
  document.querySelector("#select-map-location").classList.remove("active");
  document.querySelector("#select-map-location").setAttribute("aria-pressed", "false");
  clearSelectedPoint();
}

function escapeText(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[char]));
}

window.addEventListener("pagehide", () => {
  clearTimeout(mapFailureTimer);
  resizeObserver?.disconnect();
});
