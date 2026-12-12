// Public source pins. The header and recorder are local, reviewed test doubles.
export const repository = 'qnx/Raspberry-Pi-Hardware-Component-Samples';
export const revision = '4d3db29046f3a732508f976bcb94970326838aba';
export const devices = Object.freeze({
  climate: {
    name: 'Climate sensor',
    part: 'SHT3x',
    bus: 'I²C',
    header: 'rpi_i2c.h',
    source: 'temp-humidity-sht3x/c/src/temp-humidity-sht3x.c',
    sha256: '2de23a61882cb8eabbbf74d85781986c9e46ace1747e9dc7960b1ea0cf19e54c',
    question: 'Can a corrupted temperature still look valid?',
    initial: { mode: 'flip', bit: 4 },
  },
  matrix: {
    name: 'LED matrix',
    part: 'MAX7219',
    bus: 'SPI',
    header: 'rpi_spi.h',
    source: 'led-max7219-matrix-8x8/c/src/led-max7219-matrix-8x8.c',
    sha256: '01cda1094be0d9b672ababc2680d7623ddaff8516199fab8fdd73aeea24fe2ed',
    question: 'Can a successful exit leave a row lit?',
    initial: { fault: 22, step: 22 },
  },
  keypad: {
    name: 'Keypad',
    part: '4 × 4',
    bus: 'GPIO',
    header: 'rpi_gpio.h',
    source: 'keypad-numeric/c/src/keypad-numeric.c',
    sha256: '7346aa7bec58d20b3dcd0c59a2fe05cafa4988362fb7c9971714513d1dadd285',
    question: 'When does one key press look like two?',
    initial: { mode: 'release', key: '5', second: 'D' },
  },
  light: {
    name: 'Light meter',
    part: 'BH1750',
    bus: 'I²C',
    header: 'rpi_i2c.h',
    source: 'light-sensor-bh-1750/c/src/light-sensor-bh-1750.c',
    sha256: 'c465880ffa1af2b1f4696ab1a3b15337bb58596ec6ad97ee4d7c5647aee40151',
    question: 'Can a byte swap turn a bright room dark?',
    initial: { count: 256, thresholdTenths: 1000, fault: 'swap', previous: 0 },
  },
});
export const deviceIds = Object.freeze(Object.keys(devices));
export const sourceLink = (id) =>
  'https://github.com/' + repository + '/blob/' + revision + '/' + devices[id].source;
export const runSchema = 'qnx-hub/studio-run-v1';
export function studioReference(entries) {
  return {
    schema: runSchema,
    target: 'host',
    system: 'Host',
    release: 'unknown',
    processor: 'unknown',
    buildSha256: null,
    resultsSha256: null,
    devices: Object.fromEntries(deviceIds.map((id) => [id, entries[id]])),
  };
}
