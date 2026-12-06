import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const SVG_PATH = path.join(process.cwd(), 'public', 'icon.svg');
const PUBLIC_DIR = path.join(process.cwd(), 'public');

async function generateIcons() {
  console.log('Generating PWA icons from SVG...');
  const svgBuffer = fs.readFileSync(SVG_PATH);

  // 1. Generate 192x192 icon
  await sharp(svgBuffer)
    .resize(192, 192)
    .png()
    .toFile(path.join(PUBLIC_DIR, 'pwa-192x192.png'));
  console.log('â Generated pwa-192x192.png');

  // 2. Generate 512x512 icon
  await sharp(svgBuffer)
    .resize(512, 512)
    .png()
    .toFile(path.join(PUBLIC_DIR, 'pwa-512x512.png'));
  console.log('â Generated pwa-512x512.png');

  // 3. Generate Apple Touch Icon 180x180 (for iOS Safari)
  await sharp(svgBuffer)
    .resize(180, 180)
    .png()
    .toFile(path.join(PUBLIC_DIR, 'apple-touch-icon.png'));
  console.log('â Generated apple-touch-icon.png');

  // 4. Generate Maskable Icon (512x512 with ~12% safe zone padding on solid brand background)
  // Maskable icons are cropped to circles/squircles by Android launchers.
  const innerIconSize = Math.round(512 * 0.78); // ~400px centered in 512px canvas
  const innerIconBuffer = await sharp(svgBuffer)
    .resize(innerIconSize, innerIconSize)
    .png()
    .toBuffer();

  await sharp({
    create: {
      width: 512,
      height: 512,
      channels: 4,
      background: { r: 26, g: 54, b: 104, alpha: 1 } // #1A3668 brand background
    }
  })
    .composite([{ input: innerIconBuffer, gravity: 'center' }])
    .png()
    .toFile(path.join(PUBLIC_DIR, 'pwa-maskable-512x512.png'));
  console.log('â Generated pwa-maskable-512x512.png with safe-zone padding');

  // 5. Generate Favicon PNG 64x64
  await sharp(svgBuffer)
    .resize(64, 64)
    .png()
    .toFile(path.join(PUBLIC_DIR, 'favicon-64x64.png'));
  console.log('â Generated favicon-64x64.png');

  console.log('All PWA assets generated successfully!');
}

generateIcons().catch((err) => {
  console.error('Error generating icons:', err);
  process.exit(1);
});
