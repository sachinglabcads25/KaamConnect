import { requireRole } from "../auth/auth-guard.js";
import { getOwnProfile } from "../services/user-service.js";
import { getCustomerBookingCounts, getCustomerBookings } from "../services/customer-service.js";
import { getFavourites } from "../services/favourite-service.js";
import { getAllCategories } from "../services/category-service.js";
import { getNotifications } from "../services/notification-service.js";
import { renderCustomerSidebar } from "../components/customer-sidebar.js";
import { renderCustomerNavbar } from "../components/customer-navbar.js";
import { handleLogout } from "../auth/logout.js";
import { initLocationModal } from "../components/location-modal.js";
import { getRecommendedWorkers } from "../services/recommendation-service.js";
import { renderRecommendedWorkers } from "../components/recommended-workers.js";
import { getSavedLocation } from "../services/location-service.js";
import { initializeLanguage, t } from "../utils/i18n.js?v=2";

await initializeLanguage();
const auth = await requireRole(["customer"]);
if (auth) initialize(auth);

async function initialize(auth) {
  initLocationModal();
  const profile = await getOwnProfile(auth.user.id).catch(() => null);
  const name = profile?.full_name || auth.user.user_metadata?.full_name || "Customer";
  renderCustomerSidebar("dashboard");
  renderCustomerNavbar(name);
  const greeting = document.querySelector("#dashboard-greeting");
  const updateGreeting = () => {
    greeting.textContent = t("phrases.welcomeBack", { name });
  };
  updateGreeting();
  window.addEventListener("kaam-language-change", updateGreeting);
  document.querySelector("#customer-logout")?.addEventListener("click", handleLogout);
  const [counts, bookings, favourites, categories, notifications] = await Promise.all([
    getCustomerBookingCounts(auth.user.id).catch(() => ({total:0,upcoming:0,completed:0})),
    getCustomerBookings(auth.user.id).catch(() => []),
    getFavourites(auth.user.id).catch(() => []),
    getAllCategories().catch(() => []),
    getNotifications(auth.user.id).catch(() => [])
  ]);
  document.querySelector("#summary-grid").innerHTML = [
    ["Total Bookings",counts.total],["Upcoming Bookings",counts.upcoming],["Completed Bookings",counts.completed],["Saved Workers",favourites.length]
  ].map(([label,value])=>`<article class="summary-card"><span>${label}</span><strong>${value}</strong></article>`).join("");
  updateUnreadNotificationCount(notifications);
  renderPopular(categories);
  renderUpcoming(bookings);
  renderPendingPayments(bookings);
  await renderRecommendations();
  window.addEventListener("kaam-location-change", renderRecommendations);
  window.addEventListener("focus", refreshPaymentStatus);
  window.addEventListener("pageshow", refreshPaymentStatus);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshPaymentStatus();
  });
  document.querySelector("#dashboard-search").addEventListener("submit",(event)=>{
    event.preventDefault();
    const term=document.querySelector("#dashboard-search-input").value.trim();
    window.location.href=`search-workers.html${term?`?category_name=${encodeURIComponent(term)}`:""}`;
  });
}

let refreshingPaymentStatus = false;
async function refreshPaymentStatus() {
  if (refreshingPaymentStatus) return;
  refreshingPaymentStatus = true;
  try {
    const [bookings, notifications] = await Promise.all([
      getCustomerBookings(auth.user.id),
      getNotifications(auth.user.id)
    ]);
    renderUpcoming(bookings);
    renderPendingPayments(bookings);
    updateUnreadNotificationCount(notifications);
  } catch (error) {
    console.error("[customer dashboard] Could not refresh payment status.", error);
  } finally {
    refreshingPaymentStatus = false;
  }
}

function updateUnreadNotificationCount(notifications) {
  const unread = notifications.filter((item)=>!item.is_read).length;
  const unreadNode = document.querySelector("#notification-count");
  if (unreadNode) { unreadNode.textContent = unread; unreadNode.hidden = unread === 0; }
}

async function renderRecommendations() {
  const host = document.querySelector("#recommended-workers");
  try {
    const workers = await getRecommendedWorkers({ browseAll:true, limit:6 });
    renderRecommendedWorkers(host, workers);
  } catch (error) {
    console.error("[customer dashboard] Could not load recommended workers.", error);
    renderRecommendedWorkers(host, [], { error: true });
  }
}

function renderPopular(categories) {
  const host=document.querySelector("#popular-services");
  if (!categories.length) { host.innerHTML='<div class="dashboard-empty">No services are available right now.</div>'; return; }
  host.innerHTML=categories.slice(0,8).map((category)=>`<a class="popular-service" href="search-workers.html?category=${encodeURIComponent(category.id)}&category_name=${encodeURIComponent(category.name)}"><span>${category.icon ? "⌘" : "⌂"}</span><strong></strong></a>`).join("");
  [...host.querySelectorAll(".popular-service")].forEach((item,index)=>item.querySelector("strong").textContent=categories[index].name);
}

function renderUpcoming(bookings) {
  const host=document.querySelector("#upcoming-bookings");
  const upcoming=bookings.filter((booking)=>["pending","accepted","in_progress"].includes(booking.booking_status)).sort((a,b)=>new Date(a.scheduled_start)-new Date(b.scheduled_start)).slice(0,4);
  if (!upcoming.length) { host.innerHTML='<div class="dashboard-empty"><strong>You haven\'t booked any services yet.</strong><a class="btn btn-primary" href="search-workers.html">Find Workers</a></div>'; return; }
  host.innerHTML = upcoming.map((booking)=>`<article class="booking-mini"><div><strong data-i18n-preserve>${escapeText(booking.worker_profiles?.display_name||"Worker")}</strong><span data-i18n-preserve>${escapeText(booking.worker_services?.service_categories?.name||"Service")}</span></div><time>${new Date(booking.scheduled_start).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"})}</time></article>`).join("");
}

function renderPendingPayments(bookings) {
  const section = document.querySelector("#pending-payments-section");
  const host = document.querySelector("#pending-payments");
  const pending = bookings.filter((booking) => booking.payment_received === false);
  section.hidden = pending.length === 0;
  host.innerHTML = pending.map((booking) => `
    <article class="booking-mini pending-payment">
      <div>
        <strong data-i18n-preserve>${escapeText(booking.worker_profiles?.display_name || "Worker")}</strong>
        <span data-i18n-preserve>Booking ${escapeText(booking.booking_number || "")}</span>
      </div>
      <span class="booking-payment-status pending">Payment Pending</span>
    </article>`).join("");
}

function escapeText(value){return String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]))}
