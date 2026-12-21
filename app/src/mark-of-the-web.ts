import fs from 'fs';

// Zone 3 is the Internet zone, as browsers and Outlook write for downloads and attachments. Windows
// then opens Office files in Protected View, blocks their macros and shows SmartScreen or the
// "Open File - Security Warning" prompt before running a program.
// See [MS-FSCC] 5.6.1 "Zone.Identifier Stream Name".
const INTERNET_ZONE_IDENTIFIER = '[ZoneTransfer]\r\nZoneId=3\r\n';

// Public: Marks a file that came from an email as downloaded from the internet ("Mark of the Web")
// with an NTFS Zone.Identifier stream, unless core.attachments.markAsFromInternet is off. A no-op
// outside Windows and for a missing file, which writing the stream would create. On volumes
// without streams (FAT32) the file stays unmarked.
export async function markFileAsFromInternet(filePath: string) {
  if (
    process.platform !== 'win32' ||
    !filePath ||
    !AppEnv.config.get('core.attachments.markAsFromInternet')
  ) {
    return;
  }
  try {
    if (!(await fs.promises.stat(filePath)).isFile()) {
      return;
    }
    await fs.promises.writeFile(`${filePath}:Zone.Identifier`, INTERNET_ZONE_IDENTIFIER);
  } catch (err) {
    // Opening or saving the file matters more than marking it.
    console.warn(`Could not mark ${filePath} as downloaded from the internet`, err);
  }
}
