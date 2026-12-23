import type { NavigatorScreenParams } from "@react-navigation/native";

import type { ClientBooking, GarageVehicle } from "../api/clientAccount";
import type { InspectionBooking } from "../api/bookings";
import type { FinanceExpense } from "../api/finance";
import type { ClientPageRow } from "../api/directory";
import type { ShopPart, UsedPartListItem } from "../api/partsShop";
import type { LaximoCategory, VinVehicle } from "../api/laximo";
import type { PublicOrg } from "../api/publicOrgs";
import type { SectionRouteParams } from "../screens/SectionScreen";

/** Экраны таб-навигаторов внутри Main (staff + client). */
export type AppTabsParamList = {
  Today: undefined;
  Bookings: undefined;
  Orders: undefined;
  Planner: undefined;
  Chats: { focusChatId?: number } | undefined;
  More: undefined;
  ClientGarage: undefined;
  ClientBookings: undefined;
  ClientSearch: undefined;
  ClientCart: undefined;
  ClientMore: undefined;
};

export type RootStackParamList = {
  Login: undefined;
  ChangePassword: undefined;
  WrongApp: undefined;
  Main: NavigatorScreenParams<AppTabsParamList> | undefined;
  Section: SectionRouteParams;
  Search: undefined;
  BookingDetail: { id: number };
  BookingNew:
    | { zoneId?: number; date?: string; booking?: InspectionBooking }
    | undefined;
  OrderDetail: { id: number };
  OrderForm:
    | { orderId?: number; draftToken?: string; bookingId?: number }
    | undefined;
  Warehouse: undefined;
  PickupVerify: undefined;
  Finance: undefined;
  ExpenseForm: { expense?: FinanceExpense } | undefined;
  Reports: undefined;
  Clients: undefined;
  ClientDetail: { client: ClientPageRow };
  ClientHistory: undefined;
  ClientOrder: { orderId: number };
  ClientBookingNew: { organizationId?: string; vehicleId?: number } | undefined;
  ClientBookingDetail: { bookingId: number; preview?: ClientBooking };
  Notifications: undefined;
  Chats: undefined;
  ChatThread: { chatId: number; title?: string };
  NewClientChat: undefined;
  ClientProfile: undefined;
  ClientVehicle: { vehicle: GarageVehicle; orgName?: string | null };
  ClientVehicleForm:
    | {
        vehicle?: GarageVehicle;
        organizationId?: string;
        prefillVin?: string;
        prefillPlate?: string;
      }
    | undefined;
  ClientPartDetail: { part: ShopPart; basketName?: string };
  ClientUsedPart: { partId: number; preview?: UsedPartListItem };
  ClientVin: { vin: string };
  ClientVinCatalog: { vehicle: VinVehicle };
  ClientVinCategory: { vehicle: VinVehicle; category: LaximoCategory };
  ClientVinDetails: {
    vehicle: VinVehicle;
    unitId?: string;
    quickGroupId?: string;
    title: string;
  };
  ClientVinOffers: { vehicle?: VinVehicle; oem: string; name?: string };
  ClientCheckout: { basketId?: number } | undefined;
  ClientPayment: { sessionId: string };
  ClientPurchases: undefined;
  ClientOrgsList: undefined;
  ClientOrgDetail: { orgId: string; org?: PublicOrg };
  Employees: undefined;
  MyPayroll: { year?: number; month?: number } | undefined;
  EmployeeDetail:
    | { card?: import("../api/employees").EmployeeCard }
    | undefined;
  ContractorDetail:
    | { contractor?: import("../api/directory").Contractor }
    | undefined;
  Contractors: undefined;
  ExpenseArticles: undefined;
  Settings: undefined;
};
