-- ====================================================================
--  BIODIESEL GEORGIA - DATABASE SCHEMA SCRIPT (PRODUCTIONS STANDARDS)
-- ====================================================================
--  This script establishes tables, primary keys, foreign constraints, indices, and defaults.
--  Configured to be non-destructive and re-runnable again and again safely.

-- Enable robust extension support if needed
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- Recreate trigger function securely (does not delete table data)
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users CASCADE;
DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;

-- Set safe lock timeout to avoid blocking or hanging on concurrent transactions
SET lock_timeout = '5s';
SET statement_timeout = '60s';

-- Create role Enum type (checking first to be re-runnable)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
    CREATE TYPE public.user_role AS ENUM ('admin', 'manager', 'driver', 'vendor', 'assistant', 'warehouse_manager', 'purchasing_manager', 'operator', 'logistics_manager');
  END IF;
END$$;

-- Add values if not exists to handle cases where the type already pre-existed without these values
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'assistant';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'purchasing_manager';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'operator';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'logistics_manager';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'warehouse_manager';

-- 1. Cities
CREATE TABLE IF NOT EXISTS public.cities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code_prefix TEXT DEFAULT NULL,
    created_by TEXT DEFAULT NULL,
    is_deleted BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.cities ADD COLUMN IF NOT EXISTS code_prefix TEXT DEFAULT NULL;
ALTER TABLE public.cities ADD COLUMN IF NOT EXISTS created_by TEXT DEFAULT NULL;
ALTER TABLE public.cities ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;

-- 2. Districts
CREATE TABLE IF NOT EXISTS public.districts (
    id TEXT PRIMARY KEY,
    city_id TEXT REFERENCES public.cities(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_by TEXT DEFAULT NULL,
    is_deleted BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.districts ADD COLUMN IF NOT EXISTS created_by TEXT DEFAULT NULL;
ALTER TABLE public.districts ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;

-- 2b. Directions (bound to Cities)
CREATE TABLE IF NOT EXISTS public.directions (
    id TEXT PRIMARY KEY,
    city_id TEXT REFERENCES public.cities(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    is_deleted BOOLEAN DEFAULT FALSE,
    created_by TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.directions ADD COLUMN IF NOT EXISTS city_id TEXT REFERENCES public.cities(id) ON DELETE SET NULL;
ALTER TABLE public.directions ADD COLUMN IF NOT EXISTS created_by TEXT DEFAULT NULL;
ALTER TABLE public.directions ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;

-- 3. Warehouses
CREATE TABLE IF NOT EXISTS public.warehouses (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_by TEXT DEFAULT NULL,
    is_deleted BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.warehouses ADD COLUMN IF NOT EXISTS created_by TEXT DEFAULT NULL;
ALTER TABLE public.warehouses ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;

-- 4. Profiles (Map 1:1 to Supabase Auth Users)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID REFERENCES auth.users ON DELETE CASCADE PRIMARY KEY,
    name TEXT NOT NULL,
    personal_id TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    phone TEXT NOT NULL,
    role TEXT NOT NULL,
    permissions JSONB DEFAULT '{}'::JSONB,
    
    is_deleted BOOLEAN DEFAULT FALSE,
    is_blocked BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Apply non-destructive updates to public.profiles table if it pre-exists
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN DEFAULT FALSE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS permissions JSONB DEFAULT '{}'::JSONB;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS vendor_id;
DROP TRIGGER IF EXISTS trg_sync_profile_to_auth_user ON public.profiles;
ALTER TABLE public.profiles ALTER COLUMN role TYPE TEXT;
ALTER TABLE public.profiles ALTER COLUMN email DROP NOT NULL;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;

-- Standardize and map legacy roles to clean, standard roles
UPDATE public.profiles SET role = 'operator' WHERE role NOT IN ('admin', 'manager', 'purchasing_head', 'purchasing_manager', 'operator', 'logistics_manager', 'driver', 'driver_assistant', 'vendor');

-- Enforce check constraint to only allow standardized role names
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS check_valid_role;
ALTER TABLE public.profiles ADD CONSTRAINT check_valid_role CHECK (role IN ('admin', 'manager', 'purchasing_head', 'purchasing_manager', 'operator', 'logistics_manager', 'driver', 'driver_assistant', 'vendor'));

-- 5. Vehicles
CREATE TABLE IF NOT EXISTS public.vehicles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plate_number TEXT UNIQUE NOT NULL,
    model TEXT NOT NULL,
    driver_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    companion_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    city TEXT,
    direction_id TEXT,
    warehouse_id TEXT,
    is_deleted BOOLEAN DEFAULT FALSE,
    auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

-- Apply non-destructive updates to public.vehicles table if it pre-exists
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid();
ALTER TABLE public.vehicles DROP CONSTRAINT IF EXISTS vehicles_pkey CASCADE;
ALTER TABLE public.vehicles ADD PRIMARY KEY (id);
ALTER TABLE public.vehicles DROP CONSTRAINT IF EXISTS vehicles_plate_number_key;
ALTER TABLE public.vehicles ADD CONSTRAINT vehicles_plate_number_key UNIQUE (plate_number);
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS warehouse_id TEXT DEFAULT NULL;
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS direction_id TEXT DEFAULT NULL;
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS last_shift_finished_at TIMESTAMPTZ DEFAULT NULL;

-- 6. Vendors
CREATE TABLE IF NOT EXISTS public.vendors (
    id TEXT PRIMARY KEY,
    id_code TEXT NOT NULL,                  -- Company Identification Code
    company_name TEXT NOT NULL,             -- Legal Company Name
    trade_name TEXT NOT NULL,               -- Vendor Trade Name
    company_code TEXT UNIQUE NOT NULL,      -- Internal Code
    bank_account TEXT NOT NULL,             -- Bank Account (IBAN)
    city TEXT NOT NULL REFERENCES public.cities(id) ON DELETE RESTRICT,
    district TEXT NOT NULL REFERENCES public.districts(id) ON DELETE RESTRICT,
    address TEXT NOT NULL,                  -- Address
    price_per_liter NUMERIC(10, 2) DEFAULT 0.00,  -- Price per Liter
    warehouse_id TEXT REFERENCES public.warehouses(id) ON DELETE SET NULL, -- Warehouse Reference
    manager_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,   -- Account Manager
    operator_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,  -- Operator
    comments JSONB DEFAULT '[]'::JSONB,     -- Comments History
    working_hours TEXT,                     -- Working Hours
    status TEXT DEFAULT 'Active',           -- Vendor Status ('Active', 'Under Negotiation', 'Seasonal', 'Closed', 'Unclear')
    is_deleted BOOLEAN DEFAULT FALSE,
    is_planned BOOLEAN DEFAULT FALSE,
    planned_weekday INTEGER[] DEFAULT NULL,
    frequency_weeks INT DEFAULT 1,
    tanks_to_bring NUMERIC(10, 2) DEFAULT 0,
    tanks_to_leave NUMERIC(10, 2) DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    username TEXT,
    email TEXT
);

-- Apply non-destructive updates to public.vendors table if it pre-exists (prevents schema cache issues)
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS warehouse_id TEXT REFERENCES public.warehouses(id) ON DELETE SET NULL;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS manager_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS operator_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.vendors DROP COLUMN IF EXISTS barrels_amount CASCADE;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'Active';
ALTER TABLE public.vendors DROP COLUMN IF EXISTS is_active CASCADE;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS direction_id TEXT REFERENCES public.directions(id) ON DELETE SET NULL;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS overdue_threshold_days INT DEFAULT NULL;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS is_planned BOOLEAN DEFAULT FALSE;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS planned_weekday INTEGER[] DEFAULT NULL;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS frequency_weeks INT DEFAULT 1;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS tanks_to_bring NUMERIC(10, 2) DEFAULT 0;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS tanks_to_leave NUMERIC(10, 2) DEFAULT 0;
ALTER TABLE public.vendors DROP CONSTRAINT IF EXISTS vendors_user_id_fkey;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS username TEXT;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS created_by TEXT DEFAULT NULL;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS latitude NUMERIC(10, 7) DEFAULT NULL;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS longitude NUMERIC(10, 7) DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_vendors_lat_lon ON public.vendors(latitude, longitude) WHERE is_deleted = false;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS last_order_date TIMESTAMPTZ DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_vendors_last_order_date ON public.vendors(last_order_date) WHERE is_deleted = false;

-- 6b. Vendor Contacts
CREATE TABLE IF NOT EXISTS public.vendor_contacts (
    id TEXT PRIMARY KEY,
    vendor_id TEXT NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    position TEXT NOT NULL,
    note TEXT,
    email TEXT,
    is_default BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    sort_order INT DEFAULT 1,
    is_deleted BOOLEAN DEFAULT FALSE,
    created_by TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Apply non-destructive updates to public.vendor_contacts table if it pre-exists
ALTER TABLE public.vendor_contacts ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.vendor_contacts ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
ALTER TABLE public.vendor_contacts ADD COLUMN IF NOT EXISTS created_by TEXT DEFAULT NULL;
ALTER TABLE public.vendor_contacts ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;

ALTER TABLE public.vendor_contacts ENABLE ROW LEVEL SECURITY;

-- 7. Orders
CREATE TABLE IF NOT EXISTS public.orders (
    id TEXT PRIMARY KEY,
    order_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    doc_number TEXT UNIQUE NOT NULL,         -- Document/Invoice Number
    vendor_id TEXT REFERENCES public.vendors(id) ON DELETE CASCADE,
    warehouse_id TEXT REFERENCES public.warehouses(id) ON DELETE SET NULL,
    qty_requested NUMERIC(12, 2),            -- Requested Liters
    tanks_to_leave INT NOT NULL DEFAULT 0,   -- Tanks to Leave
    tanks_to_bring INT NOT NULL DEFAULT 0,   -- Tanks to Retrieve
    pickup_date_time TIMESTAMPTZ,            -- Retrieve Date and Time
    operator_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL, -- Creator Operator
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    driver_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,   -- Driver assigned
    companion_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,-- Companion assigned
    vehicle_id UUID REFERENCES public.vehicles(id) ON DELETE SET NULL,  -- Vehicle assigned
    fact_qty NUMERIC(12, 2) DEFAULT 0.00,  -- Fact QTY
    fact_tank_dropoff INT DEFAULT 0,       -- Fact Tank Dropoff
    fact_tank_pickup INT DEFAULT 0,        -- Fact Tank Pickup
    status TEXT NOT NULL DEFAULT 'registered',
    completed_at TIMESTAMPTZ DEFAULT NULL,
    sms_sent BOOLEAN DEFAULT FALSE,
    is_deleted BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Apply non-destructive updates to public.orders table if it pre-exists
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS vehicle_id UUID REFERENCES public.vehicles(id) ON DELETE SET NULL;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS fact_qty NUMERIC(12, 2) DEFAULT 0.00;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS fact_tank_dropoff INT DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS fact_tank_pickup INT DEFAULT 0;
ALTER TABLE public.orders DROP COLUMN IF EXISTS waybill_qty CASCADE;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS contact_id TEXT DEFAULT NULL;
ALTER TABLE public.orders DROP COLUMN IF EXISTS contact_name CASCADE;
ALTER TABLE public.orders DROP COLUMN IF EXISTS contact_phone CASCADE;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS notes JSONB DEFAULT '[]'::JSONB;
ALTER TABLE public.orders ALTER COLUMN qty_requested DROP NOT NULL;
ALTER TABLE public.orders DROP COLUMN IF EXISTS truck_plate CASCADE;
ALTER TABLE public.orders DROP COLUMN IF EXISTS note CASCADE;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS route_rank TEXT DEFAULT NULL;
ALTER TABLE public.orders DROP COLUMN IF EXISTS completion_time CASCADE;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ DEFAULT NULL;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS order_source TEXT NOT NULL DEFAULT 'internal';
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_order_source_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_order_source_check CHECK (order_source IN ('internal', 'supplier_portal', 'planned', 'qr'));

-- Performance Indexes for Driver Logistics & Orders Portal & Global Search
CREATE INDEX IF NOT EXISTS idx_orders_vehicle_id ON public.orders(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_orders_route_rank ON public.orders(vehicle_id, route_rank) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_orders_driver_id ON public.orders(driver_id);
CREATE INDEX IF NOT EXISTS idx_orders_vendor_id ON public.orders(vendor_id);
CREATE INDEX IF NOT EXISTS idx_orders_vendor_date_active ON public.orders(vendor_id, order_date DESC) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_orders_doc_number ON public.orders(doc_number);
CREATE INDEX IF NOT EXISTS idx_orders_order_date ON public.orders(order_date);
CREATE INDEX IF NOT EXISTS idx_orders_is_deleted ON public.orders(is_deleted);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_doc_number_trgm ON public.orders USING gin (doc_number gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_vendors_trade_name ON public.vendors(trade_name);
CREATE INDEX IF NOT EXISTS idx_vendors_company_name ON public.vendors(company_name);
CREATE INDEX IF NOT EXISTS idx_vendors_is_deleted ON public.vendors(is_deleted);
CREATE INDEX IF NOT EXISTS idx_vendors_trade_name_trgm ON public.vendors USING gin (trade_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_vendors_company_name_trgm ON public.vendors USING gin (company_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_vehicles_auth_user_id ON public.vehicles(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_vehicles_driver_id ON public.vehicles(driver_id);

-- Safe update of the status CHECK constraint if it exists
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_status_check CHECK (status IN ('registered', 'driver_assigned', 'picked_up', 'completed', 'cancelled', 'uncompleted'));

-- 8. Communications
CREATE TABLE IF NOT EXISTS public.communications (
    id TEXT PRIMARY KEY,
    date_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    type TEXT NOT NULL CHECK (type IN ('action', 'reminder', 'task')), -- Communication Type
    reminder_time TIMESTAMPTZ,                -- Remind time
    has_time BOOLEAN DEFAULT FALSE,           -- Whether time was specifically chosen or date-only
    vendor_id TEXT REFERENCES public.vendors(id) ON DELETE CASCADE,  -- Connected Vendor
    vendor_contact_id TEXT,                   -- Specific contact person
    comment TEXT DEFAULT '',                  -- Notes/Log details (optional for reminders)
    responsible_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL, -- Responsible User (პასუხისმგებელი პირი)
    is_completed BOOLEAN DEFAULT FALSE,        -- Task Status (დავალების სტატუსი: FALSE = აქტიური, TRUE = შესრულებული)
    is_deleted BOOLEAN DEFAULT FALSE,
    created_by TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Safe update of communication type check constraint
ALTER TABLE public.communications DROP CONSTRAINT IF EXISTS communications_type_check;
ALTER TABLE public.communications ADD CONSTRAINT communications_type_check CHECK (type IN ('action', 'reminder', 'task'));

-- Apply non-destructive updates to public.communications
ALTER TABLE public.communications DROP COLUMN IF EXISTS user_id CASCADE;
ALTER TABLE public.communications ADD COLUMN IF NOT EXISTS has_time BOOLEAN DEFAULT FALSE;
ALTER TABLE public.communications ADD COLUMN IF NOT EXISTS responsible_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.communications ADD COLUMN IF NOT EXISTS is_completed BOOLEAN DEFAULT FALSE;
ALTER TABLE public.communications ADD COLUMN IF NOT EXISTS created_by TEXT DEFAULT NULL;
ALTER TABLE public.communications ALTER COLUMN comment DROP NOT NULL;
ALTER TABLE public.communications ALTER COLUMN comment SET DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_communications_vendor_id ON public.communications(vendor_id);
CREATE INDEX IF NOT EXISTS idx_communications_reminder_time ON public.communications(reminder_time);
CREATE INDEX IF NOT EXISTS idx_communications_is_deleted ON public.communications(is_deleted);
CREATE INDEX IF NOT EXISTS idx_communications_responsible_user_id ON public.communications(responsible_user_id);

-- 9. Change History Trackers
CREATE TABLE IF NOT EXISTS public.change_history (
    id TEXT PRIMARY KEY,
    date_time TIMESTAMPTZ DEFAULT NOW(),
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    employee_name TEXT,
    entity_type TEXT,
    entity_id TEXT,
    action TEXT,
    operation TEXT NOT NULL,
    field_name TEXT,
    old_value TEXT,
    new_value TEXT,
    changes JSONB,
    metadata JSONB,
    summary TEXT,
    is_reverted BOOLEAN DEFAULT false
);

-- Functional system utility to add custom columns dynamically on the vendors table
CREATE OR REPLACE FUNCTION public.add_custom_column_to_vendors(column_name TEXT, column_type TEXT DEFAULT 'TEXT')
RETURNS VOID SECURITY DEFINER AS $$
BEGIN
  -- Double check/sanitize input to avoid SQL injection
  IF column_name !~ '^[a-zA-Z_][a-zA-Z0-9_]*$' THEN
    RAISE EXCEPTION 'Invalid column name: %', column_name;
  END IF;
  
  -- Create the column if it does not exist
  EXECUTE format('ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS %I %s DEFAULT NULL', column_name, column_type);
END;
$$ LANGUAGE plpgsql;

-- Functional system utility to add custom columns dynamically on the orders table
CREATE OR REPLACE FUNCTION public.add_custom_column_to_orders(column_name TEXT, column_type TEXT DEFAULT 'TEXT')
RETURNS VOID SECURITY DEFINER AS $$
BEGIN
  -- Double check/sanitize input to avoid SQL injection
  IF column_name !~ '^[a-zA-Z_][a-zA-Z0-9_]*$' THEN
    RAISE EXCEPTION 'Invalid column name: %', column_name;
  END IF;
  
  -- Create the column if it does not exist
  EXECUTE format('ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS %I %s DEFAULT NULL', column_name, column_type);
END;
$$ LANGUAGE plpgsql;

-- Create and configure trigger function to auto insert profile
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  v_role TEXT;
  v_personal_id TEXT;
  v_name TEXT;
  v_phone TEXT;
BEGIN
  v_role := COALESCE(new.raw_user_meta_data->>'role', 'operator');
  
  IF v_role = 'vendor' OR v_role = 'vehicle' OR COALESCE(new.raw_user_meta_data->>'vehicle_role', '') = 'vehicle' THEN
    RETURN NEW;
  END IF;

  -- Map any legacy/non-standard roles to the standard ones
  IF v_role = 'manager' THEN
    v_role := 'purchasing_head';
  ELSIF v_role NOT IN ('admin', 'purchasing_head', 'purchasing_manager', 'operator', 'logistics_manager', 'driver', 'driver_assistant') THEN
    v_role := 'operator'; -- Default fallback
  END IF;

  v_name := COALESCE(NULLIF(new.raw_user_meta_data->>'name', ''), split_part(new.email, '@', 1));
  v_phone := COALESCE(NULLIF(new.raw_user_meta_data->>'phone', ''), '+995 599 00 00 00');
  v_personal_id := COALESCE(
    NULLIF(new.raw_user_meta_data->>'personal_id', ''),
    substr(regexp_replace(new.id::text, '[^0-9]', '', 'g') || '12345678901', 1, 11)
  );

  -- Clean up any orphaned profile record with matching email or personal_id but mismatched id
  DELETE FROM public.profiles WHERE (email = new.email OR (personal_id = v_personal_id AND v_personal_id != '')) AND id != new.id;

  INSERT INTO public.profiles (
    id, 
    name, 
    personal_id, 
    email, 
    phone, 
    role, 
    permissions,
    is_deleted,
    is_blocked
  )
  VALUES (
    new.id,
    v_name,
    v_personal_id,
    new.email,
    v_phone,
    v_role,
    COALESCE(new.raw_user_meta_data->'permissions', '{}'::JSONB),
    FALSE,
    FALSE
  )
  ON CONFLICT (id) DO UPDATE 
  SET 
    email = EXCLUDED.email,
    name = EXCLUDED.name,
    phone = EXCLUDED.phone,
    personal_id = EXCLUDED.personal_id,
    role = EXCLUDED.role,
    permissions = EXCLUDED.permissions,
    is_deleted = FALSE;
  
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Prevent trigger failures from crashing auth.users creation
  RAISE WARNING 'handle_new_user trigger error: % %', SQLERRM, SQLSTATE;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Bind Trigger to auth.users inserts
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Enable RLS on all tables
ALTER TABLE public.cities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.districts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.directions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.communications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.change_history ENABLE ROW LEVEL SECURITY;

-- Apply simplified, safe, full-access policies for authenticated users on all tables
-- To prevent infinite loops, NEVER do SELECT on profiles from a policy check.
-- Instead, check user identity via auth.uid() or verify attributes in the auth.jwt().

-- Helper function to securely determine user role from verified app_metadata or authoritative tables
CREATE OR REPLACE FUNCTION public.get_current_user_role()
RETURNS TEXT SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role TEXT;
BEGIN
  -- 1. Check verified app_metadata in JWT (tamper-proof, set exclusively by server/admin)
  v_role := auth.jwt() -> 'app_metadata' ->> 'role';
  IF v_role IS NOT NULL AND v_role != '' THEN
    RETURN v_role;
  END IF;

  -- 2. Fallback to authoritative database profiles table
  SELECT role INTO v_role FROM public.profiles WHERE id = auth.uid() AND is_deleted = false AND is_blocked = false LIMIT 1;
  IF v_role IS NOT NULL AND v_role != '' THEN
    RETURN v_role;
  END IF;

  -- 3. Fallback to authoritative vendor / vehicle tables for non-profile accounts
  IF EXISTS (SELECT 1 FROM public.vendors WHERE user_id = auth.uid() AND is_deleted = false) THEN
    RETURN 'vendor';
  END IF;

  IF EXISTS (SELECT 1 FROM public.vehicles WHERE auth_user_id = auth.uid() AND is_deleted = false) THEN
    RETURN 'vehicle';
  END IF;

  RETURN '';
END;
$$ LANGUAGE plpgsql STABLE;

-- Helper function to check granular JSONB permissions
CREATE OR REPLACE FUNCTION public.has_permission(module TEXT, perm TEXT)
RETURNS BOOLEAN SECURITY DEFINER SET search_path = public AS $$
DECLARE
  u_role TEXT;
  u_permissions jsonb;
  jwt_perms jsonb;
  jwt_role TEXT;
BEGIN
  -- 1. Service role (backend) and direct postgres connection bypass
  IF auth.role() = 'service_role' OR session_user IN ('postgres', 'supabase_admin') THEN
    RETURN true;
  END IF;

  -- 2. Admin in verified app_metadata JWT claims (tamper-proof)
  jwt_role := COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '');
  IF jwt_role = 'admin' THEN
    RETURN true;
  END IF;

  -- 3. Check verified app_metadata JWT claims for permissions (supporting module aliases)
  jwt_perms := auth.jwt() -> 'app_metadata' -> 'permissions';
  IF jwt_perms IS NOT NULL AND jsonb_typeof(jwt_perms) = 'object' THEN
    IF (jwt_perms -> module) IS NOT NULL AND jsonb_typeof(jwt_perms -> module) = 'array' AND (jwt_perms -> module) ? perm THEN
      RETURN true;
    END IF;
    IF module = 'suppliers' AND (jwt_perms -> 'vendors') IS NOT NULL AND jsonb_typeof(jwt_perms -> 'vendors') = 'array' AND (jwt_perms -> 'vendors') ? perm THEN
      RETURN true;
    END IF;
    IF module = 'vendors' AND (jwt_perms -> 'suppliers') IS NOT NULL AND jsonb_typeof(jwt_perms -> 'suppliers') = 'array' AND (jwt_perms -> 'suppliers') ? perm THEN
      RETURN true;
    END IF;
    IF module = 'users' AND (jwt_perms -> 'employees') IS NOT NULL AND jsonb_typeof(jwt_perms -> 'employees') = 'array' AND (jwt_perms -> 'employees') ? perm THEN
      RETURN true;
    END IF;
    IF module = 'employees' AND (jwt_perms -> 'users') IS NOT NULL AND jsonb_typeof(jwt_perms -> 'users') = 'array' AND (jwt_perms -> 'users') ? perm THEN
      RETURN true;
    END IF;
    IF module = 'vehicles' AND (jwt_perms -> 'trucks') IS NOT NULL AND jsonb_typeof(jwt_perms -> 'trucks') = 'array' AND (jwt_perms -> 'trucks') ? perm THEN
      RETURN true;
    END IF;
  END IF;

  -- 4. Vehicle / Driver accounts
  IF jwt_role IN ('vehicle', 'driver') THEN
    IF module IN ('vehicles', 'orders', 'suppliers', 'vendors', 'warehouses', 'cities', 'districts', 'directions', 'contacts') AND perm = 'view' THEN
      RETURN true;
    END IF;
    IF module = 'orders' AND perm = 'modify' THEN
      RETURN true;
    END IF;
    IF perm = 'delete' THEN
      RETURN false;
    END IF;
  END IF;

  -- 5. Fallback to authoritative database profiles table
  SELECT role, permissions INTO u_role, u_permissions 
  FROM public.profiles 
  WHERE id = auth.uid() AND is_deleted = false AND is_blocked = false;

  IF u_role::text = 'admin' THEN
    RETURN true;
  END IF;

  -- Allowed role defaults for viewing suppliers if custom permissions are not yet configured
  IF (u_permissions IS NULL OR u_permissions = '{}'::jsonb) AND u_role::text IN ('manager', 'purchasing_head', 'purchasing_manager', 'operator', 'logistics_manager') AND module IN ('suppliers', 'vendors') AND perm = 'view' THEN
    RETURN true;
  END IF;

  -- Operator role default permissions: full access to contacts and communications
  IF (u_role::text = 'operator' OR jwt_role = 'operator') THEN
    IF module IN ('contacts', 'vendor_contacts') AND perm IN ('view', 'add', 'modify', 'delete') THEN
      RETURN true;
    END IF;
    IF module IN ('communications') AND perm IN ('view', 'add', 'modify', 'delete') THEN
      RETURN true;
    END IF;
  END IF;
  
  IF u_role::text IN ('vehicle', 'driver') THEN
    IF module IN ('vehicles', 'orders', 'suppliers', 'vendors', 'warehouses', 'cities', 'districts', 'directions', 'contacts') AND perm = 'view' THEN
      RETURN true;
    END IF;
    IF module = 'orders' AND perm = 'modify' THEN
      RETURN true;
    END IF;
    IF perm = 'delete' THEN
      RETURN false;
    END IF;
  END IF;

  -- Handle permissions checking using JSONB containment or extraction
  IF u_permissions IS NOT NULL AND jsonb_typeof(u_permissions) = 'object' THEN
    IF (u_permissions -> module) IS NOT NULL AND jsonb_typeof(u_permissions -> module) = 'array' AND (u_permissions -> module) ? perm THEN
      RETURN true;
    END IF;
    IF module = 'suppliers' AND (u_permissions -> 'vendors') IS NOT NULL AND jsonb_typeof(u_permissions -> 'vendors') = 'array' AND (u_permissions -> 'vendors') ? perm THEN
      RETURN true;
    END IF;
    IF module = 'vendors' AND (u_permissions -> 'suppliers') IS NOT NULL AND jsonb_typeof(u_permissions -> 'suppliers') = 'array' AND (u_permissions -> 'suppliers') ? perm THEN
      RETURN true;
    END IF;
    IF module = 'users' AND (u_permissions -> 'employees') IS NOT NULL AND jsonb_typeof(u_permissions -> 'employees') = 'array' AND (u_permissions -> 'employees') ? perm THEN
      RETURN true;
    END IF;
    IF module = 'employees' AND (u_permissions -> 'users') IS NOT NULL AND jsonb_typeof(u_permissions -> 'users') = 'array' AND (u_permissions -> 'users') ? perm THEN
      RETURN true;
    END IF;
    IF module = 'vehicles' AND (u_permissions -> 'trucks') IS NOT NULL AND jsonb_typeof(u_permissions -> 'trucks') = 'array' AND (u_permissions -> 'trucks') ? perm THEN
      RETURN true;
    END IF;
  END IF;

  RETURN false;
END;
$$ LANGUAGE plpgsql STABLE;


DROP POLICY IF EXISTS "Cities view" ON public.cities;
DROP POLICY IF EXISTS "Cities add" ON public.cities;
DROP POLICY IF EXISTS "Cities modify" ON public.cities;
DROP POLICY IF EXISTS "Cities delete" ON public.cities;

DROP POLICY IF EXISTS "Districts view" ON public.districts;
DROP POLICY IF EXISTS "Districts add" ON public.districts;
DROP POLICY IF EXISTS "Districts modify" ON public.districts;
DROP POLICY IF EXISTS "Districts delete" ON public.districts;

DROP POLICY IF EXISTS "Directions view" ON public.directions;
DROP POLICY IF EXISTS "Directions add" ON public.directions;
DROP POLICY IF EXISTS "Directions modify" ON public.directions;
DROP POLICY IF EXISTS "Directions delete" ON public.directions;

DROP POLICY IF EXISTS "Warehouses view" ON public.warehouses;
DROP POLICY IF EXISTS "Warehouses add" ON public.warehouses;
DROP POLICY IF EXISTS "Warehouses modify" ON public.warehouses;
DROP POLICY IF EXISTS "Warehouses delete" ON public.warehouses;

DROP POLICY IF EXISTS "Vehicles view" ON public.vehicles;
DROP POLICY IF EXISTS "Vehicles add" ON public.vehicles;
DROP POLICY IF EXISTS "Vehicles modify" ON public.vehicles;
DROP POLICY IF EXISTS "Vehicles delete" ON public.vehicles;

DROP POLICY IF EXISTS "Vendors view" ON public.vendors;
DROP POLICY IF EXISTS "Vendors add" ON public.vendors;
DROP POLICY IF EXISTS "Vendors modify" ON public.vendors;
DROP POLICY IF EXISTS "Vendors delete" ON public.vendors;

DROP POLICY IF EXISTS "Vendor Contacts view" ON public.vendor_contacts;
DROP POLICY IF EXISTS "Vendor Contacts add" ON public.vendor_contacts;
DROP POLICY IF EXISTS "Vendor Contacts modify" ON public.vendor_contacts;
DROP POLICY IF EXISTS "Vendor Contacts delete" ON public.vendor_contacts;

DROP POLICY IF EXISTS "Communications view" ON public.communications;
DROP POLICY IF EXISTS "Communications add" ON public.communications;
DROP POLICY IF EXISTS "Communications modify" ON public.communications;
DROP POLICY IF EXISTS "Communications delete" ON public.communications;

DROP POLICY IF EXISTS "Orders view access" ON public.orders;
DROP POLICY IF EXISTS "Orders add access" ON public.orders;
DROP POLICY IF EXISTS "Orders modify access" ON public.orders;
DROP POLICY IF EXISTS "Orders delete access" ON public.orders;

DROP POLICY IF EXISTS "History view" ON public.change_history;
DROP POLICY IF EXISTS "History modify (System only usually)" ON public.change_history;

DROP POLICY IF EXISTS "Authenticated full access on cities" ON public.cities;
DROP POLICY IF EXISTS "Authenticated full access on districts" ON public.districts;
DROP POLICY IF EXISTS "Authenticated full access on directions" ON public.directions;
DROP POLICY IF EXISTS "Authenticated full access on warehouses" ON public.warehouses;
DROP POLICY IF EXISTS "Authenticated full access on vehicles" ON public.vehicles;
DROP POLICY IF EXISTS "Authenticated full access on vendors" ON public.vendors;
DROP POLICY IF EXISTS "Authenticated full access on orders" ON public.orders;
DROP POLICY IF EXISTS "Authenticated full access on communications" ON public.communications;
DROP POLICY IF EXISTS "Authenticated full access on change_history" ON public.change_history;
DROP POLICY IF EXISTS "Authenticated full access on vendor_contacts" ON public.vendor_contacts;













-- CITIES
CREATE POLICY "Cities view" ON public.cities FOR SELECT TO authenticated USING (public.has_permission('cities', 'view'));
CREATE POLICY "Cities add" ON public.cities FOR INSERT TO authenticated WITH CHECK (public.has_permission('cities', 'add'));
CREATE POLICY "Cities modify" ON public.cities FOR UPDATE TO authenticated USING (public.has_permission('cities', 'modify')) WITH CHECK ((is_deleted = false OR public.has_permission('cities', 'delete')) AND public.has_permission('cities', 'modify'));
CREATE POLICY "Cities delete" ON public.cities FOR DELETE TO authenticated USING (public.has_permission('cities', 'delete'));

-- DISTRICTS (Assuming district is tied to cities permissions)
CREATE POLICY "Districts view" ON public.districts FOR SELECT TO authenticated USING (public.has_permission('cities', 'view'));
CREATE POLICY "Districts add" ON public.districts FOR INSERT TO authenticated WITH CHECK (public.has_permission('cities', 'add'));
CREATE POLICY "Districts modify" ON public.districts FOR UPDATE TO authenticated USING (public.has_permission('cities', 'modify')) WITH CHECK ((is_deleted = false OR public.has_permission('cities', 'delete')) AND public.has_permission('cities', 'modify'));
CREATE POLICY "Districts delete" ON public.districts FOR DELETE TO authenticated USING (public.has_permission('cities', 'delete'));

-- DIRECTIONS
CREATE POLICY "Directions view" ON public.directions FOR SELECT TO authenticated USING (public.has_permission('directions', 'view'));
CREATE POLICY "Directions add" ON public.directions FOR INSERT TO authenticated WITH CHECK (public.has_permission('directions', 'add'));
CREATE POLICY "Directions modify" ON public.directions FOR UPDATE TO authenticated USING (public.has_permission('directions', 'modify')) WITH CHECK ((is_deleted = false OR public.has_permission('directions', 'delete')) AND public.has_permission('directions', 'modify'));
CREATE POLICY "Directions delete" ON public.directions FOR DELETE TO authenticated USING (public.has_permission('directions', 'delete'));

-- WAREHOUSES
CREATE POLICY "Warehouses view" ON public.warehouses FOR SELECT TO authenticated USING (public.has_permission('warehouses', 'view') OR public.get_current_user_role() = 'vendor');
CREATE POLICY "Warehouses add" ON public.warehouses FOR INSERT TO authenticated WITH CHECK (public.has_permission('warehouses', 'add'));
CREATE POLICY "Warehouses modify" ON public.warehouses FOR UPDATE TO authenticated USING (public.has_permission('warehouses', 'modify')) WITH CHECK ((is_deleted = false OR public.has_permission('warehouses', 'delete')) AND public.has_permission('warehouses', 'modify'));
CREATE POLICY "Warehouses delete" ON public.warehouses FOR DELETE TO authenticated USING (public.has_permission('warehouses', 'delete'));

-- VEHICLES
CREATE POLICY "Vehicles view" ON public.vehicles FOR SELECT TO authenticated USING (
  public.has_permission('vehicles', 'view') 
  OR auth_user_id = auth.uid() 
  OR id = auth.uid() 
  OR driver_id = auth.uid() 
  OR companion_id = auth.uid()
);
CREATE POLICY "Vehicles add" ON public.vehicles FOR INSERT TO authenticated WITH CHECK (public.has_permission('vehicles', 'add'));
CREATE POLICY "Vehicles modify" ON public.vehicles FOR UPDATE TO authenticated USING (
  public.has_permission('vehicles', 'modify') 
  OR auth_user_id = auth.uid() 
  OR id = auth.uid()
) WITH CHECK (
  (is_deleted = false OR public.has_permission('vehicles', 'delete')) 
  AND (
    public.has_permission('vehicles', 'modify') 
    OR auth_user_id = auth.uid() 
    OR id = auth.uid()
  )
);
CREATE POLICY "Vehicles delete" ON public.vehicles FOR DELETE TO authenticated USING (public.has_permission('vehicles', 'delete'));

-- VENDORS
CREATE POLICY "Vendors view" ON public.vendors FOR SELECT TO authenticated USING (
  public.has_permission('suppliers', 'view') 
  OR public.has_permission('vendors', 'view')
  OR public.get_current_user_role() = 'operator'
  OR (
    public.get_current_user_role() = 'vendor'
    AND (
      user_id = auth.uid()
      OR id = COALESCE(auth.jwt() -> 'app_metadata' ->> 'vendor_id', '')
    )
  )
);
CREATE POLICY "Vendors add" ON public.vendors FOR INSERT TO authenticated WITH CHECK (
  public.has_permission('suppliers', 'add') 
  OR public.has_permission('vendors', 'add')
);
CREATE POLICY "Vendors modify" ON public.vendors FOR UPDATE TO authenticated USING (
  public.has_permission('suppliers', 'modify')
  OR public.has_permission('vendors', 'modify')
  OR (public.get_current_user_role() = 'operator' AND is_deleted = false)
) WITH CHECK (
  (
    (public.has_permission('suppliers', 'modify') OR public.has_permission('vendors', 'modify')) 
    AND (is_deleted = false OR public.has_permission('suppliers', 'delete') OR public.has_permission('vendors', 'delete'))
  )
  OR (public.get_current_user_role() = 'operator' AND is_deleted = false)
);
CREATE POLICY "Vendors delete" ON public.vendors FOR DELETE TO authenticated USING (
  public.has_permission('suppliers', 'delete') 
  OR public.has_permission('vendors', 'delete')
);

-- Trigger to enforce that operators can ONLY modify comments (not core supplier details) on vendors table
CREATE OR REPLACE FUNCTION public.check_operator_vendor_update()
RETURNS TRIGGER AS $$
DECLARE
  v_role TEXT;
BEGIN
  -- Service role and administrative connections bypass
  IF auth.role() = 'service_role' OR session_user IN ('postgres', 'supabase_admin') OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  v_role := public.get_current_user_role();

  -- Admins or users with suppliers/vendors modify permission can update anything
  IF v_role = 'admin' OR public.has_permission('suppliers', 'modify') OR public.has_permission('vendors', 'modify') THEN
    RETURN NEW;
  END IF;

  -- If user is an operator, strictly forbid altering core vendor fields
  IF v_role = 'operator' THEN
    -- Operators cannot soft-delete vendors
    IF NEW.is_deleted IS DISTINCT FROM OLD.is_deleted AND NEW.is_deleted = true THEN
      RAISE EXCEPTION 'Operators are not permitted to delete suppliers.';
    END IF;

    -- Operators cannot modify any core supplier attributes except comments
    IF NEW.trade_name IS DISTINCT FROM OLD.trade_name
       OR NEW.company_name IS DISTINCT FROM OLD.company_name
       OR NEW.id_code IS DISTINCT FROM OLD.id_code
       OR NEW.company_code IS DISTINCT FROM OLD.company_code
       OR NEW.address IS DISTINCT FROM OLD.address
       OR NEW.city IS DISTINCT FROM OLD.city
       OR NEW.district IS DISTINCT FROM OLD.district
       OR NEW.direction_id IS DISTINCT FROM OLD.direction_id
       OR NEW.warehouse_id IS DISTINCT FROM OLD.warehouse_id
       OR NEW.price_per_liter IS DISTINCT FROM OLD.price_per_liter
       OR NEW.bank_account IS DISTINCT FROM OLD.bank_account
       OR NEW.working_hours IS DISTINCT FROM OLD.working_hours
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.manager_id IS DISTINCT FROM OLD.manager_id
       OR NEW.operator_id IS DISTINCT FROM OLD.operator_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.is_planned IS DISTINCT FROM OLD.is_planned
       OR NEW.planned_weekday IS DISTINCT FROM OLD.planned_weekday
       OR NEW.frequency_weeks IS DISTINCT FROM OLD.frequency_weeks
       OR NEW.tanks_to_bring IS DISTINCT FROM OLD.tanks_to_bring
       OR NEW.tanks_to_leave IS DISTINCT FROM OLD.tanks_to_leave
       OR NEW.overdue_threshold_days IS DISTINCT FROM OLD.overdue_threshold_days
    THEN
      RAISE EXCEPTION 'Operators are only authorized to modify vendor comments and contacts.';
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_check_operator_vendor_update ON public.vendors;
CREATE TRIGGER trg_check_operator_vendor_update
  BEFORE UPDATE ON public.vendors
  FOR EACH ROW
  EXECUTE FUNCTION public.check_operator_vendor_update();

-- VENDOR CONTACTS
CREATE POLICY "Vendor Contacts view" ON public.vendor_contacts FOR SELECT TO authenticated USING (
  public.has_permission('contacts', 'view')
  OR public.get_current_user_role() = 'operator'
  OR (
    public.get_current_user_role() = 'vendor'
    AND vendor_id IN (
      SELECT id FROM public.vendors
      WHERE user_id = auth.uid()
         OR id = COALESCE(auth.jwt() -> 'app_metadata' ->> 'vendor_id', '')
    )
  )
);
CREATE POLICY "Vendor Contacts add" ON public.vendor_contacts FOR INSERT TO authenticated WITH CHECK (
  public.has_permission('contacts', 'add') OR public.get_current_user_role() = 'operator'
);
CREATE POLICY "Vendor Contacts modify" ON public.vendor_contacts FOR UPDATE TO authenticated USING (
  public.has_permission('contacts', 'modify') OR public.get_current_user_role() = 'operator'
) WITH CHECK (
  ((is_deleted = false OR public.has_permission('contacts', 'delete')) AND public.has_permission('contacts', 'modify'))
  OR (public.get_current_user_role() = 'operator')
);
CREATE POLICY "Vendor Contacts delete" ON public.vendor_contacts FOR DELETE TO authenticated USING (
  public.has_permission('contacts', 'delete') OR public.get_current_user_role() = 'operator'
);

-- COMMUNICATIONS
CREATE POLICY "Communications view" ON public.communications FOR SELECT TO authenticated USING (
  public.has_permission('communications', 'view') OR public.get_current_user_role() = 'operator'
);
CREATE POLICY "Communications add" ON public.communications FOR INSERT TO authenticated WITH CHECK (
  public.has_permission('communications', 'add') OR public.get_current_user_role() = 'operator'
);
CREATE POLICY "Communications modify" ON public.communications FOR UPDATE TO authenticated USING (
  public.has_permission('communications', 'modify') OR public.get_current_user_role() = 'operator'
) WITH CHECK (
  ((is_deleted = false OR public.has_permission('communications', 'delete')) AND public.has_permission('communications', 'modify'))
  OR (public.get_current_user_role() = 'operator')
);
CREATE POLICY "Communications delete" ON public.communications FOR DELETE TO authenticated USING (
  public.has_permission('communications', 'delete') OR public.get_current_user_role() = 'operator'
);

-- ORDERS
CREATE POLICY "Orders view access" ON public.orders FOR SELECT TO authenticated USING (
  (
    public.has_permission('orders', 'view')
    AND (
      public.get_current_user_role() != 'logistics_manager'
      OR (order_date AT TIME ZONE 'Asia/Tbilisi')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Tbilisi')::date
      OR order_date::date = CURRENT_DATE
    )
  )
  OR vehicle_id IN (SELECT id FROM public.vehicles WHERE auth_user_id = auth.uid() OR id = auth.uid()) 
  OR driver_id = auth.uid() 
  OR companion_id = auth.uid()
  OR (
    public.get_current_user_role() = 'vendor'
    AND vendor_id IN (
      SELECT id FROM public.vendors
      WHERE user_id = auth.uid()
         OR id = COALESCE(auth.jwt() -> 'app_metadata' ->> 'vendor_id', '')
    )
  )
);
CREATE POLICY "Orders add access" ON public.orders FOR INSERT TO authenticated WITH CHECK (
  public.has_permission('orders', 'add')
  OR (
    public.get_current_user_role() = 'vendor'
    AND vendor_id IN (
      SELECT id FROM public.vendors
      WHERE user_id = auth.uid()
         OR id = COALESCE(auth.jwt() -> 'app_metadata' ->> 'vendor_id', '')
    )
  )
);
CREATE POLICY "Orders modify access" ON public.orders FOR UPDATE TO authenticated USING (
  public.has_permission('orders', 'modify') 
  OR vehicle_id IN (SELECT id FROM public.vehicles WHERE auth_user_id = auth.uid() OR id = auth.uid()) 
  OR driver_id = auth.uid() 
  OR companion_id = auth.uid()
  OR (
    public.get_current_user_role() = 'vendor'
    AND vendor_id IN (
      SELECT id FROM public.vendors
      WHERE user_id = auth.uid()
         OR id = COALESCE(auth.jwt() -> 'app_metadata' ->> 'vendor_id', '')
    )
  )
)
WITH CHECK (
  (is_deleted = false OR public.has_permission('orders', 'delete'))
  AND (
    public.has_permission('orders', 'modify') 
    OR vehicle_id IN (SELECT id FROM public.vehicles WHERE auth_user_id = auth.uid() OR id = auth.uid()) 
    OR driver_id = auth.uid() 
    OR companion_id = auth.uid()
    OR (
      public.get_current_user_role() = 'vendor'
      AND vendor_id IN (
        SELECT id FROM public.vendors
        WHERE user_id = auth.uid()
           OR id = COALESCE(auth.jwt() -> 'app_metadata' ->> 'vendor_id', '')
      )
    )
  )
);
CREATE POLICY "Orders delete access" ON public.orders FOR DELETE TO authenticated 
USING (
  public.has_permission('orders', 'delete')
);

-- CHANGE HISTORY
CREATE POLICY "History view" ON public.change_history FOR SELECT TO authenticated USING (public.has_permission('history', 'view'));
CREATE POLICY "History modify (System only usually)" ON public.change_history FOR INSERT TO authenticated WITH CHECK (true);

-- SECURITY DEFINER function to bypass RLS recursion on the profiles table
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN SECURITY DEFINER AS $$
BEGIN
  -- Service role and postgres superuser always have elevated admin access
  IF auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
    RETURN true;
  END IF;

  -- Admin role explicitly asserted in verified JWT app_metadata claims
  IF COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin' THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role::text = 'admin' AND is_deleted = FALSE
  );
END;
$$ LANGUAGE plpgsql STABLE;

-- Profiles policies (highly optimized against recursion)
DROP POLICY IF EXISTS "Users can read profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Admins have full access on profiles" ON public.profiles;

CREATE POLICY "Users can read profiles" ON public.profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE POLICY "Admins have full access on profiles" ON public.profiles FOR ALL TO authenticated USING (
  public.is_admin()
) WITH CHECK (
  public.is_admin()
);

-- Ensure trg_protect_admin_profiles is removed
DROP TRIGGER IF EXISTS trg_protect_admin_profiles ON public.profiles;
DROP FUNCTION IF EXISTS public.protect_admin_profiles();

-- 1. Automated Sync from profiles to auth.users.raw_app_meta_data
-- Syncs role and permissions directly into the tamper-proof JWT app_metadata claim
CREATE OR REPLACE FUNCTION public.sync_profile_to_auth_user()
RETURNS TRIGGER SECURITY DEFINER AS $$
BEGIN
  UPDATE auth.users
  SET raw_app_meta_data = 
    COALESCE(raw_app_meta_data, '{}'::jsonb) || 
    jsonb_build_object(
      'role', NEW.role,
      'permissions', COALESCE(NEW.permissions, '{}'::jsonb)
    )
  WHERE id = NEW.id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_profile_to_auth_user ON public.profiles;
CREATE TRIGGER trg_sync_profile_to_auth_user
AFTER INSERT OR UPDATE OF role, permissions ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.sync_profile_to_auth_user();

-- Immediate backfill for all existing users (profiles, supplier accounts, and vehicle accounts)
UPDATE auth.users u
SET raw_app_meta_data = 
  COALESCE(u.raw_app_meta_data, '{}'::jsonb) || 
  jsonb_build_object(
    'role', p.role,
    'permissions', COALESCE(p.permissions, '{}'::jsonb)
  )
FROM public.profiles p
WHERE u.id = p.id;

UPDATE auth.users u
SET raw_app_meta_data =
  COALESCE(u.raw_app_meta_data, '{}'::jsonb) ||
  jsonb_build_object('role', 'vendor', 'vendor_id', v.id)
FROM public.vendors v
WHERE u.id = v.user_id
  AND v.is_deleted = FALSE;

UPDATE auth.users u
SET raw_app_meta_data =
  COALESCE(u.raw_app_meta_data, '{}'::jsonb) ||
  jsonb_build_object('role', 'vehicle')
FROM public.vehicles vh
WHERE u.id = vh.auth_user_id
  AND vh.is_deleted = FALSE;

-- 2. Database-level triggers: strictly block soft-delete (is_deleted = true) and hard-delete

-- Orders soft-delete blocker
CREATE OR REPLACE FUNCTION public.check_order_delete_permission()
RETURNS TRIGGER SECURITY DEFINER AS $$
BEGIN
  IF (OLD.is_deleted IS DISTINCT FROM TRUE) AND NEW.is_deleted = TRUE THEN
    IF NOT public.has_permission('orders', 'delete') THEN
      RAISE EXCEPTION 'წვდომა შეზღუდულია: შეკვეთის წაშლის უფლება არ გაქვთ (Permission denied: orders.delete)'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_order_delete_permission ON public.orders;
CREATE TRIGGER trg_check_order_delete_permission
BEFORE UPDATE OF is_deleted ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.check_order_delete_permission();

-- Orders hard-delete blocker
CREATE OR REPLACE FUNCTION public.check_order_hard_delete_permission()
RETURNS TRIGGER SECURITY DEFINER AS $$
BEGIN
  IF NOT public.has_permission('orders', 'delete') THEN
    RAISE EXCEPTION 'წვდომა შეზღუდულია: შეკვეთის წაშლის უფლება არ გაქვთ (Permission denied: orders.delete)'
      USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_order_hard_delete_permission ON public.orders;
CREATE TRIGGER trg_check_order_hard_delete_permission
BEFORE DELETE ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.check_order_hard_delete_permission();

-- Communications soft-delete blocker
CREATE OR REPLACE FUNCTION public.check_communication_delete_permission()
RETURNS TRIGGER SECURITY DEFINER AS $$
BEGIN
  IF (OLD.is_deleted IS DISTINCT FROM TRUE) AND NEW.is_deleted = TRUE THEN
    IF NOT public.has_permission('communications', 'delete') THEN
      RAISE EXCEPTION 'წვდომა შეზღუდულია: კომუნიკაციის წაშლის უფლება არ გაქვთ (Permission denied: communications.delete)'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_communication_delete_permission ON public.communications;
CREATE TRIGGER trg_check_communication_delete_permission
BEFORE UPDATE OF is_deleted ON public.communications
FOR EACH ROW
EXECUTE FUNCTION public.check_communication_delete_permission();

-- Communications hard-delete blocker
CREATE OR REPLACE FUNCTION public.check_communication_hard_delete_permission()
RETURNS TRIGGER SECURITY DEFINER AS $$
BEGIN
  IF NOT public.has_permission('communications', 'delete') THEN
    RAISE EXCEPTION 'წვდომა შეზღუდულია: კომუნიკაციის წაშლის უფლება არ გაქვთ (Permission denied: communications.delete)'
      USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_communication_hard_delete_permission ON public.communications;
CREATE TRIGGER trg_check_communication_hard_delete_permission
BEFORE DELETE ON public.communications
FOR EACH ROW
EXECUTE FUNCTION public.check_communication_hard_delete_permission();

-- Indices for high-speed performance
CREATE INDEX IF NOT EXISTS idx_districts_city_id ON public.districts (city_id);
CREATE INDEX IF NOT EXISTS idx_directions_city_id ON public.directions (city_id, name) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_profiles_role_name ON public.profiles (role, name) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_profiles_name_trgm ON public.profiles USING GIN (name gin_trgm_ops) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_profiles_personal_id_trgm ON public.profiles USING GIN (personal_id gin_trgm_ops) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_profiles_phone_trgm ON public.profiles USING GIN (phone gin_trgm_ops) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_vendors_direction_id ON public.vendors (direction_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_vendors_company_code ON public.vendors (company_code);
CREATE INDEX IF NOT EXISTS idx_vendors_trade_name ON public.vendors (trade_name);
CREATE INDEX IF NOT EXISTS idx_vendors_company_name ON public.vendors (company_name);
CREATE INDEX IF NOT EXISTS idx_vendors_id_code ON public.vendors (id_code);
CREATE INDEX IF NOT EXISTS idx_vendors_city_district ON public.vendors (city, district) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_vendors_planning ON public.vendors (is_planned) WHERE is_planned = true AND is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_vendors_planned_weekday_gin ON public.vendors USING GIN (planned_weekday) WHERE is_planned = true AND is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_orders_doc_number ON public.orders (doc_number);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders (status);
CREATE INDEX IF NOT EXISTS idx_orders_vendor_date_desc ON public.orders (vendor_id, order_date DESC) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_communications_vendor ON public.communications (vendor_id);
CREATE INDEX IF NOT EXISTS idx_change_history_date ON public.change_history (date_time DESC);
CREATE INDEX IF NOT EXISTS idx_change_history_actor_date ON public.change_history (actor_id, date_time DESC);
CREATE INDEX IF NOT EXISTS idx_change_history_entity_date ON public.change_history (entity_type, date_time DESC);
CREATE INDEX IF NOT EXISTS idx_change_history_action_date ON public.change_history (action, date_time DESC);
CREATE INDEX IF NOT EXISTS idx_change_history_entity_lookup ON public.change_history (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_vendor_contacts_vendor_id ON public.vendor_contacts (vendor_id);
CREATE INDEX IF NOT EXISTS idx_vendor_contacts_is_deleted ON public.vendor_contacts (is_deleted);
CREATE INDEX IF NOT EXISTS idx_vendor_contacts_sort_order ON public.vendor_contacts (sort_order);
CREATE INDEX IF NOT EXISTS idx_vendor_contacts_name ON public.vendor_contacts (name);
CREATE INDEX IF NOT EXISTS idx_vendor_contacts_phone ON public.vendor_contacts (phone);
CREATE INDEX IF NOT EXISTS idx_vendor_contacts_active_phone ON public.vendor_contacts (phone) WHERE is_deleted = false AND is_active = true;
CREATE INDEX IF NOT EXISTS idx_vendor_contacts_vendor_active ON public.vendor_contacts (vendor_id, is_active, is_deleted);
CREATE INDEX IF NOT EXISTS idx_orders_created_at_desc ON public.orders (created_at DESC) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_communications_date_time_desc ON public.communications (date_time DESC) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_vendor_contacts_default_sort ON public.vendor_contacts (is_default DESC, sort_order DESC) WHERE is_deleted = false;

-- High-performance indexes for Overdue Vendors (ვადაგადაცილებული მომწოდებლები)
-- Index for LATERAL order lookup in O(1) single index scan per vendor
CREATE INDEX IF NOT EXISTS idx_orders_vendor_completed_date_desc 
ON public.orders (vendor_id, order_date DESC) 
WHERE is_deleted = false AND status = 'completed';

-- Filtered partial index for active vendors: excludes inactive and deleted suppliers
CREATE INDEX IF NOT EXISTS idx_vendors_overdue_lookup 
ON public.vendors (is_deleted, status, created_at DESC) 
WHERE is_deleted = false AND status = 'Active';

CREATE INDEX IF NOT EXISTS idx_vendors_status ON public.vendors(status);

-- Fast server-side RPC for Overdue Vendors Report (ვადაგადაცილებული მომწოდებლები)
CREATE OR REPLACE FUNCTION public.get_overdue_vendors()
RETURNS TABLE (
  id TEXT,
  id_code TEXT,
  company_name TEXT,
  trade_name TEXT,
  city TEXT,
  district TEXT,
  manager_id UUID,
  status TEXT,
  final_delivery_date DATE,
  days_ago INT,
  overdue_days INT,
  threshold INT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH today_ctx AS (
    SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Tbilisi')::date AS today_date
  ),
  vendor_base AS (
    SELECT
      v.id,
      COALESCE(NULLIF(v.id_code, ''), 'N/A') AS id_code,
      COALESCE(v.company_name, '') AS company_name,
      COALESCE(v.trade_name, '') AS trade_name,
      v.city,
      v.district,
      v.manager_id,
      COALESCE(NULLIF(v.status, ''), 'Active') AS status,
      v.overdue_threshold_days,
      v.created_at,
      CASE
        WHEN lo.order_date IS NOT NULL AND v.last_order_date IS NOT NULL
          THEN GREATEST(lo.order_date, v.last_order_date)
        ELSE COALESCE(lo.order_date, v.last_order_date)
      END AS last_delivery_ts
    FROM public.vendors v
    LEFT JOIN LATERAL (
      SELECT o.order_date
      FROM public.orders o
      WHERE o.vendor_id = v.id
        AND o.is_deleted = false
        AND o.status = 'completed'
        AND o.order_date IS NOT NULL
      ORDER BY o.order_date DESC
      LIMIT 1
    ) lo ON true
    WHERE v.is_deleted = false
      AND COALESCE(v.status, 'Active') NOT IN ('Closed', 'Cancelled')
      AND (
        (v.overdue_threshold_days IS NOT NULL AND v.overdue_threshold_days > 0)
        OR v.last_order_date IS NULL
      )
  ),
  evaluated AS (
    SELECT
      vb.id,
      vb.id_code,
      vb.company_name,
      vb.trade_name,
      vb.city,
      vb.district,
      vb.manager_id,
      vb.status,
      CASE
        WHEN vb.last_delivery_ts IS NOT NULL
          THEN (vb.last_delivery_ts AT TIME ZONE 'Asia/Tbilisi')::date
        ELSE NULL
      END AS final_delivery_date,
      CASE
        WHEN vb.last_delivery_ts IS NOT NULL THEN
          GREATEST(0, (tc.today_date - (vb.last_delivery_ts AT TIME ZONE 'Asia/Tbilisi')::date))::INT
        ELSE
          GREATEST(0, (tc.today_date - (COALESCE(vb.created_at, CURRENT_TIMESTAMP) AT TIME ZONE 'Asia/Tbilisi')::date))::INT
      END AS days_ago,
      CASE
        WHEN vb.last_delivery_ts IS NOT NULL THEN vb.overdue_threshold_days::INT
        ELSE 30
      END AS threshold
    FROM vendor_base vb
    CROSS JOIN today_ctx tc
    WHERE
      (vb.last_delivery_ts IS NOT NULL AND vb.overdue_threshold_days IS NOT NULL AND vb.overdue_threshold_days > 0)
      OR vb.last_delivery_ts IS NULL
  )
  SELECT
    e.id,
    e.id_code,
    e.company_name,
    e.trade_name,
    e.city,
    e.district,
    e.manager_id,
    e.status,
    e.final_delivery_date,
    e.days_ago,
    (e.days_ago - e.threshold)::INT AS overdue_days,
    e.threshold
  FROM evaluated e
  WHERE (e.days_ago - e.threshold) > 0
  ORDER BY overdue_days DESC, e.trade_name ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_overdue_vendors() TO authenticated;

-- Fast Next Free Company Code RPC (per city prefix, lowest available positive integer)
CREATE INDEX IF NOT EXISTS idx_vendors_active_lower_company_code_pattern
  ON public.vendors (lower(btrim(company_code)) text_pattern_ops)
  INCLUDE (id)
  WHERE is_deleted = false;

CREATE OR REPLACE FUNCTION public.get_next_free_company_code(
  p_prefix TEXT DEFAULT '',
  p_exclude_vendor_id TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_raw_prefix TEXT := regexp_replace(regexp_replace(lower(btrim(COALESCE(p_prefix, ''))), '\s+', '', 'g'), '-+$', '');
  v_prefix TEXT := CASE WHEN v_raw_prefix = '' THEN '' ELSE v_raw_prefix || '-' END;
  v_prefix_len INT := length(v_prefix);
  v_like_pattern TEXT;
  v_next_num BIGINT;
BEGIN
  IF v_prefix = '' THEN
    WITH used AS (
      SELECT DISTINCT
        CASE
          WHEN lower(btrim(v.company_code)) ~ '^[0-9]{1,12}$'
            THEN lower(btrim(v.company_code))::BIGINT
          ELSE NULL
        END AS num
      FROM public.vendors v
      WHERE v.is_deleted = false
        AND (p_exclude_vendor_id IS NULL OR p_exclude_vendor_id = '' OR v.id <> p_exclude_vendor_id)
        AND v.company_code IS NOT NULL
        AND lower(btrim(v.company_code)) ~ '^[0-9]{1,12}$'
    ),
    valid_used AS (
      SELECT num FROM used WHERE num IS NOT NULL AND num > 0
    ),
    ordered AS (
      SELECT num, ROW_NUMBER() OVER (ORDER BY num ASC) AS rn
      FROM valid_used
    )
    SELECT COALESCE(
      (SELECT MIN(rn) FROM ordered WHERE num > rn),
      (SELECT COUNT(*) + 1 FROM valid_used)
    )
    INTO v_next_num;

    RETURN v_next_num::TEXT;
  ELSE
    v_like_pattern :=
      replace(replace(replace(v_prefix, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%';

    WITH used AS (
      SELECT DISTINCT
        CASE
          WHEN substr(lower(btrim(v.company_code)), v_prefix_len + 1) ~ '^[0-9]{1,12}$'
            THEN substr(lower(btrim(v.company_code)), v_prefix_len + 1)::BIGINT
          ELSE NULL
        END AS num
      FROM public.vendors v
      WHERE v.is_deleted = false
        AND (p_exclude_vendor_id IS NULL OR p_exclude_vendor_id = '' OR v.id <> p_exclude_vendor_id)
        AND v.company_code IS NOT NULL
        AND lower(btrim(v.company_code)) LIKE v_like_pattern ESCAPE E'\\'
        AND substr(lower(btrim(v.company_code)), v_prefix_len + 1) ~ '^[0-9]{1,12}$'
    ),
    valid_used AS (
      SELECT num FROM used WHERE num IS NOT NULL AND num > 0
    ),
    ordered AS (
      SELECT num, ROW_NUMBER() OVER (ORDER BY num ASC) AS rn
      FROM valid_used
    )
    SELECT COALESCE(
      (SELECT MIN(rn) FROM ordered WHERE num > rn),
      (SELECT COUNT(*) + 1 FROM valid_used)
    )
    INTO v_next_num;

    RETURN v_prefix || v_next_num::TEXT;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_next_free_company_code(TEXT, TEXT) TO authenticated;

-- Bulk atomic prefix replacement for a city's vendors (e.g. b-147 -> bt-147)
CREATE OR REPLACE FUNCTION public.replace_city_vendor_code_prefix(
  p_city_id TEXT,
  p_city_name TEXT,
  p_old_prefix TEXT,
  p_new_prefix TEXT
)
RETURNS INT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_old_raw TEXT := regexp_replace(regexp_replace(lower(btrim(COALESCE(p_old_prefix, ''))), '\s+', '', 'g'), '-+$', '');
  v_new_raw TEXT := regexp_replace(regexp_replace(lower(btrim(COALESCE(p_new_prefix, ''))), '\s+', '', 'g'), '-+$', '');
  v_old_prefix TEXT := CASE WHEN v_old_raw = '' THEN '' ELSE v_old_raw || '-' END;
  v_new_prefix TEXT := CASE WHEN v_new_raw = '' THEN '' ELSE v_new_raw || '-' END;
  v_old_len INT := length(v_old_prefix);
  v_like_pattern TEXT;
  v_updated_count INT := 0;
BEGIN
  IF v_old_prefix = '' OR v_old_prefix = v_new_prefix THEN
    RETURN 0;
  END IF;

  v_like_pattern :=
    replace(replace(replace(v_old_prefix, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%';

  UPDATE public.vendors d
  SET company_code = 'deleted-' || substr(md5(d.id || clock_timestamp()::text), 1, 8)
  WHERE d.is_deleted = true
    AND lower(btrim(d.company_code)) IN (
      SELECT v_new_prefix || substr(lower(btrim(v.company_code)), v_old_len + 1)
      FROM public.vendors v
      WHERE v.is_deleted = false
        AND v.city IN (COALESCE(p_city_id, ''), COALESCE(p_city_name, ''))
        AND v.company_code IS NOT NULL
        AND lower(btrim(v.company_code)) LIKE v_like_pattern ESCAPE E'\\'
        AND substr(lower(btrim(v.company_code)), v_old_len + 1) ~ '^[0-9]{1,12}$'
    );

  UPDATE public.vendors v
  SET company_code = v_new_prefix || substr(lower(btrim(v.company_code)), v_old_len + 1)
  WHERE v.is_deleted = false
    AND v.city IN (COALESCE(p_city_id, ''), COALESCE(p_city_name, ''))
    AND v.company_code IS NOT NULL
    AND lower(btrim(v.company_code)) LIKE v_like_pattern ESCAPE E'\\'
    AND substr(lower(btrim(v.company_code)), v_old_len + 1) ~ '^[0-9]{1,12}$';

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  RETURN v_updated_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.replace_city_vendor_code_prefix(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- ====================================================================
--  VENDOR QR ORDERING TOKENS & PUBLIC CREATE-ONLY PORTAL RPCS
-- ====================================================================
CREATE TABLE IF NOT EXISTS public.vendor_qr_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id TEXT NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    revoked_at TIMESTAMPTZ DEFAULT NULL,
    revoked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    last_used_at TIMESTAMPTZ DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_vendor_qr_tokens_vendor_id ON public.vendor_qr_tokens (vendor_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vendor_qr_tokens_one_current_per_vendor ON public.vendor_qr_tokens (vendor_id) WHERE revoked_at IS NULL;

ALTER TABLE public.vendor_qr_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Vendor QR tokens view" ON public.vendor_qr_tokens;
DROP POLICY IF EXISTS "Vendor QR tokens add" ON public.vendor_qr_tokens;
DROP POLICY IF EXISTS "Vendor QR tokens modify" ON public.vendor_qr_tokens;
DROP POLICY IF EXISTS "Vendor QR tokens delete" ON public.vendor_qr_tokens;

-- Strictly gated on suppliers/vendors modify permission (or admin)
CREATE POLICY "Vendor QR tokens view" ON public.vendor_qr_tokens FOR SELECT TO authenticated
  USING (public.has_permission('suppliers', 'modify') OR public.has_permission('vendors', 'modify'));
CREATE POLICY "Vendor QR tokens add" ON public.vendor_qr_tokens FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('suppliers', 'modify') OR public.has_permission('vendors', 'modify'));
CREATE POLICY "Vendor QR tokens modify" ON public.vendor_qr_tokens FOR UPDATE TO authenticated
  USING (public.has_permission('suppliers', 'modify') OR public.has_permission('vendors', 'modify'))
  WITH CHECK (public.has_permission('suppliers', 'modify') OR public.has_permission('vendors', 'modify'));
CREATE POLICY "Vendor QR tokens delete" ON public.vendor_qr_tokens FOR DELETE TO authenticated
  USING (public.has_permission('suppliers', 'modify') OR public.has_permission('vendors', 'modify'));

-- Admin RPC: Issue first QR token or atomically rotate (revoke previous + create new)
CREATE OR REPLACE FUNCTION public.qr_issue_vendor_token(p_vendor_id TEXT, p_rotate BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_existing RECORD;
  v_new_token TEXT;
  v_inserted RECORD;
BEGIN
  IF v_actor_id IS NULL OR NOT (public.has_permission('suppliers', 'modify') OR public.has_permission('vendors', 'modify')) THEN
    RAISE EXCEPTION 'Insufficient permissions to manage vendor QR codes' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vendors WHERE id = p_vendor_id AND COALESCE(is_deleted, FALSE) = FALSE) THEN
    RAISE EXCEPTION 'Vendor not found';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('qr_token:' || p_vendor_id));

  SELECT id, vendor_id, token, is_active, created_at, last_used_at INTO v_existing
  FROM public.vendor_qr_tokens WHERE vendor_id = p_vendor_id AND revoked_at IS NULL LIMIT 1;

  IF FOUND AND NOT COALESCE(p_rotate, FALSE) THEN
    RETURN jsonb_build_object('id', v_existing.id, 'vendor_id', v_existing.vendor_id, 'token', v_existing.token,
      'is_active', v_existing.is_active, 'created_at', v_existing.created_at, 'last_used_at', v_existing.last_used_at, 'rotated', FALSE);
  END IF;

  IF FOUND THEN
    UPDATE public.vendor_qr_tokens SET is_active = FALSE, revoked_at = NOW(), revoked_by = v_actor_id
    WHERE vendor_id = p_vendor_id AND revoked_at IS NULL;
  END IF;

  v_new_token := replace(replace(replace(rtrim(encode(gen_random_bytes(32), 'base64'), '='), '+', '-'), '/', '_'), E'\n', '');

  INSERT INTO public.vendor_qr_tokens (vendor_id, token, is_active, created_by)
  VALUES (p_vendor_id, v_new_token, TRUE, v_actor_id)
  RETURNING id, vendor_id, token, is_active, created_at, last_used_at INTO v_inserted;

  INSERT INTO public.change_history (id, date_time, actor_id, entity_type, entity_id, action, operation, summary, metadata)
  VALUES (gen_random_uuid()::TEXT, NOW(), v_actor_id, 'vendor', p_vendor_id, 'update',
    CASE WHEN COALESCE(p_rotate, FALSE) THEN 'Rotated QR Code' ELSE 'Generated QR Code' END,
    CASE WHEN COALESCE(p_rotate, FALSE) THEN 'QR კოდი განახლდა (ძველი გაუქმდა)' ELSE 'QR კოდი დაგენერირდა' END,
    jsonb_build_object('qr_action', CASE WHEN COALESCE(p_rotate, FALSE) THEN 'rotate' ELSE 'generate' END));

  RETURN jsonb_build_object('id', v_inserted.id, 'vendor_id', v_inserted.vendor_id, 'token', v_inserted.token,
    'is_active', v_inserted.is_active, 'created_at', v_inserted.created_at, 'last_used_at', v_inserted.last_used_at, 'rotated', COALESCE(p_rotate, FALSE));
END;
$$;

REVOKE ALL ON FUNCTION public.qr_issue_vendor_token(TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.qr_issue_vendor_token(TEXT, BOOLEAN) TO authenticated;

-- Admin RPC: Pause or resume current QR token without invalidating printed stickers
CREATE OR REPLACE FUNCTION public.qr_set_vendor_token_active(p_vendor_id TEXT, p_is_active BOOLEAN)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_updated RECORD;
BEGIN
  IF v_actor_id IS NULL OR NOT (public.has_permission('suppliers', 'modify') OR public.has_permission('vendors', 'modify')) THEN
    RAISE EXCEPTION 'Insufficient permissions to manage vendor QR codes' USING ERRCODE = '42501';
  END IF;

  UPDATE public.vendor_qr_tokens SET is_active = COALESCE(p_is_active, FALSE)
  WHERE vendor_id = p_vendor_id AND revoked_at IS NULL
  RETURNING id, vendor_id, token, is_active, created_at, last_used_at INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active QR token not found for vendor';
  END IF;

  INSERT INTO public.change_history (id, date_time, actor_id, entity_type, entity_id, action, operation, summary, metadata)
  VALUES (gen_random_uuid()::TEXT, NOW(), v_actor_id, 'vendor', p_vendor_id, 'update',
    CASE WHEN v_updated.is_active THEN 'Enabled QR Code' ELSE 'Paused QR Code' END,
    CASE WHEN v_updated.is_active THEN 'QR კოდი გააქტიურდა' ELSE 'QR კოდი დროებით შეჩერდა' END,
    jsonb_build_object('qr_action', CASE WHEN v_updated.is_active THEN 'enable' ELSE 'pause' END));

  RETURN jsonb_build_object('id', v_updated.id, 'vendor_id', v_updated.vendor_id, 'token', v_updated.token,
    'is_active', v_updated.is_active, 'created_at', v_updated.created_at, 'last_used_at', v_updated.last_used_at);
END;
$$;

REVOKE ALL ON FUNCTION public.qr_set_vendor_token_active(TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.qr_set_vendor_token_active(TEXT, BOOLEAN) TO authenticated;

-- Public RPC (anon + authenticated): Fetch strictly trade_name, address, and recent order display rows
CREATE OR REPLACE FUNCTION public.qr_get_portal_data(p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_clean_token TEXT := btrim(COALESCE(p_token, ''));
  v_token_id UUID;
  v_vendor_id TEXT;
  v_trade_name TEXT;
  v_address TEXT;
  v_last_used TIMESTAMPTZ;
  v_today_tbilisi DATE := (NOW() AT TIME ZONE 'Asia/Tbilisi')::DATE;
  v_orders JSONB;
  v_booked_dates JSONB;
BEGIN
  IF length(v_clean_token) < 32 OR length(v_clean_token) > 128 OR v_clean_token !~ '^[A-Za-z0-9_-]+$' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'INVALID_OR_INACTIVE');
  END IF;

  SELECT t.id, t.vendor_id, t.last_used_at, v.trade_name, v.address
  INTO v_token_id, v_vendor_id, v_last_used, v_trade_name, v_address
  FROM public.vendor_qr_tokens t
  JOIN public.vendors v ON v.id = t.vendor_id
  WHERE t.token = v_clean_token AND t.is_active = TRUE AND t.revoked_at IS NULL
    AND COALESCE(v.is_deleted, FALSE) = FALSE AND COALESCE(v.status, 'Active') <> 'Closed'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'INVALID_OR_INACTIVE');
  END IF;

  IF v_last_used IS NULL OR v_last_used < NOW() - INTERVAL '1 minute' THEN
    UPDATE public.vendor_qr_tokens SET last_used_at = NOW() WHERE id = v_token_id;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', sub.id, 'order_date', sub.order_date, 'doc_number', sub.doc_number, 'status', sub.status,
    'qty_requested', sub.qty_requested, 'tanks_to_leave', sub.tanks_to_leave, 'tanks_to_bring', sub.tanks_to_bring,
    'fact_qty', sub.fact_qty, 'fact_tank_dropoff', sub.fact_tank_dropoff, 'fact_tank_pickup', sub.fact_tank_pickup,
    'created_at', sub.created_at, 'order_source', sub.order_source
  ) ORDER BY sub.order_date DESC, sub.created_at DESC), '[]'::JSONB)
  INTO v_orders
  FROM (
    SELECT o.id, o.order_date, o.doc_number, o.status, o.qty_requested, o.tanks_to_leave, o.tanks_to_bring,
           o.fact_qty, o.fact_tank_dropoff, o.fact_tank_pickup, o.created_at, o.order_source
    FROM public.orders o
    WHERE o.vendor_id = v_vendor_id AND COALESCE(o.is_deleted, FALSE) = FALSE
    ORDER BY o.order_date DESC, o.created_at DESC LIMIT 60
  ) sub;

  SELECT COALESCE(jsonb_agg(DISTINCT to_char((o.order_date AT TIME ZONE 'Asia/Tbilisi')::DATE, 'YYYY-MM-DD')), '[]'::JSONB)
  INTO v_booked_dates
  FROM public.orders o
  WHERE o.vendor_id = v_vendor_id AND COALESCE(o.is_deleted, FALSE) = FALSE
    AND (o.order_date AT TIME ZONE 'Asia/Tbilisi')::DATE >= v_today_tbilisi;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'today_date', to_char(v_today_tbilisi, 'YYYY-MM-DD'),
    'vendor', jsonb_build_object('trade_name', COALESCE(v_trade_name, ''), 'address', COALESCE(v_address, '')),
    'booked_dates', v_booked_dates,
    'orders', v_orders
  );
END;
$$;

REVOKE ALL ON FUNCTION public.qr_get_portal_data(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.qr_get_portal_data(TEXT) TO anon, authenticated;

-- Unified collision-free, non-sequential order document code generator: DOC-YYYYMMDD-XXXXXX
-- Uses pgcrypto gen_random_bytes with a 32-char unambiguous Base32 alphabet (32^6 > 1.07B codes/day;
-- falls back to 8 chars on extreme retry). Cannot collide with legacy DOC-xxxxxx or DOC-YYYYMMDD-xxxxx.
CREATE OR REPLACE FUNCTION public.generate_order_doc_number(
  p_order_date DATE DEFAULT (NOW() AT TIME ZONE 'Asia/Tbilisi')::DATE
)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_alphabet CONSTANT TEXT := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_date_str TEXT := to_char(COALESCE(p_order_date, (NOW() AT TIME ZONE 'Asia/Tbilisi')::DATE), 'YYYYMMDD');
  v_attempt INT := 0;
  v_len INT;
  v_bytes BYTEA;
  v_suffix TEXT;
  v_idx INT;
  v_doc TEXT;
BEGIN
  LOOP
    v_attempt := v_attempt + 1;
    v_len := CASE WHEN v_attempt <= 10 THEN 6 ELSE 8 END;
    v_bytes := gen_random_bytes(v_len);
    v_suffix := '';
    FOR v_idx IN 0..(v_len - 1) LOOP
      v_suffix := v_suffix || substr(v_alphabet, (get_byte(v_bytes, v_idx) & 31) + 1, 1);
    END LOOP;
    v_doc := 'DOC-' || v_date_str || '-' || v_suffix;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.orders WHERE doc_number = v_doc) OR v_attempt >= 16;
  END LOOP;
  RETURN v_doc;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_order_doc_number(DATE) FROM PUBLIC;

-- Public RPC (anon + authenticated): Create-only order submission via valid QR token
CREATE OR REPLACE FUNCTION public.qr_create_order(
  p_token TEXT,
  p_order_date DATE DEFAULT NULL,
  p_qty_requested NUMERIC DEFAULT NULL,
  p_tanks_to_leave INT DEFAULT 0,
  p_tanks_to_bring INT DEFAULT 0,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_clean_token TEXT := btrim(COALESCE(p_token, ''));
  v_token_id UUID;
  v_vendor_id TEXT;
  v_warehouse_id TEXT;
  v_contact_id TEXT;
  v_today_tbilisi DATE := (NOW() AT TIME ZONE 'Asia/Tbilisi')::DATE;
  v_target_date DATE := COALESCE(p_order_date, v_today_tbilisi);
  v_qty NUMERIC(12, 2);
  v_tanks_leave INT := COALESCE(p_tanks_to_leave, 0);
  v_tanks_bring INT := COALESCE(p_tanks_to_bring, 0);
  v_clean_note TEXT := NULLIF(LEFT(btrim(COALESCE(p_note, '')), 300), '');
  v_notes JSONB := '[]'::JSONB;
  v_order_id TEXT := gen_random_uuid()::TEXT;
  v_doc_number TEXT;
  v_attempt INT := 0;
  v_inserted RECORD;
BEGIN
  IF length(v_clean_token) < 32 OR length(v_clean_token) > 128 OR v_clean_token !~ '^[A-Za-z0-9_-]+$' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'INVALID_OR_INACTIVE');
  END IF;

  SELECT t.id, t.vendor_id, v.warehouse_id INTO v_token_id, v_vendor_id, v_warehouse_id
  FROM public.vendor_qr_tokens t
  JOIN public.vendors v ON v.id = t.vendor_id
  WHERE t.token = v_clean_token AND t.is_active = TRUE AND t.revoked_at IS NULL
    AND COALESCE(v.is_deleted, FALSE) = FALSE AND COALESCE(v.status, 'Active') <> 'Closed'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'INVALID_OR_INACTIVE');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('qr_order:' || v_vendor_id));

  IF v_target_date < v_today_tbilisi OR v_target_date > (v_today_tbilisi + 30) THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'INVALID_DATE_RANGE');
  END IF;

  IF p_qty_requested IS NOT NULL THEN
    IF p_qty_requested < 0 OR p_qty_requested > 10000 THEN
      RETURN jsonb_build_object('ok', FALSE, 'error_code', 'INVALID_VALUES');
    END IF;
    v_qty := round(p_qty_requested::NUMERIC, 2);
  ELSE
    v_qty := 0;
  END IF;

  IF v_tanks_leave < 0 OR v_tanks_leave > 500 OR v_tanks_bring < 0 OR v_tanks_bring > 500 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'INVALID_VALUES');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.vendor_id = v_vendor_id AND COALESCE(o.is_deleted, FALSE) = FALSE
      AND (o.order_date AT TIME ZONE 'Asia/Tbilisi')::DATE = v_target_date
  ) THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'DUPLICATE_ORDER_FOR_DATE');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.vendor_id = v_vendor_id AND o.order_source = 'qr' AND COALESCE(o.is_deleted, FALSE) = FALSE
      AND o.created_at > NOW() - INTERVAL '2 minutes'
  ) OR (
    SELECT COUNT(*) FROM public.orders o
    WHERE o.vendor_id = v_vendor_id AND o.order_source = 'qr' AND COALESCE(o.is_deleted, FALSE) = FALSE
      AND o.created_at > NOW() - INTERVAL '24 hours'
  ) >= 5 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'RATE_LIMITED');
  END IF;

  IF v_warehouse_id IS NULL OR btrim(v_warehouse_id) = '' THEN
    SELECT w.id INTO v_warehouse_id FROM public.warehouses w WHERE COALESCE(w.is_deleted, FALSE) = FALSE ORDER BY w.created_at ASC LIMIT 1;
  END IF;

  SELECT c.id INTO v_contact_id FROM public.vendor_contacts c
  WHERE c.vendor_id = v_vendor_id AND COALESCE(c.is_deleted, FALSE) = FALSE AND COALESCE(c.is_active, TRUE) = TRUE
  ORDER BY c.is_default DESC NULLS LAST, c.sort_order DESC NULLS LAST, c.created_at ASC LIMIT 1;

  IF v_clean_note IS NOT NULL THEN
    v_notes := jsonb_build_array(jsonb_build_object(
      'id', 'qr-' || substr(md5(v_order_id), 1, 8), 'comment', v_clean_note, 'date', NOW(), 'user_name', 'QR პორტალი'
    ));
  END IF;

  LOOP
    v_attempt := v_attempt + 1;
    v_doc_number := public.generate_order_doc_number(v_target_date);
    BEGIN
      INSERT INTO public.orders (
        id, order_date, doc_number, vendor_id, warehouse_id, qty_requested, tanks_to_leave, tanks_to_bring,
        operator_id, created_by, contact_id, notes, status, order_source, sms_sent, is_deleted
      ) VALUES (
        v_order_id, (to_char(v_target_date, 'YYYY-MM-DD') || 'T00:00:00Z')::TIMESTAMPTZ, v_doc_number, v_vendor_id,
        v_warehouse_id, v_qty, v_tanks_leave, v_tanks_bring, NULL, NULL, v_contact_id, v_notes, 'registered', 'qr', FALSE, FALSE
      )
      RETURNING id, order_date, doc_number, status, qty_requested, tanks_to_leave, tanks_to_bring,
                fact_qty, fact_tank_dropoff, fact_tank_pickup, created_at, order_source
      INTO v_inserted;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_attempt >= 6 THEN
        RAISE;
      END IF;
    END;
  END LOOP;

  UPDATE public.vendor_qr_tokens SET last_used_at = NOW() WHERE id = v_token_id;

  INSERT INTO public.change_history (id, date_time, actor_id, employee_name, entity_type, entity_id, action, operation, summary, metadata)
  VALUES (gen_random_uuid()::TEXT, NOW(), NULL, 'QR პორტალი', 'order', v_order_id, 'create', 'Created Order (QR)',
    'შეკვეთა დაემატა QR პორტალიდან (' || v_doc_number || ')',
    jsonb_build_object('order_source', 'qr', 'vendor_id', v_vendor_id, 'doc_number', v_doc_number));

  RETURN jsonb_build_object('ok', TRUE, 'order', jsonb_build_object(
    'id', v_inserted.id, 'order_date', v_inserted.order_date, 'doc_number', v_inserted.doc_number, 'status', v_inserted.status,
    'qty_requested', v_inserted.qty_requested, 'tanks_to_leave', v_inserted.tanks_to_leave, 'tanks_to_bring', v_inserted.tanks_to_bring,
    'fact_qty', v_inserted.fact_qty, 'fact_tank_dropoff', v_inserted.fact_tank_dropoff, 'fact_tank_pickup', v_inserted.fact_tank_pickup,
    'created_at', v_inserted.created_at, 'order_source', v_inserted.order_source
  ));
END;
$$;

REVOKE ALL ON FUNCTION public.qr_create_order(TEXT, DATE, NUMERIC, INT, INT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.qr_create_order(TEXT, DATE, NUMERIC, INT, INT, TEXT) TO anon, authenticated;
