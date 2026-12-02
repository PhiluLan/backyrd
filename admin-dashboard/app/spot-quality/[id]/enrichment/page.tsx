import { redirect } from "next/navigation";
export default async function RetiredTool({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; redirect(`/spots/${encodeURIComponent(id)}/enrichment`); }
