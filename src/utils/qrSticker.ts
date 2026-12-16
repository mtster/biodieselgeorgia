import QRCode from 'qrcode';

let cachedLogoPromise: Promise<HTMLImageElement | null> | null = null;

function loadBrandLogo(): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (!cachedLogoPromise) {
    cachedLogoPromise = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = '/icon-192.png';
    });
  }
  return cachedLogoPromise;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        let trimmed = rest;
        while (trimmed.length > 3 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
          trimmed = trimmed.slice(0, -1);
        }
        lines.push(trimmed === rest ? trimmed : `${trimmed}…`);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

export function sanitizeFileSlug(str: string): string {
  return (
    (str || 'vendor')
      .trim()
      .replace(/[^a-zA-Z0-9\u10A0-\u10FF_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'vendor'
  );
}

/**
 * Generates a scannable QR code PNG Data URL locally on Canvas with the Biodiesel Georgia
 * logo cleanly centered inside. Uses Error Correction Level H (30% redundancy) while
 * occupying only ~4.4% of total symbol area for instant camera recognition.
 */
export async function generateBrandedQrDataUrl(
  portalUrl: string,
  size: number = 560
): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  await QRCode.toCanvas(canvas, portalUrl, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas.toDataURL('image/png');

  const logo = await loadBrandLogo();
  if (logo) {
    // 21% width -> ~4.4% total area (well inside 30% Level-H recovery budget)
    const plateSize = Math.round(size * 0.21);
    const plateX = Math.round((size - plateSize) / 2);
    const plateY = Math.round((size - plateSize) / 2);
    const plateRadius = Math.round(plateSize * 0.22);

    ctx.save();
    // Crisp white quiet-zone plate behind logo
    drawRoundedRect(ctx, plateX, plateY, plateSize, plateSize, plateRadius);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = Math.max(2, Math.round(size * 0.004));
    ctx.strokeStyle = '#e2e8f0';
    ctx.stroke();

    // Draw logo centered inside plate
    const logoPad = Math.round(plateSize * 0.13);
    const logoMax = plateSize - logoPad * 2;
    const aspect = logo.naturalWidth && logo.naturalHeight ? logo.naturalWidth / logo.naturalHeight : 1;
    let drawW = logoMax;
    let drawH = logoMax;
    if (aspect > 1) {
      drawH = logoMax / aspect;
    } else if (aspect < 1) {
      drawW = logoMax * aspect;
    }
    const drawX = Math.round((size - drawW) / 2);
    const drawY = Math.round((size - drawH) / 2);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(logo, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  return canvas.toDataURL('image/png');
}

export interface StickerMetadata {
  tradeName: string;
  address?: string;
  companyCode?: string;
}

/**
 * Generates a high-resolution composite PNG sticker ready to save or share.
 */
export async function buildStickerPngDataUrl(
  qrDataUrl: string,
  meta: StickerMetadata
): Promise<string> {
  const width = 900;
  const height = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable');

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Rounded outer sticker frame
  const pad = 28;
  ctx.save();
  drawRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, 40);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.clip();

  // Brand top bar
  ctx.fillStyle = '#065f46';
  ctx.fillRect(pad, pad, width - pad * 2, 136);

  const logo = await loadBrandLogo();
  const titleText = 'ბიოდიზელი ჯორჯია';
  ctx.font = '800 36px "Plus Jakarta Sans", Inter, "Noto Sans Georgian", system-ui, sans-serif';
  const titleW = ctx.measureText(titleText).width;
  const headerLogoSize = 58;
  const headerGap = 18;
  const totalHeaderW = logo ? headerLogoSize + headerGap + titleW : titleW;
  const headerStartX = (width - totalHeaderW) / 2;

  if (logo) {
    const lx = headerStartX;
    const ly = pad + (136 - headerLogoSize) / 2;
    drawRoundedRect(ctx, lx, ly, headerLogoSize, headerLogoSize, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.drawImage(logo, lx + 5, ly + 5, headerLogoSize - 10, headerLogoSize - 10);
  }

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    titleText,
    logo ? headerStartX + headerLogoSize + headerGap : headerStartX,
    pad + 68
  );

  // Branded QR code centered
  const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('QR image failed to load'));
    img.src = qrDataUrl;
  });
  const qrSize = 560;
  ctx.drawImage(qrImg, (width - qrSize) / 2, 210, qrSize, qrSize);

  // Instruction text
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#065f46';
  ctx.font = '800 26px "Plus Jakarta Sans", Inter, "Noto Sans Georgian", system-ui, sans-serif';
  ctx.fillText('დაასკანერეთ კამერით შეკვეთის დასამატებლად', width / 2, 835);

  // Subtle divider
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(96, 882);
  ctx.lineTo(width - 96, 882);
  ctx.stroke();

  // Venue trade_name (wrapped nicely)
  const textMaxW = width - 140;
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 34px "Plus Jakarta Sans", Inter, "Noto Sans Georgian", system-ui, sans-serif';
  const nameLines = wrapCanvasText(ctx, meta.tradeName || 'მომწოდებელი', textMaxW, 2);
  let cursorY = 950;
  nameLines.forEach((line) => {
    ctx.fillText(line, width / 2, cursorY);
    cursorY += 44;
  });

  // Venue address (wrapped nicely)
  if (meta.address && meta.address.trim()) {
    ctx.fillStyle = '#475569';
    ctx.font = '600 24px "Plus Jakarta Sans", Inter, "Noto Sans Georgian", system-ui, sans-serif';
    const addrLines = wrapCanvasText(ctx, meta.address.trim(), textMaxW, 2);
    cursorY += 6;
    addrLines.forEach((line) => {
      ctx.fillText(line, width / 2, cursorY);
      cursorY += 34;
    });
  }

  // Subtle internal company code
  if (meta.companyCode && meta.companyCode.trim()) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 20px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(`#${meta.companyCode.trim()}`, width / 2, height - pad - 34);
  }

  ctx.restore();

  // Crisp outer emerald stroke
  drawRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, 40);
  ctx.strokeStyle = '#065f46';
  ctx.lineWidth = 8;
  ctx.stroke();

  return canvas.toDataURL('image/png');
}

export async function downloadStickerPng(
  qrDataUrl: string,
  meta: StickerMetadata
): Promise<void> {
  const stickerUrl = await buildStickerPngDataUrl(qrDataUrl, meta);
  const link = document.createElement('a');
  link.download = `qr-${sanitizeFileSlug(meta.companyCode || meta.tradeName)}.png`;
  link.href = stickerUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
