import { safeEqual } from "@/lib/safe-equal";
import { NextResponse, type NextRequest } from "next/server";

// 後台用最簡單的密碼保護（瀏覽器會跳出帳密視窗，帳號隨意、密碼 = ADMIN_PASSWORD）
export function proxy(req: NextRequest) {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return new NextResponse("後台尚未設定 ADMIN_PASSWORD", { status: 503 });
  const auth = req.headers.get("authorization") ?? "";
  const [, b64] = auth.split(" ");
  let given = "";
  try {
    given = b64 ? atob(b64).split(":").slice(1).join(":") : "";
  } catch {}
  if (!safeEqual(given, pw)) return new NextResponse("需要登入", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="admin", charset="UTF-8"' } });
  return NextResponse.next();
}

export const config = { matcher: ["/admin/:path*"] };
