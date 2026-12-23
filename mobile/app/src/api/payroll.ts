import { cachedGet } from "../offline";
import type { ReportVehicle } from "./reports";

// --- Персональная зарплата исполнителя (/autoservice/my/payroll) ---

export interface MyPayrollWorkRow {
  work_id?: number | null;
  title: string;
  qty?: number | null;
  unit_price?: number | string | null;
  line_total?: number | string | null;
  percent?: number | string | null;
  accrual_type: string;
  accrual_type_label: string;
  amount: number | string;
}

export interface MyPayrollOrderRow {
  order_id: number;
  order_number: string;
  end_at?: string | null;
  vehicle?: ReportVehicle | null;
  amount: number | string;
  works?: MyPayrollWorkRow[];
}

export interface MyPayrollResponse {
  year: number;
  month: number;
  employee_id: number;
  name: string;
  position?: string | null;
  salary_type: string;
  salary_amount: number | string;
  work_percent: number | string;
  total: number | string;
  completed_orders: number;
  from_works: number | string;
  from_daily: number | string;
  from_fixed: number | string;
  orders: MyPayrollOrderRow[];
}

export function myPayrollPath(year: number, month: number): string {
  return `/autoservice/my/payroll?year=${year}&month=${month}`;
}

export function fetchMyPayroll(year: number, month: number) {
  return cachedGet<MyPayrollResponse>(myPayrollPath(year, month));
}
