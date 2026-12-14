import type { PublicUser } from "./api";
import { getLearningMe } from "./learning-api";

/** Where an account lands after signing in. A member with no lessons stays in the marketplace. */
export async function homeRouteFor(user: PublicUser, token: string) {
  if (user.role === "ADMIN" || user.role === "SUPER_ADMIN") return "/admin/dashboard";
  if (user.role === "TUTOR") return "/tutor/dashboard";
  const learning = await getLearningMe(token).catch(() => null);
  return learning?.workspaceUnlocked ? "/dashboard" : "/";
}

/** Accepts only same-site paths from a ?next= parameter. */
export function safeNextPath(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : null;
}
