import { requireSupabase } from "../auth/session.js";
import { toNullableCoordinatePair } from "../utils/coordinates.js";
import { isValidIndianPincode } from "../utils/validation.js";

export async function getAddresses(userId) {
  const { data, error } = await requireSupabase()
    .from("addresses")
    .select("id,address_line,landmark,city,state,pincode,latitude,longitude,is_default")
    .eq("user_id", userId)
    .is("archived_at", null)
    .order("is_default", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function saveAddress(address) {
  if (!String(address.addressLine || "").trim() ||
      !String(address.city || "").trim() ||
      !String(address.state || "").trim() ||
      !isValidIndianPincode(address.pincode)) {
    throw new Error("Enter an address, city, state, and valid six-digit PIN code.");
  }
  const coordinates = toNullableCoordinatePair(address.latitude, address.longitude);
  const client = requireSupabase();
  const { data: authData, error: userError } = await client.auth.getUser();
  if (userError) throw userError;
  if (!authData?.user) throw new Error("Your session has expired. Please log in again.");
  const payload = {
    address_line: address.addressLine,
    landmark: address.landmark,
    city: address.city,
    state: address.state,
    pincode: address.pincode,
    is_default: Boolean(address.is_default),
    latitude: coordinates.latitude,
    longitude: coordinates.longitude
  };
  if (address.id) {
    const { data, error } = await client.from("addresses")
      .update(payload)
      .eq("id", address.id)
      .is("archived_at", null)
      .eq("user_id", authData.user.id)
      .select()
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("This address could not be found or updated.");
    if (address.is_default) await clearOtherDefaultAddresses(client, authData.user.id, data.id);
    return data;
  }
  const { data, error } = await client.from("addresses").insert({ ...payload, user_id: authData.user.id }).select().maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("The address could not be saved.");
  if (address.is_default) await clearOtherDefaultAddresses(client, authData.user.id, data.id);
  return data;
}

async function clearOtherDefaultAddresses(client, userId, addressId) {
  const { error } = await client.from("addresses")
    .update({ is_default: false })
    .eq("user_id", userId)
    .neq("id", addressId);
  if (error) {
    throw new Error("Address saved, but its default setting could not be applied. Please retry.");
  }
}

export async function deleteAddress(addressId) {
  const { data, error } = await requireSupabase().rpc("kc_remove_saved_address", {
    p_address_id: addressId
  });
  if (error) throw error;
  if (data !== "deleted" && data !== "archived") throw new Error("Address removal was not confirmed.");
  return data;
}
