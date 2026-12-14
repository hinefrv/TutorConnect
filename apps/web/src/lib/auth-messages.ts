// The API answers in English; these are the sentences people see.
const messages: Array<[RegExp, string]> = [
  [/invalid email or password/i, "Email hoặc mật khẩu không đúng."],
  [/account is suspended/i, "Tài khoản đang bị khoá. Bạn liên hệ quản trị viên để được hỗ trợ."],
  [/email verification required/i, "Email của tài khoản này chưa được xác thực."],
  [/email already exists/i, "Email này đã có tài khoản."],
  [/phone already exists/i, "Số điện thoại này đã được dùng."],
  [/invalid or expired (verification|reset) token/i, "Mã không đúng hoặc đã hết hạn. Bạn kiểm tra lại hoặc lấy mã mới."],
  [/too many requests/i, "Bạn thử quá nhiều lần. Đợi một phút rồi thử lại."],
  [/failed to fetch|networkerror|load failed/i, "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại."],
];

export function authMessage(error: unknown, fallback: string) {
  const raw = error instanceof Error ? error.message : "";
  return messages.find(([pattern]) => pattern.test(raw))?.[1] ?? fallback;
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The same rules the API enforces (register.dto.ts, reset-password.dto.ts). */
export const PASSWORD_RULES: Array<{ label: string; test: (value: string) => boolean }> = [
  { label: "Từ 8 đến 128 ký tự", test: (value) => value.length >= 8 && value.length <= 128 },
  { label: "Một chữ hoa (A–Z)", test: (value) => /[A-Z]/.test(value) },
  { label: "Một chữ số", test: (value) => /\d/.test(value) },
  { label: "Một ký tự đặc biệt", test: (value) => /[^A-Za-z0-9]/.test(value) },
];

export const isStrongPassword = (value: string) => PASSWORD_RULES.every((rule) => rule.test(value));
