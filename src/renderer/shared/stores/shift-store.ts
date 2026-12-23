import { create } from "zustand";
import type { MyShiftState } from "@shared/types/shift";

type ShiftStore = {
  /** The signed-in employee's shift (custom profile "shiftTracking"), polled by App.tsx every minute;
   * null until the first answer (or for a business without shifts). */
  state: MyShiftState | null;
  setState: (state: MyShiftState | null) => void;
  /** A shift to open on the Shifts screen (a Windows notification was clicked). */
  openShiftId: string | null;
  setOpenShiftId: (id: string | null) => void;
};

export const useShiftStore = create<ShiftStore>((set) => ({
  state: null,
  setState: (state) => set({ state }),
  openShiftId: null,
  setOpenShiftId: (openShiftId) => set({ openShiftId })
}));
