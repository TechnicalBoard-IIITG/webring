"use client";

import Image from "next/image";
import { useState } from "react";

const defaultAvatar = "/default-avatar.webp";

interface MemberAvatarProps {
  github?: string | null;
  avatarUrl?: string;
  alt: string;
  size: number;
  className: string;
}

export default function MemberAvatar({ github, avatarUrl, alt, size, className }: MemberAvatarProps) {
  const [failedSource, setFailedSource] = useState<string>();
  const source = avatarUrl || (github?.trim()
    ? `https://github.com/${encodeURIComponent(github.trim())}.png?size=${size * 2}`
    : defaultAvatar);
  const src = source === failedSource ? defaultAvatar : source;

  return (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      className={className}
      unoptimized
      onError={src === defaultAvatar ? undefined : () => setFailedSource(source)}
    />
  );
}
