import sharp from 'sharp';
import { expect, it } from 'vitest';
import { readAnswerForm, readImageComment } from './comment-images';

async function upload(width: number, height: number) {
  const png = await sharp({ create: { width, height, channels: 3, background: 'white' } }).png().toBuffer();
  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'image.png');
  return readImageComment(new Request('http://localhost/', { method: 'POST', body: form }));
}

it.each([[40, 1], [1, 40]])('accepts a %i by %i image', async (width, height) => {
  expect((await upload(width, height)).images[0]).toMatchObject({ width, height });
});

it.each([[41, 1], [1, 41]])('rejects a %i by %i image', async (width, height) => {
  await expect(upload(width, height)).rejects.toThrow('40:1');
});

it('keeps image uploads with their answer and rejects unknown indexes', async () => {
  const png = await sharp({ create: { width: 8, height: 4, channels: 3, background: 'white' } }).png().toBuffer();
  const form = new FormData();
  form.set('answers', JSON.stringify([{ question_id: 'one' }, { question_id: 'two' }]));
  const image = new Blob([new Uint8Array(png)], { type: 'image/png' });
  form.append('image1', image, 'image.png');
  const submit = () => readAnswerForm(new Request('http://localhost/', { method: 'POST', body: form }));
  expect((await submit()).uploads).toMatchObject([[], [{ width: 8, height: 4 }]]);
  form.append('image2', image, 'image.png');
  await expect(submit()).rejects.toThrow();
});
