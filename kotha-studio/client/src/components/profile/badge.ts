export type BadgeOptions = {
  /** Local or remote image used as the designer's picture. */
  avatarSrc?: string | null;
  /** On the public profile, let the picture fill the whole card face. */
  fullPhoto?: boolean;
  /** Small line of detail: years, location, availability… */
  meta?: string;
};

export async function makeBadgeImage(
  name: string,
  headline: string,
  location: string,
  back = false,
  options: BadgeOptions = {},
): Promise<string> {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const { avatarSrc, fullPhoto, meta } = options;
  const cx = canvas.width / 2;

  const load = async (src: string): Promise<HTMLImageElement | null> => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    try {
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('image failed'));
        image.src = src;
      });
      return image;
    } catch {
      return null;
    }
  };

  const drawCover = (image: HTMLImageElement, x: number, y: number, w: number, h: number) => {
    const scale = Math.max(w / image.width, h / image.height);
    const iw = image.width * scale;
    const ih = image.height * scale;
    ctx.drawImage(image, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
  };

  // Full-bleed photo face, used on the designer's own profile page.
  if (!back && fullPhoto && avatarSrc) {
    const image = await load(avatarSrc);
    if (image) {
      drawCover(image, 0, 0, canvas.width, canvas.height);
      const fade = ctx.createLinearGradient(0, 760, 0, 1080);
      fade.addColorStop(0, 'rgba(0,0,0,0)');
      fade.addColorStop(1, 'rgba(0,0,0,0.78)');
      ctx.fillStyle = fade;
      ctx.fillRect(0, 760, canvas.width, 320);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = '56px Georgia, serif';
      ctx.fillText(name, cx, 934);
      ctx.font = '26px Georgia, serif';
      ctx.fillText(headline || 'Designer at Kotha Studio', cx, 984);
      ctx.font = '18px monospace';
      ctx.fillText('KOTHA STUDIO · DESIGNER', cx, 1032);
      return canvas.toDataURL('image/png');
    }
  }

  // Sheet face: grid, border, circular picture (or initials) and small details.
  ctx.fillStyle = back ? '#1a1917' : '#efece4';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!back) {
    ctx.strokeStyle = '#cfccc4';
    ctx.lineWidth = 1;
    for (let x = 0; x < canvas.width; x += 42) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y < canvas.height; y += 42) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = back ? '#6b675f' : '#1a1917';
  ctx.lineWidth = 3;
  ctx.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);

  const cy = back ? 270 : 300;
  const r = back ? 100 : 116;
  const image = !back && avatarSrc ? await load(avatarSrc) : null;
  if (image) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    drawCover(image, cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
    ctx.strokeStyle = '#1a1917';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.fillStyle = back ? '#f1f0ec' : '#1a1917';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = back ? '#1a1917' : '#f1f0ec';
    ctx.font = '84px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      name
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join(''),
      cx,
      cy + 30,
    );
  }

  const ink = back ? '#f1f0ec' : '#1a1917';
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.font = back ? '72px Georgia, serif' : '64px Georgia, serif';
  ctx.fillText(name, cx, back ? 490 : 540);
  ctx.font = back ? '34px Georgia, serif' : '32px Georgia, serif';
  ctx.fillText(headline || 'Designer at Kotha Studio', cx, back ? 560 : 596);
  ctx.font = back ? 'bold 28px monospace' : '26px monospace';
  ctx.fillText(meta || location.toUpperCase() || 'KATHMANDU', cx, back ? 624 : 650);
  ctx.font = '22px monospace';
  ctx.fillText('KOTHA STUDIO · DESIGNER', cx, 940);
  if (!back) ctx.fillText('VALIDATED BY THE STUDIO', cx, 982);
  return canvas.toDataURL('image/png');
}
