import { redirect } from "next/navigation";

/** Old URL from the first version. */
export default async function OldPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/trips/${id}`);
}
