// Resolve usernames privately, then delegate password verification to Supabase Auth.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set(
  (Deno.env.get("ALLOWED_ORIGINS") || "https://yuitleung2.github.io")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);

function responseHeaders(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
    "Vary": "Origin"
  };
}

function jsonResponse(origin: string, status: number, body: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders(origin) });
}

function invalidCredentials(origin: string) {
  return jsonResponse(origin, 401, {
    error: "Sign-in failed. Check your username or email and password, and confirm your email if required."
  });
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin") || "";
  if (!allowedOrigins.has(origin)) {
    return new Response("Origin not allowed.", { status: 403 });
  }
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: responseHeaders(origin) });
  }
  if (request.method !== "POST") {
    return jsonResponse(origin, 405, { error: "Use POST to sign in." });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse(origin, 400, { error: "Invalid sign-in request." });
  }
  if (!payload || typeof payload !== "object") {
    return jsonResponse(origin, 400, { error: "Invalid sign-in request." });
  }

  const body = payload as { identifier?: unknown; password?: unknown };
  const identifier = typeof body.identifier === "string" ? body.identifier.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!identifier || !password || password.length > 1024) return invalidCredentials(origin);

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!projectUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(origin, 503, { error: "Username sign-in is not configured on the server." });
  }

  let email = identifier;
  if (!identifier.includes("@")) {
    const username = identifier.toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(username)) return invalidCredentials(origin);

    const adminClient = createClient(projectUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
    const { data: profile, error: profileError } = await adminClient
      .from("profiles")
      .select("id")
      .eq("username", username)
      .maybeSingle();
    if (profileError) {
      return jsonResponse(origin, 503, { error: "Username sign-in is unavailable; apply the latest database schema." });
    }

    // Unknown usernames still reach Auth so they do not get an immediate distinct failure.
    const lookupId = profile?.id || crypto.randomUUID();
    const { data: userResult, error: userError } = await adminClient.auth.admin.getUserById(lookupId);
    if (profile && (userError || !userResult?.user?.email)) return invalidCredentials(origin);
    email = userResult?.user?.email || `unknown-${crypto.randomUUID()}@invalid.example`;
  }

  const authClient = createClient(projectUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data, error } = await authClient.auth.signInWithPassword({ email, password });
  if (error || !data.session) return invalidCredentials(origin);

  return new Response(JSON.stringify(data.session), {
    status: 200,
    headers: responseHeaders(origin)
  });
});
