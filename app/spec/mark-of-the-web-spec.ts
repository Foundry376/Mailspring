import fs from 'fs';
import os from 'os';
import path from 'path';
import { markFileAsFromInternet } from '../src/mark-of-the-web';

describe('markFileAsFromInternet', () => {
  let tmpDir: string;
  let filePath: string;
  const originalPlatform = process.platform;

  const setPlatform = (value: string) => {
    Object.defineProperty(process, 'platform', { value, configurable: true });
  };

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-motw-spec-'));
    filePath = path.join(tmpDir, 'invoice.docx');
    fs.writeFileSync(filePath, 'attachment bytes');
  });

  afterEach(() => {
    setPlatform(originalPlatform);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // On NTFS this reads the file's alternate data stream. Elsewhere (CI runs on Linux) the same
  // path is an ordinary sibling file, which still shows what would have been written.
  const zoneIdentifier = () => {
    try {
      return fs.readFileSync(`${filePath}:Zone.Identifier`, 'utf8');
    } catch (err) {
      return null;
    }
  };

  it('writes an Internet zone Zone.Identifier stream on Windows', async () => {
    setPlatform('win32');
    spyOn(AppEnv.config, 'get').andReturn(true);
    await markFileAsFromInternet(filePath);
    expect(zoneIdentifier()).toEqual('[ZoneTransfer]\r\nZoneId=3\r\n');
    expect(fs.readFileSync(filePath, 'utf8')).toEqual('attachment bytes');
  });

  it('writes nothing on other platforms', async () => {
    setPlatform('linux');
    spyOn(AppEnv.config, 'get').andReturn(true);
    await markFileAsFromInternet(filePath);
    expect(zoneIdentifier()).toBe(null);
  });

  it('writes nothing when the preference is off', async () => {
    setPlatform('win32');
    spyOn(AppEnv.config, 'get').andReturn(false);
    await markFileAsFromInternet(filePath);
    expect(zoneIdentifier()).toBe(null);
  });

  it('does not create a file that is missing', async () => {
    setPlatform('win32');
    spyOn(AppEnv.config, 'get').andReturn(true);
    const missing = path.join(tmpDir, 'missing.docx');
    await markFileAsFromInternet(missing);
    expect(fs.existsSync(missing)).toBe(false);
  });
});
