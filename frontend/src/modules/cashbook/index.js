/**
 * @fileoverview Cổng Giao tiếp Duy nhất (Public Facade) của Module Giao diện Sổ quỹ (`frontend/src/modules/cashbook/index.js`).
 */

import { registerFrontendModule } from '../moduleRegistry';
import CashbookPage from './pages/CashbookPage';

export const cashbookFrontendModule = registerFrontendModule({
  moduleKey: 'cashbook',
  requiredTenantModule: 'finance',
  title: 'Sổ quỹ & Đối soát thu – chi',
  routes: [
    {
      path: '/accounting/cashbook',
      allowedRoles: ['admin', 'principal', 'accountant']
    }
  ]
});

export { CashbookPage };
export default CashbookPage;
