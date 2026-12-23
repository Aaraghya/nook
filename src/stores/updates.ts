import { create } from "zustand";
import { updates, type Offer, type Progress } from "../services/updates.ts";

type Status =
  | { phase: "idle" | "checking" | "current" }
  | { phase: "available"; offer: Offer }
  | { phase: "error"; message: string }
  | Progress;

interface UpdateState {
  status: Status;
  open: boolean;
  check: (automatic?: boolean) => Promise<void>;
  dismiss: () => void;
  install: () => Promise<void>;
}

export function busy(status: Status) {
  return ["checking", "downloading", "verifying", "installing"].includes(status.phase);
}

export function createUpdateStore(api = updates) {
  return create<UpdateState>((set, get) => ({
    status: { phase: "idle" },
    open: false,
    async check(automatic = false) {
      const { status } = get();
      if (automatic && status.phase !== "idle") return;
      if (status.phase === "available" || busy(status)) {
        if (!automatic) set({ open: true });
        return;
      }
      set({ status: { phase: "checking" }, open: !automatic });
      try {
        const offer = await api.check();
        if (offer) set({ status: { phase: "available", offer }, open: true });
        else set({ status: { phase: "current" } });
      } catch (error) {
        set({ status: { phase: "error", message: String(error) } });
      }
    },
    dismiss() {
      if (!busy(get().status)) set({ open: false });
    },
    async install() {
      const { status, open } = get();
      if (!open || status.phase !== "available") return;
      set({ status: { phase: "downloading", received: 0, total: null } });
      try {
        await api.install(status.offer.version, (progress) => {
          if (busy(get().status)) set({ status: progress });
        });
        // On Windows the updater normally exits the process before returning.
        set({ status: { phase: "installing" } });
      } catch (error) {
        set({ status: { phase: "error", message: String(error) } });
      }
    },
  }));
}

export const useUpdates = createUpdateStore();
