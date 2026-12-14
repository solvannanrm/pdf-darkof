"use client";

import { useEffect, useState } from "react";
import { BASE_PATH } from "@/lib/site";

export function ServiceWorkerRegister() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let reloading = false;
    const onControllerChange = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };
    // Only reload for an update the user accepted, never on the very first install.
    const hadController = !!navigator.serviceWorker.controller;
    if (hadController) navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    navigator.serviceWorker
      .register(`${BASE_PATH}/sw.js`, { scope: `${BASE_PATH}/` })
      .then((registration) => {
        if (registration.waiting && navigator.serviceWorker.controller) setWaiting(registration.waiting);
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) setWaiting(worker);
          });
        });
      })
      .catch((error) => console.error("[pdfdark] service worker registration failed", error));

    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, []);

  if (!waiting) return null;
  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-lg border border-neutral-700 bg-neutral-900 px-4 py-2.5 text-sm shadow-lg"
    >
      <span className="text-neutral-200">A new version is ready.</span>
      <button
        type="button"
        onClick={() => waiting.postMessage("SKIP_WAITING")}
        className="rounded bg-amber-400 px-3 py-1 font-medium text-neutral-950 hover:bg-amber-300"
      >
        Reload
      </button>
      <button type="button" onClick={() => setWaiting(null)} className="text-neutral-400 hover:text-neutral-200">
        Later
      </button>
    </div>
  );
}
