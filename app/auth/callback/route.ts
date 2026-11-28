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

function isValidEmployeeInvitation(url: URL) {
  if (url.pathname !== '/employee-invite/accept') {
    return false
  }

  const token = url.searchParams.get('token') || ''

  return /^[a-f0-9]{64}$/.test(token)
}

function getRelatedStore(membership: any) {
  const related = membership.dokkan_stores

  return Array.isArray(related)
    ? related[0] ?? null
    : related ?? null
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  const next = url.searchParams.get('next')
  const safeNext = getSafeNextUrl(next, url.origin)

  const supabase = await createClient()

  // Employee invitation flow.
  // Preserve the invitation-specific handling.
  if (safeNext && isValidEmployeeInvitation(safeNext)) {
    if (code) {
      const { error } =
        await supabase.auth.exchangeCodeForSession(code)

      if (error) {
        console.error(
          'Employee invitation code exchange failed:',
          error
        )

        const errorUrl = new URL(safeNext)
        errorUrl.searchParams.set('auth_error', 'callback')

        return NextResponse.redirect(errorUrl)
      }
    }

    return NextResponse.redirect(safeNext)
  }

  // Exchange the recovery code BEFORE redirecting to the
  // password reset page.
  if (code) {
    const { error } =
      await supabase.auth.exchangeCodeForSession(code)

    if (error) {
      console.error('Auth callback code exchange failed:', error)

      if (safeNext?.pathname === '/reset-password') {
        return NextResponse.redirect(
          new URL('/forgot-password?error=callback', url.origin)
        )
      }

      return NextResponse.redirect(
        new URL('/login?error=callback', url.origin)
      )
    }
  }

  // Password recovery must reach this point only AFTER
  // the authorization code has been exchanged successfully.
  if (safeNext?.pathname === '/reset-password') {
    return NextResponse.redirect(safeNext)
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

  // Platform owner access.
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

  // Find the user's active store membership and its store status.
  const {
    data: membership,
    error: membershipError,
  } = await supabase
    .from('dokkan_members')
    .select(`
      id,
      store_id,
      role,
      status,
      dokkan_stores (
        id,
        status,
        subscription_status
      )
    `)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .order('created_at', { ascending: true })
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

  // No store membership: continue normal onboarding.
  if (!membership) {
    return NextResponse.redirect(
      new URL('/onboarding/store', url.origin)
    )
  }

  const store = getRelatedStore(membership)

  // A newly registered store must complete payment submission
  // before the merchant can enter the operational dashboard.
  if (
    membership.role === 'owner' &&
    store?.status === 'inactive' &&
    store?.subscription_status === 'pending_payment'
  ) {
    return NextResponse.redirect(
      new URL('/subscription', url.origin)
    )
  }

  // Preserve the existing destination for other memberships.
  return NextResponse.redirect(
    new URL('/dashboard', url.origin)
  )
}