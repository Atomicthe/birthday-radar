import { createHash, timingSafeEqual } from "node:crypto";

/** 比對密碼／金鑰：固定時間，避免用回應時間猜出內容 */
export function safeEqual(a: string, b: string) {
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(a), h(b));
}

export const bearerOk = (req: Request, secret: string | undefined) => Boolean(secret) && safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`);
