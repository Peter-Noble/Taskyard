import { COMMENT_IMAGE_TYPES, MAX_COMMENT_IMAGES, MAX_IMAGE_BYTES } from '@taskyard/protocol';
import { TaskError, type PreparedImage } from '@taskyard/core';
import sharp from 'sharp';

async function prepare(file: File): Promise<PreparedImage> {
  if (!COMMENT_IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
    throw new TaskError('Choose JPEG, PNG or WebP images up to 10 MiB each.');
  }
  try {
    const source = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40_000_000 });
    const meta = await source.metadata();
    if ('image/' + meta.format !== file.type || (meta.pages ?? 1) > 1) throw Error();
    const { width, height } = meta;
    if (!width || !height) throw Error();
    if (Math.max(width, height) > 40 * Math.min(width, height)) {
      throw new TaskError('Image aspect ratio cannot exceed 40:1 in either direction.');
    }
    const { data: image, info } = await source.rotate()
      .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    if (image.length > 2 * 1024 ** 2) throw new TaskError('Compressed image exceeds 2 MiB. Try a smaller image.');
    const thumbnail = await sharp(image).resize(480, 480, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 75 }).toBuffer();
    return { image, thumbnail, width: info.width, height: info.height };
  } catch (err) {
    if (err instanceof TaskError) throw err;
    throw new TaskError('Choose a valid still JPEG, PNG or WebP image under 40 megapixels.');
  }
}

async function boundedForm(req: Request) {
  const limit = MAX_COMMENT_IMAGES * MAX_IMAGE_BYTES + 128 * 1024;
  if (!req.body || Number(req.headers.get('content-length')) > limit) throw new TaskError('Upload too large');
  let size = 0;
  const bounded = req.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > limit) throw new TaskError('Upload too large');
      controller.enqueue(chunk);
    },
  }));
  return new Response(bounded, { headers: req.headers }).formData().catch(() => {
    throw new TaskError('Invalid or oversized image upload');
  });
}

export async function readAnswerForm(req: Request) {
  const form = await boundedForm(req);
  let answers: unknown;
  try {
    answers = JSON.parse(String(form.get('answers')));
  } catch {
    throw new TaskError('Invalid answers');
  }
  if (!Array.isArray(answers) || !answers.length || answers.length > 9) throw new TaskError('Invalid answers');
  const uploads: PreparedImage[][] = answers.map(() => []);
  for (const [key, file] of form) {
    if (key === 'answers' && typeof file === 'string') continue;
    const group = /^image[0-8]$/.test(key) && uploads[Number(key.slice(-1))];
    if (!group || typeof file === 'string' || group.length >= MAX_COMMENT_IMAGES) {
      throw new TaskError('Attach up to six images per answer');
    }
    group.push(await prepare(file));
  }
  return { answers, uploads };
}

export async function readImageComment(req: Request) {
  const form = await boundedForm(req);
  const files = form.getAll('image');
  if (!files.length || files.length > MAX_COMMENT_IMAGES) throw new TaskError('Attach one to six images.');
  const images: PreparedImage[] = [];
  for (const file of files) {
    if (typeof file === 'string') throw new TaskError('Expected an image file');
    images.push(await prepare(file));
  }
  const text = form.get('text') ?? '';
  if (typeof text !== 'string') throw new TaskError('Invalid comment text');
  return { text, as_user: form.get('as_user') === 'true', images };
}
