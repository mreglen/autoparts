import {
  AUTOSERVICE_PERMISSION,
  canAccessAutoserviceSection,
  canAccessAutoserviceSettingsPermission,
  canEditClientMarkupSettings,
  getDefaultAutoserviceStaffPath,
  hasAnyAutoservicePermission,
  hasAutoservicePermission,
} from './autoservicePermissions';
import {
  canAccessAutoserviceClientMenu,
  canAccessAutoserviceStaffMenu,
} from './autoservicePublic';
import { getAvailableTabs } from '../pages/Profile/menu/profileMenuConfig';
import {
  CABINET_MODE_AUTOSERVICE,
  CABINET_MODE_ADMIN,
  CABINET_MODE_BUYER,
  CABINET_MODE_SELLER,
  getAvailableCabinetModes,
  getDefaultCabinetMode,
  showCabinetModeSwitch,
} from './cabinetMode';

const employee = {
  is_employee: true,
  is_director: false,
  is_seller: false,
  is_admin: false,
  organization_id: 'org-1',
  organization_is_autoservice: true,
};

const autoserviceModeOptions = {
  showAutoservice: true,
  autoserviceOrganizationId: 'org-1',
  cabinetMode: CABINET_MODE_AUTOSERVICE,
  organizationIsAutoservice: true,
};

describe('autoservicePermissions', () => {
  it('allows director bypass without explicit codes', () => {
    const director = { ...employee, is_director: true, is_employee: false };
    expect(hasAutoservicePermission(director, [], AUTOSERVICE_PERMISSION.orders)).toBe(true);
    expect(canAccessAutoserviceSettingsPermission(director, [])).toBe(true);
  });

  it('requires explicit autoservice codes for employees', () => {
    expect(hasAutoservicePermission(employee, [], AUTOSERVICE_PERMISSION.orders)).toBe(false);
    expect(
      hasAutoservicePermission(employee, [AUTOSERVICE_PERMISSION.orders], AUTOSERVICE_PERMISSION.orders),
    ).toBe(true);
    expect(hasAnyAutoservicePermission(employee, [AUTOSERVICE_PERMISSION.planner])).toBe(true);
  });

  it('maps route sections to permission codes', () => {
    expect(canAccessAutoserviceSection(employee, [AUTOSERVICE_PERMISSION.finance], 'finance')).toBe(true);
    expect(canAccessAutoserviceSection(employee, [], 'finance')).toBe(false);
    expect(canAccessAutoserviceSection(employee, [AUTOSERVICE_PERMISSION.orders], 'orders')).toBe(true);
    expect(canAccessAutoserviceSection(employee, [], 'payroll')).toBe(true);
    expect(canAccessAutoserviceSection({ ...employee, is_director: true }, [], 'payroll')).toBe(false);
    expect(
      canAccessAutoserviceSection(employee, [AUTOSERVICE_PERMISSION.settings], 'settings'),
    ).toBe(true);
    expect(canAccessAutoserviceSection(employee, [AUTOSERVICE_PERMISSION.clients], 'clients')).toBe(true);
  });

  it('returns first available staff path for employee', () => {
    expect(getDefaultAutoserviceStaffPath(employee, [AUTOSERVICE_PERMISSION.clients])).toBe('/autoservice/clients');
    expect(getDefaultAutoserviceStaffPath(employee, [AUTOSERVICE_PERMISSION.planner])).toBe('/autoservice/planner');
    expect(getDefaultAutoserviceStaffPath(employee, [AUTOSERVICE_PERMISSION.orders])).toBe('/autoservice/orders');
    expect(getDefaultAutoserviceStaffPath(employee, [])).toBe('/garage');
  });

  it('controls client markup settings editing', () => {
    expect(canEditClientMarkupSettings(employee, [])).toBe(false);
    expect(
      canEditClientMarkupSettings(employee, [AUTOSERVICE_PERMISSION.markup]),
    ).toBe(true);
    expect(canEditClientMarkupSettings({ ...employee, is_director: true }, [])).toBe(true);
    expect(
      canEditClientMarkupSettings({ ...employee, organization_is_autoservice: false }, [AUTOSERVICE_PERMISSION.markup]),
    ).toBe(false);
  });

  it('denies order sections without the full orders permission', () => {
    expect(canAccessAutoserviceSection(employee, [], 'orders')).toBe(false);
    expect(canAccessAutoserviceSection(employee, [], 'order-form')).toBe(false);
    expect(canAccessAutoserviceSection(employee, [], 'order-print')).toBe(false);
    expect(canAccessAutoserviceSection(employee, [AUTOSERVICE_PERMISSION.orders], 'order-form')).toBe(true);
  });
});

describe('deterministic cabinet modes', () => {
  it('plain buyer gets only buyer mode', () => {
    const buyer = { is_buyer: true };
    expect(getAvailableCabinetModes(buyer)).toEqual([CABINET_MODE_BUYER]);
    expect(getDefaultCabinetMode(buyer)).toBe(CABINET_MODE_BUYER);
    expect(showCabinetModeSwitch(buyer)).toBe(false);
  });

  it('seller org staff gets only seller mode', () => {
    const sellerStaff = {
      is_director: true,
      organization_id: 'org-2',
      organization_is_autoservice: false,
      organization_is_seller_business: true,
    };
    expect(getAvailableCabinetModes(sellerStaff)).toEqual([CABINET_MODE_SELLER]);
    expect(getDefaultCabinetMode(sellerStaff)).toBe(CABINET_MODE_SELLER);
    expect(showCabinetModeSwitch(sellerStaff)).toBe(false);
  });

  it('autoservice org staff gets only autoservice mode', () => {
    const modes = getAvailableCabinetModes(employee);
    expect(modes).toEqual([CABINET_MODE_AUTOSERVICE]);
    expect(getDefaultCabinetMode(employee)).toBe(CABINET_MODE_AUTOSERVICE);
    expect(showCabinetModeSwitch(employee)).toBe(false);
  });

  it('dual org staff keeps seller+autoservice switch', () => {
    const dualStaff = {
      ...employee,
      organization_is_autoservice: true,
      organization_is_seller_business: true,
    };
    expect(getAvailableCabinetModes(dualStaff)).toEqual([
      CABINET_MODE_SELLER,
      CABINET_MODE_AUTOSERVICE,
    ]);
    expect(showCabinetModeSwitch(dualStaff)).toBe(true);
  });

  it('admin gets all modes', () => {
    const admin = { is_admin: true };
    const modes = getAvailableCabinetModes(admin, { autoserviceOrganizationId: 'org-1' });
    expect(modes).toEqual([
      CABINET_MODE_BUYER,
      CABINET_MODE_SELLER,
      CABINET_MODE_AUTOSERVICE,
      CABINET_MODE_ADMIN,
    ]);
    expect(getDefaultCabinetMode(admin)).toBe(CABINET_MODE_ADMIN);
    expect(showCabinetModeSwitch(admin, { autoserviceOrganizationId: 'org-1' })).toBe(true);
  });

  it('main org employee always has buyer plus granted cabinets', () => {
    const mainOrgEmployee = {
      ...employee,
      organization_has_admin_director: true,
      cabinet_seller_enabled: false,
      cabinet_autoservice_enabled: false,
    };
    expect(getAvailableCabinetModes(mainOrgEmployee)).toEqual([CABINET_MODE_BUYER]);
    expect(showCabinetModeSwitch(mainOrgEmployee)).toBe(false);

    const withSeller = { ...mainOrgEmployee, cabinet_seller_enabled: true };
    expect(getAvailableCabinetModes(withSeller)).toEqual([CABINET_MODE_BUYER, CABINET_MODE_SELLER]);
    expect(showCabinetModeSwitch(withSeller)).toBe(true);

    const withBoth = {
      ...mainOrgEmployee,
      cabinet_seller_enabled: true,
      cabinet_autoservice_enabled: true,
    };
    expect(getAvailableCabinetModes(withBoth)).toEqual([
      CABINET_MODE_BUYER,
      CABINET_MODE_SELLER,
      CABINET_MODE_AUTOSERVICE,
    ]);
  });

  it('main org employee cabinets beat org type rules', () => {
    // Даже если главная организация — dual (seller+autoservice), сотрудник
    // получает кабинеты только по выданным флагам.
    const mainOrgEmployee = {
      ...employee,
      organization_has_admin_director: true,
      organization_is_autoservice: true,
      organization_is_seller_business: true,
      cabinet_seller_enabled: false,
      cabinet_autoservice_enabled: true,
    };
    expect(getAvailableCabinetModes(mainOrgEmployee)).toEqual([
      CABINET_MODE_BUYER,
      CABINET_MODE_AUTOSERVICE,
    ]);
  });
});

describe('autoservice staff cabinet menu', () => {
  it('shows staff sections by permissions in autoservice mode', () => {
    const options = {
      ...autoserviceModeOptions,
      permissionCodes: [AUTOSERVICE_PERMISSION.orders, AUTOSERVICE_PERMISSION.clients],
    };

    expect(canAccessAutoserviceStaffMenu(employee, options)).toBe(true);

    const tabs = getAvailableTabs(employee, options.permissionCodes, options);
    const staffTab = tabs.find((tab) => tab.id === 'autoservice-staff');
    expect(staffTab).toBeDefined();
    const ids = staffTab.submenu.map((item) => item.id);
    expect(ids).toContain('autoservice-orders');
    expect(ids).toContain('autoservice-clients');
    expect(ids).not.toContain('autoservice-finance');
    expect(ids).not.toContain('autoservice-settings');
  });

  it('employee without permissions gets only the payroll staff tab', () => {
    const options = { ...autoserviceModeOptions, permissionCodes: [] };

    const tabs = getAvailableTabs(employee, [], options);
    const staffTab = tabs.find((tab) => tab.id === 'autoservice-staff');
    expect(staffTab?.submenu?.map((item) => item.id)).toEqual(['autoservice-payroll']);
    // базовые табы кабинета автосервиса остаются
    expect(tabs.map((tab) => tab.id)).toContain('dashboard-autoservice');
    expect(tabs.map((tab) => tab.id)).toContain('purchases');
  });

  it('client autoservice menu is hidden in autoservice staff mode', () => {
    const options = { ...autoserviceModeOptions, permissionCodes: [] };
    expect(canAccessAutoserviceClientMenu(employee, options)).toBe(false);
  });
});
