import { getAllCategories } from "./services/category-service.js";
import { createCategoryCard } from "./components/category-card.js";
import { initSearch, addSearchHistory } from "./components/search.js";
import { renderNavbar } from "./components/navbar.js";
import { renderFooter } from "./components/footer.js";
import { initLocation, getSavedLocation, formatLocation } from "./utils/location.js";

let categories = [];
const popularNames = ["Electrician", "Plumber", "Carpenter", "AC Technician", "House Cleaning", "Painter", "Appliance Repair", "Mechanic", "CCTV Technician", "Gardener"];

function navigateToCategory(category) {
  addSearchHistory(category.name);
  const params = new URLSearchParams({category: category.id, category_name: category.name});
  window.location.href = `pages/customer/search-workers.html?${params.toString()}`;
}

async function loadCategories() {
  const grid = document.querySelector("#category-grid");
  if (!grid) return;
  grid.innerHTML = Array.from({ length: 10 }, () => '<div class="category-skeleton"></div>').join("");
  try {
    categories = await getAllCategories();
    renderCategories(false);
    initSearch(categories, navigateToCategory);
  } catch (error) {
    grid.innerHTML = "";
    const state = document.createElement("div");
    state.className = "category-grid-state";
    state.innerHTML = `<div><p>${error.message || "Services could not be loaded."}</p><button type="button" class="btn btn-primary" id="retry-categories">Try again</button></div>`;
    grid.appendChild(state);
    state.querySelector("#retry-categories")?.addEventListener("click", loadCategories);
  }
}

function renderCategories(expanded) {
  const grid = document.querySelector("#category-grid");
  if (!grid) return;
  grid.replaceChildren();
  if (!categories.length) {
    const state = document.createElement("div");
    state.className = "category-grid-state";
    state.textContent = "No active services are available right now.";
    grid.appendChild(state);
    return;
  }
  let visible = categories;
  if (!expanded) {
    const popular = popularNames
      .map((name) => categories.find((category) => category.name.toLowerCase().includes(name.toLowerCase()) || name.toLowerCase().includes(category.name.toLowerCase())))
      .filter(Boolean);
    visible = [...popular];
    popularNames.forEach((name) => {
      if (visible.length >= 10) return;
      const remaining = categories.find((category) => !visible.includes(category));
      if (remaining) visible.push(remaining);
    });
    visible = visible.slice(0, 10);
  }
  visible.forEach((category) => grid.appendChild(createCategoryCard(category, navigateToCategory)));
  grid.classList.add("fade-in");
}

function renderBottomNav() {
  const nav = document.querySelector("#mobile-bottom-nav");
  if (!nav) return;
  nav.innerHTML = `
    <a class="active" href="index.html"><svg viewBox="0 0 24 24"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10M9 20v-6h6v6"/></svg><span data-i18n="nav.home">Home</span></a>
    <a href="pages/services.html"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg><span data-i18n="nav.services">Services</span></a>
    <a href="pages/customer/my-bookings.html"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/></svg><span data-i18n="nav.bookings">Bookings</span></a>
    <a href="pages/customer/dashboard.html"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/></svg><span data-i18n="nav.account">Account</span></a>`;
}

async function initialize() {
  renderNavbar();
  renderFooter();
  renderBottomNav();
  initLocation();
  const savedLocation = getSavedLocation();
  const heroLocation = document.querySelector("#hero-location-label");
  if (heroLocation) heroLocation.textContent = formatLocation(savedLocation);
  await loadCategories();
  document.querySelector("#view-all-services")?.addEventListener("click", (event) => {
    const expanded = event.currentTarget.dataset.expanded !== "true";
    event.currentTarget.dataset.expanded = String(expanded);
    event.currentTarget.textContent = expanded ? "Show Popular Services" : "View All Services";
    renderCategories(expanded);
  });
}

initialize().catch((error) => console.error(error));
