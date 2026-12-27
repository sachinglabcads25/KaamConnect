let leafletPromise;

function waitForResource(element, ready) {
  if (ready()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Leaflet could not be loaded within 10 seconds")), 10000);
    const onLoad = () => {
      clearTimeout(timeout);
      resolve();
    };
    const onError = () => {
      clearTimeout(timeout);
      reject(new Error("Leaflet could not be loaded"));
    };
    element.addEventListener("load", onLoad, { once: true });
    element.addEventListener("error", onError, { once: true });
    if (ready()) onLoad();
  });
}

export function loadLeaflet() {
  if (leafletPromise) return leafletPromise;

  leafletPromise = (async () => {
    let link = document.querySelector("link[data-kaam-leaflet]");
    if (!link) {
      link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = new URL("../../vendor/leaflet/leaflet.css", import.meta.url).href;
      // Same bundled Leaflet CSS with LF (Netlify) or CRLF (Windows).
      link.integrity = "sha256-M3v8pcq9A7OYFbJwD+vis7ft9VkhxZzUn4jssyghIwM= sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";
      link.crossOrigin = "anonymous";
      link.dataset.kaamLeaflet = "true";
    }

    const stylesheetLoaded = waitForResource(link, () => Boolean(link.sheet));
    if (!link.isConnected) document.head.appendChild(link);
    await stylesheetLoaded;

    if (!window.L) {
      let script = document.querySelector("script[data-kaam-leaflet]");
      if (!script) {
        script = document.createElement("script");
        script.src = new URL("../../vendor/leaflet/leaflet.js", import.meta.url).href;
        script.integrity = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";
        script.crossOrigin = "anonymous";
        script.dataset.kaamLeaflet = "true";
      }
      const scriptLoaded = waitForResource(script, () => Boolean(window.L));
      if (!script.isConnected) document.head.appendChild(script);
      await scriptLoaded;
    }
    if (!window.L) throw new Error("Leaflet loaded without its map API");
    return window.L;
  })().catch((error) => {
    const stylesheet = document.querySelector("link[data-kaam-leaflet]");
    const script = document.querySelector("script[data-kaam-leaflet]");
    if (stylesheet && !stylesheet.sheet) stylesheet.remove();
    if (script && !window.L) script.remove();
    leafletPromise = null;
    throw error;
  });
  return leafletPromise;
}

export function createTileLayer(L) {
  return L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  });
}
