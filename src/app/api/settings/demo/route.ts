import { body, route } from "@/lib/api";
import { z } from "zod";
import { loadDemo, removeDemo } from "@/server/demo";

export const POST = route(async ({ req, user }) => {
  const { action } = await body(req, z.object({ action: z.enum(["load", "remove"]) }));
  return action === "load" ? loadDemo(user.id) : removeDemo(user.id);
});
