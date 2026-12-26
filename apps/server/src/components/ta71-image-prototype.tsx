'use client';

import { useEffect, useRef, useState } from 'react';
import { MarkdownMessage } from './markdown-message';
import './ta71.css';

type Photo = { name: string; src: string; bytes?: number };
type Message = { author: string; text: string; photos: Photo[] };

// Original sample artwork keeps the demo self-contained.
const samples = [
  ['Dawn', '#f4b27c', '#bd5544', '#4b283b'],
  ['Glacier', '#bce2e2', '#438398', '#13384b'],
  ['Pines', '#e5d99e', '#609374', '#133e39'],
  ['Dusk', '#e3b0ce', '#876199', '#342650'],
  ['Embers', '#ffdc87', '#e46c38', '#652c2a'],
].map(([name, sky, hills, ink], i) => {
  const x = 155 + i * 118;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480">
    <rect width="800" height="480" fill="${sky}"/>
    <circle cx="${x}" cy="155" r="92" fill="#fff6d4"/>
    <path fill="${hills}" d="M0 210L120 145L260 250L${530-i*58} 100L670 254L800 170V480H0Z"/>
    <path fill="${ink}" d="M0 245Q${x} 410 800 210V480H0Z"/>
    <path d="M${x} 305Q100 336 400 370T260 500" fill="none" stroke="${sky}" stroke-width="14"/>
    <text x="35" y="438" font-family="sans-serif" letter-spacing="8" font-size="24" fill="white">0${i+1} / ${name.toUpperCase()}</text>
  </svg>`;
  return {name, src: 'data:image/svg+xml,' + encodeURIComponent(svg)};
});

const initial: Message[] = [
  { author: 'Alex', text: 'I tried a warmer sky for the cover. How does this look?', photos: samples.slice(0,1) },
  { author: 'You', text: '', photos: samples.slice(1) },
];

async function compress(file: File): Promise<Photo> {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('Choose JPEG, PNG or WebP.');
  if (file.size > 10 * 1024 ** 2) throw Error('Choose a file under 10 MiB.');
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.82));
  if (!blob || blob.type !== 'image/webp' || blob.size > 2 * 1024 ** 2) throw Error('Could not compress to 2 MiB WebP. Try a smaller image.');
  return { name: file.name, src: URL.createObjectURL(blob), bytes: blob.size };
}

function Viewer({ photos, start, close }: { photos: Photo[]; start: number; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef(0);
  const [index, setIndex] = useState(start);
  const [zoom, setZoom] = useState(false);
  function move(step: number) {
    setZoom(false);
    setIndex(i => (i + step + photos.length) % photos.length);
  }
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog className="ty71-view" ref={dialog} onClose={close} aria-label="Image viewer"
    onKeyDown={e => {
      if (e.key === 'ArrowRight') move(1);
      if (e.key === 'ArrowLeft') move(-1);
    }}>
    <header><span>{photos[index].name}</span><button onClick={() => setZoom(!zoom)}>{zoom ? 'Fit' : 'Actual size'}</button>
      <button onClick={close}>Close</button></header>
    <div className="ty71-stage" onTouchStart={e => touch.current = e.touches[0].clientX}
      onTouchEnd={e => {
        const delta = touch.current - e.changedTouches[0].clientX;
        if (!zoom && Math.abs(delta) > 48) move(Math.sign(delta));
      }}>
      <img className={zoom ? 'zoom' : ''} src={photos[index].src} alt={photos[index].name}/>
    </div>
    {photos.length > 1 && <footer><button onClick={() => move(-1)}>← Previous</button>
      {index + 1} / {photos.length}<button onClick={() => move(1)}>Next →</button></footer>}
  </dialog>;
}

export default function ImagePrototype({ design }: { design: string }) {
  const [messages, setMessages] = useState(initial);
  const [draft, setDraft] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<{photos: Photo[]; start: number}>();
  const input = useRef<HTMLInputElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const current = urls.current;
    return () => current.forEach(url => URL.revokeObjectURL(url));
  }, []);
  useEffect(() => {
    if (messages.length > initial.length && feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [messages, design]);

  async function add(files: File[]) {
    if (busy || !files.length) return;
    if (photos.length + files.length > 6) return setError('Attach up to six images per comment.');
    setError('');
    setBusy(true);
    for (const file of files) {
      try {
        const photo = await compress(file);
        if (!input.current) { URL.revokeObjectURL(photo.src); break; }
        urls.current.add(photo.src);
        setPhotos(prev => [...prev, photo]);
      } catch (err) {
        setError(file.name + ' — ' + (err instanceof Error ? err.message : 'Unreadable file'));
      }
    }
    setBusy(false);
  }

  return <section className="task-view ty71">
    <header className="ty71-bar"><strong>TA-71 · Image comments</strong>
      <nav aria-label="Prototype layout">{['Mosaic','Filmstrip','Stack'].map((label,i) => {
        const key = 'ABC'[i];
        return <button key={key} aria-pressed={design === key} onClick={() => {
          const url = new URL(location.href);
          url.searchParams.set('ta-71-design', key);
          history.replaceState(null, '', url);
        }}>{key} · {label}</button>;
      })}</nav>
    </header>
    <div className="chat-scroll" ref={feed}>
      {messages.map(({author, text, photos: group}, i) => {
        const multi = group.length > 1;
        const visible = multi && design === 'C' ? 1 : design === 'A' ? 4 : 6;
        return <article key={i} className={author === 'You' ? 'mine' : ''}>
          <header className="chat-msg-head">{author} · {group.length ? group.length + (multi ? ' images' : ' image') : 'Comment'}</header>
          {text && <div className="chat-msg-body"><MarkdownMessage text={text}/></div>}
          {group.length > 0 && <div className={'ty71-set ' + (multi ? design : 'single')}>
            {group.slice(0,visible).map((photo,j) =>
              <button key={j} onClick={() => setViewer({photos: group, start: j})}>
                <img alt={photo.name} src={photo.src}/>
                {j === visible - 1 && group.length > visible && <b>+{group.length - visible}</b>}
              </button>)}
          </div>}
        </article>;
      })}
    </div>
    <form onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void add(Array.from(e.dataTransfer.files)); }}
      onSubmit={e => {
        e.preventDefault();
        if (busy || (!draft.trim() && !photos.length)) return;
        setMessages([...messages,{author:'You',text:draft.trim(),photos}]);
        setDraft(''); setPhotos([]); setError('');
      }}>
      <small>Local preview · Paste or drop images · Refresh clears changes · 6 images, 10 MiB each · JPEG, PNG, WebP</small>
      <input hidden ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={e => {
        void add(Array.from(e.target.files ?? [])); e.target.value = '';
      }}/>
      {photos.length > 0 && <div className="ty71-tray">{photos.map(p =>
        <button type="button" key={p.src} aria-label={'Remove ' + p.name} onClick={() => {
          URL.revokeObjectURL(p.src); urls.current.delete(p.src);
          setPhotos(photos.filter(item => item !== p)); setError('');
        }}><img src={p.src} alt=""/>{Math.ceil(p.bytes! / 1024)} KiB ×</button>)}</div>}
      {error && <small role="alert">{error}</small>}
      <div className="ty71-row">
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Packing…' : '+ Images'}</button>
        <textarea rows={1} value={draft} onChange={e => setDraft(e.target.value)} placeholder="Comment…"
          aria-label="Comment" onPaste={e => {
            if (e.clipboardData.files.length) { e.preventDefault(); void add(Array.from(e.clipboardData.files)); }
          }}/>
        <button className="btn btn-primary" disabled={busy || (!draft.trim() && !photos.length)}>Preview</button>
      </div>
    </form>
    {viewer && <Viewer {...viewer} close={() => setViewer(undefined)}/>}
  </section>;
}
