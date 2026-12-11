import { handleApi } from "../lib/api.ts";
import assets from "desk:assets";

async function canOpen(request, env, ctx) {
  if (LOCAL_PREVIEW) {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(request.url).hostname);
  }
  // Access supplies this context on authenticated direct Worker invocations.
  // The application policy chooses the team members. Match the configured
  // audience as well so another Access application cannot act as this one.
  if (!env.ACCESS_AUD || !ctx.access) return false;
  const audiences = Array.isArray(ctx.access.aud) ? ctx.access.aud : [ctx.access.aud];
  if (!audiences.includes(env.ACCESS_AUD)) return false;
  try {
    const identity = await ctx.access.getIdentity();
    return typeof identity?.email === "string" && identity.email.length > 0;
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!(await canOpen(request, env, ctx))) {
      return Response.json({error:"Team sign-in is required."}, {
        status: 401, headers: {"Cache-Control":"private, no-store"}
      });
    }
    if (url.pathname.startsWith("/api/")) return handleApi(request, env);
    if (!["GET", "HEAD"].includes(request.method)) return new Response(null, {status:405});
    const file = assets[url.pathname === "/" ? "/index.html" : url.pathname];
    if (!file || typeof file.base64 !== "string") return new Response("Page not found.", {status:404});
    const bytes = Uint8Array.from(atob(file.base64), c => c.charCodeAt(0));
    return new Response(request.method === "HEAD" ? null : bytes, {headers: {
      "Content-Type":file.type, "X-Content-Type-Options":"nosniff", "Cache-Control":"private, no-store",
      "Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    }});
  },
};
