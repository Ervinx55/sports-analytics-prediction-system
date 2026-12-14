import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, x-client-info, content-type",
  "access-control-allow-methods": "GET, OPTIONS",
  "content-type": "application/json",
  "cache-control": "no-store",
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

// The gateway verifies the JWT signature and expiry. Require the service-role
// claim as a second gate so a public anon JWT cannot access this endpoint.
function isServiceRoleRequest(request: Request): boolean {
  const match = request.headers.get("authorization")?.match(
    /^Bearer[ \t]+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i,
  );
  if (!match) return false;
  try {
    const encoded = match[1].split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")));
    return payload !== null && typeof payload === "object" &&
      !Array.isArray(payload) && payload.role === "service_role";
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return response({ ok: false, error: "GET only" }, 405);
  if (!isServiceRoleRequest(req)) return response({ ok: false, error: "Service authentication required" }, 401);

  try {
    const url = new URL(req.url);
    const hoursRaw = Number(url.searchParams.get("hours") ?? "48");
    const hours = Number.isFinite(hoursRaw) ? Math.max(1, Math.min(168, hoursRaw)) : 48;
    const league = url.searchParams.get("league")?.trim().toUpperCase() || null;
    const market = url.searchParams.get("market")?.trim().toLowerCase() || null;
    const book = url.searchParams.get("book")?.trim().toLowerCase() || null;
    const since = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

    const serviceKey = Deno.env.get("EDGE_LAB_SERVICE_ROLE_KEY")?.trim() ||
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!serviceKey || !supabaseUrl) {
      return response({ ok: false, error: "Backend service configuration is incomplete" }, 503);
    }

    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let query = supabase.from("market_vig_latest").select("*")
      .gte("captured_at", since).order("captured_at", { ascending: false }).limit(1500);
    if (league) query = query.eq("league", league);
    if (market) query = query.eq("market", market);
    if (book) query = query.eq("book", book);

    const { data, error } = await query;
    if (error) throw error;

    const markets = data ?? [];
    const groups = new Map<string, any>();
    for (const row of markets) {
      if (row.price_quality_status !== "VALID" || row.theoretical_hold_pct === null) continue;
      const key = [row.league, row.book, row.market].join("|");
      const current = groups.get(key) ?? {
        league: row.league, book: row.book, market: row.market,
        validMarketCount: 0, totalOverround: 0, totalHold: 0,
        maxHold: null, latestQuoteAt: row.captured_at,
      };
      current.validMarketCount += 1;
      current.totalOverround += Number(row.overround_pct);
      current.totalHold += Number(row.theoretical_hold_pct);
      current.maxHold = current.maxHold === null
        ? Number(row.theoretical_hold_pct)
        : Math.max(current.maxHold, Number(row.theoretical_hold_pct));
      if (Date.parse(row.captured_at) > Date.parse(current.latestQuoteAt)) {
        current.latestQuoteAt = row.captured_at;
      }
      groups.set(key, current);
    }

    const bookSummary = [...groups.values()].map((item) => ({
      league: item.league, book: item.book, market: item.market,
      validMarketCount: item.validMarketCount,
      avgOverroundPct: Number((item.totalOverround / item.validMarketCount).toFixed(3)),
      avgTheoreticalHoldPct: Number((item.totalHold / item.validMarketCount).toFixed(3)),
      maxTheoreticalHoldPct: Number(Number(item.maxHold).toFixed(3)),
      latestQuoteAt: item.latestQuoteAt,
    })).sort((a, b) => b.avgTheoreticalHoldPct - a.avgTheoreticalHoldPct);

    return response({
      ok: true, windowHours: hours, since, generatedAt: new Date().toISOString(),
      marketCount: markets.length,
      validMarketCount: markets.filter((x) => x.price_quality_status === "VALID").length,
      incompleteMarketCount: markets.filter((x) => x.price_quality_status === "INCOMPLETE").length,
      anomalyMarketCount: markets.filter((x) => x.price_quality_status === "UNDERROUND_OR_BAD_DATA").length,
      bookSummary, markets,
      note: "Theoretical hold is an odds-implied margin estimate, not actual sportsbook profit or revenue.",
    });
  } catch (error) {
    return response({ ok: false, error: error instanceof Error ? error.message : String(error) }, 500);
  }
});