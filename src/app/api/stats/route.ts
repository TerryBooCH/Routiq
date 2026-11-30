import { route } from "@/lib/api";
import { computeStats } from "@/server/stats";
export const GET = route(async ({ user, req }) => computeStats(user.id, req.nextUrl.searchParams.get("includeDemo") === "1"));
