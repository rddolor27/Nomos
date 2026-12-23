// readPixels gives rows from the bottom; keep them from the top, as Canvas2D gives them, so the backends' bytes compare.
export function readGl(gl: WebGL2RenderingContext): Uint8Array<ArrayBuffer> {
  const width = gl.drawingBufferWidth;
  const height = gl.drawingBufferHeight;
  const bottomUp = new Uint8Array(4 * width * height);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bottomUp);
  const rows = new Uint8Array(bottomUp.length);
  for (let y = 0; y < height; y++) rows.set(bottomUp.subarray((height - 1 - y) * 4 * width, (height - y) * 4 * width), 4 * y * width);
  return rows;
}

// A canvas with a 2D context gives no WebGL2 one, so this reads whichever backend drew.
export function readFrame(canvas: HTMLCanvasElement): Uint8Array<ArrayBuffer> {
  const gl = canvas.getContext('webgl2');
  if (gl) return readGl(gl);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no frame to read');
  return new Uint8Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
}

export async function hashSha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
