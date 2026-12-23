import { Channel, invoke } from "@tauri-apps/api/core";

export interface Offer {
  version: string;
  portable: boolean;
}

export type Progress =
  | { phase: "downloading"; received: number; total: number | null }
  | { phase: "verifying" }
  | { phase: "installing" };

export const updates = {
  check: () => invoke<Offer | null>("check_for_update"),
  install(version: string, onProgress: (progress: Progress) => void) {
    const progress = new Channel<Progress>();
    progress.onmessage = onProgress;
    return invoke<void>("install_update", { version, progress });
  },
};
