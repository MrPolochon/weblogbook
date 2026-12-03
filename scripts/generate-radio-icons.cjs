// Convert the supplied artwork to native launcher assets; no generated artwork.
const sharp = require('sharp');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
async function write(file, data) {
  const target = path.join(root, file);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, data);
}
async function ico(source, target) {
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const pngs = await Promise.all(sizes.map(size => sharp(source).resize(size, size).png().toBuffer()));
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  pngs.forEach((png, i) => {
    const p = 6 + i * 16;
    header[p] = header[p + 1] = sizes[i] === 256 ? 0 : sizes[i];
    header.writeUInt16LE(1, p + 4); header.writeUInt16LE(32, p + 6);
    header.writeUInt32LE(png.length, p + 8); header.writeUInt32LE(offset, p + 12);
    offset += png.length;
  });
  await write(target, Buffer.concat([header, ...pngs]));
}
async function main() {
  // Remove only the broad white margins, preserving the supplied plane and text.
  const application = await sharp(path.join(root, 'assets/branding/application-source.png'))
    .extract({ left: 280, top: 245, width: 700, height: 425 })
    .resize(880, 880, { fit: 'contain', background: '#ffffff' })
    .extend({ top: 72, bottom: 72, left: 72, right: 72, background: '#ffffff' }).png().toBuffer();
  const installer = await sharp(path.join(root, 'assets/branding/installer-source.png'))
    .resize(1024, 1024, { fit: 'contain', background: '#081e41' }).png().toBuffer();
  await write('vhf-radio-app/build/icon.png', application);
  await ico(application, 'vhf-radio-app/build/icon.ico');
  await ico(installer, 'vhf-radio-app/build/installer.ico');
  // NSIS welcome/finish artwork uses a 24-bit BMP, not PNG.
  const width = 164, height = 314, stride = Math.ceil(width * 3 / 4) * 4;
  const pixels = await sharp(installer).flatten({ background: '#081e41' })
    .resize(width, height, { fit: 'contain', background: '#081e41' }).removeAlpha().raw().toBuffer();
  const bmp = Buffer.alloc(54 + stride * height);
  bmp.write('BM'); bmp.writeUInt32LE(bmp.length, 2); bmp.writeUInt32LE(54, 10);
  bmp.writeUInt32LE(40, 14); bmp.writeInt32LE(width, 18); bmp.writeInt32LE(height, 22);
  bmp.writeUInt16LE(1, 26); bmp.writeUInt16LE(24, 28); bmp.writeUInt32LE(stride * height, 34);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const src = (y * width + x) * 3, dst = 54 + (height - 1 - y) * stride + x * 3;
    bmp[dst] = pixels[src + 2]; bmp[dst + 1] = pixels[src + 1]; bmp[dst + 2] = pixels[src];
  }
  await write('vhf-radio-app/build/installerSidebar.bmp', bmp);
  for (const [density, size] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
    await write(`vhf-radio-android/app/src/main/res/mipmap-${density}/ic_launcher.png`,
      await sharp(application).resize(size, size).png().toBuffer());
  }
  // Adaptive foreground uses the central safe area so round launchers keep the logo.
  await write('vhf-radio-android/app/src/main/res/drawable-nodpi/ic_launcher_foreground.png',
    await sharp(application).resize(660, 660).extend({ top: 182, bottom: 182, left: 182, right: 182, background: '#ffffff' }).png().toBuffer());
}
main().catch(error => { console.error(error); process.exitCode = 1; });
