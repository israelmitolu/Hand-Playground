import { useSyncExternalStore } from "react";

const noop = () => () => {};

/** True when the URL has ?debug. Server render and first client render agree (false). */
export function useDebugFlag(): boolean {
  return useSyncExternalStore(
    noop,
    () => new URLSearchParams(window.location.search).has("debug"),
    () => false,
  );
}
