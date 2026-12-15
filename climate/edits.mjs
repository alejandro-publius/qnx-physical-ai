// One controlled change per build. Do not use the final edit to select the
// original suite. It models loss of the high bit of a CRC during comparison.
const temp='sht3x_crc8(&rawData[0], 2) != rawData[2]';
const humidity='sht3x_crc8(&rawData[3], 2) != rawData[5]';
const limit='#define SHT3X_FAILURE_LIMIT ';
export const edits=[
  ['Skip the temperature CRC',temp+' || ',''],
  ['Skip the humidity CRC',' || '+humidity,''],
  ['Stop one failure early',limit+'3',limit+'2'],
  ['Stop one failure late',limit+'3',limit+'4'],
  ['Keep counting after recovery','            consecutive_failures = 0;',''],
  ['Hide a cleanup error','if (smbus_cleanup(BUS) != I2C_SUCCESS)','if (smbus_cleanup(BUS) && 0)'],
  ['Leak the bus on failed startup','(void)smbus_cleanup(BUS);',''],
  ['Report a successful startup','return 1;','return 0;'],
  ['Accept a failed write','command\\n");\n        data.valid = 0;', 'command\\n");\n        data.valid = 1;'],
  ['Accept a failed read','read data\\n");\n        data.valid = 0;', 'read data\\n");\n        data.valid = 1;'],
  ['Report success after three failures','failed = 1;\n                break;', 'failed = 0;\n                break;'],
  ['Swap the humidity bytes','(rawData[3] << 8) | rawData[4]','(rawData[4] << 8) | rawData[3]']
];
export const challenge=['Ignore the top temperature CRC bit',temp,
  '((sht3x_crc8(&rawData[0], 2) ^ rawData[2]) & 0x7f) != 0'];
export function change(source,[label,from,to]){
  if(!from||source.split(from).length!==2)throw Error('Expected a unique edit for '+label);
  return source.replace(from,()=>to);
}
