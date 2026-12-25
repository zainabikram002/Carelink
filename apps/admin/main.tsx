import { Route } from 'react-router-dom'
import { RequireRole } from '../../src/auth/RequireRole'
import { SignIn } from '../../src/auth/SignIn'
import { roleHome } from '../../src/contract/routes'
import { siteRoles } from '../../src/contract/enums'
import { AuthFrame, mountSite } from '../../src/areas/shared/SiteShell'
import { Dashboard } from '../../src/areas/shared/Dashboard'

mountSite(
  'admin',
  <>
    <Route
      path="/"
      element={
        <AuthFrame>
          <SignIn />
        </AuthFrame>
      }
    />
    {siteRoles.admin.map((role) => (
      <Route
        key={role}
        path={roleHome[role] + '/*'}
        element={
          <RequireRole roles={[role]}>
            <Dashboard />
          </RequireRole>
        }
      />
    ))}
  </>,
)
