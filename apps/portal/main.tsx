import { mountPreview } from '../../src/Preview'
import { portalRoles } from '../../src/contract/enums'
import { HeartPulse, Stethoscope, FlaskConical } from 'lucide-react'

mountPreview('portal', portalRoles, [HeartPulse, Stethoscope, FlaskConical])
