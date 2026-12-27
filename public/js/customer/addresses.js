import { requireRole } from "../auth/auth-guard.js";
import { getOwnProfile } from "../services/user-service.js";
import { getAddresses, saveAddress, deleteAddress } from "../services/address-service.js";
import { renderCustomerSidebar } from "../components/customer-sidebar.js";
import { renderCustomerNavbar } from "../components/customer-navbar.js";
import { handleLogout } from "../auth/logout.js";
import { openModal } from "../components/modal.js";
import { showToast } from "../components/toast.js";
import { initLocationModal, openLocationModal } from "../components/location-modal.js";
import { isValidIndianPincode, validationMessage } from "../utils/validation.js";

const auth = await requireRole(["customer"]);
if (auth) initialize(auth);
let locationPickedHandler;

async function initialize(auth) {
  initLocationModal();
  const profile = await getOwnProfile(auth.user.id).catch(() => null);
  renderCustomerSidebar("addresses");
  renderCustomerNavbar(profile?.full_name || "Customer");
  document.querySelector("#customer-logout")?.addEventListener("click", handleLogout);
  document.querySelector("#add-address")?.addEventListener("click", () => openAddress(auth));
  await render(auth);
}

async function render(auth) {
  const host = document.querySelector("#address-list");
  try {
    const addresses = await getAddresses(auth.user.id);
    if (!addresses.length) {
      host.innerHTML = '<div class="dashboard-empty">No saved addresses yet.</div>';
      return;
    }
    host.innerHTML = addresses.map((address) => `<article class="address-card" data-id="${escapeText(address.id)}"><div><strong>${escapeText(address.address_line)}</strong>${address.is_default ? '<span class="default-tag">Default</span>' : ""}<p>${escapeText(address.landmark ? `${address.landmark}, ` : "")}${escapeText(address.city)}, ${escapeText(address.state)} - ${escapeText(address.pincode)}</p></div><div><button type="button" class="btn edit-address">Edit</button><button type="button" class="btn delete-address">Delete</button></div></article>`).join("");
    host.querySelectorAll(".address-card").forEach((card) => {
      const address = addresses.find((item) => item.id === card.dataset.id);
      card.querySelector(".edit-address").addEventListener("click", () => openAddress(auth, address));
      const remove = card.querySelector(".delete-address");
      remove.addEventListener("click", async () => {
        const hi = document.documentElement.lang.startsWith("hi");
        if (remove.disabled || !confirm(hi
          ? "यह पता हटाएँ? बुकिंग से जुड़े पते का रिकॉर्ड रहेगा।"
          : "Remove this saved address? Existing bookings will keep their address.")) return;
        remove.disabled = true;
        try {
          await deleteAddress(address.id);
          document.querySelector("#saved-location-list")?.replaceChildren();
          window.dispatchEvent(new Event("kc-address-list-changed"));
          await render(auth);
          showToast(hi ? "पता हटा दिया गया।" : "Saved address removed.");
        } catch (error) {
          console.error("Could not remove address", error.code);
          remove.disabled = false;
          if (error.code === "P0002") await render(auth);
          showToast(hi ? "पता नहीं हट सका। सूची रीफ़्रेश करें।" : "Could not remove address. Refresh the list and retry.", "error");
        }
      });
    });
  } catch (error) {
    console.error("Could not load addresses", error);
    host.innerHTML = '<div class="dashboard-empty">Could not load addresses.</div>';
  }
}

function openAddress(auth, address) {
  const body = document.createElement("form");
  body.className = "address-form";
  body.innerHTML = `<label>House number and street<input name="addressLine" required value="${escapeAttr(address?.address_line || "")}"></label><label>Landmark<input name="landmark" value="${escapeAttr(address?.landmark || "")}"></label><button type="button" class="btn address-location-picker">Choose location on map</button><label>City<input name="city" required value="${escapeAttr(address?.city || "Mathura")}"></label><label>State<input name="state" required value="${escapeAttr(address?.state || "Uttar Pradesh")}"></label><label>Pincode<input name="pincode" inputmode="numeric" maxlength="6" pattern="[1-9][0-9]{5}" required value="${escapeAttr(address?.pincode || "")}"></label><input name="latitude" type="hidden" value="${escapeAttr(address?.latitude ?? "")}"><input name="longitude" type="hidden" value="${escapeAttr(address?.longitude ?? "")}"><label class="check-field"><input name="is_default" type="checkbox" ${address?.is_default ? "checked" : ""}> Set as default address</label><button class="btn btn-primary" type="submit">Save address</button>`;
  openModal(address ? "Edit address" : "Add address", body);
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
  body.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(body));
    if (!isValidIndianPincode(values.pincode)) {
      showToast(validationMessage("invalidPincode"), "error");
      return;
    }
    try {
      await saveAddress({
        id: address?.id,
        addressLine: values.addressLine,
        landmark: values.landmark,
        city: values.city,
        state: values.state,
        pincode: values.pincode,
        latitude: values.latitude,
        longitude: values.longitude,
        is_default: body.elements.is_default.checked
      });
      document.removeEventListener("kaam-location-picked", onLocationPicked);
      locationPickedHandler = null;
      document.querySelector("#modal-backdrop").hidden = true;
      window.dispatchEvent(new Event("kc-address-list-changed"));
      showToast("Address saved");
      await render(auth);
    } catch (error) {
      console.error("Could not save address", error);
      showToast(error.message || "Could not save address", "error");
    }
  });
}

function escapeText(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[char]));
}

function escapeAttr(value) {
  return escapeText(value);
}
