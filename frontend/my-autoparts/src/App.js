// src/App.jsx
import { Suspense, useEffect } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { prefetchKeyChunks } from './utils/prefetchChunks';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { fetchProfile, logout } from './redux/slices/AuthSlice';
import { clearAuthTokens } from './utils/apiClient';
import { subscribeToPushNotifications } from './redux/slices/ChatSlice';
import { fetchPublicSiteConfig, fetchSiteQuickLinks } from './redux/slices/PublicInfoSlice';
import { isAuthEngagementError } from './utils/authSessionUtils';

import ErrorBoundary from './components/ErrorBoundary/ErrorBoundary';
import { captureBoundaryError } from './utils/sentry';
import AuthSessionRenew from './components/AuthSessionRenew/AuthSessionRenew';
import RouteFallback from './components/RouteFallback';
import RequireAuth from './components/auth/RequireAuth';
import AuthLoadingScreen from './components/AuthLoadingScreen/AuthLoadingScreen';
import CookieBanner from './components/Legal/CookieBanner';
import PullToRefresh from './components/PullToRefresh/PullToRefresh';
import useRouteManifest from './hooks/useRouteManifest';
import MainLayout from './layouts/MainLayout';
import ProfileWithMenuLayout from './layouts/ProfileWithMenuLayout';
import { useShowSiteReviews, useShowWarehouseInventory } from './utils/siteReviewsPublic';
import {
  useShowAutoservice,
  useAutoserviceOrganizationId,
  canAccessAutoserviceStaffMenu,
  canAccessAutoserviceSettings,
  canAccessAutoserviceClientMenu,
} from './utils/autoservicePublic';
import {
  canAccessAutoserviceSection,
  getDefaultAutoserviceStaffPath,
} from './utils/autoservicePermissions';
import {
  CABINET_MODE_AUTOSERVICE,
  getCabinetMode,
  getDefaultPathForCabinetMode,
} from './utils/cabinetMode';
import { buildAutopartsRedirectSeo, PageSeoHelmet } from './utils/pageSeo';

import { isPwaStandalone, PWA_START_PATH } from './utils/pwaStandalone';
import { markAppPaintReady } from './utils/appSplash';

// Eager: публичный каталог и первый экран
import Authorization from './pages/Autorization/Authorization';
import PasswordReset from './pages/Autorization/PasswordReset/PasswordReset';
import AutoParts from './pages/AutoParts/AutoParts';
import Main from './pages/Main/Main';
import FindRedirectPage from './pages/Find/FindRedirectPage';
import CartPage from './pages/Cart/CartPage';

// Lazy: вторичные публичные страницы
const AboutCompany = lazyWithRetry(() => import('./pages/About/AboutCompany'));
const DeliveryPage = lazyWithRetry(() => import('./pages/About/DeliveryPage'));
const PaymentPage = lazyWithRetry(() => import('./pages/About/PaymentPage'));
const PrivacyPolicyPage = lazyWithRetry(() => import('./pages/About/PrivacyPolicyPage'));
const PersonalDataConsentPage = lazyWithRetry(() => import('./pages/About/PersonalDataConsentPage'));
const PublicOfferPage = lazyWithRetry(() => import('./pages/About/PublicOfferPage'));
const CookiePolicyPage = lazyWithRetry(() => import('./pages/About/CookiePolicyPage'));
const UsedPartsFiltersPage = lazyWithRetry(() => import('./pages/AutoParts/UsedParts/UsedPartsFiltersPage'));
const NewPartsFiltersPage = lazyWithRetry(() => import('./pages/AutoParts/NewParts/NewPartsFiltersPage'));
const NewPartDetailPage = lazyWithRetry(() => import('./pages/AutoParts/NewParts/NewPartDetailPage'));
const NewPartOpenPage = lazyWithRetry(() => import('./pages/AutoParts/NewParts/NewPartOpenPage'));
const NewPartsBrandLandingPage = lazyWithRetry(() => import('./pages/AutoParts/NewParts/NewPartsBrandLandingPage'));
const NewPartsCategoryLandingPage = lazyWithRetry(() => import('./pages/AutoParts/NewParts/NewPartsCategoryLandingPage'));
const VinCatalogPage = lazyWithRetry(() => import('./pages/AutoParts/VinCatalog/VinCatalogPage'));
const UsedPartsBrandLandingPage = lazyWithRetry(() => import('./pages/AutoParts/UsedParts/UsedPartsBrandLandingPage'));
const UsedPartsCategoryLandingPage = lazyWithRetry(() => import('./pages/AutoParts/UsedParts/UsedPartsCategoryLandingPage'));
const UsedPartsGeoLandingPage = lazyWithRetry(() => import('./pages/AutoParts/UsedParts/UsedPartsGeoLandingPage'));
const CatalogPage = lazyWithRetry(() => import('./pages/Catalog/CatalogPage'));
const PartDetail = lazyWithRetry(() => import('./pages/PartDetail/PartDetail'));
const NotFound = lazyWithRetry(() => import('./pages/NotFound/NotFound'));
const ProductNotFound = lazyWithRetry(() => import('./pages/Chat/ProductNotFound'));

// Lazy: кабинет продавца
const ProfilePage = lazyWithRetry(() => import('./pages/Profile/ProfilePage'));
const NotificationSettingsPage = lazyWithRetry(() => import('./pages/Profile/NotificationSettingsPage'));
const NotificationCenterPage = lazyWithRetry(() => import('./pages/Profile/NotificationCenterPage'));
const MyParts = lazyWithRetry(() => import('./pages/MyParts/MyParts'));
const AddPart = lazyWithRetry(() => import('./pages/MyParts/AddPart/AddPart'));
const EditPart = lazyWithRetry(() => import('./pages/MyParts/EditPart/EditPart'));
const ResubmitPart = lazyWithRetry(() => import('./pages/MyParts/ResubmitPart/ResubmitPart'));
const EditPendingPart = lazyWithRetry(() => import('./pages/MyParts/EditPendingPart/EditPendingPart'));
const StockInList = lazyWithRetry(() => import('./pages/StockIn/StockInList'));
const StockOutList = lazyWithRetry(() => import('./pages/StockOut').then((m) => ({ default: m.StockOutList })));
const OrderRegistration = lazyWithRetry(() => import('./pages/Cart/OrderRegistration'));
const NewPartsOrderRegistration = lazyWithRetry(() => import('./pages/Cart/NewPartsOrderRegistration'));
const NewPartsPaymentPage = lazyWithRetry(() => import('./pages/Cart/NewPartsPaymentPage'));
const SalesOrdersPage = lazyWithRetry(() => import('./pages/Sales/SalesOrdersPage'));
const PurchasesOrdersPage = lazyWithRetry(() => import('./pages/Sales/PurchasesOrdersPage'));
const SalesReturnsPage = lazyWithRetry(() => import('./pages/Sales/SalesReturnsPage'));
const PurchasesReturnsPage = lazyWithRetry(() => import('./pages/Sales/PurchasesReturnsPage'));
const ProfileFavoritesPage = lazyWithRetry(() => import('./pages/Profile/ProfileFavoritesPage'));
const ProfileViewsPage = lazyWithRetry(() => import('./pages/Profile/ProfileViewsPage'));
const ProfileSubscriptionsPage = lazyWithRetry(() => import('./pages/Profile/ProfileSubscriptionsPage'));
const WarehouseSalesPage = lazyWithRetry(() => import('./pages/Sales/WarehouseSalesPage'));
const FinancePage = lazyWithRetry(() => import('./pages/Finance/FinancePage'));
const DashboardPage = lazyWithRetry(() => import('./pages/Dashboard/DashboardPage'));
const DesignSystemPage = lazyWithRetry(() => import('./pages/DesignSystem/DesignSystemPage'));
const EmployeesPage = lazyWithRetry(() => import('./pages/Profile/EmployeesPage'));
const ContractorsPage = lazyWithRetry(() => import('./pages/Profile/ContractorsPage'));
const ClientsPage = lazyWithRetry(() => import('./pages/Profile/ClientsPage'));
const StorageAddressesPage = lazyWithRetry(() => import('./pages/Profile/StorageAddressesPage'));
const WmsStoragesPage = lazyWithRetry(() => import('./pages/Warehouse/WmsStoragesPage'));
const WarehouseScanPage = lazyWithRetry(() => import('./pages/Warehouse/WarehouseScanPage'));
const LabelQrResolvePage = lazyWithRetry(() => import('./pages/Warehouse/LabelQrResolvePage'));
const AutoserviceApplicationsPage = lazyWithRetry(() => import('./pages/Moderation/AutoserviceApplicationsPage'));
const SellersModerationPage = lazyWithRetry(() => import('./pages/Moderation/SellersModerationPage'));
const ProductModeration = lazyWithRetry(() => import('./pages/Moderation/ProductModeration/ProductModeration'));
const OrganizationProductModerationPage = lazyWithRetry(() => import('./pages/Moderation/ProductModeration/OrganizationProductModerationPage'));
const SellersPage = lazyWithRetry(() => import('./pages/Profile/SellersPage'));
const SellerWorkspacePage = lazyWithRetry(() => import('./pages/Profile/SellerWorkspacePage'));
const Organization = lazyWithRetry(() => import('./pages/Settings/Organization'));
const VehiclesList = lazyWithRetry(() => import('./pages/Vehicles/VehiclesList'));
const AddVehiclePage = lazyWithRetry(() => import('./pages/Vehicles/AddVehiclePage'));
const EditVehiclePage = lazyWithRetry(() => import('./pages/Vehicles/EditVehiclePage'));
const SellerPartCardPage = lazyWithRetry(() => import('./pages/SellerPartCard/SellerPartCardPage'));
const OrganizationsPage = lazyWithRetry(() => import('./pages/Organizations/OrganizationsPage'));
const OrganizationPublicPage = lazyWithRetry(() => import('./pages/Organizations/OrganizationPublicPage'));
const PublicUserProfilePage = lazyWithRetry(() => import('./pages/PublicProfiles/PublicUserProfilePage'));
const ReviewsPage = lazyWithRetry(() => import('./pages/About/ReviewsPage'));
const AutoserviceClientsPage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceClientsPage'));
const AutoserviceSettingsPage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceSettingsPage'));
const AutoserviceOrdersPage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceOrdersPage'));
const AutoserviceOrderFormPage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceOrderFormPage'));
const RepairOrderPrintPage = lazyWithRetry(() => import('./pages/Autoservice/RepairOrderPrintPage'));
const RepairOrderUpdPrintPage = lazyWithRetry(() => import('./pages/Autoservice/RepairOrderUpdPrintPage'));
const RepairOrderInvoicePrintPage = lazyWithRetry(() => import('./pages/Autoservice/RepairOrderInvoicePrintPage'));
const RepairOrderPaymentReceiptPrintPage = lazyWithRetry(() => import('./pages/Autoservice/RepairOrderPaymentReceiptPrintPage'));
const AutoserviceWelcomePage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceWelcomePage'));
const AutoserviceRepairBookingPage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceRepairBookingPage'));
const AutoservicePlannerPage = lazyWithRetry(() => import('./pages/Autoservice/AutoservicePlannerPage'));
const AutoservicePlannerTVPage = lazyWithRetry(() => import('./pages/Autoservice/AutoservicePlannerTVPage'));
const EvakLoginPage = lazyWithRetry(() => import('./pages/Evak/EvakLoginPage'));
const EvakSsoPage = lazyWithRetry(() => import('./pages/Evak/EvakSsoPage'));
const EvakLayout = lazyWithRetry(() => import('./pages/Evak/EvakLayout'));
const EvakDashboardPage = lazyWithRetry(() => import('./pages/Evak/EvakDashboardPage'));
const EvakRidesPage = lazyWithRetry(() => import('./pages/Evak/EvakRidesPage'));
const EvakExpensesPage = lazyWithRetry(() => import('./pages/Evak/EvakExpensesPage'));
const EvakHistoryPage = lazyWithRetry(() => import('./pages/Evak/EvakHistoryPage'));
const EvakDriversPage = lazyWithRetry(() => import('./pages/Evak/EvakDriversPage'));
const EvakSsoBridgePage = lazyWithRetry(() => import('./pages/Evak/EvakSsoBridgePage'));
const AutoserviceFinancePage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceFinancePage'));
const AutoserviceExpenseFormPage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceExpenseFormPage'));
const AutoserviceMyPayrollPage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceMyPayrollPage'));
const AutoserviceReportsPage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceReportsPage'));
const AutoserviceInspectionsPage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceInspectionsPage'));
const AutoserviceWarehousePage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceWarehousePage'));
const AutoserviceDashboardPage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceDashboardPage'));
const AutoserviceWarehouseReceiptsPage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceWarehouseReceiptsPage'));
const AutoserviceWarehouseExpensesPage = lazyWithRetry(() => import('./pages/Autoservice/AutoserviceWarehouseExpensesPage'));
const GaragePage = lazyWithRetry(() => import('./pages/Garage/GaragePage'));
const GarageRepairHistoryPage = lazyWithRetry(() => import('./pages/Garage/GarageRepairHistoryPage'));
const LaximoCatalogSandboxPage = lazyWithRetry(() => import('./pages/Laximo/LaximoCatalogSandboxPage'));

// Lazy: интеграции
const PrintSettings = lazyWithRetry(() => import('./pages/Settings/PrintSettings'));
const IntegrationPage = lazyWithRetry(() => import('./pages/Settings/IntegrationPage'));
const AvitoIntegrationPage = lazyWithRetry(() => import('./pages/Settings/AvitoIntegrationPage'));
const AvitoNomenclaturePage = lazyWithRetry(() => import('./pages/Settings/AvitoNomenclaturePage'));
const DromIntegrationPage = lazyWithRetry(() => import('./pages/Settings/DromIntegrationPage'));
const DromNomenclaturePage = lazyWithRetry(() => import('./pages/Settings/DromNomenclaturePage'));

// Lazy: чат
const ChatsHubPage = lazyWithRetry(() => import('./pages/Chat/ChatsHubPage'));

// Lazy: админка
const AdminPanelPage = lazyWithRetry(() => import('./pages/Admin/AdminPanelPage'));
const AuditLogPage = lazyWithRetry(() => import('./pages/Admin/AuditLogPage'));
const AdminUsersPage = lazyWithRetry(() => import('./pages/Admin/AdminUsersPage'));
const AdminVpnPage = lazyWithRetry(() => import('./pages/Admin/AdminVpnPage'));
const AdminSmsPage = lazyWithRetry(() => import('./pages/Admin/AdminSmsPage'));
const RosskoSettingsPage = lazyWithRetry(() => import('./pages/Admin/RosskoSettingsPage'));
const SitePaymentsPage = lazyWithRetry(() => import('./pages/Admin/SitePaymentsPage'));
const SitePaymentsHistoryPage = lazyWithRetry(() => import('./pages/Admin/SitePaymentsHistoryPage'));
const SeoPage = lazyWithRetry(() => import('./pages/Admin/SeoPage'));
const SeoSeedQueuePage = lazyWithRetry(() => import('./pages/Admin/analytics/SeoSeedQueuePage'));

function LazyRoute({ children }) {
  return <Suspense fallback={<RouteFallback />}>{children}</Suspense>;
}

function RouteManifestSwitcher() {
  useRouteManifest();
  return null;
}

// Component to handle Service Worker navigation messages
function ServiceWorkerNavigationHandler() {
  const navigate = useNavigate();

  useEffect(() => {
    const handleNavigateToChat = (event) => {
      const storedToken = localStorage.getItem('token');
      if (!storedToken) {
        navigate('/auth', { replace: true });
        return;
      }
      const { chatId, url } = event.detail;
      if (url) {
        navigate(url, { state: { scrollToBottom: true } });
        return;
      }
      if (chatId) {
        console.log('[App] Navigating to chat from notification:', chatId);
        navigate(`/chats?source=garage&chatId=${chatId}`, { state: { scrollToBottom: true } });
      }
    };

    const handleNavigateToUrl = (event) => {
      const storedToken = localStorage.getItem('token');
      const { url } = event.detail;
      if (!url) return;
      const isPublicPath = url.startsWith('/part/') || url.startsWith('/autoparts');
      if (!storedToken && !isPublicPath) {
        navigate('/auth', { replace: true });
        return;
      }
      navigate(url);
    };

    window.addEventListener('navigateToChat', handleNavigateToChat);
    window.addEventListener('navigateToUrl', handleNavigateToUrl);

    return () => {
      window.removeEventListener('navigateToChat', handleNavigateToChat);
      window.removeEventListener('navigateToUrl', handleNavigateToUrl);
    };
  }, [navigate]);

  return null;
}

function PwaHomeRedirect() {
  if (isPwaStandalone()) {
    return <Navigate to={PWA_START_PATH} replace />;
  }
  return <Main />;
}

function AutopartsRedirect() {
  const seo = buildAutopartsRedirectSeo();
  return (
    <>
      <PageSeoHelmet seo={seo} />
      <Navigate to="/autoparts/new" replace />
    </>
  );
}

function ReviewsRoute() {
  const showSiteReviews = useShowSiteReviews();
  if (!showSiteReviews) {
    return <Navigate to="/" replace />;
  }
  return (
    <LazyRoute>
      <ReviewsPage />
    </LazyRoute>
  );
}

function WarehouseInventoryRoute() {
  const showWarehouseInventory = useShowWarehouseInventory();
  if (!showWarehouseInventory) {
    return <Navigate to="/seller" replace />;
  }
  return (
    <LazyRoute>
      <WmsStoragesPage />
    </LazyRoute>
  );
}

function DashboardIndexRoute() {
  const user = useSelector((state) => state.auth.user);
  const autoserviceOrganizationId = useAutoserviceOrganizationId();
  const mode = getCabinetMode(user, { autoserviceOrganizationId });
  if (mode === CABINET_MODE_AUTOSERVICE) {
    return <Navigate to="/autoservice" replace />;
  }
  return <Navigate to="/seller" replace />;
}

function AutoserviceDashboardRoute() {
  const autoserviceOrganizationId = useAutoserviceOrganizationId();
  const user = useSelector((state) => state.auth.user);
  const cabinetMode = getCabinetMode(user, { autoserviceOrganizationId });

  if (user && !user.is_admin && !user.organization_is_autoservice) {
    return <Navigate to={getDefaultPathForCabinetMode(cabinetMode)} replace />;
  }
  return (
    <RequireAuth>
      <LazyRoute>
        <AutoserviceDashboardPage />
      </LazyRoute>
    </RequireAuth>
  );
}

function AutoserviceClientRoute({ children }) {
  const showAutoservice = useShowAutoservice();
  const autoserviceOrganizationId = useAutoserviceOrganizationId();
  const user = useSelector((state) => state.auth.user);
  const cabinetMode = getCabinetMode(user, { autoserviceOrganizationId });
  const accessOptions = {
    showAutoservice,
    autoserviceOrganizationId,
    cabinetMode,
    organizationIsAutoservice: Boolean(user?.organization_is_autoservice),
  };

  if (!showAutoservice && !user?.is_admin) {
    return <Navigate to="/" replace />;
  }
  if (!canAccessAutoserviceClientMenu(user, accessOptions)) {
    return <Navigate to={getDefaultPathForCabinetMode(cabinetMode)} replace />;
  }
  return (
    <RequireAuth>
      <LazyRoute>
        {children || <GaragePage />}
      </LazyRoute>
    </RequireAuth>
  );
}

function AutoserviceStaffRoute({ section, settingsOnly = false }) {
  const showAutoservice = useShowAutoservice();
  const autoserviceOrganizationId = useAutoserviceOrganizationId();
  const user = useSelector((state) => state.auth.user);
  const permissionCodes = useSelector((state) => state.auth.permissionCodes);
  const profileLoading = useSelector((state) => state.auth.profileLoading);
  const cabinetMode = getCabinetMode(user, { autoserviceOrganizationId });

  if (profileLoading) return <AuthLoadingScreen className="min-h-screen" />;

  const accessOptions = {
    showAutoservice,
    autoserviceOrganizationId,
    cabinetMode,
    organizationIsAutoservice: Boolean(user?.organization_is_autoservice),
    permissionCodes: permissionCodes || [],
  };

  if (!showAutoservice && !user?.is_admin) {
    return <Navigate to="/" replace />;
  }
  if (!canAccessAutoserviceStaffMenu(user, accessOptions)) {
    return <Navigate to="/garage" replace />;
  }
  if (settingsOnly && !canAccessAutoserviceSettings(user, accessOptions)) {
    return <Navigate to={getDefaultAutoserviceStaffPath(user, permissionCodes || [])} replace />;
  }
  if (!canAccessAutoserviceSection(user, permissionCodes || [], section)) {
    return <Navigate to={getDefaultAutoserviceStaffPath(user, permissionCodes || [])} replace />;
  }
  if (section === 'planner') {
    return (
      <LazyRoute>
        <AutoservicePlannerPage />
      </LazyRoute>
    );
  }
  if (section === 'clients') {
    return (
      <LazyRoute>
        <AutoserviceClientsPage />
      </LazyRoute>
    );
  }
  if (section === 'settings') {
    return (
      <LazyRoute>
        <AutoserviceSettingsPage />
      </LazyRoute>
    );
  }
  if (section === 'orders') {
    return (
      <LazyRoute>
        <AutoserviceOrdersPage />
      </LazyRoute>
    );
  }
  if (section === 'order-print') {
    return (
      <LazyRoute>
        <RepairOrderPrintPage />
      </LazyRoute>
    );
  }
  if (section === 'order-upd-print') {
    return (
      <LazyRoute>
        <RepairOrderUpdPrintPage />
      </LazyRoute>
    );
  }
  if (section === 'order-invoice-print') {
    return (
      <LazyRoute>
        <RepairOrderInvoicePrintPage />
      </LazyRoute>
    );
  }
  if (section === 'order-receipt-print') {
    return (
      <LazyRoute>
        <RepairOrderPaymentReceiptPrintPage />
      </LazyRoute>
    );
  }
  if (section === 'order-form') {
    return (
      <LazyRoute>
        <AutoserviceOrderFormPage />
      </LazyRoute>
    );
  }
  if (section === 'inspections') {
    return (
      <LazyRoute>
        <AutoserviceInspectionsPage />
      </LazyRoute>
    );
  }
  if (section === 'finance') {
    return (
      <LazyRoute>
        <AutoserviceFinancePage />
      </LazyRoute>
    );
  }
  if (section === 'expense-form') {
    return (
      <LazyRoute>
        <AutoserviceExpenseFormPage />
      </LazyRoute>
    );
  }
  if (section === 'payroll') {
    return (
      <LazyRoute>
        <AutoserviceMyPayrollPage />
      </LazyRoute>
    );
  }
  if (section === 'reports') {
    return (
      <LazyRoute>
        <AutoserviceReportsPage />
      </LazyRoute>
    );
  }
  if (section === 'warehouse') {
    return (
      <LazyRoute>
        <AutoserviceWarehousePage />
      </LazyRoute>
    );
  }
  if (section === 'warehouse-receipts') {
    return (
      <LazyRoute>
        <AutoserviceWarehouseReceiptsPage />
      </LazyRoute>
    );
  }
  if (section === 'warehouse-expenses') {
    return (
      <LazyRoute>
        <AutoserviceWarehouseExpensesPage />
      </LazyRoute>
    );
  }
  return <Navigate to="/autoservice/orders" replace />;
}

function RedirectLegacyProfileRoute() {
  const { publicCode } = useParams();
  return <Navigate to={`/users/${encodeURIComponent(publicCode || '')}`} replace />;
}

function RoutedErrorBoundary({ children }) {
  const location = useLocation();
  return (
    <ErrorBoundary resetKey={location.pathname} onError={captureBoundaryError}>
      {children}
    </ErrorBoundary>
  );
}

function App() {
  const dispatch = useDispatch();
  const { token, user } = useSelector((state) => state.auth);

  useEffect(() => {
    dispatch(fetchPublicSiteConfig(true));
    dispatch(fetchSiteQuickLinks());
  }, [dispatch]);

  useEffect(() => {
    markAppPaintReady();
  }, []);

  useEffect(() => {
    prefetchKeyChunks({ authenticated: Boolean(user) });
  }, [user]);

  useEffect(() => {
    if (!token) return undefined;

    let cancelled = false;
    const ensurePush = async () => {
      try {
        if (!user) {
          await dispatch(fetchProfile()).unwrap();
        }
        if (!cancelled) {
          dispatch(subscribeToPushNotifications({ prompt: false }));
        }
      } catch (error) {
        if (isAuthEngagementError(error)) {
          clearAuthTokens();
          dispatch(logout());
        }
      }
    };
    ensurePush();
    return () => {
      cancelled = true;
    };
  }, [dispatch, token, user]);

  return (
    <BrowserRouter>
    <RoutedErrorBoundary>
      <AuthSessionRenew />
        <PullToRefresh />
      <CookieBanner />
      <RouteManifestSwitcher />
      <ServiceWorkerNavigationHandler />
      <Routes>
        <Route path="/auth" element={<Authorization />} />
        <Route path="/auth/password-reset" element={<PasswordReset />} />
        <Route
          path="/autoservice/planner-tv"
          element={
            <RequireAuth>
              <LazyRoute>
                <AutoservicePlannerTVPage />
              </LazyRoute>
            </RequireAuth>
          }
        />

        {/* Продукт «Эвакуатор» — полностью отдельная зона, без MainLayout */}
        <Route path="/эвакуатор" element={<Navigate to="/эвакуатор/admin" replace />} />
        <Route path="/эвакуатор/вход" element={<LazyRoute><EvakLoginPage /></LazyRoute>} />
        <Route path="/эвакуатор/sso" element={<LazyRoute><EvakSsoPage /></LazyRoute>} />
        <Route path="/эвакуатор/admin" element={<LazyRoute><EvakLayout /></LazyRoute>}>
          <Route index element={<LazyRoute><EvakDashboardPage /></LazyRoute>} />
          <Route path="reysy" element={<LazyRoute><EvakRidesPage /></LazyRoute>} />
          <Route path="rashody" element={<LazyRoute><EvakExpensesPage /></LazyRoute>} />
          <Route path="istoriya" element={<LazyRoute><EvakHistoryPage /></LazyRoute>} />
          <Route path="voditeli" element={<LazyRoute><EvakDriversPage /></LazyRoute>} />
        </Route>

        <Route path="/" element={<MainLayout />}>
          <Route index element={<PwaHomeRedirect />} />
          <Route path="/find" element={<FindRedirectPage />} />
          <Route path="/autoparts" element={<AutopartsRedirect />} />
          <Route path="/contacts" element={<Navigate to="/about" replace />} />
          <Route path="/autoparts/new/filters" element={<LazyRoute><NewPartsFiltersPage /></LazyRoute>} />
          <Route path="/autoparts/new" element={<AutoParts />} />
          <Route
            path="/autoparts/vin"
            element={(
              <LazyRoute>
                <VinCatalogPage />
              </LazyRoute>
            )}
          />
          <Route path="/autoparts/new/brand/:brandSlug" element={<LazyRoute><NewPartsBrandLandingPage /></LazyRoute>} />
          <Route path="/autoparts/new/category/:categorySlug" element={<LazyRoute><NewPartsCategoryLandingPage /></LazyRoute>} />
          <Route path="/autoparts/new/open" element={<LazyRoute><NewPartOpenPage /></LazyRoute>} />
          <Route path="/autoparts/new/part/:cardId" element={<LazyRoute><NewPartDetailPage /></LazyRoute>} />
          <Route path="/autoparts/used/filters" element={<LazyRoute><UsedPartsFiltersPage /></LazyRoute>} />
          <Route path="/autoparts/used" element={<AutoParts />} />
          <Route path="/autoparts/used/brand/:brandSlug" element={<LazyRoute><UsedPartsBrandLandingPage /></LazyRoute>} />
          <Route path="/autoparts/used/category/:categorySlug" element={<LazyRoute><UsedPartsCategoryLandingPage /></LazyRoute>} />
          <Route path="/autoparts/used/geo/:geoSlug" element={<LazyRoute><UsedPartsGeoLandingPage /></LazyRoute>} />
          <Route path="/catalog" element={<LazyRoute><CatalogPage /></LazyRoute>} />
          <Route path="/about" element={<LazyRoute><AboutCompany /></LazyRoute>} />
          <Route path="/privacy" element={<LazyRoute><PrivacyPolicyPage /></LazyRoute>} />
          <Route path="/personal-data-consent" element={<LazyRoute><PersonalDataConsentPage /></LazyRoute>} />
          <Route path="/offer" element={<LazyRoute><PublicOfferPage /></LazyRoute>} />
          <Route path="/cookie-policy" element={<LazyRoute><CookiePolicyPage /></LazyRoute>} />
          <Route path="/delivery" element={<LazyRoute><DeliveryPage /></LazyRoute>} />
          <Route path="/payment" element={<LazyRoute><PaymentPage /></LazyRoute>} />
          <Route path="/reviews" element={<ReviewsRoute />} />
          <Route
            path="/organizations"
            element={(
              <LazyRoute>
                <OrganizationsPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/organizations/:orgId"
            element={(
              <LazyRoute>
                <OrganizationPublicPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/seller/part-card/:id"
            element={(
              <LazyRoute>
                <SellerPartCardPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/qr/label/:code"
            element={(
              <LazyRoute>
                <LabelQrResolvePage />
              </LazyRoute>
            )}
          />
          <Route
            path="/users/:publicCode"
            element={(
              <LazyRoute>
                <PublicUserProfilePage />
              </LazyRoute>
            )}
          />
          <Route path="/seller/:publicCode" element={<RedirectLegacyProfileRoute />} />
          <Route path="/buyer/:publicCode" element={<RedirectLegacyProfileRoute />} />
          <Route path="/cart" element={<CartPage />} />
          <Route
            path="/order-reg"
            element={(
              <LazyRoute>
                <OrderRegistration />
              </LazyRoute>
            )}
          />
          <Route
            path="/cart/new/checkout"
            element={(
              <LazyRoute>
                <NewPartsOrderRegistration />
              </LazyRoute>
            )}
          />
          <Route
            path="/cart/new/pay/:sessionId"
            element={(
              <LazyRoute>
                <NewPartsPaymentPage />
              </LazyRoute>
            )}
          />
          <Route path="/part/:productId" element={<LazyRoute><PartDetail /></LazyRoute>} />
          <Route path="/product-not-found" element={<LazyRoute><ProductNotFound /></LazyRoute>} />
          <Route path="*" element={<LazyRoute><NotFound /></LazyRoute>} />
        </Route>

        <Route
          element={(
            <RequireAuth>
              <ProfileWithMenuLayout />
            </RequireAuth>
          )}
        >
          <Route
            path="/design-system"
            element={(
              <LazyRoute>
                <DesignSystemPage />
              </LazyRoute>
            )}
          />
          <Route path="/dashboard" element={<DashboardIndexRoute />} />
          <Route
            path="/dashboard/seller"
            element={<Navigate to="/seller" replace />}
          />
          <Route
            path="/dashboard/autoservice"
            element={<Navigate to="/autoservice" replace />}
          />
          <Route
            path="/seller"
            element={(
              <LazyRoute>
                <DashboardPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/autoservice"
            element={(
              <AutoserviceDashboardRoute />
            )}
          />
          <Route
            path="/clients"
            element={(
              <LazyRoute>
                <ClientsPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/profile"
            element={(
              <LazyRoute>
                <ProfilePage />
              </LazyRoute>
            )}
          />
          <Route
            path="/profile/notifications"
            element={(
              <LazyRoute>
                <NotificationSettingsPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/seller/notifications"
            element={(
              <LazyRoute>
                <NotificationCenterPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/autoservice/notifications"
            element={(
              <LazyRoute>
                <NotificationCenterPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/autoservice/evak-sso"
            element={(
              <LazyRoute>
                <EvakSsoBridgePage />
              </LazyRoute>
            )}
          />
          <Route
            path="/profile/notification-center"
            element={(
              <LazyRoute>
                <NotificationCenterPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/profile/favorites"
            element={(
              <LazyRoute>
                <ProfileFavoritesPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/profile/views"
            element={(
              <LazyRoute>
                <ProfileViewsPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/profile/subscriptions"
            element={(
              <LazyRoute>
                <ProfileSubscriptionsPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/my-parts"
            element={(
              <LazyRoute>
                <MyParts />
              </LazyRoute>
            )}
          />
          <Route
            path="/my-parts/add"
            element={(
              <LazyRoute>
                <AddPart />
              </LazyRoute>
            )}
          />
          <Route
            path="/my-parts/drafts/:draftId/edit"
            element={(
              <LazyRoute>
                <AddPart draftMode />
              </LazyRoute>
            )}
          />
          <Route
            path="/my-parts/edit/:id"
            element={(
              <LazyRoute>
                <EditPart />
              </LazyRoute>
            )}
          />
          <Route
            path="/my-parts/resubmit/:id"
            element={(
              <LazyRoute>
                <ResubmitPart />
              </LazyRoute>
            )}
          />
          <Route
            path="/my-parts/edit-pending/:id"
            element={(
              <LazyRoute>
                <EditPendingPart />
              </LazyRoute>
            )}
          />
          <Route
            path="/vehicles"
            element={(
              <LazyRoute>
                <VehiclesList />
              </LazyRoute>
            )}
          />
          <Route
            path="/vehicles/add"
            element={(
              <LazyRoute>
                <AddVehiclePage />
              </LazyRoute>
            )}
          />
          <Route
            path="/vehicles/edit/:id"
            element={(
              <LazyRoute>
                <EditVehiclePage />
              </LazyRoute>
            )}
          />
          <Route
            path="/purchases/orders"
            element={(
              <LazyRoute>
                <PurchasesOrdersPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/purchases/returns"
            element={(
              <LazyRoute>
                <PurchasesReturnsPage />
              </LazyRoute>
            )}
          />
          <Route path="/garage" element={<AutoserviceClientRoute />} />
          <Route
            path="/garage/repairs"
            element={(
              <AutoserviceClientRoute>
                <GarageRepairHistoryPage />
              </AutoserviceClientRoute>
            )}
          />
          <Route path="/garage/orders" element={<Navigate to="/garage/repairs" replace />} />
          <Route
            path="/autoservice/welcome"
            element={(
              <AutoserviceClientRoute>
                <AutoserviceWelcomePage />
              </AutoserviceClientRoute>
            )}
          />
          <Route
            path="/autoservice/repair-booking"
            element={(
              <AutoserviceClientRoute>
                <AutoserviceRepairBookingPage />
              </AutoserviceClientRoute>
            )}
          />
          <Route
            path="/laximo/catalog"
            element={(
              <RequireAuth>
                <LazyRoute>
                  <LaximoCatalogSandboxPage />
                </LazyRoute>
              </RequireAuth>
            )}
          />
          <Route path="/purchases/favorites" element={<Navigate to="/profile/favorites" replace />} />
          <Route path="/purchases/history" element={<Navigate to="/profile/views" replace />} />
          <Route path="/purchases/subscriptions" element={<Navigate to="/profile/subscriptions" replace />} />
          <Route
            path="/sales/orders"
            element={(
              <LazyRoute>
                <SalesOrdersPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/sales/returns"
            element={(
              <LazyRoute>
                <SalesReturnsPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/stock-in"
            element={(
              <LazyRoute>
                <StockInList />
              </LazyRoute>
            )}
          />
          <Route
            path="/stock-out"
            element={(
              <LazyRoute>
                <StockOutList />
              </LazyRoute>
            )}
          />
          <Route
            path="/warehouse-sales"
            element={(
              <LazyRoute>
                <WarehouseSalesPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/finance"
            element={(
              <LazyRoute>
                <FinancePage />
              </LazyRoute>
            )}
          />
          <Route
            path="/settings/employees"
            element={(
              <LazyRoute>
                <EmployeesPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/settings/contractors"
            element={(
              <LazyRoute>
                <ContractorsPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/chats"
            element={(
              <RequireAuth>
                <LazyRoute>
                  <ChatsHubPage />
                </LazyRoute>
              </RequireAuth>
            )}
          />
          <Route
            path="/chats/:chatId"
            element={(
              <RequireAuth>
                <LazyRoute>
                  <ChatsHubPage />
                </LazyRoute>
              </RequireAuth>
            )}
          />
          {['/seller/chats', '/autoservice/chats'].map((base) => (
            <Route
              key={base}
              path={base}
              element={(
                <RequireAuth>
                  <LazyRoute>
                    <ChatsHubPage />
                  </LazyRoute>
                </RequireAuth>
              )}
            />
          ))}
          {['/seller/chats/:chatId', '/autoservice/chats/:chatId'].map((base) => (
            <Route
              key={base}
              path={base}
              element={(
                <RequireAuth>
                  <LazyRoute>
                    <ChatsHubPage />
                  </LazyRoute>
                </RequireAuth>
              )}
            />
          ))}
          <Route
            path="/settings/storage-addresses"
            element={(
              <LazyRoute>
                <StorageAddressesPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/warehouse/inventory"
            element={<WarehouseInventoryRoute />}
          />
          <Route
            path="/warehouse/scan"
            element={(
              <LazyRoute>
                <WarehouseScanPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/settings/organization"
            element={(
              <LazyRoute>
                <Organization />
              </LazyRoute>
            )}
          />
          <Route
            path="/settings/printers"
            element={(
              <LazyRoute>
                <PrintSettings />
              </LazyRoute>
            )}
          />
          <Route
            path="/settings/integration"
            element={(
              <LazyRoute>
                <IntegrationPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/settings/integration/avito"
            element={(
              <LazyRoute>
                <AvitoIntegrationPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/settings/integration/avito/nomenclature"
            element={(
              <LazyRoute>
                <AvitoNomenclaturePage />
              </LazyRoute>
            )}
          />
          <Route
            path="/settings/integration/drom"
            element={(
              <LazyRoute>
                <DromIntegrationPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/settings/integration/drom/nomenclature"
            element={(
              <LazyRoute>
                <DromNomenclaturePage />
              </LazyRoute>
            )}
          />
          <Route
            path="/moderation/pending-sellers"
            element={<Navigate to="/moderation/sellers" replace />}
          />
          <Route
            path="/moderation/autoservice-applications"
            element={<Navigate to="/moderation/autoservices" replace />}
          />
          <Route
            path="/moderation/sellers"
            element={(
              <LazyRoute>
                <SellersModerationPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/moderation/autoservices"
            element={(
              <LazyRoute>
                <AutoserviceApplicationsPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/moderation/products"
            element={(
              <LazyRoute>
                <ProductModeration />
              </LazyRoute>
            )}
          />
          <Route
            path="/moderation/products/:organizationId"
            element={(
              <LazyRoute>
                <OrganizationProductModerationPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/sellers"
            element={(
              <LazyRoute>
                <SellersPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/sellers/:sellerId/workspace"
            element={(
              <LazyRoute>
                <SellerWorkspacePage />
              </LazyRoute>
            )}
          />
          <Route
            path="/admin-settings"
            element={(
              <LazyRoute>
                <AdminPanelPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/admin/seo"
            element={(
              <LazyRoute>
                <SeoPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/admin/seo/queue/:source"
            element={(
              <LazyRoute>
                <SeoSeedQueuePage />
              </LazyRoute>
            )}
          />
          <Route
            path="/admin/seo/queue"
            element={(
              <LazyRoute>
                <SeoSeedQueuePage />
              </LazyRoute>
            )}
          />
          <Route
            path="/admin/audit-log"
            element={(
              <LazyRoute>
                <AuditLogPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/admin/users"
            element={(
              <LazyRoute>
                <AdminUsersPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/admin/vpn"
            element={(
              <LazyRoute>
                <AdminVpnPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/admin/sms"
            element={(
              <LazyRoute>
                <AdminSmsPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/admin/rossko"
            element={(
              <LazyRoute>
                <RosskoSettingsPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/admin/site-payments/history"
            element={(
              <LazyRoute>
                <SitePaymentsHistoryPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/admin/site-payments"
            element={(
              <LazyRoute>
                <SitePaymentsPage />
              </LazyRoute>
            )}
          />
          <Route
            path="/autoservice/inspections"
            element={<AutoserviceStaffRoute section="inspections" />}
          />
          <Route
            path="/autoservice/planner"
            element={<AutoserviceStaffRoute section="planner" />}
          />
          <Route
            path="/autoservice/clients"
            element={<AutoserviceStaffRoute section="clients" />}
          />
          <Route
            path="/autoservice/orders"
            element={<AutoserviceStaffRoute section="orders" />}
          />
          <Route
            path="/autoservice/orders/new"
            element={<AutoserviceStaffRoute section="order-form" />}
          />
          <Route
            path="/autoservice/orders/:orderId/edit"
            element={<AutoserviceStaffRoute section="order-form" />}
          />
          <Route
            path="/autoservice/orders/:orderId/print/upd"
            element={<AutoserviceStaffRoute section="order-upd-print" />}
          />
          <Route
            path="/autoservice/orders/:orderId/print/invoice"
            element={<AutoserviceStaffRoute section="order-invoice-print" />}
          />
          <Route
            path="/autoservice/orders/:orderId/print/receipt"
            element={<AutoserviceStaffRoute section="order-receipt-print" />}
          />
          <Route
            path="/autoservice/orders/:orderId/print"
            element={<AutoserviceStaffRoute section="order-print" />}
          />
          <Route
            path="/autoservice/finance"
            element={<AutoserviceStaffRoute section="finance" />}
          />
          <Route
            path="/autoservice/finance/expenses/new"
            element={<AutoserviceStaffRoute section="expense-form" />}
          />
          <Route
            path="/autoservice/payroll"
            element={<AutoserviceStaffRoute section="payroll" />}
          />
          <Route
            path="/autoservice/reports"
            element={<AutoserviceStaffRoute section="reports" />}
          />
          <Route
            path="/autoservice/warehouse"
            element={<AutoserviceStaffRoute section="warehouse" />}
          />
          <Route
            path="/autoservice/warehouse/receipts"
            element={<AutoserviceStaffRoute section="warehouse-receipts" />}
          />
          <Route
            path="/autoservice/warehouse/expenses"
            element={<AutoserviceStaffRoute section="warehouse-expenses" />}
          />
          <Route
            path="/autoservice/settings"
            element={<AutoserviceStaffRoute section="settings" settingsOnly />}
          />
        </Route>
      </Routes>
    </RoutedErrorBoundary>
    </BrowserRouter>
  );
}

export default App;
