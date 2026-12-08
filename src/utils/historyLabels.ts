import { AuditActionType, AuditEntityType } from '../types';

export const AUDIT_ENTITY_LABELS: Record<AuditEntityType, string> = {
  order: 'შეკვეთა',
  vendor: 'მომწოდებელი',
  vendor_contact: 'კონტაქტი',
  vehicle: 'ტრანსპორტი',
  user: 'მომხმარებელი',
  communication: 'კომუნიკაცია',
  city: 'ქალაქი',
  district: 'რაიონი',
  direction: 'მიმართულება',
  warehouse: 'საწყობი',
};

export const AUDIT_ACTION_LABELS: Record<AuditActionType, string> = {
  create: 'დამატება',
  update: 'რედაქტირება',
  delete: 'წაშლა',
  restore: 'აღდგენა',
  bulk_delete: 'ჯგუფური წაშლა',
  bulk_assign: 'ეკიპაჟის მინიჭება',
  bulk_unassign: 'ეკიპაჟის მოხსნა',
  import: 'იმპორტი',
  shift_finish: 'ცვლის დასრულება',
  scheduled_create: 'გეგმიური შეკვეთა',
  account_update: 'ანგარიშის განახლება',
};

export const AUDIT_ACTION_STYLES: Record<AuditActionType, string> = {
  create: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  update: 'bg-sky-50 text-sky-800 border-sky-200',
  delete: 'bg-rose-50 text-rose-700 border-rose-200',
  restore: 'bg-teal-50 text-teal-800 border-teal-200',
  bulk_delete: 'bg-rose-50 text-rose-800 border-rose-200',
  bulk_assign: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  bulk_unassign: 'bg-amber-50 text-amber-800 border-amber-200',
  import: 'bg-violet-50 text-violet-800 border-violet-200',
  shift_finish: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  scheduled_create: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  account_update: 'bg-slate-100 text-slate-700 border-slate-200',
};

export const AUDIT_ENTITY_OPTIONS: { value: AuditEntityType; label: string }[] = [
  { value: 'order', label: AUDIT_ENTITY_LABELS.order },
  { value: 'vendor', label: AUDIT_ENTITY_LABELS.vendor },
  { value: 'vehicle', label: AUDIT_ENTITY_LABELS.vehicle },
  { value: 'communication', label: AUDIT_ENTITY_LABELS.communication },
  { value: 'user', label: AUDIT_ENTITY_LABELS.user },
  { value: 'warehouse', label: AUDIT_ENTITY_LABELS.warehouse },
  { value: 'city', label: AUDIT_ENTITY_LABELS.city },
  { value: 'district', label: AUDIT_ENTITY_LABELS.district },
  { value: 'direction', label: AUDIT_ENTITY_LABELS.direction },
];

export const AUDIT_ACTION_OPTIONS: { value: AuditActionType; label: string }[] = [
  { value: 'create', label: AUDIT_ACTION_LABELS.create },
  { value: 'update', label: AUDIT_ACTION_LABELS.update },
  { value: 'delete', label: AUDIT_ACTION_LABELS.delete },
  { value: 'bulk_delete', label: AUDIT_ACTION_LABELS.bulk_delete },
  { value: 'bulk_assign', label: AUDIT_ACTION_LABELS.bulk_assign },
  { value: 'bulk_unassign', label: AUDIT_ACTION_LABELS.bulk_unassign },
  { value: 'import', label: AUDIT_ACTION_LABELS.import },
  { value: 'shift_finish', label: AUDIT_ACTION_LABELS.shift_finish },
  { value: 'scheduled_create', label: AUDIT_ACTION_LABELS.scheduled_create },
  { value: 'account_update', label: AUDIT_ACTION_LABELS.account_update },
  { value: 'restore', label: AUDIT_ACTION_LABELS.restore },
];

export const AUDIT_ENTITY_GENITIVE_LABELS: Record<AuditEntityType, string> = {
  order: 'შეკვეთის',
  vendor: 'მომწოდებლის',
  vendor_contact: 'კონტაქტის',
  vehicle: 'ტრანსპორტის',
  user: 'მომხმარებლის',
  communication: 'კომუნიკაციის',
  city: 'ქალაქის',
  district: 'რაიონის',
  direction: 'მიმართულების',
  warehouse: 'საწყობის',
};

export const AUDIT_FIELD_LABELS: Record<string, string> = {
  // Orders (matching exact labels in OrderGeneralFields, OrderFulfillmentFields, OrderCrewFields, lang.ts)
  doc_number: 'დოკუმენტის კოდი',
  order_date: 'შეკვეთის თარიღი',
  status: 'სტატუსი',
  vendor_id: 'მომწოდებელი',
  warehouse_id: 'საწყობი',
  vehicle_id: 'ტრანსპორტი',
  driver_id: 'მძღოლი',
  companion_id: 'დამხმარე',
  operator_id: 'ოპერაციების მენეჯერი',
  contact_id: 'კონტაქტი',
  qty_requested: 'გეგმიური რაოდენობა (ლ)',
  fact_qty: 'ფაქტობრივი რაოდენობა (ლ)',
  tanks_to_bring: 'ავზების წამოღება',
  tanks_to_leave: 'ავზების დატოვება',
  fact_tank_pickup: 'ფაქტ. გამოტანა',
  fact_tank_dropoff: 'ფაქტ. დატოვება',
  notes: 'კომენტარები',

  // Vendors / Suppliers (matching exact labels in VendorCoreFormFields, VendorLocationFormFields, VendorManagementFormFields, lang.ts)
  trade_name: 'სავაჭრო სახელი',
  company_name: 'იურიდიული დასახელება',
  id_code: 'საიდენტიფიკაციო კოდი',
  company_code: 'კოდი',
  price_per_liter: 'ფასი (ლიტრზე)',
  city: 'ქალაქი',
  district: 'რაიონი',
  direction_id: 'მიმართულება',
  address: 'მისამართი',
  bank_account: 'საბანკო ანგარიში',
  manager_id: 'გაყიდვების მენეჯერი',
  barrels_amount: 'კასრების რაოდენობა',
  overdue_threshold_days: 'ვადა',
  working_hours: 'სამუშაო საათები',
  email: 'ელ.ფოსტა',
  is_planned: 'გეგმიური',
  planned_weekday: 'კვირის დღეები',
  frequency_weeks: 'სიხშირე კვირებში',
  comments: 'კომენტარები',
  contacts: 'კონტაქტები',
  supplier_username: 'მომწოდებლის ანგარიში',

  // Vehicles
  plate_number: 'სახ. ნომერი',
  model: 'მოდელი',
  last_shift_finished_at: 'ცვლის დასრულება',

  // Users
  name: 'სახელი',
  personal_id: 'პირადი ნომერი',
  phone: 'ტელეფონი',
  role: 'როლი',
  is_blocked: 'დაბლოკილია',
  permissions: 'უფლებები',
  password: 'პაროლი',

  // Communications
  type: 'ტიპი',
  comment: 'კომენტარი',
  vendor_contact_id: 'კონტაქტი',
  reminder_time: 'შეხსენების დრო',
  has_time: 'ზუსტი დრო',
  responsible_user_id: 'პასუხისმგებელი პირი',
  is_completed: 'დასრულებულია',

  // Lookups
  city_id: 'ქალაქი',
  code_prefix: 'კოდის პრეფიქსი',

  // Legacy English field names (for pre-migration rows)
  'Document #': 'დოკუმენტის კოდი',
  'Trade Name': 'სავაჭრო სახელი',
  'Plate Number': 'სახ. ნომერი',
  'Model': 'მოდელი',
  'Name': 'სახელი',
  'Status': 'სტატუსი',
  'Comment': 'კომენტარი',
  'Role': 'როლი',
  'Phone': 'ტელეფონი',
  'Price': 'ფასი (ლიტრზე)',
  'Price per Liter': 'ფასი (ლიტრზე)',
  'Bank Account': 'საბანკო ანგარიში',
  'Address': 'მისამართი',
  'Driver': 'მძღოლი',
  'Assistant': 'დამხმარე',
  'Vehicle': 'ტრანსპორტი',
  'Direction': 'მიმართულება',
  'Warehouse': 'საწყობი',
  'City': 'ქალაქი',
  'District': 'რაიონი',
  'Assigned vehicle/driver': 'ეკიპაჟი და ტრანსპორტი',
  'Crew removed': 'ეკიპაჟი',
  'ID': 'ჩანაწერი',
};

export const WEEKDAY_NUMBER_LABELS: Record<string, string> = {
  '1': 'ორშაბათი',
  '2': 'სამშაბათი',
  '3': 'ოთხშაბათი',
  '4': 'ხუთშაბათი',
  '5': 'პარასკევი',
  '6': 'შაბათი',
  '7': 'კვირა',
};

export const AUDIT_ENUM_VALUES: Record<string, string> = {
  // Order statuses (matching lang.ts)
  registered: 'რეგისტრირებული',
  driver_assigned: 'მძღოლი მინიჭებულია',
  picked_up: 'გატანილია',
  completed: 'დასრულებული',
  uncompleted: 'დაუსრულებელი',
  cancelled: 'გაუქმებული',
  canceled: 'გაუქმებული',
  pending: 'მოლოდინში',

  // Vendor statuses
  Active: 'აქტიური',
  active: 'აქტიური',
  'Under Negotiation': 'მოლაპარაკების პროცესში',
  Seasonal: 'სეზონური',
  Closed: 'დახურული',
  Unclear: 'გაურკვეველი',

  // Roles (matching lang.ts)
  admin: 'ადმინი',
  purchasing_head: 'შესყიდვების ჯგუფის ხელმძღვანელი',
  purchasing_manager: 'შესყიდვების მენეჯერი',
  sales_manager: 'გაყიდვების მენეჯერი',
  operations_manager: 'ოპერაციების მენეჯერი',
  operator: 'ოპერატორი',
  logistics_manager: 'ლოჯისტიკის მენეჯერი',
  warehouse_manager: 'საწყობის მენეჯერი',
  accountant: 'ბუღალტერი',
  driver: 'მძღოლი',
  driver_assistant: 'მძღოლის დამხმარე',
  vendor: 'მომწოდებელი',

  // Communication types (matching lang.ts)
  action: 'აქტივობა',
  reminder: 'შეხსენება',
  task: 'დავალება',
  call: 'ზარი',
  meeting: 'შეხვედრა',
  email: 'ელ.ფოსტა',
  message: 'შეტყობინება',
  note: 'შენიშვნა',
  other: 'სხვა',

  // Contact positions
  director: 'დირექტორი',
  manager: 'მენეჯერი',
  object_number: 'ობიექტის ნომერი',
  cook: 'მზარეული',

  // Weekdays
  monday: 'ორშაბათი',
  tuesday: 'სამშაბათი',
  wednesday: 'ოთხშაბათი',
  thursday: 'ხუთშაბათი',
  friday: 'პარასკევი',
  saturday: 'შაბათი',
  sunday: 'კვირა',
  Monday: 'ორშაბათი',
  Tuesday: 'სამშაბათი',
  Wednesday: 'ოთხშაბათი',
  Thursday: 'ხუთშაბათი',
  Friday: 'პარასკევი',
  Saturday: 'შაბათი',
  Sunday: 'კვირა',

  // Permission modules
  dashboard: 'პანელი',
  suppliers: 'მომწოდებლები',
  orders: 'შეკვეთები',
  communications: 'კომუნიკაციები',
  contacts: 'კონტაქტები',
  reports: 'რეპორტები',
  users: 'მომხმარებლები',
  vehicles: 'ტრანსპორტი',
  cities: 'ქალაქები',
  districts: 'რაიონები',
  directions: 'მიმართულებები',
  warehouses: 'საწყობები',
  history: 'ცვლილებების ისტორია',

  // Special markers
  __changed__: 'შეიცვალა',
  true: 'დიახ',
  false: 'არა',
};

export function getUniversalActionSummary(
  entityType?: AuditEntityType | string | null,
  action?: AuditActionType | string | null
): string {
  const genitive = entityType
    ? (AUDIT_ENTITY_GENITIVE_LABELS as Record<string, string>)[entityType]
    : '';
  const actionLabel = action
    ? (AUDIT_ACTION_LABELS as Record<string, string>)[action]
    : '';

  if (genitive && actionLabel) {
    return `${genitive} ${actionLabel}`;
  }
  return actionLabel || '';
}

// Map legacy English operation strings (already stored in DB before migration) to canonical { entityType, action }
export function inferLegacyEntityAndAction(operation?: string | null): {
  entityType: AuditEntityType | null;
  action: AuditActionType | null;
  fallbackLabel: string;
} {
  const raw = (operation || '').trim();
  const op = raw.toLowerCase();

  if (!op) return { entityType: null, action: null, fallbackLabel: '-' };

  let entityType: AuditEntityType | null = null;
  if (op.includes('order') || op.includes('crew') || op.includes('შეკვეთა')) entityType = 'order';
  else if (op.includes('vendor') || op.includes('supplier') || op.includes('მომწოდებ')) entityType = 'vendor';
  else if (op.includes('vehicle') || op.includes('truck') || op.includes('ტრანსპორტ')) entityType = 'vehicle';
  else if (op.includes('communication') || op.includes('კომუნიკაც')) entityType = 'communication';
  else if (op.includes('user') || op.includes('მომხმარებ')) entityType = 'user';
  else if (op.includes('warehouse') || op.includes('საწყობ')) entityType = 'warehouse';
  else if (op.includes('district') || op.includes('რაიონ')) entityType = 'district';
  else if (op.includes('direction') || op.includes('მიმართულ')) entityType = 'direction';
  else if (op.includes('city') || op.includes('ქალაქ')) entityType = 'city';

  let action: AuditActionType | null = null;
  if (op.includes('ავტომატური') || op.includes('scheduled')) action = 'scheduled_create';
  else if (op.includes('batch crew') || op.includes('bulk_assign')) action = 'bulk_assign';
  else if (op.includes('unassign')) action = 'bulk_unassign';
  else if (op.includes('batch') && op.includes('delet')) action = 'bulk_delete';
  else if (op.includes('import')) action = 'import';
  else if (op.includes('shift')) action = 'shift_finish';
  else if (op.includes('restor') || op.includes('recover') || op.includes('revert')) action = 'restore';
  else if (op.includes('delet') || op.includes('წაშლ')) action = 'delete';
  else if (op.includes('updat') || op.includes('chang') || op.includes('რედაქტ')) action = 'update';
  else if (op.includes('creat') || op.includes('add') || op.includes('logg') || op.includes('დამატ')) action = 'create';

  return {
    entityType,
    action,
    fallbackLabel: action ? AUDIT_ACTION_LABELS[action] : raw,
  };
}

export function getEntityLabel(entityType?: string | null): string {
  if (!entityType) return '-';
  return (AUDIT_ENTITY_LABELS as Record<string, string>)[entityType] || entityType;
}

export function getActionLabel(action?: string | null, legacyOperation?: string | null): string {
  if (action && (AUDIT_ACTION_LABELS as Record<string, string>)[action]) {
    return (AUDIT_ACTION_LABELS as Record<string, string>)[action];
  }
  return inferLegacyEntityAndAction(legacyOperation).fallbackLabel;
}

export function getActionStyle(action?: string | null, legacyOperation?: string | null): string {
  const resolved = (action && (AUDIT_ACTION_STYLES as Record<string, string>)[action])
    ? (action as AuditActionType)
    : inferLegacyEntityAndAction(legacyOperation).action;
  if (resolved && AUDIT_ACTION_STYLES[resolved]) {
    return AUDIT_ACTION_STYLES[resolved];
  }
  return 'bg-slate-50 text-slate-700 border-slate-200';
}

export function getFieldLabel(field?: string | null): string {
  if (!field) return '-';
  return AUDIT_FIELD_LABELS[field] || field;
}

export function translateAuditScalar(value: any): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'boolean') return value ? 'დიახ' : 'არა';
  if (Array.isArray(value)) {
    if (value.length === 0) return '';
    return value.map(item => translateAuditScalar(item)).filter(Boolean).join(', ');
  }
  const str = String(value).trim();
  if (!str) return '';
  if (AUDIT_ENUM_VALUES[str]) return AUDIT_ENUM_VALUES[str];
  const lower = str.toLowerCase();
  if (AUDIT_ENUM_VALUES[lower]) return AUDIT_ENUM_VALUES[lower];
  return str;
}
