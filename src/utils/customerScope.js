/**
 * Returns true if a vehicle belongs to the given user ID.
 * In multi-garage setups, a customer's per-garage Customer record has its own id,
 * while user ownership is linked via `ownerUserId` or `customer.userId`.
 */
export function isCustomerVehicle(vehicle, userId) {
  if (!vehicle || !userId) return false;
  const uid = String(userId);
  return (
    String(vehicle.customerId || '') === uid ||
    String(vehicle.ownerUserId || '') === uid ||
    String(vehicle.customer?.userId || '') === uid
  );
}
