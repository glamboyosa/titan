import createQrCode from 'qrcode-generator';
import { useMemo } from 'react';
import { PixelRatio, View } from 'react-native';

/**
 * The library writes one byte per character code, so text is turned into its UTF-8 bytes first.
 * Any text the official code carries then comes back out of a scanner unchanged.
 */
const toByteString = (text: string) => String.fromCharCode(...new TextEncoder().encode(text));

/** Scanners need four blank modules around the code to find it. */
const quietZone = 4;

/** Runs of dark modules per row as [start, length], so a row draws as a few Views, not one per module. */
const darkRuns = (payload: string) => {
  const code = createQrCode(0, 'M');
  code.addData(toByteString(payload), 'Byte');
  code.make();
  const count = code.getModuleCount();
  const rows: [number, number][][] = [];
  for (let row = 0; row < count; row += 1) {
    const runs: [number, number][] = [];
    for (let col = 0; col < count; col += 1) {
      if (!code.isDark(row, col)) continue;
      const last = runs.at(-1);
      if (last && last[0] + last[1] === col) last[1] += 1;
      else runs.push([col, 1]);
    }
    rows.push(runs);
  }
  return { count, rows };
};

/**
 * Black on white whatever the theme: scanners read dark-on-light most reliably. Drawn at or just
 * under `size`, rounded down to whole-pixel modules.
 */
export const QrCode = ({ payload, size }: { payload: string; size: number }) => {
  const { count, rows } = useMemo(() => darkRuns(payload), [payload]);
  // Modules a whole number of device pixels wide keep every edge on a pixel boundary, even at the
  // Pixel's 2.625 ratio, so modules stay one size and no seams show between rows.
  const ratio = PixelRatio.get();
  const module = Math.floor((size * ratio) / (count + quietZone * 2)) / ratio;
  const side = module * (count + quietZone * 2);

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="Gym check-in QR code"
      style={{ width: side, height: side, backgroundColor: '#ffffff' }}>
      {rows.map((runs, row) =>
        runs.map(([start, length]) => (
          <View
            key={`${row}-${start}`}
            style={{
              position: 'absolute',
              top: (row + quietZone) * module,
              left: (start + quietZone) * module,
              width: length * module,
              height: module,
              backgroundColor: '#000000',
            }}
          />
        )),
      )}
    </View>
  );
};
