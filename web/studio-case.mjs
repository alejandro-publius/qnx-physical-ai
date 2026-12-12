import { requireRecord } from '../replay/model.mjs';
import { deviceIds, devices, revision } from './studio-sources.mjs';
import {
  validateScenario as climateInput,
  validateStudy as climateStudy,
  describeScenario as climateText,
} from './studio-climate.mjs';
import {
  validateScenario as matrixInput,
  validateStudy as matrixStudy,
  describeScenario as matrixText,
} from './studio-matrix.mjs';
import {
  validateScenario as keypadInput,
  validateStudy as keypadStudy,
  describeScenario as keypadText,
} from './studio-keypad.mjs';
import {
  validateScenario as lightInput,
  validateStudy as lightStudy,
  describeScenario as lightText,
} from './studio-light.mjs';

const inputs = { climate: climateInput, matrix: matrixInput, keypad: keypadInput, light: lightInput };
const descriptions = {
  climate: climateText,
  matrix: matrixText,
  keypad: keypadText,
  light: lightText,
};
const studies = {
  climate: climateStudy,
  matrix: matrixStudy,
  keypad: keypadStudy,
  light: lightStudy,
};
export const deviceSchema = 'qnx-hub/device-case-v1';

function known(device) {
  if (!deviceIds.includes(device)) throw Error('Choose a supported Hardware lab device.');
  return devices[device];
}

export function deviceCase(device, settings) {
  const spec = known(device);
  if (settings === undefined) settings = spec.initial;
  if (!settings || typeof settings !== 'object') throw Error('Expected device settings.');
  requireRecord(settings, Object.keys(settings), 'settings');
  for (const value of Object.values(settings)) {
    if (!['number', 'string', 'boolean'].includes(typeof value) || Object.is(value, -0))
      throw Error('Invalid device parameter.');
  }
  const input = inputs[device](settings);
  return { schema: deviceSchema, device, revision, input };
}

export function validateDeviceCase(value) {
  requireRecord(value, ['schema', 'device', 'revision', 'input'], 'device case');
  if (value.schema !== deviceSchema || value.revision !== revision || value.input === undefined)
    throw Error('The device case has a different format or sample revision.');
  return deviceCase(value.device, value.input);
}

export function checkRecording(id, entry) {
  const spec = known(id);
  requireRecord(entry, ['id', 'source', 'revision', 'hashes', 'study'], 'device recording');
  requireRecord(entry.hashes, ['sample.c', 'record.c', spec.header], 'device hashes');
  if (
    entry.id !== id ||
    entry.source !== spec.source ||
    entry.revision !== revision ||
    entry.hashes['sample.c'] !== spec.sha256 ||
    Object.values(entry.hashes).some((v) => typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v))
  )
    throw Error('Wrong source identity for ' + spec.name + '.');
  return studies[id](entry.study);
}

export function deviceObservation(entry, scenario) {
  const { device, input } = validateDeviceCase(scenario);
  const summary = checkRecording(device, entry);
  const message = descriptions[device](entry.study, input);
  return { message, summary };
}
