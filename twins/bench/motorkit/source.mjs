// Exact upstream text only. Apply local proposal patches to a private copy.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const revision='4d3db29046f3a732508f976bcb94970326838aba';
export const pins={
  "adafruit-dc-stepper-hat/c/lib/motor_kit.c": {
    "file": "sources/lib/motor_kit.c",
    "blob": "bb4f82163728b844c63e3d1ef0a5ef22b16c8728",
    "sha256": "755933e40e6914c993d866f7253bf1da3aac721679595db9928bb28947842b51"
  },
  "adafruit-dc-stepper-hat/c/motor/adafruit-dc-hat.c": {
    "file": "sources/motor/adafruit-dc-hat.c",
    "blob": "861220500e1bd208b250fb7a62868fefa0079199",
    "sha256": "7612aa068c0d9bccc4a7738f66187bc8e13b57b4d97a67d9e814bd3e18e77a9e"
  },
  "adafruit-dc-stepper-hat/c/public/motor_kit/dc_motor.h": {
    "file": "sources/public/motor_kit/dc_motor.h",
    "blob": "1737654847c8f93bbf18b5b08e07a0da5a5fc1bf",
    "sha256": "a6a417a512ab683bee192ad3f33e790ee525fb903fc8ec6f535ddcc6b824dbb2"
  },
  "adafruit-dc-stepper-hat/c/public/motor_kit/motor_kit.h": {
    "file": "sources/public/motor_kit/motor_kit.h",
    "blob": "39535b1fad8aa8f0aea0c582a152cb971a5973ef",
    "sha256": "c4f21de3fa9fd2f777d02bacc9c89db341bf5d18ad870843540332f7f2196c96"
  },
  "adafruit-dc-stepper-hat/c/public/motor_kit/stepper_motor.h": {
    "file": "sources/public/motor_kit/stepper_motor.h",
    "blob": "3720c1b3221f9d64d2b51520957bb86a87655c85",
    "sha256": "44fe206bccd1e1bdbc4fda1d300a025dd9430b2d33ff99a49684825483a12bf1"
  },
  "adafruit-dc-stepper-hat/c/stepper/adafruit-stepper-hat.c": {
    "file": "sources/stepper/adafruit-stepper-hat.c",
    "blob": "0c3ca460ce9c4eb1ebbee0bab9b124bc71890c36",
    "sha256": "3ee35bdcbe4278022617f8dd1a808f0963c9f83549b88bb9bcb59e95b51f7046"
  },
  "common/rpi_i2c/rpi_i2c.c": {
    "file": "../i2c/sources/upstream.c",
    "blob": "649edff939997baffec5324f7068b7a55e2a32e5",
    "sha256": "285bb7f32fbe5aaf8d9b6f2866a33319aeb91082c06af0680c336e6280ab10f9"
  },
  "common/rpi_i2c/public/rpi_i2c.h": {
    "file": "../i2c/sources/rpi_i2c.h",
    "blob": "9fa8f2fd476adfa6243e168cb6e1578da222d6dc",
    "sha256": "d58e077b553f187ba939f71a65037a321a5703500bf91beeaffcef2b04be5cc6"
  },
  "pca9685-servo-controller/c/lib/pca9685.c": {
    "file": "../i2c/sources/pca9685.c",
    "blob": "1f0c7148c760a1b39423c7b337af0f75c5b389b7",
    "sha256": "95e3e23c2bc1899fea4591af4faadf0dcf11abb457f75c8adaf7ca51983c69ee"
  },
  "pca9685-servo-controller/c/public/pca9685.h": {
    "file": "../i2c/sources/pca9685.h",
    "blob": "cc68e36eba0a3ccfc813f14fc139028189d97be8",
    "sha256": "22871e263765d8847d7bc1f66368c33af70307194deafa1939dce537cc9d65e7"
  }
};
for(const entry of Object.values(pins))Object.freeze(entry);
Object.freeze(pins);

export function verifySources(){
  const result={};
  for(const [path,{file,blob,sha256}] of Object.entries(pins)){
    const data=readFileSync(new URL(file,import.meta.url));
    const checksum=createHash('sha256').update(data).digest('hex');
    const git=createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
    if(checksum!==sha256||git!==blob)throw Error('Source differs from '+revision.slice(0,7)+' at '+path);
    result[path]=data.toString('utf8');
  }
  return result;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const files=verifySources();
  console.log(Object.keys(files).length+' source files match the pinned Git blobs and SHA-256 digests at '+revision+'.');
}
