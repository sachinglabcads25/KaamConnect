import { isValidCoordinate } from "../utils/coordinates.js";

export const LOCATION_STORAGE_KEY = "kaam-location";

export function getSavedLocation() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCATION_STORAGE_KEY));
    if (saved && typeof saved.city === "string") return saved;
  } catch (_) {}
  return {
    city: "",
    locality: "",
    pincode: "",
    state: "",
    latitude: null,
    longitude: null
  };
}

export function saveLocation(location) {
  const hasCoordinates =
    location.latitude !== null && location.latitude !== undefined && location.latitude !== "" &&
    location.longitude !== null && location.longitude !== undefined && location.longitude !== "" &&
    isValidCoordinate(location.latitude, location.longitude);
  const cleaned = {
    city: String(location.city || "").trim(),
    locality: String(location.locality || "").trim(),
    district: String(location.district || "").trim(),
    pincode: String(location.pincode || "").trim(),
    state: String(location.state || "").trim(),
    latitude: hasCoordinates ? Number(location.latitude) : null,
    longitude: hasCoordinates ? Number(location.longitude) : null,
    source: location.source || "manual"
  };
  localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(cleaned));
  window.dispatchEvent(new CustomEvent("kaam-location-change", { detail: cleaned }));
  return cleaned;
}

export function formatLocation(location) {
  return [location.locality, location.city, location.state].filter(Boolean).join(", ") || (document.documentElement.lang === "hi" ? "स्थान चुनें" : "Choose location");
}
