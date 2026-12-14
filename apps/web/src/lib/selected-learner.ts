import { useSyncExternalStore } from "react";

// Whose learning the workspace is showing. Only a preference: the server checks
// access on every request whatever is stored here.
const KEY = "tc:learner";
const EVENT = "tc:learner-changed";

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export const readSelectedLearner = () => window.localStorage.getItem(KEY) ?? undefined;

export function selectLearner(id: string | undefined) {
  if (id) window.localStorage.setItem(KEY, id);
  else window.localStorage.removeItem(KEY);
  window.dispatchEvent(new Event(EVENT));
}

export const useSelectedLearner = () => useSyncExternalStore(subscribe, readSelectedLearner, () => undefined);
