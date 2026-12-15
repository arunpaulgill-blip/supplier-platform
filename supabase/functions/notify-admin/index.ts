// Emails Arun when a supplier registers, uploads a document, or the AI proposes a new taxonomy item.
// Safe to call by anyone: it only sends what is waiting in admin_notifications, once.
import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const ADMIN_PAGE = "https://arunpaulgill-blip.github.io/supplier-platform/admin.html";
const LABEL: Record<string, string> = {
  registration: "New registration",
  document: "Document uploaded",
  taxonomy: "New product type proposed",
  "profile change": "Live supplier edited profile (back to review)",
  "buyer approval": "Buyer with free email waiting for approval",
};

Deno.serve(async () => {
  const host = Deno.env.get("SMTP_HOST") ?? "";
  const user = Deno.env.get("SMTP_USER") ?? "";
  const pass = Deno.env.get("SMTP_PASS") ?? "";
  const to = Deno.env.get("ADMIN_EMAIL") ?? "arunpaul@maddalmasane.com";
  if (!host || !user || !pass) return json({ ok: false, reason: "email not set up yet; items stay queued" });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // claim waiting items (each row can be claimed by one call only)
  const { data: rows, error } = await db.from("admin_notifications")
    .update({ sent_at: new Date().toISOString(), error: null })
    .is("sent_at", null).select("id,kind,supplier_id,detail,created_at");
  if (error) return json({ ok: false, reason: error.message }, 500);
  if (!rows?.length) return json({ ok: true, sent: 0 });

  const ids = [...new Set(rows.map((r) => r.supplier_id).filter(Boolean))];
  const names: Record<string, string> = {};
  if (ids.length) {
    const { data } = await db.from("suppliers").select("id,name,city,country").in("id", ids);
    for (const s of data ?? []) names[s.id] = [s.name, s.city, s.country].filter(Boolean).join(", ");
  }
  const lines = rows.map((r) =>
    `• ${LABEL[r.kind] ?? r.kind}: ${(r.supplier_id ? names[r.supplier_id] ?? "Unknown supplier" : "Buyer")}${r.detail ? ` (${r.detail})` : ""}`);
  const n = rows.length;
  const text = `${n} item${n === 1 ? "" : "s"} waiting for your review:\n\n${lines.join("\n")}\n\nOpen the admin page: ${ADMIN_PAGE}\n`;

  const client = new SMTPClient({ connection: { hostname: host, port: 465, tls: true, auth: { username: user, password: pass } } });
  try {
    await client.send({ from: user, to, subject: `Supplier Network: ${n} new item${n === 1 ? "" : "s"} to review`, content: text });
    await client.close();
    return json({ ok: true, sent: n });
  } catch (e) {
    try { await client.close(); } catch { /* ignore */ }
    const msg = String((e as Error)?.message ?? e).slice(0, 300);
    await db.from("admin_notifications").update({ sent_at: null, error: msg }).in("id", rows.map((r) => r.id));
    return json({ ok: false, reason: msg }, 502);
  }
});

function json(b: unknown, status = 200) {
  return new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
}
