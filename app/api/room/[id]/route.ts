import { createClient } from "@supabase/supabase-js";
import { parseVideo } from "@/lib/video";

type Context = { params: Promise<{ id: string }> };
const validId = (id: string) => /^[a-z0-9-]{12,64}$/.test(id);

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  if (!validId(id)) return Response.json({ error: "Invalid room" }, { status: 400 });
  const client = db();
  if (!client) return Response.json({ error: "Supabase is not configured" }, { status: 503 });
  const { data, error } = await client.from("watch_rooms").select("video,position_seconds,is_playing,updated_at").eq("id", id).maybeSingle();
  if (error) return Response.json({ error: "Room unavailable" }, { status: 500 });
  return Response.json(data, { headers: { "cache-control": "no-store" } });
}

export async function PUT(request: Request, { params }: Context) {
  const { id } = await params;
  if (!validId(id)) return Response.json({ error: "Invalid room" }, { status: 400 });
  const client = db();
  if (!client) return Response.json({ error: "Supabase is not configured" }, { status: 503 });
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (!body || typeof body !== "object") return Response.json({ error: "Invalid state" }, { status: 400 });
  const value = body as { video?: unknown; position?: unknown; playing?: unknown; updatedAt?: unknown };
  const video = value.video === null ? null : value.video && typeof value.video === "object" && "url" in value.video && typeof value.video.url === "string" ? parseVideo(value.video.url) : null;
  if ((value.video !== null && !video) || typeof value.position !== "number" || !Number.isFinite(value.position) || value.position < 0 || value.position > 86400 || typeof value.playing !== "boolean") return Response.json({ error: "Invalid state" }, { status: 400 });
  const { error } = await client.from("watch_rooms").upsert({ id, video, position_seconds: value.position, is_playing: value.playing, updated_at: new Date().toISOString() });
  if (error) return Response.json({ error: "Room unavailable" }, { status: 500 });
  return Response.json({ ok: true });
}
