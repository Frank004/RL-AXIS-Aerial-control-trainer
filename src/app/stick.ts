/** Stick instrument: ring = travel, filled dot = the player's effective input, hollow ring + arrow = suggested input. */
export class StickWidget {
  private ctx: CanvasRenderingContext2D;
  constructor(private canvas: HTMLCanvasElement) { this.ctx = canvas.getContext('2d')!; }

  draw(you: { x: number; y: number } | null, rec: { x: number; y: number } | null, opts: { center?: boolean; recColor?: string } = {}) {
    const c = this.canvas, dpr = Math.min(devicePixelRatio, 2);
    const size = c.clientWidth || 160;
    if (c.width !== size * dpr) { c.width = size * dpr; c.height = size * dpr; }
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    const cx = size / 2, cy = size / 2, R = size / 2 - 12;
    const recCol = opts.recColor ?? '#ffb238';
    // travel ring with ticks
    g.lineWidth = 1.5; g.strokeStyle = 'rgba(232,236,248,.55)';
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(232,236,248,.16)';
    g.beginPath(); g.arc(cx, cy, R / 2, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
    g.strokeStyle = 'rgba(232,236,248,.55)';
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * (R - 5), cy + Math.sin(a) * (R - 5)); g.lineTo(cx + Math.cos(a) * (R + 4), cy + Math.sin(a) * (R + 4)); g.stroke();
    }
    if (rec) {
      const rx = cx + rec.x * R, ry = cy - rec.y * R;
      const mag = Math.hypot(rec.x, rec.y);
      g.strokeStyle = recCol; g.fillStyle = recCol; g.lineWidth = 3;
      if (mag > 0.05) {
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(rx, ry); g.stroke();
        const a = Math.atan2(ry - cy, rx - cx);
        g.beginPath();
        g.moveTo(rx + Math.cos(a) * 9, ry + Math.sin(a) * 9);
        g.lineTo(rx + Math.cos(a + 2.5) * 9, ry + Math.sin(a + 2.5) * 9);
        g.lineTo(rx + Math.cos(a - 2.5) * 9, ry + Math.sin(a - 2.5) * 9);
        g.closePath(); g.fill();
      }
      g.beginPath(); g.arc(rx, ry, 12, 0, Math.PI * 2); g.stroke();
      if (mag <= 0.05 && opts.center) { // explicit "go to centre" mark
        g.lineWidth = 2;
        g.beginPath(); g.moveTo(rx - 18, ry); g.lineTo(rx - 7, ry); g.moveTo(rx + 7, ry); g.lineTo(rx + 18, ry);
        g.moveTo(rx, ry - 18); g.lineTo(rx, ry - 7); g.moveTo(rx, ry + 7); g.lineTo(rx, ry + 18); g.stroke();
      }
    }
    if (you) {
      const l = Math.hypot(you.x, you.y), k = l > 1 ? 1 / l : 1;
      g.fillStyle = '#e8ecf8';
      g.beginPath(); g.arc(cx + you.x * k * R, cy - you.y * k * R, 7, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#0a0e1c'; g.lineWidth = 1.5; g.stroke();
    }
  }
}
