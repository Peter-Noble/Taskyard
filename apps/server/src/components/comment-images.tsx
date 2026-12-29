'use client';

import { useEffect, useRef, useState } from 'react';
import type { CommentImage } from '@taskyard/protocol';
import './comment-images.css';

export function CommentImages({ images }: { images: CommentImage[] }) {
  const photos = images.map(({ id, width, height }, i) => ({
    name: `Image ${i + 1} · ${width} × ${height}`,
    src: '/api/images/' + encodeURIComponent(id),
    thumbnail: '/api/images/' + encodeURIComponent(id) + '?thumbnail',
  }));
  return <PhotoSet photos={photos} />;
}

export function PhotoSet({ photos }: { photos: { src: string; name: string; thumbnail?: string }[] }) {
  const [start, setStart] = useState<number | null>(null);
  return (
    <div className={`comment-set ${photos.length === 1 ? 'single' : 'mosaic'}`}>
      {photos.slice(0, 4).map(({ src, name, thumbnail }, i) => (
        <button key={src} type="button" onClick={() => setStart(i)}>
          <img loading="lazy" src={thumbnail ?? src} alt={name} />
          {i === 3 && photos.length > 4 && <b>+{photos.length - 4}</b>}
        </button>
      ))}
      {start !== null && <Viewer photos={photos} start={start} close={() => setStart(null)} />}
    </div>
  );
}

export function DraftImage({ file, remove, busy }: { file: File; remove: () => void; busy: boolean }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <button type="button" disabled={busy} onClick={remove} aria-label={'Remove ' + file.name}>
      <img src={src} alt="" /> ×
    </button>
  );
}

function Viewer({ photos, start, close }: { photos: { name: string; src: string }[]; start: number; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef(0);
  const [index, setIndex] = useState(start);
  const [zoom, setZoom] = useState(false);
  function move(step: number) {
    setZoom(false);
    setIndex(i => (i + step + photos.length) % photos.length);
  }
  useEffect(() => { dialog.current?.showModal(); }, []);
  const photo = photos[index]!;
  return (
    <dialog className="comment-view" ref={dialog} onClose={close} aria-label="Image viewer"
      onKeyDown={event => {
        if (event.key === 'ArrowRight') move(1);
        if (event.key === 'ArrowLeft') move(-1);
      }}
    >
      <header>
        <span aria-live="polite">{photo.name}</span>
        <button onClick={() => setZoom(!zoom)}>{zoom ? 'Fit' : 'Actual size'}</button>
        <button onClick={() => dialog.current?.close()}>Close</button>
      </header>
      <div className="comment-stage"
        onTouchStart={event => { touch.current = event.touches[0]!.clientX; }}
        onTouchEnd={event => {
          const delta = touch.current - event.changedTouches[0]!.clientX;
          if (!zoom && Math.abs(delta) > 48) move(Math.sign(delta));
        }}
      >
        <img className={zoom ? 'zoom' : ''} src={photo.src} alt={photo.name} />
      </div>
      {photos.length > 1 && (
        <footer>
          <button onClick={() => move(-1)}>← Previous</button>
          {index + 1} / {photos.length}
          <button onClick={() => move(1)}>Next →</button>
        </footer>
      )}
    </dialog>
  );
}
