// Bug reports and ideas: a readable note plus the game data packed into one
// line of text, so a report can be pasted into a chat. Works in browsers and
// in Node 18+ (tools/replay.mjs reads the same format).

export const DATA_TAG = 'MEG1:';

async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

// "g" + gzip when the browser can compress, "j" + plain JSON otherwise.
export async function packData(obj) {
  const json = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream === 'function') {
    try { return 'g' + toBase64(await pipe(json, new CompressionStream('gzip'))); } catch { /* fall through */ }
  }
  return 'j' + toBase64(json);
}

export async function unpackData(packed) {
  const kind = packed[0];
  let bytes = fromBase64(packed.slice(1));
  if (kind === 'g') bytes = await pipe(bytes, new DecompressionStream('gzip'));
  else if (kind !== 'j') throw new Error('Unknown report data format');
  return JSON.parse(new TextDecoder().decode(bytes));
}

// Finds the packed data in a pasted report (line breaks and spaces are ignored).
export function findData(text) {
  const i = text.indexOf(DATA_TAG);
  if (i < 0) return null;
  const m = text.slice(i + DATA_TAG.length).match(/^[\sA-Za-z0-9+/=]+/);
  return m ? m[0].replace(/\s+/g, '') : null;
}

export async function reportText({ kind, note, summary, data }) {
  const lines = [
    `[${kind === 'bug' ? 'Bug report' : 'Idea'}] Medieval Economy Game`,
    '',
    note.trim() || '(no description)',
    '',
    ...summary,
  ];
  if (data) lines.push('', '--- game data for Claude (leave as is) ---', DATA_TAG + (await packData(data)));
  return lines.join('\n');
}
