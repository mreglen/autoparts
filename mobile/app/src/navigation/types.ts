import type { GarageVehicle } from "../api/clientAccount";
import type { ClientPageRow } from "../api/directory";
import type { LaximoCategory, VinVehicle } from "../api/laximo";
import type { ShopPart } from "../api/partsShop";
import type { PublicOrg } from "../api/publicOrgs";
import type { SectionRouteParams } from "../screens/SectionScreen";

export type RootStackParamList = {
  Login: undefined;
  ChangePassword: undefined;
  WrongApp: undefined;
  Main: { screen?: string } | undefined;
  Section: SectionRouteParams;
  Search: undefined;
  BookingDetail: { id: number };
  BookingNew: undefined;
  OrderDetail: { id: number };
  OrderForm:
    | { orderId?: number; draftToken?: string; bookingId?: number }
    | undefined;
  Warehouse: undefined;
  Finance: undefined;
  Reports: undefined;
  Clients: undefined;
  ClientDetail: { client: ClientPageRow };
  ClientHistory: undefined;
  ClientOrder: { orderId: number };
  ClientBookingNew: undefined;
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
  Contractors: undefined;
  ExpenseArticles: undefined;
  Settings: undefined;
};
