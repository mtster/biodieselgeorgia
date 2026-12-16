import { Router, Request, Response } from "express";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { supabaseUrl, supabaseAdmin } from "../config";

const router = Router();

const supabaseAnonKey =
  process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";

const qrRpcClient: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
    : supabaseAdmin;

const TOKEN_REGEX = /^[A-Za-z0-9_-]{32,128}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// Lightweight per-IP sliding-window rate limiter
interface RateBucket {
  timestamps: number[];
}

const readBuckets = new Map<string, RateBucket>();
const writeBuckets = new Map<string, RateBucket>();

const READ_WINDOW_MS = 60_000;
const READ_MAX_REQ = 30;
const WRITE_WINDOW_MS = 60_000;
const WRITE_MAX_REQ = 8;

function getClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || "unknown";
}

function checkRateLimit(
  buckets: Map<string, RateBucket>,
  key: string,
  windowMs: number,
  maxRequests: number
): boolean {
  const now = Date.now();
  const existing = buckets.get(key);
  const recent = existing
    ? existing.timestamps.filter((ts) => now - ts < windowMs)
    : [];

  if (recent.length >= maxRequests) {
    buckets.set(key, { timestamps: recent });
    return false;
  }

  recent.push(now);
  buckets.set(key, { timestamps: recent });

  // Occasional bounded cleanup to prevent unbounded growth
  if (buckets.size > 5000) {
    for (const [k, b] of buckets.entries()) {
      const kept = b.timestamps.filter((ts) => now - ts < windowMs);
      if (kept.length === 0) {
        buckets.delete(k);
      } else {
        buckets.set(k, { timestamps: kept });
      }
    }
  }

  return true;
}

function setQrSecurityHeaders(res: Response) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Referrer-Policy", "no-referrer");
}

router.get("/api/qr/:token", async (req: Request, res: Response) => {
  setQrSecurityHeaders(res);

  const ip = getClientIp(req);
  if (!checkRateLimit(readBuckets, ip, READ_WINDOW_MS, READ_MAX_REQ)) {
    return res.status(429).json({ ok: false, error_code: "RATE_LIMITED" });
  }

  const token = String(req.params.token || "").trim();
  if (!TOKEN_REGEX.test(token)) {
    return res.status(404).json({ ok: false, error_code: "INVALID_OR_INACTIVE" });
  }

  if (!qrRpcClient) {
    return res.status(503).json({ ok: false, error_code: "SERVICE_UNAVAILABLE" });
  }

  try {
    const { data, error } = await qrRpcClient.rpc("qr_get_portal_data", {
      p_token: token,
    });

    if (error) {
      console.error("[QR API] qr_get_portal_data error:", error.message);
      return res.status(500).json({ ok: false, error_code: "SERVER_ERROR" });
    }

    if (!data || data.ok !== true) {
      return res.status(404).json({
        ok: false,
        error_code: data?.error_code || "INVALID_OR_INACTIVE",
      });
    }

    return res.status(200).json(data);
  } catch (err: any) {
    console.error("[QR API] Unexpected GET error:", err?.message || err);
    return res.status(500).json({ ok: false, error_code: "SERVER_ERROR" });
  }
});

router.post("/api/qr/:token/orders", async (req: Request, res: Response) => {
  setQrSecurityHeaders(res);

  const ip = getClientIp(req);
  if (!checkRateLimit(writeBuckets, ip, WRITE_WINDOW_MS, WRITE_MAX_REQ)) {
    return res.status(429).json({ ok: false, error_code: "RATE_LIMITED" });
  }

  const token = String(req.params.token || "").trim();
  if (!TOKEN_REGEX.test(token)) {
    return res.status(404).json({ ok: false, error_code: "INVALID_OR_INACTIVE" });
  }

  if (!qrRpcClient) {
    return res.status(503).json({ ok: false, error_code: "SERVICE_UNAVAILABLE" });
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const rawDate = typeof body.order_date === "string" ? body.order_date.trim() : "";
  if (rawDate && !DATE_REGEX.test(rawDate)) {
    return res.status(400).json({ ok: false, error_code: "INVALID_DATE_RANGE" });
  }

  const rawQty = body.qty_requested;
  let parsedQty: number | null = null;
  if (rawQty !== undefined && rawQty !== null && rawQty !== "") {
    const n = Number(rawQty);
    if (!Number.isFinite(n) || n < 0 || n > 10000) {
      return res.status(400).json({ ok: false, error_code: "INVALID_VALUES" });
    }
    parsedQty = Math.round(n * 100) / 100;
  }

  const tanksLeave =
    body.tanks_to_leave === undefined || body.tanks_to_leave === null || body.tanks_to_leave === ""
      ? 0
      : Number(body.tanks_to_leave);
  const tanksBring =
    body.tanks_to_bring === undefined || body.tanks_to_bring === null || body.tanks_to_bring === ""
      ? 0
      : Number(body.tanks_to_bring);

  if (
    !Number.isInteger(tanksLeave) ||
    tanksLeave < 0 ||
    tanksLeave > 500 ||
    !Number.isInteger(tanksBring) ||
    tanksBring < 0 ||
    tanksBring > 500
  ) {
    return res.status(400).json({ ok: false, error_code: "INVALID_VALUES" });
  }

  const note =
    typeof body.note === "string" ? body.note.trim().slice(0, 300) || null : null;

  try {
    const { data, error } = await qrRpcClient.rpc("qr_create_order", {
      p_token: token,
      p_order_date: rawDate || null,
      p_qty_requested: parsedQty,
      p_tanks_to_leave: tanksLeave,
      p_tanks_to_bring: tanksBring,
      p_note: note,
    });

    if (error) {
      console.error("[QR API] qr_create_order error:", error.message);
      return res.status(500).json({ ok: false, error_code: "SERVER_ERROR" });
    }

    if (!data || data.ok !== true) {
      const code = data?.error_code || "SERVER_ERROR";
      const status =
        code === "INVALID_OR_INACTIVE"
          ? 404
          : code === "DUPLICATE_ORDER_FOR_DATE"
            ? 409
            : code === "RATE_LIMITED"
              ? 429
              : 400;
      return res.status(status).json({ ok: false, error_code: code });
    }

    return res.status(201).json(data);
  } catch (err: any) {
    console.error("[QR API] Unexpected POST error:", err?.message || err);
    return res.status(500).json({ ok: false, error_code: "SERVER_ERROR" });
  }
});

export default router;
