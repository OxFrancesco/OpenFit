import type { CloudProviderId } from "../../../../shared/wearable-providers";
import { garminPersonal } from "./garmin-personal";
import { oura } from "./oura";
import { polar } from "./polar";
import type { ProviderModule } from "./types";
import { wahoo } from "./wahoo";
import { whoop } from "./whoop";
import { withings } from "./withings";

/** Garmin's partner API and Strava are handled in `fitness-oauth.ts`: they stay closed until approved and import nothing. */
export const PROVIDER_MODULES: Partial<Record<CloudProviderId, ProviderModule>> = {
  oura,
  whoop,
  withings,
  polar,
  wahoo,
  "garmin-personal": garminPersonal
};
