'use client';

import Image from 'next/image';
import { useState, type ReactNode } from 'react';

interface Props {
  src: string;
  alt: string;
  className?: string;
  fallback?: ReactNode;
  fill?: boolean;
  width?: number;
  height?: number;
  sizes?: string;
  priority?: boolean;
}

export default function SafeImage({ src, alt, className, fallback, fill, width, height, sizes, priority }: Props) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return <>{fallback ?? <div className={`h-full w-full bg-mist ${className ?? ''}`} aria-hidden="true" />}</>;
  }

  if (fill) {
    return (
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        priority={priority}
        className={className}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      width={width ?? 400}
      height={height ?? 300}
      sizes={sizes}
      priority={priority}
      className={className}
      onError={() => setFailed(true)}
    />
  );
}