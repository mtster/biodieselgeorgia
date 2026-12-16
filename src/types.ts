/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type UserRole = 'admin' | 'manager' | 'driver' | 'operator' | 'logistics_manager' | 'purchasing_manager' | 'purchasing_head' | 'vendor' | 'driver_assistant';

export interface PermissionsConfig {
  [page: string]: string[];
}

export interface User {
  id: string;
  name: string;
  personal_id: string; // პირადი ნომერი
  email: string;
  password?: string;
  phone: string;
  role: UserRole;
  permissions?: PermissionsConfig;
  is_deleted?: boolean;
  is_blocked?: boolean;
  created_at?: string;
  created_by?: string;
  warehouse_id?: string;      // საწყობი
  vendor_id?: string;         // მომწოდებელი (Vendor ID for supplier role)
}

export interface VendorContact {
  id: string;
  vendor_id?: string;
  name: string;
  phone: string;
  position: 'director' | 'manager' | 'object_number' | 'accountant' | 'cook' | 'other'; // დირექტორი/მფლობელი, მენეჯერი, ობიექტის ნომერი, ბუღალტერი, მზარეული, სხვა თანამდებობა
  note?: string;
  email?: string;
  is_default: boolean;
  is_active?: boolean;
  sort_order?: number;
  is_deleted?: boolean;
  created_at?: string;
  created_by?: string;
}

export interface VendorComment {
  id: string;
  comment: string;
  date: string;
  user_name?: string;
  user_id?: string;
  before_leaving_base?: boolean;
}

export interface Vendor {
  id: string;
  id_code: string;            // კომპანიის საიდენტიფიკაციო კოდი
  company_name: string;       // კომპანიის დასახელება
  trade_name: string;         // ობიექტის სავაჭრო დასახელება
  company_code: string;       // კოდი
  bank_account: string;       // საბანკო ანგარიში
  city: string;               // ქალაქი
  district: string;           // უბანი
  address: string;            // მისამართი
  price_per_liter: number;    // ლიტრის ღირებულება
  warehouse_id: string;       // საწყობი
  manager_id: string;         // მენეჯერი
  operator_id: string;        // ოპერატორი
  created_by?: string;
  contacts: VendorContact[];  // კონტაქტები
  comments: VendorComment[];  // კომენტარები
  working_hours: string;      // სამუშაო საათები
  status?: 'Active' | 'Under Negotiation' | 'Seasonal' | 'Closed' | 'Unclear' | string;
  barrels_amount?: number;    // Barrels amount
  is_deleted?: boolean;
  created_at: string;
  direction_id?: string;      // მიმართულება
  overdue_threshold_days?: number | null; // ვადა (დღეები)
  last_order_date?: string | null;        // ბოლო მიწოდების თარიღი
  is_planned?: boolean;       // გეგმიური
  planned_weekday?: number[]; // კვირის დღეები: 1=ორშ, 2=სამ, 3=ოთხ, 4=ხუთ, 5=პარ, 6=შაბ, 7=კვი
  frequency_weeks?: number;   // სიხშირე კვირებში (1, 2, 3...)
  tanks_to_bring?: number;    // ავზების წამოღება
  tanks_to_leave?: number;    // ავზების დატოვება
  latitude?: number | null;   // გეოლოკაციის განედი
  longitude?: number | null;  // გეოლოკაციის გრძედი
  user_id?: string;           // მომხმარებლის ID
  username?: string;          // მომხმარებლის სახელი
  email?: string;             // ელ ფოსტა
  communications?: Communication[]; // მიბმული კომუნიკაციები
}

export type OrderStatus = 'registered' | 'driver_assigned' | 'picked_up' | 'completed' | 'cancelled' | 'uncompleted'; // რეგისტრირებული, მძღოლი მიმაგრებული, აყვანილი, დასრულებული, გაუქმებული

export interface Order {
  id: string;
  order_date: string;         // შეკვეთის თარიღი
  doc_number: string;         // დოკუმენტის ნომერი
  vendor_id: string;          // მომწოდებელი (Vendor)
  vendor_name?: string;       // დამხმარე ველი
  warehouse_id: string;       // საწყობი
  warehouse_name?: string;    // დამხმარე ველი
  qty_requested: number;      // რაოდენობა
  pickup_date_time?: string;  // წამოღების თარიღი და დრო
  operator_id: string;        // შეკვეთის თანამშრომელი (ვინც შექმნა)
  created_by?: string;
  created_at?: string;
  operator_name?: string;
  driver_id?: string;         // მძღოლი თანამშრომელი
  driver_name?: string;
  companion_id?: string;      // (ფუნქციური დამხმარე - driver role can have optional companions mapped in trucks, but roles are streamlined)
  companion_name?: string;
  truck_plate?: string;       // მანქანა
  vehicle_id?: string;        // Assigned vehicle ID
  direction_id?: string;      // მიმართულება
  status: OrderStatus;        // სტატუსი
  completed_at?: string | null;    // დასრულების დრო (სისტემური)
  fact_qty?: number;          // ფაქტიური რაოდენობა
  fact_tank_dropoff?: number; // ფაქტიური ავზების დატოვება
  fact_tank_pickup?: number;  // ფაქტიური ავზების წამოღება
  route_rank?: string | null; // მარშრუტის Lexorank თანმიმდევრობა
  note?: string;              // ძველი შენიშვნა
  notes?: VendorComment[];    // შენიშვნების სია (jsonb)
  tanks_to_leave: number;     // დასატოვებელი ავზები რაოდ
  tanks_to_bring: number;     // წამოსაღები ავზების რაოდ
  sms_sent?: boolean;         // გაიგზავნა თუ არა სმს ბუღალტერთან დასრულებისას
  is_deleted?: boolean;
  vendor?: Vendor | null;
  contact_id?: string;
  contact?: VendorContact | null;
  contact_name?: string;
  contact_phone?: string;
  address?: string;
  city?: string;
  district?: string;
  last_shift_finished_at?: string | null;
  order_source?: 'internal' | 'supplier_portal' | 'planned' | 'qr' | string;
}

export interface Communication {
  id: string;
  date_time: string;          // თარიღი და დრო
  type: 'action' | 'reminder' | 'task'; // სახეობა (მოქმედება, შეხსენება, დავალება)
  reminder_time?: string;     // შეხსენების დრო
  has_time?: boolean;         // დრო მითითებულია თუ მხოლოდ თარიღი
  user_id?: string;           // Optional legacy identifier
  user_name?: string;
  vendor_id: string;          // მომწოდებელი (Vendor)
  vendor_name?: string;
  vendor?: any;
  vendor_contact_id: string;  // მომწოდებლის კონტაქტი
  vendor_contact_name?: string;
  comment: string;            // კომენტარი
  responsible_user_id?: string; // პასუხისმგებელი პირი
  responsible_user_name?: string;
  is_completed?: boolean;     // დავალების სტატუსი (false: აქტიური, true: შესრულებული)
  task_status?: string;       // Legacy string representation
  created_by?: string;
  created_at?: string;
  is_deleted?: boolean;
}

export interface Truck {
  id?: string;                // Primary key ID
  plate_number: string;       // სახელმწიფო ნომერი
  model: string;              // მოდელი
  driver_id?: string;         // მძღოლი თანამშრომელი
  driver_name?: string;
  companion_id?: string;      // (optional profile companion reference)
  companion_name?: string;
  created_by?: string;
  is_deleted?: boolean;
  city?: string;              // ქალაქი
  warehouse_id?: string;      // საწყობი
  direction_id?: string;      // მიმართულება
  auth_user_id?: string;      // Vehicle Auth User ID
  password?: string;          // Password for vehicle account
  original_plate_number?: string; // Original plate when editing
  last_shift_finished_at?: string | null; // Shift finish timestamp
}

export type Vehicle = Truck;

export interface Direction {
  id: string;
  city_id?: string | null;    // ქალაქის რეფერენსი
  name: string;
  created_by?: string;
  is_deleted?: boolean;
}

export type AuditEntityType =
  | 'order'
  | 'vendor'
  | 'vendor_contact'
  | 'vehicle'
  | 'user'
  | 'communication'
  | 'city'
  | 'district'
  | 'direction'
  | 'warehouse';

export type AuditActionType =
  | 'create'
  | 'update'
  | 'delete'
  | 'restore'
  | 'bulk_delete'
  | 'bulk_assign'
  | 'bulk_unassign'
  | 'import'
  | 'shift_finish'
  | 'scheduled_create'
  | 'account_update';

export interface AuditFieldDiff {
  old: any;
  new: any;
}

export interface ResolvedAuditFieldDiff {
  field: string;
  label: string;
  oldDisplay: string;
  newDisplay: string;
}

export interface ChangeHistory {
  id: string;
  date_time: string;
  actor_id?: string | null;
  employee_name?: string | null; // Legacy fallback only; new rows resolve actor name live from profiles via actor_id
  entity_type?: AuditEntityType | string | null;
  entity_id?: string | null;
  action?: AuditActionType | string | null;
  operation: string;
  field_name?: string | null;
  old_value?: string | null;
  new_value?: string | null;
  changes?: Record<string, AuditFieldDiff> | null;
  metadata?: Record<string, any> | null;
  summary?: string | null;
  is_reverted?: boolean;
  // Live-resolved display properties (hydrated on read from current DB records, never stored as stale snapshots)
  resolved_actor_name?: string;
  resolved_entity_label?: string;
  resolved_changes?: ResolvedAuditFieldDiff[];
  resolved_summary?: string;
}

export interface Warehouse {
  id: string;
  name: string;               // დასახელება
  created_by?: string;
  is_deleted?: boolean;
}

export interface City {
  id: string;
  name: string;               // დასახელება
  code_prefix?: string | null; // მომწოდებლის კოდის პრეფიქსი (მაგ: b-)
  created_by?: string;
  is_deleted?: boolean;
}

export interface District {
  id: string;
  city_id: string;            // ქალაქის რეფერენსი
  name: string;               // უბნის დასახელება
  created_by?: string;
  is_deleted?: boolean;
}
