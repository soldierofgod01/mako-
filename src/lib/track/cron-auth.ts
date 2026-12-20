// Cron routes (/api/track/tick, /market, /options) are open in the proxy because
// Supabase pg_cron calls them. Check the x-track-token against the database
// (public.track_token_ok, server key only) BEFORE doing any work, so a stranger
// can't make them fetch Hyperliquid / Deribit. Fails closed.
import { supabaseRpc } from "./supabase";

export async function cronToken(req: Request): Promise<string | null> {
  const token = req.headers.get("x-track-token");
  if (!token || token.length < 32) return null;
  try {
    return (await supabaseRpc<boolean>("track_token_ok", { p_token: token })) === true ? token : null;
  } catch {
    return null;
  }
}
