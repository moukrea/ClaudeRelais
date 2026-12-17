import { tr } from './i18n.js';
import { safe } from './ui.js';

/** Files chosen for the next answer or correction, by ticket and decision. */
const chosen = new Map<string, File[]>();
const LIMIT = 1_000_000;
const MOST = 7;
const name = (box: HTMLElement) => box.dataset.id + ' ' + box.dataset.kind;

/** Draw what is chosen again: a live update has replaced the form. */
export function paintFiles(box: HTMLElement | null) {
  const list = box?.querySelector('.joins ul');
  if (!box || !list) return;
  list.innerHTML = (chosen.get(name(box)) ?? [])
    .map(
      (f, k) =>
        `<li><span>${safe(f.name)}</span><button type="button" data-unjoin="${k}" aria-label="${tr('Retirer', 'Remove')} ${safe(f.name)}">×</button></li>`,
    )
    .join('');
}
export function addFiles(box: HTMLElement, files: File[]) {
  const all = [...(chosen.get(name(box)) ?? []), ...files];
  chosen.set(name(box), all.slice(0, MOST));
  paintFiles(box);
  return all.length <= MOST;
}
export function dropFile(box: HTMLElement, k: number) {
  chosen.get(name(box))?.splice(k, 1);
  paintFiles(box);
}
export const filesOf = (box: HTMLElement) => chosen.get(name(box)) ?? [];
export const forgetFiles = (box: HTMLElement) => chosen.delete(name(box));

/** A photo is often too large, or in a format the service does not take: redraw it. */
async function fit(file: File): Promise<Blob> {
  const known = /^image\/(png|jpeg|webp|gif)$/.test(file.type);
  if (!file.type.startsWith('image/') || (known && file.size <= LIMIT)) return file;
  const picture = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  for (let side = 2400; side > 500; side *= 0.75) {
    const scale = Math.min(1, side / Math.max(picture.width, picture.height));
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    const paper = canvas.getContext('2d')!;
    paper.fillStyle = '#fff';
    paper.fillRect(0, 0, canvas.width, canvas.height);
    paper.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const smaller = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    if (smaller && smaller.size <= LIMIT) return smaller;
  }
  return file;
}
/** The body that stores one file, or nothing when it stays too large. */
export async function packed(file: File) {
  const blob = await fit(file).catch(() => file);
  if (!blob.size || blob.size > LIMIT) return undefined;
  const url = await new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
  const title = blob === file ? file.name : file.name.replace(/\.\w+$/, '') + '.jpg';
  return { name: title.replace(/[\\/"]/g, ' ').slice(0, 120), data: url.slice(url.indexOf(',') + 1) };
}
