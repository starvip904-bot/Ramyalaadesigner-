
import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const SUPABASE_FUNCTION_URL =
  'https://ubjpnpnxrrdhjnsyouyw.supabase.co/functions/v1/dokkan-bootstrap-platform-owner'

function jsonResponse(
  body: { ok: boolean; error?: string },
  status: number
) {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
    },
  })
}

export async function POST(request: Request) {
  // رفض أي طلب ليس من نفس الموقع.
  const origin = request.headers.get('origin')

  if (!origin) {
    return jsonResponse({ ok: false, error: 'forbidden' }, 403)
  }

  try {
    if (new URL(origin).origin !== new URL(request.url).origin) {
      return jsonResponse({ ok: false, error: 'forbidden' }, 403)
    }
  } catch {
    return jsonResponse({ ok: false, error: 'forbidden' }, 403)
  }

  let body: unknown

  try {
    body = await request.json()
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_request' }, 400)
  }

  if (
    !body ||
    typeof body !== 'object' ||
    !('secret' in body) ||
    typeof body.secret !== 'string'
  ) {
    return jsonResponse({ ok: false, error: 'invalid_request' }, 400)
  }

  const secret = body.secret

  // لا نعدّل الرمز أو نحذف المسافات؛ يجب أن يطابق السر المحفوظ تمامًا.
  if (secret.length < 64 || secret.length > 4096) {
    return jsonResponse({ ok: false, error: 'invalid_request' }, 400)
  }

  try {
    const response = await fetch(SUPABASE_FUNCTION_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-dokkan-bootstrap-secret': secret,
      },
      body: JSON.stringify({}),
      cache: 'no-store',
      redirect: 'error',
    })

    if (!response.ok) {
      return jsonResponse(
        { ok: false, error: 'bootstrap_failed' },
        401
      )
    }

    let result: unknown

    try {
      result = await response.json()
    } catch {
      return jsonResponse(
        { ok: false, error: 'bootstrap_failed' },
        502
      )
    }

    if (
      !result ||
      typeof result !== 'object' ||
      !('ok' in result) ||
      result.ok !== true
    ) {
      return jsonResponse(
        { ok: false, error: 'bootstrap_failed' },
        401
      )
    }

    return jsonResponse({ ok: true }, 200)
  } catch {
    // لا نسجل الرمز السري أو تفاصيل الطلب في السجلات.
    return jsonResponse(
      { ok: false, error: 'service_unavailable' },
      503
    )
  }
}
