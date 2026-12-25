
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

function getSafeNextUrl(next: string | null, origin: string) {
  if (!next || !next.startsWith('/') || next.startsWith('//')) {
    return null
  }

  try {
    const destination = new URL(next, origin)

    if (destination.origin !== origin) {
      return null
    }

    return destination
  } catch {
    return null
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')

  const safeNext = getSafeNextUrl(
    url.searchParams.get('next'),
    url.origin
  )

  const supabase = await createClient()

  // Exchange the authorization code before redirecting
  // to the password reset page or onboarding flow.
  if (code) {
    const { error } =
      await supabase.auth.exchangeCodeForSession(code)

    if (error) {
      console.error('Auth callback exchange failed:', error)

      if (safeNext?.pathname === '/reset-password') {
        return NextResponse.redirect(
          new URL('/forgot-password?error=callback', url.origin)
        )
      }

      return NextResponse.redirect(
        new URL('/login?error=callback', url.origin)
      )
    }

    // Recovery links must reach the reset page only after
    // the code has been exchanged successfully.
    if (safeNext?.pathname === '/reset-password') {
      return NextResponse.redirect(safeNext)
    }
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.redirect(
      new URL('/login?error=authentication', url.origin)
    )
  }

  // Handle password recovery when a valid session already exists.
  if (safeNext?.pathname === '/reset-password') {
    return NextResponse.redirect(safeNext)
  }

  const { data: owner, error: ownerError } = await supabase.rpc(
    'dokkan_is_platform_owner'
  )

  if (ownerError) {
    console.error('Platform owner check failed:', ownerError)
  }

  if (owner === true) {
    return NextResponse.redirect(
      new URL('/platform', url.origin)
    )
  }

  const {
    data: membership,
    error: membershipError,
  } = await supabase
    .from('dokkan_members')
    .select('id')
    .eq('user_id', user.id)
    .eq('status', 'active')
    .limit(1)
    .maybeSingle()

  if (membershipError) {
    console.error(
      'Dokkan membership lookup failed:',
      membershipError
    )

    return NextResponse.redirect(
      new URL('/login?error=membership', url.origin)
    )
  }

  // Preserve the selected paid plan after email confirmation.
  if (!membership) {
    if (safeNext?.pathname === '/onboarding/store') {
      return NextResponse.redirect(safeNext)
    }

    return NextResponse.redirect(
      new URL('/onboarding/store', url.origin)
    )
  }

  // After creating a pending store, continue to its subscription page
  // instead of sending the user to the dashboard.
  if (safeNext?.pathname === '/subscription') {
    return NextResponse.redirect(safeNext)
  }

  return NextResponse.redirect(
    new URL('/dashboard', url.origin)
  )
}
