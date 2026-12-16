import express, { Request, Response } from "express";
import crypto from "crypto";
import { supabaseAdmin, isSupabaseConfigured } from "../config";
import { ensureOrderDocNumberForDate, generateOrderDocNumber, isDocNumberUniqueViolation } from "../../src/utils/docNumber";

const router = express.Router();

const isValidUuid = (val?: string | null): boolean =>
  Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(val).trim()));

const normalizeOrderDate = (dateVal?: string | null): string => {
  if (!dateVal) return new Date().toISOString();
  if (typeof dateVal === "string" && !dateVal.includes("Z") && !dateVal.includes("+") && !/-\d\d:\d\d$/.test(dateVal)) {
    if (dateVal.includes("T")) {
      const [datePart, timePart] = dateVal.split("T");
      const [y, m, day] = datePart.split("-").map(Number);
      const [h, min] = (timePart || "00:00").split(":").map(Number);
      const local = new Date(y, (m || 1) - 1, day || 1, h || 0, min || 0);
      return !isNaN(local.getTime()) ? local.toISOString() : dateVal;
    } else {
      const [y, m, day] = dateVal.split("-").map(Number);
      const local = new Date(y, (m || 1) - 1, day || 1, 0, 0);
      return !isNaN(local.getTime()) ? local.toISOString() : dateVal;
    }
  }
  const d = new Date(dateVal);
  return !isNaN(d.getTime()) ? d.toISOString() : dateVal;
};

async function authenticateSupplier(req: Request, res: Response): Promise<{ user: any; vendor: any | null } | null> {
  if (!isSupabaseConfigured || !supabaseAdmin) {
    res.status(400).json({ error: "Supabase service role key is not configured on the server." });
    return null;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authorization token is missing" });
    return null;
  }

  const token = authHeader.split(" ")[1];
  const { data: { user }, error: userError } = await supabaseAdmin.auth.getUser(token);
  if (userError || !user) {
    res.status(401).json({ error: "Unauthorized: Invalid session token" });
    return null;
  }

  const { data: profileRow } = await supabaseAdmin
    .from("profiles")
    .select("role, is_deleted, is_blocked")
    .eq("id", user.id)
    .maybeSingle();

  if (profileRow?.is_deleted || profileRow?.is_blocked) {
    res.status(403).json({ error: "Access denied" });
    return null;
  }

  const resolvedRole =
    user.app_metadata?.role ||
    profileRow?.role ||
    "";

  const candidateVendorId =
    user.app_metadata?.vendor_id ||
    "";

  let vendorRow: any = null;

  // 1. Lookup vendor directly by vendor_id claim / profile link
  if (candidateVendorId) {
    const { data } = await supabaseAdmin
      .from("vendors")
      .select("*")
      .eq("id", candidateVendorId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (data) vendorRow = data;
  }

  // 2. Lookup vendor by auth user_id link
  if (!vendorRow && user.id) {
    const { data } = await supabaseAdmin
      .from("vendors")
      .select("*")
      .eq("user_id", user.id)
      .eq("is_deleted", false)
      .maybeSingle();
    if (data) vendorRow = data;
  }

  // 3. Fallback: match vendor.username against user's login email / username
  if (!vendorRow && user.email) {
    const emailLower = user.email.trim().toLowerCase();
    const localPart = emailLower.includes("@") ? emailLower.split("@")[0] : emailLower;
    const candidates = Array.from(new Set([localPart, emailLower].filter(Boolean)));
    for (const uname of candidates) {
      const { data } = await supabaseAdmin
        .from("vendors")
        .select("*")
        .ilike("username", uname)
        .eq("is_deleted", false)
        .limit(1)
        .maybeSingle();
      if (data) {
        vendorRow = data;
        break;
      }
    }
  }

  if (resolvedRole !== "vendor" && !vendorRow) {
    res.status(403).json({ error: "Access denied: Supplier account required." });
    return null;
  }

  return { user, vendor: vendorRow };
}

router.get("/api/supplier-data", async (req: Request, res: Response) => {
  try {
    const auth = await authenticateSupplier(req, res);
    if (!auth) return;

    const { vendor } = auth;
    const { data: warehousesData, error: whErr } = await supabaseAdmin!
      .from("warehouses")
      .select("*")
      .eq("is_deleted", false)
      .order("name", { ascending: true });

    if (whErr) {
      console.warn("Error loading warehouses for supplier:", whErr);
    }

    if (!vendor) {
      return res.json({
        success: true,
        vendor: null,
        orders: [],
        warehouses: warehousesData || []
      });
    }

    const [contactsRes, ordersRes] = await Promise.all([
      supabaseAdmin!
        .from("vendor_contacts")
        .select("*")
        .eq("vendor_id", vendor.id)
        .eq("is_deleted", false),
      supabaseAdmin!
        .from("orders")
        .select("*")
        .eq("vendor_id", vendor.id)
        .eq("is_deleted", false)
        .order("order_date", { ascending: false })
    ]);

    if (contactsRes.error) {
      console.warn("Error loading supplier contacts:", contactsRes.error);
    }
    if (ordersRes.error) {
      return res.status(500).json({ error: ordersRes.error.message });
    }

    const contacts = (contactsRes.data || []).sort((a: any, b: any) => {
      if (a.is_default && !b.is_default) return -1;
      if (!a.is_default && b.is_default) return 1;
      return (b.sort_order || 0) - (a.sort_order || 0);
    });

    const formattedOrders = (ordersRes.data || []).map((o: any) => ({
      ...o,
      notes: Array.isArray(o.notes)
        ? o.notes
        : o.note
          ? [{ id: "note-1", comment: o.note, date: o.order_date || new Date().toISOString(), user_name: "System" }]
          : []
    }));

    return res.json({
      success: true,
      vendor: { ...vendor, contacts },
      orders: formattedOrders,
      warehouses: warehousesData || []
    });
  } catch (err: any) {
    console.error("Error in GET /api/supplier-data:", err);
    return res.status(500).json({ error: err.message || "Failed to load supplier data" });
  }
});

router.post("/api/supplier-orders", async (req: Request, res: Response) => {
  try {
    const auth = await authenticateSupplier(req, res);
    if (!auth) return;

    const { user, vendor } = auth;
    if (!vendor?.id) {
      return res.status(400).json({ error: "Supplier profile is not linked to a vendor record." });
    }

    const body = req.body || {};
    const requestedId = typeof body.id === "string" && body.id.trim() ? body.id.trim() : "";
    const normalizedOrderDate = normalizeOrderDate(body.order_date);
    const qtyRequested = body.qty_requested !== undefined && body.qty_requested !== null && body.qty_requested !== ""
      ? Number(body.qty_requested)
      : null;
    const tanksToLeave = Number(body.tanks_to_leave) || 0;
    const tanksToBring = Number(body.tanks_to_bring) || 0;
    const warehouseId = body.warehouse_id || vendor.warehouse_id || null;

    if (requestedId) {
      const { data: existingOrder, error: findErr } = await supabaseAdmin!
        .from("orders")
        .select("*")
        .eq("id", requestedId)
        .eq("is_deleted", false)
        .maybeSingle();

      if (findErr) {
        return res.status(500).json({ error: findErr.message });
      }

      if (existingOrder) {
        if (existingOrder.vendor_id !== vendor.id) {
          return res.status(403).json({ error: "Access denied: Order belongs to another vendor." });
        }

        const updatePayload: Record<string, any> = {
          order_date: normalizedOrderDate,
          qty_requested: qtyRequested !== null && !isNaN(qtyRequested) ? qtyRequested : null,
          tanks_to_leave: tanksToLeave,
          tanks_to_bring: tanksToBring,
          warehouse_id: warehouseId || existingOrder.warehouse_id || null
        };

        const { data: updated, error: updateErr } = await supabaseAdmin!
          .from("orders")
          .update(updatePayload)
          .eq("id", existingOrder.id)
          .select("*")
          .single();

        if (updateErr) {
          return res.status(500).json({ error: updateErr.message });
        }

        return res.json({ success: true, order: updated });
      }
    }

    const newId = requestedId && isValidUuid(requestedId) ? requestedId : crypto.randomUUID();
    const insertPayload: Record<string, any> = {
      id: newId,
      order_date: normalizedOrderDate,
      doc_number: ensureOrderDocNumberForDate(
        body.doc_number ? String(body.doc_number).trim() : '',
        normalizedOrderDate
      ),
      vendor_id: vendor.id,
      warehouse_id: warehouseId,
      qty_requested: qtyRequested !== null && !isNaN(qtyRequested) ? qtyRequested : null,
      tanks_to_leave: tanksToLeave,
      tanks_to_bring: tanksToBring,
      status: "registered",
      order_source: "supplier_portal",
      operator_id: isValidUuid(user.id) ? user.id : null,
      created_by: isValidUuid(user.id) ? user.id : null,
      fact_qty: 0,
      fact_tank_dropoff: 0,
      fact_tank_pickup: 0,
      sms_sent: false,
      is_deleted: false,
      notes: []
    };

    let inserted: any = null;
    let insertErr: any = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const result = await supabaseAdmin!
        .from("orders")
        .insert([insertPayload])
        .select("*")
        .single();
      if (!result.error) {
        inserted = result.data;
        insertErr = null;
        break;
      }
      if (isDocNumberUniqueViolation(result.error) && attempt < 5) {
        insertPayload.doc_number = generateOrderDocNumber(normalizedOrderDate, attempt >= 3 ? 8 : 6);
        continue;
      }
      insertErr = result.error;
      break;
    }

    if (insertErr) {
      return res.status(500).json({ error: insertErr.message });
    }

    return res.json({ success: true, order: inserted });
  } catch (err: any) {
    console.error("Error in POST /api/supplier-orders:", err);
    return res.status(500).json({ error: err.message || "Failed to save supplier order" });
  }
});

export default router;
