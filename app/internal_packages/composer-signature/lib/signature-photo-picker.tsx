import React from 'react';
import classnames from 'classnames';
import { localized, MailspringAPIRequest, IdentityStore, Utils } from 'mailspring-exports';
import { LoadingSpinner, SettingsRow, TextSelect } from 'mailspring-component-kit';
import { ResolveSignatureData } from './constants';

const MAX_IMAGE_RES = 250;

// How long typing in Email Address or Website pauses before their pictures are looked up.
const LOOKUP_DELAY = 500;

type Source = '' | 'gravatar' | 'company' | 'uploaded' | 'url';

// `photoURL` holds 'gravatar' or 'company', 'custom' while an Image URL is still empty, or the
// picture's own URL.
const sourceOf = (photoURL: string): Source => {
  if (!photoURL) return '';
  if (photoURL === 'gravatar' || photoURL === 'company') return photoURL;
  return photoURL.includes('getmailspring.com') ? 'uploaded' : 'url';
};

// Gravatar answers 404 instead of its generic picture when asked to, and the logo service
// answers 404 for a domain it has no logo for. An image load isn't held back by CORS.
const pictureExists = (url: string) =>
  new Promise<boolean>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = url;
  });

const lookupURLs = (data: Record<string, string>) => ({
  gravatar: data.email
    ? `${ResolveSignatureData({ email: data.email, photoURL: 'gravatar' }).photoURL}&d=404`
    : null,
  company:
    data.email || data.websiteURL
      ? ResolveSignatureData({ ...data, photoURL: 'company' }).photoURL
      : null,
});

interface SignaturePhotoPickerProps {
  id: string;
  data: any;
  resolvedURL: string;
  onChange: (e: { target: { value: string; id: string } }) => void;
}

interface SignaturePhotoPickerState {
  isUploading: boolean;
  gravatarExists: boolean;
  companyExists: boolean;
}

/** The Picture row, and the URL row under it when the picture is an Image URL. */
export default class SignaturePhotoPicker extends React.Component<
  SignaturePhotoPickerProps,
  SignaturePhotoPickerState
> {
  state: SignaturePhotoPickerState = {
    isUploading: false,
    gravatarExists: false,
    companyExists: false,
  };

  _isMounted: boolean;
  _lookupTimer: ReturnType<typeof setTimeout>;
  _lookup = 0;

  componentDidMount() {
    this._isMounted = true;
    this._lookUpPictures();
  }

  componentDidUpdate(prevProps: SignaturePhotoPickerProps) {
    const before = lookupURLs(prevProps.data);
    const after = lookupURLs(this.props.data);
    if (before.gravatar !== after.gravatar || before.company !== after.company) {
      clearTimeout(this._lookupTimer);
      this._lookupTimer = setTimeout(this._lookUpPictures, LOOKUP_DELAY);
    }
  }

  componentWillUnmount() {
    this._isMounted = false;
    clearTimeout(this._lookupTimer);
  }

  _lookUpPictures = async () => {
    const lookup = ++this._lookup;
    const { gravatar, company } = lookupURLs(this.props.data);
    const [gravatarExists, companyExists] = await Promise.all([
      gravatar ? pictureExists(gravatar) : false,
      company ? pictureExists(company) : false,
    ]);
    if (this._isMounted && lookup === this._lookup) {
      this.setState({ gravatarExists, companyExists });
    }
  };

  _setPhotoURL(value: string) {
    this.props.onChange({ target: { id: 'photoURL', value } });
  }

  _onSelect = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const { value } = event.target;
    if (value === 'gravatar' || value === 'company') {
      this._setPhotoURL(value);
    } else if (value === 'upload') {
      this._onChooseImage();
    } else if (value === 'url') {
      this._setPhotoURL('custom');
    } else if (value === 'remove') {
      this._setPhotoURL('');
    }
    event.target.blur();
  };

  _onChooseImage = () => {
    AppEnv.showOpenDialog(
      {
        title: localized('Choose an image'),
        buttonLabel: localized('Choose'),
        properties: ['openFile'],
      },
      (paths) => {
        if (paths && paths.length > 0) {
          this._onChooseImageFilePath(paths[0]);
        }
      }
    );
  };

  _onChooseImageFilePath = (filepath: string) => {
    const exts = ['png', 'jpg', 'svg', 'tif', 'gif', 'jpeg'];
    const ext = exts.find((ext) => filepath.toLowerCase().endsWith(`.${ext}`));
    if (!ext) {
      AppEnv.showErrorDialog(
        localized(
          'Sorry, the file you selected does not look like an image. Please choose a file with one of the following extensions: %@',
          exts.join(',')
        )
      );
      return;
    }

    // attach the image to the DOM and resize it to be no more than 300px x 300px,
    // then save it as a data URL
    const img = new Image();
    img.onload = () => {
      let scale = Math.min(MAX_IMAGE_RES / img.width, MAX_IMAGE_RES / img.height, 1);
      const scaleDesired = scale;
      let source: any = img;

      let times = 0;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        // instead of scaling from 1 to 0.4, we'll scale in steps where each step is >= 50%.
        // Adding intermediate step improves visual quality a lot for logos, text, etc.
        // because Chrome is old-school and uses low quality bi-linear interpolation.
        //
        // The math here works because (0.4^0.5)^2 = 0.4
        times += 1;
        scale = Math.pow(scaleDesired, 1.0 / times);
        if (scale >= 0.6) {
          break;
        }
      }

      for (let x = 1; x <= times; x++) {
        const canvas = document.createElement('canvas');
        canvas.width = source.width * scale;
        canvas.height = source.height * scale;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
        source = canvas;
      }

      // png, gif, svg stay in PNG format, everything else gets converted to
      // a JPG with lossy compression
      if (ext === 'png' || ext === 'gif' || ext === 'svg') {
        source.toBlob(
          (blob) => this._onChooseImageBlob(blob, source.width, source.height),
          'image/png'
        );
      } else {
        source.toBlob(
          (blob) => this._onChooseImageBlob(blob, source.width, source.height),
          'image/jpg',
          0.65
        );
      }
    };
    img.src = `file://${filepath}`;
  };

  _onChooseImageBlob = async (blob: Blob, width: number, height: number) => {
    this.setState({ isUploading: true });

    const ext = { 'image/jpg': 'jpg', 'image/png': 'png' }[blob.type];

    // The server stores assets at `{identityId}/{filename}` and the public URL encodes
    // that key, so re-using a filename overwrites the previous upload in place — which
    // rewrites the image in every already-sent email and, for teams sharing one
    // Mailspring ID, clobbers other people's uploads (every fresh install's default
    // signature has the id `initial`). Each upload gets a unique name instead.
    const filename = `sig-${this.props.id}-${Utils.generateTempId().replace('local-', '')}.${ext}`;
    let link = null;

    try {
      link = await MailspringAPIRequest.postStaticAsset({ filename, blob });
    } catch (err) {
      AppEnv.showErrorDialog(
        localized(
          `Sorry, we couldn't save your signature image to Mailspring's servers. Please try again.\n\n(%@)`,
          err.toString()
        )
      );
      return;
    }
    if (!this._isMounted) return;
    this.setState({ isUploading: false });

    this._setPhotoURL(`${link}?t=${Date.now()}&msw=${width}&msh=${height}`);
  };

  render() {
    const { data, resolvedURL } = this.props;
    const { isUploading, gravatarExists, companyExists } = this.state;
    const source = sourceOf(data.photoURL);
    const canUpload = IdentityStore.identity() !== null;

    return (
      <>
        <SettingsRow label={localized('Picture')}>
          <span className="signature-picture">
            {isUploading ? (
              <span className="signature-picture-thumb">
                <LoadingSpinner />
              </span>
            ) : (
              resolvedURL && <img className="signature-picture-thumb" src={resolvedURL} alt="" />
            )}
            <TextSelect
              aria-label={localized('Picture')}
              className={classnames({ 'signature-picture-none': !source })}
              value={source}
              onChange={this._onSelect}
            >
              {!source && (
                <option value="" disabled>
                  {localized('Choose Picture')}
                </option>
              )}
              {(gravatarExists || source === 'gravatar') && (
                <option value="gravatar">{localized('Gravatar Profile Photo')}</option>
              )}
              {(companyExists || source === 'company') && (
                <option value="company">{localized('Company / Domain Logo')}</option>
              )}
              {source === 'uploaded' && (
                <option value="uploaded">{localized('Uploaded Image')}</option>
              )}
              {canUpload && (
                <option value="upload">
                  {source === 'uploaded'
                    ? localized('Replace Image...')
                    : localized('Upload Image...')}
                </option>
              )}
              <option value="url">{localized('Image URL')}</option>
              {source && <option value="remove">{localized('Remove Picture')}</option>}
            </TextSelect>
          </span>
        </SettingsRow>
        {source === 'url' && (
          <SettingsRow label={localized('URL')}>
            {/* Emptying it keeps Image URL chosen, so the field stays while you retype. */}
            <input
              className="text-field"
              aria-label={localized('Image URL')}
              placeholder="https://"
              value={data.photoURL === 'custom' ? '' : data.photoURL}
              onChange={(e) => this._setPhotoURL(e.target.value || 'custom')}
            />
          </SettingsRow>
        )}
      </>
    );
  }
}
