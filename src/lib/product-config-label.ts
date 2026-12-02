/**
 * Utilities for extracting concise laptop/product configuration labels
 * and standardizing product series names for Product Configuration Groups.
 */

export interface ConfigLabelSource {
  customLabel?: string | null;
  name?: string | null;
  cpu?: string | null;
  ram?: string | null;
  storage?: string | null;
  gpu?: string | null;
  display?: string | null;
}

function cleanSpaces(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

export function shortenCpu(raw?: string | null): string {
  if (!raw) return '';
  let s = cleanSpaces(raw)
    .replace(/[®™]/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/tốc độ.*$/i, '')
    .replace(/xung nhịp.*$/i, '')
    .replace(/up to.*$/i, '')
    .replace(/gen\s*\d+(?:th|st|nd|rd)?/i, '')
    .replace(/processor/i, '')
    .trim();

  // Intel Core Ultra
  const ultra = s.match(/(?:Intel\s+)?(?:Core\s+)?U(?:l)?tra\s*([3579])\s*[-–—]?\s*(\d{3}[A-Z]{0,3})/i);
  if (ultra) return `Ultra ${ultra[1]} ${ultra[2].toUpperCase()}`;

  // Intel Core i3/i5/i7/i9
  const coreI = s.match(/(?:Intel\s+)?(?:Core\s+)?i([3579])\s*[-–—]\s*(\d{4,5}[A-Z]{0,3})/i);
  if (coreI) return `i${coreI[1]}-${coreI[2].toUpperCase()}`;

  // Intel Core 3/5/7 1xx/2xx series (e.g. Core 5 205H, Core 7 230H)
  const coreSeries = s.match(/(?:Intel\s+)?Core\s+([357])\s*[-–—]?\s*(\d{3}[A-Z]{0,3})/i);
  if (coreSeries) return `Core ${coreSeries[1]} ${coreSeries[2].toUpperCase()}`;

  // AMD Ryzen AI
  const ryzenAi = s.match(/(?:AMD\s+)?Ryzen\s+AI\s+([3579])\s+(?:HX\s+)?(\d{3}[A-Z]{0,3})/i);
  if (ryzenAi) return `Ryzen AI ${ryzenAi[1]} ${ryzenAi[2].toUpperCase()}`;

  // AMD Ryzen 3/5/7/9
  const ryzen = s.match(/(?:AMD\s+)?(?:Ryzen\s+|R)([3579])\s*[-–—]?\s*(?:H\s+|AI\s+)?(\d{3,4}[A-Z]{0,3})/i);
  if (ryzen) return `R${ryzen[1]}-${ryzen[2].toUpperCase()}`;

  // Apple M-series
  const appleM = s.match(/(?:Apple\s+)?(M[1-5](?:\s+(?:Pro|Max|Ultra))?)/i);
  if (appleM) return cleanSpaces(appleM[1]);

  // Snapdragon
  const snap = s.match(/Snapdragon\s+X\s+(?:Elite|Plus)(?:\s+X\d[\w-]*)?/i);
  if (snap) return cleanSpaces(snap[0]);

  s = s.replace(/^(?:Intel|AMD)\s+/i, '').trim();
  return s.length > 26 ? s.slice(0, 26).trim() : s;
}

export function shortenRam(raw?: string | null): string {
  if (!raw) return '';
  const m = String(raw).match(/(\d+)\s*GB/i);
  if (m) return `${m[1]}GB`;
  return '';
}

export function shortenStorage(raw?: string | null): string {
  if (!raw) return '';
  const s = String(raw);
  // Guard against corrupted storage strings like "DDR5 4800MHz"
  if (/^\s*DDR\d/i.test(s)) return '';
  const tb = s.match(/(\d+(?:\.\d+)?)\s*TB/i);
  if (tb) return `${tb[1]}TB`;
  const gb = s.match(/(\d{3,4})\s*GB/i);
  if (gb) return `${gb[1]}GB`;
  return '';
}

export function shortenGpu(raw?: string | null): string {
  if (!raw) return '';
  const s = cleanSpaces(raw).replace(/[®™]/g, '');

  // Dedicated NVIDIA RTX / GTX / MX / Quadro / RTX Ada
  const rtx = s.match(/(?:RTX|GTX)\s*(\d{4}(?:\s*Ti|\s*SUPER)?)(?:\s+(?:Laptop\s+GPU\s+)?(\d+\s*GB))?/i);
  if (rtx) {
    const model = cleanSpaces(rtx[0].replace(/Laptop\s+GPU/i, ''));
    const vram = rtx[2] ? ` ${rtx[2].replace(/\s+/g, '').toUpperCase()}` : '';
    // Avoid duplicating vram if already captured in rtx[0]
    if (rtx[2]) {
      const base = s.match(/(RTX|GTX)\s*(\d{4}(?:\s*Ti|\s*SUPER)?)/i);
      if (base) return `${base[1].toUpperCase()} ${cleanSpaces(base[2])}${vram}`;
    }
    return model.replace(/\brtx\b/i, 'RTX').replace(/\bgtx\b/i, 'GTX').replace(/\bti\b/i, 'Ti');
  }

  const rx = s.match(/(?:Radeon\s+)?RX\s*\d{4}[A-Z]{0,2}(?:\s+\d+\s*GB)?/i);
  if (rx) return cleanSpaces(rx[0]);

  const mx = s.match(/\bMX\s*\d{3}\b/i);
  if (mx) return mx[0].replace(/\s+/g, '');

  // Skip generic integrated graphics to keep card compact
  if (/intel|iris|uhd|arc|radeon\s+graphics|onboard|integrated|apple/i.test(s)) {
    return '';
  }

  return '';
}

export function shortenDisplay(raw?: string | null): string {
  if (!raw) return '';
  const s = cleanSpaces(raw);

  const sizeMatch = s.match(/(\d{2}(?:\.\d)?)\s*(?:inch|["”″])/i);
  const size = sizeMatch ? `${sizeMatch[1]}"` : '';

  let res = '';
  if (/4K|UHD|3840/i.test(s)) res = '4K';
  else if (/3\.2K|3200/i.test(s)) res = '3.2K';
  else if (/3K|2880|3072/i.test(s)) res = '3K';
  else if (/2\.8K/i.test(s)) res = '2.8K';
  else if (/2\.5K|WQXGA|2560\s*[x*×]\s*1600/i.test(s)) res = '2.5K';
  else if (/2K|QHD|2560\s*[x*×]\s*1440/i.test(s)) res = '2K';
  else if (/FHD\+|WUXGA|1920\s*[x*×]\s*1200/i.test(s)) res = 'FHD+';
  else if (/FHD|Full\s*HD|1920\s*[x*×]\s*1080/i.test(s)) res = 'FHD';

  const panel = /OLED/i.test(s) ? 'OLED' : '';
  const hzMatch = s.match(/(\d{2,3})\s*Hz/i);
  const hz = hzMatch && Number(hzMatch[1]) >= 90 ? `${hzMatch[1]}Hz` : '';

  const parts = [size, res, panel, hz].filter(Boolean);
  return parts.join(' ');
}

/**
 * Fallback parser from pipe-delimited CitiLap product names:
 * e.g. "[New 100%] Lenovo Gaming LOQ 15IRH11E | Core 5-205H | 8GB | 512GB | RTX 3050 | FHD+ 165Hz Grey"
 */
function extractFromProductName(name?: string | null): string[] {
  if (!name) return [];
  const segments = name.split('|').map(s => s.trim()).filter(Boolean);
  if (segments.length >= 2) {
    // Drop first segment (model name) and strip trailing color words from last segment
    return segments.slice(1).map((seg, idx, arr) => {
      if (idx === arr.length - 1) {
        return seg.replace(/\s+(?:Black|Grey|Gray|Silver|White|Blue|Green|Gold|Pink|Storm\s+Grey|Luna\s+Grey|Mecha\s+Gray|Eclipse\s+Gray|Shadow\s+Black)$/i, '').trim();
      }
      return seg;
    }).filter(Boolean);
  }
  return [];
}

/**
 * Builds the concise configuration label displayed inside each option card.
 * Priority: explicit customLabel -> structured spec columns -> pipe segments from name -> full name.
 */
export function formatLinkedConfigLabel(src: ConfigLabelSource): string {
  if (src.customLabel && src.customLabel.trim()) {
    return src.customLabel.trim();
  }

  const cpu = shortenCpu(src.cpu);
  const ram = shortenRam(src.ram);
  const storage = shortenStorage(src.storage);
  const gpu = shortenGpu(src.gpu);
  const display = shortenDisplay(src.display);

  // If key structured columns exist, compose cleanly
  const structured = [cpu, ram, storage, gpu, display].filter(Boolean);
  if (structured.length >= 2) {
    // Also check if product name has a GPU or display missing from structured columns
    const nameSegs = extractFromProductName(src.name);
    if (!gpu) {
      const nameGpu = nameSegs.map(shortenGpu).find(Boolean);
      if (nameGpu) {
        const insertAt = display ? structured.length - 1 : structured.length;
        structured.splice(insertAt, 0, nameGpu);
      }
    }
    if (!storage) {
      const nameStorage = nameSegs.map(shortenStorage).find(Boolean);
      if (nameStorage) {
        const ramIdx = ram ? structured.indexOf(ram) : -1;
        structured.splice(ramIdx >= 0 ? ramIdx + 1 : 1, 0, nameStorage);
      }
    }
    return structured.join(', ');
  }

  // Fallback to pipe-delimited product name segments
  const nameSegs = extractFromProductName(src.name);
  if (nameSegs.length > 0) {
    return nameSegs.join(', ');
  }

  return (src.name || '').trim();
}

export function slugifyConfigGroup(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

/**
 * Extracts a standardized product series name (dòng máy) from a product's name.
 * Used for both initial bulk standardization and admin auto-group suggestions.
 */
export function inferStandardSeries(name: string, brand?: string | null): string {
  if (!name) return '';
  // 1. Take the portion before the first "|" or "("
  let base = name.split('|')[0].trim();

  // 2. Strip leading condition / promo brackets like "[New 100%]", "[LikeNew]", "(New 100%)", "Laptop "
  base = base
    .replace(/^(?:\[[^\]]+\]\s*)+/g, '')
    .replace(/^(?:\([^)]*(?:new|like\s*new|outlet|used)[^)]*\)\s*)+/gi, '')
    .replace(/^Laptop\s+(?:Gaming\s+)?/i, '')
    .trim();

  // 3. Strip trailing CPU/GPU/RAM/spec tokens that sometimes leak into the first segment
  base = base
    .replace(/\s+(?:Core\s+)?(?:Ultra\s+[3579]|i[3579]|Ryzen\s+[3579]|R[3579]|M[1-5])\s*[-–—]?\s*\d{3,5}[A-Z]{0,3}.*$/i, '')
    .replace(/\s+(?:RTX|GTX)\s*\d{4}.*$/i, '')
    .replace(/\s+\d+GB\b.*$/i, '')
    .trim();

  // 4. Strip trailing vendor SKU/part codes like "83Y9003VVN", "FX607VJG", "FA608UM", "RV266W"
  // Keep meaningful chassis codes like "LOQ 15IRH11E", "Legion 5 2021 R7000P", "TUF Gaming A16", "XPS 13 9340"
  base = base
    .replace(/\s+[A-Z0-9]{8,}$/g, '') // long alphanumeric part numbers at the end (e.g. 83Y9003VVN)
    .replace(/\s+[-–—]\s*$/, '')
    .trim();

  // 5. Normalize common brand prefixes & spacing
  base = base
    .replace(/\bLenovo\s+Gaming\s+LOQ\b/i, 'Lenovo LOQ')
    .replace(/\bAsus\s+TUF\s+Gaming\b/i, 'ASUS TUF Gaming')
    .replace(/\bAsus\s+ROG\b/i, 'ASUS ROG')
    .replace(/\bAcer\s+Nitro\b/i, 'Acer Nitro')
    .replace(/\bAcer\s+Predator\b/i, 'Acer Predator')
    .replace(/\bHP\s+Victus\b/i, 'HP Victus')
    .replace(/\bDell\s+XPS\b/i, 'Dell XPS')
    .replace(/\bMacBook\s+Air\b/i, 'MacBook Air')
    .replace(/\bMacBook\s+Pro\b/i, 'MacBook Pro');

  // If brand is provided and not already at start, leave as-is unless very short
  if (brand && base.length < 4) {
    base = `${brand} ${base}`.trim();
  }

  return cleanSpaces(base);
}
