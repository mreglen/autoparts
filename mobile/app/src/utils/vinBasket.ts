/** Порт web-хелпера vinCartBasket: имя корзины под автомобиль из VIN-каталога. */

import type { VinVehicle } from "../api/laximo";

const BASKET_NAME_MAX = 100;

export function buildVinBasketName(
  vehicle: Pick<VinVehicle, "make" | "model" | "display_name" | "vin">,
): string {
  const label =
    vehicle.display_name ||
    [vehicle.make, vehicle.model].filter(Boolean).join(" ");
  const name = [label, vehicle.vin].filter(Boolean).join(" ").trim();
  return (name || "VIN-подбор").slice(0, BASKET_NAME_MAX);
}
