// Forces a canvas's WebGL2 context to be lost, then restored. A lost context hands out no extensions, so the restore uses
// the one the loss took.
export class ContextLoss {
  private loser: WEBGL_lose_context | null = null;

  // False when the canvas has no context to lose. Chromium and WebKit mark a context restorable only after the lost
  // event's listeners return, so this waits a task.
  async lose(canvas: HTMLCanvasElement | undefined): Promise<boolean> {
    this.loser = canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context') ?? null;
    if (!canvas || !this.loser) return false;
    const lost = new Promise((resolve) => {
      canvas.addEventListener('webglcontextlost', () => setTimeout(resolve, 0), { once: true });
    });
    this.loser.loseContext();
    await lost;
    return true;
  }

  async restore(canvas: HTMLCanvasElement | undefined): Promise<void> {
    if (!canvas || !this.loser) return;
    const restored = new Promise((resolve) => canvas.addEventListener('webglcontextrestored', resolve, { once: true }));
    this.loser.restoreContext();
    await restored;
  }
}
