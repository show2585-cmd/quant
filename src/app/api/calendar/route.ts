import { connection } from "next/server";
import { getCalendar } from "@/lib/server/calendar";

export async function GET() {
  await connection();
  try {
    return Response.json(await getCalendar());
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
