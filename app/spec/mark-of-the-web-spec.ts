import fs from 'fs';
import os from 'os';
import path from 'path';
import { markFileAsFromInternet } from '../src/mark-of-the-web';

describe('markFileAsFromInternet', () => {
  let tmpDir: string;
  let filePath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-motw-spec-'));
    filePath = path.join(tmpDir, 'invoice.docx');
    fs.writeFileSync(filePath, 'attachment bytes');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const zoneIdentifier = () => {
    try {
      return fs.readFileSync(`${filePath}:Zone.Identifier`, 'utf8');
    } catch (err) {
      return null;
    }
  };

  it('writes an Internet zone Zone.Identifier stream on Windows and nothing elsewhere', async () => {
    spyOn(AppEnv.config, 'get').andReturn(true);
    await markFileAsFromInternet(filePath);

    if (process.platform === 'win32') {
      expect(zoneIdentifier()).toEqual('[ZoneTransfer]\r\nZoneId=3\r\n');
    }
    expect(fs.readFileSync(filePath, 'utf8')).toEqual('attachment bytes');
  });

  it('writes nothing when the preference is off', async () => {
    spyOn(AppEnv.config, 'get').andReturn(false);
    await markFileAsFromInternet(filePath);
    expect(zoneIdentifier()).toBe(null);
  });

  it('does not create a file that is missing', async () => {
    spyOn(AppEnv.config, 'get').andReturn(true);
    const missing = path.join(tmpDir, 'missing.docx');
    await markFileAsFromInternet(missing);
    expect(fs.existsSync(missing)).toBe(false);
  });
});
