import { create } from "zustand";

interface FactoryCardState {
  readonly openByThreadKey: Readonly<Record<string, boolean>>;
  readonly toggle: (threadKey: string) => void;
  readonly close: (threadKey: string) => void;
}

export const useFactoryCardStore = create<FactoryCardState>((set) => ({
  openByThreadKey: {},
  toggle: (threadKey) =>
    set((state) => ({
      openByThreadKey: { ...state.openByThreadKey, [threadKey]: !state.openByThreadKey[threadKey] },
    })),
  close: (threadKey) =>
    set((state) => ({ openByThreadKey: { ...state.openByThreadKey, [threadKey]: false } })),
}));
