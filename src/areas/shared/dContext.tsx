import { createContext, useContext, type ReactNode } from 'react';
import type { DActor, DApi } from '../../data/d-types';
/**
 * How Module D screens get the data adapter and the signed-in person.
 * Module A's route guard (<RequireRole>) and data/index.ts should provide these. Until then the harness provides the mock.
 */
export interface DContextValue { api: DApi; actor: DActor; userName: string; hospitalName?: string; onSignOut: () => void; isMock: boolean }
const Ctx = createContext<DContextValue | null>(null);
export const DProvider = ({ value, children }: { value: DContextValue; children: ReactNode }) => <Ctx.Provider value={value}>{children}</Ctx.Provider>;
export function useD(): DContextValue { const v = useContext(Ctx); if (!v) throw new Error('useD must be used inside <DProvider>'); return v; }
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');
