import { useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import type { ParsedImageAttachment } from './composerImages';

export const USER_IMAGE_TILE_HEIGHTS = { one: 176, two: 132, many: 104 } as const;
export const USER_IMAGE_TILE_MIN_RATIO = 0.7;
export const USER_IMAGE_TILE_MAX_RATIO = 2.4;
export const USER_IMAGE_TILE_DEFAULT_RATIO = 4 / 3;
const MAX_UPSCALE = 1.5;

export interface UserImageNaturalSize {
  width: number;
  height: number;
}

export interface UserImageTileGeometry {
  width: number;
  height: number;
  fit: 'cover' | 'natural';
  anchor: 'top' | 'center';
}

export function userImageTileHeight(count: number): number {
  if (count <= 1) return USER_IMAGE_TILE_HEIGHTS.one;
  if (count === 2) return USER_IMAGE_TILE_HEIGHTS.two;
  return USER_IMAGE_TILE_HEIGHTS.many;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function resolveUserImageTileGeometry(
  size: UserImageNaturalSize | null | undefined,
  tileHeight: number,
): UserImageTileGeometry {
  const height =
    Number.isFinite(tileHeight) && tileHeight > 0 ? tileHeight : USER_IMAGE_TILE_HEIGHTS.many;
  if (
    !size ||
    !Number.isFinite(size.width) ||
    !Number.isFinite(size.height) ||
    size.width <= 0 ||
    size.height <= 0
  ) {
    return {
      width: Math.round(height * USER_IMAGE_TILE_DEFAULT_RATIO),
      height,
      fit: 'cover',
      anchor: 'center',
    };
  }
  const aspect = size.width / size.height;
  const ratio = clamp(aspect, USER_IMAGE_TILE_MIN_RATIO, USER_IMAGE_TILE_MAX_RATIO);
  const coverWidth = ratio * height;
  const upscale = Math.max(coverWidth / size.width, height / size.height);
  const small = Math.max(size.width, size.height) <= Math.max(coverWidth, height) * MAX_UPSCALE;
  if (small && upscale > MAX_UPSCALE) {
    return {
      width: Math.round(clamp(aspect, 1, USER_IMAGE_TILE_MAX_RATIO) * height),
      height,
      fit: 'natural',
      anchor: 'center',
    };
  }
  return {
    width: Math.round(coverWidth),
    height,
    fit: 'cover',
    anchor: aspect < USER_IMAGE_TILE_MIN_RATIO ? 'top' : 'center',
  };
}

export function UserMessageImageStrip({
  images,
  onOpenGallery,
}: {
  images: ParsedImageAttachment[];
  onOpenGallery: (index: number) => void;
}) {
  const [sizes, setSizes] = useState<Record<string, UserImageNaturalSize>>({});
  if (images.length === 0) return null;
  const tileHeight = userImageTileHeight(images.length);

  return (
    <div className="flex flex-wrap gap-1.5" data-testid="message-image-strip">
      {images.map((img, iIdx) => {
        const key = `${img.name}-${iIdx}`;
        if (!img.dataUrl) {
          return (
            <span
              key={key}
              className="inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              title={img.path || img.name}
            >
              <ImageIcon className="h-3 w-3 shrink-0" />
              <span className="truncate">{img.name}</span>
            </span>
          );
        }
        const geom = resolveUserImageTileGeometry(sizes[key], tileHeight);
        return (
          <button
            key={key}
            type="button"
            onClick={() => onOpenGallery(iIdx)}
            className="group relative flex max-w-full cursor-pointer items-center justify-center overflow-hidden rounded-xl border transition-opacity hover:opacity-95"
            style={{
              width: `${geom.width}px`,
              height: `${geom.height}px`,
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
            }}
            title={img.name}
          >
            <img
              src={img.dataUrl}
              alt={img.name}
              onLoad={(e) => {
                const nw = e.currentTarget.naturalWidth;
                const nh = e.currentTarget.naturalHeight;
                if (nw > 0 && nh > 0) {
                  setSizes((prev) =>
                    prev[key]?.width === nw && prev[key]?.height === nh
                      ? prev
                      : { ...prev, [key]: { width: nw, height: nh } },
                  );
                }
              }}
              className={
                geom.fit === 'natural'
                  ? 'max-h-full max-w-full object-contain'
                  : `h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.03] ${
                      geom.anchor === 'top' ? 'object-top' : 'object-center'
                    }`
              }
            />
          </button>
        );
      })}
    </div>
  );
}
