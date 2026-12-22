import type { SupabaseClient } from '@supabase/supabase-js'
import type { ReportClientGetter } from '../src/areas/doctor/backend/report-file-transport'
// Strict compile-only assertion: an existing authenticated Portal client can
// supply the narrow C port without importing/constructing a client in C.
type Assert<T extends true> = T
export type PortalClientCompatible = Assert<(() => SupabaseClient) extends ReportClientGetter ? true : false>
