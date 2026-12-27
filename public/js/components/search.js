import { getCategoryIcon } from "./category-card.js";

const HISTORY_KEY = "kaam-search-history";

function normalize(text) {
  return String(text || "").toLowerCase();
}

function matches(category, term) {
  const haystack = `${category.name} ${category.description || ""} ${category.icon || ""} ${keywordMap(category.name)}`.toLowerCase();
  return normalize(term).split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}

function keywordMap(name) {
  const value = normalize(name);
  if (value.includes("electric")) return "electric wiring fan bijli बिजली";
  if (value.includes("plumb")) return "pipe water tap nal नल";
  if (value.includes("carpenter")) return "furniture wood badhai बढ़ई";
  if (value.includes("clean")) return "cleaner safai सफाई";
  if (value.includes("ac") || value.includes("air")) return "cooling air conditioner";
  return "";
}

export function initSearch(categories, onSelect) {
  const input = document.querySelector("#service-search");
  const dropdown = document.querySelector("#search-suggestions");
  const form = document.querySelector("#worker-search-form");
  if (!input || !dropdown || !form) return;
  let activeIndex = -1;
  let currentMatches = [];

  function render(matches) {
    currentMatches = matches;
    activeIndex = -1;
    dropdown.replaceChildren();
    if (!input.value.trim()) {
      dropdown.hidden = true;
      return;
    }
    if (!matches.length) {
      const item = document.createElement("div");
      item.className = "search-suggestion";
      item.textContent = "No matching services found.";
      dropdown.appendChild(item);
    } else {
      matches.slice(0, 8).forEach((category, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "search-suggestion";
        button.setAttribute("role", "option");
        button.dataset.index = String(index);
        button.innerHTML = `<span class="category-icon" style="width:38px;height:38px;border-radius:10px">${getCategoryIcon(category.icon, category.name)}</span><span><strong style="display:block"></strong><small>${category.description || "Local service"}</small></span>`;
        button.querySelector("strong").textContent = category.name;
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", () => onSelect(category));
        dropdown.appendChild(button);
      });
    }
    dropdown.hidden = false;
  }

  input.addEventListener("input", () => {
    const term = input.value.trim();
    render(term ? categories.filter((category) => matches(category, term)).slice(0, 8) : []);
  });
  input.addEventListener("keydown", (event) => {
    const options = [...dropdown.querySelectorAll(".search-suggestion")];
    if (event.key === "ArrowDown" && options.length) {
      event.preventDefault();
      activeIndex = (activeIndex + 1) % options.length;
    } else if (event.key === "ArrowUp" && options.length) {
      event.preventDefault();
      activeIndex = (activeIndex - 1 + options.length) % options.length;
    } else if (event.key === "Enter" && activeIndex >= 0 && currentMatches[activeIndex]) {
      event.preventDefault();
      onSelect(currentMatches[activeIndex]);
      return;
    } else if (event.key === "Escape") {
      dropdown.hidden = true;
      return;
    } else {
      return;
    }
    options.forEach((option, index) => option.classList.toggle("active", index === activeIndex));
  });
  document.addEventListener("click", (event) => {
    if (!form.contains(event.target)) dropdown.hidden = true;
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const term = input.value.trim();
    if (!term) {
      window.location.href = "/pages/customer/search-workers.html";
      return;
    }
    const exact = categories.find((category) => normalize(category.name) === normalize(term));
    const match = exact || categories.find((category) => matches(category, term));
    if (match) onSelect(match);
    else window.location.href = "/pages/customer/search-workers.html?q=" + encodeURIComponent(term);
  });
  document.querySelectorAll("[data-category-name]").forEach((button) => {
    button.addEventListener("click", () => {
      const match = categories.find((category) => normalize(category.name).includes(normalize(button.dataset.categoryName)));
      if (match) onSelect(match);
    });
  });
}

export function addSearchHistory(categoryName) {
  let history = [];
  try { history = JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; } catch (_) {}
  history = [categoryName, ...history.filter((item) => item !== categoryName)].slice(0, 5);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
}

