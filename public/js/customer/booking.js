import { requireRole } from "../auth/auth-guard.js";
import { getOwnProfile } from "../services/user-service.js";
import { getAddresses, saveAddress } from "../services/address-service.js";
import { createBooking, getBookingById } from "../services/booking-service.js";
import { renderCustomerSidebar } from "../components/customer-sidebar.js";
import { renderCustomerNavbar } from "../components/customer-navbar.js";
import { handleLogout } from "../auth/logout.js";
import { requireSupabase } from "../auth/session.js";
import { showToast } from "../components/toast.js";
import { openModal } from "../components/modal.js";
import { isValidImageFile, validationMessage } from "../utils/validation.js";
import { initLocationModal, openLocationModal } from "../components/location-modal.js";
let locationPickedHandler;

const auth = await requireRole(["customer"]);
if (auth) initialize(auth);

async function initialize(auth) {
  initLocationModal();
  const profile = await getOwnProfile(auth.user.id).catch(() => null);
  renderCustomerSidebar("bookings");
  renderCustomerNavbar(profile?.full_name || "Customer");
  document.querySelector("#customer-logout")?.addEventListener("click", handleLogout);

  const params = new URLSearchParams(location.search);
  const workerId = params.get("worker");
  const preferredServiceId = params.get("service");
  const summary = document.querySelector("#booking-worker-summary");
  if (!workerId) return hideBooking(summary, "No worker selected.");

  const client = requireSupabase();
  const [workerResult, serviceResult, addresses] = await Promise.all([
    client.from("worker_public_discovery").select("*").eq("id", workerId).maybeSingle(),
    client.from("worker_services").select("id,price,description,service_categories(name)").eq("worker_id", workerId),
    getAddresses(auth.user.id)
  ]);
  if (workerResult.error || !workerResult.data) return hideBooking(summary, "This worker is unavailable.");

  const worker = workerResult.data;
  const services = serviceResult.data || [];
  const state = {
    workerId,
    visitingCharge: Number(worker.visiting_charge || 0),
    serviceId: preferredServiceId || services[0]?.id || null,
    addressId: addresses.find((address) => address.is_default)?.id || addresses[0]?.id || null,
    selectedSlotStart: null,
    selectedSlotEnd: null,
    slotRequest: 0,
    step: 1,
    problemFiles: [],
    addresses
  };

  summary.innerHTML = `
    <p class="eyebrow">Selected worker</p>
    <div class="worker-card-avatar">${escapeText(worker.display_name || "W").charAt(0).toUpperCase()}</div>
    <h2>${escapeText(worker.display_name || "Worker")}</h2>
    <strong>${worker.verification_status === "approved" ? "Verified professional" : "Verification pending"}</strong>
    <p>${escapeText(worker.bio || "Local service professional")}</p>
    <p>${worker.experience_years ? `${worker.experience_years} years experience` : "Experience not listed"}</p>
    <p>${worker.average_rating ? `${Number(worker.average_rating).toFixed(1)} rating` : "New professional"}</p>
    <p>Visiting charge: ${formatMoney(worker.visiting_charge)}</p>
    <p id="booking-selection-summary">Choose a date and time.</p>`;

  renderServices(services, state);
  await renderAddresses(state);
  setInitialDate();
  bindEvents(state, services);
  await loadSlots(state);
}

function hideBooking(summary, message) {
  summary.innerHTML = `<div class="worker-empty">${escapeText(message)}</div>`;
  document.querySelector("#booking-form").setAttribute("hidden", "");
}

function renderServices(services, state) {
  const host = document.querySelector("#booking-services");
  if (!services.length) {
    host.innerHTML = '<div class="worker-empty">No services available.</div>';
    return;
  }
  host.innerHTML = services.map((service) => `
    <label class="booking-service-option ${service.id === state.serviceId ? "selected" : ""}">
      <input type="radio" name="booking-service" value="${service.id}" ${service.id === state.serviceId ? "checked" : ""}>
      <span><strong>${escapeText(service.service_categories?.name || "Service")}</strong><p>${escapeText(service.description || "Service description not listed")}</p></span>
      <strong>${formatMoney(service.price)}</strong>
    </label>`).join("");
  host.querySelectorAll('input[name="booking-service"]').forEach((input) => input.addEventListener("change", () => {
    state.serviceId = input.value;
    host.querySelectorAll(".booking-service-option").forEach((option) => option.classList.remove("selected"));
    input.closest(".booking-service-option").classList.add("selected");
  }));
}

async function renderAddresses(state) {
  const select = document.querySelector("#booking-address");
  state.addresses = await getAddresses(authUserId(state)).catch(() => state.addresses);
  if (!state.addresses.some(item => item.id === state.addressId)) {
    state.addressId = state.addresses.find(item => item.is_default)?.id || state.addresses[0]?.id || null;
  }
  select.innerHTML = state.addresses.map((address) =>
    `<option value="${address.id}" ${address.id === state.addressId ? "selected" : ""}>${escapeText([address.address_line, address.landmark, address.city, address.state, address.pincode].filter(Boolean).join(", "))}</option>`
  ).join("");
  select.disabled = !state.addresses.length;
  if (!state.addresses.length) select.innerHTML = '<option value="">Add an address first</option>';
  select.onchange = () => { state.addressId = select.value; };
}

function authUserId(state) {
  return auth?.user?.id;
}

function setInitialDate() {
  const dateInput = document.querySelector("#booking-date");
  const kolkataToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date()).replace(/\//g, "-");
  dateInput.min = kolkataToday;
  dateInput.value = kolkataToday;
}

function bindEvents(state, services) {
  const problem = document.querySelector("#booking-problem");
  const count = document.querySelector("#problem-count");
  problem.addEventListener("input", () => { count.textContent = `${problem.value.length} / 1000`; });

  const photos = document.querySelector("#booking-photos");
  photos.addEventListener("change", () => {
    const files = Array.from(photos.files);
    const invalid = files.find((file) => !isValidImageFile(file, 5 * 1024 * 1024));
    if (invalid) {
      photos.value = "";
      state.problemFiles = [];
      showToast(validationMessage("invalidImage"), "error");
      return;
    }
    state.problemFiles = files;
  });

  document.querySelector("#booking-date").addEventListener("change", () => loadSlots(state));
  document.querySelector("#booking-duration").addEventListener("change", () => loadSlots(state));
  document.querySelector("#add-address").addEventListener("click", () => openAddressModal(state));

  document.querySelector("#booking-next").addEventListener("click", () => {
    if (!validateStep(state)) return;
    goStep(state, Math.min(4, state.step + 1), services);
  });
  document.querySelector("#booking-back").addEventListener("click", () => goStep(state, Math.max(1, state.step - 1), services));
  document.querySelector("#booking-form").addEventListener("submit", (event) => submitBooking(event, state, services));
}

function validateStep(state) {
  if (state.step === 1 && !state.serviceId) {
    showToast("Select an available service", "error"); return false;
  }
  if (state.step === 2) {
    const problem = document.querySelector("#booking-problem").value.trim();
    if (problem.length < 10) {
      showToast("Describe the problem in at least 10 characters", "error"); return false;
    }
  }
  if (state.step === 3) {
    if (!document.querySelector("#booking-date").value) { showToast("Select a booking date", "error"); return false; }
    if (!state.addressId) { showToast("Select or add a service address", "error"); return false; }
    if (!state.selectedSlotStart) { showToast("Select an available time slot", "error"); return false; }
  }
  if (state.step === 4 && (!state.selectedSlotStart || !state.selectedSlotEnd)) {
    showToast("Select an available time slot", "error"); return false;
  }
  return true;
}

function goStep(state, step, services) {
  state.step = step;
  document.querySelectorAll(".booking-step").forEach((section) => {
    const active = Number(section.dataset.step) === step;
    section.hidden = !active;
    section.classList.toggle("active", active);
  });
  document.querySelectorAll("[data-step-indicator]").forEach((indicator) => {
    const number = Number(indicator.dataset.stepIndicator);
    indicator.classList.toggle("active", number === step);
    indicator.classList.toggle("complete", number < step);
  });
  document.querySelector("#booking-back").hidden = step === 1;
  document.querySelector("#booking-next").hidden = step === 4;
  document.querySelector("#confirm-booking").hidden = step !== 4;
  document.querySelector("#confirm-booking").disabled = !state.selectedSlotStart || !state.selectedSlotEnd;
  if (step === 4) renderReview(state, services);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function loadSlots(state) {
  const date = document.querySelector("#booking-date").value;
  const duration = Number(document.querySelector("#booking-duration").value);
  const host = document.querySelector("#booking-slots");
  const request = ++state.slotRequest;
  state.selectedSlotStart = null;
  state.selectedSlotEnd = null;
  document.querySelector("#booking-selection-summary").textContent = "Choose a date and time.";
  document.querySelector("#confirm-booking").disabled = true;
  if (!date) {
    host.innerHTML = "<p>Select a date to see available times.</p>";
    return;
  }
  host.innerHTML = "<p>Loading available times...</p>";
  try {
    const { data, error } = await requireSupabase().rpc("get_available_slots", {
      p_worker_id: state.workerId, p_date: date, p_duration_minutes: duration
    });
    if (error) throw error;
    if (request !== state.slotRequest) return;
    const rows = data || [];
    const status = rows[0]?.availability_status;
    if (status === "worker_unavailable") {
      host.innerHTML = "<p>This worker is currently unavailable for bookings.</p>"; return;
    }
    if (status === "past_date") {
      host.innerHTML = "<p>Select today or a future date.</p>"; return;
    }
    if (status === "no_date") {
      host.innerHTML = "<p>Select a date to see available times.</p>"; return;
    }
    if (status === "holiday") {
      host.innerHTML = "<p>The worker is unavailable on this holiday.</p>"; return;
    }
    if (status === "no_working_hours") {
      host.innerHTML = "<p>No open working hours are configured for this weekday.</p>"; return;
    }
    if (status === "no_matching_slot_duration") {
      host.innerHTML = "<p>No working-time window fits the selected duration.</p>"; return;
    }
    const slots = rows.filter((slot) => slot.slot_start && slot.slot_end);
    if (!slots.length) {
      host.innerHTML = "<p>No available time slots for this date.</p>"; return;
    }
    const groups = new Map();
    slots.forEach((slot) => {
      const start = new Date(slot.slot_start);
      const end = new Date(slot.slot_end);
      const label = formatKolkataRange(start, end);
      const period = getKolkataHour(start) < 12 ? "Morning" : getKolkataHour(start) < 16 ? "Afternoon" : "Evening";
      if (!groups.has(period)) groups.set(period, []);
      groups.get(period).push(`<button type="button" class="booking-slot ${slot.is_available ? "available" : "unavailable"}" data-start="${escapeAttr(slot.slot_start)}" data-end="${escapeAttr(slot.slot_end)}" ${slot.is_available ? "" : "disabled"}>${escapeText(label)}</button>`);
    });
    host.innerHTML = Array.from(groups, ([period, buttons]) =>
      `<section class="booking-slot-period"><h3>${period}</h3><div class="booking-slot-period-grid">${buttons.join("")}</div></section>`
    ).join("");
    host.querySelectorAll(".booking-slot:not(:disabled)").forEach((button) => button.addEventListener("click", () => {
      host.querySelectorAll(".booking-slot").forEach((item) => item.classList.remove("selected"));
      button.classList.add("selected");
      state.selectedSlotStart = button.dataset.start;
      state.selectedSlotEnd = button.dataset.end;
      document.querySelector("#booking-selection-summary").textContent = `Selected: ${date} · ${formatKolkataRange(new Date(state.selectedSlotStart), new Date(state.selectedSlotEnd))} IST`;
      document.querySelector("#confirm-booking").disabled = false;
    }));
    if (!slots.some((slot) => slot.is_available)) {
      host.insertAdjacentHTML("afterbegin", "<p>All time slots for this date are booked or have passed.</p>");
    }
  } catch (error) {
    if (request !== state.slotRequest) return;
    console.error("Could not load booking availability", error);
    host.innerHTML = "<p>Could not load available times. Please try again.</p>";
  }
}

function formatKolkata(date) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true }).format(date).replace(/\b(am|pm)\b/i, (match) => match.toUpperCase());
}

function formatKolkataRange(start, end) {
  const dateOptions = { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" };
  const nextDay = new Intl.DateTimeFormat("en-CA", dateOptions).format(start) !== new Intl.DateTimeFormat("en-CA", dateOptions).format(end);
  return `${formatKolkata(start)} - ${formatKolkata(end)}${nextDay ? " (next day)" : ""}`;
}

function getKolkataHour(date) {
  return Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(date));
}

function renderReview(state, services) {
  const service = services.find((item) => item.id === state.serviceId);
  const address = state.addresses.find((item) => item.id === state.addressId);
  const problem = document.querySelector("#booking-problem").value.trim();
  const instructions = document.querySelector("#booking-instructions").value.trim();
  const start = state.selectedSlotStart ? new Date(state.selectedSlotStart) : null;
  const addressText = address ? [address.address_line, address.landmark, address.city, address.state, address.pincode].filter(Boolean).join(", ") : "";
  document.querySelector("#booking-review").innerHTML = `
    <dt>Worker</dt><dd>${escapeText(document.querySelector("#booking-worker-summary h2")?.textContent || "Worker")}</dd>
    <dt>Service</dt><dd>${escapeText(service?.service_categories?.name || "Service")}</dd>
    <dt>Service price</dt><dd>${formatMoney(service?.price)}</dd>
    <dt>Visiting charge</dt><dd>${formatMoney(state.visitingCharge)}</dd>
    <dt>Address</dt><dd>${escapeText(addressText)}</dd>
    <dt>Date</dt><dd>${start ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long" }).format(start) : ""}</dd>
    <dt>Time</dt><dd>${start && state.selectedSlotEnd ? formatKolkataRange(start, new Date(state.selectedSlotEnd)) : ""}</dd>
    <dt>Problem</dt><dd>${escapeText(problem)}</dd>
    ${instructions ? `<dt>Instructions</dt><dd>${escapeText(instructions)}</dd>` : ""}
    <dt>Cancellation</dt><dd>Pending or accepted bookings can be cancelled from My Bookings.</dd>`;
}

async function submitBooking(event, state, services) {
  event.preventDefault();
  if (!state.selectedSlotStart || !state.selectedSlotEnd || !state.serviceId || !state.addressId) {
    showToast("Select a service, address, and available time slot", "error");
    return;
  }
  const button = document.querySelector("#confirm-booking");
  if (button.disabled) return;
  button.disabled = true;
  try {
    const bookingId = await createBooking({
      workerId: state.workerId,
      serviceId: state.serviceId,
      addressId: state.addressId,
      problemDescription: [document.querySelector("#booking-problem").value.trim(), document.querySelector("#booking-instructions").value.trim()].filter(Boolean).join("\n\nInstructions: "),
      scheduledStart: state.selectedSlotStart,
      scheduledEnd: state.selectedSlotEnd
    });

    for (const file of state.problemFiles) {
      await requireSupabase().storage.from("booking-images").upload(`${bookingId}/${crypto.randomUUID()}-${file.name}`, file, {
        contentType: file.type, upsert: false
      }).then(({ error }) => { if (error) throw error; });
    }

    const booking = await getBookingById(bookingId);
    const service = services.find((item) => item.id === state.serviceId);
    const start = new Date(state.selectedSlotStart);
    sessionStorage.setItem("kaamBookingSuccess", JSON.stringify({
      bookingNumber: booking.booking_number,
      workerName: document.querySelector("#booking-worker-summary h2")?.textContent || "Worker",
      serviceName: service?.service_categories?.name || "Service",
      date: new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long" }).format(start),
      time: formatKolkataRange(start, new Date(state.selectedSlotEnd)),
      estimatedPrice: booking.estimated_price
    }));
    window.location.href = "booking-success.html";
  } catch (error) {
    showToast(error.message || "Could not submit booking. Please try again.", "error");
    button.disabled = !state.selectedSlotStart || !state.selectedSlotEnd;
  }
}

function openAddressModal(state) {
  const body = document.createElement("form");
  body.className = "address-form";
  body.innerHTML = `<label>House number and street<input name="addressLine" required></label><label>Landmark<input name="landmark"></label><button type="button" class="btn address-location-picker">Choose location on map</button><label>City<input name="city" required value="Mathura"></label><label>State<input name="state" required value="Uttar Pradesh"></label><label>Pincode<input name="pincode" inputmode="numeric" maxlength="6" pattern="[1-9][0-9]{5}" required></label><input name="latitude" type="hidden"><input name="longitude" type="hidden"><label class="check-field"><input name="is_default" type="checkbox"> Set as default address</label><button class="btn btn-primary" type="submit">Save address</button>`;
  openModal("Add address", body);
  body.querySelector(".address-location-picker").addEventListener("click", openLocationModal);
  const onLocationPicked = ({ detail }) => {
    body.elements.addressLine.value = detail.addressLine || body.elements.addressLine.value;
    body.elements.city.value = detail.city || body.elements.city.value;
    body.elements.landmark.value = detail.locality || body.elements.landmark.value;
    body.elements.state.value = detail.state || body.elements.state.value;
    body.elements.pincode.value = detail.pincode || body.elements.pincode.value;
    body.elements.latitude.value = detail.latitude ?? "";
    body.elements.longitude.value = detail.longitude ?? "";
  };
  if (locationPickedHandler) document.removeEventListener("kaam-location-picked", locationPickedHandler);
  locationPickedHandler = onLocationPicked;
  document.addEventListener("kaam-location-picked", locationPickedHandler);
  body.onsubmit = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(body));
    if (!/^[1-9][0-9]{5}$/.test(values.pincode)) return showToast("Enter a valid six-digit pincode", "error");
    try {
      const address = await saveAddress({ addressLine: values.addressLine, landmark: values.landmark, city: values.city, state: values.state, pincode: values.pincode, latitude: values.latitude, longitude: values.longitude, is_default: body.elements.is_default.checked });
      state.addresses.push(address);
      state.addressId = address.id;
      await renderAddresses(state);
      document.removeEventListener("kaam-location-picked", onLocationPicked);
      locationPickedHandler = null;
      document.querySelector("#modal-backdrop").hidden = true;
      showToast("Address saved");
    } catch (error) {
      showToast(error.message || "Could not save address", "error");
    }
  };
}

function escapeText(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}
function formatMoney(value) { return `₹${Number(value || 0).toLocaleString("en-IN")}`; }
function escapeAttr(value) { return escapeText(value); }
