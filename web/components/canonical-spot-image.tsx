"use client";

import { type ReactNode } from "react";
import {usePrivateImage} from "@/lib/use-private-image";
import { spotImageUrl } from "@/lib/spot-image-url";

type Props = {
  spotId: string;
  spotName: string;
  ownerAdminImageUrl?: string | null;
  className?: string;
  children?: ReactNode;
  attributionMode?: "full" | "thumbnail";
};

/** Public Web security boundary: curated Owner/Admin image, then local Backyrd artwork. */
export function CanonicalSpotImage({
  spotName,
  ownerAdminImageUrl,
  className = "",
  children,
}: Props) {
  const access=usePrivateImage(spotImageUrl(ownerAdminImageUrl));
  const image=access.failed?null:access.src;
  return (
    <div className={`b-spot-image ${children ? "b-spot-image-has-content" : ""} ${className}`}>
      {image ? (
        <img
          src={image}
          alt={spotName}
          loading="lazy"
          onError={access.onError}
        />
      ) : (
        <div
          className="b-spot-fallback"
          role="img"
          aria-label={`Backyrd Bild für ${spotName}`}
        >
          <strong>{spotName}</strong>
        </div>
      )}
      {children}
    </div>
  );
}
