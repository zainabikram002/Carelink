import { mountPreview } from '../../src/Preview'
import { adminRoles } from '../../src/contract/enums'
import { Hospital, ShieldCheck } from 'lucide-react'

mountPreview('admin', adminRoles, [Hospital, ShieldCheck])
