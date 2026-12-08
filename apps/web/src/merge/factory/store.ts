import { create } from "zustand";

interface FactoryCardState {
  readonly openByTaskKey: Readonly<Record<string, boolean>>;
  readonly setOpen: (taskKey: string, open: boolean) => void;
}

/** A missing entry means "no explicit choice yet", so the card falls back to its running default. */
export const useFactoryCardStore = create<FactoryCardState>((set) => ({
  openByTaskKey: {},
  setOpen: (taskKey, open) =>
    set((state) => ({ openByTaskKey: { ...state.openByTaskKey, [taskKey]: open } })),
}));
