import { useSyncExternalStore } from "react";

import {
  getLocalProfile,
  subscribeLocalProfile,
  type LocalProfile,
} from "../localProfile";

export function useLocalProfile(): LocalProfile {
  return useSyncExternalStore(subscribeLocalProfile, getLocalProfile, getLocalProfile);
}
