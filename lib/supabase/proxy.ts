import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_STORAGE_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_STORAGE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_STORAGE_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(values) {
          values.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )

          response = NextResponse.next({ request })

          values.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const pathname = request.nextUrl.pathname

  const isManagerRoute =
    pathname === '/manager' ||
    pathname.startsWith('/manager/')

  const isPublic =
    pathname === '/' ||
    [
      '/login',
      '/register',
      '/sign-up',
      '/forgot-password',
      '/pricing',
      '/manager/login',
    ].includes(pathname) ||
    pathname.startsWith('/auth/') ||
    pathname.startsWith('/_next/')

  // مسارات المدير لها تحقق مستقل داخل صفحاتها
  // ولا تعتمد على وجود جلسة Supabase Auth للمالك.
  if (
    !user &&
    !isPublic &&
    !isManagerRoute &&
    pathname !== '/reset-password'
  ) {
    return NextResponse.redirect(
      new URL('/login', request.url)
    )
  }

  // تسجيل دخول المالك يظل كما هو.
  if (
    user &&
    ['/login', '/register', '/sign-up'].includes(pathname)
  ) {
    return NextResponse.redirect(
      new URL('/auth/callback', request.url)
    )
  }

  return response
}