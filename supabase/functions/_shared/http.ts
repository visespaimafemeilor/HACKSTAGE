// Răspunsuri comune pentru Edge Functions: CORS + formatul de eroare din contract
// 4xx {"error": {"code": "...", "message": "..."}}

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

export function apiError(code: string, message: string, status = 400): Response {
  return json({ error: { code, message } }, status)
}
