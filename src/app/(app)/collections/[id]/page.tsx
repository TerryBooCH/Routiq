import { CollectionPage } from "@/components/place/collection-page";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <CollectionPage id={(await params).id} />; }
