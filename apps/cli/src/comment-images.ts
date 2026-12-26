import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MAX_COMMENT_IMAGES, MAX_IMAGE_BYTES, type AddTaskCommentRequest } from '@taskyard/protocol';

export function commentForm(files: string[], comment: AddTaskCommentRequest): FormData {
  if (files.length > MAX_COMMENT_IMAGES) throw new Error('Attach up to six images.');
  const form = new FormData();
  form.set('text', comment.text);
  if (comment.as_user) form.set('as_user', 'true');
  const types: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
  for (const file of files) {
    const type = types[path.extname(file).toLowerCase()];
    const stat = fs.statSync(file);
    if (!type || !stat.isFile() || stat.size > MAX_IMAGE_BYTES) {
      throw new Error('Choose JPEG, PNG or WebP files up to 10 MiB each.');
    }
    form.append('image', new Blob([new Uint8Array(fs.readFileSync(file))], { type }), path.basename(file));
  }
  return form;
}

function digest(value: Buffer | string) {
  return createHash('sha256').update(value).digest('hex');
}

function prune(dir: string, keep: string) {
  const entries = fs.readdirSync(dir).filter(name => /^[a-f0-9]{64}\.webp$/.test(name))
    .map(name => path.join(dir, name))
    .map(file => ({ file, stat: fs.lstatSync(file, { throwIfNoEntry: false }) }))
    .sort((a, b) => (b.stat?.mtimeMs ?? 0) - (a.stat?.mtimeMs ?? 0));
  let total = fs.statSync(keep).size;
  for (const { file, stat } of entries) {
    if (file === keep || !stat?.isFile()) continue;
    if (Date.now() - stat.mtimeMs > 30 * 86400000 || total + stat.size > 250 * 1024 ** 2) {
      fs.rmSync(file, { force: true });
    } else total += stat.size;
  }
}

export async function cachedImage(
  workspace: string, scope: string[], id: string,
  request: (headers: Record<string, string>) => Promise<Response>,
) {
  const root = path.resolve(workspace, '.taskyard', 'cache');
  const dir = path.join(root, 'images', digest(JSON.stringify(scope)));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(path.join(root, '.gitignore'))) fs.writeFileSync(path.join(root, '.gitignore'), '*\n', { flag: 'wx' });
  const file = path.join(dir, digest(id) + '.webp');
  const headers: Record<string, string> = { Accept: 'image/webp' };
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat?.isFile() && stat.size <= 2 * 1024 ** 2) {
    headers['If-None-Match'] = '"' + digest(fs.readFileSync(file)) + '"';
  }
  // Recheck current access, including on cache hits. A 304 transfers no image bytes.
  const response = await request(headers);
  if (response.status === 304 && headers['If-None-Match']) {
    const now = new Date();
    fs.utimesSync(file, now, now);
  } else {
    const data = Buffer.from(await response.arrayBuffer());
    if (response.status !== 200 || response.headers.get('content-type') !== 'image/webp' ||
        data.length > 2 * 1024 ** 2 || response.headers.get('etag') !== '"' + digest(data) + '"') {
      throw new Error('Invalid task image response.');
    }
    const temp = file + '.' + randomUUID();
    fs.writeFileSync(temp, data, { flag: 'wx', mode: 0o600 });
    fs.renameSync(temp, file);
  }
  prune(dir, file);
  return file;
}
