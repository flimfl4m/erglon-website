import manifest from '../assets/img/manifest.json';

const urls = import.meta.glob<string>('../assets/img/*.{avif,webp}', { eager: true, query: '?url', import: 'default' });

export type ImageName = keyof typeof manifest;

interface Entry {
  w: number;
  h: number;
  widths: number[];
}

function url(name: string, w: number, ext: 'avif' | 'webp'): string {
  const u = urls[`../assets/img/${name}-${w}.${ext}`];
  if (!u) throw new Error(`image ${name}-${w}.${ext} missing: run npm run assets`);
  return u;
}

export function imageSize(name: ImageName): { w: number; h: number } {
  const m = (manifest as Record<string, Entry>)[name];
  const largest = m.widths[m.widths.length - 1];
  return { w: largest, h: Math.round((m.h * largest) / m.w) };
}

export function imageUrl(name: ImageName, ext: 'avif' | 'webp' = 'webp'): string {
  const m = (manifest as Record<string, Entry>)[name];
  return url(name, m.widths[m.widths.length - 1], ext);
}

export function Picture({
  name,
  alt,
  sizes = '100vw',
  className,
  imgClassName,
  priority = false,
}: {
  name: ImageName;
  alt: string;
  sizes?: string;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
}) {
  const m = (manifest as Record<string, Entry>)[name];
  const { w, h } = imageSize(name);
  const set = (ext: 'avif' | 'webp') => m.widths.map((x) => `${url(name, x, ext)} ${x}w`).join(', ');
  return (
    <picture className={className}>
      <source type="image/avif" srcSet={set('avif')} sizes={sizes} />
      <img
        className={imgClassName}
        src={url(name, m.widths[m.widths.length - 1], 'webp')}
        srcSet={set('webp')}
        sizes={sizes}
        width={w}
        height={h}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding={priority ? 'sync' : 'async'}
        fetchPriority={priority ? 'high' : undefined}
      />
    </picture>
  );
}
