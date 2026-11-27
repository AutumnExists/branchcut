import React, { useEffect, useState } from "react";

export interface AssetVisualProps {
  src: string | null;
  alt: string;
  assetId?: string | null;
  kind: "bg" | "character" | "cg";
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Resilient visual element that renders an image when available and degrades
 * cleanly to a stylized greybox prototype card when assets are not yet drawn.
 */
export const AssetVisual: React.FC<AssetVisualProps> = ({
  src,
  alt,
  assetId,
  kind,
  className = "",
  style
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div className={`bc-placeholder bc-placeholder-${kind} ${className}`} style={style}>
        <span className="bc-placeholder-badge">{kind.toUpperCase()}</span>
        <span className="bc-placeholder-id">{assetId || alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      style={style}
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
};
