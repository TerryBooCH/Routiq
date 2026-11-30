import { PlaceDetail } from "@/components/place/place-detail";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <PlaceDetail id={(await params).id} />; }
