import { OwnerClaimForm } from "@/components/owner/owner-claim-form";
export default async function OwnerClaimPage({
  params,
}: {
  params: Promise<{ spotId: string }>;
}) {
  const { spotId } = await params;
  return <OwnerClaimForm spotId={spotId} />;
}
